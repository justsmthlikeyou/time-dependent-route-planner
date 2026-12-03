"""Đọc bản đồ từ nodes.csv và edges.csv."""

from csv import DictReader

from src.config import DATA_DIR


def _read_rows(file_path, numeric_columns):
    with file_path.open(encoding="utf-8-sig", newline="") as file:
        rows = list(DictReader(file))
    for row in rows:
        for column in numeric_columns:
            row[column] = float(row[column])
    return rows


def make_network(node_rows, edge_rows):
    nodes = {row["node_id"]: row for row in node_rows}
    edges = {row["edge_id"]: row for row in edge_rows}
    neighbors = {node_id: [] for node_id in nodes}
    for edge in edges.values():
        neighbors[edge["u"]].append(edge)
    return {"nodes": nodes, "edges": edges, "adj": neighbors}


def load_network(data_dir=DATA_DIR):
    nodes = _read_rows(data_dir / "nodes.csv", ("x", "y"))
    edges = _read_rows(
        data_dir / "edges.csv",
        ("distance_km", "free_flow_speed_kmh", "free_flow_time_min",
         "peak_delay_A", "peak_center_mu", "peak_sigma"),
    )
    return make_network(nodes, edges)


def get_edge_by_uv(network, u, v):
    for edge in network["adj"].get(u, []):
        if edge["v"] == v:
            return edge
    raise KeyError(f"Không tìm thấy cạnh {u} → {v}")
