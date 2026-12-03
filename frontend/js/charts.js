// Обгортка над Chart.js у стилі Voron Technology
const COLORS = {
  orange: "#ff7a1a", green: "#3ecf6e", text: "#a3a3ad", grid: "rgba(255,255,255,0.07)",
};
export const PALETTE = ["#ff7a1a", "#3ecf6e", "#ffb347", "#2fa8cc", "#c678dd", "#e5c07b", "#ef6f6f", "#56b6c2", "#8c8c96"];

const registry = [];
export function destroyCharts() {
  while (registry.length) { try { registry.pop().destroy(); } catch { /* ignore */ } }
}

function base() {
  return {
    responsive: true, maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { labels: { color: COLORS.text, boxWidth: 12 } },
      tooltip: { backgroundColor: "#1b1b1e", borderColor: "#2b2b30", borderWidth: 1, titleColor: "#fff", bodyColor: "#e5e5e8", padding: 10 },
    },
  };
}
function axes(yTitle) {
  return {
    x: { ticks: { color: COLORS.text, maxRotation: 0, autoSkip: true, maxTicksLimit: 12 }, grid: { display: false } },
    y: { beginAtZero: true, ticks: { color: COLORS.text, precision: 0 }, grid: { color: COLORS.grid }, title: yTitle ? { display: true, text: yTitle, color: COLORS.text } : undefined },
  };
}

function make(canvas, cfg) {
  if (!window.Chart) throw new Error("Бібліотеку графіків не завантажено");
  const c = new window.Chart(canvas, cfg);
  registry.push(c);
  return c;
}

export function barChart(canvas, labels, data, { label, color = COLORS.orange, yTitle } = {}) {
  const o = base(); o.plugins.legend.display = false;
  return make(canvas, { type: "bar", data: { labels, datasets: [{ label, data, backgroundColor: color, borderRadius: 5, maxBarThickness: 36 }] }, options: { ...o, scales: axes(yTitle) } });
}

export function lineChart(canvas, labels, data, { label, color = COLORS.green, fill = false, yTitle } = {}) {
  const o = base(); o.plugins.legend.display = false;
  return make(canvas, {
    type: "line",
    data: { labels, datasets: [{ label, data, borderColor: color, backgroundColor: color + "33", fill, tension: 0.3, pointRadius: labels.length > 45 ? 0 : 3, borderWidth: 2.5 }] },
    options: { ...o, scales: axes(yTitle) },
  });
}

export function doughnutChart(canvas, labels, data) {
  const o = base();
  o.interaction = { mode: "nearest", intersect: true };
  o.plugins.legend.position = "bottom";
  return make(canvas, {
    type: "doughnut",
    data: { labels, datasets: [{ data, backgroundColor: labels.map((_, i) => PALETTE[i % PALETTE.length]), borderColor: "#131315", borderWidth: 2 }] },
    options: { ...o, cutout: "62%" },
  });
}
