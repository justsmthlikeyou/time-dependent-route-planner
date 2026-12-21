import {
  tex,
  T,
  num,
  color as tint,
  stageHTML,
  workControls,
  createTrack,
  formulaControls,
  pressed,
  showCaption,
} from "./math.mjs";
import { edgeWork, operands } from "./edge-work.mjs";
import { timing } from "./player.mjs";
import { precision } from "./replay.mjs";

export const $ = (id) => document.getElementById(id);
export const fmt = (n, d = 2) => (n == null ? "—" : n.toFixed(d).replace(".", ","));
export function clock(minute, seconds = true) {
  if (minute == null) return "—";
  const s = Math.round(minute * (seconds ? 60 : 1));
  return (
    seconds ? [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60] : [Math.floor(s / 60), s % 60]
  )
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
const color = { ink: "#202c40", blue: "#416fa6", green: "#206f61", rose: "#aa406d", amber: "#c08227" };
const decisions = {
  pushed: "Thêm vào OPEN",
  updated: "Đổi nút cha",
  skipped_closed: "Đã đóng",
  skipped_worse: "Giữ đường cũ",
};
const action = (id, tag = "node") => "data-" + tag + '="' + id + '"';
const pair = (u, v) => [u, v].sort().join("|");
const clamp = (n) => Math.min(1, Math.max(0, n));
const smooth = (n) => clamp(n) ** 2 * (3 - 2 * clamp(n));
let graph, route, points, radius, small, roads, focusLine;
const byId = (id) => graph.edges.find((e) => e.edge_id === id);
const nameOf = (id) => graph.nodes.find((n) => n.node_id === id).name;
const line = (u, v, style = "") => {
  const a = points[u],
    b = points[v];
  return '<line x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '" ' + style + "/>";
};

// Nền minh họa cố định. Không tạo lại các nút khi phát từng khung hình.
function hitArea(e) {
  const a = points[e.u],
    b = points[e.v],
    len = Math.hypot(b.x - a.x, b.y - a.y);
  const dx = ((a.y - b.y) / len) * 11,
    dy = ((b.x - a.x) / len) * 11;
  const corners = [
    [a.x + dx, a.y + dy],
    [b.x + dx, b.y + dy],
    [b.x - dx, b.y - dy],
    [a.x - dx, a.y - dy],
  ];
  return `<polygon points="${corners.join(" ")}" class="hit" role="button" tabindex="0" fill="transparent" ${action(e.edge_id, "road")} aria-label="Xem ${e.u} đến ${e.v}"/>`;
}
export function mountGraph(network, result) {
  graph = network;
  route = result;
  small = graph.nodes.length === 4;
  const svg = $("network");
  svg.classList.toggle("city", !small);
  $("network-stats").textContent =
    network.nodes.length + " nút · " + network.edges.length + " cạnh có hướng";
  const aspect = $("surface").clientWidth / Math.max(1, $("surface").clientHeight);
  const w = small ? 840 : 1000,
    h = small ? 405 : Math.min(476, Math.max(385, 1000 / aspect));
  radius = small ? 39 : 22;
  points = {};
  roads = new Map();
  for (const n of graph.nodes) {
    points[n.node_id] = small
      ? { x: 85 + (n.x - 1) * 88, y: 204 - (n.y - 3) * 92 }
      : { x: 66 + (n.x - 0.7) * 81.8, y: 41 + ((6.4 - n.y) * (h - 82)) / 5.9 };
  }
  svg.setAttribute("viewBox", "0 0 " + w + " " + h);
  let blocks = "";
  for (let x = -30; x < 1160; x += 58)
    for (let y = -10; y < 600; y += 39) {
      const v = Math.abs(Math.sin(x * 37 + y * 29));
      if (v < 0.24) continue;
      blocks +=
        '<rect x="' +
        x +
        '" y="' +
        y +
        '" width="' +
        (21 + v * 26) +
        '" height="' +
        (10 + v * 17) +
        '" rx="3"/>';
    }
  svg.innerHTML = `<defs>
    <radialGradient id="glow"><stop stop-color="#fffaf0"/><stop offset="1" stop-color="#f6efdf"/></radialGradient>
    <radialGradient id="spark"><stop stop-color="#ffda85"/><stop offset="1" stop-color="#ffbc42" stop-opacity="0"/></radialGradient>
    <marker id="arrow" viewBox="0 0 10 10" markerWidth="3.3" markerHeight="3.3" refX="9" refY="5" orient="auto"><path d="M0 0 10 5 0 10 2 5Z" fill="#aa406d"/></marker>
    <marker id="pathArrow" viewBox="0 0 10 10" markerWidth="3" markerHeight="3" refX="9" refY="5" orient="auto"><path d="M0 0 10 5 0 10 2 5Z" fill="#416fa6"/></marker>
  </defs>
  <rect x="-400" y="-200" width="1800" height="900" fill="url(#glow)"/>
  <g transform="rotate(-19 500 200)" fill="#d7bd93" fill-opacity=".075" stroke="#c3aa80" stroke-opacity=".11">${blocks}</g>
  <path d="M-100 10 C140 30 98 346 414 257 S698 371 1100 352" fill="none" stroke="#bdcfd3" stroke-opacity=".24" stroke-width="35"/>
  <g id="streets" stroke-linecap="round"></g><g id="lines" pointer-events="none" stroke-linecap="round"></g>
  <g id="stations"></g><g id="tag" pointer-events="none"></g>`;
  for (const e of graph.edges) {
    const k = pair(e.u, e.v);
    if (!roads.has(k)) roads.set(k, []);
    roads.get(k).push(e);
  }
  $("streets").innerHTML = [...roads.values()]
    .map(
      ([e], i) =>
        line(e.u, e.v, 'stroke="#fffdf9" stroke-width="7"') +
        line(e.u, e.v, 'id="street' + i + '" stroke="#9eafbf" stroke-width="2.4"') +
        hitArea(e),
    )
    .join("");
  $("stations").innerHTML = graph.nodes
    .map(({ node_id: id, name }) => {
      const { x, y } = points[id],
        dest = id === route.goal,
        start = id === route.start;
      const shape = dest
        ? '<rect class="disc" x="-' +
          radius +
          '" y="-' +
          radius +
          '" width="' +
          2 * radius +
          '" height="' +
          2 * radius +
          '" rx="9"/>'
        : '<circle class="disc" r="' + radius + '"/>';
      return `<g class="station" role="button" tabindex="0" ${action(id)} transform="translate(${x} ${y})" aria-label="${id} · ${name}">
      <title>${name}${start ? " · Điểm đi" : dest ? " · Điểm đến" : ""}</title>
      <circle class="halo" r="${radius + 7}" fill="none" stroke-width="2.5"/>
      <g stroke-width="2.2">${shape}</g>
      <text dy=".34em" font-size="${small ? 18 : 16.8}">${id}</text>
      ${!small && (start || dest) ? `<g transform="translate(${x > 890 ? 43 : x < 100 ? -42 : -43} ${0})"><rect x="-20" y="-11" width="40" height="22" rx="5" fill="#202c40"/><text dy=".35em" fill="white" font-size="11">${start ? "ĐI" : "ĐÍCH"}</text></g>` : ""}
    </g>`;
    })
    .join("");
}
export function traffic(data) {
  $("traffic-clock").hidden = !data;
  if (data) $("traffic-clock").textContent = data.time_str + " · Nét đứt: kẹt vừa · Chấm đỏ: kẹt nặng";
  let i = 0;
  for (const group of roads.values()) {
    const road = $("street" + i++);
    const max = Math.max(...group.map((e) => data?.edges[e.edge_id].ratio || 0));
    road.setAttribute("stroke", max >= 1.85 ? "#be4245" : max >= 1.25 ? "#b77a12" : "#9eafbf");
    road.setAttribute("stroke-dasharray", max >= 1.85 ? "2 5" : max >= 1.25 ? "9 5" : "none");
    road.setAttribute("stroke-width", max >= 1.25 ? 4 : 2.4);
  }
}
function toward(u, v) {
  const a = points[u],
    b = points[v],
    dist = Math.hypot(b.x - a.x, b.y - a.y);
  return (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dist });
}
function pathLine(u, v) {
  const p = toward(u, v),
    a = p(0),
    b = p(1 - (radius + 3) / a.dist);
  return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#416fa6" stroke-width="4.6" marker-end="url(#pathArrow)"/>`;
}
const svgHeight = () => $("network").viewBox.baseVal.height;
function drawState(e, committed) {
  const active = e.node,
    edge = e.edge,
    final = ["trace", "result"].includes(e.kind);
  // Ưu tiên chiều đang minh họa, sau đó là chiều thuộc tuyến kết quả.
  const hits = $("streets").querySelectorAll(".hit");
  let roadIndex = 0;
  for (const variants of roads.values()) {
    const selected =
      variants.find((a) => a.edge_id === edge?.edge_id) ||
      (final && variants.find((a) => route.edge_ids.includes(a.edge_id))) ||
      variants.find((a) => e.parents[a.v] === a.u) ||
      variants[0];
    const hit = hits[roadIndex++];
    hit.dataset.road = selected.edge_id;
    hit.setAttribute("aria-label", "Xem " + selected.u + " đến " + selected.v);
  }
  let path = "",
    u = active;
  if (!final)
    while (e.parents[u]) {
      path += pathLine(e.parents[u], u);
      u = e.parents[u];
    }
  if (final)
    path = route.edge_ids
      .map((id, i) =>
        line(
          route.path[i + 1],
          route.path[i],
          'class="segment" stroke="#206f61" stroke-width="6" pathLength="1" stroke-dasharray="1"',
        ),
      )
      .join("");
  if (edge?.previous_parent && (edge.status === "updated" || edge.status === "skipped_worse"))
    path += line(
      edge.previous_parent,
      edge.v,
      'stroke="#416fa6" stroke-width="4" stroke-dasharray="8 6" id="old-route"',
    );
  if (edge) path += '<line id="front" stroke-width="5" stroke="#aa406d" marker-end="url(#arrow)"/>';
  $("lines").innerHTML =
    path +
    '<g id="comet"><circle r="17" fill="url(#spark)"/><circle r="5" fill="#ffda85" stroke="white" stroke-width="2"/></g>';
  focusLine = edge ? toward(edge.u, edge.v) : null;
  const tag = $("tag");
  tag.innerHTML = "";
  if (edge) {
    const mid = focusLine(0.5),
      a = points[edge.u],
      b = points[edge.v];
    const vertical = Math.abs(a.y - b.y) > Math.abs(a.x - b.x) * 0.82;
    const offsets = vertical
      ? [
          [64, 0],
          [-64, 0],
          [72, 19],
          [-72, -19],
        ]
      : [
          [0, 32],
          [0, -32],
          [24, 38],
          [-24, -38],
        ];
    const valid = ([dx, dy]) =>
      mid.y + dy > 16 &&
      mid.y + dy < svgHeight() - 16 &&
      mid.x + dx > 47 &&
      mid.x + dx < 950 &&
      Object.values(points).every(
        (p) => Math.abs(p.x - mid.x - dx) > radius + 49 || Math.abs(p.y - mid.y - dy) > radius + 18,
      );
    for (const d of [40, 52, 70, 90])
      for (const sign of [1, -1]) {
        for (const x of [0, 32, -32, 65, -65]) offsets.push([x, d * sign]);
      }
    const [dx, dy] = offsets.find(valid) || offsets[0];
    const x = mid.x + dx,
      y = mid.y + dy;
    const value = fmt(edge.edge_cost) + " phút";
    tag.innerHTML = `<g transform="translate(${x} ${y})"><rect x="-46" y="-15" width="92" height="30" rx="7" fill="#fffafa" stroke="#aa406d"/><text dy=".35em" fill="#a03963" font-size="15">${value}</text></g>`;
  }
  for (const g of $("stations").children) {
    const id = g.dataset.node;
    const waiting = e.open.some((o) => o.node === id),
      closed = e.closed.includes(id);
    let [fill, stroke, txt] = closed
      ? ["#dce4eb", "#8ba0b3", "#445c70"]
      : waiting
        ? ["#eaf2ff", color.blue, "#285b90"]
        : ["#fffdf8", "#97aabc", "#50657b"];
    if (id === route.start || id === route.goal)
      [fill, stroke, txt] = [
        id === route.start ? color.ink : "#fffdf8",
        color.ink,
        id === route.start ? "white" : color.ink,
      ];
    if (id === active && !final) [fill, stroke, txt] = ["#ffe3a5", "#b06a0b", "#75440c"];
    if (id === edge?.v) [fill, stroke, txt] = ["#fff1f5", color.rose, color.rose];
    if ((id === edge?.v && edge.status === "updated" && committed) || (final && route.path.includes(id)))
      [fill, stroke, txt] = [color.green, color.green, "white"];
    const disc = g.querySelector(".disc"),
      halo = g.querySelector(".halo");
    disc.setAttribute("fill", fill);
    disc.setAttribute("stroke", stroke);
    g.querySelector("text").setAttribute("fill", txt);
    halo.setAttribute(
      "stroke",
      id === active && !final
        ? color.amber
        : id === edge?.v
          ? stroke
          : e.end && e.open[0]?.node === id && committed
            ? color.blue
            : "none",
    );
  }
}
function why(list) {
  if (!list.length) return "OPEN đã cạn.";
  const [a, b] = list;
  if (!b) return a.node + " là nút duy nhất còn chờ.";
  const x = a.priority_raw || a,
    y = b.priority_raw || b;
  if (x.f === y.f)
    return x.h === y.h
      ? "Cùng f và h. Chọn " + a.node + " theo mã nút."
      : "Cùng f. Chọn " + a.node + " vì h nhỏ hơn " + b.node + ".";
  const n = precision(x.f, [x.f, y.f], 2);
  return (
    "Chọn " +
    a.node +
    " vì f ≈ " +
    fmt(x.f, n) +
    " nhỏ nhất, tiếp đến là " +
    b.node +
    " (" +
    fmt(y.f, n) +
    ")."
  );
}
const term = (id, label) => '<a href="#theory/' + id + '">' + label + "</a>";
function describe(e, mode) {
  const r = route,
    s = e.step,
    a = e.edge,
    v = a?.v;
  const title = "Mở rộng " + e.expanded + " / " + r.nodes_expanded;
  if (e.kind === "init")
    return [
      "Khởi tạo",
      small ? "Ví dụ tính tay" : "TD-A*",
      "Xuất phát từ " + r.start,
      nameOf(r.start) + " → " + nameOf(r.goal),
      [
        ["Giờ xuất phát", r.departure_str],
        [term("heuristic", "g") + " · Đã đi", "0 phút"],
        [term("heuristic", "h") + " · Ước lượng", fmt(s.current_h, 4) + " phút"],
        [tex(T`\tdf f = \tdg g + \tdh h`), fmt(s.current_f, 4)],
      ],
      "Đưa " + r.start + " vào OPEN",
      "Bắt đầu với chi phí bằng 0. Chọn nút có f nhỏ nhất để mở rộng.",
    ];
  if (e.kind === "missing")
    return [
      "Kết thúc",
      "",
      "Không có đường",
      "OPEN đã cạn.",
      [],
      "Dừng tìm kiếm",
      "Không còn nút nào có thể mở rộng.",
    ];
  if (e.kind === "empty")
    return [title, "", e.node, "Không có cạnh đi ra.", [], "Kết thúc lượt", why(e.open)];
  if (e.kind === "goal")
    return [
      "Chốt đích",
      "OPEN → CLOSED",
      r.goal + " được chọn",
      nameOf(r.goal),
      [
        ["Chi phí " + tex(tint("g", "g")), fmt(s.current_g, 4) + " phút"],
        ["Tại đích", tex("h=0")],
        [tex(T`\tdf f = \tdg g + \tdh h`), fmt(s.current_f, 4)],
        ["Còn trong OPEN", e.open.length + " nút"],
      ],
      "Đủ điều kiện dừng",
      "Đích đã được lấy khỏi OPEN với f nhỏ nhất. Không mở rộng các cạnh đi ra từ đích.",
      true,
    ];
  if (e.kind === "trace" || e.kind === "result") {
    const back = e.kind === "trace";
    return [
      back ? "Truy vết" : "Kết quả",
      r.edge_ids.length + " cạnh",
      back ? "Lần theo nút cha" : r.start + " → " + r.goal,
      nameOf(r.start) + " → " + nameOf(r.goal),
      [
        ["Khởi hành", r.departure_str],
        ["Thời gian dự báo", tex("\\sum w_i \\approx " + num(r.total_predicted_min)) + " phút"],
        ["Đến đích dự kiến", clock(r.arrival_min)],
        ["Số nút mở rộng", r.nodes_expanded + " nút"],
      ],
      back ? "Từ đích về nguồn" : "Tuyến được chọn",
      back ? [...r.path].reverse().join(" ← ") : r.path.join(" → "),
      true,
    ];
  }
  const edge = byId(a.edge_id),
    arr = s.current_arrival_min;
  const accepted = ["updated", "pushed"].includes(a.status);
  const compare = a.old_g != null;
  let heading,
    reason,
    good = false;
  if (a.status === "updated") {
    heading = "Đổi cha của " + v;
    reason =
      a.previous_parent +
      " → " +
      a.u +
      ". Chi phí giảm từ " +
      fmt(a.old_g, 4) +
      " xuống " +
      fmt(a.tentative_g, 4) +
      " phút.";
    good = true;
  } else if (a.status === "pushed") {
    heading = "Thêm " + v + " vào OPEN";
    reason = "Chưa có đường đến " + v + ". Ghi " + a.u + " làm nút cha.";
    if (v === r.goal) {
      heading = "Đã thấy đích, có dừng chưa?";
      const first = e.open[0];
      reason =
        first && first.node !== v
          ? first.node + " đang đứng trước " + v + " trong OPEN. Chỉ dừng khi lấy đích ra."
          : "Chỉ dừng khi lấy " + v + " khỏi OPEN với f nhỏ nhất.";
    }
  } else if (a.status === "skipped_closed") {
    heading = "Bỏ qua " + v;
    reason = v + " đã thuộc CLOSED. Không thay đổi cha hoặc hàng đợi.";
  } else {
    heading = "Giữ đường đến " + v;
    reason = "Đi qua " + a.u + " không cải thiện g. Giữ " + a.previous_parent + " làm nút cha.";
  }
  if (e.end) reason += " " + why(e.open);
  if (e.end && mode === "node" && s.relaxed_edges.length > 1) {
    const changes = s.relaxed_edges.filter((o) => o.status === "updated");
    const added = s.relaxed_edges.filter((o) => o.status === "pushed");
    const found = added.some((o) => o.v === r.goal);
    heading = found
      ? "Đã thấy đích, chưa chốt"
      : changes.length
        ? "Đổi cha của " + changes.map((o) => o.v).join(", ")
        : added.length
          ? "Thêm " + added.map((o) => o.v).join(", ") + " vào OPEN"
          : "Giữ nguyên các đường đã biết";
    reason =
      (found
        ? "Phải lấy đích khỏi OPEN mới dừng. "
        : changes.map((o) => o.previous_parent + " → " + o.u + ". ").join("")) + why(e.open);
    good = changes.length > 0;
  }
  const n = operands(e);
  const formula = accepted
    ? tex(n.priorityG + "+" + n.estimate + "\\approx" + n.total)
    : tex(n.candidate + "\\geq" + n.prev);
  return [
    title,
    e.summary
      ? s.relaxed_edges.length + " cạnh đi ra"
      : "Cạnh " + (e.edgeIdx + 1) + "/" + s.relaxed_edges.length,
    a.u + " → " + v,
    a.edge_id + " · " + (edge.road_name || "Bảng thời gian tính tay"),
    [
      ["Tới " + a.u + " · " + tex("t_0+g"), r.departure_str + " → " + clock(arr)],
      [
        arr > 540 ? "Tra lúc 09:00" : small && arr > 445 ? "Tra biên 07:25" : "Chi phí " + a.edge_id,
        tex(
          (Math.abs(e.base - a.edge_cost) >= 0.001 ? num(e.base, 2) + "\\to " : "w\\approx ") + n.weight,
        ) + " phút",
      ],
      [tex("g'(v)"), tex(n.initial + "+" + n.weight + "\\approx" + n.next)],
      [
        accepted
          ? term("heuristic", tex("f=g'+h"))
          : compare
            ? tex("g'") + " và " + tex("g") + " cũ"
            : "Quyết định",
        a.status === "skipped_closed" ? "Đã đóng" : formula,
      ],
    ],
    heading,
    reason,
    good,
  ];
}
let track, lineIndex, lastQ;
function explanation(e, mode, detailed) {
  track = null;
  lineIndex = -1;
  lastQ = null;
  const steps = detailed && e.edge;

  const [stage, count, title, subtitle, rows, heading, reason, good] = describe(e, mode);
  $("calculation").innerHTML =
    formulaControls() +
    `<div><div class="eyebrow">${stage}<span>${count}</span></div><h2>${title}</h2>
    <div class="work-links"><p class="subtitle">${subtitle}</p>${e.edge ? '<button class="plain" data-expand>Chi tiết</button>' : ""}</div></div>
    ${
      steps
        ? '<div class="single-work">' + stageHTML() + workControls() + "</div>"
        : `
    <dl class="metrics">${rows.map(([k, v]) => "<div><dt>" + k + "</dt><dd>" + v + "</dd></div>").join("")}</dl>`
    }
    <div class="decision-stack">${e.edge ? `<div class="prior"><h3>Vì sao xét ${e.node}?</h3><p>${why(e.before)}</p></div>` : ""}
    <div class="note ${good ? "good" : ""}"><h3>${heading}</h3><p>${reason}</p>
    ${e.edge ? `<button class="plain" data-list="edges">Xem ${e.step.relaxed_edges.length} cạnh của ${e.node}</button>` : ""}</div></div>`;
  pressed($("calculation"), detailed);
  if (steps) {
    const root = $("calculation").querySelector(".equation-track");
    const lines = edgeWork(e);
    track = createTrack(root, lines);
    const previous = document.createElement("div");
    previous.className = "previous-line";
    previous.setAttribute("aria-hidden", "true");
    previous.innerHTML = lines
      .slice(0, -1)
      .map((line) => "<span>" + tex(line.parts.join(" ")) + "</span>")
      .join("");
    root.before(previous);
  }
}
function queue(e, compact) {
  const shown = compact ? e.open.slice(0, 5) : e.open,
    extra = e.open.length - shown.length;
  const list = $("open-set");
  list.classList.toggle("compact", compact);
  list.style.setProperty("--slots", Math.max(5, shown.length + (extra ? 1 : 0)));
  $("open-count").textContent = e.open.length + " nút";
  const values = e.open.map((o) => o.priority_raw?.f ?? o.f);
  list.innerHTML =
    shown
      .map((o, i) => {
        const n = precision(values[i], values, compact ? 2 : 4);
        const cls =
          i === 0 && e.kind !== "goal" && e.kind !== "result" && e.kind !== "trace"
            ? "winner"
            : !e.pending && o.node === e.edge?.v
              ? e.edge.status === "updated"
                ? "changed"
                : "fresh"
              : "";
        return (
          "<button " +
          action(o.node) +
          ' class="' +
          cls +
          '" style="min-width:' +
          Math.max(64, 32 + n * 9) +
          'px"><b>' +
          o.node +
          "</b><span>" +
          (compact ? "f ≈ " : "") +
          fmt(values[i], n) +
          "</span></button>"
        );
      })
      .join("") +
    (extra
      ? '<button data-list="open"><b>+' +
        extra +
        " nút</b><span>" +
        (e.open.slice(5).some((o) => o.node === e.edge?.v)
          ? (e.pending ? "Đang xét " : "Vừa xét ") + e.edge.v
          : "Xem tất cả") +
        "</span></button>"
      : "");
  if (!e.open.length) list.innerHTML = "<small>Không còn nút chờ</small>";
  $("closed-count").textContent = e.closed.length + " nút ▾";
  $("closed-set").innerHTML =
    (e.closed.length > 4 ? '<button data-list="closed">+' + (e.closed.length - 4) + "</button>" : "") +
      e.closed
        .slice(-4)
        .map((id) => "<button " + action(id) + ">" + id + "</button>")
        .join("") || "<small>Chưa có nút nào được chốt</small>";
  $("upcoming").textContent = ["goal", "trace", "result"].includes(e.kind)
    ? "Đã chốt " + route.goal + " · " + e.expanded + " lần mở rộng"
    : e.edge && !e.end
      ? "Đang mở rộng " + e.node
      : e.open.length
        ? "Tiếp theo → " + e.open[0].node + "   ·   f ≈ " + fmt(values[0], 4)
        : "OPEN đã cạn";
}

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let lastEvent,
  settled,
  showing,
  slides = [],
  lastPhase;
export function visibleState() {
  return showing;
}

function moveQueue(e, compact, reason) {
  const list = $("open-set");
  const folding =
    reason === "density" && compact && !reduced()
      ? [...list.children].slice(5).map((el) => [el, el.getBoundingClientRect()])
      : [];
  const old = new Map([...list.children].map((el) => [el.dataset.node, el.getBoundingClientRect()]));
  queue(e, compact);
  slides = [];
  if (reduced()) return;
  if (folding.length) {
    const target = list.lastElementChild.getBoundingClientRect();
    for (const [el, rect] of folding) {
      const ghost = el.cloneNode(true);
      ghost.inert = true;
      ghost.className = "folding";
      Object.assign(ghost.style, {
        left: rect.left + "px",
        top: rect.top + "px",
        width: rect.width + "px",
        height: rect.height + "px",
      });
      document.body.append(ghost);
      const motion = ghost.animate(
        [
          { opacity: 0.95 },
          { opacity: 0, transform: "translateX(" + (target.left - rect.left) + "px) scale(.6)" },
        ],
        { duration: 360, easing: "ease-out" },
      );
      motion.onfinish = motion.oncancel = () => ghost.remove();
    }
  }
  for (const el of list.children) {
    const r = el.getBoundingClientRect(),
      before = old.get(el.dataset.node);
    const start = before
      ? before.left - r.left
      : reason === "density"
        ? (old.get(undefined)?.left ?? list.getBoundingClientRect().right) - r.left
        : 0;
    if (reason === "density") {
      el.animate(
        [
          {
            transform:
              "translateX(" + start + "px) scale(" + (before ? before.width / r.width : 0.65) + ")",
            opacity: before ? 1 : 0,
          },
          { transform: "none", opacity: 1 },
        ],
        { duration: 390, easing: "cubic-bezier(.2,.75,.22,1)" },
      );
    } else if (!reason) {
      slides.push({ el, start, fresh: !before });
    }
  }
}
function fly(point, t) {
  const comet = $("comet");
  comet.setAttribute("transform", "translate(" + point.x + " " + point.y + ")");
  comet.setAttribute("opacity", Math.min(1, t * 7, (1 - t) * 7));
}
function animateRoute(e, t) {
  const reverse = e.kind === "trace",
    n = route.edge_ids.length;
  const ms = t * (reverse ? n * 400 + 500 : 1600);
  const step = ms / (reverse ? 400 : 1200 / n);
  [...$("lines").querySelectorAll(".segment")].forEach((line, i) => {
    const j = reverse ? n - i - 1 : i,
      q = clamp(step - j);
    line.setAttribute("stroke-dashoffset", reverse ? 1 - q : 0);
    line.setAttribute("stroke", reverse ? "#206f61" : q === 1 ? "#186650" : "#569889");
    if (q > 0 && q < 1)
      fly(toward(route.path[i], route.path[i + 1])(reverse ? 1 - q : q), clamp(step / n));
  });
  if (reverse)
    for (const g of $("stations").children) {
      const k = route.path.indexOf(g.dataset.node);
      if (k >= 0) g.style.opacity = 0.54 + 0.46 * smooth(step - (n - k) + 1);
    }
}
export function renderFrame(e, prefs, t, prev, reason) {
  const { mode, compact } = prefs;
  const instant = reduced();
  const spec = timing(e, mode, prefs.detailed),
    ms = spec.duration * t;
  const ready = !e.edge || ms >= spec.commit;
  const fresh = e !== lastEvent || reason;
  if (fresh || ready !== settled) {
    const pending = !ready && prev;
    showing = pending
      ? {
          ...e,
          pending: true,
          parents: prev.parents,
          known: prev.known,
          open: prev.open.filter((o) => o.node !== e.node),
          end: false,
        }
      : e;
    drawState(showing, ready);
    if (fresh) explanation(e, mode, prefs.detailed);
    moveQueue(showing, compact, reason || (t === 1 ? "jump" : ""));
    lastEvent = e;
    settled = ready;
    lastPhase = -1;
  }
  if (e.kind === "init") return;
  $("comet").setAttribute("opacity", 0);
  if (!e.edge) {
    if (e.kind === "trace" || e.kind === "result") animateRoute(e, instant ? 1 : t);
    return;
  }
  const travel = clamp((ms - spec.pick) / spec.travel);
  const q = instant ? 1 : smooth(travel),
    a = focusLine(0);
  const b = focusLine((1 - (radius + 3) / a.dist) * q);
  const front = $("front");
  for (const [k, v] of Object.entries({ x1: a.x, y1: a.y, x2: b.x, y2: b.y })) front.setAttribute(k, v);
  front.setAttribute("opacity", q > 0 ? 1 : 0);
  if (e.edge.status.startsWith("skipped")) front.setAttribute("stroke-dasharray", "8 6");
  if (e.edge.status === "updated" && ready) {
    front.setAttribute("stroke", color.green);
    front.removeAttribute("marker-end");
    if ($("old-route"))
      $("old-route").style.opacity = instant ? 0 : 1 - smooth((ms - spec.commit) / 650);
  }
  $("tag").setAttribute("opacity", instant ? 1 : smooth((travel - 0.45) * 3));
  if (!instant) fly(b, travel);
  const pulse = spec.pick && !instant ? Math.sin(Math.PI * clamp(ms / 350)) : 0;
  const halo = $("stations").querySelector('[data-node="' + e.node + '"] .halo');
  halo.setAttribute("r", radius + 7 + pulse * 6);
  halo.setAttribute("stroke-width", 2 + pulse * 2);
  const phase = instant ? 4 : Math.floor(ms / 15);
  if (spec.steps) {
    const index = spec.steps.findLastIndex((start) => start <= ms);
    const q = instant || !index ? 1 : smooth((ms - spec.steps[index]) / 320);
    if (lineIndex !== index || q !== lastQ) {
      if (lineIndex !== index) {
        const previous = $("calculation").querySelector(".previous-line");
        previous.children[lineIndex - 1]?.classList.remove("shown");
        previous.children[index - 1]?.classList.add("shown");
        showCaption($("calculation"), edgeWork(e), index);
      }
      track.paintFrame(index, q);
      const previous = $("calculation").querySelector(".previous-line .shown");
      if (previous) {
        previous.style.opacity = 0.9 * q;
        previous.style.transform = "translateY(" + (1 - q) * 4 + "px)";
      }
      lineIndex = index;
      lastQ = q;
    }
  } else if (lastPhase !== phase) {
    lastPhase = phase;
    const rows = $("calculation").querySelectorAll(".metrics>div");
    const onset = [0, spec.pick + spec.travel * 0.38, spec.pick + spec.travel, spec.commit - 160];
    rows.forEach((row, i) => {
      const p = instant ? 1 : smooth((ms - onset[i]) / 180);
      row.style.opacity = p;
      row.style.transform = "translateY(" + (1 - p) * 5 + "px)";
    });
  }
  const note = $("calculation").querySelector(".note");
  const lift = instant ? +ready : smooth((ms - spec.commit) / 240);
  const prior = $("calculation").querySelector(".prior");
  prior.style.opacity = instant ? +!ready : 1 - smooth((ms - spec.commit + 190) / 190);
  prior.style.visibility = ready ? "hidden" : "visible";
  note.style.opacity = lift;
  note.style.transform = "translateY(" + (1 - lift) * 7 + "px)";
  note.style.visibility = ready ? "visible" : "hidden";
  const shift = instant ? 1 : smooth(ready ? (ms - spec.commit) / 450 : ms / 350);
  for (const { el, start, fresh } of slides) {
    el.style.transform =
      "translate(" + (1 - shift) * start + "px," + (fresh ? (1 - shift) * 9 : 0) + "px)";
    if (fresh) el.style.opacity = shift;
  }
  if (shift === 1) slides = [];
}

function detail(title, subtitle, rows, links) {
  $("calculation").hidden = true;
  $("detail").hidden = false;
  $("detail").innerHTML =
    '<button class="plain" id="close-detail">← Quay lại phép tính</button><h2>' +
    title +
    "</h2><p>" +
    subtitle +
    "</p><dl>" +
    rows.map(([k, v]) => '<div class="pair"><dt>' + k + "</dt><dd>" + v + "</dd></div>").join("") +
    "</dl>" +
    links;
  $("inspector").scrollTop = 0;
  $("close-detail").focus({ preventScroll: true });
  if (innerWidth < 920) $("detail").scrollIntoView({ block: "nearest" });
}
export function inspectNode(id, e) {
  const row = e.known[id],
    g = row?.g;
  const status =
    e.node === id && e.kind === "edge"
      ? "Đang mở rộng"
      : e.closed.includes(id)
        ? "Đã xét"
        : row
          ? "Đang chờ"
          : "Chưa phát hiện";
  const connected = graph.edges.filter((a) => a.u === id || a.v === id);
  detail(
    id + " · " + nameOf(id),
    status,
    [
      [tex(tint("g", "g")) + " · Đã đi", fmt(g, 4)],
      [tex(tint("h", "h")) + " · Ước lượng", fmt(route.heuristics[id], 4)],
      [tex(tint("f", "f=g+h")) + " · Ưu tiên", fmt(row?.f, 4)],
      ["Nút cha", e.parents[id] || "—"],
      ["Giờ đến", g == null ? "—" : clock(route.departure_min + g)],
    ],
    "<p>Cạnh liên quan</p>" +
      connected
        .map((a) => "<button " + action(a.edge_id, "road") + ">" + a.u + " → " + a.v + "</button>")
        .join(""),
  );
}
export function inspectRoad(id, e, price) {
  const a = byId(id),
    other = roads.get(pair(a.u, a.v)).find((o) => o !== a);
  const time = e.step.current_arrival_min;
  const ref = e.edge?.edge_id === id ? e.edge : null;
  detail(
    a.u + " → " + a.v,
    id + " · " + (a.road_name || "Ví dụ tính tay"),
    [
      ["Giờ khởi hành", clock(route.departure_min)],
      ["Giờ tới " + e.node, clock(time)],
      ["Giờ tra bảng", clock(small ? Math.min(445, time) : Math.min(540, time))],
      ["Đường vắng", fmt(a.free_flow_time_min) + " phút"],
      [tex(tint("w", "w(t)")) + " · Qua cạnh", price == null ? "Đang tải…" : fmt(price, 4) + " phút"],
    ],
    (ref ? "<p>" + (e.pending ? "Đang xét" : decisions[ref.status]) + "</p>" : "") +
      (other ? "<button " + action(other.edge_id, "road") + ">Đảo chiều</button>" : "") +
      (small
        ? "<p>V02 · 07:05 → 6 phút, 07:10 → 6 phút, 07:20 → 7 phút, 07:25 → 12 phút. V01 luôn 5 phút. V03 và V04 luôn 7 phút.</p>"
        : '<button data-profile="' + id + '">Xem hồi quy</button>'),
  );
}
export function showList(kind, e) {
  const title = kind === "open" ? "OPEN" : kind === "closed" ? "CLOSED" : "Các cạnh từ " + e.node;
  let body = "";
  if (kind === "edges")
    body = e.step.relaxed_edges
      .map(
        (a, i) =>
          '<button data-edge-step="1" data-seek="' +
          (e.index - e.edgeIdx + i) +
          '">' +
          a.u +
          " → " +
          a.v +
          " · " +
          (i > e.edgeIdx
            ? "Chưa xét"
            : e.pending && i === e.edgeIdx
              ? "Đang xét"
              : decisions[a.status]) +
          "</button>",
      )
      .join("");
  else
    body = (kind === "open" ? e.open.map((r) => r.node) : e.closed)
      .map((id) => "<button " + action(id) + ">" + id + " · f ≈ " + fmt(e.known[id].f, 4) + "</button>")
      .join("");
  $("list-body").innerHTML = "<h2>" + title + "</h2>" + (body || "Chưa có nút");
  $("listing").showModal();
}
