"use client";
/**
 * /sandra/m/login — Login SandraHub Mobile (satu pintu untuk semua fitur versi HP).
 * - SPM, Admin Circle/Partner/Area, dll: email + kode OTP.
 * - AE & TL (dan SM) DTU FTTH: «Lanjutkan dengan Google» dengan Gmail yang didaftarkan.
 * Setelah masuk → /sandra/m (daftar fitur sesuai peran).
 */
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, ArrowLeft, Mail, ArrowRight } from "lucide-react";
import supabase from "../../../../lib/supabase";
import { HubLogo } from "../../../../components/HubLogo";
import { InstallAppButton, useSandraMobileSW } from "../InstallApp";
import { WhatsAppIcon } from "../../../../components/WhatsAppIcon";
import { buildWaLink } from "../../../../lib/whatsapp";
import { saveOAuthReturn } from "../../../../lib/oauthReturn";
import { SANDRA_HELP_WA, SANDRA_HELP_TEXT } from "../InstallApp";

const FF = `"DM Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif`;
const RED = "#ED1C24", MAG = "#C6168D";
const safeNext = (n) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/sandra/m");

function Inner() {
  const router = useRouter();
  const sp = useSearchParams();
  const next = safeNext(sp.get("next"));
  const [stage, setStage] = useState("email"); // email | otp
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [gBusy, setGBusy] = useState(false);
  const [err, setErr] = useState("");
  const [cool, setCool] = useState(0);
  const waLink = buildWaLink(SANDRA_HELP_WA, SANDRA_HELP_TEXT);
  const refs = useRef([]);
  const autoRef = useRef("");
  useSandraMobileSW();

  useEffect(() => {
    let alive = true;
    supabase.auth.getUser().then(({ data }) => { if (alive && data?.user) router.replace(next); });
    return () => { alive = false; };
  }, [router, next]);
  useEffect(() => { if (cool <= 0) return; const id = setInterval(() => setCool((v) => Math.max(0, v - 1)), 1000); return () => clearInterval(id); }, [cool]);

  const google = async () => {
    setGBusy(true); setErr("");
    saveOAuthReturn(next);
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${window.location.origin}${next}`, queryParams: { prompt: "select_account" } } });
    if (error) { setErr("Login Google gagal atau dibatalkan. Coba lagi."); setGBusy(false); }
  };

  const sendOtp = async () => {
    setErr("");
    const e = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { setErr("Masukkan email yang valid."); return; }
    setBusy(true);
    try {
      const c = await fetch("/api/sandra/mobile-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "check", email: e }) }).then((r) => r.json());
      if (!c.success) { setErr(c.error); return; }
      const s = await fetch("/api/send-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: e }) }).then((r) => r.json());
      if (!s.success) { setErr(s.error || "Gagal mengirim kode OTP."); return; }
      setOtp(""); autoRef.current = ""; setStage("otp"); setCool(45);
      setTimeout(() => refs.current[0]?.focus(), 80);
    } catch { setErr("Koneksi terganggu. Coba lagi."); }
    finally { setBusy(false); }
  };

  const verify = async (code) => {
    setErr(""); setBusy(true);
    try {
      const e = email.trim().toLowerCase();
      const v = await fetch("/api/sandra/mobile-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "verify", email: e, otp: code }) }).then((r) => r.json());
      if (!v.success) { setErr(v.error); return; }
      let error = null;
      for (let i = 1; i <= 3; i++) { ({ error } = await supabase.auth.verifyOtp({ token_hash: v.token_hash, type: "magiclink" })); if (!error) break; await new Promise((r) => setTimeout(r, 400 * i)); }
      if (error) { setErr("Gagal membuat sesi login. Coba lagi."); return; }
      // Terapkan role admin (MC/Area/Partner/Circle/Region) seperti login dashboard — best-effort.
      for (const rpc of ["mf_dse_admin_area_login_apply", "mf_dse_admin_circle_login_apply", "mf_dse_admin_region_login_apply", "mf_dse_admin_mc_login_apply", "mf_dse_admin_partner_login_apply"]) {
        try { await supabase.rpc(rpc, { p_email: e }); } catch { /* abaikan */ }
      }
      router.replace(next);
    } catch { setErr("Koneksi terganggu. Coba lagi."); }
    finally { setBusy(false); }
  };

  const digits = Array.from({ length: 6 }, (_, i) => otp[i] || "");
  const setDigit = (i, val) => {
    const c = val.replace(/\D/g, "").slice(-1);
    const n = digits.slice(); n[i] = c; const s = n.join("");
    setOtp(s); if (c && i < 5) refs.current[i + 1]?.focus();
    if (s.length === 6 && autoRef.current !== s) { autoRef.current = s; verify(s); }
  };
  const onPaste = (ev) => {
    const p = ev.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6); if (!p) return;
    ev.preventDefault(); setOtp(p); refs.current[Math.min(p.length, 5)]?.focus();
    if (p.length === 6) { autoRef.current = p; verify(p); }
  };

  const Label = ({ children }) => <div style={{ fontSize: 11.5, fontWeight: 700, color: "#9A9AA6", letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 8 }}>{children}</div>;
  return (
    <div style={{ minHeight: "100svh", background: "#F4F5F7", color: "#17181C", fontFamily: FF, WebkitFontSmoothing: "antialiased", position: "relative", overflow: "hidden" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700;9..40,800&display=swap');
        *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
        html,body{background:#F4F5F7 !important;overscroll-behavior-y:none}
        @keyframes pspin{to{transform:rotate(360deg)}}
        @keyframes rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
        input::placeholder{color:#A9A9B3}
        .sm-in:focus-within{border-color:${MAG} !important;box-shadow:0 0 0 4px rgba(198,22,141,0.10)}
        .sm-g:hover{border-color:#CFCFD8 !important;box-shadow:0 4px 16px rgba(23,24,28,0.08) !important}
        .sm-otp:focus{border-color:${MAG} !important;box-shadow:0 0 0 4px rgba(198,22,141,0.10)}
      `}</style>
      {/* Hero merek: gradien SandraHub dengan pola halus, kartu login menumpuk di bawahnya */}
      <div style={{ position: "relative", background: `linear-gradient(140deg, ${RED} 0%, #D3195A 48%, ${MAG} 100%)`, borderRadius: "0 0 30px 30px", overflow: "hidden", padding: "calc(env(safe-area-inset-top,0px) + 14px) 20px 96px" }}>
        <div aria-hidden style={{ position: "absolute", width: 260, height: 260, borderRadius: "50%", border: "36px solid rgba(255,255,255,0.07)", top: -110, right: -80 }} />
        <div aria-hidden style={{ position: "absolute", width: 180, height: 180, borderRadius: "50%", background: "rgba(255,255,255,0.06)", bottom: -90, left: -50 }} />
        <div style={{ position: "relative", maxWidth: 400, margin: "0 auto" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <button onClick={() => (stage === "otp" ? (setStage("email"), setErr("")) : router.push("/sandra/login"))}
            style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "rgba(255,255,255,0.16)", border: "1px solid rgba(255,255,255,0.22)", borderRadius: 11, height: 34, padding: "0 12px", cursor: "pointer", color: "#FFF", fontSize: 12.5, fontWeight: 700, fontFamily: FF, backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)" }}>
            <ArrowLeft size={14} /> {stage === "otp" ? "Ganti email" : "Versi desktop"}
          </button>
          <InstallAppButton />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 40, animation: "rise .35s ease both" }}>
            <div style={{ borderRadius: 16, boxShadow: "0 10px 26px rgba(80,0,40,0.28)" }}><HubLogo variant="sandra" size={54} dark={false} shadow={false} inBox /></div>
            <div style={{ color: "#FFF" }}>
              <div style={{ fontSize: 24, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.1 }}>SandraHub <span style={{ fontWeight: 500, opacity: 0.9 }}>Mobile</span></div>
              <div style={{ marginTop: 5, fontSize: 11.5, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", opacity: 0.82 }}>S&amp;D Sumatera</div>
            </div>
          </div>
        </div>
      </div>

      <div style={{ position: "relative", maxWidth: 440, margin: "-58px auto 0", minHeight: "calc(100svh - 230px)", display: "flex", flexDirection: "column", padding: "0 20px calc(env(safe-area-inset-bottom,0px) + 20px)" }}>
        <div style={{ flex: 1, animation: "rise .4s ease both" }}>
          <div style={{ background: "#FFF", border: "1px solid #ECEDF0", borderRadius: 22, padding: "22px 20px 20px", boxShadow: "0 1px 2px rgba(23,24,28,0.04), 0 18px 40px rgba(23,24,28,0.10)" }}>
            <div style={{ marginBottom: 18 }}>
              <div style={{ fontSize: 19, fontWeight: 800, letterSpacing: "-0.02em" }}>{stage === "otp" ? "Masukkan kode OTP" : "Masuk"}</div>
              <div style={{ marginTop: 3, fontSize: 13, color: "#7A7A85" }}>{stage === "otp" ? "Cek kotak masuk email Anda" : "Pilih cara masuk sesuai peran Anda"}</div>
            </div>
            {stage === "email" ? (
              <>
                <div style={{ fontSize: 11.5, fontWeight: 800, color: MAG, letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 8 }}>AE &amp; TL FTTH Sumatera</div>
                <button className="sm-g" onClick={google} disabled={gBusy}
                  style={{ width: "100%", height: 50, borderRadius: 13, cursor: gBusy ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 11, background: "#FFF", color: "#1F2430", border: "1.5px solid #E4E5EA", fontFamily: FF, fontSize: 14.5, fontWeight: 700, boxShadow: "0 1px 2px rgba(23,24,28,0.05)", opacity: gBusy ? 0.7 : 1, transition: "border-color .15s, box-shadow .15s" }}>
                  {gBusy ? <Loader2 size={20} style={{ animation: "pspin 1s linear infinite", color: RED }} /> : <><GoogleG /> Lanjutkan dengan Google</>}
                </button>
                <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "20px 0 16px" }}>
                  <span style={{ flex: 1, height: 1, background: "#EDEEF1" }} /><span style={{ fontSize: 12, fontWeight: 600, color: "#B0B0BA" }}>atau</span><span style={{ flex: 1, height: 1, background: "#EDEEF1" }} />
                </div>

                <Label>IOH Login</Label>
                <div className="sm-in" style={{ display: "flex", alignItems: "center", gap: 10, height: 50, padding: "0 14px", borderRadius: 13, border: "1.5px solid #E4E5EA", background: "#FAFAFB", transition: "border-color .15s, box-shadow .15s" }}>
                  <Mail size={17} color="#A2A2AD" />
                  <input value={email} onChange={(e) => { setEmail(e.target.value); setErr(""); }} onKeyDown={(e) => e.key === "Enter" && sendOtp()} type="email" inputMode="email" autoComplete="email" placeholder="nama@ioh.co.id"
                    style={{ flex: 1, minWidth: 0, height: "100%", border: "none", outline: "none", background: "transparent", fontFamily: FF, fontSize: 15, color: "#17181C" }} />
                </div>
                <button onClick={sendOtp} disabled={busy}
                  style={{ marginTop: 10, width: "100%", height: 50, borderRadius: 13, border: "none", cursor: busy ? "default" : "pointer", background: `linear-gradient(135deg,${RED},${MAG})`, color: "#FFF", fontFamily: FF, fontSize: 14.5, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, boxShadow: "0 6px 18px rgba(237,28,36,0.22)", opacity: busy ? 0.7 : 1 }}>
                  {busy ? <Loader2 size={19} style={{ animation: "pspin 1s linear infinite" }} /> : <>Kirim kode OTP <ArrowRight size={16} /></>}
                </button>
              </>
            ) : (
              <>
                <div style={{ fontSize: 13.5, color: "#6B6B76", textAlign: "center", lineHeight: 1.55 }}>
                  Kode 6 digit dikirim ke<br /><b style={{ color: "#17181C" }}>{email.trim().toLowerCase()}</b>
                </div>
                <div onPaste={onPaste} style={{ marginTop: 18, display: "grid", gridTemplateColumns: "repeat(6,1fr)", gap: 8 }}>
                  {digits.map((dg, i) => (
                    <input key={i} className="sm-otp" ref={(el) => (refs.current[i] = el)} value={dg} onChange={(e) => setDigit(i, e.target.value)} inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"} maxLength={1}
                      onKeyDown={(e) => { if (e.key === "Backspace" && !digits[i] && i > 0) refs.current[i - 1]?.focus(); }}
                      style={{ width: "100%", minWidth: 0, height: 56, borderRadius: 13, border: `1.5px solid ${dg ? MAG : "#E4E5EA"}`, background: dg ? "#FFF" : "#FAFAFB", textAlign: "center", fontFamily: FF, fontSize: 22, fontWeight: 800, color: "#17181C", outline: "none", transition: "border-color .15s, box-shadow .15s" }} />
                  ))}
                </div>
                <button onClick={() => verify(otp)} disabled={busy || otp.length < 6}
                  style={{ marginTop: 18, width: "100%", height: 50, borderRadius: 13, border: "none", cursor: busy || otp.length < 6 ? "default" : "pointer", background: `linear-gradient(135deg,${RED},${MAG})`, color: "#FFF", fontFamily: FF, fontSize: 14.5, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, opacity: busy || otp.length < 6 ? 0.55 : 1 }}>
                  {busy ? <Loader2 size={19} style={{ animation: "pspin 1s linear infinite" }} /> : "Masuk"}
                </button>
                <div style={{ marginTop: 14, textAlign: "center" }}>
                  <button onClick={() => cool === 0 && sendOtp()} disabled={cool > 0 || busy}
                    style={{ background: "none", border: "none", fontFamily: FF, fontSize: 13, fontWeight: 700, color: cool > 0 ? "#A2A2AD" : MAG, cursor: cool > 0 ? "default" : "pointer" }}>
                    {cool > 0 ? `Kirim ulang dalam ${cool} dtk` : "Kirim ulang kode"}
                  </button>
                </div>
              </>
            )}
            {err && <div style={{ marginTop: 14, padding: "10px 13px", borderRadius: 11, background: "#FDECEC", color: "#C62828", fontSize: 12.5, fontWeight: 600, textAlign: "center", lineHeight: 1.5 }}>{err}</div>}
          </div>

        </div>

        <div style={{ paddingTop: 18, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontSize: 12, color: "#A2A2AD", fontWeight: 600 }}>
          <span>© 2026 SandraHub · S&amp;D Sumatera</span>
          {waLink && <>
            <span style={{ width: 3, height: 3, borderRadius: 99, background: "#C9C9D1" }} />
            <a href={waLink} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 5, textDecoration: "none", color: "#128C4A", fontWeight: 700 }}><WhatsAppIcon size={13} /> Bantuan</a>
          </>}
        </div>
      </div>
    </div>
  );
}

export default function SandraMobileLogin() {
  return <Suspense fallback={null}><Inner /></Suspense>;
}

function GoogleG() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
