"""Huấn luyện hồi quy tuyến tính cho thời gian đi qua từng đoạn đường."""

import numpy as np
from sklearn.linear_model import LinearRegression

from src.config import DATA_DIR, MODEL_KEYS, MODEL_NAMES, TIME_GRID_1MIN, TRAIN_DAYS, VAL_DAYS
from src.travel_time import enforce_fifo, get_travel_time, make_edge_table


def train_line(t, y):
    """Học một đường thẳng và trả về hệ số góc, hệ số chặn theo đơn vị phút."""
    t = np.array(t, dtype=float)
    y = np.array(y, dtype=float)
    t_mean = float(np.mean(t))
    t_std = float(np.std(t))
    if t_std == 0.0:
        return 0.0, float(np.mean(y))

    # Chuẩn hóa giờ vào cạnh trước khi chạy gradient descent.
    x = (t - t_mean) / t_std
    a = 0.0
    b = 1.0
    learning_rate = 0.2
    for _ in range(200):
        y_pred = a + b * x
        error = y_pred - y
        grad_a = np.mean(error)
        grad_b = np.mean(x * error)
        a = a - learning_rate * grad_a
        b = b - learning_rate * grad_b

    # Đổi y = a + b*x về công thức dùng trực tiếp giờ vào cạnh t.
    slope = float(b / t_std)
    intercept = float(a - slope * t_mean)
    return slope, intercept


def make_hyperplane_features(t):
    minutes = np.array(t, dtype=float).ravel()
    features = [(minutes - 390.0) / 150.0]
    for peak_minute in (435.0, 450.0, 465.0, 480.0):
        distance_to_peak = minutes - peak_minute
        peak_feature = np.exp(-(distance_to_peak ** 2) / (2.0 * 15.0 ** 2))
        features.append(peak_feature)
    return np.column_stack(features)


def _train_edge(model_key, minutes, actual_times, minute_grid):
    if model_key == "linear_single":
        slope, intercept = train_line(minutes, actual_times)
        predictions = slope * minute_grid + intercept
        return predictions, {"a": slope, "b": intercept}

    if model_key == "linear_2phase":
        time_slots = sorted(set(minutes.tolist()))
        averages = [np.mean(actual_times[minutes == minute]) for minute in time_slots]
        peak_index = int(np.argmax(averages))
        # Chừa ít nhất một mốc ở mỗi bên đỉnh khi có đủ dữ liệu.
        if len(time_slots) >= 3:
            peak_index = min(max(peak_index, 1), len(time_slots) - 2)
        t_peak = time_slots[peak_index]

        before_peak = minutes <= t_peak
        after_peak = minutes >= t_peak
        a1, b1 = train_line(minutes[before_peak], actual_times[before_peak])
        a2, b2 = train_line(minutes[after_peak], actual_times[after_peak])
        rising_line = a1 * minute_grid + b1
        falling_line = a2 * minute_grid + b2
        predictions = np.where(minute_grid <= t_peak, rising_line, falling_line)
        return predictions, {"t_peak": float(t_peak), "a1": a1, "b1": b1, "a2": a2, "b2": b2}

    if model_key == "linear_hyperplane":
        model = LinearRegression()
        model.fit(make_hyperplane_features(minutes), actual_times)
        predictions = model.predict(make_hyperplane_features(minute_grid))
        return predictions, {"intercept": float(model.intercept_), "coef": model.coef_.tolist()}

    raise ValueError(f"Mô hình không hợp lệ: {model_key}")


def train_single_model(network, train_df, model_key):
    # Huấn luyện từng cạnh, rồi chặn chi phí theo đường vắng và bảo đảm FIFO.
    t_grid = np.array(TIME_GRID_1MIN, dtype=float)
    rows_by_edge = {edge_id: rows for edge_id, rows in train_df.groupby("edge_id", sort=False)}
    edge_tables = {}
    raw_grid = {}
    clean_grid = {}
    edge_params = {}
    raw_below_ff = 0
    raw_fifo_viol = 0
    post_fifo_viol = 0
    max_adj = 0.0

    for edge_id, edge in sorted(network["edges"].items()):
        rows = rows_by_edge[edge_id]
        minutes = rows["minute_of_day"].to_numpy(dtype=float)
        actual_times = rows["travel_time_min"].to_numpy(dtype=float)
        w_free = edge["free_flow_time_min"]

        raw_1min, params = _train_edge(model_key, minutes, actual_times, t_grid)
        clean_1min = enforce_fifo(t_grid, raw_1min, w_free)
        raw_grid[edge_id] = raw_1min
        clean_grid[edge_id] = clean_1min
        edge_params[edge_id] = params
        edge_tables[edge_id] = make_edge_table(t_grid, clean_1min, w_free)

        # Các số đếm dùng khi so sánh dự đoán trước và sau hậu xử lý.
        raw_below_ff += int(np.sum(raw_1min < w_free - 1e-12))
        raw_fifo_viol += int(np.sum(np.diff(t_grid + raw_1min) < -1e-12))
        post_fifo_viol += int(np.sum(np.diff(t_grid + clean_1min) < -1e-12))
        max_adj = max(max_adj, float(np.max(np.abs(clean_1min - raw_1min))))

    return {
        "model_key": model_key,
        "display_name": MODEL_NAMES[model_key],
        "edge_tables": edge_tables,
        "raw_1min_grid": raw_grid,
        "clean_1min_grid": clean_grid,
        "edge_params": edge_params,
        "raw_below_free_flow_count": raw_below_ff,
        "raw_fifo_violations": raw_fifo_viol,
        "post_fifo_violations": post_fifo_viol,
        "max_fifo_adjustment_min": max_adj,
    }


def predict_edge(trained_model, edge_id, t):
    return get_travel_time(trained_model["edge_tables"][edge_id], t)


def evaluate_model(trained_model, eval_df, network):
    rows_by_edge = {edge_id: rows for edge_id, rows in eval_df.groupby("edge_id", sort=False)}
    raw_errors = []
    clean_errors = []
    edge_r2 = []
    undefined_r2 = 0

    for edge_id in sorted(network["edges"]):
        rows = rows_by_edge.get(edge_id)
        if rows is None or rows.empty:
            continue
        minutes = rows["minute_of_day"].to_numpy(dtype=float)
        actual_times = rows["travel_time_min"].to_numpy(dtype=float)
        raw_prediction = np.interp(minutes, TIME_GRID_1MIN, trained_model["raw_1min_grid"][edge_id])
        table = trained_model["edge_tables"][edge_id]
        # Một giờ có thể lặp lại qua nhiều ngày, nên chỉ tra mỗi giờ một lần.
        unique_minutes, minute_index = np.unique(minutes, return_inverse=True)
        predicted_at_minute = np.array([get_travel_time(table, minute) for minute in unique_minutes])
        clean_prediction = predicted_at_minute[minute_index]

        error = actual_times - clean_prediction
        raw_errors.append(actual_times - raw_prediction)
        clean_errors.append(error)

        total_variation = float(np.sum((actual_times - np.mean(actual_times)) ** 2))
        if total_variation <= 1e-15:
            undefined_r2 += 1
        else:
            squared_error = float(np.sum(error ** 2))
            edge_r2.append(1.0 - squared_error / total_variation)

    raw_errors = np.concatenate(raw_errors)
    clean_errors = np.concatenate(clean_errors)
    total_pairs = (len(TIME_GRID_1MIN) - 1) * len(network["edges"])
    return {
        "model_key": trained_model["model_key"],
        "display_name": trained_model["display_name"],
        "mae_before_fifo": float(np.mean(np.abs(raw_errors))),
        "mae_after_fifo": float(np.mean(np.abs(clean_errors))),
        "rmse_after_fifo": float(np.sqrt(np.mean(clean_errors ** 2))),
        "mean_per_edge_r2_after_fifo": float(np.mean(edge_r2)) if edge_r2 else float("nan"),
        "valid_r2_edges": len(edge_r2),
        "undefined_r2_edges": undefined_r2,
        "raw_fifo_violations": trained_model["raw_fifo_violations"],
        "raw_fifo_rate_pct": 100.0 * trained_model["raw_fifo_violations"] / total_pairs,
        "post_fifo_violations": trained_model["post_fifo_violations"],
        "raw_below_free_flow_count": trained_model["raw_below_free_flow_count"],
        "max_fifo_adjustment_min": trained_model["max_fifo_adjustment_min"],
    }


def train_all_models(network, history_df):
    # Dùng ngày 1–20 để học và ngày 21–25 để chấm validation.
    train_df = history_df[history_df["split"] == "train"]
    val_df = history_df[history_df["split"] == "val"]
    train_days = set(train_df["day_id"].astype(int).unique())
    val_days = set(val_df["day_id"].astype(int).unique())
    if not train_days.issubset(set(TRAIN_DAYS)) or not val_days.issubset(set(VAL_DAYS)):
        raise ValueError("Tập train/val có day_id nằm ngoài phạm vi quy định")
    models = {}
    val_metrics = {}
    for key in MODEL_KEYS:
        model = train_single_model(network, train_df, key)
        models[key] = model
        val_metrics[key] = evaluate_model(model, val_df, network)
    return {"models": models, "val_metrics": val_metrics}


def main():
    import pandas as pd

    history = pd.read_csv(DATA_DIR / "travel_history.csv")
    edges = pd.read_csv(DATA_DIR / "edges.csv", usecols=["edge_id", "free_flow_time_min"])
    network = {"edges": edges.set_index("edge_id").to_dict("index")}
    result = train_all_models(network, history)
    for key, metrics in result["val_metrics"].items():
        print(f"{key}: MAE validation = {metrics['mae_after_fifo']:.4f} min")


if __name__ == "__main__":
    main()
