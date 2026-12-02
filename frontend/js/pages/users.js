// Керування користувачами (тільки адміністратор; усі дії виконує Edge Function)
import { listUsers, callAdmin, errMsg } from "../api.js";
import { esc, fmtDate, roleLabel } from "../utils.js";
import { openModal, toast, confirmDialog, setBusy, loaderHTML } from "../ui.js";

const LOGIN_RE = /^[a-z0-9._-]{3,32}$/;

export async function render(root, ctx) {
  const me = ctx.profile;
  root.innerHTML = `
    <div class="page-head">
      <div><h1>Користувачі</h1><div class="muted">Облікові записи створює лише адміністратор</div></div>
      <div class="actions"><button class="btn btn-primary" id="u-add">＋ Додати користувача</button></div>
    </div>
    <div id="u-list">${loaderHTML()}</div>`;
  const list = root.querySelector("#u-list");
  let users = [];

  function paint() {
    list.innerHTML = `<div class="table-wrap"><table class="rtable">
      <thead><tr><th>Логін</th><th>Імʼя</th><th>Роль</th><th>Статус</th><th>Створено</th><th></th></tr></thead>
      <tbody>${users.map((u) => `<tr>
        <td data-label="Логін"><b>${esc(u.login)}</b>${u.id === me.id ? ' <span class="muted small">(ви)</span>' : ""}</td>
        <td data-label="Імʼя">${esc(u.full_name || "—")}</td>
        <td data-label="Роль"><span class="badge ${u.role === "admin" ? "badge-admin" : "badge-worker"}">${roleLabel(u.role)}</span></td>
        <td data-label="Статус">${u.is_active ? '<span class="badge badge-worker">Активний</span>' : '<span class="badge badge-off">Заблокований</span>'}</td>
        <td data-label="Створено">${fmtDate(u.created_at?.slice(0, 10))}</td>
        <td class="nolabel"><div class="acts">
          <button class="btn btn-sm" data-pw="${u.id}">Змінити пароль</button>
          ${u.id !== me.id ? `<button class="btn btn-sm" data-act="${u.id}">${u.is_active ? "Заблокувати" : "Розблокувати"}</button>
          <button class="btn btn-sm btn-danger" data-del="${u.id}">Видалити</button>` : ""}
        </div></td></tr>`).join("")}</tbody></table></div>`;
    const find = (id) => users.find((u) => u.id === id);
    list.querySelectorAll("[data-pw]").forEach((b) => b.onclick = () => passwordDialog(find(b.dataset.pw)));
    list.querySelectorAll("[data-act]").forEach((b) => b.onclick = () => toggleActive(find(b.dataset.act)));
    list.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => remove(find(b.dataset.del)));
  }
  async function load() {
    try { users = await listUsers(); paint(); }
    catch (e) { list.innerHTML = `<div class="alert err">Не вдалося завантажити: ${esc(errMsg(e))}</div>`; }
  }

  function formDialog({ title, bodyHTML, okText, onSubmit, validate }) {
    const body = document.createElement("form");
    body.noValidate = true; body.innerHTML = bodyHTML + `<div class="form-error" hidden></div>`;
    const foot = document.createElement("div"); foot.style.display = "contents";
    foot.innerHTML = `<button type="button" class="btn" data-c>Скасувати</button><button type="submit" class="btn btn-primary" data-ok>${esc(okText)}</button>`;
    const m = openModal({ title, body, foot });
    foot.querySelector("[data-c]").onclick = () => m.close();
    const ok = foot.querySelector("[data-ok]"), errBox = body.querySelector(".form-error");
    const submit = async (e) => {
      e?.preventDefault(); errBox.hidden = true;
      const msg = validate(body);
      if (msg) { errBox.textContent = msg; errBox.hidden = false; return; }
      setBusy(ok, true, "Збереження…");
      try { await onSubmit(body); m.close(); await load(); }
      catch (e2) { errBox.textContent = errMsg(e2); errBox.hidden = false; setBusy(ok, false); }
    };
    body.addEventListener("submit", submit); ok.onclick = submit;
    body.querySelector("input")?.focus();
  }

  root.querySelector("#u-add").onclick = () => formDialog({
    title: "Новий користувач", okText: "Створити",
    bodyHTML: `
      <div class="field"><label class="req" for="nu-login">Логін</label>
        <input id="nu-login" autocomplete="off" autocapitalize="none" maxlength="32" placeholder="напр. ivanenko">
        <div class="field-hint">3–32 символи: латиниця, цифри, крапка, дефіс, підкреслення</div></div>
      <div class="field"><label for="nu-name">Імʼя (необовʼязково)</label><input id="nu-name" maxlength="120" autocomplete="off"></div>
      <div class="field"><label class="req" for="nu-pass">Початковий пароль</label>
        <input id="nu-pass" type="password" autocomplete="new-password" placeholder="мінімум 8 символів"></div>
      <div class="field"><label for="nu-role">Роль</label>
        <select id="nu-role"><option value="worker">Працівник (лише перегляд)</option><option value="admin">Адміністратор (повний доступ)</option></select></div>`,
    validate: (b) => {
      const l = b.querySelector("#nu-login").value.trim().toLowerCase();
      if (!LOGIN_RE.test(l)) return "Логін: 3–32 символи, лише латиниця, цифри, крапка, дефіс, підкреслення";
      if (b.querySelector("#nu-pass").value.length < 8) return "Пароль має містити щонайменше 8 символів";
      return "";
    },
    onSubmit: async (b) => {
      await callAdmin("create", {
        login: b.querySelector("#nu-login").value.trim().toLowerCase(),
        password: b.querySelector("#nu-pass").value,
        full_name: b.querySelector("#nu-name").value.trim(),
        role: b.querySelector("#nu-role").value,
      });
      toast("Користувача створено", "success");
    },
  });

  const passwordDialog = (u) => formDialog({
    title: `Зміна пароля: ${u.login}`, okText: "Змінити пароль",
    bodyHTML: `<div class="field"><label class="req" for="cp-pass">Новий пароль</label>
      <input id="cp-pass" type="password" autocomplete="new-password" placeholder="мінімум 8 символів"></div>
      <div class="field"><label class="req" for="cp-pass2">Повторіть пароль</label>
      <input id="cp-pass2" type="password" autocomplete="new-password"></div>`,
    validate: (b) => {
      const p = b.querySelector("#cp-pass").value;
      if (p.length < 8) return "Пароль має містити щонайменше 8 символів";
      if (p !== b.querySelector("#cp-pass2").value) return "Паролі не збігаються";
      return "";
    },
    onSubmit: async (b) => { await callAdmin("set_password", { user_id: u.id, password: b.querySelector("#cp-pass").value }); toast("Пароль змінено", "success"); },
  });

  async function toggleActive(u) {
    const block = u.is_active;
    const ok = await confirmDialog({
      title: block ? "Заблокувати користувача?" : "Розблокувати користувача?", danger: block,
      okText: block ? "Заблокувати" : "Розблокувати",
      text: block ? `Користувач «${u.login}» втратить доступ до системи.` : `Користувач «${u.login}» знову зможе входити.`,
    });
    if (!ok) return;
    try { await callAdmin("set_active", { user_id: u.id, active: !block }); toast(block ? "Користувача заблоковано" : "Користувача розблоковано", "success"); await load(); }
    catch (e) { toast(errMsg(e), "error", 7000); }
  }
  async function remove(u) {
    const ok = await confirmDialog({ title: "Видалити користувача?", danger: true, okText: "Видалити", text: `Обліковий запис «${u.login}» буде видалено назавжди. Записи в журналі збережуться.` });
    if (!ok) return;
    try { await callAdmin("delete", { user_id: u.id }); toast("Користувача видалено", "success"); await load(); }
    catch (e) { toast(errMsg(e), "error", 7000); }
  }

  await load();
}
