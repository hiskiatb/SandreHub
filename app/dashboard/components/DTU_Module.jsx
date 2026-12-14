"use client";
// ─────────────────────────────────────────────────────────────────────────────
// DTU Vanity Number — modul dashboard SandraHub.
// Akses: spm_sumatera, admin_circle, admin_partner (MDI), admin_area.
// admin_mc TIDAK punya akses (menu disembunyikan + RLS menolak).
// Semua perubahan data lewat RPC dtu_* (SECURITY DEFINER).
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutGrid, Upload, ShieldCheck, Handshake, FileText, Activity, Users, BarChart3, Settings,
  Download, RefreshCw, Search, Check, X, AlertTriangle, Loader2, FileDown, Trash2, Plus, Eye, UserCog, Mail, ArrowLeftRight, ChevronDown, Layers, Building2, MapPin, CalendarDays, CardSim,
} from "lucide-react";
import supabase from "../../../lib/supabase";
import { hasRole, hasAnyRole } from "./DSE_ProdAR";
import { downloadBastPdf, downloadTransferPdf } from "../../../lib/dtu/bastPdf";
import { kickEmail } from "../../../lib/dtu/kick";

const FF = `"DM Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif`;
const mk = (d) => ({
  card: d ? "#1A1A1D" : "#FFFFFF", surface: d ? "#161618" : "#FFFFFF", sub: d ? "#202024" : "#F6F7F9",
  line: d ? "#2A2A2F" : "#E2E2E6", hi: d ? "#F2F2F3" : "#1A1A1D", mid: d ? "#8A8A96" : "#5A5A68", lo: d ? "#5A5A68" : "#8A8A96",
  brand: "#ED1C24", mag: "#C6168D", green: d ? "#30D158" : "#1A9E5A", amber: d ? "#FFB020" : "#B7791F", blue: d ? "#5B9BFF" : "#2563EB", red: d ? "#FF6B6B" : "#DC2626",
  redRow: d ? "rgba(255,107,107,0.14)" : "#FDECEC", inputBg: d ? "#161618" : "#FFFFFF",
});
const ST = { uploaded: "Uploaded", verified: "Verified", retur: "Retur", bast: "TL (BAST)", di_ae: "AE", di_sm: "SM", delivered: "Delivered", ga: "GA", usage: "Usage" };
const ST_ORDER = ["uploaded", "verified", "retur", "bast", "di_sm", "di_ae", "delivered", "ga", "usage"];
const MSISDN_RE = /^628\d{8,12}$/;
const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const FIRST_YM = "2026-12"; // DTU Vanity mulai Desember 2026
const nowYm = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7);
const clampYm = (ym) => (ym < FIRST_YM ? FIRST_YM : ym);
const ymLabel = (ym) => ym ? `${BULAN[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}` : "";
const errMsg = (e) => (e?.message || String(e || "Terjadi kesalahan")).replace(/^.*?ERROR:\s*/, "");
const fmtDT = (iso) => iso ? new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-";
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

async function saveXlsx(build, filename) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await build(wb);
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 3000);
}
async function readSheet(file, { sheetName, headerRow = 1 } = {}) {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array", raw: false });
  const ws = wb.Sheets[sheetName && wb.Sheets[sheetName] ? sheetName : wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "", range: headerRow - 1 });
}
const hdrFill = (cell) => { cell.font = { bold: true, color: { argb: "FFFFFFFF" } }; cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFC6168D" } }; };

/* ════════════════════════════════════════════════════════════════════════ */
export default function DTU_Module({ theme = "light", profile, initialTab, onOpenUserMgmt }) {
  const d = theme === "dark"; const t = mk(d);
  const isSPM = hasRole(profile, "spm_sumatera");
  const isCircle = hasRole(profile, "admin_circle");
  const isUploader = isSPM || hasAnyRole(profile, ["admin_partner", "admin_area"]);
  const [programs, setPrograms] = useState(null);
  const [period, setPeriod] = useState(null);
  const [tab, setTab] = useState(initialTab || "monitor");
  const [toast, setToast] = useState(null);
  const tRef = useRef(null);
  const flash = useCallback((msg, kind = "ok") => { setToast({ msg, kind }); clearTimeout(tRef.current); tRef.current = setTimeout(() => setToast(null), 4000); }, []);

  const loadPrograms = useCallback(async (pick) => {
    const { data } = await supabase.from("dtu_program").select("*").order("period", { ascending: false });
    const list = data || [];
    setPrograms(list);
    setPeriod((cur) => pick || cur || (list.find((x) => x.period <= nowYm())?.period) || list[0]?.period || clampYm(nowYm()));
  }, []);
  useEffect(() => {
    loadPrograms();
    const code = new URLSearchParams(window.location.search).get("dtu_bast"); if (code) setTab("bast");
  }, [loadPrograms]);
  const program = (programs || []).find((x) => x.period === period) || null;
  const createProgram = async () => {
    const { error } = await supabase.rpc("dtu_create_program", { p_period: period });
    if (error) flash(errMsg(error), "err"); else { flash(`Program ${ymLabel(period)} dibuat`); loadPrograms(period); }
  };

  const tabs = [
    ["monitor", "Monitoring", LayoutGrid, true],
    ["whitelist", "Whitelist", Upload, isUploader],
    ["verify", "Verifikasi", ShieldCheck, isCircle],
    ["handover", "Serah Terima", Handshake, isUploader],
    ["bast", "BAST & Klaim", FileText, true],
    ["mutasi", "Mutasi", ArrowLeftRight, isUploader || isCircle],
    ["ga", "GA & Usage", Activity, isCircle],
    ["report", "Daily Report", BarChart3, isSPM || isCircle],
    ["roster", "Roster TL & AE", Users, isSPM],
    ["settings", "Pengaturan", Settings, isSPM],
  ].filter((x) => x[3]);

  const P = { t, d, profile, program, flash, isSPM, isCircle, isUploader };
  return (
    <div style={{ fontFamily: FF, color: t.hi }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 18, flexWrap: "wrap" }}>
        <div style={{ width: 48, height: 48, borderRadius: 14, background: `${t.mag}14`, border: `1px solid ${t.mag}33`, color: t.mag, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><CardSim size={22} /></div>
        <div style={{ flex: 1, minWidth: 260 }}>
          <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-0.02em" }}>DTU Vanity Number</div>
          <div style={{ fontSize: 13, color: t.mid, marginTop: 2 }}>Lacak setiap kartu dari whitelist MDI sampai TL, AE, pelanggan FTTH, GA, dan usage.</div>
        </div>
        {period && <PeriodPicker t={t} period={period} onChange={setPeriod} programs={programs || []} />}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", borderBottom: `1px solid ${t.line}`, marginBottom: 18 }}>
        {tabs.map(([k, label, Icon]) => (
          <button key={k} onClick={() => setTab(k)} style={{ display: "flex", alignItems: "center", gap: 7, padding: "10px 13px", border: "none", borderBottom: `2px solid ${tab === k ? t.brand : "transparent"}`, background: "none", color: tab === k ? t.hi : t.mid, fontFamily: FF, fontSize: 13.5, fontWeight: tab === k ? 700 : 600, cursor: "pointer" }}>
            <Icon size={15} />{label}
          </button>
        ))}
      </div>
      {!programs ? <Box t={t}><Spin t={t} /> Memuat program…</Box> : !program ? (
        <Box t={t} style={{ textAlign: "center", padding: "40px 24px" }}>
          <div style={{ width: 56, height: 56, borderRadius: 16, margin: "0 auto 14px", background: `${t.mag}14`, color: t.mag, display: "flex", alignItems: "center", justifyContent: "center" }}><CalendarDays size={24} /></div>
          <div style={{ fontSize: 17, fontWeight: 800 }}>Belum ada program DTU untuk {ymLabel(period)}</div>
          <div style={{ fontSize: 13.5, color: t.mid, marginTop: 6 }}>{isSPM ? "Buat program periode ini untuk mulai menerima whitelist." : "SPM belum membuka program untuk periode ini."}</div>
          {isSPM && <div style={{ marginTop: 16 }}><Btn t={t} onClick={createProgram}><Plus size={15} /> Buat program {ymLabel(period)}</Btn></div>}
        </Box>
      ) : (
        <div key={program.id}>
          {tab === "monitor" && <Monitor {...P} />}
          {tab === "whitelist" && <Whitelist {...P} />}
          {tab === "verify" && <Verify {...P} />}
          {tab === "handover" && <Handover {...P} />}
          {tab === "bast" && <Bast {...P} />}
          {tab === "mutasi" && <Mutasi {...P} />}
          {tab === "ga" && <GaUpload {...P} />}
          {tab === "report" && <DailyReport {...P} />}
          {tab === "roster" && <Roster {...P} link={onOpenUserMgmt ? { label: "Buka di User Management", onClick: onOpenUserMgmt } : null} />}
          {tab === "settings" && <SettingsTab {...P} />}
        </div>
      )}
      <style>{`@keyframes dtuspin{to{transform:rotate(360deg)}}`}</style>
      {toast && <div style={{ position: "fixed", right: 24, bottom: 24, zIndex: 100, maxWidth: 440, padding: "12px 16px", borderRadius: 12, background: toast.kind === "err" ? t.red : "#1A1A1D", color: "#fff", fontSize: 13.5, fontWeight: 600, boxShadow: "0 10px 30px rgba(0,0,0,0.25)" }}>{toast.msg}</div>}
    </div>
  );
}

/* ── Pemilih periode (bulan + tahun), mulai Desember 2026 — gaya sama dengan filter P&L ── */
function PeriodPicker({ t, period, onChange, programs }) {
  const last = [nowYm(), ...programs.map((p) => p.period)].sort().at(-1);
  const [ly, lm] = [Number(last.slice(0, 4)), Number(last.slice(5, 7))];
  const years = []; for (let y = 2026; y <= ly; y++) years.push(y);
  const y = Number(period.slice(0, 4)), m = Number(period.slice(5, 7));
  const monthsFor = (yy) => BULAN.map((_, i) => i + 1).filter((mm) => (yy > 2026 || mm >= 12) && (yy < ly || mm <= lm));
  const has = new Set(programs.map((p) => p.period));
  const set = (yy, mm) => { const ms = monthsFor(yy); const pick = ms.includes(mm) ? mm : ms.at(-1); onChange(`${yy}-${String(pick).padStart(2, "0")}`); };
  return (
    <div style={{ display: "flex", gap: 0, borderRadius: 10, border: `1px solid ${t.line}`, background: t.inputBg, overflow: "hidden" }}>
      <Sel t={t} icon={<CalendarDays size={15} />} minWidth={168} value={m} onChange={(e) => set(y, Number(e.target.value))} style={{ border: "none", borderRadius: 0 }}>
        {monthsFor(y).map((mm) => <option key={mm} value={mm}>{BULAN[mm - 1]}{has.has(`${y}-${String(mm).padStart(2, "0")}`) ? "" : " (belum ada)"}</option>)}
      </Sel>
      <div style={{ width: 1, background: t.line }} />
      <Sel t={t} minWidth={104} value={y} onChange={(e) => set(Number(e.target.value), m)} style={{ border: "none", borderRadius: 0 }}>
        {years.map((yy) => <option key={yy} value={yy}>{yy}</option>)}
      </Sel>
    </div>
  );
}

/* ── UI kecil ── */
const Box = ({ t, children, style }) => <div style={{ background: t.card, border: `1px solid ${t.line}`, borderRadius: 14, padding: 18, ...style }}>{children}</div>;
const Spin = ({ t, size = 15 }) => <Loader2 size={size} color={t.mid} style={{ animation: "dtuspin 1s linear infinite", verticalAlign: "middle" }} />;
const H = ({ children, right, t }) => <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", margin: "4px 0 12px" }}><div style={{ fontSize: 15.5, fontWeight: 800, color: t.hi, whiteSpace: "nowrap" }}>{children}</div>{right && <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: "flex-end", marginLeft: "auto" }}>{right}</div>}</div>;
const Btn = ({ t, children, onClick, kind = "primary", disabled, small, style }) => {
  const k = { primary: { background: t.brand, color: "#fff", border: "none" }, ghost: { background: t.card, color: t.hi, border: `1px solid ${t.line}` }, green: { background: t.green, color: "#fff", border: "none" }, danger: { background: t.card, color: t.red, border: `1px solid ${t.red}55` } }[kind];
  return <button onClick={disabled ? undefined : onClick} style={{ height: small ? 32 : 40, padding: small ? "0 11px" : "0 16px", borderRadius: 10, fontFamily: FF, fontSize: small ? 12.5 : 13.5, fontWeight: 700, cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1, display: "inline-flex", alignItems: "center", gap: 7, whiteSpace: "nowrap", ...k, ...style }}>{children}</button>;
};
const Inp = ({ t, style, ...p }) => <input {...p} style={{ height: 40, borderRadius: 10, border: `1px solid ${t.line}`, background: t.inputBg, color: t.hi, padding: "0 14px", fontFamily: FF, fontSize: 13.5, outline: "none", boxSizing: "border-box", ...style }} />;
// Dropdown bergaya sama dengan filter P&L Report: select native tanpa panah bawaan,
// ikon opsional di kiri, chevron sendiri di kanan, ruang dalam yang lega.
const Sel = ({ t, style, children, icon, minWidth = 150, ...p }) => (
  <div style={{ position: "relative", display: "inline-flex", alignItems: "center", height: 40, minWidth, borderRadius: 10, border: `1px solid ${t.line}`, background: t.inputBg, transition: "border-color .12s", ...style }}>
    {icon && <span style={{ position: "absolute", left: 12, display: "flex", color: t.brand, pointerEvents: "none" }}>{icon}</span>}
    <select {...p} style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", width: "100%", height: "100%", border: "none", outline: "none", background: "transparent", color: t.hi, fontFamily: FF, fontSize: 13.5, fontWeight: 600, cursor: "pointer", paddingLeft: icon ? 38 : 14, paddingRight: 38, textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{children}</select>
    <span style={{ position: "absolute", right: 12, display: "flex", color: t.lo, pointerEvents: "none" }}><ChevronDown size={15} /></span>
  </div>
);
const Kpi = ({ t, label, value, color }) => <div style={{ flex: "1 1 120px", background: t.sub, borderRadius: 12, padding: "12px 14px" }}><div style={{ fontSize: 12, color: t.mid, fontWeight: 600 }}>{label}</div><div style={{ fontSize: 24, fontWeight: 800, color: color || t.hi, letterSpacing: "-0.02em" }}>{(value ?? 0).toLocaleString("id-ID")}</div></div>;
const Table = ({ t, head, rows, rowStyle, maxH = 520, empty = "Belum ada data." }) => (
  <div style={{ overflow: "auto", maxHeight: maxH, border: `1px solid ${t.line}`, borderRadius: 10 }}>
    <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
      <thead><tr>{head.map((h, i) => <th key={i} style={{ position: "sticky", top: 0, background: t.sub, textAlign: "left", padding: "9px 10px", borderBottom: `1px solid ${t.line}`, fontWeight: 700, color: t.mid, whiteSpace: "nowrap", zIndex: 1 }}>{h}</th>)}</tr></thead>
      <tbody>{rows.length === 0 && <tr><td colSpan={head.length} style={{ padding: "26px 10px", textAlign: "center", color: t.lo, fontSize: 13 }}>{empty}</td></tr>}{rows.map((r, i) => <tr key={i} style={rowStyle ? rowStyle(i) : undefined}>{r.map((c, j) => <td key={j} style={{ padding: "8px 10px", borderBottom: `1px solid ${t.line}`, verticalAlign: "top" }}>{c}</td>)}</tr>)}</tbody>
    </table>
  </div>
);
const Note = ({ t, children, tone = "info" }) => { const c = { info: t.blue, warn: t.amber, err: t.red, ok: t.green }[tone]; return <div style={{ padding: "10px 13px", borderRadius: 10, background: `${c}14`, color: c, fontSize: 13, fontWeight: 600, lineHeight: 1.5, marginBottom: 12 }}>{children}</div>; };
const Modal = ({ t, title, onClose, children, width = 560 }) => (
  <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
    <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: width, maxHeight: "90vh", overflow: "auto", background: t.card, borderRadius: 16, border: `1px solid ${t.line}`, padding: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}><div style={{ fontSize: 16, fontWeight: 800 }}>{title}</div><button onClick={onClose} style={{ border: "none", background: "none", color: t.mid, cursor: "pointer" }}><X size={18} /></button></div>
      {children}
    </div>
  </div>
);
const StatusTag = ({ t, s }) => { const c = { uploaded: t.lo, verified: t.blue, retur: t.red, bast: t.amber, di_sm: t.amber, di_ae: t.mag, delivered: t.blue, ga: t.green, usage: t.green }[s] || t.lo; return <span style={{ fontSize: 11.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99, color: c, background: `${c}1A`, whiteSpace: "nowrap" }}>{ST[s] || s}</span>; };

/* ═══════════════════════════════ MONITORING ═════════════════════════════ */
function Monitor({ t, program, flash }) {
  const [group, setGroup] = useState("city");
  const [stats, setStats] = useState(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState(null);
  const [events, setEvents] = useState(null);
  const [flags, setFlags] = useState([]);
  const load = useCallback(async () => {
    const [{ data: s, error }, { data: tot }, { data: f }] = await Promise.all([
      supabase.rpc("dtu_stats", { p_program: program.id, p_group: group }),
      supabase.rpc("dtu_stats", { p_program: program.id, p_group: "status" }),
      supabase.from("dtu_msisdn").select("id,msisdn,status,mdi,branch,retur_reason,updated_at").eq("program_id", program.id).eq("ga_before_delivery", true).order("updated_at", { ascending: false }).limit(50),
    ]);
    if (error) flash(errMsg(error), "err");
    const totals = {}; (tot || []).forEach((r) => { totals[r.status] = (totals[r.status] || 0) + Number(r.n); });
    const rows = {}; (s || []).forEach((r) => { const k = `${r.k || "-"}${r.k2 ? ` · TL ${r.k2}` : ""}`; (rows[k] ||= {})[r.status] = Number(r.n); });
    setStats({ totals, rows }); setFlags(f || []);
  }, [program.id, group, flash]);
  useEffect(() => { load(); }, [load]);
  const search = async () => {
    const v = q.replace(/\D/g, "").replace(/^0/, "62"); if (v.length < 5) return;
    const { data } = await supabase.from("dtu_msisdn").select("*, tl:dtu_person!dtu_msisdn_tl_id_fkey(full_name,sales_code,city), ae:dtu_person!dtu_msisdn_ae_id_fkey(full_name), bast:dtu_bast(number)").eq("program_id", program.id).ilike("msisdn", `%${v}%`).limit(20);
    setFound(data || []); setEvents(null);
  };
  const openEvents = async (m) => { const { data } = await supabase.from("dtu_event").select("*").eq("msisdn_id", m.id).order("at"); setEvents({ m, list: data || [] }); };
  const exportAll = async () => {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from("dtu_msisdn").select("msisdn,status,mdi,branch,ftth_customer_no,ga_date,usage,delivered_at,retur_reason,tl_name,tl_code,ae_name,ae_code, tl:dtu_person!dtu_msisdn_tl_id_fkey(full_name,sales_code,city), ae:dtu_person!dtu_msisdn_ae_id_fkey(full_name,sales_code), bast:dtu_bast(number)").eq("program_id", program.id).range(from, from + 999);
      rows.push(...(data || [])); if (!data || data.length < 1000) break;
    }
    await saveXlsx(async (wb) => {
      const ws = wb.addWorksheet("MSISDN");
      ws.addRow(["MSISDN", "Status", "MDI", "Branch", "Kota", "Sales Code TL", "Nama TL", "Sales Code AE", "Nama AE", "Pelanggan FTTH", "Tgl Delivery", "Tgl GA", "Usage", "No. BAST", "Alasan Retur"]).eachCell(hdrFill);
      rows.forEach((r) => ws.addRow([r.msisdn, ST[r.status], r.mdi, r.branch, r.tl?.city, r.tl?.sales_code || r.tl_code, r.tl?.full_name || r.tl_name, r.ae?.sales_code || r.ae_code, r.ae?.full_name || r.ae_name, r.ftth_customer_no, r.delivered_at ? r.delivered_at.slice(0, 10) : "", r.ga_date, r.usage, r.bast?.number, r.retur_reason]));
      ws.columns.forEach((c) => { c.width = 17; });
    }, `DTU MSISDN ${today()}.xlsx`);
  };
  if (!stats) return <Box t={t}><Spin t={t} /> Memuat…</Box>;
  const T = stats.totals; const dist = (o) => (o.delivered || 0) + (o.ga || 0) + (o.usage || 0);
  return (
    <>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
        <Kpi t={t} label="Total kartu" value={Object.values(T).reduce((a, b) => a + b, 0)} />
        <Kpi t={t} label="Menunggu verifikasi" value={T.uploaded} />
        <Kpi t={t} label="Retur" value={T.retur} color={t.red} />
        <Kpi t={t} label="TL" value={T.bast} color={t.amber} />
        <Kpi t={t} label="AE" value={T.di_ae} color={t.mag} />
        <Kpi t={t} label="Delivered" value={dist(T)} color={t.blue} />
        <Kpi t={t} label="GA" value={(T.ga || 0) + (T.usage || 0)} color={t.green} />
        <Kpi t={t} label="Usage" value={T.usage} color={t.green} />
      </div>
      {flags.length > 0 && <Note t={t} tone="err">{flags.length} kartu terdeteksi GA sebelum delivery dan otomatis diretur: {flags.slice(0, 6).map((f) => f.msisdn).join(", ")}{flags.length > 6 ? "…" : ""}</Note>}
      <Box t={t} style={{ marginBottom: 16 }}>
        <H t={t} right={<div style={{ display: "flex", gap: 8 }}>
          <Sel t={t} icon={<Layers size={15} />} minWidth={170} value={group} onChange={(e) => setGroup(e.target.value)}><option value="city">Per kota</option><option value="tl">Per TL</option><option value="ae">Per AE</option><option value="mdi">Per MDI</option><option value="branch">Per branch</option></Sel>
          <Btn t={t} kind="ghost" onClick={load}><RefreshCw size={14} /></Btn>
          <Btn t={t} kind="ghost" onClick={exportAll}><Download size={14} /> Export semua MSISDN</Btn>
        </div>}>Rincian status</H>
        <Table t={t} head={["Kelompok", ...ST_ORDER.map((s) => ST[s]), "Delivered→GA"]} rows={Object.entries(stats.rows).sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => {
          const dl = dist(v); const ga = (v.ga || 0) + (v.usage || 0);
          return [k, ...ST_ORDER.map((s) => v[s] || 0), dl ? `${Math.round((ga / dl) * 100)}%` : "-"];
        })} />
      </Box>
      <Box t={t}>
        <H t={t}>Lacak MSISDN</H>
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <Inp t={t} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} placeholder="Cari MSISDN, mis. 62816…" style={{ flex: 1 }} />
          <Btn t={t} onClick={search}><Search size={14} /> Cari</Btn>
        </div>
        {found && <Table t={t} head={["MSISDN", "Status", "MDI / Branch", "TL", "AE", "FTTH", "GA / Usage", "BAST", ""]} rows={found.map((m) => [
          <b key="m">{m.msisdn}</b>, <StatusTag key="s" t={t} s={m.status} />, `${m.mdi} · ${m.branch}`, `${m.tl?.full_name || m.tl_name || "-"} (${m.tl?.city || "-"})`, m.ae?.full_name || (m.ae_name ? `${m.ae_name} (akun dihapus)` : "-"),
          m.ftth_customer_no || "-", `${m.ga_date || "-"} / ${m.usage ?? "-"}`, m.bast?.number || "-", <Btn key="b" t={t} small kind="ghost" onClick={() => openEvents(m)}>Riwayat</Btn>])} />}
      </Box>
      {events && <Modal t={t} title={`Riwayat ${events.m.msisdn}`} onClose={() => setEvents(null)}>
        <Table t={t} head={["Waktu", "Dari", "Ke", "Oleh", "Catatan"]} rows={events.list.map((e) => [fmtDT(e.at), ST[e.from_status] || "-", ST[e.to_status] || "-", e.actor_label || "-", e.note || ""])} />
      </Modal>}
    </>
  );
}

/* ═══════════════════════════════ WHITELIST ══════════════════════════════ */
function Whitelist({ t, program, flash }) {
  const [targets, setTargets] = useState([]);
  const [branch, setBranch] = useState("");
  const [tls, setTls] = useState([]);
  const [city, setCity] = useState("");
  const [tlQ, setTlQ] = useState("");
  const [tl, setTl] = useState(null);
  const [rows, setRows] = useState(null); // [{ row, raw, value, reason }]
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [retur, setRetur] = useState([]);
  const [repl, setRepl] = useState({});
  const [batches, setBatches] = useState([]);
  const fileRef = useRef(null);

  const loadSide = useCallback(async () => {
    const [{ data: r }, { data: b }] = await Promise.all([
      supabase.from("dtu_msisdn").select("id,msisdn,mdi,branch,retur_reason,retur_note,retur_at, tl:dtu_person!dtu_msisdn_tl_id_fkey(full_name)").eq("program_id", program.id).eq("status", "retur").is("replaced_by_id", null).order("retur_at", { ascending: false }).limit(300),
      supabase.from("dtu_whitelist_batch").select("*, tl:dtu_person(full_name,sales_code,city)").eq("program_id", program.id).order("created_at", { ascending: false }).limit(50),
    ]);
    setRetur(r || []); setBatches(b || []);
  }, [program.id]);
  useEffect(() => {
    supabase.rpc("dtu_upload_targets").then(({ data }) => { setTargets(data || []); if (data?.length === 1) setBranch(data[0].branch); });
    supabase.from("dtu_person").select("id,full_name,sales_code,city,sm").eq("role", "tl").eq("status", "active").order("full_name").then(({ data }) => setTls(data || []));
    loadSide();
  }, [loadSide]);
  const cities = useMemo(() => [...new Set(tls.map((x) => x.city).filter(Boolean))].sort(), [tls]);
  const tlList = useMemo(() => tls.filter((x) => (!city || x.city === city) && (!tlQ || `${x.full_name} ${x.sales_code}`.toLowerCase().includes(tlQ.toLowerCase()))), [tls, city, tlQ]);
  const mdi = targets.find((x) => x.branch === branch)?.mdi;

  const template = () => saveXlsx(async (wb) => {
    const ws = wb.addWorksheet("Whitelist");
    ws.getColumn(1).width = 22; ws.getColumn(2).width = 55; ws.getColumn(1).numFmt = "@";
    hdrFill(ws.getCell("A1")); ws.getCell("A1").value = "MSISDN";
    ws.getCell("A2").value = "6281234567890"; ws.getCell("A2").font = { italic: true, color: { argb: "FF808080" } };
    ws.getCell("B2").value = "<- CONTOH, baris ini diabaikan sistem. Isi mulai baris 3."; ws.getCell("B2").font = { italic: true, color: { argb: "FF808080" } };
    ws.views = [{ state: "frozen", ySplit: 2 }];
    ws.dataValidations?.add?.("A3:A5000", { type: "textLength", operator: "between", formulae: [11, 15], allowBlank: true, showErrorMessage: true, errorTitle: "MSISDN tidak valid", error: "MSISDN harus format 62, contoh 6281234567890" });
    const p = wb.addWorksheet("Petunjuk");
    ["Petunjuk pengisian whitelist DTU Vanity Number", "", "1. Cukup isi kolom MSISDN mulai baris 3. Baris 2 adalah CONTOH dan diabaikan.", "2. MSISDN wajib format 62 (contoh 6281234567890): tanpa 0 di depan, tanpa +, spasi, atau tanda hubung.", "3. Kolom MSISDN sudah berformat Teks agar angka tidak berubah menjadi 6,28E+12.", "4. Satu MSISDN hanya boleh muncul sekali.", "5. Branch dan TL dipilih di SandraHub saat upload.", "6. Saat whitelist diunduh kembali, kolom TL, kota, status, dan BAST terisi otomatis."].forEach((l) => p.addRow([l]));
    p.getColumn(1).width = 110; p.getCell("A1").font = { bold: true, size: 13 };
  }, "Template Whitelist DTU Vanity Number.xlsx");

  const validate = async (list) => {
    const seen = new Map();
    const out = list.map((r) => {
      const v = String(r.value || "").trim();
      let reason = "";
      if (/e\+?\d+/i.test(v)) reason = "Format ilmiah (6,28E+12) — ubah kolom ke Teks";
      else if (!/^\d+$/.test(v)) reason = "Hanya angka, tanpa spasi/tanda";
      else if (v.startsWith("08")) reason = "Awalan 08, harus 62";
      else if (!v.startsWith("628")) reason = "Harus diawali 628";
      else if (!MSISDN_RE.test(v)) reason = "Panjang harus 11-15 digit";
      if (!reason) { if (seen.has(v)) reason = `Ganda dengan baris ${seen.get(v)}`; else seen.set(v, r.row); }
      return { ...r, value: v, reason };
    });
    const ok = out.filter((r) => !r.reason).map((r) => r.value);
    for (let i = 0; i < ok.length; i += 1000) {
      const { data } = await supabase.rpc("dtu_whitelist_check", { p_program: program.id, p_msisdns: ok.slice(i, i + 1000) });
      const ex = new Set(data?.existing || []);
      out.forEach((r) => { if (!r.reason && ex.has(r.value)) r.reason = "Sudah ada di program"; });
    }
    return out;
  };
  const onFile = async (f) => {
    if (!f) return;
    setBusy(true); setFileName(f.name);
    try {
      const aoa = await readSheet(f);
      const list = [];
      aoa.forEach((r, i) => {
        if (i === 0) return; // header
        const v = String(r[0] ?? "").trim();
        if (i === 1 && v === "6281234567890") return; // contoh
        if (!v) return;
        list.push({ row: i + 1, raw: v, value: v });
      });
      if (!list.length) flash("File kosong. Isi MSISDN mulai baris 3.", "err");
      setRows(await validate(list));
    } catch (e) { flash(errMsg(e), "err"); }
    setBusy(false); if (fileRef.current) fileRef.current.value = "";
  };
  const editRow = async (idx, val) => { const next = rows.map((r, i) => i === idx ? { ...r, value: val } : r); setRows(await validate(next)); };
  const autoFix = async () => {
    const next = rows.map((r) => { if (!r.reason) return r; let v = String(r.value).replace(/\D/g, ""); if (v.startsWith("0")) v = "62" + v.slice(1); else if (v.startsWith("8")) v = "62" + v; return { ...r, value: v }; });
    setRows(await validate(next)); flash("Perbaikan otomatis diterapkan. Periksa hasilnya sebelum disimpan.");
  };
  const downloadValidation = () => saveXlsx(async (wb) => {
    const ws = wb.addWorksheet("Whitelist"); ws.getColumn(1).width = 22; ws.getColumn(2).width = 48; ws.getColumn(1).numFmt = "@";
    const h = ws.addRow(["MSISDN", "Keterangan"]); h.eachCell(hdrFill);
    ws.addRow(["6281234567890", "CONTOH - baris ini diabaikan sistem"]).font = { italic: true, color: { argb: "FF808080" } };
    rows.forEach((r) => { const x = ws.addRow([r.value, r.reason || "OK"]); if (r.reason) x.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDECEC" } }; c.font = { color: { argb: "FFB91C1C" } }; }); });
  }, `Hasil validasi ${fileName || "whitelist"}`.replace(/\.xlsx$/i, "") + ".xlsx");
  const bad = rows ? rows.filter((r) => r.reason).length : 0;
  const commit = async (validOnly) => {
    if (!branch || !tl) { flash("Pilih branch dan TL dulu", "err"); return; }
    const list = rows.filter((r) => !r.reason).map((r) => r.value);
    if (!list.length) { flash("Tidak ada baris valid", "err"); return; }
    if (bad && !validOnly) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("dtu_whitelist_commit", { p_program: program.id, p_branch: branch, p_tl: tl.id, p_file_name: fileName, p_msisdns: list });
    setBusy(false);
    if (error) { flash(errMsg(error), "err"); return; }
    flash(`${data.inserted} MSISDN tersimpan untuk TL ${tl.full_name}. Menunggu verifikasi Admin Circle.`);
    setRows(bad ? rows.filter((r) => r.reason) : null); loadSide();
  };
  const replace = async (m) => {
    const v = String(repl[m.id] || "").trim();
    if (!MSISDN_RE.test(v)) { flash("MSISDN pengganti harus format 628…", "err"); return; }
    const { error } = await supabase.rpc("dtu_replace_msisdn", { p_old: m.id, p_new: v });
    if (error) flash(errMsg(error), "err"); else { flash(`${m.msisdn} diganti ${v}`); setRepl((x) => ({ ...x, [m.id]: "" })); loadSide(); }
  };
  const exportBatch = async (b) => {
    const { data } = await supabase.from("dtu_msisdn").select("msisdn,status,retur_reason, ae:dtu_person!dtu_msisdn_ae_id_fkey(full_name), bast:dtu_bast(number)").eq("batch_id", b.id).order("msisdn");
    await saveXlsx(async (wb) => {
      const ws = wb.addWorksheet("Whitelist");
      ws.addRow(["MSISDN", "Sales Code TL", "Nama TL", "Kota", "Branch", "MDI", "Status", "Nomor BAST", "AE", "Alasan Retur"]).eachCell(hdrFill);
      (data || []).forEach((r) => ws.addRow([r.msisdn, b.tl?.sales_code, b.tl?.full_name, b.tl?.city, b.branch, b.mdi, ST[r.status], r.bast?.number || "", r.ae?.full_name || "", r.retur_reason || ""]));
      ws.columns.forEach((c) => { c.width = 18; });
    }, `Whitelist ${b.tl?.full_name} ${b.created_at.slice(0, 10)}.xlsx`);
  };

  return (
    <>
      <Box t={t} style={{ marginBottom: 16 }}>
        <H t={t} right={<Btn t={t} kind="ghost" onClick={template}><Download size={14} /> Unduh template</Btn>}>1. Pilih branch dan TL</H>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: t.mid, marginBottom: 6 }}>Branch</div>
            <Sel t={t} icon={<Building2 size={15} />} value={branch} onChange={(e) => setBranch(e.target.value)} style={{ width: "100%" }}>
              <option value="">— pilih branch —</option>
              {targets.map((x) => <option key={x.branch} value={x.branch}>{x.branch} · {x.mdi}</option>)}
            </Sel>
            {mdi && <div style={{ fontSize: 12, color: t.mid, marginTop: 6 }}>Kartu tercatat milik <b>{mdi}</b></div>}
          </div>
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: t.mid, marginBottom: 6 }}>Team Leader {tl && <span style={{ color: t.green }}>· {tl.full_name} ({tl.sales_code})</span>}</div>
            <div style={{ display: "flex", gap: 8 }}>
              <Sel t={t} icon={<MapPin size={15} />} value={city} onChange={(e) => setCity(e.target.value)} style={{ width: 190, flexShrink: 0 }}><option value="">Semua kota</option>{cities.map((c) => <option key={c}>{c}</option>)}</Sel>
              <Inp t={t} value={tlQ} onChange={(e) => setTlQ(e.target.value)} placeholder="Cari nama atau Sales Code" style={{ flex: 1 }} />
            </div>
            <div style={{ maxHeight: 170, overflow: "auto", border: `1px solid ${t.line}`, borderRadius: 9, marginTop: 8 }}>
              {tlList.map((x) => <div key={x.id} onClick={() => setTl(x)} style={{ padding: "7px 10px", fontSize: 13, cursor: "pointer", background: tl?.id === x.id ? `${t.brand}14` : "transparent", borderBottom: `1px solid ${t.line}` }}><b>{x.full_name}</b> <span style={{ color: t.mid }}>· {x.sales_code} · {x.city}</span></div>)}
              {tlList.length === 0 && <div style={{ padding: 12, fontSize: 13, color: t.lo }}>TL tidak ditemukan.</div>}
            </div>
          </div>
        </div>
      </Box>
      <Box t={t} style={{ marginBottom: 16 }}>
        <H t={t} right={<><input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: "none" }} onChange={(e) => onFile(e.target.files?.[0])} /><Btn t={t} onClick={() => fileRef.current?.click()} disabled={busy}>{busy ? <Spin t={t} /> : <Upload size={14} />} {rows ? "Unggah ulang" : "Unggah file"}</Btn></>}>2. Unggah whitelist MSISDN</H>
        {!rows && <div style={{ fontSize: 13, color: t.mid }}>Unggah template yang sudah diisi. Baris salah akan ditandai merah dan bisa diperbaiki langsung atau lewat Excel lalu unggah ulang.</div>}
        {rows && <>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
            <span style={{ fontSize: 13.5, fontWeight: 700 }}>{fileName}: <span style={{ color: t.green }}>{rows.length - bad} valid</span> · <span style={{ color: bad ? t.red : t.mid }}>{bad} salah</span></span>
            {bad > 0 && <Btn t={t} small kind="ghost" onClick={autoFix}>Perbaiki otomatis ke format 62</Btn>}
            {bad > 0 && <Btn t={t} small kind="ghost" onClick={downloadValidation}><FileDown size={13} /> Unduh hasil validasi</Btn>}
          </div>
          <Table t={t} maxH={360} head={["Baris", "MSISDN", "Keterangan"]} rowStyle={(i) => rows[i].reason ? { background: t.redRow } : undefined}
            rows={rows.map((r, i) => [r.row, r.reason ? <Inp key={i} t={t} defaultValue={r.value} onBlur={(e) => e.target.value !== r.value && editRow(i, e.target.value)} style={{ height: 30, width: 170, borderColor: t.red }} /> : r.value,
              r.reason ? <span key="x" style={{ color: t.red, fontWeight: 700 }}>{r.reason}</span> : <span key="o" style={{ color: t.green, fontWeight: 700 }}>OK</span>])} />
          <div style={{ display: "flex", gap: 10, marginTop: 12, justifyContent: "flex-end" }}>
            {bad > 0 && <Btn t={t} kind="ghost" onClick={() => commit(true)} disabled={busy || !branch || !tl}>Simpan baris valid saja</Btn>}
            <Btn t={t} onClick={() => commit(false)} disabled={busy || bad > 0 || !branch || !tl}>{busy ? <Spin t={t} /> : <Check size={15} />} Simpan whitelist</Btn>
          </div>
          {(!branch || !tl) && <div style={{ fontSize: 12.5, color: t.amber, textAlign: "right", marginTop: 6 }}>Pilih branch dan TL dulu.</div>}
        </>}
      </Box>
      <Box t={t} style={{ marginBottom: 16 }}>
        <H t={t}>Kartu diretur Admin Circle ({retur.length})</H>
        {retur.length === 0 ? <div style={{ fontSize: 13, color: t.lo }}>Tidak ada kartu retur yang perlu diganti.</div> :
          <Table t={t} head={["MSISDN", "TL", "Branch", "Alasan", "MSISDN pengganti"]} rows={retur.map((m) => [<b key="m">{m.msisdn}</b>, m.tl?.full_name, m.branch, `${m.retur_reason}${m.retur_note ? ` · ${m.retur_note}` : ""}`,
            <div key="r" style={{ display: "flex", gap: 6 }}><Inp t={t} value={repl[m.id] || ""} onChange={(e) => setRepl((x) => ({ ...x, [m.id]: e.target.value }))} placeholder="628…" style={{ height: 32, width: 160 }} /><Btn t={t} small onClick={() => replace(m)}>Ganti</Btn></div>])} />}
      </Box>
      <Box t={t}>
        <H t={t}>Riwayat upload</H>
        <Table t={t} head={["Waktu", "TL", "Branch / MDI", "Diunggah oleh", "Jumlah", ""]} rows={batches.map((b) => [fmtDT(b.created_at), `${b.tl?.full_name || b.tl_name} (${b.tl?.sales_code || b.tl_code})`, `${b.branch} · ${b.mdi}`, `${b.uploaded_by_name || b.uploaded_by_email} · ${b.uploaded_by_role === "admin_area" ? "Admin Area" : b.uploaded_by_role === "admin_partner" ? "Admin Partner" : "SPM"}`, b.n_rows, <Btn key="d" t={t} small kind="ghost" onClick={() => exportBatch(b)}><Download size={13} /> Unduh</Btn>])} />
      </Box>
    </>
  );
}

/* ═══════════════════════════════ VERIFIKASI ═════════════════════════════ */
function Verify({ t, program, flash }) {
  const [list, setList] = useState(null);
  const [sel, setSel] = useState(new Set());
  const [reason, setReason] = useState("Segel rusak");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data } = await supabase.from("dtu_msisdn").select("id,msisdn,mdi,branch,created_at,batch_id, tl:dtu_person!dtu_msisdn_tl_id_fkey(full_name,city)").eq("program_id", program.id).eq("status", "uploaded").order("created_at").limit(5000);
    setList(data || []); setSel(new Set());
  }, [program.id]);
  useEffect(() => { load(); }, [load]);
  const groups = useMemo(() => { const g = {}; (list || []).forEach((m) => { (g[m.batch_id] ||= { ...m, items: [] }).items.push(m); }); return Object.values(g); }, [list]);
  const toggle = (ids, on) => setSel((s) => { const n = new Set(s); ids.forEach((id) => on ? n.add(id) : n.delete(id)); return n; });
  const act = async (decision) => {
    if (!sel.size) { flash("Pilih kartu dulu", "err"); return; }
    setBusy(true);
    const ids = [...sel]; let tot = { verified: 0, retur: 0, ga: 0 };
    for (let i = 0; i < ids.length; i += 1000) {
      const { data, error } = await supabase.rpc("dtu_verify", { p_ids: ids.slice(i, i + 1000), p_decision: decision, p_reason: decision === "retur" ? reason : null, p_note: note || null });
      if (error) { setBusy(false); flash(errMsg(error), "err"); load(); return; }
      tot = { verified: tot.verified + data.verified, retur: tot.retur + data.retur, ga: tot.ga + data.ga };
    }
    setBusy(false); kickEmail(supabase);
    flash(decision === "verified" ? `${tot.verified} kartu lolos${tot.ga ? `, ${tot.ga} otomatis retur karena sudah GA` : ""}` : `${tot.retur} kartu diretur. Pengirim mendapat email.`);
    load();
  };
  if (!list) return <Box t={t}><Spin t={t} /> Memuat…</Box>;
  return (
    <Box t={t}>
      <H t={t} right={<Btn t={t} kind="ghost" onClick={load}><RefreshCw size={14} /></Btn>}>Menunggu verifikasi ({list.length} kartu)</H>
      <Note t={t}>Cek setiap kartu: masih tersegel, belum GA, dan tidak expired. Kartu yang tercatat sudah GA otomatis diretur.</Note>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <span style={{ fontSize: 13, fontWeight: 700 }}>{sel.size} dipilih</span>
        <Btn t={t} kind="green" onClick={() => act("verified")} disabled={busy || !sel.size}><Check size={14} /> Lolos</Btn>
        <Sel t={t} icon={<AlertTriangle size={15} />} minWidth={170} value={reason} onChange={(e) => setReason(e.target.value)}><option>Segel rusak</option><option>Sudah GA</option><option>Expired</option><option>Lainnya</option></Sel>
        <Inp t={t} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan retur (opsional)" style={{ width: 220 }} />
        <Btn t={t} kind="danger" onClick={() => act("retur")} disabled={busy || !sel.size}><X size={14} /> Retur</Btn>
        {busy && <Spin t={t} />}
      </div>
      {groups.length === 0 && <div style={{ fontSize: 13, color: t.lo }}>Tidak ada kartu yang menunggu verifikasi.</div>}
      {groups.map((g) => {
        const ids = g.items.map((x) => x.id); const all = ids.every((id) => sel.has(id));
        return (
          <details key={g.batch_id} style={{ border: `1px solid ${t.line}`, borderRadius: 10, marginBottom: 10 }}>
            <summary style={{ padding: "10px 12px", cursor: "pointer", display: "flex", alignItems: "center", gap: 10 }}>
              <input type="checkbox" checked={all} onChange={(e) => toggle(ids, e.target.checked)} onClick={(e) => e.stopPropagation()} />
              <b>{g.tl?.full_name}</b><span style={{ color: t.mid, fontSize: 13 }}>· {g.tl?.city} · {g.branch} · {g.mdi} · {g.items.length} kartu · {fmtDT(g.created_at)}</span>
            </summary>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(170px,1fr))", gap: 6, padding: "4px 12px 12px" }}>
              {g.items.map((m) => <label key={m.id} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={sel.has(m.id)} onChange={(e) => toggle([m.id], e.target.checked)} />{m.msisdn}</label>)}
            </div>
          </details>
        );
      })}
    </Box>
  );
}

/* ═════════════════════════════ SERAH TERIMA ═════════════════════════════ */
function Handover({ t, profile, isSPM, flash }) {
  const [list, setList] = useState(null);
  const [open, setOpen] = useState(null);
  const [items, setItems] = useState([]);
  const [notHanded, setNotHanded] = useState(new Set());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const fileRef = useRef(null);
  const load = useCallback(async () => {
    let qy = supabase.from("dtu_handover").select("*, tl:dtu_person(full_name,sales_code,city), log:dtu_handover_log(round,action,count,note,at)").in("status", ["awaiting_sender", "awaiting_tl", "awaiting_tl_ack"]).order("created_at", { ascending: false });
    if (!isSPM) qy = qy.eq("sender_id", profile.id);
    const { data } = await qy; setList(data || []);
  }, [isSPM, profile.id]);
  useEffect(() => { load(); }, [load]);
  const openH = async (h) => {
    setOpen(h); setNote(""); setQ("");
    const { data } = await supabase.from("dtu_handover_item").select("msisdn_id, handed, m:dtu_msisdn(msisdn)").eq("handover_id", h.id);
    const it = (data || []).map((x) => ({ id: x.msisdn_id, msisdn: x.m?.msisdn, handed: x.handed })).sort((a, b) => a.msisdn.localeCompare(b.msisdn));
    setItems(it); setNotHanded(new Set(it.filter((x) => !x.handed).map((x) => x.id)));
  };
  const respond = async (action, extra = {}) => {
    if (action === "reject" && !note.trim()) { flash("Tulis catatan untuk TL", "err"); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc("dtu_sender_respond", { p_handover: open.id, p_action: action, p_note: note || null, p_not_handed: extra.notHanded || null, p_handed_msisdns: extra.handedList || null });
    setBusy(false);
    if (error) { flash(errMsg(error), "err"); return; }
    kickEmail(supabase);
    flash(action === "approve" ? "Disetujui. BAST terbit dan dikirim lewat email." : action === "reject" ? "Ditolak. TL akan menghitung ulang." : `Selisih ditandai (${data.handed} diserahkan). Menunggu persetujuan TL.`);
    setOpen(null); load();
  };
  const uploadHanded = async (f) => {
    if (!f) return;
    const aoa = await readSheet(f);
    const list = aoa.slice(1).map((r) => String(r[0] || "").trim()).filter((v) => MSISDN_RE.test(v));
    const set = new Set(list);
    setNotHanded(new Set(items.filter((x) => !set.has(x.msisdn)).map((x) => x.id)));
    flash(`${list.length} MSISDN diserahkan terbaca dari file. ${items.filter((x) => !set.has(x.msisdn)).length} ditandai tidak diserahkan — periksa lalu kirim.`);
    if (fileRef.current) fileRef.current.value = "";
  };
  const LBL = { awaiting_sender: ["Menunggu persetujuan Anda", t.amber], awaiting_tl: ["Menunggu TL menghitung ulang", t.mid], awaiting_tl_ack: ["Menunggu TL menyetujui tanda selisih", t.blue] };
  if (!list) return <Box t={t}><Spin t={t} /> Memuat…</Box>;
  const handedCount = items.length - notHanded.size;
  return (
    <>
      <Note t={t}>TL menghitung kartu fisik lalu mengirim jumlahnya. BAST hanya terbit setelah Anda dan TL sama-sama setuju. Bila jumlah berbeda, tandai MSISDN yang tidak diserahkan.</Note>
      <Box t={t}>
        <H t={t} right={<Btn t={t} kind="ghost" onClick={load}><RefreshCw size={14} /></Btn>}>Serah terima berjalan ({list.length})</H>
        {list.length === 0 ? <div style={{ fontSize: 13, color: t.lo }}>Tidak ada serah terima yang menunggu.</div> :
          <Table t={t} head={["TL", "MDI / Branch", "Whitelist", "Hitungan TL", "Putaran", "Status", ""]} rows={list.map((h) => [
            `${h.tl?.full_name} (${h.tl?.sales_code}) · ${h.tl?.city || ""}`, `${h.mdi} · ${h.branch}`, h.expected_count,
            <b key="c" style={{ color: h.tl_count !== h.expected_count ? t.red : t.green }}>{h.tl_count ?? "-"}</b>, h.round,
            <span key="s" style={{ color: LBL[h.status]?.[1], fontWeight: 700 }}>{LBL[h.status]?.[0]}</span>,
            h.status === "awaiting_sender" ? <Btn key="b" t={t} small onClick={() => openH(h)}>Tinjau</Btn> : <Btn key="b" t={t} small kind="ghost" onClick={() => openH(h)}>Detail</Btn>])} />}
      </Box>
      {open && (
        <Modal t={t} title={`Serah terima ke ${open.tl?.full_name}`} onClose={() => setOpen(null)} width={720}>
          <div style={{ display: "flex", gap: 10, marginBottom: 12 }}>
            <Kpi t={t} label="Whitelist" value={open.expected_count} /><Kpi t={t} label="Dihitung TL" value={open.tl_count} color={open.tl_count !== open.expected_count ? t.red : t.green} />
            <Kpi t={t} label="Ditandai diserahkan" value={handedCount} color={handedCount === open.tl_count ? t.green : t.amber} />
          </div>
          {(open.log || []).length > 0 && <div style={{ fontSize: 12, color: t.mid, marginBottom: 10 }}>{(open.log || []).sort((a, b) => a.at.localeCompare(b.at)).map((l, i) => <div key={i}>{fmtDT(l.at)} · putaran {l.round} · {l.action} {l.count != null ? `(${l.count})` : ""} {l.note ? `— ${l.note}` : ""}</div>)}</div>}
          {open.status === "awaiting_sender" ? <>
            {open.tl_count === open.expected_count ? <Note t={t} tone="ok">Jumlah sesuai. Setujui untuk menerbitkan BAST.</Note>
              : <Note t={t} tone="warn">Jumlah berbeda {open.expected_count - open.tl_count} kartu. Hapus centang MSISDN yang tidak diserahkan sampai jumlahnya sama dengan hitungan TL, atau unggah daftar MSISDN yang benar-benar diserahkan.</Note>}
            {open.tl_count !== open.expected_count && <>
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <Inp t={t} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari MSISDN" style={{ flex: 1 }} />
                <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: "none" }} onChange={(e) => uploadHanded(e.target.files?.[0])} />
                <Btn t={t} kind="ghost" onClick={() => fileRef.current?.click()}><Upload size={14} /> Unggah daftar diserahkan</Btn>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: 6, maxHeight: 300, overflow: "auto", border: `1px solid ${t.line}`, borderRadius: 10, padding: 10, marginBottom: 12 }}>
                {items.filter((x) => !q || x.msisdn.includes(q)).map((x) => (
                  <label key={x.id} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, color: notHanded.has(x.id) ? t.red : t.hi, fontWeight: notHanded.has(x.id) ? 700 : 500 }}>
                    <input type="checkbox" checked={!notHanded.has(x.id)} onChange={(e) => setNotHanded((s) => { const n = new Set(s); e.target.checked ? n.delete(x.id) : n.add(x.id); return n; })} />{x.msisdn}
                  </label>))}
              </div>
            </>}
            <Inp t={t} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan untuk TL (wajib bila menolak)" style={{ width: "100%", marginBottom: 12 }} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Btn t={t} kind="danger" onClick={() => respond("reject")} disabled={busy}>Tolak, minta hitung ulang</Btn>
              {open.tl_count === open.expected_count
                ? <Btn t={t} kind="green" onClick={() => respond("approve")} disabled={busy}><Check size={14} /> Setuju, terbitkan BAST</Btn>
                : <Btn t={t} onClick={() => respond("mark", { notHanded: [...notHanded] })} disabled={busy || handedCount !== open.tl_count}><Check size={14} /> Kirim tanda selisih ke TL</Btn>}
            </div>
          </> : <div style={{ fontSize: 13, color: t.mid }}>{LBL[open.status]?.[0]}. {open.last_note ? `Catatan: ${open.last_note}` : ""}</div>}
        </Modal>
      )}
    </>
  );
}

/* ═══════════════════════════════ BAST ═══════════════════════════════════ */
function Bast({ t, program, isSPM, isUploader, profile, flash }) {
  const [list, setList] = useState(null);
  const [q, setQ] = useState("");
  const [verif, setVerif] = useState(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from("dtu_bast").select("*, tl:dtu_person(full_name,sales_code,city)").eq("program_id", program.id).order("created_at", { ascending: false }).limit(1000);
    setList(data || []);
  }, [program.id]);
  useEffect(() => {
    load();
    const code = new URLSearchParams(window.location.search).get("dtu_bast");
    if (code) supabase.rpc("dtu_bast_doc", { p_verif: code }).then(({ data, error }) => setVerif(error ? { error: errMsg(error) } : data ? data : { error: "Kode tidak ditemukan" }));
  }, [load]);
  const dl = async (id) => { try { await downloadBastPdf(supabase, id); } catch (e) { flash(errMsg(e), "err"); } };
  const claim = async (b) => { if (!confirm(`Tandai klaim diajukan untuk BAST ${b.number} (${b.handed_count} kartu)?`)) return; const { error } = await supabase.rpc("dtu_claim", { p_bast: b.id }); if (error) flash(errMsg(error), "err"); else { flash("Klaim ditandai diajukan"); load(); } };
  const checkCode = async () => { const { data, error } = await supabase.rpc("dtu_bast_doc", { p_verif: q.trim() }); setVerif(error ? { error: errMsg(error) } : data || { error: "Kode tidak ditemukan" }); };
  if (!list) return <Box t={t}><Spin t={t} /> Memuat…</Box>;
  const shown = list.filter((b) => !q || `${b.number} ${b.verif_code} ${b.mdi} ${b.tl?.full_name}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Box t={t}>
      <H t={t} right={<div style={{ display: "flex", gap: 8 }}><Inp t={t} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nomor, kode verifikasi, MDI, TL" style={{ width: 290 }} /><Btn t={t} kind="ghost" onClick={checkCode}>Cek kode</Btn></div>}>BAST & Klaim ({list.length})</H>
      {verif && <Note t={t} tone={verif.error ? "err" : "ok"}>{verif.error ? `Verifikasi gagal: ${verif.error}` : `Asli: BAST ${verif.bast.number} · ${verif.bast.mdi} → TL ${verif.tl?.full_name} · ${verif.bast.handed_count}/${verif.bast.expected_count} kartu · ${fmtDT(verif.bast.created_at)}`}</Note>}
      <Table t={t} head={["Nomor", "Tanggal", "MDI / Branch", "TL", "Diserahkan", "Kode verifikasi", "Klaim", ""]} rows={shown.map((b) => [
        <b key="n">{b.number}</b>, fmtDT(b.created_at), `${b.mdi} · ${b.branch}`, `${b.tl?.full_name || b.tl_name} (${b.tl?.city || b.tl_city || ""})`,
        <span key="h" style={{ color: b.handed_count !== b.expected_count ? t.amber : t.hi }}>{b.handed_count}/{b.expected_count}</span>, b.verif_code,
        b.claim_at ? <span key="c" style={{ color: t.green, fontWeight: 700 }}>Diajukan {fmtDT(b.claim_at)}</span> : isUploader ? <Btn key="c" t={t} small kind="ghost" onClick={() => claim(b)}>Ajukan klaim</Btn> : "-",
        <Btn key="d" t={t} small kind="ghost" onClick={() => dl(b.id)}><FileDown size={13} /> PDF</Btn>])} />
    </Box>
  );
}

/* ═══════════════════════════════ MUTASI ═════════════════════════════════ */
function Mutasi({ t, program, isUploader, flash }) {
  const [list, setList] = useState(null);
  const [stock, setStock] = useState([]);
  const [sel, setSel] = useState(new Set());
  const [tls, setTls] = useState([]);
  const [tlQ, setTlQ] = useState("");
  const [tl, setTl] = useState(null);
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [{ data: tr }, { data: st }] = await Promise.all([
      supabase.from("dtu_transfer").select("*").eq("program_id", program.id).order("created_at", { ascending: false }).limit(500),
      supabase.from("dtu_msisdn").select("id,msisdn,mdi,branch,updated_at").eq("program_id", program.id).eq("status", "verified").is("tl_id", null).is("transfer_id", null).order("msisdn").limit(3000),
    ]);
    setList(tr || []); setStock(st || []); setSel(new Set());
  }, [program.id]);
  useEffect(() => {
    load();
    supabase.from("dtu_person").select("id,full_name,sales_code,city").eq("role", "tl").eq("status", "active").order("full_name").then(({ data }) => setTls(data || []));
  }, [load]);
  const incoming = (list || []).filter((x) => x.status === "awaiting" && x.to_type === "mdi" && x.initiated_side === "from");
  const openIn = async (x) => {
    const { data } = await supabase.from("dtu_transfer_item").select("msisdn_id, m:dtu_msisdn(msisdn)").eq("transfer_id", x.id);
    const items = (data || []).map((i) => ({ id: i.msisdn_id, msisdn: i.m?.msisdn })).sort((a, b) => a.msisdn.localeCompare(b.msisdn));
    setOpen({ x, items, rec: new Set(items.map((i) => i.id)) });
  };
  const respond = async (accept) => {
    setBusy(true);
    const { data, error } = await supabase.rpc("dtu_transfer_respond", { p_id: open.x.id, p_accept: accept, p_not_received: open.items.filter((i) => !open.rec.has(i.id)).map((i) => i.id), p_note: null });
    setBusy(false);
    if (error) { flash(errMsg(error), "err"); return; }
    flash(accept ? `BAST mutasi ${data.number} terbit · ${data.received} kartu kembali ke stok Partner` : "Mutasi ditolak");
    setOpen(null); load();
  };
  const assign = async () => {
    if (!tl || !sel.size) { flash("Pilih kartu dan TL tujuan", "err"); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc("dtu_assign_tl", { p_ids: [...sel], p_tl: tl.id });
    setBusy(false);
    if (error) { flash(errMsg(error), "err"); return; }
    flash(`${data} kartu dialokasikan ke ${tl.full_name}. TL mengambil kartu lalu BAST terbit seperti biasa.`); setTl(null); load();
  };
  const pdf = async (x) => { try { await downloadTransferPdf(supabase, x.id); } catch (e) { flash(errMsg(e), "err"); } };
  if (!list) return <Box t={t}><Spin t={t} /> Memuat…</Box>;
  const STL = { awaiting: ["Menunggu konfirmasi", t.amber], approved: ["BAST terbit", t.green], rejected: ["Ditolak", t.red], cancelled: ["Dibatalkan", t.lo] };
  const shown = list.filter((x) => !q || `${x.number} ${x.verif_code} ${x.from_label} ${x.to_label}`.toLowerCase().includes(q.toLowerCase()));
  const tlList = tls.filter((x) => !tlQ || `${x.full_name} ${x.sales_code} ${x.city}`.toLowerCase().includes(tlQ.toLowerCase())).slice(0, 60);
  return (
    <>
      <Note t={t}>Kartu bisa dipindah antar AE, TL, SM, dan dikembalikan ke Partner. Setiap mutasi yang selesai menerbitkan BAST mutasi. Kartu yang sudah terjual atau GA tidak bisa dipindah.</Note>
      {incoming.length > 0 && (
        <Box t={t} style={{ marginBottom: 16, borderColor: `${t.amber}66` }}>
          <H t={t}>Kartu dikembalikan ke Partner — perlu konfirmasi ({incoming.length})</H>
          <Table t={t} head={["Dari", "Partner / Branch", "Jumlah", "Alasan", "Waktu", ""]} rows={incoming.map((x) => [x.from_label, `${x.mdi} · ${x.branch}`, x.count_sent, `${x.reason}${x.note ? ` · ${x.note}` : ""}`, fmtDT(x.created_at), <Btn key="b" t={t} small onClick={() => openIn(x)}>Periksa</Btn>])} />
        </Box>
      )}
      {isUploader && (
        <Box t={t} style={{ marginBottom: 16 }}>
          <H t={t}>Stok kembali di Partner ({stock.length})</H>
          {stock.length === 0 ? <div style={{ fontSize: 13, color: t.lo }}>Tidak ada stok yang dikembalikan.</div> : <>
            <div style={{ fontSize: 13, color: t.mid, marginBottom: 10 }}>Pilih kartu, lalu tetapkan TL baru. TL akan mengambil kartu dan BAST terbit lewat alur serah terima biasa.</div>
            <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 14 }}>
              <div style={{ maxHeight: 300, overflow: "auto", border: `1px solid ${t.line}`, borderRadius: 10, padding: 10, display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(170px,1fr))", gap: 6, alignContent: "start" }}>
                <label style={{ gridColumn: "1/-1", fontSize: 13, fontWeight: 700, display: "flex", gap: 6 }}><input type="checkbox" checked={sel.size === stock.length} onChange={(e) => setSel(e.target.checked ? new Set(stock.map((s) => s.id)) : new Set())} /> Pilih semua ({sel.size}/{stock.length})</label>
                {stock.map((s) => <label key={s.id} style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={sel.has(s.id)} onChange={(e) => setSel((x) => { const n = new Set(x); e.target.checked ? n.add(s.id) : n.delete(s.id); return n; })} />{s.msisdn}<span style={{ color: t.lo, fontSize: 11 }}>{s.branch}</span></label>)}
              </div>
              <div>
                <Inp t={t} value={tlQ} onChange={(e) => setTlQ(e.target.value)} placeholder="Cari TL tujuan (nama, Sales Code, kota)" style={{ width: "100%" }} />
                <div style={{ maxHeight: 200, overflow: "auto", border: `1px solid ${t.line}`, borderRadius: 10, marginTop: 8 }}>
                  {tlList.map((x) => <div key={x.id} onClick={() => setTl(x)} style={{ padding: "8px 11px", fontSize: 13, cursor: "pointer", background: tl?.id === x.id ? `${t.brand}14` : "transparent", borderBottom: `1px solid ${t.line}` }}><b>{x.full_name}</b> <span style={{ color: t.mid }}>· {x.sales_code} · {x.city}</span></div>)}
                </div>
                <Btn t={t} onClick={assign} disabled={busy || !tl || !sel.size} style={{ marginTop: 10, width: "100%", justifyContent: "center" }}>{busy ? <Spin t={t} /> : <Check size={14} />} Alokasikan {sel.size} kartu{tl ? ` ke ${tl.full_name}` : ""}</Btn>
              </div>
            </div>
          </>}
        </Box>
      )}
      <Box t={t}>
        <H t={t} right={<div style={{ display: "flex", gap: 8 }}><Inp t={t} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nomor, kode MUT-, nama" style={{ width: 260 }} /><Btn t={t} kind="ghost" onClick={load}><RefreshCw size={14} /></Btn></div>}>Riwayat mutasi ({list.length})</H>
        <Table t={t} head={["Nomor", "Waktu", "Dari", "Kepada", "Kartu", "Alasan", "Status", ""]} rows={shown.map((x) => [x.number || "—", fmtDT(x.updated_at), x.from_label + (x.giver_absent ? " (tanpa konfirmasi)" : ""), x.to_label, `${x.count_received ?? "-"}/${x.count_sent}`, x.reason,
          <span key="s" style={{ color: STL[x.status][1], fontWeight: 700 }}>{STL[x.status][0]}</span>,
          x.status === "approved" ? <Btn key="p" t={t} small kind="ghost" onClick={() => pdf(x)}><FileDown size={13} /> PDF</Btn> : ""])} />
      </Box>
      {open && (
        <Modal t={t} title={`Terima kartu dari ${open.x.from_label}`} onClose={() => setOpen(null)} width={680}>
          <Note t={t} tone="warn">Hapus centang kartu yang tidak benar-benar diterima Partner. Kartu itu tetap tercatat pada pengirim.</Note>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: 6, maxHeight: 300, overflow: "auto", border: `1px solid ${t.line}`, borderRadius: 10, padding: 10, marginBottom: 12 }}>
            {open.items.map((i) => <label key={i.id} style={{ fontSize: 13, display: "flex", gap: 6, color: open.rec.has(i.id) ? t.hi : t.red, fontWeight: open.rec.has(i.id) ? 500 : 700 }}><input type="checkbox" checked={open.rec.has(i.id)} onChange={(e) => setOpen((o) => { const n = new Set(o.rec); e.target.checked ? n.add(i.id) : n.delete(i.id); return { ...o, rec: n }; })} />{i.msisdn}</label>)}
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Btn t={t} kind="danger" onClick={() => respond(false)} disabled={busy}>Tolak</Btn>
            <Btn t={t} kind="green" onClick={() => respond(true)} disabled={busy || !open.rec.size}><Check size={14} /> Terima {open.rec.size} kartu & terbitkan BAST</Btn>
          </div>
        </Modal>
      )}
    </>
  );
}

/* ═════════════════════════════ GA & USAGE ═══════════════════════════════ */
function GaUpload({ t, program, flash }) {
  const [hist, setHist] = useState([]);
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState(null);
  const [dataDate, setDataDate] = useState(() => new Date(Date.now() + 7 * 3600e3 - 864e5).toISOString().slice(0, 10));
  const fileRef = useRef(null);
  const load = useCallback(async () => { const { data } = await supabase.from("dtu_ga_upload").select("*").eq("program_id", program.id).order("uploaded_at", { ascending: false }).limit(30); setHist(data || []); }, [program.id]);
  useEffect(() => { load(); }, [load]);
  const template = () => saveXlsx(async (wb) => {
    const ws = wb.addWorksheet("GA Usage"); ws.getColumn(1).numFmt = "@"; ws.getColumn(2).numFmt = "@";
    ws.addRow(["MSISDN", "Tanggal GA (YYYY-MM-DD)", "Usage"]).eachCell(hdrFill);
    ws.addRow(["6281234567890", "2026-12-12", "5000"]).font = { italic: true, color: { argb: "FF808080" } };
    ws.getCell("D2").value = "<- CONTOH, diabaikan sistem"; ws.getCell("D2").font = { italic: true, color: { argb: "FF808080" } };
    ws.columns.forEach((c) => { c.width = 24; });
  }, "Template GA dan Usage DTU.xlsx");
  const exportDelivered = async () => {
    const rows = [];
    for (let from = 0; ; from += 1000) { const { data } = await supabase.from("dtu_msisdn").select("msisdn,ga_date,usage,delivered_at").eq("program_id", program.id).in("status", ["delivered", "ga", "usage"]).range(from, from + 999); rows.push(...(data || [])); if (!data || data.length < 1000) break; }
    await saveXlsx(async (wb) => { const ws = wb.addWorksheet("GA Usage"); ws.addRow(["MSISDN", "Tanggal GA (YYYY-MM-DD)", "Usage", "Tgl Delivery"]).eachCell(hdrFill); ws.addRow(["6281234567890", "2026-12-12", "5000", "CONTOH"]).font = { italic: true, color: { argb: "FF808080" } }; rows.forEach((r) => ws.addRow([r.msisdn, r.ga_date || "", r.usage ?? "", (r.delivered_at || "").slice(0, 10)])); ws.columns.forEach((c) => { c.width = 22; }); }, `MSISDN Delivered ${today()}.xlsx`);
  };
  const toDate = (v) => {
    const s = String(v || "").trim(); if (!s) return "";
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/); if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
    if (/^\d{5}$/.test(s)) return new Date(Math.round((Number(s) - 25569) * 864e5)).toISOString().slice(0, 10);
    return "";
  };
  const onFile = async (f) => {
    if (!f) return;
    setBusy(true);
    try {
      const aoa = await readSheet(f);
      const rows = aoa.slice(1).filter((r) => String(r[0] || "").trim() && String(r[0]).trim() !== "6281234567890")
        .map((r) => ({ msisdn: String(r[0]).trim(), ga_date: toDate(r[1]), usage: String(r[2] ?? "").replace(/[^\d.]/g, "") }));
      let up = null; const total = rows.length;
      for (let i = 0; i < rows.length; i += 1000) {
        setProg({ done: i, total });
        const last = i + 1000 >= rows.length;
        const { data, error } = await supabase.rpc("dtu_ga_apply", { p_program: program.id, p_upload: up, p_data_date: dataDate, p_file_name: f.name, p_rows: rows.slice(i, i + 1000), p_final: last });
        if (error) throw error; up = data.id;
        if (last) { flash(`${data.n_matched} cocok dari ${data.n_rows} baris · ${data.n_ga} GA baru · ${data.n_usage} usage · ${data.n_ga_before_delivery} GA sebelum delivery`); kickEmail(supabase); }
      }
    } catch (e) { flash(errMsg(e), "err"); }
    setProg(null); setBusy(false); load(); if (fileRef.current) fileRef.current.value = "";
  };
  return (
    <>
      <Box t={t} style={{ marginBottom: 16 }}>
        <H t={t} right={<div style={{ display: "flex", gap: 8 }}><Btn t={t} kind="ghost" onClick={template}><Download size={14} /> Template</Btn><Btn t={t} kind="ghost" onClick={exportDelivered}><Download size={14} /> Export MSISDN delivered</Btn></div>}>Upload GA & usage (data D-1)</H>
        <Note t={t}>Kolom: MSISDN (format 62), Tanggal GA, Usage. File dicocokkan dengan semua MSISDN program, sehingga kartu yang GA sebelum delivery ikut terdeteksi dan otomatis diretur. Status Usage bila usage di atas 0.</Note>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>Tanggal data</span><Inp t={t} type="date" value={dataDate} onChange={(e) => setDataDate(e.target.value)} />
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: "none" }} onChange={(e) => onFile(e.target.files?.[0])} />
          <Btn t={t} onClick={() => fileRef.current?.click()} disabled={busy}>{busy ? <Spin t={t} /> : <Upload size={14} />} Unggah file GA</Btn>
          {prog && <span style={{ fontSize: 13, color: t.mid }}>{prog.done.toLocaleString("id-ID")} / {prog.total.toLocaleString("id-ID")} baris…</span>}
        </div>
      </Box>
      <Box t={t}>
        <H t={t}>Riwayat upload</H>
        <Table t={t} head={["Waktu", "Tanggal data", "File", "Baris", "Cocok", "GA baru", "Usage", "GA sebelum delivery"]} rows={hist.map((h) => [fmtDT(h.uploaded_at), h.data_date, h.file_name, h.n_rows, h.n_matched, h.n_ga, h.n_usage, <span key="x" style={{ color: h.n_ga_before_delivery ? t.red : t.hi, fontWeight: 700 }}>{h.n_ga_before_delivery}</span>])} />
      </Box>
    </>
  );
}

/* ═════════════════════════════ DAILY REPORT ═════════════════════════════ */
function DailyReport({ t, d, program, flash }) {
  const [data, setData] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    (async () => {
      const [{ data: c }, { data: tl }, { data: tot }] = await Promise.all([
        supabase.rpc("dtu_stats", { p_program: program.id, p_group: "city" }),
        supabase.rpc("dtu_stats", { p_program: program.id, p_group: "tl" }),
        supabase.rpc("dtu_stats", { p_program: program.id, p_group: "status" }),
      ]);
      const pack = (rows) => { const o = {}; (rows || []).forEach((r) => { (o[r.k || "-"] ||= {})[r.status] = Number(r.n); }); return o; };
      const T = {}; (tot || []).forEach((r) => { T[r.status] = (T[r.status] || 0) + Number(r.n); });
      setData({ city: pack(c), tl: pack(tl), T });
    })();
  }, [program.id]);
  const png = async () => {
    try {
      const html2canvas = (await import("html2canvas")).default;
      const canvas = await html2canvas(ref.current, { backgroundColor: "#FFFFFF", scale: 2 });
      const a = document.createElement("a"); a.href = canvas.toDataURL("image/png"); a.download = `Daily Report DTU ${today()}.png`; a.click();
    } catch (e) { flash(errMsg(e), "err"); }
  };
  const pdf = async () => {
    try {
      const html2canvas = (await import("html2canvas")).default; const { PDFDocument } = await import("pdf-lib");
      const canvas = await html2canvas(ref.current, { backgroundColor: "#FFFFFF", scale: 2 });
      const doc = await PDFDocument.create(); const img = await doc.embedPng(canvas.toDataURL("image/png"));
      const w = 595, h = (img.height / img.width) * w; const page = doc.addPage([w, Math.max(h, 400)]); page.drawImage(img, { x: 0, y: Math.max(h, 400) - h, width: w, height: h });
      const url = URL.createObjectURL(new Blob([await doc.save()], { type: "application/pdf" })); const a = document.createElement("a"); a.href = url; a.download = `Daily Report DTU ${today()}.pdf`; a.click();
    } catch (e) { flash(errMsg(e), "err"); }
  };
  if (!data) return <Box t={t}><Spin t={t} /> Memuat…</Box>;
  const dist = (o) => (o.delivered || 0) + (o.ga || 0) + (o.usage || 0); const ga = (o) => (o.ga || 0) + (o.usage || 0);
  const L = mk(false);
  const rowsOf = (o) => Object.entries(o).sort((a, b) => dist(b[1]) - dist(a[1])).map(([k, v]) => [k, v.bast || 0, v.di_ae || 0, dist(v), ga(v), v.usage || 0, dist(v) ? `${Math.round((ga(v) / dist(v)) * 100)}%` : "-"]);
  return (
    <>
      <div style={{ display: "flex", gap: 8, marginBottom: 12, justifyContent: "flex-end" }}>
        <Btn t={t} kind="ghost" onClick={png}><Download size={14} /> Unduh PNG (untuk WA)</Btn>
        <Btn t={t} kind="ghost" onClick={pdf}><FileDown size={14} /> Unduh PDF</Btn>
      </div>
      <div ref={ref} style={{ background: "#fff", color: "#1A1A1D", padding: 24, borderRadius: 14, border: `1px solid ${t.line}` }}>
        <div style={{ height: 5, background: "linear-gradient(90deg,#ED1C24,#C6168D)", borderRadius: 4, marginBottom: 14 }} />
        <div style={{ fontSize: 12, fontWeight: 700, color: "#C6168D" }}>DAILY REPORT · DTU VANITY NUMBER</div>
        <div style={{ fontSize: 20, fontWeight: 800 }}>{program.name}</div>
        <div style={{ fontSize: 13, color: "#5A5A68", marginBottom: 14 }}>Per {new Date().toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · data GA s.d. D-1</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
          {[["TL", data.T.bast], ["AE", data.T.di_ae], ["Delivered", dist(data.T)], ["GA", ga(data.T)], ["Usage", data.T.usage], ["Retur", data.T.retur]].map(([k, v]) => <Kpi key={k} t={L} label={k} value={v || 0} />)}
        </div>
        <div style={{ fontSize: 14, fontWeight: 800, margin: "6px 0 8px" }}>Per kota</div>
        <Table t={L} maxH={9999} head={["Kota", "TL", "AE", "Delivered", "GA", "Usage", "Delivered→GA"]} rows={rowsOf(data.city)} />
        <div style={{ fontSize: 14, fontWeight: 800, margin: "16px 0 8px" }}>Per TL</div>
        <Table t={L} maxH={9999} head={["Nama TL", "TL", "AE", "Delivered", "GA", "Usage", "Delivered→GA"]} rows={rowsOf(data.tl)} />
      </div>
    </>
  );
}

/* ═════════════════════════════════ ROSTER ═══════════════════════════════ */
function Roster({ t, flash, link }) {
  const [pm, setPm] = useState(null); // { edit } untuk tambah/ubah TL & AE
  const [rhc, setRhc] = useState([]); // kontak email RH
  const [preview, setPreview] = useState(null);
  const [rows, setRows] = useState(null);
  const [fileName, setFileName] = useState("");
  const [mode, setMode] = useState("upsert");
  const [busy, setBusy] = useState(false);
  const [people, setPeople] = useState([]);
  const [q, setQ] = useState("");
  const [uploads, setUploads] = useState([]);
  const fileRef = useRef(null);
  const [syncedAt, setSyncedAt] = useState(null);
  const [live, setLive] = useState(false);
  const [flashIds, setFlashIds] = useState(() => new Set());
  const [dl, setDl] = useState(false);
  const load = useCallback(async () => {
    const [{ data: p, error }, { data: u }, { data: rc }] = await Promise.all([
      supabase.from("dtu_person").select("*, tl:tl_id(full_name, sales_code)").order("role", { ascending: false }).order("full_name").limit(10000),
      supabase.from("dtu_roster_upload").select("*").order("uploaded_at", { ascending: false }).limit(10),
      supabase.from("dtu_rh_contact").select("*"),
    ]);
    if (error) { flash(errMsg(error), "err"); return; }
    setPeople(p || []); setUploads(u || []); setRhc(rc || []); setSyncedAt(new Date());
  }, [flash]);
  // Sinkron dengan perubahan dari HP (TL tambah/ubah/nonaktifkan AE, AE login, hapus akun):
  // realtime Supabase, ditambah muat ulang saat tab kembali aktif dan cadangan tiap 60 detik.
  useEffect(() => {
    load();
    let timer = null;
    const soon = (id) => {
      if (id) setFlashIds((s) => new Set(s).add(id));
      clearTimeout(timer); timer = setTimeout(load, 600);
    };
    const ch = supabase.channel("dtu-roster-dashboard")
      .on("postgres_changes", { event: "*", schema: "public", table: "dtu_person" }, (e) => soon(e.new?.id))
      .on("postgres_changes", { event: "*", schema: "public", table: "dtu_roster_upload" }, () => soon())
      .on("postgres_changes", { event: "*", schema: "public", table: "dtu_rh_contact" }, () => soon())
      .subscribe((st) => setLive(st === "SUBSCRIBED"));
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    const poll = setInterval(() => { if (document.visibilityState === "visible") load(); }, 60000);
    return () => { clearTimeout(timer); clearInterval(poll); document.removeEventListener("visibilitychange", onVis); supabase.removeChannel(ch); };
  }, [load]);
  useEffect(() => { if (!flashIds.size) return; const x = setTimeout(() => setFlashIds(new Set()), 6000); return () => clearTimeout(x); }, [flashIds]);
  const download = async () => {
    setDl(true);
    try {
      const { data: hist } = await supabase.from("dtu_person_history").select("*").order("at", { ascending: false }).limit(10000);
      const byId = Object.fromEntries(people.map((p) => [p.id, p]));
      const smEmail = (n) => (n && people.find((x) => x.role === "sm" && x.full_name.trim().toUpperCase() === n.trim().toUpperCase())?.email) || "";
      const rhEmail = (n) => (n && rhc.find((x) => x.name === n.trim().toUpperCase())?.email) || "";
      const stamp = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
      await saveXlsx(async (wb) => {
        const ws = wb.addWorksheet("Roster");
        ws.columns = [
          ["Sales Code", 16], ["Nama", 28], ["Peran", 8], ["Sales Code TL", 16], ["Nama TL", 26], ["SM", 24], ["Email SM", 28], ["RH", 20], ["Email RH", 28], ["Kota", 16],
          ["Email (login)", 30], ["No. HP", 16], ["Agency", 18], ["Login", 9], ["Pertama login", 18], ["Sumber", 13], ["Status", 10], ["Dibuat", 18], ["Terakhir diubah", 18],
        ].map(([header, width]) => ({ header, width }));
        const roleOrder = { sm: 0, tl: 1, ae: 2 };
        [...people].sort((a, b) => (roleOrder[a.role] - roleOrder[b.role]) || String(a.full_name).localeCompare(String(b.full_name))).forEach((p) => {
          const r = ws.addRow([p.sales_code, p.full_name, p.role.toUpperCase(), p.tl?.sales_code || "", p.tl?.full_name || "", p.sm || (p.role === "sm" ? p.full_name : ""), smEmail(p.role === "sm" ? p.full_name : p.sm), p.rh || "", rhEmail(p.rh), p.city || "",
            p.email || "", p.phone || "", p.agency || "", p.linked_at ? "Sudah" : "Belum", p.linked_at ? fmtDT(p.linked_at) : "", p.source === "tl" ? "Ditambah TL" : "Upload",
            p.status === "active" ? "Aktif" : "Nonaktif", fmtDT(p.created_at), fmtDT(p.updated_at)]);
          if (p.status !== "active") r.font = { color: { argb: "FF9CA3AF" } };
        });
        ws.getRow(1).eachCell(hdrFill); ws.views = [{ state: "frozen", ySplit: 1 }]; ws.autoFilter = { from: "A1", to: "S1" };
        const h = wb.addWorksheet("Riwayat Perubahan");
        h.columns = [["Waktu", 18], ["Sales Code", 16], ["Nama", 30], ["Kolom", 14], ["Sebelum", 28], ["Sesudah", 28], ["Diubah oleh", 26], ["Sumber", 12]].map(([header, width]) => ({ header, width }));
        (hist || []).forEach((x) => { const p = byId[x.person_id]; h.addRow([fmtDT(x.at), p?.sales_code || "", p?.full_name || x.person_label || "(akun dihapus)", x.field, x.old_value || "", x.new_value || "", x.changed_by_label || "", x.source || ""]); });
        h.getRow(1).eachCell(hdrFill); h.views = [{ state: "frozen", ySplit: 1 }];
        const info = wb.addWorksheet("Info");
        info.addRows([["Diunduh", `${stamp} WIB`], ["TL aktif", people.filter((p) => p.role === "tl" && p.status === "active").length], ["AE aktif", people.filter((p) => p.role === "ae" && p.status === "active").length], ["SM", people.filter((p) => p.role === "sm").length], ["Sudah login", people.filter((p) => p.linked_at).length]]);
        info.getColumn(1).width = 16; info.getColumn(1).font = { bold: true }; info.getColumn(2).width = 24;
      }, `DTU_Roster_${stamp.slice(0, 10)}.xlsx`);
    } catch (e) { flash(errMsg(e), "err"); }
    setDl(false);
  };
  const onFile = async (f) => {
    if (!f) return;
    setBusy(true); setFileName(f.name);
    try {
      const aoa = await readSheet(f, { sheetName: "Data Sales Active" });
      const hi = aoa.findIndex((r) => r.some((c) => String(c).trim() === "Sales Code Update"));
      if (hi < 0) throw new Error('Header "Sales Code Update" tidak ditemukan di sheet "Data Sales Active"');
      const head = aoa[hi].map((c) => String(c).trim());
      const col = (name) => head.indexOf(name);
      const C = { code: col("Sales Code Update"), name: col("Nama Sales"), tl: col("TL"), sm: col("SM"), rh: col("RH"), status: col("Status"), city: col("City Mapping") >= 0 ? col("City Mapping") : col("City"), ket: col("Ket"), email: col("Email1"), phone: col("Mobile_Phone Leads"), agency: col("Agency") };
      const list = aoa.slice(hi + 1).filter((r) => String(r[C.name] || "").trim()).map((r) => ({
        sales_code: String(r[C.code] || "").trim(), full_name: String(r[C.name] || "").trim(), tl_name: String(r[C.tl] || "").trim(), sm: String(r[C.sm] || "").trim(), rh: String(r[C.rh] || "").trim(),
        status: String(r[C.status] || "Active").trim(), city: String(r[C.city] || "").trim(), ket: String(r[C.ket] || "").trim(), email: String(r[C.email] || "").trim(), phone: C.phone >= 0 ? String(r[C.phone] || "").trim() : "", agency: String(r[C.agency] || "").trim(),
      }));
      setRows(list);
      const { data, error } = await supabase.rpc("dtu_roster_import", { p_rows: list, p_mode: mode, p_dry_run: true, p_file_name: f.name });
      if (error) throw error; setPreview(data);
    } catch (e) { flash(errMsg(e), "err"); }
    setBusy(false); if (fileRef.current) fileRef.current.value = "";
  };
  const rerun = async (m) => { setMode(m); if (!rows) return; const { data } = await supabase.rpc("dtu_roster_import", { p_rows: rows, p_mode: m, p_dry_run: true, p_file_name: fileName }); setPreview(data); };
  const commit = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc("dtu_roster_import", { p_rows: rows, p_mode: mode, p_dry_run: false, p_file_name: fileName });
    setBusy(false);
    if (error) { flash(errMsg(error), "err"); return; }
    flash(`Roster tersimpan: ${data.new} baru, ${data.changed} berubah, ${data.moved} pindah TL, ${data.inactive} dinonaktifkan, ${data.error} error dilewati`);
    setPreview(null); setRows(null); load();
  };
  const shown = people.filter((p) => p.role !== "sm" && (!q || `${p.full_name} ${p.sales_code} ${p.email} ${p.city}`.toLowerCase().includes(q.toLowerCase())));
  const previewAs = (id) => window.open(`/dtu?admin_preview=${id}`, "_blank", "noopener");
  const [del, setDel] = useState(null);
  const askDelete = async (p) => {
    const { data, error } = await supabase.rpc("dtu_person_delete_check", { p_id: p.id });
    if (error) { flash(errMsg(error), "err"); return; }
    setDel({ p, c: data || {}, pull: true });
  };
  const doDelete = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc("dtu_delete_person", { p_id: del.p.id, p_pull_back: del.pull, p_reason: "Dihapus SPM" });
    setBusy(false);
    if (error) { flash(errMsg(error), "err"); return; }
    flash(`${del.p.full_name} dihapus permanen. Riwayat ${data.progress_kept} kartu tetap tersimpan${data.pulled_back ? `, ${data.pulled_back} kartu kembali ke stok TL` : ""}.`);
    setDel(null); load();
  };
  const A = { new: ["Baru", t.green], changed: ["Berubah", t.blue], moved: ["Pindah TL", t.amber], error: ["Error", t.red] };
  return (
    <>
      <Box t={t} style={{ marginBottom: 16 }}>
        <H t={t} right={<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {link && <Btn t={t} kind="ghost" onClick={link.onClick}><ArrowLeftRight size={14} /> {link.label.replace("Buka di ", "")}</Btn>}
          <Btn t={t} kind="ghost" onClick={() => setPm({ edit: null })}><Plus size={14} /> Tambah</Btn>
          <input ref={fileRef} type="file" accept=".xlsx" style={{ display: "none" }} onChange={(e) => onFile(e.target.files?.[0])} />
          <MenuBtn t={t} busy={busy} icon={<Upload size={14} />} label="Master Sales" items={[
            { icon: <Upload size={15} />, label: "Unggah file", sub: "Excel .xlsx · sheet «Data Sales Active»", onClick: () => fileRef.current?.click() },
            { icon: <Download size={15} />, label: "Download template", sub: "Format kolom + contoh pengisian", onClick: downloadRosterTemplate },
          ]} />
        </div>}>Mapping TL, AE & SM</H>
        <div style={{ fontSize: 12.5, color: t.mid, marginTop: -4, marginBottom: 4 }}>Sumber: sheet «Data Sales Active» · identitas = Sales Code · email untuk login. Tersinkron dengan {link?.label?.includes("User") ? "User Management" : "menu DTU"}.</div>
        {preview && <>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
            <Kpi t={t} label="Baris di file" value={preview.total} /><Kpi t={t} label="Baru" value={preview.new} color={t.green} /><Kpi t={t} label="Berubah" value={preview.changed} color={t.blue} />
            <Kpi t={t} label="Pindah TL" value={preview.moved} color={t.amber} /><Kpi t={t} label="Dinonaktifkan" value={preview.inactive} /><Kpi t={t} label="Error (dilewati)" value={preview.error} color={t.red} />
          </div>
          <div style={{ display: "flex", gap: 14, alignItems: "center", marginBottom: 10, fontSize: 13 }}>
            <label><input type="radio" checked={mode === "upsert"} onChange={() => rerun("upsert")} /> Tambah/ubah saja</label>
            <label><input type="radio" checked={mode === "replace"} onChange={() => rerun("replace")} /> Ganti total (nonaktifkan yang tidak ada di file)</label>
          </div>
          {preview.rows?.length > 0 && <Table t={t} maxH={320} head={["Baris", "Sales Code", "Nama", "Peran", "TL", "Kota", "Perubahan", "Masalah"]} rowStyle={(i) => preview.rows[i].action === "error" ? { background: t.redRow } : undefined}
            rows={preview.rows.map((r) => [r.rn, r.sales_code, r.full_name, r.role.toUpperCase(), r.tl_name, r.city, <span key="a" style={{ color: A[r.action]?.[1], fontWeight: 700 }}>{A[r.action]?.[0]}</span>, (r.errors || []).join("; ")])} />}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
            <Btn t={t} kind="ghost" onClick={() => setPreview(null)}>Batal</Btn>
            <Btn t={t} onClick={commit} disabled={busy}>{busy ? <Spin t={t} /> : <Check size={14} />} Simpan roster</Btn>
          </div>
        </>}
        {uploads.length > 0 && <div style={{ fontSize: 12, color: t.mid, marginTop: 12 }}>Upload terakhir: {uploads.slice(0, 3).map((u) => `${fmtDT(u.uploaded_at)} (${u.n_new} baru, ${u.n_changed} ubah, ${u.n_moved} pindah)`).join(" · ")}</div>}
      </Box>
      <SmPanel t={t} people={people} reload={load} flash={flash} previewAs={previewAs} onDelete={askDelete} />
      <Box t={t}>
        <H t={t} right={<div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span title={live ? "Perubahan dari HP langsung muncul di sini" : "Sinkron otomatis tiap 60 detik"} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 700, color: live ? t.green : t.mid, padding: "0 10px", height: 32, borderRadius: 99, background: live ? `${t.green}14` : t.sub }}>
            <span style={{ width: 7, height: 7, borderRadius: 99, background: live ? t.green : t.lo, boxShadow: live ? `0 0 0 3px ${t.green}33` : "none" }} />{live ? "Live" : "Sinkron"}{syncedAt ? ` · ${syncedAt.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : ""}
          </span>
          <Btn t={t} kind="ghost" onClick={load}><RefreshCw size={14} /></Btn>
          <Inp t={t} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama, Sales Code, kota" style={{ width: 230 }} />
          <Btn t={t} kind="ghost" onClick={download} disabled={dl || !people.length}>{dl ? <Spin t={t} /> : <Download size={14} />} Excel</Btn>
        </div>}>Roster <span style={{ fontWeight: 600, color: t.mid, fontSize: 13.5 }}>· {people.filter((p) => p.role === "tl" && p.status === "active").length} TL · {people.filter((p) => p.role === "ae" && p.status === "active").length} AE aktif</span></H>
        <Table t={t} empty={q ? "Tidak ada yang cocok dengan pencarian." : "Belum ada data roster."} rowStyle={(i) => flashIds.has(shown[i]?.id) ? { background: `${t.amber}1F`, transition: "background .6s" } : undefined}
          head={["Sales Code", "Nama", "Peran", "TL", "SM", "Kota", "Email", "Login", "Sumber", "Status", "Diubah", ""]} rows={shown.slice(0, 1000).map((p) => [p.sales_code, p.full_name, p.role.toUpperCase(), p.tl?.full_name || "-", p.sm || "-", p.city || "-", p.email || "-",
          p.linked_at ? <span key="l" style={{ color: t.green }}>Sudah</span> : <span key="l" style={{ color: t.lo }}>Belum</span>, p.source === "tl" ? "Ditambah TL" : "Upload", p.status === "active" ? "Aktif" : <span key="s" style={{ color: t.red }}>Nonaktif</span>,
          <span key="u" style={{ fontSize: 12, color: t.mid, whiteSpace: "nowrap" }}>{fmtDT(p.updated_at)}</span>,
          <div key="p" style={{ display: "flex", gap: 6 }}><Btn t={t} small kind="ghost" onClick={() => setPm({ edit: p })}><UserCog size={13} /> Ubah</Btn><Btn t={t} small kind="ghost" onClick={() => previewAs(p.id)}><Eye size={13} /> Pratinjau</Btn><Btn t={t} small kind="danger" onClick={() => askDelete(p)}><Trash2 size={13} /></Btn></div>])} />
        {del && <DeleteModal t={t} d={del} setD={setDel} busy={busy} onConfirm={doDelete} />}
        {pm && <PersonModal t={t} people={people} rhContacts={rhc} edit={pm.edit} flash={flash} onClose={() => setPm(null)} onSaved={() => { setPm(null); load(); }} />}
      </Box>
    </>
  );
}

/* ── Roster yang sama, dipakai di menu "Mapping & User Management" (bisa diubah dari kedua laman) ── */
export function DTU_RosterManager({ theme = "light", onOpenDtu }) {
  const t = mk(theme === "dark");
  const [toast, setToast] = useState(null);
  const tRef = useRef(null);
  const flash = useCallback((msg, kind = "ok") => { setToast({ msg, kind }); clearTimeout(tRef.current); tRef.current = setTimeout(() => setToast(null), 4000); }, []);
  return (
    <div style={{ fontFamily: FF, color: t.hi }}>
      <Roster t={t} flash={flash} link={onOpenDtu ? { label: "Buka di DTU Vanity Number", onClick: onOpenDtu } : null} />
      <style>{`@keyframes dtuspin{to{transform:rotate(360deg)}}`}</style>
      {toast && <div style={{ position: "fixed", right: 24, bottom: 24, zIndex: 100, maxWidth: 440, padding: "12px 16px", borderRadius: 12, background: toast.kind === "err" ? t.red : "#1A1A1D", color: "#fff", fontSize: 13.5, fontWeight: 600, boxShadow: "0 10px 30px rgba(0,0,0,0.25)" }}>{toast.msg}</div>}
    </div>
  );
}

/* ── Tombol dengan menu dropdown ── */
function MenuBtn({ t, icon, label, items, busy }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <Btn t={t} onClick={() => setOpen((o) => !o)} disabled={busy}>{busy ? <Spin t={t} /> : icon} {label} <ChevronDown size={15} style={{ marginLeft: 2, transition: "transform .15s", transform: open ? "rotate(180deg)" : "none" }} /></Btn>
      {open && (
        <div style={{ position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 40, minWidth: 260, background: t.card, border: `1px solid ${t.line}`, borderRadius: 12, padding: 6, boxShadow: "0 12px 32px rgba(0,0,0,0.14)" }}>
          {items.map((it) => (
            <button key={it.label} onClick={() => { setOpen(false); it.onClick(); }}
              style={{ width: "100%", display: "flex", alignItems: "center", gap: 11, padding: "9px 10px", border: "none", borderRadius: 9, background: "transparent", cursor: "pointer", textAlign: "left", fontFamily: FF, color: t.hi }}
              onMouseEnter={(e) => { e.currentTarget.style.background = t.sub; }} onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
              <span style={{ width: 30, height: 30, borderRadius: 8, background: `${t.brand}12`, color: t.brand, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{it.icon}</span>
              <span><span style={{ display: "block", fontSize: 13.5, fontWeight: 700 }}>{it.label}</span>{it.sub && <span style={{ display: "block", fontSize: 11.5, color: t.mid, marginTop: 1 }}>{it.sub}</span>}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Template Master Sales Active (kolom yang dibaca sistem) ── */
async function downloadRosterTemplate() {
  await saveXlsx(async (wb) => {
    const ws = wb.addWorksheet("Data Sales Active");
    ws.columns = [
      ["Sales Code Update", 18], ["Nama Sales", 26], ["Ket", 12], ["TL", 24], ["SM", 22], ["RH", 20],
      ["City Mapping", 16], ["Email1", 30], ["Mobile_Phone Leads", 18], ["Agency", 18], ["Status", 10],
    ].map(([header, width]) => ({ header, width }));
    ws.getRow(1).eachCell(hdrFill);
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.dataValidations?.add?.("C2:C5000", { type: "list", allowBlank: false, formulae: ['"TL DTD,AE DTD,AE Gerai"'] });
    // Contoh di sheet terpisah supaya tidak ikut terunggah
    const ex = wb.addWorksheet("Contoh");
    ex.columns = ws.columns.map((c) => ({ header: c.header, width: c.width }));
    ex.addRow(["DSTL0001", "Budi Santoso", "TL DTD", "", "Andi Wijaya", "Rina Siregar", "MEDAN", "budi.tl@gmail.com", "081234567890", "PT Contoh Agency", "Active"]);
    ex.addRow(["DSAE0001", "Siti Aminah", "AE DTD", "Budi Santoso", "Andi Wijaya", "Rina Siregar", "MEDAN", "siti.ae@gmail.com", "081298765432", "PT Contoh Agency", "Active"]);
    ex.addRow(["DSAE0002", "Joko Prasetyo", "AE Gerai", "Budi Santoso", "Andi Wijaya", "Rina Siregar", "BINJAI", "", "", "PT Contoh Agency", "Active"]);
    ex.getRow(1).eachCell(hdrFill);
    const g = wb.addWorksheet("Petunjuk");
    g.columns = [{ width: 22 }, { width: 70 }];
    [
      ["Kolom", "Keterangan"],
      ["Sales Code Update", "Wajib, unik. Dipakai sebagai identitas."],
      ["Nama Sales", "Wajib."],
      ["Ket", "TL DTD = Team Leader · AE DTD / AE Gerai = AE FTTH. Baris lain (mis. HIRA) diabaikan."],
      ["TL", "Untuk AE: nama TL persis seperti kolom Nama Sales TL-nya."],
      ["SM / RH", "Nama Sales Manager & Regional Head (opsional)."],
      ["City Mapping", "Kota penempatan."],
      ["Email1", "Gmail untuk login aplikasi. Boleh dikosongkan dan diisi nanti."],
      ["Status", "Active / Inactive."],
      ["", ""],
      ["Catatan", "Isi data di sheet «Data Sales Active». Lihat sheet «Contoh» untuk contoh pengisian."],
    ].forEach((r, i) => { const row = g.addRow(r); if (i === 0) row.eachCell(hdrFill); else row.getCell(1).font = { bold: true }; });
  }, "Template Master Sales Active DTU.xlsx");
}

/* ── Tambah / ubah TL & AE secara manual (SPM) ── */
const FieldL = ({ t, label, children, span }) => <label style={{ fontSize: 12.5, fontWeight: 700, color: t.mid, display: "flex", flexDirection: "column", gap: 5, gridColumn: span ? "1/-1" : undefined }}>{label}{children}</label>;
function PersonModal({ t, people, rhContacts = [], edit, onClose, onSaved, flash }) {
  const tls = useMemo(() => people.filter((p) => p.role === "tl" && (p.status === "active" || p.id === edit?.tl_id)).sort((a, b) => a.full_name.localeCompare(b.full_name)), [people, edit]);
  const smNames = useMemo(() => [...new Set(people.filter((p) => p.role === "tl" && p.sm).map((p) => p.sm.trim()).concat(people.filter((p) => p.role === "sm").map((p) => p.full_name)))].sort(), [people]);
  const [f, setF] = useState(() => edit ? { role: edit.role, sales_code: edit.sales_code || "", full_name: edit.full_name || "", tl_id: edit.tl_id || "", sm: edit.sm || "", rh: edit.rh || "", city: edit.city || "", email: edit.email || "", phone: edit.phone || "", agency: edit.agency || "", active: edit.status === "active" }
    : { role: "ae", sales_code: "", full_name: "", tl_id: "", sm: "", rh: "", city: "", email: "", phone: "", agency: "", active: true });
  const [tlQ, setTlQ] = useState("");
  // Email SM & RH (opsional): nama mengikuti mapping, email diambil dari akun SM / kontak RH yang sudah ada
  const smAcc = (n) => n ? people.find((x) => x.role === "sm" && x.full_name.trim().toUpperCase() === n.trim().toUpperCase()) : null;
  const rhOf = (n) => n ? rhContacts.find((x) => x.name === n.trim().toUpperCase()) : null;
  const [ce, setCe] = useState(() => ({ sm: smAcc(edit?.sm)?.email || "", rh: rhOf(edit?.rh)?.email || "", smT: false, rhT: false }));
  useEffect(() => {
    setCe((c) => ({ ...c, sm: c.smT ? c.sm : smAcc(f.sm)?.email || "", rh: c.rhT ? c.rh : rhOf(f.rh)?.email || "" }));
  }, [f.sm, f.rh]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const pickTl = (tl) => setF({ ...f, tl_id: tl.id, sm: tl.sm || f.sm || "", rh: tl.rh || f.rh || "", city: f.city || tl.city || "", agency: f.agency || tl.agency || "" });
  const save = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("dtu_spm_upsert_person", { p_id: edit?.id || null, p_role: f.role, p_sales_code: f.sales_code, p_full_name: f.full_name, p_tl_id: f.role === "ae" ? f.tl_id || null : null,
      p_sm: f.sm, p_rh: f.rh, p_city: f.city, p_email: f.email, p_phone: f.phone, p_agency: f.agency, p_active: f.active });
    if (error) { setBusy(false); flash(errMsg(error), "err"); return; }
    const smE = ce.sm.trim(), rhE = ce.rh.trim();
    if ((smE && f.sm.trim() && smE.toLowerCase() !== (smAcc(f.sm)?.email || "").toLowerCase()) || (rhE && f.rh.trim() && rhE.toLowerCase() !== (rhOf(f.rh)?.email || "").toLowerCase())) {
      const { error: e2 } = await supabase.rpc("dtu_spm_set_contacts", { p_sm: f.sm, p_sm_email: smE || null, p_rh: f.rh, p_rh_email: rhE || null });
      if (e2) { setBusy(false); flash(`Data tersimpan, tapi email SM/RH gagal: ${errMsg(e2)}`, "err"); onSaved(); return; }
    }
    setBusy(false);
    flash(edit ? `${f.full_name} diperbarui` : `${f.role === "tl" ? "TL" : "AE"} ${f.full_name} ditambahkan.${f.email.trim() ? " Login di /dtu dengan Gmail tersebut." : " Gmail bisa diisi nanti; kartu tetap bisa dipindah ke orang ini."}`);
    onSaved();
  };
  const tlShown = tls.filter((x) => !tlQ || `${x.full_name} ${x.sales_code} ${x.city}`.toLowerCase().includes(tlQ.toLowerCase())).slice(0, 50);
  const curTl = tls.find((x) => x.id === f.tl_id);
  return (
    <Modal t={t} title={edit ? `Ubah ${edit.role === "tl" ? "TL" : "AE"} · ${edit.full_name}` : "Tambah TL / AE"} onClose={onClose} width={620}>
      {!edit && <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
        {[["ae", "AE FTTH"], ["tl", "Team Leader"]].map(([k, l]) => <button key={k} onClick={() => setF({ ...f, role: k })} style={{ flex: 1, height: 40, borderRadius: 10, border: `1px solid ${f.role === k ? t.brand : t.line}`, background: f.role === k ? `${t.brand}12` : t.card, color: f.role === k ? t.brand : t.mid, fontFamily: FF, fontSize: 13.5, fontWeight: 700, cursor: "pointer" }}>{l}</button>)}
      </div>}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <FieldL t={t} label="Sales Code"><Inp t={t} value={f.sales_code} onChange={set("sales_code")} placeholder="mis. DSIN12345" /></FieldL>
        <FieldL t={t} label="Nama lengkap"><Inp t={t} value={f.full_name} onChange={set("full_name")} /></FieldL>
        {f.role === "ae" && <FieldL t={t} label="Team Leader" span>
          <div style={{ border: `1px solid ${t.line}`, borderRadius: 10, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 12px", borderBottom: `1px solid ${t.line}`, background: t.inputBg }}>
              <Search size={14} color={t.lo} /><input value={tlQ} onChange={(e) => setTlQ(e.target.value)} placeholder={curTl ? `${curTl.full_name} · ${curTl.sales_code} · ${curTl.city || ""}` : "Cari TL (nama, Sales Code, kota)"} style={{ flex: 1, height: 38, border: "none", outline: "none", background: "transparent", color: t.hi, fontFamily: FF, fontSize: 13.5 }} />
            </div>
            <div style={{ maxHeight: 150, overflow: "auto" }}>
              {tlShown.length === 0 && <div style={{ padding: 12, fontSize: 12.5, color: t.lo }}>Belum ada TL. Tambahkan TL dulu.</div>}
              {tlShown.map((x) => <div key={x.id} onClick={() => pickTl(x)} style={{ padding: "8px 12px", fontSize: 13, cursor: "pointer", background: f.tl_id === x.id ? `${t.brand}12` : "transparent", color: t.hi, fontWeight: f.tl_id === x.id ? 700 : 500 }}>{f.tl_id === x.id && <Check size={13} color={t.brand} style={{ verticalAlign: "-2px", marginRight: 6 }} />}{x.full_name} <span style={{ color: t.mid }}>· {x.sales_code} · {x.city || "-"}</span></div>)}
            </div>
          </div>
        </FieldL>}
        <FieldL t={t} label={f.role === "ae" ? "SM (otomatis ikut TL)" : "Sales Manager"}><Inp t={t} value={f.sm} onChange={set("sm")} list="dtu-sm-names" placeholder="Nama SM" /><datalist id="dtu-sm-names">{smNames.map((n) => <option key={n} value={n} />)}</datalist></FieldL>
        <FieldL t={t} label={<span>Email SM <span style={{ fontWeight: 500, color: t.lo }}>(opsional)</span></span>}><Inp t={t} type="email" value={ce.sm} onChange={(e) => setCe({ ...ce, sm: e.target.value, smT: true })} placeholder={f.sm ? `Gmail ${f.sm}` : "Isi nama SM dulu"} disabled={!f.sm.trim()} /></FieldL>
        <FieldL t={t} label={f.role === "ae" ? "RH (otomatis ikut TL)" : "RH"}><Inp t={t} value={f.rh} onChange={set("rh")} placeholder="Nama RH" /></FieldL>
        <FieldL t={t} label={<span>Email RH <span style={{ fontWeight: 500, color: t.lo }}>(opsional)</span></span>}><Inp t={t} type="email" value={ce.rh} onChange={(e) => setCe({ ...ce, rh: e.target.value, rhT: true })} placeholder={f.rh ? `Gmail ${f.rh}` : "Isi nama RH dulu"} disabled={!f.rh.trim()} /></FieldL>
        <FieldL t={t} label="Kota"><Inp t={t} value={f.city} onChange={set("city")} /></FieldL>
        <FieldL t={t} label="Agency"><Inp t={t} value={f.agency} onChange={set("agency")} /></FieldL>
        <FieldL t={t} label={<span>Gmail untuk login <span style={{ fontWeight: 500, color: t.lo }}>(bisa diisi nanti)</span></span>}><Inp t={t} type="email" value={f.email} onChange={set("email")} placeholder="nama@gmail.com" /></FieldL>
        <FieldL t={t} label="Nomor HP"><Inp t={t} value={f.phone} onChange={set("phone")} inputMode="tel" /></FieldL>
      </div>
      <div style={{ fontSize: 12, color: t.mid, marginTop: 12, lineHeight: 1.5 }}>Kartu tetap bisa dipindahkan ke orang yang belum punya Gmail. Begitu Gmail-nya diisi dan ia login di /dtu, semua kartu dan riwayatnya langsung terlihat. Email SM dan RH cukup diisi sekali; orang lain di mapping yang sama otomatis ikut.</div>
      <label style={{ fontSize: 13, display: "flex", gap: 7, alignItems: "center", margin: "10px 0 4px" }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Akun aktif</label>
      {edit && f.email.trim().toLowerCase() !== (edit.email || "").trim().toLowerCase() && <Note t={t} tone="warn">Gmail diganti: login lama dilepas dan orang ini perlu login ulang dengan Gmail baru. Riwayat kartunya tetap tersimpan.</Note>}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 10 }}>
        <Btn t={t} kind="ghost" onClick={onClose}>Batal</Btn>
        <Btn t={t} onClick={save} disabled={busy || !f.sales_code.trim() || !f.full_name.trim() || (f.role === "ae" && !f.tl_id)}>{busy ? <Spin t={t} /> : <Check size={14} />} {edit ? "Simpan perubahan" : "Tambah"}</Btn>
      </div>
    </Modal>
  );
}

/* ── Konfirmasi hapus akun permanen (riwayat kartu tetap tersimpan) ── */
function DeleteModal({ t, d, setD, busy, onConfirm }) {
  const { p, c } = d;
  const blockTl = p.role === "tl" && ((c.active_ae || 0) > 0 || (c.held || 0) > 0);
  const needPull = p.role === "ae" && (c.held || 0) > 0;
  const roleLabel = { tl: "Team Leader", ae: "AE FTTH", sm: "Sales Manager" }[p.role];
  return (
    <Modal t={t} title="Hapus akun permanen" onClose={() => setD(null)} width={500}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: 14, borderRadius: 12, background: t.sub, marginBottom: 14 }}>
        <div style={{ width: 44, height: 44, borderRadius: 12, background: `${t.red}1A`, color: t.red, display: "flex", alignItems: "center", justifyContent: "center" }}><Trash2 size={20} /></div>
        <div><div style={{ fontSize: 15, fontWeight: 800 }}>{p.full_name}</div><div style={{ fontSize: 12.5, color: t.mid }}>{roleLabel} · {p.sales_code} · {p.email || "-"}</div></div>
      </div>
      {p.role !== "sm" && <div style={{ display: "flex", gap: 10, marginBottom: 12 }}>
        <Kpi t={t} label={p.role === "tl" ? "Kartu belum selesai" : "Sedang dipegang"} value={c.held || 0} color={c.held ? t.amber : t.hi} />
        <Kpi t={t} label="Riwayat tersimpan" value={c.done || 0} color={t.green} />
        {p.role === "tl" && <Kpi t={t} label="AE aktif" value={c.active_ae || 0} color={c.active_ae ? t.red : t.hi} />}
      </div>}
      {blockTl
        ? <Note t={t} tone="err">TL belum bisa dihapus: {c.active_ae ? `${c.active_ae} AE aktif harus dihapus atau dipindah dulu` : ""}{c.active_ae && c.held ? "; " : ""}{c.held ? `${c.held} kartu belum selesai harus dituntaskan dulu` : ""}.</Note>
        : <Note t={t} tone="ok">Akun dihapus dari database sehingga Gmail ini langsung bisa didaftarkan di mapping lain. Riwayat delivered, GA, dan usage tetap tersimpan atas nama {p.full_name}, dan tersambung lagi otomatis bila didaftarkan ulang dengan Sales Code atau Gmail yang sama.</Note>}
      {needPull && <label style={{ display: "flex", gap: 9, alignItems: "flex-start", fontSize: 13, fontWeight: 600, marginBottom: 12 }}>
        <input type="checkbox" checked={d.pull} onChange={(e) => setD({ ...d, pull: e.target.checked })} style={{ marginTop: 2 }} />
        <span>Tarik {c.held} kartu yang sedang dipegang ke stok TL (wajib agar bisa dihapus)</span></label>}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Btn t={t} kind="ghost" onClick={() => setD(null)}>Batal</Btn>
        <Btn t={t} onClick={onConfirm} disabled={busy || blockTl || (needPull && !d.pull)} style={{ background: t.red }}>{busy ? <Spin t={t} /> : <Trash2 size={14} />} Hapus permanen</Btn>
      </div>
    </Modal>
  );
}

/* ── Akun Sales Manager (SM): nama diambil dari kolom SM di roster TL ── */
function SmPanel({ t, people, reload, flash, previewAs, onDelete }) {
  const [edit, setEdit] = useState(null);
  const [f, setF] = useState({});
  const [busy, setBusy] = useState(false);
  const cards = useMemo(() => {
    const tls = people.filter((p) => p.role === "tl" && p.status === "active");
    const aes = people.filter((p) => p.role === "ae" && p.status === "active");
    const names = [...new Set(tls.map((p) => (p.sm || "").trim()).filter(Boolean))];
    const accounts = people.filter((p) => p.role === "sm");
    const all = [...new Set([...names, ...accounts.map((a) => a.full_name)])];
    return all.map((n) => {
      const key = n.toUpperCase();
      const myTl = tls.filter((p) => (p.sm || "").trim().toUpperCase() === key);
      const tlIds = new Set(myTl.map((x) => x.id));
      return { name: n, acc: accounts.find((a) => a.full_name.trim().toUpperCase() === key), tl: myTl.length, ae: aes.filter((a) => tlIds.has(a.tl_id)).length, cities: [...new Set(myTl.map((x) => x.city).filter(Boolean))] };
    }).sort((a, b) => b.tl - a.tl);
  }, [people]);
  const open = (c) => { setEdit(c); setF({ full_name: c.acc?.full_name || c.name, email: c.acc?.email || "", phone: c.acc?.phone || "", active: c.acc ? c.acc.status === "active" : true }); };
  const save = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("dtu_spm_upsert_sm", { p_id: edit.acc?.id || null, p_full_name: f.full_name, p_email: f.email, p_phone: f.phone, p_active: f.active });
    setBusy(false);
    if (error) { flash(errMsg(error), "err"); return; }
    flash(`Akun SM ${f.full_name} disimpan. SM login di /dtu dengan Gmail tersebut.`); setEdit(null); reload();
  };
  if (!cards.length) return null;
  return (
    <Box t={t} style={{ marginBottom: 16 }}>
      <H t={t}>Sales Manager</H>
      <div style={{ fontSize: 13, color: t.mid, marginTop: -6, marginBottom: 14 }}>SM memantau semua TL dan AE di bawahnya lewat aplikasi /dtu (hanya lihat). Nama SM diambil dari kolom SM di roster; nama akun harus sama persis.</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 12 }}>
        {cards.map((c) => {
          const st = !c.acc ? ["Belum ada akun", t.lo] : c.acc.status !== "active" ? ["Nonaktif", t.red] : !c.acc.email ? ["Belum ada email", t.lo] : c.acc.linked_at ? ["Aktif · sudah login", t.green] : ["Aktif · belum login", t.amber];
          return (
            <div key={c.name} style={{ border: `1px solid ${t.line}`, borderRadius: 14, padding: 14, background: t.sub }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 40, height: 40, borderRadius: 12, background: "linear-gradient(135deg,#ED1C24,#C6168D)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 15 }}>{c.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.name}</div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: st[1] }}>● {st[0]}</div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                {[["TL", c.tl], ["AE", c.ae], ["Kota", c.cities.length]].map(([l, v]) => <div key={l} style={{ flex: 1, background: t.card, borderRadius: 10, padding: "7px 9px" }}><div style={{ fontSize: 11, color: t.mid, fontWeight: 600 }}>{l}</div><div style={{ fontSize: 17, fontWeight: 800 }}>{v}</div></div>)}
              </div>
              {c.acc?.email && <div style={{ fontSize: 12, color: t.mid, marginTop: 9, display: "flex", alignItems: "center", gap: 5 }}><Mail size={12} /> {c.acc.email}</div>}
              <div style={{ display: "flex", gap: 8, marginTop: 11 }}>
                <Btn t={t} small kind={c.acc?.email ? "ghost" : "primary"} onClick={() => open(c)} style={{ flex: 1, justifyContent: "center" }}><UserCog size={13} /> {!c.acc ? "Buat akun" : !c.acc.email ? "Isi email" : "Ubah akun"}</Btn>
                {c.acc && <Btn t={t} small kind="ghost" onClick={() => previewAs(c.acc.id)}><Eye size={13} /> Pratinjau</Btn>}
                {c.acc && <Btn t={t} small kind="danger" onClick={() => onDelete(c.acc)}><Trash2 size={13} /></Btn>}
              </div>
            </div>);
        })}
      </div>
      {edit && (
        <Modal t={t} title={edit.acc ? `Akun SM ${edit.name}` : `Buat akun SM ${edit.name}`} onClose={() => setEdit(null)} width={460}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <label style={{ fontSize: 12.5, fontWeight: 700, color: t.mid }}>Nama (harus sama dengan kolom SM di roster)<Inp t={t} value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} style={{ width: "100%", marginTop: 5 }} /></label>
            <label style={{ fontSize: 12.5, fontWeight: 700, color: t.mid }}>Gmail untuk login (bisa diisi nanti)<Inp t={t} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} style={{ width: "100%", marginTop: 5 }} /></label>
            <label style={{ fontSize: 12.5, fontWeight: 700, color: t.mid }}>Nomor HP<Inp t={t} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} style={{ width: "100%", marginTop: 5 }} /></label>
            <label style={{ fontSize: 13, display: "flex", gap: 7, alignItems: "center" }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Akun aktif</label>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}><Btn t={t} kind="ghost" onClick={() => setEdit(null)}>Batal</Btn><Btn t={t} onClick={save} disabled={busy}>{busy ? <Spin t={t} /> : <Check size={14} />} Simpan</Btn></div>
          </div>
        </Modal>
      )}
    </Box>
  );
}

/* ═══════════════════════════════ PENGATURAN ═════════════════════════════ */
function SettingsTab({ t, flash }) {
  const [cc, setCc] = useState([]);
  const [url, setUrl] = useState("");
  const [add, setAdd] = useState({});
  const [log, setLog] = useState([]);
  const load = useCallback(async () => {
    const [{ data: c }, { data: s }, { data: l }] = await Promise.all([
      supabase.from("dtu_email_cc").select("*").order("kind"),
      supabase.from("dtu_setting").select("*").eq("key", "app_url").maybeSingle(),
      supabase.from("dtu_email_outbox").select("kind,status,subject,to_emails,cc_emails,error,created_at,sent_at").order("created_at", { ascending: false }).limit(30),
    ]);
    setCc(c || []); setUrl(s?.value || ""); setLog(l || []);
  }, []);
  useEffect(() => { load(); }, [load]);
  const KINDS = [["retur", "Kartu diretur Admin Circle", "Pengirim whitelist"], ["awaiting_sender", "TL mengirim jumlah, menunggu persetujuan", "Pengirim whitelist"], ["bast", "BAST terbit (lampiran PDF)", "Pengirim dan TL"], ["daily_report", "Daily report pukul 12.00", "SPM dan Admin Circle"]];
  const AUTO = { spm: "SPM Sumatera", admin_circle: "Admin Circle", sender: "Pengirim whitelist", tl: "TL terkait" };
  const set = async (kind, type, value, active) => { const { error } = await supabase.rpc("dtu_set_email_cc", { p_kind: kind, p_cc_type: type, p_value: value, p_active: active }); if (error) flash(errMsg(error), "err"); else load(); };
  const saveUrl = async () => { const { error } = await supabase.rpc("dtu_set_setting", { p_key: "app_url", p_value: url.trim() }); if (error) flash(errMsg(error), "err"); else flash("Alamat aplikasi disimpan"); };
  return (
    <>
      <Box t={t} style={{ marginBottom: 16 }}>
        <H t={t}>CC email per aktivitas</H>
        <Table t={t} head={["Email", "Penerima utama", "CC otomatis", "CC alamat tetap"]} rows={KINDS.map(([k, label, to]) => {
          const mine = cc.filter((c) => c.kind === k);
          return [<b key="l">{label}</b>, to,
            <div key="a" style={{ display: "flex", flexDirection: "column", gap: 4 }}>{Object.entries(AUTO).map(([v, l]) => <label key={v} style={{ fontSize: 13 }}><input type="checkbox" checked={mine.some((c) => c.cc_type === "auto" && c.value === v)} onChange={(e) => set(k, "auto", v, e.target.checked)} /> {l}</label>)}</div>,
            <div key="f">{mine.filter((c) => c.cc_type === "fixed").map((c) => <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>{c.value}<button onClick={() => set(k, "fixed", c.value, false)} style={{ border: "none", background: "none", color: t.red, cursor: "pointer" }}><Trash2 size={13} /></button></div>)}
              <div style={{ display: "flex", gap: 6, marginTop: 4 }}><Inp t={t} value={add[k] || ""} onChange={(e) => setAdd((x) => ({ ...x, [k]: e.target.value }))} placeholder="email@contoh.com" style={{ height: 32, width: 200 }} /><Btn t={t} small kind="ghost" onClick={() => { if (/\S+@\S+\.\S+/.test(add[k] || "")) { set(k, "fixed", add[k], true); setAdd((x) => ({ ...x, [k]: "" })); } }}><Plus size={13} /></Btn></div></div>];
        })} />
      </Box>
      <Box t={t} style={{ marginBottom: 16 }}>
        <H t={t}>Alamat aplikasi</H>
        <div style={{ fontSize: 13, color: t.mid, marginBottom: 8 }}>Dipakai untuk tautan di email, QR verifikasi BAST, dan pemicu email terjadwal.</div>
        <div style={{ display: "flex", gap: 8 }}><Inp t={t} value={url} onChange={(e) => setUrl(e.target.value)} style={{ width: 360 }} /><Btn t={t} onClick={saveUrl}>Simpan</Btn></div>
      </Box>
      <Box t={t}>
        <H t={t} right={<Btn t={t} kind="ghost" onClick={() => { kickEmail(supabase); setTimeout(load, 4000); }}><RefreshCw size={14} /> Kirim antrean sekarang</Btn>}>Log email</H>
        <Table t={t} head={["Waktu", "Jenis", "Status", "Subjek", "Kepada", "CC", "Error"]} rows={log.map((l) => [fmtDT(l.created_at), l.kind, <span key="s" style={{ color: l.status === "sent" ? t.green : l.status === "failed" ? t.red : t.mid, fontWeight: 700 }}>{l.status}</span>, l.subject || "-", (l.to_emails || []).join(", "), (l.cc_emails || []).join(", "), l.error || ""])} />
      </Box>
    </>
  );
}
