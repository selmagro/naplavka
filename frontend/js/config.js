// ============================================================
// SELM AGRO — конфігурація підключення до Supabase
// ============================================================
// ВЛАСНИК МАЄ ЗАПОВНИТИ ЦІ ДВА ЗНАЧЕННЯ (Supabase → Project Settings → API):
//   SUPABASE_URL       — "Project URL"
//   SUPABASE_ANON_KEY  — ключ "anon" / "public" (publishable)
//
// Ключ anon публічний за задумом Supabase: його безпечно розміщувати у frontend,
// бо всі права реально захищає Row Level Security у базі даних.
//
// НІКОЛИ не вставляйте сюди ключ "service_role" / "secret" !
// ============================================================

export const SUPABASE_URL = "https://meyurcfqhmyakpfefpos.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_LdrszOzsu1Tt0iIjfmP7kg_6TJ7_Mv1";

// Службовий домен для логінів (має збігатися з _shared/cors.ts в Edge Functions)
export const LOGIN_DOMAIN = "selm-agro.local";

export const PHOTO_BUCKET = "work-photos";
