// Деталі (довідник найменувань)
import { listParts, findOrCreatePart, renamePart, deletePart, errMsg } from "../api.js";
import { esc, fmtDate, fmtInt, normalizeName } from "../utils.js";
import { openModal, toast, confirmDialog, setBusy, loaderHTML } from "../ui.js";

let search = "";

export async function render(root, ctx) {
  const { isAdmin } = ctx;
  root.innerHTML = `
    <div class="page-head">
      <div><h1>Деталі</h1><div class="muted">Довідник найменувань деталей</div></div>
      <div class="actions">${isAdmin ? `<button class="btn btn-primary" id="p-add">＋ Додати деталь</button>` : ""}</div>
    </div>
    <div class="card" style="margin-bottom:1rem"><div class="filters" style="margin:0">
      <div class="f grow"><label for="p-q">Пошук</label><input id="p-q" type="search" placeholder="Назва деталі…" value="${esc(search)}"></div></div></div>
    <div id="p-list">${loaderHTML()}</div>`;

  let parts = [];
  const list = root.querySelector("#p-list");

  function paint() {
    const q = normalizeName(search).toLowerCase();
    const rows = parts.filter((p) => !q || p.name.toLowerCase().includes(q));
    if (!rows.length) { list.innerHTML = `<div class="card empty">${parts.length ? "Нічого не знайдено" : "Деталей ще немає" + (isAdmin ? ". Додайте першу." : ".")}</div>`; return; }
    list.innerHTML = `<div class="table-wrap"><table class="rtable">
      <thead><tr><th>Найменування</th><th class="num">Записів у журналі</th><th>Додано</th>${isAdmin ? "<th></th>" : ""}</tr></thead>
      <tbody>${rows.map((p) => {
        const cnt = p.work_records?.[0]?.count ?? 0;
        return `<tr><td data-label="Найменування"><b>${esc(p.name)}</b></td>
          <td class="num" data-label="Записів">${fmtInt(cnt)}</td>
          <td data-label="Додано">${fmtDate(p.created_at?.slice(0, 10))}</td>
          ${isAdmin ? `<td class="nolabel"><div class="acts">
            <button class="btn btn-sm" data-ren="${esc(p.id)}">Перейменувати</button>
            <button class="btn btn-sm btn-danger" data-del="${esc(p.id)}">Видалити</button></div></td>` : ""}</tr>`;
      }).join("")}</tbody></table></div>
      <div class="pager"><span>Усього деталей: ${fmtInt(parts.length)}</span></div>`;
    list.querySelectorAll("[data-ren]").forEach((b) => b.onclick = () => rename(parts.find((p) => p.id === b.dataset.ren)));
    list.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => remove(parts.find((p) => p.id === b.dataset.del)));
  }

  async function load() {
    try { parts = await listParts(); paint(); }
    catch (e) { list.innerHTML = `<div class="alert err">Не вдалося завантажити: ${esc(errMsg(e))}</div>`; }
  }

  function nameDialog({ title, value = "", okText, onOk }) {
    const body = document.createElement("form");
    body.noValidate = true;
    body.innerHTML = `<div class="field"><label class="req" for="pn">Найменування деталі</label>
      <input id="pn" maxlength="120" value="${esc(value)}" autocomplete="off"><div class="field-error"></div></div>`;
    const foot = document.createElement("div"); foot.style.display = "contents";
    foot.innerHTML = `<button type="button" class="btn" data-c>Скасувати</button><button type="submit" class="btn btn-primary" data-ok>${esc(okText)}</button>`;
    const m = openModal({ title, body, foot });
    foot.querySelector("[data-c]").onclick = () => m.close();
    const ok = foot.querySelector("[data-ok]");
    const submit = async (e) => {
      e?.preventDefault();
      const v = normalizeName(body.querySelector("#pn").value);
      const err = body.querySelector(".field-error");
      if (!v) { err.textContent = "Вкажіть найменування"; return; }
      setBusy(ok, true, "Збереження…");
      try { await onOk(v); m.close(); await load(); }
      catch (e2) { err.textContent = errMsg(e2); setBusy(ok, false); }
    };
    body.addEventListener("submit", submit);
    ok.onclick = submit;
    body.querySelector("#pn").focus();
  }

  const rename = (p) => nameDialog({
    title: "Перейменування деталі", value: p.name, okText: "Зберегти",
    onOk: async (v) => { await renamePart(p.id, v); toast("Найменування оновлено", "success"); },
  });
  async function remove(p) {
    const cnt = p.work_records?.[0]?.count ?? 0;
    if (cnt > 0) { toast(`Неможливо видалити «${p.name}»: є записи в журналі (${cnt}). Спершу видаліть або змініть ці записи.`, "error", 8000); return; }
    const ok = await confirmDialog({ title: "Видалити деталь?", text: `Найменування «${p.name}» буде видалено зі списку.`, danger: true, okText: "Видалити" });
    if (!ok) return;
    try { await deletePart(p.id); toast("Деталь видалено", "success"); await load(); }
    catch (e) { toast(errMsg(e), "error", 7000); }
  }

  root.querySelector("#p-add")?.addEventListener("click", () => nameDialog({
    title: "Нова деталь", okText: "Додати",
    onOk: async (v) => {
      const exists = parts.some((p) => normalizeName(p.name).toLowerCase() === v.toLowerCase());
      if (exists) throw new Error("Деталь із такою назвою вже існує");
      await findOrCreatePart(v); toast("Деталь додано", "success");
    },
  }));
  root.querySelector("#p-q").addEventListener("input", (e) => { search = e.target.value; paint(); });

  await load();
}
