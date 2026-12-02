// Статистика
import { getStats, listAllRecords, errMsg } from "../api.js";
import { esc, fmtInt, fmtNum, periodRange, periodLabel, todayISO, eachDay, daysBetween } from "../utils.js";
import { loaderHTML, toast, setBusy } from "../ui.js";
import { barChart, lineChart, doughnutChart, destroyCharts } from "../charts.js";
import { exportXlsx, exportPdf } from "../export.js";

const state = { chip: "month", from: periodRange("month").from, to: periodRange("month").to };

export async function render(root) {
  root.innerHTML = `
    <div class="page-head">
      <div><h1>Статистика</h1><div class="muted">Аналіз продуктивності за період</div></div>
      <div class="actions"><button class="btn" id="s-xlsx">⬇ Excel</button><button class="btn" id="s-pdf">⬇ PDF</button></div>
    </div>
    <div class="card" style="margin-bottom:1rem">
      <div class="chips" id="s-chips" style="margin-bottom:1rem">
        ${[["today", "Сьогодні"], ["week", "Поточний тиждень"], ["month", "Поточний місяць"], ["all", "Увесь час"], ["custom", "Довільний період"]]
          .map(([k, l]) => `<button type="button" class="chip" data-chip="${k}">${l}</button>`).join("")}
      </div>
      <div class="filters" id="s-custom" style="margin:0">
        <div class="f"><label for="s-from">Від</label><input id="s-from" type="date"></div>
        <div class="f"><label for="s-to">До</label><input id="s-to" type="date"></div>
        <div class="f"><button class="btn btn-primary" id="s-apply">Застосувати</button></div>
      </div>
    </div>
    <div id="s-body">${loaderHTML()}</div>`;

  const $ = (s) => root.querySelector(s);
  const paint = () => {
    root.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c.dataset.chip === state.chip));
    $("#s-custom").hidden = state.chip !== "custom";
    $("#s-from").value = state.from || ""; $("#s-to").value = state.to || "";
  };
  paint();

  let token = 0;
  async function load() {
    const my = ++token;
    const body = $("#s-body");
    body.innerHTML = loaderHTML();
    try {
      const s = await getStats(state.from, state.to);
      if (my !== token) return;
      destroyCharts();

      // межі осі часу
      const dates = (s.daily || []).map((d) => d.date);
      const from = state.from || dates[0] || todayISO();
      const to = state.to || dates[dates.length - 1] || todayISO();
      const today = todayISO();
      const effTo = to > today && from <= today ? today : to; // для середнього не рахуємо майбутні дні
      const nDays = Math.max(1, from <= effTo ? daysBetween(from, effTo) : 1);
      const avg = s.quantity / nDays;

      const map = new Map((s.daily || []).map((d) => [d.date, d]));
      const axis = eachDay(from, to);
      const labels = axis.map((d) => d.slice(8) + "." + d.slice(5, 7));
      const qty = axis.map((d) => map.get(d)?.quantity || 0);
      const gain = axis.map((d) => Math.round((map.get(d)?.gain || 0) * 1000) / 1000);
      let acc = 0; const cum = qty.map((v) => (acc += v));

      const parts = s.by_part || [];
      const top8 = parts.slice(0, 8);
      const rest = parts.slice(8).reduce((a, p) => a + p.quantity, 0);
      const pie = rest ? [...top8, { name: "Інші", quantity: rest }] : top8;
      const topMax = Math.max(1, ...parts.map((p) => p.quantity));

      const card = (l, v, u, g) => `<div class="stat ${g ? "green" : ""}"><div class="label">${l}</div><div class="value">${v}${u ? `<small>${u}</small>` : ""}</div></div>`;
      body.innerHTML = `
        <div class="muted" style="margin-bottom:1rem">Період: <b style="color:var(--text)">${esc(periodLabel(state.from, state.to))}</b></div>
        <div class="stat-grid">
          ${card("Загальна кількість деталей", fmtInt(s.quantity), "шт")}
          ${card("Виконано партій", fmtInt(s.batches), "")}
          ${card("Вага до наплавки", fmtNum(s.weight_before), "кг")}
          ${card("Вага після наплавки", fmtNum(s.weight_after), "кг")}
          ${card("Загальний приріст ваги", fmtNum(s.weight_gain), "кг", true)}
          ${card(`Середня кількість деталей за день <span class="small">(${nDays} дн.)</span>`, fmtNum(Math.round(avg * 10) / 10), "шт/день")}
        </div>
        ${s.batches === 0 ? '<div class="alert warn">За вибраний період записів немає.</div>' : `
        <div class="cols-eq">
          <div class="card"><h2>Продуктивність за днями</h2><div class="chart-box"><canvas id="c1"></canvas></div></div>
          <div class="card"><h2>Кількість деталей за період (наростаючим підсумком)</h2><div class="chart-box"><canvas id="c2"></canvas></div></div>
          <div class="card"><h2>Приріст ваги за період, кг</h2><div class="chart-box"><canvas id="c3"></canvas></div></div>
          <div class="card"><h2>Розподіл робіт за найменуваннями</h2><div class="chart-box tall"><canvas id="c4"></canvas></div></div>
        </div>
        <div class="card"><h2>Найпопулярніші найменування деталей</h2>
          <ul class="toplist">${parts.slice(0, 10).map((p, i) => `
            <li><div class="row"><span>${i + 1}. ${esc(p.name)} <span class="muted small">· партій: ${fmtInt(p.batches)} · приріст: ${fmtNum(p.gain)} кг</span></span><span class="orange">${fmtInt(p.quantity)} шт</span></div>
            <div class="bar"><i style="width:${Math.round((p.quantity / topMax) * 100)}%"></i></div></li>`).join("")}</ul></div>`}`;

      if (s.batches > 0) {
        barChart($("#c1"), labels, qty, { label: "Деталей, шт", yTitle: "шт" });
        lineChart($("#c2"), labels, cum, { label: "Усього деталей", color: "#ff7a1a", fill: true, yTitle: "шт" });
        barChart($("#c3"), labels, gain, { label: "Приріст, кг", color: "#3ecf6e", yTitle: "кг" });
        doughnutChart($("#c4"), pie.map((p) => p.name), pie.map((p) => p.quantity));
      }
    } catch (e) {
      if (my === token) body.innerHTML = `<div class="alert err">Не вдалося завантажити статистику: ${esc(errMsg(e))}</div>`;
    }
  }

  const apply = (chip) => {
    state.chip = chip;
    if (chip !== "custom") { const r = periodRange(chip); state.from = r.from; state.to = r.to; }
    paint();
    if (chip !== "custom") load();
  };
  $("#s-chips").addEventListener("click", (e) => { const b = e.target.closest(".chip"); if (b) apply(b.dataset.chip); });
  $("#s-apply").addEventListener("click", () => {
    const f = $("#s-from").value, t = $("#s-to").value;
    if (!f || !t) { toast("Вкажіть обидві дати періоду", "error"); return; }
    if (f > t) { toast("Дата «від» не може бути пізнішою за дату «до»", "error"); return; }
    state.from = f; state.to = t; state.chip = "custom"; load();
  });

  const doExport = (id, fn) => $(id).addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    setBusy(btn, true, "Формування…");
    try {
      const rows = await listAllRecords({ from: state.from, to: state.to, asc: true });
      await fn(rows, { from: state.from, to: state.to });
      toast("Файл сформовано", "success");
    } catch (e) { console.error(e); toast(errMsg(e), "error", 7000); }
    finally { setBusy(btn, false); }
  });
  doExport("#s-xlsx", exportXlsx);
  doExport("#s-pdf", exportPdf);

  await load();
}
