import { tex, num, color, attachWork, allLines, reduceMotion } from "./math.mjs";
import { $, fmt, clock } from "./simulation.mjs";
const colors = ["#416fa6", "#a0621f", "#a83766"];
const names = ["Đường thẳng đơn", "Đường thẳng 2 pha", "Siêu phẳng đa biến"];
const models = ["linear_single", "linear_2phase", "linear_hyperplane"];
const dash = ["7 5", "none", "3 4"];
function interpolation(data, key, minute) {
  const t = Math.min(540, Math.max(390, minute)),
    i = Math.floor(t) - 390,
    j = Math.ceil(t) - 390;
  const values = data.clean_predictions[key],
    left = 390 + i + values[i],
    right = 390 + j + values[j];
  const fraction = t - Math.floor(t);
  const arrival = left + (right - left) * fraction;
  return { t, i, j, left, right, fraction, cost: arrival - t };
}

export function profileWork(data, key, minute) {
  const { t, i, j, left, right, fraction, cost } = interpolation(data, key, minute);
  const p = data.params[key],
    clean = data.clean_predictions[key],
    raw = data.raw_predictions[key],
    free = data.free_flow_time_min;
  const rows = [],
    main = [],
    factors = [];
  const add = (title, parts, help, headline = false, feature = null) => {
    if (headline) main.push(rows.length);
    rows.push({ title, parts, help, feature });
  };
  const near = "\\approx",
    hat = "\\hat y",
    blue = (x) => color("g", x),
    rose = (x) => color("w", x);
  const hyper = key === "linear_hyperplane";
  const m = i + 390,
    ti = String(m);
  if (minute !== t)
    add(
      "Giới hạn giờ tra bảng",
      ["t", "=", "\\min(" + num(minute) + ",540)", "=", "540"],
      "Sau 09:00 dùng chi phí tại 09:00.",
    );
  add(
    "Xác định mốc phút",
    ["m", "=", "\\lfloor " + num(t) + "\\rfloor", "=", ti],
    "Bắt đầu với dự báo ở " + clock(m, false) + ".",
  );
  if (hyper) {
    add(
      "Siêu phẳng đa biến",
      [hat, "=", "\\beta_0", "+", "\\sum_{k=1}^5\\beta_k x_k"],
      "Dùng hệ số học từ dữ liệu của cạnh " + data.edge_id + ".",
      true,
    );
    const centers = [435, 450, 465, 480];
    const features = [(m - 390) / 150, ...centers.map((c) => Math.exp(-((m - c) ** 2) / 450))];
    let sum = 0;
    features.forEach((x, k) => {
      const n = k + 1,
        c = centers[k - 1],
        beta = p.coef[k],
        product = beta * x;
      sum += product;
      const xid = blue("x_" + n),
        bid = rose("\\beta_" + n);
      factors.push([n, x, beta, product, rows.length]);
      const expr = k ? "e^{-{(" + ti + "-" + c + ")^2}/{450}}" : "\\frac{" + ti + "-390}{150}";
      add(
        "Đặc trưng " + n + " / 5",
        [xid, "=", expr, near, blue(num(x, 6))],
        k
          ? "Đo mức gần đỉnh " + clock(c, false) + " với độ rộng 15 phút."
          : "Chuẩn hóa phút trong khoảng 06:30 – 09:00.",
        false,
        n,
      );
      add(
        "Nhân hệ số thứ " + n,
        [bid + xid, near, rose(num(beta, 6)), "\\cdot", blue(num(x, 6))],
        "Ghép đúng hệ số và đặc trưng trong bảng.",
        false,
        n,
      );
      add(
        "Đóng góp thứ " + n,
        [bid + xid, near, num(product, 6)],
        "Cộng dồn 5 tích, giữ nguyên dấu của từng hệ số.",
        false,
        n,
      );
    });
    add("Cộng năm tích", ["\\sum_{k=1}^5\\beta_k x_k", near, num(sum, 6)], "Tổng chưa gồm hệ số chặn.");
    add(
      "Cộng hệ số chặn",
      [hat, near, num(p.intercept, 6), sum < 0 ? "-" : "+", num(Math.abs(sum), 6)],
      "Cộng tổng các tích với hệ số β₀.",
    );
  } else {
    const phase = p.t_peak == null ? "" : m <= p.t_peak ? "1" : "2";
    const a = p["a" + phase],
      b = p["b" + phase],
      sub = phase ? "_" + phase : "";
    if (phase)
      add(
        "Dùng pha " + phase,
        [ti, phase === "1" ? "\\leq" : ">", String(p.t_peak)],
        "Đỉnh lúc " + clock(p.t_peak, false) + ". Tại đỉnh dùng pha 1.",
        true,
      );
    add(
      "Phương trình hồi quy",
      [hat, "=", blue("a" + sub), "\\cdot", "m", "+", rose("b" + sub)],
      "Hệ số góc và hệ số chặn được đổi về đơn vị phút.",
    );
    add(
      "Thay phút",
      [hat, "=", blue("a" + sub), "\\cdot", ti, "+", rose("b" + sub)],
      "Dự báo tại mốc " + clock(m, false) + ".",
    );
    add(
      "Thay hệ số",
      [hat, near, blue(num(a, 8)), "\\cdot", ti, b < 0 ? "-" : "+", rose(num(Math.abs(b), 6))],
      "Dùng hệ số đã học riêng cho cạnh đang xét.",
      true,
    );
  }
  add(
    "Dự báo thô",
    [hat + "_{" + m + "}", near, num(raw[i])],
    "Kết quả có thể thấp hơn thời gian đi qua đường vắng.",
    true,
  );
  function endpoint(idx) {
    const k = idx + 390,
      floor = Math.max(free, raw[idx]),
      A = "A_{" + k + "}";
    if (idx !== i)
      add(
        "Mốc kế tiếp",
        ["\\hat y_{" + k + "}", near, num(raw[idx])],
        "Lấy dự báo của cùng mô hình tại " + clock(k, false) + ".",
      );
    add(
      "Chặn dưới lúc " + clock(k, false),
      ["w_{\\min}", "=", "\\max(" + num(raw[idx]) + ";" + num(free) + ")", near, num(floor)],
      "Chi phí ít nhất bằng thời gian qua cạnh khi đường vắng.",
      idx === i,
    );
    const exit = k + floor,
      prev = k - 1 + clean[idx - 1];
    if (idx)
      add(
        "Giữ thứ tự FIFO",
        [A, "\\approx", "\\max(" + num(exit) + ";" + num(prev) + ")"],
        "So sánh giờ ra ở phút này với giờ ra đã hiệu chỉnh ở phút trước.",
      );
    add(
      "Giờ ra lúc vào " + clock(k, false),
      [A, near, num(k + clean[idx], 6)],
      "Bảng FIFO cho chi phí " + fmt(clean[idx], 4) + " phút tại mốc này.",
      true,
    );
  }
  endpoint(i);
  if (i !== j) {
    endpoint(j);
    add(
      "Tỷ lệ nội suy",
      ["\\alpha", "=", num(t, 6), "-", ti, near, num(fraction, 6)],
      "Hai mốc cách nhau đúng một phút.",
    );
    add(
      "Nội suy giờ ra",
      ["A(t)", "=", "A_m", "+", "\\alpha", "(A_{m+1}-A_m)"],
      "Nội suy trên giờ ra đã xử lý FIFO.",
      true,
    );
    add(
      "Thay hai giờ ra",
      ["\\Delta A", near, num(right, 6), "-", num(left, 6)],
      "Tính độ chênh giữa hai mốc.",
    );
    add(
      "Nhân với tỷ lệ",
      ["A(t)", near, num(left, 6), "+", blue(num(fraction, 6)), "\\cdot", rose(num(right - left, 6))],
      "Tỷ lệ càng lớn, giờ ra càng gần mốc sau.",
    );
    add(
      "Giờ ra nội suy",
      ["A(t)", near, num(t + cost, 6)],
      "Giờ ra tại thời điểm vào cạnh " + clock(t) + ".",
      true,
    );
  }
  add(
    "Trừ giờ vào",
    [rose("w(t)"), "=", "A(t)", "-", "t"],
    "Lấy giờ ra trừ giờ vào để có thời gian đi qua cạnh.",
  );
  add(
    "Thay hai thời điểm",
    [rose("w(t)"), near, num(t + cost, 6), "-", num(t, 6)],
    "Đơn vị là phút tính từ nửa đêm.",
  );
  add(
    "Chi phí dùng cho A*",
    [rose("w(t)"), near, rose(num(cost))],
    "Giữ độ chính xác gốc khi cộng chi phí vào g.",
    true,
  );
  return { rows, main, factors, cost };
}
function factorTable(factors) {
  return (
    '<div class="factors"><table><thead><tr>' +
    ["k", "x_k", "\\beta_k", "\\beta_k x_k"].map((s) => "<th>" + tex(s) + "</th>").join("") +
    "</tr></thead><tbody>" +
    factors
      .map(
        ([n, x, b, y, index]) =>
          '<tr data-factor="' +
          n +
          '"><td><button data-work="' +
          index +
          '" aria-label="Xem đặc trưng ' +
          n +
          '">' +
          n +
          "</button></td><td>" +
          fmt(x, 5) +
          "</td><td>" +
          fmt(b, 5) +
          "</td><td>" +
          fmt(y, 5) +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table></div>"
  );
}
function chart(data, key, minute) {
  const { t, cost } = interpolation(data, key, minute);
  const max = Math.ceil(
    Math.max(
      ...Object.values(data.clean_predictions).flat(),
      ...data.train_points.map((p) => p[1]),
      ...data.test_points.map((p) => p[1]),
    ) * 1.08,
  );
  const x = (m) => 54 + (m - 390) * 4.8,
    y = (v) => 336 - (v / max) * 288;
  const points = (rows) => rows.map(([m, v]) => x(m) + "," + y(v)).join(" ");
  const sample = (rows, col) =>
    rows
      .map(([m, v]) => `<circle cx="${x(m)}" cy="${y(v)}" r="2.6" fill="${col}" opacity=".31"/>`)
      .join("");
  let grid = "";
  for (let i = 0; i <= 5; i++) {
    const v = (i * max) / 5;
    grid += `<line x1="54" x2="774" y1="${y(v)}" y2="${y(v)}" stroke="#dfd7ca" stroke-dasharray="4 5"/>
     <text x="42" y="${y(v) + 5}" text-anchor="end">${fmt(v, 1)}</text>
     <text x="${x(390 + i * 30)}" y="365" text-anchor="middle">${clock(390 + i * 30, false)}</text>`;
  }
  const label = Math.max(125, Math.min(705, x(t)));
  return `<svg viewBox="0 0 820 380" role="img" aria-label="Thời gian dự báo theo giờ vào cạnh">
    <g fill="#52657b" font-size="15">${grid}<text x="10" y="22">Phút</text></g>
    ${$("train").checked ? sample(data.train_points, "#8594a1") : ""}
    ${$("test").checked ? sample(data.test_points, "#206f61") : ""}
    ${$("mean").checked ? '<polyline fill="none" stroke="#8b97a7" stroke-width="2.5" points="' + points(data.train_mean) + '"/>' : ""}
    ${models.map((k, i) => `<polyline fill="none" stroke="${colors[i]}" stroke-width="${k === key ? 4 : 2.4}" stroke-linecap="round" stroke-dasharray="${dash[i]}" points="${points(data.minutes.map((m, j) => [m, data.clean_predictions[k][j]]))}"/>`).join("")}
    <path id="plot-guide" d="M${x(t)} 39V336" stroke="#202c40" stroke-width="1.4" stroke-dasharray="5 3"/>
    <circle id="plot-point" cx="${x(t)}" cy="${y(cost)}" r="7" stroke="white" fill="${colors[models.indexOf(key)]}" stroke-width="2"/>
    <rect x="${label - 76}" y="4" width="152" height="30" fill="#202c40" rx="6"/>
    <text x="${label}" y="25" text-anchor="middle" fill="white" font-size="15">${clock(t)} · ${fmt(cost)} phút</text>
  </svg>`;
}
export async function openProfile(ctx) {
  const box = $("profile-view"),
    network = ctx.network;
  box.innerHTML = `<div class="page-title"><h1>Dự báo thời gian qua cạnh</h1><a href="#simulation">← Quay về bước A*</a></div>
    <div class="fields filters">
    <label>Cạnh có hướng<select id="edge-select">${network.edges.map((a) => `<option value="${a.edge_id}">${a.edge_id} · ${a.u} → ${a.v}</option>`).join("")}</select></label>
    <button id="reverse">Đảo chiều</button>
    <label>Giờ vào cạnh<input type="time" id="at-time" step="1" min="06:30" max="23:59"></label>
    <label>Mô hình<select id="fit">${models.map((k, i) => '<option value="' + k + '">' + names[i] + "</option>").join("")}</select></label></div>
    <div class="columns"><article class="panel article"><h2 id="road-name">Đang tải…</h2>
      <div class="keys">${names.map((n, i) => '<span style="color:' + colors[i] + '">' + n + "</span>").join("")}</div>
      <div id="plot"></div>
      <div class="checks"><label><input id="train" type="checkbox"> Điểm huấn luyện</label>
      <label><input id="mean" type="checkbox" checked> Trung bình huấn luyện</label>
      <label><input id="test" type="checkbox"> Điểm kiểm tra</label></div>
      <p class="muted">Dữ liệu giao thông mô phỏng trong 30 ngày. Nhóm dùng ngày 1–20 để huấn luyện, 21–25 để xác thực và 26–30 để kiểm tra.</p>
    </article><aside id="weights" class="panel article"></aside></div>`;
  const select = $("edge-select"),
    at = $("at-time"),
    fit = $("fit");
  select.value = ctx.edge;
  fit.value = ctx.config.model;
  at.value = clock(ctx.time);
  let generation = 0,
    data,
    minute = ctx.time;
  let detail = false;
  function render() {
    if (!data || !ctx.valid()) return;
    const model = fit.value;
    const { rows, main, factors, cost } = profileWork(data, model, minute);
    const old = $("plot-point");
    $("plot").innerHTML = chart(data, model, minute);
    if (old && !reduceMotion()) {
      const next = $("plot-point"),
        dx = old.cx.baseVal.value - next.cx.baseVal.value,
        dy = old.cy.baseVal.value - next.cy.baseVal.value;
      const move = (el, y) =>
        el.animate(
          [{ transform: "translate(" + dx + "px," + y + "px)" }, { transform: "translate(0,0)" }],
          { duration: 380, easing: "ease-in-out" },
        );
      move(next, dy);
      move($("plot-guide"), 0);
    }
    $("weights").innerHTML =
      `<div class="eyebrow">Chi phí cạnh ${data.edge_id}<span>${clock(minute)}</span></div>
       <h2 id="prediction"></h2>
       ${minute > 540 ? "<p>Đã qua 09:00. Dùng chi phí ở biên 09:00.</p>" : ""}
       <div id="fit-math"></div>
       ${factors.length ? factorTable(factors) : ""}
       <p class="muted">${factors.length ? "Hệ số học bằng LinearRegression của scikit-learn. Chọn số thứ tự để xem từng tích." : "Nhóm dùng gradient descent trên thời gian đã chuẩn hóa."} <a href="#theory/fifo">Nội suy và FIFO</a></p>`;
    const overview = main
      .map((k) =>
        allLines([rows[k]], true)
          .replace('data-work="0"', 'data-work="' + k + '"')
          .replace("1 · ", ""),
      )
      .join("");
    const work = attachWork($("fit-math"), rows, overview, detail, (i, active) => {
      detail = active;
      $("prediction").innerHTML =
        active && i < rows.length - 1
          ? "Tính chi phí qua cạnh"
          : tex("w\\approx " + num(cost)) + " phút";
      for (const row of $("weights").querySelectorAll("[data-factor]"))
        row.classList.toggle("highlight", active && Number(row.dataset.factor) === rows[i].feature);
    });
    $("weights")
      .querySelector(".factors")
      ?.addEventListener("click", (ev) => {
        const btn = ev.target.closest("[data-work]");
        if (btn) work.jump(Number(btn.dataset.work));
      });
  }
  async function load() {
    const id = select.value,
      token = ++generation;
    data = null;
    $("road-name").textContent = "Đang tải…";
    $("plot").replaceChildren();
    $("weights").replaceChildren();
    try {
      const value = await ctx.request("edge-profile/" + id);
      if (token !== generation || !ctx.valid()) return;
      data = value;
      $("road-name").textContent = data.road_name + " · " + data.u + " → " + data.v;
      $("reverse").disabled = !network.edges.some((o) => o.u === data.v && o.v === data.u);
      render();
    } catch (error) {
      if (ctx.valid() && token === generation) $("road-name").textContent = error.message;
    }
  }
  $("reverse").onclick = () => {
    const reverse = data && network.edges.find((o) => o.u === data.v && o.v === data.u);
    if (reverse) {
      select.value = reverse.edge_id;
      load();
    }
  };
  select.onchange = load;
  at.onchange = () => {
    if (!at.value || !at.checkValidity()) {
      at.value = clock(minute);
      return;
    }
    const [h, m, s = 0] = at.value.split(":").map(Number);
    minute = h * 60 + m + s / 60;
    render();
  };
  fit.onchange = render;
  for (const id of ["train", "test", "mean"])
    $(id).onchange = () => {
      if (data) $("plot").innerHTML = chart(data, fit.value, minute);
    };
  await load();
}
