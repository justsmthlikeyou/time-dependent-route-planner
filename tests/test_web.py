"""Kiểm thử API và giao diện ngoại tuyến của Web Demo (web/app.py)."""

import json
import re
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import pandas as pd
import pytest

ROOT_DIR = Path(__file__).resolve().parent.parent


def _free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _get(base_url, path):
    try:
        with urllib.request.urlopen(base_url + path, timeout=5) as resp:
            return resp.status, resp.read().decode("utf-8")
    except urllib.error.HTTPError as err:
        return err.code, err.read().decode("utf-8")


@pytest.fixture(scope="module")
def web_server():
    port = _free_port()
    base_url = f"http://127.0.0.1:{port}"
    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "web.app:app", "--host", "127.0.0.1", "--port", str(port), "--log-level", "warning"],
        cwd=ROOT_DIR,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
    )
    try:
        for _ in range(100):
            try:
                status, _ = _get(base_url, "/api/graph")
                if status == 200:
                    break
            except Exception:
                time.sleep(0.1)
        else:
            stderr = proc.stderr.read() if proc.stderr else ""
            pytest.fail(f"Web server không khởi động kịp: {stderr}")
        yield base_url
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)


def test_static_and_docs_disabled(web_server):
    for path in ("/", "/static/style.css", "/static/app.js"):
        status, body = _get(web_server, path)
        assert status == 200
        cleaned = body.replace("http://www.w3.org/2000/svg", "")
        assert not re.search(r"https?://", cleaned), f"Phát hiện URL ngoài trong {path}"

    status, _ = _get(web_server, "/docs")
    assert status == 404


def test_api_graph(web_server):
    status, body = _get(web_server, "/api/graph")
    assert status == 200
    data = json.loads(body)
    assert len(data["nodes"]) == 25
    assert len(data["edges"]) == 80
    assert len(data["od_pairs"]) == 4
    assert len(data["presets"]) == 3
    assert set(data["models"]) == {"linear_single", "linear_2phase", "linear_hyperplane"}
    assert data["test_days"] == [26, 27, 28, 29, 30]


def test_api_traffic_snapshot_and_validation(web_server):
    status_off, body_off = _get(web_server, "/api/traffic-snapshot?time_min=400&model=linear_2phase")
    status_peak, body_peak = _get(web_server, "/api/traffic-snapshot?time_min=460&model=linear_2phase")
    status_hyp, body_hyp = _get(web_server, "/api/traffic-snapshot?time_min=460&model=linear_hyperplane")
    assert status_off == 200 and status_peak == 200 and status_hyp == 200

    off_data = json.loads(body_off)
    peak_data = json.loads(body_peak)
    hyp_data = json.loads(body_hyp)
    assert len(off_data["edges"]) == 80
    assert off_data["edges"]["E17"]["level"] == "free"
    assert peak_data["edges"]["E17"]["level"] == "heavy"
    assert hyp_data["edges"]["E17"]["level"] == "heavy"

    for bad_path in (
        "/api/traffic-snapshot?time_min=380&model=linear_2phase",
        "/api/traffic-snapshot?time_min=550&model=linear_2phase",
        "/api/traffic-snapshot?time_min=450&model=bad_model",
    ):
        bad_status, _ = _get(web_server, bad_path)
        assert bad_status == 422


def test_api_route_switching_clocks_and_validation(web_server):
    _, b_off = _get(web_server, "/api/route?start=N06&goal=N25&departure=400&model=linear_2phase")
    _, b_rise = _get(web_server, "/api/route?start=N06&goal=N25&departure=435&model=linear_2phase")
    _, b_hyp = _get(web_server, "/api/route?start=N06&goal=N25&departure=465&model=linear_hyperplane")
    d_off = json.loads(b_off)
    d_rise = json.loads(b_rise)
    d_hyp = json.loads(b_hyp)

    assert d_off["path"] == ["N06", "N11", "N15", "N20", "N25"]
    assert d_rise["path"] == ["N06", "N05", "N09", "N13", "N18", "N23", "N25"]
    assert d_hyp["path"] == ["N06", "N07", "N12", "N17", "N21", "N25"]
    for step in d_rise["steps"]:
        assert {"departure_str", "current_arrival_str", "eval_time_str"}.issubset(step)

    for bad_400 in (
        "/api/route?start=N06&goal=N06&departure=400&model=linear_2phase",
        "/api/route?start=N99&goal=N25&departure=400&model=linear_2phase",
    ):
        st, _ = _get(web_server, bad_400)
        assert st == 400

    for bad_422 in (
        "/api/route?start=N06&goal=N25&departure=380&model=linear_2phase",
        "/api/route?start=N06&goal=N25&departure=530&model=linear_2phase",
        "/api/route?start=N06&goal=N25&departure=null&model=linear_2phase",
        "/api/route?start=N06&goal=N25&departure=400&model=rf",
    ):
        st, _ = _get(web_server, bad_422)
        assert st == 422


def test_api_compare_matches_benchmark_and_validation(web_server):
    st_avg, body_avg = _get(web_server, "/api/compare?start=N06&goal=N25&departure=430")
    assert st_avg == 200
    avg = json.loads(body_avg)
    assert avg["days_evaluated"] == [26, 27, 28, 29, 30]
    assert len(avg["models"]) == 3
    assert avg["oracle"]["path"] is None
    assert all(row["regret_min"] >= -1e-6 for row in avg["models"])

    st_day, body_day = _get(web_server, "/api/compare?start=N06&goal=N25&departure=430&day_id=26")
    assert st_day == 200
    day = json.loads(body_day)
    assert day["days_evaluated"] == [26]
    assert day["oracle"]["path"]

    bench = pd.read_csv(ROOT_DIR / "outputs" / "tables" / "routing_benchmark.csv")
    sub = bench[(bench["od_id"] == "OD1") & (bench["departure_min"] == 430) & (bench["day_id"] == 26)]
    by_key = {row["model_key"]: row for row in day["models"]}
    for _, row in sub.iterrows():
        api_row = by_key[row["model_key"]]
        assert api_row["actual_min"] == pytest.approx(row["td_actual_min"], abs=1e-4)
        assert api_row["fixed_actual_min"] == pytest.approx(row["fixed_actual_min"], abs=1e-4)
        assert day["oracle"]["actual_min"] == pytest.approx(row["oracle_actual_min"], abs=1e-4)

    st_400, _ = _get(web_server, "/api/compare?start=N06&goal=N06&departure=430")
    assert st_400 == 400
    for bad_422 in (
        "/api/compare?start=N06&goal=N25&departure=380",
        "/api/compare?start=N06&goal=N25&departure=530",
        "/api/compare?start=N06&goal=N25&departure=430&day_id=25",
        "/api/compare?start=N06&goal=N25&departure=430&day_id=31",
    ):
        st, _ = _get(web_server, bad_422)
        assert st == 422


def test_api_edge_profile_and_404(web_server):
    st, body = _get(web_server, "/api/edge-profile/E17")
    assert st == 200
    data = json.loads(body)
    assert data["free_flow_time_min"] == pytest.approx(3.1)
    assert len(data["minutes"]) == 151
    assert set(data["predictions"]) == {"linear_single", "linear_2phase", "linear_hyperplane"}
    assert len(data["train_mean"]) == 31
    assert len(data["train_points"]) == 620
    assert len(data["test_points"]) == 155

    st_404, _ = _get(web_server, "/api/edge-profile/E999")
    assert st_404 == 404


def test_four_node_web_example(web_server):
    for minute, via, duration in [(425, "Chợ", 11), (440, "Hồ", 14)]:
        status, body = _get(web_server, f"/api/example/four?departure={minute}")
        assert status == 200
        data = json.loads(body)
        assert len(data["nodes"]) == len(data["edges"]) == 4
        route = data["route"]
        assert route["path"] == ["Nhà", via, "Trường"]
        assert route["total_predicted_min"] == duration
        if minute == 440:
            assert data["departure_costs"]["V02"] == 7
            assert route["steps"][2]["relaxed_edges"][0]["edge_cost"] == 12
    assert _get(web_server, "/api/example/four?departure=435")[0] == 422


def test_trace_edge_state(web_server):
    from collections import Counter

    _, body = _get(web_server, "/api/route?start=N06&goal=N25&departure=440&model=linear_hyperplane")
    route = json.loads(body)
    steps = route["steps"]
    assert route["nodes_expanded"] == 16
    assert len(steps[-1]["closed_set"]) == 17
    assert len(steps[-1]["open_set"]) == 6
    assert max(len(s["open_set"]) for s in steps) == 11
    parents, counts = {}, Counter()
    for step in steps:
        assert step["current_arrival_min"] == round(step["current_arrival_raw"], 4)
        assert step["eval_time_raw"] == min(540, step["current_arrival_raw"])
        for edge in step["relaxed_edges"]:
            v = edge["v"]
            assert edge["previous_parent"] == parents.get(v)
            counts[edge["status"]] += 1
            if edge["status"] in {"updated", "pushed"}:
                parents[v] = edge["u"]
            if v == "N10" and edge["u"] == "N05":
                assert edge["previous_parent"] == "N11"
        if step["relaxed_edges"]:
            assert edge["open_after_ids"] == [r["node"] for r in step["open_set"]]
        assert parents == step["parents"]
    assert counts == dict(updated=2, pushed=22, skipped_worse=8, skipped_closed=19)
    assert [s["current_node"] for s in steps[-3:]] == ["N23", "N20", "N25"]


def test_trace_precision():
    from src.graph_network import make_network
    from src.routing import run_shortest_path

    nodes = [{"node_id": n, "name": n} for n in "SABCDG"]
    edges = [dict(u="S", v=n, edge_id=n, free_flow_time_min=1) for n in "ABCD"]
    table = {n: (lambda t, w=w: w) for n, w in zip("ABCD", [2 + 5e-10, 2, 2, 1])}
    h = dict.fromkeys("SABCG", 0) | {"D": 1}
    route = run_shortest_path(make_network(nodes, edges), "S", "G", 400, table,
                              record_trace=True, heuristics=h)
    first = route["steps"][1]["relaxed_edges"]
    assert first[-1]["open_after_ids"] == ["B", "C", "D", "A"]
    assert first[0]["priority_raw"]["f"] > first[1]["priority_raw"]["f"]
    assert route["steps"][0]["open_set"][0]["priority_raw"]["f"] == 0


def test_profile_explains_cost(web_server):
    from src.travel_time import get_travel_time, make_edge_table

    _, body = _get(web_server, "/api/edge-profile/E17")
    data = json.loads(body)
    for model, raw in data["raw_predictions"].items():
        params = data["params"][model]
        assert len(raw) == 151
        if model == "linear_single":
            assert raw[50] == pytest.approx(params["a"] * 440 + params["b"])
        elif model == "linear_2phase":
            assert 390 < params["t_peak"] < 540
        else:
            assert len(params["coef"]) == 5
        table = make_edge_table(data["minutes"], data["predictions"][model], data["free_flow_time_min"])
        for minute in (457.6, 546):
            _, snap = _get(web_server, f"/api/traffic-snapshot?time_min={min(540, minute)}&model={model}")
            values = json.loads(snap)["edges"]["E17"]
            actual = values["travel_time_min"]
            assert round(values["cost_raw"], 3) == actual
            assert get_travel_time(table, minute) == pytest.approx(actual, abs=0.0006)


def test_all_modules_offline(web_server):
    for file in ("app.js", "simulation.mjs", "replay.mjs", "player.mjs", "profile.mjs", "compare.mjs"):
        with urllib.request.urlopen(web_server + "/static/" + file, timeout=5) as response:
            assert "javascript" in response.headers.get_content_type()
            text = response.read().decode().replace("http://www.w3.org/2000/svg", "")
            assert not re.search(r"https?://", text)
