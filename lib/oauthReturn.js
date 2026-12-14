/**
 * Pengaman alur login Google SandraHub Mobile.
 * Jika alamat tujuan (mis. /sandra/m) belum ada di daftar Redirect URLs Supabase,
 * Supabase mengembalikan pengguna ke Site URL (halaman pilih platform).
 * Tujuan disimpan sebelum login Google, lalu dilanjutkan dari halaman awal.
 */
const KEY = "sandra_oauth_next";
const TTL_MS = 10 * 60 * 1000;

export function saveOAuthReturn(next) {
  try { localStorage.setItem(KEY, JSON.stringify({ next, at: Date.now() })); } catch { /* abaikan */ }
}

/** Kembalikan path tujuan bila ada sesi aktif & tujuan tersimpan (≤10 menit); selain itu null. */
export async function resumeOAuthReturn(supabase) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { /* abaikan */ }
  if (!saved?.next) return null;
  if (Date.now() - (saved.at || 0) > TTL_MS || !saved.next.startsWith("/") || saved.next.startsWith("//")) {
    try { localStorage.removeItem(KEY); } catch { /* abaikan */ }
    return null;
  }
  const { data } = await supabase.auth.getSession();
  if (!data?.session) return null;
  try { localStorage.removeItem(KEY); } catch { /* abaikan */ }
  return saved.next;
}
