// Форма створення / редагування запису про наплавку (тільки адміністратор)
import { sb, listParts, findOrCreatePart, uploadPhoto, removeFiles, signedUrls, errMsg } from "../api.js";
import { esc, todayISO, parseWeight, normalizeName, fmtNum } from "../utils.js";
import { openModal, toast, setBusy, openLightbox } from "../ui.js";

const MAX_EXTRA = 10;

export async function openRecordForm({ record = null, onSaved } = {}) {
  const isEdit = !!record;
  let parts = [];
  try { parts = await listParts(); } catch (e) { toast(errMsg(e), "error"); return; }

  // стан фотографій
  let mainFile = null;
  let extraFiles = [];
  const existing = (record?.work_record_photos || []).slice().sort((a, b) => Number(b.is_main) - Number(a.is_main));
  const existingUrls = existing.length ? await signedUrls(existing.map((p) => p.storage_path)).catch(() => []) : [];
  const removed = new Set();
  const blobUrls = [];

  const body = document.createElement("form");
  body.noValidate = true;
  body.innerHTML = `
    <div class="field" data-f="part">
      <label class="req" for="rf-part">Найменування деталі</label>
      <input id="rf-part" list="rf-parts" autocomplete="off" maxlength="120" placeholder="Оберіть зі списку або введіть нову деталь" value="${esc(record?.parts?.name || "")}">
      <datalist id="rf-parts">${parts.map((p) => `<option value="${esc(p.name)}"></option>`).join("")}</datalist>
      <div class="field-hint" id="rf-newhint" hidden>Такої деталі ще немає — вона буде додана до списку деталей.</div>
      <div class="field-error"></div>
    </div>
    <div class="grid-2">
      <div class="field" data-f="qty">
        <label class="req" for="rf-qty">Кількість деталей, шт</label>
        <input id="rf-qty" type="number" inputmode="numeric" min="1" step="1" value="${esc(record?.quantity ?? "")}">
        <div class="field-error"></div>
      </div>
      <div class="field" data-f="date">
        <label class="req" for="rf-date">Дата виконання робіт</label>
        <input id="rf-date" type="date" value="${esc(record?.work_date || todayISO())}">
        <div class="field-error"></div>
      </div>
      <div class="field" data-f="wb">
        <label class="req" for="rf-wb">Вага ОДНІЄЇ деталі ДО наплавки, кг</label>
        <input id="rf-wb" inputmode="decimal" placeholder="напр. 5,6" value="${record ? esc(String(record.weight_before).replace(".", ",")) : ""}">
        <div class="field-error"></div>
      </div>
      <div class="field" data-f="wa">
        <label class="req" for="rf-wa">Вага ОДНІЄЇ деталі ПІСЛЯ наплавки, кг</label>
        <input id="rf-wa" inputmode="decimal" placeholder="напр. 6,0" value="${record ? esc(String(record.weight_after).replace(".", ",")) : ""}">
        <div class="field-error"></div>
      </div>
    </div>
    <div class="field-hint" id="rf-gain" style="margin:-.4rem 0 1rem"></div>

    <div class="field" data-f="main">
      <label>Основна фотографія (необовʼязково)</label>
      <div id="rf-main-prev" class="photo-grid" style="margin-bottom:.5rem"></div>
      <input id="rf-main" type="file" accept="image/jpeg,image/png,image/webp">
      <div class="field-hint">JPG, PNG або WebP. Фото автоматично стискається перед завантаженням.</div>
      <div class="field-error"></div>
    </div>
    <div class="field" data-f="extra">
      <label for="rf-extra">Додаткові фотографії (необовʼязково, до ${MAX_EXTRA})</label>
      <div id="rf-extra-prev" class="photo-grid" style="margin-bottom:.5rem"></div>
      <input id="rf-extra" type="file" accept="image/jpeg,image/png,image/webp" multiple>
      <div class="field-error"></div>
    </div>
    <div class="field" data-f="note">
      <label for="rf-note">Примітка (необовʼязково)</label>
      <textarea id="rf-note" maxlength="2000">${esc(record?.note || "")}</textarea>
    </div>`;

  const foot = document.createElement("div");
  foot.style.display = "contents";
  foot.innerHTML = `<button type="button" class="btn" data-cancel>Скасувати</button>
                    <button type="button" class="btn btn-primary" data-save>${isEdit ? "Зберегти зміни" : "Зберегти запис"}</button>`;

  const m = openModal({ title: isEdit ? "Редагування запису" : "Новий запис про наплавку", body, foot, wide: true, onClose: () => blobUrls.forEach(URL.revokeObjectURL) });
  const $f = (id) => body.querySelector(id);
  foot.querySelector("[data-cancel]").onclick = () => m.close();

  /* ---- підказки ---- */
  const knownNames = new Set(parts.map((p) => normalizeName(p.name).toLowerCase()));
  const updateHints = () => {
    const n = normalizeName($f("#rf-part").value);
    $f("#rf-newhint").hidden = !n || knownNames.has(n.toLowerCase());
    const wb = parseWeight($f("#rf-wb").value), wa = parseWeight($f("#rf-wa").value);
    const qn = Number($f("#rf-qty").value);
    const g = $f("#rf-gain");
    const r3 = (x) => Math.round(x * 1000) / 1000;
    if (!isNaN(wb) && !isNaN(wa) && wa >= wb) {
      let h = `Приріст однієї деталі: <b class="green">${fmtNum(r3(wa - wb))} кг</b>`;
      if (Number.isInteger(qn) && qn > 0) {
        h += `<br>Усього (${qn} шт): до <b>${fmtNum(r3(wb * qn))}</b> кг · після <b>${fmtNum(r3(wa * qn))}</b> кг · приріст <b class="green">${fmtNum(r3((wa - wb) * qn))} кг</b>`;
      }
      g.innerHTML = h;
    } else g.textContent = "";
  };
  ["#rf-part", "#rf-qty", "#rf-wb", "#rf-wa"].forEach((s) => $f(s).addEventListener("input", updateHints));
  updateHints();

  /* ---- фотографії ---- */
  const mainPrev = $f("#rf-main-prev"), extraPrev = $f("#rf-extra-prev");
  const photoEl = (url, { tag, onRemove, removedState, label }) => {
    const d = document.createElement("div");
    d.className = "ph" + (removedState ? " removed" : "");
    d.innerHTML = `<img alt="${esc(label || "Фото")}" src="${esc(url)}">${tag ? `<span class="tag">${esc(tag)}</span>` : ""}${onRemove ? `<button type="button" class="rm" title="${removedState ? "Повернути" : "Видалити"}">${removedState ? "↺" : "×"}</button>` : ""}`;
    d.querySelector("img").addEventListener("click", () => openLightbox([url]));
    d.querySelector(".rm")?.addEventListener("click", (e) => { e.stopPropagation(); onRemove(); });
    return d;
  };
  const renderPhotos = () => {
    mainPrev.replaceChildren();
    extraPrev.replaceChildren();
    if (mainFile) {
      const u = URL.createObjectURL(mainFile); blobUrls.push(u);
      mainPrev.appendChild(photoEl(u, { tag: "Основне", onRemove: () => { mainFile = null; $f("#rf-main").value = ""; renderPhotos(); } }));
    }
    existing.forEach((p, i) => {
      if (!existingUrls[i]) return;
      if (p.is_main && mainFile) return; // буде замінено
      const host = p.is_main ? mainPrev : extraPrev;
      host.appendChild(photoEl(existingUrls[i], {
        tag: p.is_main ? "Основне" : null, removedState: removed.has(p.id),
        onRemove: () => { removed.has(p.id) ? removed.delete(p.id) : removed.add(p.id); renderPhotos(); },
      }));
    });
    extraFiles.forEach((f, i) => {
      const u = URL.createObjectURL(f); blobUrls.push(u);
      extraPrev.appendChild(photoEl(u, { onRemove: () => { extraFiles.splice(i, 1); renderPhotos(); } }));
    });
  };
  renderPhotos();

  $f("#rf-main").addEventListener("change", (e) => {
    const f = e.target.files?.[0];
    if (f) { mainFile = f; renderPhotos(); }
  });
  $f("#rf-extra").addEventListener("change", (e) => {
    const keptExisting = existing.filter((p) => !p.is_main && !removed.has(p.id)).length;
    for (const f of e.target.files) {
      if (keptExisting + extraFiles.length >= MAX_EXTRA) { toast(`Максимум ${MAX_EXTRA} додаткових фотографій`, "error"); break; }
      extraFiles.push(f);
    }
    e.target.value = "";
    renderPhotos();
  });

  /* ---- валідація ---- */
  const setErr = (key, msg) => {
    const f = body.querySelector(`[data-f="${key}"]`);
    f.classList.toggle("invalid", !!msg);
    const e = f.querySelector(".field-error"); if (e) e.textContent = msg || "";
  };
  function validate() {
    ["part", "qty", "date", "wb", "wa", "main", "extra"].forEach((k) => setErr(k, ""));
    let ok = true;
    const bad = (k, msg) => { setErr(k, msg); ok = false; };

    const name = normalizeName($f("#rf-part").value);
    if (!name) bad("part", "Вкажіть найменування деталі");
    else if (name.length > 120) bad("part", "Назва задовга (максимум 120 символів)");

    const qRaw = $f("#rf-qty").value.trim();
    const qty = Number(qRaw);
    if (!qRaw) bad("qty", "Вкажіть кількість");
    else if (!Number.isInteger(qty) || qty < 1) bad("qty", "Кількість — лише додатне ціле число");
    else if (qty > 2147483647) bad("qty", "Занадто велике число");

    const date = $f("#rf-date").value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) bad("date", "Вкажіть дату виконання робіт");

    const wb = parseWeight($f("#rf-wb").value), wa = parseWeight($f("#rf-wa").value);
    if (isNaN(wb)) bad("wb", "Введіть число (до 3 знаків після коми)");
    if (isNaN(wa)) bad("wa", "Введіть число (до 3 знаків після коми)");
    if (!isNaN(wb) && !isNaN(wa) && wa < wb) bad("wa", "Вага після наплавки не може бути меншою за вагу до наплавки");

    return ok ? { name, qty, date, wb, wa, note: $f("#rf-note").value.trim() || null } : null;
  }

  /* ---- збереження ---- */
  const saveBtn = foot.querySelector("[data-save]");
  saveBtn.onclick = async () => {
    const v = validate();
    if (!v) { body.querySelector(".invalid")?.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
    setBusy(saveBtn, true, "Збереження…");
    const uploaded = [];
    try {
      const partId = await findOrCreatePart(v.name);
      const fields = { part_id: partId, quantity: v.qty, work_date: v.date, weight_before: v.wb, weight_after: v.wa, note: v.note };

      if (!isEdit) {
        const { data: rec, error } = await sb.from("work_records").insert(fields).select("id").single();
        if (error) throw error;
        try {
          const rows = [];
          if (mainFile) {
            const mainPath = await uploadPhoto(rec.id, mainFile); uploaded.push(mainPath);
            rows.push({ record_id: rec.id, storage_path: mainPath, is_main: true });
          }
          for (const f of extraFiles) { const p = await uploadPhoto(rec.id, f); uploaded.push(p); rows.push({ record_id: rec.id, storage_path: p, is_main: false }); }
          if (rows.length) {
            const { error: pe } = await sb.from("work_record_photos").insert(rows);
            if (pe) throw pe;
          }
        } catch (e) {
          // відкат: не залишаємо напівстворений запис
          await sb.from("work_records").delete().eq("id", rec.id);
          await removeFiles(uploaded);
          throw e;
        }
      } else {
        const { error } = await sb.from("work_records").update(fields).eq("id", record.id);
        if (error) throw error;

        const toDelete = existing.filter((p) => removed.has(p.id) || (mainFile && p.is_main));
        const newRows = [];
        if (mainFile) { const p = await uploadPhoto(record.id, mainFile); uploaded.push(p); newRows.push({ record_id: record.id, storage_path: p, is_main: true }); }
        for (const f of extraFiles) { const p = await uploadPhoto(record.id, f); uploaded.push(p); newRows.push({ record_id: record.id, storage_path: p, is_main: false }); }

        if (toDelete.length) {
          const { error: de } = await sb.from("work_record_photos").delete().in("id", toDelete.map((p) => p.id));
          if (de) { await removeFiles(uploaded); throw de; }
        }
        if (newRows.length) {
          const { error: ie } = await sb.from("work_record_photos").insert(newRows);
          if (ie) { await removeFiles(uploaded); throw ie; }
        }
        await removeFiles(toDelete.map((p) => p.storage_path));
      }

      toast(isEdit ? "Запис оновлено" : "Запис збережено", "success");
      m.close();
      await onSaved?.();
    } catch (e) {
      console.error(e);
      toast(errMsg(e), "error", 7000);
      setBusy(saveBtn, false);
    }
  };

  $f("#rf-part").focus();
}
