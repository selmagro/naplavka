// UI-компоненти: сповіщення, модальні вікна, підтвердження, перегляд фото
import { esc } from "./utils.js";

export function toast(message, type = "info", ms = 4500) {
  const root = document.getElementById("toasts");
  const t = document.createElement("div");
  t.className = `toast ${type}`;
  t.setAttribute("role", type === "error" ? "alert" : "status");
  t.textContent = message;
  root.appendChild(t);
  setTimeout(() => { t.style.opacity = "0"; t.style.transition = "opacity .3s"; setTimeout(() => t.remove(), 300); }, ms);
}

export function setBusy(btn, busy, label) {
  if (!btn) return;
  if (busy) {
    btn.dataset.label = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span>${label ? " " + esc(label) : ""}`;
  } else {
    btn.disabled = false;
    if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
  }
}

let modalCount = 0;
export function openModal({ title, body = "", foot = "", wide = false, onClose } = {}) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal ${wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head"><h2>${esc(title)}</h2>
        <button type="button" class="btn btn-sm btn-icon" data-close aria-label="Закрити">✕</button></div>
      <div class="modal-body"></div>
      ${foot !== null ? `<div class="modal-foot"></div>` : ""}
    </div>`;
  const bodyEl = overlay.querySelector(".modal-body");
  const footEl = overlay.querySelector(".modal-foot");
  if (typeof body === "string") bodyEl.innerHTML = body; else bodyEl.appendChild(body);
  if (footEl) { if (typeof foot === "string") footEl.innerHTML = foot; else footEl.appendChild(foot); }

  document.body.appendChild(overlay);
  document.body.classList.add("lock");
  modalCount++;

  const onKey = (e) => { if (e.key === "Escape" && overlay === lastOverlay()) close(); };
  function close() {
    if (!overlay.isConnected) return;
    overlay.remove();
    document.removeEventListener("keydown", onKey);
    modalCount--;
    if (modalCount <= 0) { modalCount = 0; document.body.classList.remove("lock"); }
    onClose?.();
  }
  overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) close(); });
  overlay.querySelector("[data-close]").addEventListener("click", close);
  document.addEventListener("keydown", onKey);
  return { el: overlay, body: bodyEl, foot: footEl, close };
}
function lastOverlay() {
  const all = document.querySelectorAll(".modal-overlay");
  return all[all.length - 1];
}

export function confirmDialog({ title = "Підтвердження", text = "", okText = "Так", cancelText = "Скасувати", danger = false }) {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal({
      title,
      body: `<p style="margin:0;white-space:pre-wrap">${esc(text)}</p>`,
      foot: `<button class="btn" data-no>${esc(cancelText)}</button>
             <button class="btn ${danger ? "btn-danger" : "btn-primary"}" data-yes>${esc(okText)}</button>`,
      onClose: () => { if (!done) { done = true; resolve(false); } },
    });
    m.el.querySelector("[data-no]").onclick = () => { done = true; m.close(); resolve(false); };
    m.el.querySelector("[data-yes]").onclick = () => { done = true; m.close(); resolve(true); };
    m.el.querySelector(danger ? "[data-no]" : "[data-yes]").focus();
  });
}

export function openLightbox(urls, start = 0) {
  const list = urls.filter(Boolean);
  if (!list.length) return;
  let i = Math.min(Math.max(start, 0), list.length - 1);
  const el = document.createElement("div");
  el.className = "lightbox";
  el.innerHTML = `
    <button class="lb-btn lb-close" aria-label="Закрити">✕</button>
    ${list.length > 1 ? `<button class="lb-btn lb-prev" aria-label="Попередня">‹</button>
    <button class="lb-btn lb-next" aria-label="Наступна">›</button>` : ""}
    <img alt="Фотографія деталі"><div class="lb-count"></div>`;
  const img = el.querySelector("img");
  const cnt = el.querySelector(".lb-count");
  const show = () => { img.src = list[i]; cnt.textContent = list.length > 1 ? `${i + 1} / ${list.length}` : ""; };
  const prev = () => { i = (i - 1 + list.length) % list.length; show(); };
  const next = () => { i = (i + 1) % list.length; show(); };
  const onKey = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); close(); }
    else if (e.key === "ArrowLeft" && list.length > 1) prev();
    else if (e.key === "ArrowRight" && list.length > 1) next();
  };
  function close() { el.remove(); document.removeEventListener("keydown", onKey, true); }
  el.addEventListener("click", (e) => { if (e.target === el || e.target.classList.contains("lb-close")) close(); });
  el.querySelector(".lb-prev")?.addEventListener("click", prev);
  el.querySelector(".lb-next")?.addEventListener("click", next);
  document.addEventListener("keydown", onKey, true);
  document.body.appendChild(el);
  show();
}

export const loaderHTML = (text = "Завантаження…") =>
  `<div class="loader"><div class="ring"></div><div>${esc(text)}</div></div>`;
