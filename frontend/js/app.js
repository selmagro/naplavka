// Voron Technology — точка входу: авторизація, маршрутизація, оболонка
import { configured, sb, signIn, loadProfile, errMsg } from "./api.js";
import { esc, initials, roleLabel } from "./utils.js";
import { destroyCharts } from "./charts.js";
import { toast, setBusy, loaderHTML } from "./ui.js";
import * as dashboard from "./pages/dashboard.js";
import * as journal from "./pages/journal.js";
import * as stats from "./pages/stats.js";
import * as parts from "./pages/parts.js";
import * as users from "./pages/users.js";
import * as backup from "./pages/backup.js";

const routes = {
  dashboard: { title: "Головна", page: dashboard },
  journal: { title: "Журнал робіт", page: journal },
  stats: { title: "Статистика", page: stats },
  parts: { title: "Деталі", page: parts },
  users: { title: "Користувачі", page: users, admin: true },
  backup: { title: "Резервне копіювання", page: backup, admin: true },
};

const $ = (s) => document.querySelector(s);
const show = (id) => {
  for (const v of ["boot", "setup-view", "login-view", "app"]) $("#" + v).hidden = v !== id;
};

let profile = null;
let lastRoute = null;

/* ---------- Логотип: якщо файл відсутній — текстовий знак ---------- */
function setupLogos() {
  document.querySelectorAll("img.logo-img").forEach((img) => {
    const fallback = () => {
      const s = document.createElement("span");
      s.className = "wordmark"; s.innerHTML = "Voron <b>Technology</b>";
      img.replaceWith(s);
    };
    if (img.complete && img.naturalWidth === 0) fallback();
    else img.addEventListener("error", fallback, { once: true });
  });
}

/* ---------- Вхід / вихід ---------- */
function showLogin(message) {
  profile = null; lastRoute = null;
  destroyCharts();
  $("#view").replaceChildren();
  document.body.classList.remove("nav-open", "lock");
  document.querySelectorAll(".modal-overlay, .lightbox").forEach((e) => e.remove());
  show("login-view");
  const err = $("#login-error");
  err.hidden = !message; err.textContent = message || "";
  $("#login-pass").value = "";
  $("#login-name").focus();
}

async function enterApp() {
  let p;
  try { p = await loadProfile(); }
  catch (e) { await sb.auth.signOut(); showLogin(errMsg(e)); return; }
  if (!p) { await sb.auth.signOut(); showLogin("Обліковий запис не знайдено. Зверніться до адміністратора."); return; }
  if (!p.is_active) { await sb.auth.signOut(); showLogin("Обліковий запис заблоковано адміністратором."); return; }
  profile = p;
  paintUser();
  show("app");
  if (!location.hash || location.hash === "#") location.hash = "#/dashboard";
  await navigate();
}

function paintUser() {
  const isAdmin = profile.role === "admin";
  $("#u-name").textContent = profile.full_name || profile.login;
  $("#u-avatar").textContent = initials(profile.full_name || profile.login);
  const badge = $("#u-role");
  badge.textContent = roleLabel(profile.role);
  badge.className = "badge " + (isAdmin ? "badge-admin" : "badge-worker");
  document.querySelectorAll(".admin-only").forEach((el) => (el.hidden = !isAdmin));
}

/* ---------- Маршрутизація ---------- */
let navSeq = 0;
async function navigate() {
  if (!profile) return;
  const seq = ++navSeq;
  const name = (location.hash.replace(/^#\/?/, "").split("?")[0]) || "dashboard";
  const route = routes[name];
  if (!route) { location.hash = "#/dashboard"; return; }

  // Кожна навігація повторно перевіряє профіль: блокування/зміна ролі діють негайно
  let fresh;
  try { fresh = await loadProfile(); }
  catch (e) { toast(errMsg(e), "error"); return; }
  if (seq !== navSeq) return;
  if (!fresh || !fresh.is_active) { await sb.auth.signOut(); showLogin("Доступ закрито. Зверніться до адміністратора."); return; }
  profile = fresh; paintUser();

  if (route.admin && profile.role !== "admin") {
    toast("Ця сторінка доступна лише адміністратору", "error");
    location.hash = "#/dashboard"; return;
  }

  document.querySelectorAll(".nav a[data-route]").forEach((a) => a.classList.toggle("active", a.dataset.route === name));
  $("#topbar-title").textContent = route.title;
  document.title = `${route.title} — Voron Technology`;
  document.body.classList.remove("nav-open");

  destroyCharts();
  const container = document.createElement("div");
  container.innerHTML = loaderHTML();
  $("#view").replaceChildren(container);
  if (lastRoute !== name) window.scrollTo({ top: 0 });
  lastRoute = name;

  const ctx = { profile, isAdmin: profile.role === "admin", refresh: () => navigate() };
  try { await route.page.render(container, ctx); }
  catch (e) {
    console.error(e);
    container.innerHTML = `<div class="alert err">Помилка відображення сторінки: ${esc(errMsg(e))}</div>`;
  }
}

/* ---------- Запуск ---------- */
async function boot() {
  setupLogos();
  if (!configured) { show("setup-view"); return; }

  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const login = $("#login-name").value.trim();
    const pass = $("#login-pass").value;
    const err = $("#login-error");
    err.hidden = true;
    if (!login || !pass) { err.textContent = "Введіть логін і пароль"; err.hidden = false; return; }
    const btn = $("#login-btn");
    setBusy(btn, true, "Вхід…");
    try { await signIn(login, pass); await enterApp(); }
    catch (ex) { err.textContent = errMsg(ex); err.hidden = false; }
    finally { setBusy(btn, false); }
  });

  $("#logout-btn").addEventListener("click", async () => {
    await sb.auth.signOut();
    showLogin();
  });
  $("#burger").addEventListener("click", () => document.body.classList.toggle("nav-open"));
  $("#backdrop").addEventListener("click", () => document.body.classList.remove("nav-open"));
  window.addEventListener("hashchange", navigate);

  // завершення сесії з іншого місця / недійсний токен
  sb.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT" && profile) showLogin("Сесію завершено. Увійдіть знову.");
  });

  // оновлення даних при поверненні на вкладку (якщо немає відкритих вікон)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && profile && !document.querySelector(".modal-overlay, .lightbox")) navigate();
  });

  const { data: { session } } = await sb.auth.getSession();
  if (session) await enterApp(); else showLogin();
}

boot().catch((e) => {
  console.error(e);
  show("login-view");
  const err = $("#login-error");
  err.textContent = "Не вдалося запустити застосунок: " + errMsg(e); err.hidden = false;
});
