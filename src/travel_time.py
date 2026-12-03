"""Bảng thời gian đi qua cạnh, dùng chung cho dữ liệu và dự báo."""

import numpy as np


def enforce_fifo(times, raw_times, w_free):
    # Chặn dưới theo đường vắng, rồi giữ giờ ra của xe sau ít nhất bằng xe trước.
    times = np.array(times, dtype=float)
    travel_times = np.maximum(float(w_free), np.array(raw_times, dtype=float))
    arrivals = times + travel_times
    for i in range(1, len(arrivals)):
        arrivals[i] = max(arrivals[i], arrivals[i - 1])

    clean_times = np.maximum(float(w_free), arrivals - times)
    for i in range(1, len(clean_times)):
        previous_arrival = times[i - 1] + clean_times[i - 1]
        if times[i] + clean_times[i] < previous_arrival:
            clean_times[i] = previous_arrival - times[i] + 1e-12
    return clean_times


def make_edge_table(times, travel_times, w_free):
    times = np.array(times, dtype=float)
    travel_times = np.maximum(float(w_free), np.array(travel_times, dtype=float))
    return {
        "times": times,
        "travel_times": travel_times,
        "arrivals": times + travel_times,
        "w_free": float(w_free),
    }


def get_arrival_time(table, t):
    # Nội suy giờ ra giữa hai mốc. Ngoài khung giờ, dùng chi phí tại biên.
    t = float(t)
    times = table["times"]
    travel_times = table["travel_times"]
    if t <= times[0]:
        return t + float(travel_times[0])
    if t >= times[-1]:
        return t + float(travel_times[-1])
    arrival = float(np.interp(t, times, table["arrivals"]))
    return max(arrival, t + table["w_free"])


def get_travel_time(table, t):
    t = float(t)
    times = table["times"]
    if t <= times[0]:
        return float(table["travel_times"][0])
    if t >= times[-1]:
        return float(table["travel_times"][-1])
    return max(table["w_free"], get_arrival_time(table, t) - t)


def edge_cost(entry, t):
    """Tra bảng thời gian hoặc gọi hàm chi phí dùng cho dữ liệu kiểm chứng."""
    if isinstance(entry, dict):
        return get_travel_time(entry, t)
    return float(entry(t))
