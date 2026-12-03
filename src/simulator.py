"""Lập bảng thời gian theo ngày và chấm tuyến đường trong thực nghiệm."""

from src.config import TIME_END_MIN, TIME_START_MIN, format_minutes
from src.graph_network import get_edge_by_uv
from src.travel_time import edge_cost, make_edge_table


def build_day_tables(network, history_df, day_id):
    day_rows = history_df[history_df["day_id"] == day_id]
    tables = {}
    for edge_id, rows in day_rows.groupby("edge_id", sort=False):
        rows = rows.sort_values("minute_of_day")
        free_flow = network["edges"][edge_id]["free_flow_time_min"]
        tables[edge_id] = make_edge_table(
            rows["minute_of_day"].to_numpy(),
            rows["travel_time_min"].to_numpy(),
            free_flow,
        )
    return tables


def evaluate_route_actual_time(network, path, departure_min, gt_tables):
    # Mô phỏng lần lượt từng cạnh bằng bảng thời gian của ngày kiểm tra.
    departure = float(departure_min)
    entry = departure
    overflow = 0
    edge_ids = []
    logs = []
    for u, v in zip(path, path[1:]):
        edge_id = get_edge_by_uv(network, u, v)["edge_id"]
        edge_ids.append(edge_id)
        after_end = entry > TIME_END_MIN + 1e-12
        if after_end:
            overflow += 1
        travel_time = edge_cost(gt_tables[edge_id], entry)
        evaluation_time = min(max(entry, float(TIME_START_MIN)), float(TIME_END_MIN))
        exit_time = entry + travel_time
        logs.append({
            "edge_id": edge_id,
            "u": u,
            "v": v,
            "entry_min": round(entry, 4),
            "entry_str": format_minutes(entry),
            "eval_time_min": round(evaluation_time, 4),
            "eval_time_str": format_minutes(evaluation_time),
            "travel_time_min": round(travel_time, 4),
            "exit_min": round(exit_time, 4),
            "exit_str": format_minutes(exit_time),
            "overflow_after_0900": after_end,
        })
        entry = exit_time
    return {
        "path": list(path),
        "edge_ids": edge_ids,
        "departure_min": departure,
        "departure_str": format_minutes(departure),
        "arrival_min": entry,
        "arrival_str": format_minutes(entry),
        "actual_travel_min": entry - departure,
        "overflow_after_0900_count": overflow,
        "segment_logs": logs,
    }
