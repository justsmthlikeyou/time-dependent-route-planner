"""Ghi các bước tìm đường để web demo phát lại."""

from src.config import TIME_END_MIN, TIME_START_MIN, format_minutes


class RouteTrace:
    def __init__(self, network, departure):
        self.network = network
        self.departure = departure
        self.closed_nodes = {}
        self.examined_edges = []
        self.steps = []
        self.priorities = {}
        self.previous_parents = {}

    def record_edge(self, source, edge, cost, old_g, new_g, h, status):
        self.examined_edges.append((source, edge, cost, old_g, new_g, h, status))

    def record_step(self, action, node, g, h, f, best_cost, parents, heuristic):
        if action != "init":
            self.closed_nodes[node] = None
            self.priorities.pop(node, None)
        else:
            self.priorities[node] = (f, h, node)

        index = len(self.steps)
        name = self.network["nodes"][node]["name"]
        arrival = self.departure + g
        eval_time = min(max(arrival, float(TIME_START_MIN)), float(TIME_END_MIN))
        departure_label = format_minutes(self.departure)
        arrival_label = format_minutes(arrival)
        eval_label = format_minutes(eval_time)
        relaxed = self._format_edges(eval_time, eval_label)
        self.previous_parents = dict(parents)

        if action == "init":
            explanation = f"Xuất phát từ {name} lúc {departure_label}."
        elif action == "goal_reached":
            explanation = f"Đến {name} lúc {arrival_label}."
        else:
            explanation = f"Xét các đoạn nối từ {name} theo giờ {eval_label}."

        self.steps.append({
            "step_idx": index,
            "action": action,
            "current_node": node,
            "current_name": name,
            "current_g": round(g, 4),
            "current_h": round(h, 4),
            "current_f": round(f, 4),
            "departure_min": round(self.departure, 4),
            "departure_str": departure_label,
            "current_arrival_min": round(arrival, 4),
            "current_arrival_raw": arrival,
            "current_arrival_str": arrival_label,
            "eval_time_min": round(eval_time, 4),
            "eval_time_raw": eval_time,
            "eval_time_str": eval_label,
            "open_set": self._open_snapshot(best_cost, heuristic, parents),
            "closed_set": list(self.closed_nodes),
            "relaxed_edges": relaxed,
            "parents": dict(parents),
            "explanation": explanation,
        })
        self.examined_edges.clear()

    def _open_snapshot(self, best_cost, heuristic, parents):
        # Mỗi nút còn mở xuất hiện một lần với chi phí tốt nhất hiện tại.
        open_nodes = [node for node in best_cost if node not in self.closed_nodes]
        open_nodes.sort(key=lambda node: (best_cost[node] + heuristic[node], heuristic[node], node))
        rows = []
        for node in open_nodes:
            g = best_cost[node]
            h = heuristic[node]
            arrival = self.departure + g
            rows.append({
                "node": node,
                "name": self.network["nodes"][node]["name"],
                "g": round(g, 4),
                "h": round(h, 4),
                "f": round(g + h, 4),
                "priority_raw": {"f": g + h, "h": h},
                "arrival_min": round(arrival, 4),
                "arrival_str": format_minutes(arrival),
                "parent": parents.get(node),
            })
        return rows

    def _format_edges(self, eval_time, eval_label):
        rows = []
        for source, edge, cost, old_g, new_g, h, status in self.examined_edges:
            free_flow = edge["free_flow_time_min"]
            # Phát lại quyết định của bộ tìm kiếm, không so sánh lại các số đã làm tròn.
            target = edge["v"]
            old_parent = self.previous_parents.get(target)
            if status in {"pushed", "updated"}:
                self.priorities[target] = (new_g + h, h, target)
                self.previous_parents[target] = source
            rows.append({
                "previous_parent": old_parent,
                "open_after_ids": sorted(self.priorities, key=self.priorities.get),
                "priority_raw": {"f": new_g + h, "h": h},
                "cost_raw": cost,
                "u": source,
                "v": edge["v"],
                "edge_id": edge["edge_id"],
                "eval_time_min": round(eval_time, 4),
                "eval_time_str": eval_label,
                "edge_cost": round(cost, 4),
                "free_flow": round(free_flow, 4),
                "congestion_ratio": round(cost / free_flow, 4),
                "old_g": None if old_g is None else round(old_g, 4),
                "tentative_g": round(new_g, 4),
                "h_v": round(h, 4),
                "new_f": round(new_g + h, 4),
                "status": status,
            })
        return rows

