// Chỉ đưa các mẫu công thức của ứng dụng vào KaTeX, không nhận mã TeX từ URL.
const cache = new Map();
export const T = String.raw;
export const num = (value, digits = 4) => Number(value).toFixed(digits).replace(".", "{,}");
export const symbol = (id) =>
  /^[A-Z]\d+$/.test(id)
    ? "\\mathrm{" + id + "}"
    : "\\text{" + id.replace(/[^\p{L}\p{M}0-9 ]/gu, "") + "}";
export const paint = (key, s) => "\\" + key + "{" + s + "}";
export const ink = { g: "305F9E", w: "AA3968", h: "77549E", f: "906017", ok: "146B58" };
const macros = Object.fromEntries(
  Object.entries(ink).map(([k, v]) => ["\\td" + k, "\\textcolor{" + v + "}{#1}"]),
);
export const color = (key, s) => paint("td" + key, s);
const escape = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
function fallback(src) {
  const plain = src
    .replace(/\\underset\{x\\in\\mathrm\{OPEN\}\}\{\\arg\\min\}/g, "arg min (OPEN)")
    .replace(
      /\\(hat|alpha|beta|Delta|to|Rightarrow|lfloor|rfloor|max|min|quad|,|;)\b/g,
      (_, key) =>
        ({
          hat: "^",
          alpha: "α",
          beta: "β",
          Delta: "Δ",
          to: "→",
          Rightarrow: "⇒",
          lfloor: "⌊",
          rfloor: "⌋",
          max: "max",
          min: "min",
          quad: " ",
        })[key] || " ",
    )
    .replaceAll("{,}", ",")
    .replace(/\\td(?:ok|[gwhf])|\\(?:text|mathrm|operatorname|left|right|displaystyle|textstyle)\b/g, "")
    .replaceAll("\\approx", "≈")
    .replaceAll("\\times", "×")
    .replaceAll("\\cdot", "·")
    .replaceAll("\\infty", "∞")
    .replaceAll("\\gets", "←")
    .replaceAll("\\geq", "≥")
    .replaceAll("\\leq", "≤")
    .replaceAll("\\in ", "∈ ")
    .replaceAll("\\sum", "Σ")
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1)/($2)")
    .replace(/[{}]/g, "");
  return '<span class="math-plain">' + escape(plain) + "</span>";
}
export function tex(src, block = false) {
  const key = Number(block) + src;
  if (cache.has(key)) return cache.get(key);
  if (!globalThis.katex) return fallback(src);
  try {
    const result = globalThis.katex.renderToString(src, {
      macros: { ...macros },
      throwOnError: true,
      trust: false,
      displayMode: block,
      output: "htmlAndMathml",
      strict: "ignore",
    });
    if (cache.size > 720) cache.clear();
    cache.set(key, result);
    return result;
  } catch {
    return fallback(src);
  }
}
export function sumDigits(a, b, total) {
  for (const digits of [4, 6, 8, 10]) {
    const sum = Number(a.toFixed(digits)) + Number(b.toFixed(digits));
    if (sum.toFixed(4) === total.toFixed(4)) return digits;
  }
  return 12;
}
export const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const clamp01 = (x) => Math.max(0, Math.min(x, 1));
export const ease = (x) => clamp01(x) ** 2 * (3 - 2 * clamp01(x));
export function mathLine(parts) {
  return (
    '<span class="math-line">' +
    parts.map((p) => '<span class="operand">' + tex(p) + "</span>").join("") +
    "</span>"
  );
}
// Đo một lần sau khi gắn các dòng. Trong lúc phát chỉ thay đổi opacity và transform.
export function createTrack(root, rows) {
  root.innerHTML = rows
    .map(
      (row, i) =>
        '<div class="math-layer" aria-hidden="true" data-row="' +
        i +
        '">' +
        mathLine(row.parts) +
        "</div>",
    )
    .join("");
  const layers = [...root.children],
    groups = layers.map((layer) => [...layer.firstChild.children]);
  let frame,
    offsets = [],
    last = [],
    scales = [];
  function measure() {
    const available = root.clientWidth - 8;
    if (available < 1) return;
    const sizes = layers.map((el) => el.firstChild.offsetWidth);
    scales = sizes.map((w) => Math.min(1, available / Math.max(1, w)));
    offsets = groups.map((group, i) =>
      group.map((el) => el.offsetLeft * scales[i] + (available - sizes[i] * scales[i]) / 2),
    );
    layers.forEach((el, i) => {
      el.firstChild.style.transform = "scale(" + scales[i] + ")";
    });
    if (frame) paintFrame(...frame);
  }
  measure();
  document.fonts?.ready.then(() => {
    if (root.isConnected && layers[0].isConnected) measure();
  });
  function paintFrame(index, q = 1, from = index - 1) {
    if (!offsets.length) measure();
    if (!offsets.length) return;
    frame = [index, q, from];
    const transition = q < 1 && from >= 0 && from !== index;
    const active = transition ? [from, index] : [index];
    for (const k of last)
      if (!active.includes(k)) {
        layers[k].style.visibility = "hidden";
        layers[k].setAttribute("aria-hidden", "true");
      }
    for (const k of active) {
      const current = k === index,
        other = current ? from : index;
      if (!last.includes(k)) layers[k].style.visibility = "visible";
      layers[k].setAttribute("aria-hidden", String(!current));
      groups[k].forEach((el, i) => {
        const same = transition && rows[k].parts[i] === rows[other].parts[i];
        const amount = current ? 1 - q : q;
        const dx = transition && same ? ((offsets[other][i] - offsets[k][i]) * amount) / scales[k] : 0;
        const dy = transition && !same ? amount * (current ? 11 : -9) : 0;
        const zoom = same ? 1 + amount * (scales[other] / scales[k] - 1) : 1;
        el.style.transform = "translate3d(" + dx + "px," + dy + "px,0) scale(" + zoom + ")";
        el.style.opacity = same ? +current : transition ? 1 - amount : 1;
      });
    }
    last = active;
  }
  return { paintFrame, measure };
}
export function formulaControls() {
  return '<div class="seg math-choice" role="group" aria-label="Cách xem công thức"><button type="button" data-math="all">Xem toàn bộ</button><button type="button" data-math="step">Thay số từng bước</button></div>';
}
export function pressed(root, detail) {
  for (const btn of root.querySelectorAll("[data-math]"))
    btn.setAttribute("aria-pressed", String((btn.dataset.math === "step") === detail));
}
export function allLines(rows, linked = false) {
  const tag = linked ? "button" : "div";
  return rows
    .map(
      (r, i) =>
        "<" +
        tag +
        ' class="work-row" ' +
        (linked ? 'data-work="' + i + '"' : "") +
        '><span class="work-label">' +
        (i + 1) +
        " · " +
        r.title +
        "</span>" +
        mathLine(r.parts) +
        "</" +
        tag +
        ">",
    )
    .join("");
}
export function stageHTML() {
  return '<div class="work-title"></div><div class="equation-track"></div><p class="work-help"></p>';
}
export function workControls(auto = false) {
  return (
    '<div class="work-controls"><button type="button" data-part="-1" aria-label="Dòng trước">← Lùi</button>' +
    (auto
      ? '<button type="button" data-auto>Phát</button>'
      : '<button type="button" data-restart title="Xem lại từ dòng đầu">Từ đầu</button>') +
    '<output></output><button type="button" data-part="1" aria-label="Dòng tiếp theo">Tiếp →</button></div>'
  );
}
export function showCaption(root, rows, index) {
  const row = rows[index];
  root.querySelector(".work-title").textContent = row.title;
  root.querySelector(".work-help").textContent = row.help || "";
  root.querySelector(".work-controls output").textContent = "Dòng " + (index + 1) + " / " + rows.length;
  root.querySelector('[data-part="-1"]').disabled = index === 0;
  root.querySelector('[data-part="1"]').disabled = index === rows.length - 1;
  root.dataset.line = index;
}
// Bộ diễn giải độc lập cho hồi quy và thực nghiệm, không điều khiển trình phát đồ thị.
export function attachWork(root, rows, overview, detail = false, changed = () => {}) {
  let index = 0,
    track,
    token = 0,
    raf,
    timer;
  root.innerHTML =
    formulaControls() +
    '<div class="all-work">' +
    overview +
    '</div><div class="single-work">' +
    stageHTML() +
    workControls(true) +
    "</div>";
  const single = root.querySelector(".single-work");
  const auto = single.querySelector("[data-auto]");
  function stop() {
    clearTimeout(timer);
    timer = null;
    auto.textContent = "Phát";
  }
  function advance() {
    if (!single.isConnected || !single.offsetWidth || document.hidden) return stop();
    show((index + 1) % rows.length, true);
    if (index === rows.length - 1) return stop();
    timer = setTimeout(advance, 1850);
  }
  function show(i, animate) {
    const prev = index;
    index = i;
    showCaption(single, rows, index);
    cancelAnimationFrame(raf);
    const begin = performance.now(),
      serial = ++token;
    function tick(now) {
      if (!single.isConnected || serial !== token) return;
      const q = !animate || reduceMotion() ? 1 : ease((now - begin) / 380);
      track.paintFrame(index, q, prev);
      if (q < 1) raf = requestAnimationFrame(tick);
    }
    tick(begin);
    changed(index, detail);
  }
  function toggle(value) {
    stop();
    detail = value;
    pressed(root, detail);
    single.hidden = !detail;
    root.querySelector(".all-work").hidden = detail;
    if (detail) {
      track ??= createTrack(single.querySelector(".equation-track"), rows);
      track.measure();
      show(index, false);
    } else {
      cancelAnimationFrame(raf);
      changed(index, false);
    }
  }
  root.onclick = (ev) => {
    const el = ev.target.closest("button");
    if (!el) return;
    if (el.hasAttribute("data-auto")) {
      if (timer) stop();
      else {
        auto.textContent = "Dừng";
        advance();
      }
      return;
    }
    stop();
    if (el.dataset.math) toggle(el.dataset.math === "step");
    if (el.dataset.part) show(index + Number(el.dataset.part), true);
    if (el.dataset.work != null) {
      index = Number(el.dataset.work);
      toggle(true);
    }
  };
  toggle(detail);
  const observer = new ResizeObserver(() => {
    if (!single.isConnected) {
      observer.disconnect();
      stop();
    } else if (detail) track.measure();
  });
  observer.observe(single);
  return {
    jump(i) {
      index = i;
      toggle(true);
    },
  };
}
