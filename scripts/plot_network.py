"""Vẽ sơ đồ bản đồ có sẵn trong data/."""

from src.config import FIGURES_DIR, OD_PAIRS
from src.graph_network import load_network


def plot_network_map(network, od_pairs=OD_PAIRS, out_path=FIGURES_DIR / "fig_network_map.png"):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.lines import Line2D

    # Vẽ sơ đồ mạng lưới 25 nút (300 DPI, nền sáng, nhãn rõ khi in trắng đen)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    plt.rcParams["font.sans-serif"] = ["DejaVu Sans", "Arial", "Segoe UI"]
    plt.rcParams["axes.unicode_minus"] = False
    fig, ax = plt.subplots(figsize=(15.2, 9.0), dpi=300)
    fig.patch.set_facecolor("white")
    ax.set_facecolor("#FAFCFF")
    ax.axvspan(0.0, 2.25, color="#F1F5F9", alpha=0.55, zorder=0)

    for x, y, text, font_size, color, background, border in [
        (1.12, 6.72, "Vùng ngoại ô Tây\n(Nhánh rìa bị A* tỉa)", 8.0, "#475569", "white", "#CBD5E1"),
        (6.85, 6.78, "Hành lang Bắc: Tuyến Vành đai / Ven hồ (ổn định, 17,0p thoáng)", 9.1, "#1E3A8A", "#EFF6FF", "#93C5FD"),
        (8.60, 5.36, "Hành lang Trung tâm (12,2p thoáng)\nNút thắt kẹt nặng nửa sau (Chợ → Trường → ĐH)", 7.6, "#991B1B", "#FEF2F2", "#FCA5A5"),
        (6.55, -0.05, "Hành lang Nam: Tuyến Bệnh viện (15,2p thoáng, kẹt vừa lệch pha sớm)", 9.1, "#92400E", "#FFFBEB", "#FCD34D"),
    ]:
        ax.text(x, y, text, ha="center", va="center", fontsize=font_size, fontweight="bold", color=color,
                bbox=dict(boxstyle="round,pad=0.24", facecolor=background, edgecolor=border, lw=0.9), zorder=2)

    edges_by_pair = {}
    rank = {"high_peak": 3, "medium_peak": 2, "low_stable": 1}
    outer_nodes = {"N01", "N02", "N03", "N04", "N08", "N22", "N24"}
    for edge in network["edges"].values():
        pair = tuple(sorted((edge["u"], edge["v"])))
        edges_by_pair.setdefault(pair, []).append(edge)
    edge_off = {
        ("N05","N06"):(-0.34,0.0), ("N05","N09"):(-0.08,0.22), ("N09","N13"):(0.0,0.20), ("N13","N18"):(0.0,0.20),
        ("N18","N23"):(0.14,0.22), ("N23","N25"):(0.34,0.0), ("N06","N11"):(0.0,0.20), ("N11","N15"):(0.0,0.20),
        ("N15","N20"):(0.0,-0.25), ("N20","N25"):(0.0,-0.25), ("N06","N07"):(-0.32,0.0), ("N07","N12"):(-0.08,-0.21),
        ("N12","N17"):(-0.18,-0.24), ("N17","N21"):(0.28,-0.22), ("N21","N25"):(0.45,-0.18), ("N14","N15"):(-0.58,0.0),
        ("N15","N16"):(0.58,0.04), ("N16","N21"):(0.08,-0.25), ("N11","N16"):(-0.30,-0.22), ("N10","N14"):(0.0,-0.22), ("N14","N19"):(-0.05,-0.24),
    }
    for key, edges in sorted(edges_by_pair.items()):
        # Màu đường theo chiều có mức tắc cao hơn.
        busiest = max(edges, key=lambda edge: (rank[edge["profile_type"]], edge["peak_delay_A"]))
        nu = network["nodes"][busiest["u"]]
        nv = network["nodes"][busiest["v"]]
        profile = busiest["profile_type"]
        if profile == "high_peak":
            ax.plot([nu["x"], nv["x"]], [nu["y"], nv["y"]], color="#FECACA", lw=8.2, solid_capstyle="round", zorder=3)
            color, lw, ls, z = "#B91C1C", 3.8, "-", 4
        elif profile == "medium_peak":
            color, lw, ls, z = "#B45309", 2.5, "--", 3
        elif key[0] in outer_nodes or key[1] in outer_nodes:
            color, lw, ls, z = "#64748B", 1.35, "-", 1
        else:
            color, lw, ls, z = "#1D4ED8", 2.0, "-", 2
        ax.plot([nu["x"], nv["x"]], [nu["y"], nv["y"]], color=color, lw=lw, ls=ls, solid_capstyle="round", zorder=z)
        if profile in ("high_peak", "medium_peak"):
            dx, dy = nv["x"] - nu["x"], nv["y"] - nu["y"]
            ax.annotate("", xy=(nu["x"] + 0.62 * dx, nu["y"] + 0.62 * dy), xytext=(nu["x"] + 0.42 * dx, nu["y"] + 0.42 * dy),
                        arrowprops=dict(arrowstyle="-|>", color=color, lw=1.3, mutation_scale=13), zorder=5)
        if key in edge_off:
            mx, my = (nu["x"] + nv["x"]) / 2.0 + edge_off[key][0], (nu["y"] + nv["y"]) / 2.0 + edge_off[key][1]
            wf = busiest["free_flow_time_min"]
            pa = busiest["peak_delay_A"]
            wf_s = f"{wf:.1f}".replace(".", ",")
            pa_s = f"{pa:.1f}".replace(".", ",")
            lbl, tc, wt, bg, ec = {"high_peak": (f"{wf_s}p (+{pa_s}p)", "#991B1B", "bold", "#FFF5F5", "#FCA5A5"),
                                   "medium_peak": (f"{wf_s}p (+{pa_s}p)", "#92400E", "bold", "#FFFDF5", "#FDE68A"),
                                   "low_stable": (f"{wf_s}p", "#1E40AF", "normal", "white", "none")}[profile]
            ax.text(mx, my, lbl, ha="center", va="center", fontsize=7.1, fontweight=wt, color=tc,
                    bbox=dict(boxstyle="round,pad=0.12", facecolor=bg, edgecolor=ec, alpha=0.92, lw=0.6), zorder=6)

    od_s = {}
    od_e = {}
    for o in od_pairs:
        od_s.setdefault(o["origin"], []).append(o["od_id"])
        od_e.setdefault(o["destination"], []).append(o["od_id"])
    zcol = {"residential":("#DCFCE7","#15803D"), "bypass":("#DBEAFE","#1D4ED8"), "market":("#FEE2E2","#B91C1C"),
            "school":("#FFEDD5","#C2410C"), "hospital":("#FEF3C7","#B45309"), "university":("#EDE9FE","#6D28D9")}
    node_lbl = {
        "N01":("KĐT Tây Bắc",0.0,0.34,"center"), "N02":("Bến xe Tây",0.0,0.34,"center"), "N03":("Làng Nghề TN",0.0,-0.34,"center"),
        "N04":("CV Tây Bắc",0.36,0.30,"left"), "N05":("Ngã tư Ven hồ Tây",-0.28,0.43,"center"), "N06":("Khu dân cư Tây",0.02,-0.44,"center"),
        "N07":("Khu đô thị Nam",0.0,-0.44,"center"), "N08":("KCN Nam",0.0,-0.33,"center"), "N09":("Hồ Điều hòa Tây",0.0,0.33,"center"),
        "N10":("Ngã tư Phố Bắc",-0.36,0.33,"center"), "N11":("Ngã tư Phố cổ",-0.36,-0.42,"center"), "N12":("Bệnh viện Đa khoa",0.02,0.34,"center"),
        "N13":("Hồ Điều hòa Đông",0.0,0.31,"center"), "N14":("Cầu Vượt Bắc",-0.12,0.34,"center"), "N15":("Chợ Trung tâm",0.42,0.33,"center"),
        "N16":("Phố Thương mại",-0.42,-0.33,"center"), "N17":("ĐL Bệnh viện",0.0,-0.33,"center"), "N18":("Vành đai Đông",0.08,0.33,"center"),
        "N19":("Khu Công nghệ Cao",0.28,-0.34,"center"), "N20":("Cổng Trường cấp 3",0.18,0.33,"center"), "N21":("Trung tâm Y tế",0.30,-0.42,"center"),
        "N22":("KDC Đông Nam",0.0,-0.32,"center"), "N23":("Ký túc xá",0.05,0.44,"center"), "N24":("Ga Đông",0.0,-0.34,"center"), "N25":("Trường ĐH Đông",0.05,0.46,"center"),
    }
    for nid in sorted(network["nodes"]):
        n = network["nodes"][nid]
        is_m = nid in ("N06", "N25")
        is_od = nid in od_s or nid in od_e
        is_p = nid in outer_nodes
        fc, ec = zcol[n["zone_type"]]
        if is_od:
            ax.scatter([n["x"]], [n["y"]], s=740 if is_m else 620, facecolors="none", edgecolors="#111827" if is_m else "#374151",
                       linewidths=2.3 if is_m else 1.7, linestyles="-" if is_m else ":", zorder=7)
        ax.scatter([n["x"]], [n["y"]], s=430 if is_m else (370 if not is_p else 320), facecolors=fc if not is_p else "#F1F5F9",
                   edgecolors=ec if not is_p else "#64748B", linewidths=1.9 if not is_p else 1.4, zorder=8)
        ax.text(n["x"], n["y"], nid, ha="center", va="center", fontsize=7.5 if not is_p else 7.1, fontweight="bold", color="#111827" if not is_p else "#334155", zorder=9)
        name, dx, dy, ha = node_lbl[nid]
        tags = ([f"Đi: {','.join(od_s[nid])}"] if nid in od_s else []) + ([f"Đích: {','.join(od_e[nid])}"] if nid in od_e else [])
        ax.text(n["x"] + dx, n["y"] + dy, name if not tags else f"{name}\n[{' | '.join(tags)}]", ha=ha, va="center",
                fontsize=7.4 if is_od else (7.1 if not is_p else 6.8), fontweight="bold" if (is_od or nid in ("N15", "N20")) else "normal",
                color="#111827" if not is_p else "#475569", bbox=dict(boxstyle="round,pad=0.14", facecolor="white", edgecolor="#CBD5E1", alpha=0.93, lw=0.55), zorder=10)

    ax.set_xlim(-0.15, 12.15)
    ax.set_ylim(-0.32, 7.10)
    ax.set_aspect("equal", adjustable="box")
    ax.set_xlabel("Tọa độ X (km)", fontsize=10.5, fontweight="bold")
    ax.set_ylabel("Tọa độ Y (km)", fontsize=10.5, fontweight="bold")
    ax.set_title("Mạng lưới giao thông mô phỏng 25 nút giao và 80 cạnh có hướng (3 hành lang cạnh tranh, vùng rìa và 4 cặp O–D)", fontsize=12.0, fontweight="bold", pad=12)
    ax.grid(True, ls=":", lw=0.65, color="#CBD5E1", alpha=0.8, zorder=0)
    handles = [
        Line2D([0], [0], color="#B91C1C", lw=3.8, ls="-", label="Nút thắt kẹt nặng (+6,5 đến +9,5p, σ = 13p)"),
        Line2D([0], [0], color="#B45309", lw=2.5, ls="--", label="Đoạn kẹt vừa (lệch pha sớm)"),
        Line2D([0], [0], color="#1D4ED8", lw=2.0, ls="-", label="Đoạn ổn định / Vành đai"),
        Line2D([0], [0], color="#64748B", lw=1.35, ls="-", label="Đường nhánh vùng rìa ngoại ô"),
        Line2D([0], [0], color="#111827", lw=2.2, ls="-", marker="o", mfc="#DCFCE7", mec="#111827", ms=9, label="Đầu–cuối O–D chính (OD1: N06 → N25, viền liền đậm)"),
        Line2D([0], [0], color="#374151", lw=1.7, ls=":", marker="o", mfc="#F3F4F6", mec="#374151", ms=8, label="Đầu–cuối O–D phụ (OD2, OD3, OD4, viền chấm)"),
    ]
    ax.legend(handles=handles, loc="upper center", bbox_to_anchor=(0.5, -0.09), ncol=2, frameon=True, facecolor="white", edgecolor="#CBD5E1", fontsize=8.3)
    od_line = "   |   ".join(f"{o['od_id']}: {o['origin']} → {o['destination']}" for o in od_pairs)
    fig.text(0.5, 0.014, f"4 cặp O–D khóa cứng:  {od_line}   (Nhãn cạnh: đường vắng (+độ trễ đỉnh); tên đầy đủ 25 nút lưu trong data/nodes.csv)",
             ha="center", va="center", fontsize=8.2, color="#374151", bbox=dict(boxstyle="round,pad=0.28", facecolor="#F8FAFC", edgecolor="#CBD5E1", lw=0.8))
    fig.subplots_adjust(left=0.05, right=0.985, top=0.94, bottom=0.22)
    fig.savefig(out_path, dpi=300, facecolor="white")
    plt.close(fig)
    return out_path


if __name__ == "__main__":
    plot_network_map(load_network())
