"""Chạy thực nghiệm hồi quy và A* trên bộ dữ liệu đã chia theo ngày."""

import hashlib
import json
import platform
from importlib.metadata import version
from math import isclose

import numpy as np
import pandas as pd

from src.config import (
    DATA_DIR, DEPARTURE_TIMES_MIN, FIGURES_DIR, MODEL_NAMES, OD_PAIRS, RANDOM_SEED,
    TABLES_DIR, TEST_DAYS, TIME_GRID_5MIN, TRAIN_DAYS, VAL_DAYS, format_minutes, get_time_window,
)
from src.four_node_example import make_four_node_example
from src.graph_network import load_network
from src.linear_regression import evaluate_model, train_all_models
from src.routing import estimate_remaining_time, run_shortest_path
from src.simulator import build_day_tables, evaluate_route_actual_time
from src.travel_time import get_travel_time


COST_TOLERANCE = 1e-9
TIE_TOLERANCE = 1e-6


def benchmark_routes(network, models, actual_tables_by_day, od_pairs, departures):
    # Mỗi tuyến dự báo được lập một lần, sau đó chạy thử trên từng ngày.
    rows = []
    no_heuristic = dict.fromkeys(network["nodes"], 0.0)
    for od in od_pairs:
        start = od["origin"]
        goal = od["destination"]
        heuristic = estimate_remaining_time(network, goal)
        for departure in departures:
            oracles = {
                day: run_shortest_path(network, start, goal, departure, tables, heuristics=heuristic)
                for day, tables in actual_tables_by_day.items()
            }
            for model_key, trained in models.items():
                tables = trained["edge_tables"]
                fixed = {
                    edge: lambda minute, cost=get_travel_time(table, departure): cost
                    for edge, table in tables.items()
                }
                td_route = run_shortest_path(network, start, goal, departure, tables, heuristics=heuristic)
                fixed_route = run_shortest_path(network, start, goal, departure, fixed, heuristics=heuristic)
                zero_route = run_shortest_path(network, start, goal, departure, tables, heuristics=no_heuristic)
                if not (td_route["found"] and fixed_route["found"] and zero_route["found"]):
                    raise ValueError(f"Không tìm được tuyến cho {od['od_id']} lúc {departure}")

                td_cost = td_route["total_predicted_min"]
                zero_cost = zero_route["total_predicted_min"]
                if not isclose(td_cost, zero_cost, rel_tol=0.0, abs_tol=COST_TOLERANCE):
                    raise ValueError(f"Chi phí khi đặt h=0 không khớp cho {model_key}, {od['od_id']}, {departure}")

                for day, actual_tables in actual_tables_by_day.items():
                    oracle = oracles[day]
                    if not oracle["found"]:
                        raise ValueError(f"Không tìm được tuyến Oracle cho {od['od_id']}, ngày {day}, lúc {departure}")
                    td_actual = evaluate_route_actual_time(network, td_route["path"], departure, actual_tables)
                    fixed_actual = evaluate_route_actual_time(network, fixed_route["path"], departure, actual_tables)
                    td_minutes = td_actual["actual_travel_min"]
                    fixed_minutes = fixed_actual["actual_travel_min"]
                    oracle_minutes = oracle["total_predicted_min"]
                    saving = fixed_minutes - td_minutes
                    regret = td_minutes - oracle_minutes
                    fixed_regret = fixed_minutes - oracle_minutes
                    if min(regret, fixed_regret) < -COST_TOLERANCE:
                        raise ValueError(f"Regret âm cho {model_key}, {od['od_id']}, ngày {day}, lúc {departure}")

                    if saving > TIE_TOLERANCE:
                        outcome = "win"
                    elif saving < -TIE_TOLERANCE:
                        outcome = "loss"
                    else:
                        outcome = "tie"
                    rows.append({
                        "model_key": model_key,
                        "od_id": od["od_id"],
                        "start": start,
                        "goal": goal,
                        "departure_min": departure,
                        "departure_time": format_minutes(departure),
                        "time_window": get_time_window(departure),
                        "day_id": day,
                        "td_path": " → ".join(td_route["path"]),
                        "fixed_path": " → ".join(fixed_route["path"]),
                        "oracle_path": " → ".join(oracle["path"]),
                        "td_predicted_min": td_cost,
                        "fixed_predicted_min": fixed_route["total_predicted_min"],
                        "zero_heuristic_predicted_min": zero_cost,
                        "td_actual_min": td_minutes,
                        "fixed_actual_min": fixed_minutes,
                        "oracle_actual_min": oracle_minutes,
                        "saving_min": saving,
                        "outcome": outcome,
                        "changed_path": td_route["path"] != fixed_route["path"],
                        "regret_min": regret,
                        "fixed_regret_min": fixed_regret,
                        "matches_oracle_path": td_route["path"] == oracle["path"],
                        "td_nodes_expanded": td_route["nodes_expanded"],
                        "zero_heuristic_nodes_expanded": zero_route["nodes_expanded"],
                        "td_edges_entered_after_0900": td_actual["overflow_after_0900_count"],
                        "fixed_edges_entered_after_0900": fixed_actual["overflow_after_0900_count"],
                    })
    return rows


def summarize_routes(rows):
    # Mỗi truy vấn lập tuyến xuất hiện một lần cho mỗi ngày chấm.
    queries = rows.drop_duplicates(["od_id", "departure_min"])
    nodes_with_h = int(queries["td_nodes_expanded"].sum())
    nodes_without_h = int(queries["zero_heuristic_nodes_expanded"].sum())
    return {
        "queries": len(queries),
        "evaluations": len(rows),
        "td_mean_actual_min": float(rows["td_actual_min"].mean()),
        "fixed_mean_actual_min": float(rows["fixed_actual_min"].mean()),
        "oracle_mean_actual_min": float(rows["oracle_actual_min"].mean()),
        "mean_saving_min": float(rows["saving_min"].mean()),
        "saving_pct": float(100 * rows["saving_min"].sum() / rows["fixed_actual_min"].sum()),
        "wins": int((rows["outcome"] == "win").sum()),
        "ties": int((rows["outcome"] == "tie").sum()),
        "losses": int((rows["outcome"] == "loss").sum()),
        "changed_paths": int(queries["changed_path"].sum()),
        "changed_path_pct": float(100 * queries["changed_path"].mean()),
        "mean_regret_min": float(rows["regret_min"].mean()),
        "oracle_path_match_pct": float(100 * rows["matches_oracle_path"].mean()),
        "nodes_expanded_with_h": nodes_with_h,
        "nodes_expanded_without_h": nodes_without_h,
        "nodes_reduction_pct": 100 * (nodes_without_h - nodes_with_h) / nodes_without_h,
        "td_edges_entered_after_0900": int(rows["td_edges_entered_after_0900"].sum()),
        "fixed_edges_entered_after_0900": int(rows["fixed_edges_entered_after_0900"].sum()),
    }


def summarize_dataset(network, history):
    splits = {}
    for name, expected_days in (("train", TRAIN_DAYS), ("val", VAL_DAYS), ("test", TEST_DAYS)):
        rows = history[history["split"] == name]
        days = sorted(int(day) for day in rows["day_id"].unique())
        expected_rows = len(days) * len(network["edges"]) * len(TIME_GRID_5MIN)
        if days != expected_days or len(rows) != expected_rows:
            raise ValueError(f"Tập {name} không đủ ngày hoặc số mẫu")
        splits[name] = {"days": days, "samples": len(rows)}

    if len(history) != sum(split["samples"] for split in splits.values()):
        raise ValueError("Dữ liệu chứa tập ngoài train, val và test")
    if history.duplicated(["day_id", "edge_id", "minute_of_day"]).any():
        raise ValueError("Có mẫu bị trùng theo ngày, cạnh và giờ")
    if set(history["edge_id"]) != set(network["edges"]) or set(history["minute_of_day"]) != set(TIME_GRID_5MIN):
        raise ValueError("Mã cạnh hoặc lưới thời gian trong dữ liệu khác bản đồ")

    return {
        "seed": RANDOM_SEED,
        "nodes": len(network["nodes"]),
        "edges": len(network["edges"]),
        "samples": len(history),
        "minutes": TIME_GRID_5MIN,
        "splits": splits,
        "data_sha256": {
            name: hashlib.sha256((DATA_DIR / name).read_bytes()).hexdigest()
            for name in ("nodes.csv", "edges.csv", "travel_history.csv")
        },
    }


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def main(plotter=None):
    network = load_network()
    history = pd.read_csv(DATA_DIR / "travel_history.csv")
    dataset = summarize_dataset(network, history)
    trained = train_all_models(network, history)
    test_rows = history[history["split"] == "test"]
    day_tables = {day: build_day_tables(network, test_rows, day) for day in TEST_DAYS}

    test_scores = []
    for model in trained["models"].values():
        score = evaluate_model(model, test_rows, network)
        score["post_below_free_flow_count"] = sum(
            int(np.count_nonzero(table["travel_times"] < table["w_free"]))
            for table in model["edge_tables"].values()
        )
        if score["post_below_free_flow_count"] or score["post_fifo_violations"]:
            raise ValueError(f"Bảng dự báo còn vi phạm sau hậu xử lý: {score['model_key']}")
        test_scores.append(score)

    results = benchmark_routes(network, trained["models"], day_tables, OD_PAIRS, DEPARTURE_TIMES_MIN)
    routes = pd.DataFrame(results)
    expected_rows = len(TEST_DAYS) * len(OD_PAIRS) * len(DEPARTURE_TIMES_MIN)
    if routes.duplicated(["model_key", "od_id", "departure_min", "day_id"]).any():
        raise ValueError("Trùng lượt chấm trong bảng tuyến đường")
    summaries = {}
    log = ["Train: ngày 1–20 | Validation: ngày 21–25 | Test: ngày 26–30"]
    for score in test_scores:
        key = score["model_key"]
        model_rows = routes[routes["model_key"] == key]
        if len(model_rows) != expected_rows:
            raise ValueError(f"Sai số lượt chấm cho {key}: {len(model_rows)}")
        overall = summarize_routes(model_rows)
        summaries[key] = {
            "overall": overall,
            "by_time_window": {
                window: summarize_routes(group)
                for window, group in model_rows.groupby("time_window", sort=False)
            },
            "by_day": {str(day): summarize_routes(group) for day, group in model_rows.groupby("day_id")},
        }
        val_mae = trained["val_metrics"][key]["mae_after_fifo"]
        test_mae = score["mae_after_fifo"]
        log.append(
            f"{MODEL_NAMES[key]}: MAE validation {val_mae:.4f} phút, MAE test {test_mae:.4f} phút, "
            f"tiết kiệm {overall['mean_saving_min']:.3f} phút/lượt, "
            f"giảm {overall['nodes_reduction_pct']:.1f}% số nút mở rộng"
        )
    minimum_regret = min(float(routes["regret_min"].min()), float(routes["fixed_regret_min"].min()))
    log.append(f"{len(routes)} lượt chấm. Regret nhỏ nhất: {minimum_regret:.3g} phút.")

    example, example_tables = make_four_node_example()
    traces = {
        format_minutes(departure): run_shortest_path(
            example, "Nhà", "Trường", departure, example_tables, record_trace=True
        )
        for departure in (425, 440)
    }
    for trace in traces.values():
        trace.pop("runtime_ms")

    TABLES_DIR.mkdir(parents=True, exist_ok=True)
    write_json(TABLES_DIR / "dataset_summary.json", dataset)
    pd.DataFrame(trained["val_metrics"].values()).to_csv(TABLES_DIR / "val_metrics.csv", index=False, encoding="utf-8-sig")
    pd.DataFrame(test_scores).to_csv(TABLES_DIR / "ml_test_metrics.csv", index=False, encoding="utf-8-sig")
    routes.to_csv(TABLES_DIR / "routing_benchmark.csv", index=False, encoding="utf-8-sig")
    write_json(TABLES_DIR / "verification_4node_trace.json", traces)
    libraries = {name: version(name) for name in ("numpy", "pandas", "scikit-learn")}
    if plotter is not None:
        libraries["matplotlib"] = version("matplotlib")

    write_json(TABLES_DIR / "run_metadata.json", {
        "python": platform.python_version(),
        "libraries": libraries,
        "departure_minutes": DEPARTURE_TIMES_MIN,
        "od_pairs": OD_PAIRS,
        "minimum_regret_min": minimum_regret,
        "routing_summary": summaries,
    })
    (TABLES_DIR / "training.log").write_text("\n".join(log) + "\n", encoding="utf-8")
    if plotter is not None:
        plotter(network, history, trained["models"], routes, FIGURES_DIR)
    print(f"Wrote {len(test_scores)} model scores and {len(routes)} paired route evaluations to outputs/.")


if __name__ == "__main__":
    main()
