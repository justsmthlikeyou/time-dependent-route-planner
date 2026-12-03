"""A* với thời gian đi qua mỗi cạnh phụ thuộc vào giờ đến cạnh đó."""

import heapq
import math
import time

from src.config import TIME_END_MIN, format_minutes
from src.graph_network import get_edge_by_uv
from src.travel_time import edge_cost

EPS = 1e-12


def _straight_line(a, b):
    dx = a["x"] - b["x"]
    dy = a["y"] - b["y"]
    return math.hypot(dx, dy)


def estimate_remaining_time(network, goal):
    nodes = network["nodes"]
    target = nodes[goal]
    if any("x" not in node or "y" not in node for node in nodes.values()):
        return dict.fromkeys(nodes, 0.0)

    # Lấy số phút/km nhỏ nhất để h là cận dưới của thời gian còn lại.
    rates = []
    for edge in network["edges"].values():
        distance = _straight_line(nodes[edge["u"]], nodes[edge["v"]])
        if distance > 0.0:
            rates.append(edge["free_flow_time_min"] / distance)
    min_minutes_per_km = min(rates, default=0.0)
    return {node_id: min_minutes_per_km * _straight_line(node, target) for node_id, node in nodes.items()}


def _search(network, start, goal, departure, edge_tables, heuristic, trace):
    best_cost = {start: 0.0}
    parents = {}
    closed = set()
    start_h = heuristic[start]
    # Hàng đợi xếp theo f = g + h. Nếu bằng f thì xét h và mã nút.
    queue = [(start_h, start_h, start, 0.0)]
    nodes_expanded = 0
    overflow_count = 0

    if trace is not None:
        trace.record_step("init", start, 0.0, start_h, start_h, best_cost, parents, heuristic)

    while queue:
        f, h, node, g = heapq.heappop(queue)
        if node in closed or g > best_cost[node] + EPS:
            continue

        closed.add(node)
        if node == goal:
            if trace is not None:
                trace.record_step("goal_reached", node, g, h, f, best_cost, parents, heuristic)
            break

        # g là số phút đã đi. Cộng giờ xuất phát để biết lúc xe vào cạnh tiếp theo.
        arrival = departure + g
        nodes_expanded += 1
        for edge in network["adj"][node]:
            neighbor = edge["v"]
            already_closed = neighbor in closed
            if already_closed and trace is None:
                continue

            travel_time = edge_cost(edge_tables[edge["edge_id"]], arrival)
            new_g = g + travel_time
            old_g = best_cost.get(neighbor)
            neighbor_h = heuristic[neighbor]

            if already_closed:
                status = "skipped_closed"
            else:
                if arrival > TIME_END_MIN + EPS:
                    overflow_count += 1
                if old_g is None or new_g < old_g - EPS:
                    best_cost[neighbor] = new_g
                    parents[neighbor] = node
                    new_f = new_g + neighbor_h
                    heapq.heappush(queue, (new_f, neighbor_h, neighbor, new_g))
                    status = "pushed" if old_g is None else "updated"
                else:
                    status = "skipped_worse"

            if trace is not None:
                trace.record_edge(node, edge, travel_time, old_g, new_g, neighbor_h, status)

        if trace is not None:
            trace.record_step("pop", node, g, h, f, best_cost, parents, heuristic)

    return best_cost, parents, nodes_expanded, overflow_count


def run_shortest_path(
    network, start, goal, departure_min, edge_tables, *,
    model_key="custom", record_trace=False, heuristics=None,
):
    """Tìm tuyến bằng A* và ghi từng bước khi cần chạy demo."""
    if start not in network["nodes"] or goal not in network["nodes"]:
        raise ValueError("Tham số đầu vào không hợp lệ")
    started = time.perf_counter()
    departure = float(departure_min)
    heuristic = estimate_remaining_time(network, goal) if heuristics is None else heuristics

    trace = None
    if record_trace:
        from web.route_trace import RouteTrace

        trace = RouteTrace(network, departure)
    best_cost, parents, nodes_expanded, overflow_count = _search(
        network, start, goal, departure, edge_tables, heuristic, trace
    )

    path = []
    edge_ids = []
    total_predicted = None
    arrival = None
    found = goal in best_cost
    if found:
        node = goal
        path.append(node)
        while node != start:
            node = parents[node]
            path.append(node)
        path.reverse()
        edge_ids = [get_edge_by_uv(network, u, v)["edge_id"] for u, v in zip(path, path[1:])]
        total_predicted = best_cost[goal]
        arrival = departure + total_predicted

    return {
        "algorithm": "td_astar",
        "algorithm_display": "TD-A*",
        "model": model_key,
        "start": start,
        "goal": goal,
        "departure_min": departure,
        "departure_str": format_minutes(departure),
        "found": found,
        "path": path,
        "edge_ids": edge_ids,
        "total_predicted_min": total_predicted,
        "arrival_min": arrival,
        "arrival_str": "" if arrival is None else format_minutes(arrival),
        "nodes_expanded": nodes_expanded,
        "nodes_expanded_rule": "valid_pops_excluding_goal",
        "overflow_after_0900_count": overflow_count,
        "runtime_ms": round((time.perf_counter() - started) * 1000.0, 4),
        "heuristics": {node: round(h, 4) if math.isfinite(h) else None for node, h in sorted(heuristic.items())},
        "steps": [] if trace is None else trace.steps,
    }
