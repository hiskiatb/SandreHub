// Picu pengiriman email DTU yang antre (best-effort, tidak menunggu hasil).
// pg_cron juga memanggil endpoint yang sama tiap 5 menit sebagai cadangan.
export async function kickEmail(supabase) {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) return;
    fetch("/api/dtu/email-dispatch", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: "{}" }).catch(() => {});
  } catch { /* abaikan */ }
}
