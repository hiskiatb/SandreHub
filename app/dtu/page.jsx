"use client";
/**
 * /dtu — Aplikasi HP DTU Vanity Number untuk Team Leader (TL) dan AE FTTH.
 * Fondasi (login Google, PWA, scanner QR, bottom sheet) disalin dari
 * Promotor Tracking System (app/promotor). Semua perubahan data lewat RPC
 * dtu_* (SECURITY DEFINER) — aturan status, kepemilikan kartu, dan cek GA
 * dijalankan di server, bukan di browser.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Home, PackageCheck, Users, Bell, LogOut, RefreshCw, QrCode, CheckCircle2, AlertTriangle, ChevronRight,
  Send, FileDown, Plus, Pencil, UserX, UserCheck, Trash2, Handshake, History, Inbox, X, Info, Undo2, BellRing, Smartphone, Eye, ArrowLeft, LayoutGrid, Search, ArrowLeftRight,
  ClipboardList, LayoutDashboard, UserRound, ChevronDown, XCircle,
} from "lucide-react";
import lottie from "lottie-web";
import successAnimData from "../../public/promotor/success-animation.json";
import supabase from "../../lib/supabase";
import { HubLogoLoader } from "../../components/HubLogoLoader";
import { WhatsAppIcon } from "../../components/WhatsAppIcon";
import { buildWaLink } from "../../lib/whatsapp";
import { SANDRA_HELP_WA, SANDRA_HELP_TEXT } from "../sandra/m/InstallApp";
import PendingScreen from "../sandra/m/PendingScreen";
import { QRScannerSheet, Sheet, Spinner } from "./components";
import { getPushStatus, enablePushNotifications, disablePushNotifications, sendTestPush, pushSupported } from "./pushNotif";
import { downloadBastPdf } from "../../lib/dtu/bastPdf";
import { kickEmail } from "../../lib/dtu/kick";
import SMScreens from "./SMScreens";
import MutasiScreen from "./MutasiScreen";

const FF = `"DM Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif`;
const C = {
  bg: "#F4F5F7", card: "#FFFFFF", sub: "#F6F7F9", line: "#E9EAEE",
  hi: "#17181C", mid: "#61616C", lo: "#A2A2AD", brand: "#ED1C24", mag: "#C6168D",
  green: "#1A9E5A", greenBg: "rgba(26,158,90,0.10)", amber: "#B7791F", amberBg: "rgba(183,121,31,0.10)",
  blue: "#2563EB", blueBg: "rgba(37,99,235,0.08)", red: "#DC2626", redBg: "rgba(220,38,38,0.08)",
  md: "0 1px 3px rgba(23,24,28,0.06), 0 10px 26px rgba(23,24,28,0.05)",
  grad: "linear-gradient(135deg,#ED1C24 0%,#C6168D 100%)",
};
const STATUS = {
  uploaded: { label: "Menunggu verifikasi", color: C.lo },
  verified: { label: "Siap diambil", color: C.blue },
  retur: { label: "Retur", color: C.red },
  bast: { label: "TL", color: C.amber },
  di_ae: { label: "AE", color: C.mag },
  di_sm: { label: "SM", color: C.amber },
  delivered: { label: "Delivered", color: C.blue },
  ga: { label: "GA", color: C.green },
  usage: { label: "Usage", color: C.green },
};
const fmtDT = (iso) => iso ? new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const fmtD = (iso) => iso ? new Date(iso).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) : "";
/* Mode pratinjau SPM (?admin_preview=<id>): semua aksi tulis diblokir di klien,
   dan server pun menolak karena SPM bukan pemilik data (RPC memakai dtu_me()). */
const PREVIEW = { on: false };
const mut = (fn, args) => PREVIEW.on
  ? Promise.resolve({ data: null, error: { message: "Mode pratinjau: hanya lihat, aksi tidak dijalankan." } })
  : supabase.rpc(fn, args);
const errMsg = (e) => (e?.message || String(e || "Terjadi kesalahan")).replace(/^.*?ERROR:\s*/, "");

/* ── nada & animasi sukses (sama dengan PTS) ── */
let _ctx = null, _buf = null;
function playSuccess() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    if (!_ctx) _ctx = new AC();
    if (_ctx.state === "suspended") _ctx.resume().catch(() => {});
    if (!_buf) _buf = fetch("/promotor/success-sound.mp3").then((r) => r.arrayBuffer()).then((b) => _ctx.decodeAudioData(b));
    _buf.then((b) => { const s = _ctx.createBufferSource(); s.buffer = b; s.connect(_ctx.destination); s.start(0); }).catch(() => {});
  } catch { /* abaikan */ }
}
/** Popup hasil scan per-kartu (sukses/gagal) — tampil DI ATAS sheet scanner
 * (zIndex 150 > BottomSheet 100) supaya langsung kelihatan tanpa harus tutup
 * sheet dulu, mirip feedback di Promotor Tracking System. Sukses pakai
 * animasi Lottie + bunyi; gagal pakai ikon silang merah + getar ringan. */
function ResultOverlay({ ok, title, sub, number, onDone }) {
  const host = useRef(null);
  useEffect(() => {
    if (ok) playSuccess();
    const a = ok && host.current ? lottie.loadAnimation({ container: host.current, renderer: "svg", loop: false, autoplay: true, animationData: successAnimData }) : null;
    const t = setTimeout(onDone, ok ? 1300 : 2000);
    return () => { a?.destroy(); clearTimeout(t); };
  }, [onDone, ok]);
  return (
    <div onClick={onDone} style={{ position: "fixed", inset: 0, zIndex: 150, background: "rgba(17,18,22,0.42)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 26, fontFamily: FF }}>
      <div style={{
        width: "100%", maxWidth: 300, background: "#FFFFFF", borderRadius: 28, padding: "22px 26px 26px",
        display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center",
        boxShadow: "0 30px 80px rgba(23,24,28,0.28), 0 4px 14px rgba(23,24,28,0.1)",
        animation: ok ? "successPop .52s cubic-bezier(.19,1.28,.32,1.02) both" : "shakePop .45s cubic-bezier(.36,.07,.19,.97) both",
      }}>
        {ok ? (
          <div style={{ position: "relative", width: 120, height: 120, marginBottom: 2, flexShrink: 0 }}>
            <div style={{ position: "absolute", inset: 6, borderRadius: "50%", background: "radial-gradient(circle, rgba(26,158,90,0.22), transparent 72%)", animation: "successGlow 1s ease-out .05s both" }} />
            <div ref={host} style={{ position: "relative", width: 120, height: 120 }} />
          </div>
        ) : (
          <div style={{ width: 86, height: 86, borderRadius: "50%", background: C.redBg, color: C.red, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 10 }}><XCircle size={46} /></div>
        )}
        <div style={{ fontSize: 17.5, fontWeight: 800, letterSpacing: "-0.02em", color: C.hi }}>{title}</div>
        {number && <div style={{ fontSize: 16, fontFamily: "monospace", fontWeight: 800, color: C.hi, background: C.sub, borderRadius: 10, padding: "6px 13px", marginTop: 10 }}>{number}</div>}
        {sub && <div style={{ fontSize: 13, color: C.mid, fontWeight: 600, marginTop: 9 }}>{sub}</div>}
      </div>
      <style>{`
        @keyframes successPop{0%{opacity:0;transform:scale(.8) translateY(8px)}100%{opacity:1;transform:scale(1) translateY(0)}}
        @keyframes successGlow{0%{opacity:0;transform:scale(.55)}55%{opacity:1}100%{opacity:0;transform:scale(1.4)}}
        @keyframes shakePop{0%{opacity:0;transform:scale(.85)}40%{opacity:1;transform:scale(1.02)}55%{transform:translateX(-6px) scale(1)}70%{transform:translateX(5px)}85%{transform:translateX(-3px)}100%{transform:translateX(0)}}
      `}</style>
    </div>
  );
}
function SuccessOverlay({ title, sub, onDone }) {
  const host = useRef(null);
  useEffect(() => {
    playSuccess();
    const a = host.current ? lottie.loadAnimation({ container: host.current, renderer: "svg", loop: false, autoplay: true, animationData: successAnimData }) : null;
    const t = setTimeout(onDone, 1700);
    return () => { a?.destroy(); clearTimeout(t); };
  }, [onDone]);
  return (
    <div onClick={onDone} style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(244,245,247,0.96)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, fontFamily: FF }}>
      <div ref={host} style={{ width: 140, height: 140 }} />
      <div style={{ fontSize: 19, fontWeight: 800, color: C.hi }}>{title}</div>
      {sub && <div style={{ fontSize: 13.5, color: C.mid, fontWeight: 600, textAlign: "center", padding: "0 30px" }}>{sub}</div>}
    </div>
  );
}

/* ── komponen kecil ── */
const Card = ({ children, style, onClick }) => (
  <div onClick={onClick} style={{ background: C.card, borderRadius: 18, border: `1px solid ${C.line}`, boxShadow: C.md, padding: 16, cursor: onClick ? "pointer" : "default", ...style }}>{children}</div>
);
/** Pill dropdown (native <select> disamarkan jadi pill) — dipakai TL utk
 * memilih AE tertentu ("drill-down" data tim jadi data AE itu saja) dan SM
 * utk memilih kota tertentu, di atas HeroCard. */
const PillSelect = ({ value, onChange, options, dark }) => (
  <div style={{ position: "relative", display: "inline-flex", maxWidth: "100%" }}>
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={{
        appearance: "none", WebkitAppearance: "none", MozAppearance: "none",
        border: dark ? "1px solid rgba(255,255,255,0.14)" : `1px solid ${C.line}`,
        background: dark ? "rgba(255,255,255,0.08)" : "#fff", borderRadius: 99,
        padding: "8px 30px 8px 14px", fontFamily: FF, fontSize: 12.5, fontWeight: 700, color: dark ? "#fff" : C.hi,
        cursor: "pointer", maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
      }}
    >
      {options.map((o) => <option key={o.value} value={o.value} style={{ color: "#000" }}>{o.label}</option>)}
    </select>
    <ChevronDown size={13} color={dark ? "rgba(255,255,255,0.75)" : C.mid} style={{ position: "absolute", right: 11, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }} />
  </div>
);
/** Kartu ringkasan premium (hero) di Beranda AE/TL — gradasi gelap multi-stop
 * dgn sheen halus, angka besar gradient-text, dan quad-stat dipisah hairline
 * vertikal, mengikuti gaya AchievementCard di MartaHub Mobile. */
/** Kartu wrapper gelap (gradient, 1 kartu besar) membungkus header (judul +
 * pill ID/periode), 1 angka hero (fokus utama), dan baris stat pendukung yg
 * lebih kecil — supaya ada hierarki jelas (satu fokus), bukan 4 angka rata
 * yg sama besar semua. */
const StatCardFrame = ({ header, hero, children }) => (
  <div style={{
    position: "relative", borderRadius: 22, overflow: "hidden", padding: 16,
    background: "linear-gradient(150deg,#38383E 0%,#4A4A50 100%)",
    border: "1px solid rgba(255,255,255,0.06)",
    boxShadow: "0 8px 20px rgba(17,17,20,0.16), 0 2px 5px rgba(17,17,20,0.1)",
  }}>
    <div style={{ position: "absolute", top: -46, right: -26, width: 140, height: 140, borderRadius: "50%", background: "radial-gradient(circle,rgba(255,255,255,0.08),transparent 70%)" }} />
    {header && <div style={{ position: "relative" }}>{header}</div>}
    {hero && <div style={{ position: "relative" }}>{hero}</div>}
    <div style={{ position: "relative", display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginTop: 14, paddingTop: 13, borderTop: "1px solid rgba(255,255,255,0.1)" }}>{children}</div>
  </div>
);
const StatCard = ({ label, value, color, small }) => (
  <div style={small ? { minWidth: 0 } : {
    borderRadius: 16, padding: "13px 13px 12px", minWidth: 0,
    background: "rgba(255,255,255,0.06)",
  }}>
    <div style={{ fontSize: small ? 9.5 : 10.5, fontWeight: 700, color: "rgba(255,255,255,0.55)", lineHeight: 1.3 }}>{label}</div>
    <div style={{ fontSize: small ? 16 : (typeof value === "string" && value.length > 5 ? 19 : 25), fontWeight: 800, letterSpacing: "-0.02em", marginTop: small ? 3 : 6, color: color || "#fff", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
      {typeof value === "number" ? value.toLocaleString("id-ID") : value}
    </div>
  </div>
);
const HeroCard = ({ label, value, caption, onRefresh, stats }) => (
  <div style={{
    position: "relative", borderRadius: 22, overflow: "hidden", padding: "19px 18px 17px",
    background: "linear-gradient(150deg,#38383E 0%,#4A4A50 100%)",
    border: "1px solid rgba(255,255,255,0.06)",
    boxShadow: "0 8px 20px rgba(17,17,20,0.16), 0 2px 5px rgba(17,17,20,0.1)",
  }}>
    <div style={{ position: "absolute", top: -46, right: -26, width: 140, height: 140, borderRadius: "50%", background: "radial-gradient(circle,rgba(255,255,255,0.08),transparent 70%)" }} />
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
        <div style={{ width: 5, height: 5, borderRadius: 99, background: "linear-gradient(135deg,#ED1C24,#C6168D)" }} />
        <div style={{ fontSize: 10.5, fontWeight: 800, color: "rgba(255,255,255,0.62)", letterSpacing: 1, textTransform: "uppercase" }}>{label}</div>
      </div>
      {onRefresh && <button onClick={onRefresh} style={{ width: 30, height: 30, borderRadius: 10, border: "none", background: "rgba(255,255,255,0.14)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><RefreshCw size={14} /></button>}
    </div>
    <div style={{ position: "relative", marginTop: 13 }}>
      <div style={{
        fontSize: 40, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1, fontVariantNumeric: "tabular-nums",
        background: "linear-gradient(120deg,#FFFFFF 0%,#FBD6EA 55%,#FF9CCE 100%)",
        WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
      }}>{value}</div>
      {caption && <div style={{ fontSize: 12, color: "rgba(255,255,255,0.65)", fontWeight: 600, marginTop: 3 }}>{caption}</div>}
    </div>
    <div style={{ position: "relative", display: "flex", marginTop: 15, paddingTop: 13, borderTop: "1px solid rgba(255,255,255,0.12)" }}>
      {stats.map((st, i) => (
        <div key={i} style={{ flex: 1, minWidth: 0, paddingRight: 8, marginRight: i < stats.length - 1 ? 8 : 0, borderRight: i < stats.length - 1 ? "1px solid rgba(255,255,255,0.12)" : "none" }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: "rgba(255,255,255,0.55)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{st.label}</div>
          <div style={{ fontSize: 16.5, fontWeight: 800, color: st.color || "#fff", marginTop: 2, fontVariantNumeric: "tabular-nums" }}>{st.value}</div>
        </div>
      ))}
    </div>
  </div>
);
const Btn = ({ children, onClick, kind = "primary", disabled, style, type = "button" }) => {
  const k = { primary: { background: C.brand, color: "#fff", border: "none" }, ghost: { background: "#fff", color: C.mid, border: `1px solid ${C.line}` },
    green: { background: C.green, color: "#fff", border: "none" }, danger: { background: "#fff", color: C.red, border: `1px solid #F5C2C2` } }[kind];
  return <button type={type} onClick={disabled ? undefined : onClick} style={{ height: 48, borderRadius: 13, padding: "0 16px", fontFamily: FF, fontSize: 14.5, fontWeight: 700, cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.55 : 1, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, touchAction: "manipulation", ...k, ...style }}>{children}</button>;
};
const Input = (props) => <input {...props} style={{ width: "100%", height: 50, borderRadius: 13, border: `1px solid ${C.line}`, background: C.sub, color: C.hi, fontFamily: FF, fontSize: 16, padding: "0 14px", outline: "none", boxSizing: "border-box", ...props.style }} />;
const Label = ({ children }) => <div style={{ fontSize: 12.5, fontWeight: 700, color: C.mid, margin: "2px 0 6px" }}>{children}</div>;
const Pill = ({ s }) => { const x = STATUS[s] || { label: s, color: C.lo }; return <span style={{ fontSize: 10.5, fontWeight: 800, padding: "3px 8px", borderRadius: 99, color: x.color, background: `${x.color}18`, whiteSpace: "nowrap" }}>{x.label}</span>; };
const Stat = ({ label, value, color = C.hi, sub }) => (
  <div style={{ flex: 1, minWidth: 0, background: C.sub, borderRadius: 14, padding: "11px 12px" }}>
    <div style={{ fontSize: 11.5, fontWeight: 700, color: C.mid }}>{label}</div>
    <div style={{ fontSize: 22, fontWeight: 800, color, letterSpacing: "-0.02em", marginTop: 2 }}>{value}</div>
    {sub && <div style={{ fontSize: 10.5, color: C.lo, fontWeight: 600 }}>{sub}</div>}
  </div>
);
const SectionTitle = ({ children, right }) => (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "18px 2px 9px" }}>
    <div style={{ fontSize: 15, fontWeight: 800, color: C.hi, letterSpacing: "-0.01em" }}>{children}</div>{right}
  </div>
);
const Empty = ({ icon, text }) => (
  <div style={{ textAlign: "center", padding: "26px 10px", color: C.lo, fontSize: 13, fontWeight: 600 }}>
    <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}>{icon || <Inbox size={26} />}</div>{text}
  </div>
);
const Banner = ({ tone = "info", children }) => {
  const t = { info: [C.blue, C.blueBg], warn: [C.amber, C.amberBg], err: [C.red, C.redBg], ok: [C.green, C.greenBg] }[tone];
  return <div style={{ display: "flex", gap: 9, padding: "11px 13px", borderRadius: 13, background: t[1], color: t[0], fontSize: 12.5, fontWeight: 700, lineHeight: 1.5 }}><Info size={15} style={{ flexShrink: 0, marginTop: 2 }} /><div>{children}</div></div>;
};

/* ════════════════════════════════════════════════════════════════════════ */
/* ── Pull-to-refresh (ditarik ke bawah dari atas layar utk reload) — logic
 * & animasi disalin persis dari app/martahub/m/_shared/MobileShell.jsx:
 * jarak tarikan maksimal, ambang batas, damping "rubber-band", direction-
 * lock (gesture horizontal dibatalkan), dan pengecualian elemen interaktif
 * (tombol/link/kartu yg bisa ditekan tidak ikut memicu PTR). */
const PTR_MAX_PULL = 88; // px - batas jarak visual tarikan
const PTR_THRESHOLD = 64; // px - jarak minimal sebelum dilepas spy refresh terpicu (~73% dari PTR_MAX_PULL, senada app native)
const PTR_RESIST = 0.52; // rubber-band: jari harus geser lebih jauh dari nilai visualnya
const PTR_DIRECTION_LOCK = 8; // px - jarak gerak minimal sblm arah gesture dikunci
const PTR_INTERACTIVE_SELECTOR = "button, a, input, select, textarea, label, [role='button'], [onclick]";

function usePullToRefresh(containerRef) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const pullRef = useRef(0);
  const refreshingRef = useRef(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const setPullState = (v) => { pullRef.current = v; setPull(v); };
    const getScrollTop = () => window.scrollY || document.documentElement.scrollTop || 0;

    let startY = 0;
    let startX = 0;
    let active = false;
    let directionLocked = false;
    let verticalIntent = true;

    const isLocked = () => document.body.dataset.ptrLock === "1";

    const onTouchStart = (e) => {
      if (refreshingRef.current || isLocked()) return;
      if (getScrollTop() > 0) { active = false; return; }
      if (e.target?.closest?.(PTR_INTERACTIVE_SELECTOR)) { active = false; return; }
      active = true;
      directionLocked = false;
      verticalIntent = true;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      setDragging(true);
    };
    const onTouchMove = (e) => {
      if (!active || refreshingRef.current || isLocked()) return;
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;
      if (!directionLocked && (Math.abs(dy) >= PTR_DIRECTION_LOCK || Math.abs(dx) >= PTR_DIRECTION_LOCK)) {
        directionLocked = true;
        verticalIntent = Math.abs(dy) > Math.abs(dx);
      }
      if (directionLocked && !verticalIntent) { active = false; setPullState(0); return; }
      if (dy <= 0 || getScrollTop() > 0) { active = false; setPullState(0); return; }
      e.preventDefault();
      const next = PTR_MAX_PULL * (1 - Math.exp((-dy * PTR_RESIST) / PTR_MAX_PULL));
      setPullState(Math.min(PTR_MAX_PULL, next));
    };
    const onTouchEnd = () => {
      setDragging(false);
      if (!active) return;
      active = false;
      if (pullRef.current >= PTR_THRESHOLD) {
        refreshingRef.current = true;
        setRefreshing(true);
        setPullState(PTR_THRESHOLD - 6);
        setTimeout(() => window.location.reload(), 550);
      } else {
        setPullState(0);
      }
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [containerRef]);

  return { pull, refreshing, dragging };
}

function PullToRefreshIndicator({ pull, refreshing, dragging }) {
  const progress = Math.min(1, pull / PTR_THRESHOLD);
  const ready = progress >= 1;
  const visible = refreshing || pull > 0;
  const label = refreshing ? "Memuat ulang…" : ready ? "Lepas untuk refresh" : "Tarik untuk refresh";
  return (
    <div style={{
      position: "absolute", top: -PTR_MAX_PULL, left: 0, right: 0, height: PTR_MAX_PULL, zIndex: 5,
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end",
      gap: 6, paddingBottom: 12, pointerEvents: "none",
    }}>
      <div style={{
        width: 36, height: 36, borderRadius: "50%", background: "#FFFFFF",
        display: "flex", alignItems: "center", justifyContent: "center",
        boxShadow: "0 4px 14px rgba(23,24,28,0.12)",
        border: `1.5px solid ${ready || refreshing ? C.brand : "#EAEBEF"}`,
        opacity: visible ? 1 : 0,
        transform: `scale(${refreshing ? 1 : 0.55 + progress * 0.45})`,
        transition: dragging ? "border-color 0.15s, box-shadow 0.15s" : "opacity 0.22s ease, transform 0.3s cubic-bezier(0.34,1.56,0.64,1), border-color 0.15s, box-shadow 0.15s",
      }}>
        <RefreshCw
          size={16}
          color={ready || refreshing ? C.brand : "#B0B0BA"}
          style={{
            animation: refreshing ? "pspin 0.7s linear infinite" : "none",
            transform: refreshing ? "none" : `rotate(${progress * 220}deg)`,
            transition: dragging ? "none" : "transform 0.25s ease",
          }}
        />
      </div>
      <div style={{
        fontSize: 10, fontWeight: 700, color: ready || refreshing ? C.brand : "#9A9AA6", fontFamily: FF,
        opacity: visible && pull > 24 ? 1 : 0,
        transition: dragging ? "none" : "opacity 0.2s ease",
        whiteSpace: "nowrap",
      }}>
        {label}
      </div>
    </div>
  );
}

export default function DtuApp() {
  const router = useRouter();
  const [phase, setPhase] = useState("loading"); // loading | pending | ready
  const [link, setLink] = useState(null);
  const [me, setMe] = useState(null);
  const [tl, setTl] = useState(null);
  const [tab, setTab] = useState("home");
  const [toast, setToast] = useState(null);
  const [success, setSuccess] = useState(null);
  const [waLink, setWaLink] = useState(null);
  const [preview, setPreview] = useState(false);
  const [notifCount, setNotifCount] = useState(0);
  const [pushStatus, setPushStatus] = useState(null);
  const toastRef = useRef(null);
  const ptrRef = useRef(null);
  const { pull, refreshing, dragging } = usePullToRefresh(ptrRef);

  const flash = useCallback((msg, kind = "ok") => {
    setToast({ msg, kind }); clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/dtu/sw.js", { scope: "/dtu/" }).catch(() => {});
    const q = new URLSearchParams(window.location.search).get("tab"); if (q) setTab(q);
    setWaLink(buildWaLink(SANDRA_HELP_WA, SANDRA_HELP_TEXT));
    const onMsg = (e) => { if (e.data?.type === "dtu-push-navigate") { const t = new URL(e.data.url, location.origin).searchParams.get("tab"); if (t) setTab(t); } };
    navigator.serviceWorker?.addEventListener?.("message", onMsg);
    return () => navigator.serviceWorker?.removeEventListener?.("message", onMsg);
  }, []);

  const resolve = useCallback(async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u?.user) { router.replace("/sandra/m/login?next=%2Fdtu"); return; }
    const pid = new URLSearchParams(window.location.search).get("admin_preview");
    if (pid) {
      const { data, error } = await supabase.rpc("dtu_preview_person", { p_id: pid });
      if (error) { setLink({ status: "error", message: errMsg(error), email: u.user.email }); setPhase("pending"); return; }
      PREVIEW.on = true; setPreview(true); setMe(data.person); setTl(data.tl); setPhase("ready"); return;
    }
    const { data, error } = await supabase.rpc("dtu_link_me");
    if (error) { setLink({ status: "error", message: errMsg(error), email: u.user.email }); setPhase("pending"); return; }
    if (data?.status !== "ok") { setLink({ ...data, email: data?.email || u.user.email }); setPhase("pending"); return; }
    setMe(data.person); setTl(data.tl); setPhase("ready");
  }, [router]);
  useEffect(() => { resolve(); }, [resolve]);

  useEffect(() => {
    if (!me?.id) return;
    let alive = true;
    const load = async () => {
      const { count } = await supabase.from("dtu_notification").select("id", { count: "exact", head: true }).eq("person_id", me.id).is("read_at", null);
      if (alive) setNotifCount(count || 0);
    };
    load();
    getPushStatus().then((s) => { if (alive) setPushStatus(s); });
    const onVis = () => { if (document.visibilityState === "visible") { load(); getPushStatus().then((s) => { if (alive) setPushStatus(s); }); } };
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; document.removeEventListener("visibilitychange", onVis); };
  }, [me?.id, tab]);

  const signOut = async () => { await supabase.auth.signOut(); router.replace("/sandra/m/login"); };

  if (phase === "loading") return <div style={{ minHeight: "100svh", display: "flex", alignItems: "center", justifyContent: "center", background: C.bg }}><HubLogoLoader variant="sandra" /></div>;
  if (phase === "pending") return <PendingScreen status={link?.status === "no_auth" ? "not_registered" : link?.status} message={link?.message} email={link?.email} onRetry={resolve} onSignOut={signOut} />;

  const isTL = me.role === "tl", isSM = me.role === "sm";
  const tabs = isSM
    ? [["home", "Ringkasan", LayoutGrid], ["tim", "Tim TL", Users], ["mutasi", "Mutasi", ArrowLeftRight], ["kartu", "Lacak", Search], ["notif", "Notif", Bell]]
    : isTL
    ? [["home", "Beranda", Home], ["ambil", "Ambil", PackageCheck], ["alokasi", "Alokasi", Send], ["tim", "Tim", Users], ["notif", "Notif", Bell]]
    : [["home", "Beranda", Home], ["aktivitas", "Aktivitas", ClipboardList], ["dashboard", "Dashboard", LayoutDashboard], ["profil", "Profil", UserRound]];
  const baseTab = tab.split(":")[0];
  const inTabs = tabs.some((t) => t[0] === baseTab);
  const active = baseTab === "mutasi" || baseTab === "notif" || inTabs ? baseTab : "home";

  return (
    <div style={{ minHeight: "100svh", background: C.bg, color: C.hi, fontFamily: FF, WebkitFontSmoothing: "antialiased", overscrollBehaviorY: "none" }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700;9..40,800&display=swap');*,*::before,*::after{box-sizing:border-box}html,body{overscroll-behavior-y:none;height:100%}@keyframes pspin{to{transform:rotate(360deg)}}`}</style>
      <div style={{
        position: "sticky", top: 0, zIndex: 20, maxWidth: 560, margin: "0 auto",
        padding: "calc(env(safe-area-inset-top,0px) + 34px) 16px 16px",
        background: "rgba(244,245,247,0.86)", backdropFilter: "blur(18px) saturate(1.5)", WebkitBackdropFilter: "blur(18px) saturate(1.5)",
        borderBottom: "1px solid rgba(23,24,28,0.06)", boxShadow: "0 6px 20px rgba(23,24,28,0.05)",
      }}>
        <Header me={me} tl={tl} onSignOut={preview ? () => (window.history.length > 1 ? router.back() : router.push("/dashboard")) : signOut} waLink={waLink} simple={!isTL && !isSM} notifCount={notifCount} pushOff={pushStatus === "off"} onNotif={() => setTab("notif")} />
      </div>
      <div ref={ptrRef} style={{ position: "relative" }}>
        <PullToRefreshIndicator pull={pull} refreshing={refreshing} dragging={dragging} />
        <div style={{
          maxWidth: 560, margin: "0 auto", padding: "2px 16px calc(env(safe-area-inset-bottom,0px) + 108px)",
          transform: pull !== 0 ? `translateY(${pull}px)` : "none",
          transition: dragging ? "none" : "transform 0.32s cubic-bezier(0.34,1.56,0.64,1)",
        }}>
        {preview && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 13px", borderRadius: 14, background: "#17181C", color: "#fff", marginBottom: 12 }}>
            <Eye size={17} style={{ flexShrink: 0 }} />
            <div style={{ flex: 1, fontSize: 12.5, fontWeight: 700, lineHeight: 1.4 }}>Mode pratinjau SPM — tampilan persis seperti {me.full_name}. Hanya lihat, aksi tidak dijalankan.</div>
            <button onClick={() => (window.history.length > 1 ? router.back() : router.push("/dashboard"))} style={{ height: 32, padding: "0 11px", borderRadius: 9, border: "none", background: "rgba(255,255,255,0.16)", color: "#fff", fontFamily: FF, fontSize: 12, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}><ArrowLeft size={14} /> Kembali</button>
          </div>
        )}
        {!inTabs && active !== "home" && <button onClick={() => setTab("home")} style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 34, padding: "0 12px", borderRadius: 10, border: `1px solid ${C.line}`, background: "#fff", color: C.mid, fontFamily: FF, fontSize: 12.5, fontWeight: 700, marginBottom: 12, cursor: "pointer" }}><ArrowLeft size={14} /> Beranda</button>}
        {active === "mutasi"
          ? <MutasiScreen me={me} preview={preview} flash={flash} setSuccess={setSuccess} />
          : isSM
          ? <SMScreens tab={active} me={me} preview={preview} NotifScreen={NotifScreen} flash={flash} />
          : isTL
          ? <TLScreens tab={active} me={me} flash={flash} setSuccess={setSuccess} setTab={setTab} />
          : <AEScreens tab={tab} me={me} tl={tl} flash={flash} setSuccess={setSuccess} setTab={setTab} onSignOut={signOut} waLink={waLink} />}
        </div>
      </div>
      <nav style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 40, background: "rgba(255,255,255,0.96)", backdropFilter: "blur(12px)", borderTop: `1px solid ${C.line}`, paddingBottom: "calc(env(safe-area-inset-bottom,0px) + 12px)" }}>
        <div style={{ maxWidth: 560, margin: "0 auto", display: "flex" }}>
          {tabs.map(([k, label, Icon]) => (
            <button key={k} onClick={() => { setTab(k); window.scrollTo({ top: 0 }); }} style={{ position: "relative", flex: 1, height: 62, border: "none", background: "none", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, color: active === k ? C.brand : C.lo, fontFamily: FF, fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
              <span style={{ position: "absolute", top: 0, left: "50%", width: active === k ? 26 : 0, height: 3, borderRadius: "0 0 4px 4px", background: C.brand, transform: "translateX(-50%)", transition: "width 0.22s cubic-bezier(0.34,1.56,0.64,1)" }} />
              <Icon size={21} strokeWidth={active === k ? 2.4 : 2} />{label}
            </button>
          ))}
        </div>
      </nav>
      {toast && <div style={{ position: "fixed", left: 16, right: 16, bottom: "calc(env(safe-area-inset-bottom,0px) + 76px)", zIndex: 120, maxWidth: 528, margin: "0 auto", padding: "13px 15px", borderRadius: 14, background: toast.kind === "err" ? C.red : C.hi, color: "#fff", fontSize: 13.5, fontWeight: 700, boxShadow: "0 10px 30px rgba(0,0,0,0.2)" }}>{toast.msg}</div>}
      {success && <SuccessOverlay {...success} onDone={() => setSuccess(null)} />}
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  if (h < 11) return "Selamat Pagi";
  if (h < 15) return "Selamat Siang";
  if (h < 18) return "Selamat Sore";
  return "Selamat Malam";
}
function Header({ me, tl, onSignOut, waLink, simple, notifCount, pushOff, onNotif }) {
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12, color: C.mid, fontWeight: 600 }}>{greeting()},</div>
          <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-0.02em", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{me.full_name}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          {simple ? (
            <button onClick={onNotif} title="Notifikasi" style={{ position: "relative", width: 44, height: 44, borderRadius: 14, border: `1px solid ${C.line}`, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", color: C.mid, cursor: "pointer" }}>
              <Bell size={19} />
              {notifCount > 0 && <span style={{ position: "absolute", top: -4, right: -4, minWidth: 17, height: 17, borderRadius: 9, background: C.brand, color: "#fff", fontSize: 9.5, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 3px", border: "2px solid #F4F5F7" }}>{notifCount > 99 ? "99+" : notifCount}</span>}
              {notifCount === 0 && pushOff && <span style={{ position: "absolute", top: -2, right: -2, width: 13, height: 13, borderRadius: 7, background: C.brand, border: "2px solid #F4F5F7" }} />}
            </button>
          ) : (
            <>
              {waLink && <a href={waLink} target="_blank" rel="noopener noreferrer" style={{ width: 36, height: 36, borderRadius: 11, border: `1px solid ${C.line}`, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", color: C.mid }}><WhatsAppIcon size={16} /></a>}
              <button onClick={onSignOut} title="Keluar" style={{ width: 36, height: 36, borderRadius: 11, border: "1px solid #F6C6C6", background: "#FDECEC", display: "flex", alignItems: "center", justifyContent: "center", color: C.brand, cursor: "pointer" }}><LogOut size={15} /></button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════ TEAM LEADER ═══════════════════════════════ */
function TLScreens({ tab, me, flash, setSuccess, setTab }) {
  const [ov, setOv] = useState(null);
  const [team, setTeam] = useState([]);
  const [cards, setCards] = useState([]);
  const [allocs, setAllocs] = useState([]);
  const [basts, setBasts] = useState([]);
  const [cases, setCases] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [o, t, c, a, b, k] = await Promise.all([
      supabase.rpc("dtu_tl_overview", { p_tl: me.id }),
      supabase.from("dtu_person").select("id,sales_code,full_name,email,phone,status,auth_user_id,linked_at,source").eq("tl_id", me.id).order("full_name"),
      supabase.from("dtu_msisdn").select("id,msisdn,status,ae_id,ae_name,allocation_id,ftth_customer_no,ga_date,usage,delivered_at,received_at,retur_reason").eq("tl_id", me.id).limit(10000),
      supabase.from("dtu_allocation").select("*").eq("tl_id", me.id).order("created_at", { ascending: false }),
      supabase.from("dtu_bast").select("id,number,mdi,branch,expected_count,handed_count,created_at,claim_at").eq("tl_id", me.id).order("created_at", { ascending: false }),
      supabase.from("dtu_case").select("*").eq("tl_id", me.id).eq("status", "open").order("created_at", { ascending: false }),
    ]);
    setOv(o.data || { groups: [], handovers: [], stock: 0, open_alloc: 0 });
    setTeam(t.data || []); setCards(c.data || []); setAllocs(a.data || []); setBasts(b.data || []); setCases(k.data || []);
    setLoading(false);
  }, [me.id]);
  useEffect(() => { load(); }, [load]);

  if (loading) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={26} color={C.brand} /></div>;
  const props = { me, ov, team, cards, allocs, basts, cases, reload: load, flash, setSuccess, setTab };
  if (tab === "ambil") return <TLAmbil {...props} />;
  if (tab === "alokasi") return <TLAlokasi {...props} />;
  if (tab === "tim") return <TLTim {...props} />;
  if (tab === "notif") return <NotifScreen me={me} flash={flash} />;
  return <TLHome {...props} />;
}

function countBy(cards, key = "status") { const m = {}; cards.forEach((c) => { m[c[key]] = (m[c[key]] || 0) + 1; }); return m; }

/** Filter "Periode" di HeroCard — mulai Desember 2026 (bulan fitur ini
 * dirilis), daftar bulan bertambah otomatis seiring waktu. "" = Semua
 * Periode (ringkasan status kumulatif, perilaku lama). */
const PTR_PERIOD_START = { y: 2026, m: 12 };
const PERIOD_MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
function periodOptions() {
  const now = new Date();
  const opts = [{ value: "", label: "Semua Periode" }];
  let y = PTR_PERIOD_START.y, m = PTR_PERIOD_START.m;
  while (y < now.getFullYear() || (y === now.getFullYear() && m <= now.getMonth() + 1)) {
    opts.push({ value: `${y}-${String(m).padStart(2, "0")}`, label: `${PERIOD_MONTHS_ID[m - 1]} ${y}` });
    m++; if (m > 12) { m = 1; y++; }
  }
  return opts;
}
function inPeriod(iso, period) {
  if (!period || !iso) return false;
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` === period;
}

function TLHome({ me, ov, cards, cases, team, setTab, reload }) {
  const [aeId, setAeId] = useState("");
  const [period, setPeriod] = useState("");
  const scopedCards = aeId ? cards.filter((c) => c.ae_id === aeId) : cards;
  const s = countBy(scopedCards);
  const ready = (ov.groups || []).reduce((a, g) => a + g.ready, 0);
  const waiting = (ov.groups || []).reduce((a, g) => a + g.waiting, 0);
  const pend = (ov.handovers || []).filter((h) => h.status !== "awaiting_sender").length;
  const avail = ov.stock - ov.open_alloc;
  const firstName = (n) => (n || "").split(" ")[0];
  const aeOptions = [
    { value: "", label: `${firstName(me.full_name)} · ${me.sales_code} (Semua)` },
    ...(team || []).map((t) => ({ value: t.id, label: `${firstName(t.full_name)} · ${t.sales_code}` })),
  ];
  const periodLabel = periodOptions().find((o) => o.value === period)?.label;
  const pDiterima = scopedCards.filter((c) => inPeriod(c.received_at, period)).length;
  const pDiserahkan = scopedCards.filter((c) => inPeriod(c.delivered_at, period)).length;
  const pGA = scopedCards.filter((c) => inPeriod(c.ga_date, period)).length;
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10, gap: 8 }}>
        <PillSelect value={aeId} onChange={setAeId} options={aeOptions} />
        <PillSelect value={period} onChange={setPeriod} options={periodOptions()} />
      </div>
      <HeroCard
        label={period ? `${aeId ? "Kartu AE ini" : "Kartu tim Anda"} · ${periodLabel}` : aeId ? "Kartu AE ini" : "Kartu di tim Anda"}
        value={(period ? pDiterima : (s.bast || 0) + (s.di_ae || 0) + (s.delivered || 0) + (s.ga || 0) + (s.usage || 0)).toLocaleString("id-ID")}
        caption={period ? "Kartu diterima periode ini" : `${s.delivered || 0} sudah diserahkan`}
        onRefresh={reload}
        stats={period ? [
          { label: "Diterima", value: pDiterima },
          { label: "Diserahkan", value: pDiserahkan },
          { label: "GA", value: pGA, color: "#8CF0C4" },
        ] : [
          { label: "TL", value: s.bast || 0 },
          { label: "AE", value: s.di_ae || 0 },
          { label: "Delivered", value: s.delivered || 0 },
          { label: "GA", value: (s.ga || 0) + (s.usage || 0), color: "#8CF0C4" },
        ]}
      />
      <SectionTitle>Perlu tindakan</SectionTitle>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <ActionRow icon={<PackageCheck size={18} />} title={`${ready} kartu siap diambil di MDI`} sub={waiting ? `${waiting} kartu masih menunggu verifikasi Admin Circle` : "Konfirmasi jumlah setelah kartu dihitung"} onClick={() => setTab("ambil")} hot={ready > 0 || pend > 0} badge={pend ? `${pend} perlu respons` : null} />
        <ActionRow icon={<Send size={18} />} title={`${Math.max(avail, 0)} kartu belum dialokasikan`} sub="Isi jumlah kartu untuk tiap AE" onClick={() => setTab("alokasi")} hot={avail > 0} />
        <ActionRow icon={<AlertTriangle size={18} />} title={`${cases.length} kasus selisih terbuka`} sub="Dilaporkan AE atau terdeteksi sistem" onClick={() => setTab("tim")} hot={cases.length > 0} />
        <ActionRow icon={<ArrowLeftRight size={18} />} title="Mutasi kartu" sub="Pindahkan ke SM / TL lain / Partner, atau tarik kartu dari AE yang resign" onClick={() => setTab("mutasi")} />
      </div>
    </>
  );
}
const ActionRow = ({ icon, title, sub, onClick, hot, badge }) => (
  <Card onClick={onClick} style={{ padding: 13, display: "flex", alignItems: "center", gap: 12 }}>
    <div style={{
      width: 42, height: 42, borderRadius: 13, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
      background: hot ? "linear-gradient(150deg,#ED1C24,#C6168D)" : C.sub,
      color: hot ? "#fff" : C.lo,
      boxShadow: hot ? "0 4px 10px rgba(198,22,141,0.28)" : "none",
    }}>{icon}</div>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 14, fontWeight: 800 }}>{title}</div>
      <div style={{ fontSize: 12, color: C.mid, fontWeight: 600, marginTop: 2 }}>{sub}</div>
    </div>
    {badge && <span style={{ fontSize: 10.5, fontWeight: 800, color: "#fff", background: C.brand, borderRadius: 99, padding: "3px 8px", flexShrink: 0 }}>{badge}</span>}
    <ChevronRight size={17} color={C.lo} style={{ flexShrink: 0 }} />
  </Card>
);
/** Grid jalan-pintas "Menu Anda" ala MartaHub Mobile - tiap ikon diberi
 * warna aksen sendiri (bukan seragam merah) supaya gampang di-scan. */
const MenuItem = ({ icon: Icon, label, color, onClick }) => (
  <button onClick={onClick} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 7, background: "none", border: "none", cursor: "pointer", fontFamily: FF, padding: 0 }}>
    <div style={{ width: 50, height: 50, borderRadius: 15, background: `linear-gradient(150deg, ${color}, ${color}CC)`, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: `0 3px 8px ${color}30` }}>
      <Icon size={21} color="#fff" strokeWidth={2.1} />
    </div>
    <span style={{ fontSize: 11, fontWeight: 700, color: C.mid, textAlign: "center", lineHeight: 1.3 }}>{label}</span>
  </button>
);
/** Tombol "Aksi Cepat" — dua tombol besar berdampingan khusus AE, jalan
 * pintas paling sering dipakai (scan terima dari TL, scan serahkan ke
 * pelanggan) tanpa harus masuk ke Aktivitas dulu. */
const QuickAction = ({ icon, title, sub, color, onClick }) => (
  <button onClick={onClick} style={{
    flex: 1, minWidth: 0, textAlign: "left", cursor: "pointer", fontFamily: FF, border: "none",
    borderRadius: 20, padding: "16px 15px", minHeight: 104,
    background: `linear-gradient(140deg, ${color} 0%, ${color}CC 100%)`, color: "#fff",
    display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 14,
    boxShadow: `0 8px 18px ${color}3A`,
  }}>
    <div style={{ width: 36, height: 36, borderRadius: 11, background: "rgba(255,255,255,0.22)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{icon}</div>
    <div>
      <div style={{ fontSize: 14, fontWeight: 800, lineHeight: 1.25 }}>{title}</div>
      {sub && <div style={{ fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,0.8)", marginTop: 2 }}>{sub}</div>}
    </div>
  </button>
);
const MenuGrid = ({ children, title = "Menu Anda", cols = 4 }) => (
  <>
    <SectionTitle>{title}</SectionTitle>
    <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 22, padding: "20px 10px", boxShadow: C.md }}>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, 1fr)`, rowGap: 20 }}>{children}</div>
    </div>
  </>
);
/** "Perlu tindakan" sbg carousel 1 baris yg auto-geser tiap 4 detik,
 * mengikuti pola MissionCarousel di MartaHub Mobile (satu kartu penuh per
 * slide, titik indikator di bawah, berhenti sebentar saat user menyentuh).
 * Tiap kartu diringkas jadi 2 baris: judul (1 baris) + sub (1 baris). */
function ActionCarousel({ items }) {
  const [page, setPage] = useState(0);
  const trackRef = useRef(null);
  const pausedRef = useRef(false);
  useEffect(() => {
    const el = trackRef.current;
    if (!el || items.length < 2) return;
    const id = setInterval(() => {
      if (pausedRef.current) return;
      const next = (page + 1) % items.length;
      el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
      setPage(next);
    }, 4000);
    return () => clearInterval(id);
  }, [page, items.length]);
  return (
    <div>
      <style>{`.dtu-ac-track{scrollbar-width:none;-ms-overflow-style:none}.dtu-ac-track::-webkit-scrollbar{display:none;height:0;width:0}`}</style>
      <div
        ref={trackRef}
        className="dtu-ac-track"
        onScroll={(e) => { const i = Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth); if (i !== page) setPage(i); }}
        onTouchStart={() => { pausedRef.current = true; }}
        onTouchEnd={() => { setTimeout(() => { pausedRef.current = false; }, 4000); }}
        onMouseDown={() => { pausedRef.current = true; }}
        onMouseUp={() => { setTimeout(() => { pausedRef.current = false; }, 4000); }}
        style={{ display: "flex", overflowX: "auto", scrollSnapType: "x mandatory", WebkitOverflowScrolling: "touch" }}
      >
        {items.map((it, i) => (
          <div key={i} style={{ flex: "0 0 100%", maxWidth: "100%", boxSizing: "border-box", scrollSnapAlign: "start" }}>
            <ActionCarouselCard {...it} />
          </div>
        ))}
      </div>
      {items.length > 1 && (
        <div style={{ display: "flex", justifyContent: "center", gap: 6, marginTop: 10 }}>
          {items.map((_, i) => <span key={i} style={{ width: i === page ? 16 : 6, height: 6, borderRadius: 3, background: i === page ? C.brand : C.line, transition: "width .2s" }} />)}
        </div>
      )}
    </div>
  );
}
function ActionCarouselCard({ icon, accent, title, sub, onClick, badge }) {
  return (
    <button onClick={onClick} style={{
      width: "100%", minHeight: 78, boxSizing: "border-box", textAlign: "left", cursor: "pointer", fontFamily: FF,
      display: "flex", alignItems: "center", gap: 13, borderRadius: 20, padding: "14px 16px",
      background: `linear-gradient(135deg, ${accent}14 0%, #FFFFFF 55%)`, border: `1px solid ${accent}30`,
    }}>
      <div style={{ flexShrink: 0, width: 44, height: 44, borderRadius: 13, background: `linear-gradient(150deg, ${accent}, ${accent}CC)`, display: "flex", alignItems: "center", justifyContent: "center" }}>{icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: C.hi, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</div>
        <div style={{ marginTop: 3, fontSize: 11.5, color: C.mid, lineHeight: 1.4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sub}</div>
      </div>
      {badge && <span style={{ flexShrink: 0, fontSize: 10.5, fontWeight: 800, color: "#fff", background: C.brand, borderRadius: 99, padding: "3px 8px" }}>{badge}</span>}
      <div style={{ flexShrink: 0, width: 26, height: 26, borderRadius: 999, background: `${accent}14`, display: "flex", alignItems: "center", justifyContent: "center" }}><ChevronRight size={15} color={accent} /></div>
    </button>
  );
}

const HO_LABEL = { awaiting_sender: ["Menunggu persetujuan pengirim", C.amber], awaiting_tl: ["Ditolak pengirim — hitung ulang", C.red], awaiting_tl_ack: ["Pengirim menandai selisih — periksa", C.blue] };

function TLAmbil({ ov, basts, reload, flash, setSuccess }) {
  const [form, setForm] = useState(null); // { group | handover }
  const [count, setCount] = useState("");
  const [busy, setBusy] = useState(false);
  const [ack, setAck] = useState(null);
  const [ackItems, setAckItems] = useState([]);
  const [note, setNote] = useState("");

  const submit = async () => {
    const n = parseInt(count, 10);
    if (!Number.isFinite(n) || n < 0) { flash("Isi jumlah kartu yang Anda hitung", "err"); return; }
    setBusy(true);
    const g = form.group, h = form.handover;
    const { error } = await mut("dtu_tl_submit_count", h
      ? { p_sender: h.sender_id, p_mdi: h.mdi, p_branch: h.branch, p_count: n, p_handover: h.id }
      : { p_sender: g.sender_id, p_mdi: g.mdi, p_branch: g.branch, p_count: n });
    setBusy(false);
    if (error) { flash(errMsg(error), "err"); return; }
    setForm(null); setCount(""); kickEmail(supabase);
    setSuccess({ title: "Jumlah terkirim", sub: "Menunggu persetujuan pengirim. BAST terbit setelah disetujui." });
    reload();
  };
  const openAck = async (h) => {
    setAck(h); setNote("");
    const { data } = await supabase.from("dtu_handover_item").select("handed, dtu_msisdn(msisdn)").eq("handover_id", h.id).eq("handed", false);
    setAckItems((data || []).map((x) => x.dtu_msisdn?.msisdn));
  };
  const doAck = async (accept) => {
    if (!accept && !note.trim()) { flash("Tulis alasan menolak", "err"); return; }
    setBusy(true);
    const { error } = await mut("dtu_tl_ack", { p_handover: ack.id, p_accept: accept, p_note: note || null });
    setBusy(false);
    if (error) { flash(errMsg(error), "err"); return; }
    setAck(null); kickEmail(supabase);
    if (accept) setSuccess({ title: "BAST terbit", sub: "Kartu resmi pindah ke Anda. Lanjut alokasikan ke AE." }); else flash("Dikembalikan. Hitung ulang lalu kirim lagi.");
    reload();
  };
  const dl = async (id) => { try { await downloadBastPdf(supabase, id); } catch (e) { flash(errMsg(e), "err"); } };

  return (
    <>
      <Banner>Hitung kartu fisik di MDI, isi jumlahnya, lalu kirim. BAST terbit setelah pengirim (Admin Partner/Admin Area) menyetujui.</Banner>
      {(ov.handovers || []).length > 0 && <SectionTitle>Serah terima berjalan</SectionTitle>}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {(ov.handovers || []).map((h) => {
          const [lbl, col] = HO_LABEL[h.status] || [h.status, C.mid];
          return (
            <Card key={h.id}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 800 }}>{h.mdi}</div>
                <span style={{ fontSize: 11, fontWeight: 800, color: col }}>Putaran {h.round}</span>
              </div>
              <div style={{ fontSize: 12, color: C.mid, fontWeight: 600, marginTop: 2 }}>{h.branch} · pengirim {h.sender_name}</div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <Stat label="Whitelist" value={h.expected_count} /><Stat label="Hitungan Anda" value={h.tl_count ?? "-"} />
                {h.status === "awaiting_tl_ack" && <Stat label="Diserahkan" value={h.handed} color={C.blue} />}
              </div>
              <div style={{ marginTop: 10, fontSize: 12.5, fontWeight: 800, color: col }}>{lbl}</div>
              {h.last_note && <div style={{ fontSize: 12.5, color: C.mid, marginTop: 4 }}>Catatan: {h.last_note}</div>}
              {h.status === "awaiting_tl" && <Btn style={{ width: "100%", marginTop: 10 }} onClick={() => { setForm({ handover: h }); setCount(""); }}>Hitung ulang & kirim</Btn>}
              {h.status === "awaiting_tl_ack" && <Btn style={{ width: "100%", marginTop: 10 }} onClick={() => openAck(h)}>Periksa selisih</Btn>}
            </Card>
          );
        })}
      </div>
      <SectionTitle>Kartu dari MDI</SectionTitle>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {(ov.groups || []).length === 0 && <Card><Empty text="Belum ada kartu untuk Anda." /></Card>}
        {(ov.groups || []).map((g) => {
          const busyGroup = (ov.handovers || []).some((h) => h.sender_id === g.sender_id && h.mdi === g.mdi && h.branch === g.branch);
          return (
            <Card key={`${g.sender_id}${g.mdi}${g.branch}`}>
              <div style={{ fontSize: 14, fontWeight: 800 }}>{g.mdi}</div>
              <div style={{ fontSize: 12, color: C.mid, fontWeight: 600, marginTop: 2 }}>{g.branch} · pengirim {g.sender_name}</div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <Stat label="Siap diambil" value={g.ready} color={C.blue} /><Stat label="Menunggu verifikasi" value={g.waiting} color={C.lo} />
              </div>
              {g.ready > 0 && !busyGroup && <Btn style={{ width: "100%", marginTop: 10 }} onClick={() => { setForm({ group: g }); setCount(String(g.ready)); }}><CheckCircle2 size={17} /> Konfirmasi jumlah</Btn>}
              {g.waiting > 0 && <div style={{ fontSize: 11.5, color: C.lo, fontWeight: 600, marginTop: 8 }}>Kartu yang belum diverifikasi Admin Circle belum boleh diterima.</div>}
            </Card>
          );
        })}
      </div>
      <SectionTitle>BAST saya</SectionTitle>
      <Card style={{ padding: 6 }}>
        {basts.length === 0 && <Empty text="Belum ada BAST." />}
        {basts.map((b) => (
          <div key={b.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 10px", borderBottom: `1px solid ${C.line}` }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 800 }}>{b.number}</div>
              <div style={{ fontSize: 11.5, color: C.mid, fontWeight: 600 }}>{b.mdi} · {b.handed_count}/{b.expected_count} kartu · {fmtD(b.created_at)}</div>
            </div>
            <button onClick={() => dl(b.id)} style={{ width: 38, height: 38, borderRadius: 11, border: `1px solid ${C.line}`, background: "#fff", color: C.mid, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><FileDown size={17} /></button>
          </div>
        ))}
      </Card>

      {form && (
        <Sheet title="Konfirmasi jumlah kartu" onClose={() => setForm(null)}>
          <div style={{ padding: "0 18px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 13, color: C.mid, fontWeight: 600 }}>
              {(form.group || form.handover).mdi} · {(form.group || form.handover).branch}<br />
              Kartu di whitelist: <b style={{ color: C.hi }}>{form.group ? form.group.ready : form.handover.expected_count}</b>
            </div>
            <div><Label>Jumlah kartu fisik yang Anda hitung</Label><Input inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))} /></div>
            {count !== "" && parseInt(count, 10) !== (form.group ? form.group.ready : form.handover.expected_count) &&
              <Banner tone="warn">Jumlah berbeda dengan whitelist. Pengirim akan menandai MSISDN yang tidak diserahkan sebelum BAST terbit.</Banner>}
            <Btn onClick={submit} disabled={busy}>{busy ? <Spinner size={17} color="#fff" /> : <><Send size={16} /> Kirim ke pengirim</>}</Btn>
          </div>
        </Sheet>
      )}
      {ack && (
        <Sheet title="Periksa selisih" onClose={() => setAck(null)}>
          <div style={{ padding: "0 18px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 13, color: C.mid, fontWeight: 600 }}>Pengirim menandai {ackItems.length} MSISDN tidak diserahkan. Cocokkan dengan kartu fisik di tangan Anda.</div>
            <div style={{ maxHeight: 220, overflow: "auto", border: `1px solid ${C.line}`, borderRadius: 12 }}>
              {ackItems.map((m) => <div key={m} style={{ padding: "9px 12px", borderBottom: `1px solid ${C.line}`, fontSize: 14, fontWeight: 700, color: C.red }}>{m}</div>)}
            </div>
            {ack.last_note && <div style={{ fontSize: 12.5, color: C.mid }}>Catatan pengirim: {ack.last_note}</div>}
            <div><Label>Catatan (wajib bila menolak)</Label><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="opsional bila setuju" /></div>
            <Btn kind="green" onClick={() => doAck(true)} disabled={busy}><CheckCircle2 size={17} /> Setuju, terbitkan BAST</Btn>
            <Btn kind="danger" onClick={() => doAck(false)} disabled={busy}>Tidak sesuai, hitung ulang</Btn>
          </div>
        </Sheet>
      )}
    </>
  );
}

function TLAlokasi({ ov, team, cards, allocs, reload, flash, setSuccess }) {
  const [qty, setQty] = useState({});
  const [busy, setBusy] = useState(false);
  const [scanFor, setScanFor] = useState(null);
  const [scanKey, setScanKey] = useState(0);
  const avail = ov.stock - ov.open_alloc;
  const recv = useMemo(() => countBy(cards.filter((c) => c.allocation_id), "allocation_id"), [cards]);
  const activeAE = team.filter((a) => a.status === "active");
  const totalInput = Object.values(qty).reduce((a, v) => a + (parseInt(v, 10) || 0), 0);

  const save = async () => {
    const rows = Object.entries(qty).map(([ae, v]) => [ae, parseInt(v, 10) || 0]).filter(([, v]) => v > 0);
    if (!rows.length) { flash("Isi jumlah untuk minimal satu AE", "err"); return; }
    if (totalInput > avail) { flash(`Total ${totalInput} melebihi stok ${avail}`, "err"); return; }
    setBusy(true);
    for (const [ae, v] of rows) {
      const { error } = await mut("dtu_tl_allocate", { p_ae: ae, p_qty: v });
      if (error) { setBusy(false); flash(errMsg(error), "err"); reload(); return; }
    }
    setBusy(false); setQty({});
    setSuccess({ title: "Alokasi tersimpan", sub: "AE mendapat notifikasi untuk scan terima." });
    reload();
  };
  const cancel = async (a) => {
    const r = recv[a.id] || 0;
    if (!confirm(r ? `Tutup alokasi di ${r} kartu yang sudah diterima?` : "Batalkan alokasi ini?")) return;
    const { error } = await mut("dtu_tl_update_allocation", { p_id: a.id, p_qty: 0 });
    if (error) flash(errMsg(error), "err"); else { flash("Alokasi diperbarui"); reload(); }
  };
  const onScan = async ({ phone, raw }) => {
    const { data, error } = await mut("dtu_scan_receive", { p_raw: raw || phone, p_ae: scanFor.id });
    if (error) flash(errMsg(error), "err");
    else if (!data.ok) flash(`${data.msisdn}: ${data.reason}`, "err");
    else { flash(`${data.msisdn} diterima ${scanFor.full_name} (${data.received}/${data.qty})`); playSuccess(); }
    reload(); setScanKey((k) => k + 1);
  };
  const aeName = (id) => team.find((t) => t.id === id)?.full_name || "-";

  return (
    <>
      <Card>
        <div style={{ display: "flex", gap: 8 }}>
          <Stat label="Stok di TL" value={ov.stock} sub="sudah BAST, belum di AE" />
          <Stat label="Belum dialokasikan" value={Math.max(avail, 0)} color={avail > 0 ? C.brand : C.hi} />
        </div>
      </Card>
      <SectionTitle>Alokasi baru</SectionTitle>
      <Card style={{ padding: 6 }}>
        {activeAE.length === 0 && <Empty icon={<Users size={26} />} text="Belum ada AE aktif. Tambahkan di menu Tim." />}
        {activeAE.map((a) => (
          <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", borderBottom: `1px solid ${C.line}` }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.full_name}</div>
              <div style={{ fontSize: 11.5, color: C.mid, fontWeight: 600 }}>Memegang {cards.filter((c) => c.ae_id === a.id && c.status === "di_ae").length} kartu</div>
            </div>
            <Input inputMode="numeric" placeholder="0" value={qty[a.id] || ""} onChange={(e) => setQty((q) => ({ ...q, [a.id]: e.target.value.replace(/\D/g, "") }))} style={{ width: 76, height: 42, textAlign: "center", fontWeight: 800 }} />
          </div>
        ))}
        {activeAE.length > 0 && (
          <div style={{ padding: 10 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: totalInput > avail ? C.red : C.mid, marginBottom: 8 }}>Total {totalInput} dari {Math.max(avail, 0)} kartu tersedia</div>
            <Btn style={{ width: "100%" }} onClick={save} disabled={busy || totalInput === 0}>{busy ? <Spinner size={17} color="#fff" /> : "Simpan alokasi"}</Btn>
          </div>
        )}
      </Card>
      <SectionTitle>Alokasi berjalan</SectionTitle>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {allocs.filter((a) => a.status === "open").length === 0 && <Card><Empty text="Tidak ada alokasi terbuka." /></Card>}
        {allocs.filter((a) => a.status === "open").map((a) => {
          const r = recv[a.id] || 0;
          return (
            <Card key={a.id} style={{ padding: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div><div style={{ fontSize: 14, fontWeight: 800 }}>{aeName(a.ae_id)}</div><div style={{ fontSize: 11.5, color: C.mid, fontWeight: 600 }}>{fmtDT(a.created_at)}</div></div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>{r}<span style={{ color: C.lo, fontSize: 14 }}>/{a.qty}</span></div>
              </div>
              <div style={{ height: 6, background: C.sub, borderRadius: 99, marginTop: 10, overflow: "hidden" }}><div style={{ width: `${(r / a.qty) * 100}%`, height: "100%", background: C.mag }} /></div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <Btn kind="ghost" style={{ flex: 1, height: 40, fontSize: 13 }} onClick={() => { setScanFor(team.find((t) => t.id === a.ae_id)); setScanKey((k) => k + 1); }}><QrCode size={15} /> Scan atas nama AE</Btn>
                <Btn kind="danger" style={{ height: 40, fontSize: 13 }} onClick={() => cancel(a)}>{r ? "Tutup" : "Batal"}</Btn>
              </div>
            </Card>
          );
        })}
      </div>
      {scanFor && <QRScannerSheet key={scanKey} title={`Scan untuk ${scanFor.full_name}`} submitLabel="Terima kartu" hint="Dipakai bila HP AE bermasalah. Kartu langsung tercatat milik AE ini." onDetect={onScan} onClose={() => setScanFor(null)} />}
    </>
  );
}

function TLTim({ me, team, cards, cases, reload, flash }) {
  const [edit, setEdit] = useState(null);
  const [f, setF] = useState({});
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState(null);
  const [resolve, setResolve] = useState(null);
  const [resText, setResText] = useState("");
  const [del, setDel] = useState(null);      // { ae, check }
  const [pull, setPull] = useState(true);
  const stats = useMemo(() => {
    const m = {}; cards.forEach((c) => { if (!c.ae_id) return; const s = (m[c.ae_id] ||= { di_ae: 0, delivered: 0, ga: 0, usage: 0 }); if (s[c.status] !== undefined) s[c.status]++; });
    return m;
  }, [cards]);
  const openEdit = (a) => { setEdit(a || {}); setF({ full_name: a?.full_name || "", email: a?.email || "", phone: a?.phone || "", sales_code: a?.sales_code?.startsWith("DTU-") ? "" : a?.sales_code || "" }); };
  const save = async () => {
    setBusy(true);
    const { error } = await mut("dtu_tl_upsert_ae", { p_id: edit.id || null, p_full_name: f.full_name, p_email: f.email, p_phone: f.phone, p_sales_code: f.sales_code || null });
    setBusy(false);
    if (error) { flash(errMsg(error), "err"); return; }
    setEdit(null); flash(edit.id ? "Data AE diperbarui" : f.email.trim() ? "AE ditambahkan. Minta AE login dengan Gmail tersebut." : "AE ditambahkan. Gmail bisa diisi nanti — kartu tetap bisa diberikan."); reload();
  };
  const toggle = async (a) => {
    const on = a.status !== "active";
    if (!on && !confirm(`Nonaktifkan ${a.full_name}?`)) return;
    const { error } = await mut("dtu_tl_set_ae_status", { p_id: a.id, p_active: on });
    if (error) flash(errMsg(error), "err"); else { flash(on ? "AE diaktifkan" : "AE dinonaktifkan"); reload(); }
  };
  const openDelete = async (a) => {
    const { data, error } = await supabase.rpc("dtu_person_delete_check", { p_id: a.id });
    if (error) { flash(errMsg(error), "err"); return; }
    setPull(true); setDel({ ae: a, check: data || {} });
  };
  const doDelete = async () => {
    setBusy(true);
    const { data, error } = await mut("dtu_delete_person", { p_id: del.ae.id, p_pull_back: pull, p_reason: "Dihapus TL" });
    setBusy(false);
    if (error) { flash(errMsg(error), "err"); return; }
    setDel(null);
    flash(`${del.ae.full_name} dihapus.${data.pulled_back ? ` ${data.pulled_back} kartu kembali ke stok Anda.` : ""} Riwayat ${data.progress_kept} kartu tetap tersimpan.`);
    reload();
  };
  const pullBack = async (c) => {
    if (!confirm(`Tarik ${c.msisdn} kembali ke stok TL?`)) return;
    const { error } = await mut("dtu_tl_pull_back", { p_msisdn_id: c.id });
    if (error) flash(errMsg(error), "err"); else { flash("Kartu ditarik ke stok TL"); reload(); }
  };
  const doResolve = async () => {
    const { error } = await mut("dtu_resolve_case", { p_id: resolve.id, p_resolution: resText || "Selesai" });
    if (error) flash(errMsg(error), "err"); else { setResolve(null); setResText(""); flash("Kasus ditutup"); reload(); }
  };
  const aeName = (id, snap) => team.find((t) => t.id === id)?.full_name || snap || "Sistem";
  const notGa = cards.filter((c) => c.status === "delivered");
  const gaNoUse = cards.filter((c) => c.status === "ga");

  return (
    <>
      {cases.length > 0 && <>
        <SectionTitle>Kasus selisih</SectionTitle>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {cases.map((k) => (
            <Card key={k.id} style={{ padding: 14, borderColor: "#F5C2C2" }}>
              <div style={{ fontSize: 13.5, fontWeight: 800, color: C.red }}>{k.type === "ga_sebelum_delivery" ? "Kartu GA sebelum diserahkan ke pelanggan" : "Selisih dilaporkan"} · {aeName(k.ae_id)}</div>
              <div style={{ fontSize: 12.5, color: C.mid, marginTop: 3 }}>{k.note || "-"}</div>
              <div style={{ fontSize: 11, color: C.lo, marginTop: 3 }}>{fmtDT(k.created_at)}</div>
              <Btn kind="ghost" style={{ height: 38, fontSize: 13, marginTop: 8 }} onClick={() => setResolve(k)}>Tandai selesai</Btn>
            </Card>
          ))}
        </div>
      </>}
      <SectionTitle right={<Btn style={{ height: 36, fontSize: 13, padding: "0 12px" }} onClick={() => openEdit(null)}><Plus size={15} /> Tambah AE</Btn>}>Tim saya ({team.filter((t) => t.status === "active").length} AE)</SectionTitle>
      <Card style={{ padding: 6 }}>
        {team.length === 0 && <Empty icon={<Users size={26} />} text="Belum ada AE." />}
        {team.map((a) => {
          const s = stats[a.id] || { di_ae: 0, delivered: 0, ga: 0, usage: 0 };
          return (
            <div key={a.id} style={{ padding: "11px 10px", borderBottom: `1px solid ${C.line}`, opacity: a.status === "active" ? 1 : 0.5 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }} onClick={() => setDetail(a)}>
                  <div style={{ fontSize: 14, fontWeight: 800 }}>{a.full_name}</div>
                  <div style={{ fontSize: 11.5, color: C.mid, fontWeight: 600 }}>{a.sales_code} · {a.linked_at ? "sudah login" : "belum login"}{a.status !== "active" ? " · nonaktif" : ""}</div>
                </div>
                <button onClick={() => openEdit(a)} style={iconBtn}><Pencil size={15} /></button>
                <button onClick={() => toggle(a)} title={a.status === "active" ? "Nonaktifkan" : "Aktifkan"} style={iconBtn}>{a.status === "active" ? <UserX size={15} /> : <UserCheck size={15} />}</button>
                <button onClick={() => openDelete(a)} title="Hapus akun" style={{ ...iconBtn, color: C.red, borderColor: "#F5C2C2" }}><Trash2 size={15} /></button>
              </div>
              <div onClick={() => setDetail(a)} style={{ display: "flex", gap: 12, fontSize: 11.5, fontWeight: 700, color: C.mid, marginTop: 6 }}>
                <span style={{ color: C.mag }}>AE {s.di_ae}</span><span>Delivered {s.delivered}</span><span style={{ color: C.green }}>GA {s.ga + s.usage}</span><span style={{ color: C.green }}>Usage {s.usage}</span>
              </div>
            </div>
          );
        })}
      </Card>
      <SectionTitle>Bahan coaching</SectionTitle>
      <Card>
        <div style={{ display: "flex", gap: 8 }}>
          <Stat label="Delivered belum GA" value={notGa.length} color={C.amber} />
          <Stat label="GA belum usage" value={gaNoUse.length} color={C.blue} />
        </div>
        <div style={{ maxHeight: 260, overflow: "auto", marginTop: 10 }}>
          {[...notGa, ...gaNoUse].slice(0, 200).map((c) => (
            <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 2px", borderBottom: `1px solid ${C.line}`, fontSize: 12.5 }}>
              <div style={{ flex: 1 }}><b>{c.msisdn}</b><div style={{ color: C.mid, fontSize: 11.5 }}>{aeName(c.ae_id, c.ae_name)}{!c.ae_id && c.ae_name ? " (akun dihapus)" : ""} · FTTH {c.ftth_customer_no}</div></div><Pill s={c.status} />
            </div>
          ))}
        </div>
      </Card>

      {edit && (
        <Sheet title={edit.id ? "Ubah AE" : "Tambah AE"} onClose={() => setEdit(null)}>
          <div style={{ padding: "0 18px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
            <div><Label>Nama lengkap</Label><Input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></div>
            <div><Label>Gmail untuk login (bisa diisi nanti)</Label><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
              {edit.id && f.email.trim().toLowerCase() !== (edit.email || "").toLowerCase() && <div style={{ fontSize: 11.5, color: C.amber, fontWeight: 600, marginTop: 5, lineHeight: 1.45 }}>Login lama dilepas. AE masuk lagi dengan Gmail baru — riwayat kartunya tetap tersimpan.</div>}</div>
            <div><Label>Nomor HP</Label><Input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
            <div><Label>Sales Code (opsional)</Label><Input value={f.sales_code} onChange={(e) => setF({ ...f, sales_code: e.target.value })} placeholder="kosongkan bila belum ada" /></div>
            <Btn onClick={save} disabled={busy}>{busy ? <Spinner size={17} color="#fff" /> : "Simpan"}</Btn>
          </div>
        </Sheet>
      )}
      {detail && (
        <Sheet title={detail.full_name} onClose={() => setDetail(null)}>
          <div style={{ padding: "0 18px 18px" }}>
            <div style={{ fontSize: 12, color: C.mid, fontWeight: 600, marginBottom: 8 }}>{detail.email} · {detail.phone || "-"}</div>
            <div style={{ maxHeight: "55vh", overflow: "auto" }}>
              {cards.filter((c) => c.ae_id === detail.id).map((c) => (
                <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 0", borderBottom: `1px solid ${C.line}` }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 800 }}>{c.msisdn}</div>
                    <div style={{ fontSize: 11.5, color: C.mid }}>{c.ftth_customer_no ? `FTTH ${c.ftth_customer_no}` : `Diterima ${fmtDT(c.received_at)}`}{c.ga_date ? ` · GA ${fmtD(c.ga_date)}` : ""}{Number(c.usage) > 0 ? ` · usage ${c.usage}` : ""}</div>
                  </div>
                  <Pill s={c.status} />
                  {c.status === "di_ae" && <button onClick={() => pullBack(c)} title="Tarik ke TL" style={iconBtn}><Undo2 size={15} /></button>}
                </div>
              ))}
              {cards.filter((c) => c.ae_id === detail.id).length === 0 && <Empty text="AE ini belum memegang kartu." />}
            </div>
          </div>
        </Sheet>
      )}
      {del && (
        <Sheet title="Hapus akun AE" onClose={() => setDel(null)}>
          <div style={{ padding: "0 18px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: 13, borderRadius: 14, background: C.sub }}>
              <div style={{ width: 42, height: 42, borderRadius: 13, background: C.redBg, color: C.red, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Trash2 size={19} /></div>
              <div style={{ minWidth: 0 }}><div style={{ fontSize: 15, fontWeight: 800 }}>{del.ae.full_name}</div><div style={{ fontSize: 12, color: C.mid, fontWeight: 600 }}>{del.ae.sales_code} · {del.ae.email}</div></div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <Stat label="Sedang dipegang" value={del.check.held || 0} color={del.check.held ? C.mag : C.hi} />
              <Stat label="Riwayat tersimpan" value={del.check.done || 0} color={C.green} sub="delivered / GA / usage" />
            </div>
            <Banner tone="ok">Akun dihapus permanen sehingga Gmail ini langsung bisa didaftarkan di tim lain. Riwayat delivered, GA, dan usage tetap tersimpan atas nama {del.ae.full_name}, dan tersambung lagi otomatis bila didaftarkan ulang dengan Sales Code atau Gmail yang sama.</Banner>
            {del.check.held > 0 && (
              <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: 12, borderRadius: 13, border: `1px solid ${pull ? C.brand : C.line}`, background: pull ? "rgba(237,28,36,0.04)" : "#fff", cursor: "pointer" }}>
                <input type="checkbox" checked={pull} onChange={(e) => setPull(e.target.checked)} style={{ marginTop: 3, width: 18, height: 18, accentColor: C.brand }} />
                <span style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.45 }}>Tarik {del.check.held} kartu yang dipegang ke stok TL<br /><span style={{ fontWeight: 600, color: C.mid }}>Wajib agar akun bisa dihapus. Kartu bisa dialokasikan lagi ke AE lain.</span></span>
              </label>
            )}
            <Btn kind="danger" onClick={doDelete} disabled={busy || (del.check.held > 0 && !pull)} style={{ background: C.red, color: "#fff", border: "none" }}>{busy ? <Spinner size={17} color="#fff" /> : <><Trash2 size={16} /> Hapus permanen</>}</Btn>
            <Btn kind="ghost" onClick={() => setDel(null)}>Batal</Btn>
          </div>
        </Sheet>
      )}
      {resolve && (
        <Sheet title="Tutup kasus" onClose={() => setResolve(null)}>
          <div style={{ padding: "0 18px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
            <div><Label>Penyelesaian</Label><Input value={resText} onChange={(e) => setResText(e.target.value)} placeholder="mis. kartu ditukar, alokasi dikoreksi" /></div>
            <Btn onClick={doResolve}>Simpan</Btn>
          </div>
        </Sheet>
      )}
    </>
  );
}
const iconBtn = { width: 36, height: 36, borderRadius: 10, border: `1px solid ${C.line}`, background: "#fff", color: C.mid, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 };

/* ═══════════════════════════════ AE FTTH ═════════════════════════════════ */
function AEScreens({ tab, me, tl, flash, setSuccess, setTab, onSignOut, waLink }) {
  const [cards, setCards] = useState([]);
  const [allocs, setAllocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    const [c, a] = await Promise.all([
      supabase.from("dtu_msisdn").select("id,msisdn,status,allocation_id,ftth_customer_no,ga_date,usage,delivered_at,received_at").eq("ae_id", me.id).order("received_at", { ascending: false }).limit(5000),
      supabase.from("dtu_allocation").select("*").eq("ae_id", me.id).order("created_at", { ascending: false }),
    ]);
    setCards(c.data || []); setAllocs(a.data || []); setLoading(false);
  }, [me.id]);
  useEffect(() => { load(); }, [load]);
  if (loading) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={26} color={C.brand} /></div>;
  const props = { me, tl, cards, allocs, reload: load, flash, setSuccess, setTab };
  if (tab === "aktivitas" || tab.startsWith("aktivitas:")) return <AEAktivitas tab={tab} {...props} />;
  if (tab === "dashboard") return <AEDashboard {...props} />;
  if (tab === "profil") return <AEProfil {...props} onSignOut={onSignOut} waLink={waLink} />;
  if (tab === "notif") return <NotifScreen me={me} flash={flash} />;
  return <AEHome {...props} />;
}

/** Aktivitas - gabungan Terima/Serahkan/Riwayat lewat sub-tab chip, dipakai
 * sejak menu bawah AE disederhanakan jadi Beranda/Aktivitas/Dashboard/Profil
 * (sebelumnya 3 tab terpisah). "tab" bisa "aktivitas:<sub>" (dari ActionRow
 * di Beranda) utk langsung membuka sub-tab tertentu. */
function AEAktivitas({ tab, ...props }) {
  const [sub, setSub] = useState(tab.includes(":") ? tab.split(":")[1] : "terima");
  useEffect(() => { if (tab.includes(":")) setSub(tab.split(":")[1]); }, [tab]);
  const subs = [["terima", "Terima"], ["delivery", "Serahkan"], ["riwayat", "Riwayat"]];
  return (
    <>
      <div style={{ display: "flex", gap: 7, marginBottom: 14 }}>
        {subs.map(([k, l]) => (
          <button key={k} onClick={() => setSub(k)} style={{ flex: 1, height: 38, borderRadius: 11, border: `1px solid ${sub === k ? C.brand : C.line}`, background: sub === k ? "rgba(237,28,36,0.08)" : "#fff", color: sub === k ? C.brand : C.mid, fontFamily: FF, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>{l}</button>
        ))}
      </div>
      {sub === "terima" && <AETerima {...props} navTab={tab} />}
      {sub === "delivery" && <AEDelivery {...props} navTab={tab} />}
      {sub === "riwayat" && <AERiwayat {...props} />}
    </>
  );
}

function AEDashboard({ cards }) {
  const s = countBy(cards);
  const total = cards.length;
  const delivered = (s.delivered || 0) + (s.ga || 0) + (s.usage || 0);
  const ga = (s.ga || 0) + (s.usage || 0);
  const usage = s.usage || 0;
  const stages = [
    { label: "Kartu diterima", value: total, color: C.hi },
    { label: "Diserahkan ke pelanggan", value: delivered, pct: total ? Math.round((delivered / total) * 100) : 0, color: C.mag },
    { label: "Sudah GA (aktif)", value: ga, pct: delivered ? Math.round((ga / delivered) * 100) : 0, color: C.blue },
    { label: "Sudah usage", value: usage, pct: ga ? Math.round((usage / ga) * 100) : 0, color: C.green },
  ];
  return (
    <>
      <HeroCard
        label="Dashboard"
        value={total.toLocaleString("id-ID")}
        caption="Total kartu yang pernah Anda pegang"
        stats={[
          { label: "Dipegang", value: s.di_ae || 0 },
          { label: "Delivered", value: delivered },
          { label: "GA", value: ga, color: "#8CF0C4" },
          { label: "Usage", value: usage, color: "#FFE59A" },
        ]}
      />
      <SectionTitle>Corong konversi</SectionTitle>
      <Card style={{ padding: 6 }}>
        {stages.map((st, i) => (
          <div key={i} style={{ padding: "12px 10px", borderBottom: i < stages.length - 1 ? `1px solid ${C.line}` : "none" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>{st.label}</div>
              <div style={{ fontSize: 15, fontWeight: 800, color: st.color }}>{st.value}{st.pct != null && <span style={{ fontSize: 11, color: C.lo, fontWeight: 700, marginLeft: 6 }}>({st.pct}%)</span>}</div>
            </div>
            <div style={{ height: 6, background: C.sub, borderRadius: 99, marginTop: 7, overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${total ? Math.round((st.value / total) * 100) : 0}%`, background: st.color, borderRadius: 99 }} />
            </div>
          </div>
        ))}
      </Card>
    </>
  );
}

function AEProfil({ me, tl, onSignOut, waLink }) {
  return (
    <>
      <Card style={{ display: "flex", alignItems: "center", gap: 13 }}>
        <div style={{ width: 52, height: 52, borderRadius: 16, background: C.grad, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 19, fontWeight: 800, flexShrink: 0 }}>{(me.full_name || "?").trim().charAt(0).toUpperCase()}</div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 800 }}>{me.full_name}</div>
          <div style={{ fontSize: 12, color: C.mid, fontWeight: 600 }}>AE FTTH · {me.sales_code}</div>
        </div>
      </Card>
      <SectionTitle>Informasi akun</SectionTitle>
      <Card style={{ padding: 6 }}>
        <InfoRow label="Team Leader" value={tl?.full_name || "-"} />
        <InfoRow label="Kota" value={me.city || "-"} />
        <InfoRow label="Nomor HP" value={me.phone || "-"} />
        <InfoRow label="Gmail login" value={me.email || "-"} last />
      </Card>
      <SectionTitle>Lainnya</SectionTitle>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {waLink && <ActionRow icon={<WhatsAppIcon size={18} />} title="Bantuan via WhatsApp" sub="Hubungi admin SandraHub" onClick={() => window.open(waLink, "_blank")} />}
        <ActionRow icon={<LogOut size={18} />} title="Keluar" sub="Keluar dari akun ini di perangkat ini" onClick={onSignOut} hot />
      </div>
    </>
  );
}
function InfoRow({ label, value, last }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "11px 10px", borderBottom: last ? "none" : `1px solid ${C.line}` }}>
      <div style={{ fontSize: 12.5, color: C.mid, fontWeight: 600 }}>{label}</div>
      <div style={{ fontSize: 13, fontWeight: 700, textAlign: "right" }}>{value}</div>
    </div>
  );
}

function AEHome({ me, cards, allocs, setTab }) {
  const [period, setPeriod] = useState("");
  const [transfers, setTransfers] = useState([]);
  useEffect(() => {
    supabase.from("dtu_transfer").select("id,status,created_at,from_person,to_person")
      .or(`from_person.eq.${me.id},to_person.eq.${me.id}`).eq("status", "approved")
      .order("created_at", { ascending: false }).limit(5)
      .then(({ data }) => setTransfers(data || []));
  }, [me.id]);
  const s = countBy(cards);
  const recv = countBy(cards.filter((c) => c.allocation_id), "allocation_id");
  const pending = allocs.filter((a) => a.status === "open").reduce((t, a) => t + (a.qty - (recv[a.id] || 0)), 0);
  const total = cards.length;
  const allocTotal = allocs.reduce((t, a) => t + (a.qty || 0), 0);
  const firstName = (n) => (n || "").split(" ")[0];
  const periodLabel = periodOptions().find((o) => o.value === period)?.label;
  const pDiterima = cards.filter((c) => inPeriod(c.received_at, period)).length;
  const pDiserahkan = cards.filter((c) => inPeriod(c.delivered_at, period)).length;
  const pGA = cards.filter((c) => inPeriod(c.ga_date, period)).length;
  const pBelum = cards.filter((c) => inPeriod(c.received_at, period) && !c.delivered_at).length;
  const pAllocTotal = allocs.filter((a) => inPeriod(a.created_at, period)).reduce((t, a) => t + (a.qty || 0), 0);
  const txns = useMemo(() => {
    const ev = [];
    cards.forEach((c) => {
      if (c.received_at) ev.push({ id: `r-${c.id}`, type: "Diterima", color: "#C6168D", bg: "rgba(198,22,141,0.08)", label: c.msisdn, at: c.received_at });
      if (c.delivered_at) ev.push({ id: `d-${c.id}`, type: "Diserahkan", color: "#1A9E90", bg: "rgba(26,158,144,0.08)", label: c.msisdn, at: c.delivered_at });
    });
    transfers.forEach((t) => ev.push({ id: `m-${t.id}`, type: "Mutasi", color: "#B7791F", bg: "rgba(183,121,31,0.08)", label: t.from_person === me.id ? "Mutasi keluar" : "Mutasi masuk", at: t.created_at }));
    return ev.sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 6);
  }, [cards, transfers, me.id]);
  return (
    <>
      <SectionTitle>{period ? `Ringkasan · ${periodLabel}` : "Ringkasan"}</SectionTitle>
      <StatCardFrame
        header={
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 14 }}>
            <span style={{ display: "inline-flex", alignItems: "center", height: 34, padding: "0 14px", borderRadius: 99, border: "1px solid rgba(255,255,255,0.14)", background: "rgba(255,255,255,0.08)", fontSize: 12.5, fontWeight: 700, color: "#fff", maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flexShrink: 0 }}>{me.sales_code}</span>
            <PillSelect dark value={period} onChange={setPeriod} options={periodOptions()} />
          </div>
        }
        hero={
          <div>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: "rgba(255,255,255,0.6)", letterSpacing: 0.3, textTransform: "uppercase" }}>
              {period ? "Diserahkan ke Pelanggan · periode ini" : "Diserahkan ke Pelanggan"}
            </div>
            <div style={{ fontSize: 42, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1, marginTop: 8, color: "#fff", fontVariantNumeric: "tabular-nums" }}>
              {(period ? pDiserahkan : (s.delivered || 0) + (s.ga || 0) + (s.usage || 0)).toLocaleString("id-ID")}
            </div>
          </div>
        }
      >
        {period ? [
          <StatCard key="dt" small label="Diterima / Alokasi" value={`${pDiterima.toLocaleString("id-ID")} / ${pAllocTotal.toLocaleString("id-ID")}`} />,
          <StatCard key="be" small label="Belum Diserahkan" value={pBelum} />,
          <StatCard key="ga" small label="Sudah Aktif (RGU-GA)" value={pGA} color="#8CF0C4" />,
        ] : [
          <StatCard key="dt" small label="Diterima / Alokasi" value={`${total.toLocaleString("id-ID")} / ${allocTotal.toLocaleString("id-ID")}`} />,
          <StatCard key="be" small label="Belum Diserahkan" value={s.di_ae || 0} />,
          <StatCard key="ga" small label="Sudah Aktif (RGU-GA)" value={(s.ga || 0) + (s.usage || 0)} color="#8CF0C4" />,
        ]}
      </StatCardFrame>
      <SectionTitle>Aksi Cepat</SectionTitle>
      <div style={{ display: "flex", gap: 10 }}>
        <QuickAction icon={<QrCode size={17} />} title="Scan Terima" sub="Kartu dari TL" color="#C6168D" onClick={() => setTab("aktivitas:terima:scan")} />
        <QuickAction icon={<Handshake size={17} />} title="Scan Serahkan" sub="Ke pelanggan" color="#1A9E90" onClick={() => setTab("aktivitas:delivery:scan")} />
      </div>
      <MenuGrid title="DTU Vanity Number">
        <MenuItem icon={PackageCheck} label="Diterima" color="#C6168D" onClick={() => setTab("aktivitas:terima")} />
        <MenuItem icon={Handshake} label="Diserahkan" color="#1A9E90" onClick={() => setTab("aktivitas:delivery")} />
        <MenuItem icon={History} label="Riwayat" color="#2563EB" onClick={() => setTab("aktivitas:riwayat")} />
        <MenuItem icon={ArrowLeftRight} label="Mutasi" color="#D9A91F" onClick={() => setTab("mutasi")} />
      </MenuGrid>
      <SectionTitle>Transaksi Terakhir</SectionTitle>
      <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 22, boxShadow: C.md, padding: 6 }}>
        {txns.length === 0 && <Empty text="Belum ada transaksi." />}
        {txns.map((t, i) => (
          <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 10px", borderBottom: i < txns.length - 1 ? `1px solid ${C.line}` : "none" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: C.hi, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.label}</div>
              <div style={{ fontSize: 11, color: C.mid, fontWeight: 600, marginTop: 2 }}>{fmtDT(t.at)}</div>
            </div>
            <span style={{ flexShrink: 0, fontSize: 10.5, fontWeight: 800, color: t.color, background: t.bg, padding: "5px 10px", borderRadius: 99 }}>{t.type}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function AETerima({ cards, allocs, reload, flash, setSuccess, navTab, setTab }) {
  const [scan, setScan] = useState(false);
  const [key, setKey] = useState(0);
  const [report, setReport] = useState(null);
  const [note, setNote] = useState("");
  const [result, setResult] = useState(null);
  // Dibuka langsung dari tombol "Aksi Cepat" di Beranda (setTab("aktivitas:terima:scan"))
  // supaya tidak perlu tap dua kali (masuk Aktivitas lalu tap Scan lagi).
  const fromQuickAction = navTab?.endsWith(":scan");
  useEffect(() => { if (fromQuickAction) setScan(true); }, [navTab]);
  const closeScan = () => { setScan(false); if (fromQuickAction) setTab("home"); };
  const recv = countBy(cards.filter((c) => c.allocation_id), "allocation_id");
  const open = allocs.filter((a) => a.status === "open");
  const onScan = async ({ phone, raw }) => {
    const { data, error } = await mut("dtu_scan_receive", { p_raw: raw || phone });
    if (error) setResult({ ok: false, title: "Gagal diterima", number: phone, sub: errMsg(error) });
    else if (!data.ok) setResult({ ok: false, title: "Gagal diterima", number: data.msisdn, sub: data.reason });
    else {
      if (data.received >= data.qty) { setScan(false); setSuccess({ title: "Semua kartu diterima", sub: `${data.qty} kartu tercatat milik Anda.` }); }
      else setResult({ ok: true, title: "Kartu diterima", number: data.msisdn, sub: `${data.received}/${data.qty} kartu` });
    }
    await reload(); setKey((k) => k + 1);
  };
  const sendReport = async () => {
    if (!note.trim()) { flash("Jelaskan selisihnya", "err"); return; }
    const { error } = await mut("dtu_report_case", { p_allocation: report.id, p_type: "selisih_terima", p_note: note });
    if (error) flash(errMsg(error), "err"); else { setReport(null); setNote(""); flash("Laporan terkirim ke TL"); }
  };
  const totalQty = open.reduce((t, a) => t + (a.qty || 0), 0);
  const totalRecv = open.reduce((t, a) => t + (recv[a.id] || 0), 0);
  return (
    <>
      <div style={{
        position: "relative", borderRadius: 22, overflow: "hidden", padding: "20px 20px 22px", color: "#fff",
        background: "linear-gradient(140deg,#C6168D 0%,#9C1070 100%)",
        boxShadow: "0 10px 26px rgba(198,22,141,0.3)",
      }}>
        <div style={{ position: "absolute", top: -42, right: -28, width: 150, height: 150, borderRadius: "50%", background: "radial-gradient(circle,rgba(255,255,255,0.16),transparent 70%)" }} />
        <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ width: 46, height: 46, borderRadius: 14, background: "rgba(255,255,255,0.2)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><QrCode size={22} /></div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 15.5, fontWeight: 800 }}>Scan Terima Kartu</div>
            <div style={{ fontSize: 12, fontWeight: 600, color: "rgba(255,255,255,0.82)", marginTop: 2 }}>Kartu yang discan langsung tercatat milik Anda</div>
          </div>
        </div>
        {open.length > 0 && (
          <div style={{ position: "relative", marginTop: 16, display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ flex: 1, height: 6, background: "rgba(255,255,255,0.22)", borderRadius: 99, overflow: "hidden" }}>
              <div style={{ width: `${totalQty ? (totalRecv / totalQty) * 100 : 0}%`, height: "100%", background: "#fff" }} />
            </div>
            <div style={{ fontSize: 13, fontWeight: 800, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{totalRecv}/{totalQty}</div>
          </div>
        )}
        <button onClick={() => { setScan(true); setKey((k) => k + 1); }} style={{
          position: "relative", width: "100%", marginTop: 16, height: 48, borderRadius: 14, border: "none",
          background: "#fff", color: "#C6168D", fontFamily: FF, fontSize: 14.5, fontWeight: 800, cursor: "pointer",
          display: "flex", alignItems: "center", justifyContent: "center", gap: 8, touchAction: "manipulation",
        }}><QrCode size={17} /> Scan QR Sekarang</button>
      </div>
      <SectionTitle>Alokasi dari TL</SectionTitle>
      <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 22, boxShadow: C.md, padding: 6 }}>
        {open.length === 0 && <Empty text="Belum ada alokasi dari TL yang menunggu diterima." />}
        {open.map((a, i) => {
          const r = recv[a.id] || 0;
          return (
            <div key={a.id} style={{ padding: "13px 12px", borderBottom: i < open.length - 1 ? `1px solid ${C.line}` : "none" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 800, color: C.hi }}>Alokasi {fmtDT(a.created_at)}</div>
                  <div style={{ fontSize: 11.5, color: C.mid, fontWeight: 600, marginTop: 1 }}>{a.qty - r} kartu lagi</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                  <div style={{ fontSize: 19, fontWeight: 800, color: C.hi, fontVariantNumeric: "tabular-nums" }}>{r}<span style={{ color: C.lo, fontSize: 13 }}>/{a.qty}</span></div>
                  <button onClick={() => setReport(a)} style={{ width: 32, height: 32, borderRadius: 10, border: "none", background: C.sub, color: C.mid, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}><AlertTriangle size={14} /></button>
                </div>
              </div>
              <div style={{ height: 5, background: C.sub, borderRadius: 99, marginTop: 10, overflow: "hidden" }}><div style={{ width: `${(r / a.qty) * 100}%`, height: "100%", background: C.mag }} /></div>
            </div>
          );
        })}
      </div>
      {scan && <QRScannerSheet key={key} title="Scan terima kartu" submitLabel="Terima kartu" onDetect={onScan} onClose={closeScan} />}
      {result && <ResultOverlay {...result} onDone={() => setResult(null)} />}
      {report && (
        <Sheet title="Laporkan selisih" onClose={() => setReport(null)}>
          <div style={{ padding: "0 18px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 13, color: C.mid, fontWeight: 600 }}>Alokasi {report.qty} kartu, sudah diterima {recv[report.id] || 0}.</div>
            <div><Label>Jelaskan selisihnya</Label><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="mis. hanya menerima 18 kartu" /></div>
            <Btn onClick={sendReport}>Kirim ke TL</Btn>
          </div>
        </Sheet>
      )}
    </>
  );
}

function AEDelivery({ cards, reload, flash, setSuccess, navTab, setTab }) {
  const [scan, setScan] = useState(false);
  const [msisdn, setMsisdn] = useState(null);
  const [ftth, setFtth] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const held = cards.filter((c) => c.status === "di_ae");
  // Dibuka langsung dari tombol "Aksi Cepat" di Beranda (setTab("aktivitas:delivery:scan")) —
  // kalau belum ada kartu yang diterima, tidak ada yang bisa diserahkan, jadi
  // langsung tampilkan gagal & kembali ke Beranda alih-alih membuka scanner.
  const fromQuickAction = navTab?.endsWith(":scan");
  useEffect(() => {
    if (!fromQuickAction) return;
    if (held.length === 0) { setResult({ ok: false, title: "Belum ada kartu untuk diserahkan", sub: "Scan \"Terima\" dulu sebelum menyerahkan ke pelanggan." }); setTab("home"); }
    else setScan(true);
  }, [navTab]);
  const closeScan = () => { setScan(false); if (fromQuickAction) setTab("home"); };
  const openScan = () => {
    if (held.length === 0) { setResult({ ok: false, title: "Belum ada kartu untuk diserahkan", sub: "Scan \"Terima\" dulu sebelum menyerahkan ke pelanggan." }); return; }
    setScan(true);
  };
  const today = cards.filter((c) => c.delivered_at && new Date(c.delivered_at).toDateString() === new Date().toDateString());
  const onScan = ({ phone, raw }) => {
    const match = held.find((c) => c.msisdn === phone);
    if (!match) { setScan(false); setResult({ ok: false, title: "Nomor belum ada di list diterima", number: phone }); return; }
    setScan(false); setMsisdn({ phone, raw }); setFtth("");
  };
  const save = async () => {
    setBusy(true);
    const { data, error } = await mut("dtu_deliver", { p_raw: msisdn.raw || msisdn.phone, p_ftth: ftth });
    setBusy(false);
    if (error) { setMsisdn(null); setResult({ ok: false, title: "Gagal diserahkan", number: msisdn.phone, sub: errMsg(error) }); return; }
    if (!data.ok) { setMsisdn(null); setResult({ ok: false, title: "Gagal diserahkan", number: data.msisdn, sub: data.reason }); reload(); return; }
    setMsisdn(null); setSuccess({ title: "Berhasil diserahkan ke pelanggan", sub: `${data.msisdn} → pelanggan FTTH ${data.ftth}` }); reload();
  };
  return (
    <>
      <Card>
        <div style={{ display: "flex", gap: 8 }}><Stat label="Siap diserahkan" value={held.length} color={C.mag} /><Stat label="Diserahkan hari ini" value={today.length} color={C.green} /></div>
        <Btn style={{ width: "100%", marginTop: 12 }} onClick={openScan}><QrCode size={17} /> Scan kartu untuk diserahkan</Btn>
        <div style={{ fontSize: 11.5, color: C.lo, fontWeight: 600, marginTop: 8, textAlign: "center" }}>Batas serah terima ke pelanggan setiap hari pukul 20.00</div>
      </Card>
      <SectionTitle>Kartu yang Anda pegang</SectionTitle>
      <Card style={{ padding: 6 }}>
        {held.length === 0 && <Empty text="Tidak ada kartu yang dipegang." />}
        {held.map((c) => <div key={c.id} style={{ padding: "10px", borderBottom: `1px solid ${C.line}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}><b style={{ fontSize: 14 }}>{c.msisdn}</b><span style={{ fontSize: 11.5, color: C.lo }}>{fmtDT(c.received_at)}</span></div>)}
      </Card>
      {scan && <QRScannerSheet title="Scan kartu pelanggan" submitLabel="Lanjut isi pelanggan" onDetect={onScan} onClose={closeScan} />}
      {result && <ResultOverlay {...result} onDone={() => setResult(null)} />}
      {msisdn && (
        <Sheet title="Data pelanggan FTTH" onClose={() => setMsisdn(null)}>
          <div style={{ padding: "0 18px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 13, color: C.mid, fontWeight: 600 }}>MSISDN</div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: -8 }}>{msisdn.phone}</div>
            <div><Label>Nomor pelanggan FTTH</Label><Input inputMode="numeric" value={ftth} onChange={(e) => setFtth(e.target.value.replace(/\D/g, ""))} placeholder="6-20 digit" autoFocus /></div>
            <Btn onClick={save} disabled={busy || ftth.length < 6}>{busy ? <Spinner size={17} color="#fff" /> : <><CheckCircle2 size={17} /> Simpan & serahkan</>}</Btn>
          </div>
        </Sheet>
      )}
    </>
  );
}

function AERiwayat({ cards }) {
  const [f, setF] = useState("all");
  const filters = [["all", "Semua"], ["delivered", "Belum GA"], ["ga", "GA belum usage"], ["usage", "Usage"]];
  const list = cards.filter((c) => f === "all" ? true : c.status === f);
  return (
    <>
      <div style={{ display: "flex", gap: 7, overflowX: "auto", paddingBottom: 4 }}>
        {filters.map(([k, l]) => <button key={k} onClick={() => setF(k)} style={{ flexShrink: 0, height: 36, padding: "0 13px", borderRadius: 99, border: `1px solid ${f === k ? C.brand : C.line}`, background: f === k ? "rgba(237,28,36,0.08)" : "#fff", color: f === k ? C.brand : C.mid, fontFamily: FF, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>{l} ({k === "all" ? cards.length : cards.filter((c) => c.status === k).length})</button>)}
      </div>
      <Card style={{ padding: 6, marginTop: 10 }}>
        {list.length === 0 && <Empty text="Tidak ada kartu." />}
        {list.map((c) => (
          <div key={c.id} style={{ padding: "10px", borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 800 }}>{c.msisdn}</div>
              <div style={{ fontSize: 11.5, color: C.mid }}>{c.ftth_customer_no ? `FTTH ${c.ftth_customer_no} · ${fmtD(c.delivered_at)}` : "Belum diserahkan"}{c.ga_date ? ` · GA ${fmtD(c.ga_date)}` : ""}{Number(c.usage) > 0 ? ` · usage ${c.usage}` : ""}</div>
            </div>
            <Pill s={c.status} />
          </div>
        ))}
      </Card>
    </>
  );
}

/* ═════════════════════════════ NOTIFIKASI ═══════════════════════════════ */
function NotifScreen({ me, flash }) {
  const [list, setList] = useState([]);
  const [push, setPush] = useState("off");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data } = await supabase.from("dtu_notification").select("*").eq("person_id", me.id).order("created_at", { ascending: false }).limit(100);
    setList(data || []);
    if (data?.some((n) => !n.read_at)) mut("dtu_mark_notifications_read", { p_id: null }).then(() => {});
  }, [me.id]);
  useEffect(() => { load(); getPushStatus().then(setPush); }, [load]);
  const toggle = async () => {
    if (PREVIEW.on) { flash("Mode pratinjau: notifikasi tidak bisa diaktifkan", "err"); return; }
    setBusy(true);
    if (push === "on") { await disablePushNotifications(); setPush(await getPushStatus()); setBusy(false); return; }
    const r = await enablePushNotifications();
    setBusy(false);
    if (r.ok) { setPush("on"); sendTestPush(); flash("Notifikasi aktif"); }
    else flash(r.reason === "denied" ? "Izin notifikasi ditolak di pengaturan browser" : r.reason === "unsupported" ? "Pasang aplikasi ke Home Screen dulu (iPhone: Bagikan › Tambah ke Layar Utama)" : `Gagal: ${r.reason}`, "err");
  };
  return (
    <>
      <Card style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ width: 42, height: 42, borderRadius: 12, background: push === "on" ? C.greenBg : C.sub, color: push === "on" ? C.green : C.lo, display: "flex", alignItems: "center", justifyContent: "center" }}>{push === "on" ? <BellRing size={19} /> : <Smartphone size={19} />}</div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 800 }}>Notifikasi di HP</div>
          <div style={{ fontSize: 12, color: C.mid, fontWeight: 600 }}>{push === "on" ? "Aktif di perangkat ini" : push === "denied" ? "Diblokir di pengaturan browser" : push === "unsupported" ? (pushSupported() ? "Tidak didukung" : "Pasang ke Home Screen dulu") : "Belum aktif"}</div>
        </div>
        <Btn kind={push === "on" ? "ghost" : "primary"} style={{ height: 40, fontSize: 13 }} onClick={toggle} disabled={busy || push === "denied"}>{busy ? <Spinner size={15} /> : push === "on" ? "Matikan" : "Aktifkan"}</Btn>
      </Card>
      <SectionTitle right={<button onClick={load} style={{ border: "none", background: "none", color: C.mid, cursor: "pointer" }}><RefreshCw size={16} /></button>}>Kabar terbaru</SectionTitle>
      <Card style={{ padding: 6 }}>
        {list.length === 0 && <Empty icon={<Bell size={26} />} text="Belum ada notifikasi." />}
        {list.map((n) => (
          <div key={n.id} style={{ padding: "11px 10px", borderBottom: `1px solid ${C.line}`, background: n.read_at ? "transparent" : "rgba(237,28,36,0.035)", borderRadius: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><div style={{ fontSize: 13.5, fontWeight: 800 }}>{n.title}</div><div style={{ fontSize: 11, color: C.lo, whiteSpace: "nowrap" }}>{fmtDT(n.created_at)}</div></div>
            <div style={{ fontSize: 12.5, color: C.mid, marginTop: 3, lineHeight: 1.45 }}>{n.body}</div>
          </div>
        ))}
      </Card>
    </>
  );
}
