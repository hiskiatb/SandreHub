"use client";
/**
 * Layar "menunggu pendaftaran" SandraHub Mobile — tampil bila akun yang masuk
 * belum terdaftar / tidak aktif / sudah tertaut ke akun lain.
 * Dipakai di /sandra/m dan /dtu supaya tampilannya sama.
 */
import { useEffect, useRef, useState } from "react";
import supabase from "../../../lib/supabase";
import { RefreshCw, LogOut, UserRoundX, UserRoundCog, Link2Off, AlertTriangle, Copy, Check, Loader2 } from "lucide-react";
import { HubLogo } from "../../../components/HubLogo";
import { WhatsAppIcon } from "../../../components/WhatsAppIcon";
import { buildWaLink } from "../../../lib/whatsapp";
import { SANDRA_HELP_WA } from "./InstallApp";

const FF = `"DM Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif`;
const RED = "#ED1C24", MAG = "#C6168D";

const COPY = {
  not_registered: {
    icon: UserRoundX, title: "Email belum terdaftar",
    text: "Akun ini belum punya akses. Ikuti langkah berikut:",
    steps: ["Kirim email di atas ke Team Leader Anda", "TL mendaftarkannya di aplikasi (menu Tim)", "Ketuk «Cek lagi» di bawah"],
    foot: "Tim IOH? Gunakan IOH Login",
  },
  inactive: { icon: UserRoundCog, title: "Akun tidak aktif", text: "Akun Anda di roster sedang dinonaktifkan. Hubungi Team Leader atau SPM untuk mengaktifkannya kembali." },
  linked_other: { icon: Link2Off, title: "Sudah tertaut ke akun lain", text: "Data roster untuk email ini sudah dipakai akun Google lain. Hubungi SPM untuk memindahkannya." },
  error: { icon: AlertTriangle, title: "Terjadi kendala", text: "Kami belum bisa memeriksa akun Anda. Periksa koneksi lalu coba lagi." },
};

export default function PendingScreen({ status, email, message, onRetry, onSignOut }) {
  const c = COPY[status] || COPY.not_registered;
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const wa = buildWaLink(SANDRA_HELP_WA, `Halo, email saya ${email || ""} belum bisa masuk SandraHub Mobile.`);
  const retry = async () => { setBusy(true); try { await onRetry?.(); } finally { setBusy(false); } };

  // Otomatis masuk begitu email didaftarkan/diaktifkan:
  // 1) Realtime broadcast dari database (instan), 2) cek berkala tiap 6 detik, 3) saat aplikasi dibuka lagi.
  const retryRef = useRef(onRetry); retryRef.current = onRetry;
  const [live, setLive] = useState(false);
  useEffect(() => {
    let ch = null, alive = true, running = false;
    const quiet = async () => { if (running || document.visibilityState !== "visible") return; running = true; try { await retryRef.current?.(); } finally { running = false; } };
    supabase.rpc("sandra_access_topic").then(({ data: topic }) => {
      if (!alive || !topic) return;
      ch = supabase.channel(topic).on("broadcast", { event: "access" }, () => { setTimeout(quiet, 400); }).subscribe((st) => setLive(st === "SUBSCRIBED"));
    });
    const iv = setInterval(quiet, 6000);
    const onVis = () => { if (document.visibilityState === "visible") quiet(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    return () => { alive = false; clearInterval(iv); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("focus", onVis); if (ch) supabase.removeChannel(ch); };
  }, []);
  const copy = async () => { try { await navigator.clipboard.writeText(email || ""); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* abaikan */ } };

  return (
    <div style={{ minHeight: "100svh", background: "#F4F5F7", color: "#17181C", fontFamily: FF, WebkitFontSmoothing: "antialiased" }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700;9..40,800&display=swap');*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}html,body{background:#F4F5F7 !important}@keyframes pspin{to{transform:rotate(360deg)}}@keyframes rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}@keyframes smpulse{0%,100%{box-shadow:0 0 0 0 rgba(31,174,143,0.45)}50%{box-shadow:0 0 0 6px rgba(31,174,143,0)}}`}</style>
      <div style={{ position: "relative", background: `linear-gradient(140deg, ${RED} 0%, #D3195A 48%, ${MAG} 100%)`, borderRadius: "0 0 30px 30px", overflow: "hidden", padding: "calc(env(safe-area-inset-top,0px) + 26px) 20px 78px" }}>
        <div aria-hidden style={{ position: "absolute", width: 260, height: 260, borderRadius: "50%", border: "36px solid rgba(255,255,255,0.07)", top: -110, right: -80 }} />
        <div style={{ position: "relative", maxWidth: 400, margin: "0 auto", display: "flex", alignItems: "center", gap: 12, color: "#FFF" }}>
          <div style={{ borderRadius: 14, boxShadow: "0 8px 22px rgba(80,0,40,0.28)" }}><HubLogo variant="sandra" size={44} dark={false} shadow={false} inBox /></div>
          <div>
            <div style={{ fontSize: 19, fontWeight: 800, letterSpacing: "-0.03em" }}>SandraHub <span style={{ fontWeight: 500, opacity: 0.9 }}>Mobile</span></div>
            <div style={{ marginTop: 3, fontSize: 10.5, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", opacity: 0.82 }}>S&amp;D Sumatera</div>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 440, margin: "-50px auto 0", padding: "0 20px calc(env(safe-area-inset-bottom,0px) + 24px)", position: "relative", animation: "rise .35s ease both" }}>
        <div style={{ background: "#FFF", border: "1px solid #ECEDF0", borderRadius: 22, padding: "24px 20px 20px", boxShadow: "0 1px 2px rgba(23,24,28,0.04), 0 18px 40px rgba(23,24,28,0.10)", textAlign: "center" }}>
          <div style={{ width: 56, height: 56, borderRadius: 18, margin: "0 auto", background: "rgba(198,22,141,0.08)", color: MAG, display: "flex", alignItems: "center", justifyContent: "center" }}><c.icon size={26} /></div>
          <div style={{ marginTop: 14, fontSize: 19, fontWeight: 800, letterSpacing: "-0.02em" }}>{c.title}</div>
          <div style={{ marginTop: 6, fontSize: 13.5, color: "#6B6B76", lineHeight: 1.55 }}>{status === "error" && message ? message : c.text}</div>

          {email && (
            <button onClick={copy} style={{ marginTop: 14, width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "11px 13px", borderRadius: 13, border: "1px solid #ECEDF0", background: "#F8F8FA", cursor: "pointer", fontFamily: FF, textAlign: "left" }}>
              <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, color: "#17181C", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{email}</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 700, color: copied ? "#1A9E5A" : MAG, flexShrink: 0 }}>{copied ? <><Check size={14} /> Tersalin</> : <><Copy size={14} /> Salin</>}</span>
            </button>
          )}

          {c.steps && (
            <div style={{ marginTop: 16, textAlign: "left", display: "flex", flexDirection: "column", gap: 10 }}>
              {c.steps.map((st, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 11 }}>
                  <span style={{ width: 24, height: 24, borderRadius: 99, flexShrink: 0, background: "#F2F2F5", color: "#61616C", fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{i + 1}</span>
                  <span style={{ fontSize: 13.5, color: "#3A3A44" }}>{st}</span>
                </div>
              ))}
            </div>
          )}

          {(status === "not_registered" || status === "inactive") && (
            <div style={{ marginTop: 16, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontSize: 12.5, color: "#1A7F74", fontWeight: 600 }}>
              <span style={{ width: 8, height: 8, borderRadius: 99, background: "#1FAE8F", animation: "smpulse 1.6s ease-in-out infinite", flexShrink: 0 }} />
              Otomatis masuk begitu email Anda didaftarkan{live ? "" : "…"}
            </div>
          )}
          <button onClick={retry} disabled={busy}
            style={{ marginTop: 14, width: "100%", height: 50, borderRadius: 13, border: "none", cursor: busy ? "default" : "pointer", background: `linear-gradient(135deg,${RED},${MAG})`, color: "#FFF", fontFamily: FF, fontSize: 14.5, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, boxShadow: "0 6px 18px rgba(237,28,36,0.22)", opacity: busy ? 0.7 : 1 }}>
            {busy ? <Loader2 size={18} style={{ animation: "pspin 1s linear infinite" }} /> : <><RefreshCw size={16} /> Cek lagi</>}
          </button>
          <button onClick={onSignOut}
            style={{ marginTop: 10, width: "100%", height: 48, borderRadius: 13, border: "1.5px solid #E4E5EA", background: "#FFF", color: "#3A3A44", fontFamily: FF, fontSize: 14, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, cursor: "pointer" }}>
            <LogOut size={16} /> Masuk dengan akun lain
          </button>
        </div>

        <div style={{ marginTop: 16, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, flexWrap: "wrap", fontSize: 12.5, fontWeight: 600, color: "#8A8A95" }}>
          {c.foot && <>
            <span>{c.foot}</span>
            <span style={{ width: 3, height: 3, borderRadius: 99, background: "#C9C9D1" }} />
          </>}
          <a href={wa} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 5, textDecoration: "none", color: "#128C4A", fontWeight: 700 }}><WhatsAppIcon size={14} /> Butuh bantuan?</a>
        </div>
      </div>
    </div>
  );
}
