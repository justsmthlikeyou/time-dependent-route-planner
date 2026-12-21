import test from "node:test";
import assert from "node:assert/strict";
import { createPlayer } from "../web/static/player.mjs";
function setup() {
  let next,
    now = 0,
    last;
  const clock = {
    now: () => now,
    request: (f) => {
      next = f;
      return 1;
    },
    cancel: () => {
      next = null;
    },
  };
  const replay = { events: [{ kind: "init" }, { kind: "edge" }, { kind: "result" }] };
  const p = createPlayer(
    replay,
    (i, t) => {
      last = [i, t];
    },
    clock,
    () => 600,
  );
  return {
    p,
    tick(ms) {
      now += ms;
      next?.(now);
      return last;
    },
  };
}
test("pauseFreezesProgress and resumeAtNewRate", () => {
  const { p, tick } = setup();
  p.play();
  tick(300);
  p.pause();
  assert.deepEqual(tick(900), [0, 0.5]);
  p.setRate(2);
  p.play();
  assert.deepEqual(tick(75), [0, 0.75]);
});
test("seekCancelsOldFrame and modeChangeKeepsCursor", () => {
  const { p, tick } = setup();
  p.play();
  tick(100);
  p.seekTo(1);
  p.setMode("edge");
  assert.deepEqual(tick(1000), [1, 1]);
  p.play();
  assert.equal(tick(150)[0], 2);
  tick(900);
  assert.equal(p.playing, false);
});

test("node playback spans a full expansion and locks the in-flight duration", () => {
  let tick, seen;
  const clock = {
    request: (f) => {
      tick = f;
      return 1;
    },
    cancel: () => {},
    now: () => 0,
  };
  const r = { events: Array.from({ length: 5 }, () => ({ kind: "edge" })), nodeStops: [0, 3, 4] };
  const p = createPlayer(
    r,
    (i, t) => {
      seen = [i, t];
    },
    clock,
    (_, mode) => (mode === "node" ? 600 : 1200),
  );
  p.seekTo(0);
  p.play();
  tick(300);
  assert.deepEqual(seen, [3, 0.5]);
  p.setMode("edge");
  tick(450);
  assert.deepEqual(seen, [3, 0.75]);
  tick(600);
  tick(900);
  assert.deepEqual(seen, [4, 0.25]);
});
