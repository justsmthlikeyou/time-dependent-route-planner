"""Tạo lại travel_history.csv từ bản đồ đã lưu."""

import numpy as np
import pandas as pd

from src.config import (
    ALPHA_CLIP, ALPHA_MEAN, ALPHA_STD, DATA_DIR, DAY_SHIFT_CLIP, DAY_SHIFT_STD,
    NOISE_REL_STD, NUM_DAYS, RANDOM_SEED, TIME_GRID_5MIN, get_day_split,
)
from src.graph_network import load_network
from src.travel_time import enforce_fifo


def generate_travel_history(network, seed=RANDOM_SEED):
    rng = np.random.default_rng(seed)
    minutes = np.array(TIME_GRID_5MIN, dtype=float)
    edges = sorted(network["edges"].items())
    rows = []
    for day_id in range(1, NUM_DAYS + 1):
        split = get_day_split(day_id)
        day_shift = float(np.clip(rng.normal(0.0, DAY_SHIFT_STD), *DAY_SHIFT_CLIP))
        for edge_id, edge in edges:
            free_flow = edge["free_flow_time_min"]

            # Tắc đường tăng dần quanh giờ đỉnh, rồi giảm dần.
            peak_minute = edge["peak_center_mu"] + day_shift
            peak_width = edge["peak_sigma"]
            peak_curve = np.exp(-((minutes - peak_minute) ** 2) / (2.0 * peak_width ** 2))
            peak_scale = float(np.clip(rng.normal(ALPHA_MEAN, ALPHA_STD), *ALPHA_CLIP))
            noise = rng.normal(0.0, NOISE_REL_STD * free_flow, size=len(minutes))

            delay = peak_scale * edge["peak_delay_A"] * peak_curve
            travel_times = enforce_fifo(minutes, free_flow + delay + noise, free_flow)
            for minute, travel_time in zip(TIME_GRID_5MIN, travel_times):
                rows.append({
                    "day_id": day_id,
                    "split": split,
                    "edge_id": edge_id,
                    "minute_of_day": int(minute),
                    "travel_time_min": float(travel_time),
                })
    return pd.DataFrame(rows)


def main():
    network = load_network()
    history = generate_travel_history(network)
    history.to_csv(DATA_DIR / "travel_history.csv", index=False, encoding="utf-8")


if __name__ == "__main__":
    main()
