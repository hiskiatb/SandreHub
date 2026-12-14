"use client";
/**
 * /sandra/m — Beranda SandraHub Mobile. Menampilkan fitur versi HP sesuai peran.
 * Tambah fitur baru cukup dengan menambah item di daftar `features` di bawah.
 */
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CardSim, ChevronRight, LogOut, Monitor, Search, X, Eye, Sparkles, Loader2 } from "lucide-react";
import supabase from "../../../lib/supabase";
import { HubLogo } from "../../../components/HubLogo";
import { InstallAppButton, useSandraMobileSW } from "./InstallApp";
import PendingScreen from "./PendingScreen";

const FF = `"DM Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif`;
const RED = "#ED1C24", MAG = "#C6168D";
const C = { bg: "#F4F5F7", card: "#FFF", line: "#E9EAEE", hi: "#17181C", mid: "#61616C", lo: "#A2A2AD" };
const ROLE_LABEL = { spm_sumatera: "SPM Sumatera", admin_circle: "Admin Circle", admin_partner: "Admin Partner", admin_area: "Admin Area", admin_mc: "District Admin", admin_region: "Admin Region",
  finance_mpx: "Finance MPX", marketing_sumatera_program: "Marketing Program", internal_ioh: "Internal IOH", tl: "Team Leader FTTH", ae: "AE FTTH", sm: "Sales Manager FTTH" };

function Inner() {
  const router = useRouter();
  const sp = useSearchParams();
  const stay = sp.get("hub") === "1";
  const [st, setSt] = useState(null); // { user, roles, dtu }
  const [pick, setPick] = useState(false);
  useSandraMobileSW();

  const load = useCallback(async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u?.user) { router.replace("/sandra/m/login"); return; }
    const [r, d] = await Promise.all([supabase.rpc("sandra_mobile_roles"), supabase.rpc("dtu_link_me")]);
    const roles = (r.data || []).filter(Boolean);
    const dtu = d.data?.status === "ok" ? d.data.person : null;
    // Belum punya peran apa pun → coba terapkan mapping admin (bila baru didaftarkan SPM), lalu cek ulang
    if (!dtu && roles.length === 0 && u.user.email) {
      for (const rpc of ["mf_dse_admin_area_login_apply", "mf_dse_admin_circle_login_apply", "mf_dse_admin_region_login_apply", "mf_dse_admin_mc_login_apply", "mf_dse_admin_partner_login_apply"]) {
        try { await supabase.rpc(rpc, { p_email: u.user.email.toLowerCase() }); } catch { /* abaikan */ }
      }
      const r2 = await supabase.rpc("sandra_mobile_roles");
      (r2.data || []).filter(Boolean).forEach((x) => roles.push(x));
    }
    // Masih belum punya peran → layar menunggu pendaftaran
    if (!dtu && roles.length === 0) { setSt({ user: u.user, roles, dtu, pending: d.error ? { status: "error", message: d.error.message } : { status: d.data?.status || "not_registered" } }); return; }
    // Hanya punya DTU FTTH (AE/TL/SM tanpa akses dashboard) → langsung buka aplikasinya
    if (dtu && roles.length === 0 && !stay) { router.replace("/dtu"); return; }
    setSt({ user: u.user, roles, dtu });
  }, [router, stay]);
  useEffect(() => { load(); }, [load]);

  const signOut = async () => { await supabase.auth.signOut(); router.replace("/sandra/m/login"); };

  const features = useMemo(() => {
    if (!st) return [];
    const has = (...k) => k.some((x) => st.roles.includes(x));
    const list = [];
    // DTU FTTH
    if (st.dtu) list.push({ key: "dtu", icon: CardSim, title: "DTU FTTH", sub: `${ROLE_LABEL[st.dtu.role]} · scan, serah terima & mutasi kartu SP NICE`, onClick: () => router.push("/dtu") });
    else if (has("spm_sumatera")) list.push({ key: "dtu", icon: CardSim, title: "DTU FTTH", sub: "Mode pantau · lihat aplikasi sebagai SM, TL, atau AE", badge: "Pantau", onClick: () => setPick(true) });
    else if (has("admin_circle", "admin_partner", "admin_area")) list.push({ key: "dtu", icon: CardSim, title: "DTU FTTH", sub: "Versi HP untuk peran Anda segera hadir — buka versi desktop", soon: true, onClick: () => router.push("/dashboard") });
    return list;
  }, [st, router]);

  if (!st) return <div style={{ minHeight: "100svh", display: "flex", alignItems: "center", justifyContent: "center", background: C.bg }}><Loader2 size={26} color={RED} style={{ animation: "pspin 1s linear infinite" }} /><style>{`@keyframes pspin{to{transform:rotate(360deg)}}`}</style></div>;
  if (st.pending) return <PendingScreen status={st.pending.status === "no_auth" ? "not_registered" : st.pending.status} message={st.pending.message} email={st.user.email} onRetry={load} onSignOut={signOut} />;
  const name = st.dtu?.full_name || st.user.user_metadata?.full_name || st.user.email;
  const roleText = [...(st.dtu ? [ROLE_LABEL[st.dtu.role]] : []), ...st.roles.map((r) => ROLE_LABEL[r] || r)].join(" · ");

  return (
    <div style={{ minHeight: "100svh", background: C.bg, color: C.hi, fontFamily: FF, WebkitFontSmoothing: "antialiased" }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700;9..40,800&display=swap');*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}html,body{background:${C.bg} !important}@keyframes pspin{to{transform:rotate(360deg)}}`}</style>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "calc(env(safe-area-inset-top,0px) + 18px) 18px calc(env(safe-area-inset-bottom,0px) + 32px)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <HubLogo variant="sandra" size={44} shadow inBox />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-0.02em" }}>Sandra<span style={{ background: `linear-gradient(90deg,${RED},${MAG})`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>Hub</span> Mobile</div>
            <div style={{ fontSize: 12, color: C.mid, fontWeight: 600 }}>S&amp;D Sumatera</div>
          </div>
          <button onClick={signOut} style={{ height: 38, padding: "0 12px", borderRadius: 11, border: `1px solid ${C.line}`, background: C.card, color: C.mid, fontFamily: FF, fontSize: 12.5, fontWeight: 700, display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}><LogOut size={14} /> Keluar</button>
        </div>

        <div style={{ marginTop: 18, borderRadius: 20, padding: 18, color: "#FFF", background: `linear-gradient(135deg,${RED} 0%,${MAG} 100%)`, boxShadow: "0 12px 30px rgba(198,22,141,0.22)" }}>
          <div style={{ fontSize: 12.5, opacity: 0.9, fontWeight: 600 }}>Selamat datang,</div>
          <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-0.02em", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</div>
          <div style={{ fontSize: 12, opacity: 0.92, fontWeight: 600, marginTop: 4 }}>{roleText || st.user.email}</div>
        </div>

        <div style={{ margin: "22px 2px 10px", fontSize: 15, fontWeight: 800 }}>Fitur</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {features.length === 0 && (
            <div style={{ borderRadius: 16, border: `1px solid ${C.line}`, background: C.card, padding: 20, textAlign: "center" }}>
              <Sparkles size={22} color={MAG} />
              <div style={{ fontSize: 14.5, fontWeight: 800, marginTop: 8 }}>Belum ada fitur versi HP untuk peran Anda</div>
              <div style={{ fontSize: 12.5, color: C.mid, marginTop: 4, lineHeight: 1.5 }}>Fitur akan muncul di sini begitu tersedia. Sementara itu, gunakan versi desktop.</div>
            </div>
          )}
          {features.map((f) => (
            <button key={f.key} onClick={f.onClick} style={{ width: "100%", display: "flex", alignItems: "center", gap: 13, padding: "15px 16px", borderRadius: 16, cursor: "pointer", textAlign: "left", fontFamily: FF, background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 1px 3px rgba(23,24,28,0.05)" }}>
              <span style={{ width: 46, height: 46, borderRadius: 13, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: f.soon ? "#EEF0F3" : `linear-gradient(135deg,${RED},${MAG})`, color: f.soon ? C.lo : "#FFF" }}><f.icon size={22} /></span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 15.5, fontWeight: 800, color: C.hi }}>{f.title}{f.badge && <span style={{ fontSize: 10.5, fontWeight: 800, color: MAG, background: "rgba(198,22,141,0.1)", padding: "2px 7px", borderRadius: 99 }}>{f.badge}</span>}</span>
                <span style={{ display: "block", fontSize: 12, color: C.mid, marginTop: 2, lineHeight: 1.4 }}>{f.sub}</span>
              </span>
              <ChevronRight size={18} color={f.soon ? C.lo : MAG} style={{ flexShrink: 0 }} />
            </button>
          ))}
        </div>

        {st.roles.length > 0 && (
          <button onClick={() => router.push("/dashboard")} style={{ marginTop: 18, width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "13px 16px", borderRadius: 14, cursor: "pointer", fontFamily: FF, background: "transparent", border: `1px dashed #D5D6DC`, color: C.mid, textAlign: "left" }}>
            <Monitor size={18} /><span style={{ flex: 1, fontSize: 13, fontWeight: 700 }}>Buka dashboard versi desktop</span><ChevronRight size={16} />
          </button>
        )}
        <div style={{ marginTop: 14 }}><InstallAppButton variant="block" /></div>
      </div>
      {pick && <PreviewPicker onClose={() => setPick(false)} onPick={(id) => router.push(`/dtu?admin_preview=${id}`)} />}
    </div>
  );
}

/** SPM: pilih SM / TL / AE untuk dilihat di aplikasi DTU FTTH (mode pratinjau, hanya lihat). */
function PreviewPicker({ onClose, onPick }) {
  const [list, setList] = useState(null);
  const [q, setQ] = useState("");
  const [role, setRole] = useState("sm");
  useEffect(() => {
    supabase.from("dtu_person").select("id,full_name,sales_code,role,city,sm").eq("status", "active").order("full_name").limit(5000).then(({ data }) => setList(data || []));
  }, []);
  const shown = (list || []).filter((p) => p.role === role && (!q || `${p.full_name} ${p.sales_code} ${p.city || ""} ${p.sm || ""}`.toLowerCase().includes(q.toLowerCase()))).slice(0, 80);
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(23,24,28,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, maxHeight: "86svh", background: "#FFF", borderRadius: "22px 22px 0 0", padding: "16px 18px calc(env(safe-area-inset-bottom,0px) + 18px)", display: "flex", flexDirection: "column", fontFamily: FF }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontSize: 16, fontWeight: 800 }}>Pantau DTU FTTH sebagai…</div>
          <button onClick={onClose} style={{ border: "none", background: "none", color: C.mid, cursor: "pointer" }}><X size={20} /></button>
        </div>
        <div style={{ fontSize: 12, color: C.mid, marginTop: 2 }}>Mode pratinjau: hanya lihat, tidak mengubah data.</div>
        <div style={{ display: "flex", gap: 7, marginTop: 12 }}>
          {[["sm", "SM"], ["tl", "TL"], ["ae", "AE"]].map(([k, l]) => (
            <button key={k} onClick={() => setRole(k)} style={{ flex: 1, height: 38, borderRadius: 11, border: `1px solid ${role === k ? RED : C.line}`, background: role === k ? "rgba(237,28,36,0.07)" : "#FFF", color: role === k ? RED : C.mid, fontFamily: FF, fontSize: 13, fontWeight: 800, cursor: "pointer" }}>{l}</button>
          ))}
        </div>
        <div style={{ position: "relative", marginTop: 10 }}>
          <Search size={15} color={C.lo} style={{ position: "absolute", left: 12, top: 14 }} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama, Sales Code, kota" style={{ width: "100%", height: 44, borderRadius: 12, border: `1px solid ${C.line}`, background: "#F6F7F9", padding: "0 12px 0 36px", fontFamily: FF, fontSize: 14.5, outline: "none" }} />
        </div>
        <div style={{ marginTop: 10, overflow: "auto", flex: 1, border: `1px solid ${C.line}`, borderRadius: 13 }}>
          {!list && <div style={{ padding: 18, textAlign: "center" }}><Loader2 size={20} color={RED} style={{ animation: "pspin 1s linear infinite" }} /></div>}
          {list && shown.length === 0 && <div style={{ padding: 18, fontSize: 13, color: C.lo, textAlign: "center" }}>Tidak ada data.</div>}
          {shown.map((p) => (
            <div key={p.id} onClick={() => onPick(p.id)} style={{ display: "flex", alignItems: "center", gap: 11, padding: "12px 13px", borderBottom: `1px solid ${C.line}`, cursor: "pointer" }}>
              <Eye size={16} color={MAG} />
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 14, fontWeight: 800 }}>{p.full_name}</div><div style={{ fontSize: 11.5, color: C.mid, fontWeight: 600 }}>{p.sales_code}{p.city ? ` · ${p.city}` : ""}</div></div>
              <ChevronRight size={16} color={C.lo} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function SandraMobileHome() {
  return <Suspense fallback={null}><Inner /></Suspense>;
}
