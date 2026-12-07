"use client";
// BARU (permintaan user - "saya ingin upload file ini [DSE PROD xlsx, 2
// sheet IM3 & 3ID], dimana nanti akan dijumlahkan dan ditampilkan
// datanya misal ini as of 22... khusus utk tampilan spm_sumatera dulu...
// full month as of 22 juga nanti dibandingkan dengan data penjualan
// dse... yang dibandingkan itu sellin sp, voucher, dan saldo saja...
// fwa tidak perlu dibandingkan... dijumlahkan dari kolom username dan
// dse code, ditotalkan per masing-masing dse"):
//
// File sumber (export nasional, 2 sheet):
//  - IM3_DSE_PROD_<YYYYMM>: kolom kunci as_of_dt, username (= dse_code
//    IM3 di mf_dse_database), region, sellin_sp, sellin_vou, sellin_saldo.
//  - 3ID_DSE_PROD_<YYYYMM>: kolom kunci as_of_dt, dse_code (= dse_code_3id
//    di mf_dse_database), region, osa_sp, osa_vou, osa_saldo.
// (Tidak ada kolom FWA di kedua sheet - sejalan dgn permintaan user utk
// skip FWA dari perbandingan.)
//
// File SELALU data NASIONAL - difilter ke region Sumatera (NORTH/
// CENTRAL/SOUTH SUMATERA) saat parsing, sisanya diabaikan.
//
// 1 DSE py 2 ID (IM3 & 3ID, lihat dse_code/dse_code_3id di mf_dse_
// database - sama persis dgn "ID DSE (IM3)"/"ID DSE (3ID)" di form input
// DSE yg sudah ada) - utk perbandingan apple-to-apple dgn input DSE di
// app (yg SATU angka gabungan per hari, bukan per brand), sellin IM3 +
// osa 3ID DIJUMLAHKAN jadi SATU total per DSE (ditautkan via dse_code_
// 3id -> dse_code) sebelum dibandingkan ke SUM(nilai_sp/nilai_voucher/
// nilai_saldo) dari mf_dse_prod_ar (tanggal 1 s.d. as_of_dt bulan ybs).
//
// Baris yg kode-nya TIDAK ketemu di mf_dse_database (dse_code ATAU dse_
// code_3id) ~17% dari total - disimpan matched=false + raw_code apa
// adanya, ditampilkan terpisah sbg "DSE Tidak Dikenali" (bukan dibuang).
//
// 1 upload = REPLACE PENUH utk period (bulan) yg sama (hapus semua baris
// period itu dulu, baru insert ulang) - BUKAN riwayat/versioning.
//
// Akses: khusus spm_sumatera dulu (gate di page.jsx + RLS tabel mf_dse_
// admin_sellin_upload), sesuai permintaan user.
//
// UPDATE (permintaan user - "seharusnya bukannya gini dulu ya, ada 3
// kolom yang harus dicocokkan jadi muncul dulu datanya, lalu mau diambil
// dari total id mana jadi ada juga pasangkan dengan id dse sebagai
// primary key"): dulu kolom ID & SP/Voucher/Saldo per sheet dicari
// OTOMATIS dari nama kolom (username/dse_code/sellin_sp/osa_sp/dst) lalu
// LANGSUNG disimpan ke database tanpa dicek dulu. Sekarang ada tahap
// MAPPING+PREVIEW di antaranya: upload file cuma mem-parse sheet &
// kolomnya (TIDAK insert apa pun), lalu user pilih manual lewat dropdown
// kolom mana yg jadi ID (primary key dicocokkan ke mf_dse_database) dan
// kolom SP/Voucher/Saldo-nya per sheet (dropdown di-prefill tebakan
// otomatis kalau nama kolomnya cocok, tapi tetap bisa diganti) - baru
// setelah itu tombol "Lanjutkan ke Preview" menjalankan matching (SAMA
// PERSIS logic pencocokan dse_code/dse_code_3id & penjumlahan 2 brand yg
// sudah ada) dan menampilkan hasilnya sbg PREVIEW (belum tersimpan).
// User bisa "Ubah Mapping" (balik ganti kolom), "Batal" (buang preview),
// atau "Simpan ke Database" (baru di titik ini delete+insert ke
// mf_dse_admin_sellin_upload dijalankan). Kolom Region (filter Sumatera)
// & As Of Date TETAP otomatis dibaca dari nama kolom "region"/"as_of_dt"
// seperti sebelumnya (user confirm 2 kolom itu ga perlu manual).
//
// UPDATE 2 (permintaan user - "coba perbaiki cara membaca perbandingan
// data sebelumnya, dan buat dia agar saya bisa upload multiple files
// seperti ini nanti dia akan lanjut pilih kolom untuk masing masing
// file drag and drop, namun bisa juga ada pilihan auto match"): file
// export asli ternyata BUKAN selalu 1 workbook xlsx dgn 2 sheet - bisa
// juga file2 CSV terpisah per brand per bulan, dan NAMA KOLOMnya
// BERUBAH-UBAH antar bulan & antar brand (mis. IM3 Okt pakai
// "username", IM3 Nov pakai "dse_unique_id"; 3ID pakai "osa_sp" dst).
// Jadi sekarang:
//  - Upload BISA banyak file sekaligus (xlsx/xls/csv), ditambahkan ke
//    daftar file yg sedang diproses (bukan replace single-file lama).
//  - File .csv dibaca pakai Papaparse (delimiter auto-detect - export
//    asli pakai titik koma ";").
//  - File .xlsx yg masih format lama (2 sheet IM3_DSE_PROD/3ID_DSE_PROD
//    dlm 1 workbook) TETAP didukung - otomatis dipecah jadi 2 entri file
//    terpisah (1 per sheet), supaya alur mapping-nya seragam dgn file
//    CSV terpisah.
//  - Tiap file: user pilih "Jenis" (IM3/3ID - ditebak dulu dari nama
//    file), lalu mapping kolom ID/SP/Voucher/Saldo KHUSUS utk file itu
//    (drag kolom dari daftar chip ke kotak target, bisa juga lewat
//    dropdown) - tebakan otomatis via tombol "Auto Match" (dan sudah
//    di-prefill otomatis saat upload kalau nama kolomnya cocok).
//  - Periode nama file/sheet dibandingkan ke periode yg dipilih - kalau
//    beda cuma kasih PERINGATAN (bukan blokir), karena batch bisa berisi
//    file campuran; As Of Date tetap diambil dari isi data (as_of_dt).
//  - Matching & agregasi: SEMUA file ber-jenis IM3 dijumlahkan jadi satu
//    agregat IM3, semua file ber-jenis 3ID jadi satu agregat 3ID (persis
//    spt dulu tapi sumbernya sekarang bisa dari banyak file), baru
//    digabung 2 brand jadi 1 total per DSE spt sebelumnya.
import { useCallback, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import Papa from "papaparse";
import {
  AlertTriangle, CheckCircle2, ChevronDown, FileSpreadsheet, FileUp,
  Loader2, RefreshCw, Search, Sparkles, Upload, Wallet, X,
} from "lucide-react";
import supabase from "../../../lib/supabase";
import { FONT, mk, MONTHS_ID } from "./PNL_V2Shared";

const SUMATERA_REGIONS = new Set(["NORTH SUMATERA", "CENTRAL SUMATERA", "SOUTH SUMATERA"]);

const norm = (s) => String(s ?? "").trim().toUpperCase();
const numOrZero = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
// BARU (permintaan user - "partner yang diawali SDP atau kiosk itu
// tidak dihitung, jadi tidak perlu dibilang DSE tidak ditemukan"):
// baris begini BUKAN DSE asli - exclude total dari proses pencocokan
// (bukan cuma disembunyikan dari tampilan "DSE Tidak Dikenali").
const isExcludedPartner = (partnerName) => {
  const p = norm(partnerName);
  return p.startsWith("SDP") || p.includes("KIOSK");
};
const fmtID = (n) => Math.round(numOrZero(n)).toLocaleString("id-ID");

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

// Cari period "YYYY-MM" dari nama file/sheet apa saja (mis.
// "IM3_DSE_PROD_202611" atau "IM3_DSE_PROD_202610 (1).csv" -> "2026-10")
// - cari pola YYYYMM dimana saja di string (bukan cuma di akhir), supaya
// tetap kebaca walau ada suffix " (1)"/".csv"/dll dari browser.
function periodFromName(name) {
  const m = String(name || "").match(/(20\d{2})[_-]?(0[1-9]|1[0-2])(?!\d)/);
  if (!m) return null;
  return `${m[1]}-${m[2]}`;
}

function findSheet(wb, prefix) {
  return wb.SheetNames.find((n) => n.toUpperCase().startsWith(prefix));
}

// Tebak jenis file (im3/3id) dari nama file - dipakai utk prefill
// dropdown "Jenis" saat upload (tetap bisa diganti user).
function guessFileType(name) {
  const n = String(name || "").toUpperCase();
  if (n.includes("3ID")) return "tid";
  if (n.includes("IM3")) return "im3";
  return "";
}

// Label kolom mapping (dipakai di UI dropdown & pesan validasi).
const MAP_LABELS = { id: "Kolom ID (kode DSE)", sp: "Kolom SP", vou: "Kolom Voucher", saldo: "Kolom Saldo" };

// Kandidat nama kolom per jenis file (utk tebakan otomatis / tombol
// "Auto Match") - beda brand & beda bulan pakai nama kolom yg beda2,
// jadi daftar kandidatnya digabung dari semua variasi yg pernah
// ditemukan di file export asli.
const ALIAS_CANDIDATES = {
  im3: { id: ["USERNAME", "DSE_UNIQUE_ID", "DSE_CODE"], sp: ["SELLIN_SP", "OSA_SP"], vou: ["SELLIN_VOU", "OSA_VOU"], saldo: ["SELLIN_SALDO", "OSA_SALDO"] },
  tid: { id: ["DSE_CODE", "DSE_UNIK", "DSE_UNIQUE_ID"], sp: ["OSA_SP", "SELLIN_SP"], vou: ["OSA_VOU", "SELLIN_VOU"], saldo: ["OSA_SALDO", "SELLIN_SALDO"] },
};
function guessMapping(type, headers) {
  const cand = ALIAS_CANDIDATES[type] || ALIAS_CANDIDATES.im3;
  const guess = (candidates) => headers.find((h) => candidates.includes(norm(h))) || "";
  return { id: guess(cand.id), sp: guess(cand.sp), vou: guess(cand.vou), saldo: guess(cand.saldo) };
}

// Kolom "mc" diambil dari nama kolom yg beda tiap jenis file (IM3 pakai
// micro_cluster, 3ID pakai mc_ts) - SAMA PERSIS logic lama, cuma
// dikumpulkan jadi 1 helper supaya dipakai utk banyak file sekaligus.
function mcFieldFor(type) { return type === "tid" ? "mc_ts" : "micro_cluster"; }

// ── Langkah 1: parse SATU file upload (xlsx/xls/csv) jadi 1 ATAU LEBIH
//    "entri file" (xlsx format lama dgn 2 sheet IM3+3ID dipecah jadi 2
//    entri, spy alurnya seragam dgn file2 CSV terpisah) - CUMA parse,
//    TIDAK insert apa pun ke database. ──────────────────────────────
async function parseUploadFile(file) {
  const name = file.name;
  const ext = name.toLowerCase().split(".").pop();

  if (ext === "csv" || ext === "txt") {
    const text = await file.text();
    const parsed = Papa.parse(text, { header: true, delimiter: "", skipEmptyLines: true });
    const rows = parsed.data || [];
    const headers = (parsed.meta && parsed.meta.fields) || (rows.length ? Object.keys(rows[0]) : []);
    if (!headers.length) throw new Error(`File "${name}" kosong / tidak ada baris data (cek delimiter filenya).`);
    return [{ fileName: name, headers, rows, period: periodFromName(name), typeGuess: guessFileType(name) }];
  }

  const buf = await file.arrayBuffer();
  const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
  const im3SheetName = findSheet(wb, "IM3_DSE_PROD");
  const tidSheetName = findSheet(wb, "3ID_DSE_PROD");
  const out = [];

  if (im3SheetName || tidSheetName) {
    // Format lama: 1 workbook, 2 sheet - pecah jadi 2 entri file.
    if (im3SheetName) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[im3SheetName], { defval: 0 });
      const headers = rows.length ? Object.keys(rows[0]) : [];
      if (!headers.length) throw new Error(`Sheet "${im3SheetName}" (di file ${name}) kosong / tidak ada baris data.`);
      out.push({ fileName: `${name} — ${im3SheetName}`, headers, rows, period: periodFromName(im3SheetName) || periodFromName(name), typeGuess: "im3" });
    }
    if (tidSheetName) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[tidSheetName], { defval: 0 });
      const headers = rows.length ? Object.keys(rows[0]) : [];
      if (!headers.length) throw new Error(`Sheet "${tidSheetName}" (di file ${name}) kosong / tidak ada baris data.`);
      out.push({ fileName: `${name} — ${tidSheetName}`, headers, rows, period: periodFromName(tidSheetName) || periodFromName(name), typeGuess: "tid" });
    }
  } else {
    // File xlsx/xls generik (1 sheet pertama dipakai).
    const sn = wb.SheetNames[0];
    if (!sn) throw new Error(`File "${name}" tidak punya sheet.`);
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { defval: 0 });
    const headers = rows.length ? Object.keys(rows[0]) : [];
    if (!headers.length) throw new Error(`File "${name}" kosong / tidak ada baris data.`);
    out.push({ fileName: name, headers, rows, period: periodFromName(name) || periodFromName(sn), typeGuess: guessFileType(name) });
  }
  return out;
}

// Agregasi SUM(nilai_sp/nilai_voucher/nilai_saldo) dari mf_dse_prod_ar
// (data inputan DSE di app) utk daftar dse_code & rentang tanggal
// tertentu - dipakai baik oleh tahap PREVIEW (sebelum disimpan) maupun
// tampilan hasil TERSIMPAN (loadComparison) supaya logicnya cuma 1
// tempat & selalu konsisten.
async function fetchAppTotals(dseCodes, startISO, endISO) {
  const appTotals = {};
  for (const part of chunk(dseCodes, 200)) {
    if (!part.length) continue;
    const { data: ar, error: eAr } = await supabase
      .from("mf_dse_prod_ar")
      .select("dse_code, nilai_sp, nilai_voucher, nilai_saldo")
      .in("dse_code", part)
      .gte("tanggal", startISO)
      .lte("tanggal", endISO);
    if (eAr) throw eAr;
    (ar || []).forEach((r) => {
      const a = appTotals[r.dse_code] || (appTotals[r.dse_code] = { sp: 0, vou: 0, saldo: 0 });
      a.sp += numOrZero(r.nilai_sp);
      a.vou += numOrZero(r.nilai_voucher);
      a.saldo += numOrZero(r.nilai_saldo);
    });
  }
  return appTotals;
}

// Matching murni (TIDAK insert ke DB) - dipanggil dari tahap "Lanjutkan
// ke Preview": ambil baris mentah per FILE (sudah di-parse saat upload)
// + mapping kolom pilihan user per file, jumlahkan per DSE PER JENIS
// FILE (semua file IM3 digabung jadi 1 agregat IM3, semua file 3ID jadi
// 1 agregat 3ID - BARU: bisa dari banyak file, dulu cuma 1 sheet per
// jenis), cocokkan ke mf_dse_database (dse_code utk IM3, dse_code_3id
// utk 3ID), lalu jumlahkan 2 brand jadi 1 total per DSE. Kolom Region &
// As Of Date TETAP dibaca otomatis dari nama kolom "region"/"as_of_dt"
// (bukan bagian mapping manual, sesuai konfirmasi user).
async function computeMatching(filesParsed) {
  let asOf = null;
  const im3Agg = new Map();
  const tidAgg = new Map();

  filesParsed.forEach((entry) => {
    const agg = entry.type === "tid" ? tidAgg : im3Agg;
    const m = entry.mapping;
    const mcField = mcFieldFor(entry.type);
    (entry.rows || []).forEach((r) => {
      if (!SUMATERA_REGIONS.has(norm(r.region))) return;
      if (isExcludedPartner(r.partner_name)) return;
      if (asOf == null && r.as_of_dt != null && r.as_of_dt !== "") asOf = numOrZero(r.as_of_dt);
      const key = norm(r[m.id]);
      if (!key) return;
      const a = agg.get(key) || { sp: 0, vou: 0, saldo: 0, partner_name: r.partner_name, region: r.region, branch: r.branch, mc: r[mcField] };
      a.sp += numOrZero(r[m.sp]);
      a.vou += numOrZero(r[m.vou]);
      a.saldo += numOrZero(r[m.saldo]);
      agg.set(key, a);
    });
  });

  if (!asOf) throw new Error('Kolom "as_of_dt" tidak ditemukan / kosong di file.');

  const MASTER_PAGE = 1000;
  const master = [];
  for (let from = 0; ; from += MASTER_PAGE) {
    const { data: page, error: eMaster } = await supabase
      .from("mf_dse_database")
      .select("dse_code, dse_code_3id, mdi, region, circle, branch, mc")
      .in("region", ["NORTH SUMATERA", "CENTRAL SUMATERA", "SOUTH SUMATERA"])
      .range(from, from + MASTER_PAGE - 1);
    if (eMaster) throw eMaster;
    master.push(...(page || []));
    if (!page || page.length < MASTER_PAGE) break;
  }

  const byCode = new Map();      // dse_code -> master row
  const byCode3id = new Map();   // dse_code_3id -> master row
  (master || []).forEach((m) => {
    if (m.dse_code) byCode.set(norm(m.dse_code), m);
    if (m.dse_code_3id) byCode3id.set(norm(m.dse_code_3id), m);
  });

  const combined = new Map(); // dse_code -> row gabungan
  const unmatchedRows = [];

  im3Agg.forEach((a, username) => {
    const mrow = byCode.get(username);
    if (!mrow) {
      unmatchedRows.push({
        matched: false, dse_code: null, raw_code_im3: username, raw_code_3id: null,
        mdi: a.partner_name, region: a.region, circle: null, branch: a.branch, mc: a.mc,
        sellin_sp: a.sp, sellin_vou: a.vou, sellin_saldo: a.saldo,
      });
      return;
    }
    const c = combined.get(mrow.dse_code) || {
      dse_code: mrow.dse_code, raw_code_im3: null, raw_code_3id: null,
      mdi: mrow.mdi, region: mrow.region, circle: mrow.circle, branch: mrow.branch, mc: mrow.mc,
      sp: 0, vou: 0, saldo: 0,
    };
    c.raw_code_im3 = username;
    c.sp += a.sp; c.vou += a.vou; c.saldo += a.saldo;
    combined.set(mrow.dse_code, c);
  });

  tidAgg.forEach((a, code3id) => {
    const mrow = byCode3id.get(code3id);
    if (!mrow) {
      unmatchedRows.push({
        matched: false, dse_code: null, raw_code_im3: null, raw_code_3id: code3id,
        mdi: a.partner_name, region: a.region, circle: null, branch: a.branch, mc: a.mc,
        sellin_sp: a.sp, sellin_vou: a.vou, sellin_saldo: a.saldo,
      });
      return;
    }
    const c = combined.get(mrow.dse_code) || {
      dse_code: mrow.dse_code, raw_code_im3: null, raw_code_3id: null,
      mdi: mrow.mdi, region: mrow.region, circle: mrow.circle, branch: mrow.branch, mc: mrow.mc,
      sp: 0, vou: 0, saldo: 0,
    };
    c.raw_code_3id = code3id;
    c.sp += a.sp; c.vou += a.vou; c.saldo += a.saldo;
    combined.set(mrow.dse_code, c);
  });

  const matchedRows = Array.from(combined.values()).map((c) => ({
    matched: true, dse_code: c.dse_code, raw_code_im3: c.raw_code_im3, raw_code_3id: c.raw_code_3id,
    mdi: c.mdi, region: c.region, circle: c.circle, branch: c.branch, mc: c.mc,
    sellin_sp: c.sp, sellin_vou: c.vou, sellin_saldo: c.saldo,
  }));

  return { asOf, matchedRows, unmatchedRows };
}

export default function AdminDseSellinCompare({ theme, onUploaded, initialPeriod }) {
  const d = theme === "dark";
  const t = useMemo(() => mk(d), [d]);

  // BARU: periode yg WAJIB dipilih user dulu SEBELUM upload file -
  // default ikut periode yg lagi dibuka di layar (initialPeriod), tapi
  // tetap bisa diganti user kalau mau upload utk bulan lain.
  const todayPeriod = () => new Date().toISOString().slice(0, 7);
  const [selectedPeriod, setSelectedPeriod] = useState(() => initialPeriod || todayPeriod());

  // ── State periode/data TERSIMPAN (dari database - tampilan final) ──
  const [period, setPeriod] = useState("");
  const [asOfDt, setAsOfDt] = useState(null);
  const [rows, setRows] = useState([]);       // matched, dibandingkan dgn app
  const [unmatched, setUnmatched] = useState([]); // tidak ketemu di mf_dse_database
  const [loaded, setLoaded] = useState(false);

  // ── State alur upload: "idle" (blm ada file) -> "mapping" (pilih
  //    jenis+kolom per file) -> "preview" (hasil cocok, blm disimpan)
  //    -> "saved" (sudah disimpan, tampilan dari DB di atas yg
  //    dipakai). ──────────────────────────────────────────────────────
  const [stage, setStage] = useState("idle");
  const [parsing, setParsing] = useState(false);
  const [buildingPreview, setBuildingPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState("");
  const [err, setErr] = useState("");
  // BARU (permintaan user - "sudah klik upload tapi tidak ada animasi
  // berhasil"): pesan sukses singkat setelah "Simpan ke Database" -
  // sebelumnya habis simpan langsung pindah ke tampilan tersimpan tanpa
  // konfirmasi apa pun, jadi kelihatan kayak ga ngapa2in.
  const [savedMsg, setSavedMsg] = useState("");

  // BARU: daftar file yg sudah diupload & diparse (bisa lebih dari 1,
  // ditambahkan terus via tombol "Upload File" - bukan di-replace tiap
  // upload baru) - tiap entri: { fileId, fileName, headers, rows,
  // period, type:"im3"|"tid"|"", mapping:{id,sp,vou,saldo} }.
  const [filesParsed, setFilesParsed] = useState([]);

  // BARU (permintaan user - "buat periode nya per file karena saya mau
  // coba upload 4 file 2 bulan 10 2 bulan 11"): 1 batch upload boleh
  // berisi file dari BANYAK periode sekaligus - file dikelompokkan
  // otomatis per "Periode File"-nya masing2 (lihat FileMappingBlock),
  // tiap grup periode dicocokkan & (nanti) disimpan TERPISAH - bukan
  // dipaksa jadi 1 periode spt sebelumnya (itu yg bikin error "date/
  // time field value out of range: 2026-11-31" waktu file Okt ikut
  // kehitung pakai tanggal Periode Upload=November). previewGroups:
  // [{ period, asOf, matchedRows, unmatchedRows, builtRows }].
  const [previewGroups, setPreviewGroups] = useState([]);

  const [search, setSearch] = useState("");

  // ── Load perbandingan TERSIMPAN utk period tertentu (dari tabel
  //    upload + live query ke mf_dse_prod_ar, supaya selalu reflect
  //    data app terbaru walau DSE edit input-nya SETELAH upload). ────
  const loadComparison = useCallback(async (p, asOf) => {
    setErr(""); setProgress("Memuat data perbandingan...");
    try {
      // FIX (permintaan user - "angka 1000 mencurigakan, apa kena
      // limit"): ya benar - query tanpa .range() kena limit default
      // Supabase/PostgREST (1000 baris per request), jadi data yg lebih
      // dari 1000 baris kepotong diam2. Sekarang di-paginate spt query
      // mf_dse_database di computeMatching, supaya SEMUA baris kebaca.
      const PAGE = 1000;
      const up = [];
      for (let from = 0; ; from += PAGE) {
        const { data: page, error: eUp } = await supabase
          .from("mf_dse_admin_sellin_upload")
          .select("*")
          .eq("period", p)
          .range(from, from + PAGE - 1);
        if (eUp) throw eUp;
        up.push(...(page || []));
        if (!page || page.length < PAGE) break;
      }

      const matchedUp = (up || []).filter((r) => r.matched && r.dse_code);
      const unmatchedUp = (up || []).filter((r) => !r.matched);

      const startISO = `${p}-01`;
      const endISO = `${p}-${String(asOf).padStart(2, "0")}`;
      const appTotals = await fetchAppTotals(matchedUp.map((r) => r.dse_code), startISO, endISO);

      const built = matchedUp.map((r) => {
        const app = appTotals[r.dse_code] || { sp: 0, vou: 0, saldo: 0 };
        return {
          dse_code: r.dse_code,
          mdi: r.mdi, region: r.region, circle: r.circle, branch: r.branch, mc: r.mc,
          uploadSp: numOrZero(r.sellin_sp), uploadVou: numOrZero(r.sellin_vou), uploadSaldo: numOrZero(r.sellin_saldo),
          appSp: app.sp, appVou: app.vou, appSaldo: app.saldo,
          diffSp: app.sp - numOrZero(r.sellin_sp),
          diffVou: app.vou - numOrZero(r.sellin_vou),
          diffSaldo: app.saldo - numOrZero(r.sellin_saldo),
        };
      }).sort((a, b) => (Math.abs(b.diffSp) + Math.abs(b.diffVou) + Math.abs(b.diffSaldo)) - (Math.abs(a.diffSp) + Math.abs(a.diffVou) + Math.abs(a.diffSaldo)));

      setRows(built);
      setUnmatched(unmatchedUp);
      setLoaded(true);
      setProgress("");
    } catch (e) {
      setErr(e.message || "Gagal memuat data perbandingan.");
      setProgress("");
    }
  }, []);

  // ── Langkah 1: upload BANYAK file sekaligus -> CUMA parse & tebak
  //    jenis+mapping tiap file (TIDAK insert apa pun ke database) -
  //    ditambahkan ke daftar filesParsed, lanjut ke tahap mapping. ────
  const handleFiles = useCallback(async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setErr(""); setSavedMsg(""); setParsing(true);
    try {
      const newEntries = [];
      let idx = 0;
      for (const f of files) {
        setProgress(`Membaca ${f.name}${files.length > 1 ? ` (${++idx}/${files.length})` : ""}...`);
        const parsedEntries = await parseUploadFile(f);
        parsedEntries.forEach((pe) => {
          const type = pe.typeGuess === "im3" || pe.typeGuess === "tid" ? pe.typeGuess : "";
          newEntries.push({
            fileId: `f${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${newEntries.length}`,
            fileName: pe.fileName,
            headers: pe.headers,
            rows: pe.rows,
            period: pe.period,
            type,
            mapping: type ? guessMapping(type, pe.headers) : { id: "", sp: "", vou: "", saldo: "" },
          });
        });
      }
      setFilesParsed((prev) => [...prev, ...newEntries]);
      setStage("mapping");
      setParsing(false);
      setProgress("");
    } catch (e) {
      setErr(e.message || "Gagal membaca file.");
      setParsing(false);
      setProgress("");
    }
  }, []);

  const updateFileType = useCallback((fileId, type) => {
    setFilesParsed((list) => list.map((e) => {
      if (e.fileId !== fileId) return e;
      return { ...e, type, mapping: type ? guessMapping(type, e.headers) : { id: "", sp: "", vou: "", saldo: "" } };
    }));
  }, []);

  // BARU: periode per file awalnya tebakan dari nama file, tapi bisa
  // diedit manual kalau tebakannya salah/tidak ada - WAJIB diisi
  // sebelum "Lanjutkan ke Preview" krn menentukan file ini masuk grup
  // periode yg mana.
  const updateFilePeriod = useCallback((fileId, period) => {
    setFilesParsed((list) => list.map((e) => (e.fileId === fileId ? { ...e, period: period || null } : e)));
  }, []);

  const updateFileMapping = useCallback((fileId, key, value) => {
    setFilesParsed((list) => list.map((e) => (e.fileId === fileId ? { ...e, mapping: { ...e.mapping, [key]: value } } : e)));
  }, []);

  const autoMatchFile = useCallback((fileId) => {
    setFilesParsed((list) => list.map((e) => (e.fileId === fileId && e.type ? { ...e, mapping: guessMapping(e.type, e.headers) } : e)));
  }, []);

  const removeFile = useCallback((fileId) => {
    setFilesParsed((list) => {
      const next = list.filter((e) => e.fileId !== fileId);
      if (!next.length) setStage((s) => (s === "mapping" ? "idle" : s));
      return next;
    });
  }, []);

  // ── Langkah 2: dari mapping yg dipilih user per file -> jalankan
  //    matching + ambil data app utk perbandingan -> tampilkan sbg
  //    PREVIEW (belum disimpan). ──────────────────────────────────────
  const buildPreview = useCallback(async () => {
    if (!filesParsed.length) return;
    const missing = [];
    filesParsed.forEach((e) => {
      if (!e.type) { missing.push(`${e.fileName} - pilih jenis file (IM3/3ID)`); return; }
      if (!e.period) { missing.push(`${e.fileName} - isi Periode File`); return; }
      ["id", "sp", "vou", "saldo"].forEach((k) => { if (!e.mapping[k]) missing.push(`${e.fileName} - ${MAP_LABELS[k]}`); });
    });
    if (missing.length) { setErr(`Lengkapi dulu: ${missing.join("; ")}.`); return; }

    // BARU: kelompokkan file per Periode File-nya masing2 - tiap grup
    // dicocokkan & dihitung rentang tanggalnya SENDIRI2 (bukan dipaksa
    // pakai Periode Upload global), supaya batch campuran (mis. 2 file
    // Oktober + 2 file November) tetap valid & benar per bulannya.
    const byPeriod = new Map();
    filesParsed.forEach((e) => {
      if (!byPeriod.has(e.period)) byPeriod.set(e.period, []);
      byPeriod.get(e.period).push(e);
    });

    setErr(""); setBuildingPreview(true);
    try {
      const groups = [];
      for (const [p, groupFiles] of byPeriod.entries()) {
        setProgress(`Mencocokkan periode ${p}...`);
        const { asOf, matchedRows, unmatchedRows } = await computeMatching(groupFiles);

        setProgress(`Memuat data app periode ${p}...`);
        const [py, pm] = p.split("-").map((v) => parseInt(v, 10));
        const lastDay = new Date(py, pm, 0).getDate();
        const endDay = Math.min(Math.max(1, asOf), lastDay); // jaga2 kalau asOf dari file ga valid utk bulan ini
        const startISO = `${p}-01`;
        const endISO = `${p}-${String(endDay).padStart(2, "0")}`;
        const appTotals = await fetchAppTotals(matchedRows.map((r) => r.dse_code), startISO, endISO);

        const builtRows = matchedRows.map((r) => {
          const app = appTotals[r.dse_code] || { sp: 0, vou: 0, saldo: 0 };
          return {
            dse_code: r.dse_code,
            mdi: r.mdi, region: r.region, circle: r.circle, branch: r.branch, mc: r.mc,
            uploadSp: numOrZero(r.sellin_sp), uploadVou: numOrZero(r.sellin_vou), uploadSaldo: numOrZero(r.sellin_saldo),
            appSp: app.sp, appVou: app.vou, appSaldo: app.saldo,
            diffSp: app.sp - numOrZero(r.sellin_sp),
            diffVou: app.vou - numOrZero(r.sellin_vou),
            diffSaldo: app.saldo - numOrZero(r.sellin_saldo),
          };
        }).sort((a, b) => (Math.abs(b.diffSp) + Math.abs(b.diffVou) + Math.abs(b.diffSaldo)) - (Math.abs(a.diffSp) + Math.abs(a.diffVou) + Math.abs(a.diffSaldo)));

        groups.push({ period: p, asOf: endDay, matchedRows, unmatchedRows, builtRows });
      }
      groups.sort((a, b) => a.period.localeCompare(b.period));

      setPreviewGroups(groups);
      setStage("preview");
      setBuildingPreview(false);
      setProgress("");
    } catch (e) {
      setErr(e.message || "Gagal mencocokkan data.");
      setBuildingPreview(false);
      setProgress("");
    }
  }, [filesParsed]);

  // ── Langkah 3: user klik "Simpan ke Database" dari preview -> baru
  //    di sini delete+insert ke mf_dse_admin_sellin_upload dijalankan,
  //    SATU PERIODE SEKALIGUS UTK TIAP GRUP (replace penuh per period
  //    ybs, SAMA PERSIS logic lama, cuma sekarang bisa lebih dari 1
  //    periode dalam 1 klik). ──────────────────────────────────────────
  const saveToDb = useCallback(async () => {
    if (!previewGroups.length) return;
    setErr(""); setSaving(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const uploadedBy = userData?.user?.id || null;
      const uploadedByName = userData?.user?.email || null;

      for (const g of previewGroups) {
        setProgress(`Menyimpan periode ${g.period} (${g.matchedRows.length + g.unmatchedRows.length} baris)...`);
        const { error: eDel } = await supabase.from("mf_dse_admin_sellin_upload").delete().eq("period", g.period);
        if (eDel) throw eDel;

        const allRows = [...g.matchedRows, ...g.unmatchedRows].map((r) => ({
          ...r, period: g.period, as_of_dt: g.asOf, uploaded_by: uploadedBy, uploaded_by_name: uploadedByName,
        }));
        for (const part of chunk(allRows, 500)) {
          const { error: eIns } = await supabase.from("mf_dse_admin_sellin_upload").insert(part);
          if (eIns) throw eIns;
        }
      }

      const totalRowsSaved = previewGroups.reduce((s, g) => s + g.matchedRows.length + g.unmatchedRows.length, 0);
      const periodsLabel = previewGroups.map((g) => periodLabelOf(g.period)).join(", ");

      setSaving(false);
      setProgress("");

      // Beres - bersihkan state upload/mapping/preview, balik ke
      // tampilan TERSIMPAN (ditarik ulang dari DB, konsisten dgn alur
      // lama) & kasih tau parent (tabel Ringkasan di DSE_ProdAR.jsx)
      // utk refresh kolom Sellin Upload/Selisihnya. Tampilan TERSIMPAN
      // di bawah cuma bisa nunjukkin 1 periode - pilih yg sama dgn
      // Periode Upload kalau ada di batch ini, else periode pertama.
      const activeGroup = previewGroups.find((g) => g.period === selectedPeriod) || previewGroups[0];
      setFilesParsed([]);
      setPreviewGroups([]);
      setStage("saved");
      setSavedMsg(`Berhasil disimpan — ${totalRowsSaved.toLocaleString("id-ID")} baris untuk periode ${periodsLabel}.`);
      if (activeGroup) {
        setPeriod(activeGroup.period);
        setAsOfDt(activeGroup.asOf);
        setSelectedPeriod(activeGroup.period);
        await loadComparison(activeGroup.period, activeGroup.asOf);
      }
      if (typeof onUploaded === "function") onUploaded();
    } catch (e) {
      setErr(e.message || "Gagal menyimpan ke database.");
      setSaving(false);
      setProgress("");
    }
  }, [previewGroups, selectedPeriod, loadComparison, onUploaded]);

  const backToMapping = useCallback(() => {
    setPreviewGroups([]);
    setErr("");
    setStage("mapping");
  }, []);

  const cancelUpload = useCallback(() => {
    setFilesParsed([]); setErr("");
    setPreviewGroups([]);
    setStage(loaded ? "saved" : "idle");
  }, [loaded]);

  const activeIsPreview = stage === "preview";
  // Tampilan TERSIMPAN (bukan preview) tetap 1 periode spt sebelumnya.
  const activeRows = activeIsPreview ? [] : rows;
  const activeUnmatched = activeIsPreview ? [] : unmatched;
  const activePeriod = activeIsPreview ? "" : period;
  const activeAsOf = activeIsPreview ? null : asOfDt;

  // UPDATE (permintaan user - "selisihnya memang wajar jadi tidak perlu
  // ditampilkan fokus ke dse yang tidak ditemukan"): yg difilter search
  // sekarang daftar "DSE Tidak Dikenali" (fokus utama tampilan), bukan
  // lagi tabel perbandingan Upload/App/Selisih (sudah dihapus). Dipakai
  // baik utk tampilan TERSIMPAN (1 periode) maupun tiap grup PREVIEW.
  const filterUnmatchedList = useCallback((list) => {
    let out = list;
    if (search.trim()) {
      const q = norm(search);
      out = out.filter((r) => norm(r.raw_code_im3).includes(q) || norm(r.raw_code_3id).includes(q) || norm(r.mdi).includes(q) || norm(r.mc).includes(q) || norm(r.branch).includes(q));
    }
    return out;
  }, [search]);
  const filteredUnmatched = useMemo(() => filterUnmatchedList(activeUnmatched), [activeUnmatched, filterUnmatchedList]);

  const periodLabelOf = (p) => (p ? `${MONTHS_ID[parseInt(p.slice(5, 7), 10) - 1]} ${p.slice(0, 4)}` : "");
  const periodLabel = periodLabelOf(activePeriod);
  const selectedPeriodLabel = periodLabelOf(selectedPeriod);

  const busy = parsing || buildingPreview || saving;
  const showComparison = (!activeIsPreview && stage === "saved" && loaded);

  return (
    <div style={{ fontFamily: FONT, color: t.hi }}>
      {/* RAPIKAN (permintaan user - "rapikan tampilan ini"): header dulu
          cuma 1 flex row renggang (title+subtitle vs periode+upload),
          terasa sempit/numpuk krn modal pemanggil (lihat createPortal di
          DSE_ProdAR.jsx) naruh tombol Tutup (X) absolute persis di
          top:16/right:16 - header ini ga pernah ngasih ruang kosong
          utk itu, jadi kolom kanan (periode+upload) nabrak dekat banget
          sama tombol X. Sekarang: (1) padding-right di header
          dilebarkan biar ga mepet tombol X, (2) blok judul & blok
          periode+upload dipisah rapi dgn garis bawah (border-bottom)
          biar jelas itu "header" vs konten di bawahnya, (3) kontrol
          periode+upload dibungkus 1 card (t.sub) biar keliatan 1
          kesatuan toolbar, bukan 2 elemen lepas yg nempel. */}
      <div style={{ paddingBottom: 16, marginBottom: 18, borderBottom: `1px solid ${t.line}`, paddingRight: 44 }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
          <div style={{ minWidth: 240, flex: "1 1 320px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <div style={{ width: 34, height: 34, borderRadius: 9, background: "linear-gradient(135deg,#ED1C24 0%,#C6168D 100%)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <FileUp size={17} color="#fff" />
              </div>
              <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.25 }}>Upload &amp; Bandingkan Sellin DSE</div>
            </div>
            <div style={{ fontSize: 12.5, color: t.mid, marginTop: 8, lineHeight: 1.5, maxWidth: 560 }}>
              Upload file DSE PROD (xlsx/xls/csv, 1 atau banyak file sekaligus — IM3 &amp; 3ID) — SP, Voucher &amp; Saldo dijumlahkan per DSE lalu dibandingkan dengan input DSE di aplikasi. Khusus tampilan SPM Sumatera.
            </div>
          </div>
          {/* BARU (permintaan user - "sebelum upload harusnya pilih
              periode dulu"): dropdown periode WAJIB dipilih dulu -
              periode file yg di-upload nanti dicocokkan ke sini. */}
          <div style={{ display: "flex", alignItems: "flex-end", gap: 10, flexWrap: "wrap", padding: 10, borderRadius: 12, background: t.sub, border: `1px solid ${t.line}`, flexShrink: 0 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: t.mid, textTransform: "uppercase", letterSpacing: 0.4 }}>Periode Upload</span>
              <div style={{ position: "relative" }}>
                <select value={selectedPeriod} disabled={busy} onChange={(e) => setSelectedPeriod(e.target.value)}
                  style={{ height: 40, padding: "0 30px 0 12px", minWidth: 170, borderRadius: 9, border: `1px solid ${t.line}`, background: t.card, color: t.hi, fontSize: 13, fontWeight: 700, fontFamily: FONT, cursor: busy ? "default" : "pointer", appearance: "none", WebkitAppearance: "none", MozAppearance: "none" }}>
                  {Array.from({ length: 18 }, (_, i) => {
                    const dt = new Date(); dt.setMonth(dt.getMonth() - 12 + i);
                    const v = dt.toISOString().slice(0, 7);
                    const label = `${MONTHS_ID[dt.getMonth()]} ${dt.getFullYear()}`;
                    return <option key={v} value={v}>{label}</option>;
                  })}
                </select>
                <ChevronDown size={14} color={t.mid} style={{ position: "absolute", right: 11, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }} />
              </div>
            </div>
            <label style={{
              display: "flex", alignItems: "center", gap: 8, height: 40, padding: "0 16px", borderRadius: 9,
              background: busy ? t.card : "linear-gradient(135deg,#ED1C24 0%,#C6168D 100%)", color: busy ? t.mid : "#fff",
              fontSize: 13, fontWeight: 700, cursor: busy ? "default" : "pointer", whiteSpace: "nowrap",
              boxShadow: busy ? "none" : "0 4px 14px rgba(237,28,36,0.28)",
            }}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
              {busy ? "Memproses..." : "Upload File (bisa banyak)"}
              <input type="file" accept=".xlsx,.xls,.csv" multiple disabled={busy} style={{ display: "none" }}
                onChange={(e) => { handleFiles(e.target.files); e.target.value = ""; }} />
            </label>
          </div>
        </div>
      </div>

      {progress && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: t.blue, marginBottom: 10 }}>
          <Loader2 size={14} className="animate-spin" /> {progress}
        </div>
      )}

      {err && (
        <div style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "12px 14px", borderRadius: 10, background: t.redBg, border: `1px solid ${t.redBd}`, color: t.red, fontSize: 12.5, marginBottom: 14 }}>
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} /> {err}
        </div>
      )}

      {savedMsg && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 14px", borderRadius: 10, background: t.greenBg || "rgba(34,197,94,0.12)", border: `1px solid ${t.greenBd || "rgba(34,197,94,0.35)"}`, color: t.green, fontSize: 12.5, fontWeight: 700, marginBottom: 14 }}>
          <CheckCircle2 size={15} style={{ flexShrink: 0 }} /> {savedMsg}
          <button onClick={() => setSavedMsg("")} style={{ marginLeft: "auto", background: "none", border: "none", color: t.green, cursor: "pointer", display: "flex" }}>
            <X size={14} />
          </button>
        </div>
      )}

      {stage === "idle" && !loaded && !busy && !err && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "44px 20px", textAlign: "center", color: t.mid, fontSize: 13, border: `1px dashed ${t.line}`, borderRadius: 12, background: t.sub }}>
          <div style={{ width: 44, height: 44, borderRadius: 999, background: t.card, border: `1px solid ${t.line}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <FileSpreadsheet size={20} color={t.mid} />
          </div>
          <div>Belum ada data. Upload 1 atau banyak file DSE PROD (.xlsx/.xls/.csv) untuk mulai membandingkan.</div>
        </div>
      )}

      {stage === "mapping" && !!filesParsed.length && (
        <div>
          <div style={{ fontSize: 12, color: t.mid, marginBottom: 14 }}>
            {filesParsed.length} file diupload. Untuk tiap file: cek/betulkan "Periode File"-nya (boleh beda-beda — file akan dikelompokkan otomatis per periode saat diproses, jadi boleh upload beberapa bulan sekaligus), pilih jenisnya (IM3/3ID), lalu cocokkan kolom ID (primary key ke database DSE) serta kolom SP/Voucher/Saldo — drag kolom dari daftar chip ke kotak target, atau pilih lewat dropdown, atau klik &quot;Auto Match&quot;. Kolom Region (filter Sumatera) &amp; As Of Date tetap otomatis dibaca dari nama kolom &quot;region&quot;/&quot;as_of_dt&quot;.
          </div>

          {filesParsed.map((entry) => (
            <FileMappingBlock
              key={entry.fileId}
              t={t}
              entry={entry}
              onTypeChange={(v) => updateFileType(entry.fileId, v)}
              onPeriodChange={(v) => updateFilePeriod(entry.fileId, v)}
              onMapChange={(k, v) => updateFileMapping(entry.fileId, k, v)}
              onAutoMatch={() => autoMatchFile(entry.fileId)}
              onRemove={() => removeFile(entry.fileId)}
            />
          ))}

          <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
            <button onClick={buildPreview} disabled={busy}
              style={{ display: "flex", alignItems: "center", gap: 8, height: 38, padding: "0 18px", borderRadius: 10, border: "none", background: busy ? t.sub : "linear-gradient(135deg,#ED1C24 0%,#C6168D 100%)", color: busy ? t.mid : "#fff", fontSize: 13, fontWeight: 700, cursor: busy ? "default" : "pointer" }}>
              {buildingPreview ? <Loader2 size={14} className="animate-spin" /> : null}
              {buildingPreview ? "Mencocokkan..." : "Lanjutkan ke Preview"}
            </button>
            <button onClick={cancelUpload} disabled={busy}
              style={{ height: 38, padding: "0 16px", borderRadius: 10, border: `1px solid ${t.line}`, background: t.sub, color: t.hi, fontSize: 13, fontWeight: 700, cursor: busy ? "default" : "pointer" }}>
              Batal
            </button>
          </div>
        </div>
      )}

      {activeIsPreview && !!previewGroups.length && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 14px", borderRadius: 10, background: t.amberBg, border: `1px solid ${t.amberBd}`, marginBottom: 14 }}>
            <AlertTriangle size={15} color={t.amber} />
            <span style={{ fontSize: 12.5, color: t.hi, fontWeight: 700 }}>
              Preview — {previewGroups.length > 1 ? `${previewGroups.length} periode` : "data"} di bawah ini BELUM disimpan ke database.
            </span>
            <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button onClick={backToMapping} disabled={saving}
                style={{ height: 32, padding: "0 12px", borderRadius: 8, border: `1px solid ${t.line}`, background: t.card, color: t.hi, fontSize: 12, fontWeight: 700, cursor: saving ? "default" : "pointer" }}>
                Ubah Mapping
              </button>
              <button onClick={cancelUpload} disabled={saving}
                style={{ height: 32, padding: "0 12px", borderRadius: 8, border: `1px solid ${t.line}`, background: t.card, color: t.hi, fontSize: 12, fontWeight: 700, cursor: saving ? "default" : "pointer" }}>
                Batal
              </button>
              <button onClick={saveToDb} disabled={saving}
                style={{ display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 14px", borderRadius: 8, border: "none", background: saving ? t.sub : "linear-gradient(135deg,#ED1C24 0%,#C6168D 100%)", color: saving ? t.mid : "#fff", fontSize: 12, fontWeight: 700, cursor: saving ? "default" : "pointer" }}>
                {saving ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                {saving ? "Menyimpan..." : previewGroups.length > 1 ? `Simpan Semua (${previewGroups.length} Periode)` : "Simpan ke Database"}
              </button>
            </div>
          </div>

          <div style={{ marginBottom: 14 }}>
            <div style={{ position: "relative", maxWidth: 320 }}>
              <Search size={13} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: t.lo }} />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari kode DSE / Partner / MC / Area..."
                style={{ height: 32, width: "100%", padding: "0 10px 0 30px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12, fontFamily: FONT }} />
            </div>
          </div>

          {previewGroups.map((g) => {
            const filteredG = filterUnmatchedList(g.unmatchedRows);
            return (
              <div key={g.period} style={{ marginBottom: 20, border: `1px solid ${t.line}`, borderRadius: 12, padding: 14 }}>
                <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 10 }}>
                  Periode: {periodLabelOf(g.period)} — As of tanggal {g.asOf}
                </div>
                <div style={{ display: "flex", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
                  <StatPill t={t} icon={<Wallet size={13} />} label="DSE cocok" value={g.builtRows.length} />
                  <StatPill t={t} icon={<X size={13} />} label="DSE tidak dikenali" value={g.unmatchedRows.length} accent={g.unmatchedRows.length > 0 ? t.amber : t.green} />
                </div>
                <div style={{ fontSize: 12.5, fontWeight: 800, marginBottom: 8 }}>
                  DSE Tidak Dikenali ({g.unmatchedRows.length})
                </div>
                <div style={{ overflowX: "auto", border: `1px solid ${t.amberBd}`, borderRadius: 10, background: t.amberBg }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                    <thead>
                      <tr>
                        <Th t={t}>Brand</Th><Th t={t}>Kode Mentah</Th><Th t={t}>Partner (dari file)</Th><Th t={t}>MC</Th><Th t={t}>Area</Th>
                        <Th t={t} align="right">Sellin SP</Th><Th t={t} align="right">Sellin Vou</Th><Th t={t} align="right">Sellin Saldo</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredG.map((r, i) => (
                        <tr key={i} style={{ borderTop: `1px solid ${t.amberBd}` }}>
                          <Td t={t}>{r.raw_code_im3 ? "IM3" : "3ID"}</Td>
                          <Td t={t} bold>{r.raw_code_im3 || r.raw_code_3id}</Td>
                          <Td t={t}>{r.mdi}</Td>
                          <Td t={t}>{r.mc}</Td>
                          <Td t={t}>{r.branch}</Td>
                          <Td t={t} align="right">{fmtID(r.sellin_sp)}</Td>
                          <Td t={t} align="right">{fmtID(r.sellin_vou)}</Td>
                          <Td t={t} align="right">{fmtID(r.sellin_saldo)}</Td>
                        </tr>
                      ))}
                      {!filteredG.length && (
                        <tr><td colSpan={8} style={{ padding: 20, textAlign: "center", color: t.mid, fontSize: 12.5 }}>
                          {g.unmatchedRows.length ? "Tidak ada yang cocok dengan pencarian." : "Tidak ada - semua kode DSE cocok dengan database."}
                        </td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </>
      )}

      {showComparison && (
        <>
          <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>
              Periode: {periodLabel} — As of tanggal {activeAsOf}
            </div>
            <button onClick={() => loadComparison(period, asOfDt)} title="Refresh data app terbaru"
              style={{ display: "flex", alignItems: "center", gap: 6, height: 30, padding: "0 10px", borderRadius: 8, border: `1px solid ${t.line}`, background: t.sub, color: t.hi, fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}>
              <RefreshCw size={12} /> Refresh
            </button>
            <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div style={{ position: "relative" }}>
                <Search size={13} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: t.lo }} />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari kode DSE / Partner / MC / Area..."
                  style={{ height: 32, padding: "0 10px 0 30px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12, fontFamily: FONT, width: 240 }} />
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
            <StatPill t={t} icon={<Wallet size={13} />} label="DSE cocok" value={activeRows.length} />
            <StatPill t={t} icon={<X size={13} />} label="DSE tidak dikenali" value={activeUnmatched.length} accent={activeUnmatched.length > 0 ? t.amber : t.green} />
          </div>

          {/* UPDATE (permintaan user - "selisihnya memang wajar jadi
              tidak perlu ditampilkan, fokus ke dse yang tidak
              ditemukan"): tabel detail Upload/App/Selisih per-DSE
              DIHAPUS (selisih MTD vs app live memang wajar beda) -
              fokus tampilan ke daftar DSE Tidak Dikenali di bawah,
              langsung tampil (ga collapse lagi). */}
          <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 8 }}>
            DSE Tidak Dikenali ({activeUnmatched.length})
          </div>
          <div style={{ overflowX: "auto", border: `1px solid ${t.amberBd}`, borderRadius: 12, background: t.amberBg }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr>
                  <Th t={t}>Brand</Th><Th t={t}>Kode Mentah</Th><Th t={t}>Partner (dari file)</Th><Th t={t}>MC</Th><Th t={t}>Area</Th>
                  <Th t={t} align="right">Sellin SP</Th><Th t={t} align="right">Sellin Vou</Th><Th t={t} align="right">Sellin Saldo</Th>
                </tr>
              </thead>
              <tbody>
                {filteredUnmatched.map((r, i) => (
                  <tr key={i} style={{ borderTop: `1px solid ${t.amberBd}` }}>
                    <Td t={t}>{r.raw_code_im3 ? "IM3" : "3ID"}</Td>
                    <Td t={t} bold>{r.raw_code_im3 || r.raw_code_3id}</Td>
                    <Td t={t}>{r.mdi}</Td>
                    <Td t={t}>{r.mc}</Td>
                    <Td t={t}>{r.branch}</Td>
                    <Td t={t} align="right">{fmtID(r.sellin_sp)}</Td>
                    <Td t={t} align="right">{fmtID(r.sellin_vou)}</Td>
                    <Td t={t} align="right">{fmtID(r.sellin_saldo)}</Td>
                  </tr>
                ))}
                {!filteredUnmatched.length && (
                  <tr><td colSpan={8} style={{ padding: 20, textAlign: "center", color: t.mid, fontSize: 12.5 }}>
                    {activeUnmatched.length ? "Tidak ada yang cocok dengan pencarian." : "Tidak ada - semua kode DSE cocok dengan database."}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

// BARU: blok mapping per FILE (dulu `MappingSheetBlock` fix utk 2 sheet
// im3/tid) - tiap file: pilih "Jenis" (IM3/3ID), lalu kolom ID/SP/
// Voucher/Saldo lewat drag kolom (chip) ke kotak target ATAU dropdown,
// plus tombol "Auto Match" & tombol hapus file, + contoh 5 baris
// pertama supaya user bisa cek isi kolomnya sebelum mapping.
function FileMappingBlock({ t, entry, onTypeChange, onPeriodChange, onMapChange, onAutoMatch, onRemove }) {
  const sample = entry.rows.slice(0, 5);
  const mappedCount = ["id", "sp", "vou", "saldo"].filter((k) => entry.mapping[k]).length;
  return (
    <div style={{ border: `1px solid ${t.line}`, borderRadius: 12, padding: 16, marginBottom: 14, background: t.card }}>
      {/* RAPIKAN (permintaan user - "rapikan disini dulu"): header file
          jadi 1 baris sejajar rapi (nama file + meta kiri, kontrol
          jenis/auto-match/hapus kanan dgn label kecil di atas select
          biar konsisten sama pola "Periode Upload"), source kolom
          (chip draggable) & target mapping dipisah jadi 2 kotak
          berlabel jelas (bukan nempel lepas), tiap slot target kasih
          indikator kecil (centang hijau kalau sudah terisi, titik abu2
          kalau kosong) biar user langsung lihat progress mapping-nya
          tanpa baca 1-1. */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 14, marginBottom: 12, flexWrap: "wrap", paddingBottom: 12, borderBottom: `1px solid ${t.lineH}` }}>
        <div style={{ minWidth: 0, display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 30, height: 30, borderRadius: 8, background: t.sub, border: `1px solid ${t.line}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <FileSpreadsheet size={14} color={t.mid} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 800, wordBreak: "break-all" }}>{entry.fileName}</div>
            <div style={{ fontSize: 11.5, color: t.mid, marginTop: 2 }}>
              {entry.rows.length.toLocaleString("id-ID")} baris
              {!!entry.type && <> — mapping {mappedCount}/4 terisi</>}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 8, flexShrink: 0, flexWrap: "wrap" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: 10, fontWeight: 700, color: t.mid, textTransform: "uppercase", letterSpacing: 0.4 }}>Periode File</span>
            <input type="month" value={entry.period || ""} onChange={(e) => onPeriodChange(e.target.value)}
              style={{ height: 32, padding: "0 8px", borderRadius: 8, border: `1px solid ${entry.period ? t.inputBd : t.amberBd}`, background: t.inputBg, color: t.hi, fontSize: 12, fontFamily: FONT, fontWeight: 700, cursor: "pointer" }} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: 10, fontWeight: 700, color: t.mid, textTransform: "uppercase", letterSpacing: 0.4 }}>Jenis File</span>
            <div style={{ position: "relative" }}>
              <select value={entry.type} onChange={(e) => onTypeChange(e.target.value)}
                style={{ height: 32, padding: "0 28px 0 10px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12, fontFamily: FONT, fontWeight: 700, cursor: "pointer", appearance: "none", WebkitAppearance: "none", MozAppearance: "none" }}>
                <option value="">— pilih —</option>
                <option value="im3">IM3</option>
                <option value="tid">3ID</option>
              </select>
              <ChevronDown size={12} color={t.mid} style={{ position: "absolute", right: 9, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }} />
            </div>
          </div>
          <button onClick={onAutoMatch} disabled={!entry.type} title="Tebak otomatis kolom ID/SP/Voucher/Saldo"
            style={{ display: "flex", alignItems: "center", gap: 5, height: 32, padding: "0 10px", borderRadius: 8, border: `1px solid ${t.line}`, background: t.sub, color: entry.type ? t.hi : t.lo, fontSize: 11.5, fontWeight: 700, cursor: entry.type ? "pointer" : "default" }}>
            <Sparkles size={12} /> Auto Match
          </button>
          <button onClick={onRemove} title="Hapus file ini"
            style={{ width: 32, height: 32, borderRadius: 8, border: `1px solid ${t.line}`, background: t.sub, color: t.red, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
            <X size={13} />
          </button>
        </div>
      </div>

      {!entry.period && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 10px", borderRadius: 8, background: t.amberBg, border: `1px solid ${t.amberBd}`, color: t.amber, fontSize: 11.5, fontWeight: 700, marginBottom: 12 }}>
          <AlertTriangle size={12} /> Periode file belum terdeteksi dari nama file — isi manual di "Periode File" di atas sebelum lanjut.
        </div>
      )}

      {!entry.type && (
        <div style={{ fontSize: 11.5, color: t.mid, padding: "10px 12px", borderRadius: 8, background: t.sub, border: `1px dashed ${t.line}` }}>
          Pilih jenis file (IM3 / 3ID) dulu di atas untuk melanjutkan mapping kolom.
        </div>
      )}

      {!!entry.type && (
        <>
          <div style={{ border: `1px solid ${t.lineH}`, borderRadius: 10, padding: 12, marginBottom: 10, background: t.sub }}>
            <div style={{ fontSize: 10.5, fontWeight: 800, color: t.mid, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 8 }}>
              Kolom di file ini — drag ke kotak target di bawah
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {entry.headers.map((h) => (
                <div key={h} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", h)}
                  style={{ padding: "4px 10px", borderRadius: 999, border: `1px solid ${t.line}`, background: t.card, color: t.hi, fontSize: 11, cursor: "grab", userSelect: "none" }}>
                  {h}
                </div>
              ))}
            </div>
          </div>

          <div style={{ border: `1px dashed ${t.line}`, borderRadius: 10, padding: 12, marginBottom: 12 }}>
            <div style={{ fontSize: 10.5, fontWeight: 800, color: t.mid, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 10 }}>
              Pemetaan Kolom (drop di sini)
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
              {["id", "sp", "vou", "saldo"].map((k) => (
                <div key={k}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); const h = e.dataTransfer.getData("text/plain"); if (h) onMapChange(k, h); }}>
                  <SelectCol t={t} headers={entry.headers} value={entry.mapping[k]} onChange={(v) => onMapChange(k, v)} label={MAP_LABELS[k]} filled={!!entry.mapping[k]} />
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {!!sample.length && (
        <>
          <div style={{ fontSize: 10.5, fontWeight: 800, color: t.mid, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6 }}>
            Contoh data (5 baris pertama)
          </div>
          <div style={{ overflowX: "auto", maxHeight: 200, overflowY: "auto", border: `1px solid ${t.lineH}`, borderRadius: 8 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
              <thead>
                <tr style={{ background: t.sub }}>
                  {entry.headers.map((h) => <Th key={h} t={t}>{h}</Th>)}
                </tr>
              </thead>
              <tbody>
                {sample.map((r, i) => (
                  <tr key={i} style={{ borderTop: `1px solid ${t.lineH}` }}>
                    {entry.headers.map((h) => <Td key={h} t={t}>{String(r[h] ?? "")}</Td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function SelectCol({ t, headers, value, onChange, label, filled }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: t.mid, fontWeight: 700 }}>
      <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
        {filled ? <CheckCircle2 size={11} color={t.green} /> : <span style={{ width: 11, height: 11, borderRadius: 999, border: `1.5px solid ${t.lo}`, display: "inline-block", flexShrink: 0 }} />}
        {label}
      </span>
      <div style={{ position: "relative" }}>
        <select value={value} onChange={(e) => onChange(e.target.value)}
          style={{ width: "100%", height: 34, padding: "0 28px 0 10px", borderRadius: 8, border: `1px solid ${filled ? t.inputBd : t.amberBd}`, background: t.inputBg, color: t.hi, fontSize: 12, fontFamily: FONT, fontWeight: 700, cursor: "pointer", appearance: "none", WebkitAppearance: "none", MozAppearance: "none" }}>
          <option value="">— pilih kolom —</option>
          {headers.map((h) => <option key={h} value={h}>{h}</option>)}
        </select>
        <ChevronDown size={12} color={t.mid} style={{ position: "absolute", right: 9, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }} />
      </div>
    </label>
  );
}

function StatPill({ t, icon, label, value, accent }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 14px", borderRadius: 10, border: `1px solid ${t.line}`, background: t.card }}>
      <span style={{ color: accent || t.mid, display: "flex" }}>{icon}</span>
      <span style={{ fontSize: 11.5, color: t.mid }}>{label}</span>
      <span style={{ fontSize: 14, fontWeight: 800, color: accent || t.hi }}>{value}</span>
    </div>
  );
}

function Th({ t, children, align }) {
  return <th style={{ padding: "9px 12px", textAlign: align || "left", fontSize: 10.5, fontWeight: 800, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3, whiteSpace: "nowrap" }}>{children}</th>;
}
function Td({ t, children, align, bold, color }) {
  return <td style={{ padding: "8px 12px", textAlign: align || "left", fontWeight: bold ? 700 : 400, color: color || t.hi, whiteSpace: "nowrap" }}>{children}</td>;
}
