import test from "node:test";
import assert from "node:assert/strict";
import { buildReplay, seek, precision } from "../web/static/replay.mjs";

const edge = (v, f, ids, status = "pushed") => ({
  u: "S",
  v,
  edge_id: v,
  status,
  new_f: f,
  tentative_g: f,
  h_v: 0,
  open_after_ids: ids,
  priority_raw: { f, h: 0 },
  edge_cost: f,
});
const route = {
  goal: "G",
  found: true,
  path: ["S", "B", "G"],
  steps: [
    {
      action: "init",
      current_node: "S",
      open_set: [{ node: "S", f: 0 }],
      closed_set: [],
      relaxed_edges: [],
    },
    {
      action: "pop",
      current_node: "S",
      closed_set: ["S"],
      parents: { G: "S", B: "S" },
      relaxed_edges: [edge("G", 5, ["G"]), edge("B", 2, ["B", "G"])],
    },
    {
      action: "pop",
      current_node: "B",
      closed_set: ["S", "B"],
      relaxed_edges: [{ ...edge("G", 4, ["G"], "updated"), u: "B", previous_parent: "S" }],
    },
    { action: "goal_reached", current_node: "G", closed_set: ["S", "B", "G"], relaxed_edges: [] },
  ],
};
test("noFutureParent and firstGoalIsNotFinal", () => {
  const r = buildReplay(route);
  assert.equal(r.events[1].parents.B, undefined);
  assert.equal(r.events[1].parents.G, "S");
  assert.equal(r.events[3].parents.G, "B");
  assert.equal(r.events[1].kind, "edge");
  assert.deepEqual(
    r.events[2].open.map((o) => o.node),
    ["B", "G"],
  );
  assert.equal(r.events[4].kind, "goal");
  assert.equal(r.events.at(-1).kind, "result");
  assert.equal(r.markers.find((m) => m.type === "found").index, 1);
});
test("sameNodeAndEdgeResult and rewind", () => {
  const r = buildReplay(route);
  assert.equal(seek(r, 0, "node", 1), 2);
  assert.equal(seek(r, 0, "edge", 1), 1);
  assert.equal(seek(r, 1, "node", 1), 2);
  assert.equal(seek(r, 3, "edge", -1), 2);
  assert.equal(r.nodeStops.at(-1), r.edgeStops.at(-1));
  assert.equal(r.events[2].parents.G, "S");
});
test("noRoute and emptyAdjacency", () => {
  const r = buildReplay({
    ...route,
    found: false,
    path: [],
    steps: [route.steps[0], { ...route.steps[1], relaxed_edges: [] }],
  });
  assert.equal(r.events[1].kind, "empty");
  assert.equal(r.events.at(-1).kind, "missing");
});
test("precision keeps very close costs distinct", () => {
  assert.equal(precision(18.0157, [18.0157, 18.0161], 2), 4);
  assert.ok(precision(2, [2, 2 + 5e-10], 4) >= 9);
  assert.equal(precision(1, [1, 2], 2), 2);
});
