// Клієнт Supabase та всі звернення до даних
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY, LOGIN_DOMAIN, PHOTO_BUCKET } from "./config.js";
import { normalizeName } from "./utils.js";

export const configured =
  SUPABASE_URL.startsWith("https://") && !SUPABASE_URL.includes("YOUR-") &&
  SUPABASE_ANON_KEY.length > 40 && !SUPABASE_ANON_KEY.includes("YOUR-");

// Сесія (токени, НЕ паролі) зберігається бібліотекою Supabase; паролі ніде не зберігаються.
export const sb = configured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    })
  : null;

/* ---------- Помилки → зрозумілі повідомлення ---------- */
export function errMsg(err) {
  const raw = String(err?.message || err?.error_description || err || "");
  const code = err?.code;
  if (code === "23505" || /duplicate key/i.test(raw)) {
    if (/parts_name/i.test(raw)) return "Деталь із такою назвою вже існує";
    if (/profiles_login/i.test(raw)) return "Користувач із таким логіном уже існує";
    return "Такий запис уже існує";
  }
  if (code === "23503" || /foreign key/i.test(raw)) {
    return "Неможливо виконати: існують повʼязані записи (наприклад, ця деталь використовується в журналі робіт)";
  }
  if (/work_records_weight_order/i.test(raw)) return "Вага після наплавки не може бути меншою за вагу до наплавки";
  if (/LAST_ADMIN/i.test(raw)) return "Не можна змінити або видалити останнього активного адміністратора";
  if (code === "42501" || /row-level security|permission denied|FORBIDDEN/i.test(raw)) return "Недостатньо прав для цієї дії";
  if (/JWT expired|invalid JWT|not authenticated/i.test(raw)) return "Сесія завершилась. Увійдіть знову";
  if (/Failed to fetch|NetworkError|Load failed|fetch/i.test(raw)) return "Немає зʼєднання з сервером. Перевірте інтернет і спробуйте ще раз";
  if (/payload too large|exceeded the maximum allowed size/i.test(raw)) return "Файл завеликий (максимум 5 МБ)";
  if (/mime type/i.test(raw)) return "Непідтримуваний формат зображення (дозволено JPG, PNG, WebP)";
  return raw || "Сталася невідома помилка";
}

/* ---------- Авторизація ---------- */
export const loginToEmail = (login) => `${String(login).trim().toLowerCase()}@${LOGIN_DOMAIN}`;

export async function signIn(login, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email: loginToEmail(login), password });
  if (error) {
    if (/banned/i.test(error.message)) throw new Error("Обліковий запис заблоковано адміністратором");
    if (/Invalid login credentials/i.test(error.message)) throw new Error("Невірний логін або пароль");
    throw error;
  }
  return data;
}

export async function loadProfile() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  const { data, error } = await sb.from("profiles")
    .select("id, login, full_name, role, is_active, created_at")
    .eq("id", session.user.id).maybeSingle();
  if (error) throw error;
  return data;
}

/* ---------- Посторінкове читання всіх рядків (ліміт API — 1000 за запит) ---------- */
export async function fetchAll(buildQuery, pageSize = 1000) {
  const out = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error) throw error;
    out.push(...data);
    if (data.length < pageSize) break;
  }
  return out;
}

/* ---------- Деталі ---------- */
export async function listParts() {
  return fetchAll(() => sb.from("parts").select("id, name, created_at, work_records(count)").order("name").order("id"));
}

export async function findOrCreatePart(rawName) {
  const name = normalizeName(rawName);
  const key = name.toLowerCase();
  const find = async () => {
    const parts = await fetchAll(() => sb.from("parts").select("id, name").order("id"));
    return parts.find((p) => normalizeName(p.name).toLowerCase() === key);
  };
  const existing = await find();
  if (existing) return existing.id;
  const { data, error } = await sb.from("parts").insert({ name }).select("id").single();
  if (error) {
    if (error.code === "23505") { const again = await find(); if (again) return again.id; }
    throw error;
  }
  return data.id;
}

export async function renamePart(id, name) {
  const { error } = await sb.from("parts").update({ name: normalizeName(name) }).eq("id", id);
  if (error) throw error;
}
export async function deletePart(id) {
  const { error } = await sb.from("parts").delete().eq("id", id);
  if (error) throw error;
}

/* ---------- Записи ---------- */
const RECORD_COLS =
  "id, part_id, quantity, work_date, weight_before, weight_after, total_before, total_after, weight_gain, note, created_at, " +
  "parts!inner(name), work_record_photos(id, storage_path, is_main, created_at)";

// Фільтри: { q, from, to, asc }
export function recordsQuery(filters = {}, withCount = false) {
  let q = sb.from("work_records").select(RECORD_COLS, withCount ? { count: "exact" } : undefined);
  const s = normalizeName(filters.q || "");
  if (s) {
    const safe = s.replace(/[\\%_,()]/g, (c) => "\\" + c);
    q = q.ilike("parts.name", `%${safe}%`);
  }
  if (filters.from) q = q.gte("work_date", filters.from);
  if (filters.to) q = q.lte("work_date", filters.to);
  q = q.order("work_date", { ascending: !!filters.asc })
       .order("created_at", { ascending: !!filters.asc })
       .order("id", { ascending: true });
  return q;
}

export async function listRecordsPage(filters, page, pageSize) {
  const from = page * pageSize;
  const { data, error, count } = await recordsQuery(filters, true).range(from, from + pageSize - 1);
  if (error) throw error;
  return { rows: data, total: count ?? 0 };
}
export const listAllRecords = (filters) => fetchAll(() => recordsQuery(filters));

export async function getStats(from = null, to = null) {
  const { data, error } = await sb.rpc("get_stats", { p_from: from, p_to: to });
  if (error) throw error;
  return data;
}

/* ---------- Фотографії ---------- */
const urlCache = new Map();
export async function signedUrls(paths, expires = 3600) {
  const now = Date.now();
  const need = [...new Set(paths)].filter((p) => !urlCache.has(p) || urlCache.get(p).exp < now + 60000);
  for (let i = 0; i < need.length; i += 100) {
    const chunk = need.slice(i, i + 100);
    const { data, error } = await sb.storage.from(PHOTO_BUCKET).createSignedUrls(chunk, expires);
    if (error) throw error;
    for (const d of data) if (d.signedUrl) urlCache.set(d.path, { url: d.signedUrl, exp: now + expires * 1000 });
  }
  return paths.map((p) => urlCache.get(p)?.url || null);
}

// Стискання зображення в браузері (економить безкоштовне сховище Supabase)
export async function compressImage(file, maxSide = 1600, quality = 0.82) {
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
    throw new Error(`Файл «${file.name}»: дозволені лише JPG, PNG або WebP`);
  }
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error(`Не вдалося прочитати зображення «${file.name}»`);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", quality));
  if (!blob) throw new Error("Не вдалося обробити зображення");
  return blob;
}

export async function uploadPhoto(recordId, file) {
  const blob = await compressImage(file);
  const path = `${recordId}/${crypto.randomUUID()}.jpg`;
  const { error } = await sb.storage.from(PHOTO_BUCKET).upload(path, blob, {
    contentType: "image/jpeg", upsert: false, cacheControl: "3600",
  });
  if (error) throw error;
  return path;
}

export async function removeFiles(paths) {
  if (!paths.length) return;
  const { error } = await sb.storage.from(PHOTO_BUCKET).remove(paths);
  if (error) console.warn("Не вдалося видалити файли зі сховища", error);
}

/* ---------- Видалення запису разом з файлами ---------- */
export async function deleteRecord(record) {
  const paths = (record.work_record_photos || []).map((p) => p.storage_path);
  const { error } = await sb.from("work_records").delete().eq("id", record.id);
  if (error) throw error;
  await removeFiles(paths);
}

/* ---------- Адміністративні дії (Edge Function) ---------- */
// Прямий fetch (а не functions.invoke), щоб точно контролювати URL, заголовки та помилки.
export async function callAdmin(action, payload = {}) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw new Error("Сесія завершилась. Увійдіть знову");

  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/admin-users`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${session.access_token}`,
        "apikey": SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ action, ...payload }),
    });
  } catch (e) {
    console.error("admin-users: мережева помилка / CORS", e);
    throw new Error(
      "Не вдалося звернутися до серверної функції admin-users. Функцію не розгорнуто в Supabase, " +
      "або немає інтернету. Розгорніть її за інструкцією з файлу ОНОВЛЕННЯ.md і спробуйте знову");
  }

  let data = null;
  try { data = await res.json(); } catch { /* тіло не JSON */ }

  if (!res.ok) {
    if (data?.error) throw new Error(data.error);
    if (res.status === 404) throw new Error("Функцію admin-users не знайдено в Supabase. Розгорніть її (див. ОНОВЛЕННЯ.md)");
    if (res.status === 401) throw new Error("Сесія недійсна. Увійдіть знову");
    if (res.status === 403) throw new Error("Недостатньо прав");
    throw new Error(data?.message || `Помилка сервера (HTTP ${res.status})`);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function listUsers() {
  const { data, error } = await sb.from("profiles")
    .select("id, login, full_name, role, is_active, created_at").order("created_at");
  if (error) throw error;
  return data;
}
