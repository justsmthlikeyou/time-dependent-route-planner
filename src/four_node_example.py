"""Đồ thị nhỏ để đối chiếu kết quả A* với ví dụ tính tay."""

from src.graph_network import make_network
from src.travel_time import make_edge_table


def make_four_node_example():
    nodes = [
        {"node_id": "Nhà", "name": "Nhà", "x": 1.0, "y": 3.0},
        {"node_id": "Chợ", "name": "Chợ", "x": 4.5, "y": 4.5},
        {"node_id": "Hồ", "name": "Hồ", "x": 4.5, "y": 1.5},
        {"node_id": "Trường", "name": "Trường", "x": 8.5, "y": 3.0},
    ]
    edges = [
        {"edge_id": "V01", "u": "Nhà", "v": "Chợ", "free_flow_time_min": 5.0},
        {"edge_id": "V02", "u": "Chợ", "v": "Trường", "free_flow_time_min": 6.0},
        {"edge_id": "V03", "u": "Nhà", "v": "Hồ", "free_flow_time_min": 7.0},
        {"edge_id": "V04", "u": "Hồ", "v": "Trường", "free_flow_time_min": 7.0},
    ]
    tables = {
        "V01": make_edge_table([425, 445], [5, 5], 5),
        "V02": make_edge_table([425, 430, 440, 445], [6, 6, 7, 12], 6),
        "V03": make_edge_table([425, 445], [7, 7], 7),
        "V04": make_edge_table([425, 445], [7, 7], 7),
    }
    return make_network(nodes, edges), tables
