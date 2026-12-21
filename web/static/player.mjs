import { edgeWork } from "./edge-work.mjs";
// Một đồng hồ duy nhất. Đổi tốc độ không khởi động lại khung đang phát.
const raf = {
  now: () => performance.now(),
  request: (fn) => requestAnimationFrame(fn),
  cancel: (id) => cancelAnimationFrame(id),
};
export function timing(e, mode, detailed = false) {
  if (detailed && e.edge) {
    const rows = edgeWork(e);
    const steps = rows.map((_, i) => i * 630);
    const commit = steps.at(-1) + 245;
    return {
      steps,
      pick: steps[2] ?? 350,
      travel: steps.length > 3 ? 900 : 400,
      commit,
      settle: 650,
      duration: commit + 1250,
    };
  }
  const pick = e.edgeIdx === 0 || e.summary ? 350 : 0;
  const brief = mode === "node" && !e.end && e.edge?.status.startsWith("skipped");
  const travel = brief ? 325 : 600;
  const commit = pick + travel + (brief ? 80 : 400);
  const settle = e.edge?.status === "updated" ? 650 : 450;
  const duration =
    commit +
    settle +
    (mode === "edge" ? 1450 : e.edge?.status === "updated" ? 2100 : e.end ? 1380 : brief ? 40 : 350);
  return { pick, travel, commit, settle, duration };
}
export function durationOf(e, mode, replay, detailed = false) {
  if (e.kind === "trace") return replay.route.edge_ids.length * 400 + 500;
  if (e.kind === "result") return 1600;
  if (e.kind === "edge") return timing(e, mode, detailed).duration;
  return e.kind === "init" ? 1350 : 1900;
}
export function createPlayer(replay, onFrame, clock = raf, duration = durationOf) {
  let index = 0,
    t = 0,
    mode = "node",
    detailed = false,
    rate = 1,
    handle = null,
    then = 0,
    playing = false;
  const last = replay.events.length - 1;
  let frameMode = mode,
    from = 0;
  function pause() {
    playing = false;
    if (handle !== null) clock.cancel(handle);
    handle = null;
  }
  function tick(now) {
    if (!playing) return;
    const ms = Math.min(1000, Math.max(0, now - then));
    then = now;
    if (t >= 1 && index < last) {
      from = index;
      frameMode = mode;
      index = mode === "node" ? (replay.nodeStops?.find((i) => i > index) ?? index + 1) : index + 1;
      t = 0;
    }
    t = Math.min(
      1,
      t +
        (ms * rate) /
          duration(
            frameMode === "node"
              ? (replay.summaries?.get(index) ?? replay.events[index])
              : replay.events[index],
            frameMode,
            replay,
            detailed,
          ),
    );
    if (index === last && t === 1) pause();
    onFrame(index, t);
    if (playing) handle = clock.request(tick);
  }
  return {
    get detailed() {
      return detailed;
    },
    setDetailed(value) {
      if (value === detailed) return;
      if (!playing) pause();
      const event = (frameMode === "node" && replay.summaries?.get(index)) || replay.events[index];
      if (event.edge) {
        const a = timing(event, frameMode, detailed),
          b = timing(event, frameMode, value);
        const old = a.commit / a.duration,
          next = b.commit / b.duration;
        t = t < old ? (t / old) * next : next + ((t - old) / (1 - old)) * (1 - next);
      }
      detailed = value;
    },
    seekProgress(fraction, animate = false) {
      pause();
      const end = Math.max(0, Math.min(1, fraction)),
        begin = t;
      if (!animate || begin === end) {
        t = end;
        onFrame(index, t);
        return;
      }
      const start = clock.now();
      function scrub(now) {
        const q = Math.min(1, (Math.max(0, now - start) * Math.max(0.75, rate)) / 560);
        t = begin + (end - begin) * q;
        handle = q < 1 ? clock.request(scrub) : null;
        onFrame(index, t);
      }
      handle = clock.request(scrub);
    },
    get frameMode() {
      return frameMode;
    },
    get from() {
      return from;
    },
    get playing() {
      return playing;
    },
    get index() {
      return index;
    },
    get progress() {
      return t;
    },
    play() {
      if (playing) return;
      if (index === last && t === 1) {
        index = 0;
        from = 0;
        frameMode = mode;
        t = 0;
      }
      pause();
      playing = true;
      then = clock.now();
      handle = clock.request(tick);
    },
    pause,
    dispose: pause,
    seekTo(i, how = mode) {
      pause();
      frameMode = how;
      from = i;
      index = Math.max(0, Math.min(last, Math.round(i)));
      t = 1;
      onFrame(index, t);
    },
    setMode(value) {
      mode = value;
    },
    setRate(value) {
      rate = value;
    },
  };
}
