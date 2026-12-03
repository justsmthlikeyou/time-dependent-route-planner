"use strict";

const $ = id => document.getElementById(id);
const svgNS = "http://www.w3.org/2000/svg";
const fmt = n => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(n);
const green = "#185647";
const amber = "#a94b0f";
const profiles = new Map();
const snapshots = new Map();
const trafficColors = { free: "#9db2a5", moderate: "#d99345", heavy: "#c94a38" };
const modelStyles = {
  linear_single: { color: "#3b82f6", dash: "5 3" },
  linear_2phase: { color: "#d97706", dash: "" },
  linear_hyperplane: { color: "#185647", dash: "" },
};

let network, nodes, edges, result, selectedEdge, snapshot, compareData, timer;
let index = 0;
let generation = 0;
let chartVersion = 0;
let snapshotVersion = 0;
let compareVersion = 0;
let busy = false;

function svg(tag, attrs, parent, label) {
  const el = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  if (label !== undefined) el.textContent = label;
  parent.append(el);
  return el;
}

function errorMessage(error) {
  if (typeof error?.detail === "string") return error.detail;
  if (Array.isArray(error?.detail)) {
    return error.detail.map(item => item.msg || "Tham số không hợp lệ.").join("; ");
  }
  return "Không tải được dữ liệu. Hãy thử lại.";
}

async function request(path, params = {}) {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== "") query.set(k, v);
  }
  const suffix = query.toString() ? "?" + query.toString() : "";
  const response = await fetch(path + suffix);
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(errorMessage(error));
  }
  return response.json();
}

function clock(minute) {
  const t = Math.round(minute);
  return [Math.floor(t / 60), t % 60].map(v => String(v).padStart(2, "0")).join(":");
}

function departure() {
  if (!$("departure").value) return null;
  const [h, m] = $("departure").value.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}

function current() {
  return result?.steps[index];
}

// Python ghi một bước cho mỗi nút. Tách các cạnh theo đúng thứ tự đã xét.
function edgeFrames(steps) {
  const frames = [];
  const bestEdge = new Map();
  let previousEdge = null;
  for (const step of steps) {
    if (!step.relaxed_edges.length) {
      frames.push({ ...step, chosen: [...bestEdge.values()], previousEdge });
      continue;
    }
    const queue = new Map(frames.at(-1).open_set.map(row => [row.node, row]));
    queue.delete(step.current_node);
    for (const edge of step.relaxed_edges) {
      if (edge.status === "pushed" || edge.status === "updated") {
        bestEdge.set(edge.v, edge.edge_id);
        queue.set(edge.v, { node: edge.v, f: edge.new_f, h: edge.h_v });
      }
      frames.push({
        ...step,
        relaxed_edges: [edge],
        examining: edge.edge_id,
        previousEdge,
        chosen: [...bestEdge.values()],
        open_set: [...queue.values()].sort((a, b) => a.f - b.f || a.h - b.h || a.node.localeCompare(b.node)),
      });
      previousEdge = edge.edge_id;
    }
  }
  return frames;
}

function drawMap() {
  if (!network) return;
  const canvas = $("network");
  canvas.replaceChildren();
  canvas.classList.toggle("playing", Boolean(timer));
  canvas.setAttribute("viewBox", "0 0 820 442");
  const step = current();
  const done = step?.action === "goal_reached";
  const pathEdges = new Set(done ? result.edge_ids : []);
  const pathNodes = new Set(done ? result.path : []);
  const waiting = new Set(step?.open_set.map(entry => entry.node));
  const closed = new Set(step?.closed_set);
  const origin = $("origin").value;
  const goal = $("destination").value;
  const snapEdges = snapshot?.edges || {};
  const position = node => ({
    x: 52 + (node.x - 0.7) * 66.6,
    y: 43 + (6.4 - node.y) * 57.8,
  });

  // Gộp 2 chiều chung một tuyến phố: ưu tiên chiều trên kết quả hoặc chiều kẹt hơn.
  const roads = new Map();
  for (const edge of network.edges) {
    const key = [edge.u, edge.v].sort().join("-");
    const prev = roads.get(key);
    const ratio = snapEdges[edge.edge_id]?.ratio ?? 1;
    const prevRatio = prev ? (snapEdges[prev.edge_id]?.ratio ?? 1) : -1;
    if (!prev || pathEdges.has(edge.edge_id) || (!pathEdges.has(prev.edge_id) && ratio > prevRatio)) {
      roads.set(key, edge);
    }
  }
  const visible = [...roads.values()].sort(
    (a, b) => Number(pathEdges.has(a.edge_id)) - Number(pathEdges.has(b.edge_id))
  );
  const overlay = [];
  if (step && !done) overlay.push(...step.chosen, step.previousEdge);
  overlay.push(step?.examining, selectedEdge);
  const layers = [...new Set(overlay.filter(Boolean).reverse())].reverse();
  visible.push(...layers.map(id => edges.get(id)).filter(Boolean));

  for (const [i, edge] of visible.entries()) {
    const from = position(nodes.get(edge.u)), to = position(nodes.get(edge.v));
    const route = pathEdges.has(edge.edge_id);
    const overlayEdge = i >= roads.size;
    const examining = overlayEdge && step?.examining === edge.edge_id;
    const active = overlayEdge && selectedEdge === edge.edge_id;
    const previous = overlayEdge && !done && step?.previousEdge === edge.edge_id;
    const chosen = overlayEdge && !done && step?.chosen.includes(edge.edge_id);
    const snap = snapEdges[edge.edge_id];
    const baseStroke = trafficColors[snap?.level] || "#adbab1";
    const baseWidth = snap?.level === "heavy" ? 3.4 : snap?.level === "moderate" ? 2.8 : 2.1;
    const line = { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
    const group = svg("g", {
      cursor: "pointer",
      tabindex: "0",
      role: "button",
      "aria-label": edge.u + " đến " + edge.v + ", " + edge.road_name,
    }, canvas);
    const ratioTip = snap ? ` (${fmt(snap.travel_time_min)}p / thoáng ${fmt(snap.free_flow_time_min)}p)` : "";
    svg("title", {}, group, edge.road_name + " · " + edge.u + " → " + edge.v + ratioTip);
    svg("line", {
      ...line,
      class: examining ? "examining-edge" : "",
      stroke: examining ? amber : active ? "#466888" : chosen ? "#587892" : previous ? "#756c63" : route ? green : baseStroke,
      "stroke-dasharray": previous && !examining ? "7 4" : "none",
      "stroke-width": active && done ? 2.4 : active || route || examining ? 5 : chosen || previous ? 3.6 : baseWidth,
      "stroke-linecap": "round",
    }, group);
    if (examining && timer) {
      svg("circle", {
        class: "edge-traveller",
        cx: from.x,
        cy: from.y,
        r: 4.5,
        style: "--dx:" + (to.x - from.x) + "px;--dy:" + (to.y - from.y) + "px",
        fill: "#fff",
        stroke: amber,
        "stroke-width": 2,
      }, group);
    }
    if (active || route || examining || chosen) {
      const angle = Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI;
      svg("path", {
        d: "M-5,-4 L2,0 L-5,4",
        fill: "none",
        stroke: "white",
        "stroke-width": 2,
        transform: "translate(" + ((from.x + to.x) / 2) + " " + ((from.y + to.y) / 2) + ") rotate(" + angle + ")",
      }, group);
    }
    svg("line", { ...line, stroke: "transparent", "stroke-width": 15 }, group);
    group.addEventListener("click", () => inspect(edge.edge_id));
    group.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        inspect(edge.edge_id);
      }
    });
  }

  for (const node of network.nodes) {
    const id = node.node_id;
    const { x, y } = position(node);
    const endpoint = id === origin || id === goal;
    const active = step?.current_node === id && !done && step.action !== "init";
    const color = active ? amber : endpoint || pathNodes.has(id) ? green : "#50625a";
    const group = svg("g", {}, canvas);
    svg("title", {}, group, id + " · " + node.name);
    if (step?.examining && edges.get(step.examining)?.v === id) {
      svg("circle", { class: "target-ring", cx: x, cy: y, r: 14, fill: "none", stroke: amber, "stroke-width": 2 }, group);
    }
    if (endpoint || active) svg("circle", { cx: x, cy: y, r: 16, fill: active ? "#f9d7ac" : "#d0e3d2" }, group);
    const radius = endpoint || active ? 10 : 6.5;
    const shape = id === goal ? { x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius, rx: 3 } : { cx: x, cy: y, r: radius };
    svg(id === goal ? "rect" : "circle", {
      ...shape,
      fill: endpoint || active || pathNodes.has(id) ? color : closed.has(id) ? "#b7c5bb" : "#fffef9",
      stroke: color,
      "stroke-width": 2.2,
      "stroke-dasharray": waiting.has(id) && !endpoint ? "3 2" : "none",
    }, group);
    if (endpoint || active) svg("circle", { cx: x, cy: y, r: 3, fill: "#fff" }, group);
    const anchor = x > 665 ? "end" : x < 150 ? "start" : "middle";
    const text = {
      x,
      y: y + radius + 18,
      "text-anchor": anchor,
      fill: color,
      stroke: "#f5f7ef",
      "stroke-width": 4,
      "stroke-linejoin": "round",
      "paint-order": "stroke",
      "font-size": 15,
      "font-weight": 650,
    };
    svg("text", text, group, id);
    if (endpoint || active) svg("text", { ...text, y: y + radius + 35, "font-size": 13 }, group, node.name);
  }
}

function stepDelayMs() {
  return Number($("speed").value) || 1000;
}

function play() {
  stop();
  const delay = stepDelayMs();
  $("network").style.setProperty("--step-ms", Math.max(250, Math.min(delay * 0.78, 1650)) + "ms");
  if (result && index < result.steps.length - 1) {
    timer = setInterval(() => go(index + 1), delay);
  }
}

function stop() {
  clearInterval(timer);
  timer = null;
}

function inspect(edgeId) {
  stop();
  selectedEdge = edgeId || null;
  render();
}

function go(next) {
  if (!result) return;
  index = Math.max(0, Math.min(next, result.steps.length - 1));
  selectedEdge = current().examining || selectedEdge;
  if (index === result.steps.length - 1) stop();
  render();
}

function reverseEdgeOf(edge) {
  if (!edge) return null;
  return network.edges.find(item => item.u === edge.v && item.v === edge.u) || null;
}

function renderChart(data, minute, actualCost) {
  const holder = $("profile");
  holder.replaceChildren();
  const { minutes, predictions, test_points, train_mean, free_flow_time_min, model_names } = data;
  const activeModel = $("model").value;
  const first = minutes[0], last = minutes.at(-1);
  const allValues = [
    free_flow_time_min,
    ...Object.values(predictions).flat(),
    ...test_points.map(pt => pt[1]),
  ];
  const max = Math.ceil(Math.max(...allValues) * 1.08) || 1;
  const x = m => 36 + (m - first) / (last - first) * 268;
  const y = w => 108 - 84 * w / max;
  const chart = svg("svg", {
    viewBox: "0 0 320 132",
    width: "100%",
    role: "img",
    "aria-label": "Biểu đồ dự báo 3 mô hình và dữ liệu thực tế",
  }, holder);

  for (const tick of [0, Math.round(max / 2), max]) {
    svg("line", { x1: 36, x2: 304, y1: y(tick), y2: y(tick), stroke: "#e2e9e1", "stroke-dasharray": "3 3" }, chart);
    svg("text", { x: 30, y: y(tick) + 4, "text-anchor": "end", fill: "#52635b", "font-size": 10.5 }, chart, String(tick));
  }
  svg("text", { x: 36, y: 14, fill: "#52635b", "font-size": 10.5 }, chart, "phút");

  for (const [m, w] of test_points) {
    svg("circle", { cx: x(m), cy: y(w), r: 1.8, fill: "#475569", opacity: "0.32" }, chart);
  }
  svg("line", {
    x1: 36, x2: 304, y1: y(free_flow_time_min), y2: y(free_flow_time_min),
    stroke: "#64748b", "stroke-dasharray": "4 3", "stroke-width": 1.2,
  }, chart);
  svg("text", { x: 302, y: y(free_flow_time_min) - 3, "text-anchor": "end", fill: "#475569", "font-size": 9.5 }, chart, "Thoáng " + fmt(free_flow_time_min) + "p");

  const meanPts = train_mean.map(([m, w]) => x(m) + "," + y(w)).join(" ");
  svg("polyline", { points: meanPts, fill: "none", stroke: "#94a3b8", "stroke-width": 1.3, "stroke-dasharray": "2 2" }, chart);

  const ordered = Object.keys(predictions).sort((a, b) => Number(a === activeModel) - Number(b === activeModel));
  for (const key of ordered) {
    const style = modelStyles[key] || { color: green, dash: "" };
    const pts = minutes.map((m, i) => x(m) + "," + y(predictions[key][i])).join(" ");
    svg("polyline", {
      points: pts,
      fill: "none",
      stroke: style.color,
      "stroke-width": key === activeModel ? 2.7 : 1.5,
      "stroke-dasharray": style.dash || "none",
      opacity: key === activeModel ? "1" : "0.78",
    }, chart);
  }

  for (const m of [first, (first + last) / 2, last]) {
    svg("text", { x: x(m), y: 125, "text-anchor": "middle", fill: "#52635b", "font-size": 10.5 }, chart, clock(m));
  }

  const legend = document.createElement("div");
  legend.className = "chart-legend";
  legend.innerHTML =
    `<span><i class="dot-sample"></i>Mẫu Test</span>` +
    `<span><i style="background:#3b82f6"></i>${model_names.linear_single}</span>` +
    `<span><i style="background:#d97706"></i>${model_names.linear_2phase}</span>` +
    `<span><i style="background:#185647"></i>${model_names.linear_hyperplane}</span>`;
  holder.append(legend);

  if (minute == null) return null;
  const activeCosts = predictions[activeModel];
  const t = Math.max(first, Math.min(last, minute));
  const right = minutes.findIndex(m => m >= t);
  const left = Math.max(0, right - 1);
  const weight = right === left ? 0 : (t - minutes[left]) / (minutes[right] - minutes[left]);
  const cost = actualCost ?? (activeCosts[left] + weight * (activeCosts[right] - activeCosts[left]));
  svg("line", { x1: x(t), x2: x(t), y1: 18, y2: 108, stroke: amber, "stroke-dasharray": "3 3" }, chart);
  svg("circle", { cx: x(t), cy: y(cost), r: 4.2, fill: amber, stroke: "white", "stroke-width": 1.5 }, chart);
  return cost;
}

async function edgePanel() {
  const version = ++chartVersion;
  const block = $("edge-info");
  block.replaceChildren();
  const step = current();
  const list = step?.relaxed_edges || [];
  const entry = list.find(e => e.edge_id === selectedEdge);

  const label = document.createElement("label");
  label.htmlFor = "inspected-edge";
  label.textContent = "Đoạn đường";

  const picker = document.createElement("div");
  picker.className = "edge-picker";
  const select = document.createElement("select");
  select.id = "inspected-edge";
  select.add(new Option("Chọn cạnh trên bản đồ", ""));
  const near = new Set(list.map(e => e.edge_id));
  const choices = list.map(e => edges.get(e.edge_id)).filter(Boolean).concat(network.edges.filter(e => !near.has(e.edge_id)));
  for (const edge of choices) select.add(new Option(edge.u + " → " + edge.v + " · " + edge.road_name, edge.edge_id));
  select.value = selectedEdge || "";
  select.addEventListener("change", () => { inspect(select.value); $("inspected-edge").focus(); });

  const currentEdge = edges.get(selectedEdge);
  const revEdge = reverseEdgeOf(currentEdge);
  const revBtn = document.createElement("button");
  revBtn.type = "button";
  revBtn.id = "reverse-edge";
  revBtn.textContent = "Đổi chiều";
  revBtn.disabled = !revEdge;
  revBtn.title = revEdge ? `Xem chiều ngược: ${revEdge.u} → ${revEdge.v}` : "Chọn cạnh có hướng ngược để đảo chiều";
  revBtn.addEventListener("click", () => { if (revEdge) inspect(revEdge.edge_id); });

  picker.append(select, revBtn);
  block.append(label, picker);

  const holder = $("profile");
  holder.replaceChildren();
  if (!selectedEdge) return;

  const info = document.createElement("p");
  const minute = step?.eval_time_min ?? departure();
  if (entry) {
    const status = {
      pushed: "Thêm vào hàng đợi",
      updated: "Cập nhật đường tốt hơn",
      skipped_closed: "Bỏ qua nút đã xét",
      skipped_worse: "Giữ đường hiện có",
    };
    info.textContent = "Vào đoạn lúc " + step.current_arrival_str + ", mất " + fmt(entry.edge_cost) +
      " phút (thoáng " + fmt(entry.free_flow) + "p). Tổng tới " + entry.v + ": " + fmt(entry.tentative_g) +
      " phút. " + status[entry.status] + ".";
    if (step.current_arrival_min > entry.eval_time_min + 0.001) {
      info.textContent += " Kẹp giờ tra bảng về cuối khung (" + entry.eval_time_str + ").";
    }
  } else {
    info.textContent = "Đang tải hồ sơ cạnh…";
  }
  block.append(info);

  try {
    if (!profiles.has(selectedEdge)) {
      profiles.set(selectedEdge, request("/api/edge-profile/" + encodeURIComponent(selectedEdge))
        .catch(error => { profiles.delete(selectedEdge); throw error; }));
    }
    const data = await profiles.get(selectedEdge);
    if (version !== chartVersion) return;
    const cost = renderChart(data, minute, entry?.edge_cost);
    if (!entry && minute != null && cost != null) {
      info.textContent = "Tra cứu lúc " + clock(minute) + " · Dự báo " + fmt(cost) +
        " phút (đường vắng " + fmt(data.free_flow_time_min) + "p).";
    }
  } catch (error) {
    if (version === chartVersion) holder.textContent = error.message;
  }
}

function renderCompare() {
  const body = $("compare-body");
  const note = $("compare-note");
  if (!compareData) {
    body.textContent = $("origin").value === $("destination").value
      ? "Chọn điểm đến khác điểm đi để xem bảng so sánh."
      : "Chưa có dữ liệu so sánh.";
    note.textContent = "";
    return;
  }
  const active = $("model").value;
  const rowsHtml = compareData.models.map(row => {
    const cls = row.model_key === active ? ' class="is-active"' : "";
    const diff = row.saving_vs_fixed_min;
    const diffLabel = (diff > 0.005 ? "+" : "") + fmt(diff) + "p";
    return `<tr${cls}>` +
      `<td>${row.display_name}</td>` +
      `<td>${fmt(row.predicted_min)}p</td>` +
      `<td><b>${fmt(row.actual_min)}p</b></td>` +
      `<td>${fmt(row.fixed_actual_min)}p (${diffLabel})</td>` +
      `<td>${row.nodes_expanded}</td>` +
      `</tr>`;
  }).join("");
  const oracle = compareData.oracle;
  const oracleRow = `<tr class="oracle-row"><td>Oracle (Biết trước)</td><td>—</td><td>${fmt(oracle.actual_min)}p</td><td>—</td><td>—</td></tr>`;
  body.innerHTML = `<table class="compare-table"><thead><tr><th>Mô hình</th><th>Dự báo</th><th>Thực tế</th><th>Cố định t₀</th><th>Nút</th></tr></thead><tbody>${rowsHtml}${oracleRow}</tbody></table>`;

  const picked = compareData.models.find(r => r.model_key === active) || compareData.models[0];
  const dayLabel = compareData.day_id ? `ngày Test ${compareData.day_id}` : "trung bình 5 ngày Test (26–30)";
  const oracleText = oracle.path ? ` Tuyến Oracle: ${oracle.path.join(" → ")}.` : "";
  note.textContent = `Trên ${dayLabel}, ${picked.display_name} thực tế mất ${fmt(picked.actual_min)}p (Regret ${fmt(picked.regret_min)}p so với Oracle).` + oracleText;
}

function render() {
  const step = current();
  const last = Boolean(result && index === result.steps.length - 1);
  const done = step?.action === "goal_reached";
  $("map-status").textContent = busy ? "Đang tính tuyến…" : done ? "Đã tìm được đường" : last ?
    "Không tìm thấy đường" : step ? (timer ? "Đang chạy" : "Tạm dừng") : "Sẵn sàng";
  $("inspector-title").textContent = done ? "Đã đến đích" : step?.action === "pop" ?
    (step.examining ? "Xét cạnh " + step.current_node + " → " + edges.get(step.examining).v : "Mở rộng nút " + step.current_node) : step ? "Khởi tạo hàng đợi" : "Chờ chạy mô phỏng";
  $("explanation").textContent = step?.action === "pop" ?
    "A* chọn " + step.current_name + " vì có f nhỏ nhất trong hàng đợi. " + step.explanation :
    step?.explanation || "Chọn điểm đi, điểm đến và giờ xuất phát, rồi bấm Chạy mô phỏng.";
  $("current-node").textContent = step?.current_node || "—";
  $("clock-departure").textContent = step?.departure_str || ($("departure").value || "—");
  $("clock-arrival").textContent = step?.current_arrival_str || "—";
  $("clock-eval").textContent = step?.eval_time_str || "—";
  const clamped = Boolean(step && step.current_arrival_min > step.eval_time_min + 0.001);
  $("clock-eval").classList.toggle("clamped", clamped);
  for (const key of ["g", "h", "f"]) $(key).textContent = step ? fmt(step["current_" + key]) : "—";
  $("open-set").textContent = step?.open_set.map(row => row.node + " (f = " + fmt(row.f) + ")").join(" · ") || "Trống";
  $("closed-set").textContent = step?.closed_set.join(" · ") || "Trống";

  const road = edges.get(selectedEdge);
  $("map-caption").textContent = road ? road.u + " → " + road.v + " · " + road.road_name :
    done ? "Tuyến dự báo từ " + nodes.get(result.start).name + " đến " + nodes.get(result.goal).name + "." :
    "Chọn một đoạn đường để xem dự báo của 3 mô hình.";
  $("traffic-clock").textContent = "Màu nền lúc " + (snapshot?.time_str || $("departure").value || "06:40");

  $("result").hidden = !done;
  if (done) {
    $("result-route").textContent = result.path.join(" → ");
    $("result-duration").textContent = fmt(result.total_predicted_min) + " phút";
    $("result-arrival").textContent = result.arrival_str;
    $("result-expanded").textContent = result.nodes_expanded + " nút";
  }

  $("step-count").textContent = result ? "Bước " + index + " / " + (result.steps.length - 1) : "Chưa bắt đầu";
  $("reset-step").disabled = !step || index === 0;
  $("prev").disabled = !step || index === 0;
  for (const id of ["next", "finish", "play"]) $(id).disabled = !step || last;
  $("play").textContent = timer ? "Tạm dừng" : "Phát tiếp";
  $("play").setAttribute("aria-pressed", String(Boolean(timer)));
  $("run").disabled = busy;
  for (const btn of document.querySelectorAll("[data-time]")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.time === $("departure").value && $("origin").value === btn.dataset.start && $("destination").value === btn.dataset.goal));
  }
  drawMap();
  renderCompare();
  edgePanel();
}

async function loadSnapshot() {
  if (!network) return;
  const dep = departure();
  const model = $("model").value;
  if (dep == null || !model) return;
  const clamped = Math.max(network.time_min, Math.min(network.time_max, dep));
  const key = model + ":" + clamped;
  const version = ++snapshotVersion;
  try {
    if (!snapshots.has(key)) {
      snapshots.set(key, request("/api/traffic-snapshot", { time_min: clamped, model })
        .catch(err => { snapshots.delete(key); throw err; }));
    }
    const data = await snapshots.get(key);
    if (version !== snapshotVersion) return;
    snapshot = data;
    drawMap();
    $("traffic-clock").textContent = "Màu nền lúc " + data.time_str;
  } catch (_) {
    // Nếu người dùng nhập giờ đang dở tay, giữ bản đồ hiện có.
  }
}

async function loadCompare() {
  if (!network) return;
  const start = $("origin").value;
  const goal = $("destination").value;
  const dep = departure();
  const dayId = $("test-day").value;
  const version = ++compareVersion;
  if (!start || !goal || start === goal || dep == null) {
    compareData = null;
    renderCompare();
    return;
  }
  try {
    const data = await request("/api/compare", { start, goal, departure: dep, day_id: dayId });
    if (version !== compareVersion) return;
    compareData = data;
    renderCompare();
  } catch (err) {
    if (version === compareVersion) {
      compareData = null;
      $("compare-body").textContent = err.message;
      $("compare-note").textContent = "";
    }
  }
}

function reset() {
  generation++;
  busy = false;
  result = selectedEdge = null;
  index = 0;
  stop();
  $("error").hidden = true;
  if (network) render();
}

async function runSimulation(event) {
  if (event) event.preventDefault();
  reset();
  const dep = departure();
  if (dep == null) {
    $("error").textContent = "Hãy nhập giờ xuất phát hợp lệ (06:30 – 08:40).";
    $("error").hidden = false;
    return;
  }
  const ticket = generation;
  busy = true;
  render();
  loadSnapshot();
  loadCompare();
  try {
    const data = await request("/api/route", {
      start: $("origin").value,
      goal: $("destination").value,
      departure: dep,
      model: $("model").value,
    });
    if (ticket !== generation) return;
    result = { ...data, steps: edgeFrames(data.steps) };
    play();
  } catch (error) {
    if (ticket !== generation) return;
    $("error").textContent = error.message;
    $("error").hidden = false;
  }
  if (ticket === generation) { busy = false; render(); }
}

function onInputChanged() {
  reset();
  loadSnapshot();
  loadCompare();
}

async function init() {
  $("run").disabled = true;
  network = await request("/api/graph");
  nodes = new Map(network.nodes.map(n => [n.node_id, n]));
  edges = new Map(network.edges.map(e => [e.edge_id, e]));
  for (const id of ["origin", "destination"]) {
    const select = $(id);
    select.replaceChildren(...network.nodes.map(n => new Option(n.node_id + " · " + n.name, n.node_id)));
    select.value = id === "origin" ? "N06" : "N25";
  }
  $("model").replaceChildren(...Object.entries(network.models).map(([key, name]) => new Option(name, key)));
  $("model").value = "linear_2phase";
  Object.assign($("departure"), { value: "06:40", min: clock(network.departure_min), max: clock(network.departure_max) });

  const presetBox = $("presets");
  for (const preset of network.presets) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.time = preset.time_str;
    btn.dataset.start = preset.start;
    btn.dataset.goal = preset.goal;
    btn.textContent = preset.label;
    btn.addEventListener("click", () => {
      $("origin").value = preset.start;
      $("destination").value = preset.goal;
      $("departure").value = preset.time_str;
      runSimulation();
    });
    presetBox.append(btn);
  }

  $("route-form").addEventListener("submit", runSimulation);
  for (const id of ["origin", "destination", "model", "departure"]) $(id).addEventListener("input", onInputChanged);
  $("test-day").addEventListener("change", loadCompare);
  $("speed").addEventListener("change", () => { if (timer) play(); });
  $("reset-step").addEventListener("click", () => { stop(); go(0); });
  for (const [id, delta] of [["next", 1], ["prev", -1]]) $(id).addEventListener("click", () => { stop(); go(index + delta); });
  $("finish").addEventListener("click", () => { stop(); go(result.steps.length - 1); });
  $("play").addEventListener("click", () => {
    if (timer) stop(); else play();
    render();
  });

  const qs = new URLSearchParams(location.search);
  if (qs.get("start") && nodes.has(qs.get("start"))) $("origin").value = qs.get("start");
  if (qs.get("goal") && nodes.has(qs.get("goal"))) $("destination").value = qs.get("goal");
  if (qs.get("departure")) $("departure").value = qs.get("departure");
  if (qs.get("model") && network.models[qs.get("model")]) $("model").value = qs.get("model");
  if (qs.get("day")) $("test-day").value = qs.get("day");

  render();
  await Promise.all([loadSnapshot(), loadCompare()]);

  const stepParam = qs.get("step");
  if (stepParam != null) {
    const dep = departure();
    if (dep != null) {
      const data = await request("/api/route", {
        start: $("origin").value,
        goal: $("destination").value,
        departure: dep,
        model: $("model").value,
      });
      result = { ...data, steps: edgeFrames(data.steps) };
      stop();
      const target = stepParam === "last" ? result.steps.length - 1 : Number(stepParam);
      if (qs.get("sets") === "1") {
        const setsEl = document.querySelector("details.sets");
        if (setsEl) setsEl.open = true;
      }
      go(Number.isFinite(target) ? target : 0);
      if (qs.get("edge") && edges.has(qs.get("edge"))) {
        selectedEdge = qs.get("edge");
        render();
      }
    }
  } else if (qs.get("edge") && edges.has(qs.get("edge"))) {
    inspect(qs.get("edge"));
  }
}

init().catch(error => {
  $("error").hidden = false;
  $("error").textContent = "Không tải được mạng đường. " + error.message;
});
