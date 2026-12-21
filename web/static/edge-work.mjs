import { num, symbol, color, sumDigits } from "./math.mjs";
import { precision } from "./replay.mjs";
const memo = new WeakMap();
const g = (x) => color("g", x),
  w = (x) => color("w", x),
  h = (x) => color("h", x),
  f = (x) => color("f", x);
export function operands(e) {
  const { edge: a, step: s } = e;
  const initial = s.current_arrival_raw - s.departure_min;
  const { f: total, h: estimate } = a.priority_raw;
  const next = total - estimate;
  const prior = e.before?.find((o) => o.node === a.v)?.priority_raw;
  const old = prior ? prior.f - prior.h : a.old_g;
  const d = sumDigits(initial, a.cost_raw, next);
  const k = sumDigits(next, estimate, total);
  const p = old == null ? 4 : precision(next, [old], 4);
  return {
    initial: g(num(initial, d)),
    weight: w(num(a.cost_raw, d)),
    next: g(num(next)),
    prev: old == null ? "+" + "\\infty" : num(old, p),
    candidate: g(num(next, p)),
    priorityG: g(num(next, k)),
    estimate: h(num(estimate, k)),
    total: f(num(total)),
    extended: k > 4,
  };
}
export function edgeWork(e) {
  if (memo.has(e)) return memo.get(e);
  const rows = [],
    add = (title, parts, help) => rows.push({ title, parts, help });
  const { edge: a, step: s } = e,
    u = symbol(a.u),
    v = symbol(a.v),
    id = symbol(a.edge_id);
  const n = operands(e);
  const gp = g("g'(" + v + ")"),
    fv = f("f(" + v + ")"),
    hv = h("h(" + v + ")");
  const time = num(s.eval_time_raw),
    wt = w("w_{" + id + "}(" + time + ")"),
    approx = "\\approx";
  const pick = e.before?.[0];
  add(
    "Chọn nút từ OPEN",
    [u, "=", "\\underset{x\\in\\mathrm{OPEN}}{\\arg\\min}", "f(x)"],
    pick
      ? "Đầu lượt, " +
          a.u +
          " có f nhỏ nhất (" +
          pick.f.toFixed(4).replace(".", ",") +
          "). Nếu hòa, xét h rồi mã nút."
      : "Ưu tiên f nhỏ nhất, sau đó đến h và mã nút.",
  );
  if (a.status === "skipped_closed") {
    add("Kiểm tra nút kề", [v, "\\in", "\\mathrm{CLOSED}"], "Nút này đã được chốt.");
    add("Bỏ qua cạnh", [u, "\\to", v, "\\in", "\\mathrm{CLOSED}"], "Không đổi cha, chi phí hoặc OPEN.");
  } else {
    const trial = "t_u",
      start = String(s.departure_min);
    add(
      "Giờ vào cạnh",
      [trial, "=", "t_0", "+", g("g(u)")],
      "Dùng thời điểm đến " + a.u + ", tính bằng phút từ nửa đêm.",
    );
    add(
      "Thay giờ và chi phí đã đi",
      [trial, approx, start, "+", n.initial],
      "Khởi hành lúc " + s.departure_str + ". Cộng thời gian đã đi đến " + a.u + ".",
    );
    const boundary = s.eval_time_raw !== s.current_arrival_raw;
    const arrival = new Date(s.current_arrival_raw * 60000 + 500).toISOString().slice(11, 19);
    add(
      "Tra chi phí " + a.edge_id,
      [wt, approx, n.weight],
      boundary
        ? "Đã qua mốc cuối. Dùng chi phí tại biên của bảng."
        : "Đến " + a.u + " lúc " + arrival + ". Nội suy nếu giờ vào nằm giữa hai mốc.",
    );
    add(
      "Lập chi phí mới",
      [g("g'(v)"), "=", g("g(u)"), "+", w("w(u,v,t_u)")],
      "Cộng thời gian tới nút cha và thời gian đi qua cạnh.",
    );
    add(
      "Thay nút và cạnh",
      [gp, "=", g("g(" + u + ")"), "+", w("w_{" + id + "}(t_u)")],
      a.u + " là nút đang xét, " + a.v + " là nút kề.",
    );
    add(
      "Thay chi phí đã đi",
      [gp, approx, n.initial, "+", wt],
      "Tra trọng số ở đúng giờ đến " + a.u + ".",
    );
    add("Thay trọng số cạnh", [gp, approx, n.initial, "+", n.weight], "Hai giá trị đều tính bằng phút.");
    add(
      "So với đường đã biết",
      [gp, approx, n.candidate, a.status === "skipped_worse" ? "\\geq" : "<", n.prev],
      a.old_g == null
        ? "Chưa có đường tới " + a.v + ", coi chi phí cũ là vô cùng."
        : a.status === "updated"
          ? "Đường mới ngắn hơn. Có thể cập nhật nút cha."
          : "Chi phí không giảm. Giữ đường đã biết.",
    );
    if (a.status !== "skipped_worse") {
      add(
        "Xác định cha mới",
        ["\\mathrm{parent}(" + v + ")", "\\gets", color("ok", u)],
        a.previous_parent
          ? "Thay " + a.previous_parent + " bằng " + a.u + " khi cập nhật OPEN."
          : "Đường mới tới " + a.v + " qua " + a.u + ".",
      );
      add("Tính độ ưu tiên", [fv, "=", gp, "+", hv], "Cộng chi phí mới và ước lượng còn lại đến đích.");
      add("Thay chi phí mới", [fv, approx, n.priorityG, "+", hv], "Giữ ước lượng h của " + a.v + ".");
      add(
        "Thay ước lượng còn lại",
        [fv, approx, n.priorityG, "+", n.estimate],
        n.extended
          ? "Hiện thêm chữ số để tránh sai lệch khi làm tròn."
          : "Ưu tiên f càng nhỏ thì càng được xét sớm.",
      );
      const rank = a.open_after_ids?.indexOf(a.v) + 1;
      add(
        "Ghi vào OPEN",
        [fv, approx, n.total],
        rank
          ? a.v + " đứng thứ " + rank + " sau khi xét cạnh " + a.edge_id + "."
          : "Ghi nhận chi phí và nút cha.",
      );
    }
  }
  memo.set(e, rows);
  return rows;
}
