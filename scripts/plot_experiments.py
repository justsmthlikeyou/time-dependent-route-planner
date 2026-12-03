"""Vẽ hình báo cáo từ bảng và dự đoán của lần chạy thực nghiệm."""

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.ticker import FuncFormatter

from scripts.plot_network import plot_network_map
from src.config import MODEL_NAMES, TIME_GRID_1MIN, TIME_WINDOW_LABELS_VI, format_minutes


def save_figure(fig, path):
    fig.savefig(path, dpi=300, facecolor="white")
    plt.close(fig)


def label_time_axis(ax, ylabel):
    ax.set_xlabel("Giờ vào đoạn đường")
    ax.set_ylabel(ylabel)
    ax.xaxis.set_major_formatter(FuncFormatter(lambda value, _: format_minutes(value)))
    ax.grid(axis="y", alpha=0.25)


def plot_profiles(network, history, path):
    fig, ax = plt.subplots(figsize=(8, 4.5), layout="constrained")
    for edge_id in ("E01", "E17", "E20"):
        rows = history[(history["edge_id"] == edge_id) & (history["split"] == "train")]
        profile = rows.groupby("minute_of_day")["travel_time_min"].mean()
        label = f"{edge_id}: {network['edges'][edge_id]['road_name']}"
        ax.plot(profile.index, profile.values, label=label)
    ax.set_title("Hồ sơ giao thông mô phỏng trên tập Train")
    label_time_axis(ax, "Thời gian đi qua cạnh (phút)")
    ax.legend()
    save_figure(fig, path)


def plot_predictions(network, history, models, path):
    edge_id = "E17"
    fig, ax = plt.subplots(figsize=(8, 4.5), layout="constrained")
    rows = history[(history["edge_id"] == edge_id) & (history["split"] == "test")]
    ax.scatter(rows["minute_of_day"], rows["travel_time_min"], s=13, alpha=0.25,
               color="black", label="Mẫu Test")
    for key, model in models.items():
        ax.plot(TIME_GRID_1MIN, model["clean_1min_grid"][edge_id], label=MODEL_NAMES[key])
    ax.set_title(f"Dự đoán trên đoạn {edge_id}: {network['edges'][edge_id]['road_name']}")
    label_time_axis(ax, "Thời gian đi qua cạnh (phút)")
    ax.legend()
    save_figure(fig, path)


def plot_routing(routes, path):
    fig = plt.figure(figsize=(11.2, 7.6), layout="constrained")
    grid = fig.add_gridspec(2, 2, height_ratios=[1.05, 1.0])
    ax_two = fig.add_subplot(grid[0, 0])
    ax_hyp = fig.add_subplot(grid[0, 1], sharey=ax_two)
    ax_nodes = fig.add_subplot(grid[1, :])

    windows = list(TIME_WINDOW_LABELS_VI)
    x = np.arange(len(windows))
    width = 0.24
    labels = ["Thấp điểm", "Tăng tắc", "Cao điểm", "Giảm tắc"]

    top_time = 0.0
    for ax, model_key, title in [
        (ax_two, "linear_2phase", "Thời gian đi: Đường thẳng 2 pha"),
        (ax_hyp, "linear_hyperplane", "Thời gian đi: Siêu phẳng đa biến"),
    ]:
        rows = routes[routes["model_key"] == model_key]
        means = rows.groupby("time_window").mean(numeric_only=True).reindex(windows)
        ax.bar(x - width, means["td_actual_min"], width, label="Theo giờ đến")
        ax.bar(x, means["fixed_actual_min"], width, label="Cố định tại giờ đi")
        ax.bar(x + width, means["oracle_actual_min"], width, label="Oracle")
        top_time = max(top_time, float(means[["td_actual_min", "fixed_actual_min", "oracle_actual_min"]].max().max()))
        ax.set_xticks(x, labels)
        ax.set_title(title)
        ax.grid(axis="y", alpha=0.25)
        ax.set_axisbelow(True)

    ax_two.set_ylabel("Thời gian đi trung bình (phút)")
    ax_two.set_ylim(0, top_time * 1.24)
    handles, leg_labels = ax_two.get_legend_handles_labels()
    ax_two.legend(handles, leg_labels, loc="upper left", ncol=3, frameon=True, framealpha=0.95, fontsize=8.5)

    queries = routes.drop_duplicates(["model_key", "od_id", "departure_min"])
    nodes = queries.groupby("model_key", sort=False)[["td_nodes_expanded", "zero_heuristic_nodes_expanded"]].sum()
    x_n = np.arange(len(nodes))
    w_n = 0.28
    ax_nodes.bar(x_n - w_n / 2, nodes["td_nodes_expanded"], w_n, label="Có ước lượng")
    ax_nodes.bar(x_n + w_n / 2, nodes["zero_heuristic_nodes_expanded"], w_n, label="h = 0")
    max_nodes = float(nodes[["td_nodes_expanded", "zero_heuristic_nodes_expanded"]].max().max())
    ax_nodes.set_ylim(0, max_nodes * 1.24)
    for idx, (_, row) in enumerate(nodes.iterrows()):
        with_h = row["td_nodes_expanded"]
        without_h = row["zero_heuristic_nodes_expanded"]
        pct = 100.0 * (without_h - with_h) / without_h
        pct_vi = f"{pct:.1f}".replace(".", ",")
        ax_nodes.text(idx, max(with_h, without_h) + max_nodes * 0.03, f"Giảm {pct_vi}%", ha="center", va="bottom", fontsize=9.5, fontweight="bold")
    ax_nodes.set_xticks(x_n, ["Đường thẳng đơn", "Đường thẳng 2 pha", "Siêu phẳng đa biến"])
    ax_nodes.set_ylabel("Tổng số nút mở rộng")
    ax_nodes.set_title("Tổng số nút mở rộng trên 56 truy vấn mỗi mô hình")
    ax_nodes.legend(loc="upper right", ncol=2, frameon=True, framealpha=0.95)
    ax_nodes.grid(axis="y", alpha=0.25)
    ax_nodes.set_axisbelow(True)
    save_figure(fig, path)


def plot_fifo(model, path):
    # Chọn chỗ giảm giờ ra mạnh nhất trên dự đoán thô của mô hình hai pha.
    grid = np.array(TIME_GRID_1MIN)
    raw = model["raw_1min_grid"]
    edge_id = min(raw, key=lambda edge: np.diff(grid + raw[edge]).min())
    raw_arrival = grid + raw[edge_id]
    clean_arrival = grid + model["clean_1min_grid"][edge_id]
    drop_at = int(np.argmin(np.diff(raw_arrival)))
    window = slice(max(0, drop_at - 6), drop_at + 8)

    fig, ax = plt.subplots(figsize=(8, 4.5), layout="constrained")
    ax.plot(grid[window], raw_arrival[window], "o-", label="Trước hậu xử lý")
    ax.plot(grid[window], clean_arrival[window], "s--", label="Sau hậu xử lý")
    ax.set_title(f"Hậu xử lý FIFO trên đoạn {edge_id}")
    label_time_axis(ax, "Giờ ra dự đoán")
    ax.yaxis.set_major_formatter(FuncFormatter(lambda value, _: format_minutes(value)))
    ax.legend()
    save_figure(fig, path)


def plot_experiments(network, history, models, routes, figure_dir):
    figure_dir.mkdir(parents=True, exist_ok=True)
    network_map = figure_dir / "fig_network_map.png"
    if not network_map.exists():
        plot_network_map(network, out_path=network_map)
    plot_profiles(network, history, figure_dir / "fig_edge_profiles_sim.png")
    plot_predictions(network, history, models, figure_dir / "fig_ml_predictions.png")
    plot_routing(routes, figure_dir / "fig_routing_comparison.png")
    plot_fifo(models["linear_2phase"], figure_dir / "fig_fifo_effect.png")
