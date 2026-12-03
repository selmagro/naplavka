// Журнал робіт
import { listRecordsPage, listAllRecords, signedUrls, deleteRecord, errMsg } from "../api.js";
import { esc, fmtDate, fmtInt, fmtNum, periodRange, debounce } from "../utils.js";
import { openModal, toast, confirmDialog, openLightbox, setBusy, loaderHTML } from "../ui.js";
import { openRecordForm } from "./record-form.js";
import { exportXlsx, exportPdf } from "../export.js";

const PAGE_SIZE = 20;
// стан фільтрів зберігається між переходами по сторінках застосунку (лише в памʼяті)
const state = { q: "", from: "", to: "", asc: false, chip: "all", page: 0 };

const filtersOf = () => ({ q: state.q, from: state.from || null, to: state.to || null, asc: state.asc });
const mainPhoto = (r) => (r.work_record_photos || []).find((p) => p.is_main) || (r.work_record_photos || [])[0];

/* ---------- Детальний перегляд (використовується також на головній) ---------- */
export async function openRecordDetail(record, { isAdmin, onChanged }) {
  const photos = (record.work_record_photos || []).slice().sort((a, b) => Number(b.is_main) - Number(a.is_main));
  const body = document.createElement("div");
  body.innerHTML = `
    <div class="kv">
      <div><div class="k">Дата</div><div class="v">${fmtDate(record.work_date)}</div></div>
      <div><div class="k">Найменування деталі</div><div class="v">${esc(record.parts?.name)}</div></div>
      <div><div class="k">Кількість</div><div class="v">${fmtInt(record.quantity)} шт</div></div>
      <div><div class="k">Вага 1 деталі до наплавки</div><div class="v">${fmtNum(record.weight_before)} кг</div></div>
      <div><div class="k">Вага 1 деталі після наплавки</div><div class="v">${fmtNum(record.weight_after)} кг</div></div>
      <div><div class="k">Загальна вага до (${fmtNum(record.weight_before)} × ${fmtInt(record.quantity)})</div><div class="v">${fmtNum(record.total_before)} кг</div></div>
      <div><div class="k">Загальна вага після (${fmtNum(record.weight_after)} × ${fmtInt(record.quantity)})</div><div class="v">${fmtNum(record.total_after)} кг</div></div>
      <div><div class="k">Приріст ваги (усього)</div><div class="v green">+${fmtNum(record.weight_gain)} кг</div></div>
    </div>
    <div class="k muted small" style="margin-bottom:.35rem">Примітка</div>
    <div class="note-full">${record.note ? esc(record.note) : '<span class="muted">—</span>'}</div>
    <div class="k muted small" style="margin-bottom:.5rem">Фотографії (${photos.length})</div>
    <div class="photo-grid" id="dt-photos">${photos.length ? "" : '<span class="muted">Фотографій немає</span>'}</div>
    <div class="muted small" style="margin-top:1rem">Додано: ${new Date(record.created_at).toLocaleString("uk-UA")}</div>`;

  const foot = document.createElement("div");
  foot.style.display = "contents";
  foot.innerHTML = `${isAdmin ? `<button class="btn btn-danger" data-del>Видалити</button><button class="btn btn-primary" data-edit>Редагувати</button>` : ""}<button class="btn" data-close2>Закрити</button>`;
  const m = openModal({ title: "Запис про наплавку", body, foot, wide: true });
  foot.querySelector("[data-close2]").onclick = () => m.close();

  if (photos.length) {
    try {
      const urls = await signedUrls(photos.map((p) => p.storage_path));
      const grid = body.querySelector("#dt-photos");
      photos.forEach((p, i) => {
        if (!urls[i]) return;
        const d = document.createElement("div");
        d.className = "ph";
        d.innerHTML = `<img loading="lazy" alt="Фото деталі" src="${esc(urls[i])}">${p.is_main ? '<span class="tag">Основне</span>' : ""}`;
        d.onclick = () => openLightbox(urls, i);
        grid.appendChild(d);
      });
    } catch (e) { toast(errMsg(e), "error"); }
  }

  if (isAdmin) {
    foot.querySelector("[data-edit]").onclick = () => { m.close(); openRecordForm({ record, onSaved: onChanged }); };
    foot.querySelector("[data-del]").onclick = async () => {
      const ok = await confirmDialog({
        title: "Видалити запис?", danger: true, okText: "Видалити",
        text: `Запис «${record.parts?.name}» від ${fmtDate(record.work_date)} (${fmtInt(record.quantity)} шт) разом з усіма фотографіями буде видалено назавжди.`,
      });
      if (!ok) return;
      try { await deleteRecord(record); toast("Запис видалено", "success"); m.close(); await onChanged?.(); }
      catch (e) { toast(errMsg(e), "error"); }
    };
  }
}

/* ---------- Сторінка ---------- */
export async function render(root, ctx) {
  const { isAdmin } = ctx;
  root.innerHTML = `
    <div class="page-head">
      <div><h1>Журнал робіт</h1><div class="muted">Усі записи про наплавку деталей</div></div>
      <div class="actions">
        <button class="btn" id="jx-xlsx">⬇ Excel</button>
        <button class="btn" id="jx-pdf">⬇ PDF</button>
        ${isAdmin ? `<button class="btn btn-primary" id="jx-add">＋ Додати запис</button>` : ""}
      </div>
    </div>
    <div class="card" style="margin-bottom:1rem">
      <div class="filters">
        <div class="f grow"><label for="jf-q">Пошук за найменуванням</label><input id="jf-q" type="search" placeholder="Введіть назву деталі…" value="${esc(state.q)}"></div>
        <div class="f"><label for="jf-from">Дата від</label><input id="jf-from" type="date" value="${esc(state.from)}"></div>
        <div class="f"><label for="jf-to">Дата до</label><input id="jf-to" type="date" value="${esc(state.to)}"></div>
        <div class="f"><label for="jf-sort">Сортування за датою</label>
          <select id="jf-sort"><option value="desc">Спочатку нові</option><option value="asc">Спочатку старі</option></select></div>
      </div>
      <div class="chips" id="jf-chips">
        ${[["all", "Увесь час"], ["today", "Сьогодні"], ["week", "Поточний тиждень"], ["month", "Поточний місяць"]]
          .map(([k, l]) => `<button type="button" class="chip" data-chip="${k}">${l}</button>`).join("")}
      </div>
    </div>
    <div id="jl-list">${loaderHTML()}</div>`;

  const $ = (s) => root.querySelector(s);
  $("#jf-sort").value = state.asc ? "asc" : "desc";
  const paintChips = () => root.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c.dataset.chip === state.chip));
  paintChips();

  async function load() {
    const list = $("#jl-list");
    try {
      let { rows, total } = await listRecordsPage(filtersOf(), state.page, PAGE_SIZE);
      const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      if (state.page > pages - 1) { state.page = pages - 1; ({ rows, total } = await listRecordsPage(filtersOf(), state.page, PAGE_SIZE)); }

      if (!rows.length) {
        list.innerHTML = `<div class="card empty">${state.q || state.from || state.to ? "За вибраними фільтрами записів не знайдено" : "Записів ще немає" + (isAdmin ? ". Натисніть «Додати запис»." : ".")}</div>`;
        return;
      }
      const mains = rows.map(mainPhoto);
      const urls = await signedUrls(mains.map((p) => p?.storage_path || "")).catch(() => []);
      list.innerHTML = `
        <div class="table-wrap"><table class="rtable">
          <thead><tr><th>Дата</th><th>Найменування деталі</th><th class="num">Кількість</th><th class="num">Вага до, кг (всього)</th><th class="num">Вага після, кг (всього)</th><th class="num">Приріст, кг (всього)</th><th>Фото</th><th>Примітка</th></tr></thead>
          <tbody>${rows.map((r, i) => `
            <tr class="clickable" data-i="${i}" tabindex="0">
              <td data-label="Дата">${fmtDate(r.work_date)}</td>
              <td data-label="Деталь"><b>${esc(r.parts?.name)}</b></td>
              <td class="num" data-label="Кількість">${fmtInt(r.quantity)}</td>
              <td class="num" data-label="Вага до">${fmtNum(r.total_before)}<div class="muted small">${fmtNum(r.weight_before)} кг/шт</div></td>
              <td class="num" data-label="Вага після">${fmtNum(r.total_after)}<div class="muted small">${fmtNum(r.weight_after)} кг/шт</div></td>
              <td class="num green" data-label="Приріст"><b>+${fmtNum(r.weight_gain)}</b><div class="muted small">+${fmtNum(Math.round((r.weight_after - r.weight_before) * 1000) / 1000)} кг/шт</div></td>
              <td data-label="Фото">${urls[i] ? `<img class="thumb" loading="lazy" alt="Фото" src="${esc(urls[i])}">` : '<div class="thumb-empty">—</div>'}</td>
              <td class="note-cell" data-label="Примітка" title="${esc(r.note || "")}">${esc(r.note || "—")}</td>
            </tr>`).join("")}
          </tbody></table></div>
        <div class="pager"><span>Записів: ${fmtInt(total)} · сторінка ${state.page + 1} з ${pages}</span>
          <div class="btns"><button class="btn btn-sm" id="jp-prev" ${state.page === 0 ? "disabled" : ""}>← Назад</button>
          <button class="btn btn-sm" id="jp-next" ${state.page >= pages - 1 ? "disabled" : ""}>Далі →</button></div></div>`;

      list.querySelectorAll("tbody tr").forEach((tr) => {
        const open = () => openRecordDetail(rows[+tr.dataset.i], { isAdmin, onChanged: load });
        tr.addEventListener("click", open);
        tr.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
      });
      $("#jp-prev").onclick = () => { state.page--; load(); window.scrollTo({ top: 0, behavior: "smooth" }); };
      $("#jp-next").onclick = () => { state.page++; load(); window.scrollTo({ top: 0, behavior: "smooth" }); };
    } catch (e) {
      list.innerHTML = `<div class="alert err">Не вдалося завантажити журнал: ${esc(errMsg(e))}</div>`;
    }
  }

  /* фільтри */
  const reset = () => { state.page = 0; load(); };
  $("#jf-q").addEventListener("input", debounce((e) => { state.q = e.target.value; reset(); }));
  const dateChange = () => {
    state.from = $("#jf-from").value; state.to = $("#jf-to").value; state.chip = "custom";
    if (state.from && state.to && state.from > state.to) { toast("Дата «від» пізніша за дату «до»", "error"); return; }
    paintChips(); reset();
  };
  $("#jf-from").addEventListener("change", dateChange);
  $("#jf-to").addEventListener("change", dateChange);
  $("#jf-sort").addEventListener("change", (e) => { state.asc = e.target.value === "asc"; reset(); });
  $("#jf-chips").addEventListener("click", (e) => {
    const b = e.target.closest(".chip"); if (!b) return;
    state.chip = b.dataset.chip;
    const r = periodRange(state.chip);
    state.from = r.from || ""; state.to = r.to || "";
    $("#jf-from").value = state.from; $("#jf-to").value = state.to;
    paintChips(); reset();
  });

  /* додавання */
  $("#jx-add")?.addEventListener("click", () => openRecordForm({ onSaved: ctx.refresh }));

  /* експорт з урахуванням активних фільтрів */
  const doExport = (btnId, fn) => $(btnId).addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    setBusy(btn, true, "Формування…");
    try {
      const all = await listAllRecords(filtersOf());
      await fn(all, { from: state.from || null, to: state.to || null, q: normalizeQ(state.q) });
      toast(all.length ? "Файл сформовано" : "Файл сформовано (за фільтрами записів немає)", "success");
    } catch (e) { console.error(e); toast(errMsg(e), "error", 7000); }
    finally { setBusy(btn, false); }
  });
  doExport("#jx-xlsx", exportXlsx);
  doExport("#jx-pdf", exportPdf);

  await load();
}
const normalizeQ = (s) => String(s || "").trim().replace(/\s+/g, " ");
