// Допоміжні функції: екранування, формати, дати, періоди

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// Екранування HTML — ВСІ користувацькі дані (назви, примітки) виводяться лише через нього
export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

const nf = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 3 });
const nfInt = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });
export const fmtNum = (n) => nf.format(Number(n) || 0);
export const fmtInt = (n) => nfInt.format(Number(n) || 0);
export const fmtKg = (n) => `${fmtNum(n)} кг`;

export function fmtDate(iso) {
  if (!iso) return "";
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
}

const z = (n) => String(n).padStart(2, "0");
export function toISO(d) {
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
export function todayISO() { return toISO(new Date()); }

// Додає днів до ISO-дати (без проблем з часовими поясами)
export function addDays(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d + n, 12);
  return toISO(dt);
}

// Список усіх днів від from до to включно
export function eachDay(fromISO, toISO_) {
  const out = [];
  let cur = fromISO;
  let guard = 0;
  while (cur <= toISO_ && guard++ < 3700) { out.push(cur); cur = addDays(cur, 1); }
  return out;
}

export function daysBetween(fromISO, toISO_) {
  return eachDay(fromISO, toISO_).length;
}

// Межі періодів. Тиждень: понеділок–неділя.
export function periodRange(kind) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  if (kind === "today") return { from: toISO(today), to: toISO(today) };
  if (kind === "week") {
    const shift = (today.getDay() + 6) % 7;
    const mon = new Date(today); mon.setDate(today.getDate() - shift);
    const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
    return { from: toISO(mon), to: toISO(sun) };
  }
  if (kind === "month") {
    const first = new Date(today.getFullYear(), today.getMonth(), 1, 12);
    const last = new Date(today.getFullYear(), today.getMonth() + 1, 0, 12);
    return { from: toISO(first), to: toISO(last) };
  }
  return { from: null, to: null };
}

export function periodLabel(from, to) {
  if (!from && !to) return "Увесь час";
  if (from && to) return from === to ? fmtDate(from) : `${fmtDate(from)} — ${fmtDate(to)}`;
  if (from) return `з ${fmtDate(from)}`;
  return `до ${fmtDate(to)}`;
}

// Розбір ваги: допускає кому, до 3 знаків після крапки
export function parseWeight(str) {
  const s = String(str ?? "").trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(s)) return NaN;
  return Number(s);
}

export function normalizeName(s) {
  return String(s ?? "").trim().replace(/\s+/g, " ");
}

export function initials(name) {
  const t = String(name || "?").trim();
  return t.slice(0, 1).toUpperCase();
}

export function debounce(fn, ms = 350) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// Завантаження файлу в браузері
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function fileStamp() {
  const d = new Date();
  return `${toISO(d)}_${z(d.getHours())}-${z(d.getMinutes())}`;
}

export const roleLabel = (r) => (r === "admin" ? "Адміністратор" : "Працівник");
