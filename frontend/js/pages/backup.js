// Резервне копіювання (тільки адміністратор). Копія завантажується за дією адміністратора.
import { sb, fetchAll, listUsers, signedUrls, errMsg } from "../api.js";
import { PHOTO_BUCKET } from "../config.js";
import { esc, downloadBlob, fileStamp } from "../utils.js";
import { toast, setBusy } from "../ui.js";

export async function render(root) {
  root.innerHTML = `
    <div class="page-head"><div><h1>Резервне копіювання</h1>
      <div class="muted">Завантажте копію даних на свій комп'ютер</div></div></div>
    <div class="card" style="max-width:760px">
      <h2>Що входить у копію</h2>
      <ul style="margin:.25rem 0 1rem 1.2rem;padding:0;line-height:1.8">
        <li>усі записи про наплавку;</li>
        <li>довідник найменувань деталей;</li>
        <li>список користувачів (логіни, ролі, статуси) — <b>без паролів</b>;</li>
        <li>перелік фотографій зі шляхами у сховищі; за бажанням — самі файли фотографій.</li>
      </ul>
      <label class="check" style="margin-bottom:.4rem"><input type="checkbox" id="b-photos"> Додати у копію файли фотографій (ZIP-архів)</label>
      <div class="field-hint" style="margin-bottom:1rem">Без цього параметра зберігається один файл JSON. З фотографіями архів може бути великим
        і завантаження витрачає трафік безкоштовного плану Supabase — робіть це розсудливо.</div>
      <button class="btn btn-green" id="b-run">⬇ Завантажити резервну копію</button>
      <div id="b-progress" hidden><div class="progress"><i id="b-bar"></i></div><div class="muted small" id="b-text"></div></div>
      <div class="alert warn" style="margin-top:1.25rem;margin-bottom:0">
        Копія створюється лише тоді, коли ви натискаєте кнопку, і зберігається у вашу папку завантажень.
        Автоматичного збереження на комп'ютер при закритому браузері немає. Рекомендація: робіть копію регулярно (наприклад, раз на тиждень) і зберігайте в надійному місці.
      </div>
    </div>`;

  const $ = (s) => root.querySelector(s);
  const prog = (p, t) => { $("#b-progress").hidden = false; $("#b-bar").style.width = `${p}%`; $("#b-text").textContent = t; };

  $("#b-run").onclick = async (ev) => {
    const btn = ev.currentTarget;
    const withPhotos = $("#b-photos").checked;
    setBusy(btn, true, "Створення копії…");
    try {
      prog(5, "Читання деталей…");
      const parts = await fetchAll(() => sb.from("parts").select("*").order("created_at").order("id"));
      prog(20, "Читання записів…");
      const records = await fetchAll(() => sb.from("work_records").select("*").order("created_at").order("id"));
      prog(40, "Читання списку фотографій…");
      const photos = await fetchAll(() => sb.from("work_record_photos").select("*").order("created_at").order("id"));
      prog(50, "Читання користувачів…");
      const users = await listUsers();

      const backup = {
        application: "Voron Technology", format_version: 1, created_at: new Date().toISOString(),
        note: "Паролі в резервну копію не входять. Посилання на фото діють обмежений час; надійний ідентифікатор — storage_path.",
        counts: { parts: parts.length, work_records: records.length, work_record_photos: photos.length, profiles: users.length },
        parts, work_records: records, work_record_photos: photos, profiles: users,
      };

      // тимчасові підписані посилання (7 діб) для зручності
      if (photos.length) {
        prog(55, "Підготовка посилань на фотографії…");
        const urls = await signedUrls(photos.map((p) => p.storage_path), 7 * 24 * 3600);
        backup.work_record_photos = photos.map((p, i) => ({ ...p, temporary_url_7_days: urls[i] }));
      }

      const stamp = fileStamp();
      if (!withPhotos) {
        prog(100, "Готово");
        downloadBlob(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }), `Voron-Technology_backup_${stamp}.json`);
      } else {
        if (!window.JSZip) throw new Error("Бібліотеку ZIP не завантажено. Перевірте інтернет-зʼєднання");
        const zip = new window.JSZip();
        zip.file("backup.json", JSON.stringify(backup, null, 2));
        const folder = zip.folder("photos");
        let done = 0, failed = 0;
        const queue = backup.work_record_photos.slice();
        const worker = async () => {
          while (queue.length) {
            const p = queue.shift();
            try {
              const { data, error } = await sb.storage.from(PHOTO_BUCKET).download(p.storage_path);
              if (error) throw error;
              folder.file(p.storage_path, data);
            } catch (e) { failed++; console.warn("Фото пропущено", p.storage_path, e); }
            done++;
            prog(55 + Math.round((done / Math.max(1, photos.length)) * 40), `Завантаження фотографій: ${done} з ${photos.length}`);
          }
        };
        await Promise.all([worker(), worker(), worker()]);
        prog(96, "Пакування архіву…");
        const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" }, (m) => prog(96 + m.percent * 0.04, "Пакування архіву…"));
        downloadBlob(blob, `Voron-Technology_backup_${stamp}.zip`);
        if (failed) toast(`Не вдалося додати ${failed} фото до архіву`, "error", 8000);
      }
      prog(100, `Готово: деталей ${parts.length}, записів ${records.length}, фотографій ${photos.length}, користувачів ${users.length}`);
      toast("Резервну копію сформовано і завантажено", "success");
    } catch (e) {
      console.error(e);
      $("#b-progress").hidden = true;
      toast(errMsg(e), "error", 8000);
    } finally { setBusy(btn, false); }
  };
}
