"""Web mô phỏng tìm đường. Chạy từ thư mục dự án: python -m uvicorn web.app:app"""

import mimetypes
from contextlib import asynccontextmanager
from pathlib import Path

import pandas as pd
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from src.config import (
    DATA_DIR, DEPARTURE_END_MIN, DEPARTURE_START_MIN, MODEL_KEYS, MODEL_NAMES,
    OD_PAIRS, TEST_DAYS, TIME_END_MIN, TIME_GRID_1MIN, TIME_START_MIN, format_minutes,
)
from src.four_node_example import make_four_node_example
from src.graph_network import load_network
from src.linear_regression import train_all_models
from src.routing import estimate_remaining_time, run_shortest_path
from src.simulator import build_day_tables, evaluate_route_actual_time
from src.travel_time import get_travel_time

STATIC_DIR = Path(__file__).with_name("static")
# Một số máy Windows đăng ký .mjs là text/plain, khiến trình duyệt chặn module.
mimetypes.add_type("text/javascript", ".mjs")

PRESETS = [
    {"label": "06:40 · Thấp điểm", "time_str": "06:40", "departure_min": 400, "start": "N06", "goal": "N25"},
    {"label": "07:15 · Chuyển pha tăng tắc", "time_str": "07:15", "departure_min": 435, "start": "N06", "goal": "N25"},
    {"label": "07:45 · Cao điểm", "time_str": "07:45", "departure_min": 465, "start": "N06", "goal": "N25"},
]


def _build_edge_history(network, history):
    train_df = history[history["split"] == "train"]
    test_df = history[history["split"] == "test"]
    train_groups = {eid: rows for eid, rows in train_df.groupby("edge_id", sort=False)}
    test_groups = {eid: rows for eid, rows in test_df.groupby("edge_id", sort=False)}
    result = {}
    for edge_id in sorted(network["edges"]):
        tr = train_groups[edge_id]
        te = test_groups[edge_id]
        mean_by_min = tr.groupby("minute_of_day")["travel_time_min"].mean().sort_index()
        result[edge_id] = {
            "train_points": [[int(m), round(float(v), 2)] for m, v in zip(tr["minute_of_day"], tr["travel_time_min"])],
            "train_mean": [[int(m), round(float(v), 3)] for m, v in mean_by_min.items()],
            "test_points": [[int(m), round(float(v), 2)] for m, v in zip(te["minute_of_day"], te["travel_time_min"])],
        }
    return result


@asynccontextmanager
async def lifespan(app):
    network = load_network()
    history = pd.read_csv(DATA_DIR / "travel_history.csv")
    test_rows = history[history["split"] == "test"]
    app.state.network = network
    app.state.models = train_all_models(network, history)["models"]
    app.state.test_day_tables = {day: build_day_tables(network, test_rows, day) for day in TEST_DAYS}
    app.state.edge_history = _build_edge_history(network, history)
    yield


app = FastAPI(title="Tìm đường theo thời gian", lifespan=lifespan, docs_url=None, redoc_url=None)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


def _validate_nodes(network, start, goal):
    if start not in network["nodes"] or goal not in network["nodes"]:
        raise HTTPException(400, "Điểm đi hoặc điểm đến không có trên bản đồ.")
    if start == goal:
        raise HTTPException(400, "Hãy chọn điểm đến khác điểm đi.")


def _validate_departure(departure):
    if not DEPARTURE_START_MIN <= departure <= DEPARTURE_END_MIN:
        raise HTTPException(422, "Giờ xuất phát phải nằm trong khoảng 06:30 – 08:40.")


def _validate_model(model):
    if model not in app.state.models:
        raise HTTPException(422, "Mô hình dự báo không hợp lệ.")
    return app.state.models[model]["edge_tables"]


def _congestion_level(ratio):
    if ratio < 1.25:
        return "free"
    if ratio < 1.85:
        return "moderate"
    return "heavy"


@app.get("/")
def index():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/graph")
def get_graph():
    network = app.state.network
    return {
        "nodes": list(network["nodes"].values()),
        "edges": list(network["edges"].values()),
        "od_pairs": OD_PAIRS,
        "models": MODEL_NAMES,
        "model_keys": list(MODEL_KEYS),
        "test_days": TEST_DAYS,
        "departure_min": DEPARTURE_START_MIN,
        "departure_max": DEPARTURE_END_MIN,
        "time_min": TIME_START_MIN,
        "time_max": TIME_END_MIN,
        "presets": PRESETS,
    }


@app.get("/api/example/four")
def four_node_example(departure: int = 425):
    if departure not in (425, 440):
        raise HTTPException(422, "Ví dụ tính tay dùng mốc 07:05 hoặc 07:20.")
    network, tables = make_four_node_example()
    route = run_shortest_path(network, "Nhà", "Trường", departure, tables, record_trace=True)
    for step in route["steps"]:
        minute = step["current_arrival_min"]
        step["example_costs"] = {k: get_travel_time(t, minute) for k, t in tables.items()}
        step["eval_time_min"] = min(445, minute)
        step["eval_time_raw"] = step["eval_time_min"]
        step["eval_time_str"] = format_minutes(step["eval_time_min"])
        for edge in step["relaxed_edges"]:
            edge["eval_time_min"] = step["eval_time_min"]
            edge["eval_time_str"] = step["eval_time_str"]
    return {
        "nodes": list(network["nodes"].values()),
        "edges": list(network["edges"].values()),
        "departure_costs": route["steps"][0]["example_costs"],
        "route": route,
    }


@app.get("/api/traffic-snapshot")
def get_traffic_snapshot(time_min: float, model: str = "linear_2phase"):
    if not TIME_START_MIN <= time_min <= TIME_END_MIN:
        raise HTTPException(422, "Giờ tra cứu phải nằm trong khoảng 06:30 – 09:00.")
    tables = _validate_model(model)
    edges_info = {}
    for edge_id, edge in app.state.network["edges"].items():
        w_free = edge["free_flow_time_min"]
        cost = get_travel_time(tables[edge_id], time_min)
        ratio = cost / w_free
        edges_info[edge_id] = {
            "travel_time_min": round(cost, 3),
            "cost_raw": cost,
            "free_flow_time_min": round(w_free, 3),
            "ratio": round(ratio, 3),
            "level": _congestion_level(ratio),
        }
    return {
        "time_min": round(float(time_min), 2),
        "time_str": format_minutes(time_min),
        "model": model,
        "edges": edges_info,
    }


@app.get("/api/route")
def get_route(start: str, goal: str, departure: float, model: str = "linear_2phase"):
    network = app.state.network
    _validate_nodes(network, start, goal)
    _validate_departure(departure)
    tables = _validate_model(model)
    return run_shortest_path(network, start, goal, departure, tables, model_key=model, record_trace=True)


@app.get("/api/compare")
def get_compare(start: str, goal: str, departure: float, day_id: int | None = None):
    network = app.state.network
    _validate_nodes(network, start, goal)
    _validate_departure(departure)
    if day_id is not None and day_id not in TEST_DAYS:
        raise HTTPException(422, "Ngày kiểm tra phải nằm trong khoảng 26 – 30.")

    days = [day_id] if day_id is not None else list(TEST_DAYS)
    test_tables = app.state.test_day_tables
    heuristic = estimate_remaining_time(network, goal)
    oracles = {
        d: run_shortest_path(network, start, goal, departure, test_tables[d], heuristics=heuristic)
        for d in days
    }
    oracle_mean = sum(oracles[d]["total_predicted_min"] for d in days) / len(days)

    rows = []
    for key in MODEL_KEYS:
        tables = app.state.models[key]["edge_tables"]
        fixed_tables = {eid: (lambda _, c=get_travel_time(tbl, departure): c) for eid, tbl in tables.items()}
        td_route = run_shortest_path(network, start, goal, departure, tables, model_key=key, heuristics=heuristic)
        fixed_route = run_shortest_path(network, start, goal, departure, fixed_tables, model_key=key, heuristics=heuristic)

        td_actual = sum(
            evaluate_route_actual_time(network, td_route["path"], departure, test_tables[d])["actual_travel_min"]
            for d in days
        ) / len(days)
        fixed_actual = sum(
            evaluate_route_actual_time(network, fixed_route["path"], departure, test_tables[d])["actual_travel_min"]
            for d in days
        ) / len(days)

        rows.append({
            "model_key": key,
            "display_name": MODEL_NAMES[key],
            "path": td_route["path"],
            "predicted_min": round(td_route["total_predicted_min"], 4),
            "arrival_str": td_route["arrival_str"],
            "actual_min": round(td_actual, 4),
            "regret_min": round(td_actual - oracle_mean, 4),
            "nodes_expanded": td_route["nodes_expanded"],
            "fixed_path": fixed_route["path"],
            "fixed_predicted_min": round(fixed_route["total_predicted_min"], 4),
            "fixed_actual_min": round(fixed_actual, 4),
            "saving_vs_fixed_min": round(fixed_actual - td_actual, 4),
            "changed_vs_fixed": td_route["path"] != fixed_route["path"],
        })

    return {
        "start": start,
        "goal": goal,
        "departure_min": float(departure),
        "departure_str": format_minutes(departure),
        "day_id": day_id,
        "days_evaluated": days,
        "models": rows,
        "oracle": {
            "actual_min": round(oracle_mean, 4),
            "path": oracles[day_id]["path"] if day_id is not None else None,
        },
    }


@app.get("/api/edge-profile/{edge_id}")
def get_edge_profile(edge_id: str):
    road = app.state.network["edges"].get(edge_id)
    if road is None:
        raise HTTPException(404, "Không tìm thấy đoạn đường.")
    history_data = app.state.edge_history[edge_id]
    predictions = {
        key: [round(float(x), 4) for x in app.state.models[key]["clean_1min_grid"][edge_id]]
        for key in MODEL_KEYS
    }
    return {
        "edge_id": edge_id,
        "u": road["u"],
        "v": road["v"],
        "road_name": road["road_name"],
        "profile_type": road["profile_type"],
        "distance_km": road["distance_km"],
        "free_flow_time_min": road["free_flow_time_min"],
        "minutes": TIME_GRID_1MIN,
        "predictions": predictions,
        "params": {k: app.state.models[k]["edge_params"][edge_id] for k in MODEL_KEYS},
        "raw_predictions": {
            k: app.state.models[k]["raw_1min_grid"][edge_id].tolist() for k in MODEL_KEYS
        },
        "clean_predictions": {
            k: app.state.models[k]["clean_1min_grid"][edge_id].tolist() for k in MODEL_KEYS
        },
        "model_names": MODEL_NAMES,
        "train_points": history_data["train_points"],
        "train_mean": history_data["train_mean"],
        "test_points": history_data["test_points"],
    }
