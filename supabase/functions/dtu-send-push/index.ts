// dtu-send-push: dipanggil dari Postgres (pg_net) untuk mengirim Web Push ke HP TL/AE/SM.
// Auth: header x-dtu-secret dicocokkan dengan secret di Supabase Vault (dibaca lewat RPC
// dtu_push_secret yang hanya bisa dipanggil service_role). Tidak ada secret di kode.
// Deploy: verify_jwt = false (pemanggilnya Postgres, bukan browser).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
let cfg: { webhook: string; vapid_private: string; vapid_public: string } | null = null;

async function loadCfg() {
  if (cfg) return cfg;
  const { data, error } = await supabase.rpc("dtu_push_secret");
  if (error) throw error;
  cfg = data;
  webpush.setVapidDetails("mailto:spmsumatera001@gmail.com", cfg!.vapid_public, cfg!.vapid_private);
  return cfg!;
}

Deno.serve(async (req: Request) => {
  try {
    const c = await loadCfg();
    if (!c.webhook || req.headers.get("x-dtu-secret") !== c.webhook) {
      return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
    }
    const p = await req.json();
    const ids: string[] = Array.isArray(p.person_ids) ? p.person_ids : [];
    if (!ids.length) return new Response(JSON.stringify({ sent: 0 }), { status: 200 });
    const { data: subs, error } = await supabase.from("dtu_push_subscription").select("id, endpoint, p256dh, auth").in("person_id", ids);
    if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500 });
    const payload = JSON.stringify({ title: p.title || "DTU Vanity", body: p.body || "", url: p.url || "/dtu", tag: p.tag });
    let sent = 0; const stale: string[] = [];
    await Promise.all((subs || []).map(async (s: any) => {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload); sent++; }
      catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) stale.push(s.id); }
    }));
    if (stale.length) await supabase.from("dtu_push_subscription").delete().in("id", stale);
    return new Response(JSON.stringify({ sent, removed: stale.length }), { status: 200, headers: { "Content-Type": "application/json" } });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message || String(e) }), { status: 500 });
  }
});
