"use client";
/**
 * Tombol "Install app" SandraHub Mobile (PWA).
 * - Android/Chrome/Edge: memakai prompt instal bawaan browser.
 * - iPhone/iPad (Safari): tampilkan petunjuk Share → Add to Home Screen.
 * - Browser lain: petunjuk lewat menu browser.
 * Tidak tampil bila aplikasi sudah dibuka dari Home Screen.
 */
import { useEffect, useState } from "react";
import { Download, Share, X, MoreVertical, PlusSquare } from "lucide-react";

/** Nomor WhatsApp bantuan SandraHub Mobile (login & aplikasi DTU FTTH). */
export const SANDRA_HELP_WA = "62816800099";
export const SANDRA_HELP_TEXT = "Halo, saya butuh bantuan SandraHub Mobile.";

const FF = `"DM Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif`;
let deferred = null; // event beforeinstallprompt (bisa datang sebelum komponen dipasang)
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; window.dispatchEvent(new Event("sm-installable")); });
}

export function useSandraMobileSW() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sandra-m-sw.js", { scope: "/sandra/" }).catch(() => {});
  }, []);
}

export function InstallAppButton({ variant = "glass" }) {
  const [state, setState] = useState({ ready: false, standalone: true, ios: false, can: false });
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const standalone = window.matchMedia?.("(display-mode: standalone)")?.matches || window.navigator.standalone === true;
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    setState({ ready: true, standalone, ios, can: !!deferred });
    const on = () => setState((s) => ({ ...s, can: true }));
    const done = () => setState((s) => ({ ...s, standalone: true }));
    window.addEventListener("sm-installable", on);
    window.addEventListener("appinstalled", done);
    return () => { window.removeEventListener("sm-installable", on); window.removeEventListener("appinstalled", done); };
  }, []);
  if (!state.ready || state.standalone) return null;

  const click = async () => {
    if (deferred) {
      deferred.prompt();
      try { const c = await deferred.userChoice; if (c?.outcome === "accepted") setState((s) => ({ ...s, standalone: true })); } catch { /* abaikan */ }
      deferred = null; setState((s) => ({ ...s, can: false }));
      return;
    }
    setHelp(true);
  };

  const glass = variant === "glass";
  return (
    <>
      <button onClick={click}
        style={glass
          ? { display: "inline-flex", alignItems: "center", gap: 6, background: "#FFF", border: "none", borderRadius: 11, height: 34, padding: "0 12px", cursor: "pointer", color: "#C6168D", fontSize: 12.5, fontWeight: 800, fontFamily: FF, boxShadow: "0 4px 14px rgba(80,0,40,0.22)" }
          : { width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, height: 46, borderRadius: 13, border: "1.5px solid #E4E5EA", background: "#FFF", color: "#17181C", fontFamily: FF, fontSize: 13.5, fontWeight: 700, cursor: "pointer" }}>
        <Download size={14} strokeWidth={2.6} /> Install app
      </button>
      {help && (
        <div onClick={() => setHelp(false)} style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(23,24,28,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "center", fontFamily: FF }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: "#FFF", borderRadius: "22px 22px 0 0", padding: "18px 20px calc(env(safe-area-inset-bottom,0px) + 22px)", color: "#17181C" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <img src="/sandra-icon-192.png" alt="" width={46} height={46} style={{ borderRadius: 12, boxShadow: "0 4px 14px rgba(23,24,28,0.12)" }} />
              <div style={{ flex: 1 }}><div style={{ fontSize: 16, fontWeight: 800 }}>Install SandraHub</div><div style={{ fontSize: 12.5, color: "#7A7A85" }}>Buka lebih cepat langsung dari layar utama</div></div>
              <button onClick={() => setHelp(false)} style={{ border: "none", background: "none", color: "#7A7A85", cursor: "pointer" }}><X size={20} /></button>
            </div>
            <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
              {(state.ios
                ? [[Share, <>Ketuk tombol <b>Share</b> di bawah layar Safari</>], [PlusSquare, <>Pilih <b>Add to Home Screen</b></>], [Download, <>Ketuk <b>Add</b> — ikon SandraHub muncul di layar utama</>]]
                : [[MoreVertical, <>Buka <b>menu browser</b> (⋮) di pojok kanan atas</>], [PlusSquare, <>Pilih <b>Install app</b> atau <b>Add to Home screen</b></>], [Download, <>Konfirmasi — ikon SandraHub muncul di layar utama</>]]
              ).map(([Icon, text], i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 13px", borderRadius: 13, background: "#F6F7F9" }}>
                  <span style={{ width: 30, height: 30, borderRadius: 9, background: "#FFF", border: "1px solid #E9EAEE", display: "flex", alignItems: "center", justifyContent: "center", color: "#C6168D", flexShrink: 0 }}><Icon size={15} /></span>
                  <span style={{ fontSize: 13.5, lineHeight: 1.45 }}>{text}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
