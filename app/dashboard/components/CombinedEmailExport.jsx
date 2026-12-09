"use client";
/**
 * CombinedEmailExport.jsx — "Export & Upload Gabungan" (User Management)
 *
 * PERMINTAAN USER: "sediakan fitur export laporan yang bisa menandai role
 * yang dipilih misal admin mc dan admin area saya ingin export datanya
 * langsung di dalam excel yang sama, dan juga saya ingin dipisahkan untuk
 * masing masing region juga, dan ada fitur untuk upload kembali walau
 * sudah di breakdown per region, jadi untuk kasus saat ini jadi 6 sheet,
 * 3 sheet untuk admin mc yang dipisah per masing masing region, dan 3
 * sheet untuk admin area yang dipisahkan untuk region masing masing"
 * (diklarifikasi: ini soal fitur Download/Upload Daftar Email di dalam
 * User Management, bukan laporan data).
 *
 * Komponen ini BERDIRI SENDIRI (independen dari AdminMcMapping.jsx /
 * AdminAreaMapping.jsx - punya fetch & state sendiri saat tombol
 * Export/Upload diklik) supaya bisa gabungkan data KEDUA role sekaligus
 * jadi 1 file Excel, tiap role dipecah lagi jadi beberapa sheet per
 * Region (jumlah Region ikut data live di Database DSE, bukan di-hardcode
 * 3 - supaya tetap benar kalau nanti ada Region baru).
 *
 * Styling sheet (header merah/kuning, merge vertikal per MC/Area, border)
 * SENGAJA disamakan persis dengan handleDownloadEmails di AdminMcMapping.jsx
 * & AdminAreaMapping.jsx supaya hasilnya konsisten dgn export per-role yang
 * sudah ada - hanya beda di: 1 file berisi banyak sheet (bukan 1 sheet per
 * file), dan tiap sheet cuma isi baris utk 1 Region.
 *
 * Upload: terima balik file yg sama (multi-sheet, per Region, per role) -
 * cocokkan nama sheet via prefix "Admin MC"/"Admin Area" (case-insensitive)
 * utk tahu sheet itu diproses ke tabel mf_dse_admin_mc_emails atau
 * mf_dse_admin_area_emails. Validasi MC/Branch SAMA PERSIS aturan upload
 * per-role yang sudah ada (cuma MC/Branch yg SUDAH ADA, typo/tidak
 * ditemukan -> baris itu gagal, tidak bikin MC/Branch baru).
 */
import { useState, useRef } from "react";
import supabase from "../../../lib/supabase";
import * as XLSX from "xlsx";
import { FileSpreadsheet, Upload, Loader2, Check, AlertTriangle, X, ChevronDown, ChevronUp, BarChart3 } from "lucide-react";
import UserManagementSummaryModal from "./UserManagementSummaryModal";

const FONT = `"DM Sans",-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",system-ui,sans-serif`;

// FIX KRITIS (laporan user - upload balik file export sendiri selalu
// "MC/Area tidak ditemukan" utk SEMUA baris di SEMUA sheet, walau MC/Area-
// nya valid): setiap query di komponen ini ke mf_dse_database/mapping/
// emails table dipanggil TANPA paginasi (`.select(...)` polos) - Supabase/
// PostgREST diam2 memotong hasil ke MAKS 1000 baris per request kalau tidak
// di-`.range()`. mf_dse_database SENDIRI sudah 1105+ baris aktif, jadi
// dseRefMap/byCode/knownByKey yg dibangun dari query ini cuma kebagian
// SEBAGIAN MC/Area (potongan 1000 pertama, urutannya tidak terjamin) -
// MC/Area yg kebetulan jatuh di luar potongan itu SELALU gagal dicocokkan,
// persis gejala yg dilaporkan. Pola paginasi ini SAMA PERSIS dgn yg sudah
// dipakai di loadDseAndEntries (DSE_ProdAR.jsx) utk masalah yg sama persis.
async function fetchAllPaged(queryBuilderFn) {
  const PAGE = 1000;
  const all = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await queryBuilderFn().range(from, from + PAGE - 1);
    if (error) throw error;
    all.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return all;
}

// Pecah 1 sel email yang berisi beberapa alamat (dipisah koma/titik-koma),
// masing2 boleh ada anotasi "(label)" - SAMA PERSIS dgn splitEmailCell di
// AdminMcMapping.jsx/AdminAreaMapping.jsx (duplikat sengaja, komponen ini
// berdiri sendiri tanpa impor silang).
function splitEmailCell(raw) {
  if (!raw) return [];
  const parts = String(raw).split(/[,;\n]/).map((p) => p.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    const m = p.match(/^(\S+@\S+?)\s*(?:\(([^)]*)\))?$/);
    if (m) {
      const email = m[1].trim().replace(/[.,;]+$/, "");
      const label = m[2] ? m[2].trim() : null;
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) out.push({ email: email.toLowerCase(), label });
    } else {
      const m2 = p.match(/[\w.+-]+@[\w-]+\.[\w.-]+/);
      if (m2) out.push({ email: m2[0].toLowerCase(), label: null });
    }
  }
  return out;
}

function Toast({ msg, type, onClose }) {
  useState(() => { const t = setTimeout(onClose, 6000); return () => clearTimeout(t); });
  const bg = type === "error" ? "#DC2626" : type === "warn" ? "#D97706" : "#16A34A";
  return (
    <div style={{ position: "fixed", bottom: 24, right: 24, left: 24, zIndex: 9999, display: "flex", alignItems: "flex-start", gap: 10, padding: "12px 16px", borderRadius: 10, background: bg, color: "#fff", fontSize: 13.5, fontWeight: 600, fontFamily: FONT, boxShadow: "0 8px 24px rgba(0,0,0,0.25)", maxWidth: 560, marginLeft: "auto" }}>
      {type === "error" ? <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} /> : <Check size={15} style={{ flexShrink: 0, marginTop: 1 }} />}
      <span style={{ flex: 1, whiteSpace: "pre-line" }}>{msg}</span>
      <button onClick={onClose} style={{ background: "none", border: "none", color: "#fff", cursor: "pointer", padding: 0, display: "flex", flexShrink: 0 }}><X size={14} /></button>
    </div>
  );
}

// Role yang punya fitur "Daftar Email" (Mapping & User Management) - cuma
// 2 ini sejauh ini (sejajar USER_MGMT_ROLES di page.jsx, tapi cuma yg
// `ready` & punya tabel emails-nya sendiri).
const EXPORT_ROLES = [
  { k: "admin_mc", label: "Admin MC", sheetPrefix: "Admin MC", shape: "mc" },
  { k: "admin_area", label: "Admin Area", sheetPrefix: "Admin Area", shape: "area" },
  // BARU (permintaan user - "coba tambahkan fitur untuk export mapping
  // admin"): 3 role "Level" (Partner/Circle/Region, dikelola lewat
  // AdminLevelMapping.jsx) ikut digabung ke export/upload ini juga -
  // bedanya role2 ini FLAT (1 baris = 1 Partner/Circle/Region, tidak
  // dipecah per Region krn mereka SENDIRI levelnya setara/di atas Region),
  // jadi tiap role cuma jadi 1 sheet (bukan N sheet per Region kayak MC/
  // Area). Lihat shape:"flat" di loadRoleData/buildFlatSheet/processSheet.
  { k: "admin_partner", label: "Partner Level", sheetPrefix: "Partner Level", shape: "flat",
    mappingTable: "mf_dse_admin_partner_mapping", emailsTable: "mf_dse_admin_partner_emails",
    codeField: "mdi", codeHeader: "Partner (MDI)" },
  { k: "admin_circle", label: "Circle", sheetPrefix: "Circle", shape: "flat",
    mappingTable: "mf_dse_admin_circle_mapping", emailsTable: "mf_dse_admin_circle_emails",
    codeField: "circle", codeHeader: "Circle" },
  { k: "admin_region", label: "Region Level", sheetPrefix: "Region Level", shape: "flat",
    mappingTable: "mf_dse_admin_region_mapping", emailsTable: "mf_dse_admin_region_emails",
    codeField: "region", codeHeader: "Region", extraField: "circle", extraHeader: "Circle" },
];

// Deteksi kolom "kode" (Partner/Circle/Region) + Nama Admin + Email pada 1
// sheet shape "flat" - DIPAKAI BERSAMA oleh processFlatSheet (upload
// sungguhan) dan panel pilih-sheet (preview/validasi sebelum upload),
// supaya hasil deteksinya SELALU konsisten di keduanya (tidak ada celah
// "di preview kelihatan OK, pas diproses ternyata gagal" atau sebaliknya).
// FIX (user upload file lama/bikinan sendiri - header kolom kode cuma
// "Partner Level"/"Region Level", BUKAN "Partner (MDI)"/"Region" seperti
// export resmi terbaru): dulu cuma match persis role.codeHeader atau
// substring role.codeField ("mdi"/"circle"/"region") - gagal total utk
// header "Partner Level" krn tidak match keduanya. Sekarang terima
// SEMUA variasi label yang masuk akal: codeHeader, sheetPrefix, label,
// & codeField.
function detectFlatColumns(role, headerRowRaw) {
  const header = (headerRowRaw || []).map((h) => String(h || "").trim().toLowerCase());
  const codeMatchers = [role.codeHeader, role.sheetPrefix, role.label, role.codeField].filter(Boolean).map((s) => s.toLowerCase());
  const idxCode = header.findIndex((h) => codeMatchers.some((m) => h === m || h.includes(m)));
  const idxLabel = header.findIndex((h) => /nama admin|label/.test(h));
  const idxEmail = header.findIndex((h) => /email/.test(h));
  if (idxCode === -1 || idxEmail === -1) {
    return { idxCode, idxLabel, idxEmail, error: `Kolom wajib (${role.codeHeader} & Email) tidak ditemukan.` };
  }
  return { idxCode, idxLabel, idxEmail, error: null };
}

// Tebak role yang paling cocok dgn nama 1 sheet - dipakai di panel pilih-
// sheet saat file baru dipilih, cuma SARAN AWAL (user tetap bisa ganti
// manual / pilih "Lewati" lewat dropdown, tidak pernah auto-proses tanpa
// konfirmasi). FIX (permintaan user - "pastikan bisa pilih sheet...
// karena bisa jadi yang kita upload mengandung sheet untuk level lain,
// coba perbaiki pengecekannya"): dulu cuma startsWith prefix role persis
// (gagal utk sheet "Daftar Email Partner Level" krn tidak DIAWALI
// "Partner Level") - sekarang fallback ke "mengandung" prefix role di
// mana saja dlm nama sheet, dan kalau ada >1 role yg cocok, menangkan yg
// prefix-nya paling panjang/spesifik (mis. "Region Level" menang drpd
// "Circle" andai suatu saat nama sheet memuat keduanya).
function suggestRoleForSheetName(name) {
  const lower = String(name || "").trim().toLowerCase();
  const startsWithMatch = EXPORT_ROLES.find((r) => lower.startsWith(r.sheetPrefix.toLowerCase()));
  if (startsWithMatch) return startsWithMatch;
  const contains = EXPORT_ROLES.filter((r) => lower.includes(r.sheetPrefix.toLowerCase()));
  if (!contains.length) return null;
  contains.sort((a, b) => b.sheetPrefix.length - a.sheetPrefix.length);
  return contains[0];
}

export default function CombinedEmailExport({ theme }) {
  const d = theme === "dark";
  const t = {
    card: d ? "#1A1A1D" : "#FFFFFF", sub: d ? "#202024" : "#F5F5F7",
    line: d ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.09)", hi: d ? "#F2F2F3" : "#1A1A1D",
    mid: d ? "#8A8A96" : "#5A5A68", lo: d ? "#5A5A68" : "#8A8A96",
    inputBd: d ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.12)",
    teal: d ? "#32BCAD" : "#1A9E90", tealBg: d ? "rgba(50,188,173,0.10)" : "rgba(26,158,144,0.07)",
    red: d ? "#F87171" : "#DC2626", redBg: d ? "rgba(248,113,113,0.12)" : "rgba(220,38,38,0.08)",
    amber: d ? "#FBBF24" : "#D97706", amberBg: d ? "rgba(251,191,36,0.12)" : "rgba(217,119,6,0.08)",
    shadowSm: d ? "0 1px 4px rgba(0,0,0,0.4)" : "0 1px 3px rgba(0,0,0,0.07)",
  };

  const [open, setOpen] = useState(true);
  const [checkedRoles, setCheckedRoles] = useState({ admin_mc: true, admin_area: true });
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [toast, setToast] = useState(null);
  // UPDATE (permintaan user - "buat progress penguploadannya ... dan
  // summary penambahan dan yang gagal berapa"): dulu cuma 1 spinner polos
  // "Mengupload..." tanpa progress, hasil cuma muncul sekilas di Toast lalu
  // hilang (6 detik) - skrg progress per-sheet (nama sheet yg lagi
  // diproses + bar X/Y) tampil LIVE saat upload jalan, dan setelah selesai
  // hasilnya jadi PANEL RINGKASAN yg tetap nempel di layar (bukan cuma
  // toast sekilas) - total email ditambahkan, total gagal/tidak ditemukan,
  // total dilewati, dirinci per sheet dgn warna (hijau=berhasil,
  // kuning=dilewati, merah=gagal/tidak ditemukan).
  const [uploadProgress, setUploadProgress] = useState(null); // { done, total, label }
  const [uploadResult, setUploadResult] = useState(null); // { grandAdded, grandSkipped, grandNotFound, sheetsSkipped, sheets: [...] }
  const [showSummary, setShowSummary] = useState(false); // modal "Lihat Summary User Management"
  // UPDATE (permintaan user - "pastikan bisa pilih sheet untuk source data
  // yang diupload, karena bisa jadi yang kita upload mengandung sheet
  // untuk level lain atau data lain"): file yg baru dipilih TIDAK langsung
  // diproses - parse dulu semua sheet-nya, tebak role per sheet (boleh
  // "Lewati"), tampilkan preview (jumlah baris, status validasi kolom),
  // baru benar2 upload ke DB setelah user konfirmasi lewat tombol "Proses
  // Upload Sheet Terpilih" di bawah.
  const [pendingUpload, setPendingUpload] = useState(null); // { fileName, sheets: [{ name, rowsRaw, roleKey, rowCount }] }
  const fileRef = useRef(null);

  const toggleRole = (k) => setCheckedRoles((prev) => ({ ...prev, [k]: !prev[k] }));

  // ── Ambil data MENTAH (mapping + emails + referensi Database DSE) utk 1
  // role, dibangun persis sama logic displayRows/emailsByMc(Branch) di
  // AdminMcMapping.jsx/AdminAreaMapping.jsx - tapi langsung fetch fresh di
  // sini (komponen ini tidak share state dgn 2 komponen itu).
  // Role FLAT (Partner/Circle/Region) - tidak ada cross-ref ke Database DSE
  // ataupun pemecahan per-Region (role2 ini levelnya sendiri setara/di atas
  // Region), jadi jauh lebih simpel: langsung baca mapping+emails table-nya.
  const loadFlatRoleData = async (role) => {
    const [mappingRows, emailRows] = await Promise.all([
      fetchAllPaged(() => supabase.from(role.mappingTable).select("*")),
      fetchAllPaged(() => supabase.from(role.emailsTable).select("*")),
    ]);
    const mappingById = new Map((mappingRows || []).map((m) => [m.id, m]));
    const emailsByCode = new Map();
    (emailRows || []).forEach((e) => {
      const mapping = mappingById.get(e.mapping_id);
      const code = mapping?.[role.codeField];
      if (!code) return;
      const key = code.toLowerCase();
      if (!emailsByCode.has(key)) emailsByCode.set(key, []);
      emailsByCode.get(key).push(e);
    });
    const displayRows = (mappingRows || [])
      .filter((r) => r[role.codeField])
      .map((r) => ({ code: r[role.codeField], extra: role.extraField ? (r[role.extraField] || "") : undefined, full_name: r.full_name || "" }))
      .sort((a, b) => a.code.localeCompare(b.code));
    return { shape: "flat", emailsByCode, displayRows };
  };

  const loadRoleData = async (roleKey) => {
    const isMc = roleKey === "admin_mc";
    const codeField = isMc ? "mc" : "branch";
    const mappingTable = isMc ? "mf_dse_admin_mc_mapping" : "mf_dse_admin_area_mapping";
    const emailsTable = isMc ? "mf_dse_admin_mc_emails" : "mf_dse_admin_area_emails";

    const dseQueryFn = isMc
      ? () => supabase.from("mf_dse_database").select("region, branch, mc, circle").eq("is_revoked", false).not("mc", "is", null)
      : () => supabase.from("mf_dse_database").select("region, branch, circle").eq("is_revoked", false).not("branch", "is", null);
    const [dseRaw, mappingRows, emailRows] = await Promise.all([
      fetchAllPaged(dseQueryFn),
      fetchAllPaged(() => supabase.from(mappingTable).select("*")),
      fetchAllPaged(() => supabase.from(emailsTable).select("*")),
    ]);

    // dseRefMap: Map<code_lowercase, { code, region, circle, branch? }>
    const dseRefMap = new Map();
    (dseRaw || []).forEach((r) => {
      const code = isMc ? r.mc : r.branch;
      if (!code) return;
      const key = code.toLowerCase();
      if (!dseRefMap.has(key)) dseRefMap.set(key, { code, region: r.region, circle: r.circle, branch: isMc ? r.branch : undefined });
    });

    // emailsByCode: Map<code_lowercase, [{ email, label, active }]>
    const mappingById = new Map((mappingRows || []).map((m) => [m.id, m]));
    const emailsByCode = new Map();
    (emailRows || []).forEach((e) => {
      const mapping = mappingById.get(e.mapping_id);
      if (!mapping) return;
      const code = isMc ? mapping.mc : mapping.branch;
      if (!code) return;
      const key = code.toLowerCase();
      if (!emailsByCode.has(key)) emailsByCode.set(key, []);
      emailsByCode.get(key).push(e);
    });

    // displayRows: gabungan baris mapping tersimpan + code dari Database DSE
    // yg belum punya mapping - region/circle/branch SELALU di-override dari
    // dseRefMap kalau tersedia (sama aturan AdminMcMapping/AdminAreaMapping).
    const byCode = new Map();
    (mappingRows || []).forEach((r) => {
      const code = isMc ? r.mc : r.branch;
      if (code) byCode.set(code.toLowerCase(), { code, region: r.region, circle: r.circle, branch: isMc ? r.branch : code, full_name: r.full_name || "" });
    });
    dseRefMap.forEach((ref, key) => {
      if (byCode.has(key)) return;
      byCode.set(key, { code: ref.code, region: ref.region, circle: ref.circle, branch: isMc ? ref.branch : ref.code, full_name: "" });
    });
    const displayRows = Array.from(byCode.values()).map((r) => {
      const ref = dseRefMap.get(r.code.toLowerCase());
      return ref ? { ...r, region: ref.region, circle: ref.circle, branch: isMc ? ref.branch : r.branch } : r;
    }).sort((a, b) => a.code.localeCompare(b.code));

    return { isMc, codeField, mappingTable, emailsTable, dseRefMap, emailsByCode, displayRows };
  };

  // ── Bangun 1 worksheet (gaya SAMA PERSIS dgn handleDownloadEmails
  // per-role) utk baris displayRows yg region-nya cocok. ──────────────────
  const buildSheet = (ExcelJS, wb, sheetName, isMc, rowsForRegion, emailsByCode) => {
    const head = isMc
      ? ["Circle", "Region", "Area", "District", "#", "Nama Admin", "Email Admin"]
      : ["Circle", "Region", "Branch", "#", "Nama Admin", "Email Admin"];
    const mergeCols = isMc ? [1, 2, 3, 4] : [1, 2, 3];
    const lastCol = isMc ? 7 : 6;
    const goldFromCol = isMc ? 6 : 5;
    const MAX_SLOTS = 4;

    const blocks = [];
    rowsForRegion.forEach((r) => {
      const emails = (emailsByCode.get(r.code.toLowerCase()) || []).filter((e) => e.active !== false);
      const filledSlots = emails.slice(0, MAX_SLOTS).map((e) => ({ e, filled: true }));
      const emptySlots = Array.from({ length: Math.max(MAX_SLOTS - filledSlots.length, 0) }, () => ({ e: null, filled: false }));
      const slots = [...filledSlots, ...emptySlots];
      blocks.push({
        rowCount: slots.length,
        rows: slots.map((slot, i) => {
          const { e, filled } = slot;
          const base = isMc ? [r.circle || "", r.region || "", r.branch || "", r.code || ""] : [r.circle || "", r.region || "", r.code || ""];
          return [...base, i + 1, filled ? (e.label || r.full_name || `Admin ${i + 1}`) : "Kosong", filled ? (e.email || "") : "—"];
        }),
      });
    });
    const totalRows = blocks.reduce((n, b) => n + b.rowCount, 0);

    // Nama sheet Excel maks 31 karakter & tidak boleh ada :\/?*[]
    const safeName = sheetName.replace(/[:\\/?*[\]]/g, "-").slice(0, 31);
    const ws = wb.addWorksheet(safeName);
    ws.columns = isMc
      ? [{ width: 14 }, { width: 18 }, { width: 18 }, { width: 22 }, { width: 4 }, { width: 28 }, { width: 30 }]
      : [{ width: 14 }, { width: 18 }, { width: 22 }, { width: 4 }, { width: 28 }, { width: 30 }];
    const thinBorder = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
    const RED = "FFC00000";
    const GOLD = "FFE8A33D";
    const headerRow = ws.addRow(head);
    headerRow.eachCell((cell, colNumber) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.border = { top: { style: "medium" }, left: { style: "medium" }, bottom: { style: "medium" }, right: { style: "medium" } };
      cell.alignment = { vertical: "middle", horizontal: "center" };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: colNumber < goldFromCol ? RED : GOLD } };
    });
    headerRow.height = 22;
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: lastCol } };

    if (totalRows === 0) {
      const emptyRow = ws.addRow(new Array(lastCol).fill(""));
      emptyRow.eachCell((cell) => { cell.border = thinBorder; });
    } else {
      blocks.forEach((block) => {
        const startRow = ws.rowCount + 1;
        block.rows.forEach((r) => {
          const row = ws.addRow(r);
          row.eachCell((cell) => { cell.border = thinBorder; });
        });
        const endRow = ws.rowCount;
        for (let col = mergeCols.length + 1; col <= lastCol; col++) {
          const topCell = ws.getCell(startRow, col);
          topCell.border = { ...topCell.border, top: { style: "medium" } };
          const bottomCell = ws.getCell(endRow, col);
          bottomCell.border = { ...bottomCell.border, bottom: { style: "medium" } };
        }
        const applyMergedBorder = (col) => {
          const cell = ws.getCell(startRow, col);
          cell.alignment = { vertical: "middle", horizontal: "left" };
          cell.border = { top: { style: "medium" }, left: { style: "medium" }, bottom: { style: "medium" }, right: { style: "medium" } };
        };
        if (endRow > startRow) {
          mergeCols.forEach((col) => { ws.mergeCells(startRow, col, endRow, col); applyMergedBorder(col); });
        } else {
          mergeCols.forEach((col) => applyMergedBorder(col));
        }
      });
    }
    return totalRows;
  };

  const buildFlatSheet = (ExcelJS, wb, sheetName, role, rows, emailsByCode) => {
    const head = [role.codeHeader, ...(role.extraHeader ? [role.extraHeader] : []), "#", "Nama Admin", "Email Admin"];
    const mergeCols = role.extraHeader ? [1, 2] : [1];
    const lastCol = head.length;
    const goldFromCol = lastCol - 2; // kolom "#" ke atas pakai gold, sisanya merah
    const MAX_SLOTS = 10; // permintaan user - 1 partner bisa sampai 7 admin, siapkan slot lebih

    const blocks = [];
    rows.forEach((r) => {
      const emails = (emailsByCode.get(r.code.toLowerCase()) || []).filter((e) => e.active !== false);
      const filledSlots = emails.slice(0, MAX_SLOTS).map((e) => ({ e, filled: true }));
      const emptySlots = Array.from({ length: Math.max(MAX_SLOTS - filledSlots.length, 0) }, () => ({ e: null, filled: false }));
      const slots = [...filledSlots, ...emptySlots];
      blocks.push({
        rowCount: slots.length,
        rows: slots.map((slot, i) => {
          const { e, filled } = slot;
          const base = role.extraHeader ? [r.code || "", r.extra || ""] : [r.code || ""];
          return [...base, i + 1, filled ? (e.label || r.full_name || `Admin ${i + 1}`) : "Kosong", filled ? (e.email || "") : "—"];
        }),
      });
    });
    const totalRows = blocks.reduce((n, b) => n + b.rowCount, 0);

    const safeName = sheetName.replace(/[:\\/?*[\]]/g, "-").slice(0, 31);
    const ws = wb.addWorksheet(safeName);
    ws.columns = role.extraHeader
      ? [{ width: 26 }, { width: 18 }, { width: 4 }, { width: 28 }, { width: 30 }]
      : [{ width: 30 }, { width: 4 }, { width: 28 }, { width: 30 }];
    const thinBorder = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
    const RED = "FFC00000";
    const GOLD = "FFE8A33D";
    const headerRow = ws.addRow(head);
    headerRow.eachCell((cell, colNumber) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.border = { top: { style: "medium" }, left: { style: "medium" }, bottom: { style: "medium" }, right: { style: "medium" } };
      cell.alignment = { vertical: "middle", horizontal: "center" };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: colNumber < goldFromCol ? RED : GOLD } };
    });
    headerRow.height = 22;
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: lastCol } };

    if (totalRows === 0) {
      const emptyRow = ws.addRow(new Array(lastCol).fill(""));
      emptyRow.eachCell((cell) => { cell.border = thinBorder; });
    } else {
      blocks.forEach((block) => {
        const startRow = ws.rowCount + 1;
        block.rows.forEach((r) => {
          const row = ws.addRow(r);
          row.eachCell((cell) => { cell.border = thinBorder; });
        });
        const endRow = ws.rowCount;
        for (let col = mergeCols.length + 1; col <= lastCol; col++) {
          const topCell = ws.getCell(startRow, col);
          topCell.border = { ...topCell.border, top: { style: "medium" } };
          const bottomCell = ws.getCell(endRow, col);
          bottomCell.border = { ...bottomCell.border, bottom: { style: "medium" } };
        }
        const applyMergedBorder = (col) => {
          const cell = ws.getCell(startRow, col);
          cell.alignment = { vertical: "middle", horizontal: "left" };
          cell.border = { top: { style: "medium" }, left: { style: "medium" }, bottom: { style: "medium" }, right: { style: "medium" } };
        };
        if (endRow > startRow) {
          mergeCols.forEach((col) => { ws.mergeCells(startRow, col, endRow, col); applyMergedBorder(col); });
        } else {
          mergeCols.forEach((col) => applyMergedBorder(col));
        }
      });
    }
    return totalRows;
  };

  const handleExport = async () => {
    const selected = EXPORT_ROLES.filter((r) => checkedRoles[r.k]);
    if (selected.length === 0) { setToast({ msg: "Pilih minimal 1 role dulu.", type: "error" }); return; }
    setExporting(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      let sheetCount = 0, rowTotal = 0;
      for (const role of selected) {
        if (role.shape === "flat") {
          // Role Level (Partner/Circle/Region) - 1 sheet saja, tanpa
          // pemecahan per Region (lihat komentar EXPORT_ROLES di atas).
          const { emailsByCode, displayRows } = await loadFlatRoleData(role);
          const n = buildFlatSheet(ExcelJS, wb, role.sheetPrefix, role, displayRows, emailsByCode);
          sheetCount++; rowTotal += n;
          continue;
        }
        const { isMc, dseRefMap, emailsByCode, displayRows } = await loadRoleData(role.k);
        // Region diambil LIVE dari data (bukan hardcode) - urut alfabet
        // supaya konsisten & otomatis nambah kalau ada Region baru.
        const regions = Array.from(new Set(displayRows.map((r) => r.region).filter(Boolean))).sort();
        const noRegionRows = displayRows.filter((r) => !r.region);
        for (const region of regions) {
          const rowsForRegion = displayRows.filter((r) => r.region === region);
          const n = buildSheet(ExcelJS, wb, `${role.sheetPrefix} - ${region}`, isMc, rowsForRegion, emailsByCode);
          sheetCount++; rowTotal += n;
        }
        if (noRegionRows.length) {
          const n = buildSheet(ExcelJS, wb, `${role.sheetPrefix} - Lainnya`, isMc, noRegionRows, emailsByCode);
          sheetCount++; rowTotal += n;
        }
      }
      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `User_Management_Export_${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      setToast({ msg: `Export selesai — ${sheetCount} sheet, ${rowTotal} baris total.`, type: "ok" });
    } catch (e) {
      setToast({ msg: e.message || "Gagal export.", type: "error" });
    } finally {
      setExporting(false);
    }
  };

  // ── Upload balik (multi-sheet, per Region, per role) ────────────────────
  // Sheet dikenali dari PREFIX nama sheetnya ("Admin MC ..." / "Admin Area
  // ..." - case-insensitive, jadi tetap kebaca walau sheet sempat di-rename
  // sedikit atau breakdown per Region-nya diubah manual). Sheet lain/tidak
  // dikenal dilewati & dilaporkan, tidak bikin proses gagal total.
  // Upload balik utk role FLAT (Partner/Circle/Region) - SENGAJA cuma
  // menambah/mengganti email utk kode (MDI/Circle/Region) yang SUDAH ADA
  // di mapping table-nya (sama aturan konservatif spt MC/Area: typo/tidak
  // ditemukan -> baris gagal, TIDAK bikin Partner/Circle/Region baru lewat
  // upload massal ini - itu tetap harus lewat "Tambah" manual di
  // AdminLevelMapping.jsx).
  const processFlatSheet = async (role, sheetRowsRaw) => {
    const { emailsByCode: _unused, displayRows } = await loadFlatRoleData(role);
    const mappingByKey = new Map();
    const mappingRows = await fetchAllPaged(() => supabase.from(role.mappingTable).select("*"));
    (mappingRows || []).forEach((m) => { if (m[role.codeField]) mappingByKey.set(String(m[role.codeField]).toLowerCase(), m); });

    // FIX (permintaan user - "bukannya semua partner harusnya ada ya"):
    // dulu kode yang belum PERNAH disentuh di halaman Admin Level Mapping
    // (makanya belum ada baris di mf_dse_admin_{partner,circle,region}_
    // mapping) langsung dianggap "Tidak Ditemukan" & emailnya tidak
    // tersimpan, padahal kodenya SAH ada di mf_dse_database (roster utama).
    // Sekarang ambil referensi semua kode valid dari mf_dse_database dulu -
    // kalau kode di file upload cocok dengan referensi ini tapi belum ada
    // row mapping-nya, buat otomatis (upsert) baru lanjut simpan emailnya,
    // supaya tidak perlu buka Admin Level Mapping manual satu-satu dulu.
    const refRows = await fetchAllPaged(() => supabase.from("mf_dse_database").select(role.codeField).not(role.codeField, "is", null));
    const refSet = new Set((refRows || []).map((r) => String(r[role.codeField] || "").trim().toLowerCase()).filter(Boolean));

    const { idxCode, idxLabel, idxEmail, error } = detectFlatColumns(role, sheetRowsRaw[0]);
    if (error) return { ok: false, error };

    let addedCount = 0, skippedCount = 0, notFoundCount = 0, touched = 0, autoCreatedCount = 0, removedCount = 0;
    const notFoundSample = [];
    let lastCode = "";
    // SYNC-DELETE (permintaan user - "jika emailnya sudah tidak ada di
    // uploadan excel terbaru maka dia akan dibersihkan dari role tersebut"):
    // dulu upload ini MURNI nambah/update (upsert), tidak pernah menghapus -
    // jadi email lama yg sudah dihapus dari file Excel tapi masih ada di DB
    // (karena pernah diupload/ditambah manual sebelumnya) tetap nyangkut
    // selamanya. Sekarang utk tiap kode (Partner/Circle/Region) yang MUNCUL
    // di file ini, kita catat SEMUA email yg beneran tercantum di file utk
    // kode itu (touchedMappingIds + seenByMapping) - di akhir, email AKTIF
    // di DB utk kode itu yg TIDAK ada di catatan tsb akan dihapus. Kode yang
    // SAMA SEKALI tidak disebut di file (tidak ter-upload sheet-nya) TETAP
    // tidak disentuh sama sekali - supaya upload partial/sebagian kode tidak
    // sengaja menghapus data kode lain yang memang tidak dimaksud diubah.
    const touchedMappingIds = new Set();
    const seenByMapping = new Map(); // mapping.id -> Set(email lowercase)
    for (let i = 1; i < sheetRowsRaw.length; i++) {
      const line = sheetRowsRaw[i];
      const codeCell = String(line[idxCode] || "").trim();
      if (codeCell) lastCode = codeCell;
      const codeRaw = codeCell || lastCode;
      if (!codeRaw) continue;
      let mapping = mappingByKey.get(codeRaw.toLowerCase());
      if (!mapping && refSet.has(codeRaw.toLowerCase())) {
        const { data: created, error: createErr } = await supabase.from(role.mappingTable)
          .upsert({ [role.codeField]: codeRaw, active: true }, { onConflict: role.codeField })
          .select()
          .single();
        if (!createErr && created) {
          mapping = created;
          mappingByKey.set(codeRaw.toLowerCase(), created);
          autoCreatedCount++;
        }
      }
      if (!mapping) { notFoundCount++; if (notFoundSample.length < 5) notFoundSample.push(codeRaw); continue; }
      touchedMappingIds.add(mapping.id);
      const labelRaw = idxLabel >= 0 ? String(line[idxLabel] || "").trim() : "";
      const emailCell = String(line[idxEmail] || "").trim();
      if (!emailCell) continue;
      const pieces = splitEmailCell(emailCell);
      if (!pieces.length) { skippedCount++; continue; }
      touched++;
      if (!seenByMapping.has(mapping.id)) seenByMapping.set(mapping.id, new Set());
      const seenSet = seenByMapping.get(mapping.id);
      for (const piece of pieces) {
        seenSet.add(piece.email);
        const label = pieces.length > 1 && piece.label ? piece.label.toUpperCase() : (labelRaw || piece.label || null);
        const { error } = await supabase.from(role.emailsTable)
          .upsert({ mapping_id: mapping.id, email: piece.email, label, active: true }, { onConflict: "mapping_id,email" })
          .select();
        if (error && String(error.code) !== "23505") { skippedCount++; continue; }
        addedCount++;
      }
    }
    for (const mappingId of touchedMappingIds) {
      const seenSet = seenByMapping.get(mappingId) || new Set();
      const { data: currentRows } = await supabase.from(role.emailsTable)
        .select("id, email").eq("mapping_id", mappingId).eq("active", true);
      const staleIds = (currentRows || [])
        .filter((r) => !seenSet.has(String(r.email || "").toLowerCase()))
        .map((r) => r.id);
      if (staleIds.length) {
        const { error: delErr } = await supabase.from(role.emailsTable).delete().in("id", staleIds);
        if (!delErr) removedCount += staleIds.length;
      }
    }
    return { ok: true, addedCount, skippedCount, notFoundCount, touched, notFoundSample, autoCreatedCount, removedCount };
  };

  const processSheet = async (roleKey, sheetRowsRaw) => {
    const isMc = roleKey === "admin_mc";
    const mappingTable = isMc ? "mf_dse_admin_mc_mapping" : "mf_dse_admin_area_mapping";
    const emailsTable = isMc ? "mf_dse_admin_mc_emails" : "mf_dse_admin_area_emails";
    const { dseRefMap, displayRows } = await loadRoleData(roleKey);

    const knownByKey = new Map();
    displayRows.forEach((r) => knownByKey.set(r.code.toLowerCase(), r.code));

    const header = sheetRowsRaw[0].map((h) => String(h || "").trim().toLowerCase());
    // FIX (audit - file export District/Area di-rename labelnya dari
    // "MC"/"Branch" jadi "District"/"Area" di Update 3, tapi regex upload
    // lama BELUM diupdate, jadi upload balik file hasil export sendiri
    // gagal "kolom wajib tidak ditemukan" - diperbaiki sekalian di sini,
    // regex-nya terima SEMUA label yg mungkin muncul di export.
    const idxCode = isMc
      ? header.findIndex((h) => /micro ?cluster|^mc$|district/.test(h))
      : header.findIndex((h) => /^branch$|area/.test(h));
    const idxLabel = header.findIndex((h) => /nama admin|label/.test(h));
    const idxEmail = header.findIndex((h) => /email/.test(h));
    if (idxCode === -1 || idxEmail === -1) {
      return { ok: false, error: `Kolom wajib (${isMc ? "District/MC" : "Branch/Area"} & Email) tidak ditemukan.` };
    }

    let addedCount = 0, skippedCount = 0, notFoundCount = 0, touched = 0, removedCount = 0;
    const notFoundSample = [];
    // BUG FIX (audit user - "di filenya ada email ... mengapa belum ada ya
    // untuk ini", padahal baris itu ADA di file): kolom District/MC (atau
    // Branch/Area) di file export ini di-MERGE vertikal 4 baris per MC/Area
    // (lihat handleExport/buildSheet - persis rowSpan di tabel layar) -
    // SheetJS cuma nyimpen value itu di baris PERTAMA tiap blok, baris ke-
    // 2/3/4 beneran KOSONG di data mentahnya walau SECARA VISUAL kelihatan
    // "nyambung" ke atas. Tanpa forward-fill ini, codeRaw baris 2/3/4 selalu
    // "" -> kena `if (!codeRaw) continue` di awal -> baris itu HILANG TOTAL
    // tanpa pernah dihitung sbg skipped/notFound (makanya 1 slot admin bisa
    // "ngilang" diam2 dari upload walau MC/Area-nya valid & emailnya benar).
    // lastCode dibawa dari baris terakhir yang terisi, direset otomatis tiap
    // kali ketemu baris dengan kolom District/MC/Branch/Area terisi lagi.
    let lastCode = "";
    // SYNC-DELETE (permintaan user - "jika emailnya sudah tidak ada di
    // uploadan excel terbaru maka dia akan dibersihkan dari role tersebut"):
    // sama persis pola & alasannya spt di processFlatSheet - lihat komentar
    // panjang di sana. Cuma utk MC/Area yg sedang disebut di file ini.
    const touchedMappingIds = new Set();
    const seenByMapping = new Map(); // mapping.id -> Set(email lowercase)
    for (let i = 1; i < sheetRowsRaw.length; i++) {
      const line = sheetRowsRaw[i];
      const codeCell = String(line[idxCode] || "").trim();
      if (codeCell) lastCode = codeCell;
      const codeRaw = codeCell || lastCode;
      if (!codeRaw) continue;
      const codeKey = codeRaw.toLowerCase();
      const code = knownByKey.get(codeKey);
      if (!code) { notFoundCount++; if (notFoundSample.length < 5) notFoundSample.push(codeRaw); continue; }
      const labelRaw = idxLabel >= 0 ? String(line[idxLabel] || "").trim() : "";
      const emailCell = String(line[idxEmail] || "").trim();
      if (!emailCell) continue;
      const pieces = splitEmailCell(emailCell);
      if (!pieces.length) { skippedCount++; continue; }

      // ensureMappingRow - sama logic AdminMcMapping/AdminAreaMapping:
      // upsert mapping row (circle/region dari dseRefMap) baru ambil id-nya.
      const ref = dseRefMap.get(codeKey);
      const payload = isMc
        ? { mc: code, active: true, circle: ref?.circle || null, region: ref?.region || null, branch: ref?.branch || null }
        : { branch: code, active: true, circle: ref?.circle || null, region: ref?.region || null };
      const { data: mapping, error: mapErr } = await supabase.from(mappingTable)
        .upsert(payload, { onConflict: isMc ? "mc" : "branch" }).select().single();
      if (mapErr) { skippedCount += pieces.length; continue; }
      touched++;
      touchedMappingIds.add(mapping.id);
      if (!seenByMapping.has(mapping.id)) seenByMapping.set(mapping.id, new Set());
      const seenSet = seenByMapping.get(mapping.id);
      for (const piece of pieces) {
        seenSet.add(piece.email);
        const label = pieces.length > 1 && piece.label ? piece.label.toUpperCase() : (labelRaw || piece.label || null);
        const { error } = await supabase.from(emailsTable)
          .upsert({ mapping_id: mapping.id, email: piece.email, label, active: true }, { onConflict: "mapping_id,email" })
          .select();
        if (error && String(error.code) !== "23505") { skippedCount++; continue; }
        addedCount++;
      }
    }
    for (const mappingId of touchedMappingIds) {
      const seenSet = seenByMapping.get(mappingId) || new Set();
      const { data: currentRows } = await supabase.from(emailsTable)
        .select("id, email").eq("mapping_id", mappingId).eq("active", true);
      const staleIds = (currentRows || [])
        .filter((r) => !seenSet.has(String(r.email || "").toLowerCase()))
        .map((r) => r.id);
      if (staleIds.length) {
        const { error: delErr } = await supabase.from(emailsTable).delete().in("id", staleIds);
        if (!delErr) removedCount += staleIds.length;
      }
    }
    return { ok: true, addedCount, skippedCount, notFoundCount, touched, notFoundSample, removedCount };
  };

  // TAHAP 1: file baru dipilih - cuma PARSE & TEBAK role per sheet,
  // BELUM menyentuh database sama sekali. Validasi kolom (detectFlatColumns
  // utk shape "flat"; utk shape mc/area pakai regex yg sama dgn
  // processSheet) dijalankan di sini juga supaya kelihatan di preview
  // SEBELUM user klik proses - bukan baru ketahuan gagal sesudah upload.
  const handleFileSelected = async (file) => {
    if (!file) return;
    setUploadResult(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      if (!wb.SheetNames.length) throw new Error("File kosong.");

      const sheets = wb.SheetNames.map((name) => {
        const ws = wb.Sheets[name];
        const rowsRaw = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
        const suggested = suggestRoleForSheetName(name);
        const rowCount = Math.max(rowsRaw.length - 1, 0);
        let headerCheck = null;
        if (suggested && rowsRaw.length) {
          headerCheck = suggested.shape === "flat"
            ? detectFlatColumns(suggested, rowsRaw[0])
            : (() => {
                const header = rowsRaw[0].map((h) => String(h || "").trim().toLowerCase());
                const isMc = suggested.k === "admin_mc";
                const idxCode = isMc ? header.findIndex((h) => /micro ?cluster|^mc$|district/.test(h)) : header.findIndex((h) => /^branch$|area/.test(h));
                const idxEmail = header.findIndex((h) => /email/.test(h));
                return (idxCode === -1 || idxEmail === -1) ? { error: `Kolom wajib (${isMc ? "District/MC" : "Branch/Area"} & Email) tidak ditemukan.` } : { error: null };
              })();
        }
        return {
          name, rowsRaw, rowCount,
          roleKey: !rowCount ? "" : (suggested && (!headerCheck || !headerCheck.error) ? suggested.k : ""),
          headerWarning: suggested && headerCheck?.error ? headerCheck.error : null,
        };
      });
      setPendingUpload({ fileName: file.name, sheets });
    } catch (e) {
      setToast({ msg: e.message || "Gagal membaca file.", type: "error" });
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  // TAHAP 2: user sudah konfirmasi sheet mana diproses ke role apa (lewat
  // dropdown di panel preview) - baru di sini DB benar2 disentuh, PERSIS
  // sheet & role yang dipilih user (bukan tebakan otomatis lagi).
  const handleProcessSelectedSheets = async () => {
    if (!pendingUpload) return;
    const toProcess = pendingUpload.sheets.filter((s) => s.roleKey);
    if (!toProcess.length) { setToast({ msg: "Pilih minimal 1 sheet & role sebelum memproses.", type: "error" }); return; }
    setImporting(true);
    setUploadResult(null);
    try {
      const totalSheets = pendingUpload.sheets.length;
      setUploadProgress({ done: 0, total: totalSheets, label: "Memulai…" });

      const sheets = [];
      let grandAdded = 0, grandSkipped = 0, grandNotFound = 0, sheetsSkipped = 0, grandRemoved = 0;
      let doneCount = 0;
      for (const sh of pendingUpload.sheets) {
        if (!sh.roleKey) {
          sheetsSkipped++;
          sheets.push({ name: sh.name, status: "unrecognized" });
          doneCount++;
          continue;
        }
        const role = EXPORT_ROLES.find((r) => r.k === sh.roleKey);
        setUploadProgress({ done: doneCount, total: totalSheets, label: `Memproses "${sh.name}"…` });
        if (!sh.rowsRaw.length) {
          sheets.push({ name: sh.name, status: "empty", role: role.label });
          doneCount++;
          continue;
        }
        const res = role.shape === "flat" ? await processFlatSheet(role, sh.rowsRaw) : await processSheet(role.k, sh.rowsRaw);
        doneCount++;
        if (!res.ok) {
          sheets.push({ name: sh.name, status: "failed", role: role.label, error: res.error });
          continue;
        }
        grandAdded += res.addedCount; grandSkipped += res.skippedCount; grandNotFound += res.notFoundCount; grandRemoved += (res.removedCount || 0);
        sheets.push({
          name: sh.name, status: "done", role: role.label,
          added: res.addedCount, touched: res.touched, skipped: res.skippedCount,
          notFound: res.notFoundCount, notFoundSample: res.notFoundSample, removed: res.removedCount || 0,
        });
      }
      setUploadProgress({ done: totalSheets, total: totalSheets, label: "Selesai." });
      setUploadResult({ grandAdded, grandSkipped, grandNotFound, sheetsSkipped, grandRemoved, sheets });
      setToast({
        msg: `Upload selesai — ${grandAdded} email ditambahkan${grandRemoved ? `, ${grandRemoved} email dibersihkan (tidak ada lagi di file)` : ""}${grandNotFound ? `, ${grandNotFound} baris gagal (MC/Area tidak ditemukan)` : ""}${grandSkipped ? `, ${grandSkipped} baris dilewati` : ""}. Lihat rincian di bawah.`,
        type: grandNotFound ? "warn" : "ok",
      });
      setPendingUpload(null);
    } catch (e) {
      setToast({ msg: e.message || "Gagal mengupload file.", type: "error" });
    } finally {
      setImporting(false);
      setUploadProgress(null);
    }
  };

  return (
    <div style={{ fontFamily: FONT, color: t.hi, borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, marginBottom: 20, overflow: "hidden" }}>
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      <button onClick={() => setOpen((v) => !v)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: 16, background: "none", border: "none", cursor: "pointer", textAlign: "left", fontFamily: "inherit" }}>
        <FileSpreadsheet size={19} color={t.teal} style={{ flexShrink: 0 }} />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 15.5, fontWeight: 800, color: t.hi }}>Export &amp; Upload Gabungan</div>
          <div style={{ fontSize: 12, color: t.mid, marginTop: 1 }}>Gabungkan Admin MC, Admin Area, Partner Level, Circle &amp; Region Level dalam 1 file Excel (MC/Area dipecah per Region per sheet, 3 role Level jadi 1 sheet masing-masing).</div>
        </div>
        {open ? <ChevronUp size={16} color={t.lo} /> : <ChevronDown size={16} color={t.lo} />}
      </button>
      {open && (
        <div style={{ padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 14 }}>
            {EXPORT_ROLES.map((r) => (
              <label key={r.k} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13, fontWeight: 600, color: t.hi, cursor: "pointer" }}>
                <input type="checkbox" checked={!!checkedRoles[r.k]} onChange={() => toggleRole(r.k)} style={{ width: 16, height: 16, accentColor: t.teal, cursor: "pointer" }} />
                {r.label}
              </label>
            ))}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <button onClick={handleExport} disabled={exporting} style={{ display: "flex", alignItems: "center", gap: 7, height: 38, padding: "0 14px", borderRadius: 9, border: `1px solid ${t.teal}`, background: t.card, color: t.teal, fontSize: 12.5, fontWeight: 700, cursor: exporting ? "default" : "pointer", opacity: exporting ? 0.6 : 1 }}>
              {exporting ? <Loader2 size={14} className="spin" /> : <FileSpreadsheet size={14} />} {exporting ? "Membuat file…" : "Export Excel (per Region)"}
            </button>
            <button onClick={() => fileRef.current?.click()} disabled={importing} style={{ display: "flex", alignItems: "center", gap: 7, height: 38, padding: "0 14px", borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.sub, color: t.hi, fontSize: 12.5, fontWeight: 700, cursor: importing ? "default" : "pointer", opacity: importing ? 0.6 : 1 }}>
              {importing ? <Loader2 size={14} className="spin" /> : <Upload size={14} />} {importing ? "Mengupload…" : "Upload Excel"}
            </button>
            <button onClick={() => setShowSummary(true)} style={{ display: "flex", alignItems: "center", gap: 7, height: 38, padding: "0 14px", borderRadius: 9, border: `1px solid ${t.teal}`, background: t.tealBg, color: t.teal, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
              <BarChart3 size={14} /> Lihat Summary User Management
            </button>
            <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{ display: "none" }} onChange={(e) => handleFileSelected(e.target.files?.[0])} />
          </div>
          <div style={{ fontSize: 11.5, color: t.mid, lineHeight: 1.5 }}>
            Export akan membuat 1 file Excel berisi beberapa sheet — Admin MC/Admin Area dipecah 1 sheet per Region, sementara Partner Level/Circle/Region Level masing-masing jadi 1 sheet. Upload menerima file apa pun (boleh berisi sheet lain/level lain) — sebelum diproses akan muncul panel utk pilih sheet mana diupload ke role mana, baris dengan kode yang tidak ditemukan akan dilewati dan tidak membuat data baru.
          </div>

          {/* BARU (permintaan user - "pastikan bisa pilih sheet untuk
              source data yang diupload ya, karena bisa jadi yang kita
              upload mengandung sheet untuk level lain, atau data lain,
              coba perbaiki pengecekannya agar tetap aman"): panel
              konfirmasi SEBELUM database disentuh - tiap sheet di file yg
              baru dipilih ditampilkan dgn dropdown pilih role tujuannya
              (default = tebakan otomatis dari nama sheet, bisa diganti
              manual atau "Lewati sheet ini"), plus validasi kolom wajib
              (muncul peringatan merah kalau role yg dipilih ternyata
              kolomnya tidak ketemu di sheet itu - ketahuan SEBELUM upload,
              bukan sesudah). Tidak ada baris yg diproses ke DB sampai user
              klik "Proses Upload Sheet Terpilih" di bawah. */}
          {pendingUpload && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 14, borderRadius: 12, background: t.sub, border: `1px solid ${t.teal}` }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: t.hi, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Pilih sheet &amp; role — {pendingUpload.fileName}</div>
                <button onClick={() => setPendingUpload(null)} style={{ display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", cursor: "pointer", color: t.mid, fontSize: 11.5, fontWeight: 700 }}>
                  <X size={13} /> Batal
                </button>
              </div>
              <div style={{ fontSize: 11, color: t.mid, lineHeight: 1.5 }}>
                File ini berisi {pendingUpload.sheets.length} sheet. Tentukan sheet mana yang mau diupload dan jadi role apa — sheet yang tidak relevan (level lain/data lain) biarkan di &quot;Lewati sheet ini&quot; supaya tidak ikut diproses.
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {pendingUpload.sheets.map((sh, i) => {
                  const chosenRole = EXPORT_ROLES.find((r) => r.k === sh.roleKey);
                  const warn = sh.roleKey && sh.headerWarning;
                  return (
                    <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", borderRadius: 9, background: t.card, border: `1px solid ${warn ? t.red : t.inputBd}`, flexWrap: "wrap" }}>
                      <div style={{ flex: "1 1 160px", minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: t.hi, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sh.name}</div>
                        <div style={{ fontSize: 10.5, color: t.mid, marginTop: 1 }}>{sh.rowCount} baris data{warn ? ` · ${sh.headerWarning}` : ""}</div>
                      </div>
                      <select
                        value={sh.roleKey}
                        onChange={(e) => {
                          const roleKey = e.target.value;
                          setPendingUpload((prev) => {
                            if (!prev) return prev;
                            const nextSheets = prev.sheets.map((s, idx) => {
                              if (idx !== i) return s;
                              const role = EXPORT_ROLES.find((r) => r.k === roleKey);
                              const check = role
                                ? (role.shape === "flat" ? detectFlatColumns(role, s.rowsRaw[0] || []) : (() => {
                                    const header = (s.rowsRaw[0] || []).map((h) => String(h || "").trim().toLowerCase());
                                    const isMc = role.k === "admin_mc";
                                    const idxCode = isMc ? header.findIndex((h) => /micro ?cluster|^mc$|district/.test(h)) : header.findIndex((h) => /^branch$|area/.test(h));
                                    const idxEmail = header.findIndex((h) => /email/.test(h));
                                    return (idxCode === -1 || idxEmail === -1) ? { error: `Kolom wajib (${isMc ? "District/MC" : "Branch/Area"} & Email) tidak ditemukan.` } : { error: null };
                                  })())
                                : { error: null };
                              return { ...s, roleKey, headerWarning: check.error };
                            });
                            return { ...prev, sheets: nextSheets };
                          });
                        }}
                        style={{ height: 32, padding: "0 8px", borderRadius: 7, border: `1px solid ${t.inputBd}`, background: t.sub, color: t.hi, fontSize: 11.5, fontWeight: 600, flexShrink: 0 }}
                      >
                        <option value="">— Lewati sheet ini —</option>
                        {EXPORT_ROLES.map((r) => (
                          <option key={r.k} value={r.k}>{r.label}</option>
                        ))}
                      </select>
                      {sh.roleKey && !warn && <Check size={15} color={t.teal} style={{ flexShrink: 0 }} />}
                      {warn && <AlertTriangle size={15} color={t.red} style={{ flexShrink: 0 }} />}
                    </div>
                  );
                })}
              </div>
              <button onClick={handleProcessSelectedSheets} disabled={importing || !pendingUpload.sheets.some((s) => s.roleKey)} style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 7, height: 36, padding: "0 14px", borderRadius: 9, border: "none", background: t.teal, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: importing ? "default" : "pointer", opacity: (importing || !pendingUpload.sheets.some((s) => s.roleKey)) ? 0.5 : 1 }}>
                {importing ? <Loader2 size={14} className="spin" /> : <Upload size={14} />} Proses Upload Sheet Terpilih
              </button>
            </div>
          )}

          {/* UPDATE (permintaan user - "buat progress penguploadannya"):
              progress bar LIVE per-sheet, tampil selama handleUploadFile
              jalan - nama sheet yg lagi diproses + fraksi X/Y sheet, bukan
              cuma spinner polos di tombol. */}
          {uploadProgress && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "12px 14px", borderRadius: 10, background: t.sub, border: `1px solid ${t.inputBd}` }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: t.hi, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{uploadProgress.label}</span>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: t.teal, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{uploadProgress.done}/{uploadProgress.total} sheet</span>
              </div>
              <div style={{ height: 6, borderRadius: 999, background: t.inputBd, overflow: "hidden" }}>
                <div style={{ height: "100%", borderRadius: 999, background: t.teal, width: `${uploadProgress.total ? Math.round((uploadProgress.done / uploadProgress.total) * 100) : 0}%`, transition: "width 0.2s ease" }} />
              </div>
            </div>
          )}

          {/* UPDATE (permintaan user - "dan summary penambahan dan yang
              gagal berapa"): panel ringkasan hasil upload - dulu cuma
              lewat Toast (hilang otomatis 6 detik, teks polos digabung
              jadi 1 paragraf) - sekarang jadi panel yg TETAP nempel di
              layar (sampai upload berikutnya/komponen ditutup), 3 angka
              besar (Ditambahkan/Dilewati/Tidak ditemukan) + rincian per
              sheet berwarna (hijau=berhasil, kuning=dilewati/kosong,
              merah=gagal/tidak dikenali), termasuk contoh nama MC/Branch
              yg gagal supaya gampang dicek & diperbaiki di file. */}
          {uploadResult && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 14, borderRadius: 12, background: t.sub, border: `1px solid ${t.inputBd}` }}>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: t.hi }}>Ringkasan upload</div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <div style={{ flex: "1 1 120px", borderRadius: 10, background: t.tealBg, padding: "10px 12px" }}>
                  <div style={{ fontSize: 20, fontWeight: 800, color: t.teal, fontVariantNumeric: "tabular-nums" }}>{uploadResult.grandAdded}</div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3 }}>Email ditambahkan</div>
                </div>
                <div style={{ flex: "1 1 120px", borderRadius: 10, background: t.amberBg, padding: "10px 12px" }}>
                  <div style={{ fontSize: 20, fontWeight: 800, color: t.amber, fontVariantNumeric: "tabular-nums" }}>{uploadResult.grandSkipped}</div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3 }}>Baris dilewati</div>
                </div>
                <div style={{ flex: "1 1 120px", borderRadius: 10, background: t.redBg, padding: "10px 12px" }}>
                  <div style={{ fontSize: 20, fontWeight: 800, color: t.red, fontVariantNumeric: "tabular-nums" }}>{uploadResult.grandNotFound}</div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3 }}>MC/Area tidak ditemukan</div>
                </div>
                {/* UPDATE (permintaan user - "jika emailnya sudah tidak
                    ada di uploadan excel terbaru maka dia akan dibersihkan
                    dari role tersebut"): kartu baru nunjukin berapa email
                    LAMA yg ikut DIHAPUS krn sudah tidak ada lagi di file
                    yang baru diupload (lihat sync-delete di processSheet/
                    processFlatSheet). */}
                <div style={{ flex: "1 1 120px", borderRadius: 10, background: t.inputBd, padding: "10px 12px" }}>
                  <div style={{ fontSize: 20, fontWeight: 800, color: t.hi, fontVariantNumeric: "tabular-nums" }}>{uploadResult.grandRemoved || 0}</div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3 }}>Email dibersihkan</div>
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {uploadResult.sheets.map((sh, i) => {
                  const color = sh.status === "done" ? (sh.notFound ? t.amber : t.teal) : sh.status === "empty" ? t.mid : t.red;
                  const bg = sh.status === "done" ? (sh.notFound ? t.amberBg : t.tealBg) : sh.status === "empty" ? t.inputBd : t.redBg;
                  let detail;
                  if (sh.status === "done") {
                    const unitLabel = sh.role === "Admin MC" ? "MC" : sh.role === "Admin Area" ? "Area" : sh.role === "Partner Level" ? "Partner" : sh.role === "Circle" ? "Circle" : sh.role === "Region Level" ? "Region" : sh.role;
                    const parts = [`${sh.added} email pada ${sh.touched} ${unitLabel}`];
                    if (sh.removed) parts.push(`${sh.removed} email dibersihkan (tidak ada lagi di file)`);
                    if (sh.skipped) parts.push(`${sh.skipped} dilewati`);
                    if (sh.notFound) parts.push(`${sh.notFound} tidak ditemukan${sh.notFoundSample?.length ? ` (${sh.notFoundSample.join(", ")}${sh.notFound > sh.notFoundSample.length ? ", ..." : ""})` : ""}`);
                    detail = parts.join(" · ");
                  } else if (sh.status === "empty") {
                    detail = "Sheet kosong, dilewati.";
                  } else if (sh.status === "unrecognized") {
                    detail = `Sheet dilewati (tidak dipilih role-nya).`;
                  } else {
                    detail = sh.error;
                  }
                  return (
                    <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "8px 10px", borderRadius: 8, background: t.card }}>
                      <span style={{ flexShrink: 0, marginTop: 2, width: 7, height: 7, borderRadius: 999, background: color }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: t.hi }}>{sh.name}</div>
                        <div style={{ fontSize: 11.5, color: t.mid, marginTop: 1 }}>{detail}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
      {showSummary && <UserManagementSummaryModal theme={theme} onClose={() => setShowSummary(false)} />}
    </div>
  );
}
