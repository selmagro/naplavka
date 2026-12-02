// Головна панель
import { getStats, listRecordsPage, errMsg } from "../api.js";
import { esc, fmtDate, fmtInt, fmtNum, periodRange, todayISO, addDays, eachDay } from "../utils.js";
import { loaderHTML } from "../ui.js";
import { barChart, destroyCharts } from "../charts.js";
import { openRecordForm } from "./record-form.js";
import { openRecordDetail } from "./journal.js";

export async function render(root, ctx) {
  const { isAdmin } = ctx;
  root.innerHTML = `
    <div class="page-head">
      <div><h1>Головна</h1><div class="muted">Оперативна картина по наплавці</div></div>
      <div class="actions">
        ${isAdmin ? `<button class="btn btn-primary" id="d-add">＋ Додати запис</button>` : ""}
        <a class="btn" href="#/journal">Журнал робіт</a>
        <a class="btn" href="#/stats">Статистика</a>
      </div>
    </div>
    <div id="d-body">${loaderHTML()}</div>`;
  root.querySelector("#d-add")?.addEventListener("click", () => openRecordForm({ onSaved: ctx.refresh }));

  try {
    const today = todayISO(), week = periodRange("week"), month = periodRange("month");
    const from30 = addDays(today, -29);
    const [all, dToday, dWeek, dMonth, d30, recent] = await Promise.all([
      getStats(), getStats(today, today), getStats(week.from, week.to), getStats(month.from, month.to),
      getStats(from30, today), listRecordsPage({ asc: false }, 0, 8),
    ]);

    const card = (label, value, unit, green) =>
      `<div class="stat ${green ? "green" : ""}"><div class="label">${label}</div><div class="value">${value}${unit ? `<small>${unit}</small>` : ""}</div></div>`;

    const top = (all.by_part || []).slice(0, 6);
    const topMax = Math.max(1, ...top.map((t) => t.quantity));

    root.querySelector("#d-body").innerHTML = `
      <div class="stat-grid">
        ${card("Усього деталей", fmtInt(all.quantity), "шт")}
        ${card("Деталей за сьогодні", fmtInt(dToday.quantity), "шт")}
        ${card("Деталей за поточний тиждень", fmtInt(dWeek.quantity), "шт")}
        ${card("Деталей за поточний місяць", fmtInt(dMonth.quantity), "шт")}
        ${card("Вага до наплавки (усього)", fmtNum(all.weight_before), "кг")}
        ${card("Вага після наплавки (усього)", fmtNum(all.weight_after), "кг")}
        ${card("Вага наплавленого металу", fmtNum(all.weight_gain), "кг", true)}
      </div>
      <div class="cols-2">
        <div class="card"><h2>Продуктивність за останні 30 днів</h2><div class="chart-box"><canvas id="d-chart"></canvas></div></div>
        <div class="card"><h2>Найчастіше наплавлювані деталі</h2>
          ${top.length ? `<ul class="toplist">${top.map((t) => `
            <li><div class="row"><span>${esc(t.name)}</span><span class="orange">${fmtInt(t.quantity)} шт</span></div>
            <div class="bar"><i style="width:${Math.round((t.quantity / topMax) * 100)}%"></i></div></li>`).join("")}</ul>`
          : '<div class="muted">Даних поки немає</div>'}
        </div>
      </div>
      <div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap;margin-bottom:1rem">
        <h2 style="margin:0">Останні додані записи</h2><a href="#/journal">Усі записи →</a></div>
        ${recent.rows.length ? `<div class="table-wrap" style="border:0"><table class="rtable">
          <thead><tr><th>Дата</th><th>Найменування деталі</th><th class="num">Кількість</th><th class="num">Приріст, кг</th></tr></thead>
          <tbody>${recent.rows.map((r, i) => `<tr class="clickable" data-i="${i}" tabindex="0">
            <td data-label="Дата">${fmtDate(r.work_date)}</td><td data-label="Деталь"><b>${esc(r.parts?.name)}</b></td>
            <td class="num" data-label="Кількість">${fmtInt(r.quantity)}</td><td class="num green" data-label="Приріст"><b>+${fmtNum(r.weight_gain)}</b></td></tr>`).join("")}
          </tbody></table></div>` : `<div class="empty">Записів ще немає${isAdmin ? ". Додайте перший запис." : "."}</div>`}
      </div>`;

    // графік за 30 днів (пропущені дні = 0)
    const map = new Map((d30.daily || []).map((d) => [d.date, d.quantity]));
    const days = eachDay(from30, today);
    destroyCharts();
    barChart(root.querySelector("#d-chart"), days.map((d) => d.slice(8) + "." + d.slice(5, 7)), days.map((d) => map.get(d) || 0), { label: "Деталей, шт", yTitle: "шт" });

    root.querySelectorAll("tbody tr[data-i]").forEach((tr) => {
      const open = () => openRecordDetail(recent.rows[+tr.dataset.i], { isAdmin, onChanged: ctx.refresh });
      tr.addEventListener("click", open);
      tr.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
    });
  } catch (e) {
    console.error(e);
    root.querySelector("#d-body").innerHTML = `<div class="alert err">Не вдалося завантажити дані: ${esc(errMsg(e))}</div>`;
  }
}
