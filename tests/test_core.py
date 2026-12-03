# Kiểm tra hồi quy, dữ liệu và A*.

import json
import numpy as np
import pandas as pd
import pytest
from sklearn.linear_model import LinearRegression

from scripts.four_node_example import make_four_node_example
from src.config import DATA_DIR, DEPARTURE_TIMES_MIN, MODEL_KEYS, OD_PAIRS, TEST_DAYS, TIME_GRID_1MIN, TRAIN_DAYS, VAL_DAYS
from src.experiments import benchmark_routes
from src.graph_network import load_network, make_network
from src.linear_regression import train_all_models, train_line
from src.routing import estimate_remaining_time, run_shortest_path
from src.simulator import build_day_tables, evaluate_route_actual_time
from src.travel_time import get_arrival_time, get_travel_time


@pytest.fixture(scope="module")
def setup_data():
    network = load_network()
    history = pd.read_csv(DATA_DIR / "travel_history.csv")
    return network, history, train_all_models(network, history)


def test_train_line_matches_sklearn(setup_data):
    _, history, _ = setup_data
    rows = history[(history["split"] == "train") & (history["edge_id"] == "E17")]
    minutes = rows["minute_of_day"].to_numpy(float)
    travel_times = rows["travel_time_min"].to_numpy(float)
    slope, intercept = train_line(minutes, travel_times)
    reference = LinearRegression().fit(minutes.reshape(-1, 1), travel_times)
    assert slope == pytest.approx(reference.coef_[0], abs=1e-12)
    assert intercept == pytest.approx(reference.intercept_, abs=1e-12)
    expected = reference.predict(minutes.reshape(-1, 1))
    np.testing.assert_allclose(slope * minutes + intercept, expected, atol=1e-10, rtol=0)
    assert train_line([420, 420], [4, 6]) == (0.0, 5.0)


def test_linear_models_fifo_free_flow_and_val_progression(setup_data):
    network, _, trained = setup_data
    minute_grid = np.array(TIME_GRID_1MIN, dtype=float)
    before_start = np.linspace(380.0, 389.5, 6)
    after_end = np.linspace(540.5, 555.0, 8)
    minutes_to_check = np.concatenate([before_start, minute_grid, after_end])
    for key in MODEL_KEYS:
        model = trained["models"][key]
        assert model["post_fifo_violations"] == 0
        for edge_id, edge in network["edges"].items():
            free_flow = edge["free_flow_time_min"]
            clean = model["clean_1min_grid"][edge_id]
            assert len(clean) == 151
            assert np.all(clean >= free_flow)
            assert np.all(np.diff(minute_grid + clean) >= 0.0)

            table = model["edge_tables"][edge_id]
            costs = [get_travel_time(table, minute) for minute in minutes_to_check]
            arrivals = [get_arrival_time(table, minute) for minute in minutes_to_check]
            assert all(cost >= free_flow for cost in costs)
            for first, second in zip(arrivals, arrivals[1:]):
                assert second >= first - 1e-12
            end_cost = get_travel_time(table, 540.0)
            assert get_arrival_time(table, 544.0) == pytest.approx(544.0 + end_cost, abs=1e-12)

    assert trained["models"]["linear_2phase"]["raw_below_free_flow_count"] > 0
    scores = trained["val_metrics"]
    single_mae = scores["linear_single"]["mae_after_fifo"]
    two_phase_mae = scores["linear_2phase"]["mae_after_fifo"]
    hyperplane_mae = scores["linear_hyperplane"]["mae_after_fifo"]
    assert hyperplane_mae < two_phase_mae < single_mae


def test_splits_disjoint_and_zero_test_leakage(setup_data):
    network, history, trained = setup_data
    train_days = set(history.loc[history["split"] == "train", "day_id"])
    val_days = set(history.loc[history["split"] == "val", "day_id"])
    test_days = set(history.loc[history["split"] == "test", "day_id"])
    assert train_days == set(TRAIN_DAYS)
    assert val_days == set(VAL_DAYS)
    assert test_days == set(TEST_DAYS)
    assert train_days.isdisjoint(val_days)
    assert train_days.isdisjoint(test_days)
    assert val_days.isdisjoint(test_days)

    without_test = train_all_models(network, history[history["split"] != "test"])
    assert trained["val_metrics"] == without_test["val_metrics"]
    for key in MODEL_KEYS:
        original = trained["models"][key]["clean_1min_grid"]
        repeated = without_test["models"][key]["clean_1min_grid"]
        for edge_id in network["edges"]:
            np.testing.assert_array_equal(original[edge_id], repeated[edge_id])


@pytest.fixture
def four_node_example():
    return make_four_node_example()


def test_route_changes_with_departure_time(four_node_example):
    network, tables = four_node_example
    h = estimate_remaining_time(network, "Trường")
    assert h["Trường"] == 0.0
    assert h["Nhà"] == pytest.approx(9.847982464479191)

    early = run_shortest_path(network, "Nhà", "Trường", 425.0, tables, record_trace=True)
    assert early["path"] == ["Nhà", "Chợ", "Trường"]
    assert early["total_predicted_min"] == pytest.approx(11.0)
    assert early["arrival_str"] == "07:16"
    assert early["nodes_expanded"] == 2
    last_step = early["steps"][-1]
    assert "Hồ" not in last_step["closed_set"]
    assert [(row["node"], row["f"]) for row in last_step["open_set"]] == [("Hồ", 12.6094)]

    late = run_shortest_path(network, "Nhà", "Trường", 440.0, tables, record_trace=True)
    assert late["path"] == ["Nhà", "Hồ", "Trường"]
    assert late["total_predicted_min"] == pytest.approx(14.0)
    assert late["arrival_str"] == "07:34"
    assert late["nodes_expanded"] == 3
    lake_step = next(step for step in late["steps"] if step["current_node"] == "Hồ")
    assert lake_step["relaxed_edges"][0]["status"] == "updated"
    assert len(lake_step["open_set"]) == 1


def test_route_with_costs_fixed_at_departure(four_node_example):
    network, tables = four_node_example
    fixed_costs = {
        edge_id: lambda minute, cost=get_travel_time(table, 440.0): cost
        for edge_id, table in tables.items()
    }
    route = run_shortest_path(network, "Nhà", "Trường", 440.0, fixed_costs)
    actual = evaluate_route_actual_time(network, route["path"], 440.0, tables)
    assert route["path"] == ["Nhà", "Chợ", "Trường"]
    assert route["total_predicted_min"] == pytest.approx(12.0)
    assert actual["actual_travel_min"] == pytest.approx(17.0)
    assert actual["arrival_str"] == "07:37"


def test_priority_queue_keeps_small_cost_differences():
    nodes = [{"node_id": node, "name": node} for node in ("S", "A", "B", "G")]
    edges = [
        {"edge_id": "1", "u": "S", "v": "A", "free_flow_time_min": 2.0},
        {"edge_id": "2", "u": "A", "v": "G", "free_flow_time_min": 2.0},
        {"edge_id": "3", "u": "S", "v": "B", "free_flow_time_min": 2.0},
        {"edge_id": "4", "u": "B", "v": "G", "free_flow_time_min": 2.0},
    ]
    network = make_network(nodes, edges)
    costs = dict.fromkeys(("2", "3", "4"), lambda minute: 2.0)
    costs["1"] = lambda minute: 2.0 + 5e-10
    route = run_shortest_path(network, "S", "G", 420.0, costs)
    assert route["path"] == ["S", "B", "G"]


def test_astar_matches_zero_heuristic_on_168_queries(setup_data):
    network, _, trained = setup_data
    total_expanded = 0
    total_without_h = 0
    query_count = 0
    zero_heuristic = dict.fromkeys(network["nodes"], 0.0)

    for key in MODEL_KEYS:
        tables = trained["models"][key]["edge_tables"]
        for od in OD_PAIRS:
            start, goal = od["origin"], od["destination"]
            h = estimate_remaining_time(network, goal)
            for edge_id, edge in network["edges"].items():
                u, v = edge["u"], edge["v"]
                free_flow = edge["free_flow_time_min"]
                travel_time = get_travel_time(tables[edge_id], 455.5)
                assert h[u] <= free_flow + h[v] + 1e-12
                assert h[u] <= travel_time + h[v] + 1e-12

            for departure in DEPARTURE_TIMES_MIN:
                route = run_shortest_path(network, start, goal, departure, tables, model_key=key)
                without_h = run_shortest_path(network, start, goal, departure, tables, heuristics=zero_heuristic)
                assert route["found"] and without_h["found"]
                expected_cost = without_h["total_predicted_min"]
                assert route["total_predicted_min"] == pytest.approx(expected_cost, abs=1e-9, rel=0)
                assert route["nodes_expanded"] <= without_h["nodes_expanded"]
                total_expanded += route["nodes_expanded"]
                total_without_h += without_h["nodes_expanded"]
                query_count += 1

    assert query_count == 168
    assert 1.0 - total_expanded / total_without_h > 0.30


def test_demo_clocks_and_open_set(setup_data):
    network, history, trained = setup_data
    model_key = "linear_hyperplane"
    tables = trained["models"][model_key]["edge_tables"]
    route = run_shortest_path(network, "N06", "N25", 535.0, tables, model_key=model_key, record_trace=True)
    assert route["overflow_after_0900_count"] > 0
    json.dumps(route, allow_nan=False, ensure_ascii=False)
    for step in route["steps"]:
        assert step["departure_min"] == 535.0
        assert "clocks" not in step
        open_nodes = [row["node"] for row in step["open_set"]]
        assert len(open_nodes) == len(set(open_nodes))
        assert set(open_nodes).isdisjoint(step["closed_set"])
        if step["current_arrival_min"] > 540.0 + 1e-12:
            assert step["eval_time_min"] == pytest.approx(540.0)
            assert step["eval_time_str"] == "09:00"

    actual_tables = build_day_tables(network, history, 1)
    actual = evaluate_route_actual_time(network, route["path"], 535.0, actual_tables)
    assert actual["overflow_after_0900_count"] >= 1


def test_experiment_scores_paired_routes(four_node_example):
    network, tables = four_node_example
    models = {"example": {"edge_tables": tables}}
    od_pairs = [{"od_id": "OD1", "origin": "Nhà", "destination": "Trường"}]
    rows = benchmark_routes(network, models, {26: tables}, od_pairs, [440])

    (row,) = rows
    assert row["day_id"] == 26
    assert row["td_actual_min"] == pytest.approx(14.0)
    assert row["fixed_actual_min"] == pytest.approx(17.0)
    assert row["oracle_actual_min"] == pytest.approx(14.0)
    assert row["saving_min"] == pytest.approx(3.0)
    assert row["outcome"] == "win"
    assert row["regret_min"] == pytest.approx(0.0)
    assert row["changed_path"]
