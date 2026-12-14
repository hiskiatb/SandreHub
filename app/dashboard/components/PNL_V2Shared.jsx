"use client";
// Komponen & helper bersama untuk MPX P&L Report V2 (Summary V2, Form
// Pendapatan V2, Form Pengeluaran V2). Token warna, tipografi, kartu,
// stepper, dan banner di sini MENIRU tampilan P&L Report V1
// (PNL_FormPengeluaran.jsx) supaya V1 & V2 konsisten secara visual
// (permintaan user: "style nya seperti P&L report v1").
import React, { useState } from "react";
import { Calculator, CheckCircle2, Eye, Check, ShieldCheck } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

export const FONT = `"DM Sans", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif`;
export const GRAD = "linear-gradient(135deg,#ED1C24 0%,#C6168D 100%)";

// pnl_reports_v2.month & .year bertipe INTEGER, sedangkan activeContext
// (dipakai bersama V1) membawa NAMA bulan ("November") & year bisa string.
export const MONTHS_ID = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
export const toMonthInt = (m) => {
  if (typeof m === "number") return m;
  const s = String(m ?? "").trim();
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  const i = MONTHS_ID.findIndex((n) => n.toLowerCase() === s.toLowerCase());
  return i >= 0 ? i + 1 : null;
};
export const toYearInt = (y) => { const n = parseInt(y, 10); return Number.isFinite(n) ? n : null; };
export const monthLabel = (m) => { const i = toMonthInt(m); return i ? MONTHS_ID[i - 1] : String(m ?? ""); };

// FIX (bug nyata dilaporkan user - kotak input "SLA Fee" nongol
// "25.328.920.336.056" padahal nilai aslinya cuma ~253 juta, & "Total
// Data Provided" nongol "Rp 317.539.239,698" dgn 3 digit desimal yg
// bikin rancu titik/koma): numOrZero versi lama cuma `Number(String(v)
// .replace(/[^0-9.-]/g,""))` - kalau v itu angka float ASLI dari DB
// (mis. 253289203.36056, hasil sisa residu float dari upload/hitungan
// lama), String()-nya jadi "253289203.36056" lalu toSep() di bawah
// MEMBUANG titik desimal itu juga (krn toSep cuma kenal \D = non-digit)
// sehingga semua digit (integer+desimal) NYAMBUNG jadi satu angka raksasa
// yg salah total (25 TRILIUN, bukan 253 JUTA). Rupiah di sistem ini
// SELALU bilangan bulat (tidak ada sen) - jadi fix-nya: numOrZero WAJIB
// membulatkan ke integer di titik ini juga (bukan cuma pas user ngetik
// manual di NumInput), supaya nilai yg sampai ke toSep/fmtIDR SELALU
// sudah bulat, apapun sumbernya (DB lama, hasil Bulk Upload Excel, atau
// ketikan manual). Kalau v berupa STRING (bukan number JS asli - mis.
// dari sel Excel atau ketikan user yg masih ada pemisah), baru pakai
// konvensi sistem ini: "." = pemisah ribuan, "," = pemisah desimal
// (SAMA PERSIS spt toLocaleString("id-ID") di fmtIDR & toSep di bawah),
// supaya "25.328.920.336,056" dibaca sbg ~25,3 miliar (titik2 dibuang
// sbg ribuan, koma TERAKHIR jadi titik desimal asli) - bukan kebaca 14
// digit nyambung jadi 25,3 triliun.
export const numOrZero = (v) => {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v) : 0;
  let s = String(v ?? "").trim();
  if (!s) return 0;
  const neg = /^-/.test(s);
  s = s.replace(/[^0-9.,]/g, "");
  if (!s) return 0;
  const lastComma = s.lastIndexOf(",");
  let intStr, fracStr = "";
  if (lastComma !== -1) {
    intStr = s.slice(0, lastComma).replace(/[.,]/g, "");
    fracStr = s.slice(lastComma + 1).replace(/[^0-9]/g, "");
  } else {
    intStr = s.replace(/\./g, "");
  }
  const n = Number(intStr + (fracStr ? "." + fracStr : ""));
  if (!Number.isFinite(n)) return 0;
  return neg ? -Math.round(Math.abs(n)) : Math.round(n);
};
// maximumFractionDigits:0 eksplisit (bukan cuma andalkan numOrZero sudah
// bulat) - jaga2 supaya "Rp ...,xxx" dgn desimal yg bikin rancu titik/
// koma TIDAK PERNAH nongol lagi di tampilan manapun, titik "." di sini
// SELALU berarti pemisah ribuan, tidak pernah desimal.
export const fmtIDR = (n) => { const v = numOrZero(n); return (v < 0 ? "-Rp " : "Rp ") + Math.abs(v).toLocaleString("id-ID", { maximumFractionDigits: 0 }); };
export const fmtPct = (v) => (!Number.isFinite(v) || !v) ? "—" : `${v.toFixed(1).replace(".", ",")}%`;

// BARU (bugfix laporan user 2026-12-10 - "kpi scorenya 1 persen ya
// padahal data yang saya upload" nilainya mis. 0.9709886...): KPI Score
// dulu ikut dipipa lewat `numOrZero` sama kayak kolom Rupiah lain di Bulk
// Upload Data Provided (lihat PNL_DataProvidedBulkUpload.jsx) -
// `numOrZero` MEMANG SENGAJA Math.round() ke integer (krn Rupiah di
// sistem ini selalu bulat, tanpa sen - lihat komentar panjang di
// definisinya), tapi KPI Score BUKAN Rupiah, dia persen dgn desimal
// penting. Akibatnya nilai rasio asli dari Excel user (0.97, 1.03, 1.17,
// dst - hasil hitungan aktual/target) digilas Math.round() jadi SEMUA
// persis "1" sebelum sempat kelihatan di DB (dicek langsung - 34/34 baris
// November 2026 semuanya literal kpi_score=1). `fmtPct` nampilin "1,0%"
// itu CUMA gejala, bukan akar masalahnya - datanya sendiri sudah rusak
// sejak titik upload.
// Keputusan user (ditanya langsung): sistem HARUS bisa terima input
// format RASIO (0.97 = capaian 97%), bukan user yg disuruh ubah file
// Excel-nya. `pctOrZero` di bawah ini parser KHUSUS kolom persen - TIDAK
// Math.round() ke integer (simpan 1 desimal), dan auto-deteksi rasio vs
// persen: |value| <= 3 dianggap RASIO (dikali 100 dulu - KPI score bisa
// capai >100% tapi scenario >300% praktis mustahil, jadi ambang 3 aman
// buat bedain dari angka persen asli spt 79.2/87.5 yg sudah ada di DB
// sejak Oktober 2026), selain itu dianggap SUDAH persen & dipakai apa
// adanya.
export const pctOrZero = (v) => {
  let n;
  if (typeof v === "number") {
    n = Number.isFinite(v) ? v : 0;
  } else {
    let s = String(v ?? "").trim();
    if (!s) return 0;
    const neg = /^-/.test(s);
    s = s.replace(/[^0-9.,]/g, "");
    if (!s) return 0;
    const lastComma = s.lastIndexOf(",");
    let intStr, fracStr = "";
    if (lastComma !== -1) {
      intStr = s.slice(0, lastComma).replace(/[.,]/g, "");
      fracStr = s.slice(lastComma + 1).replace(/[^0-9]/g, "");
    } else {
      intStr = s.replace(/\./g, "");
    }
    const parsed = Number(intStr + (fracStr ? "." + fracStr : ""));
    n = Number.isFinite(parsed) ? (neg ? -Math.abs(parsed) : parsed) : 0;
  }
  if (Math.abs(n) > 0 && Math.abs(n) <= 3) n *= 100; // rasio (0.97) -> persen (97)
  return Math.round(n * 10) / 10; // simpan 1 desimal, konsisten sama fmtPct
};
const toSep = (v) => { const s = String(v ?? "").replace(/\D/g, ""); return s === "" ? "" : s.replace(/\B(?=(\d{3})+(?!\d))/g, "."); };

// Kunci konteks (partner+branch+tipe+bulan+tahun) - null kalau belum lengkap.
export const ctxKeyOf = (c) => (c?.mpxName && c?.branch && c?.month && c?.year)
  ? [c.mpxName, c.branch, c.mpxType || "", toMonthInt(c.month), toYearInt(c.year)].join("|") : null;

export const mk = (d) => ({
  bg:d?'#0D0D0E':'#F5F5F6', card:d?'#1A1A1D':'#FFFFFF', sub:d?'#202024':'#F2F2F4',
  line:d?'rgba(255,255,255,0.08)':'rgba(0,0,0,0.09)', lineH:d?'rgba(255,255,255,0.05)':'rgba(0,0,0,0.05)',
  hi:d?'#F2F2F3':'#18181B', mid:d?'#8A8A96':'#52525B', lo:d?'#4D4D58':'#A1A1AA',
  blue:'#ED1C24', blueBg:d?'rgba(237,28,36,0.12)':'rgba(237,28,36,0.07)', blueBd:d?'rgba(237,28,36,0.28)':'rgba(237,28,36,0.20)',
  green:d?'#32BCAD':'#1A9E90', greenBg:d?'rgba(50,188,173,0.13)':'rgba(50,188,173,0.09)', greenBd:d?'rgba(50,188,173,0.30)':'rgba(50,188,173,0.22)',
  amber:d?'#FFCB05':'#C49A00', amberBg:d?'rgba(255,203,5,0.12)':'rgba(255,203,5,0.09)', amberBd:d?'rgba(255,203,5,0.28)':'rgba(255,203,5,0.22)',
  red:d?'#FF6B6B':'#DC2626', redBg:d?'rgba(255,107,107,0.12)':'rgba(220,38,38,0.07)', redBd:d?'rgba(255,107,107,0.28)':'rgba(220,38,38,0.20)',
  inputBg:d?'rgba(255,255,255,0.05)':'#FFFFFF', inputBd:d?'rgba(255,255,255,0.09)':'rgba(0,0,0,0.13)',
  roBg:d?'rgba(255,255,255,0.03)':'rgba(0,0,0,0.025)', roBd:d?'rgba(255,255,255,0.05)':'rgba(0,0,0,0.06)',
  sm:d?'0 1px 2px rgba(0,0,0,0.55)':'0 1px 2px rgba(26,26,29,0.06)',
});

export const V2Styles = ({ d, t }) => (
  <style>{`
    @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&display=swap');
    .v2i{width:100%;background:${t.inputBg};border:1px solid ${t.inputBd};border-radius:9px;padding:9px 12px;font-size:14px;font-weight:600;color:${t.hi};outline:none;transition:border-color 0.14s;font-family:inherit;letter-spacing:-0.01em;box-sizing:border-box;text-align:right;font-variant-numeric:tabular-nums}
    .v2i:focus{border-color:#ED1C24;box-shadow:0 0 0 3px rgba(237,28,36,0.14)} .v2i::placeholder{color:${t.lo};font-weight:400}
    .v2i-c{text-align:center}
    .v2i-ro{background:${t.roBg};border-color:${t.roBd};pointer-events:none;user-select:text}
    .v2ta{width:100%;background:${t.inputBg};border:1px solid ${t.inputBd};border-radius:9px;padding:10px 12px;font-size:13px;color:${t.hi};outline:none;font-family:inherit;box-sizing:border-box;resize:vertical}
    .v2ta:focus{border-color:#ED1C24;box-shadow:0 0 0 3px rgba(237,28,36,0.14)} .v2ta::placeholder{color:${t.lo}}
    .v2ta:disabled{background:${t.roBg};border-color:${t.roBd};color:${t.mid}}
    .v2row:hover td{background:rgba(237,28,36,0.03)!important}
    /* FIX (bug ditemukan user - "saat di hover ... ada kotak kotak dari mc yang ikut ke highlight di kolom sub kategori"): kolom sticky (lihat McSdmTable di PNL_FormPengeluaranV2.jsx) HARUS tetap solid/opaque saat hover - dia menutupi kolom MC yang ter-scroll di baliknya, kalau ikut kena tint transparan dari rule di atas maka kolom MC yang disembunyikan itu jadi sedikit kelihatan lagi (persis bug di screenshot user). */
    .v2row:hover td.v2sticky-col{background:${t.card}!important}
    @keyframes v2spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}
    .v2btn-p{display:inline-flex;align-items:center;gap:6px;padding:9px 18px;border-radius:9px;background:${GRAD};color:#fff;border:none;cursor:pointer;font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;box-shadow:0 2px 10px rgba(237,28,36,0.30);font-family:inherit;transition:all 0.14s}
    .v2btn-p:hover{box-shadow:0 4px 18px rgba(237,28,36,0.42);transform:translateY(-1px)} .v2btn-p:disabled{opacity:0.55;cursor:not-allowed;transform:none;box-shadow:none}
    .v2btn-g{display:inline-flex;align-items:center;gap:6px;padding:9px 13px;border-radius:9px;border:1px solid ${t.line};background:${t.sub};cursor:pointer;font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:${t.mid};transition:all 0.13s;font-family:inherit}
    .v2btn-g:hover{border-color:#ED1C24;color:#ED1C24} .v2btn-g:disabled{opacity:0.55;cursor:not-allowed}
    .v2-scroll-hide{scrollbar-width:none;-ms-overflow-style:none}
    .v2-scroll-hide::-webkit-scrollbar{display:none;width:0;height:0}
  `}</style>
);

// Input angka dgn pemisah ribuan (1.250.000). Selama fokus menampilkan teks
// yang sedang diketik; di luar fokus selalu turunan dari numericValue.
// BARU (permintaan user - "perbaiki agar bisa input 0 di margin penjualan
// untuk menandai yang ada penjualan namun marginnya 0"): sebelumnya nilai
// 0 SELALU ditampilkan kosong (blank) - sengaja, biar baris yg belum
// diisi sama sekali tidak kelihatan penuh angka 0. Tapi ini bikin "margin
// Rp 0 krn memang ada penjualan tanpa untung" jadi TIDAK BISA dibedakan
// dari "belum diisi sama sekali" (keduanya sama2 keliatan blank).
// `allowExplicitZero` (opt-in, default false - SEMUA pemakaian NumInput
// lain tetap persis seperti sebelumnya) membuka mode baru: numericValue
// `null` = belum diisi (blank), numericValue `0` = sudah ditandai 0
// (tampil "0"). Mengosongkan field lagi mengembalikannya ke null (bukan
// 0), supaya tetap bisa "batal menandai" balik ke belum-diisi.
export const NumInput = React.memo(function NumInput({ numericValue, onChange, readOnly, center, placeholder, allowExplicitZero }) {
  const [editing, setEditing] = useState(null);
  const isUnset = allowExplicitZero && (numericValue === null || numericValue === undefined);
  const n = isUnset ? null : numOrZero(numericValue);
  const shown = editing !== null ? editing : (n === null ? "" : (n === 0 && !allowExplicitZero ? "" : toSep(n)));
  return (
    <input type="text" inputMode="numeric" value={shown} readOnly={readOnly}
      placeholder={readOnly ? "—" : (placeholder ?? "0")}
      className={`v2i${center ? " v2i-c" : ""}${readOnly ? " v2i-ro" : ""}`}
      onFocus={() => { if (!readOnly) setEditing(n === null || n === 0 ? "" : toSep(n)); }}
      onBlur={() => setEditing(null)}
      onChange={(e) => { if (readOnly) return; const raw = e.target.value.replace(/\D/g, ""); setEditing(toSep(raw)); onChange?.(raw === "" ? (allowExplicitZero ? null : 0) : Number(raw)); }} />
  );
});

export const Card = ({ children, t, style = {} }) => <div style={{ borderRadius:12, border:`1px solid ${t.line}`, background:t.card, boxShadow:t.sm, ...style }}>{children}</div>;
export const Body = ({ children, style = {} }) => <div style={{ padding:'22px 24px', ...style }}>{children}</div>;
export const SecLabel = ({ children, t, right }) => (
  <div style={{ display:'flex', alignItems:'center', gap:9, marginBottom:16 }}>
    <div style={{ width:3, height:13, borderRadius:99, background:t.blue, flexShrink:0 }} />
    <span style={{ fontSize:11, fontWeight:700, letterSpacing:'0.07em', textTransform:'uppercase', color:t.mid, flex:1 }}>{children}</span>
    {right}
  </div>
);
export const TH = ({ children, t, align = "left", width, color }) => (
  <th style={{ padding:'7px 8px', width, textAlign:align, fontSize:10, fontWeight:700, letterSpacing:'0.08em', textTransform:'uppercase', color: color || t.lo }}>{children}</th>
);

export function FormHeader({ icon: Icon, title, activeContext, readOnly, t, children, headerRight }) {
  return (
    <div style={{ marginBottom:28 }}>
      <div style={{ display:'flex', alignItems:'center', gap:14 }}>
        <div style={{ width:46, height:46, borderRadius:10, flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', background:GRAD, color:'#fff', boxShadow:'0 2px 10px rgba(237,28,36,0.30)' }}><Icon size={25} /></div>
        <div style={{ minWidth:0, flex:1 }}>
          <div style={{ fontSize:20, fontWeight:800, letterSpacing:'-0.035em', color:t.hi, lineHeight:1.2, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{title} {monthLabel(activeContext?.month)} {activeContext?.year}</div>
          <div style={{ fontSize:12, fontWeight:600, letterSpacing:'0.02em', color:t.mid, marginTop:4, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{[activeContext?.mpxType, activeContext?.mpxName, activeContext?.branch].filter(Boolean).join(' · ')}</div>
        </div>
        {readOnly && <div style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'5px 12px', borderRadius:99, background:t.amberBg, border:`1px solid ${t.amberBd}`, color:t.amber, fontSize:11, fontWeight:700, flexShrink:0, whiteSpace:'nowrap' }}><Eye size={12} /> Mode Lihat</div>}
        {/* BARU (permintaan user - "pindahkan pemilihan periode menjadi
            sejajar dengan form pendapatan november 2026"): slot opsional
            SEBARIS dgn judul (bukan baris kedua spt `children` di bawah)
            - dipakai PNL_FormPendapatanV2 utk periodControl. Judul di
            sebelah kiri tetap punya overflow:ellipsis jadi aman kalau
            layar sempit (judul yg kepotong, bukan layout yg berantakan). */}
        {headerRight && <div style={{ flexShrink:0 }}>{headerRight}</div>}
      </div>
      {/* FIX (permintaan user - "rapikan, sangat berantakan"): slot
          opsional (dipakai PNL_FormPengeluaranV2 utk picker Depo) dulu
          nempel SEBARIS sama judul - di layar sempit judul jadi kepotong
          ("Form Pengeluaran November 20...") krn space-nya dimakan
          picker. Sekarang dipindah jadi BARIS KEDUA di bawah judul,
          rata kanan, biar judul selalu dapat lebar penuh. */}
      {children && (
        <div style={{ display:'flex', justifyContent:'flex-end', marginTop:14, paddingTop:14, borderTop:`1px solid ${t.lineH}` }}>
          {children}
        </div>
      )}
    </div>
  );
}

export function Stepper({ items, step, setStep, t, d }) {
  const R = 34, pct = ((step - 1) / (items.length - 1)) * 100;
  return (
    <div style={{ paddingBottom:36, paddingTop:4 }}>
      <div style={{ position:'relative', display:'flex', alignItems:'flex-start', justifyContent:'space-between' }}>
        <div style={{ position:'absolute', top:R/2, left:R/2, right:R/2, height:1, background:t.line, transform:'translateY(-50%)', zIndex:0 }} />
        <div style={{ position:'absolute', top:R/2, left:R/2, height:2, background:'linear-gradient(90deg,#ED1C24,#C6168D)', width:`calc((100% - ${R}px) * ${pct/100})`, transform:'translateY(-50%)', borderRadius:99, transition:'width 0.3s ease', zIndex:1 }} />
        {items.map((label, i) => {
          const s = i + 1, isA = step === s, isP = step > s;
          // FIX (permintaan user - "rapikan stepper agar text dibawahnya
          // itu tidak melewati batas kiri kontainer dibawahnya"): label
          // step sebelumnya SELALU center-align di bawah lingkaran yg
          // lebarnya cuma R(34px) - utk label panjang (mis. "OPEX & COM")
          // di step PERTAMA, setengah teksnya jadi nongol ke KIRI
          // melewati tepi kiri stepper/kontainer di bawahnya (begitu pula
          // step TERAKHIR bisa kebablasan ke kanan). Fix: step pertama
          // rata kiri (nempel tepi kiri lingkaran pertama), step terakhir
          // rata kanan (nempel tepi kanan lingkaran terakhir), step
          // tengah tetap center spt semula - lingkaran sendiri TIDAK
          // ikut bergeser krn lebar kolom persis sama dgn lebar tombol.
          const align = i === 0 ? 'flex-start' : i === items.length - 1 ? 'flex-end' : 'center';
          return (
            <div key={label} style={{ position:'relative', zIndex:2, display:'flex', flexDirection:'column', alignItems:align, width:R }}>
              <button onClick={() => setStep(s)} style={{ width:R, height:R, borderRadius:'50%', display:'flex', alignItems:'center', justifyContent:'center', fontWeight:700, fontSize:12, border:`2px solid ${(isA||isP)?'#ED1C24':t.line}`, background:(isA||isP)?'linear-gradient(135deg,#ED1C24,#C6168D)':(d?'#1A1A1D':'#FFFFFF'), color:(isA||isP)?'#fff':t.lo, cursor:'pointer', outline:'none', transition:'all 0.2s', transform:isA?'scale(1.10)':'scale(1)', boxShadow:isA?'0 0 0 4px rgba(237,28,36,0.15),0 3px 10px rgba(237,28,36,0.28)':'none', flexShrink:0, fontFamily:'inherit' }}>
                {isP ? <CheckCircle2 size={15} strokeWidth={2.5} /> : s}
              </button>
              <span style={{ marginTop:9, fontSize:10, fontWeight:700, letterSpacing:'0.08em', textTransform:'uppercase', color:isA?'#ED1C24':t.lo, whiteSpace:'nowrap', transition:'color 0.2s' }}>{label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SecHero({ icon: Icon, eyebrow, title, t, children }) {
  return (
    <div style={{ padding:'14px 18px', borderRadius:10, border:`1px solid ${t.blueBd}`, background:t.blueBg, marginBottom:18, boxShadow:t.sm }}>
      <div style={{ display:'flex', alignItems:'center', gap:14 }}>
        <div style={{ width:38, height:38, borderRadius:9, flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', background:GRAD, color:'#fff' }}><Icon size={18} /></div>
        <div style={{ flex:1, minWidth:0 }}>
          {/* FIX (permintaan user - "tidak perlu ada diisi oleh.."): baris label
              ini cuma dirender kalau eyebrow diisi (bukan selalu tampil
              kosong) - pemanggil yg tidak mau nampilin label ini tinggal
              tidak pass prop eyebrow sama sekali. */}
          {eyebrow && <div style={{ fontSize:10, fontWeight:700, letterSpacing:'0.10em', textTransform:'uppercase', color:t.blue, marginBottom:3 }}>{eyebrow}</div>}
          <div style={{ fontSize:17, fontWeight:800, letterSpacing:'-0.03em', color:t.hi, lineHeight:1.2 }}>{title}</div>
        </div>
        {children}
      </div>
    </div>
  );
}

export function SubtotalBanner({ label, value }) {
  return (
    <div style={{ padding:'15px 20px', borderRadius:12, background:GRAD, display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:12, boxShadow:'0 4px 20px rgba(237,28,36,0.28)' }}>
      <div style={{ display:'flex', alignItems:'center', gap:10 }}>
        <div style={{ width:34, height:34, borderRadius:8, background:'rgba(255,255,255,0.18)', display:'flex', alignItems:'center', justifyContent:'center', color:'#fff' }}><Calculator size={16} /></div>
        <span style={{ fontSize:12, fontWeight:700, letterSpacing:'0.07em', textTransform:'uppercase', color:'#fff' }}>{label}</span>
      </div>
      <span style={{ fontSize:26, fontWeight:800, letterSpacing:'-0.04em', color:'#fff', fontVariantNumeric:'tabular-nums' }}>{fmtIDR(value)}</span>
    </div>
  );
}

export function SumRow({ icon: Icon, label, value, bold, indent, t }) {
  return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, padding:'12px 0', paddingLeft:indent?40:0, borderBottom:`1px solid ${t.lineH}` }}>
      <div style={{ display:'flex', alignItems:'center', gap:10, minWidth:0 }}>
        {Icon && <div style={{ width:30, height:30, borderRadius:7, flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', background:t.blueBg }}><Icon size={14} style={{ color:t.blue }} /></div>}
        <span style={{ fontSize:13, fontWeight:bold?700:600, color:bold?t.hi:t.mid, whiteSpace:'nowrap' }}>{label}</span>
      </div>
      <span style={{ fontSize:14, fontWeight:700, letterSpacing:'-0.02em', color:value<0?t.red:t.hi, fontVariantNumeric:'tabular-nums', textAlign:'right', flexShrink:0 }}>{fmtIDR(value)}</span>
    </div>
  );
}

// Footer menempel di bawah layar (sama pola dgn FooterNav di V1).
export function FooterBar({ children, t, d }) {
  return (
    <div style={{ position:'fixed', bottom:0, left:0, right:0, borderTop:`1px solid ${t.line}`, background:d?'rgba(13,13,14,0.94)':'rgba(255,255,255,0.94)', backdropFilter:'blur(24px)', WebkitBackdropFilter:'blur(24px)', zIndex:60, padding:'11px 20px' }}>
      <div style={{ width:'100%', margin:'0 auto', display:'flex', alignItems:'center', justifyContent:'flex-end', gap:10 }}>{children}</div>
    </div>
  );
}

// BARU (permintaan user - "setiap kali menyimpan harusnya ada pop up
// animasi yang bagus"): toast animasi sukses setelah Simpan di form PNL
// V2 (Pendapatan/Pengeluaran) - dipakai bareng tombol "Simpan" yg sudah
// ada, BUKAN pengganti tombolnya. `show` dikontrol oleh pemanggil (jadi
// true sesaat sesudah upsert berhasil, auto-reset ke false lewat
// setTimeout di pemanggil juga) - komponen ini murni presentational,
// posisinya fixed di atas layar jadi tetap kelihatan walau form-nya
// panjang & sedang di-scroll ke bawah dekat FooterBar.
export function SaveSuccessPopup({ show, label = "Tersimpan!" }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, y: -24, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -16, scale: 0.95 }}
          transition={{ type: "spring", stiffness: 420, damping: 28 }}
          style={{
            position: "fixed", top: 22, left: "50%", x: "-50%", translateX: "-50%",
            zIndex: 200, display: "flex", alignItems: "center", gap: 10,
            padding: "12px 20px 12px 14px", borderRadius: 999,
            background: "linear-gradient(135deg,#1A9E90,#17877A)",
            boxShadow: "0 14px 34px rgba(26,158,144,0.38)",
            fontFamily: FONT,
          }}
        >
          <div style={{ position: "relative", width: 26, height: 26, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <motion.span
              initial={{ scale: 0.5, opacity: 0.6 }}
              animate={{ scale: 1.9, opacity: 0 }}
              transition={{ duration: 0.9, repeat: Infinity, ease: "easeOut" }}
              style={{ position: "absolute", width: 22, height: 22, borderRadius: "50%", border: "2px solid rgba(255,255,255,0.85)" }}
            />
            <motion.div
              initial={{ scale: 0, rotate: -30 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 15, delay: 0.05 }}
              style={{ width: 22, height: 22, borderRadius: "50%", background: "rgba(255,255,255,0.22)", display: "flex", alignItems: "center", justifyContent: "center" }}
            >
              <Check size={14} color="#fff" strokeWidth={3.4} />
            </motion.div>
          </div>
          <span style={{ fontSize: 13.5, fontWeight: 800, color: "#fff", letterSpacing: "-0.01em", whiteSpace: "nowrap" }}>{label}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// BARU (permintaan user - "saat di klik, informasikan bahwa bagian ini
// akan diisi oleh spm sumatera, buat dengan bagus animasinya"): bubble
// kecil yg muncul PERSIS di titik klik tiap kali user klik field yg
// terkunci (readOnly, cuma bisa diisi SPM Sumatera - mis. kolom
// Distribution Fee & Rewards di Form Pendapatan V2). Gaya animasi
// (spring pop-in + ring pulsing) SENGAJA dibuat mirip SaveSuccessPopup di
// atas biar konsisten, tapi posisinya mengikuti koordinat klik (bukan
// fixed top-center) & auto-hilang sendiri - parent cukup simpan
// {x,y}|null di state & reset ke null lewat setTimeout saat klik baru.
export function LockedFieldPopup({ show, coords, label = "Bagian ini akan diisi oleh SPM Sumatera" }) {
  return (
    <AnimatePresence>
      {show && coords && (
        <motion.div
          initial={{ opacity: 0, y: 8, scale: 0.88 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.92 }}
          transition={{ type: "spring", stiffness: 440, damping: 26 }}
          style={{
            position: "fixed", left: coords.x, top: coords.y, x: "-50%", y: "-100%", translateX: "-50%", translateY: "calc(-100% - 14px)",
            zIndex: 300, pointerEvents: "none", display: "flex", alignItems: "center", gap: 9,
            padding: "10px 16px 10px 12px", borderRadius: 14,
            background: "linear-gradient(135deg,#2563EB,#1D4ED8)",
            boxShadow: "0 14px 34px rgba(37,99,235,0.35)",
            fontFamily: FONT, whiteSpace: "nowrap",
          }}
        >
          <div style={{ position: "relative", width: 22, height: 22, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <motion.span
              initial={{ scale: 0.5, opacity: 0.6 }}
              animate={{ scale: 1.8, opacity: 0 }}
              transition={{ duration: 0.9, repeat: Infinity, ease: "easeOut" }}
              style={{ position: "absolute", width: 18, height: 18, borderRadius: "50%", border: "2px solid rgba(255,255,255,0.85)" }}
            />
            <motion.div
              initial={{ scale: 0, rotate: -25 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 15, delay: 0.05 }}
              style={{ width: 18, height: 18, borderRadius: "50%", background: "rgba(255,255,255,0.22)", display: "flex", alignItems: "center", justifyContent: "center" }}
            >
              <ShieldCheck size={12} color="#fff" strokeWidth={2.6} />
            </motion.div>
          </div>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: "#fff", letterSpacing: "-0.005em" }}>{label}</span>
          {/* ekor kecil mengarah ke titik klik */}
          <div style={{ position: "absolute", bottom: -5, left: "50%", transform: "translateX(-50%) rotate(45deg)", width: 10, height: 10, background: "#1D4ED8" }} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export const LoadingBlock = ({ label, t }) => (
  <div style={{ display:'flex', alignItems:'center', gap:8, color:t.mid, fontSize:13, padding:'40px 0', justifyContent:'center', fontFamily:FONT }}>
    <span style={{ width:14, height:14, borderRadius:'50%', border:`2px solid ${t.line}`, borderTopColor:'#ED1C24', animation:'v2spin 0.8s linear infinite', display:'inline-block' }} /> {label}
  </div>
);
