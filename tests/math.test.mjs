import { profileWork } from "../web/static/profile.mjs";
import { comparisonWork } from "../web/static/compare.mjs";
import { readFileSync, existsSync } from "node:fs";
import katex from "../web/static/vendor/katex/katex.min.js";
import test from "node:test";
import assert from "node:assert/strict";
import { sumDigits, tex, num } from "../web/static/math.mjs";
import { edgeWork } from "../web/static/edge-work.mjs";
import { timing, createPlayer } from "../web/static/player.mjs";

const e = {
  kind: "edge",
  node: "N09",
  edgeIdx: 1,
  step: {
    current_arrival_raw: 445.90686640510734,
    departure_min: 440,
    eval_time_raw: 445.90686640510734,
  },
  edge: {
    u: "N09",
    v: "N13",
    edge_id: "E05",
    status: "pushed",
    cost_raw: 3.276890741773798,
    old_g: null,
    priority_raw: { f: 15.805342550576157, h: 6.621585403695023 },
  },
};
test("preserve a four-place result even when rounded terms would add to 15.8054", () => {
  const d = sumDigits(9.183757146881, 6.621585403695, 15.805342550576);
  assert.equal(d, 6);
  assert.equal(num(3.2), "3{,}2000");
  assert.equal(sumDigits(5, 7, 12), 4);
  assert.ok(!tex("<img>").includes("<img"));
});
test("E05 replaces each operand before committing f", () => {
  const rows = edgeWork(e);
  const expr = rows.map((s) => s.parts.join(""));
  assert.ok(expr.some((s) => s.includes("5{,}9069") && s.includes("w_")));
  assert.ok(expr.some((s) => s.includes("3{,}2769") && s.includes("5{,}9069")));
  assert.ok(expr.some((s) => s.includes("9{,}183757") && s.includes("6{,}621585")));
  assert.match(expr.at(-1), /15\{,\}8053/);
  const spec = timing(e, "edge", true);
  assert.equal(spec.steps.length, rows.length);
  assert.ok(spec.commit > spec.steps.at(-2));
  assert.ok(spec.duration >= 6000 && spec.duration <= 10000);
});
test("skip CLOSED, retain worse route and update are distinct", () => {
  const rows = (status) =>
    edgeWork({
      ...e,
      edge: { ...e.edge, status, previous_parent: "N11", old_g: status === "updated" ? 10 : 6 },
    });
  assert.ok(rows("skipped_closed").some((s) => s.parts.join("").includes("CLOSED")));
  assert.ok(!rows("skipped_worse").some((s) => s.parts.join("").includes("gets")));
  assert.ok(rows("updated").some((s) => s.parts.join("").includes("gets")));
});
test("change display mode without revealing a decision or advancing an edge", () => {
  const p = createPlayer({ events: [{ kind: "init" }, e] }, () => {});
  p.seekTo(1, "edge");
  p.seekProgress(0.15);
  p.setDetailed(true);
  assert.equal(p.index, 1);
  const spec = timing(e, "edge", true);
  assert.ok(p.progress * spec.duration < spec.commit);
  p.seekProgress(0.97);
  p.setDetailed(false);
  const quick = timing(e, "edge");
  assert.ok(p.progress * quick.duration >= quick.commit);
});
const sample = {
  edge_id: "V01",
  free_flow_time_min: 2,
  params: {
    linear_2phase: { t_peak: 391, a1: 0, b1: 4, a2: 0, b2: 2 },
    linear_hyperplane: { intercept: 4, coef: [1, 2, 3, 4, 5] },
  },
  raw_predictions: { linear_2phase: [4, 4, 2], linear_hyperplane: [4] },
  clean_predictions: { linear_2phase: [4, 4, 3], linear_hyperplane: [4] },
};
test("choose phase 1 at the peak, interpolate actual exit times and show FIFO", () => {
  const { rows, cost } = profileWork(sample, "linear_2phase", 391.5);
  assert.equal(cost, 3.5);
  assert.ok(rows.some((r) => r.title === "Dùng pha 1"));
  assert.ok(rows.some((r) => r.title.includes("FIFO")));
  assert.ok(profileWork(sample, "linear_2phase", 392).rows.some((r) => r.title === "Dùng pha 2"));
  const { factors } = profileWork(sample, "linear_hyperplane", 390);
  assert.equal(factors.length, 5);
  assert.equal(factors[0][1], 0);
  assert.equal(factors[1][3], 2 * Math.exp(-4.5));
});
test("render offline with semantic math, signed savings and bundled fonts", () => {
  const comparison = comparisonWork(
    { oracle: { actual_min: 9 } },
    { actual_min: 11, fixed_actual_min: 10, saving_vs_fixed_min: -1, regret_min: 2 },
  );
  assert.match(comparison.at(-1).parts.join(""), /-1\{,\}0000/);
  globalThis.katex = katex;
  try {
    for (const row of [
      ...edgeWork(e),
      ...comparison,
      ...profileWork(sample, "linear_hyperplane", 390).rows,
      ...profileWork(sample, "linear_2phase", 391.5).rows,
    ]) {
      for (const src of [...row.parts, row.parts.join(" ")]) assert.match(tex(src), /katex-mathml/, src);
    }
  } finally {
    delete globalThis.katex;
  }
  const css = new URL("../web/static/vendor/katex/katex.min.css", import.meta.url);
  const links = [...readFileSync(css, "utf8").matchAll(/url\(([^)]+)\)/g)];
  assert.ok(links.length > 0);
  for (const [, src] of links) {
    assert.match(src, /^fonts\/KaTeX_.+\.woff2$/);
    assert.ok(existsSync(new URL(src, css)));
  }
});
