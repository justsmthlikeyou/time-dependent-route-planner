// Dùng quyết định và thứ tự ưu tiên của máy chủ, kể cả khi hai số hiển thị trùng nhau.
export function buildReplay(route, costs = {}) {
  const events = [],
    nodeStops = [],
    edgeStops = [],
    markers = [];
  const rows = new Map(),
    parents = {};
  let expanded = 0,
    seenGoal = false;
  function emit(kind, step, fields = {}, stop = true) {
    const index = events.length;
    const event = {
      index,
      kind,
      stepIdx: step.step_idx,
      step,
      expanded,
      node: step.current_node,
      closed: step.closed_set,
      parents: { ...parents },
      known: Object.fromEntries(rows),
      open: [],
      ...fields,
    };
    events.push(event);
    edgeStops.push(index);
    if (stop) nodeStops.push(index);
    return event;
  }
  function mark(type, label) {
    markers.push({ type, label, index: events.length - 1 });
  }
  for (const step of route.steps) {
    const { action, current_node: u, relaxed_edges: edges } = step;
    if (action === "init") {
      for (const row of step.open_set) rows.set(row.node, row);
      emit("init", step, { open: step.open_set });
      continue;
    }
    const before = events.at(-1).open;
    const remaining = before.filter((row) => row.node !== u);
    if (action === "goal_reached") {
      emit("goal", step, { open: remaining });
      mark("goal", "Chốt đích " + u);
      continue;
    }
    expanded++;
    if (!edges.length) emit("empty", step, { open: remaining });
    edges.forEach((edge, edgeIdx) => {
      const { v, status, edge_id: id } = edge;
      if (status === "pushed" || status === "updated") {
        parents[v] = u;
        rows.set(v, {
          node: v,
          g: edge.tentative_g,
          h: edge.h_v,
          f: edge.new_f,
          priority_raw: edge.priority_raw,
          parent: u,
        });
      }
      const end = edgeIdx === edges.length - 1;
      const open = edge.open_after_ids.map((key) => rows.get(key));
      emit("edge", step, { edge, edgeIdx, open, before, end, base: costs[id] }, end);
      if (!edgeIdx) mark("expand", "Mở rộng " + u);
      if (Math.abs(edge.edge_cost - costs[id]) >= 0.001) mark("cost", id + " · đổi chi phí theo giờ");
      if (status === "updated") mark("update", "Đổi cha của " + v);
      if (!seenGoal && v === route.goal && status === "pushed") {
        seenGoal = true;
        mark("found", "Lần đầu thấy " + v);
      }
    });
  }
  const last = events.at(-1);
  if (route.found) emit("trace", last.step, { open: last.open });
  emit(route.found ? "result" : "missing", last.step, { open: last.open });
  mark("result", route.found ? "Tuyến kết quả" : "Hết nút chờ");
  // Mỗi lượt chỉ diễn hoạt một cạnh tiêu biểu. OPEN và cha là trạng thái cuối lượt.
  const summaries = new Map();
  for (const end of nodeStops) {
    const event = events[end];
    if (!event.edge) continue;
    const group = events.slice(end - event.edgeIdx, end + 1);
    const focus =
      group.find((e) => e.edge.status === "updated") ||
      group.find((e) => e.edge.v === route.goal) ||
      group.find((e) => e.edge.status === "pushed" && Math.abs(e.base - e.edge.edge_cost) >= 0.001) ||
      group.find((e) => e.edge.status === "pushed") ||
      group.find((e) => e.edge.status !== "skipped_closed") ||
      event;
    summaries.set(end, {
      ...event,
      summary: true,
      edge: focus.edge,
      base: focus.base,
      focusIndex: focus.index,
    });
  }
  return { events, nodeStops, edgeStops, markers, route, summaries };
}

export function seek(replay, index, mode, direction) {
  const stops = mode === "edge" ? replay.edgeStops : replay.nodeStops;
  return direction > 0
    ? (stops.find((i) => i > index) ?? stops.at(-1))
    : (stops.findLast((i) => i < index) ?? 0);
}

export function precision(value, values, minimum) {
  const others = values.filter((v) => v !== value);
  let n = minimum;
  while (n < 12 && others.some((v) => v.toFixed(n) === value.toFixed(n))) n += 2;
  return n;
}
