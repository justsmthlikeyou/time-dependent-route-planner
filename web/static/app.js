import { timing, createPlayer } from "./player.mjs";
import { allLines, reduceMotion, tex, T } from "./math.mjs";
import { edgeWork } from "./edge-work.mjs";
import { buildReplay, seek } from "./replay.mjs";

import {
  $,
  clock,
  visibleState,
  mountGraph,
  renderFrame,
  traffic,
  inspectNode,
  inspectRoad,
  showList,
} from "./simulation.mjs";

const qs = new URLSearchParams(location.search);
const views = {
  simulation: $("simulation"),
  profile: $("profile-view"),
  compare: $("compare-view"),
  theory: $("theory"),
};
let network,
  active,
  small = false,
  replay,
  player,
  config,
  view = "simulation",
  version = 0,
  inspection = 0,
  loaded = 0;
let lastEdge,
  selectedEdge,
  returnFocus,
  stage = false,
  simFocus,
  scroll = 0;
let compact = readDensity("normal", false);
const snapshots = new Map();
const current = () => (player ? replay.events[player.index] : null);
const mathModes = new Map();
const activeEvent = () =>
  player.frameMode === "node" ? replay.summaries.get(player.index) || current() : current();
const prefs = () => ({
  compact,
  detailed: player?.detailed,
  mode: player?.frameMode || $("mode").value,
});
function readDensity(slot, fallback) {
  try {
    return JSON.parse(localStorage.getItem("td-density-" + slot)) ?? fallback;
  } catch {
    return fallback;
  }
}
function report(error) {
  $("error").hidden = !error;
  $("error").textContent = error?.message || "";
}
async function request(path, params = {}) {
  const response = await fetch("/api/" + path + "?" + new URLSearchParams(params));
  const data = await response.json();
  if (!response.ok)
    throw Error(typeof data.detail === "string" ? data.detail : "Thông số không hợp lệ.");
  return data;
}
function snapshot(model, time) {
  const key = model + ":" + time;
  if (!snapshots.has(key)) {
    if (snapshots.size > 150) snapshots.delete(snapshots.keys().next().value);
    snapshots.set(
      key,
      request("traffic-snapshot", { model, time_min: time }).catch((err) => {
        snapshots.delete(key);
        throw err;
      }),
    );
  }
  return snapshots.get(key);
}
function cityConfig() {
  const [h, m] = $("departure").value.split(":").map(Number);
  return {
    start: $("origin").value,
    goal: $("destination").value,
    departure: h * 60 + m,
    model: $("model").value,
  };
}
function setCity(c) {
  $("origin").value = c.start;
  $("destination").value = c.goal;
  $("model").value = c.model;
  $("departure").value = clock(c.departure, false);
}
function controls() {
  const playing = player?.playing;
  $("play").setAttribute("aria-label", playing ? "Tạm dừng" : "Phát");
  $("play")
    .querySelector("path")
    .setAttribute("d", playing ? "M5 4H10V20H5ZM14 4H19V20H14Z" : "M6 3 21 12 6 21Z");
  $("run").textContent = player?.index > 0 ? "Chạy lại" : "Chạy mô phỏng";
  for (const id of ["play", "reset-step", "prev", "next", "timeline", "finish"]) {
    $(id).disabled =
      !player ||
      (id === "prev" && !player.index) ||
      (id === "next" && player.index === replay.events.length - 1);
  }
}
function stop() {
  player?.pause();
  controls();
}
function closeDetail(restore = false) {
  inspection++;
  $("detail").hidden = true;
  $("calculation").hidden = false;
  if (restore) {
    selectedEdge = null;
    returnFocus?.focus({ preventScroll: true });
  }
}
function togglePlay() {
  if (!player) return;
  closeDetail();
  if (player.playing) stop();
  else player.play();
  controls();
}
function go(i, how = "edge") {
  if (!player) return;
  closeDetail();
  selectedEdge = null;
  player.seekTo(Number(i) || 0, how);
}
function step(n) {
  if (player) go(seek(replay, player.index, $("mode").value, n), $("mode").value);
}
let previous = -1;
function frame(i, t, reason) {
  const e = player.frameMode === "node" ? replay.summaries.get(i) || replay.events[i] : replay.events[i];
  const newFrame = i !== previous || reason;
  if (newFrame) {
    if (previous !== i) selectedEdge = null;
    previous = i;
    if (!small) lastEdge = e.edge?.edge_id;
    $("inspector").scrollTop = 0;
    $("position").textContent = i + 1 + "/" + replay.events.length;
    $("timeline").setAttribute("aria-valuetext", "Cảnh " + (i + 1) + " · " + e.node);
    controls();
    updateTraffic();
  }
  if (!player.playing) controls();
  const value = player.from + (i - player.from) * t;
  $("timeline").value = value;
  $("timeline").style.setProperty("--progress", (100 * value) / (replay.events.length - 1) + "%");
  const before = player.from === i && e.edge ? i - (e.summary ? e.edgeIdx + 1 : 1) : player.from;
  renderFrame(e, prefs(), t, replay.events[before], reason);
}
function refresh(reason = "refresh") {
  if (player) frame(player.index, player.progress, reason);
}
function setDensity(value, remember = true) {
  compact = value;
  $("full").setAttribute("aria-pressed", !compact);
  $("compact").setAttribute("aria-pressed", compact);
  if (remember)
    try {
      localStorage.setItem("td-density-" + (stage ? "stage" : "normal"), String(value));
    } catch {}
  refresh("density");
}
function present(value) {
  stage = value;
  document.body.classList.toggle("stage", stage);
  $("presentation").textContent = stage ? "Thoát trình chiếu" : "Trình chiếu";
  setDensity(readDensity(stage ? "stage" : "normal", stage), false);
}
async function presentation() {
  if (stage) {
    present(false);
    if (document.fullscreenElement) await document.exitFullscreen();
    return;
  }
  present(true);
  try {
    await document.documentElement.requestFullscreen();
  } catch {
    /* Vẫn trình chiếu trong cửa sổ. */
  }
}
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && stage) present(false);
});
async function updateTraffic() {
  const e = current();
  if (!active) return;
  if (small || !$("traffic-toggle").checked || !e) {
    traffic(null);
    return;
  }
  try {
    const data = await snapshot(config.model, e.step.eval_time_raw);
    if (current() === e && $("traffic-toggle").checked) traffic(data);
  } catch (err) {
    if (current() === e) report(err);
  }
}
function marks() {
  if (!replay) return;
  const width = $("marks").clientWidth || 340,
    last = replay.events.length - 1;
  const groups = [];
  for (const m of replay.markers) {
    const prior = groups.at(-1);
    if (prior && ((m.index - prior[0].index) * width) / last < 36) prior.push(m);
    else groups.push([m]);
  }
  $("marks").replaceChildren();
  for (const group of groups) {
    const btn = document.createElement("button");
    const m = group.find((m) => m.type === "found" || m.type === "update") || group[0];
    btn.style.left = (100 * group[0].index) / last + "%";
    btn.title = group.map((m) => m.label).join(" · ");
    btn.setAttribute("aria-label", btn.title);
    btn.innerHTML = '<i class="' + m.type + '"></i>';
    btn.onclick = () => {
      if (group.length === 1) return go(m.index);
      stop();
      $("list-body").innerHTML =
        "<h2>Mốc sự kiện</h2>" +
        group.map((a) => '<button data-seek="' + a.index + '">' + a.label + "</button>").join("");
      $("listing").showModal();
    };
    $("marks").append(btn);
  }
}
async function loadRun(play = false, initial = false) {
  const ticket = ++version;
  report(null);
  closeDetail();
  player?.dispose();
  player = null;
  replay = null;
  previous = -1;
  controls();
  $("run").disabled = true;
  $("four").setAttribute("aria-pressed", small);
  $("city").setAttribute("aria-pressed", !small);
  for (const id of ["route-fields", "traffic-label", "samples"]) $(id).hidden = small;
  $("small-fields").hidden = !small;
  for (const id of ["origin", "destination", "departure", "model"]) $(id).disabled = small;
  selectedEdge = lastEdge = null;
  const c = small ? { departure: Number($("small-time").value) } : cityConfig();
  try {
    for (const id of ["origin", "destination"]) $(id).title = $(id).selectedOptions[0]?.title || "";
    if (!small && (!Number.isFinite(c.departure) || c.departure < 390 || c.departure > 520))
      throw Error("Chọn giờ khởi hành từ 06:30 đến 08:40.");
    if (!small && c.start === c.goal) throw Error("Hãy chọn điểm đến khác điểm đi.");
    const data = small ? await request("example/four", c) : null;
    const [result, base] = data
      ? [data.route, data.departure_costs]
      : await Promise.all([
          request("route", c),
          snapshot(c.model, c.departure).then((s) =>
            Object.fromEntries(Object.entries(s.edges).map(([k, v]) => [k, v.cost_raw])),
          ),
        ]);
    if (ticket !== version) return;
    active = data || network;
    config = c;
    replay = buildReplay(result, base);
    $("simulation").classList.remove("invalid");
    mountGraph(active, result);
    $("timeline").max = replay.events.length - 1;
    $("timeline").step = "any";
    marks();
    player = createPlayer(replay, frame);
    if (initial && qs.has("math")) mathModes.set(small, qs.get("math") === "step");
    player.setDetailed(mathModes.get(small) ?? small);
    player.setMode($("mode").value);
    player.setRate(Number($("speed").value));
    if (initial && qs.has("step")) {
      const target = qs.get("step");
      go(
        target === "last"
          ? replay.events.length - 1
          : Math.min(Number(target), replay.events.length - 3),
      );
      if (player.detailed && qs.has("part")) jumpPart(Number(qs.get("part")) - 1);
      if (qs.get("sets") === "1") setDensity(false, false);
    } else {
      frame(0, 0, "load");
      if (play && view === "simulation") togglePlay();
    }
    if (initial && active.edges.some((a) => a.edge_id === qs.get("edge"))) inspect(qs.get("edge"));
  } catch (err) {
    if (ticket === version) {
      report(err);
      $("simulation").classList.add("invalid");
    }
  } finally {
    if (ticket === version) {
      $("run").disabled = false;
      controls();
    }
  }
}
async function inspect(id) {
  if (!player) return;
  stop();
  const token = ++inspection,
    e = visibleState(),
    a = e.edge;
  selectedEdge = id;
  let price = a?.edge_id === id ? a.cost_raw : null;
  if (price == null && small) price = e.step.example_costs[id];
  inspectRoad(id, e, price);
  if (price == null)
    try {
      const data = await snapshot(config.model, e.step.eval_time_raw);
      if (token === inspection) inspectRoad(id, e, data.edges[id].cost_raw);
    } catch (err) {
      if (token === inspection) report(err);
    }
}
function renderTheory() {
  if ($("theory").dataset.ready) return;
  const formulas = {
    weight: [T`t_u=t_0+\tdg{g(u)}`, T`\tdg{g'(v)}=\tdg{g(u)}+\tdw{w(u,v,t_u)}`],
    heuristic: [
      T`\tdf{f(n)}=\tdg{g(n)}+\tdh{h(n)}`,
      T`h(n)=d(n,G)\min_{e:\,d_e>0}\frac{w_e^{\mathrm{free}}}{d_e}`,
      T`h(u)\leq w(u,v,t_u)+h(v)`,
    ],
    queue: [T`\min_{n\in\mathrm{OPEN}}\; (\tdf{f(n)},\tdh{h(n)},\mathrm{id}(n))`],
    parent: [T`\text{Qua Chợ}\quad 5+12=17`, T`\text{Qua Hồ}\quad 7+7=\tdok{14}<17`],
    fifo: [
      T`A(t)=t+\tdw{w(t)}`,
      T`t_1\leq t_2\Rightarrow A(t_1)\leq A(t_2)`,
      T`A(t)=A_m+\alpha(A_{m+1}-A_m)`,
    ],
    eval: [
      T`R=T_{\mathrm{TD}}-T_{\mathrm{ref}}`,
      T`S=T_{\mathrm{fix}}-T_{\mathrm{TD}}`,
      T`S=17-14=\tdok{3}\,\text{phút}`,
    ],
  };
  for (const [id, lines] of Object.entries(formulas)) {
    const article = $(id);
    let box = article.querySelector(".formula");
    if (!box) {
      box = document.createElement("div");
      box.className = "formula";
      article.querySelector("p").after(box);
    }
    box.innerHTML = lines.map((line) => tex(line, true)).join("");
  }
  $("theory").dataset.ready = 1;
}
async function openView() {
  if (!network) return;
  const [key, anchor] = location.hash.slice(1).split("/");
  if (view === "simulation" && key && key !== "simulation") {
    scroll = window.scrollY;
    simFocus = document.activeElement;
    if (simFocus.closest("#calculation")) {
      const href = simFocus.getAttribute("href");
      simFocus = {
        get isConnected() {
          return true;
        },
        focus: (args) =>
          $("calculation")
            .querySelector('a[href="' + href + '"]')
            ?.focus(args),
      };
    }
  }
  view = Object.hasOwn(views, key) ? key : "simulation";
  window.scrollTo(0, 0);
  const token = ++loaded;
  if (view !== "simulation") stop();
  for (const [id, el] of Object.entries(views)) el.hidden = id !== view;
  document.querySelectorAll("nav a").forEach((a) => {
    if (a.hash === "#" + view) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  if (view !== "simulation" || player) report(null);
  if (view === "simulation") {
    marks();
    if (replay) {
      mountGraph(active, replay.route);
      refresh();
    }
    window.scrollTo(0, scroll);
    if (simFocus?.isConnected) simFocus.focus({ preventScroll: true });
    return;
  }
  const ctx = {
    network,
    request,
    config: cityConfig(),
    edge: (!small && (selectedEdge || lastEdge)) || "E17",
    time: !small && current() ? current().step.current_arrival_raw : 440,
    day: qs.get("day") || "",
    valid: () => loaded === token,
    run: (c) => {
      small = false;
      setCity(c);
      location.hash = "simulation";
      loadRun(false);
    },
  };
  try {
    if (view === "profile") await (await import("./profile.mjs")).openProfile(ctx);
    if (view === "compare") await (await import("./compare.mjs")).openCompare(ctx);
    if (view === "theory") {
      renderTheory();
      for (const article of $("theory").querySelectorAll("article"))
        article.classList.toggle("focus", article.id === anchor);
      if (anchor && $(anchor)?.closest("#theory")) $(anchor).scrollIntoView({ block: "center" });
    }
  } catch (err) {
    if (ctx.valid()) report(err);
  }
}
function setMath(detail) {
  if (!player || player.detailed === detail) return;
  mathModes.set(small, detail);
  player.setDetailed(detail);
  refresh("math");
}
function jumpPart(i, animate = false) {
  if (!player?.detailed || !activeEvent().edge || !Number.isFinite(i)) return;
  const spec = timing(activeEvent(), player.frameMode, true);
  const index = Math.max(0, Math.min(spec.steps.length - 1, Math.round(i)));
  const ms = index === spec.steps.length - 1 ? spec.duration : spec.steps[index] + 380;
  player.seekProgress(ms / spec.duration, animate && !reduceMotion());
}
function changePart(d) {
  if (!player?.detailed || !activeEvent().edge) return;
  jumpPart(Number($("calculation").dataset.line) + d, true);
}
function bind() {
  $("calculation").addEventListener("click", (ev) => {
    const hit = ev.target.closest("button");
    if (!hit || !player) return;
    if (hit.dataset.math) setMath(hit.dataset.math === "step");
    if (hit.hasAttribute("data-restart")) {
      jumpPart(0);
      togglePlay();
    }
    if (hit.dataset.part) changePart(Number(hit.dataset.part));
    if (hit.hasAttribute("data-expand")) {
      stop();
      const e = activeEvent();
      $("list-body").innerHTML =
        "<h2>" +
        e.edge.u +
        " → " +
        e.edge.v +
        " · " +
        e.edge.edge_id +
        "</h2><p>Chọn một dòng để xem lại trên bản đồ.</p>" +
        allLines(edgeWork(e), true);
      $("listing").showModal();
    }
  });
  $("list-body").addEventListener("click", (ev) => {
    const hit = ev.target.closest("[data-work]");
    if (!hit) return;
    $("listing").close();
    setMath(true);
    jumpPart(Number(hit.dataset.work));
  });
  $("route-form").onsubmit = (e) => {
    e.preventDefault();
    loadRun(true);
  };
  $("four").onclick = () => {
    small = true;
    loadRun();
  };
  $("city").onclick = () => {
    small = false;
    loadRun();
  };
  for (const id of ["origin", "destination", "model", "departure", "small-time"])
    $(id).onchange = () => loadRun();
  $("traffic-toggle").onchange = updateTraffic;
  $("map-zoom").onchange = () => {
    $("surface").classList.toggle("zoom", $("map-zoom").checked);
  };
  $("reset-step").onclick = () => go(0);
  $("play").onclick = togglePlay;
  $("next").onclick = () => step(1);
  $("prev").onclick = () => step(-1);
  $("finish").onclick = () => go(replay.events.length - 1);
  $("mode").onchange = () => {
    player?.setMode($("mode").value);
    refresh("mode");
  };
  $("speed").onchange = () => player?.setRate(Number($("speed").value));
  $("timeline").oninput = () => go($("timeline").value);
  $("timeline").onpointerdown = stop;
  $("compact").onclick = () => setDensity(true);
  $("full").onclick = () => setDensity(false);
  $("presentation").onclick = presentation;
  $("closed-count").dataset.list = "closed";
  document.addEventListener("click", (ev) => {
    const hit = ev.target.closest(
      "[data-node],[data-road],[data-list],[data-profile],[data-seek],#close-detail",
    );
    if (!hit || !player) return;
    if ($("listing").open) $("listing").close();
    if (hit.id === "close-detail") return closeDetail(true);
    const d = hit.dataset;
    stop();
    inspection++;
    if ($("detail").hidden) returnFocus = hit;
    if (d.node) {
      selectedEdge = null;
      inspectNode(d.node, visibleState());
    }
    if (d.road) inspect(d.road);
    if (d.list) showList(d.list, visibleState());
    if (d.profile) {
      selectedEdge = d.profile;
      location.hash = "profile";
    }
    if (d.seek != null) {
      if (d.edgeStep) {
        $("mode").value = "edge";
        player.setMode("edge");
      }
      go(d.seek);
    }
  });
  for (const btn of document.querySelectorAll("[popovertarget]")) {
    const box = $(btn.getAttribute("popovertarget"));
    box.addEventListener("beforetoggle", (event) => {
      if (event.newState === "open") {
        const r = btn.getBoundingClientRect();
        box.style.right = Math.max(10, innerWidth - r.right) + "px";
        box.style.top = r.bottom + 6 + "px";
      }
    });
  }
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !$("listing").open) {
      if (!$("detail").hidden) closeDetail(true);
      else if (stage && !document.fullscreenElement) present(false);
    }
    if (
      ev.altKey ||
      ev.ctrlKey ||
      ev.metaKey ||
      ev.target.matches("input,select,textarea,[contenteditable]") ||
      $("listing").open ||
      document.querySelector(":popover-open")
    )
      return;
    if (ev.target.closest("#network") && [" ", "Enter"].includes(ev.key)) {
      ev.preventDefault();
      ev.target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return;
    }
    if (ev.key.toLowerCase() === "f") {
      presentation();
      return;
    }
    if (view !== "simulation" || !player) return;
    if (
      ev.shiftKey &&
      ["ArrowLeft", "ArrowRight"].includes(ev.key) &&
      player.detailed &&
      $("detail").hidden
    ) {
      ev.preventDefault();
      changePart(ev.key === "ArrowLeft" ? -1 : 1);
      return;
    }
    if (ev.key === " " && !ev.target.closest("button,a")) {
      ev.preventDefault();
      togglePlay();
    }
    if (ev.key.toLowerCase() === "v") setDensity(!compact);
    if (
      !ev.target.closest("button,a,[role=button]") &&
      (ev.key === "ArrowLeft" || ev.key === "ArrowRight")
    ) {
      ev.preventDefault();
      step(ev.key === "ArrowLeft" ? -1 : 1);
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
  });
  window.addEventListener("hashchange", openView);
  let resize;
  window.addEventListener("resize", () => {
    clearTimeout(resize);
    resize = setTimeout(() => {
      if (view === "simulation" && player) {
        marks();
        mountGraph(active, replay.route);
        refresh();
      }
    }, 120);
  });
}
async function init() {
  controls();
  network = await request("graph");
  for (const id of ["origin", "destination"])
    for (const n of network.nodes) {
      const option = new Option(n.node_id, n.node_id);
      option.title = n.name;
      option.setAttribute("aria-label", n.node_id + " · " + n.name);
      $(id).add(option);
    }
  for (const [k, v] of Object.entries(network.models)) $("model").add(new Option(v, k));
  const node = (key, def) => (network.nodes.some((n) => n.node_id === qs.get(key)) ? qs.get(key) : def);
  setCity({
    start: node("start", "N06"),
    goal: node("goal", "N25"),
    departure: 400,
    model: network.model_keys.includes(qs.get("model")) ? qs.get("model") : "linear_2phase",
  });
  if (qs.get("departure")) $("departure").value = qs.get("departure");
  $("traffic-toggle").checked = qs.get("traffic") === "1";
  for (const p of [
    {
      label: "Kịch bản bảo vệ · 07:20",
      departure_min: 440,
      start: "N06",
      goal: "N25",
      model: "linear_hyperplane",
    },
    ...network.presets,
  ]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = p.label;
    btn.onclick = () => {
      $("presets").hidePopover();
      setCity({ ...p, departure: p.departure_min, model: p.model || $("model").value });
      loadRun(true);
    };
    $("presets").append(btn);
  }
  bind();
  setDensity(compact, false);
  await loadRun(false, true);
  await openView();
}
init().catch((err) => report(Error("Không tải được bản đồ. Tải lại trang để thử lại. " + err.message)));
