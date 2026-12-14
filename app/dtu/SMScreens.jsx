"use client";
/**
 * Layar Sales Manager (SM) di aplikasi /dtu — hanya monitoring.
 * SM melihat semua TL yang kolom SM-nya sama dengan namanya di roster,
 * beserta AE dan kartu mereka (dibatasi RLS + RPC dtu_sm_stats / dtu_sm_team).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, Search, ChevronRight, AlertTriangle, Users, Smartphone, TrendingUp, MapPin, Clock, PackageCheck, Inbox } from "lucide-react";
import supabase from "../../lib/supabase";
import { Sheet, Spinner } from "./components";

const FF = `"DM Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif`;
const C = {
  card: "#FFFFFF", sub: "#F6F7F9", line: "#E9EAEE", hi: "#17181C", mid: "#61616C", lo: "#A2A2AD",
  brand: "#ED1C24", mag: "#C6168D", green: "#1A9E5A", amber: "#B7791F", blue: "#2563EB", teal: "#0F766E", red: "#DC2626",
  md: "0 1px 3px rgba(23,24,28,0.06), 0 10px 26px rgba(23,24,28,0.05)",
  grad: "linear-gradient(135deg,#ED1C24 0%,#C6168D 100%)",
};
// Urutan tahap distribusi + warna yang dipakai konsisten di bar, legenda, dan angka
const STAGES = [
  { k: "bast", label: "TL", color: "#F59E0B" },
  { k: "di_sm", label: "SM", color: "#A16207" },
  { k: "di_ae", label: "AE", color: "#C6168D" },
  { k: "delivered", label: "Delivered", color: "#2563EB" },
  { k: "ga", label: "GA", color: "#22C55E" },
  { k: "usage", label: "Usage", color: "#0F766E" },
];
const LABEL = { uploaded: "Menunggu verifikasi", verified: "Siap diambil", retur: "Retur", bast: "TL", di_ae: "AE", di_sm: "SM", delivered: "Delivered", ga: "GA", usage: "Usage" };
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const fmtDT = (iso) => iso ? new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const delivered = (o) => (o.delivered || 0) + (o.ga || 0) + (o.usage || 0);
const gaOf = (o) => (o.ga || 0) + (o.usage || 0);
const inField = (o) => (o.bast || 0) + (o.di_sm || 0) + (o.di_ae || 0) + delivered(o);

const Card = ({ children, style, onClick }) => (
  <div onClick={onClick} style={{ background: C.card, borderRadius: 18, border: `1px solid ${C.line}`, boxShadow: C.md, padding: 16, cursor: onClick ? "pointer" : "default", ...style }}>{children}</div>
);
const Title = ({ children, right }) => (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "20px 2px 10px" }}>
    <div style={{ fontSize: 15, fontWeight: 800, color: C.hi, letterSpacing: "-0.01em" }}>{children}</div>{right}
  </div>
);

/** Bar bertumpuk per tahap — panjang tiap segmen sebanding jumlah kartu. */
function StackBar({ s, height = 10, dark }) {
  const total = STAGES.reduce((a, x) => a + (s[x.k] || 0), 0);
  return (
    <div style={{ display: "flex", height, borderRadius: 99, overflow: "hidden", background: dark ? "rgba(255,255,255,0.22)" : C.sub }}>
      {total > 0 && STAGES.map((x) => (s[x.k] ? <div key={x.k} title={`${x.label} ${s[x.k]}`} style={{ width: `${(s[x.k] / total) * 100}%`, background: x.color, borderRight: "1.5px solid rgba(255,255,255,0.7)" }} /> : null))}
    </div>
  );
}
const Legend = ({ s, dark }) => (
  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", marginTop: 10 }}>
    {STAGES.map((x) => (
      <div key={x.k} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 700, color: dark ? "rgba(255,255,255,0.95)" : C.mid }}>
        <span style={{ width: 9, height: 9, borderRadius: 3, background: x.color, boxShadow: dark ? "0 0 0 1.5px rgba(255,255,255,0.7)" : "none" }} />
        {x.label} <span style={{ color: dark ? "#fff" : C.hi }}>{(s[x.k] || 0).toLocaleString("id-ID")}</span>
      </div>
    ))}
  </div>
);
const Ring = ({ value, color, label, sub }) => {
  const r = 26, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, value));
  return (
    <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 10, background: C.sub, borderRadius: 14, padding: "10px 12px", minWidth: 0 }}>
      <svg width="62" height="62" viewBox="0 0 62 62" style={{ flexShrink: 0 }}>
        <circle cx="31" cy="31" r={r} fill="none" stroke="#E4E5EA" strokeWidth="7" />
        <circle cx="31" cy="31" r={r} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} transform="rotate(-90 31 31)" />
        <text x="31" y="35.5" textAnchor="middle" fontSize="14" fontWeight="800" fill={C.hi} fontFamily={FF}>{v}%</text>
      </svg>
      <div style={{ minWidth: 0 }}><div style={{ fontSize: 12.5, fontWeight: 800, color: C.hi }}>{label}</div><div style={{ fontSize: 11.5, fontWeight: 600, color: C.mid }}>{sub}</div></div>
    </div>
  );
};

export default function SMScreens({ tab, me, preview, NotifScreen, flash }) {
  const [rows, setRows] = useState(null);
  const [team, setTeam] = useState([]);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    const arg = preview ? { p_sm: me.id } : {};
    const [s, t] = await Promise.all([supabase.rpc("dtu_sm_stats", arg), supabase.rpc("dtu_sm_team", arg)]);
    if (s.error || t.error) { setErr((s.error || t.error).message); setRows([]); return; }
    setRows(s.data || []); setTeam(t.data || []);
  }, [me.id, preview]);
  useEffect(() => { load(); }, [load]);

  const agg = useMemo(() => {
    const total = {}; const byTl = {}; const byAe = {};
    (rows || []).forEach((r) => {
      if (!r.status) return;
      total[r.status] = (total[r.status] || 0) + Number(r.n);
      (byTl[r.tl_id] ||= {})[r.status] = (byTl[r.tl_id][r.status] || 0) + Number(r.n);
      if (r.ae_id) { const a = (byAe[r.ae_id] ||= { name: r.ae_name, tl_id: r.tl_id }); a[r.status] = (a[r.status] || 0) + Number(r.n); }
    });
    return { total, byTl, byAe };
  }, [rows]);

  if (!rows) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={26} color={C.brand} /></div>;
  if (err) return <Card><div style={{ color: C.red, fontWeight: 700, fontSize: 13.5 }}>{err}</div></Card>;
  const props = { me, team, agg, reload: load, flash };
  if (tab === "tim") return <SMTeam {...props} />;
  if (tab === "kartu") return <SMCards {...props} />;
  if (tab === "notif") return preview ? <Card><div style={{ fontSize: 13, color: C.mid }}>Notifikasi tidak ditampilkan di mode pratinjau.</div></Card> : <NotifScreen me={me} flash={flash} />;
  return <SMHome {...props} />;
}

function SMHome({ me, team, agg, reload }) {
  const T = agg.total;
  const field = inField(T);
  const attention = team.map((t) => {
    const s = agg.byTl[t.id] || {};
    const reasons = [];
    if (t.pending_handover) reasons.push(`${t.pending_handover} serah terima menunggu`);
    if (t.open_cases) reasons.push(`${t.open_cases} kasus selisih`);
    if ((s.bast || 0) >= 10) reasons.push(`${s.bast} kartu belum ke AE`);
    if (delivered(s) >= 10 && pct(gaOf(s), delivered(s)) < 40) reasons.push(`GA baru ${pct(gaOf(s), delivered(s))}%`);
    if (t.ae_total && t.ae_linked < t.ae_total) reasons.push(`${t.ae_total - t.ae_linked} AE belum login`);
    return { t, reasons };
  }).filter((x) => x.reasons.length).slice(0, 6);
  return (
    <>
      <Card style={{ background: C.grad, color: "#fff", border: "none", padding: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, opacity: 0.92 }}>Wilayah SM {me.full_name}</div>
            <div style={{ fontSize: 36, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.1, marginTop: 2 }}>{field.toLocaleString("id-ID")}</div>
            <div style={{ fontSize: 12, fontWeight: 600, opacity: 0.92 }}>kartu di lapangan · {team.length} TL · {team.reduce((a, t) => a + t.ae_total, 0)} AE</div>
          </div>
          <button onClick={reload} style={{ width: 36, height: 36, borderRadius: 11, border: "none", background: "rgba(255,255,255,0.18)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><RefreshCw size={16} /></button>
        </div>
        <div style={{ marginTop: 14 }}><StackBar s={T} height={12} dark /></div>
        <Legend s={T} dark />
      </Card>
      <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
        <Ring value={pct(gaOf(T), delivered(T))} color="#22C55E" label="Delivered → GA" sub={`${gaOf(T)} dari ${delivered(T)}`} />
        <Ring value={pct(T.usage || 0, gaOf(T))} color="#0F766E" label="GA → Usage" sub={`${T.usage || 0} dari ${gaOf(T)}`} />
      </div>
      {(T.uploaded || T.verified || T.retur) ? (
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          {[["Menunggu verifikasi", T.uploaded], ["Siap diambil TL", T.verified], ["Retur", T.retur]].map(([l, v]) => (
            <div key={l} style={{ flex: 1, background: C.card, border: `1px solid ${C.line}`, borderRadius: 14, padding: "10px 12px" }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: C.mid }}>{l}</div><div style={{ fontSize: 19, fontWeight: 800 }}>{(v || 0).toLocaleString("id-ID")}</div>
            </div>))}
        </div>) : null}
      <Title>TL perlu perhatian</Title>
      {attention.length === 0
        ? <Card style={{ display: "flex", alignItems: "center", gap: 12 }}><div style={{ width: 40, height: 40, borderRadius: 12, background: "rgba(26,158,90,0.1)", color: C.green, display: "flex", alignItems: "center", justifyContent: "center" }}><TrendingUp size={19} /></div><div style={{ fontSize: 13.5, fontWeight: 700, color: C.mid }}>Semua TL berjalan normal.</div></Card>
        : <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {attention.map(({ t, reasons }) => (
              <Card key={t.id} style={{ padding: 14 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ width: 38, height: 38, borderRadius: 12, background: "rgba(237,28,36,0.08)", color: C.brand, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><AlertTriangle size={17} /></div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 800 }}>{t.full_name}</div>
                    <div style={{ fontSize: 11.5, color: C.mid, fontWeight: 600 }}>{t.city}{t.phone ? ` · ${t.phone}` : ""}</div>
                  </div>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                  {reasons.map((r) => <span key={r} style={{ fontSize: 11.5, fontWeight: 700, color: C.amber, background: "rgba(183,121,31,0.1)", borderRadius: 99, padding: "4px 9px" }}>{r}</span>)}
                </div>
              </Card>))}
          </div>}
    </>
  );
}

function SMTeam({ team, agg }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("delivered");
  const [open, setOpen] = useState(null);
  const list = useMemo(() => {
    const l = team.filter((t) => !q || `${t.full_name} ${t.city} ${t.sales_code}`.toLowerCase().includes(q.toLowerCase()))
      .map((t) => ({ ...t, s: agg.byTl[t.id] || {} }));
    const key = { delivered: (x) => delivered(x.s), ga: (x) => pct(gaOf(x.s), delivered(x.s)), stock: (x) => x.s.bast || 0 }[sort];
    return l.sort((a, b) => key(b) - key(a));
  }, [team, agg, q, sort]);
  const maxDel = Math.max(1, ...list.map((x) => inField(x.s)));
  return (
    <>
      <div style={{ position: "relative" }}>
        <Search size={16} color={C.lo} style={{ position: "absolute", left: 14, top: 16 }} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari TL atau kota" style={{ width: "100%", height: 48, borderRadius: 14, border: `1px solid ${C.line}`, background: "#fff", padding: "0 14px 0 40px", fontFamily: FF, fontSize: 15, outline: "none", boxSizing: "border-box" }} />
      </div>
      <div style={{ display: "flex", gap: 7, marginTop: 10 }}>
        {[["delivered", "Delivered terbanyak"], ["ga", "Konversi GA"], ["stock", "Stok di TL"]].map(([k, l]) => (
          <button key={k} onClick={() => setSort(k)} style={{ height: 34, padding: "0 12px", borderRadius: 99, border: `1px solid ${sort === k ? C.brand : C.line}`, background: sort === k ? "rgba(237,28,36,0.08)" : "#fff", color: sort === k ? C.brand : C.mid, fontFamily: FF, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>{l}</button>))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
        {list.length === 0 && <Card><div style={{ textAlign: "center", color: C.lo, fontSize: 13, fontWeight: 600, padding: 16 }}><Inbox size={24} /><div>Tidak ada TL.</div></div></Card>}
        {list.map((t, i) => {
          const s = t.s; const conv = pct(gaOf(s), delivered(s));
          return (
            <Card key={t.id} onClick={() => setOpen(t)} style={{ padding: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 30, height: 30, borderRadius: 10, background: i < 3 ? C.grad : C.sub, color: i < 3 ? "#fff" : C.mid, fontSize: 13, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{i + 1}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.full_name}</div>
                  <div style={{ fontSize: 11.5, color: C.mid, fontWeight: 600, display: "flex", alignItems: "center", gap: 4 }}><MapPin size={11} />{t.city} · <Users size={11} /> {t.ae_linked}/{t.ae_total} AE login</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: conv >= 60 ? C.green : conv >= 30 ? C.amber : delivered(s) ? C.red : C.lo }}>{delivered(s) ? `${conv}%` : "–"}</div>
                  <div style={{ fontSize: 10.5, color: C.lo, fontWeight: 700 }}>GA</div>
                </div>
                <ChevronRight size={16} color={C.lo} />
              </div>
              <div style={{ marginTop: 10, width: `${Math.max(8, (inField(s) / maxDel) * 100)}%` }}><StackBar s={s} height={8} /></div>
              <div style={{ display: "flex", gap: 12, fontSize: 11.5, fontWeight: 700, color: C.mid, marginTop: 7, flexWrap: "wrap" }}>
                {STAGES.map((x) => <span key={x.k}><span style={{ color: x.color }}>●</span> {s[x.k] || 0}</span>)}
                {t.open_cases > 0 && <span style={{ color: C.red }}>{t.open_cases} kasus</span>}
                {t.pending_handover > 0 && <span style={{ color: C.amber }}><Clock size={11} style={{ verticalAlign: "-1px" }} /> serah terima</span>}
              </div>
            </Card>);
        })}
      </div>
      {open && <TLSheet t={open} agg={agg} onClose={() => setOpen(null)} />}
    </>
  );
}

function TLSheet({ t, agg, onClose }) {
  const s = agg.byTl[t.id] || {};
  const aes = Object.entries(agg.byAe).filter(([, a]) => a.tl_id === t.id).map(([id, a]) => ({ id, ...a })).sort((a, b) => delivered(b) - delivered(a));
  return (
    <Sheet title={t.full_name} onClose={onClose}>
      <div style={{ padding: "0 18px 20px" }}>
        <div style={{ fontSize: 12.5, color: C.mid, fontWeight: 600 }}>{t.sales_code} · {t.city}{t.phone ? ` · ${t.phone}` : ""}</div>
        <div style={{ marginTop: 12 }}><StackBar s={s} height={12} /></div>
        <Legend s={s} />
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          {[["Stok di TL", s.bast || 0, C.amber], ["Delivered", delivered(s), C.blue], ["GA", `${pct(gaOf(s), delivered(s))}%`, C.green]].map(([l, v, c]) => (
            <div key={l} style={{ flex: 1, background: C.sub, borderRadius: 13, padding: "10px 12px" }}><div style={{ fontSize: 11, color: C.mid, fontWeight: 700 }}>{l}</div><div style={{ fontSize: 19, fontWeight: 800, color: c }}>{v}</div></div>))}
        </div>
        <div style={{ fontSize: 14, fontWeight: 800, margin: "16px 0 8px" }}>AE ({aes.length})</div>
        <div style={{ border: `1px solid ${C.line}`, borderRadius: 14, overflow: "hidden" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 46px 56px 40px 46px", gap: 4, padding: "8px 12px", background: C.sub, fontSize: 11, fontWeight: 800, color: C.mid }}>
            <span>Nama</span><span style={{ textAlign: "right" }}>AE</span><span style={{ textAlign: "right" }}>Deliv.</span><span style={{ textAlign: "right" }}>GA</span><span style={{ textAlign: "right" }}>Usage</span>
          </div>
          {aes.length === 0 && <div style={{ padding: 14, fontSize: 12.5, color: C.lo }}>Belum ada kartu di AE.</div>}
          {aes.map((a) => (
            <div key={a.id} style={{ display: "grid", gridTemplateColumns: "1fr 46px 56px 40px 46px", gap: 4, padding: "9px 12px", borderTop: `1px solid ${C.line}`, fontSize: 13, fontWeight: 700 }}>
              <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.name}</span>
              <span style={{ textAlign: "right", color: C.mag }}>{a.di_ae || 0}</span><span style={{ textAlign: "right", color: C.blue }}>{delivered(a)}</span>
              <span style={{ textAlign: "right", color: C.green }}>{gaOf(a)}</span><span style={{ textAlign: "right", color: C.teal }}>{a.usage || 0}</span>
            </div>))}
        </div>
      </div>
    </Sheet>
  );
}

function SMCards() {
  const [q, setQ] = useState("");
  const [res, setRes] = useState(null);
  const [ev, setEv] = useState(null);
  const [busy, setBusy] = useState(false);
  const search = async () => {
    const v = q.replace(/\D/g, "").replace(/^0/, "62"); if (v.length < 6) return;
    setBusy(true);
    const { data } = await supabase.from("dtu_msisdn").select("id,msisdn,status,ftth_customer_no,ga_date,usage,delivered_at, tl:dtu_person!dtu_msisdn_tl_id_fkey(full_name), ae:dtu_person!dtu_msisdn_ae_id_fkey(full_name)").ilike("msisdn", `%${v}%`).limit(20);
    setBusy(false); setRes(data || []); setEv(null);
  };
  const timeline = async (m) => { const { data } = await supabase.from("dtu_event").select("*").eq("msisdn_id", m.id).order("at"); setEv({ m, list: data || [] }); };
  return (
    <>
      <Card>
        <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 10, display: "flex", alignItems: "center", gap: 8 }}><Smartphone size={17} /> Lacak kartu</div>
        <div style={{ display: "flex", gap: 8 }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} inputMode="numeric" placeholder="Ketik MSISDN, mis. 62816…" style={{ flex: 1, height: 48, borderRadius: 13, border: `1px solid ${C.line}`, background: C.sub, padding: "0 14px", fontFamily: FF, fontSize: 15, outline: "none" }} />
          <button onClick={search} style={{ width: 52, height: 48, borderRadius: 13, border: "none", background: C.brand, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>{busy ? <Spinner size={17} color="#fff" /> : <Search size={18} />}</button>
        </div>
      </Card>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
        {res && res.length === 0 && <Card><div style={{ textAlign: "center", color: C.lo, fontSize: 13, fontWeight: 600 }}>Kartu tidak ditemukan di wilayah Anda.</div></Card>}
        {(res || []).map((m) => (
          <Card key={m.id} onClick={() => timeline(m)} style={{ padding: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ fontSize: 16, fontWeight: 800 }}>{m.msisdn}</div>
              <span style={{ fontSize: 11, fontWeight: 800, padding: "3px 9px", borderRadius: 99, background: C.sub, color: C.hi }}>{LABEL[m.status]}</span>
            </div>
            <div style={{ fontSize: 12, color: C.mid, fontWeight: 600, marginTop: 4 }}>TL {m.tl?.full_name || "-"}{m.ae?.full_name ? ` · AE ${m.ae.full_name}` : ""}</div>
            {(m.ftth_customer_no || m.ga_date) && <div style={{ fontSize: 12, color: C.mid, marginTop: 2 }}>{m.ftth_customer_no ? `FTTH ${m.ftth_customer_no}` : ""}{m.ga_date ? ` · GA ${m.ga_date}` : ""}{Number(m.usage) > 0 ? ` · usage ${m.usage}` : ""}</div>}
          </Card>))}
      </div>
      {ev && (
        <Sheet title={`Perjalanan ${ev.m.msisdn}`} onClose={() => setEv(null)}>
          <div style={{ padding: "4px 22px 22px" }}>
            {ev.list.map((e, i) => (
              <div key={e.id} style={{ display: "flex", gap: 12 }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <div style={{ width: 12, height: 12, borderRadius: 99, background: i === ev.list.length - 1 ? C.brand : C.lo, marginTop: 4 }} />
                  {i < ev.list.length - 1 && <div style={{ width: 2, flex: 1, background: C.line, minHeight: 26 }} />}
                </div>
                <div style={{ paddingBottom: 14 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 800 }}>{LABEL[e.to_status] || e.to_status}</div>
                  <div style={{ fontSize: 11.5, color: C.mid, fontWeight: 600 }}>{fmtDT(e.at)} · {e.actor_label || "Sistem"}</div>
                  {e.note && <div style={{ fontSize: 12, color: C.mid, marginTop: 2 }}>{e.note}</div>}
                </div>
              </div>))}
            {ev.list.length === 0 && <div style={{ fontSize: 13, color: C.lo }}>Belum ada riwayat.</div>}
          </div>
        </Sheet>
      )}
    </>
  );
}
