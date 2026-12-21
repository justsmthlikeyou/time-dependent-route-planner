import { attachWork, tex, num, allLines, color } from "./math.mjs";
import { $, clock, fmt } from "./simulation.mjs";

const metrics = {
  actual_min: "Thời gian kiểm tra",
  predicted_min: "Thời gian dự báo",
  regret_min: "Chênh lệch với tuyến tham chiếu",
  saving_vs_fixed_min: "Tiết kiệm so với trọng số cố định",
  nodes_expanded: "Số nút mở rộng",
};
const route = (nodes) => nodes.join(" → ");
function saving(n) {
  return Math.abs(n) < 0.00005
    ? "Bằng nhau"
    : fmt(Math.abs(n)) + (n < 0 ? " phút chậm hơn" : " phút nhanh hơn");
}

export function comparisonWork(data, r) {
  const rows = [];
  const add = (title, parts, help) => rows.push({ title, parts, help });
  function difference(title, sym, x, y, a, b, result, meaning) {
    add(title, [sym, "=", x, "-", y], "Dùng thời gian kiểm tra trên cùng truy vấn và cùng ngày.");
    add("Thay số đầu tiên", [sym, "\\approx", color("g", num(a)), "-", y], "Đơn vị là phút.");
    add(
      "Thay số thứ hai",
      [sym, "\\approx", color("g", num(a)), "-", color("w", num(b))],
      "Các số hiển thị được làm tròn riêng. Kết quả lấy từ giá trị gốc.",
    );
    add(title, [sym, "\\approx", color("f", num(result))], meaning);
  }
  difference(
    "Chênh lệch tham chiếu",
    "R",
    "T_{\\mathrm{TD}}",
    "T_{\\mathrm{ref}}",
    r.actual_min,
    data.oracle.actual_min,
    r.regret_min,
    "R càng gần 0, tuyến càng gần thời gian tham chiếu.",
  );
  difference(
    "Tiết kiệm",
    "S",
    "T_{\\mathrm{fix}}",
    "T_{\\mathrm{TD}}",
    r.fixed_actual_min,
    r.actual_min,
    r.saving_vs_fixed_min,
    saving(r.saving_vs_fixed_min) + ". Giá trị âm nghĩa là TD-A* chậm hơn.",
  );
  return rows;
}
export function renderComparison(data, metric) {
  const rows = data.models,
    count = metric === "nodes_expanded",
    unit = count ? " nút" : " phút";
  const max = Math.max(0.001, ...rows.map((r) => Math.abs(r[metric])));
  const signed = metric === "saving_vs_fixed_min";
  $("chart-bars").innerHTML = rows
    .map((r) => {
      const value = r[metric],
        size = ((signed ? 50 : 100) * Math.abs(value)) / max;
      return `<div class="bar-line"><b>${r.display_name}</b><div class="bar-bg ${signed ? "signed" : ""}"><i style="width:${size}%;left:${signed ? (value < 0 ? 50 - size : 50) : 0}%;background:${value < 0 ? "var(--rose)" : "var(--blue)"}"></i></div><span>${fmt(value, count ? 0 : 2) + unit}</span></div>`;
    })
    .join("");
  $("oracle").innerHTML = `<div class="eyebrow">Tuyến tham chiếu</div>
    <h2>${fmt(data.oracle.actual_min)} phút</h2>
    <p>${data.oracle.path ? route(data.oracle.path) : "Trung bình 5 ngày. Mỗi ngày có thể có một tuyến tham chiếu khác nhau."}</p>
    <small>Mốc so sánh khi đã biết dữ liệu giao thông của từng ngày kiểm tra.</small>`;
  $("report").innerHTML =
    `<table><caption>So sánh TD-A* · ${data.start} → ${data.goal} · ${data.departure_str} · ${data.day_id ? "Ngày " + data.day_id : "Trung bình 5 ngày"}</caption>
    <thead><tr><th>Mô hình và tuyến</th><th>Dự báo</th><th>Kiểm tra</th><th>Mở rộng</th><th>${tex("R")} · So với tham chiếu</th><th>Kiểm tra với<br>trọng số cố định</th><th>${tex("S")} · TD-A* so với<br>cố định</th><th></th></tr></thead>
    <tbody>${rows
      .map(
        (r) => `<tr><th scope="row">${r.display_name}<small>${route(r.path)}</small>
    <details><summary>Tuyến cố định</summary><small>${route(r.fixed_path)} · dự báo ${fmt(r.fixed_predicted_min)} phút</small></details><button class="plain calc-link" data-compare="${r.model_key}">Xem phép tính</button></th>
    <td>${fmt(r.predicted_min)}</td><td>${fmt(r.actual_min)}</td><td>${r.nodes_expanded} nút</td>
    <td>${fmt(r.regret_min)}</td><td>${fmt(r.fixed_actual_min)}</td><td>${saving(r.saving_vs_fixed_min)}</td>
    <td><button data-run="${r.model_key}">Mô phỏng tuyến này</button></td></tr>`,
      )
      .join("")}</tbody></table>`;
}
export async function openCompare(ctx) {
  const nodes = ctx.network.nodes
    .map((n) => '<option value="' + n.node_id + '">' + n.node_id + " · " + n.name + "</option>")
    .join("");
  $("compare-view").innerHTML =
    `<div class="page-title"><h1>Thực nghiệm tìm đường</h1><a href="#simulation">← Quay về bước A*</a></div>
    <div class="fields filters">
      <label>Điểm đi<select id="from">${nodes}</select></label>
      <label>Điểm đến<select id="to">${nodes}</select></label>
      <label>Xuất phát<input id="test-time" type="time" min="06:30" max="08:40" required></label>
      <label>Ngày kiểm tra<select id="test-day"><option value="">Trung bình 5 ngày</option>${ctx.network.test_days.map((n) => '<option value="' + n + '">Ngày ' + n + "</option>").join("")}</select></label>
    </div>
    <p id="compare-status" role="status"></p>
    <div id="comparison" hidden>
      <div class="columns">
        <div class="panel article"><select id="metric" aria-label="Chỉ số so sánh">${Object.entries(
          metrics,
        )
          .map(([k, v]) => '<option value="' + k + '">' + v + "</option>")
          .join("")}</select>
          <div id="chart-bars"></div></div>
        <aside id="oracle" class="panel article"></aside>
      </div>
      <div class="panel article report"><div id="report"></div>
        <p class="muted">Các thời gian tính bằng phút trên dữ liệu mô phỏng của truy vấn đã chọn. Cột Kiểm tra đánh giá tuyến theo giờ xe thực sự vào từng cạnh. Cách cố định chọn đường bằng chi phí tại giờ khởi hành.</p>
      </div>
    </div>`;
  $("from").value = ctx.config.start;
  $("to").value = ctx.config.goal;
  $("test-time").value = clock(ctx.config.departure, false);
  $("test-day").value = ctx.network.test_days.includes(Number(ctx.day)) ? ctx.day : "";
  let generation = 0,
    current;
  function render() {
    if (current) renderComparison(current, $("metric").value);
  }
  async function load() {
    const token = ++generation;
    const status = $("compare-status"),
      time = $("test-time");
    const args = { start: $("from").value, goal: $("to").value, departure: time.valueAsNumber / 60000 };
    if ($("test-day").value) args.day_id = $("test-day").value;
    current = null;
    $("comparison").hidden = true;
    if (args.start === args.goal) {
      status.textContent = "Chọn hai địa điểm khác nhau.";
      return;
    }
    if (!time.checkValidity()) {
      status.textContent = "Chọn giờ từ 06:30 đến 08:40.";
      return;
    }
    status.textContent = "Đang so sánh ba mô hình…";
    try {
      const data = await ctx.request("compare", args);
      if (!ctx.valid() || token !== generation) return;
      current = data;
      render();
      $("comparison").hidden = false;
      status.textContent = "";
    } catch (error) {
      if (ctx.valid() && token === generation) status.textContent = error.message;
    }
  }
  for (const id of ["from", "to", "test-day", "test-time"]) $(id).onchange = load;
  $("metric").onchange = render;
  $("report").onclick = (ev) => {
    if (current && ev.target.dataset.compare) {
      const r = current.models.find((r) => r.model_key === ev.target.dataset.compare);
      const rows = comparisonWork(current, r);
      $("list-body").innerHTML =
        "<h2>" +
        r.display_name +
        "</h2><p>" +
        (current.day_id ? "Ngày " + current.day_id : "Trung bình 5 ngày") +
        " · đơn vị phút</p><div id='metric-work'></div><p>TD là tuyến TD-A*, ref là tuyến tham chiếu, fix là tuyến dùng trọng số cố định. Các số làm tròn có thể lệch ở chữ số cuối.</p>";
      $("listing").showModal();
      attachWork($("metric-work"), rows, allLines(rows, true));
      return;
    }
    const model = ev.target.dataset.run;
    if (current && model)
      ctx.run({ start: current.start, goal: current.goal, departure: current.departure_min, model });
  };
  await load();
}
