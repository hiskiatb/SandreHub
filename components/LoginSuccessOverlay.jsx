"use client";
// Animasi sukses login (permintaan user - "coba saat otp cocok dan berhasil
// masuk buat animasi yang sangat bagus") - dipakai di /sandra/login dan
// /sandra/login-admin-mc, nongol di atas card OTP pas verifyOtp sukses,
// sebelum redirect ke /dashboard (ada jeda singkat biar animasinya kelihatan
// utuh, lihat SUCCESS_REDIRECT_DELAY_MS di pemanggil).
import { motion, AnimatePresence } from "framer-motion";
import { Check } from "lucide-react";

const TEAL = "#32BCAD";
const RED  = "#ED1C24";
const MAGA = "#C6168D";

// Partikel kecil yang "meletup" keluar dari lingkaran check - sudut &
// jarak beda-beda per partikel biar terasa organik, bukan simetris kaku.
const PARTICLES = Array.from({ length: 14 }, (_, i) => {
  const angle = (i / 14) * Math.PI * 2 + (i % 2 === 0 ? 0.18 : -0.12);
  const dist = 58 + (i % 3) * 16;
  return {
    x: Math.cos(angle) * dist,
    y: Math.sin(angle) * dist,
    size: 5 + (i % 3) * 2,
    delay: 0.18 + (i % 5) * 0.02,
    color: i % 3 === 0 ? TEAL : i % 3 === 1 ? RED : MAGA,
  };
});

export function LoginSuccessOverlay({ show, dark, title = "Berhasil Masuk!", subtitle }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          style={{
            position: "absolute", inset: 0, zIndex: 50,
            display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
            background: dark ? "rgba(10,10,11,0.88)" : "rgba(255,255,255,0.92)",
            backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)",
          }}
        >
          <div style={{ position: "relative", width: 116, height: 116, display: "flex", alignItems: "center", justifyContent: "center" }}>
            {/* Ring-ring yg membesar & memudar, staggered - efek "denyut sukses" */}
            {[0, 1, 2].map((i) => (
              <motion.div
                key={i}
                initial={{ scale: 0.6, opacity: 0.55 }}
                animate={{ scale: 2.1, opacity: 0 }}
                transition={{ duration: 1.3, repeat: Infinity, delay: i * 0.38, ease: "easeOut" }}
                style={{
                  position: "absolute", width: 96, height: 96, borderRadius: "50%",
                  border: `2px solid ${TEAL}`,
                }}
              />
            ))}

            {/* Partikel beterbangan keluar sekali saat muncul */}
            {PARTICLES.map((p, i) => (
              <motion.span
                key={i}
                initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                animate={{ x: p.x, y: p.y, opacity: 0, scale: 0.3 }}
                transition={{ duration: 0.75, delay: p.delay, ease: [0.16, 1, 0.3, 1] }}
                style={{
                  position: "absolute", width: p.size, height: p.size, borderRadius: "50%",
                  background: p.color, top: "50%", left: "50%", marginTop: -p.size / 2, marginLeft: -p.size / 2,
                }}
              />
            ))}

            {/* Lingkaran utama + icon check, masuk dgn spring "bouncy" */}
            <motion.div
              initial={{ scale: 0, rotate: -35, opacity: 0 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              transition={{ type: "spring", stiffness: 340, damping: 16, delay: 0.05 }}
              style={{
                width: 76, height: 76, borderRadius: "50%",
                background: `linear-gradient(135deg, ${TEAL}, #27A89A)`,
                display: "flex", alignItems: "center", justifyContent: "center",
                boxShadow: `0 10px 34px ${dark ? "rgba(50,188,173,0.45)" : "rgba(50,188,173,0.38)"}`,
              }}
            >
              <motion.div
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.4, delay: 0.32, ease: "easeOut" }}
              >
                <Check size={38} color="#fff" strokeWidth={3.4} />
              </motion.div>
            </motion.div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.4 }}
            style={{ marginTop: 22, textAlign: "center" }}
          >
            <div style={{
              fontSize: 18, fontWeight: 800, letterSpacing: "-0.02em",
              color: dark ? "#F0F0F2" : "#111116",
              fontFamily: `"DM Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif`,
            }}>
              {title}
            </div>
            {subtitle && (
              <div style={{
                marginTop: 5, fontSize: 12.5, fontWeight: 600, color: dark ? "#7A7A88" : "#5A5A68",
                fontFamily: `"DM Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif`,
              }}>
                {subtitle}
              </div>
            )}
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: 120 }}
              transition={{ duration: 1.1, delay: 0.5, ease: "easeInOut" }}
              style={{ height: 3, borderRadius: 3, margin: "14px auto 0", background: `linear-gradient(90deg,${RED},${MAGA})`, maxWidth: 120 }}
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
