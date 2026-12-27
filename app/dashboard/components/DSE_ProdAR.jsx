"use client";
/**
 * DSE_ProdAR.jsx — "DSE Prod. & AR"
 *
 * Tab utama "Input Harian": Admin District (role admin_partner_mdi) langsung mengisi
 * produksi harian (SP, Saldo, Voucher) + AR/piutang per Kode DSE miliknya —
 * SATU entry amount per DSE per hari. Nama DSE dan District juga bisa diedit
 * langsung dari sini (ditulis ke mf_dse_database).
 * RLS otomatis membatasi Admin District hanya ke DSE dengan mc = partner_name-nya.
 *
 * Tab "Riwayat": daftar + filter + export dari seluruh input yang tersimpan.
 *
 * Import massal dari Excel tetap tersedia sebagai opsi sekunder (collapsible)
 * di tab Input Harian, untuk backfill data lama — bukan cara utama input.
 *
 * Tabel: mf_dse_prod_ar (unique per tanggal+dse_code, SATU baris per DSE).
 * Responsive: mobile (card), fold-screen, half-window & full-window desktop
 * — breakpoint diukur dari window.innerWidth.
 *
 * UPDATE (permintaan user - "tidak perlu dipisah untuk IM3 dan 3id, kita
 * akan mencatat amount penjualan per dse nya namun tetap perlu dilampirkan
 * untuk ID keduanya"): brand split (IM3/3ID dua baris penjualan per DSE)
 * DIHAPUS SELURUHNYA — kolom "brand" di mf_dse_prod_ar & mf_dse_prod_ar_history
 * sudah di-drop lewat migration, uniqueness sekarang tanggal+dse_code saja.
 * Kode IM3 (dse_code) & 3ID (dse_code_3id) tetap ditampilkan berdampingan sbg
 * identitas (chip kecil di kolom ID — lihat DualIdChips di DseInputRow),
 * bukan lagi sbg 2 baris/section penjualan terpisah.
 *
 * UPDATE (permintaan user - "mengapa belum pindah database dse ini", sama
 * seperti "Mapping Admin District" sebelumnya): tab ke-4 "Database DSE" ditambahkan
 * di sini (isSPM saja) — dulu menu & DashCard TERPISAH di overview dashboard
 * ("Database DSE", render SDP_DseDatabase.jsx lewat view === "dse-database"
 * di page.jsx), sekarang dirender sbg tab di dalam halaman ini juga, supaya
 * semua pengelolaan data DSE (input harian, riwayat, mapping, & database DSE
 * itu sendiri) ada di satu tempat. Logic & tabel di database TIDAK berubah
 * sama sekali, cuma tempatnya di UI.
 */

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import AdminDseSellinCompare from "./AdminDseSellinCompare"; // BARU (permintaan user - upload & bandingkan sellin DSE LANGSUNG di layar Prod & AR ini, bukan menu terpisah)
import supabase from "../../../lib/supabase";
import * as XLSX from "xlsx";
// UPDATE (permintaan user - "animasi berhasilnya apakah bisa sperti
// animasi berhasil di promotor tracking system"): dipakai ULANG PERSIS
// aset Lottie + sound effect yg sama dgn overlay sukses di app/promotor/
// page.jsx ("Berhasil Diajukan") - bukan dibikin ulang dari nol, biar
// konsisten se-sistem.
import lottie from "lottie-web";
import successAnimData from "../../../public/promotor/success-animation.json";
import SDP_DseDatabase from "./SDP_DseDatabase";
import DSE_ControlCenter from "./DSE_ControlCenter";
import ExcelFilter from "./ExcelFilter";
import {
  Upload, FileSpreadsheet, X, Check, AlertTriangle, Loader2, FileDown,
  Search, RefreshCw, ChevronDown, ChevronUp, ChevronRight, ChevronLeft, Wallet, TrendingUp, Calendar, Info,
  Pencil, Save, ListChecks, History, Database, Trash2,
  Users, UserCheck, UserX, Ticket, CircleDollarSign, Clock, Router,
  SlidersHorizontal, Crown, Medal, MapPin, ArrowUpDown, Plus, RotateCcw, Copy, Printer, EyeOff, Eye, Minus, Layers, GitCompare,
  FileImage, FileText, CalendarX, CalendarDays,
} from "lucide-react";

const FONT = `"DM Sans",-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",system-ui,sans-serif`;

// UPDATE (sama konteks - animasi sukses ala Promotor Tracking System):
// helper suara + ikon Lottie DISALIN LANGSUNG dari app/promotor/page.jsx
// (playSuccessTone/SuccessLottieIcon), cuma file sound-nya tetap di-fetch
// dari path public yg sama ("/promotor/success-sound.mp3" - 1 file dipakai
// bersama, ga perlu digandakan ke folder lain).
let _dseSuccessCtx = null;
let _dseSuccessBufferPromise = null;
function playDseSuccessTone() {
  try {
    if (typeof window === "undefined") return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    if (!_dseSuccessCtx) _dseSuccessCtx = new AC();
    if (_dseSuccessCtx.state === "suspended") _dseSuccessCtx.resume().catch(() => {});
    if (!_dseSuccessBufferPromise) {
      _dseSuccessBufferPromise = fetch("/promotor/success-sound.mp3")
        .then((r) => r.arrayBuffer())
        .then((buf) => _dseSuccessCtx.decodeAudioData(buf));
    }
    _dseSuccessBufferPromise.then((buffer) => {
      const src = _dseSuccessCtx.createBufferSource();
      src.buffer = buffer;
      src.loop = false;
      const gain = _dseSuccessCtx.createGain();
      gain.gain.value = 0.9;
      src.connect(gain); gain.connect(_dseSuccessCtx.destination);
      src.start(0);
    }).catch(() => {});
  } catch { /* abaikan */ }
}
function DseSuccessLottieIcon() {
  const hostRef = useRef(null);
  useEffect(() => {
    if (!hostRef.current) return;
    const anim = lottie.loadAnimation({
      container: hostRef.current,
      renderer: "svg",
      loop: false,
      autoplay: true,
      animationData: successAnimData,
    });
    return () => anim.destroy();
  }, []);
  return <div ref={hostRef} style={{ width: 120, height: 120 }} />;
}

const PAGE_SIZE = 50;
const TABLE_BP = 860; // di bawah ini → tampilan card (mobile, fold, layar sempit)
// UPDATE (permintaan user - "tidak perlu dipisah untuk IM3 dan 3ID, cukup
// mencatat amount penjualan per DSE, namun tetap dilampirkan ID keduanya"):
// brand split DIHAPUS — satu entry penjualan per DSE per hari, kode IM3 &
// 3ID cuma ditampilkan berdampingan sbg identitas (lihat DualIdChips di
// DseInputRow). Konstanta BRANDS/BRAND_TOGGLE_OPTIONS/BRAND_META yang dulu
// dipakai utk toggle & tint warna per brand tidak lagi diperlukan.
// Fitur "Import Massal dari Excel" di tab Input Harian disembunyikan dari UI
// (permintaan user) tanpa menghapus kodenya — tinggal set true lagi kalau
// suatu saat perlu dinyalakan.
const SHOW_IMPORT_EXCEL = false;
// UPDATE (permintaan user - "sembunyikan saja lihat detail struktural"):
// toggle "Lihat Detail Struktural (District, Area, Region, Partner)" di tab
// Informasi DSE disembunyikan dari UI (pola sama persis SHOW_IMPORT_EXCEL
// - kodenya tetap ada, tinggal set true lagi kalau suatu saat perlu).
const SHOW_STRUCTURAL_DETAIL_TOGGLE = false;

const fmtID = (n) => Math.round(Number(n) || 0).toLocaleString("id-ID");
// UPDATE (permintaan user - "jika textnya tidak muat untuk Mn Bn, ringkas
// saja menjadi jta atau milyar agar lebih compact"): format Rupiah RINGKAS
// buat kartu ringkasan sempit di mobile - >=1 Milyar -> "X,X M", >=1 Juta
// -> "X,X Jt", di bawah itu tetap angka penuh (fmtID) spt biasa krn masih
// muat & lebih presisi buat nominal kecil.
const fmtCompact = (n) => {
  const v = Math.round(Number(n) || 0);
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toLocaleString("id-ID", { maximumFractionDigits: 1 })} M`;
  if (abs >= 1e6) return `${(v / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 })} Jt`;
  return fmtID(v);
};
const fRaw = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const todayISO = () => new Date().toISOString().slice(0, 10);
// BARU: pecah rentang tanggal jadi array "YYYY-MM-DD" per hari -
// dipakai query mf_dse_prod_ar PER TANGGAL (bukan gte/lte lintas
// banyak hari sekaligus) supaya index tanggal kepake optimal & RLS
// yg berat ga dievaluasi ke hampir seisi tabel.
const datesBetween = (fromISO, toISO) => {
  const out = [];
  let d = new Date(fromISO + "T00:00:00Z");
  const end = new Date(toISO + "T00:00:00Z");
  while (d <= end) {
    out.push(d.toISOString().slice(0, 10));
    d = new Date(d.getTime() + 86400000);
  }
  return out;
};
// BARU: fetch mf_dse_prod_ar PER TANGGAL x per chunk DSE (chunkSize),
// dgn .range() cuma sbg jaga2 kalau 1 hari+1 chunk somehow > pageSize
// baris (jarang kejadian - lebih efisien drpd gte/lte lintas tanggal).
// BARU: helper generik fetch SEMUA baris dari 1 tabel pakai .range()
// pagination - dipakai utk query master DSE (mf_dse_database) di
// export supaya ga kepotong diam2 kalau jumlah DSE > 1000 baris.
const fetchAllPaged = async (buildQuery, pageSize = 1000) => {
  let all = [];
  let from = 0;
  while (true) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error) throw error;
    const batch = data || [];
    all = all.concat(batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return all;
};
const fetchProdArPaged = async (codes, dates, selectCols, chunkSize = 500, pageSize = 1000, concurrency = 6) => {
  const chunks = [];
  for (let i = 0; i < codes.length; i += chunkSize) chunks.push(codes.slice(i, i + chunkSize));
  const tasks = [];
  for (const dt of dates) for (const chunk of chunks) tasks.push({ dt, chunk });
  const results = new Array(tasks.length);
  let nextIdx = 0;
  const runOne = async (dt, chunk) => {
    let from = 0;
    let rows = [];
    while (true) {
      const { data, error } = await supabase.from("mf_dse_prod_ar").select(selectCols)
        .in("dse_code", chunk).eq("tanggal", dt).range(from, from + pageSize - 1);
      if (error) throw error;
      const batch = data || [];
      rows = rows.concat(batch);
      if (batch.length < pageSize) break;
      from += pageSize;
    }
    return rows;
  };
  const worker = async () => {
    while (nextIdx < tasks.length) {
      const myIdx = nextIdx++;
      results[myIdx] = await runOne(tasks[myIdx].dt, tasks[myIdx].chunk);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) || 1 }, () => worker()));
  return results.flat();
};

// BARU (permintaan user - "buat agar untuk ar dse hoa dso dsp semuanya
// bisa di export juga"): fetch+agregasi item piutang (ar_piutang_items,
// dso_piutang_items, atau hoa_piutang_items - generik lewat parameter
// itemsTable/paymentsTable/codeField) PER-KODE, dipaginasi (.range())
// per chunk 500 kode - mencegah limit default 1000 baris Supabase kalau
// 1 chunk kode punya lebih dari 1000 baris item piutang. Return:
// { [code]: { totalPiutang, totalDibayar, lunas, jatuhTempo, keterangan } }
// - sama persis bentuk `arItemsAgg` yg sudah ada, supaya export & tampilan
// layar selalu konsisten.
const fetchPiutangAggByCode = async (itemsTable, paymentsTable, codeField, codes, chunkSize = 500, pageSize = 1000) => {
  const chunks = [];
  for (let i = 0; i < codes.length; i += chunkSize) chunks.push(codes.slice(i, i + chunkSize));
  const agg = {};
  for (const chunk of chunks) {
    let from = 0;
    while (true) {
      const { data, error } = await supabase.from(itemsTable)
        .select(`${codeField}, total, jatuh_tempo, catatan, ${paymentsTable}(nominal, deleted_at)`)
        .in(codeField, chunk).is("deleted_at", null).range(from, from + pageSize - 1);
      if (error) throw error;
      const batch = data || [];
      batch.forEach((it) => {
        const code = it[codeField];
        const a = agg[code] || (agg[code] = { totalPiutang: 0, totalDibayar: 0, unpaid: [] });
        const total = fRaw(it.total);
        const paid = (it[paymentsTable] || []).filter((p) => !p.deleted_at).reduce((s, p) => s + fRaw(p.nominal), 0);
        a.totalPiutang += total;
        a.totalDibayar += paid;
        if (paid < total) a.unpaid.push({ jatuh_tempo: it.jatuh_tempo, catatan: it.catatan });
      });
      if (batch.length < pageSize) break;
      from += pageSize;
    }
  }
  const out = {};
  Object.keys(agg).forEach((code) => {
    const a = agg[code];
    const nearest = a.unpaid.filter((u) => u.jatuh_tempo).sort((x, y) => new Date(x.jatuh_tempo) - new Date(y.jatuh_tempo))[0] || null;
    out[code] = {
      totalPiutang: a.totalPiutang, totalDibayar: a.totalDibayar,
      lunas: a.unpaid.length === 0,
      jatuhTempo: nearest?.jatuh_tempo || "",
      keterangan: nearest?.catatan || "",
    };
  });
  return out;
};
// UPDATE (permintaan user - "saya ingin untuk status active dan vacant ini
// akan tercatat dengan baik hari per harinya, jika semisal pergantiannya
// itu di tanggal 5 dia menjadi vacant maka dari tanggal 1-4 dia itu akan
// tercatat active, namun saat kita view full month, maka akan menampilkan
// last datanya"): status Active/Vacant DULU cuma 1 kolom live di
// mf_dse_database (dse_status) - ganti status = langsung "lupa" status
// lama di tanggal2 sebelumnya. Trigger DB trg_mf_dse_database_log_changes
// (lihat mf_dse_database_history) TERNYATA SUDAH mencatat tiap perubahan
// dse_status (old_value/new_value/changed_at) dari dulu - cuma belum
// dipakai sama sekali di UI. Jadi rekonstruksi "status per tanggal" tanpa
// perlu kolom/tabel baru: untuk tanggal < hari ini, telusuri riwayat
// perubahan status DSE itu, ambil status yg BERLAKU pada tanggal tsb
// (status SEBELUM perubahan kalau tanggalnya sebelum tanggal ganti).
// Mode Daily (tanggal spesifik) pakai ini; mode Full Month tetap pakai
// status LIVE/terkini (dse_status apa adanya) - persis sesuai permintaan
// "full month tampilkan last datanya".
const statusEventDate = (ts) => new Date(ts).toISOString().slice(0, 10);
function resolveStatusAsOf(dseCode, dateStr, statusEvents, liveStatus) {
  // Hari ini (atau tanggal "masa depan" yg ga mungkin dipilih krn nav
  // dibatasi) -> status LIVE apa adanya, ga perlu rekonstruksi riwayat.
  if (!dateStr || dateStr >= todayISO()) return liveStatus;
  const events = statusEvents?.[dseCode];
  if (!events || events.length === 0) return liveStatus; // belum pernah ganti status -> status skrg berlaku dari dulu
  let result = null;
  for (const e of events) {
    if (e.date <= dateStr) result = e.new_value; // events terurut ASC by date
    else break;
  }
  if (result !== null) return result || "";
  // Semua perubahan tercatat terjadi SETELAH tanggal yg diminta -> status
  // pada tanggal itu = status SEBELUM perubahan tercatat paling awal.
  return events[0].old_value || liveStatus;
}
// UPDATE (permintaan user - "khusus bulan oktober perbaiki total dia bisa
// diedit di full month" + "jika november sudah diisi datanya, maka ketika
// yang periode oktober diisi dia ga akan mengubah data informasi dse
// bulan november"): resolver snapshot Informasi DSE (Nama/Status/Join
// Date) PER BULAN, dari index infoPeriodsByDse (lihat deklarasinya) -
// 1) ada snapshot PERSIS utk period yg diminta -> pakai itu apa adanya.
// 2) ga ada -> cari snapshot period TERDEKAT SEBELUM yg diminta (yg
//    terbaru di antara yg lebih lama) -> dipakai sbg NILAI AWAL/REFERENSI
//    (ditampilkan, tapi belum "milik" period ini sampai eksplisit disimpan
//    - lihat handleSaveDse: simpan utk period lama TIDAK pernah menimpa
//    snapshot period yg lebih baru).
// 3) kalau belum py snapshot period SAMA SEKALI (DSE lama dari sblm fitur
//    ini ada) -> fallback ke baris live mf_dse_database apa adanya,
//    PERSIS perilaku lama (backward compatible, ga ada data yg "hilang").
function resolveInfoAsOf(dseCode, period, periodsByDse, liveRow) {
  const rows = periodsByDse?.[dseCode];
  if (!rows || rows.length === 0) {
    return { ds_name: liveRow?.ds_name ?? "", dse_status: liveRow?.dse_status ?? "", join_date: liveRow?.join_date ?? "", source: "live", sourcePeriod: null };
  }
  const exact = rows.find((r) => r.period === period);
  if (exact) return { ds_name: exact.ds_name ?? "", dse_status: exact.dse_status ?? "", join_date: exact.join_date ?? "", source: "period", sourcePeriod: period };
  // rows sudah terurut ASC by period (query .order("period")) -> ambil yg
  // TERAKHIR di antara yg period-nya < yg diminta (paling dekat/baru).
  let prior = null;
  for (const r of rows) { if (r.period < period) prior = r; else break; }
  if (prior) return { ds_name: prior.ds_name ?? "", dse_status: prior.dse_status ?? "", join_date: prior.join_date ?? "", source: "carried", sourcePeriod: prior.period };
  // BUGFIX (laporan user - "pas pengisian di bulan november sudah
  // berubah, tapi di bulan oktobernya juga ikut berubah seperti yg
  // november"): semua snapshot yg ADA justru period-nya LEBIH BARU dari
  // yg diminta (mis. buka Oktober padahal snapshot PERTAMA yg pernah
  // dibuat itu November) - dulu fallback ke `liveRow` di sini, PADAHAL
  // `liveRow` (mf_dse_database) SELALU disinkronkan ke snapshot period
  // paling baru tiap kali disimpan (lihat handleSaveDse - isLatestOrOnly),
  // jadi begitu November disimpan, liveRow ikut keisi nilai November -
  // Oktober yg "ga py snapshot & ga py prior" ikut nampilin nilai
  // November itu via fallback ini, PADAHAL November itu period yg LEBIH
  // BARU, bukan referensi yg relevan buat Oktober (harusnya KOSONG, bukan
  // "nyambung ke masa depan"). liveRow cuma aman dipakai sbg fallback
  // kalau DSE ini BELUM PUNYA snapshot period SAMA SEKALI (rows.length
  // === 0, dicek di awal fungsi) - begitu snapshot period APAPUN sudah
  // mulai ada, liveRow BUKAN LAGI representasi "baseline lama" yg netral,
  // jadi di sini (ada snapshot tapi semuanya lebih baru) harus KOSONG.
  return { ds_name: "", dse_status: "", join_date: "", source: "blank", sourcePeriod: null };
}
// Period (bulan) TERBARU yg SUDAH py snapshot tersimpan utk 1 dse_code -
// dipakai handleSaveDse utk nentuin apakah simpan ke period X ini perlu
// ikut nyinkron ke mf_dse_database (live) juga - CUMA kalau X adalah
// period PALING BARU (atau belum ada period lain sama sekali), BUKAN
// backdated-fill ke bulan yg sudah dilewati period yg lebih baru.
function latestInfoPeriod(dseCode, periodsByDse) {
  const rows = periodsByDse?.[dseCode];
  if (!rows || rows.length === 0) return null;
  return rows.reduce((max, r) => (!max || r.period > max ? r.period : max), null);
}
// UPDATE (permintaan user - "pada status ini akan ada umurnya juga
// otomatis... buat uinya sangat bagus"): badge "umur status" di sebelah pill
// Status - makna beda per status: Active = sejak join_date (lgsg dari
// field, tanpa riwayat), Vacant = sejak PALING BARU di-set Vacant (riwayat
// terakhir), OJT/Interview = sejak PERTAMA KALI di-set OJT (riwayat
// terlama). Pakai statusEvents yg sudah ada (sama persis sumber data dgn
// resolveStatusAsOf di atas) - tidak perlu query baru.
// UPDATE (permintaan user - "paling kecil 1 hari misal diset hari ini
// berarti itungannya 1 Hari"): minimal selalu 1 (bukan 0) - DSE yg BARU
// SAJA diset statusnya hari ini tetap dianggap "1 Hari", bukan "0 Hari"/
// "Hari ini" yg kesannya belum kehitung.
const daysSinceDate = (ymd) => {
  if (!ymd) return null;
  try {
    const ms = new Date(todayISO() + "T00:00:00") - new Date(ymd + "T00:00:00");
    return Math.max(1, Math.floor(ms / 86400000));
  } catch {
    return null;
  }
};
function statusSinceEventDate(events, status, mode) {
  if (!events || !events.length) return null;
  const matches = events.filter((e) => e.new_value === status);
  if (!matches.length) return null;
  return mode === "first" ? matches[0].date : matches[matches.length - 1].date;
}
function statusAgeInfo(dseCode, status, statusEvents, joinDate) {
  let sinceDate = null;
  if (status === "Active") sinceDate = joinDate || null;
  else if (status === "Vacant") sinceDate = statusSinceEventDate(statusEvents?.[dseCode], "Vacant", "last");
  else if (status === "Interview") sinceDate = statusSinceEventDate(statusEvents?.[dseCode], "Interview", "first");
  if (!sinceDate) return null;
  const days = daysSinceDate(sinceDate);
  if (days === null) return null;
  return { days, sinceDate };
}
// Format umur jadi satuan paling enak dibaca (hari -> bulan -> tahun),
// tooltip (title) di badge-nya tetap kasih jumlah hari persis + tanggal
// biar ga kehilangan presisi walau tampilan ringkas.
function humanizeAge(days) {
  if (days === 0) return "Hari ini";
  if (days === 1) return "1 hari";
  if (days < 30) return `${days} hari`;
  if (days < 365) {
    const months = Math.round(days / 30);
    return `${months} bln`;
  }
  const years = Math.floor(days / 365);
  const remMonths = Math.round((days % 365) / 30);
  return remMonths > 0 ? `${years} thn ${remMonths} bln` : `${years} thn`;
}
const emptyEntry = () => ({ qty_sp: 0, nilai_sp: 0, nilai_fwa: 0, qty_saldo: 0, nilai_saldo: 0, qty_voucher: 0, nilai_voucher: 0, ar_piutang: 0, ar_bayar: 0, catatan: "" });
// Format jam:menit lokal dari timestamptz, utk audit trail "Diperbarui HH:mm" per baris
const fmtTime = (iso) => { if (!iso) return ""; try { return new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
const DAY_NAMES = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const MONTH_NAMES = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
// ── Laporan Tunggakan (cetak / HR) ──────────────────────────────────────────
// `computeArAsOf` menghitung status piutang SEBAGAIMANA ADANYA pada tanggal
// cutoff tertentu (akhir bulan terpilih) — bukan cuma snapshot saldo hari
// ini (`outstanding`/mf_dse_prod_ar yg live). Ini penting utk laporan HR:
// "Sisa Tunggakan Akhir Bulan" HARUS mencakup piutang dari bulan2
// sebelumnya yg masih belum lunas (bukan cuma piutang yg DIBUAT bulan ini),
// karena itulah dasar potongan gaji — piutang lama yg belum dibayar tetap
// jadi tanggungan DSE sampai benar2 lunas, terlepas kapan piutang itu
// dibuat. `cutoffISO` = tanggal terakhir bulan terpilih (YYYY-MM-DD);
// `monthISO` ("YYYY-MM") dipakai KHUSUS utk memisahkan "pembayaran yg
// diterima BULAN INI saja" (arus kas periode ini) dari "pembayaran s.d.
// akhir bulan" (dipakai utk hitung sisa kumulatif, bisa termasuk bayar dari
// bulan2 lalu jg).
function endOfMonthISO(monthISO) {
  if (!monthISO) return null;
  const [y, m] = monthISO.split("-").map(Number);
  if (!y || !m) return null;
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
function computeArAsOf(rawItems, cutoffISO, monthISO) {
  const getPayments = (it) => (it.payments || it.ar_piutang_payments || []);
  const inCutoff = (rawItems || []).filter((it) => !cutoffISO || String(it.tanggal_transaksi || "").slice(0, 10) <= cutoffISO);
  const items = inCutoff.map((it) => {
    const allPayments = getPayments(it).slice().sort((a, b) => new Date(a.tanggal_pembayaran) - new Date(b.tanggal_pembayaran) || new Date(a.created_at) - new Date(b.created_at));
    const paymentsAsOf = cutoffISO ? allPayments.filter((p) => String(p.tanggal_pembayaran || "").slice(0, 10) <= cutoffISO) : allPayments;
    const paidAsOf = paymentsAsOf.reduce((s, p) => s + fRaw(p.nominal), 0);
    const belumDibayarAsOf = Math.max(0, fRaw(it.total) - paidAsOf);
    const paymentsInMonth = monthISO ? allPayments.filter((p) => String(p.tanggal_pembayaran || "").slice(0, 7) === monthISO) : paymentsAsOf;
    return { ...it, allPayments, paymentsAsOf, paymentsInMonth, paidAsOf, belumDibayarAsOf, lunasAsOf: belumDibayarAsOf <= 0 };
  }).sort((a, b) => new Date(a.tanggal_transaksi) - new Date(b.tanggal_transaksi));
  const totalUtang = items.reduce((s, it) => s + fRaw(it.total), 0);
  const totalBayarAsOf = items.reduce((s, it) => s + it.paidAsOf, 0);
  const totalBayarPeriod = items.reduce((s, it) => s + it.paymentsInMonth.reduce((ss, p) => ss + fRaw(p.nominal), 0), 0);
  const sisaAkhir = items.reduce((s, it) => s + it.belumDibayarAsOf, 0);
  return { items, totalUtang, totalBayarAsOf, totalBayarPeriod, sisaAkhir };
}
// UPDATE (permintaan user - "pada lebar layar tertentu singkat saja
// penulisan bulannya menjadi 1 Nov 2026 agar tidak keluar batas"):
// versi singkat nama bulan, dipakai di label periode (dseprod-period-
// label) khusus di rentang lebar sempit (lihat fmtDayMonth pemakaiannya)
// supaya teks ga overflow keluar kotak.
const MONTH_NAMES_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
// UPDATE (permintaan user - "seragamkan formatnya menjadi dd mmmm yyyy"):
// dulu hari-nya TANPA leading zero ("1 November 2026") beda sama
// fmtDayMonthFull yg udah dipakai di tempat lain ("01 November 2026") -
// bikin 2 tampilan tanggal bersebelahan (mis. subtitle header popup vs
// label field di bawahnya) keliatan beda format padahal tanggal yg sama.
// pad2 (didefinisikan di bawah, aman dipanggil di sini krn body fungsi
// ini baru jalan saat DIPANGGIL, bukan saat dideklarasikan - sama persis
// alasan fmtDayMonthFull sebelumnya) nyamain semua ke 2-digit.
const fmtLongDate = (iso) => { if (!iso) return ""; const d = new Date(iso + "T00:00:00"); return `${DAY_NAMES[d.getDay()]}, ${pad2(d.getDate())} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`; };
// Dipakai di trigger Periode mode Daily (tanpa nama hari, lbh ringkas & muat
// di lebar box yg sama dgn label bulan "<Bulan> <Tahun>" mode Full Month).
const fmtDayMonth = (iso) => { if (!iso) return ""; const d = new Date(iso + "T00:00:00"); return `${pad2(d.getDate())} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`; };
const fmtDayMonthShort = (iso) => { if (!iso) return ""; const d = new Date(iso + "T00:00:00"); return `${d.getDate()} ${MONTH_NAMES_SHORT[d.getMonth()]} ${d.getFullYear()}`; };
// UPDATE (permintaan user - "buat menjadi 02 november 2026"): pill nav
// tanggal di popup edit DSE (DseInputRow) sempat pakai sistem tier
// otomatis yg nyusut ikut lebar box (lihat popupDateLabelTiers di
// bawah, sekarang sudah ga dipakai lagi utk pill ini) - hasilnya ga
// konsisten/"berubah-ubah" krn ketergantungan pengukuran DOM yg
// rawan race condition pas popup baru mount. User minta format TETAP
// "02 November 2026" (tanggal 2 digit + nama bulan penuh + tahun),
// jadi dibikin fungsi statis - deterministik murni dari tanggalnya,
// ga pernah berubah krn ukuran layar/box.
const fmtDayMonthFull = (iso) => { if (!iso) return ""; const d = new Date(iso + "T00:00:00"); return `${pad2(d.getDate())} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`; };
// UPDATE (permintaan user - "untuk tanggal ini, jika masih muat maka
// panjangkan penulisan bulannya menjadi November, jika tidak muat jadi
// 02 Nov 2026, jika ga muat juga jadi 02 Nov'26, jika tidak muat juga
// jadi 02 Nov saja, tapi untuk semua ukuran tetap ada awalan 0 utk
// tanggal 1 digit/dd" -> "buat transisinya sangat rapi pastikan semua
// ukuran terlihat jelas dan maksimal"): label tanggal mode Daily skrg
// bukan cuma 2 opsi (short/long berdasar isNarrowHeader) tapi 4 TINGKAT
// detail, dipilih otomatis berdasar lebar box AKTUAL yg di-ukur beneran
// (canvas measureText, bukan breakpoint px) - mirip filosofi flexWrap
// otomatis sebelumnya, cuma sekarang levelnya teks bukan layout. Day
// SELALU zero-padded (dd) di semua tingkat.
const pad2 = (n) => String(n).padStart(2, "0");
// UPDATE (permintaan user - "start pencatatan daily itu di bulan
// November 2026 dan bulan bulan kedepannya (bulan start web ini mulai
// berjalan), khusus untuk bulan Oktober itu kan bulan lalu jadi tidak
// memungkinkan untuk kita suruh dia ngisi daily per DSE nya, jadi
// khusus untuk Oktober maka dia hanya perlu melakukan pengisian untuk
// nilai Full Month"): batas bawah mode Daily (tanggal spesifik per hari)
// - bulan sebelum ini (Oktober 2026 & seterusnya ke masa lalu) cuma bisa
// diisi lewat mode Full Month (tetap bebas dipilih bulan apa saja di
// situ), krn ga masuk akal minta data harian retroaktif dari sebelum web
// ini jalan. jumpToDay (dipakai nav prev/next & klik tanggal kalender)
// DIPAKSA ga pernah turun di bawah tanggal ini.
const DAILY_START_DATE = "2026-11-01";
// BARU (permintaan user - "untuk dse prod desember khusus untuk sp,
// tambahkan inputan qty juga jadi jika amountnya diisi maka qty juga
// mandatory diisi"): Qty (pcs) sempat DIHAPUS total dari input penjualan
// (lihat histori komentar di startEdit popup Riwayat) krn dulu ga
// dipakai/membingungkan. Sekarang diminta BALIK LAGI tapi KHUSUS kategori
// SP & KHUSUS mulai periode Desember 2026 ke depan (bukan retroaktif ke
// Nov/Okt yg sudah terlanjur jalan tanpa Qty) - dipakai di renderMoneyTab
// (tampilkan input Qty SP) & handleSaveDse (validasi wajib isi).
const QTY_SP_MANDATORY_START_DATE = "2026-12-01";
const shiftDay = (iso, delta) => {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
function dateLabelTiers(iso) {
  if (!iso) return ["", "", "", ""];
  const d = new Date(iso + "T00:00:00");
  const day = pad2(d.getDate());
  const mLong = MONTH_NAMES[d.getMonth()];
  const mShort = MONTH_NAMES_SHORT[d.getMonth()];
  const year = d.getFullYear();
  const yy = pad2(year % 100);
  return [
    `${day} ${mLong} ${year}`,   // tier 0 (paling detail): "02 November 2026"
    `${day} ${mShort} ${year}`,  // tier 1: "02 Nov 2026"
    `${day} ${mShort}'${yy}`,    // tier 2: "02 Nov'26"
    `${day} ${mShort}`,          // tier 3 (fallback paling ringkas): "02 Nov"
  ];
}

const DAY_NAMES_SHORT = ["M", "S", "S", "R", "K", "J", "S"];
// UPDATE (permintaan user - "buat menjadi 02 november 2026"): pill nav
// tanggal popup edit DSE (periodDateNavInline) DULU punya sistem tingkatan
// fallback sendiri di sini (popupDateLabelTiers) yg menyusut otomatis
// ikut lebar box - dihapus krn ga reliable (lihat komentar di
// fmtDayMonthFull & DseInputRow), diganti format TETAP ("02 November
// 2026", fungsinya fmtDayMonthFull di atas).
// Grid kalender 1 bulan (utk PeriodPicker Excel-style) — sel kosong di awal
// diisi "" (padding sblm tanggal 1 jatuh di hari apa), total selalu kelipatan 7.
const buildMonthGrid = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const numDays = new Date(y, m, 0).getDate();
  const cells = Array(first.getDay()).fill(null);
  for (let d = 1; d <= numDays; d++) cells.push(`${ym}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
};
const shiftMonth = (ym, delta) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

// Kolom di file Excel (import massal, opsional) — header baris 1, longgar
const COLMAP = {
  tanggal: ["tanggal", "date"],
  dse_code: ["kode dse", "id dse", "dse code", "dse_code"],
  brand: ["brand", "merk"],
  qty_sp: ["qty sp", "jumlah sp"],
  nilai_sp: ["nilai sp", "value sp", "omzet sp"],
  nilai_fwa: ["nilai fwa", "value fwa", "omzet fwa"],
  qty_saldo: ["qty saldo", "jumlah saldo"],
  nilai_saldo: ["nilai saldo", "value saldo", "omzet saldo"],
  qty_voucher: ["qty voucher", "jumlah voucher"],
  nilai_voucher: ["nilai voucher", "value voucher", "omzet voucher"],
  ar_piutang: ["ar", "piutang", "ar piutang", "outstanding"],
  catatan: ["catatan", "keterangan", "notes"],
};

function normHeader(h) { return String(h || "").trim().toLowerCase(); }
function findCol(headers, aliases) { return headers.findIndex((h) => aliases.includes(normHeader(h))); }

function excelDateToISO(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") {
    const d = XLSX.SSF?.parse_date_code ? XLSX.SSF.parse_date_code(v) : null;
    if (d) return `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
  }
  const s = String(v).trim();
  const m1 = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m1) return `${m1[1]}-${m1[2].padStart(2, "0")}-${m1[3].padStart(2, "0")}`;
  const m2 = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m2) return `${m2[3]}-${m2[2].padStart(2, "0")}-${m2[1].padStart(2, "0")}`;
  return null;
}

function normBrand(v) {
  const s = String(v || "").trim().toUpperCase();
  if (s === "3ID" || s.includes("3ID") || s.includes("TRI")) return "3ID";
  return "IM3";
}

function parseWorkbook(file, defaultMc) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const wb = XLSX.read(e.target.result, { type: "array", cellDates: false });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
        if (!aoa.length) { resolve({ error: "File kosong." }); return; }
        const headers = aoa[0];
        const col = {};
        for (const key of Object.keys(COLMAP)) col[key] = findCol(headers, COLMAP[key]);
        if (col.tanggal < 0 || col.dse_code < 0) {
          resolve({ error: `Kolom wajib tidak ditemukan. Pastikan ada kolom "Tanggal" dan "Kode DSE" di baris pertama.` });
          return;
        }
        const rows = [];
        const errors = [];
        for (let i = 1; i < aoa.length; i++) {
          const line = aoa[i];
          if (!line || line.every((c) => c === "" || c == null)) continue;
          const dseCode = String(line[col.dse_code] ?? "").trim();
          const tanggal = excelDateToISO(line[col.tanggal]);
          if (!dseCode) { errors.push(`Baris ${i + 1}: Kode DSE kosong.`); continue; }
          if (!tanggal) { errors.push(`Baris ${i + 1}: Tanggal tidak valid.`); continue; }
          rows.push({
            tanggal, dse_code: dseCode, mc: defaultMc || null,
            qty_sp: fRaw(col.qty_sp >= 0 ? line[col.qty_sp] : 0),
            nilai_sp: fRaw(col.nilai_sp >= 0 ? line[col.nilai_sp] : 0),
            nilai_fwa: fRaw(col.nilai_fwa >= 0 ? line[col.nilai_fwa] : 0),
            qty_saldo: fRaw(col.qty_saldo >= 0 ? line[col.qty_saldo] : 0),
            nilai_saldo: fRaw(col.nilai_saldo >= 0 ? line[col.nilai_saldo] : 0),
            qty_voucher: fRaw(col.qty_voucher >= 0 ? line[col.qty_voucher] : 0),
            nilai_voucher: fRaw(col.nilai_voucher >= 0 ? line[col.nilai_voucher] : 0),
            ar_piutang: fRaw(col.ar_piutang >= 0 ? line[col.ar_piutang] : 0),
            catatan: col.catatan >= 0 ? String(line[col.catatan] ?? "").trim() || null : null,
          });
        }
        // BARU (permintaan user - "buat agar log mulai sekarang tersimpan
        // dengan baik untuk trace error"): akar masalah bug "penjualan SP
        // kosong padahal sudah diisi" yg dilaporkan admin Pekanbaru
        // ternyata ada di SINI — kalau header kolom di file Excel ga cocok
        // SAMA PERSIS dgn salah satu alias di COLMAP (mis. "Nilai SP (Rp)"
        // vs alias "nilai sp"), kolom itu dari dulu DIAM-DIAM dianggap 0
        // utk SEMUA baris (lihat `col.nilai_sp >= 0 ? line[...] : 0` di
        // atas) — ga ada error/warning sama sekali ke user. Sekarang
        // kolom opsional yg headernya ga ketemu di file dikumpulkan di
        // `missingCols` supaya UI bisa kasih peringatan jelas SEBELUM
        // disimpan, bukan baru ketahuan belakangan dari data yg hilang.
        const OPTIONAL_VALUE_COLS = ["qty_sp", "nilai_sp", "nilai_fwa", "qty_saldo", "nilai_saldo", "qty_voucher", "nilai_voucher", "ar_piutang"];
        const missingCols = OPTIONAL_VALUE_COLS.filter((k) => col[k] < 0);
        resolve({ rows, errors, totalRows: rows.length, missingCols });
      } catch (err) {
        resolve({ error: err.message || "Gagal membaca file." });
      }
    };
    reader.readAsArrayBuffer(file);
  });
}

// Label Indonesia utk tiap key kolom (dipakai di peringatan "kolom tidak
// ditemukan" & di log error) - lihat COLMAP di atas utk alias headernya.
const COL_LABELS = {
  qty_sp: "Qty SP", nilai_sp: "Nilai SP", nilai_fwa: "Nilai FWA",
  qty_saldo: "Qty Saldo", nilai_saldo: "Nilai Saldo",
  qty_voucher: "Qty Voucher", nilai_voucher: "Nilai Voucher",
  ar_piutang: "AR/Piutang",
};

// BARU (permintaan user - "buat agar log mulai sekarang tersimpan dengan
// baik untuk trace error"): helper umum utk nyatet SEMUA kegagalan simpan
// (bukan cuma ditampilin sekilas via showToast/setErrMsg lalu ilang kalau
// di-refresh) ke tabel permanen `mf_app_error_log`, supaya kalau ada
// laporan "data kosong lagi" kayak kasus Pekanbaru kemarin, ada jejak
// konkret kapan/siapa/kenapa gagal - bukan cuma nebak dari data akhir.
// Best-effort: kalau gagal nulis log-nya sendiri (mis. RLS/jaringan),
// JANGAN sampai bikin alur simpan utama ikut gagal - cukup console.error.
async function logAppError({ module, action, refCode, refDate, context, error, profile }) {
  try {
    await supabase.from("mf_app_error_log").insert({
      user_id: profile?.id || null,
      user_email: profile?.email || null,
      module,
      action,
      ref_code: refCode || null,
      ref_date: refDate || null,
      context: context || null,
      error_message: error?.message || String(error || "") || null,
      error_detail: error ? { code: error.code, details: error.details, hint: error.hint } : null,
    });
  } catch (logErr) {
    console.error("Gagal menulis mf_app_error_log:", logErr, "— error asli:", error);
  }
}

// UPDATE (permintaan user - kirim screenshot loader "Running a command
// on your computer" dari Claude Desktop, minta persis gaya animasinya):
// diganti ke 4 titik tersusun 2x2 yang berdenyut diagonal bergantian
// (kiri-atas + kanan-bawah menyala bersamaan, lalu kanan-atas +
// kiri-bawah, terus berulang) - dipasang sejajar dgn label teks dalam
// satu baris kompak, persis layout referensinya (ikon kiri, teks kanan).
function LoadingBlock({ t, label = "Memuat data…", minHeight = 160 }) {
  // UPDATE (permintaan user - "buat icon loadingnya lebih besar dan
  // center dan animasinya lebih smooth"): titik diperbesar 6px -> 11px,
  // transisi pakai cubic-bezier custom (bukan ease-in-out bawaan) biar
  // gerakannya lebih mengalir/organik, durasi sedikit diperlambat.
  const dotStyle = (delay) => ({ width: 11, height: 11, borderRadius: "50%", background: t.teal, animation: `claudeDotWave 1.6s cubic-bezier(0.45, 0, 0.55, 1) infinite`, animationDelay: delay, willChange: "transform, opacity" });
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight, padding: 28, gap: 14, animation: "loadingFadeIn 0.3s ease-out" }}>
      <div style={{ display: "grid", gridTemplateColumns: "11px 11px", gridTemplateRows: "11px 11px", gap: 6 }}>
        <div style={dotStyle("0s")} />
        <div style={dotStyle("0.8s")} />
        <div style={dotStyle("0.8s")} />
        <div style={dotStyle("0s")} />
      </div>
      <div style={{ fontSize: 13, fontWeight: 600, color: t.mid, letterSpacing: 0.1 }}>{label}</div>
    </div>
  );
}

// UPDATE (permintaan user - "perbaiki UI nya menjadi lebih baik dan
// animasi yang bagus"): toast dulu nongol/ilang MENDADAK (ga ada animasi
// masuk/keluar sama sekali - render langsung muncul statis, unmount
// langsung lenyap), kotak persegi polos nempel ke tepi layar, ikon
// nangkring tanpa wadah. Dipoles total:
//  - Animasi masuk (slide-up + fade + scale lewat keyframe toastSlideIn)
//    DAN animasi keluar yg BENERAN (state `closing` lokal - trigger
//    animasi toastSlideOut dulu, baru panggil onClose SESUDAH animasinya
//    kelar lewat timeout, bukan unmount instan) - berlaku baik toast
//    ilang sendiri (auto-dismiss) MAUPUN diklik tombol X manual.
//  - Progress bar tipis di bagian bawah yg ngecil dari 100% -> 0% selaras
//    persis sama durasi auto-dismiss (4500ms) - user dapat sinyal visual
//    jelas kapan toast bakal ilang, bisa jg jadi alasan utk buru2 baca.
//  - Ikon dibungkus badge lingkaran semi-transparan (bukan nangkring
//    polos), radius card diperbesar (10->14) biar lebih modern, shadow
//    dipertajam + ditambah tint warna sesuai tipe (bukan abu generik),
//    card ga lagi maksain full-width (nempel kiri-kanan layar) - sekarang
//    auto-width (max 420) & selalu nempel kanan, konsisten baik di mobile
//    maupun desktop (dulu di mobile jadi lebar penuh terasa "nutup" layar).
function Toast({ msg, type, onClose }) {
  const [closing, setClosing] = useState(false);
  const handleClose = () => setClosing(true);
  useEffect(() => { const t = setTimeout(handleClose, 4500); return () => clearTimeout(t); }, []);
  useEffect(() => {
    if (!closing) return undefined;
    const t = setTimeout(onClose, 220);
    return () => clearTimeout(t);
  }, [closing, onClose]);
  const bg = type === "error" ? "#DC2626" : type === "warn" ? "#D97706" : "#16A34A";
  return (
    <div style={{ position: "fixed", bottom: 24, right: 24, zIndex: 9999, maxWidth: 420, width: "calc(100% - 48px)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 11, padding: "13px 14px 13px 13px", borderRadius: 14, background: bg, color: "#fff", fontSize: 13.5, fontWeight: 600, fontFamily: FONT, boxShadow: `0 12px 32px -6px ${bg}66, 0 4px 14px rgba(0,0,0,0.22)`, position: "relative", overflow: "hidden", animation: `${closing ? "toastSlideOut" : "toastSlideIn"} 0.22s cubic-bezier(0.2, 0.8, 0.2, 1) forwards` }}>
        <span style={{ width: 26, height: 26, borderRadius: 999, background: "rgba(255,255,255,0.22)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          {type === "error" ? <AlertTriangle size={14} /> : <Check size={14} />}
        </span>
        <span style={{ flex: 1, lineHeight: 1.4 }}>{msg}</span>
        <button onClick={handleClose} style={{ background: "rgba(255,255,255,0.14)", border: "none", borderRadius: 999, width: 22, height: 22, color: "#fff", cursor: "pointer", padding: 0, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <X size={12} />
        </button>
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 2.5, background: "rgba(255,255,255,0.28)" }}>
          <div style={{ height: "100%", background: "rgba(255,255,255,0.85)", animation: closing ? "none" : "toastProgress 4.5s linear forwards" }} />
        </div>
      </div>
      <style>{`
        @keyframes toastSlideIn { from { opacity: 0; transform: translateY(14px) scale(0.96); } to { opacity: 1; transform: translateY(0) scale(1); } }
        @keyframes toastSlideOut { from { opacity: 1; transform: translateY(0) scale(1); } to { opacity: 0; transform: translateY(8px) scale(0.96); } }
        @keyframes toastProgress { from { width: 100%; } to { width: 0%; } }
      `}</style>
    </div>
  );
}

// ── Label field yang enak dibaca utk popup Riwayat (lihat DseHistoryModal) —
// field_name mentah dari mf_dse_database_history (nama kolom DB) dipetakan
// ke label Indonesia yang sama dgn yang dipakai di form Upload Data/Database
// DSE, supaya konsisten.
const HISTORY_FIELD_LABEL = {
  _created: "Dibuat",
  dse_category: "DSE Category",
  dse_code_3id: "DSE Code 3ID",
  mdi: "MDI",
  pt_name: "PT",
  mc: "District",
  branch: "Area",
  region: "Region",
  circle: "Circle",
  dse_status: "Status",
  ds_name: "Nama DSE",
  join_date: "Join Date",
};

// ── Popup Riwayat Perubahan per ID DSE — dibuka dgn klik ID DSE di tab Input
// Harian. Data dari mf_dse_database_history, yang diisi otomatis oleh DB
// trigger trg_mf_dse_database_log_changes tiap kali mf_dse_database
// di-INSERT/UPDATE (baik lewat Upload Data/wizard maupun edit identitas di
// sini) — jadi audit trail-nya menangkap SEMUA jalur perubahan, bukan cuma
// yang lewat UI ini.
// UPDATE (permintaan user - "pastikan semua perubahan tersimpan dengan aman
// dan setiap id memiliki log tersendiri" -> "log nya mulai dari perubahan
// identitas, penjualan masing2, dan juga AR, agar sangat jelas"): popup
// Riwayat skrg gabungin 2 sumber log per dse_code jadi SATU timeline,
// masing2 ditandain badge kategori yg jelas:
//  - IDENTITAS (teal)   <- mf_dse_database_history (udah ada dari dulu, per
//    field diff Nama/Status/Join Date/dll, trigger trg_mf_dse_database_log_changes)
//  - PENJUALAN <brand> (warna brand, lihat BRAND_META) <- mf_dse_prod_ar_history
//    (BARU, trigger trg_mf_dse_prod_ar_log_history di migration
//    "mf_dse_prod_ar_history" - mencatat snapshot nilai SEBELUM tiap kali
//    baris mf_dse_prod_ar di-UPDATE/DELETE: SP/Voucher/Saldo dipisah jelas
//    dari AR/Piutang & Catatan di card yg sama, biar gampang dibaca mana yg
//    penjualan mana yg piutang).
// UPDATE (permintaan user - Admin Area view-only utk DSE Prod & AR): prop
// `readOnly` baru - saat true (Admin Area), tombol edit (pensil) per
// tanggal di tab Penjualan & tombol Hapus (+ kotak "ketik HAPUS") di tab
// Informasi DSE disembunyikan - modal ini jadi murni tampilan riwayat,
// konsisten dgn <DseInputRow readOnly> di popup form induknya.
function DseHistoryModal({ t, dseCode, dse, initialTab, initialMonth, onClose, onBack, readOnly, onInfoPeriodDeleted }) {
  // UPDATE (permintaan user - "riwayat perubahan, ini kita akan rework,
  // per masing masing sub menu, jadi ada Riwayat Informasi DSE, Riwayat
  // Penjualan SP, Riwayat Penjualan Voucher, dan juga Penjualan Saldo,
  // jadi untuk penjualan akan ada semua tanggal bahkan untuk hari yang
  // tidak ada penjualan, namun untuk informasi DSE dia hanya akan
  // menampilkan yang ada riwayatnya namun untuk riwayat ini bisa dihapus
  // namun dia akan konfirmasi dan disuruh ketik HAPUS lagi" + "dan untuk
  // riwayat penjualan juga bisa diedit hari demi harinya langsung" +
  // "buat dengan ui ux terbaik"): popup ini dulu 1 timeline gabungan
  // (identitas + snapshot-sebelum-perubahan penjualan jadi satu list).
  // Sekarang dipecah jadi 4 sub-tab:
  //  - "info"    -> tetap dari mf_dse_database_history (cuma nongol kalau
  //    MEMANG ada riwayat perubahan - _created/ds_name/dse_status).
  //  - "sp"/"voucher"/"saldo" -> BUKAN lagi dari tabel log perubahan
  //    (mf_dse_prod_ar_history, yg cuma nyimpen snapshot SEBELUM
  //    update/delete), tapi LANGSUNG dari mf_dse_prod_ar (data harian
  //    yg sesungguhnya) - jadi SEMUA tanggal yg punya baris tetap
  //    tampil, termasuk yg nilainya 0/belum ada penjualan hari itu.
  //    Tiap baris tanggal di 3 tab ini bisa diedit LANGSUNG (pensil ->
  //    input angka -> Simpan) & bisa dihapus/direset ke 0 (tombol
  //    sampah -> wajib ketik "HAPUS" dulu, krn ini data transaksi nyata).
  const [historyTab, setHistoryTab] = useState(initialTab || "info");
  // UPDATE (permintaan user - "tanggal 1 kan juga terlihat untuk riwayat
  // smua tanggal pada bulan ini, tandai harinya juga buat sangat rapi dan
  // bisa langsung edit, dan disini ada total penjualan bulan ini"): tab
  // Penjualan SP/Voucher/Saldo sekarang nampilin SATU BULAN PENUH (semua
  // tanggal 1..akhir bulan, termasuk yg blm ada baris di DB sama sekali -
  // disintesis jadi 0), bukan cuma baris2 yg kebetulan ada datanya -
  // bulan yg ditampilkan ikut bulan yg lagi aktif di induk (initialMonth),
  // tapi bisa digeser maju/mundur sendiri via historyMonth.
  const [historyMonth, setHistoryMonth] = useState(initialMonth || todayISO().slice(0, 7));
  // UPDATE (permintaan user - "saya ingin lebih rapi dan selalu di
  // scroll ke hari ini"): ref ke container scroll daftar tanggal di tab
  // Penjualan SP/Voucher/Saldo (renderSalesTab) - dipakai useEffect di
  // bawah utk auto-scroll ke baris "Hari Ini" tiap kali tab/bulan
  // riwayat ganti & data selesai dimuat, biar admin ga perlu scroll
  // manual nyari tanggal hari ini tiap buka popup.
  const salesScrollRef = useRef(null);
  const [nameRows, setNameRows] = useState([]);
  const [prodRows, setProdRows] = useState([]);
  // UPDATE (permintaan user - "pada riwayat informasi DSE, kita bisa
  // betul betul hapus informasi dan riwayat di periode tersebut"): dulu
  // snapshot per-bulan (mf_dse_info_periods, fitur edit Full Month
  // pra-November) SAMA SEKALI ga ditampilin di popup Riwayat ini - cuma
  // log perubahan field (mf_dse_database_history) yg kelihatan & bisa
  // dihapus SATU-SATU per entri. Sekarang snapshot per periode dimuat
  // juga & ditampilkan sbg daftar terpisah di atas, tiap periode bisa
  // dihapus TOTAL (snapshot period-nya + semua entri log riwayat yg
  // jatuh di bulan itu) dalam SEKALI aksi, pakai pola konfirmasi "ketik
  // HAPUS" yg sama persis dgn penghapusan lain di popup ini.
  const [infoPeriodRows, setInfoPeriodRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errMsg, setErrMsg] = useState("");
  const [names, setNames] = useState({});

  // Edit-inline 1 baris tanggal pada satu waktu (sp/voucher/saldo).
  const [editTanggal, setEditTanggal] = useState(null);
  const [editDraft, setEditDraft] = useState({ nilai: "0" });
  const [savingTanggal, setSavingTanggal] = useState(null);

  // Konfirmasi hapus (wajib ketik "HAPUS") - dipakai bareng utk hapus
  // baris log identitas (tab Info) MAUPUN reset nilai 1 metric di 1
  // tanggal tertentu (tab SP/Voucher/Saldo) jadi 0.
  const [confirmTarget, setConfirmTarget] = useState(null); // { kind, id?, tanggal?, label }
  const [confirmTyped, setConfirmTyped] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true); setErrMsg("");
      try {
        const [{ data: idData, error: idErr }, { data: prodData, error: prodErr }, { data: periodData, error: periodErr }] = await Promise.all([
          supabase.from("mf_dse_database_history").select("*").eq("dse_code", dseCode).in("field_name", ["ds_name", "_created", "dse_status"]).order("changed_at", { ascending: false }).limit(150),
          supabase.from("mf_dse_prod_ar").select("*").eq("dse_code", dseCode).order("tanggal", { ascending: false }).limit(366),
          supabase.from("mf_dse_info_periods").select("*").eq("dse_code", dseCode).order("period", { ascending: false }),
        ]);
        if (idErr) throw idErr;
        if (prodErr) throw prodErr;
        if (periodErr) throw periodErr;
        if (!alive) return;
        setNameRows(idData || []);
        setProdRows(prodData || []);
        setInfoPeriodRows(periodData || []);
        const ids = Array.from(new Set((idData || []).map((r) => r.changed_by).filter(Boolean)));
        if (ids.length) {
          const { data: profs } = await supabase.from("profiles").select("id, full_name").in("id", ids);
          if (alive) setNames(Object.fromEntries((profs || []).map((p) => [p.id, p.full_name])));
        }
      } catch (e) {
        if (alive) setErrMsg(e.message || "Gagal memuat riwayat.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [dseCode]);

  // UPDATE (permintaan user - "saya ingin lebih rapi dan selalu di
  // scroll ke hari ini"): auto-scroll container daftar tanggal ke baris
  // "Hari Ini" (kalau ada di bulan yg lagi ditampilkan) tiap kali tab
  // riwayat (sp/voucher/saldo) atau bulan diganti, serta begitu loading
  // selesai - dijalankan via requestAnimationFrame biar DOM baris2
  // tanggalnya udah pasti selesai di-render dulu sebelum di-scroll.
  useEffect(() => {
    if (historyTab === "info" || loading) return;
    const raf = requestAnimationFrame(() => {
      const container = salesScrollRef.current;
      const el = container?.querySelector('[data-today="1"]');
      // FIX (permintaan user - "saat penjualan pertama kali dibuka dia
      // kurang scroll kebawah, jadi walau tanggal hari ini sudah tampil,
      // namun masih terpotong ... saya ingin langsung scroll max saat
      // pertama kali tab dibuka"): `scrollIntoView({block:"nearest"})`
      // cuma geser SECUKUPNYA biar baris kelihatan (bisa berhenti pas
      // baris itu masih kepotong separuh di tepi bawah, krn "nearest"
      // ga peduli baris itu kelihatan PENUH atau cuma sebagian). Baris
      // "Hari Ini" SELALU baris PALING BAWAH (tanggal terbaru, ga ada
      // tanggal setelah hari ini), jadi langsung set scrollTop ke
      // scrollHeight (mentok paling bawah) - baris Hari Ini dijamin
      // kelihatan UTUH, bukan cuma "nearest-enough".
      if (container && el) container.scrollTop = container.scrollHeight;
    });
    return () => cancelAnimationFrame(raf);
  }, [historyTab, historyMonth, loading]);

  const HistoryCard = ({ icon, iconColor, iconBg, badgeLabel, badgeColor, badgeBg, title, timeLabel, changedBy, children, onDeleteClick }) => (
    <div style={{ display: "flex", gap: 11, borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, padding: "13px 14px" }}>
      <div style={{ width: 32, height: 32, borderRadius: 10, background: iconBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        {icon}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, marginBottom: 2 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0, flexWrap: "wrap" }}>
            <span style={{ display: "inline-flex", alignItems: "center", padding: "2px 8px", borderRadius: 999, background: badgeBg, fontSize: 10, fontWeight: 800, color: badgeColor, textTransform: "uppercase", letterSpacing: 0.3, flexShrink: 0 }}>{badgeLabel}</span>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: t.hi }}>{title}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
            <span style={{ fontSize: 10.5, color: t.lo, whiteSpace: "nowrap" }}>{timeLabel}</span>
            {/* UPDATE (permintaan user - screenshot popup Riwayat Penjualan
                SP, "ui nya sangat jelek, perbaiki total secara
                keseluruhan ... tombol jelas tidak kekecilan"): SEMUA
                tombol ikon kecil di modal riwayat ini (hapus di kartu
                info, edit+reset di kartu per-tanggal SP/Voucher/Saldo,
                nav bulan) dulu 22-28px - diperbesar jadi 32-38px di
                seluruh modal ini biar target klik/tap jelas & konsisten,
                bukan cuma kotak kecil yg gampang kepencet salah. */}
            {onDeleteClick && (
              <button onClick={onDeleteClick} title="Hapus"
                onMouseEnter={(ev) => { ev.currentTarget.style.background = t.redBg; ev.currentTarget.style.color = t.red; }}
                onMouseLeave={(ev) => { ev.currentTarget.style.background = "transparent"; ev.currentTarget.style.color = t.lo; }}
                style={{ width: 32, height: 32, borderRadius: 9, border: "none", background: "transparent", color: t.lo, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", transition: "background 0.12s, color 0.12s", flexShrink: 0 }}>
                <Trash2 size={15} />
              </button>
            )}
          </div>
        </div>
        {children}
        {changedBy && <div style={{ fontSize: 10.5, color: t.lo, marginTop: 6 }}>oleh {changedBy}</div>}
      </div>
    </div>
  );

  // Kotak konfirmasi "ketik HAPUS" - dirender di BAWAH kartu yg lagi
  // di-hapus, bukan dialog terpisah, biar jelas konteksnya (kartu mana
  // yg mau dihapus) & ga nutupin seluruh popup.
  const ConfirmHapusBox = () => (
    <div style={{ marginTop: 8, padding: 10, borderRadius: 10, background: "rgba(220,38,38,0.08)", border: `1px solid ${t.red}40` }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: t.red, marginBottom: 7 }}>Hapus {confirmTarget.label}? Tindakan ini permanen. Ketik <b>HAPUS</b> untuk konfirmasi.</div>
      <div style={{ display: "flex", gap: 6 }}>
        <input autoFocus value={confirmTyped} onChange={(ev) => setConfirmTyped(ev.target.value)} placeholder="HAPUS"
          style={{ flex: 1, height: 32, padding: "0 10px", borderRadius: 7, border: `1px solid ${t.red}55`, background: t.card, color: t.hi, fontSize: 12.5, fontFamily: FONT, outline: "none", boxSizing: "border-box" }} />
        <button disabled={confirmTyped !== "HAPUS" || deleting} onClick={handleConfirmDelete}
          style={{ height: 32, padding: "0 14px", borderRadius: 7, border: "none", background: confirmTyped === "HAPUS" ? t.red : t.inputBg, color: confirmTyped === "HAPUS" ? "#fff" : t.lo, fontWeight: 700, fontSize: 12, cursor: confirmTyped === "HAPUS" && !deleting ? "pointer" : "default", display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
          {deleting ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />} Hapus
        </button>
        <button onClick={() => { setConfirmTarget(null); setConfirmTyped(""); }} style={{ height: 32, padding: "0 12px", borderRadius: 7, border: "none", background: t.inputBg, color: t.mid, fontWeight: 700, fontSize: 12, cursor: "pointer", flexShrink: 0 }}>Batal</button>
      </div>
    </div>
  );

  const handleConfirmDelete = async () => {
    if (!confirmTarget || confirmTyped !== "HAPUS") return;
    setDeleting(true);
    try {
      if (confirmTarget.kind === "info") {
        const { error } = await supabase.from("mf_dse_database_history").delete().eq("id", confirmTarget.id);
        if (error) throw error;
        setNameRows((rows) => rows.filter((r) => r.id !== confirmTarget.id));
      } else if (confirmTarget.kind === "infoPeriod") {
        // Hapus TOTAL 1 periode (bulan): snapshot-nya sendiri di
        // mf_dse_info_periods, DITAMBAH semua entri log riwayat
        // (mf_dse_database_history, field ds_name/dse_status - BUKAN
        // "_created", itu catatan DSE-nya pertama kali terdaftar, bukan
        // spesifik ke 1 periode, jadi ga ikut kehapus) yg jatuh tempo di
        // bulan periode itu - "betul-betul hapus informasi DAN riwayat
        // di periode tersebut" persis spt diminta, bukan cuma hapus
        // snapshot-nya doang.
        const period = confirmTarget.id; // "YYYY-MM"
        const monthStart = `${period}-01`;
        const [py, pm] = period.split("-").map(Number);
        const nextMonth = new Date(Date.UTC(py, pm, 1)).toISOString().slice(0, 10); // bulan berikutnya, tgl 1
        const { error: eDelPeriod } = await supabase.from("mf_dse_info_periods").delete().eq("dse_code", dseCode).eq("period", period);
        if (eDelPeriod) throw eDelPeriod;
        const { error: eDelLog } = await supabase.from("mf_dse_database_history").delete().eq("dse_code", dseCode).in("field_name", ["ds_name", "dse_status"]).gte("changed_at", monthStart).lt("changed_at", nextMonth);
        if (eDelLog) throw eDelLog;
        setInfoPeriodRows((rows) => rows.filter((r) => r.period !== period));
        setNameRows((rows) => rows.filter((r) => !(r.field_name !== "_created" && r.changed_at >= monthStart && r.changed_at < nextMonth)));
        onInfoPeriodDeleted?.(dseCode, period);
      } else {
        // Reset NILAI metric itu sendiri jadi 0 di tanggal tsb (qty_* TIDAK
        // disentuh lagi, lihat UPDATE di startEdit/saveEdit) - baris
        // mf_dse_prod_ar (& metric lain di tanggal yg sama: AR/Catatan/
        // metric lain) TETAP ada, krn 1 baris = 1 hari gabungan semua jenis.
        const col = confirmTarget.kind === "sp" ? "nilai_sp" : confirmTarget.kind === "fwa" ? "nilai_fwa" : confirmTarget.kind === "voucher" ? "nilai_voucher" : "nilai_saldo";
        // UPDATE (permintaan user - "harusnya kan bisa ditracking di
        // databasenya ... email mana yang melakukan perubahan"): jalur
        // reset-ke-0 ini (tombol Hapus di popup Riwayat) sebelumnya TIDAK
        // ikut nulis uploaded_by sama sekali (beda dari handleSaveDse/
        // handleUpload yg sudah nulis), jadi baris hasil reset ini selalu
        // kehilangan jejak siapa yg melakukannya. Disamakan sekarang.
        const patch = { [col]: 0, uploaded_by: profile?.id || null };
        const { error } = await supabase.from("mf_dse_prod_ar").update(patch).eq("dse_code", dseCode).eq("tanggal", confirmTarget.tanggal);
        if (error) throw error;
        setProdRows((rows) => rows.map((r) => (r.tanggal === confirmTarget.tanggal ? { ...r, ...patch } : r)));
      }
      setConfirmTarget(null);
      setConfirmTyped("");
    } catch (e) {
      setErrMsg(e.message || "Gagal menghapus.");
      logAppError({ module: "DSE_ProdAR", action: `confirmDelete.${confirmTarget?.kind}`, refCode: dseCode, refDate: confirmTarget?.tanggal, context: { confirmTarget }, error: e, profile });
    } finally {
      setDeleting(false);
    }
  };

  // UPDATE (permintaan user - "mengapa ini ada qty, bukannya kita sudah
  // menghilangkannya"): konsep Qty (pcs) udah dihapus dari seluruh input
  // penjualan di aplikasi ini (cuma Nilai/Rp yg diisi admin) - popup
  // riwayat ini msh nyisa field Qty krn blm ikut di-update. Sekarang
  // edit/tampilan di sini CUMA nilai (Rp) - kolom qty_sp/qty_voucher/
  // qty_saldo di DB TETAP ga disentuh (dibiarkan apa adanya, bukan
  // di-reset ke 0) krn itu bukan lagi konsep yg dikelola dari UI manapun.
  const nilaiColOf = (kind) => (kind === "sp" ? "nilai_sp" : kind === "fwa" ? "nilai_fwa" : kind === "voucher" ? "nilai_voucher" : "nilai_saldo");
  const startEdit = (row, kind) => {
    setEditTanggal(row.tanggal);
    setEditDraft({ nilai: String(row[nilaiColOf(kind)] || 0) });
  };
  const saveEdit = async (row, kind) => {
    // UPDATE (permintaan user - lacak email yg melakukan perubahan):
    // jalur edit-inline di popup Riwayat ini (update ATAU insert) dulu
    // TIDAK pernah nulis uploaded_by - disamakan dgn handleSaveDse/
    // handleUpload yg sudah nulis profile?.id.
    const patch = { [nilaiColOf(kind)]: fRaw(editDraft.nilai), uploaded_by: profile?.id || null };
    setSavingTanggal(row.tanggal);
    try {
      const exists = row.__exists !== false;
      if (exists) {
        const { error } = await supabase.from("mf_dse_prod_ar").update(patch).eq("dse_code", dseCode).eq("tanggal", row.tanggal);
        if (error) throw error;
      } else {
        // UPDATE (permintaan user - "tanggal 1 kan juga terlihat ... bisa
        // langsung edit"): tanggal yg blm punya baris SAMA SEKALI di DB
        // (disintesis jadi 0 cuma utk ditampilin) - begitu diisi, insert
        // baris baru dulu (bukan update, krn belum ada barisnya).
        // FIX (bug "null value in column mc ... violates not-null
        // constraint"): insert ini dulu CUMA ngirim dse_code/tanggal/nilai
        // - padahal kolom "mc" (District) di mf_dse_prod_ar itu NOT NULL.
        // Baris baru yg dibuat dari sini (edit-inline di popup Riwayat)
        // jadi selalu gagal insert kalau DSE-nya belum pernah punya baris
        // sama sekali di tabel itu. `dse.mc` (prop DSE lengkap yg udah
        // dikirim ke komponen ini) dipakai sbg sumber District-nya, sama
        // persis kayak insert/upsert mf_dse_prod_ar lain di file ini.
        const { error } = await supabase.from("mf_dse_prod_ar").insert({ dse_code: dseCode, tanggal: row.tanggal, mc: dse?.mc || null, ...patch });
        if (error) throw error;
      }
      setProdRows((rows) => {
        const has = rows.some((r) => r.tanggal === row.tanggal);
        return has ? rows.map((r) => (r.tanggal === row.tanggal ? { ...r, ...patch } : r)) : [...rows, { dse_code: dseCode, tanggal: row.tanggal, ...patch }];
      });
      setEditTanggal(null);
    } catch (e) {
      setErrMsg(e.message || "Gagal menyimpan perubahan.");
      logAppError({ module: "DSE_ProdAR", action: "saveEdit", refCode: dseCode, refDate: row.tanggal, context: { kind, nilai: editDraft.nilai }, error: e, profile });
    } finally {
      setSavingTanggal(null);
    }
  };
  // Bangun daftar SEMUA tanggal 1..akhir bulan utk `historyMonth`,
  // digabung dgn prodRows (yg beneran ada di DB) - tanggal yg blm ada
  // barisnya disintesis jadi baris kosong (__exists:false) supaya tetap
  // kelihatan & bisa langsung diisi, bukan cuma "ngilang" krn 0.
  // UPDATE (permintaan user - "ini sampai dengan tanggal berjalan saja"):
  // bulan BERJALAN (historyMonth === bulan ini) ga perlu nampilin
  // tanggal2 yg BELUM TIBA (3,4,5 Nov dst kalau hari ini msh 2 Nov) -
  // ga ada gunanya nampilin "belum ada penjualan" utk hari yg blm
  // kejadian. Dibatasi sampai `today` kalau historyMonth = bulan
  // berjalan; bulan2 LALU tetap nampilin SEMUA tanggal (1..akhir bulan)
  // krn semuanya udah lewat & valid utk dicek/diedit.
  const monthDayRows = useMemo(() => {
    const [y, m] = historyMonth.split("-").map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const today = todayISO();
    const isCurrentMonth = historyMonth === today.slice(0, 7);
    const lastDay = isCurrentMonth ? Number(today.slice(8, 10)) : daysInMonth;
    const byTanggal = new Map(prodRows.map((r) => [r.tanggal, r]));
    const out = [];
    for (let d = 1; d <= lastDay; d++) {
      const tanggal = `${y}-${pad2(m)}-${pad2(d)}`;
      const row = byTanggal.get(tanggal);
      out.push(row ? { ...row, __exists: true } : { dse_code: dseCode, tanggal, nilai_sp: 0, nilai_fwa: 0, nilai_voucher: 0, nilai_saldo: 0, qty_sp: 0, qty_voucher: 0, qty_saldo: 0, __exists: false });
    }
    return out;
  }, [prodRows, historyMonth, dseCode]);

  // UPDATE (ui ux): tab bar 4 sub-menu, style konsisten dgn sheetTabs di
  // popup edit DSE (DseInputRow) - grid 2x2, ikon+label, aktif = teal.
  const HISTORY_TABS = [
    { k: "info", label: "Informasi DSE", icon: Users },
    { k: "sp", label: "Penjualan SP", icon: SimCardIcon, color: t.red, bg: t.redBg },
    { k: "fwa", label: "Penjualan FWA", icon: Router, color: t.pink, bg: t.pinkBg },
    { k: "voucher", label: "Penjualan Voucher", icon: Ticket, color: t.blue, bg: t.blueBg },
    { k: "saldo", label: "Penjualan Saldo", icon: Wallet, color: t.amber, bg: t.amberBg },
  ];

  const renderSalesTab = (kind, label, color, bg, Icon) => {
    const nilaiCol = nilaiColOf(kind);
    const totalNilai = monthDayRows.reduce((s, r) => s + fRaw(r[nilaiCol]), 0);
    const today = todayISO();
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
        {/* UPDATE (permintaan user - "ada total penjualan bulan ini,
            tergantung section semisal sedang membuka sp, maka total
            penjualan sp November"): kartu ringkasan total Nilai {label}
            utk SELURUH bulan yg lagi ditampilkan, plus navigasi
            maju/mundur bulan (ganti bulan = ganti isi monthDayRows,
            lihat useMemo di atas). */}
        <div style={{ borderRadius: 16, border: `1px solid ${t.line}`, background: bg, padding: "12px 14px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ width: 26, height: 26, borderRadius: 8, background: "rgba(255,255,255,0.65)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: t.shadowSm }}>
              <Icon size={13} color={color} />
            </div>
            <div style={{ fontSize: 10.5, fontWeight: 800, color, textTransform: "uppercase", letterSpacing: 0.3, flex: 1, minWidth: 0 }}>Total Penjualan {label}</div>
          </div>
          <div style={{ fontSize: 19, fontWeight: 800, color: t.hi, fontVariantNumeric: "tabular-nums" }}>Rp {fmtID(totalNilai)}</div>
        </div>

        <div style={{ position: "relative", marginTop: 2 }}>
          <div ref={salesScrollRef} className="noScrollbar" style={{ maxHeight: 375, overflowY: "auto", scrollbarWidth: "none", display: "flex", flexDirection: "column", gap: 9, paddingRight: 2, paddingTop: 2, paddingBottom: 10 }}>
        {monthDayRows.map((row) => {
          const nilai = fRaw(row[nilaiCol]);
          const isEditing = editTanggal === row.tanggal;
          const isSaving = savingTanggal === row.tanggal;
          const isConfirming = confirmTarget?.kind === kind && confirmTarget?.tanggal === row.tanggal;
          const isToday = row.tanggal === today;
          return (
            <div key={row.tanggal} data-today={isToday ? "1" : undefined} style={{ borderRadius: 14, border: `1px solid ${isToday ? color : t.line}`, background: t.card, boxShadow: t.shadowSm, padding: "13px 14px", position: "relative" }}>
              {/* UPDATE (permintaan user - "mengapa icon icon ini tidak
                  center"): container ikon dulu `alignItems:flex-start`
                  (nempel ke atas) - jadi keliatan "ga center" krn
                  kontennya di kanan 2 baris (tanggal + nominal). Diganti
                  `center` biar ikon selalu center vertikal ngikutin
                  TINGGI konten di sebelahnya, baik pas 2 baris (normal)
                  maupun 3+ baris (lagi diedit, ada form). */}
              <div style={{ display: "flex", gap: 11, alignItems: "center" }}>
                <div style={{ width: 32, height: 32, borderRadius: 10, background: bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <Icon size={15} color={color} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: t.hi, whiteSpace: "nowrap" }}>{fmtLongDate(row.tanggal)}</span>
                      {isToday && <span style={{ flexShrink: 0, padding: "1.5px 7px", borderRadius: 999, background: color, color: "#fff", fontSize: 9, fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.3 }}>Hari Ini</span>}
                    </div>
                    {/* UPDATE (permintaan user - "untuk penjualan tidak perlu
                        ada tombol hapus, cukup edit saja, karena mereka
                        tinggal set 0 saja kan lalu save, jadi cukup icon
                        edit yang lebih besar agar lebih rapi"): tombol
                        Hapus (reset ke 0 + popup "ketik HAPUS") dihapus -
                        reset ke 0 udah bisa langsung lewat alur Edit biasa
                        (pensil -> ubah angka jadi 0 -> Simpan), jadi 2
                        tombol terpisah utk 1 tujuan yg sama itu redundan.
                        Tombol Edit yg tersisa diperbesar (32px -> 38px,
                        ikon 14 -> 16) biar proporsional krn sendirian &
                        lebih gampang di-tap. */}
                    {!isEditing && !readOnly && (
                      <div style={{ display: "flex", alignItems: "center", flexShrink: 0 }}>
                        <button onClick={() => startEdit(row, kind)} title="Edit nilai hari ini"
                          onMouseEnter={(ev) => { ev.currentTarget.style.background = bg; ev.currentTarget.style.color = color; }}
                          onMouseLeave={(ev) => { ev.currentTarget.style.background = t.sub; ev.currentTarget.style.color = t.mid; }}
                          style={{ width: 38, height: 38, borderRadius: 10, border: "none", background: t.sub, color: t.mid, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", transition: "background 0.12s, color 0.12s" }}>
                          <Pencil size={16} />
                        </button>
                      </div>
                    )}
                  </div>
                  {isEditing ? (
                    // UPDATE (permintaan user - "perbaiki uinya"): dulu
                    // tombol Simpan/Batal nempel LANGSUNG di bawah input
                    // tanpa jarak/pemisah (keliatan "numpuk" sama field
                    // di atasnya) + Simpan di KIRI (ga konsisten sama
                    // footer popup lain di file ini yg selalu Batal KIRI,
                    // Simpan KANAN). Dipoles: pemisah garis putus2 +
                    // padding atas sebelum baris tombol, urutan dibalik
                    // (Batal kiri sbg aksi sekunder outline, Simpan kanan
                    // sbg aksi utama solid teal) - match 1 bahasa visual
                    // sama footer popup edit DSE/konfirmasi lain.
                    <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 10 }}>
                      <div>
                        <div style={{ fontSize: 9.5, fontWeight: 700, color: t.lo, textTransform: "uppercase", letterSpacing: 0.2, marginBottom: 3 }}>Total Penjualan {label} (Rp)</div>
                        <MoneyInput t={t} value={editDraft.nilai} onChange={(v) => setEditDraft((d) => ({ ...d, nilai: v }))} big prefix="Rp" accent={color} />
                      </div>
                      <div style={{ display: "flex", gap: 8, paddingTop: 10, borderTop: `1px dashed ${t.line}` }}>
                        <button onClick={() => setEditTanggal(null)} disabled={isSaving}
                          style={{ height: 40, padding: "0 16px", borderRadius: 10, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: FONT }}>
                          Batal
                        </button>
                        <button onClick={() => saveEdit(row, kind)} disabled={isSaving}
                          style={{ flex: 1, height: 40, borderRadius: 10, border: "none", background: t.teal, color: "#fff", fontWeight: 700, fontSize: 13, cursor: isSaving ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, opacity: isSaving ? 0.7 : 1, fontFamily: FONT }}>
                          {isSaving ? <Loader2 size={14} className="spin" /> : <Save size={13} />} Simpan
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 3 }}>
                      <span style={{ fontSize: 13, fontWeight: 800, color: nilai > 0 ? t.hi : t.lo, fontVariantNumeric: "tabular-nums" }}>Rp {fmtID(nilai)}</span>
                      {nilai === 0 && <span style={{ fontSize: 10.5, color: t.lo, fontStyle: "italic" }}>belum ada penjualan</span>}
                    </div>
                  )}
                </div>
              </div>
              {isConfirming && <ConfirmHapusBox />}
            </div>
          );
        })}
          </div>
          <div style={{ position: "absolute", top: 0, left: 0, right: 2, height: 14, background: `linear-gradient(${t.sub}, transparent)`, pointerEvents: "none", borderRadius: "14px 14px 0 0" }} />
          <div style={{ position: "absolute", bottom: 0, left: 0, right: 2, height: 14, background: `linear-gradient(transparent, ${t.sub})`, pointerEvents: "none", borderRadius: "0 0 14px 14px" }} />
        </div>
      </div>
    );
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 9700, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ width: "100%", maxWidth: 700, background: t.card, borderRadius: 16, boxShadow: "0 24px 60px rgba(0,0,0,0.4)", overflow: "hidden", display: "flex", flexDirection: "column", maxHeight: "88vh" }}>
        {/* UPDATE (permintaan user - "perbaiki total header ini menjadi
            sangat bagus"): header dipoles total - ikon riwayat skrg
            dibungkus badge kotak bulat warna teal (bukan ikon polos
            ngambang), judul dinaikkan ukurannya (14->16) + letter-spacing
            dikit biar tegas, 2 chip ID (IM3/3ID) diubah dari teks+titik
            polos jadi PILL berwarna (background tint sesuai warna
            masing2 - amber utk IM3, pink utk 3ID) biar lebih "hidup" &
            gampang dibedain sekilas, background header dikasih tint
            teal tipis biar ga flat putih polos sama kaya body popup. */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 18px", borderBottom: `1px solid ${t.line}`, background: t.tealBg, flexShrink: 0 }}>
          {/* UPDATE (permintaan user - "jadi nanti dia bukan berlapis
              namun setelah di riwayat dia bisa back untuk ke menu form
              penjualan"): popup Riwayat ini dulu nongol BERLAPIS di atas
              popup Form Informasi & Penjualan (yg di belakang jadi dim) -
              sekarang popup Form-nya ditutup DULU (cardOpen -> false,
              lihat renderHistoryLink di DseInputRow) pas Riwayat dibuka,
              jadi cuma 1 popup aktif tiap saat (ga numpuk). Tombol panah
              kembali ini manggil onBack - nutup popup Riwayat INI sambil
              buka lagi popup Form-nya (cardOpen -> true kembali). */}
          <button onClick={onBack} title="Kembali ke Form Penjualan" style={{ width: 36, height: 36, borderRadius: 11, border: `1px solid ${t.inputBd}`, background: t.card, color: t.mid, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0, boxShadow: t.shadowSm }}>
            <ChevronLeft size={17} />
          </button>
          <div style={{ width: 38, height: 38, borderRadius: 12, background: t.card, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: t.shadowSm }}>
            <History size={18} color={t.teal} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: t.hi, letterSpacing: -0.1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{dse?.ds_name || "Riwayat Perubahan"}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "2.5px 8px", borderRadius: 999, background: "rgba(217,119,6,0.16)", border: "1px solid rgba(217,119,6,0.32)", fontSize: 10.5, color: "#92400E", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                <span style={{ width: 5, height: 5, borderRadius: 999, background: "#D97706", flexShrink: 0 }} /> {dse?.dse_code || dseCode}
              </span>
              {dse?.dse_code_3id && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "2.5px 8px", borderRadius: 999, background: "rgba(190,24,93,0.15)", border: "1px solid rgba(190,24,93,0.3)", fontSize: 10.5, color: "#9D174D", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                  <span style={{ width: 5, height: 5, borderRadius: 999, background: "#BE185D", flexShrink: 0 }} /> {dse.dse_code_3id}
                </span>
              )}
            </div>
          </div>
          {/* UPDATE (permintaan user - "maksud saya disamping kanan ini
              dan jangan terlalu kecil buat proporsional"): dropdown
              pilih bulan dipindah lagi - kali ini ke DALAM baris header
              itu sendiri, persis di samping kiri tombol close (X), biar
              "di atas" literally sebaris sama judul popup, bukan baris
              terpisah di bawahnya. Ukuran dinaikkan (tinggi 30->36,
              font 11.5->13) biar proporsional sama tombol X di
              sebelahnya & gak keliatan kekecilan. Cuma muncul kalau
              historyTab lagi di salah satu dari 3 tab penjualan (ga
              relevan utk tab Informasi DSE). */}
          {historyTab !== "info" && (() => {
            const activeHt = HISTORY_TABS.find((ht) => ht.k === historyTab);
            const selColor = activeHt?.color || t.teal;
            const today = todayISO();
            return (
              <div style={{ position: "relative", flexShrink: 0 }}>
                <select value={historyMonth} onChange={(e) => setHistoryMonth(e.target.value)} title="Pilih bulan"
                  style={{
                    appearance: "none", WebkitAppearance: "none", MozAppearance: "none",
                    height: 36, padding: "0 32px 0 14px", borderRadius: 10, border: `1px solid ${selColor}33`,
                    background: `${selColor}14`, color: selColor, fontWeight: 800, fontSize: 13, fontFamily: FONT,
                    cursor: "pointer", outline: "none",
                  }}>
                  {Array.from({ length: 12 }, (_, i) => shiftMonth(today.slice(0, 7), -i)).map((ym) => {
                    const [oy, om] = ym.split("-").map(Number);
                    return <option key={ym} value={ym}>{MONTH_NAMES[om - 1]} {oy}</option>;
                  })}
                </select>
                <ChevronDown size={13} color={selColor} style={{ position: "absolute", right: 11, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }} />
              </div>
            );
          })()}
          <button onClick={onClose} style={{ width: 28, height: 28, borderRadius: 999, border: "none", background: t.inputBg, color: t.mid, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><X size={14} /></button>
        </div>
        {/* UPDATE (permintaan user - "ini perbaiki"): tab bar riwayat
            dipoles sama persis pola sheetTabBar di popup edit DSE (lihat
            UPDATE di situ) - badge ikon kotak warna-warni per kategori
            (merah=SP, biru=Voucher, amber=Saldo, teal=Informasi), tombol
            aktif dapet elevation (border warna tegas + shadow warna),
            bukan cuma background tipis spt sebelumnya - biar 2 tab bar
            yg mirip ini (popup edit & popup riwayat) konsisten 1 bahasa
            visual. */}
        <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
          <div style={{ width: 228, flexShrink: 0, borderRight: `1px solid ${t.line}`, background: t.sub, padding: "14px 10px", display: "flex", flexDirection: "column", gap: 7, overflowY: "auto" }}>
            <div style={{ fontSize: 10, color: t.lo, marginBottom: 2, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.3, padding: "0 7px" }}>Kategori</div>
            {HISTORY_TABS.map((ht) => {
              const active = historyTab === ht.k;
              const Icon = ht.icon;
              const tabColor = ht.color || t.teal;
              const tabBg = ht.bg || t.tealBg;
              return (
                <button key={ht.k} onClick={() => { setHistoryTab(ht.k); setEditTanggal(null); setConfirmTarget(null); setConfirmTyped(""); }}
                  style={{
                    position: "relative", overflow: "hidden",
                    display: "flex", alignItems: "center", gap: 9, padding: "10px 10px", borderRadius: 12,
                    border: `1px solid ${active ? `${tabColor}40` : "transparent"}`,
                    background: active ? tabBg : "transparent",
                    boxShadow: active ? `inset 3px 0 0 0 ${tabColor}, 0 3px 10px -4px ${tabColor}70` : "none",
                    color: active ? t.hi : t.mid, fontSize: 13, fontWeight: active ? 700 : 600, cursor: "pointer", fontFamily: FONT,
                    textAlign: "left", width: "100%", transition: "background 0.15s, box-shadow 0.15s, border-color 0.15s",
                  }}>
                  <div style={{ width: 26, height: 26, borderRadius: 8, background: active ? t.card : tabBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: active ? t.shadowSm : "none" }}>
                    <Icon size={13} color={tabColor} />
                  </div>
                  <span style={{ whiteSpace: "nowrap" }}>{ht.label}</span>
                </button>
              );
            })}
          </div>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ overflowY: "auto", background: t.sub, padding: 14, flex: 1 }}>
          {loading ? (
            historyTab === "info" ? (
              <LoadingBlock t={t} label="Memuat riwayat…" minHeight={140} />
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                <div style={{ borderRadius: 16, border: `1px solid ${t.line}`, background: t.sub, padding: "12px 14px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <NumSkeleton t={t} width={26} height={26} />
                    <NumSkeleton t={t} width={130} height={11} />
                  </div>
                  <NumSkeleton t={t} width={140} height={22} />
                </div>
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} style={{ borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, padding: "13px 14px", display: "flex", gap: 11, alignItems: "center" }}>
                    <NumSkeleton t={t} width={32} height={32} />
                    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
                      <NumSkeleton t={t} width="55%" height={13} />
                      <NumSkeleton t={t} width="35%" height={13} />
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : errMsg ? (
            <div style={{ padding: 20, textAlign: "center", color: t.red, fontSize: 12.5 }}>{errMsg}</div>
          ) : historyTab === "info" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* UPDATE (permintaan user - "pada riwayat informasi DSE,
                  kita bisa betul betul hapus informasi dan riwayat di
                  periode tersebut"): bagian BARU ini nampilin snapshot
                  per-bulan (mf_dse_info_periods, dari fitur isi Full
                  Month pra-November) - tiap periode bisa dihapus TOTAL
                  (snapshot + semua log riwayat ds_name/dse_status yg
                  jatuh di bulan itu, lihat handleConfirmDelete kind
                  "infoPeriod") dalam SEKALI klik, pakai konfirmasi "ketik
                  HAPUS" yg sama. Dipisah dari daftar log individual di
                  bawahnya (yg masih bisa dihapus satu-satu spt biasa). */}
              {infoPeriodRows.length > 0 && (
                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 800, color: t.lo, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 8 }}>Data Tersimpan per Periode</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                    {infoPeriodRows.map((r) => {
                      const meta = statusMetaOf(r.dse_status);
                      const [py, pm] = r.period.split("-").map(Number);
                      const periodLabel = `${MONTH_NAMES[pm - 1]} ${py}`;
                      const isConfirmingPeriod = confirmTarget?.kind === "infoPeriod" && confirmTarget?.id === r.period;
                      return (
                        <div key={r.period}>
                          <HistoryCard
                            icon={<Calendar size={15} color={t.teal} />} iconColor={t.teal} iconBg={t.tealBg}
                            badgeLabel="Periode" badgeColor={t.teal} badgeBg={t.tealBg}
                            title={periodLabel} timeLabel={r.updated_at ? fmtTime(r.updated_at) : ""} changedBy={r.updated_by_name || null}
                            onDeleteClick={readOnly ? undefined : () => { setConfirmTarget({ kind: "infoPeriod", id: r.period, label: `seluruh data periode ${periodLabel}` }); setConfirmTyped(""); }}>
                            <div style={{ fontSize: 12.5, color: t.mid, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <span style={{ fontWeight: 700, color: t.hi }}>{r.ds_name || "(nama kosong)"}</span>
                              <span style={{ display: "inline-flex", alignItems: "center", padding: "2px 8px", borderRadius: 999, background: meta.bg, color: meta.color, fontWeight: 700, fontSize: 11 }}>{meta.label}</span>
                              {r.join_date && <span style={{ color: t.lo }}>Join {fmtDayMonth(r.join_date)}</span>}
                            </div>
                          </HistoryCard>
                          {isConfirmingPeriod && <ConfirmHapusBox />}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {nameRows.length === 0 ? (
                infoPeriodRows.length === 0 && <div style={{ padding: 20, textAlign: "center", color: t.mid, fontSize: 12.5 }}>Belum ada riwayat perubahan identitas.</div>
              ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                {nameRows.map((r) => {
                  const by = r.changed_by ? (names[r.changed_by] || "—") : null;
                  const isConfirming = confirmTarget?.kind === "info" && confirmTarget?.id === r.id;
                  let card;
                  if (r.field_name === "_created") {
                    card = (
                      <HistoryCard key={r.id}
                        icon={<Database size={15} color={t.lo} />} iconColor={t.lo} iconBg={t.sub}
                        badgeLabel="Dibuat" badgeColor={t.mid} badgeBg={t.sub}
                        title="Kode DSE didaftarkan" timeLabel={fmtTime(r.changed_at)} changedBy={by}>
                        <div style={{ fontSize: 12, color: t.mid }}>{r.new_value}</div>
                      </HistoryCard>
                    );
                  } else if (r.field_name === "dse_status") {
                    // UPDATE (permintaan user - "perbaiki UI nya"): dulu
                    // badge sebelum/sesudah nampilin VALUE MENTAH dari DB
                    // (r.old_value/r.new_value) langsung - begitu status
                    // "Interview" diganti label tampilannya jadi "OJT"
                    // (lihat STATUS_OPTIONS), riwayat di sini KETINGGALAN
                    // (masih nunjukkin "Interview" mentah, beda sama label
                    // yg kelihatan di mana2 lagi - bikin bingung). Sekarang
                    // SELALU lewat statusMetaOf() (satu-satunya sumber
                    // kebenaran label+warna status), jadi otomatis ikut
                    // kalau labelnya berubah lagi nanti, ga perlu disentuh
                    // manual di 2 tempat.
                    const oldMeta = statusMetaOf(r.old_value);
                    const newMeta = statusMetaOf(r.new_value);
                    card = (
                      <HistoryCard key={r.id}
                        icon={<UserCheck size={15} color={newMeta.color} />} iconColor={newMeta.color} iconBg={newMeta.bg}
                        badgeLabel="Status" badgeColor={newMeta.color} badgeBg={newMeta.bg}
                        title="Status DSE diubah" timeLabel={fmtTime(r.changed_at)} changedBy={by}
                        onDeleteClick={readOnly ? undefined : () => { setConfirmTarget({ kind: "info", id: r.id, label: "entri riwayat status ini" }); setConfirmTyped(""); }}>
                        <div style={{ fontSize: 12.5, color: t.mid, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <span style={{ display: "inline-flex", alignItems: "center", padding: "2px 8px", borderRadius: 999, background: oldMeta.bg, color: oldMeta.color, fontWeight: 700, fontSize: 11 }}>{oldMeta.label}</span>
                          <ChevronRight size={12} color={t.lo} style={{ flexShrink: 0 }} />
                          <span style={{ display: "inline-flex", alignItems: "center", padding: "2px 8px", borderRadius: 999, background: newMeta.bg, color: newMeta.color, fontWeight: 700, fontSize: 11 }}>{newMeta.label}</span>
                        </div>
                      </HistoryCard>
                    );
                  } else {
                    card = (
                      <HistoryCard key={r.id}
                        icon={<UserCheck size={15} color={t.teal} />} iconColor={t.teal} iconBg={t.tealBg}
                        badgeLabel="Nama" badgeColor={t.teal} badgeBg={t.tealBg}
                        title="Nama DSE diubah" timeLabel={fmtTime(r.changed_at)} changedBy={by}
                        onDeleteClick={readOnly ? undefined : () => { setConfirmTarget({ kind: "info", id: r.id, label: "entri riwayat nama ini" }); setConfirmTyped(""); }}>
                        <div style={{ fontSize: 12.5, color: t.mid, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <span style={{ color: t.red, textDecoration: "line-through" }}>{r.old_value || "(kosong)"}</span>
                          <ChevronRight size={12} color={t.lo} style={{ flexShrink: 0 }} />
                          <span style={{ color: t.teal, fontWeight: 700 }}>{r.new_value || "(kosong)"}</span>
                        </div>
                      </HistoryCard>
                    );
                  }
                  return (
                    <div key={r.id}>
                      {card}
                      {isConfirming && <div style={{ marginTop: -3 }}><ConfirmHapusBox /></div>}
                    </div>
                  );
                })}
              </div>
              )}
            </div>
          ) : historyTab === "sp" ? (
            renderSalesTab("sp", "SP", t.red, t.redBg, SimCardIcon)
          ) : historyTab === "fwa" ? (
            renderSalesTab("fwa", "FWA", t.pink, t.pinkBg, Router)
          ) : historyTab === "voucher" ? (
            renderSalesTab("voucher", "Voucher", t.blue, t.blueBg, Ticket)
          ) : (
            renderSalesTab("saldo", "Saldo MOBO", t.amber, t.amberBg, Wallet)
          )}
        </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// UPDATE (permintaan user - "untuk setiap penjualan SP akan menggunakan
// icon kartu sim seperti yang di martahub"): icon kartu SIM custom yg
// sama persis dgn punya app/promotor/page.jsx (dipakai martahub utk
// Claim Penjualan SP) - dipakai gantiin TrendingUp generik di tiap
// StatTile "Penjualan SP"/"SP" di file ini, biar konsisten med 1 brand
// visual lintas halaman.
function SimCardIcon({ size = 16, color }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M6.5 3h8.5l4.5 4.5V20a1 1 0 0 1-1 1h-12a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" stroke={color || "currentColor"} strokeWidth="1.7" strokeLinejoin="round" />
      <rect x="8.3" y="10.2" width="7.4" height="6.3" rx="1.3" stroke={color || "currentColor"} strokeWidth="1.4" />
      <line x1="8.3" y1="13.35" x2="15.7" y2="13.35" stroke={color || "currentColor"} strokeWidth="1.1" />
      <line x1="12" y1="10.2" x2="12" y2="16.5" stroke={color || "currentColor"} strokeWidth="1.1" />
    </svg>
  );
}

// UPDATE (permintaan user - "perbaikin cardnya, warna putih saja, modern
// minimalist"): dari kartu flat abu-abu (background t.sub = sama persis
// warna background halaman, jadi ga "kelihatan" sbg kartu) -> kartu PUTIH
// (t.card) + shadow tipis (t.shadowSm, konsisten dgn kartu tabel di bawahnya)
// + ikon dibungkus chip bulat kecil biar lebih "modern", bukan nempel polos
// di sebelah label.
function NumSkeleton({ width = 52, height = 16, t }) {
  return <span style={{ display: "inline-block", width, height, borderRadius: 5, background: t?.line || "rgba(148,163,184,0.35)", animation: "loadingPulse 1.1s ease-in-out infinite" }} />;
}

function StatTile({ t, icon, label, value, sub }) {
  return (
    <div style={{ flex: "1 1 170px", minWidth: 160, borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, padding: "16px 17px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 11 }}>
        <div style={{ width: 27, height: 27, borderRadius: 8, background: t.sub, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          {icon}
        </div>
        <span style={{ color: t.mid, fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4 }}>{label}</span>
      </div>
      <div style={{ fontSize: 20, fontWeight: 800, color: t.hi, lineHeight: 1.15, letterSpacing: -0.3, fontVariantNumeric: "tabular-nums" }}>{value}</div>
      {sub && <div style={{ fontSize: 11.5, color: t.lo, marginTop: 3, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{sub}</div>}
    </div>
  );
}

// ── Status DSE (Vacant / Interview / Active) ────────────────────────────────
// "" (Belum diisi) dipakai utk ID DSE baru hasil Upload Data yang belum
// pernah diisi status-nya manual (lihat migration mf_dse_database_status_no_default
// — kolom dse_status tidak lagi default "Active" supaya ID baru kelihatan
// kosong dulu, bukan sok-tahu dianggap Active).
const STATUS_OPTIONS = [
  // UPDATE (permintaan user - "buat nama dse, status, dan join date,
  // semuanya menjadi Belum diisi"): dulu label kosong pake tanda
  // pisah kiri-kanan ("— Belum diisi —"), beda gaya sama placeholder
  // Nama DSE/Join Date yg polos "Belum diisi" - disamain teksnya biar
  // konsisten di 3 kolom itu.
  { v: "", label: "Belum diisi", color: "#8A8A96", bg: "rgba(138,138,150,0.10)" },
  { v: "Active", label: "Active", color: "#16A34A", bg: "rgba(22,163,74,0.10)" },
  // UPDATE (permintaan user - "soal status Interview diganti saja
  // dengan OJT, itu merupakan singkatan dari On Job Training namun
  // cukup OJT saja"): cuma LABEL yg ditampilkan diubah - value `v`
  // internal (dipakai utk disimpan ke DB & semua perbandingan
  // `status === "Interview"` di file ini) SENGAJA dibiarkan "Interview"
  // supaya data lama yg udah kesimpen ga perlu migrasi/berubah.
  { v: "Interview", label: "OJT", color: "#D97706", bg: "rgba(217,119,6,0.10)" },
  { v: "Vacant", label: "Vacant", color: "#DC2626", bg: "rgba(220,38,38,0.10)" },
];
const statusMetaOf = (v) => STATUS_OPTIONS.find((s) => s.v === v) || STATUS_OPTIONS[0];
// ── Input angka dgn pemisah ribuan ("1.234.567" saat tidak fokus, angka
// mentah saat sedang diketik) — dipakai utk semua kolom Qty/Rp supaya mudah
// dibaca tanpa harus menghitung nol manual, baik di tabel desktop maupun
// kartu mobile. ────────────────────────────────────────────────────────────
function MoneyInput({ t, value, onChange, align, disabled, accent, big, prefix, liveCommit }) {
  const [editing, setEditing] = useState(false);
  const [raw, setRaw] = useState(""); // raw = digit mentah tanpa separator (dipakai utk hitung/simpan)
  // UPDATE (permintaan user - "pada saat angka dimasukkan langsung ada
  // decimal seperator"): dulu separator ribuan cuma muncul setelah blur,
  // sekarang langsung live saat mengetik juga (format raw dgn fmtID tiap
  // onChange, bukan cuma pas blur) - value yg disimpan/dikirim tetap angka
  // mentah (raw), cuma tampilannya yg diberi titik ribuan.
  const display = editing ? (raw === "" ? "" : fmtID(raw)) : (fRaw(value) ? fmtID(value) : "");
  // UPDATE (permintaan user - "buat desain input penjualan menjadi lebih
  // bagus"): varian "big" opsional (dipakai di renderMoneyTab) - prefix
  // "Rp" terlihat di DALAM kotak input (bukan cuma di label di atasnya),
  // angka ditulis lebih besar/tebal (nilai uang pantas dpt bobot visual
  // lebih), & border/ring warna `accent` (warna tab SP/Voucher/Saldo)
  // saat fokus - supaya kelihatan jelas input mana yg lagi aktif diisi.
  // Tanpa prop baru ini, tampilan lama (dipakai di tempat lain) ga berubah.
  const focused = editing && !disabled;
  const accentColor = accent || t.teal;
  return (
    <div style={{ position: "relative", width: "100%" }}>
      {big && prefix && (
        <span style={{
          position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)",
          fontSize: 15, fontWeight: 700, color: disabled ? t.mid : t.lo, pointerEvents: "none",
        }}>{prefix}</span>
      )}
      <input
        type="text" inputMode="numeric" placeholder="0"
        value={display} readOnly={disabled} disabled={disabled}
        onFocus={() => { if (disabled) return; setEditing(true); setRaw(fRaw(value) ? String(fRaw(value)) : ""); }}
        onChange={(e) => {
          if (disabled) return;
          const nextRaw = e.target.value.replace(/[^\d]/g, "");
          setRaw(nextRaw);
          // BARU (bugfix - "error saat mau melengkapi qty-nya"): field
          // Qty SP (lihat liveCommit di pemanggilnya) harus commit NILAINYA
          // tiap ketikan, bukan nunggu onBlur - validasi wajib-isi di
          // handleSaveDse baca `e.qty_sp` dari state PARENT (entries), yg
          // sebelum ini CUMA di-update pas blur. Kalau admin ngetik lalu
          // LANGSUNG klik tombol Simpan tanpa klik ke elemen lain dulu
          // (blur belum sempat kejadian / urutan event race), state parent
          // masih baca qty_sp lama (0) -> validasi nganggep "belum diisi"
          // & nolak simpan PADAHAL udah diketik. liveCommit bikin tiap
          // ketikan langsung ke-propagate ke state, jadi Simpan SELALU
          // baca angka yg sama persis spt yg kelihatan di layar.
          if (liveCommit) onChange(nextRaw === "" ? 0 : parseInt(nextRaw, 10) || 0);
        }}
        onBlur={() => { if (disabled) return; setEditing(false); onChange(raw === "" ? 0 : parseInt(raw, 10) || 0); }}
        style={{
          width: "100%", height: big ? 48 : 34, padding: big ? `0 14px 0 ${prefix ? 38 : 14}px` : "0 10px",
          borderRadius: big ? 11 : 7,
          border: focused ? `1.5px solid ${accentColor}` : `1px solid ${t.inputBd}`,
          background: disabled ? t.sub : t.inputBg, color: disabled ? t.mid : t.hi,
          fontSize: big ? 18 : 12.5, fontWeight: big ? 800 : 400, fontFamily: FONT, outline: "none", boxSizing: "border-box",
          textAlign: align || "left", cursor: disabled ? "default" : "text",
          fontVariantNumeric: big ? "tabular-nums" : undefined,
          boxShadow: focused ? `0 0 0 3px ${accentColor}22` : "none",
          transition: "border-color 0.15s, box-shadow 0.15s",
        }}
      />
    </div>
  );
}

// ── AR/Piutang — "masukkan nilai bayar, sisa dihitung otomatis" ────────────
// UPDATE (permintaan user - "agar simple dia bisa masukkan nilai bayar jadi
// berkurang aja utang saat ini"): Admin District TIDAK lagi mengetik ulang angka
// tunggakan manual tiap hari. "Utang Saat Ini" ditampilkan read-only (hasil
// SISA tunggakan dari entry terakhir SEBELUM tanggal ini — lihat `prevAr` di
// loadDseAndEntries), lalu admin tinggal masukkan "Bayar". "Sisa Tunggakan"
// dihitung live = max(0, Utang Saat Ini − Bayar), itu yg tersimpan sbg
// ar_piutang hari ini (ar_bayar disimpan terpisah sbg histori pembayaran,
// jadi audit "siapa bayar berapa kapan" tetap bisa ditelusuri lewat tab
// Riwayat, bukan cuma angka sisa akhir).
// ── AR/Piutang — per-transaksi ──────────────────────────────────────────────
// UPDATE (permintaan user - "rebuild AR jadi per-transaksi, bukan 1 saldo
// jalan"): Setiap "Piutang Baru" sekarang jadi TRANSAKSI SENDIRI (ar_piutang_
// items: tanggal, jatuh tempo, total masing2), dengan "Riwayat Pembayaran"
// bertingkat per transaksi (ar_piutang_payments) — bukan lagi 1 saldo global
// yg nambah/berkurang per baris ar_transactions. Pembayaran BISA diedit
// langsung di tempat (bukan cuma lewat baris koreksi baru) — tiap edit
// dicatat edited_by/edited_at utk jejak audit, tapi nilai yg tampil & dipakai
// utk hitung "Belum Dibayar" SELALU nilai terbaru (bukan nilai asli + koreksi
// berlapis).
//
// mf_dse_prod_ar (cache saldo per tanggal yg dibaca StatTiles/kolom Tunggakan
// /export CSV) TETAP disinkronkan persis seperti sebelumnya lewat
// onApplyLedger({ar_piutang, ar_bayar}) + onConfirmSave() — ar_piutang diisi
// TOTAL "belum dibayar" dari SEMUA transaksi piutang milik DSE ini (bukan 1
// transaksi saja), ar_bayar diisi nominal pembayaran HARI INI saja (0 kalau
// aksinya bukan "terima pembayaran baru", misalnya saat buat piutang baru
// atau mengedit pembayaran lama).
//
// ar_transactions (ledger lama, append-only) DIBIARKAN APA ADANYA — tidak ada
// data lama yg dihapus; 2 baris placeholder yg sudah ada sudah dibackfill ke
// ar_piutang_items lewat migration (lihat `ar_piutang_per_transaction`), dan
// ledger lama tetap bisa dilihat read-only lewat "Riwayat Lama (Ledger)".
// Komponen kecil (dipakai berulang di list & detail) - didefinisikan di
// module scope, BUKAN di dalam ArPiutangInput, supaya tidak dibuat ulang
// tiap render (react-hooks/static-components).
function ArStatusPill({ t, lunas }) {
  return (
    <span style={{ fontSize: 10, fontWeight: 800, color: lunas ? t.teal : t.red, background: lunas ? t.tealBg : t.redBg, borderRadius: 6, padding: "3px 8px", display: "flex", alignItems: "center", gap: 3, whiteSpace: "nowrap" }}>
      {lunas && <Check size={9} />} {lunas ? "Lunas" : "Belum Lunas"}
    </span>
  );
}

// ── Laporan Tunggakan siap cetak (HR) ───────────────────────────────────────
// Dibuat utk kebutuhan "akhir bulan tunggakan DSE dipotong dari gaji" -
// bukan cuma export CSV mentah (yg udah ada lewat tombol "Export CSV Bulan
// Ini"), tapi 1 dokumen per DSE yg SIAP dilampirkan ke HR tanpa edit lagi:
// ringkasan Utang/Bayar/Sisa + jejak audit transaksi/pembayaran lengkap
// (tanggal, nominal, catatan, siapa yg mencatat) dalam 1 halaman. Dirender
// sbg komponen murni (nerima `report` hasil computeArAsOf) supaya BISA
// dipakai ulang baik di modal cetak per-DSE (ArCetakLaporanModal) maupun
// cetak massal semua DSE yg masih nunggak (ArCetakBulkModal) - 1 definisi
// tampilan, 2 cara pakai, konsisten persis.
function ArReportDoc({ t, dseCode, dseCode3id, dseName, mc, branch, arMonth, report, generatedByName, generatedAt, pageBreak,
  // UPDATE (permintaan user - AR DSO/DSP & AR HoA pakai "konsep yang sama
  // persis" dgn AR DSE): dokumen cetak/export ini awalnya SELALU bicara
  // soal "DSE" (judul, label ID, grid District/Area) - sekarang generik lwt
  // props di bawah (default = persis tampilan DSE lama, non-breaking).
  // `idLabel`/`nameLabel` ganti teks label kolom identitas, `showDualId`
  // matikan chip ID ganda IM3/3ID (DSO/DSP & HoA cuma 1 kode), `showMc`/
  // `showBranch` matikan kolom District/Area yg ga relevan (DSO/DSP level
  // District sendiri ga perlu nampilin ulang District-nya di 2 tempat,
  // HoA level Area ga ada District tunggal krn 1 Area = banyak District).
  entityNoun = "DSE", idLabel = "ID DSE", nameLabel = "Nama DSE", showDualId = true, showMc = true, showBranch = true,
}) {
  const monthLabel = arMonth ? `${MONTH_NAMES[Number(arMonth.slice(5, 7)) - 1]} ${arMonth.slice(0, 4)}` : "Semua Periode";
  // No. dokumen formal - deterministik dari dseCode+arMonth (BUKAN random),
  // supaya re-cetak dokumen yg sama (mis. krn diminta ulang HR) selalu
  // menghasilkan no. yg identik, bukan nomor baru tiap klik cetak.
  const docSeed = `${dseCode || "DSE"}${arMonth || ""}`.toUpperCase().replace(/[^A-Z0-9]/g, "");
  let docHash = 0;
  for (let i = 0; i < docSeed.length; i++) docHash = (docHash * 31 + docSeed.charCodeAt(i)) >>> 0;
  const docNo = `AR/${(arMonth || "XXXX-XX").replace("-", "")}/${(docHash % 99999).toString().padStart(5, "0")}`;
  // Referensi transaksi (no_transaksi) dari sistem cukup panjang & acak utk
  // dipakai HR sbg nomor bolak-balik di dokumen formal ini - tampilkan versi
  // pendek yg tetap bisa dilacak (6 char terakhir, monospace, sbg "kode
  // ref" bukan ID penuh) ketimbang dump string mentah apa adanya.
  const shortRef = (no) => (no ? no.slice(-6).toUpperCase() : "—");
  const refMono = { fontFamily: "'SF Mono', 'Courier New', monospace", fontSize: 9, color: "#6B7280", letterSpacing: 0.3 };

  const th = { textAlign: "left", padding: "7px 9px", border: "1px solid #D8DEE4", fontSize: 8.5, fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.4, color: "#4A5568", background: "#F1F4F8" };
  const thR = { ...th, textAlign: "right" };
  const td = { padding: "7px 9px", border: "1px solid #E7EBEF", verticalAlign: "top", fontSize: 10 };
  const tdR = { ...td, textAlign: "right", whiteSpace: "nowrap" };
  const label = { fontSize: 8.5, fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.5, color: "#8A94A3" };
  const value = { fontSize: 12, fontWeight: 700, color: "#1A2230", marginTop: 2 };

  return (
    <div style={{ pageBreakAfter: pageBreak ? "always" : "auto", padding: "30px 32px", fontFamily: FONT, color: "#1A2230", background: "#fff", boxSizing: "border-box" }}>
      {/* Letterhead korporat - identitas perusahaan + jenis dokumen, dgn
          no. dokumen formal (bukan ID transaksi mentah) di kanan supaya
          dokumen ini terbaca sbg surat resmi, bukan print-out data biasa. */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", paddingBottom: 14, marginBottom: 4, borderBottom: "3px solid #1A2230" }}>
        {/* FIX (permintaan user - "hilangkan iohnya"): monogram kotak "IOH"
            dihapus, nama perusahaan & subtitle tetap ada. */}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: 0.3 }}>INDOSAT OOREDOO HUTCHISON</div>
            <div style={{ fontSize: 9.5, color: "#6B7280", fontWeight: 600, marginTop: 1 }}>Sales Performance Management — SPM Sumatera · SandraHub</div>
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ ...refMono, fontSize: 10, color: "#1A2230", fontWeight: 700 }}>No. {docNo}</div>
          <div style={{ fontSize: 9, color: "#8A94A3", marginTop: 2 }}>Dicetak {generatedAt} oleh {generatedByName || "-"}</div>
        </div>
      </div>

      <div style={{ textAlign: "center", margin: "18px 0 20px" }}>
        <div style={{ fontSize: 15.5, fontWeight: 800, letterSpacing: 0.4 }}>LAPORAN TUNGGAKAN PIUTANG (AR) {entityNoun.toUpperCase()}</div>
        <div style={{ fontSize: 10.5, color: "#6B7280", marginTop: 3, fontWeight: 600 }}>Periode {monthLabel} — Ringkasan Piutang {entityNoun}</div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: `repeat(${2 + (showMc ? 1 : 0) + (showBranch ? 1 : 0)}, 1fr)`, gap: 14, padding: "12px 16px", background: "#F8F9FB", borderRadius: 10, marginBottom: 18 }}>
        {/* UPDATE (permintaan user - "pada kode dse harusnya id dse dan
            itu harusnya ada dua id yang digunakan"): label "Kode DSE"
            diganti "ID DSE" (konsisten sama istilah yg dipakai di
            tempat lain - ID DSE IM3/3ID), & sekarang nampilin KEDUA id
            (IM3 + 3ID, kalau DSE itu punya keduanya) - dibedain titik
            warna sama persis pola chip ID yg udah ada di seluruh file
            ini (amber=IM3, pink=3ID), bukan cuma 1 kode polos lagi.
            UPDATE (AR DSO/DSP & HoA): `showDualId=false` utk entitas yg
            cuma punya 1 kode (District/Area), chip kedua & warna amber
            di-skip - tampil 1 nilai polos saja. */}
        <div>
          <div style={label}>{idLabel}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 2, marginTop: 2 }}>
            <span style={{ ...value, display: "flex", alignItems: "center", gap: 5 }}>
              {showDualId && <span style={{ width: 6, height: 6, borderRadius: 999, background: "#D97706", flexShrink: 0 }} />} {dseCode}
            </span>
            {showDualId && dseCode3id && (
              <span style={{ ...value, display: "flex", alignItems: "center", gap: 5 }}>
                <span style={{ width: 6, height: 6, borderRadius: 999, background: "#BE185D", flexShrink: 0 }} /> {dseCode3id}
              </span>
            )}
          </div>
        </div>
        <div><div style={label}>{nameLabel}</div><div style={value}>{dseName || "-"}</div></div>
        {showMc && <div><div style={label}>District</div><div style={value}>{mc || "-"}</div></div>}
        {showBranch && <div><div style={label}>Area</div><div style={value}>{branch || "-"}</div></div>}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 10 }}>
        <div style={{ border: "1px solid #D8DEE4", borderRadius: 10, padding: "12px 14px" }}>
          <div style={label}>Total Utang</div>
          <div style={{ fontSize: 9, color: "#8A94A3", marginTop: 1 }}>akumulasi s.d. akhir {monthLabel}</div>
          <div style={{ fontSize: 16, fontWeight: 800, marginTop: 6 }}>Rp {fmtID(report.totalUtang)}</div>
        </div>
        <div style={{ border: "1px solid #D8DEE4", borderRadius: 10, padding: "12px 14px" }}>
          <div style={label}>Total Bayar</div>
          <div style={{ fontSize: 9, color: "#8A94A3", marginTop: 1 }}>diterima {monthLabel}</div>
          <div style={{ fontSize: 16, fontWeight: 800, color: "#1A9E90", marginTop: 6 }}>Rp {fmtID(report.totalBayarPeriod)}</div>
        </div>
        <div style={{ border: "2px solid #B3261E", borderRadius: 10, padding: "12px 14px", background: "#FCEBEA" }}>
          <div style={{ ...label, color: "#B3261E" }}>Sisa Tunggakan Akhir Bulan</div>
          <div style={{ fontSize: 9, color: "#C45650", marginTop: 1 }}>belum dibayar s.d. akhir bulan</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: "#B3261E", marginTop: 6 }}>Rp {fmtID(report.sisaAkhir)}</div>
        </div>
      </div>
      <div style={{ fontSize: 8.5, color: "#8A94A3", marginBottom: 18, lineHeight: 1.5, fontStyle: "italic" }}>
        * &quot;Total Utang&quot; = akumulasi seluruh piutang yg timbul s.d. akhir periode {monthLabel}, TERMASUK piutang dari bulan-bulan sebelumnya yg masih belum lunas. &quot;Sisa Tunggakan Akhir Bulan&quot; = Total Utang dikurangi SELURUH pembayaran yg sudah diterima s.d. akhir periode ini (bukan hanya pembayaran bulan ini saja).
      </div>

      <div style={{ fontSize: 11, fontWeight: 800, marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.3, color: "#1A2230" }}>Rincian Transaksi &amp; Riwayat Pembayaran (Jejak Audit)</div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 10, marginBottom: 8 }}>
        <thead>
          <tr>
            <th style={th}>Tanggal</th>
            <th style={th}>Jenis</th>
            <th style={th}>Keterangan</th>
            <th style={th}>Jatuh Tempo</th>
            <th style={thR}>Nominal</th>
            <th style={thR}>Belum Dibayar</th>
            <th style={th}>Dicatat Oleh</th>
          </tr>
        </thead>
        <tbody>
          {report.items.length === 0 ? (
            <tr><td colSpan={7} style={{ ...td, textAlign: "center", color: "#8A94A3" }}>Tidak ada transaksi piutang pada periode ini.</td></tr>
          ) : report.items.flatMap((it, itIdx) => {
            const zebra = itIdx % 2 === 1 ? { background: "#FAFBFC" } : {};
            const out = [
              <tr key={it.id} style={zebra}>
                <td style={td}>{fmtDayMonth(it.tanggal_transaksi)}</td>
                <td style={{ ...td, fontWeight: 700, color: "#B3261E" }}>Piutang Baru</td>
                <td style={td}>{it.catatan || "-"}</td>
                <td style={td}>{fmtDayMonth(it.jatuh_tempo)}</td>
                <td style={{ ...tdR, fontWeight: 700 }}>Rp {fmtID(it.total)}</td>
                <td style={{ ...tdR, fontWeight: 700, color: it.lunasAsOf ? "#1A9E90" : "#B3261E" }}>Rp {fmtID(it.belumDibayarAsOf)}</td>
                <td style={td}>{it.created_by_name || "-"}</td>
              </tr>,
            ];
            it.paymentsAsOf.forEach((p, pIdx) => {
              out.push(
                <tr key={p.id} style={{ background: zebra.background || "#F3FBF9" }}>
                  <td style={td}>{fmtDayMonth(p.tanggal_pembayaran)}</td>
                  <td style={{ ...td, color: "#1A9E90", fontWeight: 700 }}>{`Pembayaran ke-${pIdx + 1}`}</td>
                  <td style={td}>
                    Pembayaran utk piutang {fmtDayMonth(it.tanggal_transaksi)}
                    {p.no_transaksi ? <span style={{ ...refMono, marginLeft: 6 }}>Ref. {shortRef(p.no_transaksi)}</span> : null}
                    {p.edited_at ? <span style={{ fontStyle: "italic", color: "#8A94A3" }}> (diedit)</span> : null}
                  </td>
                  <td style={td}>—</td>
                  <td style={{ ...tdR, color: "#1A9E90", fontWeight: 700 }}>− Rp {fmtID(p.nominal)}</td>
                  <td style={tdR}>—</td>
                  <td style={td}>{p.created_by_name || "-"}</td>
                </tr>
              );
            });
            return out;
          })}
        </tbody>
      </table>

      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 56, fontSize: 10.5 }}>
        <div style={{ textAlign: "center", width: 190 }}>
          <div style={{ fontWeight: 600, color: "#4A5568" }}>Mengetahui,</div>
          <div style={{ height: 50 }} />
          <div style={{ borderTop: "1px solid #1A2230", paddingTop: 5, fontWeight: 600 }}>( .......................... )</div>
        </div>
        <div style={{ textAlign: "center", width: 190 }}>
          <div style={{ fontWeight: 600, color: "#4A5568" }}>Disetujui,</div>
          <div style={{ height: 50 }} />
          <div style={{ borderTop: "1px solid #1A2230", paddingTop: 5, fontWeight: 600 }}>( .......................... )</div>
        </div>
      </div>
      {/* UPDATE (permintaan user - "Generate by SandraHub (Sales and
          Distribution Sumatera Hub)"): footer sekarang menyertakan
          kepanjangan nama SandraHub. */}
      <div style={{ textAlign: "center", marginTop: 20, fontSize: 8, color: "#B0B8C3" }}>Dokumen ini dihasilkan otomatis oleh SandraHub (Sales and Distribution Sumatera Hub) dan sah tanpa tanda tangan basah untuk keperluan administrasi internal.</div>
    </div>
  );
}

// Modal pratinjau + trigger cetak 1 DSE — ikut konvensi @media print yg
// sudah dipakai di SDP_MappingManager.jsx (sembunyikan semua elemen lain
// lewat visibility:hidden, tampilkan cuma #ar-cetak-laporan) supaya hasil
// cetak bersih tanpa perlu buka tab/window baru (hindari popup blocker).
function ArCetakLaporanModal({ t, dseCode, dseCode3id, dseName, mc, branch, arMonth, report, profile, onClose, entityNoun = "DSE", idLabel = "ID DSE", nameLabel = "Nama DSE", showDualId = true, showMc = true, showBranch = true }) {
  const generatedAt = new Date().toLocaleString("id-ID", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #ar-cetak-laporan, #ar-cetak-laporan * { visibility: visible !important; }
          #ar-cetak-laporan { position: fixed; top: 0; left: 0; width: 100%; }
          .ar-cetak-noprint { display: none !important; }
        }
      `}</style>
      <div style={{ width: "100%", maxWidth: 840, maxHeight: "92vh", overflowY: "auto", borderRadius: 14, background: "#fff", boxShadow: "0 24px 60px rgba(0,0,0,0.4)" }}>
        <div className="ar-cetak-noprint" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 20px", borderBottom: "1px solid #ddd", position: "sticky", top: 0, background: "#fff", zIndex: 1, borderRadius: "14px 14px 0 0" }}>
          <div style={{ fontWeight: 800, fontSize: 14, color: "#111" }}>Pratinjau Laporan Tunggakan — {dseCode}</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={() => window.print()} style={{ display: "flex", alignItems: "center", gap: 6, height: 34, padding: "0 14px", borderRadius: 8, border: "none", background: t.teal, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
              <Printer size={13} /> Cetak
            </button>
            <button type="button" onClick={onClose} style={{ width: 34, height: 34, borderRadius: 8, border: "1px solid #ddd", background: "#fff", color: "#555", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <X size={15} />
            </button>
          </div>
        </div>
        <div id="ar-cetak-laporan">
          <ArReportDoc t={t} dseCode={dseCode} dseCode3id={dseCode3id} dseName={dseName} mc={mc} branch={branch} arMonth={arMonth} report={report} generatedByName={profile?.full_name} generatedAt={generatedAt} pageBreak={false} entityNoun={entityNoun} idLabel={idLabel} nameLabel={nameLabel} showDualId={showDualId} showMc={showMc} showBranch={showBranch} />
        </div>
      </div>
    </div>
  );
}

// Versi massal (permintaan user, opsional) - cetak laporan tunggakan SEMUA
// DSE yg masih punya sisa di akhir bulan terpilih dalam 1 aksi, 1 halaman
// per DSE (pageBreak) - dipakai dari toolbar tab "Riwayat & Laporan" di
// komponen utama (bukan per-baris), karena butuh data SELURUH DSE sekaligus.
function ArCetakBulkModal({ t, arMonth, list, profile, onClose }) {
  const generatedAt = new Date().toLocaleString("id-ID", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #ar-cetak-bulk, #ar-cetak-bulk * { visibility: visible !important; }
          #ar-cetak-bulk { position: fixed; top: 0; left: 0; width: 100%; }
          .ar-cetak-noprint { display: none !important; }
        }
      `}</style>
      <div style={{ width: "100%", maxWidth: 880, maxHeight: "92vh", overflowY: "auto", borderRadius: 14, background: "#fff", boxShadow: "0 24px 60px rgba(0,0,0,0.4)" }}>
        <div className="ar-cetak-noprint" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 20px", borderBottom: "1px solid #ddd", position: "sticky", top: 0, background: "#fff", zIndex: 1, borderRadius: "14px 14px 0 0" }}>
          <div style={{ fontWeight: 800, fontSize: 14, color: "#111" }}>Pratinjau Laporan Tunggakan — {list.length} DSE</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={() => window.print()} style={{ display: "flex", alignItems: "center", gap: 6, height: 34, padding: "0 14px", borderRadius: 8, border: "none", background: t.teal, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
              <Printer size={13} /> Cetak Semua
            </button>
            <button type="button" onClick={onClose} style={{ width: 34, height: 34, borderRadius: 8, border: "1px solid #ddd", background: "#fff", color: "#555", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <X size={15} />
            </button>
          </div>
        </div>
        <div id="ar-cetak-bulk">
          {list.map((row, i) => (
            <ArReportDoc key={row.dseCode} t={t} dseCode={row.dseCode} dseCode3id={row.dseCode3id} dseName={row.dseName} mc={row.mc} branch={row.branch} arMonth={arMonth} report={row.report} generatedByName={profile?.full_name} generatedAt={generatedAt} pageBreak={i < list.length - 1} />
          ))}
        </div>
      </div>
    </div>
  );
}

function ArPiutangInput({ t, dseCode, dseCode3id, dseName, mc, branch, entryDate, arMonth, profile, outstanding, onApplyLedger, onConfirmSave, saving, readOnly, inline,
  // UPDATE (permintaan user - "selanjutnya sama dengan AR nya DSE gunakan
  // konsep yang sama persis untuk DSO/DSP AR dan juga HoA AR"): komponen
  // ini AWALNYA cuma utk piutang per-DSE (table ar_piutang_items/payments,
  // kolom dse_code). Supaya logic (create/bayar/edit/hapus/lunasi/export/
  // close-confirm/dst) PERSIS SAMA & ga dobel-maintain 3x, parameter2 di
  // bawah bikin komponen ini generik per "entitas" - default-nya PERSIS
  // perilaku lama (dipanggil tanpa prop2 ini di semua tempat existing utk
  // AR DSE, jadi 100% non-breaking), dipakai beda cuma di 2 tempat baru
  // (ArDsoInput utk DSO/DSP per District, ArHoaInput utk HoA per Area).
  itemsTable = "ar_piutang_items", paymentsTable = "ar_piutang_payments", codeField = "dse_code", idPrefix = "DSE", entityNoun = "DSE",
}) {
  const [open, setOpen] = useState(!!inline);
  const arMonthLabel = arMonth ? `${MONTH_NAMES[Number(arMonth.slice(5, 7)) - 1]} ${arMonth.slice(0, 4)}` : "";
  // view: "list" (daftar transaksi piutang) | "create" (form Buat Piutang) |
  // "detail" (1 transaksi + riwayat pembayaran) | "legacy" (ledger lama)
  const [view, setView] = useState("list");
  const [items, setItems] = useState([]);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [itemsErr, setItemsErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionErr, setActionErr] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  // UPDATE (permintaan user - "langsung tampilkan detail transaksi piutang
  // maupun pembayaran, buat gampang dimengerti"): Riwayat Pembayaran per
  // item sekarang bisa ditampilkan LANGSUNG di list (expand/collapse per
  // kartu), tanpa wajib masuk ke `view === "detail"` dulu. `expandedIds`
  // = set id item yg sedang expanded di list. Default: kalau total item
  // sedikit (<=2) semuanya expanded otomatis sekali saat pertama kali
  // termuat (nyaman, ga perlu klik apa2); kalau banyak, default collapsed
  // supaya list ga langsung jadi sangat panjang - `autoExpandedRef` jaga
  // ini cuma jalan SEKALI per load, supaya toggle manual user sesudahnya
  // ga ketimpa ulang tiap re-render.
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const autoExpandedRef = useRef(false);
  const toggleExpand = (id) => setExpandedIds((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  // true = tampilkan semua transaksi piutang (abaikan filter bulan); default
  // false supaya list & export mengikuti bulan yg dipilih di picker (arMonth).
  const [showAllMonths] = useState(false);
  // Laporan Tunggakan siap cetak (HR) - lihat ArReportDoc/ArCetakLaporanModal.
  const [showCetak, setShowCetak] = useState(false);
  // UPDATE (permintaan user - "tidak perlu tombol Download Laporan (ada
  // dropdown option PNG/PDF) itu di sebelah kiri tombol x saja"): dropdown
  // kecil di header (gantiin tombol "Cetak Laporan" yg dulu ada di panel
  // Filter Bulan terpisah, skrg panel itu dihapus total) - 2 opsi unduh
  // LANGSUNG (PNG via html2canvas, PDF via pdf-lib yg bungkus PNG itu jadi
  // 1 halaman) tanpa buka dulu modal pratinjau cetak (ArCetakLaporanModal
  // masih ada, dipakai "headless" di sini - dirender TERSEMBUNYI off-screen
  // sebentar cuma buat di-screenshot html2canvas, lalu dilepas lagi).
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [exportRendering, setExportRendering] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const exportCaptureRef = useRef(null);
  // Konfirmasi "Lunasi Sekaligus" (permintaan user - tombol ini bisa
  // terklik tidak sengaja & melunasi SEMUA piutang dalam 1 aksi, dampak
  // finansial nyata ke perhitungan potongan gaji) - wajib klik kedua lewat
  // modal konfirmasi sebelum lunasiSekaligus() benar2 jalan.
  const [showLunasiConfirm, setShowLunasiConfirm] = useState(false);
  // UPDATE (permintaan user - "ada konfirmasi jika belum simpan tapi
  // klik sembarang untuk tutup"): popup AR ini bisa ditutup dgn klik
  // backdrop ATAU tombol X kapan saja, TERMASUK saat ada form yg lagi
  // diisi & belum disimpan (Buat Piutang, edit item, Pembayaran, edit
  // pembayaran) - ketutup = input ilang tanpa peringatan. `showCloseConfirm`
  // +`requestClose()` (lihat di bawah, setelah semua state form yg
  // relevan dideklarasikan) nahan aksi tutup kalau ada perubahan belum
  // disimpan & nanya konfirmasi dulu.
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);

  // form "Buat Piutang"
  const [cTotal, setCTotal] = useState(0);
  const [cJatuhTempo, setCJatuhTempo] = useState("");
  const [cCatatan, setCCatatan] = useState("");
  const [cCatatanErr, setCCatatanErr] = useState(false);

  // form "Pembayaran" (baru)
  const [payOpen, setPayOpen] = useState(false);
  const [payNominal, setPayNominal] = useState(0);
  const [payTanggal, setPayTanggal] = useState(entryDate);
  // UPDATE (permintaan user - "mengapa belum ada input keterangan" + "buat
  // keterangan itu sebagai mandatory baik di pembayaran maupun piutang"):
  // form "Buat Piutang"/edit piutang SUDAH wajib isi Keterangan (cCatatan/
  // editItemCatatan, lihat validasi masing2) - tapi form PEMBAYARAN belum
  // punya field ini sama sekali. Ditambah di sini, pola sama persis
  // (textarea + border merah + pesan error kalau kosong saat Simpan).
  const [payKeterangan, setPayKeterangan] = useState("");
  const [payKeteranganErr, setPayKeteranganErr] = useState(false);

  // form "Bayar Total (Alokasi Otomatis)" - permintaan user: kalau DSE punya
  // 2+ piutang nunggak (misal piutang A 500rb kemarin, piutang B 300rb hari
  // ini) dan bayar LUMP SUM yg nutup lebih dari 1 item sekaligus (cth bayar
  // 600rb), jangan paksa user milih 1 item lalu input manual berkali-kali -
  // sediakan opsi "alokasi otomatis": 1 nominal, sistem yg bagi ke
  // item-item terlama dulu (FIFO by tanggal_transaksi, BUKAN jatuh tempo -
  // beda dari urutan di picker manual yg berdasar urgensi jatuh tempo).
  // Tetap opsional - picker manual per-item di atas tetap ada & tetap jadi
  // default UI (ini cuma shortcut tambahan utk kasus lump-sum ini).
  const [autoPayOpen, setAutoPayOpen] = useState(false);
  const [autoPayNominal, setAutoPayNominal] = useState(0);
  const [autoPayTanggal, setAutoPayTanggal] = useState(entryDate);

  // edit pembayaran langsung (per baris riwayat)
  const [editPayId, setEditPayId] = useState(null);
  const [editNominal, setEditNominal] = useState(0);
  const [editTanggal, setEditTanggal] = useState("");

  // edit item piutang (permintaan user - "pertransactional bisa dihapus
  // ataupun di edit") - item piutang sebelumnya cuma bisa dibuat, ga bisa
  // diubah sama sekali. Reuse pola yg sama dgn edit pembayaran (toggle
  // inline per-item, bukan form terpisah).
  const [editItemOpen, setEditItemOpen] = useState(false);
  const [editItemTotal, setEditItemTotal] = useState(0);
  // BARU (permintaan user - "tambahkan fitur untuk pengeditan tanggal
  // transaksi yang sudah diinputnya"): dulu form edit item cuma bisa ubah
  // Jumlah/Jatuh Tempo/Catatan, tanggal_transaksi (tanggal "Piutang Baru"
  // diinput) cuma tampil read-only. Sekarang ikut bisa diedit, sama pola
  // dgn editTanggal di form edit pembayaran (startEditPayment) di atas.
  const [editItemTanggal, setEditItemTanggal] = useState("");
  const [editItemJatuhTempo, setEditItemJatuhTempo] = useState("");
  const [editItemCatatan, setEditItemCatatan] = useState("");

  // UPDATE (lanjutan "ada konfirmasi jika belum simpan..."): dianggap ada
  // perubahan belum disimpan kalau SALAH SATU form berikut lagi terbuka
  // dgn isian non-default - form "Buat Piutang" (cTotal/cCatatan terisi),
  // form "Pembayaran" (payNominal/payKeterangan terisi), ATAU sedang
  // dalam mode edit (editItemOpen/editPayId, dianggap selalu "berisiko"
  // krn bisa ada perubahan yg belum di-"Simpan"). `requestClose` dipanggil
  // gantiin `setOpen(false)` langsung di backdrop/tombol X.
  const hasUnsavedChanges = (
    (view === "create" && (fRaw(cTotal) > 0 || cCatatan.trim() !== "")) ||
    (payOpen && (fRaw(payNominal) > 0 || payKeterangan.trim() !== "")) ||
    editItemOpen ||
    editPayId !== null
  );
  const requestClose = () => {
    if (hasUnsavedChanges) { setShowCloseConfirm(true); return; }
    setOpen(false);
  };
  const discardAndClose = () => {
    setShowCloseConfirm(false);
    setPayOpen(false);
    setEditItemOpen(false);
    setEditPayId(null);
    setOpen(false);
  };

  // Konfirmasi hapus (item piutang ATAU 1 pembayaran) - soft-delete (lihat
  // migration `ar_piutang_soft_delete`): data TIDAK hilang dari DB (tetap
  // ada jejak audit "ini pernah diinput lalu dihapus", relevan krn data ini
  // jadi dasar potongan gaji/laporan HR formal), cuma disaring dari
  // tampilan/agregat lewat `deleted_at`. Tombol Hapus bukan trash-icon
  // polos yg bisa misklik - wajib lewat modal konfirmasi ini dulu (pola
  // sama dgn showLunasiConfirm di bawah).
  const [deleteTarget, setDeleteTarget] = useState(null); // { kind: "item"|"payment", item, payment? }

  const [legacyRows, setLegacyRows] = useState([]);
  const [legacyLoading, setLegacyLoading] = useState(false);

  const labelStyle = { fontSize: 9.5, color: t.lo, marginBottom: 2, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.2 };
  const defaultJatuhTempo = () => { try { const d = new Date((entryDate || new Date().toISOString().slice(0, 10)) + "T00:00:00"); d.setDate(d.getDate() + 30); return d.toISOString().slice(0, 10); } catch { return ""; } };

  // 1 transaksi piutang + riwayat pembayarannya -> { ...item, payments, paid, belumDibayar, lunas }
  const withComputed = (row) => {
    // Soft-delete (lihat migration `ar_piutang_soft_delete`): pembayaran yg
    // sudah di-"Hapus" tetap ADA di tabel (deleted_at terisi) utk jejak
    // audit, tapi disaring di sini supaya ga ikut kehitung di
    // paid/belumDibayar/Riwayat Pembayaran - sama persis spt filter
    // `.is("deleted_at", null)` di level query utk item (lihat loadItems
    // dkk), cuma utk payments disaring di JS krn dia nested select.
    const payments = (row[paymentsTable] || []).filter((p) => !p.deleted_at).slice().sort((a, b) => new Date(a.tanggal_pembayaran) - new Date(b.tanggal_pembayaran) || new Date(a.created_at) - new Date(b.created_at));
    const paid = payments.reduce((s, p) => s + fRaw(p.nominal), 0);
    const belumDibayar = Math.max(0, fRaw(row.total) - paid);
    return { ...row, payments, paid, belumDibayar, lunas: belumDibayar <= 0 };
  };

  const loadItems = useCallback(async () => {
    if (!dseCode) return;
    setItemsLoading(true);
    setItemsErr("");
    try {
      const { data, error } = await supabase.from(itemsTable).select(`*, ${paymentsTable}(*)`).eq(codeField, dseCode).is("deleted_at", null).order("tanggal_transaksi", { ascending: false }).order("created_at", { ascending: false });
      if (error) throw error;
      setItems((data || []).map(withComputed));
    } catch (err) {
      setItemsErr(err.message || "Gagal memuat daftar piutang.");
    } finally {
      setItemsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- itemsTable/paymentsTable/codeField cuma konstanta string yg dikirim parent per tab (ga pernah berubah selama 1 instance komponen ini hidup), withComputed fungsi murni yg didefinisikan ulang tiap render tapi stabil secara perilaku - masukin smua ke deps cuma bikin loadItems() re-create tiap render tanpa manfaat.
  }, [dseCode]);

  useEffect(() => { if (open || !inline) loadItems(); }, [open, inline, loadItems]);

  // Auto-expand sekali di awal kalau item sedikit (<=2) - lihat komentar
  // `expandedIds` di atas.
  useEffect(() => {
    if (!autoExpandedRef.current && items.length > 0) {
      autoExpandedRef.current = true;
      if (items.length <= 2) setExpandedIds(new Set(items.map((it) => it.id)));
    }
  }, [items]);

  const loadLegacy = async () => {
    setView("legacy");
    setLegacyLoading(true);
    try {
      const { data, error } = codeField === "dse_code"
        ? await supabase.from("ar_transactions").select("*").eq("dse_code", dseCode).order("created_at", { ascending: false }).limit(100)
        : { data: [], error: null }; // ledger lama CUMA ada utk DSE
      if (error) throw error;
      setLegacyRows(data || []);
    } catch (err) {
      setLegacyRows([]);
    } finally {
      setLegacyLoading(false);
    }
  };

  // Sinkronkan mf_dse_prod_ar: ar_piutang = total belum-dibayar SEMUA
  // transaksi piutang DSE ini (bukan cuma 1 transaksi), ar_bayar = nominal
  // pembayaran hari ini (0 kalau bukan aksi "terima pembayaran baru").
  const syncLedger = async (freshItems, bayarHariIni) => {
    const totalOutstanding = freshItems.reduce((s, it) => s + it.belumDibayar, 0);
    onApplyLedger({ ar_piutang: totalOutstanding, ar_bayar: fRaw(bayarHariIni) });
    const ok = await onConfirmSave();
    if (ok === false) throw new Error("Gagal menyinkronkan saldo ke mf_dse_prod_ar.");
  };

  const openList = () => { setOpen(true); setView("list"); setActionErr(""); };
  const openCreate = () => { setCTotal(0); setCJatuhTempo(defaultJatuhTempo()); setCCatatan(""); setCCatatanErr(false); setActionErr(""); setView("create"); };
  const openDetail = (item) => { setSelectedId(item.id); setPayOpen(false); setEditPayId(null); setActionErr(""); setView("detail"); };

  // Entry point "Bayar" dari LIST (bukan dari dalam detail 1 item) -
  // permintaan user: "user pilih manual, buat dengan UI UX yang luar biasa
  // baik" - alokasi pembayaran TETAP manual (bukan auto-FIFO jatuh tempo),
  // tapi beri visibilitas semua item belum lunas SEBELUM user masuk ke form
  // bayar 1 item, supaya pilihannya informed. Kalau cuma 1 item belum lunas,
  // skip picker (ga ada pilihan nyata utk dibuat) - langsung ke form bayar
  // item itu, sama seperti behavior lama.
  const openPayEntry = () => {
    const unpaid = items.filter((it) => !it.lunas);
    if (unpaid.length === 0) return;
    if (unpaid.length === 1) {
      openDetail(unpaid[0]);
      setPayNominal(0);
      setPayTanggal(entryDate);
      setPayKeterangan("");
      setPayKeteranganErr(false);
      setPayOpen(true);
      return;
    }
    setActionErr("");
    setView("pay-picker");
  };

  // Dipilih dari picker -> lanjut ke form bayar item itu (reuse detailView +
  // confirmPayment yg sudah ada, picker cuma nambah 1 langkah SEBELUM-nya).
  const choosePayItem = (item) => {
    setSelectedId(item.id);
    setEditPayId(null);
    setActionErr("");
    setPayNominal(0);
    setPayTanggal(entryDate);
    setPayKeterangan("");
    setPayKeteranganErr(false);
    setPayOpen(true);
    setView("detail");
  };

  const selectedItem = items.find((it) => it.id === selectedId) || null;
  const unpaidItemsSorted = items.filter((it) => !it.lunas).slice().sort((a, b) => new Date(a.jatuh_tempo || "9999-12-31") - new Date(b.jatuh_tempo || "9999-12-31"));

  // Urutan KHUSUS utk alokasi otomatis: piutang TERTUA (tanggal_transaksi
  // paling awal) dilunasi duluan - ini yg dimaksud user dgn "diukur dari
  // age terakhir" (piutang a dibuat duluan, piutang b besoknya -> bayar
  // gabungan nutup piutang a dulu). Sengaja beda dari unpaidItemsSorted
  // (yg berdasar jatuh tempo, dipakai picker manual) karena tujuannya beda:
  // picker manual = bantu user lihat urgensi; alokasi otomatis = tiru
  // FIFO pelunasan utang yg wajar scr akuntansi (debt umur paling tua
  // duluan).
  const unpaidItemsByAge = items.filter((it) => !it.lunas).slice().sort((a, b) => new Date(a.tanggal_transaksi || "9999-12-31") - new Date(b.tanggal_transaksi || "9999-12-31"));

  // Preview alokasi: given 1 nominal lump-sum, bagi habis ke
  // unpaidItemsByAge (tertua dulu) pakai Math.min(sisa, belumDibayar) per
  // item - item yg alokasinya 0 (nominal sudah habis sebelum sampai ke
  // item itu) tetap masuk list (ditampilkan tapi alokasi Rp 0) supaya user
  // bisa lihat mana yg KETINGGALAN kalau nominal kurang.
  const buildAutoAllocationPreview = (nominal) => {
    let sisa = fRaw(nominal);
    const alokasi = [];
    for (const it of unpaidItemsByAge) {
      const bagian = sisa > 0 ? Math.min(sisa, it.belumDibayar) : 0;
      sisa -= bagian;
      alokasi.push({ item: it, bagian });
    }
    return { alokasi, sisaTidakTerpakai: Math.max(0, sisa) };
  };
  const autoAllocationPreview = buildAutoAllocationPreview(autoPayNominal);

  const confirmCreate = async () => {
    if (!cCatatan.trim()) { setCCatatanErr(true); return; }
    if (fRaw(cTotal) <= 0) { setActionErr("Jumlah piutang harus lebih dari 0."); return; }
    if (!cJatuhTempo) { setActionErr("Jatuh tempo wajib diisi."); return; }
    setActionErr("");
    setBusy(true);
    try {
      const row = {
        [codeField]: dseCode, tanggal_transaksi: entryDate, jatuh_tempo: cJatuhTempo,
        total: fRaw(cTotal), catatan: cCatatan.trim(),
        created_by: profile?.id || null, created_by_name: profile?.full_name || null,
      };
      const { data, error } = await supabase.from(itemsTable).insert([row]).select(`*, ${paymentsTable}(*)`).single();
      if (error) throw error;
      const fresh = [withComputed(data), ...items];
      setItems(fresh);
      await syncLedger(fresh, 0);
      setView("list");
    } catch (err) {
      setActionErr(err.message || "Gagal menyimpan piutang baru.");
    } finally {
      setBusy(false);
    }
  };

  // UPDATE (permintaan user - "untuk AR pastikan tidak bisa bayar
  // melebihi jumlah utang" -> "jumlah sisa tunggakan maksudnya"): nominal
  // pembayaran dibatasi max SISA TUNGGAKAN item itu (item.belumDibayar),
  // bukan nilai piutang kotor (item.total) - kalau sebagian sudah
  // dibayar sebelumnya, batas yg berlaku ya sisanya, bukan nilai awal.
  const confirmPayment = async (item, nominal, tanggal, keterangan) => {
    if (!String(keterangan || "").trim()) { setPayKeteranganErr(true); return; }
    if (fRaw(nominal) <= 0) { setActionErr("Jumlah bayar harus lebih dari 0."); return; }
    if (fRaw(nominal) > item.belumDibayar) { setActionErr(`Jumlah bayar melebihi sisa tunggakan (Rp ${fmtID(item.belumDibayar)}).`); return; }
    setActionErr("");
    setBusy(true);
    try {
      const jenis = item.payments.length === 0 ? "uang_muka" : "cicilan";
      const row = {
        piutang_item_id: item.id, tanggal_pembayaran: tanggal || entryDate, nominal: fRaw(nominal), jenis,
        keterangan: String(keterangan || "").trim(),
        no_transaksi: `PTG-${(dseCode || idPrefix).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`,
        created_by: profile?.id || null, created_by_name: profile?.full_name || null,
      };
      const { data: newPay, error } = await supabase.from(paymentsTable).insert([row]).select("*").single();
      if (error) throw error;
      const fresh = items.map((it) => it.id === item.id ? withComputed({ ...it, [paymentsTable]: [...it.payments, newPay] }) : it);
      setItems(fresh);
      await syncLedger(fresh, nominal);
      setPayOpen(false);
      setPayNominal(0);
      setPayKeterangan("");
      setPayKeteranganErr(false);
    } catch (err) {
      setActionErr(err.message || "Gagal menyimpan pembayaran.");
    } finally {
      setBusy(false);
    }
  };

  const startEditPayment = (p) => { setEditPayId(p.id); setEditNominal(p.nominal); setEditTanggal(p.tanggal_pembayaran); setActionErr(""); };
  const cancelEditPayment = () => setEditPayId(null);

  // Edit langsung pembayaran yg sudah tersimpan (permintaan user: "Izinkan
  // edit langsung" — bukan cuma koreksi lewat baris baru). edited_by/
  // edited_at dicatat utk audit, tapi nilai yg dipakai utk hitung ulang
  // "Belum Dibayar" SELALU nilai terbaru hasil edit ini.
  const confirmEditPayment = async (item, payment) => {
    if (fRaw(editNominal) <= 0) { setActionErr("Jumlah bayar harus lebih dari 0."); return; }
    // UPDATE (permintaan user - "untuk AR pastikan tidak bisa bayar
    // melebihi jumlah sisa tunggakan"): sama kayak confirmPayment, tapi
    // nominal LAMA payment yg lagi diedit ini ditambahkan dulu ke batas
    // (udah kepotong di item.belumDibayar skrg) - biar user tetap bisa
    // mengubah tanggal/nominalnya sendiri tanpa ke-blok oleh nilainya
    // sendiri, cuma ga boleh naik SAMPAI bikin total bayar lebih besar
    // dari nilai piutangnya.
    const maxEditNominal = item.belumDibayar + fRaw(payment.nominal);
    if (fRaw(editNominal) > maxEditNominal) { setActionErr(`Jumlah bayar melebihi sisa tunggakan (Rp ${fmtID(maxEditNominal)}).`); return; }
    setActionErr("");
    setBusy(true);
    try {
      const patch = {
        nominal: fRaw(editNominal), tanggal_pembayaran: editTanggal || payment.tanggal_pembayaran,
        updated_at: new Date().toISOString(), edited_by: profile?.id || null, edited_by_name: profile?.full_name || null, edited_at: new Date().toISOString(),
      };
      const { data: updated, error } = await supabase.from(paymentsTable).update(patch).eq("id", payment.id).select("*").single();
      if (error) throw error;
      const fresh = items.map((it) => it.id === item.id ? withComputed({ ...it, [paymentsTable]: it.payments.map((p) => p.id === payment.id ? updated : p) }) : it);
      setItems(fresh);
      await syncLedger(fresh, 0);
      setEditPayId(null);
    } catch (err) {
      setActionErr(err.message || "Gagal mengubah pembayaran.");
    } finally {
      setBusy(false);
    }
  };

  // Edit item piutang (total/jatuh tempo/catatan) - BARU, sebelumnya item
  // cuma bisa dibuat. Warn (bukan block keras) kalau total baru < yg sudah
  // dibayar - itu kondisi aneh (piutang jadi "lebih dari lunas") tapi bukan
  // error teknis, jadi tetap diizinkan dgn pesan jelas supaya user sadar.
  const startEditItem = (item) => { setEditItemTotal(item.total); setEditItemTanggal(item.tanggal_transaksi || ""); setEditItemJatuhTempo(item.jatuh_tempo || ""); setEditItemCatatan(item.catatan || ""); setEditItemOpen(true); setActionErr(""); };
  const cancelEditItem = () => setEditItemOpen(false);

  const confirmEditItem = async (item) => {
    if (fRaw(editItemTotal) <= 0) { setActionErr("Jumlah piutang harus lebih dari 0."); return; }
    if (!editItemTanggal) { setActionErr("Tanggal transaksi wajib diisi."); return; }
    if (!editItemJatuhTempo) { setActionErr("Jatuh tempo wajib diisi."); return; }
    if (!editItemCatatan.trim()) { setActionErr("Catatan wajib diisi."); return; }
    setActionErr("");
    setBusy(true);
    try {
      const patch = {
        total: fRaw(editItemTotal), tanggal_transaksi: editItemTanggal, jatuh_tempo: editItemJatuhTempo, catatan: editItemCatatan.trim(),
        updated_at: new Date().toISOString(),
      };
      const { data: updated, error } = await supabase.from(itemsTable).update(patch).eq("id", item.id).select(`*, ${paymentsTable}(*)`).single();
      if (error) throw error;
      const fresh = items.map((it) => it.id === item.id ? withComputed(updated) : it);
      setItems(fresh);
      await syncLedger(fresh, 0);
      setEditItemOpen(false);
    } catch (err) {
      setActionErr(err.message || "Gagal mengubah piutang.");
    } finally {
      setBusy(false);
    }
  };

  // Hapus (soft-delete) - dipanggil dari modal konfirmasi `deleteTarget`
  // (lihat deklarasi state di atas), BUKAN langsung dari tombol trash-icon.
  // Item dgn pembayaran yg masih tercatat (belum dihapus) DIBLOK dari
  // penghapusan - lebih aman/standar drpd cascade-delete diam2 (user harus
  // hapus pembayarannya dulu satu2, supaya dia benar2 sadar apa yg ikut
  // hilang dari hitungan), lihat komentar deleteTarget & tombol Hapus item.
  const confirmDeletePayment = async (item, payment) => {
    setActionErr("");
    setBusy(true);
    try {
      const patch = { deleted_at: new Date().toISOString(), deleted_by: profile?.id || null, deleted_by_name: profile?.full_name || null };
      const { data: updated, error } = await supabase.from(paymentsTable).update(patch).eq("id", payment.id).select("*").single();
      if (error) throw error;
      // withComputed menyaring payments yg deleted_at-nya terisi (lihat
      // komentar di withComputed), jadi cukup ganti entry-nya dgn versi
      // `updated` (sudah ada deleted_at) - otomatis hilang dari
      // payments/paid/belumDibayar hasil withComputed.
      const fresh = items.map((it) => it.id === item.id ? withComputed({ ...it, [paymentsTable]: it.payments.map((p) => p.id === payment.id ? updated : p) }) : it);
      setItems(fresh);
      await syncLedger(fresh, 0);
      setDeleteTarget(null);
    } catch (err) {
      setActionErr(err.message || "Gagal menghapus pembayaran.");
    } finally {
      setBusy(false);
    }
  };

  const confirmDeleteItem = async (item) => {
    if (item.payments.length > 0) { setActionErr("Tidak bisa menghapus piutang yg masih punya pembayaran tercatat. Hapus dulu semua pembayarannya."); setDeleteTarget(null); return; }
    setActionErr("");
    setBusy(true);
    try {
      const patch = { deleted_at: new Date().toISOString(), deleted_by: profile?.id || null, deleted_by_name: profile?.full_name || null };
      const { error } = await supabase.from(itemsTable).update(patch).eq("id", item.id);
      if (error) throw error;
      const fresh = items.filter((it) => it.id !== item.id);
      setItems(fresh);
      await syncLedger(fresh, 0);
      setDeleteTarget(null);
      if (selectedId === item.id) setView("list");
    } catch (err) {
      setActionErr(err.message || "Gagal menghapus piutang.");
    } finally {
      setBusy(false);
    }
  };

  // "Lunasi Sekaligus": bayar penuh SEMUA transaksi piutang yg masih belum
  // lunas dalam satu aksi (adaptasi dari referensi - di sana per-pelanggan,
  // di sini per-DSE karena domain kita memang level DSE, bukan pelanggan).
  const lunasiSekaligus = async () => {
    const belumLunas = items.filter((it) => !it.lunas);
    if (belumLunas.length === 0) return;
    setActionErr("");
    setBusy(true);
    try {
      let working = items;
      let totalBayarHariIni = 0;
      for (const it of belumLunas) {
        const row = {
          piutang_item_id: it.id, tanggal_pembayaran: entryDate, nominal: it.belumDibayar,
          jenis: it.payments.length === 0 ? "uang_muka" : "cicilan",
          no_transaksi: `PTG-${(dseCode || idPrefix).toUpperCase()}-${Date.now().toString(36).toUpperCase()}-${it.id.slice(0, 4)}`,
          created_by: profile?.id || null, created_by_name: profile?.full_name || null,
        };
        const { data: newPay, error } = await supabase.from(paymentsTable).insert([row]).select("*").single();
        if (error) throw error;
        totalBayarHariIni += fRaw(newPay.nominal);
        working = working.map((x) => x.id === it.id ? withComputed({ ...x, [paymentsTable]: [...x.payments, newPay] }) : x);
      }
      setItems(working);
      await syncLedger(working, totalBayarHariIni);
    } catch (err) {
      setActionErr(err.message || "Gagal melunasi sekaligus.");
    } finally {
      setBusy(false);
    }
  };

  // "Bayar Total (Alokasi Otomatis)": insert 1 payment row per item yg
  // kebagian alokasi > 0 (skip item dgn bagian 0 - ga ada gunanya nyimpen
  // baris pembayaran Rp 0), urutan tertua dulu (unpaidItemsByAge), mirip
  // pola lunasiSekaligus (multi-insert di loop + 1x syncLedger di akhir),
  // bedanya nominal per-item di-cap pakai Math.min (bisa partial utk item
  // TERAKHIR yg kebagian, kalau nominal totalnya ga cukup nutup semua).
  const confirmAutoAllocatePayment = async (nominal, tanggal) => {
    if (fRaw(nominal) <= 0) { setActionErr("Jumlah bayar harus lebih dari 0."); return; }
    let sisaAlokasi = fRaw(nominal);
    const dibayarkan = [];
    for (const it of unpaidItemsByAge) {
      const bagian = sisaAlokasi > 0 ? Math.min(sisaAlokasi, it.belumDibayar) : 0;
      sisaAlokasi -= bagian;
      if (bagian > 0) dibayarkan.push({ item: it, bagian });
    }
    if (dibayarkan.length === 0) { setActionErr("Tidak ada piutang yang bisa dialokasikan."); return; }
    setActionErr("");
    setBusy(true);
    try {
      let working = items;
      let totalBayarHariIni = 0;
      for (const alloc of dibayarkan) {
        const it = alloc.item;
        const bagian = alloc.bagian;
        const row = {
          piutang_item_id: it.id, tanggal_pembayaran: tanggal || entryDate, nominal: bagian,
          jenis: it.payments.length === 0 ? "uang_muka" : "cicilan",
          // eslint-disable-next-line react-hooks/purity -- Date.now() dipanggil dari onClick (event handler) saat konfirmasi, bukan saat render; pola identik dgn confirmPayment()/lunasiSekaligus() di atas yg tidak diflag (keduanya pakai Date.now() yg sama di sini).
          no_transaksi: `PTG-${(dseCode || idPrefix).toUpperCase()}-${Date.now().toString(36).toUpperCase()}-${it.id.slice(0, 4)}`,
          created_by: profile?.id || null, created_by_name: profile?.full_name || null,
        };
        const { data: newPay, error } = await supabase.from(paymentsTable).insert([row]).select("*").single();
        if (error) throw error;
        totalBayarHariIni += fRaw(newPay.nominal);
        working = working.map((x) => x.id === it.id ? withComputed({ ...x, [paymentsTable]: [...x.payments, newPay] }) : x);
      }
      setItems(working);
      await syncLedger(working, totalBayarHariIni);
      setAutoPayOpen(false);
      setAutoPayNominal(0);
      setView("list");
    } catch (err) {
      setActionErr(err.message || "Gagal mengalokasikan pembayaran otomatis.");
    } finally {
      setBusy(false);
    }
  };

  const copyNoTransaksi = (no) => { try { navigator.clipboard.writeText(no); } catch {} };

  const totalPiutang = items.reduce((s, it) => s + it.belumDibayar, 0);
  // UPDATE (permintaan user - "pisahkan menjadi 3 kolom yang berbeda"):
  // totalUtang/totalBayar dipakai utk kolom Utang & Bayar yg terpisah dari
  // Sisa (= outstanding, prop dari cache mf_dse_prod_ar.ar_piutang - SUDAH
  // dipakai jg oleh StatTile "AR / Piutang" di ringkasan, jadi nilainya
  // tetap konsisten di semua tempat).
  const totalUtang = items.reduce((s, it) => s + fRaw(it.total), 0);
  const totalBayar = items.reduce((s, it) => s + it.paid, 0);
  // FIX (bug "Sisa Piutang tidak sync" - kolom Sisa Piutang selalu nunjukin
  // Rp 0 / LUNAS walau masih ada tunggakan): `outstanding` di sini adalah
  // prop dari cache LAMA mf_dse_prod_ar.ar_piutang, dihitung sbg
  // carry-forward dari tanggal SEBELUM entryDate (lihat query `.lt("tanggal",
  // entryDate)` di loadDseAndEntries). Tapi di mode isRangeMode (SELALU true
  // di tab AR, Full Month dipaksa) nilai itu sengaja DIKOSONGKAN total
  // (`setPrevAr({})`) karena "saldo sebelum tanggal X" ga valid utk mode
  // rentang - artinya `outstanding` SELALU 0 di tab AR, bukan nilai yg
  // sinkron. Dipakai `totalPiutang` (live, SUM belumDibayar tiap item -
  // sumber yg SAMA dgn kolom Total Piutang/Total Dibayar di tabel) sbg
  // gantinya utk status Lunas & kolom Sisa Piutang.
  const lunasCurrent = totalPiutang <= 0;
  // UPDATE (permintaan user - "untuk kolom yang free buat berbeda
  // sendiri"): DSE yg emang GA PERNAH punya transaksi piutang sama
  // sekali (items.length === 0) beda kondisinya sama DSE yg PERNAH
  // punya piutang tapi udah lunas dibayar (items.length > 0, tapi
  // totalPiutang === 0 krn semua udah kebayar) - keduanya skrg sama2
  // kena badge "LUNAS" hijau, padahal maknanya beda ("ga ada apa2" vs
  // "lunas krn dibayar"). `hasAr` ngebedain 2 kondisi ini biar bisa
  // dikasih gaya visual yg beda (lihat badge Status & warna angka di
  // bawah).
  const hasAr = items.length > 0;

  // UPDATE (permintaan user - "pisahkan Status jadi kolom sendiri, tambah
  // kolom Jatuh Tempo & Keterangan"): kolom "Jatuh Tempo"/"Keterangan" di
  // tabel desktop menampilkan transaksi piutang BELUM LUNAS dgn jatuh
  // tempo TERDEKAT (bukan transaksi terbaru) - itu yg paling relevan utk
  // ditindaklanjuti. Kosong kalau semua transaksi sudah lunas.
  const nearestUnpaid = items.filter((it) => !it.lunas && it.jatuh_tempo).sort((a, b) => new Date(a.jatuh_tempo) - new Date(b.jatuh_tempo))[0] || null;
  const nearestOverdue = !!(nearestUnpaid && nearestUnpaid.jatuh_tempo && nearestUnpaid.jatuh_tempo < (entryDate || new Date().toISOString().slice(0, 10)));

  // UPDATE (permintaan user - "jika di hover apakah bisa menampilkan
  // keterangan detailnya..."): state hover tooltip utk sel2 AR agregat di
  // tabel desktop (!inline) - lihat komentar lengkap di tempat dipakainya
  // (td Total Piutang/Total Dibayar/dst di bawah). Cuma dipakai di cabang
  // !inline, tapi dideklarasikan di sini (bukan di bawah JSX) krn hooks
  // (useState) ga boleh konditional/di dalam cabang render.
  const [hoverTipPos, setHoverTipPos] = useState(null);
  // UPDATE (permintaan user - "perbaiki mengapa masih 1 id nya dan buat
  // lebih bagus lagi ui nya saat di hover, dan sama seperti di prod
  // selected cell akan ada pembedanya"): sebelumnya onCellEnter LANGSUNG
  // return kalau items.length <= 1 - artinya sel AR (Total Piutang/Total
  // Dibayar/Sisa Piutang/Status) utk DSE yg cuma punya 1 transaksi piutang
  // SAMA SEKALI ga ada feedback apapun pas di-hover (ga ada tooltip, ga ada
  // highlight), keliatan kayak hover-nya ga berfungsi. Sekarang highlight
  // visual sel (ring teal + brightness) SELALU jalan di-hover - SAMA PERSIS
  // pola `cellHoverHandlers` yg dipakai di kolom Produksi (SP/Voucher/
  // Saldo/Total, lihat komentar di situ) - biar konsisten di seluruh tabel
  // & user selalu dapat sinyal jelas sel mana yg lagi di-hover. Tooltip
  // breakdown per-item (popup "Rincian N Piutang") tetap CUMA muncul kalau
  // items.length > 1 (kalau cuma 1 item, angka agregat = angka item itu
  // sendiri, breakdown jadi redundant - lihat kondisi render di bawah).
  // UPDATE (permintaan user - "ini harusnya informasinya sesuai dengan
  // yang di hover, misalkan yang di hover total piutang total 1,5 juta
  // maka dia akan menampilkan rincian pembentuk 1.5 juta tersebut"):
  // dulu tooltip breakdown SELALU nampilin rincian nilai KOTOR tiap item
  // (it.total) apapun kolom yg di-hover - cocok utk kolom "Total Piutang"
  // (emang jumlah kotor), tapi SALAH utk "Total Dibayar" (harusnya rincian
  // pembayaran, bukan nilai kotor piutang) & "Sisa Piutang" (harusnya
  // rincian sisa belum dibayar per item, bukan nilai kotor). Sekarang
  // onCellEnter terima `kind` ("piutang"/"dibayar"/"sisa"/"status") dari
  // tiap <td> pemanggilnya, disimpan di hoverTipPos, dipakai nentuin
  // angka & daftar apa yg ditampilin di tooltip (lihat render tooltip di
  // bawah) - jadi total yg kebentuk dari rincian SELALU match persis sama
  // angka di sel yg lagi di-hover.
  const onCellEnter = (ev, kind) => {
    ev.currentTarget.style.filter = "brightness(0.96)";
    ev.currentTarget.style.boxShadow = `inset 0 0 0 1.5px ${t.teal}70`;
    if (items.length <= 1) return;
    const r = ev.currentTarget.getBoundingClientRect();
    const tipW = 300;
    let x = r.right - tipW;
    if (x < 8) x = 8;
    let y = r.bottom + 8;
    if (typeof window !== "undefined" && y + 360 > window.innerHeight) y = Math.max(8, r.top - 360 - 8);
    setHoverTipPos({ x, y, cellLeft: r.left, cellRight: r.right, cellWidth: r.width, kind: kind || "piutang" });
  };
  const onCellLeave = (ev) => {
    ev.currentTarget.style.filter = "none";
    ev.currentTarget.style.boxShadow = "none";
    setHoverTipPos(null);
  };

  // ── Grouping per bulan (permintaan user - "pada AR harusnya tetap bisa
  // pilih bulan untuk export data per bulannya, pikirkan cara terbaik
  // untuk mengelompokkannya") ────────────────────────────────────────────
  // `arMonth` ("YYYY-MM") datang dari picker bulan yg sama dgn mode "Full
  // Month" di tab Input (calViewMonth) - AR sekarang SELALU di mode bulan
  // itu (lihat switchTab), jadi picker yg sama dipakai utk filter/export AR.
  //
  // Primary grouping: piutang yg DIBUAT di bulan terpilih (tanggal_transaksi
  // di bulan itu) - konsisten dgn semantik "Full Month" yg sudah dipakai utk
  // data penjualan di tab lain. Supplementary: pembayaran yg DITERIMA di
  // bulan terpilih, TERLEPAS dari bulan piutangnya dibuat (piutang bulan lalu
  // yg baru dibayar bulan ini) - keduanya ditampilkan terpisah & jelas
  // labelnya supaya tidak ada yg ganda terhitung (piutang & pembayarannya
  // adalah 2 hal berbeda utk akuntansi: timbulnya piutang vs kas masuk).
  const monthItems = arMonth ? items.filter((it) => String(it.tanggal_transaksi || "").slice(0, 7) === arMonth) : items;
  const monthPaymentRows = arMonth ? items.flatMap((it) => it.payments.filter((p) => String(p.tanggal_pembayaran || "").slice(0, 7) === arMonth).map((p) => ({ ...p, _item: it }))) : [];
  const monthItemsTotal = monthItems.reduce((s, it) => s + fRaw(it.total), 0);
  const monthPaymentsTotal = monthPaymentRows.reduce((s, p) => s + fRaw(p.nominal), 0);

  // Laporan cetak: hitung status piutang per akhir bulan terpilih (arMonth),
  // BUKAN cuma piutang yg dibuat bulan ini - lihat komentar computeArAsOf.
  const cetakReport = useMemo(() => computeArAsOf(items, endOfMonthISO(arMonth), arMonth), [items, arMonth]);

  const exportMonthCsv = () => {
    const stamp = arMonth || "semua";
    const rows1 = [["dse_code", "tanggal_transaksi", "jatuh_tempo", "total", "belum_dibayar", "status", "catatan"]]
      .concat(monthItems.map((it) => [dseCode, it.tanggal_transaksi, it.jatuh_tempo, fRaw(it.total), it.belumDibayar, it.lunas ? "Lunas" : "Belum Lunas", (it.catatan || "").replace(/[\r\n]+/g, " ")]));
    const rows2 = [["", "", "", "", "", "", ""], ["— Pembayaran diterima bulan ini —"], ["dse_code", "no_transaksi", "tanggal_pembayaran", "nominal", "jenis", "tanggal_transaksi_piutang"]]
      .concat(monthPaymentRows.map((p) => [dseCode, p.no_transaksi || "", p.tanggal_pembayaran, fRaw(p.nominal), "Pembayaran", p._item.tanggal_transaksi]));
    const esc = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const csv = rows1.concat(rows2).map((r) => r.map(esc).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `ar_piutang_${dseCode}_${stamp}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const downloadReport = async (format) => {
    setDownloadMenuOpen(false);
    setActionErr("");
    setExportBusy(true);
    try {
      const [{ default: html2canvas }] = await Promise.all([import("html2canvas")]);
      setExportRendering(true);
      // kasih waktu 1 frame render DOM node tersembunyi sebelum di-capture.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const node = exportCaptureRef.current;
      if (!node) throw new Error("Gagal menyiapkan laporan.");
      const canvas = await html2canvas(node, { scale: 2, backgroundColor: "#ffffff", useCORS: true });
      const fileBase = `laporan_tunggakan_${dseCode}_${arMonth || "semua"}`;
      if (format === "png") {
        const dataUrl = canvas.toDataURL("image/png");
        const a = document.createElement("a");
        a.href = dataUrl; a.download = `${fileBase}.png`;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
      } else {
        const { PDFDocument } = await import("pdf-lib");
        const pngDataUrl = canvas.toDataURL("image/png");
        const pngBytes = await (await fetch(pngDataUrl)).arrayBuffer();
        const pdfDoc = await PDFDocument.create();
        const pngImage = await pdfDoc.embedPng(pngBytes);
        const maxW = 595; // ~A4 portrait width dalam point @72dpi
        const scale = Math.min(1, maxW / pngImage.width);
        const pageW = pngImage.width * scale;
        const pageH = pngImage.height * scale;
        const page = pdfDoc.addPage([pageW, pageH]);
        page.drawImage(pngImage, { x: 0, y: 0, width: pageW, height: pageH });
        const pdfBytes = await pdfDoc.save();
        const blob = new Blob([pdfBytes], { type: "application/pdf" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = `${fileBase}.pdf`;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      setActionErr("Gagal mengunduh laporan: " + (err?.message || "terjadi kesalahan"));
    } finally {
      setExportRendering(false);
      setExportBusy(false);
    }
  };

  const listView = (
    <>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 14, gap: 8 }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 800, color: t.hi, display: "flex", alignItems: "center", gap: 7 }}>
            <CircleDollarSign size={16} color={t.teal} /> Laporan Tunggakan Piutang (AR) {entityNoun}
          </div>
          <div style={{ fontSize: 10.5, color: t.mid, fontWeight: 600, marginTop: 3 }}>
            Periode {arMonthLabel || "-"} — Ringkasan Piutang {entityNoun}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <div style={{ position: "relative" }}>
            <button type="button" onClick={() => setDownloadMenuOpen((v) => !v)} disabled={exportBusy} title="Download Laporan"
              style={{ display: "flex", alignItems: "center", gap: 5, height: 30, padding: "0 10px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 11, fontWeight: 700, cursor: exportBusy ? "default" : "pointer", opacity: exportBusy ? 0.6 : 1 }}>
              {exportBusy ? <Loader2 size={12} className="spin" /> : <FileDown size={12} color={t.teal} />} Download Laporan
            </button>
            {downloadMenuOpen && (
              <>
                <div onClick={() => setDownloadMenuOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 20 }} />
                <div className="periodFade" style={{ position: "absolute", top: "calc(100% + 4px)", right: 0, zIndex: 21, minWidth: 150, borderRadius: 9, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, overflow: "hidden", transformOrigin: "top right" }}>
                  <button type="button" onClick={() => downloadReport("png")} style={{ width: "100%", display: "flex", alignItems: "center", gap: 7, padding: "9px 11px", border: "none", background: "none", color: t.hi, fontSize: 11.5, fontWeight: 700, cursor: "pointer", textAlign: "left" }}>
                    <FileImage size={13} color={t.teal} /> Sebagai PNG
                  </button>
                  <div style={{ height: 1, background: t.line }} />
                  <button type="button" onClick={() => downloadReport("pdf")} style={{ width: "100%", display: "flex", alignItems: "center", gap: 7, padding: "9px 11px", border: "none", background: "none", color: t.hi, fontSize: 11.5, fontWeight: 700, cursor: "pointer", textAlign: "left" }}>
                    <FileText size={13} color={t.teal} /> Sebagai PDF
                  </button>
                </div>
              </>
            )}
          </div>
          {!inline && (
            <button type="button" onClick={requestClose} title="Tutup"
              style={{ width: 30, height: 30, borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      <div style={{ borderRadius: 10, background: t.sub, padding: "10px 12px", marginBottom: 8, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 10 }}>
        <div>
          <div style={labelStyle}>ID DSE</div>
          <div style={{ fontSize: 12, fontWeight: 800, color: t.hi, display: "flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 6, height: 6, borderRadius: 999, background: "#D97706", flexShrink: 0 }} /> {dseCode}
          </div>
          {dseCode3id && (
            <div style={{ fontSize: 12, fontWeight: 800, color: t.hi, display: "flex", alignItems: "center", gap: 5, marginTop: 2 }}>
              <span style={{ width: 6, height: 6, borderRadius: 999, background: "#BE185D", flexShrink: 0 }} /> {dseCode3id}
            </div>
          )}
        </div>
        <div>
          <div style={labelStyle}>Nama DSE</div>
          <div style={{ fontSize: 12, fontWeight: 700, color: t.hi }}>{dseName || "-"}</div>
        </div>
        <div>
          <div style={labelStyle}>District</div>
          <div style={{ fontSize: 12, fontWeight: 700, color: t.hi }}>{mc || "-"}</div>
        </div>
        <div>
          <div style={labelStyle}>Area</div>
          <div style={{ fontSize: 12, fontWeight: 700, color: t.hi }}>{branch || "-"}</div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 140px", padding: "10px 12px", borderRadius: 10, border: `1px solid ${t.line}` }}>
          <div style={labelStyle}>Total Utang</div>
          <div style={{ fontSize: 9.5, color: t.lo, fontWeight: 600, marginTop: 1 }}>akumulasi s.d. akhir {arMonthLabel || "-"}</div>
          <div style={{ fontSize: 15, fontWeight: 800, color: t.hi, marginTop: 3 }}>Rp {fmtID(totalUtang)}</div>
        </div>
        <div style={{ flex: "1 1 140px", padding: "10px 12px", borderRadius: 10, border: `1px solid ${t.line}` }}>
          <div style={labelStyle}>Total Bayar</div>
          <div style={{ fontSize: 9.5, color: t.lo, fontWeight: 600, marginTop: 1 }}>diterima {arMonthLabel || "-"}</div>
          <div style={{ fontSize: 15, fontWeight: 800, color: t.teal, marginTop: 3 }}>Rp {fmtID(totalBayar)}</div>
        </div>
        <div style={{ flex: "1 1 140px", padding: "10px 12px", borderRadius: 10, border: `1px solid ${t.red}`, background: t.redBg }}>
          <div style={{ ...labelStyle, color: t.red }}>Sisa Tunggakan Akhir Bulan</div>
          <div style={{ fontSize: 9.5, color: t.red, fontWeight: 600, marginTop: 1, opacity: 0.85 }}>belum dibayar s.d. akhir bulan</div>
          <div style={{ fontSize: 15, fontWeight: 800, color: t.red, marginTop: 3 }}>Rp {fmtID(totalPiutang)}</div>
        </div>
      </div>


      {/* FIX (bug "tampilannya hanya seperti ini" - tombol "+ Buat
          Piutang" & "Lunasi Sekaligus" ga pernah kelihatan di tab AR
          mode Full Month/range, TAMPILAN DEFAULT): blok ini sebelumnya
          dibungkus `!readOnly`, PADAHAL `readOnly` yg dikirim ke
          komponen ini DIIKAT LANGSUNG ke `isRangeMode` (lihat pemanggilan
          <ArPiutangInput readOnly={isRangeMode}.../>), yg artinya SELALU
          true di mode itu - persis bug yg sama yg udah diperbaiki utk
          tombol "Edit AR" & container modalnya (lihat komentar2 di atas).
          Bikin/lunasi piutang itu aksi CRUD piutang yg berdiri sendiri,
          BUKAN "edit entry data per-tanggal", jadi ga boleh digerbang
          readOnly juga - selalu tampil begitu modal/panel ini terbuka. */}
      {actionErr && <div style={{ marginBottom: 10, fontSize: 11, fontWeight: 600, color: t.red }}>{actionErr}</div>}

      {itemsLoading ? (
        <div style={{ borderRadius: 10, border: `1px solid ${t.line}`, overflow: "hidden" }}>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, padding: "12px 10px", borderBottom: i < 2 ? `1px solid ${t.line}` : "none", background: i % 2 === 1 ? t.sub : t.card }}>
              <NumSkeleton t={t} width={72} height={12} />
              <NumSkeleton t={t} width={80} height={12} />
              <NumSkeleton t={t} width={120} height={12} />
              <span style={{ marginLeft: "auto" }}><NumSkeleton t={t} width={70} height={14} /></span>
            </div>
          ))}
        </div>
      ) : itemsErr ? (
        <div style={{ padding: 12, color: t.red, fontSize: 12 }}>{itemsErr}</div>
      ) : (arMonth && !showAllMonths ? monthItems : items).length === 0 ? (
        <div style={{ padding: 20, textAlign: "center", color: t.lo, fontSize: 12 }}>{arMonth && !showAllMonths ? `Tidak ada piutang dibuat di ${arMonthLabel}.` : "Belum ada transaksi piutang."}</div>
      ) : (
        <div style={{ borderRadius: 10, border: `1px solid ${t.line}`, overflow: "auto", maxHeight: inline ? "none" : "55vh" }}>
          <table style={{ width: "100%", minWidth: 480, borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ background: t.sub }}>
                <th style={{ textAlign: "left", padding: "7px 10px", fontSize: 9, fontWeight: 700, color: t.lo, textTransform: "uppercase", letterSpacing: 0.2, minWidth: 80, position: "sticky", top: 0, background: t.sub }}>Tanggal</th>
                <th style={{ textAlign: "left", padding: "7px 10px", fontSize: 9, fontWeight: 700, color: t.lo, textTransform: "uppercase", letterSpacing: 0.2, minWidth: 90, position: "sticky", top: 0, background: t.sub }}>Jenis</th>
                <th style={{ textAlign: "left", padding: "7px 10px", fontSize: 9, fontWeight: 700, color: t.lo, textTransform: "uppercase", letterSpacing: 0.2, minWidth: 130, position: "sticky", top: 0, background: t.sub }}>Keterangan</th>
                <th style={{ textAlign: "right", padding: "7px 10px", fontSize: 9, fontWeight: 700, color: t.lo, textTransform: "uppercase", letterSpacing: 0.2, minWidth: 100, position: "sticky", top: 0, background: t.sub }}>Nominal</th>
                <th style={{ textAlign: "right", padding: "7px 10px", fontSize: 9, fontWeight: 700, color: t.lo, textTransform: "uppercase", letterSpacing: 0.2, minWidth: 80, position: "sticky", top: 0, background: t.sub }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {(arMonth && !showAllMonths ? monthItems : items).flatMap((it, itIdx) => {
                const isExpanded = expandedIds.has(it.id);
                const isPayingThis = payOpen && selectedId === it.id;
                const zebra = itIdx % 2 === 1 ? t.sub : t.card;
                const rows = [];
                rows.push(
                  <tr key={it.id} role="button" tabIndex={0} onClick={() => toggleExpand(it.id)}
                    onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggleExpand(it.id); } }}
                    aria-expanded={isExpanded} style={{ cursor: "pointer", background: zebra, borderBottom: `1px solid ${t.line}` }}>
                    <td style={{ padding: "8px 10px", verticalAlign: "top", fontSize: 11, fontWeight: 700, color: t.hi, whiteSpace: "nowrap" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        {isExpanded ? <ChevronUp size={11} color={t.lo} /> : <ChevronDown size={11} color={t.lo} />}
                        {fmtDayMonth(it.tanggal_transaksi)}
                      </span>
                    </td>
                    <td style={{ padding: "8px 10px", verticalAlign: "top", fontSize: 10.5, fontWeight: 800, color: t.red, whiteSpace: "nowrap" }}>Piutang Baru</td>
                    <td style={{ padding: "8px 10px", verticalAlign: "top", fontSize: 11, fontWeight: 700, color: t.hi }}>
                      {it.catatan || "-"}
                      <div style={{ fontSize: 9.5, color: t.lo, marginTop: 2, display: "flex", alignItems: "center", gap: 3, fontWeight: 600 }}><Clock size={9} /> Jatuh Tempo {fmtDayMonth(it.jatuh_tempo)}</div>
                    </td>
                    <td style={{ padding: "8px 10px", verticalAlign: "top", textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ fontSize: 12.5, fontWeight: 800, color: t.hi, fontVariantNumeric: "tabular-nums" }}>Rp {fmtID(it.total)}</div>
                      <div style={{ fontSize: 9.5, fontWeight: 600, marginTop: 2, color: it.lunas ? t.teal : t.red, fontVariantNumeric: "tabular-nums" }}>{it.lunas ? "Lunas" : `Sisa Rp ${fmtID(it.belumDibayar)}`}</div>
                    </td>
                    <td style={{ padding: "8px 10px", verticalAlign: "top", textAlign: "right", whiteSpace: "nowrap" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }} onClick={(ev) => ev.stopPropagation()}>
                        <ArStatusPill t={t} lunas={it.lunas} />
                        <button type="button" onClick={(ev) => { ev.stopPropagation(); openDetail(it); setTimeout(() => startEditItem(it), 0); }} title="Edit transaksi"
                          style={{ width: 22, height: 22, borderRadius: 6, border: "none", background: t.card, color: t.teal, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                          <Pencil size={10} />
                        </button>
                        <button type="button" onClick={(ev) => { ev.stopPropagation(); setDeleteTarget({ kind: "item", item: it }); }} title="Hapus transaksi"
                          style={{ width: 22, height: 22, borderRadius: 6, border: "none", background: t.card, color: t.red, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                          <Trash2 size={10} />
                        </button>
                      </span>
                    </td>
                  </tr>
                );
                if (isExpanded) {
                  if (it.payments.length === 0) {
                    rows.push(
                      <tr key={it.id + "-empty"} style={{ background: zebra, borderBottom: `1px solid ${t.line}` }}>
                        <td colSpan={5} style={{ padding: 12, textAlign: "center", color: t.lo, fontSize: 11 }}>Belum ada pembayaran.</td>
                      </tr>
                    );
                  } else {
                    rows.push(...it.payments.map((p) => paymentRow(it, p, true)));
                  }
                  rows.push(
                    <tr key={it.id + "-actions"} style={{ background: zebra, borderBottom: `1px solid ${t.line}` }}>
                      <td colSpan={5} style={{ padding: "10px 10px 12px" }}>
                        {!it.lunas && isPayingThis && (
                          <div style={{ padding: 11, borderRadius: 10, border: `1px solid ${t.line}`, background: t.sub }}>
                            <div style={labelStyle}>Jumlah Bayar</div>
                            <MoneyInput t={t} value={payNominal} onChange={setPayNominal} accent={t.teal} prefix="Rp" />
                            <div style={{ marginTop: 8 }}>
                              <div style={labelStyle}>Tanggal Bayar</div>
                              <input type="date" onClick={(ev) => { if (!ev.currentTarget.disabled) ev.currentTarget.showPicker?.(); }} value={payTanggal} onChange={(ev) => setPayTanggal(ev.target.value)}
                                style={{ width: "100%", padding: "7px 10px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12.5, fontWeight: 600, fontFamily: FONT, outline: "none", boxSizing: "border-box" }} />
                            </div>
                            <div style={{ marginTop: 8 }}>
                              <div style={labelStyle}>Keterangan</div>
                              <textarea value={payKeterangan} onChange={(ev) => { setPayKeterangan(ev.target.value.toUpperCase()); if (payKeteranganErr) setPayKeteranganErr(false); }} rows={2} maxLength={100} placeholder="cth. TRANSFER BCA, TUNAI, DLL"
                                style={{ width: "100%", padding: "7px 10px", borderRadius: 8, border: `1px solid ${payKeteranganErr ? t.red : t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12.5, fontWeight: 600, fontFamily: FONT, outline: "none", boxSizing: "border-box", resize: "vertical" }} />
                              {payKeteranganErr && <div style={{ fontSize: 10.5, color: t.red, marginTop: 3, fontWeight: 600 }}>Keterangan pembayaran wajib diisi.</div>}
                            </div>
                            <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                              <button type="button" onClick={() => setPayOpen(false)} style={{ flex: 1, height: 32, borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}>Batal</button>
                              <button type="button" onClick={() => confirmPayment(it, payNominal, payTanggal, payKeterangan)} disabled={busy} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 5, height: 32, borderRadius: 8, border: "none", background: t.teal, color: "#fff", fontSize: 11.5, fontWeight: 700, cursor: busy ? "default" : "pointer", opacity: busy ? 0.6 : 1 }}>
                                {busy ? <Loader2 size={12} className="spin" /> : <Save size={12} />} Simpan
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                }
                return rows;
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* UPDATE (permintaan user - "buat lebih lebar... jadi 1 tabel baru
          dibawahnya ada 2 button, Lakukan pembayaran atau Tambah Piutang
          Baru"): tombol aksi utama dipindah dari ATAS tabel (sebelumnya
          user harus scroll lewat tombol dulu baru ketemu tabel) ke BAWAH
          tabel - urutan baca jadi "lihat dulu riwayat/piutang yg ada, baru
          ambil aksi" (konsisten sama pola umum pembukuan: data dulu, aksi
          nyusul). Label juga diperjelas jadi kalimat aksi penuh ("Lakukan
          Pembayaran"/"Tambah Piutang Baru") drpd label singkat sebelumnya. */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
        <div style={{ display: "flex", gap: 8 }}>
          {unpaidItemsSorted.length > 0 && (
            <button type="button" onClick={openPayEntry} disabled={busy} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, height: 38, borderRadius: 9, border: "none", background: t.teal, color: "#fff", fontSize: 12, fontWeight: 700, cursor: busy ? "default" : "pointer", opacity: busy ? 0.6 : 1 }}>
              <CircleDollarSign size={13} /> Lakukan Pembayaran{unpaidItemsSorted.length > 1 ? ` (${unpaidItemsSorted.length})` : ""}
            </button>
          )}
          <button type="button" onClick={openCreate} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, height: 38, borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
            <Plus size={13} color={t.teal} /> Tambah Piutang Baru
          </button>
        </div>
      </div>

      {false && (
        <button type="button" onClick={loadLegacy} style={{ width: "100%", marginTop: 10, background: "none", border: "none", color: t.lo, fontSize: 10.5, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 5, padding: 4 }}>
          <History size={11} /> Riwayat Lama (Ledger)
        </button>
      )}
    </>
  );

  const createView = (
    <>
      <button type="button" onClick={() => setView("list")} style={{ background: "none", border: "none", color: t.mid, fontSize: 11.5, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5, marginBottom: 10, padding: 0 }}>
        <ChevronLeft size={13} /> Kembali
      </button>
      <div style={{ fontSize: 14, fontWeight: 800, color: t.hi, marginBottom: 12, display: "flex", alignItems: "center", gap: 7 }}><Plus size={14} color={t.red} /> Piutang Baru</div>

      <div style={labelStyle}>Jumlah Piutang</div>
      <MoneyInput t={t} value={cTotal} onChange={setCTotal} accent={t.red} big prefix="Rp" />

      <div style={{ marginTop: 12 }}>
        <div style={labelStyle}>Jatuh Tempo</div>
        <input type="date" onClick={(ev) => { if (!ev.currentTarget.disabled) ev.currentTarget.showPicker?.(); }} value={cJatuhTempo} onChange={(ev) => setCJatuhTempo(ev.target.value)}
          style={{ width: "100%", padding: "8px 10px", borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 13, fontWeight: 600, fontFamily: FONT, outline: "none", boxSizing: "border-box" }} />
      </div>

      <div style={{ marginTop: 12 }}>
        <div style={labelStyle}>Keterangan Piutang (wajib)</div>
        <textarea value={cCatatan} onChange={(ev) => { setCCatatan(ev.target.value.toUpperCase()); if (cCatatanErr) setCCatatanErr(false); }}
          placeholder="Keterangan piutang baru..." rows={2} maxLength={100}
          style={{ width: "100%", padding: "8px 10px", borderRadius: 9, border: `1px solid ${cCatatanErr ? t.red : t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 13, fontWeight: 600, fontFamily: FONT, outline: "none", boxSizing: "border-box", resize: "vertical" }} />
        <div style={{ fontSize: 10, color: t.lo, marginTop: 3, textAlign: "right" }}>{cCatatan.length}/100</div>
        {cCatatanErr && <div style={{ fontSize: 10.5, color: t.red, marginTop: 3, fontWeight: 600 }}>Keterangan piutang wajib diisi.</div>}
      </div>

      {actionErr && <div style={{ marginTop: 10, fontSize: 11, fontWeight: 600, color: t.red }}>{actionErr}</div>}

      <div style={{ display: "flex", gap: 8, marginTop: 16, paddingTop: 14, borderTop: `1px dashed ${t.line}` }}>
        <button type="button" onClick={() => setView("list")} style={{ flex: 1, height: 38, borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>Batal</button>
        <button type="button" onClick={confirmCreate} disabled={saving || busy} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, height: 38, borderRadius: 9, border: "none", background: t.teal, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: (saving || busy) ? "default" : "pointer", opacity: (saving || busy) ? 0.6 : 1 }}>
          {(saving || busy) ? <Loader2 size={13} className="spin" /> : <Save size={13} />} Simpan
        </button>
      </div>
    </>
  );

  // UPDATE: diubah dari `const paymentRow = (item, p) => {...}` jadi
  // function declaration (hoisted) - supaya bisa dipanggil dari `listView`
  // (Riwayat Pembayaran sekarang dirender LANGSUNG di list, lihat komentar
  // `expandedIds`) walau secara urutan baris listView ada SEBELUM
  // deklarasi ini di source.
  // UPDATE (permintaan user - "lognya buat dalam bentuk tabel saja"):
  // Riwayat Pembayaran per item dulu dirender sbg KARTU bertumpuk (tiap
  // pembayaran = 1 kotak dgn border+background sendiri) - buat log yg
  // isinya bisa banyak baris, itu makan tempat vertikal banyak & susah
  // di-scan sbg DERETAN angka (harus baca per-kartu, ga bisa bandingin
  // kolom sejajar). Diganti jadi baris <tr> tabel beneran (dipakai bareng
  // <table>/<thead> di 2 tempat pemanggilnya, lihat UPDATE di situ) - 4
  // kolom: Tanggal (+ konteks kecil diterima oleh/no transaksi/diedit di
  // bawahnya), Nominal, Sisa Setelah Ini, Aksi. Mode EDIT tetap pakai
  // form penuh yg sama persis (MoneyInput+date) - cuma dibungkus <td
  // colSpan=4> biar forms-nya tetap lega, ga dipaksa muat di 1 sel kolom
  // sempit.
  // UPDATE (permintaan user - "lebih mudah dipahami jika seperti laporan
  // tunggakannya"): fungsi ini sekarang dipakai di 2 KONTEKS tabel
  // berbeda - tabel ringkas 3-kolom (Tanggal/Nominal/Aksi) di
  // `detailView` (fokus 1 transaksi, kolom Jenis/Keterangan redundan krn
  // konteksnya udah jelas dari halaman detail), & tabel gabungan
  // report-style 5-kolom (Tanggal/Jenis/Keterangan/Nominal/Aksi) di
  // `listView` yg digabung bareng baris "Piutang Baru"-nya (match persis
  // struktur ArReportDoc). Parameter `withTypeCol` yg nentuin mode mana.
  function paymentRow(item, p, withTypeCol = false) {
    const isEditing = editPayId === p.id;
    // "Belum Dibayar" SETELAH pembayaran ini, dihitung berdasar urutan
    // pembayaran yg sudah terurut tanggal (riwayat kumulatif).
    const idx = item.payments.findIndex((x) => x.id === p.id);
    const paidUpToHere = item.payments.slice(0, idx + 1).reduce((s, x) => s + fRaw(x.nominal), 0);
    const sisaSetelahIni = Math.max(0, fRaw(item.total) - paidUpToHere);
    if (isEditing) {
      return (
        <tr key={p.id}>
          <td colSpan={withTypeCol ? 5 : 3} style={{ padding: "10px 12px", background: t.sub }}>
            <div style={labelStyle}>Ubah Jumlah Bayar</div>
            <MoneyInput t={t} value={editNominal} onChange={setEditNominal} accent={t.teal} prefix="Rp" />
            <div style={{ marginTop: 8 }}>
              <div style={labelStyle}>Tanggal Bayar</div>
              <input type="date" onClick={(ev) => { if (!ev.currentTarget.disabled) ev.currentTarget.showPicker?.(); }} value={editTanggal} onChange={(ev) => setEditTanggal(ev.target.value)}
                style={{ width: "100%", padding: "7px 10px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12.5, fontWeight: 600, fontFamily: FONT, outline: "none", boxSizing: "border-box" }} />
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
              <button type="button" onClick={cancelEditPayment} style={{ flex: 1, height: 32, borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}>Batal</button>
              <button type="button" onClick={() => confirmEditPayment(item, p)} disabled={busy} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 5, height: 32, borderRadius: 8, border: "none", background: t.teal, color: "#fff", fontSize: 11.5, fontWeight: 700, cursor: busy ? "default" : "pointer", opacity: busy ? 0.6 : 1 }}>
                {busy ? <Loader2 size={12} className="spin" /> : <Save size={12} />} Simpan
              </button>
            </div>
          </td>
        </tr>
      );
    }
    // UPDATE (permintaan user - "buat dalam bentuk tabel yang lebih
    // mudah dilihat dan dipahami"): versi tabel 4-kolom sebelumnya masih
    // SEMPIT di layar HP - kolom Tanggal kepaksa nampung 3 baris info
    // (tanggal + nama penerima + no. transaksi panjang) yg bikin teksnya
    // kepotong/wrap jelek, sementara kolom Nominal & Sisa jadi rebutan
    // sisa ruang yg tinggal dikit. Disederhanakan jadi 3 kolom: TANGGAL
    // (cuma tanggal + nama penerima, ringkas), NOMINAL (angka pembayaran
    // BESAR sbg fokus utama, dgn "Sisa Rp X" kecil di bawahnya - bukan
    // kolom terpisah lagi, krn ke-2 nya terkait ERAT & lebih enak dibaca
    // bertumpuk drpd berebut kolom), AKSI. No. transaksi & status "diedit"
    // ga dihapus infonya - dipindah jadi tombol/ikon kecil di kolom Aksi
    // (title tooltip nampilin detail lengkapnya saat di-hover/tap-hold),
    // bukan teks panjang yg numpuk & bikin baris tabel jadi 2 baris.
    return (
      <tr key={p.id} style={{ borderBottom: `1px solid ${t.line}` }}>
        <td style={{ padding: "9px 10px", verticalAlign: "top" }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: t.hi, whiteSpace: "nowrap" }}>{fmtDayMonth(p.tanggal_pembayaran)}</div>
          {!withTypeCol && <div style={{ fontSize: 9.5, color: t.lo, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.created_by_name || "-"}</div>}
        </td>
        {withTypeCol && (
          <td style={{ padding: "9px 10px", verticalAlign: "top", fontSize: 10.5, fontWeight: 800, color: t.teal, whiteSpace: "nowrap" }}>{`Pembayaran ke-${idx + 1}`}</td>
        )}
        {withTypeCol && (
          <td style={{ padding: "9px 10px", verticalAlign: "top", fontSize: 10.5, fontWeight: 600, color: t.mid }}>
            Diterima oleh {p.created_by_name || "-"}
            {p.edited_at && <span style={{ fontStyle: "italic", color: t.lo }}> · diedit</span>}
          </td>
        )}
        <td style={{ padding: "9px 10px", textAlign: "right", verticalAlign: "top", whiteSpace: "nowrap" }}>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: t.teal, fontVariantNumeric: "tabular-nums" }}>+Rp {fmtID(p.nominal)}</div>
        </td>
        {/* FIX: sama kayak Edit/Hapus item di atas - dibebaskan dari gate
            `!readOnly` (yg SELALU true di tab AR). Edit/Hapus SATU baris
            pembayaran bukan aksi "range tanggal". */}
        <td style={{ padding: "9px 10px", textAlign: "right", verticalAlign: "top", whiteSpace: "nowrap" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <button type="button" title={`Salin No. Transaksi: ${p.no_transaksi}`} onClick={() => copyNoTransaksi(p.no_transaksi)}
              style={{ width: 22, height: 22, borderRadius: 6, border: "none", background: t.sub, color: t.lo, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Copy size={10} />
            </button>
            <button type="button" onClick={() => startEditPayment(p)} title="Edit pembayaran"
              style={{ width: 22, height: 22, borderRadius: 6, border: "none", background: t.sub, color: t.teal, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Pencil size={10} />
            </button>
            <button type="button" onClick={() => setDeleteTarget({ kind: "payment", item, payment: p })} title="Hapus pembayaran"
              style={{ width: 22, height: 22, borderRadius: 6, border: "none", background: t.sub, color: t.red, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Trash2 size={10} />
            </button>
          </span>
          {!withTypeCol && p.edited_at && <div title={`Diubah oleh ${p.edited_by_name || "-"}`} style={{ fontSize: 8.5, color: t.lo, fontStyle: "italic", marginTop: 3 }}>diedit</div>}
        </td>
      </tr>
    );
  }

  const detailView = selectedItem && (
    <>
      <button type="button" onClick={() => setView("list")} style={{ background: "none", border: "none", color: t.mid, fontSize: 11.5, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5, marginBottom: 10, padding: 0 }}>
        <ChevronLeft size={13} /> Kembali
      </button>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12, gap: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: t.hi }}>Detail Piutang — {dseName || dseCode}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <ArStatusPill t={t} lunas={selectedItem.lunas} />
          {/* FIX: sama kayak di atas - dibebaskan dari gate `!readOnly`. */}
          {!editItemOpen && (
            <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <button type="button" title="Edit Piutang" onClick={() => startEditItem(selectedItem)} style={{ background: "none", border: "none", color: t.teal, cursor: "pointer", display: "flex" }}><Pencil size={13} /></button>
              <button type="button" title="Hapus Piutang" onClick={() => setDeleteTarget({ kind: "item", item: selectedItem })} style={{ background: "none", border: "none", color: t.red, cursor: "pointer", display: "flex" }}><Trash2 size={13} /></button>
            </span>
          )}
        </div>
      </div>

      {editItemOpen ? (
        <div style={{ padding: 12, borderRadius: 10, border: `1px solid ${t.teal}`, marginBottom: 12 }}>
          <div style={labelStyle}>Tanggal Transaksi</div>
          <input type="date" onClick={(ev) => { if (!ev.currentTarget.disabled) ev.currentTarget.showPicker?.(); }} value={editItemTanggal} onChange={(ev) => setEditItemTanggal(ev.target.value)}
            style={{ width: "100%", padding: "7px 10px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12.5, fontWeight: 600, fontFamily: FONT, outline: "none", boxSizing: "border-box" }} />
          <div style={{ marginTop: 8 }}>
            <div style={labelStyle}>Jumlah Piutang</div>
            <MoneyInput t={t} value={editItemTotal} onChange={setEditItemTotal} accent={t.red} prefix="Rp" />
          </div>
          {fRaw(editItemTotal) < selectedItem.paid && (
            <div style={{ marginTop: 6, fontSize: 10.5, color: t.amber, fontWeight: 600, display: "flex", alignItems: "center", gap: 4 }}>
              <AlertTriangle size={10} /> Jumlah baru lebih kecil dari yg sudah dibayar (Rp {fmtID(selectedItem.paid)}).
            </div>
          )}
          <div style={{ marginTop: 8 }}>
            <div style={labelStyle}>Jatuh Tempo</div>
            <input type="date" onClick={(ev) => { if (!ev.currentTarget.disabled) ev.currentTarget.showPicker?.(); }} value={editItemJatuhTempo} onChange={(ev) => setEditItemJatuhTempo(ev.target.value)}
              style={{ width: "100%", padding: "7px 10px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12.5, fontWeight: 600, fontFamily: FONT, outline: "none", boxSizing: "border-box" }} />
          </div>
          <div style={{ marginTop: 8 }}>
            <div style={labelStyle}>Catatan</div>
            <textarea value={editItemCatatan} onChange={(ev) => setEditItemCatatan(ev.target.value.toUpperCase())} rows={2} maxLength={100}
              style={{ width: "100%", padding: "7px 10px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12.5, fontWeight: 600, fontFamily: FONT, outline: "none", boxSizing: "border-box", resize: "vertical" }} />
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
            <button type="button" onClick={cancelEditItem} style={{ flex: 1, height: 32, borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}>Batal</button>
            <button type="button" onClick={() => confirmEditItem(selectedItem)} disabled={busy} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 5, height: 32, borderRadius: 8, border: "none", background: t.teal, color: "#fff", fontSize: 11.5, fontWeight: 700, cursor: busy ? "default" : "pointer", opacity: busy ? 0.6 : 1 }}>
              {busy ? <Loader2 size={12} className="spin" /> : <Save size={12} />} Simpan
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
          <div style={{ padding: "9px 11px", borderRadius: 10, background: t.sub }}>
            <div style={labelStyle}>Tanggal Transaksi</div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: t.hi }}>{fmtDayMonth(selectedItem.tanggal_transaksi)}</div>
          </div>
          <div style={{ padding: "9px 11px", borderRadius: 10, background: t.sub }}>
            <div style={labelStyle}>Jatuh Tempo</div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: t.hi, display: "flex", alignItems: "center", gap: 4 }}><Clock size={11} /> {fmtDayMonth(selectedItem.jatuh_tempo)}</div>
          </div>
          <div style={{ padding: "9px 11px", borderRadius: 10, background: t.sub }}>
            <div style={labelStyle}>Total</div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: t.hi }}>Rp {fmtID(selectedItem.total)}</div>
          </div>
          <div style={{ padding: "9px 11px", borderRadius: 10, background: t.sub }}>
            <div style={labelStyle}>Belum Dibayar</div>
            <div style={{ fontSize: 12.5, fontWeight: 800, color: selectedItem.lunas ? t.teal : t.red }}>Rp {fmtID(selectedItem.belumDibayar)}</div>
          </div>
        </div>
      )}

      {!editItemOpen && selectedItem.catatan && <div style={{ fontSize: 11.5, color: t.mid, marginBottom: 12, lineHeight: 1.4 }}>{selectedItem.catatan}</div>}

      {!payOpen && actionErr && <div style={{ marginBottom: 10, fontSize: 11, fontWeight: 600, color: t.red }}>{actionErr}</div>}

      <div style={{ fontSize: 11.5, fontWeight: 800, color: t.hi, marginBottom: 8, display: "flex", alignItems: "center", gap: 5 }}>
        <History size={12} /> Riwayat Pembayaran
      </div>

      {selectedItem.payments.length === 0 ? (
        <div style={{ padding: 16, textAlign: "center", color: t.lo, fontSize: 12, background: t.sub, borderRadius: 10 }}>Belum ada pembayaran.</div>
      ) : (
        <div style={{ borderRadius: 10, border: `1px solid ${t.line}`, overflow: "hidden", maxHeight: inline ? "none" : "40vh", overflowY: inline ? "visible" : "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ background: t.sub }}>
                <th style={{ textAlign: "left", padding: "7px 10px", fontSize: 9.5, fontWeight: 700, color: t.lo, textTransform: "uppercase", letterSpacing: 0.2, position: "sticky", top: 0, background: t.sub }}>Tanggal</th>
                <th style={{ textAlign: "right", padding: "7px 10px", fontSize: 9.5, fontWeight: 700, color: t.lo, textTransform: "uppercase", letterSpacing: 0.2, position: "sticky", top: 0, background: t.sub }}>Nominal</th>
                <th style={{ textAlign: "right", padding: "7px 10px", fontSize: 9.5, fontWeight: 700, color: t.lo, textTransform: "uppercase", letterSpacing: 0.2, position: "sticky", top: 0, background: t.sub }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {selectedItem.payments.map((p) => paymentRow(selectedItem, p))}
            </tbody>
          </table>
        </div>
      )}

      {/* FIX: sama kelas bug - form "Pembayaran" di detail view juga
          dibebaskan dari gate !readOnly. */}
      {!selectedItem.lunas && (
        payOpen ? (
          <div style={{ marginTop: 12, padding: 12, borderRadius: 10, border: `1px solid ${t.line}` }}>
            <div style={labelStyle}>Jumlah Bayar</div>
            <MoneyInput t={t} value={payNominal} onChange={setPayNominal} accent={t.teal} big prefix="Rp" />
            <div style={{ marginTop: 8 }}>
              <div style={labelStyle}>Tanggal Bayar</div>
              <input type="date" onClick={(ev) => { if (!ev.currentTarget.disabled) ev.currentTarget.showPicker?.(); }} value={payTanggal} onChange={(ev) => setPayTanggal(ev.target.value)}
                style={{ width: "100%", padding: "7px 10px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12.5, fontWeight: 600, fontFamily: FONT, outline: "none", boxSizing: "border-box" }} />
            </div>
            <div style={{ marginTop: 8 }}>
              <div style={labelStyle}>Keterangan</div>
              <textarea value={payKeterangan} onChange={(ev) => { setPayKeterangan(ev.target.value.toUpperCase()); if (payKeteranganErr) setPayKeteranganErr(false); }} rows={2} maxLength={100} placeholder="cth. TRANSFER BCA, TUNAI, DLL"
                style={{ width: "100%", padding: "7px 10px", borderRadius: 8, border: `1px solid ${payKeteranganErr ? t.red : t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12.5, fontWeight: 600, fontFamily: FONT, outline: "none", boxSizing: "border-box", resize: "vertical" }} />
              {payKeteranganErr && <div style={{ fontSize: 10.5, color: t.red, marginTop: 3, fontWeight: 600 }}>Keterangan pembayaran wajib diisi.</div>}
            </div>
            {actionErr && <div style={{ marginTop: 8, fontSize: 11, fontWeight: 600, color: t.red }}>{actionErr}</div>}
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button type="button" onClick={() => setPayOpen(false)} style={{ flex: 1, height: 36, borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Batal</button>
              <button type="button" onClick={() => confirmPayment(selectedItem, payNominal, payTanggal, payKeterangan)} disabled={busy} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, height: 36, borderRadius: 9, border: "none", background: t.teal, color: "#fff", fontSize: 12, fontWeight: 700, cursor: busy ? "default" : "pointer", opacity: busy ? 0.6 : 1 }}>
                {busy ? <Loader2 size={13} className="spin" /> : <Save size={13} />} Simpan
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => { setPayNominal(0); setPayTanggal(entryDate); setPayKeterangan(""); setPayKeteranganErr(false); setPayOpen(true); }} style={{ width: "100%", marginTop: 12, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, height: 38, borderRadius: 9, border: "none", background: t.teal, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
            <CircleDollarSign size={13} /> Pembayaran
          </button>
        )
      )}
    </>
  );

  // Picker "pilih item yg mau dibayar" - entry point BARU (openPayEntry)
  // untuk kasus DSE punya 2+ item piutang belum lunas. Alokasi tetap MANUAL
  // (user yg klik item mana), tapi list ini disusun utk membantu keputusan:
  // diurutkan jatuh tempo TERDEKAT dulu (nudge visual ke urgensi, tanpa
  // memaksa FIFO), + badge TERLAMBAT/merah, segera/amber, aman/netral, +
  // nominal belum dibayar & catatan supaya user bisa bandingkan antar item
  // tanpa harus buka detail satu-satu dulu.
  const pickerView = (
    <>
      <button type="button" onClick={() => setView("list")} style={{ background: "none", border: "none", color: t.mid, fontSize: 11.5, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5, marginBottom: 10, padding: 0 }}>
        <ChevronLeft size={13} /> Kembali
      </button>
      <div style={{ fontSize: 14, fontWeight: 800, color: t.hi, marginBottom: 4, display: "flex", alignItems: "center", gap: 7 }}>
        <CircleDollarSign size={14} color={t.teal} /> Pilih Piutang yang Dibayar
      </div>
      <div style={{ fontSize: 11.5, color: t.lo, marginBottom: 12, lineHeight: 1.4 }}>
        {dseName ? `${dseName} — ` : ""}{unpaidItemsSorted.length} transaksi belum lunas, diurutkan dari jatuh tempo paling mendesak.
      </div>

      {unpaidItemsSorted.length > 1 && (
        <div style={{ fontSize: 9.5, fontWeight: 800, color: t.lo, letterSpacing: 0.3, marginBottom: 7 }}>PILIH SALAH SATU CARA BAYAR</div>
      )}

      {/* Opsi tambahan (permintaan user): kalau DSE bayar 1 nominal gabungan
          yg nutup lebih dari 1 piutang sekaligus (cth piutang A 500rb +
          piutang B 300rb, lalu bayar 600rb), ga perlu pilih 1 item & input
          manual berkali-kali - masukkan total bayarnya di sini, sistem
          otomatis bagi ke piutang TERTUA dulu (lihat komentar
          unpaidItemsByAge). Picker manual di bawah tetap ada & tetap jadi
          cara default (sesuai preferensi user sebelumnya). */}
      {unpaidItemsSorted.length > 1 && (
        <div style={{ marginBottom: 14, borderRadius: 10, border: `1.5px solid ${t.teal}55`, background: `${t.teal}0d`, overflow: "hidden" }}>
          <button type="button" onClick={() => setAutoPayOpen((v) => !v)}
            style={{ width: "100%", textAlign: "left", padding: "11px 12px", background: "none", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, fontWeight: 800, color: t.hi }}>
              <span style={{ fontSize: 8.5, fontWeight: 800, color: t.teal, background: `${t.teal}1a`, borderRadius: 5, padding: "2px 6px", letterSpacing: 0.2, whiteSpace: "nowrap" }}>OPSI 1</span>
              <CircleDollarSign size={13} color={t.teal} /> Bayar Gabungan (Alokasi Otomatis)
            </span>
            {autoPayOpen ? <ChevronLeft size={13} style={{ transform: "rotate(-90deg)" }} color={t.mid} /> : <ChevronRight size={13} style={{ transform: "rotate(90deg)" }} color={t.mid} />}
          </button>
          {!autoPayOpen && (
            <div style={{ padding: "0 12px 11px", fontSize: 10.5, color: t.mid, lineHeight: 1.4 }}>
              Satu nominal, otomatis dibagi ke piutang paling lama (tertua) dulu. Cocok kalau DSE bayar sekaligus untuk beberapa transaksi.
            </div>
          )}
          {autoPayOpen && (
            <div style={{ padding: "0 12px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", gap: 8 }}>
                <label style={{ flex: 1.3, display: "flex", flexDirection: "column", gap: 3 }}>
                  <span style={{ fontSize: 10, fontWeight: 700, color: t.mid }}>Total Dibayar</span>
                  <MoneyInput t={t} value={autoPayNominal} onChange={setAutoPayNominal} accent={t.teal} prefix="Rp" />
                </label>
                <label style={{ flex: 1, display: "flex", flexDirection: "column", gap: 3 }}>
                  <span style={{ fontSize: 10, fontWeight: 700, color: t.mid }}>Tanggal Bayar</span>
                  <input type="date" onClick={(ev) => { if (!ev.currentTarget.disabled) ev.currentTarget.showPicker?.(); }} value={autoPayTanggal || entryDate} onChange={(ev) => setAutoPayTanggal(ev.target.value)}
                    style={{ height: 34, borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12, fontWeight: 600, padding: "0 8px", fontFamily: FONT }} />
                </label>
              </div>

              {fRaw(autoPayNominal) > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: "8px 9px", borderRadius: 8, background: t.sub, border: `1px solid ${t.line}` }}>
                  {autoAllocationPreview.alokasi.map(({ item: it, bagian }) => (
                    <div key={it.id} style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, fontSize: 10.5 }}>
                      <span style={{ color: bagian > 0 ? t.mid : t.lo, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {fmtDayMonth(it.tanggal_transaksi)}{it.catatan ? ` · ${it.catatan}` : ""}
                      </span>
                      <span style={{ fontWeight: 700, color: bagian > 0 ? t.teal : t.lo, whiteSpace: "nowrap" }}>
                        {bagian > 0 ? `Rp ${fmtID(bagian)}` : "—"}
                      </span>
                    </div>
                  ))}
                  {autoAllocationPreview.sisaTidakTerpakai > 0 && (
                    <div style={{ marginTop: 2, paddingTop: 6, borderTop: `1px dashed ${t.line}`, fontSize: 10, fontWeight: 700, color: t.amber }}>
                      Sisa Rp {fmtID(autoAllocationPreview.sisaTidakTerpakai)} melebihi total piutang belum lunas — tidak akan dipakai.
                    </div>
                  )}
                </div>
              )}

              {actionErr && <div style={{ fontSize: 11, fontWeight: 600, color: t.red }}>{actionErr}</div>}

              <button type="button" onClick={async () => { await confirmAutoAllocatePayment(autoPayNominal, autoPayTanggal); }} disabled={busy || fRaw(autoPayNominal) <= 0}
                style={{ height: 36, borderRadius: 9, border: "none", background: t.teal, color: "#fff", fontSize: 12, fontWeight: 700, cursor: (busy || fRaw(autoPayNominal) <= 0) ? "default" : "pointer", opacity: (busy || fRaw(autoPayNominal) <= 0) ? 0.6 : 1 }}>
                Konfirmasi Alokasi Otomatis
              </button>
            </div>
          )}
        </div>
      )}

      {!autoPayOpen && actionErr && <div style={{ marginBottom: 10, fontSize: 11, fontWeight: 600, color: t.red }}>{actionErr}</div>}

      {unpaidItemsSorted.length > 1 && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "2px 0 10px" }}>
          <div style={{ flex: 1, height: 1, background: t.line }} />
          <span style={{ fontSize: 9.5, fontWeight: 800, color: t.lo, letterSpacing: 0.3, whiteSpace: "nowrap" }}>OPSI 2 — PILIH SATU TRANSAKSI</span>
          <div style={{ flex: 1, height: 1, background: t.line }} />
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: inline ? "none" : "55vh", overflowY: inline ? "visible" : "auto" }}>
        {unpaidItemsSorted.map((it) => {
          const todayIso = entryDate || new Date().toISOString().slice(0, 10);
          const msPerDay = 86400000;
          let daysDiff = null;
          try { daysDiff = Math.round((new Date(it.jatuh_tempo + "T00:00:00") - new Date(todayIso + "T00:00:00")) / msPerDay); } catch { daysDiff = null; }
          const isOverdue = daysDiff != null && daysDiff < 0;
          const isSoon = daysDiff != null && daysDiff >= 0 && daysDiff <= 7;
          const urgentColor = isOverdue ? t.red : isSoon ? t.amber : t.mid;
          const urgentBg = isOverdue ? t.redBg : isSoon ? t.amberBg : t.sub;
          const badgeLabel = daysDiff == null ? null : isOverdue ? `TERLAMBAT ${Math.abs(daysDiff)} HARI` : daysDiff === 0 ? "JATUH TEMPO HARI INI" : isSoon ? `${daysDiff} HARI LAGI` : `${daysDiff} HARI LAGI`;
          return (
            <button key={it.id} type="button" onClick={() => choosePayItem(it)}
              style={{ textAlign: "left", padding: "11px 12px", borderRadius: 10, border: `1.5px solid ${isOverdue ? t.red : isSoon ? t.amber : t.line}`, background: t.sub, cursor: "pointer", transition: "transform 0.1s, box-shadow 0.1s" }}
              onMouseEnter={(ev) => { ev.currentTarget.style.boxShadow = `0 0 0 2px ${isOverdue ? t.red : isSoon ? t.amber : t.teal}22`; }}
              onMouseLeave={(ev) => { ev.currentTarget.style.boxShadow = "none"; }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                {badgeLabel && (
                  <span style={{ fontSize: 9.5, fontWeight: 800, color: urgentColor, background: urgentBg, borderRadius: 6, padding: "3px 7px", display: "flex", alignItems: "center", gap: 3, whiteSpace: "nowrap" }}>
                    <Clock size={9} /> {badgeLabel}
                  </span>
                )}
                <span style={{ fontSize: 10, color: t.lo, fontWeight: 600, marginLeft: "auto", whiteSpace: "nowrap" }}>Dibuat {fmtDayMonth(it.tanggal_transaksi)}</span>
              </div>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginTop: 7, gap: 8 }}>
                <span style={{ fontSize: 10.5, color: t.mid, display: "flex", alignItems: "center", gap: 3, whiteSpace: "nowrap" }}>
                  <Clock size={10} /> Jatuh Tempo {fmtDayMonth(it.jatuh_tempo)}
                </span>
                <span style={{ fontSize: 14, fontWeight: 800, color: urgentColor, whiteSpace: "nowrap" }}>Rp {fmtID(it.belumDibayar)}</span>
              </div>
              {it.catatan && (
                <div style={{ fontSize: 10.5, color: t.mid, marginTop: 5, lineHeight: 1.35, overflow: "hidden", textOverflow: "ellipsis", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                  {it.catatan}
                </div>
              )}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 4, marginTop: 7, color: t.teal, fontSize: 10.5, fontWeight: 700 }}>
                Bayar Ini <ChevronRight size={12} />
              </div>
            </button>
          );
        })}
      </div>
    </>
  );

  const legacyView = (
    <>
      <button type="button" onClick={() => setView("list")} style={{ background: "none", border: "none", color: t.mid, fontSize: 11.5, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5, marginBottom: 10, padding: 0 }}>
        <ChevronLeft size={13} /> Kembali
      </button>
      <div style={{ fontSize: 12.5, color: t.lo, marginBottom: 10, lineHeight: 1.4 }}>
        Ledger lama (sebelum per-transaksi) — tersimpan permanen, hanya utk referensi.
      </div>
      {legacyLoading ? (
        <div style={{ padding: 20, textAlign: "center", color: t.lo, fontSize: 12 }}>Memuat...</div>
      ) : legacyRows.length === 0 ? (
        <div style={{ padding: 20, textAlign: "center", color: t.lo, fontSize: 12 }}>Tidak ada riwayat ledger lama.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: "50vh", overflowY: "auto" }}>
          {legacyRows.map((r) => (
            <div key={r.id} style={{ padding: "10px 12px", borderRadius: 10, border: `1px solid ${t.line}`, background: t.sub }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: t.mid }}>{r.jenis}</span>
                <span style={{ fontSize: 10.5, color: t.lo }}>{fmtDayMonth(r.tanggal)}</span>
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: t.hi, marginTop: 4 }}>Rp {fmtID(r.nominal)}</div>
              {r.catatan && <div style={{ fontSize: 11, color: t.mid, marginTop: 3 }}>{r.catatan}</div>}
            </div>
          ))}
        </div>
      )}
    </>
  );

  const formContent = view === "list" ? listView : view === "create" ? createView : view === "detail" ? detailView : view === "pay-picker" ? pickerView : legacyView;

  return (
    <>
      {!inline && (
        // UPDATE (permintaan user - keputusan UX: pisahkan "Sisa" jadi 2
        // kolom - "Sisa Piutang" (nominal polos) & "Status" (pill
        // Lunas/Belum Lunas + tombol buka modal, karena di situ user
        // natural-nya klik utk kelola piutang yg belum lunas), tambah
        // kolom "Jatuh Tempo" & "Keterangan" (transaksi belum lunas dgn
        // jatuh tempo terdekat). Urutan final: Total Piutang, Total
        // Dibayar, Sisa Piutang, Status, Jatuh Tempo, Keterangan - SATU
        // tombol per baris (di kolom Status), bukan diduplikasi.
        //
        // UPDATE (permintaan user - "jika di hover apakah bisa menampilkan
        // keterangan detailnya misal rincian piutang, rincian pembayaran,
        // rincian jatuh tempo jika ada beberapa piutang"): kolom2 di bawah
        // ini NILAI AGREGAT (total semua `items` per DSE) - kalau DSE punya
        // >1 item piutang, angka agregat itu nyembunyiin rincian per item
        // (jumlah masing2, tanggal jatuh tempo masing2, pembayaran
        // masing2). Ditambahkan tooltip hover (onCellEnter/onCellLeave di
        // bawah) yg nunjukin breakdown lengkap per item - CUMA kalau
        // items.length > 1 (kalau cuma 1 item, angka agregat = angka item
        // itu sendiri, tooltip jadi redundant, jadi di-skip - pola sama
        // kyk unpaidItemsSorted.length <= 1 auto-skip di openPayEntry).
        // Dibuat CSS/JS-hover ringan (bukan nambah state per-row di parent
        // list), posisinya pakai createPortal ke document.body + "fixed"
        // dari getBoundingClientRect sel yg dihover - PERSIS pola yg sama
        // dgn RankMetricMenu/categoryMenuPortal (lihat komentar di atasnya)
        // - supaya TIDAK ketutup/kepotong overflow-x:auto container tabel
        // atau ketindihan kolom Aksi yg position:sticky. pointerEvents:
        // "none" di card tooltip supaya murni informatif, ga ganggu klik
        // apapun di baris (termasuk ga nge-trigger buka modal Edit AR).
        <>
          {/* UPDATE (permintaan user - "kalo loading tunjukkan bahwa
              loading"): ke-4 kolom AR ini (Total Piutang/Total Dibayar/
              Sisa Piutang/Status) dihitung dari `items` yg di-fetch
              SENDIRI per baris (lihat setItemsLoading di atas) - SELAMA
              fetch itu belum selesai, `items` masih array kosong, jadi
              angka2 ini keliatan "Rp 0" & status "LUNAS" padahal cuma
              BELUM KETAHUAN, bukan beneran lunas - menyesatkan kalau
              dibiarkan diam2 seolah data final. Sekarang selama
              `itemsLoading`, ke-4 kolom ini diganti skeleton pulsing
              (NumSkeleton, pola sama kyk StatTile ringkasan atas) biar
              user jelas lihat "masih dimuat", bukan baca angka final yg
              keliru. */}
          {/* UPDATE (permintaan user - "rapikan untuk ar ini, buat sangat
              bagus, dan utk kolom yg free buat berbeda sendiri"): grup
              kolom AR (Total Piutang..Keterangan) dipoles total -
              background grup dikasih tint abu sangat tipis (`t.sub`)
              biar KETERLIHATAN sbg 1 grup terpisah dari kolom identitas
              DSE di kiri (border pemisah tegas tetap ada), angka
              Total Piutang/Dibayar jadi tabular-nums biar rata digit.
              Status "bebas piutang" (DSE yg emang GA PERNAH punya
              transaksi, `!hasAr`) dikasih badge NETRAL abu2 "Bebas"
              (bukan hijau "LUNAS" yg nyiratnya "lunas krn dibayar") +
              angka2 di baris itu didimkan (t.lo, bukan warna tegas)
              supaya baris yg emang ga ada aktivitas piutang keliatan
              beda sekilas dari baris yg ADA riwayat piutang (baik yg
              masih belum lunas maupun yg udah lunas dibayar). */}
          <td onClick={(ev) => ev.stopPropagation()} onMouseEnter={(ev) => onCellEnter(ev, "piutang")} onMouseLeave={onCellLeave} style={{ padding: "10px 12px", minWidth: 110, textAlign: "right", borderLeft: `2px solid ${t.line}`, background: t.sub, cursor: "default", fontWeight: 700, color: hasAr ? t.hi : t.lo, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", transition: "filter 0.12s, box-shadow 0.12s" }}>
            {itemsLoading ? <NumSkeleton t={t} width={64} height={14} /> : <>Rp {fmtID(totalUtang)}</>}
          </td>
          <td onClick={(ev) => ev.stopPropagation()} onMouseEnter={(ev) => onCellEnter(ev, "dibayar")} onMouseLeave={onCellLeave} style={{ padding: "10px 12px", minWidth: 110, textAlign: "right", background: t.sub, cursor: "default", fontWeight: 700, color: hasAr ? t.teal : t.lo, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", transition: "filter 0.12s, box-shadow 0.12s" }}>
            {itemsLoading ? <NumSkeleton t={t} width={64} height={14} /> : <>Rp {fmtID(totalBayar)}</>}
          </td>
          <td onClick={(ev) => ev.stopPropagation()} onMouseEnter={(ev) => onCellEnter(ev, "sisa")} onMouseLeave={onCellLeave} style={{ padding: "10px 12px", minWidth: 110, textAlign: "right", background: t.sub, cursor: "default", fontWeight: 700, color: !hasAr ? t.lo : lunasCurrent ? t.teal : t.red, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", transition: "filter 0.12s, box-shadow 0.12s" }}>
            {/* FIX: pakai totalPiutang (live, dari items) - bukan prop
                `outstanding` yg SELALU 0 di tab AR (lihat komentar di
                `lunasCurrent` di atas). */}
            {itemsLoading ? <NumSkeleton t={t} width={64} height={14} /> : <>Rp {fmtID(totalPiutang)}</>}
          </td>
          <td onClick={(ev) => ev.stopPropagation()} onMouseEnter={(ev) => onCellEnter(ev, "sisa")} onMouseLeave={onCellLeave} style={{ padding: "10px 12px", minWidth: 118, background: t.sub, cursor: "default", transition: "filter 0.12s, box-shadow 0.12s" }}>
            {itemsLoading ? <NumSkeleton t={t} width={78} height={18} /> : !hasAr ? (
              <span style={{ fontSize: 10, fontWeight: 800, color: t.lo, background: t.inputBg, border: `1px solid ${t.inputBd}`, borderRadius: 6, padding: "3px 8px", display: "flex", alignItems: "center", gap: 3, whiteSpace: "nowrap", width: "fit-content" }}>
                <Minus size={9} /> BEBAS
              </span>
            ) : (
              <span style={{ fontSize: 10, fontWeight: 800, color: lunasCurrent ? t.teal : t.red, background: lunasCurrent ? t.tealBg : t.redBg, borderRadius: 6, padding: "3px 8px", display: "flex", alignItems: "center", gap: 3, whiteSpace: "nowrap", width: "fit-content" }}>
                {lunasCurrent && <Check size={9} />} {lunasCurrent ? "LUNAS" : "BELUM LUNAS"}
              </span>
            )}
          </td>
          <td onClick={(ev) => ev.stopPropagation()} onMouseEnter={onCellEnter} onMouseLeave={onCellLeave} style={{ padding: "10px 12px", minWidth: 128, background: t.sub, cursor: "default", whiteSpace: "nowrap", transition: "filter 0.12s, box-shadow 0.12s" }}>
            {nearestUnpaid ? (
              <span style={{ fontSize: 11.5, fontWeight: 700, color: nearestOverdue ? t.red : t.mid, display: "flex", alignItems: "center", gap: 3 }}>
                <Clock size={10} /> {fmtDayMonth(nearestUnpaid.jatuh_tempo)}
              </span>
            ) : (
              <span style={{ fontSize: 11.5, color: t.lo }}>—</span>
            )}
          </td>
          {/* UPDATE (permintaan user - "buat lebih bagus lagi ui nya saat
              di hover"): tooltip breakdown dipoles - masuk pakai animasi
              `.periodFade` yg sama dgn dropdown Download Laporan (fade +
              translateY + scale halus, bukan "nyentak" langsung muncul),
              header dikasih ikon + dseCode jadi chip kecil terpisah
              (bukan nempel 1 baris sama "Rincian N Piutang" biar ga
              padat/susah dipisahin mata), tiap item piutang skrg jadi
              "kartu" sendiri (background t.sub, radius, border) dgn
              accent bar warna di kiri (teal kalau LUNAS, merah kalau
              BELUM LUNAS) - biar status tiap item kebaca sekilas tanpa
              harus baca badge teksnya, konsisten sama pola accent-bar yg
              dipakai di tempat lain file ini (badge urgent, dll). */}
          {/* UPDATE (permintaan user - "ini harusnya informasinya sesuai
              dengan yang di hover, misalkan yang di hover total piutang
              total 1,5 juta maka dia akan menampilkan rincian pembentuk
              1.5 juta tersebut"): konten tooltip skrg ngikutin `kind` dari
              sel yg di-hover (lihat onCellEnter) - hover "Total Piutang"
              nampilin rincian nilai KOTOR tiap item (jumlahnya = angka di
              sel itu), hover "Total Dibayar" nampilin rincian nilai yg
              SUDAH DIBAYAR per item (jumlahnya = Total Dibayar), hover
              "Sisa Piutang"/Status nampilin rincian SISA belum dibayar
              per item (jumlahnya = Sisa Piutang) - jadi apapun kolom yg
              di-hover, total rincian di tooltip SELALU persis sama dgn
              angka di sel tsb, ga ada lagi yg ga nyambung. */}
          {hoverTipPos && items.length > 1 && typeof document !== "undefined" && (() => {
            const tipKind = hoverTipPos.kind || "piutang";
            const tipItems = tipKind === "dibayar" ? items.filter((it) => it.paid > 0) : tipKind === "sisa" ? items.filter((it) => it.belumDibayar > 0) : items;
            const tipTitle = tipKind === "dibayar" ? `Rincian ${tipItems.length} Pembayaran` : tipKind === "sisa" ? `Rincian ${tipItems.length} Sisa Piutang` : `Rincian ${items.length} Piutang`;
            const amountOf = (it) => (tipKind === "dibayar" ? it.paid : tipKind === "sisa" ? it.belumDibayar : it.total);
            return createPortal(
              <div className="periodFade" style={{ position: "fixed", left: hoverTipPos.x, top: hoverTipPos.y, zIndex: 9999, width: 300, maxHeight: 360, overflowY: "auto", background: t.card, border: `1px solid ${t.line}`, borderRadius: 12, boxShadow: "0 10px 32px rgba(0,0,0,0.26)", padding: 12, pointerEvents: "none", transformOrigin: "top right" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 9, paddingBottom: 9, borderBottom: `1px solid ${t.line}`, fontSize: 11, fontWeight: 800, color: t.hi }}>
                  <CircleDollarSign size={12} color={t.teal} /> {tipTitle}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  {tipItems.length === 0 ? (
                    <div style={{ fontSize: 11, color: t.lo, textAlign: "center", padding: "6px 0" }}>Tidak ada data.</div>
                  ) : tipItems.map((it) => (
                    <div key={it.id} style={{ display: "flex", gap: 8, borderRadius: 8, background: t.sub, border: `1px solid ${t.line}`, borderLeft: `3px solid ${it.lunas ? t.teal : t.red}`, padding: "7px 9px" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                          <span style={{ fontSize: 11.5, fontWeight: 800, color: t.hi }}>Rp {fmtID(amountOf(it))}</span>
                          <span style={{ fontSize: 9, fontWeight: 800, color: it.lunas ? t.teal : t.red, background: it.lunas ? t.tealBg : t.redBg, borderRadius: 6, padding: "2px 6px", whiteSpace: "nowrap" }}>
                            {it.lunas ? "LUNAS" : "BELUM LUNAS"}
                          </span>
                        </div>
                        <div style={{ fontSize: 10, color: t.lo, marginTop: 2 }}>
                          Dibuat {fmtDayMonth(it.tanggal_transaksi)} · Jatuh Tempo {fmtDayMonth(it.jatuh_tempo)}
                        </div>
                        {it.catatan && (
                          <div style={{ fontSize: 10, color: t.mid, marginTop: 2, fontStyle: "italic", lineHeight: 1.3 }}>{it.catatan}</div>
                        )}
                        {it.payments.length > 0 && (
                          <div style={{ marginTop: 4, paddingLeft: 8, borderLeft: `2px solid ${t.line}`, display: "flex", flexDirection: "column", gap: 2 }}>
                            {it.payments.map((p) => (
                              <div key={p.id} style={{ fontSize: 10, color: t.teal }}>
                                + Rp {fmtID(p.nominal)} pada {fmtDayMonth(p.tanggal_pembayaran)}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>,
              document.body
            );
          })()}
          {/* UPDATE (permintaan user - "pada ar, kolom catatan hilangkan
              saja, ganti dengan kolom AKSI, isinya button EDIT AR"): kolom
              "Aksi" - satu tombol berlabel jelas "Edit AR" yg buka modal
              list piutang (openList, state lokal di komponen ini) - ini
              SEKARANG jadi satu-satunya trigger (tombol ikon di kolom
              Status di atas dihapus, supaya ga redundan 2 tombol utk 1
              aksi yg sama; kolom Status jadi pill status polos saja).
              FIX (bug "aksinya cuma —, ga pernah muncul"): sebelumnya
              tombol ini dibungkus `!readOnly`, PADAHAL `readOnly` yg
              dikirim ke komponen ini DIIKAT LANGSUNG ke `isRangeMode`
              (lihat pemanggilan <ArPiutangInput readOnly={isRangeMode}
              .../> & <DseInputRow readOnly={isRangeMode}.../>), yg
              artinya SELALU true kapanpun tab AR nampilin lebih dari 1
              tanggal (mode Full Month / range, TAMPILAN DEFAULT tab AR)
              - jadi tombolnya GA PERNAH kelihatan, selalu fallback ke
              "—", persis pola bug yg udah diperbaiki di tab Info (lihat
              komentar `isRangeMode` di atas). Buka modal piutang itu aksi
              CRUD piutang yg berdiri sendiri, BUKAN "edit entry data
              per-tanggal", jadi ga perlu & ga boleh digerbang readOnly -
              selalu tampil & bisa diklik di mode manapun.
              FREEZE (permintaan user - "kolom ini akan di freeze selalu
              di paling kanan"): td ini PALING KANAN tabel, jadi dibuat
              position:"sticky" + right:0 biar nempel pas tabel di-scroll
              horizontal (dibungkus overflowX:auto) - background SOLID
              (t.card) biar konten kolom lain yg scroll di baliknya ga
              numpuk transparan, + boxShadow tipis di kiri sbg pembatas
              visual drpd borderLeft biasa. */}
          <td onClick={(ev) => ev.stopPropagation()} style={{ padding: "10px 12px", minWidth: 118, cursor: "default", position: "sticky", right: 0, zIndex: 2, background: t.card, boxShadow: "-6px 0 8px -6px rgba(0,0,0,0.18)" }}>
            <button type="button" onClick={openList} title="Edit Piutang / AR" style={{ display: "flex", alignItems: "center", gap: 5, height: 28, padding: "0 11px", borderRadius: 7, border: "none", background: t.teal, color: "#fff", fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: FONT, whiteSpace: "nowrap" }}>
              <CircleDollarSign size={12} /> Edit AR
            </button>
          </td>
        </>
      )}

      {/* FIX (bug "Edit AR diklik ga ada yg terjadi" di mode Full Month/
          AR tab - TAMPILAN DEFAULT tab AR): tombol "Edit AR" di td compact
          (!inline, lihat komentar di atas tombolnya) sudah benar TIDAK
          digerbang readOnly lagi - tapi modal/panel yg dia buka (blok di
          bawah ini) KEMARIN masih dibungkus `!readOnly` juga (baik versi
          inline maupun versi modal portal non-inline), PADAHAL readOnly
          yg dikirim ke komponen ini SELALU true di mode itu (readOnly=
          {isRangeMode}, lihat pemanggilan <ArPiutangInput>) - jadi
          openList() tetap jalan (state `open` jadi true) tapi blok JSX
          modalnya sendiri render null karena `!readOnly` gugur, kelihatan
          "ga kejadian apa-apa" pas diklik. Buka/liat modal piutang itu
          aksi CRUD piutang yg berdiri sendiri (sama seperti tombolnya),
          BUKAN "edit entry data per-tanggal", jadi modalnya juga ga
          boleh digerbang readOnly - cukup gerbang `open` saja. State
          write-actions DI DALAM modal (formContent) tetap benar
          digerbang `!readOnly` di tempatnya sendiri (lihat baris2 yg
          masih pakai `!readOnly` di atas: tombol tambah/hapus/dll),
          supaya tetap read-only semestinya - cuma container modalnya
          yg harus selalu bisa muncul. */}
      {inline ? (
        open && (
          <div style={{ width: "100%", borderRadius: 14, background: t.card, padding: 16, fontFamily: FONT, boxSizing: "border-box" }}>
            {formContent}
          </div>
        )
      ) : (
        // FIX (error konsol "<tr> cannot contain a nested <div>" / hydration
        // error): komponen !inline ini dirender DI DALAM <tr> (td compact di
        // tabel AR) - modal position:fixed di atas sebelumnya JSX biasa,
        // bukan portal, jadi React menaruh <div> ini sbg anak langsung <tr>,
        // HTML tidak valid. Dibungkus createPortal ke document.body, sama
        // persis pola yg sudah dipakai modal "Cetak Laporan" (showCetak) di
        // bawah komponen ini - keluar dari pohon <table> sepenuhnya.
        open && typeof document !== "undefined" && createPortal(
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={requestClose}>
            {/* UPDATE (permintaan user - "buat responsive lebarkan sesuai
                ukuran layar agar mudah dibaca"): popup Piutang/AR ini
                sebelumnya dipatok maxWidth:420 TETAP di semua ukuran layar
                - begitu isinya ada tabel gabungan 5-kolom (Tanggal/Jenis/
                Keterangan/Nominal/Aksi), 420px jelas kesempitan, teks &
                angka kepotong/numpuk. Diganti `min(640px, 94vw)` - di
                layar lebar modal melebar sampai 640px (jauh lebih lega
                utk tabel), di HP tetap aman (94vw, ga pernah nabrak tepi
                layar). */}
            <div onClick={(ev) => ev.stopPropagation()} style={{ width: "100%", maxWidth: "min(860px, 96vw)", maxHeight: "90vh", overflowY: "auto", borderRadius: 16, background: t.card, boxShadow: "0 20px 60px rgba(0,0,0,0.35)", padding: 20, fontFamily: FONT, boxSizing: "border-box" }}>
              {formContent}
            </div>
          </div>,
          document.body
        )
      )}

      {inline && readOnly && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "nowrap" }}>
          <span title="AR Saat Ini" style={{ fontSize: 11.5, fontWeight: 600, color: t.mid, whiteSpace: "nowrap", flexShrink: 0 }}>
            Rp {fmtID(totalPiutang)}
          </span>
          <span style={{ fontSize: 10, fontWeight: 800, color: lunasCurrent ? t.teal : t.red, background: lunasCurrent ? t.tealBg : t.redBg, borderRadius: 6, padding: "3px 8px", display: "flex", alignItems: "center", gap: 3, whiteSpace: "nowrap", flexShrink: 0 }}>
            {lunasCurrent && <Check size={9} />} {lunasCurrent ? "LUNAS" : `Sisa Rp ${fmtID(totalPiutang)}`}
          </span>
        </div>
      )}

      {showCetak && typeof document !== "undefined" && createPortal(
        <ArCetakLaporanModal t={t} dseCode={dseCode} dseCode3id={dseCode3id} dseName={dseName} mc={mc} branch={branch} arMonth={arMonth} report={cetakReport} profile={profile} onClose={() => setShowCetak(false)} entityNoun={entityNoun} idLabel={`ID ${entityNoun}`} nameLabel={`Nama ${entityNoun}`} showDualId={codeField === "dse_code"} showMc={codeField !== "mc"} showBranch={codeField !== "branch"} />,
        document.body
      )}

      {exportRendering && typeof document !== "undefined" && createPortal(
        <div style={{ position: "fixed", top: 0, left: -99999, width: 800, background: "#fff" }}>
          <div ref={exportCaptureRef}>
            <ArReportDoc t={t} dseCode={dseCode} dseCode3id={dseCode3id} dseName={dseName} mc={mc} branch={branch} arMonth={arMonth} report={cetakReport} generatedByName={profile?.full_name} generatedAt={new Date().toLocaleString("id-ID", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })} pageBreak={false} entityNoun={entityNoun} idLabel={`ID ${entityNoun}`} nameLabel={`Nama ${entityNoun}`} showDualId={codeField === "dse_code"} showMc={codeField !== "mc"} showBranch={codeField !== "branch"} />
          </div>
        </div>,
        document.body
      )}

      {/* Konfirmasi "Lunasi Sekaligus" - ikut pola popup konfirmasi
          vacantConfirmModal (createPortal ke document.body + tombol merah
          sbg aksi 2 utk tindakan beresiko) supaya bahasa visualnya konsisten
          dgn konfirmasi beresiko lain di file ini, bukan dialog baru. */}
      {showLunasiConfirm && typeof document !== "undefined" && createPortal(
        <div style={{ position: "fixed", inset: 0, zIndex: 9900, background: "rgba(15,23,32,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
          onClick={(ev) => { if (ev.target === ev.currentTarget && !busy) setShowLunasiConfirm(false); }}>
          <div style={{ width: "100%", maxWidth: 380, background: t.card, borderRadius: 16, boxShadow: "0 24px 60px rgba(0,0,0,0.35)", padding: 20, fontFamily: FONT }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 999, background: t.redBg, color: t.red, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <Check size={16} />
              </div>
              <div style={{ fontSize: 14.5, fontWeight: 800, color: t.hi }}>Lunasi Semua Piutang?</div>
            </div>
            <div style={{ fontSize: 12.5, color: t.mid, lineHeight: 1.6, marginBottom: 10 }}>
              Tindakan ini akan melunasi <strong style={{ color: t.hi }}>{items.filter((it) => !it.lunas).length} transaksi piutang</strong> milik <strong style={{ color: t.hi }}>{dseName || dseCode}</strong> sekaligus, masing-masing dicatat sbg pembayaran penuh hari ini.
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 10px", borderRadius: 8, background: t.redBg, marginBottom: 10 }}>
              <CircleDollarSign size={13} color={t.red} style={{ flexShrink: 0 }} />
              <span style={{ fontSize: 13.5, fontWeight: 800, color: t.red }}>Total Rp {fmtID(totalPiutang)}</span>
            </div>
            <div style={{ fontSize: 11, color: t.lo, lineHeight: 1.6, marginBottom: 16 }}>
              Nilai ini langsung memengaruhi Sisa Tunggakan {entityNoun}. Pastikan jumlahnya sudah benar sebelum melanjutkan - tindakan ini tidak bisa dibatalkan begitu tersimpan.
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" onClick={() => setShowLunasiConfirm(false)} disabled={busy}
                style={{ flex: 1, height: 36, borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
                Batal
              </button>
              <button type="button" onClick={async () => { await lunasiSekaligus(); setShowLunasiConfirm(false); }} disabled={busy}
                style={{ flex: 1, height: 36, borderRadius: 9, border: "none", background: t.red, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: busy ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, opacity: busy ? 0.7 : 1 }}>
                {busy ? <Loader2 size={13} className="spin" /> : <Check size={13} />} Ya, Lunasi Semua
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* UPDATE (permintaan user - "ada konfirmasi jika belum simpan tapi
          klik sembarang untuk tutup"): popup konfirmasi tutup - muncul
          cuma kalau `requestClose` (dipanggil dari backdrop/tombol X)
          mendeteksi ada form yg lagi diisi/diedit & belum disimpan (lihat
          `hasUnsavedChanges`). Pola & bahasa visual sama persis dgn
          showLunasiConfirm di atas, tapi pakai warna amber (peringatan,
          bukan aksi destruktif - nutup popup ga menghapus data yg SUDAH
          tersimpan, cuma buang draft yg lagi diketik). */}
      {showCloseConfirm && typeof document !== "undefined" && createPortal(
        <div style={{ position: "fixed", inset: 0, zIndex: 9900, background: "rgba(15,23,32,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
          onClick={(ev) => { if (ev.target === ev.currentTarget) setShowCloseConfirm(false); }}>
          <div style={{ width: "100%", maxWidth: 380, background: t.card, borderRadius: 16, boxShadow: "0 24px 60px rgba(0,0,0,0.35)", padding: 20, fontFamily: FONT }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 999, background: t.amber + "22", color: t.amber, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <AlertTriangle size={16} />
              </div>
              <div style={{ fontSize: 14.5, fontWeight: 800, color: t.hi }}>Tutup Tanpa Menyimpan?</div>
            </div>
            <div style={{ fontSize: 12.5, color: t.mid, lineHeight: 1.6, marginBottom: 16 }}>
              Ada isian yang belum disimpan. Kalau ditutup sekarang, isian itu akan hilang.
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" onClick={() => setShowCloseConfirm(false)}
                style={{ flex: 1, height: 36, borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
                Batal
              </button>
              <button type="button" onClick={discardAndClose}
                style={{ flex: 1, height: 36, borderRadius: 9, border: "none", background: t.red, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                <X size={13} /> Ya, Tutup
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Konfirmasi hapus (item piutang ATAU 1 pembayaran) - permintaan
          user: "buat dengan ui yang sangat bagus" + jangan trash-icon
          polos yg bisa misklik (concern sama yg dia angkat soal Lunasi
          Sekaligus) - pola & bahasa visual sama persis dgn
          showLunasiConfirm di atas (t.red utk aksi destruktif), cuma
          isinya dinamis sesuai deleteTarget.kind. Soft-delete (lihat
          migration ar_piutang_soft_delete) - jelaskan itu di copy supaya
          user ga mengira datanya benar2 hilang permanen dari sistem. */}
      {deleteTarget && typeof document !== "undefined" && createPortal(
        <div style={{ position: "fixed", inset: 0, zIndex: 9900, background: "rgba(15,23,32,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
          onClick={(ev) => { if (ev.target === ev.currentTarget && !busy) setDeleteTarget(null); }}>
          <div style={{ width: "100%", maxWidth: 380, background: t.card, borderRadius: 16, boxShadow: "0 24px 60px rgba(0,0,0,0.35)", padding: 20, fontFamily: FONT }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 999, background: t.redBg, color: t.red, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <Trash2 size={15} />
              </div>
              <div style={{ fontSize: 14.5, fontWeight: 800, color: t.hi }}>{deleteTarget.kind === "item" ? "Hapus Transaksi Piutang?" : "Hapus Pembayaran Ini?"}</div>
            </div>
            <div style={{ fontSize: 12.5, color: t.mid, lineHeight: 1.6, marginBottom: 10 }}>
              {deleteTarget.kind === "item"
                ? (deleteTarget.item.payments.length > 0
                  ? <>Piutang ini masih punya <strong style={{ color: t.hi }}>{deleteTarget.item.payments.length} pembayaran tercatat</strong> - hapus dulu semua pembayarannya sebelum bisa menghapus transaksi ini (biar perhitungan tetap konsisten).</>
                  : <>Transaksi piutang milik <strong style={{ color: t.hi }}>{dseName || dseCode}</strong> ini akan dihapus dari daftar & tidak lagi masuk ke perhitungan Sisa Tunggakan.</>)
                : <>Pembayaran ini akan dihapus dari riwayat & tidak lagi mengurangi "Belum Dibayar" piutang milik <strong style={{ color: t.hi }}>{dseName || dseCode}</strong>.</>}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 10px", borderRadius: 8, background: t.redBg, marginBottom: 10 }}>
              <CircleDollarSign size={13} color={t.red} style={{ flexShrink: 0 }} />
              <span style={{ fontSize: 13.5, fontWeight: 800, color: t.red }}>
                Rp {fmtID(deleteTarget.kind === "item" ? deleteTarget.item.total : deleteTarget.payment.nominal)}
              </span>
              <span style={{ fontSize: 10.5, color: t.lo, marginLeft: "auto" }}>
                {fmtDayMonth(deleteTarget.kind === "item" ? deleteTarget.item.tanggal_transaksi : deleteTarget.payment.tanggal_pembayaran)}
              </span>
            </div>
            <div style={{ fontSize: 11, color: t.lo, lineHeight: 1.6, marginBottom: 16 }}>
              Data tetap tersimpan sbg jejak audit (bukan dihapus permanen dari sistem) tapi tidak akan muncul lagi di daftar, laporan maupun total. Pastikan ini memang salah input sebelum melanjutkan.
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" onClick={() => setDeleteTarget(null)} disabled={busy}
                style={{ flex: 1, height: 36, borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
                Batal
              </button>
              <button type="button"
                onClick={() => deleteTarget.kind === "item" ? confirmDeleteItem(deleteTarget.item) : confirmDeletePayment(deleteTarget.item, deleteTarget.payment)}
                disabled={busy || (deleteTarget.kind === "item" && deleteTarget.item.payments.length > 0)}
                style={{ flex: 1, height: 36, borderRadius: 9, border: "none", background: t.red, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: busy ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, opacity: (busy || (deleteTarget.kind === "item" && deleteTarget.item.payments.length > 0)) ? 0.5 : 1 }}>
                {busy ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />} Ya, Hapus
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
function DseInputRow({ t, isCardView, dse, entry, onEntryChange, onIdentityChange, identityEdit, onSave, saving, dirty, prevOutstanding, audit, onShowHistory, readOnly, isAdminAreaRole = false, infoPeriodsByDse, mode, rank, isToday, entryDate, onPickDate, onSwitchPeriodMode, onDailyFloorPrev, onMonthShift, periodMode, periodSubtitle, profile, arMonth, runGuarded, statusEvents, hiddenCols = {}, loadingDse, dailyDisabled = false, autoOpenCode, onAutoOpenHandled, sellinUpload, sellinUploadAvailable, sellinAppAsOfTotal, sellinAppAsOfSp, sellinAppAsOfVou, sellinAppAsOfSaldo, compareRoster }) {
  // UPDATE (permintaan user - "pisahkan data ar dse dan penjualan dse ke
  // menu terpisah"): 1 komponen yg sama dipakai utk 2 menu terpisah -
  // mode="sales" (tab "Penjualan DSE": SP/Voucher/Saldo/Total) & mode="ar"
  // (tab "AR DSE": AR/Piutang + Catatan) - identitas (Nama/Status/Join
  // Date/District) tetap sama & muncul di keduanya krn itu bukan data transaksi.
  const isAr = mode === "ar";
  const [cardOpen, setCardOpen] = useState(false);
  // UPDATE (permintaan user - "ui ux profesional agar tau bahwa kolom
  // ini bisa diklik"): baris desktop (1 baris <table> per DSE) ga punya
  // afforadance visual apapun selain cursor:pointer (ga kelihatan sebelum
  // mouse beneran nempel) - ditambah 2 sinyal standar: (1) background
  // baris nge-highlight pas di-hover (state rowHover, lihat <tr>), (2)
  // ikon chevron kecil nempel di kolom Nama DSE (kolom teks utama yg
  // selalu kebuka duluan sebelum scroll ke kolom lain) - makin jelas pas
  // di-hover (abu -> teal), konsisten sama chevron yg sudah dipakai di
  // versi kartu mobile (collapsedCard).
  const [rowHover, setRowHover] = useState(false);
  // UPDATE (permintaan user - "hilangkan saja fitur ini di sub menu AR"):
  // mode AR (isAr) ga ada lagi tab "Informasi DSE" (lihat sheetTabs di
  // bawah) - defaultnya langsung "ar" biar ga nyoba landing di tab yg
  // tombolnya udah dihapus.
  const [sheetTab, setSheetTab] = useState(isAr ? "ar" : "info");
  // Guard: kalau sheetTab kebawa state lama "info" (misal row ini sempat
  // dibuka pas mode="sales" lalu user pindah tab utama ke "AR" TANPA popup
  // ini unmount - komponennya dipakein key yg sama jadi state lama nempel),
  // paksa balik ke "ar" selama mode AR, karena tombol "info" udah ga ada.
  useEffect(() => { if (isAr && sheetTab === "info") setSheetTab("ar"); }, [isAr, sheetTab]);
  // UPDATE (permintaan user - search suggestion "ketika dipilih maka akan
  // menampilkan line si dse nya beserta popupnya dengan baik"): baris ini
  // diminta buka popup form-nya SENDIRI (bukan via klik manual) begitu
  // dipilih dari dropdown saran pencarian di induk (DSE_ProdAR) -
  // autoOpenCode cuma COCOK sesaat (induk langsung reset ke "" lewat
  // onAutoOpenHandled setelah ke-terima, biar ga buka ulang2 tiap re-render).
  // autoOpenCode cuma "pulsa" sesaat dari induk (langsung direset ke ""
  // lewat onAutoOpenHandled) - pola generic "buka popup dari luar" ini
  // emang butuh efek, bukan dipindah ke event handler (kliknya ada di
  // komponen lain / dropdown saran pencarian).
  useEffect(() => {
    if (autoOpenCode && autoOpenCode === dse.dse_code) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCardOpen(true);
      setSheetTab("info");
      onAutoOpenHandled?.();
    }
  }, [autoOpenCode, dse.dse_code]); // eslint-disable-line react-hooks/exhaustive-deps
  // UPDATE (permintaan user - "buat toggle untuk menyembunyikan atau
  // tampilkan detail ... default disembunyikan dulu"): blok District/Area/
  // Region/Partner (struktural, read-only) di tab Informasi DSE skrg bisa
  // dilipat - default TERTUTUP biar tab-nya lebih ringkas, admin tinggal
  // klik "Lihat Detail Struktural" kalau perlu liat.
  const [showStructuralDetail, setShowStructuralDetail] = useState(false);
  // UPDATE (permintaan user - "buat menjadi 02 november 2026"): pill nav
  // tanggal popup ini DULU pakai sistem tier yg menyusut otomatis
  // ("pill tanggal popup edit DSE kepotong mid-word" fix lama), tapi
  // ternyata hasilnya ga reliable (bug report "kenapa penulisan
  // tanggalnya berubah-ubah" - rawan race condition pengukuran DOM pas
  // popup baru mount) & beda format sama subtitle "Penjualan SP ..." di
  // bawahnya yg selalu format penuh. Disederhanakan total: SELALU format
  // tetap "02 November 2026" (fmtDayMonthFull, murni dari tanggalnya -
  // ga pernah bergantung ukuran box lagi), font-size tetap pakai clamp()
  // responsif biar ga overflow di layar sempit.
  // UPDATE (permintaan user - "ada tombol ganti nama, isi nama... buat
  // dengan sangat bagus agar log nya tercatat dengan sangat baik dan
  // admin yang mengisi dapat mengerti konsepnya"): field "Nama DSE" yg
  // dulu text-input polos (gampang typo tanpa sadar nimpa identitas lama)
  // diganti jadi tombol "Isi Nama"/"Ubah Nama" yg buka popup khusus -
  // popup ini yg nentuin apakah perubahan nama itu cuma "perbaikan
  // penulisan" (nama sama, orang sama) atau "orang baru gantiin slot ini"
  // (butuh Join Date baru) - bedanya penting krn mf_dse_database_history
  // (trigger DB, lihat DseHistoryModal) nyatet SETIAP perubahan ds_name
  // apa adanya; kalau ga dibedain di sini, log riwayat nanti ambigu buat
  // admin lain yg baca (ganti ejaan vs ganti orang keliatan sama persis).
  const [nameModalOpen, setNameModalOpen] = useState(false);
  const [nmDraft, setNmDraft] = useState("");
  const [nmIsNewPerson, setNmIsNewPerson] = useState(null); // null | true | false
  const [nmJoinDate, setNmJoinDate] = useState("");
  const [nmSaving, setNmSaving] = useState(false);
  // UPDATE (permintaan user - "dan jika vacant juga dia akan konfirmasi
  // apakah akan set orang ini sebagai vacant per tanggal yang dipilih"):
  // ganti Status -> "Vacant" lewat dropdown langsung (tanpa konfirmasi)
  // gampang kepencet ga sengaja & dampaknya besar (DSE ilang dari hitungan
  // Active di Ringkasan). Sekarang KHUSUS transisi ke Vacant dicegat dulu
  // -> popup konfirmasi nunjukkin dgn tegas "per tanggal berapa" (pakai
  // entryDate, yaitu tanggal yg LAGI DIBUKA admin di popup ini via nav
  // tanggal) biar jelas efektif mulai kapan, baru beneran disimpan kalau
  // admin konfirmasi "Ya".
  const [vacantConfirmOpen, setVacantConfirmOpen] = useState(false);
  const [vacantSaving, setVacantSaving] = useState(false);
  // UPDATE (permintaan user - "untuk ojt ini juga ada konfirmasinya"):
  // sama persis alasan & pola dgn konfirmasi Vacant di atas - transisi ke
  // OJT jg efeknya besar (DSE keluar dari hitungan Active, masuk hitungan
  // OJT di Ringkasan) & gampang kepencet ga sengaja lewat dropdown, jadi
  // dicegat popup konfirmasi juga sebelum beneran disimpan.
  const [ojtConfirmOpen, setOjtConfirmOpen] = useState(false);
  const [ojtSaving, setOjtSaving] = useState(false);
  // UPDATE (permintaan user - "ada opsi untuk HAPUS NAMA, dan juga ketika
  // di set statusnya sebagai vacant, nama langsung menjadi vacant juga"):
  // dulu SAMA SEKALI ga ada cara mengosongkan ds_name lagi begitu sudah
  // pernah diisi (handleSaveName nolak draft kosong, `if (!draft) return`)
  // - cek ke database nemuin bukti nyata: beberapa DSE yg di-Vacant-kan
  // namanya LITERAL diketik "VACANT" oleh admin sbg akal-akalan, krn
  // emang ga ada opsi hapus nama beneran. Ditambahkan tombol "Hapus Nama"
  // (cuma muncul kalau namaVal udah keisi) + konfirmasi ringan (pola sama
  // persis dgn vacantConfirmModal/ojtConfirmModal) yg beneran ngosongin
  // ds_name jadi null, bukan nyuruh ketik teks workaround lagi.
  const [hapusNamaConfirmOpen, setHapusNamaConfirmOpen] = useState(false);
  const [hapusNamaSaving, setHapusNamaSaving] = useState(false);
  // UPDATE (permintaan user - "harusnya saat Join Date di klik maka dia
  // akan menampilkan informasi, Isi nama terlebih dahulu"): field Join
  // Date dikunci (disabled) selama Nama DSE kosong - tapi elemen disabled
  // ga bisa nerima klik sama sekali, jadi admin yg nyoba klik cuma diem
  // ga ngerti kenapa. Sekarang dilapis overlay transparan yg NANGKEP
  // klik itu & nunjukkin bubble kecil "Isi Nama DSE terlebih dahulu" -
  // overlay cuma aktif (pointerEvents) pas nama masih kosong, begitu nama
  // udah diisi dia transparan sepenuhnya & field-nya bisa dipakai normal.
  const [joinDateHint, setJoinDateHint] = useState(false);
  const showJoinDateHint = () => { setJoinDateHint(true); setTimeout(() => setJoinDateHint(false), 2200); };
  // UPDATE (permintaan user - "sama juga ketika klik tombol ke kanan
  // padahal itu adalah tanggal hari ini, beritahu mengapa tidak bisa
  // pindah tanggal"): tombol "hari berikutnya" di nav tanggal popup
  // (periodDateNavInline) juga pake `disabled` - sama kasusnya kayak
  // Join Date, klik di tombol disabled itu ga ngapa2in sama sekali, jadi
  // dikasih overlay+bubble yg sama persis buat ngejelasin alasannya.
  const [nextDateHint, setNextDateHint] = useState(false);
  const showNextDateHint = () => { setNextDateHint(true); setTimeout(() => setNextDateHint(false), 2200); };
  // UPDATE (permintaan user - "khusus bulan oktober perbaiki total dia
  // bisa diedit di full month" + snapshot per-bulan): nilai dasar
  // Nama/Status/Join Date sekarang di-resolve dari snapshot PER BULAN yg
  // lagi dibuka (resolveInfoAsOf, lihat deklarasinya) - bukan langsung
  // dari baris live dse.* apa adanya spt dulu. identityEdit (draft blm
  // disimpan) tetap PRIORITAS PALING ATAS kalau user lagi nge-edit.
  const infoPeriod = entryDate ? entryDate.slice(0, 7) : "";
  const infoResolved = resolveInfoAsOf(dse.dse_code, infoPeriod, infoPeriodsByDse, dse);
  const status = identityEdit?.dse_status ?? infoResolved.dse_status ?? "";
  const joinDate = identityEdit?.join_date ?? infoResolved.join_date ?? "";
  const namaVal = identityEdit?.ds_name ?? infoResolved.ds_name ?? "";
  // UPDATE (permintaan user - "khusus bulan oktober perbaiki total dia
  // bisa diedit di full month karena mereka tidak bisa akses data
  // daily"): `readOnly` (prop) ngegabung 2 alasan beda (mode Full Month
  // ATAU role admin_area) - utk field Informasi DSE spesifik, Full Month
  // di bulan2 SEBELUM November (Daily emang BELUM ADA/dailyDisabled)
  // DIBOLEHKAN edit langsung (infoFullMonthPreNov), supaya user yg
  // "tidak bisa akses data daily" tetap bisa isi data DSE-nya. role
  // admin_area TETAP selalu readOnly apapun periodenya (isAdminAreaRole),
  // ga ikut dilonggarkan oleh pengecualian ini.
  const infoFullMonthPreNov = periodMode === "bulan" && !!infoPeriod && infoPeriod < DAILY_START_DATE.slice(0, 7);
  const infoReadOnly = isAdminAreaRole ? true : (readOnly && !infoFullMonthPreNov);
  const sm = statusMetaOf(status);
  const ageInfo = statusAgeInfo(dse.dse_code, status, statusEvents, joinDate);

  const e = entry || emptyEntry();
  const totalPenjualan = fRaw(e.nilai_sp) + fRaw(e.nilai_fwa) + fRaw(e.nilai_voucher) + fRaw(e.nilai_saldo);
  const outstanding = fRaw(prevOutstanding);
  const setE = (patch) => onEntryChange(dse.dse_code, { ...e, ...patch });
  const handleBayarChange = (v) => onEntryChange(dse.dse_code, { ...e, ar_bayar: v, ar_piutang: Math.max(0, outstanding - fRaw(v)) });
  const handleApplyLedger = (patch) => onEntryChange(dse.dse_code, { ...e, ...patch });
  // UPDATE (permintaan user - "tidak perlu ditampilkan informasi terakhir
  // diperbaharui"): baris "Diperbarui HH:mm oleh Nama" (dulu AuditLine,
  // dipakai di footer tab Informasi DSE & kolom Total desktop) dihapus -
  // prop `audit` sendiri dibiarkan ada (dipanggil dari induk) tapi sudah
  // tidak dirender di mana pun.

  // BARU (permintaan user 2026-12-09 - "khusus untuk november dia bisa
  // put qty nya di full month jadi bukan di daily khusus untuk november,
  // kecuali untuk yang desember dia daily"): Qty SP November 2026 TIDAK
  // bisa direkonstruksi per-tanggal (Nilai SP historisnya sudah tersebar
  // di 15-23+ baris/hari per DSE, SEBELUM Qty SP jadi wajib - menulis 1
  // angka ke salah satu hari itu akan menimpa/korup data hari lain, persis
  // masalah yg sudah dijelaskan utk Nilai SP di renderMoneyTab). Jadi
  // KHUSUS arMonth "2026-11", mode Full Month tab SP menyediakan 1 input
  // TOTAL BULANAN tersendiri, disimpan ke tabel TERPISAH
  // `mf_dse_qty_sp_monthly_override` (bukan menimpa qty_sp harian di
  // mf_dse_prod_ar) - murni pelengkap pelaporan total bulan itu. Desember
  // & bulan lain TIDAK kena (showNovQtyOverride false), tetap wajib lewat
  // Daily seperti biasa (qty sudah diwajibkan saat simpan per-hari).
  const NOV_QTY_OVERRIDE_MONTH = "2026-11";
  const showNovQtyOverride = periodMode === "bulan" && arMonth === NOV_QTY_OVERRIDE_MONTH;
  const [novQtyDraft, setNovQtyDraft] = useState("");
  const [novQtyLoaded, setNovQtyLoaded] = useState(false);
  const [novQtySaving, setNovQtySaving] = useState(false);
  const [novQtySavedOk, setNovQtySavedOk] = useState(false);
  const [novQtyErr, setNovQtyErr] = useState("");
  useEffect(() => {
    if (!showNovQtyOverride || !cardOpen) return;
    let cancelled = false;
    setNovQtyLoaded(false);
    setNovQtyErr("");
    setNovQtySavedOk(false);
    (async () => {
      try {
        const { data, error } = await supabase
          .from("mf_dse_qty_sp_monthly_override")
          .select("qty_sp")
          .eq("dse_code", dse.dse_code)
          .eq("month", NOV_QTY_OVERRIDE_MONTH)
          .maybeSingle();
        if (cancelled) return;
        if (error) throw error;
        // Prioritas: angka yg sudah pernah disimpan di tabel override. Kalau
        // belum pernah (data?.qty_sp null) tapi entry agregat (e.qty_sp)
        // kebetulan sudah >0 (mis. dari sumber lain), pakai itu sbg draft
        // awal biar ga keliatan kosong padahal sebenarnya ada nilainya.
        const initial = data?.qty_sp != null ? data.qty_sp : (fRaw(e.qty_sp) > 0 ? fRaw(e.qty_sp) : "");
        setNovQtyDraft(initial === "" ? "" : String(initial));
      } catch (err) {
        if (!cancelled) setNovQtyErr(err.message || "Gagal memuat Qty SP tersimpan");
      } finally {
        if (!cancelled) setNovQtyLoaded(true);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showNovQtyOverride, cardOpen, dse.dse_code]);
  const saveNovQtyOverride = async () => {
    const val = fRaw(novQtyDraft);
    if (!(val > 0)) { setNovQtyErr("Isi Qty SP lebih dari 0 dulu"); return; }
    setNovQtySaving(true); setNovQtyErr(""); setNovQtySavedOk(false);
    try {
      const { data: authData } = await supabase.auth.getUser();
      const { error } = await supabase
        .from("mf_dse_qty_sp_monthly_override")
        .upsert(
          { dse_code: dse.dse_code, mc: dse.mc, month: NOV_QTY_OVERRIDE_MONTH, qty_sp: val, updated_by: authData?.user?.id || null, updated_at: new Date().toISOString() },
          { onConflict: "dse_code,month" }
        );
      if (error) throw error;
      // Angka Total Qty SP di roster (kolom "Total Qty SP") langsung ikut
      // ter-update tanpa perlu reload halaman - `e.qty_sp` di mode Full
      // Month ini murni dipakai utk TAMPILAN (lihat DseInputRow), bukan
      // ditulis balik ke mf_dse_prod_ar, jadi aman di-set lokal di sini.
      setE({ qty_sp: val });
      setNovQtySavedOk(true);
    } catch (err) {
      setNovQtyErr(err.message || "Gagal menyimpan Qty SP");
    } finally {
      setNovQtySaving(false);
    }
  };

  const textInputStyle = { width: "100%", height: 34, padding: "0 10px", borderRadius: 7, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 13, fontWeight: 600, fontFamily: FONT, outline: "none", boxSizing: "border-box" };
  const selectStyle = { ...textInputStyle, cursor: "pointer", color: sm.color, fontWeight: 700, background: sm.bg, border: `1px solid ${sm.color}61`, appearance: "none", WebkitAppearance: "none", paddingRight: 28 };
  const labelStyle = { fontSize: 10, color: t.lo, marginBottom: 3, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.2 };
  const handleStatusChange = (val) => {
    if (infoReadOnly) return;
    if (val === "Vacant" && status !== "Vacant") { setVacantConfirmOpen(true); return; }
    if (val === "Interview" && status !== "Interview") { setOjtConfirmOpen(true); return; }
    onIdentityChange(dse.dse_code, "dse_status", val);
  };
  const confirmVacant = async () => {
    setVacantSaving(true);
    try {
      // UPDATE (permintaan user - Informasi DSE editable di Full Month
      // pre-November): di konteks ini `entryDate` cuma placeholder
      // "tanggal 1" (bukan hari sungguhan), jadi identityOnly:true biar
      // ga ikut nulis baris mf_dse_prod_ar palsu (lihat komentar di
      // handleSaveDse) - Daily (Nov dst.) TETAP gabung spt semula.
      const ok = await onSave(dse.dse_code, { dse_status: "Vacant" }, { identityOnly: periodMode === "bulan" /* FIX: dulu infoFullMonthPreNov, salah krn false di bulan Nov itu sendiri - lihat komentar di renderSaveButton */ });
      if (ok) { onIdentityChange(dse.dse_code, "dse_status", "Vacant"); setVacantConfirmOpen(false); }
    } finally {
      setVacantSaving(false);
    }
  };
  const confirmOjt = async () => {
    setOjtSaving(true);
    try {
      const ok = await onSave(dse.dse_code, { dse_status: "Interview" }, { identityOnly: periodMode === "bulan" /* FIX: dulu infoFullMonthPreNov, salah krn false di bulan Nov itu sendiri - lihat komentar di renderSaveButton */ });
      if (ok) { onIdentityChange(dse.dse_code, "dse_status", "Interview"); setOjtConfirmOpen(false); }
    } finally {
      setOjtSaving(false);
    }
  };
  const confirmHapusNama = async () => {
    setHapusNamaSaving(true);
    try {
      const ok = await onSave(dse.dse_code, { ds_name: "" }, { identityOnly: periodMode === "bulan" /* FIX: dulu infoFullMonthPreNov, salah krn false di bulan Nov itu sendiri - lihat komentar di renderSaveButton */ });
      if (ok) { onIdentityChange(dse.dse_code, "ds_name", ""); setHapusNamaConfirmOpen(false); }
    } finally {
      setHapusNamaSaving(false);
    }
  };
  // Popup konfirmasi "tandai Vacant" - dipakai BARENG oleh StatusSelect
  // (di-share tabel desktop & popup mobile), makanya di-portal biar aman
  // muncul di atas elemen apapun yg lagi nampung StatusSelect-nya.
  const vacantConfirmModal = vacantConfirmOpen && typeof document !== "undefined" && createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 9800, background: "rgba(15,23,32,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
      onClick={(ev) => { if (ev.target === ev.currentTarget && !vacantSaving) setVacantConfirmOpen(false); }}>
      <div style={{ width: "100%", maxWidth: 380, background: t.card, borderRadius: 16, boxShadow: "0 24px 60px rgba(0,0,0,0.35)", padding: 20, fontFamily: FONT }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <div style={{ width: 32, height: 32, borderRadius: 999, background: t.redBg, color: t.red, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <UserX size={16} />
          </div>
          <div style={{ fontSize: 14.5, fontWeight: 800, color: t.hi }}>Tandai Sebagai Vacant?</div>
        </div>
        <div style={{ fontSize: 12.5, color: t.mid, lineHeight: 1.6, marginBottom: 6 }}>
          <strong style={{ color: t.hi }}>{namaVal || dse.dse_code}</strong> akan ditandai <strong style={{ color: t.red }}>Vacant</strong> per tanggal yang sedang dibuka di popup ini:
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 10px", borderRadius: 8, background: t.redBg, marginBottom: 10 }}>
          <Calendar size={13} color={t.red} style={{ flexShrink: 0 }} />
          <span style={{ fontSize: 12.5, fontWeight: 800, color: t.red }}>{fmtDayMonth(entryDate)}</span>
        </div>
        <div style={{ fontSize: 11, color: t.lo, lineHeight: 1.6, marginBottom: 16 }}>
          Status Vacant berarti slot DSE ini kosong (tidak ada orang aktif) mulai tanggal tersebut - mempengaruhi perhitungan jumlah DSE Active/Vacant di Ringkasan. Perubahan ini otomatis tercatat di Riwayat Informasi.
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setVacantConfirmOpen(false)} disabled={vacantSaving}
            style={{ flex: 1, height: 36, borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
            Batal
          </button>
          <button onClick={confirmVacant} disabled={vacantSaving}
            style={{ flex: 1, height: 36, borderRadius: 9, border: "none", background: t.red, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, opacity: vacantSaving ? 0.7 : 1 }}>
            {vacantSaving ? <Loader2 size={13} className="spin" /> : <UserX size={13} />} Ya, Tandai Vacant
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
  // Popup konfirmasi "tandai OJT" - sama persis struktur/pola dgn
  // vacantConfirmModal di atas, cuma beda warna (amber, match STATUS_OPTIONS
  // "Interview"/OJT) & kalimat penjelasannya.
  const ojtConfirmModal = ojtConfirmOpen && typeof document !== "undefined" && createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 9800, background: "rgba(15,23,32,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
      onClick={(ev) => { if (ev.target === ev.currentTarget && !ojtSaving) setOjtConfirmOpen(false); }}>
      <div style={{ width: "100%", maxWidth: 380, background: t.card, borderRadius: 16, boxShadow: "0 24px 60px rgba(0,0,0,0.35)", padding: 20, fontFamily: FONT }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <div style={{ width: 32, height: 32, borderRadius: 999, background: t.amberBg, color: t.amber, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <UserCheck size={16} />
          </div>
          <div style={{ fontSize: 14.5, fontWeight: 800, color: t.hi }}>Tandai Sebagai OJT?</div>
        </div>
        <div style={{ fontSize: 12.5, color: t.mid, lineHeight: 1.6, marginBottom: 6 }}>
          <strong style={{ color: t.hi }}>{namaVal || dse.dse_code}</strong> akan ditandai <strong style={{ color: t.amber }}>OJT</strong> per tanggal yang sedang dibuka di popup ini:
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 10px", borderRadius: 8, background: t.amberBg, marginBottom: 10 }}>
          <Calendar size={13} color={t.amber} style={{ flexShrink: 0 }} />
          <span style={{ fontSize: 12.5, fontWeight: 800, color: t.amber }}>{fmtDayMonth(entryDate)}</span>
        </div>
        <div style={{ fontSize: 11, color: t.lo, lineHeight: 1.6, marginBottom: 16 }}>
          Status OJT berarti DSE ini masih dalam masa pelatihan (belum dihitung sebagai Active) mulai tanggal tersebut - mempengaruhi perhitungan jumlah DSE Active/OJT di Ringkasan. Perubahan ini otomatis tercatat di Riwayat Informasi.
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setOjtConfirmOpen(false)} disabled={ojtSaving}
            style={{ flex: 1, height: 36, borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
            Batal
          </button>
          <button onClick={confirmOjt} disabled={ojtSaving}
            style={{ flex: 1, height: 36, borderRadius: 9, border: "none", background: t.amber, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, opacity: ojtSaving ? 0.7 : 1 }}>
            {ojtSaving ? <Loader2 size={13} className="spin" /> : <UserCheck size={13} />} Ya, Tandai OJT
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
  const hapusNamaConfirmModal = hapusNamaConfirmOpen && typeof document !== "undefined" && createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 9800, background: "rgba(15,23,32,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
      onClick={(ev) => { if (ev.target === ev.currentTarget && !hapusNamaSaving) setHapusNamaConfirmOpen(false); }}>
      <div style={{ width: "100%", maxWidth: 380, background: t.card, borderRadius: 16, boxShadow: "0 24px 60px rgba(0,0,0,0.35)", padding: 20, fontFamily: FONT }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <div style={{ width: 32, height: 32, borderRadius: 999, background: t.redBg, color: t.red, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Trash2 size={16} />
          </div>
          <div style={{ fontSize: 14.5, fontWeight: 800, color: t.hi }}>Hapus Nama DSE?</div>
        </div>
        <div style={{ fontSize: 12.5, color: t.mid, lineHeight: 1.6, marginBottom: 10 }}>
          Nama <strong style={{ color: t.hi }}>{namaVal}</strong> akan dikosongkan lagi (bukan diganti teks lain spt "VACANT") untuk periode yang sedang dibuka di popup ini. Berguna kalau slot ini memang belum/tidak ada orangnya, tanpa perlu mengetik nama akal-akalan.
        </div>
        <div style={{ fontSize: 11, color: t.lo, lineHeight: 1.6, marginBottom: 16 }}>
          Status DSE (Active/Vacant/OJT) TIDAK ikut berubah oleh aksi ini - kalau slot ini memang kosong, ubah Status-nya secara terpisah lewat dropdown Status. Perubahan ini otomatis tercatat di Riwayat Informasi.
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setHapusNamaConfirmOpen(false)} disabled={hapusNamaSaving}
            style={{ flex: 1, height: 36, borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
            Batal
          </button>
          <button onClick={confirmHapusNama} disabled={hapusNamaSaving}
            style={{ flex: 1, height: 36, borderRadius: 9, border: "none", background: t.red, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, opacity: hapusNamaSaving ? 0.7 : 1 }}>
            {hapusNamaSaving ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />} Ya, Hapus Nama
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
  const StatusSelect = (
    <div style={{ position: "relative" }}>
      <select value={status} onChange={(ev) => handleStatusChange(ev.target.value)} style={selectStyle}>
        {STATUS_OPTIONS.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}
      </select>
      <ChevronDown size={13} style={{ position: "absolute", right: 9, top: "50%", transform: "translateY(-50%)", color: sm.color, pointerEvents: "none" }} />
    </div>
  );

  // UPDATE (permintaan user - "ada tombol ganti nama, isi nama..."):
  // popup "Isi Nama"/"Ubah Nama". Dua mode:
  //  - namaVal KOSONG -> "Isi Nama": cuma 1 input + Simpan, ga ada
  //    pertanyaan tambahan (blm ada identitas lama yg perlu dibedakan).
  //  - namaVal SUDAH ADA -> "Ubah Nama": wajib jawab "Tandai sebagai
  //    Orang Baru?" dulu sblm bisa simpan -
  //      Ya  -> org lama dianggap keluar, org baru ini mulai dari Join
  //             Date yg WAJIB diisi ulang (slot ini "regenerasi").
  //      Tidak -> cuma perbaikan ejaan/penulisan, orang & Join Date yg
  //             sama persis ga berubah.
  //    Pembedaan ini PENTING krn trigger DB (mf_dse_database_history)
  //    bakal nyatet perubahan ds_name apa adanya - kalau ga dibedain di
  //    UI, admin lain yg baca Riwayat Informasi nanti ga bisa bedain
  //    "typo dibenerin" vs "orang baru gantiin slot" cuma dari situ.
  const handleSaveName = async () => {
    const draft = nmDraft.trim();
    if (!draft) return;
    setNmSaving(true);
    try {
      // UPDATE (permintaan user - "jika nama kosong dia perlu mengisi join
      // datenya juga"): dulu Join Date cuma diwajibkan/dikirim pas mode
      // "Ubah Nama" + ditandai "Orang Baru" - pas "Isi Nama" PERTAMA KALI
      // (namaVal msh kosong, DSE ini belum pernah punya nama sama sekali)
      // Join Date JUGA wajib diisi barengan (DSE baru pasti butuh tanggal
      // mulai), bukan cuma nama doang.
      const isFirstFill = !namaVal;
      const overridePatch = { ds_name: draft };
      if (isFirstFill || (namaVal && nmIsNewPerson === true)) overridePatch.join_date = nmJoinDate;
      // UPDATE (permintaan user - Informasi DSE editable di Full Month
      // pre-November): sama alasannya kaya confirmVacant/confirmOjt di
      // atas - identityOnly:true KHUSUS pas lagi di Full Month bulan
      // sebelum November, biar ga ikut nulis baris mf_dse_prod_ar palsu.
      const ok = await onSave(dse.dse_code, overridePatch, { identityOnly: periodMode === "bulan" /* FIX: dulu infoFullMonthPreNov, salah krn false di bulan Nov itu sendiri - lihat komentar di renderSaveButton */ });
      if (ok) {
        onIdentityChange(dse.dse_code, "ds_name", draft);
        if (isFirstFill || (namaVal && nmIsNewPerson === true)) onIdentityChange(dse.dse_code, "join_date", nmJoinDate);
        setNameModalOpen(false);
      }
    } finally {
      setNmSaving(false);
    }
  };
  const nmDraftTrim = nmDraft.trim();
  const nmValid = !namaVal
    ? (nmDraftTrim.length > 0 && !!nmJoinDate)
    : (nmDraftTrim.length > 0 && nmIsNewPerson !== null && (nmIsNewPerson === false || (nmIsNewPerson === true && !!nmJoinDate)));
  // UPDATE (permintaan user - "perbaiki ui nya jangan buat bingung"):
  // dulu 2 kartu pilihan "Ya, Orang Baru" / "Tidak, Orang Sama" keliatan
  // SAMA PERSIS di kondisi belum dipilih (nmIsNewPerson masih null) -
  // border/bg abu polos sama kayak kartu yg beneran udah "aktif" dipilih
  // tapi warnanya kebetulan netral, jadi user ga bisa bedain "belum
  // milih apa-apa" vs "ini kepilih tapi warnanya pas abu". Tombol Simpan
  // di bawahnya jadi KELIATAN disabled tanpa alasan yg jelas kenapa.
  // Ditambah bulatan radio kecil (kosong=belum dipilih, terisi+centang=
  // dipilih) di tiap kartu - pola universal yg langsung ngasih tau status
  // pilihan tanpa perlu baca teks, + transition halus pas state berubah.
  const toggleBtnStyle = (active, color, bg) => ({
    flex: 1, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2, padding: "9px 11px", borderRadius: 9,
    border: `1.5px solid ${active ? color : t.inputBd}`, background: active ? bg : t.inputBg, cursor: "pointer", textAlign: "left", transition: "border-color 0.12s, background 0.12s",
  });
  const toggleRadioDot = (active, color) => (
    <span style={{ width: 15, height: 15, borderRadius: 999, border: `1.5px solid ${active ? color : t.inputBd}`, background: active ? color : "transparent", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginBottom: 3, transition: "border-color 0.12s, background 0.12s" }}>
      {active && <Check size={10} color="#fff" strokeWidth={3} />}
    </span>
  );
  const nameChangeModal = nameModalOpen && typeof document !== "undefined" && createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 9800, background: "rgba(15,23,32,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
      onClick={(ev) => { if (ev.target === ev.currentTarget && !nmSaving) setNameModalOpen(false); }}>
      <div style={{ width: "100%", maxWidth: 420, maxHeight: "88vh", overflowY: "auto", background: t.card, borderRadius: 16, boxShadow: "0 24px 60px rgba(0,0,0,0.35)", padding: 20, fontFamily: FONT, boxSizing: "border-box" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <div style={{ fontSize: 14.5, fontWeight: 800, color: t.hi, display: "flex", alignItems: "center", gap: 7 }}>
            <Pencil size={15} color={t.teal} /> {namaVal ? "Ubah Nama DSE" : "Isi Nama DSE"}
          </div>
          <button type="button" onClick={() => setNameModalOpen(false)} disabled={nmSaving} style={{ background: "none", border: "none", color: t.lo, cursor: "pointer", display: "flex" }}><X size={16} /></button>
        </div>

        {namaVal && (
          <div style={{ marginBottom: 12 }}>
            <div style={labelStyle}>Nama Lama</div>
            <div style={{ height: 34, padding: "0 10px", borderRadius: 7, border: `1px solid ${t.inputBd}`, background: t.sub, display: "flex", alignItems: "center" }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: t.mid }}>{namaVal}</span>
            </div>
          </div>
        )}

        <div style={{ marginBottom: namaVal ? 14 : 18 }}>
          <div style={labelStyle}>{namaVal ? "Nama Baru" : "Nama DSE"}</div>
          <input type="text" autoFocus value={nmDraft} onChange={(ev) => setNmDraft(ev.target.value)} placeholder="Nama lengkap DSE" style={textInputStyle} />
        </div>

        {namaVal && (
          <div style={{ marginBottom: nmIsNewPerson === true ? 14 : 18 }}>
            <div style={{ ...labelStyle, display: "flex", alignItems: "center", gap: 5 }}>
              Tandai Sebagai Orang Baru?
              <span style={{ fontSize: 9, fontWeight: 800, color: t.red, background: t.redBg, borderRadius: 999, padding: "1.5px 6px", textTransform: "none", letterSpacing: 0 }}>Wajib dipilih</span>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" onClick={() => setNmIsNewPerson(true)} style={toggleBtnStyle(nmIsNewPerson === true, t.amber, t.amberBg)}>
                {toggleRadioDot(nmIsNewPerson === true, t.amber)}
                <span style={{ fontSize: 12, fontWeight: 800, color: nmIsNewPerson === true ? t.amber : t.hi }}>Ya, Orang Baru</span>
                <span style={{ fontSize: 10, color: t.lo, lineHeight: 1.4 }}>Orang lama berhenti, ini pengganti - mulai dari Join Date baru</span>
              </button>
              <button type="button" onClick={() => setNmIsNewPerson(false)} style={toggleBtnStyle(nmIsNewPerson === false, t.teal, t.tealBg)}>
                {toggleRadioDot(nmIsNewPerson === false, t.teal)}
                <span style={{ fontSize: 12, fontWeight: 800, color: nmIsNewPerson === false ? t.teal : t.hi }}>Tidak, Orang Sama</span>
                <span style={{ fontSize: 10, color: t.lo, lineHeight: 1.4 }}>Cuma perbaikan ejaan/penulisan nama, Join Date tetap</span>
              </button>
            </div>
            {/* UPDATE (permintaan user - "jangan buat bingung"): dulu
                tombol Simpan cuma kelihatan disabled/abu TANPA penjelasan
                apa pun begitu field nama udah keisi tapi pertanyaan ini
                blm dijawab - user ga ngerti kenapa ga bisa Simpan. Kasih
                hint eksplisit di sini, cuma nongol pas beneran jadi
                penghalang (nama udah diisi, pertanyaan blm dijawab). */}
            {nmDraftTrim.length > 0 && nmIsNewPerson === null && (
              <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 5, fontSize: 10.5, color: t.amber, fontWeight: 600 }}>
                <Info size={11} style={{ flexShrink: 0 }} /> Pilih salah satu dulu supaya bisa disimpan.
              </div>
            )}
          </div>
        )}

        {/* UPDATE (permintaan user - "jika nama kosong dia perlu mengisi
            join datenya juga"): blok Join Date ini dulu CUMA muncul pas
            "Ubah Nama" + ditandai "Orang Baru" - sekarang JUGA muncul pas
            "Isi Nama" pertama kali (namaVal msh kosong), labelnya
            nyesuaiin konteks ("Join Date" polos drpd "Join Date Baru" krn
            emang blm ada yg lama). */}
        {(!namaVal || (namaVal && nmIsNewPerson === true)) && (
          <div style={{ marginBottom: 18 }}>
            <div style={{ ...labelStyle, display: "flex", alignItems: "center", gap: 5 }}>
              {namaVal ? "Join Date Baru" : "Join Date"}
              <span style={{ fontSize: 9, fontWeight: 800, color: t.red, background: t.redBg, borderRadius: 999, padding: "1.5px 6px", textTransform: "none", letterSpacing: 0 }}>Wajib</span>
            </div>
            <input type="date" onClick={(ev) => { if (!ev.currentTarget.disabled) ev.currentTarget.showPicker?.(); }} value={nmJoinDate} max={todayISO()} onChange={(ev) => setNmJoinDate(ev.target.value)} style={textInputStyle} />
            {!nmJoinDate && (
              <div style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 5, fontSize: 10.5, color: t.amber, fontWeight: 600 }}>
                <Info size={11} style={{ flexShrink: 0 }} /> {namaVal ? "Isi tanggal mulai orang baru ini dulu." : "Isi tanggal mulai bergabung DSE ini dulu."}
              </div>
            )}
          </div>
        )}

        <div style={{ fontSize: 10.5, color: t.lo, lineHeight: 1.6, marginBottom: 14, display: "flex", alignItems: "flex-start", gap: 6 }}>
          <Info size={12} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>Perubahan ini akan tercatat sebagai perubahan pada tanggal <b>{fmtDayMonth(entryDate)}</b>, otomatis masuk ke Riwayat Informasi (termasuk nama lama, nama baru, dan waktu perubahan) agar bisa ditelusuri admin lain.</span>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setNameModalOpen(false)} disabled={nmSaving}
            style={{ flex: 1, height: 36, borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
            Batal
          </button>
          <button onClick={handleSaveName} disabled={nmSaving || !nmValid}
            title={!nmValid ? (!nmDraftTrim ? "Isi nama dulu" : (!namaVal && !nmJoinDate) ? "Isi Join Date dulu" : namaVal && nmIsNewPerson === null ? "Pilih dulu apakah ini orang baru atau sama" : "Isi Join Date baru dulu") : undefined}
            style={{ flex: 1, height: 36, borderRadius: 9, border: "none", background: nmValid ? t.teal : t.inputBg, color: nmValid ? "#fff" : t.lo, fontSize: 12.5, fontWeight: 700, cursor: nmValid && !nmSaving ? "pointer" : "default", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, opacity: nmSaving ? 0.7 : 1 }}>
            {nmSaving ? <Loader2 size={13} className="spin" /> : <Save size={13} />} Simpan
          </button>
        </div>
      </div>
    </div>,
    document.body
  );

  // ── Dua ID DSE (IM3 & 3ID) ditampilkan berdampingan sbg chip kecil — ini
  // SEKADAR identitas yg dilampirkan, bukan lagi penanda dua baris penjualan
  // terpisah spt sebelumnya (brand split sudah dihapus).
  // UPDATE (permintaan user - "berantakan", screenshot layar sempit:
  // badge status nyangsang sendirian di kanan-atas begitu 2 chip ID-nya
  // kepaksa wrap ke baris ke-2): dulu badge status di-render di LUAR
  // renderDualIdChips, sebagai flex-item TERPISAH di kanan (justifyContent
  // space-between) - begitu chip-chip di kiri wrap ke 2 baris (ruang
  // sempit), badge-nya ga ikut wrap bareng, malah tetap ngambang sejajar
  // SATU baris chip pertama doang -> keliatan berantakan/ga nyambung.
  // Sekarang badge status (opsional, `trailing`) jadi BAGIAN dari flex-wrap
  // yg SAMA persis dgn chip2 ID (1 container, bukan 2) - marginLeft:"auto"
  // bikin dia nempel rata kanan kalau masih muat 1 baris, tapi begitu
  // kepaksa wrap, dia ikut turun rapi sbg baris baru (bukan ngambang).
  // UPDATE (permintaan user - "buat card yang sangat rapi memuat id
  // dengan rapi lalu tombol log tidak perlu muncul, nanti dia dimunculkan
  // saat salah satu di klik saja, dan juga District Area Region Partner ada
  // di detailnya namun di card pertama dia akan menampilkan id dan District
  // saja"): renderDualIdChips skrg nerima opsi { showHistory, showMc } -
  // kartu list (collapsed) pakai showHistory:false (ikon log dipindah ke
  // header popup, cuma muncul begitu kartu di-tap/detail-nya dibuka) +
  // showMc:true (chip District nampil tambahan di kartu list, tapi Area/
  // Region/Partner TIDAK - itu cuma ada di dalam popup detail/form).
  const renderDualIdChips = (compact, trailing, opts) => {
    const { showHistory = true, showMc = false } = opts || {};
    return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", rowGap: 8 }}>
      {showHistory && (
        <button onClick={(ev) => { ev.stopPropagation(); onShowHistory?.(dse); }} title="Lihat riwayat perubahan"
          style={{ display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", cursor: "pointer", padding: 0, flexShrink: 0 }}>
          <History size={compact ? 11 : 12} style={{ color: t.lo }} />
        </button>
      )}
      {/* UPDATE (permintaan user - "tidak perlu menyebutkan im3 dan 3id
          lagi warnanya saja sudah menandakan mana id im3 dan mana yang
          3id, dan pastikan dalam satu row yang sama"): label teks
          "IM3 "/"3ID " dihapus - warna dot+chip (kuning vs pink) udah
          cukup jadi penanda, tooltip (title) tetap nyimpen keterangan
          lengkapnya. Teks lebih pendek jadi otomatis lebih gampang muat
          1 baris yg sama bareng chip lain (District, dst). */}
      <span title="ID IM3" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: compact ? 10 : 10.5, fontWeight: 800, color: "#92400E", background: "rgba(217,119,6,0.17)", border: "1px solid rgba(217,119,6,0.34)", borderRadius: 999, padding: "2px 7px", flexShrink: 0 }}>
        <span style={{ width: 5, height: 5, borderRadius: 999, background: "#D97706", flexShrink: 0 }} /> {dse.dse_code}
      </span>
      {dse.dse_code_3id && (
        <span title="ID 3ID" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: compact ? 10 : 10.5, fontWeight: 800, color: "#9D174D", background: "rgba(190,24,93,0.15)", border: "1px solid rgba(190,24,93,0.32)", borderRadius: 999, padding: "2px 7px", flexShrink: 0 }}>
          <span style={{ width: 5, height: 5, borderRadius: 999, background: "#BE185D", flexShrink: 0 }} /> {dse.dse_code_3id}
        </span>
      )}
      {showMc && dse.mc && (
        <span title="District" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: compact ? 10 : 10.5, fontWeight: 800, color: t.mid, background: t.sub, borderRadius: 999, padding: "2px 7px", flexShrink: 0 }}>
<MapPin size={9} style={{ flexShrink: 0 }} /> {dse.mc}
        </span>
      )}
      {dse.is_revoked && <span style={{ fontSize: 9.5, fontWeight: 700, color: t.red, background: t.redBg, borderRadius: 999, padding: "1px 6px", flexShrink: 0 }}>Revoked</span>}
      {trailing && <span style={{ marginLeft: "auto", flexShrink: 0 }}>{trailing}</span>}
    </div>
    );
  };

  // UPDATE (permintaan user - "pada tampilan mobile dse, saya ingin pas
  // mengisi dia bukan dropdown namun pop up, coba redesign total"):
  // renderSaveButton skrg nerima `onAfterSaved` opsional - dipakai KHUSUS
  // tombol Simpan di footer popup mobile (lihat di bawah) biar popup-nya
  // OTOMATIS NUTUP begitu simpan sukses (UX umum bottom-sheet form).
  // Dipanggil tanpa argumen ke-2 di tabel desktop -> perilakunya PERSIS
  // sama spt sebelumnya (ga ada yg nutup krn emang ga ada popup di sana).
  // UPDATE (permintaan user - screenshot footer popup "perbaiki tombol
  // batal dan simpan"): tinggi/font tombol Simpan ini dulu 30px/12px -
  // beda 4px & setengah ukuran font dari tombol "Batal" di sebelahnya
  // (34px/12.5px, lihat footer editPopupPortal) jadi 2 tombol ga sejajar
  // persis. Disamain ke 34px/12.5px biar footer-nya rapi & konsisten.
  const renderSaveButton = (full, onAfterSaved) => (!readOnly || infoFullMonthPreNov) && (
    // FIX KRITIS #2 (laporan user - "coba isi qty jdi bertambah jg tgl 1
    // nya", MC Lahat & lainnya, msh kejadian 9 Des 2026 SETELAH fix
    // pertama di atas di-deploy): fix pertama (komentar panjang di atas)
    // KELIRU pakai `infoFullMonthPreNov` sbg syarat identityOnly.
    // `infoFullMonthPreNov` = (infoPeriod < "2026-11") - JUSTRU FALSE utk
    // bulan November itu sendiri (lihat deklarasinya)! Padahal fitur Qty
    // SP override (showNovQtyOverride) dibikin KHUSUS utk Full Month +
    // November, dan di situ `entryDate` TETAP placeholder "tanggal 1"
    // palsu persis spt bulan2 lain - jadi bahaya baris palsu ke
    // mf_dse_prod_ar TETAP ada di November, cuma identityOnly-nya kebetulan
    // jadi false lagi krn salah pilih variabel. Syarat yg benar: cukup
    // periodMode==="bulan" (SELALU true di Full Month, bulan apapun),
    // sama persis dgn pola yg dipakai di ArPiutangInput onConfirmSave.
    <button onClick={async () => { const ok = await onSave(dse.dse_code, undefined, { identityOnly: periodMode === "bulan" }); if (ok && onAfterSaved) onAfterSaved(); }} disabled={saving || !dirty}
      style={{ display: "flex", alignItems: "center", gap: 6, height: 34, padding: "0 12px", borderRadius: 8, border: "none", background: dirty ? t.teal : t.inputBg, color: dirty ? "#fff" : t.lo, fontSize: 12.5, fontWeight: 700, cursor: dirty && !saving ? "pointer" : "default", opacity: saving ? 0.6 : 1, flexShrink: 0, width: full ? "100%" : undefined, justifyContent: full ? "center" : undefined }}>
      {saving ? <Loader2 size={13} className="spin" /> : <Save size={13} />} Simpan
    </button>
  );

  // UPDATE (permintaan user - "pada tampilan mobile dse, saya ingin pas
  // mengisi dia bukan dropdown namun pop up, coba redesign total"): kartu
  // DSE mobile DULU expand INLINE (dorong kartu2 lain ke bawah, "dropdown"
  // di dalam list) begitu di-tap. Diganti total: kartu list TETAP ringkas
  // & cuma info (ga ada lagi expand di tempat), tap-nya skrg BUKA POPUP
  // bottom-sheet terpisah (createPortal ke document.body, slide-up dari
  // bawah layar, mirip pola DseHistoryModal/Filter popup yg udah ada di
  // file ini) berisi SEMUA field edit - list di belakangnya ga ikut
  // kedorong/berubah tinggi sama sekali.
    // UPDATE (permintaan user - "pisahkan menjadi 4 sub tab, 1. Informasi
    // DSE, 2. Penjualan SP, 3. Penjualan Voucher, dan juga Penjualan
    // Saldo, buat dengan UI yang sangat baik"): popup form yg tadinya 1
    // scroll panjang (Nama+Partner/Region/Area+Status/JoinDate+SP+
    // Voucher+Saldo+Total+District/Catatan numpuk ke bawah) dipecah jadi
    // sub-tab terpisah di dalam popup yg sama - "Informasi DSE" (identitas
    // + District + Catatan + riwayat update), lalu 1 tab KHUSUS per jenis
    // transaksi (SP/Voucher/Saldo) biar fokus ngisi 1 angka tanpa
    // kescroll lewatin field lain. Mode AR (isAr) dapet pola yg sama tapi
    // cuma 2 tab (Informasi DSE / AR & Piutang) krn emang cuma itu jenis
    // transaksinya. Ringkasan "Total Penjualan" ditaruh TETAP/persisten
    // di luar area scroll (nempel di bawah tab bar) biar konteks totalnya
    // selalu keliatan walau lagi fokus di salah satu tab SP/Voucher/Saldo.
    // UPDATE (permintaan user - "hilangkan saja fitur ini di sub menu AR"):
    // tab "Informasi DSE" DIHAPUS SELURUHNYA dari mode AR (dulu cuma
    // dikasih banner read-only + tombol "Catat Hari Ini" krn mode AR
    // skrg permanen Full Month) - sekarang mode AR cuma punya 1 tab
    // yaitu "AR / Piutang" itu sendiri, jadi tab bar-nya ga perlu
    // nampilin pilihan tab lagi (lihat sheetTabBar.length <= 1 di bawah).
    const sheetTabs = isAr
      ? [
          { k: "ar", label: "AR / Piutang", icon: AlertTriangle },
        ]
      : [
          { k: "info", label: "Informasi DSE", icon: Users },
          { k: "sp", label: "Penjualan SP", icon: SimCardIcon, color: t.red, bg: t.redBg },
          { k: "fwa", label: "Penjualan FWA", icon: Router, color: t.pink, bg: t.pinkBg },
          { k: "voucher", label: "Penjualan Voucher", icon: Ticket, color: t.blue, bg: t.blueBg },
          { k: "saldo", label: "Penjualan Saldo", icon: Wallet, color: t.amber, bg: t.amberBg },
        ];

    // UPDATE (permintaan user - "hilangkan log disini, pindahkan ke
    // masing masing section"): tombol riwayat (icon jam) yg dulu nempel
    // di HEADER popup (ikut chip ID, cuma 1 utk SEMUA data) dihapus -
    // diganti tombol "Riwayat" kecil di PALING ATAS tiap tab (Informasi
    // DSE/SP/Voucher/Saldo), masing2 langsung buka DseHistoryModal
    // dgn tab yg SESUAI (initialTab) - lebih jelas konteksnya drpd 1
    // tombol generik di header yg bukanya selalu balik ke tab "info".
    // UPDATE (permintaan user - "perbaiki tombol riwayat ini"): dulu
    // tombol "Riwayat" cuma teks+ikon polos ngambang tanpa latar/batas
    // sama sekali (gampang keluput, touch target kecil banget krn
    // padding:0) - sekarang jadi pill button beneran: ada latar teal
    // tipis + border tipis + padding yg layak diklik, dengan hover
    // state (latar jadi lebih pekat) biar kerasa interaktif.
    const renderHistoryLink = (tabKey, label) => (
      <button key={`hist-${tabKey}`} onClick={() => { setCardOpen(false); onShowHistory?.(dse, tabKey, () => setCardOpen(true)); }}
        onMouseEnter={(ev) => { ev.currentTarget.style.background = t.tealBd; }}
        onMouseLeave={(ev) => { ev.currentTarget.style.background = t.tealBg; }}
        style={{ display: "flex", alignItems: "center", gap: 6, background: t.tealBg, border: `1px solid ${t.tealBd}`, borderRadius: 999, color: t.teal, fontSize: 11.5, fontWeight: 800, cursor: "pointer", padding: "6px 12px", marginLeft: "auto", flexShrink: 0, transition: "background 0.12s", fontFamily: FONT }}>
        <History size={13} /> {label}
      </button>
    );

    const infoBody = (
      <>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 10 }}>
          <span style={{ fontSize: 14.5, fontWeight: 800, color: t.hi }}>Informasi DSE</span>
          {renderHistoryLink("info", "Riwayat Informasi")}
        </div>
        {/* UPDATE (permintaan user - "disini juga untuk merubah data
            arahkan ke menu daily"): sama persis alasannya kaya tab
            Penjualan SP/Voucher/Saldo (lihat UPDATE di renderMoneyTab) -
            field identitas (Nama/Status/Join Date) itu konsepnya "per
            tanggal snapshot" juga (riwayat perubahannya dicatat per
            waktu), jadi di mode Full Month field2 itu dikunci readOnly
            (lihat readOnly={isRangeMode} di pemanggilan) TAPI sebelumnya
            ga ada penjelasan knp / cara pindah ke mode yg bisa edit -
            sekarang ditambah banner + tombol "Catat Hari Ini" yg sama
            persis pola di tab Penjualan, taruh plaing atas biar
            langsung kelihatan sebelum nyoba isi field manapun. */}
        {/* UPDATE (permintaan user - "khusus bulan oktober perbaiki total
            dia bisa diedit di full month karena mereka tidak bisa akses
            data daily"): banner redirect-ke-Daily ini sekarang CUMA
            muncul di Full Month bulan yg Daily-nya MEMANG tersedia
            (November 2026 dst - !infoFullMonthPreNov) - itu masih
            masuk akal krn Daily beneran bisa dipakai. Utk bulan SEBELUM
            November (Oktober dst, infoFullMonthPreNov true) banner ini
            DIGANTI info-box netral (bukan blocker) yg nunjukkin bulan
            mana yg lagi diisi - field di bawahnya langsung aktif
            (infoReadOnly false), konsisten sama snapshot per-bulan yg
            baru (lihat infoResolved/infoFullMonthPreNov). */}
        {periodMode === "bulan" && !infoFullMonthPreNov && (
          <div style={{ marginBottom: 14, padding: 12, borderRadius: 12, border: `1px dashed ${t.inputBd}`, background: t.sub }}>
            <div style={{ fontSize: 11.5, color: t.mid, marginBottom: 8, lineHeight: 1.45 }}>Untuk mengubah data DSE (Nama, Status, atau Join Date), silakan beralih ke menu <b>Daily</b> dan pilih tanggal yang sesuai untuk melakukan perubahan.</div>
            <button onClick={() => onPickDate?.(todayISO())}
              style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 7, height: 34, borderRadius: 9, border: "none", background: t.teal, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT }}>
              <Calendar size={14} /> Catat Informasi DSE
            </button>
          </div>
        )}
        {infoFullMonthPreNov && !isAdminAreaRole && (
          <div style={{ marginBottom: 14, padding: 12, borderRadius: 12, border: `1px dashed ${t.tealBd}`, background: t.tealBg }}>
            {/* UPDATE (permintaan user - "membingungkan tombol simpan di
                bawah"): dulu panel ini punya tombol Simpan SENDIRI,
                terpisah dari tombol Simpan utama di footer popup
                (renderSaveButton) yg SEKARANG JUGA muncul utk kondisi
                Full Month pra-November ini (lihat perubahan
                `!readOnly || infoFullMonthPreNov` di renderSaveButton) -
                dua tombol Simpan nongol bareng = bingung mana yg harus
                diklik. Tombol lokal dihapus, cukup 1 tombol Simpan (di
                footer) yg nyimpen SEMUA perubahan (info + penjualan)
                sekaligus - panel ini tinggal info teks aja. */}
            <div style={{ fontSize: 11.5, color: t.teal, fontWeight: 700, lineHeight: 1.45 }}>
              Mengisi data untuk periode <b>{periodSubtitle || infoPeriod}</b>. {infoResolved.source === "period" ? "Data ini sudah tersimpan khusus untuk periode ini." : infoResolved.source === "carried" ? `Nilai di bawah masih dibawa dari periode ${infoResolved.sourcePeriod} - simpan (tombol Simpan di bawah) untuk menjadikannya milik ${periodSubtitle || infoPeriod} sendiri (tidak akan mengubah data periode lain).` : infoResolved.source === "blank" ? "Belum ada data untuk periode ini maupun periode sebelumnya - silakan isi dari awal (tidak akan mengubah data periode lain yang lebih baru)." : "Belum ada data tersimpan untuk periode manapun - nilai di bawah masih data terkini."}
            </div>
          </div>
        )}
        <div style={{ marginBottom: 14 }}>
          <div style={labelStyle}>Nama DSE</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ flex: 1, minWidth: 0, height: 34, padding: "0 10px", borderRadius: 7, border: `1px solid ${t.inputBd}`, background: t.sub, display: "flex", alignItems: "center", overflow: "hidden" }}>
              <span style={{ fontSize: 13, fontWeight: namaVal ? 700 : 400, fontStyle: namaVal ? "normal" : "italic", color: namaVal ? t.hi : t.lo, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{namaVal || "Belum diisi"}</span>
            </div>
            {!infoReadOnly && (
              <button type="button" onClick={() => { setNmDraft(namaVal); setNmIsNewPerson(null); setNmJoinDate(joinDate || ""); setNameModalOpen(true); }}
                style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 6, height: 34, padding: "0 12px", borderRadius: 7, border: "none", background: t.teal, color: "#fff", fontSize: 11.5, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>
                <Pencil size={12} />
                {namaVal ? "Ubah Nama" : "Isi Nama"}
              </button>
            )}
            {!infoReadOnly && namaVal && (
              <button type="button" onClick={() => setHapusNamaConfirmOpen(true)} title="Hapus Nama (kosongkan lagi)"
                style={{ flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", width: 34, height: 34, borderRadius: 7, border: `1px solid ${t.red}40`, background: t.redBg, color: t.red, cursor: "pointer" }}>
                <Trash2 size={13} />
              </button>
            )}
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 14 }}>
          <div>
            <div style={labelStyle}>Status</div>
            {StatusSelect}
          </div>
          <div>
            <div style={labelStyle}>Join Date</div>
            <div style={{ position: "relative" }}>
              <input type="date" onClick={(ev) => { if (!ev.currentTarget.disabled) ev.currentTarget.showPicker?.(); }} disabled={infoReadOnly || !namaVal} value={joinDate || ""} onChange={(ev) => onIdentityChange(dse.dse_code, "join_date", ev.target.value)} style={{ ...textInputStyle, ...(!namaVal ? { opacity: 0.5, cursor: "not-allowed" } : null) }} />
              {!namaVal && !infoReadOnly && (
                <div onClick={showJoinDateHint} style={{ position: "absolute", inset: 0, cursor: "not-allowed" }} />
              )}
              {joinDateHint && (
                <div style={{ position: "absolute", top: "100%", left: 0, marginTop: 5, zIndex: 20, background: t.hi, color: "#fff", fontSize: 10.5, fontWeight: 600, padding: "6px 10px", borderRadius: 7, whiteSpace: "nowrap", boxShadow: "0 8px 20px rgba(0,0,0,0.2)" }}>
                  Isi Nama DSE terlebih dahulu
                </div>
              )}
            </div>
          </div>
        </div>

        {/* UPDATE (permintaan user - "nama District, nama branch, region and
            partner itu tidak bisa diubah dari sini"): District dulu text-input
            yg bisa diketik bebas di popup ini - padahal District/Area/Region/
            Partner itu identitas STRUKTURAL (diatur dari sumber data
            induk, bukan per-DSE di popup transaksi ini), jadi sekarang
            ditampilkan READ-ONLY sama persis kayak Area/Region/Partner
            di bawahnya (1 blok konsisten, bukan 1 input + 3 display). */}
        {/* UPDATE (permintaan user - "mc dan branch dibuat dalam row
            yang sama"): District & Area digabung jadi 1 baris grid 2 kolom
            (match pola Status/Join Date di atasnya), Region & Partner
            tetap 1 baris penuh di bawahnya masing2. */}
        {/* UPDATE (permintaan user - "buat toggle untuk menyembunyikan
            atau tampilkan detail"): seluruh blok District/Area/Region/Partner
            dibungkus 1 tombol toggle - default collapsed (showStructuralDetail
            = false), chevron muter 180deg pas kebuka, teks tombol ikut
            berubah ("Lihat"/"Sembunyikan Detail Struktural") biar jelas
            aksinya apa. */}
        {/* BUGFIX (screenshot user - teks sliver "ural..." keliatan
            kepotong di pojok bawah popup): label tombol ini sebelumnya 1
            baris panjang ("Lihat Detail Struktural (District, Area, Region,
            Partner)") tanpa lineHeight/wrap control - di lebar popup yg
            lebih sempit, teksnya wrap ke baris ke-2 ("...ural (District,
            Area, ...)") dan baris ke-2 itu kepotong/numpuk sama
            konten di bawahnya karena button ga ngasih ruang vertikal
            ekstra buat baris tambahan. Sekarang label dipecah jadi 2
            bagian - judul pendek yg ga pernah wrap, + keterangan
            "(District, Area, Region, Partner)" di baris terpisah di
            bawahnya (lebih kecil, redup) - jadi walau wrap, selalu
            dapet ruangnya sendiri, ga numpuk ke elemen lain. Styling
            tombol juga dirapihin (padding kiri-kanan match row lain,
            radius + hover bg tipis) biar konsisten sama tombol disclosure
            lain di popup ini (filter, import excel). */}
        {SHOW_STRUCTURAL_DETAIL_TOGGLE && (
        <>
        <button type="button" onClick={() => setShowStructuralDetail((v) => !v)}
          onMouseEnter={(ev) => { ev.currentTarget.style.background = t.sub; }}
          onMouseLeave={(ev) => { ev.currentTarget.style.background = "none"; }}
          style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "9px 8px", marginBottom: showStructuralDetail ? 8 : 4, borderRadius: 7, background: "none", border: "none", borderTop: `1px dashed ${t.line}`, cursor: "pointer", fontFamily: FONT, transition: "background 0.15s" }}>
          <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 1, minWidth: 0 }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: t.mid, lineHeight: 1.3 }}>{showStructuralDetail ? "Sembunyikan Detail Struktural" : "Lihat Detail Struktural"}</span>
            {!showStructuralDetail && (
              <span style={{ fontSize: 10, fontWeight: 600, color: t.lo, lineHeight: 1.3 }}>(District, Area, Region, Partner)</span>
            )}
          </span>
          <ChevronDown size={14} color={t.lo} style={{ flexShrink: 0, transition: "transform 0.2s", transform: showStructuralDetail ? "rotate(180deg)" : "none" }} />
        </button>
        {showStructuralDetail && (
        <>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
          <div>
            <div style={labelStyle}>District</div>
            <div style={{ height: 34, padding: "0 10px", borderRadius: 7, border: `1px solid ${t.inputBd}`, background: t.sub, display: "flex", alignItems: "center", boxSizing: "border-box" }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: t.mid, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{dse.mc || "—"}</span>
            </div>
          </div>
          <div>
            <div style={labelStyle}>Area</div>
            <div style={{ height: 34, padding: "0 10px", borderRadius: 7, border: `1px solid ${t.inputBd}`, background: t.sub, display: "flex", alignItems: "center", boxSizing: "border-box" }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: t.mid, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{dse.branch || "—"}</span>
            </div>
          </div>
        </div>

        {/* UPDATE (permintaan user - "coba region, partner dibuat dalam
            satu row yang sama jika masih muat sama seperti mc dan
            branch, namun jika tidak muat baru pisahkan rownya"): beda
            dari District/Area (biasanya pendek, SELALU muat 1 baris), Region
            & terutama Partner (nama perusahaan) sering panjang - gabung
            paksa 2 kolom bikin teksnya kepotong ellipsis. Jadi dicek dulu
            total panjang teksnya (heuristik char count, kasar tapi
            cukup) - kalau pendek keduanya digabung 1 baris 2 kolom (match
            pola District/Area), kalau salah satu/keduanya panjang baru
            dipisah jadi 2 baris penuh (ga ada resiko kepotong). */}
        {(() => {
          const regionTxt = dse.region || "—";
          const partnerTxt = dse.mdi || "—";
          const fitsOneRow = regionTxt.length <= 18 && partnerTxt.length <= 26;
          const box = (label, val) => (
            <div>
              <div style={labelStyle}>{label}</div>
              <div style={{ height: 34, padding: "0 10px", borderRadius: 7, border: `1px solid ${t.inputBd}`, background: t.sub, display: "flex", alignItems: "center", boxSizing: "border-box" }}>
                <span title={val} style={{ fontSize: 12.5, fontWeight: 700, color: t.mid, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{val}</span>
              </div>
            </div>
          );
          return (
            <div style={{ marginBottom: isAr ? 14 : 0, display: fitsOneRow ? "grid" : "flex", gridTemplateColumns: fitsOneRow ? "1fr 1fr" : undefined, flexDirection: fitsOneRow ? undefined : "column", gap: 8 }}>
              {box("Region", regionTxt)}
              {box("Partner", partnerTxt)}
            </div>
          );
        })()}
        </>
        )}
        </>
        )}

        {isAr && (
          <div style={{ marginBottom: 0 }}>
            <div style={labelStyle}>Catatan</div>
            <input type="text" disabled={readOnly} value={e.catatan || ""} onChange={(ev) => setE({ catatan: ev.target.value })} placeholder="opsional" style={textInputStyle} />
          </div>
        )}

      </>
    );

    // UPDATE (bagian dari pemecahan sub-tab): 1 card "hero" dipakai bareng
    // utk ketiga tab SP/Voucher/Saldo - icon+label besar di atas, kontribusi
    // (%) terhadap Total Penjualan, lalu input nominalnya - fokus 1 angka
    // per tab biar ga perlu scroll lewatin field lain yg ga relevan.
    // UPDATE (permintaan user - "tambahkan penjualan Saldo Harian (23
    // Oktober)"): subtitle tiap tab SP/Voucher/Saldo skrg nunjukkin
    // KONTEKS PERIODE eksplisit (Harian + tanggal aktif, ATAU Bulanan +
    // "<Bulan> <Tahun>") - bukan lagi cuma persentase ambigu, biar admin
    // LANGSUNG jelas lagi ngisi angka punya hari/bulan apa. Persentase
    // kontribusi ke Total Penjualan dipindah jadi badge kecil terpisah di
    // kanan (cuma muncul kalau nilainya udah diisi >0).
    // UPDATE (permintaan user - "untuk mengedit penjualan gunakan menu
    // daily, dan ada button untuk langsung trigger menu daily (berpindah
    // ke pencatatan hari ini"): di mode Full Month, `value` di sini
    // SEBETULNYA hasil AKUMULASI (jumlah) banyak tanggal yg dicentang,
    // BUKAN 1 baris DB nyata - kalau diisi & di-Simpan, handleSaveDse di
    // induk cuma nulis ke 1 baris `entryDate` (tanggal aktif, bukan
    // "bulan"), jadi nilai AKUMULASI SEBULAN bisa ketiban nimpa 1 hari
    // doang (data korup). Makanya di mode ini field-nya dibikin READ-ONLY
    // total murni (bukan form input lagi) + tombol "Catat Hari Ini" yg
    // langsung pindah ke mode Daily tanggal hari ini (lewat onPickDate,
    // sama persis pola klik tanggal di kalender periodDateNavInline) -
    // DI SANA baru edit per-hari yg sesungguhnya aman/akurat.
    const isBulanMode = periodMode === "bulan";
    const renderMoneyTab = (tabKey, label, color, bg, value, onChange, Icon) => {
      // UPDATE (permintaan user - "tidak perlu ditampilkan persentasenya,
      // membingungkan"): badge "X% dari Total" yg sempat ditambah (lihat
      // histori UPDATE di bawah) dihapus total sesuai permintaan user -
      // `pct` sendiri udah ga dipakai di mana2 lagi stlh ini.
      return (
        <>
          <div style={{ display: "flex", alignItems: "center", marginBottom: 10 }}>
            <span style={{ fontSize: 14.5, fontWeight: 800, color: t.hi }}>Penjualan {label}</span>
            {renderHistoryLink(tabKey, "Riwayat Penjualan")}
          </div>
          {isBulanMode && !infoFullMonthPreNov ? (
            <>
              <div>
                <div style={labelStyle}>Total Penjualan {label} {periodSubtitle || fmtDayMonthFull(entryDate)}</div>
                {/* UPDATE (sama konteks - polish mode Full Month read-only
                    biar sejajar sama mode Daily yg editable): angka
                    dibuat lebih besar/tebal + prefix "Rp" dipisah warna
                    lebih pudar dr nominalnya, konsisten sama gaya input
                    "big" di mode Daily, cuma versi non-interaktif. */}
                <div style={{ width: "100%", height: 48, padding: "0 14px", borderRadius: 11, border: `1px solid ${t.inputBd}`, background: t.sub, color: t.hi, fontFamily: FONT, display: "flex", alignItems: "center", gap: 4, boxSizing: "border-box", fontVariantNumeric: "tabular-nums" }}>
                  <span style={{ fontSize: 15, fontWeight: 700, color: t.lo }}>Rp</span>
                  <span style={{ fontSize: 18, fontWeight: 800 }}>{fmtID(fRaw(value))}</span>
                </div>
              </div>
              {/* UPDATE (permintaan user - "saat diklik belum terjadi apa
                  apa"): blok ini kemarin dibungkus `!readOnly`, PADAHAL
                  `readOnly` yg dikirim ke DseInputRow DIIKAT LANGSUNG ke
                  `isRangeMode` (lihat pemanggilan <DseInputRow
                  readOnly={isRangeMode}.../>), yg artinya SELALU true di
                  mode Full Month - blok (plus tombol "Catat Hari Ini")
                  jadi GA PERNAH nongol sama sekali, bukan cuma ke-skip
                  pas role readOnly beneran. Blok ini sendiri CUMA
                  navigasi (pindah ke Daily), bukan aksi edit data, jadi
                  ga perlu digerbang readOnly - selalu tampil kapanpun
                  mode Full Month aktif. */}
              <div style={{ marginTop: 12, padding: 12, borderRadius: 12, border: `1px dashed ${t.inputBd}`, background: t.sub }}>
                <div style={{ fontSize: 11.5, color: t.mid, marginBottom: (tabKey === "sp" && showNovQtyOverride) ? 0 : 8, lineHeight: 1.45 }}>Untuk mencatat atau mengubah data penjualan <b>{label}</b>, silakan beralih ke menu <b>Daily</b> dan pilih tanggal yang sesuai untuk mencatat data tersebut.</div>
                {/* UPDATE (permintaan user 2026-12-09 - "hilangkan saja
                    button catat penjualan SP di november"): khusus tab SP
                    & arMonth November 2026 (showNovQtyOverride) - tombol
                    "Catat Penjualan SP" ini disembunyikan, karena
                    membingungkan berdampingan dgn kotak "Total Qty SP
                    November 2026" di bawahnya (user cuma mau isi Qty di
                    sini, bukan diarahkan ke Daily). Teks penjelasan di atas
                    TETAP tampil (Nilai SP/Rp tetap diedit lewat Daily),
                    tombolnya saja yg hilang. Tab lain (FWA/Voucher/Saldo)
                    & bulan lain tidak terpengaruh. */}
                {!(tabKey === "sp" && showNovQtyOverride) && (
                  <button onClick={() => onPickDate?.(todayISO())}
                    style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 7, height: 34, borderRadius: 9, border: "none", background: t.teal, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT }}>
                    <Calendar size={14} /> Catat Penjualan {label}
                  </button>
                )}
              </div>
              {/* BARU (permintaan user 2026-12-09 - "khusus november dia
                  bisa put qty nya di full month... amount tetap di daily,
                  qty mandatory jika amount ada, ada indikator yg tidak
                  hilang kalau belum diisi"): KHUSUS tab SP & arMonth
                  November 2026 - Nilai SP (Rp, di atas) TETAP read-only
                  spt biasa (edit tetap lewat Daily), tapi Qty SP-nya bisa
                  diisi LANGSUNG di sini sbg 1 angka TOTAL bulanan
                  (disimpan ke tabel terpisah `mf_dse_qty_sp_monthly_override`
                  - lihat saveNovQtyOverride - BUKAN menimpa qty_sp harian,
                  jadi aman: data Daily yg sudah ada tidak tersentuh sama
                  sekali). Indikator "wajib diisi" (spQtyMissing, dipakai di
                  badge AlertTriangle & baris "Qty SP wajib diisi" di tabel
                  roster) BARU hilang setelah tombol Simpan di bawah ini
                  beneran sukses (lihat setE di saveNovQtyOverride) - sekadar
                  buka popup & ngetik draft TANPA klik Simpan TIDAK mengubah
                  apa2 (indikator tetap nongol), jadi aman dibuka-tutup
                  berkali-kali tanpa risiko keliatan "sudah terisi" padahal
                  belum benar2 tersimpan. */}
              {tabKey === "sp" && showNovQtyOverride && fRaw(value) > 0 && (
                <div style={{ marginTop: 12, padding: 12, borderRadius: 12, border: `1px solid ${fRaw(e.qty_sp) > 0 ? t.inputBd : t.red}55`, background: fRaw(e.qty_sp) > 0 ? t.sub : t.redBg }}>
                  <div style={{ ...labelStyle, color: fRaw(e.qty_sp) > 0 ? labelStyle.color : t.red, marginBottom: 6 }}>
                    Total Qty SP November 2026 {fRaw(e.qty_sp) <= 0 && <span style={{ fontWeight: 800 }}>— wajib diisi</span>}
                  </div>
                  <div style={{ fontSize: 10.5, color: t.mid, marginBottom: 8, lineHeight: 1.45 }}>
                    Data historis November tidak tercatat per-tanggal, jadi isi 1 angka TOTAL Qty SP sebulan di sini (tidak mengubah data Penjualan SP Daily yang sudah ada).
                  </div>
                  {!novQtyLoaded ? (
                    <div style={{ width: "100%", height: 34, borderRadius: 7, border: `1px solid ${t.inputBd}`, background: t.sub }} />
                  ) : (
                    <>
                      {/* BUGFIX (laporan user - "mengapa tidak bisa diisi"):
                          field ini sempat ikut dikunci oleh `infoReadOnly`,
                          padahal `infoReadOnly` SELALU true di mode Full
                          Month (readOnly={isRangeMode} - lihat komentar di
                          renderMoneyTab soal kenapa Nilai SP read-only) -
                          akibatnya field Qty SP ini ikut ke-disable & tombol
                          Simpan ikut hilang sama sekali, padahal justru INI
                          satu2nya field yg SENGAJA harus tetap bisa diisi di
                          Full Month khusus November. Diganti pakai
                          `isAdminAreaRole` saja (role yg memang harus selalu
                          read-only apapun periodenya), bukan `infoReadOnly`. */}
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <MoneyInput t={t} disabled={isAdminAreaRole || novQtySaving} value={novQtyDraft} onChange={(v) => { setNovQtyDraft(v); setNovQtySavedOk(false); }} accent={fRaw(e.qty_sp) > 0 ? t.teal : t.red} liveCommit />
                        </div>
                        {!isAdminAreaRole && (
                          <button onClick={saveNovQtyOverride} disabled={novQtySaving}
                            style={{ height: 34, padding: "0 14px", borderRadius: 8, border: "none", background: novQtySaving ? t.sub : t.teal, color: novQtySaving ? t.lo : "#fff", fontSize: 12, fontWeight: 700, cursor: novQtySaving ? "default" : "pointer", fontFamily: FONT, whiteSpace: "nowrap", flexShrink: 0 }}>
                            {novQtySaving ? "Menyimpan…" : "Simpan"}
                          </button>
                        )}
                      </div>
                      {novQtyErr && <div style={{ fontSize: 10.5, color: t.red, marginTop: 6, fontWeight: 600 }}>{novQtyErr}</div>}
                      {novQtySavedOk && !novQtyErr && <div style={{ fontSize: 10.5, color: t.teal, marginTop: 6, fontWeight: 600 }}>Tersimpan.</div>}
                    </>
                  )}
                </div>
              )}
            </>
          ) : (
            <div>
              {/* UPDATE (permintaan user - screenshot input "Total
                  Penjualan Voucher (Rp)", "perbaiki agar ada keterangan
                  ... tanggalnya sebutkan"): label field edit ini dulu
                  statis, ga nyebut ITU BUAT TANGGAL BERAPA - padahal
                  field ini "per tanggal snapshot" (beda tanggal di nav
                  atas = beda angka yg diedit). Ditambah tanggal aktif
                  (entryDate, format sama kyk header popup) biar jelas
                  angka yg lagi diinput/dilihat itu punya tanggal berapa,
                  ga ketuker sama tanggal lain pas klik2 nav tanggal. */}
              <div style={labelStyle}>Total Penjualan {label} {isBulanMode ? (periodSubtitle || fmtDayMonthFull(entryDate)) : fmtDayMonthFull(entryDate)}</div>
              {loadingDse ? (
                <div style={{ width: "100%", height: 48, borderRadius: 11, border: `1px solid ${t.inputBd}`, background: t.sub, display: "flex", alignItems: "center", padding: "0 14px", boxSizing: "border-box" }}>
                  <NumSkeleton t={t} width="55%" height={17} />
                </div>
              ) : (
                <MoneyInput t={t} disabled={infoReadOnly} value={value} onChange={onChange} accent={color} big prefix="Rp" />
              )}
              {/* BARU (permintaan user - "untuk dse prod desember khusus
                  untuk sp, tambahkan inputan qty juga jadi jika amountnya
                  diisi maka qty juga mandatory diisi"): khusus tab SP,
                  mode Daily, & tanggal aktif >= Desember 2026 - field Qty
                  SP (pcs) ditambahkan berdampingan dgn Nilai SP. Wajib
                  diisi (>0) kalau Nilai SP > 0 - ditandai merah + pesan
                  singkat selama belum diisi, validasi keras ada di
                  handleSaveDse (blok Simpan kalau dilanggar). */}
              {tabKey === "sp" && entryDate >= QTY_SP_MANDATORY_START_DATE && (() => {
                const qtyMissing = !infoReadOnly && fRaw(value) > 0 && fRaw(e.qty_sp) <= 0;
                return (
                  <div style={{ marginTop: 10 }}>
                    <div style={{ ...labelStyle, color: qtyMissing ? t.red : labelStyle.color }}>
                      Qty SP (pcs) {qtyMissing && <span style={{ fontWeight: 800 }}>— wajib diisi</span>}
                    </div>
                    {loadingDse ? (
                      <div style={{ width: "100%", height: 34, borderRadius: 7, border: `1px solid ${t.inputBd}`, background: t.sub }} />
                    ) : (
                      <MoneyInput t={t} disabled={infoReadOnly} value={e.qty_sp} onChange={(v) => setE({ qty_sp: v })} accent={qtyMissing ? t.red : color} liveCommit />
                    )}
                  </div>
                );
              })()}
            </div>
          )}
        </>
      );
    };

    const spBody = renderMoneyTab("sp", "SP", t.red, t.redBg, e.nilai_sp, (v) => setE({ nilai_sp: v }), SimCardIcon);
    const fwaBody = renderMoneyTab("fwa", "FWA", t.pink, t.pinkBg, e.nilai_fwa, (v) => setE({ nilai_fwa: v }), Router);
    const voucherBody = renderMoneyTab("voucher", "Voucher", t.blue, t.blueBg, e.nilai_voucher, (v) => setE({ nilai_voucher: v }), Ticket);
    const saldoBody = renderMoneyTab("saldo", "Saldo MOBO", t.amber, t.amberBg, e.nilai_saldo, (v) => setE({ nilai_saldo: v }), Wallet);

    const arBody = (
      <div>
        {/* UPDATE (bugfix - "mengapa seperti ini, seharusnya seperti ini"):
            tab detail "AR / Piutang" ini skrg render form "Catat Transaksi
            AR" LENGKAP langsung (inline) drpd versi ringkas (saldo+LUNAS+
            1 tombol bulat) yg dulu ngaco di tab khusus ini. */}
        <ArPiutangInput t={t} readOnly={readOnly} inline dseCode={dse.dse_code} dseCode3id={dse.dse_code_3id} dseName={dse.ds_name} mc={dse.mc} branch={dse.branch} entryDate={entryDate} arMonth={arMonth} profile={profile} outstanding={outstanding} onApplyLedger={handleApplyLedger}           onConfirmSave={() => onSave(dse.dse_code, undefined, { identityOnly: periodMode === "bulan" })} saving={saving} />
      </div>
    );

    const sheetBody = sheetTab === "info" ? infoBody : sheetTab === "sp" ? spBody : sheetTab === "fwa" ? fwaBody : sheetTab === "voucher" ? voucherBody : sheetTab === "saldo" ? saldoBody : arBody;

    // UPDATE (permintaan user - "Total Penjualan November, dan dibawahnya
    // adalah pemilihan tanggal buat dengan sangat bagus, baru jelas
    // informasinya"): urutan popup sekarang (dari atas): hero ringkasan
    // Total Penjualan (nama periode eksplisit - "Harian (23 Oktober)" atau
    // "<Bulan> <Tahun>" kalau mode Full Month) -> nav pemilihan tanggal
    // (prev/next + date-picker) -> tab bar -> konten tab aktif. Hero
    // ringkasan dipisah dari tab bar (dulu nempel jadi 1 blok) biar jadi
    // headline paling menonjol/paling atas, bukan footer kecil di bawah tab.
    // UPDATE (permintaan user - "terlalu banyak informasi ringkaskan dan
    // buat ui nya sangat sangat baik"): hero Total Penjualan & nav
    // tanggal dulu 2 BLOK terpisah (masing2 punya padding/box sendiri,
    // makan ~90px). Digabung jadi SATU kartu kompak - label "TOTAL
    // PENJUALAN" di kiri, nav tanggal (prev/next + date-picker mini,
    // "pill" putih transparan di atas gradient teal) di KANAN pada baris
    // yg sama, nominal besar di baris bawahnya. Lebih ringkas & tetap
    // jelas kontennya (nominal + tanggal aktif + cara gantinya ada di 1
    // tempat yg sama).
    // UPDATE (permintaan user - "ambil dari sini konsepnya menyesuaikan
    // ke lebar jika cukup lengkapi" + "lengkapi penulisan bulannya 02
    // November 2026"): gaya nav tanggal diganti total dari "pill putih
    // transparan di atas gradient teal" jadi SAMA PERSIS konsepnya kayak
    // selector periode utama di header halaman (tombol abu-abu netral,
    // border tipis, pill tengah nampilin TEKS tanggal lengkap "02
    // November 2026" kalo muat, otomatis nyingkat ke "02 Nov" kalo sempit
    // - pake clamp() biar responsif beneran ngikut lebar kontainer tanpa
    // perlu breakpoint JS terpisah). Input date asli tetap ada tapi
    // ditumpuk transparan persis di atas pill (opacity 0) biar klik di
    // mana aja pada pill itu buka native date-picker, teks yg keliatan
    // full custom-styled.
    // BUGFIX (laporan user - "saat full month lalu saya geser ke kanan
    // tombol as of nya, maka dia menjadi daily"): nav tanggal ini dipakai
    // DUA mode (Daily & Full Month), tapi SEBELUM fix ini kedua tombol
    // panah selalu manggil `onPickDate(shiftDay(entryDate, ±1))` apapun
    // periodMode-nya - padahal `onPickDate` (lihat pemanggilan
    // <DseInputRow onPickDate={...}> di induk) SELALU `setPeriodMode(
    // "tanggal")` di dalamnya, krn memang didesain utk mode Daily (klik
    // tanggal di kalender). Jadi di Full Month, geser kanan/kiri diam2
    // "lompat keluar" ke mode Daily walau tombolnya cuma mestinya geser
    // bulan. `atTodayLimit` (batas tombol "berikutnya") skrg jg dibedain
    // per mode: Daily dibatasi per-HARI (entryDate >= hari ini), Full
    // Month dibatasi per-BULAN (arMonth >= bulan berjalan - ga bisa maju
    // ke bulan depan yg emang belum ada datanya).
    const atTodayLimit = periodMode === "bulan" ? (arMonth >= todayISO().slice(0, 7)) : (entryDate >= todayISO());
    const periodDateNavInline = onPickDate && entryDate && (
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0, width: "100%", minWidth: 0 }}>
        <button onClick={(ev) => {
            ev.stopPropagation();
            // BUGFIX: di Full Month, geser JANGAN lewat onPickDate (itu
            // selalu memaksa periodMode="tanggal") - geser bulan lewat
            // onMonthShift supaya tetap di Full Month (seamless).
            if (periodMode === "bulan") { onMonthShift?.(-1); return; }
            if (periodMode === "tanggal" && entryDate <= DAILY_START_DATE) { onDailyFloorPrev?.(); return; }
            onPickDate(shiftDay(entryDate, -1));
          }} title={periodMode === "bulan" ? "Bulan sebelumnya" : (periodMode === "tanggal" && entryDate <= DAILY_START_DATE ? "Bulan sebelumnya (Oktober & seterusnya hanya Full Month)" : "Hari sebelumnya")}
          style={{ width: 38, height: 38, borderRadius: 11, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <ChevronLeft size={17} />
        </button>
        <div style={{ position: "relative", flex: 1, minWidth: 0, height: 38 }}>
          <div style={{ height: 38, borderRadius: 11, border: `1px solid ${t.inputBd}`, background: t.inputBg, display: "flex", alignItems: "center", justifyContent: "center", gap: 5, padding: "0 12px", pointerEvents: "none" }}>
            {/* UPDATE (permintaan user - "jika pada full month maka dia
                akan menampilkan bulan bukan tanggal"): di mode Full Month,
                entryDate itu cuma tanggal 1 (hari pertama rentang bulan) -
                nampilin "1 November 2026" di nav ini bakal nyesatin,
                seolah2 cuma tanggal 1 doang yg lagi dibuka. Sekarang pas
                periodMode==="bulan" nav ini nampilin periodSubtitle
                ("November 2026" aja, dari parent) biar konsisten sama
                konteks "lagi liat 1 bulan penuh", bukan 1 hari. */}
            {/* UPDATE (bug fix - "kepotong mid-word 'Minggu, 1 November
                2...'"): mode Daily skrg pakai popupDateLabel (hasil
                popupDateLabelTiers + pengukuran lebar box beneran, lihat
                hook di atas) bukan fmtLongDate() mentah + ellipsis CSS -
                nama hari disingkat/dibuang duluan sblm tanggalnya
                sendiri dipendekin, hasil akhirnya selalu label yg utuh
                (ga pernah kepotong di tengah kata/angka). whiteSpace/
                overflow/textOverflow tetap dipertahankan sbg jaring
                pengaman ekstrem (mis. lebar box 0 sesaat sblm ResizeObserver
                sempat ngukur), bukan mekanisme utama lagi. */}
            <span style={{ fontSize: "clamp(11px, 3.2vw, 14px)", fontWeight: 700, color: t.hi, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{periodMode === "bulan" ? (periodSubtitle || fmtDayMonthFull(entryDate)) : fmtDayMonthFull(entryDate)}</span>
            <ChevronDown size={15} color={t.lo} style={{ flexShrink: 0 }} />
          </div>
          {/* UPDATE (permintaan user - "ketika tanggalnya di klik maka
              akan menampilkan kalender"): input date asli ditumpuk
              transparan persis di atas pill biar klik di mana aja kena -
              ditambah onClick yg manggil showPicker() (API native Chrome/
              Edge dkk) biar kalender keliatan PASTI kebuka begitu diklik,
              ga cuma ngandelin perilaku klik-biasa pada elemen opacity:0
              yg di sebagian browser suka ga konsisten.
              UPDATE (permintaan user - "sudah benar bulan namun pada saat
              diklik mengapa menjadi memilih tanggal, perbaiki"): di mode
              Full Month, pill ini NAMPILIN bulan ("November 2026") tapi
              di baliknya msh input type=date yg kalo diklik tetep buka
              kalender PILIH TANGGAL - ga nyambung sama label bulan yg
              keliatan. Overlay ini skrg CUMA aktif (pointerEvents) pas
              periodMode==="tanggal" - di mode "bulan" dia dibikin inert
              (pointerEvents:"none"), ga ada apa2 yg kebuka pas diklik,
              konsisten sama label yg emang bukan representasi 1 hari. */}
          <input type="date" value={entryDate} max={todayISO()} onChange={(ev) => ev.target.value && onPickDate(ev.target.value)}
            onClick={(ev) => { ev.currentTarget.showPicker?.(); }}
            title={periodMode === "bulan" ? undefined : "Pilih tanggal"}
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, border: "none", cursor: periodMode === "bulan" ? "default" : "pointer", padding: 0, margin: 0, pointerEvents: periodMode === "bulan" ? "none" : "auto" }} />
        </div>
        <div style={{ position: "relative", flexShrink: 0 }}>
          <button onClick={(ev) => {
              ev.stopPropagation();
              if (atTodayLimit) { showNextDateHint(); return; }
              // BUGFIX: sama spt tombol kiri - Full Month geser lewat
              // onMonthShift, BUKAN onPickDate (yg memaksa balik ke Daily).
              if (periodMode === "bulan") { onMonthShift?.(1); return; }
              onPickDate(shiftDay(entryDate, 1));
            }} title={periodMode === "bulan" ? "Bulan berikutnya" : "Hari berikutnya"}
            style={{ width: 38, height: 38, borderRadius: 11, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: atTodayLimit ? t.line : t.hi, cursor: atTodayLimit ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, opacity: atTodayLimit ? 0.45 : 1 }}>
            <ChevronRight size={17} />
          </button>
          {nextDateHint && (
            <div style={{ position: "absolute", top: "100%", right: 0, marginTop: 5, zIndex: 20, background: t.hi, color: "#fff", fontSize: 10.5, fontWeight: 600, padding: "6px 10px", borderRadius: 7, whiteSpace: "nowrap", boxShadow: "0 8px 20px rgba(0,0,0,0.2)" }}>
              Sudah tanggal hari ini, tidak bisa maju lagi
            </div>
          )}
        </div>
      </div>
    );
    // UPDATE (permintaan user - "ini akan menampilkan penjualan bulan
    // yang dipilih, misal total penjualan November"): label hero ini
    // sempat jadi statis "Total Penjualan" polos pas digabung sama nav
    // tanggal (kekurangan konteks periode) - sekarang balik nunjukkin
    // periode aktif: "Total Penjualan <Bulan> <Tahun>" di mode Full
    // Month (periodSubtitle = cth "November 2026"), tetap "Total
    // Penjualan" polos di mode Daily krn tanggalnya udah keliatan jelas
    // di date-picker inline di sebelahnya (ga perlu diulang 2x).
    // UPDATE (permintaan user - "tidak perlu ada total penjualan, cukup
    // tanggal saja sama seperti di informasi dse"): hero "TOTAL PENJUALAN"
    // (kartu gradient teal) yg dulu nongol khusus di tab SP/Voucher/
    // Saldo DIHAPUS - total per metric udah keliatan jelas sendiri di
    // dalam masing2 tab (lihat renderMoneyTab), ga perlu diulang di atas.
    // periodSummaryBar skrg SELALU null - nav tanggalnya sendiri
    // (periodDateNavInline) dipindah ke HEADER popup (lihat di bawah),
    // dipakai SAMA PERSIS di tab info MAUPUN sp/voucher/saldo (bukan
    // cuma "info" doang spt sebelumnya).
    const periodSummaryBar = null;

    // UI tab bar (grid 2 kolom - 2 baris utk 4 tab non-AR, 1 baris utk 2
    // tab mode AR) - skrg CUMA tombol tab, ringkasan Total Penjualan udah
    // dipindah ke periodSummaryBar di atas.
    // UPDATE (permintaan user - "perbaiki tampilan ini agar lebih baik"):
    // tab bar sheet (Informasi DSE/Penjualan SP/Voucher/Saldo) dulu flat
    // banget (border tipis + background abu polos, icon warna polos
    // nempel teks) - dipoles jadi lebih jelas per-kategori: tiap tab
    // skrg punya badge ikon kotak kecil warna-warni SESUAI kategorinya
    // (merah=SP, biru=Voucher, amber=Saldo, teal=Informasi - pakai
    // color/bg yg udah didefinisikan di sheetTabs), tombol aktif dikasih
    // elevation (shadow + border warna tegas) biar keliatan "terpilih"
    // dgn jelas, bukan cuma beda warna background tipis.
    const sheetTabBar = (
      <div style={{ flexShrink: 0, padding: "10px 18px 0" }}>
        {/* UPDATE (permintaan user - "orang pertama kali lihat akan
            bingung"): 4 tombol kategori ini sebelumnya ga ada judul/
            konteks sama sekali di atasnya - org baru buka popup ga tau
            ini tombol navigasi ("klik salah satu buat lihat/isi data-nya")
            vs sekadar 4 info box. Ditambah label kecil "PILIH KATEGORI"
            (pola sama kayak labelStyle field lain di popup ini) + tombol
            yg lagi aktif skrg dikasih shadow + checkmark bulat kecil biar
            "terpilih"-nya KELIHATAN, ga cuma beda warna border tipis yg
            gampang keluput buat first-time user. */}
        <div style={{ fontSize: 9.5, color: t.lo, marginBottom: 6, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.2 }}>Pilih Kategori</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {sheetTabs.map((st) => {
            const active = sheetTab === st.k;
            const Icon = st.icon;
            const tabColor = st.color || t.teal;
            const tabBg = st.bg || t.tealBg;
            return (
              <button key={st.k} onClick={() => setSheetTab(st.k)}
                style={{
                  position: "relative",
                  display: "flex", alignItems: "center", gap: 8, padding: "9px 10px", borderRadius: 12,
                  border: `1.5px solid ${active ? tabColor : t.line}`,
                  background: active ? t.card : t.sub,
                  boxShadow: active ? `0 3px 10px -2px ${tabColor}55` : "none",
                  color: active ? t.hi : t.mid, fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT,
                  textAlign: "left", transition: "border-color 0.15s, box-shadow 0.15s, background 0.15s",
                }}>
                <div style={{ width: 24, height: 24, borderRadius: 8, background: tabBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <Icon size={13} color={tabColor} />
                </div>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{st.label}</span>
                {active && (
                  <div style={{ position: "absolute", top: -5, right: -5, width: 15, height: 15, borderRadius: 999, background: tabColor, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: `0 0 0 2px ${t.card}` }}>
                    <Check size={9} color="#fff" strokeWidth={3.5} />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
    // UPDATE (permintaan user - "jika dipilih hari ini, maka textnya akan
    // menjadi Total Penjualan Hari Ini"): label footer total ikut
    // kontekstual sama tanggal yg lagi aktif - "Hari Ini" cuma muncul kalau
    // mode Daily & tanggalnya persis hari ini (lihat prop isToday, dikirim
    // dari pemanggil DseInputRow = periodMode==="tanggal" && entryDate===
    // todayISO()); di tanggal lain / mode Full Month tetap label polos.
    const totalLabel = isAr ? "AR / Piutang" : (periodMode === "bulan" ? `Total Penjualan ${(periodSubtitle || "").split(" ")[0]}` : (isToday ? "Total Penjualan Hari Ini" : "Total Penjualan"));
    // FIX (bug report - "mengapa masih bisa diklik dan menghasilkan ini"):
    // di mode AR + readOnly (Full Month/range - TAMPILAN DEFAULT di
    // grouped list District/Area/dst), kartu mobile ini dulu TETAP bisa diklik
    // & membuka editPopupPortal, tapi isinya (arBody -> ArPiutangInput
    // inline readOnly) cuma tampilan ambient read-only (saldo+pill LUNAS,
    // TANPA list/create/detail) - jadi popup kebuka tapi ga ada fungsinya
    // sama sekali selain tombol "Batal", dead-end klik. Beda dgn desktop
    // yg sudah punya tombol "Edit AR" terpisah sbg satu-satunya trigger
    // CRUD piutang (lihat komentar di kolom Aksi <ArPiutangInput>), jadi
    // tampilan ambient AR di kartu ini SEHARUSNYA juga ga perlu jadi
    // trigger klik terpisah - cukup ditampilkan sbg teks/ringkasan biasa.
    const arLocked = isAr && readOnly;
    const collapsedCard = (
      <>
      {/* UPDATE (permintaan user - "coba redesign total, dan juga untuk
          1 2 3 gunakan icon yang ada pada level level sebelumnya"): kartu
          list mobile dipoles ulang - rank badge skrg pakai KOMPONEN YG
          SAMA PERSIS (RankBadge) dgn yg dipakai di tabel ringkasan drill-
          down Partner/Region/Area/District/DSE (Crown #1, Medal #2/#3,
          lingkaran angka #4+), bukan lagi kotak teal polos bertuliskan
          angka - biar konsisten 1 bahasa visual Rank di SELURUH tampilan.
          Tata letak tetap 3 baris jelas (nama+rank / chip ID / chip District)
          spt permintaan sebelumnya, tapi footer Total Penjualan dipoles
          jadi lebih "hero" - ikon TrendingUp kecil nempel label, gradient
          lembut teal (bukan abu polos) biar jadi penutup yg nonjol tanpa
          norak, radius card dirapikan jadi 16 biar lebih modern. */}
      <div style={{ borderRadius: 16, border: `1px solid ${dirty ? t.tealBd : t.line}`, background: t.card, boxShadow: t.shadowSm, overflow: "hidden", transition: "border-color 0.15s" }}>
        <div role={arLocked ? undefined : "button"} tabIndex={arLocked ? undefined : 0}
          onClick={arLocked ? undefined : () => { setCardOpen(true); setSheetTab("info"); }}
          onKeyDown={arLocked ? undefined : (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); setCardOpen(true); setSheetTab("info"); } }}
          style={{ width: "100%", display: "flex", flexDirection: "column", gap: 10, padding: "14px 14px 0", background: "none", border: "none", cursor: arLocked ? "default" : "pointer", textAlign: "left", fontFamily: FONT }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0, overflow: "hidden" }}>
              {!!rank && (
                <span style={{ width: 24, height: 24, borderRadius: 999, background: rank <= 3 ? "transparent" : t.sub, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <RankBadge i={rank - 1} t={t} />
                </span>
              )}
              <span style={{ fontSize: 14.5, fontWeight: 800, color: namaVal ? t.hi : t.lo, fontStyle: namaVal ? "normal" : "italic", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>{namaVal || "Nama belum diisi"}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
              {dirty && <span title="Ada perubahan belum disimpan" style={{ width: 7, height: 7, borderRadius: 999, background: t.teal, flexShrink: 0 }} />}
              <span style={{ fontSize: 10, fontWeight: 800, color: sm.color, background: sm.bg, borderRadius: 999, padding: "3px 9px", whiteSpace: "nowrap", flexShrink: 0 }}>{sm.label}</span>
              {ageInfo && (
                <span title={`${sm.label} sejak ${fmtDayMonthFull(ageInfo.sinceDate)} — ${ageInfo.days} hari`} style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 9.5, fontWeight: 700, color: t.mid, background: t.sub, borderRadius: 999, padding: "2.5px 7px 2.5px 6px", whiteSpace: "nowrap", flexShrink: 0 }}>
                  <Clock size={9} strokeWidth={2.5} />
                  {humanizeAge(ageInfo.days)}
                </span>
              )}
              {!arLocked && (
              <span style={{ width: 24, height: 24, borderRadius: 999, background: t.sub, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <ChevronRight size={14} color={t.mid} />
              </span>
              )}
            </div>
          </div>
          {/* UPDATE (permintaan user - "buat id dan mc itu dalam satu
              line yang sama"): chip District digabung balik jadi SATU baris yg
              sama dgn chip ID IM3/3ID (lewat opsi showMc:true di
              renderDualIdChips, 1 flex-wrap container) - bukan lagi baris
              terpisah sendiri di bawahnya. */}
          <div style={{ minWidth: 0 }}>
            {renderDualIdChips(true, null, { showHistory: false, showMc: true })}
          </div>
          {/* UPDATE (permintaan user - "total penjualan hari ini itu
              masih belum pas align center, perbaiki buat sangat rapi"):
              label & nominal footer skrg dibungkus wrapper ber-lineHeight
              seragam (1) biar baseline-nya SAMA PERSIS sejajar vertikal -
              sebelumnya font-size beda jauh (10.5 vs 15) bikin baseline
              teks sedikit geser walau udah alignItems:"center". */}
          {/* UPDATE (permintaan user - "tambahkan tinggi card bagian
              bawah agar tidak tertutup dengan rounded rectangle"): padding
              bawah footer ditambah (14px -> 16px) + radius bawah kiri/
              kanan disamain PERSIS dgn radius card luar (16) biar transisi
              sudut rounded-nya mulus, ga keliatan "kepotong"/nabrak sudut
              lengkung card. */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, margin: "10px -14px -14px", padding: "14px 14px 26px", borderTop: `1px solid ${t.line}`, background: `linear-gradient(135deg, ${t.tealBg}, ${t.sub})`, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 5, lineHeight: 1 }}>
              <TrendingUp size={11} color={isAr ? (outstanding > 0 ? t.red : t.mid) : t.teal} style={{ flexShrink: 0 }} />
              <span style={{ fontSize: 10.5, fontWeight: 700, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3, lineHeight: 1 }}>{totalLabel}</span>
            </span>
            <span style={{ fontSize: 15, fontWeight: 800, lineHeight: 1, color: isAr ? (outstanding > 0 ? t.red : t.mid) : t.teal }}>Rp {fmtID(isAr ? outstanding : totalPenjualan)}</span>
          </div>
        </div>
      </div>
      </>
    );

    /* ── UPDATE (permintaan user - "saya ingin pop up lepas saja, jangan
          sliding card di bawah, agar bisa diterapkan hal yang sama untuk
          web full width juga, buat design terbaik"): popup ini dulu
          bottom-sheet (nempel & slide dari bawah layar, cuma pas di
          mobile). Diganti jadi dialog mengambang TERPUSAT (centered
          modal) - rounded di ke-4 sisi, animasi pop/scale-in (pakai
          "modalPopIn", keyframe yg SAMA persis dgn dialog konfirmasi lain
          di file ini biar konsisten 1 design system), lebar dibatasi
          maxWidth + "92vw" biar nyaman dibuka baik di layar mobile sempit
          MAUPUN browser desktop lebar - ga ada lagi asumsi "nempel ke
          bawah" yg cuma masuk akal di mobile. Drag-handle (afforfansi
          slide-up) dihapus krn udah ga relevan lagi.
          UPDATE (permintaan user - "coba pada saat setiap diklik itu akan
          mengarah ke popup" + "pop up yang sama yang digunakan pada mobile
          version"): popup edit ini sekarang di-SHARE PENUH antara mobile
          & desktop - sebelumnya cuma ke-build di dalam cabang isCardView
          doang (if-gate di atas DIHAPUS), jadi sheetTabs/infoBody/dst
          sekarang SELALU dihitung terlepas dari isCardView, lalu
          hasilnya (editPopupPortal) dipakai BARENG di return mobile
          (collapsedCard + popup) MAUPUN return desktop (<tr> + popup yg
          SAMA, bukan bikin ulang) - cardOpen (state yg sama) yg nentuin
          kebuka/ga, bisa di-trigger dari klik row manapun. */
    const requestClosePopup = () => { if (runGuarded) runGuarded(() => setCardOpen(false)); else setCardOpen(false); };
    const editPopupPortal = cardOpen && typeof document !== "undefined" && createPortal(
        <div style={{ position: "fixed", inset: 0, zIndex: 9500, background: "rgba(15,23,32,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
          onClick={(ev) => { if (ev.target === ev.currentTarget) requestClosePopup(); }}>
          {/* UPDATE (permintaan user - "sepertinya desainya lebih bagus jika
              kategori itu menjadi sidebar"): layout popup diubah dari kolom
              tunggal (tab kategori grid 2x2 di ATAS body) jadi 2-KOLOM gaya
              sidebar - kategori (Informasi DSE/SP/Voucher/Saldo) sekarang
              jadi daftar vertikal MENEMPEL DI KIRI (pola sidebar umum), badan
              popup (badge Periode + tanggal + caption + field2) di kolom
              kanannya. Lebar popup dilebarkan dikit (520->600) biar sidebar
              ga bikin sempit kolom kanan. Kalau cuma 1 kategori (mode AR),
              sidebar ga dirender sama sekali (sama kayak sebelumnya
              sheetTabBar disembunyikan), kolom kanan auto full width. ID DSE
              & footer Batal/Simpan tetap FULL WIDTH ngelewatin sidebar
              (bukan ikut masuk ke kolom kanan), biar identitas & tombol aksi
              jelas berlaku utk SEMUA kategori, bukan cuma yg lagi aktif. */}
          <div style={{ width: "92vw", maxWidth: 700, maxHeight: "88vh", background: t.card, borderRadius: 20, boxShadow: "0 24px 70px rgba(0,0,0,0.38)", display: "flex", flexDirection: "column", overflow: "hidden", animation: "modalPopIn 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)" }}>
            {/* UPDATE (permintaan user - "di atas tambahkan Form Informasi
                & Penjualan DSE baru dikanannya ada tombol close"): title
                bar paling atas popup - nama form + tombol close (X) biar
                user eksplisit tau ini form apa & ada cara jelas nutup
                popup tanpa harus scroll ke tombol Batal di bawah. */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "14px 18px", borderBottom: `1px solid ${t.line}`, flexShrink: 0 }}>
              <span style={{ fontSize: 16, fontWeight: 800, color: t.hi, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, minWidth: 0 }}>Form Informasi &amp; Penjualan DSE</span>
              {!isAr && (
                <div style={{ display: "flex", alignItems: "center", gap: 2, padding: 2, borderRadius: 9, background: t.sub, flexShrink: 0 }}>
                  {[{ k: "tanggal", label: "Daily" }, { k: "bulan", label: "Full Month" }].map(({ k, label }) => {
                    const kDisabled = k === "tanggal" && dailyDisabled;
                    return (
                    <button key={k} onClick={() => { if (kDisabled) return; onSwitchPeriodMode?.(k); }}
                      disabled={kDisabled} title={kDisabled ? "Pencatatan Daily baru dimulai November 2026 - gunakan Full Month untuk bulan ini" : undefined}
                      style={{ height: 26, padding: "0 10px", borderRadius: 7, border: "none", background: periodMode === k ? t.card : "transparent", color: kDisabled ? t.line : periodMode === k ? t.hi : t.mid, fontSize: 10.5, fontWeight: periodMode === k ? 700 : 600, cursor: kDisabled ? "default" : "pointer", fontFamily: FONT, boxShadow: periodMode === k ? t.shadowSm : "none", whiteSpace: "nowrap", transition: "background 0.15s, box-shadow 0.15s", opacity: kDisabled ? 0.5 : 1 }}>
                      {label}
                    </button>
                    );
                  })}
                </div>
              )}
              <button onClick={requestClosePopup} title="Tutup" style={{ width: 28, height: 28, borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
                <X size={15} color={t.mid} />
              </button>
            </div>
            <div style={{ padding: "16px 18px", borderBottom: `1px solid ${t.line}`, flexShrink: 0 }}>
              <div style={{ display: "grid", gridTemplateColumns: dse.dse_code_3id ? "1fr 1fr" : "1fr", gap: 10 }}>
                <div>
                  <div style={labelStyle}>ID DSE (IM3)</div>
                  <div style={{ height: 34, padding: "0 10px", borderRadius: 7, border: `1px solid ${t.inputBd}`, background: t.sub, display: "flex", alignItems: "center", gap: 6, overflow: "hidden" }}>
                    <span style={{ width: 6, height: 6, borderRadius: 999, background: "#D97706", flexShrink: 0 }} />
                    <span style={{ fontSize: 13, fontWeight: 700, color: t.hi, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{dse.dse_code}</span>
                  </div>
                </div>
                {dse.dse_code_3id && (
                  <div>
                    <div style={labelStyle}>ID DSE (3ID)</div>
                    <div style={{ height: 34, padding: "0 10px", borderRadius: 7, border: `1px solid ${t.inputBd}`, background: t.sub, display: "flex", alignItems: "center", gap: 6, overflow: "hidden" }}>
                      <span style={{ width: 6, height: 6, borderRadius: 999, background: "#BE185D", flexShrink: 0 }} />
                      <span style={{ fontSize: 13, fontWeight: 700, color: t.hi, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{dse.dse_code_3id}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
              {sheetTabs.length > 1 && (
                <div style={{ width: 228, flexShrink: 0, borderRight: `1px solid ${t.line}`, background: t.sub, padding: "14px 10px", display: "flex", flexDirection: "column", gap: 7, overflowY: "auto" }}>
                  <div style={{ fontSize: 10, color: t.lo, marginBottom: 2, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.3, padding: "0 7px" }}>Kategori</div>
                  {sheetTabs.map((st) => {
                    const active = sheetTab === st.k;
                    const Icon = st.icon;
                    const tabColor = st.color || t.teal;
                    const tabBg = st.bg || t.tealBg;
                    return (
                      <button key={st.k} onClick={() => setSheetTab(st.k)}
                        style={{
                          position: "relative", overflow: "hidden",
                          display: "flex", alignItems: "center", gap: 9, padding: "10px 10px", borderRadius: 12,
                          border: `1px solid ${active ? `${tabColor}40` : "transparent"}`,
                          background: active ? tabBg : "transparent",
                          boxShadow: active ? `inset 3px 0 0 0 ${tabColor}, 0 3px 10px -4px ${tabColor}70` : "none",
                          color: active ? t.hi : t.mid, fontSize: 13, fontWeight: active ? 700 : 600, cursor: "pointer", fontFamily: FONT,
                          textAlign: "left", width: "100%", transition: "background 0.15s, box-shadow 0.15s, border-color 0.15s",
                        }}>
                        <div style={{ width: 26, height: 26, borderRadius: 8, background: active ? t.card : tabBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: active ? t.shadowSm : "none" }}>
                          <Icon size={13} color={tabColor} />
                        </div>
                        <span style={{ whiteSpace: "nowrap" }}>{st.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 18px", borderBottom: `1px solid ${t.line}`, flexShrink: 0 }}>
                  {!isAr ? (
                    <>
                      {(() => {
                        const periodLabelColor = sheetTab === "info" ? t.teal : sheetTab === "sp" ? t.red : sheetTab === "fwa" ? t.pink : sheetTab === "voucher" ? t.blue : t.amber;
                        const periodLabelBg = sheetTab === "info" ? t.tealBg : sheetTab === "sp" ? t.redBg : sheetTab === "fwa" ? t.pinkBg : sheetTab === "voucher" ? t.blueBg : t.amberBg;
                        return (
                          <div style={{ display: "inline-flex", alignItems: "center", gap: 5, flexShrink: 0, padding: "6px 10px", borderRadius: 10, background: periodLabelBg }}>
                            <span style={{ width: 5, height: 5, borderRadius: 999, background: periodLabelColor, flexShrink: 0 }} />
                            <span style={{ fontSize: 10, fontWeight: 800, color: periodLabelColor, textTransform: "uppercase", letterSpacing: 0.3, whiteSpace: "nowrap" }}>
                              {sheetTab === "info" ? "Periode Status" : "Periode Penjualan"}
                            </span>
                          </div>
                        );
                      })()}
                      <div style={{ flex: 1, minWidth: 0 }}>{periodDateNavInline}</div>
                    </>
                  ) : <div style={{ flex: 1 }} />}
                </div>
                {!isAr && periodMode !== "bulan" && (
                  <div style={{ margin: "12px 18px 0", padding: "10px 12px", borderRadius: 10, background: t.amberBg, border: `1px solid ${t.amber}33`, display: "flex", alignItems: "flex-start", gap: 7 }}>
                    <Info size={14} color={t.amber} style={{ flexShrink: 0, marginTop: 1.5 }} />
                    <span style={{ fontSize: 11.5, color: t.hi, lineHeight: 1.45 }}>
                      {sheetTab === "info"
                        ? "Data di bawah berlaku untuk tanggal terpilih. Ubah tanggal untuk melihat/mengubah data hari lain."
                        : "Angka penjualan berlaku untuk tanggal terpilih. Ubah tanggal untuk mengisi/melihat data hari lain."}
                    </span>
                  </div>
                )}
                {periodSummaryBar}
                <div style={{ overflowY: "auto", padding: "12px 18px 14px", flex: 1 }}>
                  {sheetBody}
                </div>
              </div>
            </div>
            <div style={{ padding: "12px 18px", borderTop: `1px solid ${t.line}`, background: t.card, flexShrink: 0, display: "flex", gap: 8 }}>
              {/* UPDATE (permintaan user - "tombol simpan di samping tombol
                  batal"): sebelumnya tombol Batal full-width & Simpan
                  cuma nongol kalau `!readOnly` APA ADANYA - padahal utk
                  Full Month bulan pra-November (infoFullMonthPreNov),
                  readOnly msh true walaupun field2 udah bisa diedit
                  (lihat infoReadOnly/renderSaveButton yg udah ngijinin
                  infoFullMonthPreNov), jadi Simpan ga pernah nongol &
                  Batal keliatan full-width sendirian = bingung. Dibikin
                  1 kondisi gabungan (canEdit) dipakai KONSISTEN di Batal
                  (lebar) & Simpan (muncul/nggaknya), biar 2 tombol
                  selalu sejajar berdampingan begitu row ini editable. */}
              {(() => {
                const canEdit = !readOnly || infoFullMonthPreNov;
                return (
                  <>
                    <button onClick={requestClosePopup} style={{ flex: canEdit ? 1 : undefined, width: canEdit ? undefined : "100%", height: 34, borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
                      Batal
                    </button>
                    {/* UPDATE (permintaan user - "ketika disimpan jangan
                        langsung ditutup"): dulu popup OTOMATIS NUTUP
                        (setCardOpen(false)) begitu Simpan sukses - user
                        ga sempat liat konfirmasi tersimpan atau lanjut
                        ngisi tab lain di DSE yg sama. Sekarang Simpan
                        CUMA nyimpen (toast "tersimpan" tetap muncul),
                        popup TETAP TERBUKA - user yg nutup manual lewat
                        tombol Batal/X kalau emang udah selesai. */}
                    {canEdit && <div style={{ flex: 1 }}>{renderSaveButton(true)}</div>}
                  </>
                );
              })()}
            </div>
          </div>
        </div>,
        document.body
      );

  if (isCardView) {
    return (
      <>
      <div id={`dse-row-${dse.dse_code}`}>
      {collapsedCard}
      </div>
      {editPopupPortal}
      {nameChangeModal}
      {vacantConfirmModal}
      {ojtConfirmModal}
      {hapusNamaConfirmModal}
      </>
    );
  }

  // ── Desktop: 1 baris <table> per DSE (sekarang SELALU 1 baris, tidak ada
  // lagi 2 baris bertumpuk per brand). Kolom ID menampilkan dua chip IM3/3ID
  // berdampingan sbg identitas yg dilampirkan.
  // UPDATE (permintaan user - "coba pada saat setiap diklik itu akan
  // mengarah ke popup" + "pop up yang sama yang digunakan pada mobile
  // version"): baris desktop dulu berisi INPUT LANGSUNG per kolom (Nama/
  // Status/Join Date/SP/Voucher/Saldo) - sekarang semua jadi TAMPILAN
  // read-only, diklik (di mana aja pada baris) -> buka POPUP EDIT YANG
  // SAMA PERSIS dgn versi mobile (editPopupPortal, di-share lewat
  // cardOpen state yg sama). Klik di salah satu kolom SP/Voucher/Saldo/
  // Total langsung loncat ke tab yg sesuai di dalam popup, klik kolom
  // lain (Nama/Status/Join Date/dst) buka ke tab "Informasi DSE".
  const openPopupToTab = (tabKey) => (ev) => { ev.stopPropagation(); setCardOpen(true); setSheetTab(tabKey); };
  const rowClickable = { cursor: "pointer" };
  // UPDATE (permintaan user - "pastikan semua bisa terlihat bisa di klik,
  // dan saat hover juga dia bagus"): kolom Penjualan SP/Voucher/Saldo/Total
  // punya background warna sendiri (redBg/blueBg/amberBg) yg NUTUPIN efek
  // hover baris (`rowHover`, lihat <tr>) - mouse yg lagi di atas kolom2 ini
  // ga kelihatan ada feedback apa2 selain cursor:pointer (gampang kelewat).
  // Ditambah hover feedback SENDIRI per-sel (gelapin dikit lewat filter +
  // inset ring tipis warna teal) - manipulasi langsung currentTarget.style
  // (bukan React state) biar ringan, ga trigger re-render tiap mouse
  // masuk/keluar sel, konsisten sama pola hover tombol lain di file ini.
  const cellHoverHandlers = {
    onMouseEnter: (ev) => { ev.currentTarget.style.filter = "brightness(0.95)"; ev.currentTarget.style.boxShadow = `inset 0 0 0 1.5px ${t.teal}55`; },
    onMouseLeave: (ev) => { ev.currentTarget.style.filter = "none"; ev.currentTarget.style.boxShadow = "none"; },
  };
  return (
    <>
    <tr id={`dse-row-${dse.dse_code}`} onClick={isAr && readOnly ? undefined : () => { setCardOpen(true); setSheetTab("info"); }}
      onMouseEnter={() => { if (!(isAr && readOnly)) setRowHover(true); }}
      onMouseLeave={() => setRowHover(false)}
      style={{ borderBottom: `1px solid ${t.line}`, background: dirty ? t.tealBg : rowHover ? t.sub : "transparent", cursor: (isAr && readOnly) ? "default" : "pointer", transition: "background 0.1s" }}>
      <td style={{ padding: "10px 12px", textAlign: "center" }}>
        {rank ? <div style={{ display: "flex", alignItems: "center", justifyContent: "center" }}><RankBadge i={rank - 1} t={t} /></div> : <span style={{ color: t.lo, fontSize: 11.5 }}>—</span>}
      </td>
      {/* UPDATE (permintaan user - "untuk kolom partner region branch dan
          mc ada opsi untuk hide column"): tiap <td> di sini skrg
          dibungkus kondisi hiddenCols, SAMA PERSIS kolom mana yg
          disaring dari header (th) di atasnya - kolom District ditambah
          sbg <td> baru persis setelah Area, konsisten sama urutan
          header (lihat array kolom tabel). */}
      {!hiddenCols.partner && <td style={{ padding: "10px 12px", minWidth: 130, color: t.mid, fontWeight: 600 }}>{dse.mdi || "—"}</td>}
      {!hiddenCols.region && <td style={{ padding: "10px 12px", minWidth: 120, color: t.mid, fontWeight: 600 }}>{dse.region || "—"}</td>}
      {!hiddenCols.branch && <td style={{ padding: "10px 12px", minWidth: 130, color: t.mid, fontWeight: 600 }}>{dse.branch || "—"}</td>}
      {!hiddenCols.mc && <td style={{ padding: "10px 12px", minWidth: 120, color: t.mid, fontWeight: 600 }}>{dse.mc || "—"}</td>}
      <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
        {renderDualIdChips(true, null, { showHistory: false })}
      </td>
      <td style={{ padding: "10px 12px", minWidth: 160, fontWeight: 700, color: namaVal ? t.hi : t.lo, fontStyle: namaVal ? "normal" : "italic" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          {namaVal || "Belum diisi"}
          {!(isAr && readOnly) && <ChevronRight size={13} color={rowHover ? t.teal : t.lo} style={{ flexShrink: 0, opacity: rowHover ? 1 : 0.55, transition: "color 0.1s, opacity 0.1s" }} />}
        </span>
      </td>
      <td style={{ padding: "10px 12px", minWidth: 128 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
          <span style={{ fontSize: 10, fontWeight: 800, color: sm.color, background: sm.bg, borderRadius: 999, padding: "3px 9px", whiteSpace: "nowrap" }}>{sm.label}</span>
          {ageInfo && (
            <span title={`${sm.label} sejak ${fmtDayMonthFull(ageInfo.sinceDate)} — ${ageInfo.days} hari`} style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 9.5, fontWeight: 700, color: t.mid, background: t.sub, borderRadius: 999, padding: "2.5px 7px 2.5px 6px", whiteSpace: "nowrap" }}>
              <Clock size={9} strokeWidth={2.5} />
              {humanizeAge(ageInfo.days)}
            </span>
          )}
        </div>
      </td>
      <td style={{ padding: "10px 12px", minWidth: 150, color: joinDate ? t.mid : t.lo, fontWeight: 600, fontStyle: joinDate ? "normal" : "italic" }}>{joinDate ? fmtDayMonth(joinDate) : "Belum diisi"}</td>
      {!isAr ? (
        <>
          {(() => {
            // BARU (permintaan user - "icon khusus untuk sp yang sebelumnya
            // sempat diisi amount-nya namun qty-nya belum diisi"): sejak
            // Qty SP wajib (lihat QTY_SP_MANDATORY_START_DATE), entry2
            // SEBELUM fitur ini ada (atau yg kelewat) bisa punya Nilai SP
            // terisi tapi Qty SP masih 0 - kondisi ini LOLOS tanpa terlihat
            // di tabel (cuma ketahuan kalau buka popup-nya satu-satu).
            // Badge AlertTriangle kecil ditambahkan di sel SP (mode Daily
            // saja - Full Month nilainya agregat byk tanggal jadi ga
            // relevan dicek per-sel) biar admin langsung lihat DSE/tanggal
            // mana yg perlu dilengkapi Qty-nya tanpa buka satu-satu.
            const spQtyMissingDaily = periodMode !== "bulan" && entryDate >= QTY_SP_MANDATORY_START_DATE && fRaw(e.nilai_sp) > 0 && fRaw(e.qty_sp) <= 0;
            // BARU (permintaan user - "pada dse prod, coba tambahkan qty
            // pada full month november, khusus november, dan ini
            // mandatory jika ada amountnya, buat aman dari error jika
            // belum diisi ya, cukup remarks icon caution sama seperti
            // pada daily desember yang sudah sempat isi amount sebelum
            // kita buat mandatory"): KHUSUS mode Full Month & KHUSUS bulan
            // November 2026 (arMonth="2026-11") - `e.nilai_sp`/`e.qty_sp`
            // di mode ini sudah AGREGAT (dijumlah) semua tanggal tercentang
            // (lihat blok akumulasi isRangeMode di loadDseAndEntries), jadi
            // bisa langsung dicek sama persis spt mode Daily. SENGAJA
            // "soft" (cuma badge peringatan, BUKAN validasi keras di
            // handleSaveDse) krn data November = data historis yg sudah
            // kejadian SEBELUM Qty SP wajib (QTY_SP_MANDATORY_START_DATE =
            // Desember) - tidak mungkin & tidak boleh memblokir/error-kan
            // simpanan lama, cukup ditandai spy SPM tahu DSE mana yg perlu
            // dilengkapi Qty-nya secara manual. Bulan lain di Full Month
            // TETAP tidak dicek (`arMonth === "2026-11"` eksplisit) sesuai
            // permintaan - hanya November.
            const spQtyMissingFullMonthNov = periodMode === "bulan" && arMonth === "2026-11" && fRaw(e.nilai_sp) > 0 && fRaw(e.qty_sp) <= 0;
            const spQtyMissing = spQtyMissingDaily || spQtyMissingFullMonthNov;
            // BARU (permintaan user - rangkaian klarifikasi 2026-12-09):
            // 1) "tambahkan qty sp disamping total penjualan" - tampilkan
            //    angka Qty SP langsung di sel ini, bukan cuma kelihatan di
            //    popup.
            // 2) "khusus november ya pada full month" + "desember tetap
            //    daily" - sempat dibatasi hanya muncul di Full Month
            //    November.
            // 3) "desember juga buat di full monthnya ada total qty sp
            //    nya, namun utk desember mengisinya harus daily, namun
            //    agar kita bisa lihat langsung total full monthnya,
            //    begitu juga utk yang daily, agar bisa dilihat langsung
            //    dari tampilan pertama" - diperluas lagi: baris Qty SP ini
            //    SEKARANG SELALU tampil, di KEDUA mode:
            //    - Mode Daily (semua bulan): nilai `e.qty_sp` ASLI 1 hari
            //      itu (cara isinya TETAP lewat popup Daily seperti biasa,
            //      ini cuma nambah TAMPILAN di tabel, tidak mengubah alur
            //      input).
            //    - Mode Full Month (semua bulan, termasuk Desember):
            //      `e.qty_sp` di mode ini SUDAH berupa AGREGAT (dijumlah)
            //      dari seluruh tanggal tercentang (lihat blok isRangeMode
            //      di loadDseAndEntries) - jadi baris ini otomatis
            //      menampilkan TOTAL Qty SP sebulan, walau pengisian
            //      datanya SENDIRI tetap wajib lewat Daily satu-satu (Full
            //      Month tetap read-only utk SP, cuma lihat totalnya di
            //      sini). Label dibedakan "Qty SP" (Daily) vs "Total Qty
            //      SP" (Full Month) biar tidak ambigu angka itu 1 hari atau
            //      akumulasi sebulan.
            // Status "wajib diisi" (merah) TETAP cuma dicek sesuai aturan
            // yg sudah ada (spQtyMissing - Daily sejak 1 Des 2026, atau
            // Full Month khusus November) - generalisasi tampilan di atas
            // TIDAK mengubah kapan sesuatu dianggap "belum lengkap", cuma
            // bikin angkanya selalu kelihatan dari tampilan pertama tanpa
            // perlu buka popup.
            const qtySpVal = fRaw(e.qty_sp);
            const qtySpLabel = periodMode === "bulan" ? "Total Qty SP" : "Qty SP";
            return (
              <td onClick={openPopupToTab("sp")} {...cellHoverHandlers} style={{ ...rowClickable, padding: "10px 12px", minWidth: 130, textAlign: "right", borderLeft: `2px solid ${t.line}`, background: t.redBg, fontWeight: 700, transition: "filter 0.1s, box-shadow 0.1s" }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5, justifyContent: "flex-end" }}>
                    {spQtyMissing && (
                      <AlertTriangle size={13} color={t.red} strokeWidth={2.4} title="Qty SP belum diisi (wajib dilengkapi)" style={{ flexShrink: 0 }} />
                    )}
                    Rp {fmtID(periodMode === "bulan" && compareRoster && sellinUploadAvailable && sellinUpload ? (sellinAppAsOfSp ?? e.nilai_sp) : e.nilai_sp)}
                  </span>
                  <span style={{ fontSize: 10, fontWeight: spQtyMissing ? 800 : 600, color: spQtyMissing ? t.red : t.mid, whiteSpace: "nowrap" }}>
                    {spQtyMissing ? "Qty SP wajib diisi" : `${qtySpLabel}: ${fmtID(qtySpVal)}`}
                  </span>
                </div>
              </td>
            );
          })()}
          {periodMode === "bulan" && compareRoster && (
            sellinUpload ? (
              <td onClick={(e) => e.stopPropagation()} style={{ padding: "10px 12px", minWidth: 130, textAlign: "right", fontWeight: 700, color: t.hi, cursor: "default" }}>Rp {fmtID(sellinUpload.sellin_sp)}</td>
            ) : (
              <td onClick={(e) => e.stopPropagation()} style={{ padding: "10px 12px", minWidth: 130, textAlign: "right", color: t.lo, cursor: "default" }}>–</td>
            )
          )}
          {!(periodMode === "bulan" && compareRoster) && (
            <td onClick={openPopupToTab("fwa")} {...cellHoverHandlers} style={{ ...rowClickable, padding: "10px 12px", minWidth: 130, textAlign: "right", background: t.pinkBg, fontWeight: 700, transition: "filter 0.1s, box-shadow 0.1s" }}>Rp {fmtID(e.nilai_fwa)}</td>
          )}
          <td onClick={openPopupToTab("voucher")} {...cellHoverHandlers} style={{ ...rowClickable, padding: "10px 12px", minWidth: 130, textAlign: "right", background: t.blueBg, fontWeight: 700, transition: "filter 0.1s, box-shadow 0.1s" }}>Rp {fmtID(periodMode === "bulan" && compareRoster && sellinUploadAvailable && sellinUpload ? (sellinAppAsOfVou ?? e.nilai_voucher) : e.nilai_voucher)}</td>
          {periodMode === "bulan" && compareRoster && (
            sellinUpload ? (
              <td onClick={(e) => e.stopPropagation()} style={{ padding: "10px 12px", minWidth: 130, textAlign: "right", fontWeight: 700, color: t.hi, cursor: "default" }}>Rp {fmtID(sellinUpload.sellin_vou)}</td>
            ) : (
              <td onClick={(e) => e.stopPropagation()} style={{ padding: "10px 12px", minWidth: 130, textAlign: "right", color: t.lo, cursor: "default" }}>–</td>
            )
          )}
          <td onClick={openPopupToTab("saldo")} {...cellHoverHandlers} style={{ ...rowClickable, padding: "10px 12px", minWidth: 140, textAlign: "right", background: t.amberBg, fontWeight: 700, transition: "filter 0.1s, box-shadow 0.1s" }}>Rp {fmtID(periodMode === "bulan" && compareRoster && sellinUploadAvailable && sellinUpload ? (sellinAppAsOfSaldo ?? e.nilai_saldo) : e.nilai_saldo)}</td>
          {periodMode === "bulan" && compareRoster && (
            sellinUpload ? (
              <td onClick={(e) => e.stopPropagation()} style={{ padding: "10px 12px", minWidth: 130, textAlign: "right", fontWeight: 700, color: t.hi, cursor: "default" }}>Rp {fmtID(sellinUpload.sellin_saldo)}</td>
            ) : (
              <td onClick={(e) => e.stopPropagation()} style={{ padding: "10px 12px", minWidth: 130, textAlign: "right", color: t.lo, cursor: "default" }}>–</td>
            )
          )}
          {!(periodMode === "bulan" && compareRoster) ? (
            <td onClick={openPopupToTab("info")} {...cellHoverHandlers} style={{ ...rowClickable, padding: "10px 12px", minWidth: 130, textAlign: "right", fontWeight: 800, color: t.teal, whiteSpace: "nowrap", transition: "filter 0.1s, box-shadow 0.1s" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                Rp {fmtID(totalPenjualan)}
                <ChevronRight size={12} color={t.teal} style={{ flexShrink: 0, opacity: 0.6 }} />
              </span>
            </td>
          ) : (() => {
            const totalExclFwa = fRaw(e.nilai_sp) + fRaw(e.nilai_voucher) + fRaw(e.nilai_saldo);
            const totalExclFwaDisplay = sellinUploadAvailable ? (sellinAppAsOfTotal ?? 0) : totalExclFwa;
            const up = sellinUpload;
            const totalOsa = up ? (fRaw(up.sellin_sp) + fRaw(up.sellin_vou) + fRaw(up.sellin_saldo)) : null;
            const selisih = up ? (totalExclFwaDisplay - totalOsa) : null;
            return (
              <>
                <td onClick={(e) => e.stopPropagation()} style={{ padding: "10px 12px", minWidth: 130, textAlign: "right", fontWeight: 700, color: t.hi, cursor: "default" }}>Rp {fmtID(totalExclFwaDisplay)}</td>
                {sellinUploadAvailable ? (
                  <td onClick={(e) => e.stopPropagation()} style={{ padding: "10px 12px", minWidth: 130, textAlign: "right", fontWeight: 800, color: t.hi, cursor: "default" }}>{up ? `Rp ${fmtID(totalOsa)}` : "–"}</td>
                ) : (
                  <td onClick={(e) => e.stopPropagation()} style={{ padding: "10px 12px", minWidth: 130, textAlign: "right", color: t.lo, cursor: "default" }}>–</td>
                )}
                {sellinUploadAvailable ? (
                  <td onClick={(e) => e.stopPropagation()} style={{ padding: "10px 12px", minWidth: 130, textAlign: "right", fontWeight: 700, color: up ? (selisih !== 0 ? t.red : t.mid) : t.lo, cursor: "default" }}>{up ? `Rp ${fmtID(selisih)}` : "–"}</td>
                ) : (
                  <td onClick={(e) => e.stopPropagation()} style={{ padding: "10px 12px", minWidth: 130, textAlign: "right", color: t.lo, cursor: "default" }}>–</td>
                )}
              </>
            );
          })()}
        </>
      ) : (
        <>
          {/* UPDATE (permintaan user - "pisahkan menjadi 3 kolom yang
              berbeda"): ArPiutangInput (non-inline) sekarang LANGSUNG
              ngembaliin 3 <td> (Utang/Bayar/Sisa) - lihat komponennya -
              jadi TANPA dibungkus <td> lagi di sini. */}
          {/* UPDATE (permintaan user - "pada ar, kolom catatan hilangkan
              saja, ganti dengan kolom AKSI, isinya button EDIT AR"): <td>
              Catatan (input teks umum, ga ada hubungannya sama AR) di
              desktop table DIHAPUS di sini - ArPiutangInput sekarang
              langsung ngembaliin kolom "Aksi" (tombol "Edit AR") sbg
              <td> terakhirnya, jadi TIDAK ditambah <td> lagi di sini.
              Field e.catatan sendiri TETAP ada di data model & masih bisa
              diisi dari tampilan mobile (isCardView, lihat input yg sama
              di atas) - cuma inputnya yg dihapus dari tabel desktop AR. */}
          <ArPiutangInput t={t} readOnly={readOnly} dseCode={dse.dse_code} dseCode3id={dse.dse_code_3id} dseName={dse.ds_name} mc={dse.mc} branch={dse.branch} entryDate={entryDate} arMonth={arMonth} profile={profile} outstanding={outstanding} onApplyLedger={handleApplyLedger}           onConfirmSave={() => onSave(dse.dse_code, undefined, { identityOnly: periodMode === "bulan" })} saving={saving} />
        </>
      )}
    </tr>
    {editPopupPortal}
    {nameChangeModal}
    {vacantConfirmModal}
    {ojtConfirmModal}
    {hapusNamaConfirmModal}
    </>
  );
}

// UPDATE (permintaan user - gambar kolom Rank dgn badge Crown/Medal utk
// top-3 + lingkaran angka utk sisanya, "dan setiap tambahkan kolom rank
// yang sudah diupdate ini keseluruh tampilan, termasuk tampilan partner,
// region, branch, District, dan bahkan DSE"): badge ini dipakai BARENG oleh
// tabel ringkasan drill-down (Partner/Region/Area/District/DSE - regionSummary)
// & tabel Input DSE (kolom "#" paling kiri) - 1 komponen, dipakai di
// banyak tempat biar visualnya konsisten persis.
const RANK_BADGE_COLORS = ["#D4A017", "#9CA3AF", "#B5651D"];
function RankBadge({ i, t }) {
  if (i === 0) return <Crown size={22} color={RANK_BADGE_COLORS[0]} fill={RANK_BADGE_COLORS[0]} fillOpacity={0.18} />;
  if (i === 1) return <Medal size={22} color={RANK_BADGE_COLORS[1]} />;
  if (i === 2) return <Medal size={22} color={RANK_BADGE_COLORS[2]} />;
  return (
    <span style={{ width: 27, height: 27, borderRadius: "50%", background: t.sub, color: t.mid, fontSize: 12.5, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>
      {i + 1}
    </span>
  );
}

// UPDATE (permintaan user - "kita bisa pilih ada rank by Total penjualan,
// atau penjualan SP, atau penjualan Voucher / Penjualan Saldo, jadi ada
// tombol sort di kolom rank"): dropdown kecil nempel di header kolom Rank,
// dipakai bareng di kedua tabel di atas via prop rankMetric/onRankMetricChange
// yg di-share dari state induk DSE_ProdAR (1 pilihan metric berlaku ke
// SEMUA tampilan sekaligus).
const RANK_METRIC_OPTIONS = [
  { v: "total", label: "Total Penjualan" },
  { v: "sp", label: "Penjualan SP" },
  { v: "fwa", label: "Penjualan FWA" },
  { v: "voucher", label: "Penjualan Voucher" },
  { v: "saldo", label: "Penjualan Saldo" },
];
const FILTER_POPUP_OPEN_EVENT = "mfts-filter-popup-open";
let _filterPopupIdSeq = 0;
function RankMetricMenu({ t, value, onChange }) {
  // UPDATE (permintaan user - "masih terhalang elemen lain, perbaiki"):
  // dropdown absolute-positioned di dalam <div> header tabel kena
  // overflow:hidden/overflowX:auto milik container tabel di sekelilingnya
  // (sama kasusnya kyk ExcelFilter), jadi dipindah ke createPortal ke
  // document.body + posisi "fixed" dihitung dari getBoundingClientRect
  // tombolnya sendiri - persis pola yg dipakai ExcelFilter.jsx.
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const btnRef = useRef(null);
  const menuRef = useRef(null);
  const instanceIdRef = useRef(null);
  if (instanceIdRef.current === null) instanceIdRef.current = `rm-${++_filterPopupIdSeq}`;
  useEffect(() => {
    const onOtherOpen = (ev) => { if (ev.detail !== instanceIdRef.current) setOpen(false); };
    window.addEventListener(FILTER_POPUP_OPEN_EVENT, onOtherOpen);
    return () => window.removeEventListener(FILTER_POPUP_OPEN_EVENT, onOtherOpen);
  }, []);
  const toggleOpen = () => {
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      const menuW = 190, menuH = 190;
      let x = rect.left;
      let y = rect.bottom + 6;
      if (x + menuW > window.innerWidth) x = window.innerWidth - menuW - 12;
      if (y + menuH > window.innerHeight) y = rect.top - menuH - 6;
      // UPDATE (permintaan user - "tidak boleh lewat batas layar
      // browser"): clamp akhir, sama persis alasannya dgn ExcelFilter.jsx.
      x = Math.max(8, Math.min(x, window.innerWidth - menuW - 8));
      y = Math.max(8, Math.min(y, window.innerHeight - menuH - 8));
      setPos({ x, y });
      window.dispatchEvent(new CustomEvent(FILTER_POPUP_OPEN_EVENT, { detail: instanceIdRef.current }));
    }
    setOpen((v) => !v);
  };
  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (ev) => {
      if (btnRef.current?.contains(ev.target)) return;
      if (menuRef.current?.contains(ev.target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  const current = RANK_METRIC_OPTIONS.find((o) => o.v === value) || RANK_METRIC_OPTIONS[0];
  return (
    <>
      <button ref={btnRef} onClick={(ev) => { ev.stopPropagation(); toggleOpen(); }} title={`Urutkan Rank berdasarkan: ${current.label}`}
        style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 20, height: 20, borderRadius: 6, border: "none", background: "transparent", color: t.lo, cursor: "pointer", padding: 0, flexShrink: 0 }}>
        <ArrowUpDown size={11} />
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div ref={menuRef} style={{ position: "fixed", left: pos.x, top: pos.y, zIndex: 9999, background: t.card, border: `1px solid ${t.line}`, borderRadius: 9, boxShadow: "0 8px 24px rgba(0,0,0,0.16)", minWidth: 180, padding: 4 }}>
          <div style={{ padding: "6px 9px 4px", fontSize: 9.5, fontWeight: 800, color: t.lo, textTransform: "uppercase", letterSpacing: 0.3 }}>Urutkan Rank</div>
          {RANK_METRIC_OPTIONS.map((o) => (
            <button key={o.v} onClick={(ev) => { ev.stopPropagation(); onChange(o.v); setOpen(false); }}
              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", textAlign: "left", padding: "7px 9px", borderRadius: 6, border: "none", background: value === o.v ? t.tealBg : "transparent", color: value === o.v ? t.teal : t.hi, fontSize: 12, fontWeight: value === o.v ? 700 : 600, cursor: "pointer", fontFamily: FONT }}>
              {o.label}
              {value === o.v && <Check size={12} />}
            </button>
          ))}
        </div>,
        document.body
      )}
    </>
  );
}
const rankMetricValueOf = (obj, metric) => (
  metric === "sp" ? obj.nilaiSp
  : metric === "fwa" ? obj.nilaiFwa
  : metric === "voucher" ? obj.nilaiVoucher
  : metric === "saldo" ? obj.nilaiSaldo
  : obj.nilaiSp + obj.nilaiFwa + obj.nilaiVoucher + obj.nilaiSaldo
);

// UPDATE (permintaan user - lihat screenshot filter kolom Status: "disini
// akan ada dropdown lagi per statusnya jadi kita bisa tracking berapa
// saja angka angkanya"): filter khusus kolom Status, pakai ulang GAYA
// visual ExcelFilter (translucent card, Pilih Semua, Reset/Apply) tapi
// bukan komponen ExcelFilter itu sendiri (itu dipakai bareng di
// PNL Control Center/MartaHub juga - jangan disentuh) karena butuh baris
// yg BISA DIEXPAND: tiap status (selain "Belum diisi") punya panah buat
// buka sub-checklist umur (hari) yg BENERAN ada di data skrg, plus jumlah
// DSE-nya. Centang status = filter biasa (semua umur). Centang salah satu
// umur di bawah status tsb = sub-filter TAMBAHAN cuma utk status itu -
// status lain ga kepengaruh.
function StatusAgeFilterMenu({ t, d, statusOptions, ageOptionsByStatus, selectedStatus, selectedAge, onApply }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [tempStatus, setTempStatus] = useState(selectedStatus);
  const [tempAge, setTempAge] = useState(selectedAge);
  const [expanded, setExpanded] = useState({});
  const btnRef = useRef(null);
  const menuRef = useRef(null);
  const instanceIdRef = useRef(null);
  if (instanceIdRef.current === null) instanceIdRef.current = `sa-${++_filterPopupIdSeq}`;
  // UPDATE (permintaan user - "jangan biarkan ada lebih dari 1 popup
  // filter sekaligus yg terbuka"): sama persis mekanisme ExcelFilter.jsx -
  // dengerin & broadcast event global, auto nutup kalau popup LAIN baru
  // dibuka (ExcelFilter kolom lain, RankMetricMenu, atau instance
  // StatusAgeFilterMenu lainnya).
  useEffect(() => {
    const onOtherOpen = (ev) => { if (ev.detail !== instanceIdRef.current) setOpen(false); };
    window.addEventListener(FILTER_POPUP_OPEN_EVENT, onOtherOpen);
    return () => window.removeEventListener(FILTER_POPUP_OPEN_EVENT, onOtherOpen);
  }, []);

  const toggleOpen = () => {
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      const menuW = 270, menuH = 400;
      let x = rect.left;
      let y = rect.bottom + 6;
      if (x + menuW > window.innerWidth) x = window.innerWidth - menuW - 12;
      if (y + menuH > window.innerHeight) y = rect.top - menuH - 6;
      // UPDATE (permintaan user - "tidak boleh lewat batas layar
      // browser"): clamp akhir, sama persis alasannya dgn ExcelFilter.jsx.
      x = Math.max(8, Math.min(x, window.innerWidth - menuW - 8));
      y = Math.max(8, Math.min(y, window.innerHeight - menuH - 8));
      setPos({ x, y });
      setTempStatus(selectedStatus);
      setTempAge(selectedAge);
      window.dispatchEvent(new CustomEvent(FILTER_POPUP_OPEN_EVENT, { detail: instanceIdRef.current }));
    }
    setOpen((v) => !v);
  };
  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (ev) => {
      if (btnRef.current?.contains(ev.target)) return;
      if (menuRef.current?.contains(ev.target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const activeCount = selectedStatus.length + selectedAge.length;
  const toggleStatus = (v) => setTempStatus((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]));
  const toggleAge = (statusVal, days) => {
    const tok = `${statusVal}|${days}`;
    setTempAge((prev) => (prev.includes(tok) ? prev.filter((x) => x !== tok) : [...prev, tok]));
  };
  const ageSelectedCount = (statusVal) => selectedAge.filter((tok) => tok.startsWith(`${statusVal}|`)).length;

  return (
    <>
      <button ref={btnRef} onClick={(ev) => { ev.stopPropagation(); toggleOpen(); }} title="Filter Status + umur status"
        style={{
          display: "flex", alignItems: "center", justifyContent: "center", position: "relative",
          width: 24, height: 24, borderRadius: 5,
          border: `1px solid ${activeCount > 0 ? t.blue : d ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.1)"}`,
          background: activeCount > 0 ? t.blueBg : "transparent",
          color: activeCount > 0 ? t.blue : t.lo, cursor: "pointer", transition: "all 0.1s",
        }}>
        <SlidersHorizontal size={12} strokeWidth={2.5} />
        {activeCount > 0 && (
          <div style={{ position: "absolute", top: -4, right: -4, minWidth: 12, height: 12, padding: "0 2px", background: t.blue, color: "#fff", borderRadius: 10, fontSize: 8, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center" }}>
            {activeCount}
          </div>
        )}
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div ref={menuRef} style={{
          position: "fixed", left: pos.x, top: pos.y, width: 270, maxHeight: 400, zIndex: 2147483647,
          background: d ? "rgba(35,35,35,0.92)" : "rgba(255,255,255,0.96)",
          backdropFilter: "blur(30px) saturate(190%)", WebkitBackdropFilter: "blur(30px) saturate(190%)",
          border: `1px solid ${d ? "rgba(255,255,255,0.18)" : "rgba(0,0,0,0.16)"}`,
          borderRadius: 10, boxShadow: "0 25px 50px -12px rgba(0,0,0,0.4)",
          display: "flex", flexDirection: "column", overflow: "hidden", fontFamily: FONT,
        }}>
          <div style={{ padding: "10px 12px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, background: d ? "rgba(255,255,255,0.045)" : "rgba(0,0,0,0.035)", borderBottom: `1px solid ${d ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.07)"}` }}>
            <span style={{ fontSize: 12, fontWeight: 800, color: t.hi }}>Filter Status</span>
            <button onClick={() => setOpen(false)} style={{ width: 18, height: 18, borderRadius: 5, border: "none", background: "transparent", color: t.lo, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}><X size={12} /></button>
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: 6 }}>
            {statusOptions.map((opt) => {
              const isChecked = tempStatus.includes(opt.value);
              const ages = ageOptionsByStatus[opt.value] || [];
              const canExpand = !!opt.value && ages.length > 0;
              const isExpanded = !!expanded[opt.value];
              const ageCount = ageSelectedCount(opt.value);
              return (
                <div key={opt.value || "__empty"} style={{ marginBottom: 2 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 4, padding: "5px 6px", borderRadius: 6 }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, cursor: "pointer", minWidth: 0 }}>
                      <input type="checkbox" checked={isChecked} onChange={() => toggleStatus(opt.value)} style={{ display: "none" }} />
                      <div style={{ width: 15, height: 15, borderRadius: 4, flexShrink: 0, border: `1.5px solid ${isChecked ? t.blue : d ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.32)"}`, background: isChecked ? t.blue : "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        {isChecked && <Check size={10} color="#fff" strokeWidth={4} />}
                      </div>
                      <span style={{ fontSize: 12.5, color: t.hi, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{opt.label}</span>
                      {ageCount > 0 && (
                        <span style={{ fontSize: 9, fontWeight: 800, color: t.blue, background: t.blueBg, borderRadius: 999, padding: "1px 6px", flexShrink: 0 }}>{ageCount}</span>
                      )}
                    </label>
                    {canExpand && (
                      <button onClick={() => setExpanded((prev) => ({ ...prev, [opt.value]: !prev[opt.value] }))}
                        title="Filter berdasarkan umur status"
                        style={{ width: 20, height: 20, borderRadius: 5, border: "none", background: "transparent", color: t.lo, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, transform: isExpanded ? "rotate(90deg)" : "none", transition: "transform 0.12s" }}>
                        <ChevronRight size={13} />
                      </button>
                    )}
                  </div>
                  {canExpand && isExpanded && (
                    <div style={{ margin: "2px 0 4px 29px", padding: "4px 0 4px 8px", borderLeft: `1.5px solid ${d ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.08)"}`, display: "flex", flexDirection: "column", gap: 1 }}>
                      {ages.map(({ days, count }) => {
                        const tok = `${opt.value}|${days}`;
                        const sel = tempAge.includes(tok);
                        return (
                          <label key={days} style={{ display: "flex", alignItems: "center", gap: 7, padding: "4px 6px", borderRadius: 5, cursor: "pointer" }}>
                            <input type="checkbox" checked={sel} onChange={() => toggleAge(opt.value, days)} style={{ display: "none" }} />
                            <div style={{ width: 13, height: 13, borderRadius: 4, flexShrink: 0, border: `1.5px solid ${sel ? t.blue : d ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.32)"}`, background: sel ? t.blue : "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}>
                              {sel && <Check size={9} color="#fff" strokeWidth={4} />}
                            </div>
                            <span style={{ fontSize: 11.5, color: t.hi, fontWeight: 500, flex: 1 }}>{humanizeAge(days)}</span>
                            <span style={{ fontSize: 10, color: t.lo, fontWeight: 700 }}>{count}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", gap: 8, padding: "10px 12px", borderTop: `1px solid ${d ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.07)"}` }}>
            <button onClick={() => { setTempStatus([]); setTempAge([]); onApply([], []); setOpen(false); }}
              style={{ flex: 1, padding: "8px", borderRadius: 7, border: `1px solid ${d ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.12)"}`, background: d ? "rgba(255,255,255,0.07)" : "#EFEFF1", color: t.hi, fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}>Reset</button>
            <button onClick={() => { onApply(tempStatus, tempAge); setOpen(false); }}
              style={{ flex: 1.8, padding: "8px", borderRadius: 7, border: "none", background: t.blue, color: "#fff", fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}>Apply</button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

// UPDATE (permintaan user - "untuk menu besarnya akan muncul di header
// atas saja dan bisa dropdown dengan arrow penanda dan ui yang sangat
// bagus, disamping kiri dari button show sidebar"): CATEGORY_OPTIONS
// dipindah ke module scope & diexport supaya bisa dipakai bareng oleh
// dropdown kategori di header (app/dashboard/page.jsx) - sebelumnya ini
// cuma konstanta lokal di dalam komponen DSE_ProdAR.
// UPDATE (permintaan user - "DSE Prod. & AR, DSO/DSP AR, HoA AR"): label
// lengkap di dropdown kategori (app/dashboard/page.jsx) diganti sesuai
// penamaan baru - shortLabel (chip ringkas yg kebuka di header, msh "DSE"
// dst) & field lain ga disentuh.
export const CATEGORY_OPTIONS = [
  // UPDATE (permintaan user - "iconnya buat sama semua saja"): dulu beda2
  // per modul (Wallet/Store/Landmark) - disamakan semua ke Wallet.
  { k: "dse", label: "DSE Prod. & AR", shortLabel: "DSE", icon: Wallet, desc: "Produksi harian & piutang per Kode DSE" },
  { k: "dso", label: "DSO/DSP AR", shortLabel: "DSO", icon: Wallet, desc: "Piutang level District (Distributor/DSO)" },
  { k: "hoa", label: "HoA AR", shortLabel: "HoA", icon: Wallet, desc: "Piutang level HoA" },
  // UPDATE (permintaan user - "buat seperti PNL control center... hanya
  // bisa dilihat oleh role spm sumatera"): tab baru "Control Center" -
  // monitoring pengisian penjualan harian + Informasi DSE per District
  // (MC), KHUSUS role spm_sumatera (difilter di getCategoryOptionsForRole
  // di bawah, BUKAN di array ini - array ini cuma daftar master semua
  // opsi yg ADA, filteringnya per-role).
  { k: "control-center", label: "Control Center", shortLabel: "CC", icon: Layers, desc: "Monitoring pengisian penjualan & Informasi DSE per District (khusus SPM Sumatera)" },
];

// FIX AKSES (audit user - "pastikan 100persen tidak ada bug" utk District
// Admin & Admin Area): District Admin (admin_partner_mdi) cuma berwenang atas DSE
// Prod & AR + DSO/DSP AR ("district admin adalah orang yang mengisi AR DSE
// dan juga AR DSO/DSP"), Admin Area (admin_area) cuma berwenang atas HoA AR
// ("admin area adalah orang yang bertugas untuk mengisi AR HoA"). RLS tabel
// sudah membatasi datanya masing2, tapi tab kategori di UI ini sebelumnya
// ditampilkan SAMA ke semua role yg bisa masuk ke DSE_ProdAR (nunjukin tab
// yg bakal kosong/ga bisa diapa2in, menyesatkan) - sekarang difilter sesuai
// role. Email yang terdaftar ganda (District + Area) tetap dapat SEMUA tab
// relevannya krn helper ini dipanggil per-role, bukan exclusive.
// UPDATE (permintaan user - "untuk admin area selain ar hoa dapat mengisi
// dan juga monitoring dan melakukan pengisian AR dso/dsp nya district under
// area tersebut, dan juga prod dse dan ar dse under area tersebut juga bisa
// dilihat namun dia tidak bisa mengeditnya"): Admin Area sekarang JUGA dapat
// tab "dso" (full akses isi+monitor, SAMA PERSIS District Admin - tapi
// datanya dibatasi RLS ke District di bawah Area-nya sendiri, lihat
// mf_dse_admin_area_has_access_mc di migration) dan tab "dse" (TAPI
// view-only - lihat prop readOnly yg dipaksa true utk role ini di
// pemanggilan <DseInputRow>/<DseHistoryModal> di bawah, BUKAN dari sini -
// helper ini cuma soal tab mana yg KELIHATAN, bukan izin edit di dalamnya).
export function getCategoryOptionsForRole(role) {
  // UPDATE (permintaan user - "ini hanya bisa dilihat oleh role spm
  // sumatera"): tab "Control Center" cuma utk spm_sumatera - role lain
  // (admin_area/admin_partner_mdi) difilter keluar di sini.
  if (role === "admin_area") return CATEGORY_OPTIONS.filter((o) => o.k !== "control-center"); // hoa (full) + dso (full) + dse (view-only)
  // MIGRASI ROLE: "admin_mc" (nilai baru) diperlakukan SAMA PERSIS dgn
  // "admin_partner_mdi" (nilai lama, transisi) di sini - KALAU LUPA ditambahkan,
  // admin_mc akan jatuh ke cabang default di bawah (dse+dso+HOA), padahal
  // harusnya TIDAK dapat tab "hoa" (sama seperti admin_partner_mdi).
  if (role === "admin_partner_mdi" || role === "finance_mpx" || role === "admin_mc") return CATEGORY_OPTIONS.filter((o) => o.k !== "hoa" && o.k !== "control-center");
  // ROLE BARU (permintaan user - "Partner Level, Circle, Region Level...
  // view levelnya akan berbeda, sesuai dengan levelnya"): awalnya 3 role
  // baru ini cuma dapat tab "dse" (Prod & AR) - "dso"/"hoa" disembunyikan
  // krn ArDsoHoaPanel selalu <ArPiutangInput readOnly={false}/> & RLS
  // insert/update dso_piutang_items/hoa_piutang_items/dso_dsp_identity
  // dkk belum ada utk role2 ini (bakal expose tombol edit yg error).
  // UPDATE (permintaan user - "harusnya partner juga bisa akses DSO/DSP
  // AR dan juga untuk HoA AR nya, namun pastikan untuk semuanya dia
  // hanya bisa akses data untuk partnernya saja"): admin_partner SEKARANG
  // dapat tab "dso"+"hoa" juga (RLS insert/update sudah ditambahkan utk
  // admin_partner, scoped via mf_dse_admin_partner_has_access_mc/_branch
  // - lihat migration allow_admin_partner_edit_dso_hoa_ar). admin_circle/
  // admin_region TETAP cuma "dse" (belum diminta, belum ada RLS tulisnya).
  // UPDATE (permintaan user - "control centernya bisa diakses sesuai
  //   data yang bisa diakses oleh partner dan region, namun untuk
  //   upload database dse hanya bisa oleh spmsumatera"): admin_partner/
  //   admin_circle/admin_region SEKARANG dapat tab "control-center" juga
  //   (view-only monitoring - datanya di-scope RLS ke partner/wilayah
  //   masing2, lihat DSE_ControlCenter.jsx & migration
  //   dse_prod_ar_distinct_mc_allow_admin_level). Sub-tab "Database DSE"
  //   di dalamnya tetap dipaksa isSPM-only di render-nya sendiri.
  if (role === "admin_partner") return CATEGORY_OPTIONS; // dse+dso+hoa+control-center (view-only)
  if (role === "admin_circle" || role === "admin_region") return CATEGORY_OPTIONS.filter((o) => o.k === "dse" || o.k === "control-center");
  if (role === "spm_sumatera") return CATEGORY_OPTIONS; // SPM Sumatera: semua kategori termasuk Control Center
  return CATEGORY_OPTIONS.filter((o) => o.k !== "control-center"); // role lain yg lolos gate di page.jsx: semua KECUALI Control Center
}

// MULTI-ROLE (permintaan user - "ini role akan ada beberapa dan bisa
// menggunakan email yang sama, jadi nanti hak akses teratas digabung
// gabung agar dapat mengakses menu tertentu... jika misal dia terdaftar
// di dua role hanya edit dan bisa edit maka dia akan bisa edit"): 1 akun
// sekarang bisa punya LEBIH dari 1 role (profiles.role = role utama,
// profile_extra_roles = role tambahan, digabung jadi profile.roles oleh
// my_roles() RPC di page.jsx). hasRole/hasAnyRole baca profile.roles kalau
// ada, fallback ke profile.role tunggal (akun yg belum reload / RPC
// gagal) - supaya TIDAK ada akun yang mendadak kehilangan akses.
export function hasRole(profile, role) {
  if (Array.isArray(profile?.roles) && profile.roles.length) return profile.roles.includes(role);
  return profile?.role === role;
}
export function hasAnyRole(profile, roles) {
  if (Array.isArray(profile?.roles) && profile.roles.length) return profile.roles.some((r) => roles.includes(r));
  return roles.includes(profile?.role);
}

// Gabungan tab kategori utk akun multi-role: UNION semua tab yg dimiliki
// SETIAP role-nya (bukan cuma role utama) - getCategoryOptionsForRole per
// role di atas TIDAK diubah/disentuh (tetap dipakai sbg sumber kebenaran
// per-role), cuma di-union di sini.
export function getCategoryOptionsForRoles(roles) {
  const list = Array.isArray(roles) && roles.length ? roles : [undefined];
  const keys = new Set();
  list.forEach((r) => getCategoryOptionsForRole(r).forEach((o) => keys.add(o.k)));
  return CATEGORY_OPTIONS.filter((o) => keys.has(o.k));
}


// UPDATE (permintaan user - "selanjutnya sama dengan AR nya DSE gunakan
// konsep yang sama persis untuk DSO/DSP AR dan juga HoA AR, dimana jika
// sebelumnya di level DSE... sedangkan untuk DSO/DSP itu dia adalah team
// lead di District-nya... begitu juga dengan HoA, itu di level Area"):
// panel baru utk category "dso" (piutang per District/DSO-DSP, 1 orang per
// District) & "hoa" (piutang per Area/HoA, 1 orang per Area) - BUKAN
// roster per-DSE seperti category "dse", tapi 1 baris per District/Area.
// Reuse TOTAL logic piutang dari <ArPiutangInput> (modal create/bayar/
// edit/hapus/lunasi/export/close-confirm, SAMA PERSIS AR DSE) lewat props
// generik itemsTable/paymentsTable/codeField/idPrefix/entityNoun yg sudah
// ditambahkan di komponen itu - jadi logic CRUD piutangnya SATU SUMBER,
// ga ada duplikat/divergensi antara AR DSE, AR DSO/DSP, & AR HoA.
// ArPiutangInput dipanggil persis sama pola row desktop DSE (inline=false,
// default) - komponen itu SENDIRI yg merender <td> kolom AR (Total
// Piutang/Dibayar/Sisa/Status/Jatuh Tempo, lengkap hover tooltip & ring
// highlight) + tombol "Edit AR" + modal-nya, tinggal ditaruh di dalam <tr>
// ini sebagai sibling dari <td> identitas District/Area.
// UPDATE (permintaan user - "selanjutnya sama dengan AR nya DSE gunakan
// konsep yang sama persis untuk DSO/DSP AR dan juga HoA AR..."): panel
// baru utk category "dso" (piutang per District/DSO-DSP) & "hoa" (piutang
// per Area/HoA) - BUKAN roster per-DSE spt category "dse", tapi 1 baris
// per District/Area. Reuse TOTAL logic piutang dari <ArPiutangInput>
// (modal create/bayar/edit/hapus/lunasi/export/close-confirm, SAMA PERSIS
// AR DSE) lewat props generik itemsTable/paymentsTable/codeField/
// idPrefix/entityNoun - 1 sumber logic, ga ada duplikat/divergensi.
// UPDATE (permintaan user - "buat ranknya juga sama seperti DSE dan
// filter cukup dibuat langsung di kolomnya, dan juga buat hero card yang
// sama dengan yang ada di dse ar"): v2 - filter dropdown terpisah
// (Partner/Region/Area/District) DIGANTI filter per-kolom (ikon
// <ExcelFilter>, SAMA PERSIS pola yg dipakai tabel roster DSE), kolom
// Partner/Region/Area(/District) ditambah ke tabel sendiri supaya ada
// tempat utk ikon filternya. Rank (#) ditambah di kolom plg kiri, warna
// mahkota/medali #1-3 SAMA PERSIS pola leaderboard Ringkasan drill-down
// DSE (Crown/Medal), diurutkan dari Sisa Piutang terbesar. Hero card 3
// StatTile (Total Piutang/Dibayar/Sisa Piutang, komponen YG SAMA dipakai
// hero DSE AR) ditambah di atas tabel, dihitung dari bulk-fetch terpisah
// (arTotals, pola sama persis `arItemsAgg` di komponen induk) - independen
// dari fetch per-baris masing2 <ArPiutangInput> (yg tetap perlu fetch
// sendiri utk isi modal/td-nya), krn panel ini butuh TOTAL lintas baris
// utk sorting & hero yg ga bisa diambil dari instance lain.
// BARU (dipindah dari dalam komponen DSE_ProdAR ke module scope - permintaan
// user "buat agar untuk ar dse hoa dso dsp semuanya bisa di export juga":
// ArDsoHoaPanel, komponen TERPISAH dari DSE_ProdAR, perlu helper yg sama):
// auto-fit lebar kolom + format number "#,##0" (ribuan, TANPA simbol Rp) di
// kolom angka.
const buildXlsxSheet = (head, body, numericCols = []) => {
  const ws = XLSX.utils.aoa_to_sheet([head, ...body]);
  ws["!freeze"] = { xSplit: 0, ySplit: 1 };
  ws["!cols"] = head.map((h, c) => {
    let maxLen = String(h ?? "").length;
    body.forEach((row) => {
      const v = row[c];
      const len = v == null ? 0 : String(v).length;
      if (len > maxLen) maxLen = len;
    });
    return { wch: Math.max(10, Math.min(maxLen + 2, 42)) };
  });
  const numSet = new Set(numericCols);
  body.forEach((row, r) => {
    numSet.forEach((c) => {
      const addr = XLSX.utils.encode_cell({ r: r + 1, c });
      if (ws[addr] && typeof ws[addr].v === "number") ws[addr].z = "#,##0";
    });
  });
  return ws;
};

function ArDsoHoaPanel({ t, d, profile, entryDate, arMonth, dseMeta, kind }) {
  const isDso = kind === "dso";
  const itemsTable = isDso ? "dso_piutang_items" : "hoa_piutang_items";
  const paymentsTable = isDso ? "dso_piutang_payments" : "hoa_piutang_payments";
  const codeField = isDso ? "mc" : "branch";
  const idPrefix = isDso ? "DSO" : "HOA";
  const entityNoun = isDso ? "DSO/DSP" : "HoA";
  const levelLabel = isDso ? "District" : "Area";

  const uniqOpt = (vals) => Array.from(new Set(vals.filter(Boolean))).sort().map((v) => ({ value: v, label: v }));
  const colOptions = useMemo(() => ({
    partner: uniqOpt((dseMeta || []).map((r) => r.mdi)),
    region: uniqOpt((dseMeta || []).map((r) => r.region)),
    branch: uniqOpt((dseMeta || []).map((r) => r.branch)),
    mc: uniqOpt((dseMeta || []).map((r) => r.mc)),
  }), [dseMeta]);
  const [colFilters, setColFilters] = useState({ partner: [], region: [], branch: [], mc: [] });
  const setColFilter = (key, vals) => setColFilters((prev) => ({ ...prev, [key]: vals }));
  // UPDATE (permintaan user - "saya ingin style nya sama sehingga ketika
  // berpindah dia seamless"): toolbar Cari + Refresh ditambahkan supaya
  // panel DSO/DSP & HoA ini visually konsisten dengan toolbar AR DSE
  // (search box + tombol Refresh, pola/style SAMA PERSIS dgn
  // .dseprod-filterrow di komponen induk).
  const [search, setSearch] = useState("");

  const scoped = useMemo(() => (dseMeta || []).filter((r) =>
    (colFilters.partner.length === 0 || colFilters.partner.includes(r.mdi)) &&
    (colFilters.region.length === 0 || colFilters.region.includes(r.region)) &&
    (colFilters.branch.length === 0 || colFilters.branch.includes(r.branch)) &&
    (!isDso || colFilters.mc.length === 0 || colFilters.mc.includes(r.mc))
  ), [dseMeta, colFilters, isDso]);

  const groups = useMemo(() => {
    const map = {};
    scoped.forEach((r) => {
      const key = isDso ? r.mc : r.branch;
      if (!key) return;
      if (!map[key]) map[key] = { code: key, branch: r.branch, mc: r.mc, partner: r.mdi, region: r.region, hoaName: r.hoa_name || "" };
      if (!isDso && !map[key].hoaName && r.hoa_name) map[key].hoaName = r.hoa_name;
    });
    return Object.values(map);
  }, [scoped, isDso]);
  const groupCodesKey = useMemo(() => groups.map((g) => g.code).join(","), [groups]);

  // Identitas DSO/DSP (tabel dso_dsp_identity, manual input per District -
  // HoA TIDAK butuh ini krn hoa_name sudah ada per baris mf_dse_database).
  const [identityMap, setIdentityMap] = useState({});
  const [identityLoading, setIdentityLoading] = useState(false);
  const loadIdentity = useCallback(async () => {
    if (!isDso || groups.length === 0) { setIdentityMap({}); return; }
    setIdentityLoading(true);
    try {
      const { data } = await supabase.from("dso_dsp_identity").select("*").in("mc", groups.map((g) => g.code));
      const map = {};
      (data || []).forEach((r) => { map[r.mc] = r; });
      setIdentityMap(map);
    } finally {
      setIdentityLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDso, groupCodesKey]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadIdentity(); }, [loadIdentity]);

  // Bulk-fetch total Piutang/Dibayar per District/Area - TERPISAH dari
  // fetch masing2 <ArPiutangInput> per baris (itu cuma utk isi modal/td-
  // nya sendiri) - dipakai utk rank (urut Sisa Piutang terbesar) & hero
  // StatTile (jumlah lintas semua baris yg lagi tampil).
  const [arTotals, setArTotals] = useState({});
  const [arTotalsLoading, setArTotalsLoading] = useState(false);
  const loadArTotals = useCallback(async () => {
    if (groups.length === 0) { setArTotals({}); return; }
    setArTotalsLoading(true);
    try {
      const codes = groups.map((g) => g.code);
      const { data } = await supabase.from(itemsTable).select(`${codeField}, total, jatuh_tempo, ${paymentsTable}(nominal, deleted_at)`).in(codeField, codes).is("deleted_at", null);
      const map = {};
      (data || []).forEach((it) => {
        const key = it[codeField];
        if (!map[key]) map[key] = { totalPiutang: 0, totalDibayar: 0, nearestJatuhTempo: null };
        const paid = (it[paymentsTable] || []).filter((p) => !p.deleted_at).reduce((s, p) => s + fRaw(p.nominal), 0);
        map[key].totalPiutang += fRaw(it.total);
        map[key].totalDibayar += paid;
        const belum = fRaw(it.total) - paid;
        if (belum > 0 && it.jatuh_tempo && (!map[key].nearestJatuhTempo || it.jatuh_tempo < map[key].nearestJatuhTempo)) map[key].nearestJatuhTempo = it.jatuh_tempo;
      });
      setArTotals(map);
    } finally {
      setArTotalsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsTable, paymentsTable, codeField, groupCodesKey]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadArTotals(); }, [loadArTotals]);

  const sortedGroups = useMemo(() => {
    const base = groups.slice().sort((a, b) => {
      const sa = arTotals[a.code] || { totalPiutang: 0, totalDibayar: 0 };
      const sb = arTotals[b.code] || { totalPiutang: 0, totalDibayar: 0 };
      return (sb.totalPiutang - sb.totalDibayar) - (sa.totalPiutang - sa.totalDibayar) || a.code.localeCompare(b.code);
    });
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter((g) => {
      const nameVal = isDso ? (identityMap[g.code]?.dso_name || "") : g.hoaName;
      return [g.code, g.partner, g.region, g.branch, g.mc, nameVal].some((v) => (v || "").toLowerCase().includes(q));
    });
  }, [groups, arTotals, search, isDso, identityMap]);

  const heroTotals = useMemo(() => groups.reduce((acc, g) => {
    const at = arTotals[g.code] || { totalPiutang: 0, totalDibayar: 0 };
    acc.totalPiutang += at.totalPiutang; acc.totalDibayar += at.totalDibayar;
    return acc;
  }, { totalPiutang: 0, totalDibayar: 0 }), [groups, arTotals]);

  const [editingCode, setEditingCode] = useState(null);
  const [editingVal, setEditingVal] = useState("");
  const [savingName, setSavingName] = useState(false);
  // FIX (laporan user - "AR HoA, mengapa tidak bisa melakukan pengisian
  // nama"): dulu nama HoA (g.hoaName, sumbernya mf_dse_database.hoa_name)
  // CUMA ditampilkan sbg <span> polos, ga ada UI edit sama sekali (beda
  // dgn DSO/DSP yg punya tombol pensil + tabel dso_dsp_identity sendiri) -
  // komentar lama bilang "HoA ga butuh ini krn hoa_name udah ada per
  // baris mf_dse_database", padahal kenyataannya kolom itu emang ga
  // pernah diisi dari mana pun di aplikasi ini (dicek: cuma di-ORDER BY,
  // ga pernah di-UPDATE). hoaNameOverride dipakai nyimpen hasil edit
  // lokal (optimistic) biar langsung kelihatan tanpa reload - hoa_name
  // di-update utk SEMUA baris mf_dse_database yg Area/branch-nya sama
  // (1 Area = 1 nama HoA, dipakai bareng semua DSE di bawahnya).
  const [hoaNameOverride, setHoaNameOverride] = useState({});
  const startEditName = (code) => {
    setEditingCode(code);
    setEditingVal(isDso ? (identityMap[code]?.dso_name || "") : (hoaNameOverride[code] ?? (groups.find((g) => g.code === code)?.hoaName || "")));
  };
  const cancelEditName = () => { setEditingCode(null); setEditingVal(""); };
  const saveEditName = async (code) => {
    setSavingName(true);
    try {
      if (isDso) {
        const patch = { mc: code, dso_name: editingVal.trim() || null, updated_by: profile?.id || null, updated_by_name: profile?.full_name || null, updated_at: new Date().toISOString() };
        const { data, error } = await supabase.from("dso_dsp_identity").upsert(patch, { onConflict: "mc" }).select("*").single();
        if (error) throw error;
        setIdentityMap((prev) => ({ ...prev, [code]: data }));
      } else {
        const val = editingVal.trim() || null;
        const { error } = await supabase.from("mf_dse_database").update({ hoa_name: val }).eq("branch", code);
        if (error) throw error;
        setHoaNameOverride((prev) => ({ ...prev, [code]: val }));
      }
      setEditingCode(null);
    } catch {
      // diam2 gagal (sama pola dgn nama DSO/DSP) - nama HoA bukan data
      // kritikal piutang, ga perlu blokir UI; `showToast` parent komponen
      // ga ada di scope ArDsoHoaPanel ini.
    } finally {
      setSavingName(false);
    }
  };

  // BARU (permintaan user - "buat agar untuk ar dse hoa dso dsp semuanya
  // bisa di export juga"): export 1 sheet, 1 baris per District(DSO/DSP)
  // atau per Area(HoA) - pakai data yg SUDAH ada di panel ini
  // (sortedGroups + arTotals), ga perlu fetch ulang.
  const [exportingDsoHoa, setExportingDsoHoa] = useState(false);
  const handleExportDsoHoa = () => {
    setExportingDsoHoa(true);
    try {
      const periodeLabel = (arMonth || "").replace(/-/g, "_") || "semua";
      const head = isDso
        ? ["#", "District (MC)", "Nama DSO/DSP", "Partner", "Region", "Area", "Total Piutang (Rp)", "Total Dibayar (Rp)", "Sisa Piutang (Rp)", "Jatuh Tempo Terdekat"]
        : ["#", "Area", "Nama HoA", "Partner", "Region", "Total Piutang (Rp)", "Total Dibayar (Rp)", "Sisa Piutang (Rp)", "Jatuh Tempo Terdekat"];
      const body = sortedGroups.map((g, i) => {
        const at = arTotals[g.code] || { totalPiutang: 0, totalDibayar: 0, nearestJatuhTempo: null };
        const sisa = at.totalPiutang - at.totalDibayar;
        const jt = at.nearestJatuhTempo ? fmtDayMonth(at.nearestJatuhTempo) : "-";
        return isDso
          ? [i + 1, g.code, identityMap[g.code]?.dso_name || "", g.partner || "", g.region || "", g.branch || "", at.totalPiutang, at.totalDibayar, sisa, jt]
          : [i + 1, g.code, g.hoaName || "", g.partner || "", g.region || "", at.totalPiutang, at.totalDibayar, sisa, jt];
      });
      const numericCols = isDso ? [6, 7, 8] : [5, 6, 7];
      const ws = buildXlsxSheet(head, body, numericCols);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, isDso ? "DSO-DSP" : "HoA");
      XLSX.writeFile(wb, `AR_${isDso ? "DSO_DSP" : "HoA"}_${periodeLabel}.xlsx`);
    } finally {
      setExportingDsoHoa(false);
    }
  };

  const th = { padding: "11px 12px", background: t.sub, fontSize: 10.5, fontWeight: 700, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3, textAlign: "left", borderBottom: `1px solid ${t.line}`, whiteSpace: "nowrap" };
  const rankColors = ["#D4A017", "#9CA3AF", "#B5651D"];
  const anyFilterActive = colFilters.partner.length || colFilters.region.length || colFilters.branch.length || (isDso && colFilters.mc.length) || search.trim().length > 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* UPDATE (permintaan user - "saya ingin style nya sama sehingga
          ketika berpindah dia seamless"): toolbar Cari + Refresh, style
          SAMA PERSIS dgn .dseprod-filterrow di AR DSE (kartu border+shadow,
          search box ber-ikon di kiri, tombol Refresh dgn ikon spin saat
          loading) - supaya transisi DSE Prod & AR -> DSO/DSP AR -> HoA AR
          kerasa satu sistem yg sama, bukan 2 gaya yg beda. */}
      <div style={{ borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, padding: "10px 16px", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ position: "relative", flex: 1, minWidth: 180 }}>
          <Search size={14} style={{ position: "absolute", left: 12, top: 12, color: t.lo }} />
          <input value={search} onChange={(ev) => setSearch(ev.target.value)} placeholder={`Cari ${levelLabel} / Nama…`}
            style={{ height: 38, width: "100%", boxSizing: "border-box", borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 13, padding: "0 12px 0 34px", fontFamily: FONT, outline: "none" }} />
        </div>
        <button onClick={() => { loadIdentity(); loadArTotals(); }} title="Refresh"
          style={{ height: 38, padding: "0 14px", borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, cursor: "pointer", display: "flex", alignItems: "center", gap: 7, fontSize: 13, fontWeight: 700, fontFamily: FONT, whiteSpace: "nowrap" }}>
          <RefreshCw size={14} className={(identityLoading || arTotalsLoading) ? "spin" : ""} /> Refresh
        </button>
        <button onClick={handleExportDsoHoa} disabled={exportingDsoHoa || sortedGroups.length === 0} title="Export ke Excel"
          style={{ height: 38, padding: "0 14px", borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, cursor: (exportingDsoHoa || sortedGroups.length === 0) ? "default" : "pointer", display: "flex", alignItems: "center", gap: 7, fontSize: 13, fontWeight: 700, fontFamily: FONT, whiteSpace: "nowrap", opacity: (exportingDsoHoa || sortedGroups.length === 0) ? 0.6 : 1 }}>
          {exportingDsoHoa ? <Loader2 size={14} className="spin" /> : <FileDown size={14} />} Export XLSX
        </button>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <StatTile t={t} icon={<CircleDollarSign size={14} color={t.hi} />} label="Total Piutang" value={(arTotalsLoading && groups.length > 0) ? "…" : `Rp ${fmtID(heroTotals.totalPiutang)}`} />
        <StatTile t={t} icon={<CircleDollarSign size={14} color={t.teal} />} label="Total Dibayar" value={(arTotalsLoading && groups.length > 0) ? "…" : `Rp ${fmtID(heroTotals.totalDibayar)}`} />
        <StatTile t={t} icon={<AlertTriangle size={14} color={t.red} />} label="Sisa Piutang" value={(arTotalsLoading && groups.length > 0) ? "…" : `Rp ${fmtID(heroTotals.totalPiutang - heroTotals.totalDibayar)}`} sub={`${groups.length} ${levelLabel}`} />
      </div>

      <div style={{ borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, overflow: "hidden" }}>
        <div style={{ overflowX: "auto" }}>
          {/* UPDATE (permintaan user - "mengapa ukuran text nya sangat
              besar gunakan ukuran yang normal saja, lakukan hal yang sama
              persis seperti di level dse"): tabel roster DSE (lihat
              <table> di tab AR/Riwayat, fontSize:12.5) nentuin base
              font-size di <table>-nya sendiri yg DIWARISI turun ke semua
              <td> ArPiutangInput (Total Piutang/Dibayar/Sisa/dst - sel2
              itu sendiri TIDAK punya fontSize eksplisit, sengaja
              ngandelin inherit). <table> di panel ini ga punya fontSize
              sama sekali -> fallback ke default browser (jauh lebih
              besar drpd 12.5px DSE) - makanya angka "Rp 0" dst keliatan
              raksasa. Fix: samain fontSize:12.5 di <table>-nya, SAMA
              PERSIS kayak DSE. */}
          <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: FONT, fontSize: 12.5 }}>
            <thead>
              <tr>
                <th style={{ ...th, textAlign: "center", width: 40 }}>#</th>
                <th style={th}>
                  <div style={{ display: "flex", alignItems: "center", gap: 4 }}>Partner
                    <ExcelFilter t={t} d={d} label="Partner" options={colOptions.partner} selected={colFilters.partner} onApply={(v) => setColFilter("partner", v)} onClear={() => setColFilter("partner", [])} />
                  </div>
                </th>
                <th style={th}>
                  <div style={{ display: "flex", alignItems: "center", gap: 4 }}>Region
                    <ExcelFilter t={t} d={d} label="Region" options={colOptions.region} selected={colFilters.region} onApply={(v) => setColFilter("region", v)} onClear={() => setColFilter("region", [])} />
                  </div>
                </th>
                <th style={th}>
                  <div style={{ display: "flex", alignItems: "center", gap: 4 }}>Area
                    <ExcelFilter t={t} d={d} label="Area" options={colOptions.branch} selected={colFilters.branch} onApply={(v) => setColFilter("branch", v)} onClear={() => setColFilter("branch", [])} />
                  </div>
                </th>
                {isDso && (
                  <th style={th}>
                    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>District
                      <ExcelFilter t={t} d={d} label="District" options={colOptions.mc} selected={colFilters.mc} onApply={(v) => setColFilter("mc", v)} onClear={() => setColFilter("mc", [])} />
                    </div>
                  </th>
                )}
                <th style={th}>{isDso ? "Nama DSO/DSP" : "Nama HoA"}</th>
                <th style={{ ...th, textAlign: "right" }}>Total Piutang</th>
                <th style={{ ...th, textAlign: "right" }}>Total Dibayar</th>
                <th style={{ ...th, textAlign: "right" }}>Sisa Piutang</th>
                <th style={th}>Status</th>
                <th style={th}>Jatuh Tempo</th>
                {/* UPDATE (permintaan user - "yang di freeze itu termasuk
                    header kolomnya perbaiki"): td "Aksi" (tombol "Edit AR",
                    lihat ArPiutangInput non-inline) sudah sticky right:0 -
                    tapi header-nya sendiri ketinggalan, jadi pas scroll
                    horizontal tombol Edit AR ttp nempel kanan tapi label
                    kolomnya ikut kescroll & ga sejajar lagi. th ini
                    sekarang sticky juga (right:0, zIndex di atas td-nya,
                    boxShadow SAMA PERSIS pola td) biar header & isi kolom
                    sama2 freeze, konsisten. */}
                <th style={{ ...th, position: "sticky", right: 0, zIndex: 3, background: t.sub, boxShadow: "-6px 0 8px -6px rgba(0,0,0,0.18)" }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {sortedGroups.length === 0 ? (
                <tr><td colSpan={isDso ? 12 : 11} style={{ padding: 28, textAlign: "center", color: t.mid, fontSize: 12.5 }}>
                  {anyFilterActive ? `Tidak ada ${levelLabel} yang cocok dgn filter di atas.` : `Belum ada ${levelLabel} terdaftar.`}
                </td></tr>
              ) : sortedGroups.map((g, i) => (
                <tr key={g.code} style={{ borderBottom: `1px solid ${t.line}` }}>
                  <td style={{ padding: "10px 12px", textAlign: "center" }}>
                    {i < 3 ? (
                      i === 0 ? <Crown size={16} color={rankColors[0]} fill={rankColors[0]} fillOpacity={0.15} style={{ display: "block", margin: "0 auto" }} /> : <Medal size={16} color={rankColors[i]} style={{ display: "block", margin: "0 auto" }} />
                    ) : (
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: t.mid }}>{i + 1}</span>
                    )}
                  </td>
                  <td style={{ padding: "10px 12px", color: t.mid, fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap" }}>{g.partner || "—"}</td>
                  <td style={{ padding: "10px 12px", color: t.mid, fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap" }}>{g.region || "—"}</td>
                  <td style={{ padding: "10px 12px", color: t.mid, fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap" }}>{g.branch || "—"}</td>
                  {isDso && <td style={{ padding: "10px 12px", fontSize: 12.5, fontWeight: 700, color: t.hi, whiteSpace: "nowrap" }}>{g.mc}</td>}
                  <td style={{ padding: "10px 12px", minWidth: 180 }}>
                    {isDso ? (
                      editingCode === g.code ? (
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <input autoFocus value={editingVal} onChange={(ev) => setEditingVal(ev.target.value)} onKeyDown={(ev) => { if (ev.key === "Enter") saveEditName(g.code); if (ev.key === "Escape") cancelEditName(); }}
                            placeholder="Nama DSO/DSP" style={{ height: 30, borderRadius: 7, border: `1px solid ${t.teal}`, background: t.inputBg, color: t.hi, fontSize: 12, padding: "0 8px", width: 150, fontFamily: FONT }} />
                          <button type="button" onClick={() => saveEditName(g.code)} disabled={savingName} title="Simpan" style={{ width: 26, height: 26, borderRadius: 6, border: "none", background: t.teal, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: savingName ? "default" : "pointer", flexShrink: 0 }}>
                            {savingName ? <Loader2 size={12} className="spin" /> : <Save size={12} />}
                          </button>
                          <button type="button" onClick={cancelEditName} title="Batal" style={{ width: 26, height: 26, borderRadius: 6, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
                            <X size={12} />
                          </button>
                        </div>
                      ) : (
                        <button type="button" onClick={() => startEditName(g.code)} style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: FONT, color: identityMap[g.code]?.dso_name ? t.hi : t.lo, fontStyle: identityMap[g.code]?.dso_name ? "normal" : "italic", fontSize: 12.5, fontWeight: 600 }}>
                          {identityLoading ? <NumSkeleton t={t} width={90} height={12} /> : (identityMap[g.code]?.dso_name || "Belum diisi")}
                          <Pencil size={11} color={t.lo} />
                        </button>
                      )
                    ) : editingCode === g.code ? (
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <input autoFocus value={editingVal} onChange={(ev) => setEditingVal(ev.target.value)} onKeyDown={(ev) => { if (ev.key === "Enter") saveEditName(g.code); if (ev.key === "Escape") cancelEditName(); }}
                          placeholder="Nama HoA" style={{ height: 30, borderRadius: 7, border: `1px solid ${t.teal}`, background: t.inputBg, color: t.hi, fontSize: 12, padding: "0 8px", width: 150, fontFamily: FONT }} />
                        <button type="button" onClick={() => saveEditName(g.code)} disabled={savingName} title="Simpan" style={{ width: 26, height: 26, borderRadius: 6, border: "none", background: t.teal, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: savingName ? "default" : "pointer", flexShrink: 0 }}>
                          {savingName ? <Loader2 size={12} className="spin" /> : <Save size={12} />}
                        </button>
                        <button type="button" onClick={cancelEditName} title="Batal" style={{ width: 26, height: 26, borderRadius: 6, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
                          <X size={12} />
                        </button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => startEditName(g.code)} style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: FONT, color: (hoaNameOverride[g.code] ?? g.hoaName) ? t.hi : t.lo, fontStyle: (hoaNameOverride[g.code] ?? g.hoaName) ? "normal" : "italic", fontSize: 12.5, fontWeight: 600 }}>
                        {(hoaNameOverride[g.code] ?? g.hoaName) || "Belum diisi"}
                        <Pencil size={11} color={t.lo} />
                      </button>
                    )}
                  </td>
                  <ArPiutangInput t={t} readOnly={false} dseCode={g.code} dseCode3id={null} dseName={isDso ? (identityMap[g.code]?.dso_name || "") : (hoaNameOverride[g.code] ?? g.hoaName)} mc={isDso ? g.code : (g.mc || "")} branch={isDso ? (g.branch || "") : g.code}
                    entryDate={entryDate} arMonth={arMonth} profile={profile} outstanding={0}
                    onApplyLedger={() => {}} onConfirmSave={() => {}} saving={false}
                    itemsTable={itemsTable} paymentsTable={paymentsTable} codeField={codeField} idPrefix={idPrefix} entityNoun={entityNoun} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}



export default function DSE_ProdAR({ theme, profile, onBack, category = "dse", setCategory = () => {} }) {
  const d = theme === "dark";
  const t = {
    bg: d ? "#0F0F11" : "#F2F2F7", card: d ? "#1A1A1D" : "#FFFFFF", sub: d ? "#202024" : "#F5F5F7",
    line: d ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.09)", hi: d ? "#F2F2F3" : "#1A1A1D",
    mid: d ? "#8A8A96" : "#5A5A68", lo: d ? "#5A5A68" : "#8A8A96",
    inputBg: d ? "#1E1E22" : "#F8F8FA", inputBd: d ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.12)",
    teal: d ? "#32BCAD" : "#1A9E90", tealBg: d ? "rgba(50,188,173,0.10)" : "rgba(26,158,144,0.07)", tealBd: d ? "rgba(50,188,173,0.28)" : "rgba(26,158,144,0.20)",
    red: d ? "#F87171" : "#DC2626", redBg: d ? "rgba(248,113,113,0.10)" : "rgba(220,38,38,0.07)",
    amber: d ? "#FBBF24" : "#B45309", amberBg: d ? "rgba(251,191,36,0.10)" : "rgba(180,83,9,0.08)",
    blue: d ? "#60A5FA" : "#2563EB", blueBg: d ? "rgba(96,165,250,0.10)" : "rgba(37,99,235,0.07)",
    pink: d ? "#F472B6" : "#C6168D", pinkBg: d ? "rgba(244,114,182,0.10)" : "rgba(198,22,141,0.07)", // FWA - samakan dgn warna+icon Router di MartaHub mobile
    shadowSm: d ? "0 1px 4px rgba(0,0,0,0.4)" : "0 1px 3px rgba(0,0,0,0.07)",
  };
  // UPDATE (permintaan user - "saat di scroll header ini tidak ikut ke
  // scroll, jadi ini sebagai batas, melewati batas ini akan hilang"):
  // warna background toolbar sticky (category pills + header + tabs) -
  // disamakan persis dgn warna page background di app/dashboard/page.jsx
  // (t.appBg di sana) supaya konten yg discroll ke atas betul2 "hilang"
  // rapi di baliknya, bukan numpuk transparan/beda warna.
  const stickyBg = d ? "#0D0D0E" : "#F5F5F6";

  const isSPM = hasRole(profile, "spm_sumatera");
  // MIGRASI ROLE (permintaan user - "pindahkan user admin mc, rolenya
  // tidak lagi menggunakan admin_partner_mdi, namun admin_mc"): selama masa
  // transisi, "admin_partner_mdi" (nilai lama) & "admin_mc" (nilai baru) DUA
  // DUANYA dianggap Admin MC - supaya akun yg belum/sudah dimigrasi di
  // DB sama2 tetap jalan tanpa ada jendela waktu kehilangan akses.
  const isMPX = hasAnyRole(profile, ["admin_partner_mdi", "finance_mpx", "admin_mc"]);
  const isAdminArea = hasRole(profile, "admin_area");
  // ROLE BARU (permintaan user - Partner Level/Circle/Region Level):
  // read-only murni (cuma SELECT di RLS 9 tabel inti, lihat migration) -
  // dipakai di bawah utk forceLock tab "dse" ke view-only, SAMA seperti
  // Admin Area tapi TANPA exception "kalau ada role lain yg bisa edit"
  // (role2 ini belum pernah dikombinasikan dgn role edit manapun).
  const isAdminLevel = hasAnyRole(profile, ["admin_partner", "admin_circle", "admin_region"]);
  // FIX (permintaan user - "ubah agar admin area bisa ubah juga, berlaku
  // utk semua email yg mengalami hal yg sama & kedepannya"): BANYAK akun
  // admin_area (mis. partner PT ULTIMA MULTIMEDIA JAYA - Padang,
  // Pekanbaru, dkk, dilaporkan user via WhatsApp - "kenapa tidak bisa
  // isi report penjualan") TERNYATA staff operasional yg tugasnya
  // SEHARI-HARI isi laporan DSE (Penjualan SP/FWA/Voucher/Saldo +
  // Informasi DSE + AR/Piutang) - desain lama di bawah ini (dicoret)
  // memaksa SEMUA admin_area view-only, asumsi awalnya role ini cuma
  // dipakai utk pengawas/supervisor. Sekarang admin_area dibebaskan
  // PENUH dari forceLock ini (sama spt admin_mc/MPX), berlaku global &
  // permanen utk SEMUA email admin_area (bukan cuma partner tertentu).
  // RLS INSERT/UPDATE di mf_dse_prod_ar/ar_piutang_items/
  // ar_piutang_payments/mf_dse_info_periods JUGA sudah ditambah policy
  // khusus admin_area (migration allow_admin_area_write_dse_sales_and_
  // ar) - dso_piutang_*/hoa_piutang_* & mf_dse_database SUDAH PUNYA
  // policy write admin_area dari sebelumnya, cuma 4 tabel di atas yg
  // ketinggalan. isAdminLevel (admin_partner/circle/region - role BARU
  // lain, beda tujuan) TETAP view-only murni spt sebelumnya, TIDAK
  // diubah oleh fix ini.
  const dseEditLocked = isAdminLevel;

  // UPDATE (permintaan user - satu email Admin District sekarang bisa dipasang ke
  // lebih dari 1 District lewat mf_dse_admin_mc_mapping): dulu lockedMc cuma 1
  // string dari profile.partner_name (satu District). Sekarang kita ambil daftar
  // LENGKAP District milik Admin District yang login lewat RPC mf_dse_admin_mc_my_mcs()
  // (akses datanya sendiri sudah dijamin RLS di level tabel, ini cuma utk
  // keperluan tampilan & target District saat import Excel).
  const [myMcs, setMyMcs] = useState([]); // [{ mc, region, branch, full_name }]
  useEffect(() => {
    if (!isMPX) return;
    (async () => {
      const { data, error } = await supabase.rpc("mf_dse_admin_mc_my_mcs");
      if (!error && Array.isArray(data)) setMyMcs(data);
    })();
  }, [isMPX]);
  const myMcNames = useMemo(() => myMcs.map((r) => r.mc).filter(Boolean), [myMcs]);
  const lockedMc = isMPX ? (myMcNames[0] || profile?.partner_name || "") : "";
  const [mpxMcFilter, setMpxMcFilter] = useState(""); // Admin District dgn >1 District: pilih target import

  // FIX AKSES (audit user - email Admin Area bisa dipasang ke >1 Branch
  // lewat mf_dse_admin_area_mapping, sama persis pola District Admin di
  // atas): daftar LENGKAP Branch/Area milik Admin Area yg login, lewat RPC
  // mf_dse_admin_area_my_branches() (akses datanya sendiri sudah dijamin
  // RLS mf_dse_admin_area_has_access di level tabel, ini cuma utk scoping
  // dseMeta/tampilan di bawah).
  const [myBranches, setMyBranches] = useState([]); // [{ branch, region, circle, full_name }]
  useEffect(() => {
    if (!isAdminArea) return;
    (async () => {
      const { data, error } = await supabase.rpc("mf_dse_admin_area_my_branches");
      if (!error && Array.isArray(data)) setMyBranches(data);
    })();
  }, [isAdminArea]);
  const myBranchNames = useMemo(() => myBranches.map((r) => r.branch).filter(Boolean), [myBranches]);

  const [width, setWidth] = useState(() => (typeof window !== "undefined" ? window.innerWidth : 1200));
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const isCardView = width < TABLE_BP;
  // UPDATE (permintaan user - "pada tampilan yang lebih lebar untuk
  // select bulan/tanggal ini taruh disebelah opsi full month/daily,
  // namun untuk mobile sudah tepat urutannya demikian"): posisi nav
  // periode (sejajar title vs di bawah Tabs) sebelumnya ikut isCardView
  // (breakpoint 860px) - di layar medium/tablet (640-860px) itu KETARIK
  // ikut layout mobile walau sebenernya masih cukup lebar utk sejajar
  // title spt desktop. Dipisah pakai breakpoint sendiri (640px, SAMA
  // persis dgn breakpoint CSS @media yg bikin .dseprod-header wrap jadi
  // 2 baris) supaya nav periode cuma pindah ke bawah Tabs pas layar BENAR2
  // sempit (HP), bukan di semua layar <860px.
  const isNarrowHeader = width < 640;
  // UPDATE (permintaan user - "pindahin dropdown kategori dari app bar atas
  // ke dalam title card ini, ganti teks statis 'Prod. & AR' jadi dropdown
  // yg sama"): dropdown pemilih category (DSE Prod & AR / DSO/DSP AR / HoA
  // AR) dipindah dari app/dashboard/page.jsx ke sini, nempel langsung di
  // title card (.dseprod-title) - baik versi mobile maupun desktop - pakai
  // `category`/`setCategory` props yg sudah dikirim turun dari page.jsx.
  // Pola portal/posisi persis sama dgn RankMetricMenu di atas (createPortal
  // ke document.body + posisi "fixed" dari getBoundingClientRect tombolnya).
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [categoryMenuPos, setCategoryMenuPos] = useState(null);
  const categoryBtnRef = useRef(null);
  const categoryMenuRef = useRef(null);
  useEffect(() => {
    if (!categoryMenuOpen) return undefined;
    const btn = categoryBtnRef.current;
    if (btn) {
      const r = btn.getBoundingClientRect();
      setCategoryMenuPos({ left: r.left, top: r.bottom + 8 });
    }
    const onDoc = (ev) => {
      if (categoryBtnRef.current?.contains(ev.target)) return;
      if (categoryMenuRef.current?.contains(ev.target)) return;
      setCategoryMenuOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [categoryMenuOpen]);
  // FIX AKSES (audit user - jangan biarkan Admin Area "nyangkut" di
  // category default "dse" yg bukan wewenangnya & ga kebuka datanya -
  // auto-pindah ke kategori pertama yg memang diizinkan utk role ini).
  const myCategoryOptions = getCategoryOptionsForRoles(Array.isArray(profile?.roles) && profile.roles.length ? profile.roles : [profile?.role]);
  useEffect(() => {
    if (myCategoryOptions.length && !myCategoryOptions.some((o) => o.k === category)) {
      setCategory(myCategoryOptions[0].k);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.role, profile?.roles, category]);
  const currentCategoryOpt = myCategoryOptions.find((o) => o.k === category) || myCategoryOptions[0] || CATEGORY_OPTIONS[0];
  const mobileTitleLabel = currentCategoryOpt.label;
  const desktopTitleLabel = currentCategoryOpt.label;
  const categoryMenuPortal = categoryMenuOpen && categoryMenuPos && typeof document !== "undefined" && createPortal(
    <div ref={categoryMenuRef} style={{ position: "fixed", left: categoryMenuPos.left, top: categoryMenuPos.top, width: 272, background: t.card, border: `1px solid ${t.line}`, borderRadius: 12, boxShadow: "0 8px 24px rgba(0,0,0,0.16)", zIndex: 9999, overflow: "hidden", padding: 6 }}>
      {myCategoryOptions.map((opt) => {
        const Icon = opt.icon;
        const active = category === opt.k;
        return (
          <button key={opt.k} onClick={() => { setCategory(opt.k); setCategoryMenuOpen(false); }}
            style={{ display: "flex", alignItems: "flex-start", gap: 10, width: "100%", textAlign: "left", padding: "9px 10px", borderRadius: 9, border: "none", background: active ? t.tealBg : "transparent", cursor: "pointer", fontFamily: FONT }}>
            <div style={{ width: 30, height: 30, borderRadius: 8, background: active ? t.teal : t.sub, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <Icon size={14} color={active ? "#fff" : t.mid} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: active ? t.teal : t.hi }}>{opt.label}</div>
              <div style={{ fontSize: 11, color: t.mid, marginTop: 1, lineHeight: 1.35 }}>{opt.desc}</div>
            </div>
          </button>
        );
      })}
    </div>,
    document.body
  );
  const TAB_DEFS = [
    { k: "input", label: "Penjualan DSE", icon: ListChecks },
    { k: "ar", label: "AR DSE", icon: CircleDollarSign },
  ];

  // UPDATE (permintaan user - "nanti akan ada 3 yang kita tracking: 1.
  // Penjualan dan AR DSE, 2. AR DSO [level District], 3. AR HoA"): halaman ini
  // sekarang jadi hub 3 modul tracking lewat selector "category" di atas
  // header - "dse" (SELURUH fitur yang sudah ada di bawah ini, tidak
  // berubah sama sekali), "dso" & "hoa" (placeholder dulu - strukturnya
  // menyusul persis sama spt DSE begitu datanya siap, makanya shell
  // tab/menu-nya disiapkan dari sekarang biar gampang nyambungin nanti).
  // UPDATE (permintaan user - "menu besarnya muncul di header atas, bisa
  // dropdown"): `category` sekarang PROP dari page.jsx (lihat module-level
  // CATEGORY_OPTIONS di bawah, diexport & dipakai bareng sama dropdown di
  // header), bukan state lokal lagi - fallback default kalau parent lupa
  // kirim props (seharusnya selalu dikirim dari page.jsx).

  const [tab, setTab] = useState("input"); // input | ar | riwayat
  const dseInputMode = tab === "ar" ? "ar" : "sales"; // dipakai DseInputRow - lihat UPDATE di tabs array
  const [toast, setToast] = useState(null);
  // UPDATE (permintaan user - "buat dia di dalam menu control center
  // saja"): sub-tab Database DSE dipindah ke DALAM kategori "Control
  // Center" (bukan lagi menu tersendiri di sidebar/overview - itu sudah
  // dihapus di page.jsx). State ini pilih sub-tab aktif di dalam kategori
  // control-center: "monitor" (DSE_ControlCenter, default) atau "database"
  // (SDP_DseDatabase).
  const [ccSubTab, setCcSubTab] = useState("monitor");
  const showToast = (msg, type = "ok") => setToast({ msg, type });

  // ── Tab "Input Harian" ────────────────────────────────────────────────────
  // UPDATE (permintaan user - "konsepnya seperti di excel saja, jadi mulai
  // dari bulan, baru di bulan nya itu bisa select multiple tanggal, jadi
  // cukup satu [kontrol] saja"): toggle Tanggal/Periode yang lama DIGANTI
  // satu picker "Excel-style": pilih Bulan dulu, lalu centang satu atau
  // beberapa tanggal di bulan itu (kalender grid, klik = toggle, persis spt
  // filter tanggal di Excel). 1 tanggal dipilih -> mode edit harian biasa;
  // >1 tanggal -> mode akumulasi read-only (sama logicnya spt dulu, cuma
  // sumber tanggalnya sekarang array bebas, bukan cuma range awal..akhir).
  // UPDATE (permintaan user - "pindahkan daily menjadi di kiri, dan secara
  // default saat pertama kali, ada adalah daily dan tanggal terpilih
  // adalah tanggal hari ini"): default sempat SEMUA tanggal bulan berjalan
  // (mode Full Month) - sekarang dibalik lagi ke Daily, cuma 1 tanggal =
  // hari ini (konsisten dgn switchPeriodMode(mode) di bawah yg jg reset ke
  // [todayISO()] tiap pindah ke Daily).
  const [selectedDates, setSelectedDates] = useState(() => [todayISO()]); // ["YYYY-MM-DD", ...], selalu >=1
  const [calViewMonth, setCalViewMonth] = useState(() => todayISO().slice(0, 7)); // "YYYY-MM" yg lagi dibuka di popover kalender Daily
  // UPDATE (permintaan user - "di kiri ada opsi Full Month / Daily, di
  // kanannya kalau Full Month ya dropdown bulan+tahun digabung spt
  // 'October 2026', kalau Daily cuma bisa pilih satu tanggal (geser kiri
  // kanan / klik tanggal buka kalender pilih 1 hari), animasi switch-nya
  // bagus"): "periodMode" skrg toggle EKSPLISIT 2 pilihan (bukan 2 kontrol
  // permanen lg). "bulan" -> selectedDates auto = semua tgl di calViewMonth.
  // "tanggal" -> selectedDates auto = [entryDate] (1 tanggal saja).
  const monthDatesUpTo = (ym) => {
    const lastDay = ym === todayISO().slice(0, 7)
      ? Number(todayISO().slice(8, 10))
      : new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
    return Array.from({ length: lastDay }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`);
  };
  const [periodMode, setPeriodMode] = useState("tanggal"); // "bulan" | "tanggal"
  const jumpToMonth = (newYm) => { setCalViewMonth(newYm); setSelectedDates(monthDatesUpTo(newYm)); };
  const jumpToDay = (newIso) => {
    let capped = newIso > todayISO() ? todayISO() : newIso;
    if (capped < DAILY_START_DATE) capped = DAILY_START_DATE;
    setCalViewMonth(capped.slice(0, 7));
    setSelectedDates([capped]);
  };
  const switchPeriodMode = (mode) => {
    setPeriodMode(mode);
    if (mode === "bulan") {
      setSelectedDates(monthDatesUpTo(calViewMonth));
    } else {
      // UPDATE (permintaan user - "jika daily terpilih maka dia akan memilih
      // hari berjalan"): pindah ke Daily SELALU reset ke hari ini, bukan
      // nerusin tanggal lama yg mungkin udah ga relevan.
      setCalViewMonth(todayISO().slice(0, 7));
      setSelectedDates([todayISO()]);
    }
  };
  // UPDATE (permintaan user - "untuk ar ini cukup full month saja, namun
  // audit trailnya jelas nanti"): tab AR gak punya konsep "tanggal
  // spesifik" (AR itu saldo piutang berjalan, bukan snapshot harian) -
  // jadi pindah ke tab AR SELALU dipaksa ke periodMode "bulan" (toggle
  // Daily/Full Month & date-nav pill jadi gak relevan & disembunyikan,
  // lihat pemakaian `tab !== "ar"` di render toggle/nav/headerMeasureRef
  // di bawah). Balik ke tab "input" TIDAK memaksa apa2 - periodMode
  // tetap apa adanya (Daily/Full Month keduanya valid di Prod.).
  const switchTab = (k) => {
    setTab(k);
    if (k === "ar" && periodMode !== "bulan") switchPeriodMode("bulan");
  };
  const [periodOpen, setPeriodOpen] = useState(false);
  // UPDATE (permintaan user - "arrownya dibuat kontras dan jika sudah
  // limit itu diberi tahu" -> "diberi tahu saat ditekan atau di hover"):
  // panah "maju" periode (bulan/hari berikutnya) yg lagi mentok limit
  // (ga bisa lewat hari/bulan ini) - dulu cuma pudar tanpa penjelasan.
  // Sekarang: hover ATAU klik pas lagi mentok sama2 munculin tooltip
  // custom kecil (bubble gelap + panah, bukan native title browser biar
  // "sangat rapi") yg jelasin kenapa. Klik pas mentok jg sekalian pakai
  // ini (BUKAN `disabled` native lagi, krn tombol disabled ga bisa
  // nangkep onClick sama sekali).
  // UPDATE (permintaan user - "ini juga tertutup oleh container,
  // pastikan dapat terlihat dengan jelas"): bubble-nya sempat
  // position:absolute DI DALAM .dseprod-mastercard (overflow:hidden) -
  // sama persis penyakit yg dulu kena popup kalender Daily (lihat
  // periodPopPos di atas) - jadi kepotong rata sama tepi card. Dipindah
  // ke pola yg SAMA: portal ke document.body, position:fixed, posisi
  // dihitung dari getBoundingClientRect() tombol trigger-nya
  // (nextNavBtnRef), supaya ga kena overflow:hidden ancestor mana pun.
  const [nextLimitHint, setNextLimitHint] = useState(false);
  const [nextLimitHintPos, setNextLimitHintPos] = useState(null);
  const nextNavBtnRef = useRef(null);
  const nextLimitHintTimer = useRef(null);
  const showNextLimitHint = () => {
    const btn = nextNavBtnRef.current;
    if (btn) {
      const r = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      // UPDATE (permintaan user - "perbaiki tampilan saat memunculkan
      // comment ini, textnya lewat batas sehingga tidak terbaca dengan
      // baik"): dulu di-anchor pakai `right` + whiteSpace:"nowrap" +
      // maxWidth 220 -> di layar sempit teksnya KEPOTONG krn nowrap
      // maksa 1 baris sepanjang kalimat, sedangkan box-nya ke-clamp ke
      // tepi kanan layar (sisi kirinya kepotong, ga bisa discroll).
      // Sekarang: 1) maxWidth dibatasi sesuai lebar viewport aktual
      // (vw - 16px margin kanan-kiri), 2) posisi di-anchor pakai `left`
      // yg di-clamp supaya box SELALU penuh di dalam viewport (ga ada
      // sisi yg nongol ke luar), 3) teks dibikin boleh wrap 2 baris pun
      // tetap kebaca (lihat whiteSpace:"normal" di portal-nya).
      const maxW = Math.min(230, vw - 16);
      let left = r.right - maxW;
      left = Math.max(8, Math.min(left, vw - maxW - 8));
      const btnCenter = r.left + r.width / 2;
      const arrowLeft = Math.max(12, Math.min(btnCenter - left - 5, maxW - 22));
      setNextLimitHintPos({ left, maxWidth: maxW, bottom: window.innerHeight - r.top + 9, arrowLeft });
    }
    setNextLimitHint(true);
  };
  const flashNextLimitHint = () => {
    showNextLimitHint();
    if (nextLimitHintTimer.current) clearTimeout(nextLimitHintTimer.current);
    nextLimitHintTimer.current = setTimeout(() => setNextLimitHint(false), 1800);
  };
  // UPDATE (permintaan user - "start pencatatan Daily di November 2026,
  // Oktober & sebelumnya cuma lewat Full Month"): bubble batas MUNDUR,
  // pola & styling disalin PERSIS dari nextLimitHint di atas (cuma
  // anchornya ke prevNavBtnRef, bukan nextNavBtnRef).
  const [prevLimitHint, setPrevLimitHint] = useState(false);
  const [prevLimitHintPos, setPrevLimitHintPos] = useState(null);
  const prevNavBtnRef = useRef(null);
  const prevLimitHintTimer = useRef(null);
  const showPrevLimitHint = () => {
    const btn = prevNavBtnRef.current;
    if (btn) {
      const r = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const maxW = Math.min(230, vw - 16);
      let left = r.right - maxW;
      left = Math.max(8, Math.min(left, vw - maxW - 8));
      const btnCenter = r.left + r.width / 2;
      const arrowLeft = Math.max(12, Math.min(btnCenter - left - 5, maxW - 22));
      setPrevLimitHintPos({ left, maxWidth: maxW, bottom: window.innerHeight - r.top + 9, arrowLeft });
    }
    setPrevLimitHint(true);
  };
  const flashPrevLimitHint = () => {
    showPrevLimitHint();
    if (prevLimitHintTimer.current) clearTimeout(prevLimitHintTimer.current);
    prevLimitHintTimer.current = setTimeout(() => setPrevLimitHint(false), 1800);
  };
  const periodRef = useRef(null);
  // UPDATE (permintaan user - "perbaiki uinya tertutup sebatas di
  // container, buat dia diluar container agar tidak terpotong"): popup
  // kalender Daily sebelumnya position:absolute DI DALAM .dseprod-
  // periodnav, yg ada di dalam .dseprod-mastercard (overflow:hidden) -
  // jadi kepotong kalau kalendernya lebih tinggi dari sisa ruang card.
  // Fix sama persis spt Filter popup sebelumnya: di-portal-kan ke
  // document.body dgn position:fixed, posisi dihitung dari
  // getBoundingClientRect() tombol trigger-nya (periodRef).
  const periodMenuRef = useRef(null);
  const [periodPopPos, setPeriodPopPos] = useState(null);
  useEffect(() => {
    if (!periodOpen) return;
    const btn = periodRef.current;
    if (btn) {
      const r = btn.getBoundingClientRect();
      setPeriodPopPos({ left: r.right, top: r.bottom + 8 });
    }
    const onClick = (e) => {
      if (periodRef.current && periodRef.current.contains(e.target)) return;
      if (periodMenuRef.current && periodMenuRef.current.contains(e.target)) return;
      setPeriodOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [periodOpen]);

  // UPDATE (permintaan user - "buat kolom pencarian dan pemfilteran akan
  // section dikumpulkan ke satu button, jadi nanti ada popup filter"):
  // Partner/Region/Area/District yang dulu 4 dropdown selalu kebuka di satu
  // baris, sekarang digabung ke 1 tombol "Filter" (+ badge jumlah filter
  // aktif) yg buka popup berisi ke-4 dropdown itu - "Cari DSE" tetap kotak
  // pencarian terpisah di sebelahnya (paling sering dipakai, jadi tetap
  // langsung kelihatan tanpa perlu buka popup).
  const filterPopupRef = useRef(null);
  const filterPopupMenuRef = useRef(null);
  const [filterPopupOpen, setFilterPopupOpen] = useState(false);
  const [filterPopupPos, setFilterPopupPos] = useState(null); // {left, top} - portal
  useEffect(() => {
    if (!filterPopupOpen) return;
    const btn = filterPopupRef.current;
    if (btn) {
      const r = btn.getBoundingClientRect();
      setFilterPopupPos({ left: r.left, top: r.bottom + 8 });
    }
    const onClick = (e) => {
      if (filterPopupRef.current && filterPopupRef.current.contains(e.target)) return;
      if (filterPopupMenuRef.current && filterPopupMenuRef.current.contains(e.target)) return;
      setFilterPopupOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [filterPopupOpen]);
  const sortedSelectedDates = useMemo(() => [...selectedDates].sort(), [selectedDates]);
  const entryDate = sortedSelectedDates[0] || todayISO(); // tanggal aktif (mode Daily) / tanggal paling awal (mode Full Month)
  const rangeStart = sortedSelectedDates[0] || todayISO();
  const rangeEnd = sortedSelectedDates[sortedSelectedDates.length - 1] || todayISO();
  const isRangeMode = sortedSelectedDates.length > 1;
  // "as of" tanggal yg dipakai Mapping & User Management utk nampilin mapping
  // yg BERLAKU pada tanggal itu (pakai riwayat kalau tanggalnya di masa
  // lalu) — single mode: entryDate; multi mode: tanggal paling akhir dipilih.
  // UPDATE (permintaan user - "selain mc bisa pilih branch region juga di
  // input manual"): selain District, Region & Area sekarang juga bisa dipilih
  // sbg filter sendiri (cascading: pilih Region -> opsi Area menyempit ->
  // opsi District menyempit). Ketiganya opsional & bisa dikombinasikan bebas.
  const [regionFilter, setRegionFilter] = useState("");
  const [branchFilter, setBranchFilter] = useState("");
  const [partnerFilter, setPartnerFilter] = useState(""); // SPM saja: filter per Partner (mdi)
  const [mcFilter, setMcFilter] = useState(""); // SPM saja: pilih District yang mau diisi
  const activeFilterCount = [partnerFilter, regionFilter, branchFilter, mcFilter].filter(Boolean).length;
  const [dseMeta, setDseMeta] = useState([]); // [{region,branch,mc}] dari Database DSE - sumber opsi cascading di atas
  const [dseList, setDseList] = useState([]);
  const [dseSearch, setDseSearch] = useState("");
  // UPDATE (permintaan user - "perbaiki untuk pencarian ini akan
  // menampilkan suggestionnya ... ketika dipilih maka akan menampilkan
  // line si dse nya beserta popupnya dengan baik"): kotak "Cari Kode
  // DSE / Nama" dulu CUMA nyaring tabel di bawah (filteredDseList)
  // diam2 pas ngetik - ga ada daftar saran/autocomplete, dan ga ada cara
  // langsung "loncat" ke 1 DSE spesifik (apalagi kalau hasil filter
  // masih banyak). `autoOpenCode` = kode DSE yg lagi diminta dibuka
  // popup Form Informasi & Penjualan-nya SECARA OTOMATIS (dikirim ke tiap
  // <DseInputRow>, lihat prop autoOpenCode/onAutoOpenHandled di bawah) -
  // row-nya sendiri dikasih id (`dse-row-<kode>`, lihat <tr>/collapsedCard)
  // supaya bisa di-scrollIntoView begitu suggestion diklik.
  const [searchSuggestOpen, setSearchSuggestOpen] = useState(false);
  const [searchSuggestPos, setSearchSuggestPos] = useState(null);
  const [autoOpenCode, setAutoOpenCode] = useState("");
  const searchInputWrapRef = useRef(null);
  // UPDATE (permintaan user - "tambahkan pemfilteran untuk setiap kolom
  // tanpa terkecuali", lalu dikoreksi - "pemfilteran seperti ini" [contoh:
  // ExcelFilter.jsx, komponen yg sama persis dipakai di PNL Control Center &
  // MartaHub]): dari baris filter permanen di bawah header -> jadi tombol
  // ikon Filter di tiap header kolom yg buka popover draggable/resizable ala
  // Excel (Asc/Desc, Search, checklist Select-All dari NILAI YG SEDANG
  // TAMPIL termasuk editan blm tersimpan - dijumlahkan lintas brand kalau
  // mode IOH, sama persis logic mcSummary/stat tile - Reset & Apply), pakai
  // ulang komponen ExcelFilter yg sama persis dgn punya user. Brand -> tetap
  // linked ke toggle Brand di atas (lihat "brand" case khusus di bawah).
  const [colFilters, setColFilters] = useState({
    id: [], partner: [], region: [], branch: [], mc: [], nama: [], status: [], join: [],
    totalSp: [], totalFwa: [], totalVoucher: [],
    saldo: [], totalPenjualan: [], ar: [], catatan: [],
    totalPiutang: [], totalDibayar: [], arStatus: [], jatuhTempo: [], arKeterangan: [],
    totalPenjualanExclFwa: [], sellinSp: [], sellinVou: [], sellinSaldo: [], totalOsa: [], selisihSellin: [],
    // UPDATE (permintaan user - sub-filter "umur" per Status, lihat
    // StatusAgeFilterMenu): array token "`${status}|${hari}`", BUKAN
    // bagian dari `status` di atas supaya tetap bisa pilih status tanpa
    // mempersempit umur, dan sebaliknya.
    statusAge: [],
  });
  const setColFilter = (k, v) => setColFilters((prev) => ({ ...prev, [k]: v }));
  const resetOneFilter = (k) => setColFilter(k, []);
  const resetColFilters = () => setColFilters({
    id: [], partner: [], region: [], branch: [], mc: [], nama: [], status: [], join: [],
    totalSp: [], totalFwa: [], totalVoucher: [],
    saldo: [], totalPenjualan: [], ar: [], catatan: [],
    totalPiutang: [], totalDibayar: [], arStatus: [], jatuhTempo: [], arKeterangan: [],
    totalPenjualanExclFwa: [], sellinSp: [], sellinVou: [], sellinSaldo: [], totalOsa: [], selisihSellin: [],
    statusAge: [],
  });
  // UPDATE (permintaan user - "untuk kolom partner region branch dan mc
  // ada opsi untuk hide column"): kolom2 struktural ini cenderung paling
  // jarang dibutuhkan per-baris (datanya udah kefilter lewat District/Area/
  // dst di toolbar atas) tapi makan lebar tabel terus - skrg bisa
  // disembunyikan per kolom lewat tombol mata kecil di header masing2.
  const [hiddenCols, setHiddenCols] = useState({ partner: false, region: false, branch: false, mc: false });
  const toggleColHidden = (k) => setHiddenCols((prev) => ({ ...prev, [k]: !prev[k] }));
  const anyColHidden = Object.values(hiddenCols).some(Boolean);
  const anyColFilterActive = Object.values(colFilters).some((v) => (Array.isArray(v) ? v.length > 0 : v !== ""));
  // UPDATE (permintaan user - "mana tombol clear all filter"): tombol
  // reset filter yg udah ada (lihat resetColFilters) dulu CUMA nongol
  // kecil di kolom "#" paling kiri tabel desktop - ga kelihatan sama
  // sekali di tampilan kartu mobile & gampang keluput krn ukurannya mini.
  // Dihitung jumlah KOLOM yg lagi difilter (bukan jumlah nilai) buat badge
  // angka di tombol baru yg lebih jelas (lihat toolbar search di bawah).
  const activeColFilterCount = Object.values(colFilters).filter((v) => (Array.isArray(v) ? v.length > 0 : v !== "")).length;
  // UPDATE (permintaan user - "tambahkan juga opsi untuk clear all
  // filter"): tombol "Reset Filter" di toolbar dulu CUMA ngitung/nge-reset
  // colFilters (filter kolom ala Excel) - mcFilter (dropdown District
  // khusus Admin MC) & dseSearch (kotak Cari) ga ikut, padahal keduanya
  // SAMA2 bikin tabel keliatan kosong kalau kebawa nyangkut dari
  // sebelumnya. Dihitung/di-reset BARENG di sini (nama beda dari
  // anyColFilterActive/activeColFilterCount yg tetap dipakai apa adanya
  // utk badge kecil di header kolom "#").
  const anyTopFilterActive = anyColFilterActive || !!dseSearch.trim() || (isMPX && !!mcFilter);
  const topFilterCount = activeColFilterCount + (dseSearch.trim() ? 1 : 0) + (isMPX && mcFilter ? 1 : 0);
  const resetAllTopFilters = () => {
    resetColFilters();
    setDseSearch("");
    if (isMPX && mcFilter) { setMcFilter(""); applyGroupBy("partner"); }
  };
  const [sortConfig, setSortConfig] = useState({ key: null, dir: null }); // { key, dir: "asc"|"desc" }
  const [loadingDse, setLoadingDse] = useState(false);
  const [entries, setEntries] = useState({});     // { [dse_code]: {...} } — satu entry per DSE (tidak lagi per brand)
  const [identity, setIdentity] = useState({});   // { [dse_code]: { ds_name, mc } }
  // UPDATE (permintaan user - "khusus bulan oktober perbaiki total dia
  // bisa diedit di full month" + "jika november sudah diisi datanya,
  // maka ketika yang periode oktober diisi dia ga akan mengubah data
  // informasi dse bulan november"): Informasi DSE (Nama/Status/Join
  // Date) sebelumnya cuma 1 baris "current" per DSE di mf_dse_database
  // - ga ada konsep "per bulan". Sekarang ditambah snapshot per-bulan
  // (tabel baru mf_dse_info_periods, key dse_code+period "YYYY-MM").
  // infoPeriodsByDse = index-nya di client: { [dse_code]: [{period,
  // ds_name, dse_status, join_date}, ...] } terurut ASC by period,
  // dipakai resolveInfoAsOf() di bawah utk cari nilai suatu bulan
  // (exact match -> fallback ke period TERDEKAT SEBELUMNYA yg py data ->
  // fallback terakhir ke baris live mf_dse_database, utk data lama
  // sblm fitur ini ada).
  const [infoPeriodsByDse, setInfoPeriodsByDse] = useState({});
  const [dirty, setDirty] = useState({});         // { [dse_code]: true }
  // UPDATE (permintaan user - "animasi berhasilnya apakah bisa sperti
  // animasi berhasil di promotor tracking system"): overlay sukses ala
  // Promotor ("Berhasil Diajukan") dipakai di sini juga, dipicu SEKALI per
  // simpan satu-DSE (lihat handleSaveDse) - { label, sub, at }. Dibikin
  // null lagi otomatis lewat useEffect auto-dismiss di bawah (2.6 detik,
  // sama persis durasi di app/promotor/page.jsx).
  const [dseSaveSuccess, setDseSaveSuccess] = useState(null);

  // ── BARU: konfirmasi "Hari ini tidak ada penjualan" ──────────────────────
  // Permintaan user (dari feedback partner di WA): kalau suatu hari memang
  // benar2 nihil penjualan, District cukup menekan 1 tombol utk menandainya,
  // tidak perlu bikin baris penjualan bernilai 0 untuk setiap DSE.
  // PENTING: tanda ini HANYA memengaruhi STATUS PENGISIAN di Control Center -
  // tidak menyimpan angka apa pun & tidak pernah masuk total penjualan.
  // Kalau nanti ternyata ada penjualan dan mulai diisi, data penjualan yg
  // menang (tanda ini otomatis diabaikan) - lihat DSE_ControlCenter.
  const [noSalesMark, setNoSalesMark] = useState(null);   // baris mf_dse_no_sales utk MC+tanggal aktif
  const [noSalesBusy, setNoSalesBusy] = useState(false);
  const [noSalesConfirm, setNoSalesConfirm] = useState(null); // "mark" | "unmark" | null
  const [noSalesDone, setNoSalesDone] = useState(null);   // data utk overlay animasi sukses

  // District yg sedang aktif di layar entri. Diambil dari daftar DSE yg
  // SEDANG tampil: kalau semuanya milik 1 District, berarti scope-nya jelas
  // & tombol boleh dipakai. Kalau tampilannya gabungan >1 District (mis.
  // SPM belum memilih District), tombol dinonaktifkan supaya tidak salah
  // menandai District yg mana.
  const entryMcList = useMemo(() => [...new Set((dseList || []).map((dd) => dd.mc).filter(Boolean))], [dseList]);
  const activeEntryMc = entryMcList.length === 1 ? entryMcList[0] : "";

  // Apakah tanggal ini sudah ada penjualan betulan (nilai > 0)? Kalau ada,
  // tombol "tidak ada penjualan" tidak relevan lagi.
  const hasSalesToday = useMemo(
    () => Object.values(entries || {}).some((e) => (fRaw(e?.nilai_sp) + fRaw(e?.nilai_fwa) + fRaw(e?.nilai_voucher) + fRaw(e?.nilai_saldo)) > 0),
    [entries]
  );

  // Muat tanda "tidak ada penjualan" utk District + tanggal yg sedang aktif.
  useEffect(() => {
    if (!activeEntryMc || !entryDate || isRangeMode) { setNoSalesMark(null); return; }
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("mf_dse_no_sales").select("*")
        .eq("mc", activeEntryMc).eq("tanggal", entryDate).maybeSingle();
      if (cancelled) return;
      // error (mis. tabel belum dibuat) -> anggap belum ditandai, jangan
      // bikin halaman entri ikut rusak.
      setNoSalesMark(error ? null : (data || null));
    })();
    return () => { cancelled = true; };
  }, [activeEntryMc, entryDate, isRangeMode]);

  const doMarkNoSales = async () => {
    if (!activeEntryMc || !entryDate || noSalesBusy) return;
    setNoSalesBusy(true);
    try {
      const { data, error } = await supabase.from("mf_dse_no_sales").insert({
        mc: activeEntryMc,
        tanggal: entryDate,
        confirmed_by: profile?.id || null,
        confirmed_by_name: profile?.full_name || profile?.username || null,
      }).select().maybeSingle();
      if (error) throw error;
      setNoSalesMark(data || { mc: activeEntryMc, tanggal: entryDate });
      setNoSalesConfirm(null);
      playDseSuccessTone();
      setNoSalesDone({ mc: activeEntryMc, tanggal: entryDate });
    } catch (e) {
      showToast(e.message || "Gagal menandai tidak ada penjualan.", "error");
      logAppError({ module: "DSE_ProdAR", action: "doMarkNoSales", context: { mc: activeEntryMc, tanggal: entryDate }, error: e, profile });
    } finally {
      setNoSalesBusy(false);
    }
  };

  const doUnmarkNoSales = async () => {
    if (!activeEntryMc || !entryDate || noSalesBusy) return;
    setNoSalesBusy(true);
    try {
      const { error } = await supabase.from("mf_dse_no_sales").delete().eq("mc", activeEntryMc).eq("tanggal", entryDate);
      if (error) throw error;
      setNoSalesMark(null);
      setNoSalesConfirm(null);
      showToast("Tanda \"tidak ada penjualan\" dibatalkan.", "ok");
    } catch (e) {
      showToast(e.message || "Gagal membatalkan tanda.", "error");
    } finally {
      setNoSalesBusy(false);
    }
  };
  // FIX (laporan user - "kadang datanya tidak tersimpan"): loadDseAndEntries
  // (efek di bawah) nge-reload ulang `entries`/`dirty` dari DB tiap kali
  // filter (Region/Branch/Partner/District) atau tanggal entri berubah -
  // SEBELUM fix ini, reload itu nimpa TOTAL state `entries`/`dirty` pakai
  // data fresh dari DB, jadi kalau admin lagi ketik nilai di 1+ DSE (belum
  // sempat klik Simpan) terus pindah filter/tanggal (sengaja atau ga
  // sengaja kepencet), input yg belum disimpan itu HILANG DIAM-DIAM tanpa
  // peringatan apa pun - persis gejala "kadang datanya tidak tersimpan".
  // Ref ini (selalu sinkron ke state terbaru lewat useEffect di bawah)
  // dipakai loadDseAndEntries utk tau draft mana yg masih dirty SAAT
  // reload terjadi, supaya draft itu bisa DIPERTAHANKAN (bukan ditimpa).
  const dirtyRef = useRef({});
  const entriesRef = useRef({});
  const lastEntryContextKeyRef = useRef(null);
  // FIX (permintaan user - "perlu loading yang benar2 membantu agar
  // mereka melihat data jika datanya sudah benar2 siap"): loadDseAndEntries
  // (beda dgn loadRegionSummary yg sudah pakai pola ini) TIDAK pernah
  // membatalkan/mengabaikan response yg sudah usang - kalau efek ini
  // kepanggil 2x beruntun (StrictMode, ganti filter cepat2, dst) & request
  // LAMA baru resolve SETELAH request BARU, hasil lama itu bisa menimpa
  // state belakangan -> user bisa lihat angka yg "mundur"/beda2 tiap
  // reload, padahal datanya sendiri di DB konsisten. dseReqRef dipakai
  // persis spt regionSummaryReqRef: tiap panggilan dapat id baru, response
  // yg id-nya sudah bukan yg terbaru diabaikan total (tidak commit ke
  // state sama sekali).
  const dseReqRef = useRef(0);
  useEffect(() => { dirtyRef.current = dirty; }, [dirty]);
  useEffect(() => { entriesRef.current = entries; }, [entries]);
  const [savingCode, setSavingCode] = useState(null);
  const [showImport, setShowImport] = useState(false);
  const [prevAr, setPrevAr] = useState({});       // { dse_code: lastOutstandingAmount }
  // UPDATE (permintaan user - "semua kolom dibuat filternya"): agregat per
  // DSE dari ar_piutang_items (Total Piutang/Dibayar, Status Lunas, Jatuh
  // Tempo & Keterangan transaksi belum lunas terdekat) - sama persis logic
  // yg dipakai ArPiutangInput (totalUtang/totalBayar/nearestUnpaid) tapi
  // dihitung SEKALI di sini utk SEMUA DSE, khusus utk opsi/filter checklist
  // ExcelFilter kolom2 itu di header tabel (tidak mengubah logic modal/
  // list/edit piutang itu sendiri, cuma dibaca read-only di sini).
  const [arItemsAgg, setArItemsAgg] = useState({}); // { dse_code: { totalPiutang, totalDibayar, lunas, jatuhTempo, keterangan } }
  const [profilesMap, setProfilesMap] = useState({}); // { [uuid]: full_name }
  const [historyFor, setHistoryFor] = useState(null); // dse_code lagi dibuka popup riwayatnya, atau null
  const [historyInitialTab, setHistoryInitialTab] = useState("info"); // sub-tab riwayat yg mau langsung dibuka
  const [historyInitialMonth, setHistoryInitialMonth] = useState(""); // "yyyy-mm" bulan yg lagi dilihat admin saat buka riwayat - dipakai DseHistoryModal utk langsung nongolin bulan itu, bukan selalu bulan berjalan
  // UPDATE (permintaan user - "untuk subtitlenya gunakan id im3 dan 3id
  // sekaligus, dan juga jika ada namanya gunakan namanya juga"): objek
  // DSE lengkap (dse_code IM3, dse_code_3id, ds_name) disimpan terpisah
  // dari historyFor (yg cuma dse_code) - dipakai DseHistoryModal buat
  // nyusun subtitle header "Nama - IM3 ####### + 3ID #######".
  const [historyDse, setHistoryDse] = useState(null);
  // UPDATE (permintaan user - "jadi nanti dia bukan berlapis namun
  // setelah di riwayat dia bisa back untuk ke menu form penjualan"):
  // callback utk nutup popup Riwayat & buka LAGI popup Form Informasi
  // & Penjualan di row yg sama (cardOpen -> true di DseInputRow row
  // itu) - dikirim dari renderHistoryLink pas tombol Riwayat diklik.
  const [historyOnBack, setHistoryOnBack] = useState(null);
  // UPDATE (status Active/Vacant per tanggal - lihat resolveStatusAsOf di
  // atas): index riwayat perubahan dse_status, { [dse_code]: [{date,
  // old_value, new_value}, ...] terurut ASC }. Dimuat sekali saat mount
  // (dataset-nya ringan, cuma diff status - bukan semua history) & di-
  // refresh lagi tiap kali ada status yg baru disimpan (lihat
  // handleSaveDse) biar counting Active/Vacant langsung akurat tanpa
  // perlu reload halaman.
  const [statusEvents, setStatusEvents] = useState({});
  const loadStatusEvents = useCallback(async () => {
    try {
      const rows = [];
      const PAGE = 1000;
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("mf_dse_database_history").select("dse_code, old_value, new_value, changed_at")
          .eq("field_name", "dse_status").order("changed_at", { ascending: true })
          .range(from, from + PAGE - 1);
        if (error) throw error;
        rows.push(...(data || []));
        if (!data || data.length < PAGE) break;
      }
      const map = {};
      rows.forEach((r) => {
        const d = statusEventDate(r.changed_at);
        if (!map[r.dse_code]) map[r.dse_code] = [];
        map[r.dse_code].push({ date: d, old_value: r.old_value, new_value: r.new_value });
      });
      // udah ke-order ASC dari query, tapi urutkan ulang per dse_code biar
      // aman kalau ada changed_at yg sama persis / rapi utk binary-scan di atas.
      Object.values(map).forEach((arr) => arr.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)));
      setStatusEvents(map);
    } catch (e) {
      // diam2 gagal - fallback resolveStatusAsOf ke status live, jangan blokir UI utama.
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadStatusEvents(); }, [loadStatusEvents]);

  // SPM perlu pilih Region/Area/District dulu (tidak otomatis dibatasi RLS);
  // Admin District langsung terbatas lewat RLS jadi tidak perlu pilih. dseMeta
  // dipakai utk membangun opsi cascading Region -> Area -> District di bawah.
  // UPDATE (permintaan user - "otomatis admin tersebut juga yang handle data
  // AR DSO DSP ar pada mc yang dia di assign"): dulu effect ini CUMA jalan utk
  // isSPM - dseMeta jadi SELALU [] utk Admin MC (isMPX), bikin filter
  // Partner/Region/Area/District kosong/ga keliatan DAN tabel DSO/DSP AR &
  // HoA AR (ArDsoHoaPanel, yg sumber datanya persis dari dseMeta ini) selalu
  // kosong total walau Admin MC-nya valid & ke-assign ke beberapa District.
  // Fix: Admin MC sekarang JUGA fetch dseMeta, tapi DIBATASI cuma ke
  // District(s) miliknya sendiri (myMcNames dari RPC mf_dse_admin_mc_my_mcs,
  // sudah diambil di atas) - bukan semua District se-Sumatera kayak SPM.
  useEffect(() => {
    if (!isSPM && !isMPX && !isAdminArea && !isAdminLevel) return;
    (async () => {
      if (isMPX && myMcNames.length === 0) { setDseMeta([]); return; }
      // FIX AKSES (audit user - Admin Area sebelumnya ga ke-handle sama
      // sekali di effect ini, jadi dseMeta SELALU [] utk admin_area -
      // ArDsoHoaPanel kategori "hoa" (sumber datanya persis dseMeta ini)
      // bakal kosong total walau RLS mf_dse_admin_area_has_access sudah
      // benar & Admin Area-nya valid ke-assign ke Branch tertentu).
      if (isAdminArea && myBranchNames.length === 0) { setDseMeta([]); return; }
      let q = supabase.from("mf_dse_database").select("region, branch, mdi, mc, hoa_name").eq("is_revoked", false).not("mc", "is", null);
      if (isMPX) q = q.in("mc", myMcNames);
      if (isAdminArea) q = q.in("branch", myBranchNames);
      // isAdminLevel (Partner/Circle/Region): TIDAK ada .in() tambahan di
      // sini - RLS select policy mf_dse_admin_<role>_* yg sudah membatasi
      // baris mf_dse_database yg kebaca, SAMA pola spt isSPM (unrestricted
      // query, scoping murni di level DB).
      const { data } = await q;
      setDseMeta(data || []);
    })();
  }, [isSPM, isMPX, isAdminArea, isAdminLevel, myMcNames, myBranchNames]);

  // Urutan hierarki cascading: Partner -> Region -> Area -> District. Partner
  // DI ATAS Region (bukan di bawah) karena 1 Partner (mdi) bisa beroperasi
  // di beberapa Region sekaligus (cek data: "PT MARI KERJA BERSAMA" & "PT
  // SARANA PUTRA CEMERLANG" ada di NORTH + SOUTH SUMATERA, "PT TRIMINDO JAYA
  // MANDIRI" ada di CENTRAL + NORTH SUMATERA) — jadi opsi Partner TIDAK
  // boleh difilter oleh Region/Area yang sedang dipilih, sementara opsi
  // Region/Area/District di bawahnya ikut menyempit kalau Partner dipilih.
  const partnerOptions = useMemo(() => Array.from(new Set(dseMeta.map((r) => r.mdi).filter(Boolean))).sort(), [dseMeta]);
  const regionOptions = useMemo(() => Array.from(new Set(
    dseMeta.filter((r) => !partnerFilter || r.mdi === partnerFilter).map((r) => r.region).filter(Boolean)
  )).sort(), [dseMeta, partnerFilter]);
  const branchOptions = useMemo(() => Array.from(new Set(
    dseMeta.filter((r) => (!partnerFilter || r.mdi === partnerFilter) && (!regionFilter || r.region === regionFilter)).map((r) => r.branch).filter(Boolean)
  )).sort(), [dseMeta, partnerFilter, regionFilter]);
  const mcOptions = useMemo(() => Array.from(new Set(
    dseMeta.filter((r) => (!partnerFilter || r.mdi === partnerFilter) && (!regionFilter || r.region === regionFilter) && (!branchFilter || r.branch === branchFilter)).map((r) => r.mc).filter(Boolean)
  )).sort(), [dseMeta, partnerFilter, regionFilter, branchFilter]);

  // ── Ringkasan per Region ("ALL Sumatera", tampilan default saat belum
  // pilih Region/Area/District sama sekali) — permintaan user: "secara default
  // pada region ALL sumatera, sehingga menampilkan angka per masing masing
  // region". Beda dgn tabel input (yg butuh Region/Area/District dipilih dulu
  // spy tidak menarik SELURUH roster DSE sekaligus utk diedit), ringkasan
  // ini cuma menjumlahkan angka — aman dimuat tanpa filter apa pun, lalu
  // klik salah satu Region utk drill-down ke tabel input region itu. ──
  const [regionSummary, setRegionSummary] = useState([]);
  // BARU (permintaan user - "buat langsung disini saja untuk perbandingannya", "jadi tetap bisa dilihat dari leaderboard partner region", "export as xlsx"): modal upload (AdminDseSellinCompare) + flag "ada data upload utk periode ini" (dipakai nentuin kolom tampilin angka vs dash "–") + map total per DSE (dipakai baik utk agregasi leaderboard maupun nantinya level DSE).
  const [sellinCompareOpen, setSellinCompareOpen] = useState(false);
  const [sellinUploadAvailable, setSellinUploadAvailable] = useState(false);
  // BARU (permintaan user - "dibawahnya tanggal as of nya"): tanggal
  // snapshot kumulatif dari file yg diupload (as_of_dt), ditampilkan
  // sbg subtitle kolom Sell-in SP/Voucher/Saldo/Total OSA - BEDA dari
  // periodColumnSubtitle (yg itu tanggal data APP, bukan file upload).
  const [sellinUploadAsOfDt, setSellinUploadAsOfDt] = useState(null);
  // BARU (permintaan user - "dan ini sampai ke level DSE ya"): versi level
  // DSE (roster individual) dari fitur upload sellin di atas - TERPISAH
  // dari sellinUploadAvailable/sellinUploadAsOfDt (punya tabel Ringkasan/
  // rollup, scope & query beda) biar ga saling ganggu. Map per dse_code
  // diisi lewat useEffect TERSENDIRI (sengaja TIDAK digabung ke
  // loadDseAndEntries yg sudah sangat kompleks/rawan) di bawah.
  const [sellinUploadByDseCode, setSellinUploadByDseCode] = useState({});
  const [sellinUploadRosterAvailable, setSellinUploadRosterAvailable] = useState(false);
  const [sellinUploadRosterAsOfDt, setSellinUploadRosterAsOfDt] = useState(null);
  // BARU (permintaan user - "Total Penjualan (SP+VC+Saldo) hitung
  // sampai dengan tanggal data S100 yang sudah diupload"): total app
  // (SP+Voucher+Saldo, excl FWA) per dse_code TAPI DIBATASI sampai
  // tanggal as_of upload - diisi di useEffect yg sama dgn fetch upload
  // di bawah (sudah tau as_of_dt-nya di situ, tinggal query lagi
  // mf_dse_prod_ar dgn cutoff tanggal itu).
  const [sellinAppAsOfByDseCode, setSellinAppAsOfByDseCode] = useState({});
  // BARU (permintaan user - "tanggal penjualan sp voucher dan saldo
  // mengikuti tanggal pembanding saja"): map per-metrik (terpisah dari
  // total gabungan di atas) supaya kolom SP/Voucher/Saldo di layar bisa
  // ikut dibatasi ke tanggal as-of pembanding, sama seperti kolom Total.
  const [sellinAppAsOfSpByDseCode, setSellinAppAsOfSpByDseCode] = useState({});
  const [sellinAppAsOfVouByDseCode, setSellinAppAsOfVouByDseCode] = useState({});
  const [sellinAppAsOfSaldoByDseCode, setSellinAppAsOfSaldoByDseCode] = useState({});
  // BARU (permintaan user - "jangan langsung tampilan pembanding namun
  // ditrigger dengan tombol khusus bandingkan data"): kolom pembanding
  // Sell-in vs App TIDAK LAGI otomatis tampil - sekarang disembunyikan
  // sampai tombol "Bandingkan Data" diklik. compareRollup = tabel
  // Ringkasan (Partner/Region/Area/District), compareRoster = tabel
  // level DSE - independen satu sama lain sesuai permintaan user.
  const [compareRollup, setCompareRollup] = useState(false);
  const [compareRoster, setCompareRoster] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (periodMode !== "bulan") { setCompareRollup(false); setCompareRoster(false); }
  }, [periodMode]);
  const [loadingRegionSummary, setLoadingRegionSummary] = useState(false);
  // UPDATE (permintaan user - "kadang saat saya berpindah cepat untuk
  // level ini informasinya sempat muncul yang lama, baru dia memuat yang
  // lama harusnya jika masih loading dia tunjukkan animasi yang sama
  // seperti biasanya, memastikan data yang tampil tidak ambigu"): bug
  // klasik race condition - tiap kali summaryGroupBy/filter ganti,
  // loadRegionSummary() dipanggil lagi TAPI fetch yg lama (masih
  // in-flight) ga pernah dibatalkan. Kalau fetch yg lama baru resolve
  // SETELAH fetch yg baru mulai, hasil lama itu bisa numpuk/timpa state
  // (setRegionSummary + setLoadingRegionSummary(false)) belakangan,
  // ngasih efek sekilas data level sebelumnya nongol dulu (atau loading
  // sempat kelar palsu) sebelum akhirnya data yg bener muncul - persis yg
  // dikeluhkan. Fix: request-id guard (ref, bukan state - ga perlu
  // trigger render) - tiap pemanggilan loadRegionSummary dapet id unik
  // nambah, HANYA request dengan id PALING BARU yg boleh nulis ke state
  // (setRegionSummary / setLoadingRegionSummary(false)); request lama yg
  // telat resolve otomatis di-skip/diabaikan hasilnya, jadi LoadingBlock
  // terus nyala tanpa putus sampai request yg BENERAN terbaru selesai -
  // ga ada lagi celah data lama kelihatan sekilas.
  const regionSummaryReqRef = useRef(0);
  // UPDATE (permintaan user - "perbaiki setiap card ini jadi setiap view
  // yang dipilih dia akan menyesuaikan ke penjualan terbanyak sesuai
  // filter yang dipilih, bisa daily / full month"): sebelumnya Ringkasan
  // per Region/Partner/dst cuma tampil di mode Daily (!isRangeMode) -
  // sekarang jalan juga di mode Full Month (isRangeMode true), data
  // diakumulasi persis spt tabel input (lihat loadRegionSummary).
  // UPDATE (permintaan user - navigasi hirarkis Partner/Region/Area/
  // District/DSE "smooth transisinya"): dulu Ringkasan (leaderboard) CUMA
  // tampil kalau belum ada filter apa pun aktif - begitu 1 filter
  // kepencet, langsung lompat ke roster penuh, skip semua level
  // menengah. Sekarang Ringkasan tetap tampil SELAMA level yang sedang
  // dilihat (summaryGroupBy) BUKAN level terakhir ("dse") - "dse" =
  // level terakhir, langsung roster input/edit yang sudah ada (reuse,
  // tidak ada leaderboard dse terpisah lagi, lihat drillInto/HIERARCHY).
  const HIERARCHY = ["partner", "region", "branch", "mc", "dse"];
  const [summaryGroupBy, setSummaryGroupBy] = useState("partner"); // "partner" | "region" | "branch" | "mc" | "dse"
  // UPDATE (permintaan user - "kita bisa pilih ada rank by Total
  // penjualan, atau penjualan SP, atau penjualan Voucher / Penjualan
  // Saldo"): 1 state dipakai bareng oleh kolom Rank tabel ringkasan
  // drill-down & tabel Input DSE sekaligus (lihat RankMetricMenu).
  const [rankMetric, setRankMetric] = useState("total"); // "total" | "sp" | "voucher" | "saldo"
  const summaryGroupLabel = { partner: "Partner", region: "Region", branch: "Area", mc: "District", dse: "DSE" }[summaryGroupBy] || "Partner";
  // UPDATE (permintaan user - subtitle tanggal/bulan di tiap kolom
  // Penjualan tabel Ringkasan desktop): tanggal aktif (Daily) atau
  // "<Bulan> <Tahun>" (Full Month) - sama persis format yg dipakai label
  // period-nav di atas, cuma versi pendek "<Bulan> <Tahun>" tanpa tanggal
  // 1 nya utk mode Full Month.
  const periodColumnSubtitle = periodMode === "bulan"
    ? `as of ${fmtDayMonthShort(sortedSelectedDates[sortedSelectedDates.length - 1] || calViewMonth + "-01")}`
    : fmtDayMonthShort(entryDate);
  const hierarchyIdx = HIERARCHY.indexOf(summaryGroupBy);
  const showAllRegions = isSPM && summaryGroupBy !== "dse";
  // UPDATE (permintaan user - "pada half window atau full window itu
  // penjualan dan ar sejajar dengan pemilihan opsi tampilan partner/
  // region/branch/mc/dse"): sempat dipatok ke !isCardView (860) lalu
  // !isNarrowHeader (640), tapi user bilang di ~605px pun "harusnya
  // masih muat" digabung 1 baris - jadi dipakai breakpoint sendiri yg
  // lebih sempit (480px) khusus utk fitur gabung Tabs+toggle ini,
  // independen dari isCardView (tetap dipakai apa adanya utk render
  // tabel vs card data DSE/region) dan isNarrowHeader (dipakai apa
  // adanya utk urutan row periodnav).
  // UPDATE (permintaan user - screenshot level "DSE"/roster di layar
  // lebar: "bukannya seharusnya sudah tidak ada lagi urutan baris opsi
  // Penjualan DSE / AR DSE di urutan kedua... dia dikiri button opsi
  // Partner/Region/Area/District/DSE"): dulu digabung CUMA pas showAllRegions
  // (leaderboard) - begitu drill sampai level terakhir "dse" (roster),
  // showAllRegions jadi false dan baris gabungan ini ikut hilang, balik
  // ke Tabs underline terpisah di atas. Sekarang breadcrumb+toggle
  // (lihat kondisi render-nya di bawah) tampil di SEMUA level termasuk
  // roster, jadi baris gabungan Tabs+toggle ini juga harus ikut tampil
  // terus di semua level, bukan cuma pas showAllRegions.
  const showCombinedTabsToggle = width >= 560 && category === "dse" && (tab === "input" || tab === "ar") && isSPM;
  // UPDATE (permintaan user - "harusnya ada opsi untuk partner view dan
  // region view"): ringkasan tanpa filter apa pun sekarang bisa
  // dikelompokkan per Region (default, spt sebelumnya) ATAU per Partner,
  // dipilih lewat toggle "Region/Partner" di atas tabelnya.
  // UPDATE (permintaan user - "secara default jika dia memiliki akses ke
  // hirarki partner maka akan menampilkan partner, lalu jika salah satu
  // partner diklik, dia akan menuju ke tampilan region... begitu
  // selanjutnya... dan ini semua mengaktifkan filter sesuai yang dipilih,
  // sehingga smooth transisinya di Partner/Region/Area/District/DSE"): dulu
  // toggle Region/Partner/dst cuma ganti pengelompokan Ringkasan tanpa
  // nge-drill filter apa pun - sekarang jadi NAVIGASI HIRARKIS penuh:
  // default mulai di "partner", klik kartu/baris Ringkasan di level mana
  // pun otomatis set filter level itu KE value yang diklik SEKALIGUS
  // majuin summaryGroupBy ke level anaknya (lihat HIERARCHY/goToLevel &
  // onClick kartu Ringkasan) - jadi "DSE" (level terakhir) = full roster
  // input/edit yang sudah ada (bukan leaderboard dse terpisah), karena
  // lebih berguna utk entri data & tetap diurut dari penjualan tertinggi
  // (lihat effect sort default di bawah).
  const FILTER_SETTERS = { partner: setPartnerFilter, region: setRegionFilter, branch: setBranchFilter, mc: setMcFilter };
  // Majuin 1 level: set filter level SEKARANG ke `value` yang diklik, lalu
  // pindah ke level anaknya (dipakai onClick kartu/baris Ringkasan).
  const drillInto = (value) => runGuarded(() => {
    const lvl = HIERARCHY[hierarchyIdx];
    if (lvl === "dse") { setDseSearch(value); return; }
    FILTER_SETTERS[lvl]?.(value);
    if (hierarchyIdx < HIERARCHY.length - 1) applyGroupBy(HIERARCHY[hierarchyIdx + 1]);
  });
  // Lompat balik (breadcrumb): tampilkan daftar level `idx`, hapus filter
  // level `idx` dst (karena belum/tidak lagi dipilih), pertahankan filter
  // level2 SEBELUM `idx` (itu yg menyempitkan daftar yg ditampilkan).
  const goToLevel = (idx) => runGuarded(() => {
    for (let i = idx; i < HIERARCHY.length; i++) {
      const lvl = HIERARCHY[i];
      if (lvl === "dse") { setDseSearch(""); continue; }
      FILTER_SETTERS[lvl]?.("");
    }
    applyGroupBy(HIERARCHY[idx]);
  });
  // Breadcrumb trail: "Semua Partner" (reset total) lalu 1 chip per level
  // yang SUDAH dipilih (value filter-nya), masing2 bisa diklik utk balik
  // ke daftar anak level itu (lihat goToLevel).
  const drillBreadcrumbs = [
    { idx: 0, label: "Semua Partner", isHome: true },
    ...(partnerFilter ? [{ idx: 1, label: partnerFilter }] : []),
    ...(regionFilter ? [{ idx: 2, label: regionFilter }] : []),
    ...(branchFilter ? [{ idx: 3, label: branchFilter }] : []),
    ...(mcFilter ? [{ idx: 4, label: mcFilter }] : []),
  ];
  // Auto-scroll breadcrumb trail ke ujung kanan (crumb aktif/terakhir)
  // setiap kali path drill-down berubah, supaya di mobile crumb yang
  // sedang dipilih selalu kelihatan penuh, bukan terpotong.
  const breadcrumbScrollRef = useRef(null);
  useEffect(() => {
    const el = breadcrumbScrollRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(() => {
      el.scrollLeft = el.scrollWidth;
    });
    return () => cancelAnimationFrame(raf);
  }, [partnerFilter, regionFilter, branchFilter, mcFilter, summaryGroupBy]);
  // Level terakhir (DSE) = roster input/edit yang sudah ada, BUKAN
  // leaderboard - selalu diurutkan dari penjualan/tunggakan tertinggi
  // ("walaupun diedit atau tidak, tetap mengurutkan dari penjualan
  // tertinggi") setiap kali landing di level ini (dipanggil langsung di
  // setiap tempat yg mengubah summaryGroupBy, bukan lewat effect, supaya
  // tidak memicu cascading render).
  const applyGroupBy = (lvl) => {
    setSummaryGroupBy(lvl);
    if (lvl === "dse") setSortConfig({ key: tab === "ar" ? "ar" : "totalPenjualan", dir: "desc" });
  };
  // UPDATE (permintaan user - "dibuat tetap satu line saja untuk summary
  // di awal, dan untuk tampilkan detail dia menjadi popup saja"): di
  // layar sempit (isCardView), Ringkasan District SELALU cuma 2 kartu ringkas
  // 1 baris (Active/Vacant gabungan + Total Penjualan/Tunggakan, angka
  // format compact Jt/M) - detail lengkap (SP/Voucher/Saldo/Interview,
  // angka penuh) dibuka lewat POPUP (bottom-sheet) dari tombol "i", bukan
  // expand inline lagi. Di desktop semua kartu selalu tampil penuh (ga
  // kepengaruh state ini, popup juga ga dipakai).
  const [mcDetailOpen, setMcDetailOpen] = useState(false);
  const [heroCollapsed, setHeroCollapsed] = useState(() => (typeof window !== "undefined" ? window.innerWidth < 640 : false));
  // UPDATE (permintaan user - koreksi dari percobaan wrap-otomatis
  // sebelumnya: "maksud saya daily month dan picker datenya di row 2,
  // hanya tutup buka detail yang harus line 1"): BUKAN wrap kondisional
  // lagi (ResizeObserver dicoba sebelumnya lalu dicabut) - sekarang
  // SELALU 2 baris tetap di desktop: baris 1 = title + collapseBtn
  // (dseprod-header), baris 2 = Daily/Full Month + nav tanggal
  // (dseprod-controls-row), dipisah garis tipis permanen. Jauh lebih
  // simpel & pasti, ga ada lagi logic ukur lebar sama sekali.
  const loadRegionSummary = useCallback(async () => {
    const reqId = ++regionSummaryReqRef.current;
    setLoadingRegionSummary(true);
    try {
      // UPDATE (permintaan user - navigasi hirarkis Partner -> Region ->
      // Area -> District -> DSE): query dasar sekarang ikut disempitkan oleh
      // filter yang SUDAH aktif (persis pola cascading di loadDseAndEntries)
      // supaya mis. sesudah klik 1 Partner, Ringkasan Region yang tampil
      // CUMA region2 milik Partner itu, bukan seluruh Sumatera lagi.
      let dseQuery = supabase.from("mf_dse_database").select("dse_code, region, branch, mc, mdi, ds_name, dse_status").eq("is_revoked", false);
      if (partnerFilter) dseQuery = dseQuery.eq("mdi", partnerFilter);
      if (regionFilter) dseQuery = dseQuery.eq("region", regionFilter);
      if (branchFilter) dseQuery = dseQuery.eq("branch", branchFilter);
      if (mcFilter) dseQuery = dseQuery.eq("mc", mcFilter);
      const { data: dses, error: e1 } = await dseQuery;
      if (e1) throw e1;
      // UPDATE (permintaan user - "ubah pilihan tampilannya menjadi
      // Partner, Region, Area, District, DSE"): opsi "dse" beda sifatnya dari 4
      // lainnya - bukan rollup/grouping, tapi daftar PER-DSE individual
      // (1 "grup" = 1 DSE), kolom sama spt grouping lain, klik 1 baris
      // isi kotak search "Cari Kode DSE" (bukan set filter region/dst).
      const emptyLabelMap = { partner: "Belum Ada Partner", region: "Belum Ada Region", branch: "Belum Ada Area", mc: "Belum Ada District" };
      const emptyLabel = emptyLabelMap[summaryGroupBy] || "Belum Ada Region";
      const groupOf = {};
      const byGroup = {};
      (dses || []).forEach((r) => {
        const key = summaryGroupBy === "dse" ? r.dse_code
          : summaryGroupBy === "partner" ? (r.mdi || emptyLabel)
          : summaryGroupBy === "branch" ? (r.branch || emptyLabel)
          : summaryGroupBy === "mc" ? (r.mc || emptyLabel)
          : (r.region || emptyLabel);
        const label = summaryGroupBy === "dse" ? (r.ds_name || r.dse_code) : key;
        groupOf[r.dse_code] = key;
        // UPDATE (permintaan user - "akan menampilkan DSE Active /
        // Vacant (vacant warna merah jika ada jika 0 tetap hitam)"):
        // totalVacant ditambah persis spt pola mcSummary (lihat
        // r.dse_status === "Vacant" di useMemo mcSummary di bawah).
        if (!byGroup[key]) byGroup[key] = { key, label, totalAlokasi: 0, totalActive: 0, totalVacant: 0, qtySp: 0, nilaiSp: 0, nilaiFwa: 0, qtyVoucher: 0, nilaiVoucher: 0, nilaiSaldo: 0, tunggakan: 0, totalPiutang: 0, totalDibayar: 0, uploadSp: 0, uploadVou: 0, uploadSaldo: 0, asOfSp: 0, asOfVoucher: 0, asOfSaldo: 0 };
        byGroup[key].totalAlokasi += 1;
        const effStatus = periodMode === "tanggal" ? resolveStatusAsOf(r.dse_code, entryDate, statusEvents, r.dse_status) : r.dse_status;
        if (effStatus === "Active") byGroup[key].totalActive += 1;
        else if (effStatus === "Vacant") byGroup[key].totalVacant += 1;
      });
      const codes = (dses || []).map((r) => r.dse_code);
      if (codes.length && tab === "ar") {
        // UPDATE (permintaan user - "perbaiki untuk semua level,
        // seharusnya ada kolom total piutang, total dibayar, sisa
        // tunggakan"): grid Ringkasan di level Partner/Region/Area/District
        // cuma nampilin 1 angka "Tunggakan" (dari cache lama mf_dse_prod_ar.
        // ar_piutang, jarang akurat), ga ada breakdown Total Piutang &
        // Total Dibayar spt yg SUDAH ada di tabel per-DSE (roster, level
        // "DSE"). Bulk-fetch ar_piutang_items di sini (pola sama persis
        // `arItemsAgg` - CHUNK 500, nested payments), diagregasi per GROUP
        // (groupOf[dse_code]) bukan per dse_code - dipakai utk kolom baru
        // "Total Piutang"/"Total Dibayar"/"Sisa Tunggakan" di SEMUA level.
        const AR_CHUNK = 500;
        for (let i = 0; i < codes.length; i += AR_CHUNK) {
          const chunk = codes.slice(i, i + AR_CHUNK);
          const { data: arItems, error: eAr } = await supabase.from("ar_piutang_items")
            .select("dse_code, total, ar_piutang_payments(nominal, deleted_at)")
            .in("dse_code", chunk)
            .is("deleted_at", null);
          if (eAr) throw eAr;
          (arItems || []).forEach((it) => {
            const g = byGroup[groupOf[it.dse_code]];
            if (!g) return;
            const paid = (it.ar_piutang_payments || []).filter((p) => !p.deleted_at).reduce((s, p) => s + fRaw(p.nominal), 0);
            g.totalPiutang += fRaw(it.total);
            g.totalDibayar += paid;
          });
        }
        // BUG FIX (permintaan user - "banyak yang melaporkan piutang
        // mereka menjadi 0"): `g.tunggakan` di bawah (blok query
        // mf_dse_prod_ar) masih diisi dari kolom cache LAMA `ar_piutang`
        // yg (persis spt catatan di atas) "jarang akurat" - dicek ke DB,
        // dari 29.522 baris mf_dse_prod_ar cuma 135 yg nilainya != 0,
        // sisanya 0. Fix SORT (`rankSortValue`, lihat komentar di bawah)
        // SUDAH pindah ke sumber baru (totalPiutang-totalDibayar), tapi
        // nilai yg DITAMPILKAN di kartu leaderboard & StatTile "Sisa
        // Piutang" (r.tunggakan/mcSummary.tunggakan) kelewatan - masih
        // baca `g.tunggakan` lama, jadi kelihatan Rp 0 padahal
        // totalPiutang/totalDibayar di baris tabel yg sama sudah benar.
        // Set g.tunggakan DI SINI dari sumber yg sama persis dgn kolom
        // tabel, SEBELUM blok mf_dse_prod_ar di bawah berjalan (supaya
        // tidak ada lagi assignment lama yg menimpanya balik ke cache).
        Object.values(byGroup).forEach((g) => { g.tunggakan = g.totalPiutang - g.totalDibayar; });
      }
      let prodRowsForAsOf = [];
      if (codes.length) {
        // UPDATE (permintaan user - "bisa daily / full month"): mode Full
        // Month (isRangeMode) sekarang diakumulasi dari SEMUA tanggal
        // tercentang (sortedSelectedDates), persis logic tabel input
        // (loadDseAndEntries) - Qty/Nilai SP/Voucher/Saldo dijumlah,
        // AR/Piutang dipakai dari baris tanggal TERAKHIR per dse_code
        // (bukan dijumlah, krn dia saldo bukan nilai kumulatif).
        // "Both" -> jumlahkan IM3 + 3ID sekaligus (ga difilter per-brand);
        // kalau cuma 1 brand aktif tetap difilter spt sebelumnya.
        // BUGFIX (laporan user 2026-12-09 - "INHIL punya Ardi aja yg gak
        // cocok, kalau dijumlahin daily ditotalin 2.198.000 tapi di full
        // amount cuma 1.736.000, tanggal 30 nya gak masuk hitungan"): query
        // ini (sumber agregasi roster & mcSummary, termasuk Qty SP) SEBELUMNYA
        // ga dipaginasi - utk periode Full Month, total baris = jumlah DSE x
        // jumlah tanggal tercentang, gampang ngelewatin limit default
        // PostgREST/Supabase (1000 baris/request) begitu scope-nya 1 branch
        // penuh sebulan (cth PEKANBARU = 49 DSE x 30 hari = ~1470 baris,
        // sudah dicek nyata 1130 baris - >1000). Baris yg kepotong SELALU di
        // ujung (tanggal2 terakhir, krn di-order tanggal ascending), makanya
        // simptomnya selalu "tanggal akhir bulan ga kehitung" - utk BANYAK
        // DSE skaligus, cuma ketauan dari 1 laporan user. Dipaginasi PAGE
        // loop spt query lain yg sejenis di file ini.
        const buildProdQuery = () => {
          let q = supabase.from("mf_dse_prod_ar").select("dse_code, tanggal, qty_sp, nilai_sp, nilai_fwa, qty_voucher, nilai_voucher, nilai_saldo, ar_piutang").in("dse_code", codes);
          return isRangeMode ? q.in("tanggal", sortedSelectedDates).order("tanggal", { ascending: true }) : q.eq("tanggal", entryDate);
        };
        const PAGE_PROD2 = 1000;
        const prod = [];
        for (let from2 = 0; ; from2 += PAGE_PROD2) {
          const { data: prodPage2, error: e2 } = await buildProdQuery().range(from2, from2 + PAGE_PROD2 - 1);
          if (e2) throw e2;
          prod.push(...(prodPage2 || []));
          if (!prodPage2 || prodPage2.length < PAGE_PROD2) break;
        }
        (prod || []).forEach((p) => {
          const g = byGroup[groupOf[p.dse_code]];
          if (!g) return;
          g.qtySp += fRaw(p.qty_sp); g.nilaiSp += fRaw(p.nilai_sp); g.nilaiFwa += fRaw(p.nilai_fwa);
          g.qtyVoucher += fRaw(p.qty_voucher); g.nilaiVoucher += fRaw(p.nilai_voucher);
          g.nilaiSaldo += fRaw(p.nilai_saldo);
          // BUG FIX (lihat catatan panjang di blok fetch ar_piutang_items
          // di atas): g.tunggakan SUDAH diisi dari sumber baru yg akurat
          // (totalPiutang-totalDibayar) kalau tab === "ar" - baris cache
          // lama `p.ar_piutang` di sini TIDAK dipakai lagi (dibiarkan
          // commented sbg jejak, bukan dihapus total, krn field ini masih
          // dikirim query di atas & mungkin berguna utk debug manual).
        });
        // BARU (permintaan user - "Total Penjualan (SP+VC+Saldo) hitung
        // sampai dengan tanggal data S100 yang sudah diupload"): simpan
        // baris mentah (sudah ada `tanggal` per baris) - diagregasi ULANG
        // dgn cutoff tanggal upload di blok upload di bawah, TANPA query
        // baru ke mf_dse_prod_ar (datanya sama, cuma beda rentang tanggal).
        prodRowsForAsOf = prod || [];
      }
      // BARU (permintaan user - "jadi tetap bisa dilihat dari leaderboard
      // partner region ataupun di level dsenya, walaupun belum diupload
      // sediakan kolomnya"): agregasi total upload admin (mf_dse_admin_
      // sellin_upload, diisi lewat modal "Upload Sellin DSE" di tombol
      // header) per GROUP yg sedang ditampilkan - dipakai kolom "Sellin
      // Upload"/"Selisih" di tabel Ringkasan. Cuma relevan di tab
      // Penjualan (bukan AR/Piutang), & cuma utk periode BULAN PENUH yg
      // lagi dilihat (data upload memang snapshot kumulatif 1 bulan,
      // bukan per-tanggal).
      if (tab === "input" && periodMode === "bulan") {
        const uploadPeriod = calViewMonth.slice(0, 7);
        let anyUploadRow = false;
        let capturedAsOfUp = null;
        const UP_CHUNK = 500;
        for (let i = 0; i < codes.length; i += UP_CHUNK) {
          const chunk = codes.slice(i, i + UP_CHUNK);
          const { data: upRows, error: eUp } = await supabase
            .from("mf_dse_admin_sellin_upload")
            .select("dse_code, sellin_sp, sellin_vou, sellin_saldo, as_of_dt")
            .eq("period", uploadPeriod).eq("matched", true).in("dse_code", chunk);
          if (eUp) { console.error("gagal muat mf_dse_admin_sellin_upload:", eUp); continue; }
          (upRows || []).forEach((u) => {
            const g = byGroup[groupOf[u.dse_code]];
            if (!g) return;
            anyUploadRow = true;
            if (capturedAsOfUp == null) capturedAsOfUp = u.as_of_dt;
            g.uploadSp += fRaw(u.sellin_sp); g.uploadVou += fRaw(u.sellin_vou); g.uploadSaldo += fRaw(u.sellin_saldo);
          });
        }
        // BARU (permintaan user - "Total Penjualan (SP+VC+Saldo) hitung
        // sampai dengan tanggal data S100 yang sudah diupload, contohnya
        // as of 22 Nov 2026"): skrng sudah tau tanggal as_of upload-nya -
        // agregasi ULANG baris prod yg sama (prodRowsForAsOf) tapi cutoff
        // ke tanggal itu (bukan sampai hari ini lagi), apple-to-apple sama
        // Sell-in SP/Voucher/Saldo (S100) yg jg snapshot sampai tanggal itu.
        if (capturedAsOfUp != null) {
          const cutoffAsOf = `${uploadPeriod}-${String(capturedAsOfUp).padStart(2, "0")}`;
          prodRowsForAsOf.forEach((p) => {
            if (p.tanggal > cutoffAsOf) return;
            const g = byGroup[groupOf[p.dse_code]];
            if (!g) return;
            g.asOfSp += fRaw(p.nilai_sp); g.asOfVoucher += fRaw(p.nilai_voucher); g.asOfSaldo += fRaw(p.nilai_saldo);
          });
        }
        if (reqId === regionSummaryReqRef.current) { setSellinUploadAvailable(anyUploadRow); setSellinUploadAsOfDt(capturedAsOfUp); }
      }
      // UPDATE (permintaan user - "setiap view yang dipilih dia akan
      // menyesuaikan ke penjualan terbanyak sesuai filter yang dipilih"):
      // diurutkan dari penjualan TERBESAR (tab Penjualan: Nilai SP +
      // Voucher + Saldo) atau tunggakan TERBESAR (tab AR) - bukan alfabet
      // lagi - biar region/partner/branch/mc/dse paling tinggi langsung
      // kelihatan di atas.
      // UPDATE (permintaan user - "kita bisa pilih ada rank by Total
      // penjualan, atau penjualan SP, atau penjualan Voucher / Penjualan
      // Saldo"): tab AR tetap diurutkan dari tunggakan terbesar (ga ada
      // pilihan metric di situ), tab Penjualan sekarang ikut rankMetric
      // yg dipilih lewat RankMetricMenu di header kolom Rank.
      // FIX (permintaan user - "harusnya urutkan berdasarkan sisa
      // tunggakan", screenshot nunjukkin Area dgn Sisa Tunggakan sama
      // (Rp 1.000.000) tapi ga bersebelahan di tabel): urutan tab AR
      // dulu pakai `g.tunggakan` (cache LAMA dari mf_dse_prod_ar.
      // ar_piutang, komentar di atas sendiri udah bilang "jarang
      // akurat") - PADAHAL kolom "Sisa Tunggakan" yg beneran ditampilkan
      // di tabel ini pakai sumber BARU & akurat: totalPiutang -
      // totalDibayar (dari ar_piutang_items, lihat blok fetch di atas).
      // 2 sumber angka beda ini bikin urutan tabel ga nyambung sama
      // angka yg kelihatan di kolom Sisa Tunggakan-nya sendiri. Sekarang
      // disamakan: sort tab AR pakai sumber yg SAMA dgn yg ditampilkan.
      const rankSortValue = (g) => (tab === "ar" ? (g.totalPiutang - g.totalDibayar) : rankMetricValueOf(g, rankMetric));
      // Request lama (sudah ditimpa request lebih baru) - abaikan
      // hasilnya, jangan sentuh state sama sekali (lihat komentar
      // `regionSummaryReqRef` di atas).
      if (reqId !== regionSummaryReqRef.current) return;
      setRegionSummary(Object.values(byGroup).sort((a, b) => rankSortValue(b) - rankSortValue(a) || a.label.localeCompare(b.label)));
      // (groupOf key dipakai di atas utk match produksi per dse_code;
      // key bisa = dse_code sendiri saat summaryGroupBy === "dse")
    } catch (e) {
      if (reqId !== regionSummaryReqRef.current) return;
      showToast(e.message || "Gagal memuat ringkasan.", "error");
    } finally {
      if (reqId === regionSummaryReqRef.current) setLoadingRegionSummary(false);
    }
  }, [entryDate, summaryGroupBy, isRangeMode, sortedSelectedDates, tab, partnerFilter, regionFilter, branchFilter, mcFilter, periodMode, statusEvents, rankMetric, calViewMonth]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (showAllRegions) loadRegionSummary(); }, [showAllRegions, loadRegionSummary]);

  const loadDseAndEntries = useCallback(async () => {
    const reqId = ++dseReqRef.current;
    setLoadingDse(true);
    // FIX (lanjutan - lihat komentar di deklarasi dirtyRef/entriesRef di
    // atas): cuma aman mempertahankan draft yg belum disimpan kalau
    // KONTEKS tanggal entrinya SAMA dgn pemanggilan sebelumnya (filter
    // Region/Branch/Partner/District berubah, tapi tanggalnya tetap) -
    // kalau tanggal/mode periode-nya yg berubah, draft lama itu memang
    // milik tanggal LAIN, jadi tidak relevan dipertahankan ke tanggal baru.
    const entryContextKey = isRangeMode ? `range:${sortedSelectedDates.join(",")}` : `single:${entryDate}`;
    const preserveDirtyDrafts = lastEntryContextKeyRef.current === entryContextKey;
    lastEntryContextKeyRef.current = entryContextKey;
    const mergeWithDirtyDrafts = (freshMap) => {
      if (!preserveDirtyDrafts) return freshMap;
      const merged = { ...freshMap };
      Object.keys(dirtyRef.current).forEach((code) => {
        if (dirtyRef.current[code] && entriesRef.current[code] !== undefined) merged[code] = entriesRef.current[code];
      });
      return merged;
    };
    try {
      let q = supabase.from("mf_dse_database").select("dse_code, dse_code_3id, ds_name, mc, branch, region, mdi, is_revoked, dse_status, join_date").eq("is_revoked", false).order("dse_code", { ascending: true });
      if (isSPM) {
        // Tanpa filter apa pun -> tampilkan akumulasi dari level tertinggi
        // (semua Partner/Region/Area/District), bukan kosong.
        if (regionFilter) q = q.eq("region", regionFilter);
        if (branchFilter) q = q.eq("branch", branchFilter);
        if (partnerFilter) q = q.eq("mdi", partnerFilter);
        if (mcFilter) q = q.eq("mc", mcFilter);
      }
      // UPDATE (permintaan user - "saya sudah pilih MC nya, namun mengapa
      // tidak berubah"): dropdown District khusus Admin MC (isMPX, lihat
      // .dseprod-filterrow di atas) nge-set `mcFilter` yg SAMA dgn punya
      // SPM, tapi filter ini dulu CUMA diterapkan di query kalau `isSPM` -
      // Admin MC-nya ke-skip total (RLS udah batasin ke District dia
      // sendiri, tapi beda District MILIKNYA SENDIRI ga ikut ke-filter kalau
      // dia punya >1 District). Terapkan juga utk isMPX.
      if (isMPX && mcFilter) q = q.eq("mc", mcFilter);
      // Supabase caps a single request at 1000 rows -> paginate with
      // .range() so DSE lists past 1000 (ALL Sumatera akumulasi) aren't
      // silently truncated.
      const dses = [];
      const PAGE = 1000;
      for (let from = 0; ; from += PAGE) {
        const { data: pageData, error: eP } = await q.range(from, from + PAGE - 1);
        if (eP) throw eP;
        dses.push(...(pageData || []));
        if (!pageData || pageData.length < PAGE) break;
      }
      // Request lama (sudah ditimpa request lebih baru) - abaikan hasilnya
      // total, jangan sentuh state sama sekali (lihat komentar dseReqRef).
      if (reqId !== dseReqRef.current) return;
      setDseList(dses);

      const codes = (dses || []).map((r) => r.dse_code);
      if (codes.length) {
        // UPDATE (info-per-periode, lihat komentar di deklarasi
        // infoPeriodsByDse): muat snapshot Informasi DSE per-bulan utk
        // SEMUA dse_code yg lagi ditampilkan, dipaginasi sama spt query
        // dseList di atas (jaga2 kalau datanya udah banyak ke depannya).
        const periodRows = [];
        for (let from = 0; ; from += PAGE) {
          const { data: pageData, error: eInfoP } = await supabase
            .from("mf_dse_info_periods").select("dse_code, period, ds_name, dse_status, join_date")
            .in("dse_code", codes).order("period", { ascending: true })
            .range(from, from + PAGE - 1);
          if (eInfoP) { console.error("gagal muat mf_dse_info_periods:", eInfoP); break; }
          periodRows.push(...(pageData || []));
          if (!pageData || pageData.length < PAGE) break;
        }
        const periodsByDse = {};
        periodRows.forEach((r) => {
          (periodsByDse[r.dse_code] ||= []).push(r);
        });
        setInfoPeriodsByDse(periodsByDse);
      } else {
        setInfoPeriodsByDse({});
      }
      if (codes.length) {
        if (isRangeMode) {
          // Mode Periode: AKUMULASI tanggal-tanggal yg DICENTANG (bisa bolong,
          // tidak harus berurutan — spt filter tanggal di Excel). Qty/Nilai
          // SP/Voucher/Saldo -> dijumlahkan. AR/Piutang bukan nilai kumulatif
          // (dia saldo), jadi dipakai ar_piutang pada tanggal TERCENTANG yg
          // paling baru per dse_code+brand (bukan dijumlah).
          // BUGFIX (laporan user - "INHIL punya Ardi aja yg gak cocok, kalau
          // dijumlahin daily ditotalin 2.198.000 tapi di full amount cuma
          // 1.736.000, tanggal 30 nya gak masuk hitungan"): query ini SEBELUMNYA
          // ga dipaginasi sama sekali (beda sama query dses/periodRows di atas
          // yg udah dipaginasi pakai PAGE loop) - akibatnya kalau total baris
          // (jumlah DSE x jumlah tanggal tercentang) ngelewatin limit default
          // PostgREST/Supabase (1000 baris per request), baris PALING UJUNG
          // (tanggal2 terakhir di bulan, krn di-order tanggal ascending)
          // kepotong DIAM2 tanpa error - utk branch PEKANBARU penuh 1 bulan
          // aja udah >1130 baris (>1000), jadi tanggal 30 ilang utk BANYAK DSE
          // sekaligus, bukan cuma 1 DSE spt yg kelihatan dari 1 laporan user.
          // Dipaginasi persis spt query lain di file ini (PAGE=1000 loop).
          const PAGE_PROD = 1000;
          const prod = [];
          for (let from = 0; ; from += PAGE_PROD) {
            const { data: prodPage, error: e2 } = await supabase
              .from("mf_dse_prod_ar").select("*")
              .in("tanggal", sortedSelectedDates).in("dse_code", codes)
              .order("tanggal", { ascending: true })
              .range(from, from + PAGE_PROD - 1);
            if (e2) throw e2;
            prod.push(...(prodPage || []));
            if (!prodPage || prodPage.length < PAGE_PROD) break;
          }
          const map = {};
          const uploaderIds = new Set();
          (prod || []).forEach((r) => {
            const acc = map[r.dse_code] || {
              qty_sp: 0, nilai_sp: 0, nilai_fwa: 0, qty_saldo: 0, nilai_saldo: 0, qty_voucher: 0, nilai_voucher: 0,
              ar_piutang: 0, ar_bayar: 0, catatan: "", updated_at: r.updated_at, uploaded_at: r.uploaded_at, uploaded_by: r.uploaded_by,
            };
            acc.qty_sp += fRaw(r.qty_sp); acc.nilai_sp += fRaw(r.nilai_sp); acc.nilai_fwa += fRaw(r.nilai_fwa);
            acc.qty_saldo += fRaw(r.qty_saldo); acc.nilai_saldo += fRaw(r.nilai_saldo);
            acc.qty_voucher += fRaw(r.qty_voucher); acc.nilai_voucher += fRaw(r.nilai_voucher);
            acc.ar_bayar += fRaw(r.ar_bayar);
            acc.ar_piutang = r.ar_piutang; // selalu ditimpa -> baris terakhir (tanggal paling baru) yg menang
            acc.updated_at = r.updated_at; acc.uploaded_at = r.uploaded_at; acc.uploaded_by = r.uploaded_by;
            map[r.dse_code] = acc;
            if (r.uploaded_by) uploaderIds.add(r.uploaded_by);
          });
          // BARU (permintaan user 2026-12-09 - Total Qty SP November di
          // Full Month harus tetap kelihatan setelah refresh halaman, bukan
          // cuma pas popup-nya baru saja disimpan): khusus bulan tercentang
          // = November 2026 penuh, timpa qty_sp hasil akumulasi harian (yg
          // nilainya 0 krn data historis belum pernah isi qty per-hari)
          // dgn angka dari `mf_dse_qty_sp_monthly_override` kalau ada -
          // TIDAK pernah menimpa qty_sp yg SUDAH >0 dari data harian asli
          // (jaga2 kalau suatu saat ada yg beneran keisi per-hari).
          if (calViewMonth === "2026-11") {
            const { data: novOverrides, error: eNovQty } = await supabase
              .from("mf_dse_qty_sp_monthly_override")
              .select("dse_code, qty_sp")
              .eq("month", "2026-11")
              .in("dse_code", codes);
            if (eNovQty) {
              console.error("gagal muat mf_dse_qty_sp_monthly_override:", eNovQty);
            } else {
              (novOverrides || []).forEach((o) => {
                if (!map[o.dse_code]) return;
                if (fRaw(map[o.dse_code].qty_sp) <= 0 && fRaw(o.qty_sp) > 0) {
                  map[o.dse_code].qty_sp = fRaw(o.qty_sp);
                }
              });
            }
          }
          if (reqId !== dseReqRef.current) return;
          setEntries((prevE) => mergeWithDirtyDrafts(map));
          if (!preserveDirtyDrafts) setDirty({});
          setPrevAr({});
          if (uploaderIds.size) {
            const { data: profs } = await supabase.from("profiles").select("id, full_name").in("id", Array.from(uploaderIds));
            const pm = {};
            (profs || []).forEach((p) => { pm[p.id] = p.full_name; });
            setProfilesMap(pm);
          } else {
            setProfilesMap({});
          }
          setIdentity({});
          return;
        }

        // UPDATE (permintaan user - "saat saya melakukan filter loadinya
        // sangat lama, bagaimana kita improve kecepatannya"): 2 query di
        // bawah ini (entry hari ini & carry-forward AR sebelumnya) TIDAK
        // saling bergantung - dulu di-`await` satu-satu (serial, nambah 1
        // round-trip penuh ke Supabase per query), sekarang jalan BARENGAN
        // lewat Promise.all supaya waktu tunggunya cuma selama query yg
        // paling lambat, bukan dijumlah. Kolom yg di-select juga dipersempit
        // (dulu "*") supaya payload yg ditarik lebih kecil.
        const PROD_COLS = "dse_code, qty_sp, nilai_sp, nilai_fwa, qty_saldo, nilai_saldo, qty_voucher, nilai_voucher, ar_piutang, ar_bayar, catatan, updated_at, uploaded_at, uploaded_by";
        const [
          { data: prod, error: e2 },
          { data: prev, error: e3 },
        ] = await Promise.all([
          supabase.from("mf_dse_prod_ar").select(PROD_COLS).eq("tanggal", entryDate).in("dse_code", codes),
          // Carry-forward: ambil ar_piutang terakhir SEBELUM entryDate per
          // dse_code, utk ditampilkan sbg "Utang Saat Ini" (read-only) di
          // ArPiutangInput.
          supabase
            .from("mf_dse_prod_ar")
            .select("dse_code, ar_piutang, tanggal")
            .lt("tanggal", entryDate)
            .in("dse_code", codes)
            .order("tanggal", { ascending: false })
            .limit(5000),
        ]);
        if (e2) throw e2;
        if (e3) throw e3;
        if (reqId !== dseReqRef.current) return;
        const map = {};
        const uploaderIds = new Set();
        (prod || []).forEach((r) => {
          map[r.dse_code] = {
            qty_sp: r.qty_sp, nilai_sp: r.nilai_sp, nilai_fwa: r.nilai_fwa, qty_saldo: r.qty_saldo, nilai_saldo: r.nilai_saldo,
            qty_voucher: r.qty_voucher, nilai_voucher: r.nilai_voucher,
            ar_piutang: r.ar_piutang, ar_bayar: r.ar_bayar || 0, catatan: r.catatan || "",
            updated_at: r.updated_at, uploaded_at: r.uploaded_at, uploaded_by: r.uploaded_by,
          };
          if (r.uploaded_by) uploaderIds.add(r.uploaded_by);
        });
        setEntries(mergeWithDirtyDrafts(map));

        const prevMap = {};
        (prev || []).forEach((r) => {
          if (!(r.dse_code in prevMap)) prevMap[r.dse_code] = fRaw(r.ar_piutang);
        });
        setPrevAr(prevMap);

        if (uploaderIds.size) {
          const { data: profs } = await supabase.from("profiles").select("id, full_name").in("id", Array.from(uploaderIds));
          const pm = {};
          (profs || []).forEach((p) => { pm[p.id] = p.full_name; });
          setProfilesMap(pm);
        } else {
          setProfilesMap({});
        }
      } else {
        if (reqId !== dseReqRef.current) return;
        setEntries((preserveDirtyDrafts && Object.keys(dirtyRef.current).length) ? mergeWithDirtyDrafts({}) : {});
        setPrevAr({});
        setProfilesMap({});
      }
      if (reqId !== dseReqRef.current) return;
      setIdentity({});
      if (!preserveDirtyDrafts) setDirty({});
    } catch (e) {
      if (reqId !== dseReqRef.current) return;
      showToast(e.message || "Gagal memuat daftar DSE.", "error");
    } finally {
      if (reqId === dseReqRef.current) setLoadingDse(false);
    }
  }, [isSPM, isMPX, regionFilter, branchFilter, partnerFilter, mcFilter, entryDate, isRangeMode, sortedSelectedDates]);

  useEffect(() => { loadDseAndEntries(); }, [loadDseAndEntries]);

  // BARU (permintaan user - "dan ini sampai ke level DSE ya"): fetch
  // terpisah (bukan bagian loadDseAndEntries - sengaja diisolasi spy ga
  // nambah resiko ke fungsi yg sudah sangat kompleks itu) utk ambil data
  // upload sellin per-DSE utk roster yg lagi tampil. Cuma jalan di tab
  // Penjualan + mode Full Month (data upload = snapshot MTD, ga relevan
  // dibanding ke 1 hari Daily - sama kayak gate di tabel Ringkasan).
  useEffect(() => {
    if (!isSPM || tab !== "input" || periodMode !== "bulan" || !dseList.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset saat syarat tidak terpenuhi, bukan loop
      setSellinUploadByDseCode({});
      setSellinUploadRosterAvailable(false);
      setSellinUploadRosterAsOfDt(null);
      setSellinAppAsOfByDseCode({});
      setSellinAppAsOfSpByDseCode({});
      setSellinAppAsOfVouByDseCode({});
      setSellinAppAsOfSaldoByDseCode({});
      return;
    }
    let cancelled = false;
    (async () => {
      const uploadPeriod = calViewMonth.slice(0, 7);
      const codes = dseList.map((d) => d.dse_code);
      const map = {};
      let anyRow = false;
      let capturedAsOf = null;
      const UP_CHUNK = 500;
      for (let i = 0; i < codes.length; i += UP_CHUNK) {
        const chunk = codes.slice(i, i + UP_CHUNK);
        const { data: upRows, error: eUp } = await supabase
          .from("mf_dse_admin_sellin_upload")
          .select("dse_code, sellin_sp, sellin_vou, sellin_saldo, as_of_dt")
          .eq("period", uploadPeriod).eq("matched", true).in("dse_code", chunk);
        if (eUp) { console.error("gagal muat mf_dse_admin_sellin_upload (level DSE):", eUp); continue; }
        (upRows || []).forEach((u) => {
          anyRow = true;
          if (capturedAsOf == null) capturedAsOf = u.as_of_dt;
          map[u.dse_code] = { sellin_sp: u.sellin_sp, sellin_vou: u.sellin_vou, sellin_saldo: u.sellin_saldo };
        });
      }
      let appAsOfMap = {};
      let appAsOfSpMap = {};
      let appAsOfVouMap = {};
      let appAsOfSaldoMap = {};
      if (capturedAsOf != null) {
        const startISO = `${uploadPeriod}-01`;
        const endISO = `${uploadPeriod}-${String(capturedAsOf).padStart(2, "0")}`;
        // Query per-tanggal + paralel (fetchProdArPaged) - bukan gte/lte
        // lebar langsung, supaya tidak kena statement timeout gara2
        // biaya evaluasi RLS yg membengkak di range tanggal lebar.
        const arRows = await fetchProdArPaged(codes, datesBetween(startISO, endISO), "dse_code, nilai_sp, nilai_voucher, nilai_saldo");
        (arRows || []).forEach((p) => {
          const sp = fRaw(p.nilai_sp), vou = fRaw(p.nilai_voucher), sal = fRaw(p.nilai_saldo);
          appAsOfMap[p.dse_code] = (appAsOfMap[p.dse_code] || 0) + sp + vou + sal;
          appAsOfSpMap[p.dse_code] = (appAsOfSpMap[p.dse_code] || 0) + sp;
          appAsOfVouMap[p.dse_code] = (appAsOfVouMap[p.dse_code] || 0) + vou;
          appAsOfSaldoMap[p.dse_code] = (appAsOfSaldoMap[p.dse_code] || 0) + sal;
        });
      }
      if (cancelled) return;
      setSellinUploadByDseCode(map);
      setSellinUploadRosterAvailable(anyRow);
      setSellinUploadRosterAsOfDt(capturedAsOf);
      setSellinAppAsOfByDseCode(appAsOfMap);
      setSellinAppAsOfSpByDseCode(appAsOfSpMap);
      setSellinAppAsOfVouByDseCode(appAsOfVouMap);
      setSellinAppAsOfSaldoByDseCode(appAsOfSaldoMap);
    })();
    return () => { cancelled = true; };
  }, [isSPM, tab, periodMode, calViewMonth, dseList]);

  // Bulk-load ar_piutang_items utk SEMUA dse_code yg lagi tampil, khusus
  // tab AR - dipakai cuma utk opsi/filter checklist kolom Total Piutang/
  // Total Dibayar/Status/Jatuh Tempo/Keterangan (lihat `arItemsAgg` di
  // atas). Query & agregasinya terpisah dari ArPiutangInput (yg tetap
  // fetch sendiri per-baris utk nilai yg ditampilkan di tabel) supaya
  // logic modal/list/edit piutang itu ga disentuh.
  useEffect(() => {
    if (tab !== "ar" || !dseList.length) { setArItemsAgg({}); return; }
    let cancelled = false;
    (async () => {
      const codes = dseList.map((r) => r.dse_code);
      const agg = {};
      const CHUNK = 500;
      try {
        for (let i = 0; i < codes.length; i += CHUNK) {
          const chunk = codes.slice(i, i + CHUNK);
          const { data, error } = await supabase.from("ar_piutang_items")
            .select("dse_code, total, jatuh_tempo, tanggal_transaksi, catatan, ar_piutang_payments(nominal, deleted_at)")
            .in("dse_code", chunk)
            .is("deleted_at", null);
          if (error) throw error;
          (data || []).forEach((it) => {
            const a = agg[it.dse_code] || { totalPiutang: 0, totalDibayar: 0, unpaid: [] };
            const total = fRaw(it.total);
            const paid = (it.ar_piutang_payments || []).filter((p) => !p.deleted_at).reduce((s, p) => s + fRaw(p.nominal), 0);
            a.totalPiutang += total;
            a.totalDibayar += paid;
            if (paid < total) a.unpaid.push({ jatuh_tempo: it.jatuh_tempo, catatan: it.catatan });
            agg[it.dse_code] = a;
          });
        }
      } catch {
        // Gagal diam-diam - filter kolom2 ini sekadar bantuan, data utama
        // tabel (ArPiutangInput per-baris) tetap jalan seperti biasa.
      }
      if (cancelled) return;
      const out = {};
      Object.keys(agg).forEach((code) => {
        const a = agg[code];
        const nearest = a.unpaid.filter((u) => u.jatuh_tempo).sort((x, y) => new Date(x.jatuh_tempo) - new Date(y.jatuh_tempo))[0] || null;
        out[code] = {
          totalPiutang: a.totalPiutang, totalDibayar: a.totalDibayar,
          lunas: a.unpaid.length === 0,
          jatuhTempo: nearest?.jatuh_tempo || "",
          keterangan: nearest?.catatan || "",
        };
      });
      setArItemsAgg(out);
    })();
    return () => { cancelled = true; };
  }, [tab, dseList]);

  // Warn before closing/reloading the tab while there are unsaved edits.
  useEffect(() => {
    const anyDirty = Object.values(dirty).some(Boolean);
    if (!anyDirty) return;
    const handler = (e) => { e.preventDefault(); e.returnValue = ""; return ""; };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const handleEntryChange = (code, val) => {
    setEntries((prev) => ({ ...prev, [code]: val }));
    setDirty((prev) => ({ ...prev, [code]: true }));
  };
  const handleIdentityChange = (code, field, val) => {
    setIdentity((prev) => ({ ...prev, [code]: { ...prev[code], [field]: val } }));
    setDirty((prev) => ({ ...prev, [code]: true }));
  };

  // UPDATE (permintaan user - popup "Ganti Nama"/"Isi Nama" & konfirmasi
  // Vacant): kedua flow itu perlu nyimpen identitas (ds_name/join_date/
  // dse_status) seketika itu juga TANPA nunggu 1 siklus render ganjil -
  // kalau cuma panggil onIdentityChange() lalu LANGSUNG onSave() di baris
  // berikutnya, onSave yg dipanggil masih nutup (closure) state `identity`
  // dari render SAAT INI (setIdentity async, belum ke-apply), jadi field
  // yg baru ditandai (mis. dse_status "Vacant") malah KELEWAT di payload.
  // Makanya handleSaveDse skrg terima `overridePatch` opsional - di-merge
  // LANGSUNG ke idEdit di sini (bukan lewat state), jadi payload PASTI
  // ikut nilai terbaru walau onIdentityChange() blm sempat ke-apply.
  // UPDATE (permintaan user - Informasi DSE bisa diedit di Full Month
  // Oktober dst.): `opts.identityOnly` dipakai tombol Simpan KHUSUS tab
  // Informasi DSE di Full Month pre-November (lihat infoBody) - SENGAJA
  // skip blok upsert mf_dse_prod_ar di bawah. Di Full Month, `entryDate`
  // cuma representasi "tanggal 1" placeholder (BUKAN hari sungguhan yg
  // boleh ditulis sbg 1 baris entri harian) - kalau blok upsert itu ttp
  // jalan pas nyimpen identitas doang dari Full Month, bisa kebikin baris
  // mf_dse_prod_ar palsu di tanggal 1 tiap bulan terisi nilai agregat yg
  // salah. Simpan Daily (Nov dst, entryDate = hari sungguhan) TETAP lewat
  // jalur biasa (opts kosong), ga kena skip ini.
  useEffect(() => {
    if (!dseSaveSuccess) return;
    const id = setTimeout(() => setDseSaveSuccess(null), 2600);
    return () => clearTimeout(id);
  }, [dseSaveSuccess]);

  const handleSaveDse = async (code, overridePatch, opts = {}) => {
    setSavingCode(code);
    try {
      const dse = dseList.find((x) => x.dse_code === code);
      const idEdit = overridePatch ? { ...identity[code], ...overridePatch } : identity[code];
      let hasInfoChange = false;
      if (idEdit && (idEdit.ds_name !== undefined || idEdit.mc !== undefined || idEdit.dse_status !== undefined || idEdit.join_date !== undefined)) {
        // UPDATE (permintaan user - "khusus bulan oktober perbaiki total
        // dia bisa diedit di full month" + "jika november sudah diisi
        // datanya, periode oktober diisi ga akan mengubah data informasi
        // dse bulan november"): Nama/Status/Join Date sekarang DISIMPAN
        // SEBAGAI SNAPSHOT PER BULAN (mf_dse_info_periods, key dse_code+
        // period "YYYY-MM" = bulan yg LAGI DIBUKA, dari entryDate) -
        // bukan langsung timpa 1 baris "current" doang spt dulu. MC
        // (penempatan kerja) TETAP langsung ke mf_dse_database apa
        // adanya - itu bukan konsep historis per-bulan.
        if (idEdit.mc !== undefined && idEdit.mc !== dse?.mc) {
          const { error: eMc } = await supabase.from("mf_dse_database").update({ mc: idEdit.mc }).eq("dse_code", code);
          if (eMc) throw eMc;
        }
        hasInfoChange = idEdit.ds_name !== undefined || idEdit.dse_status !== undefined || idEdit.join_date !== undefined;
        if (hasInfoChange) {
          const period = entryDate.slice(0, 7);
          const resolved = resolveInfoAsOf(code, period, infoPeriodsByDse, dse);
          const periodPayload = {
            dse_code: code, period,
            mc: (idEdit.mc !== undefined ? idEdit.mc : dse?.mc) || null,
            branch: dse?.branch || null,
            ds_name: (idEdit.ds_name !== undefined ? idEdit.ds_name : resolved.ds_name) || null,
            dse_status: (idEdit.dse_status !== undefined ? idEdit.dse_status : resolved.dse_status) || null,
            join_date: (idEdit.join_date !== undefined ? idEdit.join_date : resolved.join_date) || null,
            updated_by: profile?.id || null,
            updated_by_name: profile?.full_name || null,
            updated_at: new Date().toISOString(),
          };
          const { error: ePeriod } = await supabase.from("mf_dse_info_periods").upsert([periodPayload], { onConflict: "dse_code,period" });
          if (ePeriod) throw ePeriod;
          // Period PALING BARU yg SUDAH py snapshot SEBELUM save ini -
          // cuma kalau period yg baru disimpan >= itu (termasuk kalau
          // belum py snapshot sama sekali), baris LIVE mf_dse_database
          // ikut disinkronkan, biar bagian lain app yg masih pakai nilai
          // "current" (di luar Full Month) tetap akurat. Kalau ini
          // backdated-fill (period < yg paling baru, mis. isi Oktober
          // padahal November udah py data) -> mf_dse_database JANGAN
          // disentuh sama sekali, persis spt yg diminta user.
          const priorRows = infoPeriodsByDse[code] || [];
          const priorLatest = priorRows.reduce((max, r) => (!max || r.period > max ? r.period : max), null);
          const isLatestOrOnly = !priorLatest || period >= priorLatest;
          if (isLatestOrOnly) {
            // FIX (temuan user - "ketracking dengan baik kan kapan dia
            // vacant kapan dia active di database?" -> ternyata TIDAK:
            // livePayload DULU cuma diisi kalau field itu beda dari NILAI
            // `dse` yg di-closure di awal handleSaveDse - kalau closure itu
            // sendiri sudah basi (mis. 2 save beruntun dalam waktu
            // berdekatan, atau dseList blm sempat refetch), perbandingan
            // bisa "ketipu" nganggep ga ada perubahan padahal kolom live
            // sebenarnya BEDA dari snapshot period yg baru disimpan ->
            // kolom live nyangkut status lama SELAMANYA tanpa ada tanda
            // apa pun (persis kasus ACEHBESA2102: snapshot period sudah
            // "Active", kolom live nyangkut "Vacant"). Sekarang SELALU
            // tulis ulang ds_name/dse_status/join_date ke mf_dse_database
            // persis sama dgn periodPayload tiap kali ini period
            // terbaru/satu2nya - independen dari nilai `dse` yg di-closure,
            // supaya kolom live dijamin 100% konsisten dgn snapshot period
            // terbaru setiap kali simpan (trigger history pun jadi selalu
            // ikut nyatet tiap transisi status, ga ada lagi yg "bolong").
            const livePayload = {
              ds_name: periodPayload.ds_name,
              dse_status: periodPayload.dse_status,
              join_date: periodPayload.join_date,
            };
            const { error: eLive } = await supabase.from("mf_dse_database").update(livePayload).eq("dse_code", code);
            if (eLive) throw eLive;
            // UPDATE (status per tanggal): refresh index riwayat status
            // (statusEvents) biar counting Active/Vacant di Ringkasan
            // langsung akurat tanpa perlu reload halaman - trigger DB
            // sudah nyatet baris history-nya duluan (synchronous, dalam
            // transaksi UPDATE yg sama). Dipanggil tiap kali (bukan cuma
            // kalau status berubah) krn sekarang livePayload SELALU
            // ditulis - murah & aman dipanggil berulang.
            loadStatusEvents();
          }
          setInfoPeriodsByDse((prev) => {
            const rows = (prev[code] || []).filter((r) => r.period !== period);
            rows.push({ period, ds_name: periodPayload.ds_name, dse_status: periodPayload.dse_status, join_date: periodPayload.join_date });
            rows.sort((a, b) => (a.period < b.period ? -1 : a.period > b.period ? 1 : 0));
            return { ...prev, [code]: rows };
          });
        }
      }

      let savedMoney = false;
      if (!opts.identityOnly) {
        const e = entries[code];
        if (e) {
          // BARU (permintaan user - "untuk dse prod desember khusus untuk
          // sp, tambahkan inputan qty juga jadi jika amountnya diisi maka
          // qty juga mandatory diisi"): blok simpan (baik 1 DSE maupun
          // Simpan Semua - keduanya lewat handleSaveDse ini) kalau Nilai
          // SP diisi tapi Qty SP belum, KHUSUS tanggal entri >= Desember
          // 2026 (lihat QTY_SP_MANDATORY_START_DATE). Dilempar sbg Error
          // biasa supaya ketangkap try/catch handleSaveDse yg udah ada &
          // tampil lewat jalur error yg sudah ada (showToast/errMsg
          // pemanggil), bukan silent-skip.
          if (entryDate >= QTY_SP_MANDATORY_START_DATE && fRaw(e.nilai_sp) > 0 && fRaw(e.qty_sp) <= 0) {
            throw new Error(`Qty SP wajib diisi (${code}) karena Nilai SP sudah diisi - berlaku mulai periode Desember 2026.`);
          }
          const row = {
            tanggal: entryDate, dse_code: code,
            mc: (idEdit?.mc ?? dse?.mc) || null,
            qty_sp: fRaw(e.qty_sp), nilai_sp: fRaw(e.nilai_sp), nilai_fwa: fRaw(e.nilai_fwa),
            qty_saldo: fRaw(e.qty_saldo), nilai_saldo: fRaw(e.nilai_saldo),
            qty_voucher: fRaw(e.qty_voucher), nilai_voucher: fRaw(e.nilai_voucher),
            ar_piutang: fRaw(e.ar_piutang), ar_bayar: fRaw(e.ar_bayar), catatan: e.catatan || null,
            uploaded_by: profile?.id || null,
          };
          const { error } = await supabase.from("mf_dse_prod_ar").upsert([row], { onConflict: "tanggal,dse_code" });
          if (error) throw error;
          savedMoney = true;
        }
      }
      setDirty((prev) => ({ ...prev, [code]: false }));
      const dseIdLabel = dse?.dse_code_3id
        ? `${code} / ${dse.dse_code_3id}`
        : code;
      showToast(`Data DSE ${dseIdLabel} tersimpan.`, "ok");
      // UPDATE (animasi sukses ala Promotor Tracking System): cuma dipicu
      // utk simpan SATU DSE langsung (bukan lewat handleSaveAllDirty yg
      // bisa nyimpen banyak DSE sekaligus saat guard dialog "Simpan &
      // Lanjutkan" - itu tetap pakai toast biasa, ga perlu overlay full-
      // screen berulang-ulang per DSE dalam 1 aksi).
      // UPDATE (permintaan user - "perbaiki tampilan ini agar menjadi
      // lebih bagus dan informatif"): overlay dulu cuma kasih ID+tanggal
      // mentah (IM3/3ID digabung 1 baris sempit jadi kepotong 2 baris
      // berantakan, badge District juga ngepas kepotong) - sekarang
      // dikirim data lebih kaya (dse_code & dse_code_3id TERPISAH biar
      // masing2 dirender sbg chip sendiri yg jelas labelnya, district,
      // RINGKASAN APA AJA YG BARU DISIMPAN [Informasi DSE / Penjualan],
      // & periode aktif [Daily/Full Month]) - overlay-nya sendiri
      // dirombak (lihat JSX overlay) biar semua info ini kebaca rapi.
      if (!opts.silentSuccessAnim) {
        const savedParts = [];
        if (hasInfoChange) savedParts.push("Informasi DSE");
        if (savedMoney) savedParts.push("Penjualan");
        setDseSaveSuccess({
          code, code3id: dse?.dse_code_3id || null, label: dseIdLabel,
          mc: dse?.mc || null, branch: dse?.branch || null,
          savedParts, periodLabel: periodColumnSubtitle,
          periodMode, at: new Date().toISOString(),
        });
        playDseSuccessTone();
      }
      return true;
    } catch (e) {
      showToast(e.message || "Gagal menyimpan.", "error");
      logAppError({ module: "DSE_ProdAR", action: "handleSaveDse", refCode: code, refDate: entryDate, context: { opts }, error: e, profile });
      return false;
    } finally {
      setSavingCode(null);
    }
  };

  const handleSaveAllDirty = async () => {
    const codes = Object.keys(dirty).filter((c) => dirty[c]);
    const results = [];
    // FIX (2026-12-09 - laporan user: "pekanbaru pakai email sama utk semua
    // mc, saat mengisi qty sp dia kembali muncul utk penjualan tanggal 1
    // nya"): handleSaveAllDirty ("Simpan Semua") KELEWAT dari fix identityOnly
    // yg sudah dipasang di 7 tombol Simpan individual lain - loop ini manggil
    // handleSaveDse TANPA identityOnly, jadi di Full Month (periodMode==="bulan")
    // tetap nulis blok upsert mf_dse_prod_ar (lihat komentar di handleSaveDse)
    // yg bikin baris palsu "tanggal 1" terisi nilai agregat bulanan lagi -
    // sama persis gejalanya dgn bug asli, cuma triggernya "Simpan Semua"
    // bukan Simpan per-DSE.
    for (const c of codes) results.push(await handleSaveDse(c, undefined, { silentSuccessAnim: true, identityOnly: periodMode === "bulan" })); // eslint-disable-line no-await-in-loop
    const failCount = results.filter((r) => r === false).length;
    if (failCount === 0 && codes.length > 0) {
      showToast(`Semua perubahan tersimpan dengan aman (${codes.length} DSE).`, "ok");
    } else if (failCount > 0) {
      showToast(`${codes.length - failCount} dari ${codes.length} DSE tersimpan. ${failCount} gagal, silakan coba lagi.`, "error");
    }
    return failCount === 0;
  };

  // --- Unsaved-changes guard: any action that would discard in-progress edits
  // (switching tab, changing region/branch/partner/District/brand filters, or
  // changing the period) must first confirm Save or Discard with the user.
  const [pendingGuardedAction, setPendingGuardedAction] = useState(null); // () => void
  const runGuarded = (action) => {
    if (Object.values(dirty).some(Boolean)) {
      setPendingGuardedAction(() => action);
    } else {
      action();
    }
  };
  const discardAllDirty = () => {
    setDirty({});
    setEntries({});
    setIdentity({});
    loadDseAndEntries();
  };
  const handleConfirmSave = async () => {
    const action = pendingGuardedAction;
    const ok = await handleSaveAllDirty();
    if (ok) {
      setPendingGuardedAction(null);
      if (action) action();
    }
  };
  const handleConfirmDiscard = () => {
    const action = pendingGuardedAction;
    discardAllDirty();
    setPendingGuardedAction(null);
    if (action) action();
  };

  // Enrich dulu (nilai yg LAGI TAMPIL, termasuk editan blm tersimpan,
  // dijumlahkan lintas activeBrands kalau mode IOH - match persis logic
  // mcSummary/stat tile) - dipakai bareng utk bangun opsi checklist tiap
  // ExcelFilter (Select All dari nilai yg BENERAN ada di data) & utk filter
  // + sort (Asc/Desc) itu sendiri.
  const enrichedDse = useMemo(() => dseList.map((r) => {
    const namaVal = identity[r.dse_code]?.ds_name ?? r.ds_name ?? "";
    const statusVal = identity[r.dse_code]?.dse_status ?? r.dse_status ?? "";
    const joinVal = identity[r.dse_code]?.join_date ?? r.join_date ?? "";
    const partnerVal = r.mdi ?? "";
    const regionVal = r.region ?? "";
    const branchVal = r.branch ?? "";
    // UPDATE (permintaan user - "untuk kolom partner region branch dan mc
    // ada opsi untuk hide column"): District dulu CUMA ada di dalam popup detail
    // (skrg disembunyikan, lihat SHOW_STRUCTURAL_DETAIL_TOGGLE) - ga
    // pernah jadi kolom tabel sendiri. Ditambah sbg kolom ke-4 yg bisa
    // di-filter/sort/hide, konsisten sama Partner/Region/Area.
    const mcVal = r.mc ?? "";
    const e = entries[r.dse_code];
    const qtySp = fRaw(e?.qty_sp);
    const nilaiSp = fRaw(e?.nilai_sp);
    const nilaiFwa = fRaw(e?.nilai_fwa);
    const nilaiVoucher = fRaw(e?.nilai_voucher);
    const nilaiSaldo = fRaw(e?.nilai_saldo);
    const catatanAll = (e?.catatan || "").trim();
    const ar = fRaw(prevAr[r.dse_code]);
    const totalPenjualan = nilaiSp + nilaiFwa + nilaiVoucher + nilaiSaldo;
    const agg = arItemsAgg[r.dse_code];
    const totalPiutangVal = agg ? agg.totalPiutang : 0;
    const totalDibayarVal = agg ? agg.totalDibayar : 0;
    const arStatusVal = agg ? (agg.lunas ? "lunas" : "belum_lunas") : "lunas";
    const jatuhTempoVal = agg?.jatuhTempo || "";
    const arKeteranganVal = agg?.keterangan || "";
    // UPDATE (permintaan user - "disini akan ada dropdown lagi per
    // statusnya jadi kita bisa tracking berapa saja angka angkanya"):
    // umur status (hari) per baris, sumbernya sama persis dgn badge umur
    // di pill Status (statusAgeInfo) - dipakai utk opsi sub-filter umur
    // per status di header kolom Status (lihat ageOptionsByStatus).
    const ageDaysVal = statusAgeInfo(r.dse_code, statusVal, statusEvents, joinVal)?.days ?? null;
    // BARU (permintaan user - "tetap bisa difilter seperti kolom lain"):
    // SAMA PERSIS formula yg dipakai <td> DseInputRow (sellinUploadAvailable
    // -> pakai total yg dibatasi sampai as_of upload, fallback bulan
    // penuh kalau belum ada upload) - diulang di sini supaya bisa masuk
    // pipeline colOptions/filter/sort, bukan cuma ditampilkan di tabel.
    const sellinUploadRow = sellinUploadByDseCode[r.dse_code];
    const totalExclFwaFull = nilaiSp + nilaiVoucher + nilaiSaldo;
    const totalPenjualanExclFwa = sellinUploadRosterAvailable ? (sellinAppAsOfByDseCode[r.dse_code] ?? 0) : totalExclFwaFull;
    const sellinSp = sellinUploadRow ? fRaw(sellinUploadRow.sellin_sp) : 0;
    const sellinVou = sellinUploadRow ? fRaw(sellinUploadRow.sellin_vou) : 0;
    const sellinSaldo = sellinUploadRow ? fRaw(sellinUploadRow.sellin_saldo) : 0;
    const totalOsa = sellinUploadRow ? (sellinSp + sellinVou + sellinSaldo) : 0;
    const selisihSellin = sellinUploadRow ? (totalPenjualanExclFwa - totalOsa) : 0;
    return { r, namaVal, statusVal, joinVal, partnerVal, regionVal, branchVal, mcVal, qtySp, nilaiSp, nilaiFwa, nilaiVoucher, nilaiSaldo, totalPenjualan, ar, catatanAll, totalPiutangVal, totalDibayarVal, arStatusVal, jatuhTempoVal, arKeteranganVal, ageDaysVal, totalPenjualanExclFwa, sellinSp, sellinVou, sellinSaldo, totalOsa, selisihSellin };
  }), [dseList, identity, entries, prevAr, arItemsAgg, statusEvents, sellinUploadByDseCode, sellinUploadRosterAvailable, sellinAppAsOfByDseCode]);

  // Opsi checklist tiap kolom (distinct values dari enrichedDse saat ini).
  const colOptions = useMemo(() => {
    const uniq = (vals, fmt) => [...new Set(vals)].sort((a, b) => (a > b ? 1 : a < b ? -1 : 0))
      .map((v) => ({ value: v, label: fmt ? fmt(v) : (v === "" ? "— Kosong —" : String(v)) }));
    return {
      id: uniq(enrichedDse.map((x) => x.r.dse_code))
        .map((o) => {
          const match = enrichedDse.find((x) => x.r.dse_code === o.value);
          const id3id = match?.r?.dse_code_3id;
          return id3id ? { ...o, label: `${o.label} / ${id3id}` } : o;
        }),
      partner: uniq(enrichedDse.map((x) => x.partnerVal)),
      region: uniq(enrichedDse.map((x) => x.regionVal)),
      branch: uniq(enrichedDse.map((x) => x.branchVal)),
      mc: uniq(enrichedDse.map((x) => x.mcVal)),
      nama: uniq(enrichedDse.map((x) => x.namaVal)),
      status: STATUS_OPTIONS.map((s) => ({ value: s.v, label: s.label })),
      join: uniq(enrichedDse.map((x) => x.joinVal), (v) => (v ? fmtLongDate(v) : "— Kosong —")),
      totalSp: uniq(enrichedDse.map((x) => x.nilaiSp), (v) => `Rp ${fmtID(v)}`),
      totalFwa: uniq(enrichedDse.map((x) => x.nilaiFwa), (v) => `Rp ${fmtID(v)}`),
      totalVoucher: uniq(enrichedDse.map((x) => x.nilaiVoucher), (v) => `Rp ${fmtID(v)}`),
      saldo: uniq(enrichedDse.map((x) => x.nilaiSaldo), (v) => `Rp ${fmtID(v)}`),
      totalPenjualan: uniq(enrichedDse.map((x) => x.totalPenjualan), (v) => `Rp ${fmtID(v)}`),
      ar: uniq(enrichedDse.map((x) => x.ar), (v) => `Rp ${fmtID(v)}`),
      catatan: uniq(enrichedDse.map((x) => x.catatanAll)),
      totalPiutang: uniq(enrichedDse.map((x) => x.totalPiutangVal), (v) => `Rp ${fmtID(v)}`),
      totalDibayar: uniq(enrichedDse.map((x) => x.totalDibayarVal), (v) => `Rp ${fmtID(v)}`),
      arStatus: [{ value: "lunas", label: "Lunas" }, { value: "belum_lunas", label: "Belum Lunas" }],
      jatuhTempo: uniq(enrichedDse.map((x) => x.jatuhTempoVal), (v) => (v ? fmtDayMonth(v) : "— Kosong —")),
      arKeterangan: uniq(enrichedDse.map((x) => x.arKeteranganVal)),
      totalPenjualanExclFwa: uniq(enrichedDse.map((x) => x.totalPenjualanExclFwa), (v) => `Rp ${fmtID(v)}`),
      sellinSp: uniq(enrichedDse.map((x) => x.sellinSp), (v) => `Rp ${fmtID(v)}`),
      sellinVou: uniq(enrichedDse.map((x) => x.sellinVou), (v) => `Rp ${fmtID(v)}`),
      sellinSaldo: uniq(enrichedDse.map((x) => x.sellinSaldo), (v) => `Rp ${fmtID(v)}`),
      totalOsa: uniq(enrichedDse.map((x) => x.totalOsa), (v) => `Rp ${fmtID(v)}`),
      selisihSellin: uniq(enrichedDse.map((x) => x.selisihSellin), (v) => `Rp ${fmtID(v)}`),
    };
  }, [enrichedDse]);

  // UPDATE (permintaan user - nested dropdown "umur" per baris status di
  // StatusAgeFilterMenu): daftar nilai umur (hari) yg BENERAN ada di data
  // saat ini, per status (Active/Vacant/OJT) - "Belum diisi" ga relevan
  // (ga ada tanggal acuan). Dikelompokkan + dihitung jumlah DSE per nilai
  // umur biar user bisa lihat sebarannya sebelum milih.
  const ageOptionsByStatus = useMemo(() => {
    const m = {};
    for (const s of STATUS_OPTIONS) {
      if (!s.v) continue;
      const counts = {};
      for (const x of enrichedDse) {
        if (x.statusVal !== s.v || x.ageDaysVal == null) continue;
        counts[x.ageDaysVal] = (counts[x.ageDaysVal] || 0) + 1;
      }
      m[s.v] = Object.keys(counts).map(Number).sort((a, b) => a - b).map((days) => ({ days, count: counts[days] }));
    }
    return m;
  }, [enrichedDse]);
  // Pecah token "status|hari" dari colFilters.statusAge jadi map per
  // status -> daftar hari yg dipilih, biar gampang dicek di filteredDseList.
  const statusAgeByStatus = useMemo(() => {
    const m = {};
    for (const tok of colFilters.statusAge) {
      const idx = tok.lastIndexOf("|");
      if (idx < 0) continue;
      const st = tok.slice(0, idx);
      const d = Number(tok.slice(idx + 1));
      (m[st] || (m[st] = [])).push(d);
    }
    return m;
  }, [colFilters.statusAge]);

  // UPDATE (bugfix - audit user: "mengapa summary card nya tidak
  // mengikuti filter yang aktif" - screenshot filter kolom District
  // "MC-INDRALAYA" aktif (badge merah "1"), tapi StatTiles di atas masih
  // nampilin total KESELURUHAN district, bukan cuma yg difilter):
  // dipisah jadi 2 tahap - `columnFilteredDse` (SEMUA colFilters, TANPA
  // dseSearch) dipakai bareng oleh `filteredDseList` (tabel - nambahin
  // dseSearch+sort di atasnya) MAUPUN `mcSummary` (StatTiles) di bawah,
  // supaya filter kolom (District/Status/dst, lewat ikon corong di
  // header tabel) konsisten mempersempit KEDUANYA. dseSearch (kotak
  // "Cari DSE") SENGAJA tetap tidak ikut mempengaruhi summary - itu kotak
  // pencarian cepat sambil mengetik, bukan filter yg "dikunci" spt
  // colFilters, jadi summary tetap utuh (ga flicker) saat lagi ngetik -
  // lihat juga komentar lama di dekat deklarasi mcSummary.
  const columnFilteredDse = useMemo(() => {
    return enrichedDse.filter((x) => {
      const { r } = x;
      if (colFilters.id.length && !colFilters.id.includes(r.dse_code)) return false;
      if (colFilters.partner.length && !colFilters.partner.includes(x.partnerVal)) return false;
      if (colFilters.region.length && !colFilters.region.includes(x.regionVal)) return false;
      if (colFilters.branch.length && !colFilters.branch.includes(x.branchVal)) return false;
      if (colFilters.mc.length && !colFilters.mc.includes(x.mcVal)) return false;
      if (colFilters.nama.length && !colFilters.nama.includes(x.namaVal)) return false;
      if (colFilters.status.length && !colFilters.status.includes(x.statusVal)) return false;
      const ageSel = statusAgeByStatus[x.statusVal];
      if (ageSel && ageSel.length && !ageSel.includes(x.ageDaysVal)) return false;
      if (colFilters.join.length && !colFilters.join.includes(x.joinVal)) return false;
      if (colFilters.totalSp.length && !colFilters.totalSp.includes(x.nilaiSp)) return false;
      if (colFilters.totalFwa.length && !colFilters.totalFwa.includes(x.nilaiFwa)) return false;
      if (colFilters.totalVoucher.length && !colFilters.totalVoucher.includes(x.nilaiVoucher)) return false;
      if (colFilters.saldo.length && !colFilters.saldo.includes(x.nilaiSaldo)) return false;
      if (colFilters.totalPenjualan.length && !colFilters.totalPenjualan.includes(x.totalPenjualan)) return false;
      if (colFilters.ar.length && !colFilters.ar.includes(x.ar)) return false;
      if (colFilters.catatan.length && !colFilters.catatan.includes(x.catatanAll)) return false;
      if (colFilters.totalPiutang.length && !colFilters.totalPiutang.includes(x.totalPiutangVal)) return false;
      if (colFilters.totalDibayar.length && !colFilters.totalDibayar.includes(x.totalDibayarVal)) return false;
      if (colFilters.arStatus.length && !colFilters.arStatus.includes(x.arStatusVal)) return false;
      if (colFilters.jatuhTempo.length && !colFilters.jatuhTempo.includes(x.jatuhTempoVal)) return false;
      if (colFilters.arKeterangan.length && !colFilters.arKeterangan.includes(x.arKeteranganVal)) return false;
      if (colFilters.totalPenjualanExclFwa.length && !colFilters.totalPenjualanExclFwa.includes(x.totalPenjualanExclFwa)) return false;
      if (colFilters.sellinSp.length && !colFilters.sellinSp.includes(x.sellinSp)) return false;
      if (colFilters.sellinVou.length && !colFilters.sellinVou.includes(x.sellinVou)) return false;
      if (colFilters.sellinSaldo.length && !colFilters.sellinSaldo.includes(x.sellinSaldo)) return false;
      if (colFilters.totalOsa.length && !colFilters.totalOsa.includes(x.totalOsa)) return false;
      if (colFilters.selisihSellin.length && !colFilters.selisihSellin.includes(x.selisihSellin)) return false;
      return true;
    });
  }, [enrichedDse, colFilters, statusAgeByStatus]);

  const filteredDseList = useMemo(() => {
    let out = columnFilteredDse.filter((x) => {
      const { r } = x;
      if (dseSearch) {
        const s = dseSearch.toLowerCase();
        if (!(r.dse_code?.toLowerCase().includes(s) || r.dse_code_3id?.toLowerCase().includes(s) || r.ds_name?.toLowerCase().includes(s))) return false;
      }
      return true;
    });

    if (sortConfig.key && sortConfig.dir) {
      const dir = sortConfig.dir === "asc" ? 1 : -1;
      const valueOf = (x) => {
        switch (sortConfig.key) {
          case "id": return x.r.dse_code || "";
          case "partner": return x.partnerVal || "";
          case "region": return x.regionVal || "";
          case "branch": return x.branchVal || "";
          case "mc": return x.mcVal || "";
          case "nama": return x.namaVal || "";
          case "status": return x.statusVal || "";
          case "join": return x.joinVal || "";
          case "totalSp": return x.nilaiSp;
          case "totalFwa": return x.nilaiFwa;
          case "totalVoucher": return x.nilaiVoucher;
          case "saldo": return x.nilaiSaldo;
          case "totalPenjualan": return x.totalPenjualan;
          case "ar": return x.ar;
          case "catatan": return x.catatanAll || "";
          case "totalPiutang": return x.totalPiutangVal;
          case "totalDibayar": return x.totalDibayarVal;
          case "arStatus": return x.arStatusVal || "";
          case "jatuhTempo": return x.jatuhTempoVal || "";
          case "arKeterangan": return x.arKeteranganVal || "";
          case "totalPenjualanExclFwa": return x.totalPenjualanExclFwa;
          case "sellinSp": return x.sellinSp;
          case "sellinVou": return x.sellinVou;
          case "sellinSaldo": return x.sellinSaldo;
          case "totalOsa": return x.totalOsa;
          case "selisihSellin": return x.selisihSellin;
          default: return "";
        }
      };
      out = [...out].sort((a, b) => {
        const va = valueOf(a), vb = valueOf(b);
        if (typeof va === "string" || typeof vb === "string") return String(va).localeCompare(String(vb)) * dir;
        return (va - vb) * dir;
      });
    } else if (tab !== "ar") {
      // UPDATE (permintaan user - "jadi diurutkan berdasarkan total
      // penjualan" + "kita bisa pilih ada rank by Total penjualan, atau
      // penjualan SP, atau penjualan Voucher / Penjualan Saldo"): default
      // (belum ada sort manual lewat ExcelFilter) urutannya ikut
      // rankMetric yg dipilih lewat RankMetricMenu di header kolom Rank,
      // dipasangkan dgn kolom Rank di paling kiri tabel. Khusus tab AR,
      // kolom Total Penjualan ga relevan/ga ditampilkan - urutan default
      // tetap apa adanya.
      out = [...out].sort((a, b) => rankMetricValueOf(b, rankMetric) - rankMetricValueOf(a, rankMetric));
    }

    return out.map((x) => x.r);
  }, [columnFilteredDse, dseSearch, sortConfig, tab, rankMetric]);

  // BARU (permintaan user - "dan ada fitur datanya export as xlsx nya"):
  // export tabel yg SEDANG TAMPIL - kalau lagi di level Partner/Region/
  // Area/District (rollup), export regionSummary apa adanya (termasuk
  // kolom Sellin Upload/Selisih kalau sellinUploadAvailable); kalau lagi
  // di level DSE (roster penuh), export columnFilteredDse (objek enriched
  // SEBELUM filteredDseList nge-map balik ke raw row, lihat
  // `return out.map((x) => x.r)` di bawah - makanya export TIDAK pakai
  // filteredDseList langsung, field nilaiSp/partnerVal/dst sudah hilang
  // di situ) + replikasi filter pencarian dseSearch yg sama + fetch
  // cepat mf_dse_admin_sellin_upload utk periode yg sama (cuma pas
  // export, ga disimpan sbg state permanen - hindari nambah beban
  // render roster yg sudah sangat kompleks).
  // Blok ini SENGAJA ditaruh SESUDAH deklarasi filteredDseList (bukan di
  // dekat state2 lain di atas) - diletakkan sebelum compiler React keburu
  // nge-skip optimisasi filteredDseList gara2 forward-reference kalau
  // ditaruh sebelum deklarasinya.
  const [exportingSellinXlsx, setExportingSellinXlsx] = useState(false);
  // BARU (permintaan user - "ada opsi export tampilan saat ini, atau
  // download lengkap semua level"): dropdown kecil di tombol Export XLSX.
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportMenuPos, setExportMenuPos] = useState({ x: 0, y: 0 });
  const exportBtnRef = useRef(null);
  const exportMenuRef = useRef(null);
  useEffect(() => {
    if (!exportMenuOpen) return undefined;
    const onDoc = (ev) => {
      if (exportBtnRef.current?.contains(ev.target)) return;
      if (exportMenuRef.current?.contains(ev.target)) return;
      setExportMenuOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [exportMenuOpen]);
  const toggleExportMenu = () => {
    if (!exportMenuOpen && exportBtnRef.current) {
      const rect = exportBtnRef.current.getBoundingClientRect();
      const menuW = 270, menuH = 260;
      let x = rect.right - menuW;
      let y = rect.bottom + 6;
      x = Math.max(8, Math.min(x, window.innerWidth - menuW - 8));
      y = Math.max(8, Math.min(y, window.innerHeight - menuH - 8));
      setExportMenuPos({ x, y });
    }
    setExportMenuOpen((v) => !v);
  };
  // BARU (permintaan user - "download lengkap... semua level partner
  // region area district dse"): agregasi 1 level rollup (Partner/Region/
  // Area/District) TANPA filter drill-down yg lagi aktif di layar (biar
  // "lengkap" beneran cover semua, bukan cuma scope yg lagi difilter) -
  // return array baris, BUKAN setState (ga ganggu tampilan regionSummary
  // yg lagi dibuka user).

  const fetchLevelSummaryForExport = async (lvl, includeCompare) => {
    const dses = await fetchAllPaged(() => supabase.from("mf_dse_database").select("dse_code, region, branch, mc, mdi, dse_status").eq("is_revoked", false));
    const emptyLabelMap = { partner: "Belum Ada Partner", region: "Belum Ada Region", branch: "Belum Ada Area", mc: "Belum Ada District" };
    const emptyLabel = emptyLabelMap[lvl] || "Belum Ada Region";
    const groupOf = {};
    const byGroup = {};
    (dses || []).forEach((r) => {
      const key = lvl === "partner" ? (r.mdi || emptyLabel)
        : lvl === "branch" ? (r.branch || emptyLabel)
        : lvl === "mc" ? (r.mc || emptyLabel)
        : (r.region || emptyLabel);
      groupOf[r.dse_code] = key;
      if (!byGroup[key]) byGroup[key] = { key, label: key, totalActive: 0, totalVacant: 0, qtySp: 0, nilaiSp: 0, nilaiFwa: 0, nilaiVoucher: 0, nilaiSaldo: 0, uploadSp: 0, uploadVou: 0, uploadSaldo: 0, asOfSp: 0, asOfVoucher: 0, asOfSaldo: 0 };
      if (r.dse_status === "Active") byGroup[key].totalActive += 1;
      else if (r.dse_status === "Vacant") byGroup[key].totalVacant += 1;
    });
    const codes = (dses || []).map((r) => r.dse_code);
    const CHUNK = 500;
    const isRangeModeExport = periodMode === "bulan";
    const prodDates = isRangeModeExport ? sortedSelectedDates : [entryDate];
    // Kolom "Qty SP" ditambahkan di export (permintaan user) — catatan sama
    // spt di tempat lain: khusus November 2026 angka ini bisa 0 krn data
    // historis belum pernah isi qty per-hari (lihat showNovQtyOverride).
    const prod = await fetchProdArPaged(codes, prodDates, "dse_code, tanggal, qty_sp, nilai_sp, nilai_fwa, nilai_voucher, nilai_saldo");
    prod.forEach((p) => {
      const g = byGroup[groupOf[p.dse_code]];
      if (!g) return;
      g.qtySp += fRaw(p.qty_sp); g.nilaiSp += fRaw(p.nilai_sp); g.nilaiFwa += fRaw(p.nilai_fwa); g.nilaiVoucher += fRaw(p.nilai_voucher); g.nilaiSaldo += fRaw(p.nilai_saldo);
    });
    let anyUploadRow = false;
    let capturedAsOfUp = null;
    const uploadPeriod = calViewMonth.slice(0, 7);
    if (periodMode === "bulan" && includeCompare) {
      for (let i = 0; i < codes.length; i += CHUNK) {
        const chunk = codes.slice(i, i + CHUNK);
        const { data: upRows, error: eUp } = await supabase.from("mf_dse_admin_sellin_upload")
          .select("dse_code, sellin_sp, sellin_vou, sellin_saldo, as_of_dt")
          .eq("period", uploadPeriod).eq("matched", true).in("dse_code", chunk);
        if (eUp) throw eUp;
        (upRows || []).forEach((u) => {
          const g = byGroup[groupOf[u.dse_code]];
          if (!g) return;
          anyUploadRow = true;
          if (capturedAsOfUp == null) capturedAsOfUp = u.as_of_dt;
          g.uploadSp += fRaw(u.sellin_sp); g.uploadVou += fRaw(u.sellin_vou); g.uploadSaldo += fRaw(u.sellin_saldo);
        });
      }
      if (capturedAsOfUp != null) {
        const cutoffAsOf = `${uploadPeriod}-${String(capturedAsOfUp).padStart(2, "0")}`;
        const prod2 = await fetchProdArPaged(codes, datesBetween(`${uploadPeriod}-01`, cutoffAsOf), "dse_code, tanggal, nilai_sp, nilai_voucher, nilai_saldo");
        prod2.forEach((p) => {
          const g = byGroup[groupOf[p.dse_code]];
          if (!g) return;
          g.asOfSp += fRaw(p.nilai_sp); g.asOfVoucher += fRaw(p.nilai_voucher); g.asOfSaldo += fRaw(p.nilai_saldo);
        });
      }
    }
    const rows = Object.values(byGroup).sort((a, b) => (b.nilaiSp + b.nilaiFwa + b.nilaiVoucher + b.nilaiSaldo) - (a.nilaiSp + a.nilaiFwa + a.nilaiVoucher + a.nilaiSaldo));
    return { rows, uploadAvailable: anyUploadRow };
  };

  // BARU: SAMA POLA di atas, khusus level DSE individual (roster penuh,
  // TANPA filter search/kolom yg lagi aktif di layar).
  const fetchDseLevelForExport = async (includeCompare) => {
    const dses = await fetchAllPaged(() => supabase.from("mf_dse_database").select("dse_code, region, branch, mc, mdi, ds_name, dse_status").eq("is_revoked", false));
    const byCode = {};
    (dses || []).forEach((r) => { byCode[r.dse_code] = { qtySp: 0, nilaiSp: 0, nilaiFwa: 0, nilaiVoucher: 0, nilaiSaldo: 0 }; });
    const codes = (dses || []).map((r) => r.dse_code);
    const CHUNK = 500;
    const isRangeModeExport = periodMode === "bulan";
    const prodDates = isRangeModeExport ? sortedSelectedDates : [entryDate];
    const prod = await fetchProdArPaged(codes, prodDates, "dse_code, tanggal, qty_sp, nilai_sp, nilai_fwa, nilai_voucher, nilai_saldo");
    prod.forEach((p) => {
      const n = byCode[p.dse_code];
      if (!n) return;
      n.qtySp += fRaw(p.qty_sp); n.nilaiSp += fRaw(p.nilai_sp); n.nilaiFwa += fRaw(p.nilai_fwa); n.nilaiVoucher += fRaw(p.nilai_voucher); n.nilaiSaldo += fRaw(p.nilai_saldo);
    });
    let uploadByCode = {};
    const uploadPeriod = calViewMonth.slice(0, 7);
    if (periodMode === "bulan" && includeCompare) {
      for (let i = 0; i < codes.length; i += CHUNK) {
        const chunk = codes.slice(i, i + CHUNK);
        const { data: upRows, error: eUp } = await supabase.from("mf_dse_admin_sellin_upload")
          .select("dse_code, sellin_sp, sellin_vou, sellin_saldo, as_of_dt")
          .eq("period", uploadPeriod).eq("matched", true).in("dse_code", chunk);
        if (eUp) throw eUp;
        (upRows || []).forEach((u) => { uploadByCode[u.dse_code] = u; });
      }
    }
    const hasUpload = Object.keys(uploadByCode).length > 0;
    let asOfSpByCode = {}, asOfVouByCode = {}, asOfSaldoByCode = {};
    const capturedAsOf = hasUpload ? Object.values(uploadByCode)[0]?.as_of_dt : null;
    if (hasUpload && capturedAsOf != null) {
      const startISO = `${uploadPeriod}-01`;
      const endISO = `${uploadPeriod}-${String(capturedAsOf).padStart(2, "0")}`;
      const arRows = await fetchProdArPaged(codes, datesBetween(startISO, endISO), "dse_code, nilai_sp, nilai_voucher, nilai_saldo");
      arRows.forEach((p) => {
        asOfSpByCode[p.dse_code] = (asOfSpByCode[p.dse_code] || 0) + fRaw(p.nilai_sp);
        asOfVouByCode[p.dse_code] = (asOfVouByCode[p.dse_code] || 0) + fRaw(p.nilai_voucher);
        asOfSaldoByCode[p.dse_code] = (asOfSaldoByCode[p.dse_code] || 0) + fRaw(p.nilai_saldo);
      });
    }
    const rows = (dses || []).map((r) => {
      const n = byCode[r.dse_code];
      const u = uploadByCode[r.dse_code];
      const uploadTotal = u ? (fRaw(u.sellin_sp) + fRaw(u.sellin_vou) + fRaw(u.sellin_saldo)) : null;
      const totalPenjualan = n.nilaiSp + n.nilaiFwa + n.nilaiVoucher + n.nilaiSaldo;
      // BARU (fix "ga balance di excel"): SP/Voucher/Saldo yg DITAMPILKAN
      // di kolom pembanding dibatasi as-of juga (SAMA kayak Total-nya),
      // bukan total sebulan penuh - biar SP+Voucher+Saldo = Total Excl FWA.
      const asOfSp = hasUpload && u ? (asOfSpByCode[r.dse_code] ?? n.nilaiSp) : null;
      const asOfVoucher = hasUpload && u ? (asOfVouByCode[r.dse_code] ?? n.nilaiVoucher) : null;
      const asOfSaldo = hasUpload && u ? (asOfSaldoByCode[r.dse_code] ?? n.nilaiSaldo) : null;
      const totalExclFwaAsOf = hasUpload && u ? (asOfSp + asOfVoucher + asOfSaldo) : null;
      return {
        dse_code: r.dse_code, partner: r.mdi || "", region: r.region || "", branch: r.branch || "", mc: r.mc || "", nama: r.ds_name || "", status: r.dse_status || "",
        qtySp: n.qtySp, nilaiSp: n.nilaiSp, nilaiFwa: n.nilaiFwa, nilaiVoucher: n.nilaiVoucher, nilaiSaldo: n.nilaiSaldo, totalPenjualan,
        hasUpload, uploadTotal,
        asOfSp, asOfVoucher, asOfSaldo,
        sellinSp: u ? fRaw(u.sellin_sp) : null, sellinVou: u ? fRaw(u.sellin_vou) : null, sellinSaldo: u ? fRaw(u.sellin_saldo) : null,
        totalExclFwaAsOf,
        selisih: hasUpload && u ? (totalExclFwaAsOf - uploadTotal) : null,
      };
    }).sort((a, b) => b.totalPenjualan - a.totalPenjualan);
    return rows;
  };

  // BARU (permintaan user - "buat agar untuk ar dse hoa dso dsp semuanya
  // bisa di export juga"): fetch rollup Partner/Region/Area/District utk
  // export AR - `scoped=true` ikut filter drill-down yg lagi aktif di
  // layar (dipakai "Export Tampilan Saat Ini"), `scoped=false` full semua
  // DSE (dipakai "Download Lengkap", SAMA konvensi dgn export Penjualan).
  const fetchArLevelSummaryForExport = async (lvl, scoped = false) => {
    const buildDseQuery = () => {
      let q = supabase.from("mf_dse_database").select("dse_code, region, branch, mc, mdi, dse_status").eq("is_revoked", false);
      if (scoped) {
        if (partnerFilter) q = q.eq("mdi", partnerFilter);
        if (regionFilter) q = q.eq("region", regionFilter);
        if (branchFilter) q = q.eq("branch", branchFilter);
        if (mcFilter) q = q.eq("mc", mcFilter);
      }
      return q;
    };
    const dses = await fetchAllPaged(buildDseQuery);
    const emptyLabelMap = { partner: "Belum Ada Partner", region: "Belum Ada Region", branch: "Belum Ada Area", mc: "Belum Ada District" };
    const emptyLabel = emptyLabelMap[lvl] || "Belum Ada Region";
    const groupOf = {}; const byGroup = {};
    (dses || []).forEach((r) => {
      const key = lvl === "partner" ? (r.mdi || emptyLabel) : lvl === "branch" ? (r.branch || emptyLabel) : lvl === "mc" ? (r.mc || emptyLabel) : (r.region || emptyLabel);
      groupOf[r.dse_code] = key;
      if (!byGroup[key]) byGroup[key] = { key, totalDse: 0, totalPiutang: 0, totalDibayar: 0, lunasCount: 0, belumLunasCount: 0, nearestJatuhTempo: null };
      byGroup[key].totalDse += 1;
    });
    const codes = (dses || []).map((r) => r.dse_code);
    const agg = codes.length ? await fetchPiutangAggByCode("ar_piutang_items", "ar_piutang_payments", "dse_code", codes) : {};
    codes.forEach((code) => {
      const g = byGroup[groupOf[code]];
      if (!g) return;
      const a = agg[code];
      if (!a) { g.lunasCount += 1; return; }
      g.totalPiutang += a.totalPiutang; g.totalDibayar += a.totalDibayar;
      if (a.lunas) g.lunasCount += 1; else g.belumLunasCount += 1;
      if (!a.lunas && a.jatuhTempo && (!g.nearestJatuhTempo || a.jatuhTempo < g.nearestJatuhTempo)) g.nearestJatuhTempo = a.jatuhTempo;
    });
    return Object.values(byGroup).sort((x, y) => (y.totalPiutang - y.totalDibayar) - (x.totalPiutang - x.totalDibayar));
  };

  // BARU: fetch per-DSE (level "DSE") utk export AR "Download Lengkap" -
  // full semua DSE (ga kepengaruh filter layar, sama konvensi export
  // Penjualan). Export "Tampilan Saat Ini" level DSE pakai data yg SUDAH
  // ada di layar (columnFilteredDse) - ga perlu fetch ulang.
  const fetchArDseLevelForExport = async () => {
    const dses = await fetchAllPaged(() => supabase.from("mf_dse_database").select("dse_code, mdi, region, branch, mc, ds_name, dse_status").eq("is_revoked", false));
    const codes = (dses || []).map((r) => r.dse_code);
    const agg = codes.length ? await fetchPiutangAggByCode("ar_piutang_items", "ar_piutang_payments", "dse_code", codes) : {};
    return (dses || []).map((r) => {
      const a = agg[r.dse_code];
      const totalPiutang = a ? a.totalPiutang : 0;
      const totalDibayar = a ? a.totalDibayar : 0;
      return {
        dse_code: r.dse_code, partner: r.mdi || "", region: r.region || "", branch: r.branch || "", mc: r.mc || "", nama: r.ds_name || "", status: r.dse_status || "",
        totalPiutang, totalDibayar, sisaPiutang: totalPiutang - totalDibayar,
        statusLabel: a ? (a.lunas ? "Lunas" : "Belum Lunas") : "Lunas",
        jatuhTempo: a?.jatuhTempo || "", keterangan: a?.keterangan || "",
      };
    }).sort((x, y) => y.sisaPiutang - x.sisaPiutang);
  };

  const [exportingArXlsx, setExportingArXlsx] = useState(false);
  const [exportingArFullXlsx, setExportingArFullXlsx] = useState(false);

  // BARU: "Export Tampilan Saat Ini" utk tab AR - level rollup pakai
  // fetchArLevelSummaryForExport(lvl, scoped=true) (ikut filter drill-
  // down aktif), level DSE pakai columnFilteredDse (data yg sudah
  // tampil di layar, sudah difilter search/kolom).
  const handleExportArXlsx = async () => {
    setExportMenuOpen(false);
    setExportingArXlsx(true);
    try {
      const periodeLabel = `${MONTH_NAMES[Number(calViewMonth.slice(5, 7)) - 1]}_${calViewMonth.slice(0, 4)}`;
      const wb = XLSX.utils.book_new();
      if (summaryGroupBy !== "dse") {
        const rows = await fetchArLevelSummaryForExport(summaryGroupBy, true);
        const head = ["#", summaryGroupLabel, "Jumlah DSE", "DSE Lunas", "DSE Belum Lunas", "Total Piutang (Rp)", "Total Dibayar (Rp)", "Sisa Piutang (Rp)", "Jatuh Tempo Terdekat"];
        const body = rows.map((g, i) => [
          i + 1, g.key, g.totalDse, g.lunasCount, g.belumLunasCount, g.totalPiutang, g.totalDibayar, g.totalPiutang - g.totalDibayar,
          g.nearestJatuhTempo ? fmtDayMonth(g.nearestJatuhTempo) : "-",
        ]);
        const ws = buildXlsxSheet(head, body, [2, 3, 4, 5, 6, 7]);
        XLSX.utils.book_append_sheet(wb, ws, summaryGroupLabel);
        XLSX.writeFile(wb, `AR_${summaryGroupLabel}_${periodeLabel}.xlsx`);
        showToast(`Export AR selesai — ${body.length} baris.`, "ok");
      } else {
        const rows = columnFilteredDse.filter((x) => {
          if (!dseSearch) return true;
          const s = dseSearch.toLowerCase();
          const r = x.r;
          return r.dse_code?.toLowerCase().includes(s) || r.dse_code_3id?.toLowerCase().includes(s) || r.ds_name?.toLowerCase().includes(s);
        });
        const head = ["#", "Kode DSE", "Partner", "Region", "Area", "District", "Nama DSE", "Status", "Total Piutang (Rp)", "Total Dibayar (Rp)", "Sisa Piutang (Rp)", "Status Piutang", "Jatuh Tempo", "Keterangan"];
        const body = rows.map((x, i) => [
          i + 1, x.r.dse_code, x.partnerVal || "", x.regionVal || "", x.branchVal || "", x.mcVal || "", x.namaVal || "", x.statusVal || "",
          x.totalPiutangVal, x.totalDibayarVal, x.totalPiutangVal - x.totalDibayarVal,
          x.arStatusVal === "lunas" ? "Lunas" : "Belum Lunas", x.jatuhTempoVal ? fmtDayMonth(x.jatuhTempoVal) : "-", x.arKeteranganVal || "",
        ]);
        const ws = buildXlsxSheet(head, body, [8, 9, 10]);
        XLSX.utils.book_append_sheet(wb, ws, "DSE");
        XLSX.writeFile(wb, `AR_DSE_${periodeLabel}.xlsx`);
        showToast(`Export AR selesai — ${body.length} baris.`, "ok");
      }
    } catch (e) {
      showToast(e.message || "Gagal export AR.", "error");
    } finally {
      setExportingArXlsx(false);
    }
  };

  // BARU: "Download Lengkap" AR - 1 file xlsx isi 5 sheet (Partner,
  // Region, Area, District, DSE), full semua DSE (ga kepengaruh filter
  // layar) - konsep & konvensi file SAMA PERSIS handleExportFullXlsx
  // (Penjualan), cuma kolomnya Piutang bukan Penjualan.
  const handleExportArFullXlsx = async () => {
    setExportMenuOpen(false);
    setExportingArFullXlsx(true);
    try {
      const periodeLabel = `${MONTH_NAMES[Number(calViewMonth.slice(5, 7)) - 1]}_${calViewMonth.slice(0, 4)}`;
      const wb = XLSX.utils.book_new();
      const levelDefs = [
        { lvl: "partner", sheet: "Partner", label: "Partner" },
        { lvl: "region", sheet: "Region", label: "Region" },
        { lvl: "branch", sheet: "Area", label: "Area" },
        { lvl: "mc", sheet: "District", label: "District" },
      ];
      const totalExportSteps = levelDefs.length + 1;
      let exportStepIdx = 0;
      setExportProgress({ active: true, label: "Menyiapkan export AR lengkap...", current: 0, total: totalExportSteps });
      for (const { lvl, sheet, label } of levelDefs) {
        setExportProgress({ active: true, label: `Memproses AR level ${label}...`, current: exportStepIdx, total: totalExportSteps });
        const rows = await fetchArLevelSummaryForExport(lvl, false);
        const head = ["#", label, "Jumlah DSE", "DSE Lunas", "DSE Belum Lunas", "Total Piutang (Rp)", "Total Dibayar (Rp)", "Sisa Piutang (Rp)", "Jatuh Tempo Terdekat"];
        const body = rows.map((g, i) => [
          i + 1, g.key, g.totalDse, g.lunasCount, g.belumLunasCount, g.totalPiutang, g.totalDibayar, g.totalPiutang - g.totalDibayar,
          g.nearestJatuhTempo ? fmtDayMonth(g.nearestJatuhTempo) : "-",
        ]);
        const ws = buildXlsxSheet(head, body, [2, 3, 4, 5, 6, 7]);
        XLSX.utils.book_append_sheet(wb, ws, sheet);
        exportStepIdx++;
      }
      setExportProgress({ active: true, label: "Memproses AR level DSE...", current: exportStepIdx, total: totalExportSteps });
      const dseRows = await fetchArDseLevelForExport();
      const headDse = ["#", "Kode DSE", "Partner", "Region", "Area", "District", "Nama DSE", "Status", "Total Piutang (Rp)", "Total Dibayar (Rp)", "Sisa Piutang (Rp)", "Status Piutang", "Jatuh Tempo", "Keterangan"];
      const bodyDse = dseRows.map((x, i) => [
        i + 1, x.dse_code, x.partner, x.region, x.branch, x.mc, x.nama, x.status,
        x.totalPiutang, x.totalDibayar, x.sisaPiutang, x.statusLabel, x.jatuhTempo ? fmtDayMonth(x.jatuhTempo) : "-", x.keterangan,
      ]);
      const wsDse = buildXlsxSheet(headDse, bodyDse, [8, 9, 10]);
      XLSX.utils.book_append_sheet(wb, wsDse, "DSE");
      XLSX.writeFile(wb, `AR_Lengkap_SemuaLevel_${periodeLabel}.xlsx`);
      setExportProgress({ active: false, label: "", current: 0, total: 0 });
      showToast(`Export AR lengkap selesai — 4 level + DSE.`, "ok");
    } catch (e) {
      setExportProgress({ active: false, label: "", current: 0, total: 0 });
      showToast(e.message || "Gagal export AR lengkap.", "error");
    } finally {
      setExportingArFullXlsx(false);
    }
  };

  // BARU: "Download Lengkap" - 1 file xlsx isi 5 sheet (Partner, Region,
  // Area, District, DSE) sekaligus, masing2 full (ga kepengaruh filter/
  // level yg lagi dibuka di layar).
  const [exportingFullXlsx, setExportingFullXlsx] = useState(false);
  // BARU (permintaan user - "ada opsi untuk tampilkan data pembanding
  // atau tidak"): checkbox di dropdown export Full Month, default ON
  // (SAMA PERSIS behavior export sebelum ada opsi ini).
  const [exportIncludeCompare, setExportIncludeCompare] = useState(true);
  // BARU (permintaan user - "untuk data daily, ada opsi untuk tarik data
  // inputan per dse hariannya, jadi ada tanggal-tanggalnya"): rentang
  // tanggal utk export RAW data harian (1 baris = 1 DSE di 1 tanggal).
  const [exportDailyFrom, setExportDailyFrom] = useState(() => calViewMonth + "-01"); // UPDATE (permintaan user - "buat defaultnya dari tanggal 1 bulan itu"): default awal rentang export harian = tanggal 1 bulan yg lagi dibuka, bukan hari ini
  const [exportDailyTo, setExportDailyTo] = useState(() => todayISO());
  const [exportingDailyRange, setExportingDailyRange] = useState(false);
  const [exportingDailyPivot, setExportingDailyPivot] = useState(false);
  // BARU (permintaan user - "buat progress dan animasi yang sangat
  // bagus saat export export data ini"): state progress bersama utk
  // overlay animasi export (dipakai handleExportDailyRange &
  // handleExportFullXlsx).
  const [exportProgress, setExportProgress] = useState({ active: false, label: "", current: 0, total: 0, rows: null });
  const handleExportDailyRange = async () => {
    if (!exportDailyFrom || !exportDailyTo || exportDailyFrom > exportDailyTo) {
      showToast("Rentang tanggal tidak valid (dari harus <= sampai).", "error");
      return;
    }
    setExportMenuOpen(false);
    setExportingDailyRange(true);
    try {
      const dses = await fetchAllPaged(() => supabase.from("mf_dse_database").select("dse_code, region, branch, mc, mdi, ds_name").eq("is_revoked", false));
      const metaByCode = {};
      (dses || []).forEach((r) => { metaByCode[r.dse_code] = r; });
      const codes = (dses || []).map((r) => r.dse_code);
      const CHUNK = 500;
      const PAGE = 1000;
      const MAX_EXPORT_ROWS = 1000000; // BARU (permintaan user - "jika lebih dari 1juta baris maka dia akan muncul notif dan akan download sesuai limit maksimal")
      const rangeDates = datesBetween(exportDailyFrom, exportDailyTo);
      let allRows = [];
      let truncated = false;
      setExportProgress({ active: true, label: "Mengambil data harian...", current: 0, total: rangeDates.length, rows: 0 });
      // FIX (error user - "canceling statement due to statement
      // timeout" pas export rentang 1-25): query lintas BANYAK tanggal
      // sekaligus (gte/lte) + .range() OFFSET di atasnya mahal banget
      // krn RLS tabel ini berat - dipecah PER TANGGAL (kolom tanggal
      // ada index-nya) supaya tiap query jauh lebih kecil & murah.
      const chunksList = [];
      for (let i = 0; i < codes.length; i += CHUNK) chunksList.push(codes.slice(i, i + CHUNK));
      // BARU (keluhan user - "mengapa sangat sangat lambat"): tiap
      // tanggal x tiap chunk DSE di-fetch PARALEL (bukan 1-per-1
      // berurutan), & beberapa tanggal sekaligus diproses per batch -
      // query per tanggal tetap kecil & murah (ga kena statement
      // timeout kayak sebelumnya), tapi jauh lebih cepat.
      const BATCH_DATES = 5;
      const fetchOneDate = async (dt) => {
        const chunkResults = await Promise.all(chunksList.map(async (chunk) => {
          let pf = 0;
          let rows = [];
          while (true) {
            const { data: prodPage, error: e2 } = await supabase.from("mf_dse_prod_ar")
              .select("dse_code, tanggal, qty_sp, nilai_sp, nilai_fwa, nilai_voucher, nilai_saldo")
              .in("dse_code", chunk).eq("tanggal", dt)
              .range(pf, pf + PAGE - 1);
            if (e2) throw e2;
            const batch = prodPage || [];
            rows = rows.concat(batch);
            if (batch.length < PAGE) break;
            pf += PAGE;
          }
          return rows;
        }));
        return chunkResults.flat();
      };
      outerDailyFetch:
      for (let bi = 0; bi < rangeDates.length; bi += BATCH_DATES) {
        const dateBatch = rangeDates.slice(bi, bi + BATCH_DATES);
        const batchResults = await Promise.all(dateBatch.map(fetchOneDate));
        for (const rows of batchResults) {
          // BARU: berhenti ambil data SEGERA begitu nyentuh limit -
          // bukan fetch semua baru dipotong - jadi baris yg lewat
          // limit TIDAK PERNAH masuk memori sama sekali.
          if (allRows.length + rows.length > MAX_EXPORT_ROWS) {
            allRows = allRows.concat(rows.slice(0, MAX_EXPORT_ROWS - allRows.length));
            truncated = true;
            break outerDailyFetch;
          }
          allRows = allRows.concat(rows);
        }
        setExportProgress({ active: true, label: "Mengambil data harian...", current: Math.min(bi + BATCH_DATES, rangeDates.length), total: rangeDates.length, rows: allRows.length });
      }
      setExportProgress({ active: false, label: "", current: 0, total: 0 });
      if (truncated) {
        showToast(`Data melebihi ${MAX_EXPORT_ROWS.toLocaleString("id-ID")} baris — download dibatasi sampai limit maksimal. Persempit rentang tanggal utk data lengkap.`, "error");
      }
      if (!allRows.length) {
        showToast("Tidak ada data harian pada rentang tanggal tsb (cek lagi - data Oktober 2026 misalnya belum tersedia).", "error");
        return;
      }
      allRows.sort((a, b) => (a.tanggal === b.tanggal ? (a.dse_code || "").localeCompare(b.dse_code || "") : a.tanggal.localeCompare(b.tanggal)));
      // BARU (permintaan user - "untuk export total penjualan as xlsx
      // november, tambahkan kolom qty sp ... menampilkan data qty sp per
      // masing masing [DSE]"): kolom "Qty SP" ditambahkan di export harian
      // ini, diambil dari mf_dse_prod_ar.qty_sp per baris (akurat utk
      // Desember 2026 dst, krn qty_sp memang dicatat per-hari mulai bulan
      // itu - lihat QTY_SP_MANDATORY_START_DATE). KHUSUS November 2026,
      // data historis qty_sp per-hari TIDAK pernah ada (selalu 0 di DB) -
      // yg ada cuma 1 angka TOTAL bulanan di tabel terpisah
      // `mf_dse_qty_sp_monthly_override` (diisi manual lewat Full Month,
      // lihat showNovQtyOverride). Supaya kolom Qty SP tetap informatif &
      // tidak 0 kosong semua kalau rentang export mencakup November,
      // angka override itu ditaruh di baris tanggal PALING AWAL per DSE
      // di bulan November (bukan diulang di semua baris) - biar kalau
      // kolom ini di-SUM manual di Excel, totalnya tetap benar (bukan
      // kali lipat jumlah hari).
      const novDatesInRange = rangeDates.filter((dt) => dt.slice(0, 7) === "2026-11");
      let novOverrideByCode = {};
      if (novDatesInRange.length && codes.length) {
        for (let i = 0; i < codes.length; i += CHUNK) {
          const chunk = codes.slice(i, i + CHUNK);
          const { data: novOv, error: eNov } = await supabase
            .from("mf_dse_qty_sp_monthly_override")
            .select("dse_code, qty_sp")
            .eq("month", "2026-11")
            .in("dse_code", chunk);
          if (eNov) { console.error("gagal muat mf_dse_qty_sp_monthly_override:", eNov); continue; }
          (novOv || []).forEach((o) => { novOverrideByCode[o.dse_code] = fRaw(o.qty_sp); });
        }
      }
      const novFirstDateAssigned = new Set(); // dse_code yg sudah dpt override di baris pertamanya
      const head = ["#", "Tanggal", "Kode DSE", "Partner", "Region", "Area", "District", "Nama DSE", "Qty SP", "Penjualan SP (Rp)", "Penjualan FWA (Rp)", "Penjualan Voucher (Rp)", "Penjualan Saldo (Rp)", "Total Penjualan (Rp)"];
      const body = allRows.map((p, i) => {
        const m = metaByCode[p.dse_code] || {};
        const sp = fRaw(p.nilai_sp), fwa = fRaw(p.nilai_fwa), vou = fRaw(p.nilai_voucher), sal = fRaw(p.nilai_saldo);
        let qtySp = fRaw(p.qty_sp);
        if (qtySp <= 0 && p.tanggal.slice(0, 7) === "2026-11" && !novFirstDateAssigned.has(p.dse_code) && novOverrideByCode[p.dse_code] > 0) {
          qtySp = novOverrideByCode[p.dse_code];
          novFirstDateAssigned.add(p.dse_code);
        }
        return [i + 1, p.tanggal, p.dse_code, m.mdi || "", m.region || "", m.branch || "", m.mc || "", m.ds_name || "", qtySp, sp, fwa, vou, sal, sp + fwa + vou + sal];
      });
      const ws = buildXlsxSheet(head, body, [9, 10, 11, 12, 13]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Total Penjualan");
      XLSX.writeFile(wb, `TotalPenjualan_DSE_${exportDailyFrom}_sd_${exportDailyTo}.xlsx`);
      showToast(`Export selesai — ${body.length} baris.`, "ok");
    } catch (e) {
      setExportProgress({ active: false, label: "", current: 0, total: 0 });
      showToast(e.message || "Gagal export data harian.", "error");
    } finally {
      setExportingDailyRange(false);
    }
  };
  // BARU (permintaan user - "tambahkan opsi untuk download data day by
  // day misalkan kita ingin, sebelumnya ternyata total penjualan, saya
  // ingin dipisah misal kolom 1 tanggal 1 november lalu tanggal 2 tanggal
  // 3 dst, nama kolomnya di header itu misal 1 NOV, 2 NOV, 3 NOV"):
  // versi PIVOT dari "Export Data Harian" di atas - 1 BARIS per DSE
  // (bukan 1 baris per DSE per tanggal), dengan 1 KOLOM per tanggal dalam
  // rentang (header "1 NOV", "2 NOV", dst), isinya Total Penjualan hari
  // itu (SP+FWA+Voucher+Saldo, sama definisi dgn "Total Penjualan (Rp)"
  // di Data Harian) - supaya tren harian 1 DSE langsung kebaca ke samping
  // tanpa perlu pivot table manual di Excel. Fetch-nya SENGAJA diduplikasi
  // persis dari handleExportDailyRange (bukan direfactor jadi 1 fungsi
  // bersama) - biar aman, tidak ada risiko перubahan di export yg sudah
  // ada & dipakai org lain kalau nanti salah satu perlu diubah sendiri2.
  const handleExportDailyPivot = async () => {
    if (!exportDailyFrom || !exportDailyTo || exportDailyFrom > exportDailyTo) {
      showToast("Rentang tanggal tidak valid (dari harus <= sampai).", "error");
      return;
    }
    setExportMenuOpen(false);
    setExportingDailyPivot(true);
    try {
      // RAW: ambil SEMUA DSE aktif (is_revoked=false), termasuk yg
      // vacant / tidak ada penjualan sama sekali di rentang terpilih -
      // user minta data mentah lengkap, bukan cuma yg ada transaksinya.
      // dse_code_3id diikutkan terpisah krn 1 DSE bisa punya 2 ID beda
      // (IM3 & 3ID) - mf_dse_prod_ar sendiri hanya diisi per dse_code
      // (IM3), dse_code_3id murni info identitas tambahan.
      const dses = await fetchAllPaged(() => supabase.from("mf_dse_database").select("dse_code, dse_code_3id, region, branch, mc, mdi, ds_name").eq("is_revoked", false));
      const metaByCode = {};
      (dses || []).forEach((r) => { metaByCode[r.dse_code] = r; });
      const codes = (dses || []).map((r) => r.dse_code);
      const CHUNK = 500;
      const PAGE = 1000;
      const MAX_EXPORT_DAYS = 370; // 1 kolom per hari - batasi rentang biar sheet tidak jebol (Excel maks 16.384 kolom, tapi tetap dibatasi wajar)
      const rangeDates = datesBetween(exportDailyFrom, exportDailyTo);
      if (rangeDates.length > MAX_EXPORT_DAYS) {
        showToast(`Rentang maksimal ${MAX_EXPORT_DAYS} hari utk format pivot (1 kolom per hari). Persempit rentang tanggalnya.`, "error");
        setExportingDailyPivot(false);
        return;
      }
      // BARU (permintaan user - "untuk Export data penjualan DSE,
      // pisahkan sheet SP, Voucher, dan Saldo"): dulu 1 sheet "Data
      // Harian" dgn nilai gabungan (SP+FWA+Voucher+Saldo). Sekarang 4
      // sheet TERPISAH per kategori nilai (SP, FWA, Voucher, Saldo) -
      // FWA dipisah sendiri juga (bukan digabung ke SP) biar tidak ada
      // nilai yg "ngumpet" tergabung ke kategori lain. byCodeDate per
      // kategori disimpan terpisah dari awal (bukan dijumlah jadi 1
      // angka spt sebelumnya) - fetch-nya TETAP 1x jalan saja (sama
      // persis pola chunked+batched+paginated yg sudah teruji), cuma
      // hasilnya di-split ke 4 map sekaligus.
      // BARU (permintaan user - "khusus utk Desember dan seterusnya saat
      // tarik daily ada qty dan amount by dailynya"): sheet "Qty SP"
      // ditambahkan di export pivot ini (sebelumnya pivot ini CUMA nilai
      // Rp - SP/FWA/Voucher/Saldo - qty_sp sama sekali tidak ditarik).
      // Qty SP baru dicatat PER HARI mulai Desember 2026
      // (QTY_SP_MANDATORY_START_DATE) - utk tanggal sebelum itu kolomnya
      // otomatis 0 (data historisnya memang tidak ada per-hari, cuma ada
      // total bulanan di mf_dse_qty_sp_monthly_override - override itu
      // SENGAJA TIDAK diikutkan di sini, beda dari handleExportDailyRange
      // di atas, krn disini formatnya 1-kolom-per-hari & user cuma minta
      // utk Desember dst). Ditaruh PALING AWAL (sebelum sheet nilai Rp)
      // sesuai urutan yg diminta ("ada qty dan amount").
      const CATS = [
        { key: "qty_sp", label: "Qty SP", field: "qty_sp" },
        { key: "sp", label: "SP", field: "nilai_sp" },
        { key: "fwa", label: "FWA", field: "nilai_fwa" },
        { key: "voucher", label: "Voucher", field: "nilai_voucher" },
        { key: "saldo", label: "Saldo", field: "nilai_saldo" },
      ];
      const byCatCodeDate = { qty_sp: {}, sp: {}, fwa: {}, voucher: {}, saldo: {} };
      setExportProgress({ active: true, label: "Mengambil data harian...", current: 0, total: rangeDates.length, rows: 0 });
      const chunksList = [];
      for (let i = 0; i < codes.length; i += CHUNK) chunksList.push(codes.slice(i, i + CHUNK));
      const BATCH_DATES = 5;
      let rowsSeen = 0;
      const fetchOneDate = async (dt) => {
        const chunkResults = await Promise.all(chunksList.map(async (chunk) => {
          let pf = 0;
          let rows = [];
          while (true) {
            const { data: prodPage, error: e2 } = await supabase.from("mf_dse_prod_ar")
              .select("dse_code, tanggal, qty_sp, nilai_sp, nilai_fwa, nilai_voucher, nilai_saldo")
              .in("dse_code", chunk).eq("tanggal", dt)
              .range(pf, pf + PAGE - 1);
            if (e2) throw e2;
            const batch = prodPage || [];
            rows = rows.concat(batch);
            if (batch.length < PAGE) break;
            pf += PAGE;
          }
          return rows;
        }));
        return chunkResults.flat();
      };
      for (let bi = 0; bi < rangeDates.length; bi += BATCH_DATES) {
        const dateBatch = rangeDates.slice(bi, bi + BATCH_DATES);
        const batchResults = await Promise.all(dateBatch.map(fetchOneDate));
        batchResults.forEach((rows) => {
          rowsSeen += rows.length;
          rows.forEach((p) => {
            CATS.forEach((cat) => {
              const v = fRaw(p[cat.field]);
              if (!v) return;
              const map = byCatCodeDate[cat.key];
              if (!map[p.dse_code]) map[p.dse_code] = {};
              map[p.dse_code][p.tanggal] = (map[p.dse_code][p.tanggal] || 0) + v;
            });
          });
        });
        setExportProgress({ active: true, label: "Mengambil data harian...", current: Math.min(bi + BATCH_DATES, rangeDates.length), total: rangeDates.length, rows: rowsSeen });
      }
      setExportProgress({ active: false, label: "", current: 0, total: 0 });
      if (!rowsSeen) {
        showToast("Tidak ada data harian pada rentang tanggal tsb (cek lagi - data Oktober 2026 misalnya belum tersedia).", "error");
        return;
      }
      // Header kolom tanggal: "1 NOV", "2 NOV", dst (DD + nama bulan
      // singkat huruf besar) - ganti nama bulan otomatis kalau rentangnya
      // melewati pergantian bulan.
      const dayHeaders = rangeDates.map((dt) => {
        const d = new Date(dt + "T00:00:00");
        return `${d.getDate()} ${MONTH_NAMES_SHORT[d.getMonth()].toUpperCase()}`;
      });
      const head = ["#", "ID DSE (IM3)", "ID DSE (3ID)", "Partner", "Region", "Area", "District", "Nama DSE", ...dayHeaders, "Total Periode (Rp)"];
      // RAW LENGKAP: semua DSE aktif ikut, termasuk yg vacant / tidak ada
      // penjualan sama sekali di rentang ini (dayValues-nya akan tampil 0
      // semua) - tidak difilter hanya yg ada transaksi, sesuai permintaan
      // user "walaupun dsenya vacant atau tidak ada penjualan semuanya
      // tetap tertarik datanya sempurna". Urutan rapi: Partner > Region >
      // Area > District > Kode DSE, supaya 1 partner/area ngumpul jadi 1
      // blok saat dibuka di Excel.
      const sortedCodes = [...codes].sort((a, b) => {
        const ma = metaByCode[a] || {}; const mb = metaByCode[b] || {};
        return (ma.mdi || "").localeCompare(mb.mdi || "")
          || (ma.region || "").localeCompare(mb.region || "")
          || (ma.branch || "").localeCompare(mb.branch || "")
          || (ma.mc || "").localeCompare(mb.mc || "")
          || a.localeCompare(b);
      });
      const moneyCols = Array.from({ length: dayHeaders.length + 1 }, (_, i) => 8 + i); // kolom tanggal pertama + Total Periode
      const wb = XLSX.utils.book_new();
      let grandRows = 0;
      CATS.forEach((cat) => {
        const totalByCodeDate = byCatCodeDate[cat.key];
        const body = sortedCodes.map((code, i) => {
          const m = metaByCode[code] || {};
          const byDate = totalByCodeDate[code] || {};
          const dayValues = rangeDates.map((dt) => byDate[dt] || 0);
          const totalPeriode = dayValues.reduce((s, v) => s + v, 0);
          return [i + 1, code, m.dse_code_3id || "", m.mdi || "", m.region || "", m.branch || "", m.mc || "", m.ds_name || "", ...dayValues, totalPeriode];
        });
        grandRows = body.length;
        const ws = buildXlsxSheet(head, body, moneyCols);
        XLSX.utils.book_append_sheet(wb, ws, cat.label);
      });
      // BARU (permintaan user - "tambahkan satu sheet lagi qty & amount sp,
      // jadi ada qtynya ada amountnya berdampingan misal qty 1 des, amount 1
      // des"): sheet ke-6 KHUSUS SP - 2 kolom per hari (Qty lalu Amount)
      // berdampingan, beda dari 5 sheet di atas yg 1 kolom per hari per
      // kategori. Pakai data yg SAMA PERSIS (byCatCodeDate.qty_sp &
      // byCatCodeDate.sp, sudah dihitung di loop fetch di atas) - tidak
      // fetch ulang.
      {
        const qtyByCodeDate = byCatCodeDate.qty_sp;
        const amtByCodeDate = byCatCodeDate.sp;
        const pairedDayHeaders = dayHeaders.flatMap((h) => [`Qty ${h}`, `Amount ${h}`]);
        const pairedHead = ["#", "ID DSE (IM3)", "ID DSE (3ID)", "Partner", "Region", "Area", "District", "Nama DSE", ...pairedDayHeaders, "Total Qty Periode", "Total Amount Periode (Rp)"];
        const pairedBody = sortedCodes.map((code, i) => {
          const m = metaByCode[code] || {};
          const byQty = qtyByCodeDate[code] || {};
          const byAmt = amtByCodeDate[code] || {};
          const pairedValues = rangeDates.flatMap((dt) => [byQty[dt] || 0, byAmt[dt] || 0]);
          const totalQty = rangeDates.reduce((s, dt) => s + (byQty[dt] || 0), 0);
          const totalAmt = rangeDates.reduce((s, dt) => s + (byAmt[dt] || 0), 0);
          return [i + 1, code, m.dse_code_3id || "", m.mdi || "", m.region || "", m.branch || "", m.mc || "", m.ds_name || "", ...pairedValues, totalQty, totalAmt];
        });
        const pairedNumericCols = Array.from({ length: pairedDayHeaders.length + 2 }, (_, i) => 8 + i); // kolom hari pertama s.d. 2 kolom Total
        const wsPaired = buildXlsxSheet(pairedHead, pairedBody, pairedNumericCols);
        XLSX.utils.book_append_sheet(wb, wsPaired, "Qty & Amount SP");
      }
      XLSX.writeFile(wb, `DataHarian_DSE_${exportDailyFrom}_sd_${exportDailyTo}.xlsx`);
      showToast(`Export selesai — 6 sheet (Qty SP/SP/FWA/Voucher/Saldo/Qty & Amount SP), ${grandRows} DSE, ${dayHeaders.length} kolom tanggal.`, "ok");
    } catch (e) {
      setExportProgress({ active: false, label: "", current: 0, total: 0 });
      showToast(e.message || "Gagal export data harian (pivot).", "error");
    } finally {
      setExportingDailyPivot(false);
    }
  };

  const handleExportFullXlsx = async (includeCompare = true) => {
    setExportMenuOpen(false);
    setExportingFullXlsx(true);
    try {
      const periodeLabel = `${MONTH_NAMES[Number(calViewMonth.slice(5, 7)) - 1]}_${calViewMonth.slice(0, 4)}`;
      const wb = XLSX.utils.book_new();
      const levelDefs = [
        { lvl: "partner", sheet: "Partner", label: "Partner" },
        { lvl: "region", sheet: "Region", label: "Region" },
        { lvl: "branch", sheet: "Area", label: "Area" },
        { lvl: "mc", sheet: "District", label: "District" },
      ];
      const totalExportSteps = levelDefs.length + 1;
      let exportStepIdx = 0;
      setExportProgress({ active: true, label: "Menyiapkan export lengkap...", current: 0, total: totalExportSteps });
      for (const { lvl, sheet, label } of levelDefs) {
        setExportProgress({ active: true, label: `Memproses level ${label}...`, current: exportStepIdx, total: totalExportSteps });
        const { rows, uploadAvailable } = await fetchLevelSummaryForExport(lvl, includeCompare);
        // UPDATE (permintaan user - "saat export disertai data
        // pembanding, ikuti layout web: exclude FWA, tiap metrik
        // langsung bersebelahan sama Sell-in-nya"): includeCompare ON
        // -> kolom berpasangan per metrik (SP|Sell-in SP|Voucher|
        // Sell-in Voucher|Saldo|Sell-in Saldo|Total Excl FWA|Total
        // Sell-in|Selisih), FWA dikeluarkan - SAMA PERSIS tampilan
        // tabel "Bandingkan Data" di layar. includeCompare OFF -> 5
        // kolom original (SP/FWA/Voucher/Saldo/Total).
        const head = includeCompare
          ? ["#", label, "DSE Active", "DSE Vacant", "Penjualan SP (Rp)", "Sell-in SP (Rp)", "Penjualan Voucher (Rp)", "Sell-in Voucher (Rp)", "Penjualan Saldo (Rp)", "Sell-in Saldo (Rp)", "Total Penjualan Excl FWA (Rp)", "Total Sell-in (Rp)", "Selisih (Rp)", "Qty SP"]
          : ["#", label, "DSE Active", "DSE Vacant", "Penjualan SP (Rp)", "Penjualan FWA (Rp)", "Penjualan Voucher (Rp)", "Penjualan Saldo (Rp)", "Total Penjualan (Rp)", "Qty SP"];
        const body = rows.map((r, i) => includeCompare ? [
          i + 1, r.label, r.totalActive, r.totalVacant,
          uploadAvailable ? r.asOfSp : r.nilaiSp, uploadAvailable ? r.uploadSp : "",
          uploadAvailable ? r.asOfVoucher : r.nilaiVoucher, uploadAvailable ? r.uploadVou : "",
          uploadAvailable ? r.asOfSaldo : r.nilaiSaldo, uploadAvailable ? r.uploadSaldo : "",
          uploadAvailable ? (r.asOfSp + r.asOfVoucher + r.asOfSaldo) : (r.nilaiSp + r.nilaiVoucher + r.nilaiSaldo),
          uploadAvailable ? (r.uploadSp + r.uploadVou + r.uploadSaldo) : "",
          uploadAvailable ? ((r.asOfSp + r.asOfVoucher + r.asOfSaldo) - (r.uploadSp + r.uploadVou + r.uploadSaldo)) : "",
          r.qtySp,
        ] : [
          i + 1, r.label, r.totalActive, r.totalVacant,
          r.nilaiSp, r.nilaiFwa, r.nilaiVoucher, r.nilaiSaldo, r.nilaiSp + r.nilaiFwa + r.nilaiVoucher + r.nilaiSaldo,
          r.qtySp,
        ]);
        const ws = buildXlsxSheet(head, body, includeCompare ? [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] : [2, 3, 4, 5, 6, 7, 8, 9]);
        XLSX.utils.book_append_sheet(wb, ws, sheet);
        exportStepIdx++;
      }
      setExportProgress({ active: true, label: "Memproses level DSE...", current: exportStepIdx, total: totalExportSteps });
      const dseRows = await fetchDseLevelForExport(includeCompare);
      const headDse = includeCompare
        ? ["#", "Kode DSE", "Partner", "Region", "Area", "District", "Nama DSE", "Status", "Penjualan SP (Rp)", "Sell-in SP (Rp)", "Penjualan Voucher (Rp)", "Sell-in Voucher (Rp)", "Penjualan Saldo (Rp)", "Sell-in Saldo (Rp)", "Total Penjualan Excl FWA (Rp)", "Total Sell-in (Rp)", "Selisih (Rp)", "Qty SP"]
        : ["#", "Kode DSE", "Partner", "Region", "Area", "District", "Nama DSE", "Status", "Penjualan SP (Rp)", "Penjualan FWA (Rp)", "Penjualan Voucher (Rp)", "Penjualan Saldo (Rp)", "Total Penjualan (Rp)", "Qty SP"];
      const bodyDse = dseRows.map((x, i) => includeCompare ? [
        i + 1, x.dse_code, x.partner, x.region, x.branch, x.mc, x.nama, x.status,
        x.hasUpload ? (x.asOfSp ?? x.nilaiSp) : x.nilaiSp, x.hasUpload && x.sellinSp != null ? x.sellinSp : "",
        x.hasUpload ? (x.asOfVoucher ?? x.nilaiVoucher) : x.nilaiVoucher, x.hasUpload && x.sellinVou != null ? x.sellinVou : "",
        x.hasUpload ? (x.asOfSaldo ?? x.nilaiSaldo) : x.nilaiSaldo, x.hasUpload && x.sellinSaldo != null ? x.sellinSaldo : "",
        x.hasUpload ? (x.totalExclFwaAsOf ?? (x.nilaiSp + x.nilaiVoucher + x.nilaiSaldo)) : (x.nilaiSp + x.nilaiVoucher + x.nilaiSaldo),
        x.hasUpload ? (x.uploadTotal ?? "") : "",
        x.hasUpload ? (x.selisih ?? "") : "",
        x.qtySp,
      ] : [
        i + 1, x.dse_code, x.partner, x.region, x.branch, x.mc, x.nama, x.status,
        x.nilaiSp, x.nilaiFwa, x.nilaiVoucher, x.nilaiSaldo, x.totalPenjualan,
        x.qtySp,
      ]);
      const wsDse = buildXlsxSheet(headDse, bodyDse, includeCompare ? [8, 9, 10, 11, 12, 13, 14, 15, 16, 17] : [8, 9, 10, 11, 12, 13]);
      XLSX.utils.book_append_sheet(wb, wsDse, "DSE");
      XLSX.writeFile(wb, `Lengkap_SemuaLevel_${periodeLabel}.xlsx`);
      setExportProgress({ active: false, label: "", current: 0, total: 0 });
      showToast(`Export lengkap selesai — 4 level + DSE.`, "ok");
    } catch (e) {
      setExportProgress({ active: false, label: "", current: 0, total: 0 });
      showToast(e.message || "Gagal export lengkap.", "error");
    } finally {
      setExportingFullXlsx(false);
    }
  };

  const handleExportSellinXlsx = async (includeCompare = true) => {
    setExportingSellinXlsx(true);
    try {
      const periodeLabel = `${MONTH_NAMES[Number(calViewMonth.slice(5, 7)) - 1]}_${calViewMonth.slice(0, 4)}`;
      if (summaryGroupBy !== "dse") {
        const head = includeCompare
          ? ["#", summaryGroupLabel, "DSE Active", "DSE Vacant", "Penjualan SP (Rp)", "Sell-in SP (Rp)", "Penjualan Voucher (Rp)", "Sell-in Voucher (Rp)", "Penjualan Saldo (Rp)", "Sell-in Saldo (Rp)", "Total Penjualan Excl FWA (Rp)", "Total Sell-in (Rp)", "Selisih (Rp)", "Qty SP"]
          : ["#", summaryGroupLabel, "DSE Active", "DSE Vacant", "Penjualan SP (Rp)", "Penjualan FWA (Rp)", "Penjualan Voucher (Rp)", "Penjualan Saldo (Rp)", "Total Penjualan (Rp)", "Qty SP"];
        const body = regionSummary.map((r, i) => includeCompare ? [
          i + 1, r.label, r.totalActive, r.totalVacant,
          sellinUploadAvailable ? r.asOfSp : r.nilaiSp, sellinUploadAvailable ? r.uploadSp : "",
          sellinUploadAvailable ? r.asOfVoucher : r.nilaiVoucher, sellinUploadAvailable ? r.uploadVou : "",
          sellinUploadAvailable ? r.asOfSaldo : r.nilaiSaldo, sellinUploadAvailable ? r.uploadSaldo : "",
          sellinUploadAvailable ? (r.asOfSp + r.asOfVoucher + r.asOfSaldo) : (r.nilaiSp + r.nilaiVoucher + r.nilaiSaldo),
          sellinUploadAvailable ? (r.uploadSp + r.uploadVou + r.uploadSaldo) : "",
          sellinUploadAvailable ? ((r.asOfSp + r.asOfVoucher + r.asOfSaldo) - (r.uploadSp + r.uploadVou + r.uploadSaldo)) : "",
          r.qtySp,
        ] : [
          i + 1, r.label, r.totalActive, r.totalVacant,
          r.nilaiSp, r.nilaiFwa, r.nilaiVoucher, r.nilaiSaldo, r.nilaiSp + r.nilaiFwa + r.nilaiVoucher + r.nilaiSaldo,
          r.qtySp,
        ]);
        const ws = buildXlsxSheet(head, body, includeCompare ? [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] : [2, 3, 4, 5, 6, 7, 8, 9]);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, summaryGroupLabel);
        XLSX.writeFile(wb, `Ringkasan_${summaryGroupLabel}_${periodeLabel}.xlsx`);
        showToast(`Export selesai — ${body.length} baris.`, "ok");
      } else {
        const rows = columnFilteredDse.filter((x) => {
          if (!dseSearch) return true;
          const s = dseSearch.toLowerCase();
          const r = x.r;
          return r.dse_code?.toLowerCase().includes(s) || r.dse_code_3id?.toLowerCase().includes(s) || r.ds_name?.toLowerCase().includes(s);
        });
        const codes = rows.map((x) => x.r.dse_code).filter(Boolean);
        let uploadByCode = {};
        const uploadPeriod = calViewMonth.slice(0, 7);
        const UP_CHUNK = 500;
        // UPDATE: tombol "Export Tampilan Saat Ini" ini jalan di Daily
        // MAUPUN Full Month (includeCompare bisa true di Daily juga),
        // tapi konsep "data pembanding" cuma valid di Full Month - jadi
        // layout berpasangan cuma dipakai kalau BENERAN mode bulan.
        const showCompareDse = periodMode === "bulan" && includeCompare;
        if (codes.length && showCompareDse) {
          for (let i = 0; i < codes.length; i += UP_CHUNK) {
            const chunk = codes.slice(i, i + UP_CHUNK);
            const { data: upRows } = await supabase.from("mf_dse_admin_sellin_upload")
              .select("dse_code, sellin_sp, sellin_vou, sellin_saldo, as_of_dt")
              .eq("period", uploadPeriod).eq("matched", true).in("dse_code", chunk);
            (upRows || []).forEach((u) => { uploadByCode[u.dse_code] = u; });
          }
        }
        const hasUpload = Object.keys(uploadByCode).length > 0;
        // BARU: tau tanggal as_of upload -> tarik ULANG total SP+Voucher+
        // Saldo (excl FWA) dari mf_dse_prod_ar tapi DIBATASI sampai
        // tanggal itu (bukan bulan penuh sampai hari ini) - dipakai itung
        // Selisih yg apple-to-apple sama Sellin Upload. Query dipecah PER
        // TANGGAL (fetchProdArPaged/datesBetween) - konsisten sama fix
        // "statement timeout" di fungsi export lain, bukan gte/lte lebar.
        let asOfSpByCode = {}, asOfVouByCode = {}, asOfSaldoByCode = {};
        const capturedAsOf = hasUpload ? Object.values(uploadByCode)[0]?.as_of_dt : null;
        if (hasUpload && capturedAsOf != null) {
          const startISO = `${uploadPeriod}-01`;
          const endISO = `${uploadPeriod}-${String(capturedAsOf).padStart(2, "0")}`;
          const arRows = await fetchProdArPaged(codes, datesBetween(startISO, endISO), "dse_code, nilai_sp, nilai_voucher, nilai_saldo");
          arRows.forEach((p) => {
            asOfSpByCode[p.dse_code] = (asOfSpByCode[p.dse_code] || 0) + fRaw(p.nilai_sp);
            asOfVouByCode[p.dse_code] = (asOfVouByCode[p.dse_code] || 0) + fRaw(p.nilai_voucher);
            asOfSaldoByCode[p.dse_code] = (asOfSaldoByCode[p.dse_code] || 0) + fRaw(p.nilai_saldo);
          });
        }
        // UPDATE (permintaan user - "ikuti layout web: exclude FWA,
        // tiap metrik bersebelahan sama Sell-in-nya"): showCompareDse ON
        // -> kolom berpasangan per metrik, FWA dikeluarkan (SAMA PERSIS
        // tabel "Bandingkan Data" di layar). showCompareDse OFF -> tetap
        // 5 kolom original.
        const head = showCompareDse
          ? ["#", "Kode DSE", "Partner", "Region", "Area", "District", "Nama DSE", "Status", "Penjualan SP (Rp)", "Sell-in SP (Rp)", "Penjualan Voucher (Rp)", "Sell-in Voucher (Rp)", "Penjualan Saldo (Rp)", "Sell-in Saldo (Rp)", "Total Penjualan Excl FWA (Rp)", "Total Sell-in (Rp)", "Selisih (Rp)", "Qty SP"]
          : ["#", "Kode DSE", "Partner", "Region", "Area", "District", "Nama DSE", "Status", "Penjualan SP (Rp)", "Penjualan FWA (Rp)", "Penjualan Voucher (Rp)", "Penjualan Saldo (Rp)", "Total Penjualan (Rp)", "Qty SP"];
        const body = rows.map((x, i) => {
          const u = uploadByCode[x.r.dse_code];
          if (!showCompareDse) {
            return [
              i + 1, x.r.dse_code, x.partnerVal || "", x.regionVal || "", x.branchVal || "", x.mcVal || "", x.namaVal || "", x.statusVal || "",
              x.nilaiSp, x.nilaiFwa, x.nilaiVoucher, x.nilaiSaldo, x.totalPenjualan,
              x.qtySp,
            ];
          }
          const uploadTotal = u ? (fRaw(u.sellin_sp) + fRaw(u.sellin_vou) + fRaw(u.sellin_saldo)) : null;
          // BARU (fix "ga balance di excel"): SP/Voucher/Saldo yg
          // DITAMPILKAN dibatasi as-of juga (SAMA kayak Total-nya), bukan
          // total sebulan penuh - biar SP+Voucher+Saldo = Total Excl FWA.
          const asOfSp = hasUpload && u ? (asOfSpByCode[x.r.dse_code] ?? x.nilaiSp) : null;
          const asOfVoucher = hasUpload && u ? (asOfVouByCode[x.r.dse_code] ?? x.nilaiVoucher) : null;
          const asOfSaldo = hasUpload && u ? (asOfSaldoByCode[x.r.dse_code] ?? x.nilaiSaldo) : null;
          const totalExclFwaAsOf = hasUpload && u ? (asOfSp + asOfVoucher + asOfSaldo) : null;
          return [
            i + 1, x.r.dse_code, x.partnerVal || "", x.regionVal || "", x.branchVal || "", x.mcVal || "", x.namaVal || "", x.statusVal || "",
            hasUpload && u ? asOfSp : x.nilaiSp, hasUpload && u ? fRaw(u.sellin_sp) : "",
            hasUpload && u ? asOfVoucher : x.nilaiVoucher, hasUpload && u ? fRaw(u.sellin_vou) : "",
            hasUpload && u ? asOfSaldo : x.nilaiSaldo, hasUpload && u ? fRaw(u.sellin_saldo) : "",
            hasUpload ? (totalExclFwaAsOf ?? (x.nilaiSp + x.nilaiVoucher + x.nilaiSaldo)) : (x.nilaiSp + x.nilaiVoucher + x.nilaiSaldo),
            hasUpload ? (uploadTotal ?? "") : "",
            hasUpload && u ? (totalExclFwaAsOf - uploadTotal) : "",
            x.qtySp,
          ];
        });
        const ws = buildXlsxSheet(head, body, showCompareDse ? [8, 9, 10, 11, 12, 13, 14, 15, 16, 17] : [8, 9, 10, 11, 12, 13]);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "DSE");
        XLSX.writeFile(wb, `Roster_DSE_${periodeLabel}.xlsx`);
        showToast(`Export selesai — ${body.length} baris.`, "ok");
      }
    } catch (e) {
      showToast(e.message || "Gagal export.", "error");
    } finally {
      setExportingSellinXlsx(false);
    }
  };


  // UPDATE (permintaan user - search suggestion dropdown): daftar saran
  // independen dari filteredDseList (yg bisa kepengaruh colFilters lain) -
  // cari lintas ID DSE (IM3), ID DSE (3ID), & Nama DSE, max 8 saran biar
  // dropdown ga kepanjangan.
  const searchSuggestions = useMemo(() => {
    const s = dseSearch.trim().toLowerCase();
    if (!s) return [];
    return enrichedDse
      .filter((x) => x.r.dse_code?.toLowerCase().includes(s) || x.r.dse_code_3id?.toLowerCase().includes(s) || x.r.ds_name?.toLowerCase().includes(s))
      .slice(0, 8)
      .map((x) => x.r);
  }, [dseSearch, enrichedDse]);

  // Begitu autoOpenCode diminta & baris-nya sudah ke-render (nunggu
  // filteredDseList ikut update dulu kalau dseSearch baru aja dipersempit
  // ke 1 kode), scroll baris itu ke tengah layar biar keliatan jelas.
  useEffect(() => {
    if (!autoOpenCode) return;
    const el = typeof document !== "undefined" ? document.getElementById(`dse-row-${autoOpenCode}`) : null;
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [autoOpenCode, filteredDseList]);

  // UPDATE (permintaan user - "seharusnya saat saya melakukan pencarian
  // namun level masih di partner, dia akan langsung mengarahkan ke dse
  // dan menampilkan popup seperti seharusnya"): dulu milih saran
  // pencarian CUMA ngisi kotak search + minta autoOpenCode - itu
  // asumsinya tabel level DSE SUDAH kebuka (baris `dse-row-{code}` ada
  // di DOM). Kalau summaryGroupBy masih di level lain (Partner/Region/
  // Area/District), baris DSE itu SAMA SEKALI ga di-render (tabelnya
  // beda, tabel ringkasan ter-grouping, bukan roster per-DSE) - jadi
  // autoOpenCode ga pernah ketemu elemennya, popup ga pernah kebuka.
  // Sekarang milih saran pencarian SEKALIGUS set filter Partner/Region/
  // Area/District ke hirarki milik DSE itu sendiri (biar DSE-nya pasti
  // kelihatan/ga ketutup filter manapun) & langsung lompat ke level DSE
  // (applyGroupBy("dse")) apapun level yg lagi aktif sebelumnya.
  const pickSearchSuggestion = (dse) => {
    runGuarded(() => {
      setPartnerFilter(dse.mdi || "");
      setRegionFilter(dse.region || "");
      setBranchFilter(dse.branch || "");
      setMcFilter(dse.mc || "");
      applyGroupBy("dse");
      setDseSearch(dse.dse_code);
      setSearchSuggestOpen(false);
      setAutoOpenCode(dse.dse_code);
    });
  };
  // ── Ringkasan (summary cards) — di-scope ke District yang sedang dipilih
  // + brand & tanggal yang aktif saat ini, DAN (bugfix - audit user:
  // "mengapa summary card nya tidak mengikuti filter yang aktif") ikut
  // `columnFilteredDse` (semua filter kolom lewat ikon corong - Status,
  // District, dst) - TAPI sengaja TETAP TIDAK ikut kotak "Cari DSE"
  // (dseSearch), supaya kartu ini ga flicker/kosong mendadak pas admin
  // lagi ngetik pencarian (beda sifatnya dgn filter kolom yg "dikunci").
  // Status DSE dan angka yg BARU DIEDIT (belum disimpan ke server) ikut
  // dihitung di sini juga - pakai `identity`/`entries` override yg sama
  // dgn yg dipakai baris tabel, supaya kartu ini langsung update
  // real-time saat admin mengetik, bukan baru berubah setelah tombol
  // Simpan ditekan.
  // UPDATE (permintaan user): akumulasi per Area & per Partner MENYUSUL -
  // utk sekarang summary-nya cuma per District yg sedang dipilih di filter atas.
  const mcSummary = useMemo(() => {
    let totalActive = 0, totalVacant = 0, totalInterview = 0;
    let qtySp = 0, nilaiSp = 0, nilaiFwa = 0, qtyVoucher = 0, nilaiVoucher = 0, nilaiSaldo = 0, totalPiutangRaw = 0, totalDibayar = 0;
    for (const x of columnFilteredDse) {
      const dse = x.r;
      const liveStatus = identity[dse.dse_code]?.dse_status ?? dse.dse_status ?? "";
      // UPDATE (status per tanggal): mode Daily (tanggal spesifik, bukan
      // hari ini) -> rekonstruksi status dari riwayat (resolveStatusAsOf).
      // Mode Full Month / hari ini -> tetap status LIVE (termasuk draft
      // editan blm disimpan, spt sebelumnya) biar real-time saat ngetik.
      const status = periodMode === "tanggal" ? resolveStatusAsOf(dse.dse_code, entryDate, statusEvents, liveStatus) : liveStatus;
      if (status === "Active") totalActive++;
      else if (status === "Vacant") totalVacant++;
      else if (status === "Interview") totalInterview++;
      const e = entries[dse.dse_code];
      if (e) {
        qtySp += fRaw(e.qty_sp); nilaiSp += fRaw(e.nilai_sp); nilaiFwa += fRaw(e.nilai_fwa);
        qtyVoucher += fRaw(e.qty_voucher); nilaiVoucher += fRaw(e.nilai_voucher);
        nilaiSaldo += fRaw(e.nilai_saldo);
      }
      // FIX BUG (laporan admin - "sudah melunaskan lebih dari 1 juta, tp
      // di hitungan total/sisa/piutang tidak sama"): Total Piutang/Total
      // Dibayar/Sisa Piutang di kartu Ringkasan ini dulu dihitung dari
      // `entries[dse].ar_piutang`/`.ar_bayar` - cache KOLOM HARIAN di
      // mf_dse_prod_ar, cuma ke-update kalau ADMIN NGETIK ULANG nilainya
      // di tab Input Harian. Sejak AR dipindah jadi per-transaksi
      // (ar_piutang_items + ar_piutang_payments, lihat `arItemsAgg` di
      // atas - SUMBER yg SAMA dipakai tabel baris per-DSE di bawah),
      // pembayaran lewat popup "Edit AR" TIDAK menyentuh kolom cache lama
      // itu lagi - makanya kartu Ringkasan ini keliatan "nyangkut" di
      // angka lama padahal baris tabelnya sendiri sudah benar/ter-update.
      // Diganti baca `arItemsAgg` (live, SAMA PERSIS sumber yg dipakai
      // kolom Total Piutang/Total Dibayar/Sisa Piutang di tabel) supaya
      // kartu Ringkasan & tabel selalu sinkron.
      const agg = arItemsAgg[dse.dse_code];
      if (agg) {
        totalPiutangRaw += agg.totalPiutang;
        totalDibayar += agg.totalDibayar;
      }
    }
    const tunggakan = totalPiutangRaw - totalDibayar;
    // UPDATE (permintaan user - "Total Piutang | Total Dibayar | Sisa
    // Piutang, cardnya seperti ini juga"): StatTiles tab AR sekarang
    // menambahkan Total Piutang & Total Dibayar di samping Sisa Piutang
    // (tunggakan) yg sudah ada, pakai label/urutan sama persis dgn kolom
    // tabel yg baru (Total Piutang, Total Dibayar, Sisa Piutang). Sumbernya
    // `arItemsAgg` (lihat FIX BUG di atas) - sama persis dgn yg dipakai
    // kolom tabel, bukan lagi cache harian mf_dse_prod_ar.
    const totalPiutang = totalPiutangRaw;
    return { totalAlokasi: columnFilteredDse.length, totalActive, totalVacant, totalInterview, qtySp, nilaiSp, nilaiFwa, qtyVoucher, nilaiVoucher, nilaiSaldo, tunggakan, totalDibayar, totalPiutang, totalPenjualan: nilaiSp + nilaiFwa + nilaiVoucher + nilaiSaldo };
  }, [columnFilteredDse, identity, entries, periodMode, entryDate, statusEvents, arItemsAgg]);

  // UPDATE (permintaan user - "harusnya angkanya saja yang loading namun
  // summary card placeholdernya selalu ada"): shell kartu Ringkasan (ikon,
  // label "Active / Vacant", "Total Penjualan", border/background) SELALU
  // tampil dari awal render - cuma angka di dalamnya yang diganti jadi
  // skeleton pulsing (NumSkeleton) selama load PERTAMA kali (loadingDse
  // && dseList masih kosong), biar ga ada layout-shift / spinner generik
  // yang nutupin seluruh kartu seperti sebelumnya.
  // UPDATE (permintaan user - "jika dia loading langsung tampilkan
  // animasi loading seperti biasa, agar terinformasi dengan sangat
  // baik"): dulu skeleton kartu Ringkasan (StatTile di atas) CUMA muncul
  // pas load PERTAMA kali (dseList msh kosong) - ganti filter/District
  // (yg datanya udah pernah ke-load sebelumnya) ga nampilin animasi apa2
  // sama sekali, angka lama nongol diam lalu tiba2 "lompat" ke angka
  // baru tanpa indikasi lagi proses. Sekarang skeleton pulse ini muncul
  // di SETIAP loadingDse=true, bukan cuma yg pertama - tabel baris DSE
  // sendiri TETAP ga di-skeleton-in (lihat komentar di bawah soal
  // row/popup ke-unmount), cuma kartu ringkasan angkanya aja.
  const isSummaryLoading = loadingDse;

  // ── Import massal Excel (opsional, sekunder) ──────────────────────────────
  const [staged, setStaged] = useState(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef(null);
  const onPickFile = async (fileList) => {
    const f = (fileList || [])[0];
    if (!f) return;
    const p = await parseWorkbook(f, isMPX ? (mpxMcFilter || lockedMc) : mcFilter);
    setStaged({ fileName: f.name, ...p });
    if (fileRef.current) fileRef.current.value = "";
  };
  const handleUpload = async () => {
    if (!staged || staged.error || !staged.rows?.length) return;
    // BARU (permintaan user - trace error): kalau ada kolom nilai yg
    // headernya ga ketemu di file (lihat parseWorkbook/missingCols), itu
    // berarti kolom itu akan TERSIMPAN SEBAGAI 0 utk SEMUA baris yg
    // diupload - ini akar masalah bug "penjualan SP kosong" sebelumnya.
    // Wajib dikonfirmasi eksplisit dulu, jangan silent-zero lagi.
    if (staged.missingCols?.length) {
      const labels = staged.missingCols.map((k) => COL_LABELS[k] || k).join(", ");
      const ok = window.confirm(`Kolom berikut TIDAK ditemukan di file "${staged.fileName}" dan akan tersimpan sebagai 0 untuk SEMUA baris:\n\n${labels}\n\nLanjutkan simpan? (Disarankan: Batalkan, lalu perbaiki nama header kolom di file Excel-nya dulu)`);
      if (!ok) return;
    }
    setUploading(true);
    try {
      const payload = staged.rows.map((r) => ({ ...r, uploaded_by: profile?.id || null, source_file: staged.fileName }));
      const { error } = await supabase.from("mf_dse_prod_ar").upsert(payload, { onConflict: "tanggal,dse_code" });
      if (error) throw error;
      showToast(`Berhasil disimpan — ${payload.length} baris.`, "ok");
      setStaged(null);
      loadDseAndEntries();
      fetchRiwayat(1, search);
    } catch (e) {
      showToast(e.message || "Gagal menyimpan data.", "error");
      logAppError({ module: "DSE_ProdAR", action: "handleUpload", context: { fileName: staged.fileName, rowCount: staged.rows.length, missingCols: staged.missingCols }, error: e, profile });
    } finally {
      setUploading(false);
    }
  };

  // ── Tab "Riwayat" ──────────────────────────────────────────────────────────
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [fetching, setFetching] = useState(false);
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [totals, setTotals] = useState({ qty_sp: 0, nilai_sp: 0, nilai_fwa: 0, qty_saldo: 0, nilai_saldo: 0, qty_voucher: 0, nilai_voucher: 0, ar_piutang: 0, ar_bayar: 0 });
  const [exportLoading, setExportLoading] = useState(false);
  // Laporan Tunggakan massal (semua DSE yg masih nunggak di akhir bulan
  // terpilih, calViewMonth) - lihat ArCetakBulkModal.
  const [bulkLoading, setBulkLoading] = useState(false);
  const [showCetakBulk, setShowCetakBulk] = useState(false);
  const [bulkList, setBulkList] = useState([]);

  const fetchRiwayat = useCallback(async (pg = 1, srch = search) => {
    setFetching(true);
    try {
      let q = supabase.from("mf_dse_prod_ar").select("*", { count: "exact" })
        .order("tanggal", { ascending: false }).order("dse_code", { ascending: true });
      if (dateFrom) q = q.gte("tanggal", dateFrom);
      if (dateTo) q = q.lte("tanggal", dateTo);
      if (srch) {
        const s = srch.replace(/[%_]/g, "");
        q = q.or(`dse_code.ilike.%${s}%,mc.ilike.%${s}%,ds_name.ilike.%${s}%,branch.ilike.%${s}%`);
      }
      const from = (pg - 1) * PAGE_SIZE;
      const { data, count, error } = await q.range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      setRows(data || []);
      setTotal(count || 0);
      setPage(pg);

      let tq = supabase.from("mf_dse_prod_ar").select("qty_sp,nilai_sp,nilai_fwa,qty_saldo,nilai_saldo,qty_voucher,nilai_voucher,ar_piutang,ar_bayar");
      if (dateFrom) tq = tq.gte("tanggal", dateFrom);
      if (dateTo) tq = tq.lte("tanggal", dateTo);
      if (srch) {
        const s = srch.replace(/[%_]/g, "");
        tq = tq.or(`dse_code.ilike.%${s}%,mc.ilike.%${s}%,ds_name.ilike.%${s}%,branch.ilike.%${s}%`);
      }
      const { data: all } = await tq.limit(50000);
      const sum = (all || []).reduce((a, r) => ({
        qty_sp: a.qty_sp + fRaw(r.qty_sp), nilai_sp: a.nilai_sp + fRaw(r.nilai_sp), nilai_fwa: a.nilai_fwa + fRaw(r.nilai_fwa),
        qty_saldo: a.qty_saldo + fRaw(r.qty_saldo), nilai_saldo: a.nilai_saldo + fRaw(r.nilai_saldo),
        qty_voucher: a.qty_voucher + fRaw(r.qty_voucher), nilai_voucher: a.nilai_voucher + fRaw(r.nilai_voucher),
        ar_piutang: a.ar_piutang + fRaw(r.ar_piutang), ar_bayar: a.ar_bayar + fRaw(r.ar_bayar),
      }), { qty_sp: 0, nilai_sp: 0, nilai_fwa: 0, qty_saldo: 0, nilai_saldo: 0, qty_voucher: 0, nilai_voucher: 0, ar_piutang: 0, ar_bayar: 0 });
      setTotals(sum);
    } catch (e) {
      showToast(e.message || "Gagal memuat data.", "error");
    } finally {
      setFetching(false);
    }
  }, [search, dateFrom, dateTo]);

  useEffect(() => { if (tab === "riwayat") fetchRiwayat(1, search); }, [tab, dateFrom, dateTo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const h = setTimeout(() => { setSearch(searchInput); if (tab === "riwayat") fetchRiwayat(1, searchInput); }, 350);
    return () => clearTimeout(h);
  }, [searchInput]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleExport = async () => {
    setExportLoading(true);
    try {
      let q = supabase.from("mf_dse_prod_ar").select("*").order("tanggal", { ascending: false }).order("dse_code", { ascending: true });
      if (dateFrom) q = q.gte("tanggal", dateFrom);
      if (dateTo) q = q.lte("tanggal", dateTo);
      const { data, error } = await q.limit(50000);
      if (error) throw error;
      const head = ["Tanggal", "Kode DSE", "District", "Area", "Nama DS", "Nama DSE", "Qty SP", "Nilai SP (Rp)", "Nilai FWA (Rp)", "Qty Saldo", "Nilai Saldo (Rp)", "Qty Voucher", "Nilai Voucher (Rp)", "Bayar AR (Rp)", "Sisa AR/Piutang (Rp)", "Catatan", "Terakhir Diperbarui"];
      const body = (data || []).map((r) => [
        r.tanggal, r.dse_code, r.mc || "", r.branch || "", r.ds_name || "", r.dse_name || "",
        fRaw(r.qty_sp), fRaw(r.nilai_sp), fRaw(r.nilai_fwa), fRaw(r.qty_saldo), fRaw(r.nilai_saldo), fRaw(r.qty_voucher), fRaw(r.nilai_voucher),
        fRaw(r.ar_bayar), fRaw(r.ar_piutang), r.catatan || "", r.updated_at || "",
      ]);
      const ws = buildXlsxSheet(head, body, [6, 7, 8, 9, 10, 11, 12, 13, 14]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "DSE Prod & AR");
      XLSX.writeFile(wb, `DSE_Prod_AR_${dateFrom || "semua"}_${dateTo || "semua"}.xlsx`);
      showToast(`Export selesai — ${body.length} baris.`, "ok");
    } catch (e) {
      showToast(e.message || "Gagal export.", "error");
    } finally {
      setExportLoading(false);
    }
  };

  // Ambil SEMUA transaksi piutang (semua DSE), kelompokkan per dse_code,
  // hitung status "s.d. akhir bulan terpilih" (computeArAsOf - sama persis
  // dgn yg dipakai laporan per-DSE), lalu saring yg masih > 0 (masih
  // nunggak) - dipakai utk cetak massal 1x jalan buat submit ke HR.
  const openCetakBulk = async () => {
    setBulkLoading(true);
    try {
      const { data: itemsData, error: e1 } = await supabase.from("ar_piutang_items").select("*, ar_piutang_payments(*)").is("deleted_at", null);
      if (e1) throw e1;
      const byDse = {};
      // Saring pembayaran yg sudah di-soft-delete (lihat migration
      // ar_piutang_soft_delete) - items-nya sendiri sudah disaring via
      // `.is("deleted_at", null)` di atas, tapi nested ar_piutang_payments(*)
      // ga ikut tersaring otomatis oleh PostgREST, jadi disaring di sini
      // sebelum masuk computeArAsOf (laporan cetak massal ke HR).
      (itemsData || []).forEach((it) => { (byDse[it.dse_code] = byDse[it.dse_code] || []).push({ ...it, ar_piutang_payments: (it.ar_piutang_payments || []).filter((p) => !p.deleted_at) }); });
      const codes = Object.keys(byDse);
      if (codes.length === 0) { showToast("Belum ada transaksi piutang tercatat.", "ok"); return; }
      const { data: dseRows } = await supabase.from("mf_dse_database").select("dse_code, dse_code_3id, ds_name, mc, branch").in("dse_code", codes);
      const dseMap = {};
      (dseRows || []).forEach((r) => { dseMap[r.dse_code] = r; });
      const cutoffISO = endOfMonthISO(calViewMonth);
      const list = codes.map((code) => ({
        dseCode: code,
        dseCode3id: dseMap[code]?.dse_code_3id || "",
        dseName: dseMap[code]?.ds_name || "",
        mc: dseMap[code]?.mc || "",
        branch: dseMap[code]?.branch || "",
        report: computeArAsOf(byDse[code], cutoffISO, calViewMonth),
      })).filter((r) => r.report.sisaAkhir > 0).sort((a, b) => b.report.sisaAkhir - a.report.sisaAkhir);
      if (list.length === 0) { showToast("Tidak ada DSE dengan tunggakan pada periode ini.", "ok"); return; }
      setBulkList(list);
      setShowCetakBulk(true);
    } catch (e) {
      showToast(e.message || "Gagal memuat data tunggakan.", "error");
    } finally {
      setBulkLoading(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const inputStyle = { width: "100%", height: 38, padding: "0 12px", borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 13.5, fontFamily: FONT, outline: "none", boxSizing: "border-box" };
  const dirtyCount = Object.values(dirty).filter(Boolean).length;

  // UPDATE (permintaan user - "perbaiki urutan sebaiknya, bertindak
  // sebagai ui ux profesional untuk tampilan hero card mobile": hanya
  // urutan row yg diubah, elemen/style di dalamnya TIDAK disentuh):
  // navigasi periode (◀ Full Month/Daily label ▶ + kalender) di-extract
  // jadi 1 variable JSX supaya bisa dipindah posisinya KHUSUS mobile
  // (isCardView) - ikut Judul+ModeToggle di desktop (sejajar title, spt
  // permintaan sebelumnya), tapi di mobile dipindah ke BAWAH Tabs
  // (Penjualan DSE/AR DSE), bukan di atasnya lagi. Alasan UX: user
  // sebaiknya menentukan "APA" (tab Penjualan vs AR) dulu sebelum
  // menentukan "KAPAN" (periode), bukan sebaliknya - urutan logis
  // top-down jadi: Judul → Tabs (apa) → Periode (kapan) → Filter/Search
  // (refine) → Ringkasan (hasil) → Toggle kelompok (cara pecah data,
  // persis di atas daftarnya). Markup & styling tiap elemen SAMA PERSIS,
  // cuma posisi render-nya yg beda antara desktop & mobile.
  // UPDATE (lihat dateLabelTiers/measureTextPx di atas): ref ke tombol
  // label tanggal + lebar aktualnya (di-ukur ulang tiap resize via
  // ResizeObserver, sama persis pola headerRight sebelumnya) - dipakai
  // buat milih tingkat format mana yg MUAT di box ini SEKARANG, bukan
  // breakpoint ukuran layar manual.
  // MOVED UP (bug fix - "row 2 pill nyangkut di tier terpendek"): blok ini
  // dulu dideklarasikan JAUH di bawah (sesudah periodNavEl), jadi
  // `selectorFitsRow1` belum ada saat periodNavEl/tombol tanggal dirender -
  // tombol itu cuma bisa pakai `isNarrowHeader` utk nentuin lebar fleksibel
  // vs 176px tetap, TIDAK TAHU dia lagi dipakai di row 1 atau row 2 (yg
  // box-nya jauh lebih lega). Dipindah ke atas sini biar tersedia duluan.
  const headerContainerRef = useRef(null);
  const headerMeasureRef = useRef(null);
  const [headerOverflow, setHeaderOverflow] = useState(false);
  useEffect(() => {
    const container = headerContainerRef.current;
    const measure = headerMeasureRef.current;
    if (!container || !measure || typeof ResizeObserver === "undefined") return undefined;
    const update = () => {
      const avail = container.clientWidth - 32; // padding "10px 16px" kiri+kanan .dseprod-header
      setHeaderOverflow(measure.scrollWidth > avail);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(container);
    return () => ro.disconnect();
  }, [entryDate, calViewMonth, periodMode]);
  // "apakah grup toggle+tanggal muat di row 1 di samping judul" - 100% dari
  // pengukuran DOM beneran (lihat effect di atas), bukan breakpoint pixel
  // yg ditebak. Dipakai jg di bawah (lihat pillFlexible) buat nentuin lebar
  // tombol tanggal, krn sekarang box-nya KETAHUAN lagi di row 1 atau row 2.
  const selectorFitsRow1 = !isNarrowHeader && !headerOverflow;

  const periodLabelBtnRef = useRef(null);
  const periodLabelPadL = width < 400 ? 6 : 8;
  const periodLabelPadR = width < 400 ? 16 : 22;
  const periodLabelFontSize = width < 400 ? 11 : 12.5;
  // UPDATE (permintaan user - "mengapa saat masih muat dia selalu 02
  // Nov, harusnya maksimalkan dari yang terlengkap" -> masih kejadian lagi
  // di layar 607px): canvas measureText (percobaan 1) ternyata ga akurat
  // (font cache canvas beda dari halaman). DIGANTI SPAN DOM beneran
  // (percobaan 2) - TAPI masih ada bug: sempat dipecah jadi 2 useEffect
  // terpisah (1 ngukur clientWidth ke state periodLabelBtnWidth, 1 lagi
  // baca state itu buat milih tier) - di render PERTAMA kedua effect itu
  // jalan dgn snapshot state yg SAMA (periodLabelBtnWidth msh 0 krn
  // setState dari effect pertama belum "nyampe"), jadi pemilihan tier
  // sempat kepilih berdasar avail=0 (fallback ke tier terpendek) & kalau
  // ga ada trigger re-measure lain sesudahnya (mis. konten box statis),
  // dia nyangkut di situ. Digabung jadi SATU effect: ResizeObserver
  // callback-nya LANGSUNG ngukur span & langsung milih tier (bukan lewat
  // state perantara periodLabelBtnWidth lagi) - jadi tiap kali box
  // berubah ukuran (termasuk pengukuran AWAL saat observe() pertama kali
  // dipanggil), hasilnya langsung akurat tanpa jeda 1-render yg bisa
  // "nyangkut".
  const measureSpanRef = useRef(null);
  const [dailyDateLabel, setDailyDateLabel] = useState("");
  useEffect(() => {
    const btn = periodLabelBtnRef.current;
    if (!btn || typeof ResizeObserver === "undefined") return undefined;
    const update = () => {
      const tiers = dateLabelTiers(entryDate);
      // btn.clientWidth = content+padding BUTTON itu sendiri (padding
      // tetap "0 6px" = 12px total, lihat style tombolnya) - dikurangi
      // dulu baru dikurangi lagi padding internal SPAN teksnya sendiri,
      // biar avail = lebar BENERAN yg tersisa utk teks.
      const avail = btn.clientWidth - 12 - periodLabelPadL - periodLabelPadR;
      let chosen = tiers[tiers.length - 1]; // default: belum ke-ukur / ga ada yg muat -> tier paling ringkas
      const el = measureSpanRef.current;
      if (avail > 0 && el) {
        if (el.style.fontSize !== `${periodLabelFontSize}px`) el.style.fontSize = `${periodLabelFontSize}px`;
        for (const txt of tiers) {
          el.textContent = txt;
          if (el.offsetWidth <= avail) { chosen = txt; break; }
        }
      }
      setDailyDateLabel(chosen);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(btn);
    return () => ro.disconnect();
  }, [entryDate, periodLabelPadL, periodLabelPadR, periodLabelFontSize]);
  // UPDATE (bug fix - "row 2 pill nyangkut di '02 Nov', gap kosong di
  // kiri row 2"): dulu lebar tombol tanggal cuma fleksibel kalau
  // `isNarrowHeader` (mobile) - di row 2 DESKTOP (selectorFitsRow1 false)
  // dia masih kena `maxWidth:176` yg SAMA PERSIS kayak pas di row 1 yg
  // sempit, padahal row 2 py ruang jauh lebih lega (ga lagi berbagi row
  // dgn judul). Akibatnya avail text selalu kecil -> ResizeObserver-nya
  // (lihat effect di atas) selalu nyangkut milih tier terpendek, & grup
  // toggle+pill ga pernah ngisi lebar row 2 (nyisa gap kosong di kiri,
  // krn pill-nya stuck kecil & parent-nya justifyContent:"flex-end").
  // `pillFlexible` = true kalau TIDAK di row 1 (mobile ATAU row 2) ->
  // tombol jadi flex:"1 1 auto" (growable, bukan capped 176px), jadi dia
  // otomatis MELEBAR ngisi sisa ruang row (sekaligus menutup gap kiri &
  // bikin box-nya cukup lebar utk tier "DD MMMM YYYY" penuh).
  const pillFlexible = isNarrowHeader || !selectorFitsRow1;
  const periodNavEl = (
    <div ref={periodRef} className="dseprod-periodnav" style={{ position: "relative", display: "flex", alignItems: "center", gap: 6, flex: isNarrowHeader ? "1 1 auto" : "0 1 auto", minWidth: 0 }}>
      {/* UPDATE (permintaan user - "arrownya dibuat kontras dan jika
          sudah limit itu diberi tahu"): warna panah dulu t.mid (abu2
          medium, keliatan pudar/kurang kontras di atas background putih)
          -> t.hi (warna teks paling gelap di file ini) biar lebih
          kontras & jelas ini tombol bisa diklik. Panah kanan (maju) yg
          kena limit (ga bisa maju lewat hari/bulan ini) dikasih `title`
          tooltip biar user tau KENAPA dia nonaktif/pudar, bukan cuma
          diem aja. */}
      {(() => {
        // UPDATE (permintaan user - "saat 1 November, klik panah kiri
        // harusnya tetap bisa, tapi yg tampil bukan tanggal terakhir
        // Oktober, melainkan Oktober dalam mode Full Month (krn Oktober
        // cuma bisa diisi per-bulan, bukan per-hari)"): dulu nge-mentok
        // total di sini (tombol dibikin "disabled" + bubble penjelasan,
        // onClick cuma munculin bubble tanpa pindah apa2). Sekarang kalau
        // lagi di Daily & udah di batas bawah (1 Nov 2026), klik panah
        // kiri TETAP jalan - tapi otomatis pindah ke mode Full Month &
        // nampilin bulan sebelumnya (Oktober), bukan diam di tempat.
        // Toggle Daily/Full Month di bulan itu sendiri sudah otomatis
        // ke-disable ke Full Month doang (lihat `dailyDisabled` /
        // DAILY_START_DATE check di toggle), jadi konsisten.
        const atDailyFloor = periodMode === "tanggal" && entryDate <= DAILY_START_DATE;
        const atPrevLimit = false; // tombol panah kiri tidak pernah mentok lagi (lihat UPDATE di atas)
        return (
          <button ref={prevNavBtnRef} className="dseprod-navbtn" title={periodMode === "bulan" ? "Bulan sebelumnya" : (atDailyFloor ? "Bulan sebelumnya (Oktober & seterusnya hanya Full Month)" : "Hari sebelumnya")}
            onClick={() => {
              if (atDailyFloor) {
                runGuarded(() => { setPeriodMode("bulan"); jumpToMonth(shiftMonth(calViewMonth, -1)); });
                return;
              }
              runGuarded(() => (periodMode === "bulan" ? jumpToMonth(shiftMonth(calViewMonth, -1)) : jumpToDay(shiftDay(entryDate, -1))));
            }}
            style={{ width: width < 400 ? 30 : 36, height: width < 400 ? 30 : 36, borderRadius: 10, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <ChevronDown size={14} style={{ transform: "rotate(90deg)" }} />
          </button>
        );
      })()}

      {/* UPDATE (permintaan user - "mengapa pada saat daily teks 2
          November 2026 nya ini tidak center buat dengan rapi"): dulu
          justifyContent:center nge-center GRUP teks+chevron sekaligus,
          jadinya teks keliatan geser dikit ke kiri drpd center asli
          box-nya (krn chevron di kanan narik "pusat grup" ke kiri).
          Sekarang chevron di-absolute-kan nempel di tepi kanan, teks
          dikasih flex:1 + textAlign:center sendiri - jadi teks SELALU
          center persis di tengah box, lepas dari lebar chevron. */}
      <button ref={periodLabelBtnRef} onClick={() => { if (periodMode === "tanggal") setPeriodOpen((v) => !v); }} className="dseprod-period-label"
        style={{ position: "relative", display: "flex", alignItems: "center", width: pillFlexible ? "auto" : 176, flex: pillFlexible ? "1 1 auto" : "0 1 176px", minWidth: pillFlexible ? 0 : 64, maxWidth: pillFlexible ? "none" : 176, height: width < 400 ? 30 : 36, padding: width < 400 ? "0 6px" : "0 6px", borderRadius: 10, border: `1px solid ${periodOpen && periodMode === "tanggal" ? t.teal : t.inputBd}`, background: periodOpen && periodMode === "tanggal" ? t.tealBg : t.inputBg, cursor: periodMode === "tanggal" ? "pointer" : "default", fontFamily: FONT, outline: "none", transition: "border-color 0.15s, background 0.15s" }}>
        {/* UPDATE (permintaan user - "arrow tertimpa text tanggalnya,
            pastikan aman"): box-nya lebih sempit skrg (140px) jadi teks
            panjang spt "2 November 2026" bisa nyenggol/ketiban chevron yg
            absolute di kanan - dikasih paddingRight sebesar ruang
            chevron (bukan 0) biar teks ke-reserve space-nya, tetap center
            TAPI ga pernah tumpang tindih sama chevron, truncate (…) kalau
            msh kurang lebar jg. */}
        {/* UPDATE (permintaan user - "bisakah dibuat gapnya selebar
            bagian kanan arrow agar proporsional dan seimbang"): dulu cuma
            paddingRight (reserve ruang chevron) tanpa paddingLeft -
            teksnya jadi keliatan nge-geser ke kiri lagi (gap kiri lebih
            sempit drpd gap kanan ke chevron). paddingLeft disamain persis
            dgn paddingRight biar teks beneran center SEIMBANG kiri-kanan. */}
        {/* UPDATE (permintaan user - "kelebaran jarak kirinya buat
            secukupnya saja, dan jika memungkinkan ditulis full saja utk
            penulisan bulannya"): box desktop (!isNarrowHeader) dilebarkan
            dikit (140 -> 176px) supaya nama bulan PANJANG ("2 November
            2026", bahkan "2 September 2026" yg paling panjang) muat tanpa
            kepotong - jadi balik pakai format panjang lagi di desktop.
            Padding kiri-kanan teks dikecilkan jauh (18 -> 8/22, GA
            simetris lagi) krn skrg teksnya sendiri udah ngisi hampir
            semua lebar box - paddingLeft cuma "secukupnya" (8px), sisa
            reserve lebih besar di kanan (22px) khusus utk chevron. */}
        {/* UPDATE (permintaan user - "buat transisinya sangat rapi
            pastikan semua ukuran terlihat jelas dan maksimal"): key
            sekarang ikut nyertain TEKS hasil (dailyDateLabel) itu sendiri,
            bukan cuma entryDate - jadi tiap kali box di-resize sampai
            pindah tingkat detail (mis. "02 November 2026" -> "02 Nov
            2026"), .periodFade tetap ke-trigger crossfade halus persis
            spt ganti tanggal, ga pernah "loncat" teks mendadak tanpa
            transisi. */}
        <span key={periodMode === "bulan" ? calViewMonth : dailyDateLabel} className="periodFade" style={{ flex: 1, textAlign: "center", paddingLeft: width < 400 ? 6 : 8, paddingRight: width < 400 ? 16 : 22, fontSize: width < 400 ? 11 : 12.5, fontWeight: 700, color: t.hi, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "clip" }}>
          {periodMode === "bulan"
            ? (isNarrowHeader ? `${MONTH_NAMES_SHORT[Number(calViewMonth.slice(5, 7)) - 1]} ${calViewMonth.slice(0, 4)}` : `${MONTH_NAMES[Number(calViewMonth.slice(5, 7)) - 1]} ${calViewMonth.slice(0, 4)}`)
            : dailyDateLabel}
        </span>
        <ChevronDown size={width < 400 ? 11 : 13} color={periodMode === "tanggal" ? t.lo : t.line} style={{ position: "absolute", right: width < 400 ? 6 : 10, top: "50%", flexShrink: 0, transform: `translateY(-50%) ${periodOpen && periodMode === "tanggal" ? "rotate(180deg)" : ""}`, transition: "transform 0.15s" }} />
      </button>

      {(() => {
        const atLimit = periodMode === "bulan" ? calViewMonth >= todayISO().slice(0, 7) : entryDate >= todayISO();
        const limitMsg = periodMode === "bulan" ? "Sudah di bulan berjalan, belum bisa maju ke bulan depan" : "Sudah di tanggal hari ini, belum bisa maju ke tanggal depan";
        return (
          <button ref={nextNavBtnRef} className="dseprod-navbtn"
            onMouseEnter={() => { if (atLimit) showNextLimitHint(); }}
            onMouseLeave={() => { if (atLimit) setNextLimitHint(false); }}
            onClick={() => { if (atLimit) { flashNextLimitHint(); return; } runGuarded(() => (periodMode === "bulan" ? jumpToMonth(shiftMonth(calViewMonth, 1)) : jumpToDay(shiftDay(entryDate, 1)))); }}
            style={{ width: width < 400 ? 30 : 36, height: width < 400 ? 30 : 36, borderRadius: 10, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: atLimit ? t.line : t.hi, cursor: atLimit ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <ChevronDown size={14} style={{ transform: "rotate(-90deg)" }} />
          </button>
        );
      })()}

      {/* UPDATE (permintaan user - "ini juga tertutup oleh container,
          pastikan dapat terlihat dengan jelas"): tooltip custom (bubble
          gelap + panah kecil) dipindah ke portal document.body,
          position:fixed dihitung dari nextLimitHintPos (bukan lagi
          position:absolute di dalam .dseprod-mastercard yg overflow:
          hidden - makanya kepotong). Sama persis pola popup kalender
          Daily (periodPopPos) di bawah. */}
      {nextLimitHint && nextLimitHintPos && typeof document !== "undefined" && createPortal(
        <div className="periodFade" style={{ position: "fixed", bottom: nextLimitHintPos.bottom, left: nextLimitHintPos.left, width: nextLimitHintPos.maxWidth, background: t.hi, color: "#fff", fontSize: 11, fontWeight: 600, lineHeight: 1.4, padding: "7px 11px", borderRadius: 9, whiteSpace: "normal", wordBreak: "break-word", boxShadow: "0 10px 24px rgba(0,0,0,0.28)", zIndex: 400, pointerEvents: "none" }}>
          {periodMode === "bulan" ? "Sudah di bulan berjalan, belum bisa maju ke bulan depan" : "Sudah di tanggal hari ini, belum bisa maju ke tanggal depan"}
          <div style={{ position: "absolute", top: "100%", left: nextLimitHintPos.arrowLeft, width: 0, height: 0, borderLeft: "5px solid transparent", borderRight: "5px solid transparent", borderTop: `5px solid ${t.hi}` }} />
        </div>,
        document.body
      )}

      {prevLimitHint && prevLimitHintPos && typeof document !== "undefined" && createPortal(
        <div className="periodFade" style={{ position: "fixed", bottom: prevLimitHintPos.bottom, left: prevLimitHintPos.left, width: prevLimitHintPos.maxWidth, background: t.hi, color: "#fff", fontSize: 11, fontWeight: 600, lineHeight: 1.4, padding: "7px 11px", borderRadius: 9, whiteSpace: "normal", wordBreak: "break-word", boxShadow: "0 10px 24px rgba(0,0,0,0.28)", zIndex: 400, pointerEvents: "none" }}>
          Pencatatan Daily baru dimulai 1 November 2026 - untuk bulan sebelumnya, gunakan Full Month
          <div style={{ position: "absolute", top: "100%", left: prevLimitHintPos.arrowLeft, width: 0, height: 0, borderLeft: "5px solid transparent", borderRight: "5px solid transparent", borderTop: `5px solid ${t.hi}` }} />
        </div>,
        document.body
      )}

      {periodOpen && periodMode === "tanggal" && periodPopPos && typeof document !== "undefined" && createPortal(
        <div ref={periodMenuRef} className="periodFade" style={{ position: "fixed", top: periodPopPos.top, left: periodPopPos.left - 264, zIndex: 300, width: 264, maxWidth: "calc(100vw - 32px)", borderRadius: 16, border: `1px solid ${t.line}`, background: t.card, boxShadow: "0 16px 40px rgba(0,0,0,0.22)", padding: 14 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            {/* UPDATE (permintaan user - sama alasan dgn panah kiri utama
                di periodnav, lihat UPDATE di prevNavBtnRef di atas): panah
                kiri di kalender Daily ini jg dulu ke-disable total pas
                sampai November 2026 - sekarang tetap bisa diklik, tapi
                klik-nya pindah ke mode Full Month + bulan sebelumnya
                (Oktober), sekalian nutup popup kalender ini (krn Full
                Month ga pakai kalender hari, pakai label bulan polos). */}
            <button onClick={() => {
                if (calViewMonth <= DAILY_START_DATE.slice(0, 7)) {
                  runGuarded(() => { setPeriodMode("bulan"); jumpToMonth(shiftMonth(calViewMonth, -1)); setPeriodOpen(false); });
                  return;
                }
                setCalViewMonth(shiftMonth(calViewMonth, -1));
              }}
              title={calViewMonth <= DAILY_START_DATE.slice(0, 7) ? "Bulan sebelumnya (Oktober & seterusnya hanya Full Month)" : "Bulan sebelumnya"}
              style={{ width: 28, height: 28, borderRadius: 7, border: "none", background: t.sub, color: t.mid, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <ChevronDown size={13} style={{ transform: "rotate(90deg)" }} />
            </button>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: t.hi }}>
              {MONTH_NAMES[Number(calViewMonth.slice(5, 7)) - 1]} {calViewMonth.slice(0, 4)}
            </div>
            <button onClick={() => setCalViewMonth(shiftMonth(calViewMonth, 1))} disabled={calViewMonth >= todayISO().slice(0, 7)}
              style={{ width: 28, height: 28, borderRadius: 7, border: "none", background: t.sub, color: calViewMonth >= todayISO().slice(0, 7) ? t.line : t.mid, cursor: calViewMonth >= todayISO().slice(0, 7) ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <ChevronDown size={13} style={{ transform: "rotate(-90deg)" }} />
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", marginBottom: 2 }}>
            {DAY_NAMES_SHORT.map((lbl, i) => (
              <div key={i} style={{ textAlign: "center", fontSize: 10, fontWeight: 700, color: t.lo, padding: "4px 0" }}>{lbl}</div>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2 }}>
            {buildMonthGrid(calViewMonth).map((iso, i) => {
              if (!iso) return <div key={i} />;
              const isSelected = iso === entryDate;
              const isToday = iso === todayISO();
              const isFuture = iso > todayISO();
              const isBeforeDailyStart = iso < DAILY_START_DATE;
              const isDisabled = isFuture || isBeforeDailyStart;
              return (
                <button key={iso} disabled={isDisabled}
                  onClick={() => runGuarded(() => { jumpToDay(iso); setPeriodOpen(false); })}
                  title={isFuture ? "Tanggal belum tiba" : isBeforeDailyStart ? "Pencatatan Daily baru dimulai 1 November 2026 - gunakan Full Month" : fmtLongDate(iso)}
                  style={{
                    aspectRatio: "1", borderRadius: 8, border: isToday && !isSelected ? `1.5px solid ${t.teal}` : "none",
                    background: isSelected ? t.teal : "transparent", color: isDisabled ? t.line : isSelected ? "#fff" : t.hi,
                    fontSize: 12, fontWeight: isSelected || isToday ? 700 : 500, cursor: isDisabled ? "default" : "pointer",
                    fontFamily: FONT, display: "flex", alignItems: "center", justifyContent: "center",
                  }}>
                  {Number(iso.slice(8, 10))}
                </button>
              );
            })}
          </div>
        </div>,
        document.body
      )}
    </div>
  );

  // UPDATE (permintaan user - "buat dia di samping Daily agar rapi"):
  // tombol Tutup/Buka Detail dulu nempel di baris judul (jauh dari
  // Daily/Full Month) - sekarang di-extract jadi elemen bersama
  // (persis pola periodNavEl di atas) & dirender NEMPEL LANGSUNG di
  // sebelah toggle Daily/Full Month, baik di desktop (dseprod-controls)
  // maupun mobile (baris modetoggle+periodNavEl di bawah judul).
  // UPDATE (permintaan user - "untuk tampilan mobile tombol tutup/buka
  // detail ini terlalu tinggi, buat lebih compact agar tidak makan
  // space"): di mobile (isNarrowHeader) dia sejajar judul yg cuma
  // setinggi ~36px (icon chip) - tombolnya kemarin ikut ukuran besar
  // punya versi desktop (44px, sama tinggi dgn toggle Daily/Full Month)
  // jadi keliatan nge-blok & lebih tinggi dari judul. Sekarang di-pisah:
  // compact (28px) khusus mobile, ukuran lama (44px) dipertahankan cuma
  // di desktop (sejajar toggle Daily/Full Month yg jg 44px).
  // UPDATE (permintaan user - "hilangkan textnya, cukup iconnnya, dan
  // ubah menjadi paling kanan"): tombol disederhanakan jadi icon-only
  // (persegi, tanpa label teks) & dirender SEKALI sbg anak paling
  // terakhir dari .dseprod-header (sibling setelah .dseprod-title &
  // .dseprod-header-right), supaya selalu nempel di ujung kanan baris
  // header, baik desktop maupun mobile.
  // UPDATE (bug report - "di width ~721px title+toggle+picker numpuk di
  // row 1, collapse-nya sendirian ketendang ke row 2, posisinya miring ke
  // kiri"): akar masalahnya flex-wrap biasa cuma bisa "mewrap" item
  // TERAKHIR (collapseBtnEl) sendirian begitu title+header-right udah pas-
  // pasan muat di row 1 - urutan DOM title,header-right,collapse gak bisa
  // bikin collapse TETAP nempel di title sementara header-right yg justru
  // pindah row. Solusi: breakpoint JS baru `isMidHeader` (640-750px, di
  // ANTARA isNarrowHeader & lebar penuh) - di rentang ini title & collapse
  // dibungkus 1 wrapper flex (.dseprod-header-top, justify-content:space-
  // between, flex:"1 1 100%") yg SELALU jadi row 1 sendiri (collapse
  // nempel kanan row 1), & .dseprod-header-right (toggle+picker) dipaksa
  // flexBasis 100% jadi row 2 sendiri. Di luar rentang itu (desktop lebar
  // ATAU isNarrowHeader) struktur & posisi persis seperti sebelumnya -
  // collapse tetap di ujung kanan baris header (termasuk display:flex
  // header-right yg flex:1 ngisi ruang tengah), gak ada yg berubah.
  // UPDATE (permintaan user, verbatim ALL CAPS - "paksakan dulu ringkas
  // penanggalan, baru jika 02 Nov juga tidak muat lagi, baru pindah ke
  // row 2"): breakpoint JS tetap (750 lalu 680) KEDUANYA terbukti SALAH
  // di sesi ini - keduanya cuma hasil hitung manual kira2 lebar teks yg
  // selalu beda dari rendering beneran (font rendering, zoom, locale,
  // dst beda2). Dibuang total pendekatan "tebak pixel breakpoint",
  // diganti PENGUKURAN OVERFLOW BENERAN via DOM, persis filosofi yg
  // sudah dipakai dateLabelTiers/measureSpanRef di atas: bikin KLONING
  // tak-terlihat (headerMeasureRef, lihat JSX di bawah) berisi elemen2
  // row 1 PERSIS SAMA (title, mode toggle, period-nav) TAPI label
  // tanggalnya SELALU dipaksa ke tier TERSEMPIT ("02 Nov"/bulan-short) -
  // ini merepresentasikan skenario "tanggal sudah seringkas mungkin".
  // Lebar natural klon ini (scrollWidth, nowrap, tanpa dibatasi lebar
  // kontainer) dibandingkan ke lebar tersedia beneran (clientWidth
  // .dseprod-header dikurangi padding kiri-kanannya, 16+16=32) via
  // ResizeObserver (headerContainerRef, mengamati .dseprod-header
  // sendiri). HANYA kalau klon-tersempit itu MASIH kepanjangan
  // (scrollWidth > avail) baru isMidHeader jadi true & dipaksa ke row 2 -
  // jadi urutannya PERSIS sesuai permintaan: ringkas dulu (klon sudah di
  // tier tersempit), baru kalau itu pun ga cukup, pindah row. Tidak ada
  // lagi angka breakpoint yg ditebak manual.
  const collapseBtnEl = (
    <button onClick={() => setHeroCollapsed((v) => !v)}
      title={heroCollapsed ? "Buka Detail" : "Tutup Detail"}
      aria-label={heroCollapsed ? "Buka Detail" : "Tutup Detail"}
      style={{ display: "flex", alignItems: "center", justifyContent: "center", width: isNarrowHeader ? 28 : 36, height: isNarrowHeader ? 28 : 36, padding: 0, borderRadius: isNarrowHeader ? 8 : 10, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, cursor: "pointer", fontFamily: FONT, flexShrink: 0, transition: "background 0.2s" }}>
      <ChevronUp size={isNarrowHeader ? 13 : 16} style={{ transform: heroCollapsed ? "rotate(180deg)" : "none", transition: "transform 0.35s cubic-bezier(0.4, 0, 0.2, 1)", flexShrink: 0 }} />
    </button>
  );

  // UPDATE (permintaan user - "buat seperti PNL control center... ini
  // dibuat disub menu Control Center di menu Prod & AR, namun ini hanya
  // bisa dilihat oleh role spm sumatera"): category "control-center"
  // dirender sbg EARLY RETURN terpisah total dari layout dse/dso/hoa di
  // bawah (semua hooks di atas titik ini TETAP jalan tiap render, sesuai
  // Rules of Hooks - cuma JSX hasil akhirnya yg beda). Akses sudah
  // dipastikan ganda: getCategoryOptionsForRole (dipakai page.jsx utk
  // nunjukin/nyembunyiin pill-nya) + isSPM check di sini juga, biar ga
  // bisa diakses via URL/state manipulasi oleh role lain.
  if (category === "control-center") {
    // UPDATE (permintaan user - "control centernya bisa diakses sesuai
    // data yang bisa diakses oleh partner dan region, namun untuk upload
    // database dse hanya bisa oleh spmsumatera, namun mereka bisa tracking
    // mana yang belum isi dan pengisian hariannya"): tab "Monitoring"
    // (DSE_ControlCenter) sekarang dibuka juga utk isAdminLevel
    // (admin_partner/admin_circle/admin_region) - datanya OTOMATIS
    // ke-filter cuma wilayah/partner mereka sendiri krn RLS di tabel
    // mf_dse_database/mf_dse_prod_ar/mf_dse_info_periods & RPC
    // mf_dse_prod_ar_distinct_mc sudah di-scope per role (lihat migration
    // dse_prod_ar_distinct_mc_allow_admin_level). Tab "Database DSE"
    // (upload/kelola roster DSE) TETAP khusus isSPM saja sesuai instruksi.
    const canViewControlCenter = isSPM || isAdminLevel;
    return (
      <div style={{ fontFamily: FONT, color: t.hi }}>
        {!canViewControlCenter ? (
          <div style={{ padding: 40, textAlign: "center", color: t.mid, fontSize: 13 }}>Fitur ini khusus untuk role SPM Sumatera.</div>
        ) : (
          <>
            {/* UPDATE (permintaan user - "buat dia di dalam menu control
                center saja"): toggle sub-tab Monitoring / Database DSE,
                di atas konten kategori Control Center. Sub-tab "Database
                DSE" cuma ditampilkan utk isSPM - admin_partner/circle/
                region cuma lihat Monitoring (tracking pengisian), tidak
                bisa upload/kelola roster DSE. */}
            {isSPM && (
              <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
                <button onClick={() => setCcSubTab("monitor")}
                  style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 9, border: `1px solid ${ccSubTab === "monitor" ? t.blue : t.inputBd}`, background: ccSubTab === "monitor" ? t.blueBg : t.inputBg, color: ccSubTab === "monitor" ? t.blue : t.mid, fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: FONT }}>
                  <Layers size={14} /> Monitoring
                </button>
                <button onClick={() => setCcSubTab("database")}
                  style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 9, border: `1px solid ${ccSubTab === "database" ? t.blue : t.inputBd}`, background: ccSubTab === "database" ? t.blueBg : t.inputBg, color: ccSubTab === "database" ? t.blue : t.mid, fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: FONT }}>
                  <Database size={14} /> Database DSE
                </button>
              </div>
            )}
            {isSPM && ccSubTab === "database" ? (
              <SDP_DseDatabase theme={theme} profile={profile} />
            ) : (
              <DSE_ControlCenter theme={theme} profile={profile} />
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div style={{ fontFamily: FONT, color: t.hi }}>
      {/* Span pengukur teks label tanggal (lihat measureLabelPx di atas) -
          posisinya di luar layar & tak terlihat (visibility:hidden + fixed
          off-screen), tapi tetap ikut flow DOM normal (bukan display:none)
          biar offsetWidth-nya valid/akurat. */}
      <span ref={measureSpanRef} aria-hidden="true" style={{ position: "fixed", top: -9999, left: -9999, visibility: "hidden", whiteSpace: "nowrap", pointerEvents: "none", fontFamily: FONT, fontWeight: 700 }} />
      {/* Klon pengukur overflow row 1 header (lihat selectorFitsRow1 di atas) -
          mereplikasi persis elemen row 1 (title, mode toggle, period-nav)
          TAPI label tanggalnya DIPAKSA ke tier paling ringkas ("02 Nov"
          dsb) - lebar natural (scrollWidth) klon ini dibandingkan ke
          lebar tersedia beneran utk nentuin apakah row 2 beneran
          dibutuhkan. position:fixed off-screen + visibility:hidden (bukan
          display:none) spt measureSpanRef, biar offsetWidth/scrollWidth-nya
          valid tapi gak keliatan/gak ngaruh ke layout asli. */}
      <div ref={headerMeasureRef} aria-hidden="true" style={{ position: "fixed", top: -9999, left: -9999, visibility: "hidden", pointerEvents: "none", display: "flex", alignItems: "center", flexWrap: "nowrap", whiteSpace: "nowrap", gap: 12, fontFamily: FONT }}>
        {/* Klon title ini SUDAH SEJAK AWAL whiteSpace:"nowrap" tanpa
            overflow/textOverflow apapun (lebar natural PENUH), jadi sudah
            konsisten dgn title asli yg sekarang jg dibuat rigid
            (flexShrink:0, lihat .dseprod-title-text di render asli) -
            headerOverflow di atas MEMANG ngukur title di lebar penuhnya,
            bukan versi yg bisa menyusut/kepotong, jadi keputusan row1 vs
            row2 akurat thd title yg sekarang never-truncate. */}
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ width: 36, height: 36, flexShrink: 0 }} />
          <div style={{ fontSize: 19, fontWeight: 700, letterSpacing: -0.3, whiteSpace: "nowrap" }}>DSE Prod. &amp; AR</div>
        </div>
        {/* UPDATE (permintaan user - "untuk ar ini cukup full month saja"):
            klon toggle Daily/Full Month + date-nav pill ini cuma relevan
            kalau grup aslinya (lihat render asli di bawah) beneran
            dirender - tab AR sekarang menyembunyikan grup itu (lihat
            `tab !== "ar"` di render asli), jadi klon pengukurnya HARUS
            ikutan disembunyikan jg di tab AR, biar scrollWidth yg diukur
            `selectorFitsRow1` gak kehitung kelebaran (nganggep toggle+nav
            masih ada padahal udah gak dirender). */}
        {(
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {tab !== "ar" && (
          <div style={{ display: "flex", alignItems: "center", gap: 2, height: 36, padding: 3 }}>
            <div style={{ height: 30, padding: "0 13px", display: "flex", alignItems: "center", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap" }}>Daily</div>
            <div style={{ height: 30, padding: "0 13px", display: "flex", alignItems: "center", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap" }}>Full Month</div>
          </div>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ width: 36, height: 36, flexShrink: 0 }} />
            <div style={{ height: 36, padding: "0 6px", display: "flex", alignItems: "center" }}>
              <span style={{ paddingLeft: 8, paddingRight: 22, fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap" }}>
                {periodMode === "bulan" ? `${MONTH_NAMES_SHORT[Number(calViewMonth.slice(5, 7)) - 1]} ${calViewMonth.slice(0, 4)}` : dateLabelTiers(entryDate)[3]}
              </span>
            </div>
            <div style={{ width: 36, height: 36, flexShrink: 0 }} />
          </div>
        </div>
        )}
        <div style={{ width: 36, height: 36, flexShrink: 0 }} />
      </div>
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      {/* UPDATE (bug report - "saya klik arrow kiri, tanggalnya tidak
          berubah"): dialog konfirmasi "Ada perubahan belum disimpan" ini
          dulu zIndex:200 - jauh DI BAWAH popup edit DSE (zIndex:9500),
          history modal (9700), dst. Begitu ada baris yg dirty & admin
          klik prev/next tanggal DI DALAM popup yg lagi kebuka, dialog ini
          SEBENARNYA muncul (runGuarded() emang nge-trigger-nya) tapi
          ketutup total sama popup yg z-index-nya lebih tinggi - keliatan
          kayak klik-nya ga ngapa2in padahal yg bener cuma ketutup. Naikin
          ke 9900, tertinggi di seluruh file ini, krn ini blocking dialog
          yg HARUS selalu di atas apapun yg lagi kebuka. */}
      {/* UPDATE (permintaan user - screenshot dialog "Ada perubahan belum
          disimpan", "perbaiki UI nya"): dulu polos banget (ga ada
          icon/badge peringatan, border-radius 14 beda sendiri dari modal
          lain yg konsisten 16/20, ga ada animasi masuk, tombol polos
          tanpa icon) - dipoles biar SAMA PERSIS pola visual dgn modal
          konfirmasi lain di file ini (vacantConfirmModal/ojtConfirmModal/
          nameChangeModal): badge icon bulat warna amber (ini peringatan,
          bukan aksi destructive merah - makanya beda dari Vacant/OJT yg
          emang merah/amber solid), card border-radius 16, boxShadow +
          animasi modalPopIn yg sama, tombol2 dikasih icon biar aksinya
          lebih cepat ditangkep mata (Save/Trash2/X). */}
      {pendingGuardedAction && (
        <div style={{ position: "fixed", inset: 0, zIndex: 9900, background: "rgba(15,23,32,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ width: "100%", maxWidth: 380, background: t.card, borderRadius: 16, padding: 20, boxShadow: "0 24px 60px rgba(0,0,0,0.35)", fontFamily: FONT, animation: "modalPopIn 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 999, background: t.amberBg, color: t.amber, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <AlertTriangle size={16} />
              </div>
              <div style={{ fontSize: 14.5, fontWeight: 800, color: t.hi }}>Ada Perubahan Belum Disimpan</div>
            </div>
            <div style={{ fontSize: 12.5, color: t.mid, lineHeight: 1.6, marginBottom: 18 }}>
              Kamu punya <strong style={{ color: t.hi }}>{dirtyCount} DSE</strong> dengan perubahan yang belum disimpan. Simpan dulu sebelum lanjut, atau buang perubahannya?
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button onClick={handleConfirmSave} style={{ height: 38, borderRadius: 9, border: "none", background: t.teal, color: "#fff", fontWeight: 700, fontSize: 12.5, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 7 }}>
                <Save size={13} /> Simpan &amp; Lanjutkan
              </button>
              <button onClick={handleConfirmDiscard} style={{ height: 38, borderRadius: 9, border: `1px solid ${t.red}55`, background: t.redBg, color: t.red, fontWeight: 700, fontSize: 12.5, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 7 }}>
                <Trash2 size={13} /> Buang Perubahan &amp; Lanjutkan
              </button>
              <button onClick={() => setPendingGuardedAction(null)} style={{ height: 36, borderRadius: 9, border: "none", background: "transparent", color: t.mid, fontWeight: 600, fontSize: 12.5, cursor: "pointer" }}>
                Batal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* UPDATE (permintaan user - "animasi berhasilnya apakah bisa sperti
          animasi berhasil di promotor tracking system"): overlay sukses
          full-screen (kartu putih melayang, Lottie checkmark + sound, lalu
          auto-hilang ~2.6 detik) - PERSIS pola visual "Berhasil Diajukan"
          di app/promotor/page.jsx, cuma teks/datanya disesuaikan (DSE yg
          baru disimpan, bukan nomor HP). zIndex 9950 - di atas popup edit
          DSE (9500) & bahkan di atas dialog guard "Ada Perubahan Belum
          Disimpan" (9900), krn sekarang popup TIDAK auto-close pas Simpan
          (lihat perubahan renderSaveButton) jadi overlay ini harus tetap
          kelihatan nimpa popup yg masih kebuka. */}
      {/* Popup konfirmasi "Tidak Ada Penjualan" - sengaja 2 langkah (tombol
          lalu popup) supaya tidak terklik tidak sengaja, & isinya menjelaskan
          dampaknya dgn gamblang: hanya status pengisian, bukan angka. */}
      {noSalesConfirm && typeof document !== "undefined" && createPortal(
        <div style={{ position: "fixed", inset: 0, zIndex: 9950, background: "rgba(15,23,32,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
          onClick={(ev) => { if (ev.target === ev.currentTarget && !noSalesBusy) setNoSalesConfirm(null); }}>
          <div style={{ width: "100%", maxWidth: 380, background: t.card, borderRadius: 20, padding: "22px 22px 18px", boxShadow: "0 30px 80px rgba(15,23,32,0.3)", fontFamily: FONT, animation: "dseSuccessPop .34s cubic-bezier(.19,1.28,.32,1.02) both" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 11, marginBottom: 12 }}>
              <div style={{ width: 42, height: 42, borderRadius: 13, background: noSalesConfirm === "mark" ? t.blueBg : t.redBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                {noSalesConfirm === "mark" ? <CalendarX size={20} color={t.blue} /> : <X size={20} color={t.red} />}
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 15.5, fontWeight: 800, color: t.hi }}>
                  {noSalesConfirm === "mark" ? "Konfirmasi tidak ada penjualan?" : "Batalkan tanda ini?"}
                </div>
                <div style={{ fontSize: 12, color: t.mid, marginTop: 2 }}>{activeEntryMc} &middot; {entryDate}</div>
              </div>
            </div>
            <div style={{ fontSize: 12.5, color: t.mid, lineHeight: 1.6, background: t.sub, border: `1px solid ${t.line}`, borderRadius: 12, padding: "11px 13px" }}>
              {noSalesConfirm === "mark" ? (
                <>
                  Kamu menyatakan bahwa pada tanggal ini District tersebut <b style={{ color: t.hi }}>memang tidak ada penjualan sama sekali</b>.
                  <div style={{ marginTop: 8 }}>
                    <div>&bull; Hanya memengaruhi <b style={{ color: t.hi }}>status pengisian</b> di Control Center.</div>
                    <div>&bull; <b style={{ color: t.hi }}>Tidak</b> menyimpan atau mengubah angka penjualan apa pun.</div>
                    <div>&bull; Kalau ternyata ada penjualan, tinggal isi seperti biasa &mdash; hitungannya otomatis kembali ke jumlah DSE yang mengisi.</div>
                  </div>
                </>
              ) : (
                <>Tanda &quot;tidak ada penjualan&quot; untuk tanggal ini akan dihapus, sehingga kembali terhitung <b style={{ color: t.hi }}>belum mengisi</b> di Control Center.</>
              )}
            </div>
            <div style={{ display: "flex", gap: 9, marginTop: 16 }}>
              <button onClick={() => setNoSalesConfirm(null)} disabled={noSalesBusy}
                style={{ flex: 1, height: 40, borderRadius: 10, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: FONT }}>
                Batal
              </button>
              <button onClick={() => (noSalesConfirm === "mark" ? doMarkNoSales() : doUnmarkNoSales())} disabled={noSalesBusy}
                style={{ flex: 1, height: 40, borderRadius: 10, border: "none", background: noSalesConfirm === "mark" ? t.blue : t.red, color: "#fff", fontSize: 13, fontWeight: 800, cursor: noSalesBusy ? "default" : "pointer", fontFamily: FONT, opacity: noSalesBusy ? 0.7 : 1 }}>
                {noSalesBusy ? "Memproses..." : noSalesConfirm === "mark" ? "Ya, Konfirmasi" : "Ya, Batalkan"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Overlay animasi sukses - pola & keyframes sama persis dgn overlay
          "Data Tersimpan" supaya bahasa visualnya konsisten. */}
      {noSalesDone && typeof document !== "undefined" && createPortal(
        <div onClick={() => setNoSalesDone(null)}
          style={{ position: "fixed", inset: 0, zIndex: 9960, background: "rgba(15,23,32,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, fontFamily: FONT }}>
          <div style={{ width: "100%", maxWidth: 320, background: "#FFFFFF", borderRadius: 26, padding: "22px 24px 24px", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", boxShadow: "0 30px 80px rgba(23,24,28,0.28)", animation: "dseSuccessPop .52s cubic-bezier(.19,1.28,.32,1.02) both" }}>
            <div style={{ position: "relative", width: 96, height: 96, flexShrink: 0 }}>
              <div style={{ position: "absolute", inset: 6, borderRadius: "50%", background: "radial-gradient(circle, rgba(37,99,235,0.2), transparent 72%)", animation: "dseSuccessGlow 1s ease-out .05s both" }} />
              <div style={{ position: "relative" }}><DseSuccessLottieIcon /></div>
            </div>
            <div style={{ fontSize: 17.5, fontWeight: 800, letterSpacing: "-0.02em", color: "#17181C", animation: "dseSuccessUp .32s .5s both" }}>Terkonfirmasi</div>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: "#2563EB", marginTop: 3, animation: "dseSuccessUp .32s .53s both" }}>Tidak ada penjualan hari ini</div>
            <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 6, marginTop: 14, animation: "dseSuccessUp .32s .56s both" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7, padding: "8px 11px", borderRadius: 11, background: "#F2F3F5" }}>
                <MapPin size={12} color="#5B6472" style={{ flexShrink: 0 }} />
                <span style={{ fontSize: 12.5, fontWeight: 800, color: "#17181C", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "left", flex: 1 }}>{noSalesDone.mc}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 7, padding: "8px 11px", borderRadius: 11, background: "#F2F3F5" }}>
                <CalendarDays size={12} color="#5B6472" style={{ flexShrink: 0 }} />
                <span style={{ fontSize: 12.5, fontWeight: 800, color: "#17181C", textAlign: "left", flex: 1 }}>{noSalesDone.tanggal}</span>
              </div>
            </div>
            <div style={{ fontSize: 11, color: "#5B6472", marginTop: 12, lineHeight: 1.5, animation: "dseSuccessUp .32s .6s both" }}>
              Status pengisian hari ini sudah terhitung. Angka penjualan tidak berubah.
            </div>
            <button onClick={() => setNoSalesDone(null)}
              style={{ marginTop: 14, width: "100%", height: 40, borderRadius: 11, border: "none", background: "#17181C", color: "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: FONT, animation: "dseSuccessUp .32s .64s both" }}>
              Selesai
            </button>
          </div>
        </div>,
        document.body
      )}

      {dseSaveSuccess && (
        <div style={{ position: "fixed", inset: 0, zIndex: 9950, background: "rgba(17,18,22,0.38)", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 26 }}>
          {/* UPDATE (permintaan user - "perbaiki tampilan ini agar menjadi
              lebih bagus dan informatif"): dulu ID IM3/3ID DIGABUNG 1
              baris sempit ("KODE / KODE3ID") - kepotong jadi 2 baris
              acak-acakan, badge District juga ikut kepotong krn lebar
              modal cuma 280px. Dirombak: modal dilebarkan dikit (320),
              IM3 & 3ID jadi 2 CHIP TERPISAH DGN LABEL (dot kuning/pink,
              persis gaya DualIdChips di popup form - konsisten), badge
              District dikasih ikon MapPin + nowrap+ellipsis (ga pernah
              kepotong lagi), DITAMBAH info baru yg lebih informatif: apa
              aja yg baru disimpan (Informasi DSE / Penjualan, badge
              teal) & periode aktifnya (Daily tanggal X / Full Month
              bulan Y) - bukan cuma timestamp mentah spt sebelumnya. */}
          <div style={{
            width: "100%", maxWidth: 320, background: "#FFFFFF", borderRadius: 26, padding: "22px 24px 24px",
            display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center",
            boxShadow: "0 30px 80px rgba(23,24,28,0.28), 0 4px 14px rgba(23,24,28,0.1)",
            animation: "dseSuccessPop .52s cubic-bezier(.19,1.28,.32,1.02) both",
          }}>
            <div style={{ position: "relative", width: 96, height: 96, marginBottom: 0, flexShrink: 0 }}>
              <div style={{ position: "absolute", inset: 6, borderRadius: "50%", background: "radial-gradient(circle, rgba(26,158,90,0.22), transparent 72%)", animation: "dseSuccessGlow 1s ease-out .05s both" }} />
              <div style={{ position: "relative" }}><DseSuccessLottieIcon /></div>
            </div>
            <div style={{ fontSize: 17.5, fontWeight: 800, letterSpacing: "-0.02em", color: "#17181C", animation: "dseSuccessUp .32s .5s both" }}>Data Tersimpan</div>
            {dseSaveSuccess.savedParts?.length > 0 && (
              <div style={{ fontSize: 12, fontWeight: 600, color: "#1A9E5A", marginTop: 3, animation: "dseSuccessUp .32s .53s both" }}>{dseSaveSuccess.savedParts.join(" & ")}</div>
            )}
            <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 6, marginTop: 14, animation: "dseSuccessUp .32s .56s both" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7, padding: "8px 11px", borderRadius: 11, background: "#F2F3F5" }}>
                <span style={{ width: 6, height: 6, borderRadius: 999, background: "#D97706", flexShrink: 0 }} />
                <span style={{ fontSize: 10, fontWeight: 700, color: "#92400E", flexShrink: 0 }}>IM3</span>
                <span style={{ fontSize: 13, fontFamily: "monospace", fontWeight: 800, color: "#17181C", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "left", flex: 1 }}>{dseSaveSuccess.code}</span>
              </div>
              {dseSaveSuccess.code3id && (
                <div style={{ display: "flex", alignItems: "center", gap: 7, padding: "8px 11px", borderRadius: 11, background: "#F2F3F5" }}>
                  <span style={{ width: 6, height: 6, borderRadius: 999, background: "#BE185D", flexShrink: 0 }} />
                  <span style={{ fontSize: 10, fontWeight: 700, color: "#9D174D", flexShrink: 0 }}>3ID</span>
                  <span style={{ fontSize: 13, fontFamily: "monospace", fontWeight: 800, color: "#17181C", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "left", flex: 1 }}>{dseSaveSuccess.code3id}</span>
                </div>
              )}
            </div>
            {dseSaveSuccess.mc && (
              <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 10, maxWidth: "100%", animation: "dseSuccessUp .32s .59s both" }}>
                <MapPin size={11} color="#92400E" style={{ flexShrink: 0 }} />
                <span style={{ fontSize: 11, fontWeight: 700, color: "#92400E", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{dseSaveSuccess.mc}</span>
              </div>
            )}
            <div style={{ width: "100%", height: 1, background: "#EEEFF1", margin: "14px 0 10px" }} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, fontSize: 11, color: "#80838B", animation: "dseSuccessUp .32s .62s both" }}>
              <Calendar size={11} />
              <span>{dseSaveSuccess.periodMode === "bulan" ? `Full Month · ${dseSaveSuccess.periodLabel}` : `Daily · ${dseSaveSuccess.periodLabel}`}</span>
            </div>
            <div style={{ fontSize: 10.5, color: "#AEB0B6", marginTop: 4, animation: "dseSuccessUp .32s .65s both" }}>Disimpan {fmtDayMonthFull(dseSaveSuccess.at.slice(0, 10))}, {new Date(dseSaveSuccess.at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}</div>
          </div>
          <style>{`
            @keyframes dseSuccessPop{0%{opacity:0;transform:scale(.8) translateY(8px)}100%{opacity:1;transform:scale(1) translateY(0)}}
            @keyframes dseSuccessGlow{0%{opacity:0;transform:scale(.55)}55%{opacity:1}100%{opacity:0;transform:scale(1.4)}}
            @keyframes dseSuccessUp{0%{opacity:0;transform:translateY(6px)}100%{opacity:1;transform:translateY(0)}}
          `}</style>
        </div>
      )}
      {historyFor && <DseHistoryModal t={t} dseCode={historyFor} dse={historyDse} initialTab={historyInitialTab} initialMonth={historyInitialMonth}
        readOnly={dseEditLocked}
        onClose={() => { setHistoryFor(null); setHistoryDse(null); setHistoryOnBack(null); }}
        onBack={() => { historyOnBack?.(); setHistoryFor(null); setHistoryDse(null); setHistoryOnBack(null); }}
        onInfoPeriodDeleted={(code, period) => {
          // Sinkronkan cache infoPeriodsByDse di induk juga (dipakai
          // resolveInfoAsOf) begitu 1 periode dihapus TOTAL dari popup
          // Riwayat - biar tampilan Informasi DSE di popup input (Full
          // Month pra-November dkk) langsung akurat tanpa perlu reload
          // halaman penuh.
          setInfoPeriodsByDse((prev) => ({ ...prev, [code]: (prev[code] || []).filter((r) => r.period !== period) }));
        }} />}

      {/* ── Selector 3 modul tracking (DSE / DSO / HoA) — permintaan user
          "nanti akan ada 3 yang kita tracking: 1. Penjualan dan AR DSE,
          2. AR DSO [level District], 3. AR HoA": pill selector di paling atas
          halaman, "DSE" aktif penuh (semua fitur di bawah ini), "DSO" &
          "HoA" placeholder dulu krn datanya belum siap - begitu siap,
          tinggal isi blok render masing2 persis pola DSE yg sudah ada. ── */}
      {/* ── Sticky toolbar ── permintaan user: "saat di scroll header ini
          tidak ikut ke scroll, jadi ini sebagai batas, melewati batas ini
          akan hilang, buat dengan sangat bagus": pills kategori + kartu
          judul/toggle/navigasi periode + tab bar dibungkus 1 container
          position:sticky top:0, nempel di atas viewport saat halaman
          discroll & jadi "batas" - konten tabel/summary di bawahnya lewat
          & hilang rapi di balik toolbar ini (background solid + border
          bawah halus), bukan numpuk/transparan. ── */}
      <div className="dseprod-sticky" style={{ position: "sticky", top: 0, zIndex: 40, background: stickyBg, marginLeft: -28, marginRight: -28, paddingTop: 28, paddingLeft: 28, paddingRight: 28, paddingBottom: 4, borderBottom: `1px solid ${t.line}` }}>
      {/* UPDATE (permintaan user - "untuk menu besarnya akan muncul di
          header atas saja dan bisa dropdown dengan arrow penanda dan ui
          yang sangat bagus, disamping kiri dari button show sidebar"):
          pill selector DSE/DSO/HoA yang dulu di sini DIPINDAH ke dropdown
          di header atas (lihat app/dashboard/page.jsx, tombol di sebelah
          kiri toggle sidebar/hamburger) - `category` & `setCategory`
          sekarang jadi PROPS dari page.jsx (lifted state), bukan state
          lokal lagi, supaya header bisa ikut mengontrolnya. */}
      {category === "dse" && (
      <>

      {/* ── Header ── permintaan user: "dse prod & ar tetap dibungkus
          container, di sebelah kirinya ada Periode — konsepnya seperti di
          Excel: mulai dari pilih Bulan, lalu di bulan itu bisa centang satu
          atau beberapa tanggal, jadi cukup satu kontrol saja, tapi UI-nya
          harus sangat rapi & mudah dipahami." Judul "DSE Prod. & AR" tetap
          dibungkus kartu (card) spt semula; di sebelah kirinya sekarang ada
          tombol Periode (trigger) yg membuka kalender 1-bulan dgn multi-
          select tanggal (klik tanggal = centang/un-centang), gantiin toggle
          Tanggal/Periode yg lama. ── */}
      {/* UPDATE (permintaan user - "titlenya di kiri, select periode di
          kanan, dibungkus dalam satu container yang sama agar
          proporsional"): judul & Periode sekarang SATU kartu yg sama
          (justify-content space-between), bukan 2 kartu terpisah lagi. ── */}
      {/* ── Kartu gabungan: Header (judul+toggle+periode) + Tabs
          (Penjualan/AR) + Filter & Pencarian ── permintaan user: "untuk
          pencarian filter dan penjualan / ar ini dimasukkan ke container
          yang sama dengan select period buat dengan sangat rapi dan
          compact terutama untuk mobile": 3 kartu terpisah sebelumnya
          (header, tabs, filter row) digabung jadi SATU container dengan
          garis pemisah tipis antar section (bukan 3 kartu bertumpuk dgn
          jarak/marginBottom di antaranya) - jauh lebih compact, apalagi
          di layar mobile. Filter row sekarang SELALU tampil di sini
          (sebelumnya cuma muncul kalau tab==="input"||"ar" - sekarang
          memang cuma 2 tab itu yg ada jadi aman dipindah ke luar kondisi
          tab). ── */}
      {/* UPDATE (permintaan user - "kurangi gap atas agar seimbang"):
          marginBottom hero card dikecilkan dari 20 -> 10 supaya total gap
          DI ATAS garis sticky (marginBottom hero card + paddingBottom
          .dseprod-sticky 4px = 14px) sama persis dgn gap DI BAWAH garis
          ke kartu pertama (marginTop 14px). */}
      <div className="dseprod-mastercard" style={{ borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, overflow: "hidden", marginBottom: 10 }}>
      {/* UPDATE (bug report, verbatim ALL CAPS - "kondisi kacau: group
          Daily/Full Month + selector tanggal harus MEMAKSIMALKAN dulu
          sampai tingkat paling ringkas (DD MMM) SEBELUM pindah row 2, baru
          kalau msh ga muat pindah row 2 (lalu di row 2 balik ke format
          PALING LENGKAP dulu, baru ringkas lagi kalau row 2 msh sempit), &
          tombol tutup/buka detail WAJIB selalu di row 1 plg kanan"):
          REWRITE total row1/row2 header ini (bukan tambal lagi di atas
          `isMidHeader` yg sudah di-patch 5+ kali sesi ini) krn akar
          masalahnya struktural: sebelumnya title+header-right+collapse
          adalah 3 flex-item TERPISAH di 1 container `flexWrap:"wrap"`, jadi
          browser yg nentuin sendiri kapan wrap (pakai lebar ALAMI/belum-
          di-shrink tiap item) - titik wrap itu BISA beda dari hasil
          pengukuran `headerOverflow` kita (yg emang akurat, bikin klon
          tersembunyi & ukur scrollWidth beneran), krn date pill (periodNavEl)
          punya ResizeObserver SENDIRI yg milih tier brdsrkan clientWidth
          HASIL layout saat itu - sirkular, & begitu browser nge-wrap
          header-right, collapse yg DOM-nya SETELAH header-right ikut
          "ketendang" ke row 2 jg (flex-wrap gak bisa "lompat balik" ngisi
          row 1 yg sisa muat lagi sesudah sebuah item pindah row).
          FIX: hapus total ketergantungan ke native flex-wrap utk keputusan
          row1/row2. Sekarang:
          1) `.dseprod-header-top` (judul + collapse) SATU flex row
             `flexWrap:"nowrap"` yg SELALU row 1, titik. Judul boleh
             menyusut/truncate (ellipsis), collapse `flexShrink:0` - TAPI
             keduanya 1 ATOM flex-item dari sudut pandang browser (gak ada
             lagi versi collapse yg dirender sbg sibling terpisah yg bisa
             ke-wrap sendirian), jadi collapse GAK MUNGKIN pindah row lain.
          2) Selector group (toggle+periodNavEl) di-render di DALAM row 1 ini
             (nempel kanan, sblm collapse) HANYA KALAU `selectorFitsRow1`
             true (headerOverflow false di shortest tier - lihat def di
             atas). Kalau false, grup ini SAMA SEKALI TIDAK dirender di row 1
             - bukan dibiarkan wrap sendiri, tapi direndr ulang di blok row 2
             terpisah di bawah. Jadi tidak ada ambiguitas: keputusan 100%
             dari boolean kita, bukan dari CSS flex-wrap lagi.
          3) Markup selector group di row 1 & row 2 sengaja diduplikasi
             (persis pola periodNavEl utk mobile yg sudah ada sebelumnya) -
             masing2 instance berdiri sendiri, cuma 1 yg kepasang ke DOM di
             satu waktu (React conditional render), jadi gak ada konflik.
          4) Date pill (periodNavEl) sendiri TIDAK disentuh - ResizeObserver
             bawaannya (lihat periodLabelBtnRef di atas) otomatis ngukur
             ulang box barunya tiap kali pindah row1<->row2 (box row 2 lebih
             lebar krn gak lagi berbagi row dgn judul) & milih tier paling
             panjang yg MUAT di box itu - "balik ke format lengkap dulu pas
             pindah row 2" otomatis kejadian TANPA logic tambahan di sini,
             krn itu udah persis cara kerja effect-nya (coba tier[0] dulu,
             baru makin ringkas kalau blm muat). */}
      <div ref={headerContainerRef} className="dseprod-header" style={{ display: "flex", flexDirection: "column", padding: "10px 16px" }}>
        <div className="dseprod-header-top" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minWidth: 0, flexWrap: "nowrap" }}>
          <div className="dseprod-title" style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
            <div className="dseprod-title-icon" style={{ width: 36, height: 36, borderRadius: 10, background: t.tealBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <Wallet size={17} color={t.teal} />
            </div>
            {/* UPDATE (user, ALL CAPS: "JANGAN PERNAH RINGKAS TITLE INI" -
                "never truncate/shorten this title"): title dulu punya
                flexShrink:1 + overflow:hidden/textOverflow:"ellipsis" biar
                bisa "mengalah" dikit kalau row 1 sempit - tapi pada lebar
                tertentu grup kanan (toggle+date pill) udah di minWidth-nya
                sendiri & overflow row 1 TETAP ada, jadi akhirnya kepotong ke
                title jg (mis. "DSE Prod. & ..."). User minta title ABSOLUT
                gak pernah dipotong di lebar APAPUN. Title & kontainernya
                sekarang flexShrink:0 (RIGID, render di lebar natural penuh
                selalu) + whiteSpace:"nowrap" TANPA overflow/textOverflow
                lagi (gak ada apapun yg bisa memotongnya). Row 1 sendiri
                (`.dseprod-header-top`, flexWrap:"nowrap") TIDAK PERNAH perlu
                nyusutin title lagi krn `selectorFitsRow1`/`headerOverflow` di
                bawah udah dihitung utk MEMASTIKAN grup kanan pindah ke row 2
                SEBELUM title rigid ini kehabisan ruang (lihat komentar di
                def headerOverflow) - jadi title+collapse (row 1 doang,
                tanpa grup kanan) selalu lega & gak pernah overflow di lebar
                berapapun di atas `isNarrowHeader`; di bawah itu, layout
                mobile terpisah yg render title scara independen. */}
            {/* UPDATE (feedback user, screenshot app-bar "DSE Prod. & AR"
                plain/netral vs card title yg sempat jadi toggle berwarna):
                judul mobile dikembalikan jadi teks STATIS/netral (warna
                t.hi, tanpa onClick, tanpa pewarnaan per-kata) - tapi teks
                diringkas tetap "Prod. & AR" (prefix "DSE" dibuang, bukan
                revert total ke judul desktop). Toggle Prod/AR dipisah jadi
                komponen pill compact tersendiri (gaya sama dgn
                .dseprod-modetoggle Daily/Full Month di bawah), diletakkan
                sbg SIBLING persis sesudah title text, masih di dalam
                .dseprod-title (jadi "nempel" di kanan judul, bukan
                didorong ke ujung kanan header via marginLeft:auto).
                Desktop (!isNarrowHeader) sama sekali tidak disentuh. */}
            {isNarrowHeader ? (
              <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 8 }}>
                <button ref={categoryBtnRef} onClick={() => setCategoryMenuOpen((v) => !v)}
                  style={{ display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: FONT, flexShrink: 0, outline: "none" }}>
                  <div className="dseprod-title-text" style={{ fontSize: 19, fontWeight: 700, letterSpacing: -0.3, whiteSpace: "nowrap", flexShrink: 0, color: t.hi }}>{mobileTitleLabel}</div>
                  <ChevronDown size={15} style={{ color: t.lo, flexShrink: 0, transform: categoryMenuOpen ? "rotate(180deg)" : "none", transition: "transform 0.15s" }} />
                </button>
                <div className="dseprod-mobiletabtoggle" style={{ display: "flex", alignItems: "center", gap: 2, height: 36, padding: 3, borderRadius: 10, background: t.sub, flexShrink: 0 }}>
                  {[{ k: "input", label: "Prod." }, { k: "ar", label: "AR" }].map(({ k, label }) => (
                    <button key={k} onClick={() => runGuarded(() => switchTab(k))}
                      style={{ height: 30, padding: "0 13px", borderRadius: 7, border: "none", outline: "none", background: tab === k ? t.card : "transparent", color: tab === k ? t.hi : t.mid, fontSize: 12, fontWeight: tab === k ? 700 : 600, cursor: "pointer", fontFamily: FONT, boxShadow: tab === k ? t.shadowSm : "none", transition: "background 0.2s, box-shadow 0.2s, color 0.2s", whiteSpace: "nowrap" }}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 8 }}>
                <button ref={categoryBtnRef} onClick={() => setCategoryMenuOpen((v) => !v)}
                  style={{ display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: FONT, outline: "none" }}>
                  <div className="dseprod-title-text" style={{ fontSize: 19, fontWeight: 700, letterSpacing: -0.3, whiteSpace: "nowrap", flexShrink: 0, color: t.hi }}>{desktopTitleLabel}</div>
                  <ChevronDown size={15} style={{ color: t.lo, flexShrink: 0, transform: categoryMenuOpen ? "rotate(180deg)" : "none", transition: "transform 0.15s" }} />
                </button>
                {category === "dse" && (tab === "input" || tab === "ar") && (
                  <div className="dseprod-mobiletabtoggle" style={{ display: "flex", alignItems: "center", gap: 2, height: 36, padding: 3, borderRadius: 10, background: t.sub, flexShrink: 0 }}>
                    {[{ k: "input", label: "Prod." }, { k: "ar", label: "AR" }].map(({ k, label }) => (
                      <button key={k} onClick={() => runGuarded(() => switchTab(k))}
                        style={{ height: 30, padding: "0 13px", borderRadius: 7, border: "none", outline: "none", background: tab === k ? t.card : "transparent", color: tab === k ? t.hi : t.mid, fontSize: 12, fontWeight: tab === k ? 700 : 600, cursor: "pointer", fontFamily: FONT, boxShadow: tab === k ? t.shadowSm : "none", transition: "background 0.2s, box-shadow 0.2s, color 0.2s", whiteSpace: "nowrap" }}>
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          {categoryMenuPortal}
          {/* UPDATE (user report - "MENGAPA YANG 02 NOV ITU KAN BISA
              DISEMPITKAN RUANGNYA AGAR TITLE TIDAK DIRINGKAS"): dulu
              `.dseprod-header-right` punya flexShrink:1, SAMA PERSIS
              dgn `.dseprod-title` punya nya di atas - jadi overflow di
              row 1 dibagi ~proporsional ke keduanya (berdasar basis
              lebar natural masing2), padahal yg SEHARUSNYA ngalah duluan
              itu grup kanan (toggle+date pill), krn date pill udah ada
              sistem tier-nya sendiri yg bisa makin ringkas ("02 Nov")
              sedangkan title cuma bisa truncate (...) - lebih baik pill
              ngecil ke lebar konten minimumnya duluan drpd title keptong.
              flexShrink dinaikin jauh (1 -> 20) drpd title (tetap 1) -
              bikin HAMPIR SEMUA shrink overflow row 1 diserap grup kanan
              dulu (yg otomatis ngalir turun ke date pill, satu2nya child
              yg beneran shrink di dalam situ - toggle & tombol collapse
              flexShrink:0), title baru keptong kalo pill udah minWidth
              nya (lihat di bawah). */}
          {selectorFitsRow1 && (
            <div className="dseprod-header-right" style={{ display: "flex", alignItems: "center", flexWrap: "nowrap", justifyContent: "flex-end", gap: 8, flexShrink: 20, minWidth: 0, marginLeft: "auto", marginRight: 8 }}>
              <div className="dseprod-controls" style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, justifyContent: "flex-end" }}>
                {tab !== "ar" && (
                <div className="dseprod-modetoggle" style={{ display: "flex", alignItems: "center", gap: 2, height: 36, padding: 3, borderRadius: 10, background: t.sub, flexShrink: 0 }}>
                  {[{ k: "tanggal", label: "Daily" }, { k: "bulan", label: "Full Month" }].map(({ k, label }) => {
                    const dailyDisabled = k === "tanggal" && calViewMonth < DAILY_START_DATE.slice(0, 7);
                    return (
                    <button key={k} onClick={() => { if (dailyDisabled) return; runGuarded(() => switchPeriodMode(k)); }} className="dseprod-modetoggle-btn"
                      disabled={dailyDisabled} title={dailyDisabled ? "Pencatatan Daily baru dimulai November 2026 - gunakan Full Month untuk bulan ini" : undefined}
                      style={{ height: 30, padding: "0 13px", borderRadius: 7, border: "none", outline: "none", background: periodMode === k ? t.card : "transparent", color: dailyDisabled ? t.line : periodMode === k ? t.hi : t.mid, fontSize: 12, fontWeight: periodMode === k ? 700 : 600, cursor: dailyDisabled ? "default" : "pointer", fontFamily: FONT, boxShadow: periodMode === k ? t.shadowSm : "none", transition: "background 0.2s, box-shadow 0.2s, color 0.2s", whiteSpace: "nowrap", opacity: dailyDisabled ? 0.5 : 1 }}>
                      {label}
                    </button>
                    );
                  })}
                </div>
                )}
                {periodNavEl}
              </div>
            </div>
          )}
          {collapseBtnEl}
        </div>

        {!isNarrowHeader && !selectorFitsRow1 && (
          <>
            <div style={{ margin: "8px -16px -2px -16px", borderTop: `1px solid ${t.line}` }} />
            <div className="dseprod-header-right" style={{ display: "flex", alignItems: "center", flexWrap: "wrap", justifyContent: "flex-start", gap: 8, marginTop: 8 }}>
              <div className="dseprod-controls" style={{ display: "flex", alignItems: "center", gap: 8, flex: "1 1 auto", minWidth: 0, justifyContent: "flex-start" }}>
                {tab !== "ar" && (
                <div className="dseprod-modetoggle" style={{ display: "flex", alignItems: "center", gap: 2, height: 36, padding: 3, borderRadius: 10, background: t.sub, flexShrink: 0 }}>
                  {[{ k: "tanggal", label: "Daily" }, { k: "bulan", label: "Full Month" }].map(({ k, label }) => {
                    const dailyDisabled = k === "tanggal" && calViewMonth < DAILY_START_DATE.slice(0, 7);
                    return (
                    <button key={k} onClick={() => { if (dailyDisabled) return; runGuarded(() => switchPeriodMode(k)); }} className="dseprod-modetoggle-btn"
                      disabled={dailyDisabled} title={dailyDisabled ? "Pencatatan Daily baru dimulai November 2026 - gunakan Full Month untuk bulan ini" : undefined}
                      style={{ height: 30, padding: "0 13px", borderRadius: 7, border: "none", outline: "none", background: periodMode === k ? t.card : "transparent", color: dailyDisabled ? t.line : periodMode === k ? t.hi : t.mid, fontSize: 12, fontWeight: periodMode === k ? 700 : 600, cursor: dailyDisabled ? "default" : "pointer", fontFamily: FONT, boxShadow: periodMode === k ? t.shadowSm : "none", transition: "background 0.2s, box-shadow 0.2s, color 0.2s", whiteSpace: "nowrap", opacity: dailyDisabled ? 0.5 : 1 }}>
                      {label}
                    </button>
                    );
                  })}
                </div>
                )}
                {periodNavEl}
              </div>
            </div>
          </>
        )}
      </div>
      <div style={{ borderTop: `1px solid ${t.line}` }} />

      {/* ── Tabs ──
          UPDATE (permintaan user - "mapping admin mc itu seharusnya didalam
          dse prod, bukan menjadi menu terpisah, namanya user management" ->
          "harusnya nama sub menunya mapping dan user management"): tab
          ke-3 "Mapping & User Management" ditambahkan di sini, isSPM saja
          (sama spt pembatasan akses "Mapping Admin District" sblmnya) - fitur
          kelola email Admin District (AdminMcMapping.jsx) skrg dirender di dalam
          halaman DSE Prod. & AR ini, bukan menu/DashCard terpisah lagi
          (lihat page.jsx). */}
      {/* UPDATE (permintaan user - "untuk layar yang lebih lebar,
          pindahkan Penjualan DSE dan AR DSE di kiri opsi Partner/Region/
          Area/District/DSE, dalam satu line yang sama"): sempat dicoba
          digabung sebaris di layar lebar, lalu di-revert balik ke
          susunan bertumpuk (Tabs di atas, toggle grouping di bawah,
          sama-sama dalam satu container .dseprod-mastercard) sesuai
          permintaan user berikutnya ("dibuat di atas ... saja dan
          uinya sama seperti di desktop dibungkus container"), lalu
          direstore lagi khusus utk layar lebar krn ternyata itu yg
          dimaksud user ("half/full window penjualan dan ar sejajar
          dgn opsi partner/region/branch/mc/dse") - mobile ttp stacked. */}
      {/* UPDATE (permintaan user - "khusus pada tampilan ukuran mobile,
          pindahkan penjualan DSE dan AR DSE menjadi dibawah summary
          card"): di mobile (isNarrowHeader) Tabs full-width ini TIDAK
          dirender di sini - dirender ulang sbg pill compact (screenshot:
          "buat stylenya seperti ini") di bawah kartu summary District, sblm
          toggle grouping Partner/Region/dll (lihat tabsPillEl). Desktop
          (!isNarrowHeader) tetap full-width di posisi atas spt semula. */}
      {/* UPDATE: baris Tabs full-width ini sekarang DUPLIKAT dgn pill
          "Prod."/"AR" yg sudah dipindah ke header (.dseprod-header-top,
          nempel sblh dropdown category) utk !isNarrowHeader jg - jadi
          disable permanen (bukan cuma dirender kondisional) spy gak ada
          2 toggle keliatan bareng di desktop. */}
      {false && !isNarrowHeader && !showCombinedTabsToggle && (
      <div className="dseprod-tabs" style={{ display: "flex", width: "100%" }}>
        {TAB_DEFS.map(({ k, label, icon: Icon }) => (
          <button key={k} onClick={() => runGuarded(() => setTab(k))}
            style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "10px 10px", border: "none", borderBottom: tab === k ? `2.5px solid ${t.teal}` : "2.5px solid transparent", outline: "none", background: tab === k ? t.tealBg : "transparent", color: tab === k ? t.hi : t.mid, fontSize: 12.5, fontWeight: tab === k ? 700 : 600, cursor: "pointer", fontFamily: FONT, WebkitTapHighlightColor: "transparent", transition: "background 0.15s, border-color 0.15s, color 0.15s", whiteSpace: "nowrap" }}>
            <Icon size={13.5} color={tab === k ? t.teal : t.lo} /> {label}
          </button>
        ))}
      </div>
      )}

      {isNarrowHeader && (
        <div style={{ padding: "10px 16px", display: "flex", alignItems: "center", gap: width < 400 ? 6 : 8, flexWrap: "nowrap" }}>
          {tab !== "ar" && (
          <div className="dseprod-modetoggle" style={{ display: "flex", alignItems: "center", gap: 2, height: width < 400 ? 36 : 44, padding: 3, borderRadius: 11, background: t.sub, flexShrink: 0 }}>
            {[{ k: "tanggal", label: "Daily" }, { k: "bulan", label: "Full Month" }].map(({ k, label }) => {
              const dailyDisabled = k === "tanggal" && calViewMonth < DAILY_START_DATE.slice(0, 7);
              return (
              <button key={k} onClick={() => { if (dailyDisabled) return; runGuarded(() => switchPeriodMode(k)); }} className="dseprod-modetoggle-btn"
                disabled={dailyDisabled} title={dailyDisabled ? "Pencatatan Daily baru dimulai November 2026 - gunakan Full Month untuk bulan ini" : undefined}
                style={{ height: width < 400 ? 30 : 38, padding: width < 400 ? "0 8px" : "0 14px", borderRadius: 8, border: "none", outline: "none", background: periodMode === k ? t.card : "transparent", color: dailyDisabled ? t.line : periodMode === k ? t.hi : t.mid, fontSize: width < 400 ? 10.5 : 12.5, fontWeight: periodMode === k ? 700 : 600, cursor: dailyDisabled ? "default" : "pointer", fontFamily: FONT, boxShadow: periodMode === k ? t.shadowSm : "none", transition: "background 0.2s, box-shadow 0.2s, color 0.2s", whiteSpace: "nowrap", opacity: dailyDisabled ? 0.5 : 1 }}>
                {label}
              </button>
              );
            })}
          </div>
          )}
          <div style={{ flex: "1 1 180px", minWidth: 0 }}>{periodNavEl}</div>
        </div>
      )}

      {/* UPDATE (permintaan user - "jika tutup hanya menampilkan full
          month daily dan pickernya, namun animasinya sangat bagus saat
          menampilkan atau menutupnya"): seluruh sisa isi hero card
          (Filter/Search/Refresh, kartu Summary District, Tabs pill mobile,
          toggle Partner/Region/dll) dibungkus 1 wrapper grid - teknik
          "grid-template-rows 1fr/0fr" (CSS-only accordion, ga perlu
          ukur scrollHeight manual via JS) biar transisi buka/tutupnya
          halus & lebar. Di desktop (!isNarrowHeader) SELALU kebuka
          (heroCollapsed cuma relevan/bisa diubah di mobile). */}
      <div style={{ display: "grid", gridTemplateRows: heroCollapsed ? "0fr" : "1fr", transition: "grid-template-rows 0.35s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease", opacity: heroCollapsed ? 0 : 1 }}>
      <div style={{ overflow: "hidden" }}>

      <div style={{ borderTop: `1px solid ${t.line}` }} />
      <div className="dseprod-filterrow" style={{ padding: "10px 16px", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            {isSPM && (
              <div ref={filterPopupRef} style={{ position: "relative", flexShrink: 0 }}>
                <button onClick={() => setFilterPopupOpen((v) => !v)}
                  style={{ display: "flex", alignItems: "center", gap: 7, height: 38, padding: "0 14px", borderRadius: 9, border: `1px solid ${activeFilterCount ? t.teal : t.inputBd}`, background: activeFilterCount ? t.tealBg : t.inputBg, color: activeFilterCount ? t.teal : t.mid, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: FONT, whiteSpace: "nowrap" }}>
                  <SlidersHorizontal size={14} /> Filter
                  {activeFilterCount > 0 && (
                    <span style={{ minWidth: 17, height: 17, padding: "0 4px", borderRadius: 999, background: t.teal, color: "#fff", fontSize: 10.5, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{activeFilterCount}</span>
                  )}
                  <ChevronDown size={13} style={{ transform: filterPopupOpen ? "rotate(180deg)" : "none", transition: "transform 0.15s" }} />
                </button>

                {filterPopupOpen && filterPopupPos && typeof document !== "undefined" && createPortal(
                  <div ref={filterPopupMenuRef} className="periodFade" style={{ position: "fixed", top: filterPopupPos.top, left: filterPopupPos.left, zIndex: 300, width: 300, maxWidth: "calc(100vw - 32px)", borderRadius: 16, border: `1px solid ${t.line}`, background: t.card, boxShadow: "0 16px 40px rgba(0,0,0,0.22)", padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span style={{ fontSize: 13, fontWeight: 800, color: t.hi }}>Filter</span>
                      {activeFilterCount > 0 && (
                        <button onClick={() => goToLevel(0)}
                          style={{ display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", color: t.red, fontSize: 11.5, fontWeight: 700, cursor: "pointer", padding: 0, fontFamily: FONT }}>
                          <X size={11} /> Reset
                        </button>
                      )}
                    </div>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 600, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3, marginBottom: 6 }}>Partner</div>
                      <div key={`pf-${partnerFilter}`} className="periodFade" style={{ position: "relative" }}>
                        <select value={partnerFilter} onChange={(e) => { const v = e.target.value; runGuarded(() => { setPartnerFilter(v); setRegionFilter(""); setBranchFilter(""); setMcFilter(""); applyGroupBy(v ? "region" : "partner"); }); }} style={{ ...inputStyle, width: "100%", appearance: "none", cursor: "pointer" }}>
                          <option value="">— semua Partner —</option>
                          {partnerOptions.map((p) => <option key={p} value={p}>{p}</option>)}
                        </select>
                        <ChevronDown size={14} style={{ position: "absolute", right: 10, top: 12, color: t.lo, pointerEvents: "none" }} />
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 600, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3, marginBottom: 6 }}>Region</div>
                      <div key={`rf-${regionFilter}`} className="periodFade" style={{ position: "relative" }}>
                        <select value={regionFilter} onChange={(e) => { const v = e.target.value; runGuarded(() => { setRegionFilter(v); setBranchFilter(""); setMcFilter(""); applyGroupBy(v ? "branch" : (partnerFilter ? "region" : "partner")); }); }} style={{ ...inputStyle, width: "100%", appearance: "none", cursor: "pointer" }}>
                          <option value="">ALL Sumatera</option>
                          {regionOptions.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                        <ChevronDown size={14} style={{ position: "absolute", right: 10, top: 12, color: t.lo, pointerEvents: "none" }} />
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 600, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3, marginBottom: 6 }}>Area</div>
                      {/* UPDATE (permintaan user - "ketika salah satu
                          filter yang dibawahnya dipilih, otomatis akan
                          mentrigger filter yang di atasnya, misal District Banda
                          Aceh harusnya langsung diisi filter yang
                          diatasnya, buat animasinya bagus"): pilih Area
                          langsung sekarang cari row dseMeta yg match &
                          AUTO-ISI Partner+Region di atasnya (kalau belum
                          diisi manual) - bukan cuma cascading ke bawah spt
                          sebelumnya. Dibungkus .periodFade (key berubah
                          tiap value berubah, termasuk saat auto-filled)
                          biar transisinya halus, konsisten dgn animasi
                          crossfade yg sama dipakai di seluruh file ini. */}
                      <div key={`bf-${branchFilter}`} className="periodFade" style={{ position: "relative" }}>
                        <select value={branchFilter} onChange={(e) => {
                          const v = e.target.value;
                          runGuarded(() => {
                            setBranchFilter(v);
                            setMcFilter("");
                            if (v) {
                              const match = dseMeta.find((r) => r.branch === v);
                              if (match) { setPartnerFilter(match.mdi || ""); setRegionFilter(match.region || ""); }
                              applyGroupBy("mc");
                            } else {
                              applyGroupBy(regionFilter ? "branch" : (partnerFilter ? "region" : "partner"));
                            }
                          });
                        }} style={{ ...inputStyle, width: "100%", appearance: "none", cursor: "pointer" }}>
                          <option value="">— semua Area —</option>
                          {branchOptions.map((b) => <option key={b} value={b}>{b}</option>)}
                        </select>
                        <ChevronDown size={14} style={{ position: "absolute", right: 10, top: 12, color: t.lo, pointerEvents: "none" }} />
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 600, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3, marginBottom: 6 }}>District</div>
                      <div key={`mf-${mcFilter}`} className="periodFade" style={{ position: "relative" }}>
                        <select value={mcFilter} onChange={(e) => {
                          const v = e.target.value;
                          runGuarded(() => {
                            setMcFilter(v);
                            if (v) {
                              const match = dseMeta.find((r) => r.mc === v);
                              if (match) { setPartnerFilter(match.mdi || ""); setRegionFilter(match.region || ""); setBranchFilter(match.branch || ""); }
                              applyGroupBy("dse");
                            } else {
                              applyGroupBy(branchFilter ? "mc" : (regionFilter ? "branch" : (partnerFilter ? "region" : "partner")));
                            }
                          });
                        }} style={{ ...inputStyle, width: "100%", appearance: "none", cursor: "pointer" }}>
                          <option value="">— semua District —</option>
                          {mcOptions.map((mc) => <option key={mc} value={mc}>{mc}</option>)}
                        </select>
                        <ChevronDown size={14} style={{ position: "absolute", right: 10, top: 12, color: t.lo, pointerEvents: "none" }} />
                      </div>
                    </div>
                  </div>,
                  document.body
                )}
              </div>
            )}
            {/* UPDATE (permintaan user - "otomatis admin tersebut juga yang
                handle data AR DSO DSP ar pada mc yang dia di assign", lalu
                "filter not visible"): Admin MC (isMPX) yg ke-assign ke LEBIH
                DARI 1 District butuh cara pilih District mana yg mau
                dilihat (filter Partner/Region/Area di atas cuma utk SPM -
                ga relevan buat Admin MC krn cuma punya 1 Partner/Region).
                Jadi dropdown District ringan sendiri, opsinya DIBATASI cuma
                ke District milik admin ini (myMcNames, bukan mcOptions
                se-Sumatera). Kalau cuma 1 District ga perlu filter sama
                sekali (langsung ke-scope otomatis). */}
            {isMPX && myMcNames.length > 1 && (
              <div style={{ position: "relative", flexShrink: 0 }}>
                {/* UPDATE (permintaan user - "harusnya saat mc dipilih dia
                    akan clear pencarian"): ganti District di sini dulu
                    GA ngosongin kotak Cari - kalau sebelumnya ada teks
                    pencarian yg ga match District baru (mis. "BUNGO203"
                    padahal baru pindah ke MC-KERINCI), tabel keliatan
                    kosong total ("Belum ada Kode DSE") padahal District-nya
                    sendiri ada isinya, cuma ketutup filter pencarian lama
                    yg kebawa nyangkut.
                    UPDATE (permintaan user - "harusnya dia ngelink ke
                    district nya"): dropdown ringan khusus Admin MC ini
                    dulu KE-PISAH total dari filter kolom "District" di
                    header tabel (colFilters.mc, ikon corong di kolom
                    DISTRICT) - pilih District di sini ga nge-highlight
                    header kolomnya sama sekali, padahal datanya SUDAH
                    kefilter, jadi keliatan kayak 2 sistem filter yg ga
                    nyambung. Disinkronkan: pilih District di sini SKRG
                    ikut nyalain filter kolomnya juga (colFilters.mc),
                    begitu juga pas direset. */}
                <select value={mcFilter} onChange={(e) => { const v = e.target.value; runGuarded(() => { setMcFilter(v); setDseSearch(""); setColFilter("mc", v ? [v] : []); applyGroupBy(v ? "dse" : "partner"); }); }}
                  style={{ height: 38, padding: loadingDse ? "0 44px 0 14px" : "0 30px 0 14px", borderRadius: 9, border: `1px solid ${mcFilter ? t.teal : t.inputBd}`, background: mcFilter ? t.tealBg : t.inputBg, color: mcFilter ? t.teal : t.mid, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: FONT, appearance: "none", whiteSpace: "nowrap" }}>
                  <option value="">— Semua District Saya —</option>
                  {myMcNames.map((mc) => <option key={mc} value={mc}>{mc}</option>)}
                </select>
                {/* UPDATE (permintaan user - "jika dia loading langsung
                    tampilkan animasi loading seperti biasa"): spinner kecil
                    muncul TEPAT di dropdown ini begitu ganti District
                    (loadingDse=true) - paling dekat & paling jelas sumber
                    aksinya drpd cuma ngandelin spin icon kecil di tombol
                    Refresh yg letaknya jauh di ujung kanan baris filter. */}
                {loadingDse ? (
                  <RefreshCw size={13} className="spin" style={{ position: "absolute", right: 10, top: 13, color: t.teal, pointerEvents: "none" }} />
                ) : (
                  <ChevronDown size={13} style={{ position: "absolute", right: 10, top: 13, color: t.lo, pointerEvents: "none" }} />
                )}
              </div>
            )}
            <div ref={searchInputWrapRef} className="dseprod-filtersearch" style={{ position: "relative", flex: 1, minWidth: 180 }}>
              <Search size={14} style={{ position: "absolute", left: 12, top: 12, color: t.lo, zIndex: 1 }} />
              {/* UPDATE (permintaan user - "perbaiki untuk pencarian ini
                  akan menampilkan suggestionnya ... ketika dipilih maka
                  akan menampilkan line si dse nya beserta popupnya dengan
                  baik"): input Cari Kode DSE/Nama sekarang buka dropdown
                  saran (portal ke document.body, posisi dihitung dari
                  getBoundingClientRect ref-nya - pola SAMA PERSIS dgn
                  popup Filter/RankMetricMenu lain di file ini, krn kotak
                  ini ada di dalam wrapper ber-overflow:hidden punya
                  animasi accordion hero card, jadi dropdown ga boleh
                  non-portal atau bakal kepotong). */}
              <input value={dseSearch}
                onChange={(e) => { const v = e.target.value; setDseSearch(v); setSearchSuggestOpen(!!v.trim()); setAutoOpenCode(""); }}
                onFocus={() => {
                  const r = searchInputWrapRef.current?.getBoundingClientRect();
                  if (r) setSearchSuggestPos({ left: r.left, top: r.bottom + 6, width: r.width });
                  if (dseSearch.trim()) setSearchSuggestOpen(true);
                }}
                onBlur={() => setTimeout(() => setSearchSuggestOpen(false), 150)}
                placeholder="Cari Kode DSE / Nama…" style={{ ...inputStyle, paddingLeft: 34 }} />
              {searchSuggestOpen && searchSuggestPos && searchSuggestions.length > 0 && typeof document !== "undefined" && createPortal(
                <div className="periodFade" style={{ position: "fixed", top: searchSuggestPos.top, left: searchSuggestPos.left, width: Math.max(searchSuggestPos.width, 280), maxWidth: "calc(100vw - 32px)", zIndex: 500, borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: "0 16px 40px rgba(0,0,0,0.22)", padding: 6, maxHeight: 360, overflowY: "auto" }}>
                  {searchSuggestions.map((r) => (
                    <button key={r.dse_code} onMouseDown={(ev) => { ev.preventDefault(); pickSearchSuggestion(r); }}
                      style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", borderRadius: 10, border: "none", background: "transparent", cursor: "pointer", fontFamily: FONT, textAlign: "left" }}
                      onMouseEnter={(ev) => { ev.currentTarget.style.background = t.sub; }}
                      onMouseLeave={(ev) => { ev.currentTarget.style.background = "transparent"; }}>
                      <div style={{ width: 32, height: 32, borderRadius: 9, background: t.tealBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <Search size={14} color={t.teal} />
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: t.hi, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.ds_name || "Belum diisi"}</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 3, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 10.5, fontWeight: 700, color: "#D97706", background: d ? "rgba(217,119,6,0.14)" : "rgba(217,119,6,0.09)", borderRadius: 999, padding: "2px 7px" }}>{r.dse_code}</span>
                          {r.dse_code_3id && <span style={{ fontSize: 10.5, fontWeight: 700, color: "#BE185D", background: d ? "rgba(190,24,93,0.14)" : "rgba(190,24,93,0.08)", borderRadius: 999, padding: "2px 7px" }}>{r.dse_code_3id}</span>}
                          {r.mc && <span style={{ fontSize: 10.5, color: t.mid }}>{r.mc}</span>}
                        </div>
                      </div>
                      <ChevronRight size={14} color={t.lo} style={{ flexShrink: 0 }} />
                    </button>
                  ))}
                </div>,
                document.body
              )}
            </div>
            {/* UPDATE (permintaan user - "mana tombol clear all filter"):
                tombol reset filter yg JELAS & SELALU KELIHATAN (nempel di
                toolbar atas, sebaris sama kotak Cari - sama di tampilan
                kartu mobile MAUPUN tabel desktop), bukan cuma yg kecil di
                kolom "#" tabel desktop. Cuma nongol kalau beneran ada
                filter kolom yg aktif, label + badge angka kolom yg
                difilter biar jelas dampaknya sebelum diklik. */}
            {anyTopFilterActive && (
              <button onClick={() => runGuarded(resetAllTopFilters)} title="Hapus semua filter (District, Cari, & filter kolom) yang aktif"
                style={{ display: "flex", alignItems: "center", gap: 6, height: 38, padding: "0 12px", borderRadius: 9, border: `1px solid ${t.red}55`, background: t.redBg, color: t.red, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT, whiteSpace: "nowrap", flexShrink: 0 }}>
                <X size={13} /> Reset Filter
                <span style={{ fontSize: 10, fontWeight: 800, background: t.red, color: "#fff", borderRadius: 999, padding: "1.5px 6px", minWidth: 14, textAlign: "center" }}>{topFilterCount}</span>
              </button>
            )}
            {/* UPDATE (permintaan user - "untuk kolom partner region
                branch dan mc ada opsi untuk hide column"): begitu kolom
                disembunyikan lewat tombol mata di header-nya, HEADER-nya
                sendiri ikut hilang - ga ada cara balikin lagi dari situ.
                Tombol ini (pola sama persis "Reset Filter" di atas) jadi
                satu2nya cara nampilin lagi semua kolom yg disembunyikan,
                cuma nongol kalau beneran ada yg lagi disembunyikan. */}
            {anyColHidden && (
              <button onClick={() => setHiddenCols({ partner: false, region: false, branch: false, mc: false })} title="Tampilkan semua kolom yang disembunyikan"
                style={{ display: "flex", alignItems: "center", gap: 6, height: 38, padding: "0 12px", borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT, whiteSpace: "nowrap", flexShrink: 0 }}>
                <Eye size={13} /> Tampilkan Kolom
              </button>
            )}
            <button onClick={() => runGuarded(loadDseAndEntries)} title="Refresh" style={{ width: width >= 480 ? "auto" : 38, height: 38, borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 7, padding: width >= 480 ? "0 14px" : 0, fontSize: 13, fontWeight: 700, fontFamily: FONT, flexShrink: 0, whiteSpace: "nowrap" }}>
              <RefreshCw size={14} className={loadingDse ? "spin" : ""} />
              {width >= 480 && "Refresh"}
            </button>
            {/* BARU (permintaan user - dari feedback partner): kalau hari itu
                memang NIHIL penjualan, District cukup menandainya lewat tombol
                ini - tidak perlu lagi bikin baris bernilai 0 untuk tiap DSE.
                Tanda ini HANYA mengubah status pengisian di Control Center,
                tidak menyimpan angka apa pun. Tombol disembunyikan kalau
                tanggal itu memang sudah ada penjualan (tidak relevan lagi). */}
            {!isRangeMode && !hasSalesToday && (
              noSalesMark ? (
                <button onClick={() => setNoSalesConfirm("unmark")} disabled={noSalesBusy}
                  title="Tanggal ini sudah ditandai tidak ada penjualan - klik untuk membatalkan"
                  style={{ display: "flex", alignItems: "center", gap: 7, height: 38, padding: "0 13px", borderRadius: 9, border: `1px solid ${t.blue}55`, background: t.blueBg, color: t.blue, fontSize: 12.5, fontWeight: 700, cursor: noSalesBusy ? "default" : "pointer", fontFamily: FONT, whiteSpace: "nowrap", flexShrink: 0, opacity: noSalesBusy ? 0.6 : 1 }}>
                  <Check size={14} /> Ditandai: Tidak Ada Penjualan
                </button>
              ) : (
                <button onClick={() => setNoSalesConfirm("mark")} disabled={!activeEntryMc || noSalesBusy}
                  title={activeEntryMc ? "Tandai bahwa hari ini memang tidak ada penjualan sama sekali" : "Pilih satu District dulu untuk memakai tombol ini"}
                  style={{ display: "flex", alignItems: "center", gap: 7, height: 38, padding: "0 13px", borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 12.5, fontWeight: 700, cursor: !activeEntryMc || noSalesBusy ? "default" : "pointer", fontFamily: FONT, whiteSpace: "nowrap", flexShrink: 0, opacity: !activeEntryMc || noSalesBusy ? 0.5 : 1 }}>
                  <CalendarX size={14} /> Tidak Ada Penjualan
                </button>
              )
            )}
            {!isRangeMode && dirtyCount > 0 && (
              <button onClick={handleSaveAllDirty} style={{ display: "flex", alignItems: "center", gap: 7, height: 38, padding: "0 16px", borderRadius: 9, border: "none", background: t.teal, color: "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}>
                <Save size={14} /> Simpan Semua ({dirtyCount})
              </button>
            )}
      </div>

      {/* UPDATE (permintaan user - "dibuat tetap satu line saja untuk
          summary di awal, dan untuk tampilkan detail dia menjadi popup
          saja, dan juga jika textnya tidak muat ... ringkas saja menjadi
          jta atau milyar agar lebih compact namun ada tombol i yang bisa
          di klik untuk menampilkan detailnya"): di mobile (isCardView)
          Ringkasan District sekarang SELALU 1 BARIS, 2 kartu sejajar (Active/
          Vacant ringkas 1 baris & Total Penjualan/Tunggakan dgn angka
          format compact Jt/M via fmtCompact) - detail lengkap (SP/
          Voucher/Saldo/Interview, angka penuh) dipindah ke POPUP modal yg
          dibuka lewat tombol bulat "i" di kartu kedua (bukan expand
          inline/"Lihat detail" lagi). Desktop (!isCardView) TETAP persis
          spt sebelumnya - semua kartu kebuka penuh, ga ada ringkas/popup. */}
      {(tab === "input" || tab === "ar") && (
        <>
          <div style={{ borderTop: `1px solid ${t.line}` }} />
          <div style={{ padding: "10px 16px" }}>
            {/* UPDATE (permintaan user - "hilangkan bagian ini" [subtitle
                "Ringkasan Semua Partner (ALL Sumatera) · Bulan ini"]):
                subtitle di atas kartu ringkasan District dihapus total. */}
            {isCardView ? (
              <div style={{ display: "flex", gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0, borderRadius: 12, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, padding: "10px 12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 7 }}>
                    <Users size={11} color={t.lo} style={{ flexShrink: 0 }} />
                    <span style={{ fontSize: 9, fontWeight: 700, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Active / Vacant</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 3, flexWrap: "nowrap", overflow: "hidden" }}>
                    {isSummaryLoading ? (
                      <>
                        <NumSkeleton t={t} width={26} height={16} />
                        <span style={{ fontSize: 9, fontWeight: 700, color: t.lo, flexShrink: 0 }}>·</span>
                        <NumSkeleton t={t} width={26} height={16} />
                      </>
                    ) : (
                      <>
                        <span style={{ fontSize: 15.5, fontWeight: 800, color: t.teal, fontVariantNumeric: "tabular-nums" }}>{fmtCompact(mcSummary.totalActive)}</span>
                        <span style={{ fontSize: 9, fontWeight: 700, color: t.lo, flexShrink: 0 }}>·</span>
                        <span style={{ fontSize: 15.5, fontWeight: 800, color: mcSummary.totalVacant > 0 ? t.red : t.hi, fontVariantNumeric: "tabular-nums" }}>{fmtCompact(mcSummary.totalVacant)}</span>
                      </>
                    )}
                  </div>
                </div>
                {/* UPDATE (permintaan user - "hilangkan tombol i tambahkan
                    arrow yang rapi ke kanan untuk menandakan card ini bisa
                    di klik untuk menampilkan detail"): tombol bulat "i"
                    dihapus, SELURUH kartu jadi area klik (role=button) yg
                    membuka popup detail yg sama, dgn chevron kecil di
                    pojok kanan sbg penanda visual klik, bukan tombol
                    terpisah lagi. */}
                <div role="button" tabIndex={0} onClick={() => setMcDetailOpen(true)}
                  onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); setMcDetailOpen(true); } }}
                  title="Lihat detail ringkasan"
                  style={{ flex: 1, minWidth: 0, borderRadius: 12, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, padding: "10px 12px", cursor: "pointer", WebkitTapHighlightColor: "transparent" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 7 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0 }}>
                      {tab !== "ar" ? <CircleDollarSign size={11} color={t.teal} style={{ flexShrink: 0 }} /> : <AlertTriangle size={11} color={t.amber} style={{ flexShrink: 0 }} />}
                      <span style={{ fontSize: 9, fontWeight: 700, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tab !== "ar" ? "Total Penjualan" : "Sisa Piutang"}</span>
                    </div>
                    <ChevronRight size={13} color={t.lo} style={{ flexShrink: 0 }} />
                  </div>
                  <div style={{ fontSize: 15.5, fontWeight: 800, color: tab !== "ar" ? t.teal : (mcSummary.tunggakan > 0 ? t.red : t.hi), fontVariantNumeric: "tabular-nums", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {isSummaryLoading ? <NumSkeleton t={t} width={64} height={16} /> : <>Rp {fmtCompact(tab !== "ar" ? mcSummary.totalPenjualan : mcSummary.tunggakan)}</>}
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {/* UPDATE (bugfix lanjutan - screenshot "saya ingin
                    informasinya jangan ada yang diringkas"): akar
                    masalahnya BUKAN kurang ellipsis, tapi kartu ini
                    (isinya 3 angka+label skaligus: Active/Vacant/OJT,
                    jauh lebih "padat" drpd StatTile biasa yg cuma 1
                    angka) dipaksa IKUTAN muat 2-kolom sejajar sama
                    kartu lain krn basis lebarnya SAMA (flex:"1 1 170px",
                    minWidth:160) - di layar HP (~380-420px), 2x170+gap
                    masih muat, jadi kartu ini keremes jadi ~170px &
                    kontennya kepotong ("1....", "ACTI...", dst). Dikasih
                    minWidth jauh lebih besar (280) biar di lebar HP
                    manapun dia SELALU ambil 1 baris penuh sendiri (ga
                    pernah berbagi baris), konten di dalamnya ga perlu
                    diringkas sama sekali lagi. */}
                <div style={{ flex: "1 1 220px", minWidth: 220, borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, padding: "16px 17px", overflow: "hidden" }}>
                  {/* UPDATE (bugfix - screenshot "DSE ACTIVE / VACANT" label
                      kepotong jadi 2 baris & bikin kartu ini lebih tinggi
                      drpd kartu2 lain yg sejajar): span label ini dulu ga
                      dikasih whiteSpace:nowrap/ellipsis (beda dari label
                      kartu sejenis di atas, "Total Penjualan"/"Sisa
                      Piutang", yg udah dikasih) - dibikin konsisten +
                      minWidth:0 di container flex-nya biar truncation-nya
                      beneran jalan (bukan cuma overflow diem2 ke luar). */}
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 11, minWidth: 0 }}>
                    <div style={{ width: 27, height: 27, borderRadius: 8, background: t.sub, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <Users size={13} />
                    </div>
                    <span style={{ color: t.mid, fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, minWidth: 0, lineHeight: 1.3 }}>DSE Active / Vacant</span>
                  </div>
                  {/* UPDATE (permintaan user - "untuk ojt jangan buat
                      dibawah agar tetap rapi"): angka OJT dulu dirender
                      sbg baris TERPISAH di bawah Active/Vacant - cuma
                      muncul kalau totalInterview > 0, jadi TINGGI kartu
                      ini jadi GA KONSISTEN dibanding kartu2 lain di
                      row yg sama (kartu tanpa OJT lebih pendek) - keliatan
                      "berantakan" pas sejajar. Sekarang OJT jadi segmen
                      ke-3 SEJAJAR Active/Vacant (dgn divider yg sama),
                      SELALU dirender (walau nilainya 0) biar tinggi kartu
                      ini KONSISTEN apapun kondisinya - rapi dibanding
                      kartu2 lain. */}
                  {/* UPDATE (bugfix - screenshot "menjadi lewat kotak": angka
                      + label Active/Vacant/OJT dulu `gap:14` TANPA
                      minWidth:0/flexShrink di tiap kolomnya - begitu
                      kartu ini sempit (layar kecil/banyak kartu sejajar),
                      total lebar 3 kolom + 2 divider lebih lebar drpd
                      kartu-nya sendiri & NGELUBER ke luar border-radius
                      kartu (kartu di atas juga udah dikasih
                      overflow:hidden sbg jaring pengaman kedua). Sekarang
                      tiap kolom `flex:1, minWidth:0` (ikut menyusut
                      bareng), teks dikasih ellipsis/nowrap biar kalau
                      KEPEPET banget dipotong rapi (bukan dorong keluar
                      kotak), & gap dikecilin dikit (14->10) biar lebih
                      longgar duluan sblm sempat mepet. */}
                  <div style={{ display: "flex", alignItems: "flex-end", gap: 10, minWidth: 0 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 20, fontWeight: 800, color: t.teal, lineHeight: 1.15, letterSpacing: -0.3, fontVariantNumeric: "tabular-nums", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{isSummaryLoading ? <NumSkeleton t={t} width={36} height={20} /> : fmtID(mcSummary.totalActive)}</div>
                      <div style={{ fontSize: 10, fontWeight: 700, color: t.teal, textTransform: "uppercase", letterSpacing: 0.3, marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Active</div>
                    </div>
                    <div style={{ width: 1, alignSelf: "stretch", background: t.line, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 20, fontWeight: 800, color: mcSummary.totalVacant > 0 ? t.red : t.hi, lineHeight: 1.15, letterSpacing: -0.3, fontVariantNumeric: "tabular-nums", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{isSummaryLoading ? <NumSkeleton t={t} width={36} height={20} /> : fmtID(mcSummary.totalVacant)}</div>
                      <div style={{ fontSize: 10, fontWeight: 700, color: t.red, textTransform: "uppercase", letterSpacing: 0.3, marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Vacant</div>
                    </div>
                    <div style={{ width: 1, alignSelf: "stretch", background: t.line, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 20, fontWeight: 800, color: mcSummary.totalInterview > 0 ? t.amber : t.hi, lineHeight: 1.15, letterSpacing: -0.3, fontVariantNumeric: "tabular-nums", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{isSummaryLoading ? <NumSkeleton t={t} width={28} height={20} /> : fmtID(mcSummary.totalInterview)}</div>
                      <div style={{ fontSize: 10, fontWeight: 700, color: t.amber, textTransform: "uppercase", letterSpacing: 0.3, marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>OJT</div>
                    </div>
                  </div>
                </div>
                {tab !== "ar" ? (
                  <>
                    <StatTile t={t} icon={<CircleDollarSign size={13} color={t.teal} />} label="Total Penjualan" value={isSummaryLoading ? <NumSkeleton t={t} width={72} height={20} /> : `Rp ${fmtID(mcSummary.totalPenjualan)}`} sub="SP + FWA + Voucher + Saldo" />
                    <StatTile t={t} icon={<SimCardIcon size={13} />} label="Penjualan SP" value={isSummaryLoading ? <NumSkeleton t={t} width={72} height={20} /> : `Rp ${fmtID(mcSummary.nilaiSp)}`}
            // UPDATE (permintaan user - "pada bulan november dan desember tambahkan
            // qty sp di summary cardnya sesuai dengan filter yang dipilih"): mulai
            // Nov 2026 (NOV_QTY_OVERRIDE_MONTH) qty_sp mulai ditrack (override utk
            // Nov, mandatory mulai Des via QTY_SP_MANDATORY_START_DATE) - tampilkan
            // sbg sub-info di card Penjualan SP, ikut filter aktif krn mcSummary.qtySp
            // sudah dihitung dari columnFilteredDse (baris ~9153-9202).
            sub={calViewMonth >= "2026-11" ? (isSummaryLoading ? undefined : `Qty: ${fmtID(mcSummary.qtySp)}`) : undefined}
          />
                    <StatTile t={t} icon={<Router size={13} />} label="Penjualan FWA" value={isSummaryLoading ? <NumSkeleton t={t} width={72} height={20} /> : `Rp ${fmtID(mcSummary.nilaiFwa)}`} />
                    <StatTile t={t} icon={<Ticket size={13} />} label="Penjualan Voucher" value={isSummaryLoading ? <NumSkeleton t={t} width={72} height={20} /> : `Rp ${fmtID(mcSummary.nilaiVoucher)}`} />
                    <StatTile t={t} icon={<Wallet size={13} />} label="Penjualan Saldo" value={isSummaryLoading ? <NumSkeleton t={t} width={72} height={20} /> : `Rp ${fmtID(mcSummary.nilaiSaldo)}`} />
                  </>
                ) : (
                  // UPDATE (permintaan user - "Total Piutang | Total
                  // Dibayar | Sisa Piutang, cardnya seperti ini juga"):
                  // dulu cuma 1 kartu "Total Tunggakan", sekarang 3 kartu
                  // match label/urutan kolom tabel AR yg baru.
                  <>
                    <StatTile t={t} icon={<CircleDollarSign size={13} color={t.hi} />} label="Total Piutang" value={isSummaryLoading ? <NumSkeleton t={t} width={72} height={20} /> : `Rp ${fmtID(mcSummary.totalPiutang)}`} sub="Piutang + Dibayar" />
                    <StatTile t={t} icon={<Wallet size={13} color={t.teal} />} label="Total Dibayar" value={isSummaryLoading ? <NumSkeleton t={t} width={72} height={20} /> : `Rp ${fmtID(mcSummary.totalDibayar)}`} sub="Piutang terbayar" />
                    <StatTile t={t} icon={<AlertTriangle size={13} color={t.amber} />} label="Sisa Piutang" value={isSummaryLoading ? <NumSkeleton t={t} width={72} height={20} /> : `Rp ${fmtID(mcSummary.tunggakan)}`} sub="AR / Piutang" />
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* UPDATE (permintaan user - "untuk tampilan mobilenya pindahkan
          toggle Penjualan DSE dan AR, disamping title"): pill compact
          toggle Penjualan DSE/AR DSE versi mobile yg dulu dirender di
          sini (di bawah kartu summary District) sudah DIPINDAH ke dalam
          .dseprod-header-top (sejajar title "DSE Prod. & AR", lihat di
          atas) - jadi render di sini dihapus total, bukan cuma disembunyikan,
          biar gak ada toggle duplikat/dead code di mobile. */}

      {category === "dse" && (tab === "input" || tab === "ar") && isSPM && (
        <>
          <div style={{ borderTop: `1px solid ${t.line}` }} />
          <div style={{ padding: "10px 16px", display: "flex", alignItems: "center", justifyContent: showCombinedTabsToggle ? "space-between" : "center", gap: 10, flexWrap: showCombinedTabsToggle ? "nowrap" : "wrap", overflowX: showCombinedTabsToggle ? "auto" : "visible", WebkitOverflowScrolling: "touch", scrollbarWidth: "none" }}>
            {/* UPDATE: tombol Prod./AR di sini DIHAPUS (bukan cuma
                disembunyikan) - sudah duplikat dgn pill di header
                (.dseprod-header-top) yg sekarang selalu tampil (mobile &
                desktop) utk category "dse" & tab input/ar. `showCombinedTabsToggle`
                sendiri tetap dipakai di bawah cuma utk sizing/layout tombol
                groupby Partner/Region/dll, bukan utk nge-render tabs lagi. */}
            <div style={{ display: "flex", gap: 3, padding: 3, borderRadius: 9, background: t.sub, border: `1px solid ${t.line}`, flexShrink: showCombinedTabsToggle ? 0 : 1, width: showCombinedTabsToggle ? "auto" : "100%" }}>
              {[{ v: "partner", label: "Partner" }, { v: "region", label: "Region" }, { v: "branch", label: "Area" }, { v: "mc", label: "District" }, { v: "dse", label: "DSE" }].map((o) => (
                <button key={o.v} onClick={() => goToLevel(HIERARCHY.indexOf(o.v))}
                  style={{ flex: showCombinedTabsToggle ? "none" : 1, minWidth: showCombinedTabsToggle ? "auto" : 0, padding: showCombinedTabsToggle ? "6px 10px" : (width < 400 ? "6px 4px" : "6px 8px"), borderRadius: 7, border: "none", background: summaryGroupBy === o.v ? t.card : "transparent", color: summaryGroupBy === o.v ? t.hi : t.mid, fontSize: showCombinedTabsToggle ? 11.5 : (width < 400 ? 11 : 12), fontWeight: 700, cursor: "pointer", boxShadow: summaryGroupBy === o.v ? t.shadowSm : "none", whiteSpace: "nowrap", textAlign: "center", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {o.label}
                </button>
              ))}
            </div>
            {/* BARU (permintaan user - "buat langsung disini saja untuk
                perbandingannya", "ada fitur datanya export as xlsx nya,
                buat sejajar ini namun di sebelah kanan"): khusus tab
                Penjualan (upload sellin ga relevan di AR/Piutang). */}
            {tab === "ar" && (
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                <button ref={exportBtnRef} onClick={toggleExportMenu} disabled={exportingArXlsx || exportingArFullXlsx} title="Export ke Excel - pilih tampilan saat ini atau lengkap semua level"
                  style={{ display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 10px", borderRadius: 8, border: `1px solid ${exportMenuOpen ? t.teal : t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 11.5, fontWeight: 700, cursor: (exportingArXlsx || exportingArFullXlsx) ? "default" : "pointer", fontFamily: FONT, whiteSpace: "nowrap", opacity: (exportingArXlsx || exportingArFullXlsx) ? 0.6 : 1 }}>
                  {(exportingArXlsx || exportingArFullXlsx) ? <Loader2 size={13} className="spin" /> : <FileDown size={13} />} {width >= 700 && "Export XLSX"} <ChevronDown size={12} />
                </button>
                {exportMenuOpen && typeof document !== "undefined" && createPortal(
                  <div ref={exportMenuRef} style={{ position: "fixed", left: exportMenuPos.x, top: exportMenuPos.y, width: 270, borderRadius: 10, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowMd || "0 8px 24px rgba(0,0,0,0.18)", padding: 4, zIndex: 9999, fontFamily: FONT }}>
                    <button onClick={handleExportArXlsx} style={{ width: "100%", textAlign: "left", display: "flex", flexDirection: "column", gap: 1, padding: "8px 10px", borderRadius: 7, border: "none", background: "transparent", cursor: "pointer", fontFamily: FONT }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = t.sub; }} onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: t.hi }}>Export Tampilan Saat Ini</span>
                      <span style={{ fontSize: 10.5, color: t.lo }}>Cuma level {summaryGroupLabel} yg lagi dibuka</span>
                    </button>
                    <div style={{ height: 1, background: t.line, margin: "2px 0" }} />
                    <button onClick={handleExportArFullXlsx} style={{ width: "100%", textAlign: "left", display: "flex", flexDirection: "column", gap: 1, padding: "8px 10px", borderRadius: 7, border: "none", background: "transparent", cursor: "pointer", fontFamily: FONT }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = t.sub; }} onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: t.hi }}>Download Lengkap (Semua Level)</span>
                      <span style={{ fontSize: 10.5, color: t.lo }}>1 file, 5 sheet: Partner, Region, Area, District, DSE</span>
                    </button>
                  </div>,
                  document.body
                )}
              </div>
            )}
            {tab === "input" && (
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                {periodMode === "bulan" && (() => {
                  const isCompareOn = summaryGroupBy === "dse" ? compareRoster : compareRollup;
                  const toggleCompare = () => (summaryGroupBy === "dse" ? setCompareRoster((v) => !v) : setCompareRollup((v) => !v));
                  return (
                    <button onClick={toggleCompare} title="Tampilkan/sembunyikan kolom perbandingan Sell-in (S100) vs data app, bersebelahan per metrik"
                      style={{ display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 10px", borderRadius: 8, border: `1px solid ${isCompareOn ? t.teal : t.inputBd}`, background: isCompareOn ? t.tealBg : t.inputBg, color: isCompareOn ? t.teal : t.mid, fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT, whiteSpace: "nowrap" }}>
                      <GitCompare size={13} /> {width >= 700 && "Bandingkan Data"}
                    </button>
                  );
                })()}
                {periodMode === "bulan" && (
                  <button onClick={() => setSellinCompareOpen(true)} title="Upload data pembanding (Sell-in S100 IM3 & 3ID) & bandingkan dgn penjualan di app"
                    style={{ display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 10px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT, whiteSpace: "nowrap" }}>
                    <Upload size={13} /> {width >= 700 && "Upload Data Pembanding"}
                  </button>
                )}
                <button ref={exportBtnRef} onClick={toggleExportMenu} disabled={exportingSellinXlsx || exportingFullXlsx} title="Export ke Excel - pilih tampilan saat ini atau lengkap semua level"
                  style={{ display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 10px", borderRadius: 8, border: `1px solid ${exportMenuOpen ? t.teal : t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 11.5, fontWeight: 700, cursor: (exportingSellinXlsx || exportingFullXlsx) ? "default" : "pointer", fontFamily: FONT, whiteSpace: "nowrap", opacity: (exportingSellinXlsx || exportingFullXlsx) ? 0.6 : 1 }}>
                  {(exportingSellinXlsx || exportingFullXlsx) ? <Loader2 size={13} className="spin" /> : <FileDown size={13} />} {width >= 700 && "Export XLSX"} <ChevronDown size={12} />
                </button>
                {/* BARU (permintaan user - "ada opsi export tampilan saat
                    ini, atau download lengkap... semua level partner
                    region area district dse"): dropdown via portal ke
                    document.body (pola sama persis RankMetricMenu) biar
                    ga ke-clip overflowX:auto toolbar-nya. */}
                {exportMenuOpen && typeof document !== "undefined" && createPortal(
                  <div ref={exportMenuRef} style={{ position: "fixed", left: exportMenuPos.x, top: exportMenuPos.y, width: 270, borderRadius: 10, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowMd || "0 8px 24px rgba(0,0,0,0.18)", padding: 4, zIndex: 9999, fontFamily: FONT }}>
                    {periodMode === "bulan" ? (
                      <>
                        {/* BARU (permintaan user - "saat download data di
                            full month ada opsi untuk tampilkan data
                            pembanding atau tidak"): checkbox berlaku ke
                            KEDUA tombol export di bawahnya. */}
                        <label style={{ display: "flex", alignItems: "center", gap: 7, padding: "7px 10px", cursor: "pointer" }} onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" checked={exportIncludeCompare} onChange={(e) => setExportIncludeCompare(e.target.checked)} style={{ width: 14, height: 14, cursor: "pointer", accentColor: t.teal }} />
                          <span style={{ fontSize: 11.5, fontWeight: 600, color: t.mid }}>Sertakan kolom pembanding Sell-in</span>
                        </label>
                        <div style={{ height: 1, background: t.line, margin: "2px 0" }} />
                        <button onClick={() => handleExportSellinXlsx(exportIncludeCompare)} style={{ width: "100%", textAlign: "left", display: "flex", flexDirection: "column", gap: 1, padding: "8px 10px", borderRadius: 7, border: "none", background: "transparent", cursor: "pointer", fontFamily: FONT }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = t.sub; }} onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                          <span style={{ fontSize: 12.5, fontWeight: 700, color: t.hi }}>Export Tampilan Saat Ini</span>
                          <span style={{ fontSize: 10.5, color: t.lo }}>Cuma level {summaryGroupLabel} yg lagi dibuka</span>
                        </button>
                        <button onClick={() => handleExportFullXlsx(exportIncludeCompare)} style={{ width: "100%", textAlign: "left", display: "flex", flexDirection: "column", gap: 1, padding: "8px 10px", borderRadius: 7, border: "none", background: "transparent", cursor: "pointer", fontFamily: FONT }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = t.sub; }} onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                          <span style={{ fontSize: 12.5, fontWeight: 700, color: t.hi }}>Download Lengkap (Semua Level)</span>
                          <span style={{ fontSize: 10.5, color: t.lo }}>1 file, 5 sheet: Partner, Region, Area, District, DSE</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => handleExportSellinXlsx(true)} style={{ width: "100%", textAlign: "left", display: "flex", flexDirection: "column", gap: 1, padding: "8px 10px", borderRadius: 7, border: "none", background: "transparent", cursor: "pointer", fontFamily: FONT }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = t.sub; }} onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                          <span style={{ fontSize: 12.5, fontWeight: 700, color: t.hi }}>Export Tampilan Saat Ini</span>
                          <span style={{ fontSize: 10.5, color: t.lo }}>Snapshot tanggal {fmtDayMonthShort(entryDate)} yg lagi dibuka</span>
                        </button>
                        <div style={{ height: 1, background: t.line, margin: "2px 0" }} />
                        {/* BARU (permintaan user - "untuk data daily, ada
                            opsi untuk tarik data inputan per dse
                            hariannya, jadi ada tanggal-tanggalnya, perlu
                            diperhatikan di oktober data daily tidak
                            tersedia"): rentang tanggal RAW per-DSE-per-
                            tanggal, lintas SEMUA DSE. */}
                        <div style={{ padding: "7px 10px" }} onClick={(e) => e.stopPropagation()}>
                          <div style={{ fontSize: 12.5, fontWeight: 700, color: t.hi, marginBottom: 6 }}>Tarik Data Harian (Rentang Tanggal)</div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                            <input type="date" value={exportDailyFrom} onChange={(e) => setExportDailyFrom(e.target.value)} style={{ flex: 1, minWidth: 0, padding: "5px 6px", borderRadius: 6, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 11, fontFamily: FONT }} />
                            <span style={{ fontSize: 10.5, color: t.lo }}>s.d.</span>
                            <input type="date" value={exportDailyTo} onChange={(e) => setExportDailyTo(e.target.value)} style={{ flex: 1, minWidth: 0, padding: "5px 6px", borderRadius: 6, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 11, fontFamily: FONT }} />
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                            <span style={{ fontSize: 10.5, color: t.lo, flexShrink: 0 }}>Daily FM</span>
                            <input
                              type="month"
                              value={exportDailyFrom ? exportDailyFrom.slice(0, 7) : ""}
                              onChange={(e) => {
                                const m = e.target.value;
                                if (!m) return;
                                setExportDailyFrom(m + "-01");
                                setExportDailyTo(endOfMonthISO(m));
                              }}
                              style={{ flex: 1, minWidth: 0, padding: "5px 6px", borderRadius: 6, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 11, fontFamily: FONT }}
                            />
                          </div>
                          <div style={{ fontSize: 9.5, color: t.lo, marginBottom: 6 }}>Pilih bulan di atas utk otomatis isi rentang tanggal 1 s.d. akhir bulan itu.</div>
                          <div style={{ fontSize: 10, color: t.lo, marginBottom: 6 }}>Catatan: data harian utk Oktober 2026 belum tersedia.</div>
                          <div style={{ marginBottom: 10 }}>
                            <button onClick={handleExportDailyRange} disabled={exportingDailyRange} style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "7px 10px", borderRadius: 7, border: "none", background: t.teal, color: "#fff", fontSize: 11.5, fontWeight: 700, cursor: exportingDailyRange ? "default" : "pointer", fontFamily: FONT, opacity: exportingDailyRange ? 0.6 : 1 }}>
                              {exportingDailyRange ? <Loader2 size={12} className="spin" /> : <FileDown size={12} />} Export Data Harian
                            </button>
                            <div style={{ fontSize: 9.5, color: t.lo, marginTop: 4, lineHeight: 1.4 }}>
                              Format panjang: 1 baris per DSE PER TANGGAL. Cocok dibuka di Excel/PivotTable sendiri atau diolah lebih lanjut.
                            </div>
                          </div>
                          <div>
                            <button onClick={handleExportDailyPivot} disabled={exportingDailyPivot} style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "7px 10px", borderRadius: 7, border: "none", background: t.teal, color: "#fff", fontSize: 11.5, fontWeight: 700, cursor: exportingDailyPivot ? "default" : "pointer", fontFamily: FONT, opacity: exportingDailyPivot ? 0.6 : 1 }}>
                              {exportingDailyPivot ? <Loader2 size={12} className="spin" /> : <FileDown size={12} />} Export Per Tanggal
                            </button>
                            <div style={{ fontSize: 9.5, color: t.lo, marginTop: 4, lineHeight: 1.4 }}>
                              Format pivot: 1 baris per DSE, tiap TANGGAL jadi kolom sendiri + total periode. Langsung siap dibaca, sudah dipecah 5 sheet (SP/FWA/Voucher/Saldo/Total Penjualan).
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </div>,
                  document.body
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* BARU (permintaan user - "buat progress dan animasi yang
          sangat bagus saat export export data ini"): overlay progress
          export (spinner ring + progress bar gradient), extend style
          keyframes global yg udah ada (spin, modalPopIn, loadingFadeIn)
          biar konsisten sama animasi lain di file ini. */}
      {exportProgress.active && typeof document !== "undefined" && createPortal(
        <div style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "center", justifyContent: "center", animation: "loadingFadeIn 0.15s ease", fontFamily: FONT }}>
          <div style={{ background: t.card, borderRadius: 14, padding: "26px 30px", minWidth: 260, maxWidth: 320, boxShadow: t.shadowMd || "0 12px 32px rgba(0,0,0,0.35)", display: "flex", flexDirection: "column", alignItems: "center", gap: 14, animation: "modalPopIn 0.22s cubic-bezier(0.16,1,0.3,1)" }}>
            <div style={{ position: "relative", width: 52, height: 52 }}>
              <div style={{ position: "absolute", inset: 0, borderRadius: "50%", border: `4px solid ${t.line}` }} />
              <div style={{ position: "absolute", inset: 0, borderRadius: "50%", border: "4px solid transparent", borderTopColor: t.teal, animation: "spin 0.9s linear infinite" }} />
            </div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: t.hi, textAlign: "center" }}>{exportProgress.label || "Memproses export..."}</div>
            {exportProgress.total > 0 && (
              <div style={{ width: "100%" }}>
                <div style={{ width: "100%", height: 7, borderRadius: 999, background: t.sub, overflow: "hidden" }}>
                  <div style={{ width: `${Math.min(100, Math.round((exportProgress.current / exportProgress.total) * 100))}%`, height: "100%", borderRadius: 999, background: `linear-gradient(90deg, ${t.teal}, #22d3ee)`, transition: "width 0.25s ease" }} />
                </div>
                <div style={{ fontSize: 10.5, color: t.lo, textAlign: "center", marginTop: 6 }}>{exportProgress.current} / {exportProgress.total}</div>
                {/* BARU: live counter baris yg udah kebawa sejauh ini -
                    pola export data besar di produk serius (Google
                    Takeout, dsb), jujur nunjukin progress real tanpa
                    nebak total (nebak total butuh query count() lebar
                    yg berisiko timeout lagi). */}
                {exportProgress.rows != null && (
                  <div style={{ fontSize: 11, fontWeight: 700, color: t.teal, textAlign: "center", marginTop: 8 }}>
                    {exportProgress.rows.toLocaleString("id-ID")} baris terambil
                  </div>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      </div>

      {/* UPDATE (permintaan user - "untuk tampilkan detail dia menjadi
          popup saja"): popup detail Ringkasan District (angka PENUH, bukan
          compact) - dibuka dari tombol "i" di kartu "Total Penjualan/
          Total Tunggakan" versi mobile di atas. */}
      </div>
      </div>

      {mcDetailOpen && typeof document !== "undefined" && createPortal(
        <div onClick={() => setMcDetailOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 400, background: "rgba(15,23,32,0.55)", backdropFilter: "blur(2px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div onClick={(ev) => ev.stopPropagation()} style={{ width: "100%", maxWidth: 420, background: t.card, border: `1px solid ${t.line}`, borderRadius: 20, padding: "22px 22px 18px", boxShadow: "0 24px 60px rgba(0,0,0,0.35)", animation: "modalPopIn 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)" }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10, marginBottom: 18 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 0 }}>
                <div style={{ width: 38, height: 38, borderRadius: 12, background: t.tealBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  {tab !== "ar" ? <CircleDollarSign size={18} color={t.teal} /> : <AlertTriangle size={18} color={t.amber} />}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 800, color: t.hi }}>Detail Ringkasan</div>
                </div>
              </div>
              <button onClick={() => setMcDetailOpen(false)} onMouseEnter={(e) => { e.currentTarget.style.background = t.line; }} onMouseLeave={(e) => { e.currentTarget.style.background = t.sub; }}
                style={{ width: 30, height: 30, borderRadius: 999, border: "none", background: t.sub, color: t.mid, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, transition: "background 0.12s" }}>
                <X size={14} />
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 1, borderRadius: 14, overflow: "hidden", border: `1px solid ${t.line}` }}>
              {[
                { label: "DSE Active", value: fmtID(mcSummary.totalActive), color: t.teal },
                { label: "DSE Vacant", value: fmtID(mcSummary.totalVacant), color: mcSummary.totalVacant > 0 ? t.red : t.hi },
                ...(mcSummary.totalInterview > 0 ? [{ label: "DSE OJT", value: fmtID(mcSummary.totalInterview), color: t.amber }] : []),
                ...(tab !== "ar" ? [
                  { label: "Penjualan SP", value: `Rp ${fmtID(mcSummary.nilaiSp)}`, color: t.hi },
                  { label: "Penjualan FWA", value: `Rp ${fmtID(mcSummary.nilaiFwa)}`, color: t.hi },
                  { label: "Penjualan Voucher", value: `Rp ${fmtID(mcSummary.nilaiVoucher)}`, color: t.hi },
                  { label: "Penjualan Saldo", value: `Rp ${fmtID(mcSummary.nilaiSaldo)}`, color: t.hi },
                  { label: "Total Penjualan", value: `Rp ${fmtID(mcSummary.totalPenjualan)}`, color: t.teal, bold: true },
                ] : [
                  { label: "Total Piutang", value: `Rp ${fmtID(mcSummary.totalPiutang)}`, color: t.hi },
                  { label: "Total Dibayar", value: `Rp ${fmtID(mcSummary.totalDibayar)}`, color: t.hi },
                  { label: "Sisa Piutang", value: `Rp ${fmtID(mcSummary.tunggakan)}`, color: mcSummary.tunggakan > 0 ? t.red : t.hi, bold: true },
                ]),
              ].map((row, i) => (
                <div key={row.label} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "11px 14px", background: row.bold ? t.tealBg : (i % 2 === 1 ? t.sub : t.card) }}>
                  <span style={{ fontSize: 12.5, fontWeight: row.bold ? 700 : 500, color: row.bold ? t.hi : t.mid }}>{row.label}</span>
                  <span style={{ fontSize: 13.5, fontWeight: row.bold ? 800 : 700, color: row.color, fontVariantNumeric: "tabular-nums" }}>{row.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>,
        document.body
      )}

      </>
      )}
      </div>

      {category !== "dse" ? (
        // UPDATE (permintaan user - "gunakan konsep yang sama persis untuk
        // DSO/DSP AR dan juga HoA AR"): placeholder "Segera Hadir" diganti
        // modul beneran - <ArDsoHoaPanel> (lihat definisinya di atas),
        // reuse TOTAL logic <ArPiutangInput> yg sama persis AR DSE, cuma
        // levelnya District (dso) / Area (hoa) bukan per-DSE.
        // UPDATE (permintaan user - "saya ingin style nya sama sehingga
        // ketika berpindah dia seamless"): sebelumnya <ArDsoHoaPanel>
        // dirender TELANJANG di sini (ga ada title card/dropdown kategori/
        // period nav sama sekali - itu semua cuma dirender kalau
        // category==="dse"), jadi pas pindah ke DSO/DSP AR atau HoA AR
        // toolbar atasnya hilang total & kerasa beda sistem. Sekarang
        // title card (ikon+dropdown kategori persis sama dgn versi "dse" -
        // categoryBtnRef/categoryMenuPortal yg SAMA, cuma 1 instance tombol
        // yg kepasang di DOM tiap saat krn category==="dse" & !=="dse"
        // mutually exclusive) + period nav (periodNavEl, komponen generik
        // yg sama dipakai "dse") ditambahkan di sini supaya transisi antar
        // 3 modul (DSE/DSO/HoA) kerasa seamless, bukan loncat.
        <>
          <div className="dseprod-sticky" style={{ position: "sticky", top: 0, zIndex: 40, background: stickyBg, marginLeft: -28, marginRight: -28, paddingTop: 28, paddingLeft: 28, paddingRight: 28, paddingBottom: 4, borderBottom: `1px solid ${t.line}` }}>
            <div className="dseprod-mastercard" style={{ borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, overflow: "hidden", marginBottom: 10 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "10px 16px", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div style={{ width: 36, height: 36, borderRadius: 10, background: t.tealBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <Wallet size={17} color={t.teal} />
                  </div>
                  <button ref={categoryBtnRef} onClick={() => setCategoryMenuOpen((v) => !v)}
                    style={{ display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: FONT, outline: "none" }}>
                    <div style={{ fontSize: 19, fontWeight: 700, letterSpacing: -0.3, whiteSpace: "nowrap", color: t.hi }}>{desktopTitleLabel}</div>
                    <ChevronDown size={15} style={{ color: t.lo, flexShrink: 0, transform: categoryMenuOpen ? "rotate(180deg)" : "none", transition: "transform 0.15s" }} />
                  </button>
                </div>
                {periodNavEl}
              </div>
            </div>
          </div>
          {categoryMenuPortal}
          <ArDsoHoaPanel t={t} d={d} profile={profile} entryDate={entryDate} arMonth={calViewMonth} dseMeta={dseMeta} kind={category} />
        </>
      ) : (
      <>


      {isSPM && (tab === "input" || tab === "ar") && (
        <>
          {/* UPDATE (permintaan user - navigasi hirarkis Partner/Region/
              Area/District/DSE, breadcrumb "Ya" direkomendasikan & disetujui
              user): breadcrumb trail drill-down - "Semua Partner" (reset
              total) lalu 1 chip per level yang SUDAH dipilih, bisa diklik
              utk balik ke daftar anak level itu. Di-key-in ulang per
              kombinasi filter aktif supaya replay animasi fade+slide tiap
              kali hirarkinya berubah (lihat @keyframes drillCrumbIn). */}
          {/* UPDATE (permintaan user - "jika masih semua partner tidak
              perlu menampilkan breadcrumbnya, namun pada saat tampil
              pastikan animasi bagus"): breadcrumb cuma berguna begitu ada
              minimal 1 level yg sudah dipilih (selain "Semua Partner") -
              di root (belum ada filter apa pun) disembunyikan total biar
              ga keliatan nganggur isinya cuma "Semua Partner" doang. Grid
              accordion (gridTemplateRows 0fr/1fr, sama teknik dgn
              heroCollapsed) dipakai alih2 show/hide polos biar muncul/
              hilangnya smooth (slide+fade), bukan "loncat". */}
          <div style={{ display: "grid", gridTemplateRows: drillBreadcrumbs.length > 1 ? "1fr" : "0fr", transition: "grid-template-rows 0.3s cubic-bezier(0.4, 0, 0.2, 1)", marginTop: 14 }}>
          <div style={{ overflow: "hidden" }}>
          <div ref={breadcrumbScrollRef} key={`crumbs-${partnerFilter}-${regionFilter}-${branchFilter}-${mcFilter}-${summaryGroupBy}`} style={{ padding: "0 0 12px", display: "flex", alignItems: "center", gap: 4, flexWrap: "nowrap", overflowX: "auto", WebkitOverflowScrolling: "touch", scrollbarWidth: "none", animation: "drillCrumbIn 0.28s cubic-bezier(0.16, 1, 0.3, 1)" }}>
            {drillBreadcrumbs.map((c, i) => (
              <div key={c.idx} style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
                {i > 0 && <ChevronRight size={12} color={t.lo} style={{ flexShrink: 0 }} />}
                <button onClick={() => goToLevel(c.idx)}
                  style={{ display: "flex", alignItems: "center", gap: 5, padding: "4px 9px", borderRadius: 999, border: "none", background: i === drillBreadcrumbs.length - 1 ? t.tealBg : "transparent", color: i === drillBreadcrumbs.length - 1 ? t.teal : t.mid, fontSize: 11.5, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap", fontFamily: FONT }}>
                  {c.label}
                </button>
              </div>
            ))}
          </div>
          </div>
          </div>
        </>

      )}
      {tab === "input" || tab === "ar" ? (
        <>

          {showAllRegions ? (
            loadingRegionSummary ? (
              <LoadingBlock t={t} label="Memuat ringkasan…" />
            ) : (
              // UPDATE (permintaan user - "menjadi tidak rapi, kembalikan
              // seperti sebelumnya"): marginTop negatif (percobaan nyamain
              // gap atas/bawah divider) bikin kartu ketarik kepotong ke
              // rounded corner hero card - dibalikin ke marginBottom 20
              // polos + marginTop 14 di list (state stabil sebelumnya).
              <div key={`drill-${summaryGroupBy}-${partnerFilter}-${regionFilter}-${branchFilter}-${mcFilter}`} style={{ marginBottom: 20, animation: "drillContentIn 0.3s cubic-bezier(0.16, 1, 0.3, 1)" }}>
                {regionSummary.length === 0 ? (
                  <div style={{ padding: 28, textAlign: "center", color: t.mid, borderRadius: 12, border: `1px dashed ${t.line}` }}>
                    Belum ada data {summaryGroupLabel}. Tambahkan dulu di menu Database DSE.
                  </div>
                ) : (
                isCardView ? (
                  // UPDATE (permintaan user - "pada tampilan layar kecil,
                  // dia terlalu ngezoom perbaiki agar tidak terlalu zoom
                  // sehingga tetap bisa digunakan dengan baik"): grid 6
                  // kolom (Region/Partner, DSE Active, Nilai SP, Nilai
                  // Voucher, Saldo MOBO, Tunggakan) MUSTAHIL muat rapi di
                  // layar sempit (header-nya numpuk jadi "NILAI
                  // SALDOTUNGGAKAN MOBO" dsb) - di layar sempit (isCardView,
                  // sama breakpoint dgn tabel DSE di bawahnya) ganti jadi
                  // 1 kartu per Region/Partner, label:value ditumpuk rapi
                  // (bukan grid kaku 6 kolom).
                  // UPDATE (permintaan user - "berikan gap untuk card
                  // teratas agar rapi"): marginTop ditambahkan supaya
                  // kartu #1 ga nempel ke divider/garis di atasnya.
                  <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
                    {/* UPDATE (permintaan user - kirim screenshot leaderboard
                        "Muhammad Faisal / Taufik Irsad / ..." dgn mahkota +
                        medali + nomor rank: "buat seperti ini stylenya jadi
                        ada nomor ranknya"): kartu diubah total jadi gaya
                        leaderboard 1-baris persis referensi - ikon kiri
                        (mahkota emas #1, medali perak #2, medali perunggu
                        #3, lingkaran abu bernomor #4+), nama + subtitle
                        (jumlah DSE Active/Total), nilai utama (Total
                        Penjualan di tab Penjualan, Total Tunggakan di tab
                        AR) + ikon tren di kanan, label kecil di bawahnya. */}
                    {regionSummary.map((r, i) => {
                      const rankColors = ["#D4A017", "#9CA3AF", "#B5651D"];
                      const primaryValue = tab === "ar" ? r.tunggakan : (r.nilaiSp + r.nilaiFwa + r.nilaiVoucher + r.nilaiSaldo);
                      const primaryLabel = tab === "ar" ? "Total Tunggakan" : "Total Penjualan";
                      return (
                      <div key={r.key} onClick={() => drillInto(r.label)}
                        style={{ display: "flex", alignItems: "center", gap: 12, borderRadius: 16, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, padding: "12px 14px", cursor: "pointer" }}>
                        <div style={{ width: 40, height: 40, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: i < 3 ? `${rankColors[i]}1F` : t.sub }}>
                          {i === 0 ? <Crown size={18} color={rankColors[0]} fill={rankColors[0]} fillOpacity={0.15} /> : i === 1 ? <Medal size={18} color={rankColors[1]} /> : i === 2 ? <Medal size={18} color={rankColors[2]} /> : <span style={{ fontSize: 13, fontWeight: 800, color: t.mid }}>{i + 1}</span>}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 800, color: t.hi, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</div>
                          <div style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11.5, color: t.mid, marginTop: 2, overflow: "hidden" }}>
                            <MapPin size={11} color={t.lo} style={{ flexShrink: 0 }} />
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{fmtID(r.totalActive)}/{fmtID(r.totalAlokasi)} DSE Active</span>
                          </div>
                        </div>
                        <div style={{ textAlign: "right", flexShrink: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 3, fontSize: 13, fontWeight: 800, color: tab === "ar" && primaryValue > 0 ? t.amber : t.teal, fontVariantNumeric: "tabular-nums" }}>
                            <TrendingUp size={12} />
                            Rp {fmtCompact(primaryValue)}
                          </div>
                          <div style={{ fontSize: 10, color: t.lo, marginTop: 2, whiteSpace: "nowrap" }}>{primaryLabel}</div>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                ) : (
                // UPDATE (permintaan user - "mengapa ada tunggakan di
                // Penjualan DSE kan sudah kita pisahkan menunya"): tabel
                // ringkasan desktop ini belum ikut aturan pisah
                // Penjualan/AR spt tabel input DSE di bawahnya - sekarang
                // kolom Nilai SP/Voucher/Saldo MOBO cuma tampil di tab
                // Penjualan DSE, kolom Tunggakan cuma di tab AR DSE.
                // UPDATE (permintaan user - "pada tampilan yang lebih
                // lebar, gap divider bawah dengan card pertama sangat
                // rapat, namun di tampilan mobile sudah rapi"): versi
                // kartu mobile di atas sudah dikasih marginTop:14 biar ga
                // nempel ke divider - versi tabel desktop ini kelewatan,
                // sekarang disamain.
                // UPDATE (permintaan user - "kita samakan semua kolomnya
                // dari awal sampai akhir... DSE Active/Vacant (vacant
                // merah kalau ada, hitam kalau 0)... Penjualan SP (Rp),
                // Penjualan Voucher (Rp), Penjualan Saldo (Rp), Total
                // Penjualan, tiap kolom Penjualan ada subtitle tanggal/
                // bulan yg sedang aktif"): kolom "DSE Active" (cuma
                // active/total) -> "DSE Active / Vacant" (vacant dikasih
                // warna merah kalau >0, konsisten dgn StatTile Vacant di
                // atas); tab Penjualan sekarang SELALU 6 kolom sama persis
                // dari level Partner s.d. DSE (SP/Voucher/Saldo/Total),
                // bukan cuma 3 kolom polos spt sebelumnya - label kolom
                // Penjualan dikasih subtitle (fontWeight lebih tipis)
                // nunjukkin tanggal aktif (Daily) atau "<Bulan> <Tahun>"
                // (Full Month), biar jelas angka ini punya periode apa.
                <div style={{ width: "100%", boxSizing: "border-box", borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, overflowX: "auto", overflowY: "hidden", marginTop: 14 }}>
                  {/* UPDATE (permintaan user - gambar kolom Rank dedicated
                      paling kiri + tombol sort metric, "dan setiap
                      tambahkan kolom rank yang sudah diupdate ini
                      keseluruh tampilan, termasuk tampilan partner,
                      region, branch, District, dan bahkan DSE"): tabel ini DIPAKAI
                      BARENG utk ke-5 level (summaryGroupBy) - jadi 1x
                      update kolom Rank di sini otomatis berlaku ke semua
                      level. Kolom Rank (badge Crown/Medal/angka, lihat
                      RankBadge) dipisah dari kolom label (dulu nempel di
                      dalamnya), & header-nya dikasih RankMetricMenu buat
                      milih metric (Total/SP/Voucher/Saldo) - kosong di tab
                      AR krn rank di situ dari tunggakan, bukan penjualan. */}
                  {/* UPDATE (permintaan user - "mengapa tidak ada jumlah
                      dse active / vacant"): kolom ini sempat dihapus dari
                      tampilan Penjualan (dulu cuma ada di tab AR) - balik
                      ditambahkan di SINI juga (bukan cuma AR), tetep pakai
                      data totalActive/totalVacant yg SAMA persis dari
                      regionSummary (udah dihitung bareng, tinggal
                      ditampilin). */}
                  <div style={{ display: "grid", gridTemplateColumns: tab === "ar" ? "44px 1.5fr 1fr 1fr 1fr 1fr" : (periodMode === "bulan" ? (compareRollup ? "44px 200px 130px 130px 150px 130px 150px 130px 150px 195px 150px 130px" : "44px 200px 130px 130px 130px 130px 130px 195px") : "44px 1.3fr repeat(6, 1fr)"), minWidth: (tab !== "ar" && periodMode === "bulan") ? (compareRollup ? 1689 : 1089) : undefined, gap: 0, padding: "11px 18px", background: t.sub, fontSize: 10.5, fontWeight: 600, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3, whiteSpace: "nowrap" }}>
                    <div style={{ display: "flex", alignItems: "center", height: "100%" }}>
                      <span>#</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", height: "100%" }}>{summaryGroupLabel}</div>
                    {tab === "ar" ? (
                      <>
                        <div style={{ textAlign: "right", display: "flex", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>DSE Active / Vacant</div>
                        <div style={{ textAlign: "right", display: "flex", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>Total Piutang</div>
                        <div style={{ textAlign: "right", display: "flex", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>Total Dibayar</div>
                        <div style={{ textAlign: "right", display: "flex", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>Sisa Tunggakan</div>
                      </>
                    ) : (
                      <>
                        <div style={{ textAlign: "right", display: "flex", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>DSE Active / Vacant</div>
                        {/* UPDATE (permintaan user - "filter di header table,
                            ga cuma di partner yang masih ga ada, pastikan
                            di semua level ada"): dulu satu2nya cara milih
                            metric urutan Rank itu dropdown kecil nempel di
                            kolom "#" (RankMetricMenu) - ga jelas kelihatan
                            "filter"-nya krn ga nempel di kolom yg relevan.
                            Sekarang tiap header kolom Penjualan (SP/FWA/
                            Voucher/Saldo/Total) LANGSUNG jadi tombol filter/
                            urutkan sendiri² (klik = jadiin metric itu dasar
                            Rank, ikon ArrowUpDown nyala teal pas lagi
                            aktif) - blok header ini DIPAKAI BARENG oleh
                            ke-5 level (Partner/Region/Area/District/DSE,
                            lihat komentar "tabel ini DIPAKAI BARENG" di
                            atas), jadi 1x perubahan di sini otomatis
                            berlaku di SEMUA level, ga cuma Partner. */}
                        {/* UPDATE (permintaan user - "jangan langsung
                            tampilan pembanding namun ditrigger dengan
                            tombol khusus bandingkan data, nanti juga
                            posisinya bersebelahan langsung exclude fwa
                            juga, di perbandingan ini dan datanya dibuat
                            sama sama as of tanggal terakhir data
                            tersedia"): compareRollup MATI -> balik ke
                            tampilan baseline (5 tombol rank-metric SP/FWA/
                            Voucher/Saldo/Total, as of hari ini, TANPA
                            kolom sellin). compareRollup NYALA -> FWA
                            dikeluarkan total, SP/Voucher/Saldo/Total app
                            DIBATASI sampai tanggal as of upload (asOfSp/
                            asOfVoucher/asOfSaldo, SAMA PERSIS cutoff yg
                            dipakai Sell-in), & tiap metrik app langsung
                            bersebelahan sama pasangan Sell-in-nya. */}
                        {!compareRollup ? (
                          <>
                            {["sp", "fwa", "voucher", "saldo", "total"].map((v) => RANK_METRIC_OPTIONS.find((o) => o.v === v)).map((opt) => (
                              <button key={opt.v} type="button" onClick={() => setRankMetric(opt.v)} title={`Urutkan Rank berdasarkan ${opt.label}`}
                                style={{ textAlign: "right", display: "flex", flexDirection: "column", alignItems: "flex-end", justifyContent: "center", background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: FONT, color: rankMetric === opt.v ? t.teal : t.mid }}>
                                <span style={{ display: "flex", alignItems: "center", gap: 3, fontSize: 10.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.3 }}>
                                  <ArrowUpDown size={10} />
                                  {opt.label}
                                </span>
                                <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0, color: t.lo, marginTop: 1, fontSize: 10.5 }}>{periodColumnSubtitle}</span>
                              </button>
                            ))}
                          </>
                        ) : (
                          <>
                            {(() => {
                              const asOfSub = sellinUploadAsOfDt ? `as of ${fmtDayMonthShort(`${calViewMonth.slice(0, 7)}-${String(sellinUploadAsOfDt).padStart(2, "0")}`)}` : periodColumnSubtitle;
                              const spOpt = RANK_METRIC_OPTIONS.find((o) => o.v === "sp");
                              const voucherOpt = RANK_METRIC_OPTIONS.find((o) => o.v === "voucher");
                              const saldoOpt = RANK_METRIC_OPTIONS.find((o) => o.v === "saldo");
                              const rankBtn = (opt) => (
                                <button key={opt.v} type="button" onClick={() => setRankMetric(opt.v)} title={`Urutkan Rank berdasarkan ${opt.label}`}
                                  style={{ textAlign: "right", display: "flex", flexDirection: "column", alignItems: "flex-end", justifyContent: "center", background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: FONT, color: rankMetric === opt.v ? t.teal : t.mid }}>
                                  <span style={{ display: "flex", alignItems: "center", gap: 3, fontSize: 10.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.3 }}>
                                    <ArrowUpDown size={10} />
                                    {opt.label}
                                  </span>
                                  <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0, color: t.lo, marginTop: 1, fontSize: 10.5 }}>{asOfSub}</span>
                                </button>
                              );
                              const plainCol = (label, sub) => (
                                <div key={label} style={{ textAlign: "right", display: "flex", flexDirection: "column", alignItems: "flex-end", justifyContent: "center", height: "100%" }}>
                                  <span>{label}</span>
                                  <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0, color: t.lo, marginTop: 1, fontSize: 10.5 }}>{sub}</span>
                                </div>
                              );
                              const sellinSub = sellinUploadAsOfDt ? `as of ${fmtDayMonthShort(`${calViewMonth.slice(0, 7)}-${String(sellinUploadAsOfDt).padStart(2, "0")}`)}` : "–";
                              return (
                                <>
                                  {rankBtn(spOpt)}
                                  {plainCol("Sell-in SP (S100)", sellinSub)}
                                  {rankBtn(voucherOpt)}
                                  {plainCol("Sell-in Voucher (S100)", sellinSub)}
                                  {rankBtn(saldoOpt)}
                                  {plainCol("Sell-in Saldo (S100)", sellinSub)}
                                  {plainCol("Total Penjualan", asOfSub)}
                                  {plainCol("Total OSA (S100)", sellinSub)}
                                  <div style={{ textAlign: "right", display: "flex", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>Selisih</div>
                                </>
                              );
                            })()}
                          </>
                        )}
                      </>
                    )}
                  </div>
                  {regionSummary.map((r, i) => (
                    <div key={r.key} onClick={() => drillInto(r.label)} title={`Lihat detail ${summaryGroupLabel} ${r.label}`}
                      style={{ display: "grid", gridTemplateColumns: tab === "ar" ? "44px 1.5fr 1fr 1fr 1fr 1fr" : (periodMode === "bulan" ? (compareRollup ? "44px 200px 130px 130px 150px 130px 150px 130px 150px 195px 150px 130px" : "44px 200px 130px 130px 130px 130px 130px 195px") : "44px 1.3fr repeat(6, 1fr)"), minWidth: (tab !== "ar" && periodMode === "bulan") ? (compareRollup ? 1689 : 1089) : undefined, gap: 0, padding: "14px 18px", borderTop: i === 0 ? "none" : `1px solid ${t.line}`, cursor: "pointer", fontSize: 13, fontVariantNumeric: "tabular-nums", transition: "background 0.12s", background: i === 0 ? t.tealBg : "transparent", whiteSpace: "nowrap" }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = t.sub; }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = i === 0 ? t.tealBg : "transparent"; }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <RankBadge i={i} t={t} />
                      </div>
                      <div style={{ fontWeight: 700, color: t.hi, display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
                        <ChevronRight size={13} color={t.lo} style={{ flexShrink: 0 }} />
                      </div>
                      {tab === "ar" ? (
                        <>
                          <div style={{ textAlign: "right", color: t.mid }}>{fmtID(r.totalActive)} / <span style={{ color: r.totalVacant > 0 ? t.red : t.mid, fontWeight: r.totalVacant > 0 ? 700 : 400 }}>{fmtID(r.totalVacant)}</span></div>
                          <div style={{ textAlign: "right", fontWeight: 700, color: t.hi }}>Rp {fmtID(r.totalPiutang)}</div>
                          <div style={{ textAlign: "right", fontWeight: 700, color: t.teal }}>Rp {fmtID(r.totalDibayar)}</div>
                          <div style={{ textAlign: "right", fontWeight: 800, color: (r.totalPiutang - r.totalDibayar) > 0 ? t.amber : t.mid }}>Rp {fmtID(r.totalPiutang - r.totalDibayar)}</div>
                        </>
                      ) : (
                        <>
                          <div style={{ textAlign: "right", color: t.mid }}>{fmtID(r.totalActive)} / <span style={{ color: r.totalVacant > 0 ? t.red : t.mid, fontWeight: r.totalVacant > 0 ? 700 : 400 }}>{fmtID(r.totalVacant)}</span></div>
                          {/* UPDATE (permintaan user - "bandingkan
                              data" dipicu tombol, bersebelahan per
                              metrik, exclude FWA, as of tanggal sama):
                              compareRollup MATI -> 5 kolom baseline
                              (SP/FWA/Voucher/Saldo/Total, as of hari ini).
                              compareRollup NYALA -> FWA dikeluarkan, tiap
                              metrik app (dibatasi as of tanggal upload)
                              langsung bersebelahan sama Sell-in-nya,
                              ditutup trio Total Excl FWA | Total OSA |
                              Selisih (SEMUA as of tanggal yg sama). */}
                          {!compareRollup ? (
                            <>
                              <div style={{ textAlign: "right", fontWeight: 700 }}>Rp {fmtID(r.nilaiSp)}</div>
                              <div style={{ textAlign: "right", fontWeight: 700 }}>Rp {fmtID(r.nilaiFwa)}</div>
                              <div style={{ textAlign: "right", fontWeight: 700 }}>Rp {fmtID(r.nilaiVoucher)}</div>
                              <div style={{ textAlign: "right", fontWeight: 700 }}>Rp {fmtID(r.nilaiSaldo)}</div>
                              <div style={{ textAlign: "right", fontWeight: 800, color: t.teal }}>Rp {fmtID(r.nilaiSp + r.nilaiFwa + r.nilaiVoucher + r.nilaiSaldo)}</div>
                            </>
                          ) : (
                            <>
                              <div style={{ textAlign: "right", fontWeight: 700 }}>Rp {fmtID(sellinUploadAvailable ? r.asOfSp : r.nilaiSp)}</div>
                              {sellinUploadAvailable ? (
                                <div style={{ textAlign: "right", fontWeight: 700 }}>Rp {fmtID(r.uploadSp)}</div>
                              ) : (<div style={{ textAlign: "right", color: t.lo }}>–</div>)}
                              <div style={{ textAlign: "right", fontWeight: 700 }}>Rp {fmtID(sellinUploadAvailable ? r.asOfVoucher : r.nilaiVoucher)}</div>
                              {sellinUploadAvailable ? (
                                <div style={{ textAlign: "right", fontWeight: 700 }}>Rp {fmtID(r.uploadVou)}</div>
                              ) : (<div style={{ textAlign: "right", color: t.lo }}>–</div>)}
                              <div style={{ textAlign: "right", fontWeight: 700 }}>Rp {fmtID(sellinUploadAvailable ? r.asOfSaldo : r.nilaiSaldo)}</div>
                              {sellinUploadAvailable ? (
                                <div style={{ textAlign: "right", fontWeight: 700 }}>Rp {fmtID(r.uploadSaldo)}</div>
                              ) : (<div style={{ textAlign: "right", color: t.lo }}>–</div>)}
                              <div style={{ textAlign: "right", fontWeight: 800, color: t.hi }}>Rp {fmtID(sellinUploadAvailable ? (r.asOfSp + r.asOfVoucher + r.asOfSaldo) : (r.nilaiSp + r.nilaiVoucher + r.nilaiSaldo))}</div>
                              {sellinUploadAvailable ? (
                                <div style={{ textAlign: "right", fontWeight: 800, color: t.hi }}>Rp {fmtID(r.uploadSp + r.uploadVou + r.uploadSaldo)}</div>
                              ) : (<div style={{ textAlign: "right", color: t.lo }}>–</div>)}
                              {sellinUploadAvailable ? (() => {
                                const selisih = (r.asOfSp + r.asOfVoucher + r.asOfSaldo) - (r.uploadSp + r.uploadVou + r.uploadSaldo);
                                return <div style={{ textAlign: "right", fontWeight: 700, color: selisih !== 0 ? t.red : t.mid }}>Rp {fmtID(selisih)}</div>;
                              })() : (
                                <div style={{ textAlign: "right", color: t.lo }}>–</div>
                              )}
                            </>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                </div>
                ))}
              </div>
            )
          ) : loadingDse && dseList.length === 0 ? (
            // UPDATE (bug report - "itu bukan arrow kembali namun itu
            // arrow untuk menggeser tanggal, kenapa dia langsung tutup
            // popup"): dulu SETIAP loadingDse=true (termasuk cuma refetch
            // background krn admin geser tanggal/bulan DI DALAM popup yg
            // lagi kebuka) bikin SELURUH daftar DseInputRow diganti total
            // sama <LoadingBlock/> - itu UNMOUNT semua row (termasuk row
            // yg popup-nya lagi kebuka, krn cardOpen itu local state di
            // row itu sendiri), pas data selesai refetch React MOUNT ULANG
            // row dari NOL (cardOpen balik ke false) -> popup keliatan
            // "ketutup sendiri" padahal sebenarnya remount, bukan ditutup.
            // Sekarang <LoadingBlock/> CUMA muncul pas load PERTAMA kali
            // (dseList msh kosong) - refetch berikutnya (ganti
            // tanggal/bulan/filter dst) list LAMA tetap dirender apa
            // adanya (row yg sama, popup yg kebuka tetap kebuka) sambil
            // nunggu data baru, cukup diredupin (opacity 0.55, lihat
            // wrapper di atas) sbg indikator lagi refresh.
            <LoadingBlock t={t} label="Memuat daftar DSE…" />
          ) : filteredDseList.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: t.mid, borderRadius: 12, border: `1px dashed ${t.line}` }}>Belum ada Kode DSE terdaftar untuk District ini. Tambahkan dulu di menu Database DSE.</div>
          ) : isCardView ? (
            // UPDATE (permintaan user - "untuk dse belum ada gap dan juga
            // cardnya belum di rank"): sama spt fix gap di kartu Ringkasan
            // per Region/Partner/dst - kartu DSE pertama dikasih marginTop
            // biar ga nempel ke divider/garis di atasnya, dan tiap kartu
            // dikasih nomor urut (badge bulat kecil) biar jelas posisinya
            // dalam daftar.
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 20, marginTop: 14 }}>
              {/* UPDATE (permintaan user - "tambahkan satu opsi lagi untuk
                  both brand", lalu dikoreksi - "jika dipilih both brand maka
                  saat pengisian itu menampilkan nama dse baru [lalu] penjualan
                  im3 dan 3id, beri warna dengan rapi"): 1 DSE = 1
                  kartu/baris, SELALU (identitas ga diduplikat). Kalau
                  brand === "BOTH", activeBrands = ["IM3","3ID"] diteruskan
                  sbg prop "brands" (array) ke DseInputRow, yg lalu merender
                  2 section penjualan bertint warna brand di DALAM kartu yg
                  sama (lihat SalesBlock/MoreBlock di DseInputRow). */}
              {filteredDseList.map((dse, dseIdx) => (
                <DseInputRow key={dse.dse_code} t={t} profile={profile} isCardView dse={dse} mode={dseInputMode} rank={dseIdx + 1} isToday={periodMode === "tanggal" && entryDate === todayISO()}
                  sellinUpload={sellinUploadByDseCode[dse.dse_code]}
                  sellinUploadAvailable={sellinUploadRosterAvailable}
                  sellinAppAsOfTotal={sellinAppAsOfByDseCode[dse.dse_code]}
                  sellinAppAsOfSp={sellinAppAsOfSpByDseCode[dse.dse_code]}
                  sellinAppAsOfVou={sellinAppAsOfVouByDseCode[dse.dse_code]}
                  sellinAppAsOfSaldo={sellinAppAsOfSaldoByDseCode[dse.dse_code]}
                  compareRoster={compareRoster}
                  entryDate={entryDate}
                  arMonth={calViewMonth}
                  periodMode={periodMode}
                  periodSubtitle={periodColumnSubtitle}
                  onPickDate={(iso) => runGuarded(() => { if (tab === "ar") setTab("input"); setPeriodMode("tanggal"); jumpToDay(iso); })}
                  onSwitchPeriodMode={(m) => runGuarded(() => switchPeriodMode(m))}
                  onDailyFloorPrev={() => runGuarded(() => { setPeriodMode("bulan"); jumpToMonth(shiftMonth(calViewMonth, -1)); })}
                  onMonthShift={(dir) => runGuarded(() => jumpToMonth(shiftMonth(calViewMonth, dir)))}
                  dailyDisabled={calViewMonth < DAILY_START_DATE.slice(0, 7)}
                  loadingDse={loadingDse}
                  autoOpenCode={autoOpenCode}
                  onAutoOpenHandled={() => setAutoOpenCode("")}
                  entry={entries[dse.dse_code]}
                  onEntryChange={handleEntryChange}
                  onIdentityChange={handleIdentityChange}
                  identityEdit={identity[dse.dse_code]}
                  onSave={handleSaveDse}
                  saving={savingCode === dse.dse_code}
                  dirty={!!dirty[dse.dse_code]}
                  prevOutstanding={prevAr[dse.dse_code]}
                  onShowHistory={(dseObj, tab, onBack) => { setHistoryFor(dseObj.dse_code); setHistoryDse(dseObj); setHistoryInitialTab(tab || "info"); setHistoryInitialMonth(entryDate ? entryDate.slice(0, 7) : ""); setHistoryOnBack(() => onBack); }}
                  readOnly={isRangeMode || dseEditLocked}
                  isAdminAreaRole={dseEditLocked}
                  infoPeriodsByDse={infoPeriodsByDse}
                  runGuarded={runGuarded}
                  statusEvents={statusEvents}
                  audit={(() => { const be = entries[dse.dse_code]; return be?.updated_at || be?.uploaded_by ? { updated_at: be.updated_at, uploaded_at: be.uploaded_at, by: profilesMap[be.uploaded_by] } : null; })()} />
              ))}
            </div>
          ) : (
            // UPDATE (permintaan user - "dibawah line ini harusnya ada
            // gap yang sama dengan atas agar seimbang dan rapi" [maksudnya
            // di atas header table]): versi mobile (cabang isCardView di
            // atas) sudah punya marginTop:14 biar ga nempel ke garis
            // pemisah kartu Ringkasan di atasnya - versi desktop (tabel
            // ini) kelewatan, nempel LANGSUNG tanpa gap sama sekali.
            // Disamakan marginTop:14, konsisten sama versi mobile.
            <div style={{ borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, overflow: "hidden", marginTop: 14, marginBottom: 20 }}>
              {/* FREEZE HEADER (permintaan user - "untuk setiap header
                  table freeze agar rapi"): container tabel dikasih
                  maxHeight + overflowY:auto biar jadi scroll-area sendiri,
                  thead-nya position:sticky top:0 (lihat di bawah) jadi
                  nempel pas body tabel di-scroll ke bawah - sama persis
                  pola yg sudah dipakai di tabel riwayat AR (lihat
                  <ArPiutangInput>). */}
              <div className="noScrollbar" style={{ overflowX: "auto", overflowY: "auto", maxHeight: "70vh", scrollbarWidth: "none" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ background: t.sub }}>
                      {/* UPDATE (permintaan user - "pemfilteran seperti ini"
                          [contoh screenshot: popover Excel-style Asc/Desc +
                          Search + checklist Select-All + Reset/Apply]): pakai
                          ulang komponen ExcelFilter yg sama persis dgn yg
                          sudah dipakai di PNL Control Center & MartaHub -
                          tombol ikon Filter nempel di tiap header kolom,
                          ga ada baris filter permanen lagi di bawahnya. */}
                      {[
                        { key: null, label: "#", noFilter: true },
                        { key: "partner", label: "Partner", hideable: true },
                        { key: "region", label: "Region", hideable: true },
                        { key: "branch", label: "Area", hideable: true },
                        { key: "mc", label: "District", hideable: true },
                        { key: "id", label: "ID DSE" },
                        { key: "nama", label: "Nama DSE" },
                        { key: "status", label: "Status" },
                        { key: "join", label: "Join Date" },
                        // UPDATE (permintaan user - "pisahkan data ar dse dan
                        // penjualan dse ke menu terpisah"): kolom Total SP/
                        // Voucher/Saldo/Penjualan cuma muncul di tab
                        // Penjualan DSE, kolom AR/Catatan cuma di tab AR DSE.
                        // UPDATE (permintaan user - "mengapa tidak ada
                        // subtitlenya di level DSE, seharusnya ada seperti
                        // yang sudah dibuat di level mc dan level lainnya"):
                        // header kolom Penjualan SP/Voucher/Saldo/Total di
                        // level DSE dulu cuma label polos - sekarang
                        // dikasih `sub: periodColumnSubtitle` (SAMA PERSIS
                        // sumber data & formatnya dgn subtitle yg sudah ada
                        // di tabel rollup Partner/Region/Area/District), dibaca
                        // & dirender di bawah (lihat col.sub).
                        // UPDATE (permintaan user - "urutannya
                        // penjualan sp, sellin sp, penjualan fwa
                        // dihilangkan dari mode pembanding ini, lalu
                        // penjualan voucher, sellin voucher, penjualan
                        // saldo, sellin saldo, total penjualan, total
                        // sellin"): compareRoster ON -> kolom
                        // BERPASANGAN langsung per metrik (SAMA PERSIS
                        // pola tabel Ringkasan), FWA disembunyikan total.
                        // compareRoster OFF -> balik ke 5 kolom original
                        // (SP/FWA/Voucher/Saldo/Total), FWA muncul lagi.
                        ...(tab === "ar" ? [] : (periodMode === "bulan" && compareRoster ? (() => {
                          const asOfSub = sellinUploadRosterAsOfDt ? `as of ${fmtDayMonthShort(`${calViewMonth.slice(0, 7)}-${String(sellinUploadRosterAsOfDt).padStart(2, "0")}`)}` : periodColumnSubtitle;
                          const sellinSub = sellinUploadRosterAsOfDt ? `as of ${fmtDayMonthShort(`${calViewMonth.slice(0, 7)}-${String(sellinUploadRosterAsOfDt).padStart(2, "0")}`)}` : "–";
                          return [
                            { key: "totalSp", label: "Penjualan SP", sub: asOfSub },
                            { key: "sellinSp", label: "Sell-in SP (S100)", sub: sellinSub },
                            { key: "totalVoucher", label: "Penjualan Voucher", sub: asOfSub },
                            { key: "sellinVou", label: "Sell-in Voucher (S100)", sub: sellinSub },
                            { key: "saldo", label: "Penjualan Saldo", sub: asOfSub },
                            { key: "sellinSaldo", label: "Sell-in Saldo (S100)", sub: sellinSub },
                            { key: "totalPenjualanExclFwa", label: "Total Penjualan", sub: asOfSub },
                            { key: "totalOsa", label: "Total OSA (S100)", sub: sellinSub },
                            { key: "selisihSellin", label: "Selisih" },
                          ];
                        })() : [
                          { key: "totalSp", label: "Penjualan SP", sub: periodColumnSubtitle },
                          { key: "totalFwa", label: "Penjualan FWA", sub: periodColumnSubtitle },
                          { key: "totalVoucher", label: "Penjualan Voucher", sub: periodColumnSubtitle },
                          { key: "saldo", label: "Penjualan Saldo", sub: periodColumnSubtitle },
                          { key: "totalPenjualan", label: "Total Penjualan", sub: periodColumnSubtitle },
                        ])),
                        ...(tab === "ar" ? [
                          { key: "totalPiutang", label: "Total Piutang" },
                          { key: "totalDibayar", label: "Total Dibayar" },
                          { key: "ar", label: "Sisa Piutang" },
                          { key: "arStatus", label: "Status" },
                          { key: "jatuhTempo", label: "Jatuh Tempo" },
                          // UPDATE (permintaan user - "pada ar, kolom catatan
                          // hilangkan saja, ganti dengan kolom AKSI, isinya
                          // button EDIT AR"): kolom "Catatan" (free-text
                          // umum, ga ada hubungannya sama AR) diganti kolom
                          // "Aksi" khusus tab AR - isinya SATU tombol "Edit
                          // AR" (lihat <ArPiutangInput>, trigger openList
                          // dipindah ke sini drpd ikon di kolom Status, biar
                          // ga redundan & lebih jelas labelnya). `noFilterIcon`
                          // = kolom ini bukan data yg bisa difilter/diurutkan,
                          // jadi ga pakai ExcelFilter - tapi TETAP lebar normal
                          // (beda dari `noFilter` yg dipakai kolom "#").
                          { key: "aksi", label: "Aksi", noFilterIcon: true },
                        ] : []),
                      ].filter((col) => !(col.hideable && hiddenCols[col.key])).map((col, i) => {
                        // UPDATE (permintaan user - "untuk kolom partner
                        // region branch dan mc ada opsi untuk hide
                        // column"): dulu border pemisah "identitas vs
                        // angka" ini dicocokkan pakai INDEX ARRAY TETAP
                        // ([8]) - begitu kolom "District" ditambah & kolom lain
                        // bisa disembunyikan (indexnya jadi GESER-GESER
                        // tergantung kolom mana yg lagi hidden), index 8
                        // ga lagi nunjuk ke kolom yg bener. Diganti cek
                        // berdasarkan KEY kolomnya langsung (kolom uang
                        // pertama di tiap tab), konsisten & kebal
                        // terhadap filter kolom hidden maupun kolom baru.
                        const groupStartKeys = ["totalSp", "totalPiutang"];
                        // FREEZE (permintaan user - "kolom aksi di freeze
                        // selalu di paling kanan"): th "Aksi" ikut sticky
                        // right:0, mirip pola td-nya di <ArPiutangInput> -
                        // background t.sub (sama kaya bg <tr> header-nya),
                        // zIndex dinaikin 1 tingkat drpd td body (3 vs 2)
                        // biar header tetap di atas body pas scroll bareng.
                        const isAksiCol = col.key === "aksi";
                        return (
                          <th key={col.key || `plain-${i}`} style={{ textAlign: "left", padding: "10px 12px", color: t.mid, fontWeight: 700, whiteSpace: "nowrap", borderBottom: `1px solid ${t.line}`, fontSize: 11, textTransform: "uppercase", letterSpacing: 0.2, borderLeft: groupStartKeys.includes(col.key) ? `2px solid ${t.line}` : "none", overflow: "visible", position: "sticky", top: 0, zIndex: 2, background: t.sub, ...(col.noFilter ? { width: 40, minWidth: 40 } : null), ...(isAksiCol ? { right: 0, zIndex: 3, boxShadow: "-6px 0 8px -6px rgba(0,0,0,0.18)" } : null) }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <span>
                                {col.label}
                                {col.sub && <div style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0, color: t.lo, marginTop: 1 }}>{col.sub}</div>}
                              </span>
                              {col.noFilter ? (
                                <>
                                  {/* UPDATE (permintaan user - "ada tombol
                                      sort di kolom rank"): dropdown pilih
                                      metric Rank, cuma relevan di tab
                                      Penjualan (tab AR diurutkan dari
                                      tunggakan, bukan SP/Voucher/Saldo). */}
                                  {tab !== "ar" && <RankMetricMenu t={t} value={rankMetric} onChange={setRankMetric} />}
                                  {/* UPDATE: kolom "Aksi" dihapus (sudah
                                      redundan dgn klik-baris), tombol Reset
                                      semua filter dipindah ke sini drpd
                                      ikut hilang. */}
                                  {anyColFilterActive && (
                                    <button onClick={resetColFilters} title="Hapus semua filter & urutan"
                                      style={{ display: "flex", alignItems: "center", gap: 4, height: 22, padding: "0 7px", borderRadius: 6, border: "none", background: t.redBg, color: t.red, fontSize: 10, fontWeight: 700, cursor: "pointer", fontFamily: FONT, whiteSpace: "nowrap" }}>
                                      <X size={10} /> Reset
                                    </button>
                                  )}
                                  {/* UPDATE (permintaan user - "jika di
                                      hide seharusnya ada button untuk
                                      tampilkan kolom"): sebelumnya SATU-
                                      SATUNYA cara nampilin kolom yg
                                      disembunyikan adalah tombol "Tampilkan
                                      Kolom" di toolbar ATAS tabel - begitu
                                      kolomnya disembunyikan (th-nya ikut
                                      ngilang dari header), user yg udah
                                      scroll ke bawah ga ada petunjuk sama
                                      sekali gimana cara balikin lagi tanpa
                                      scroll ke atas dulu. Ditambahkan
                                      tombol kecil yg SAMA PERSIS di sini -
                                      nempel di kolom "#" paling kiri header
                                      (selalu kelihatan tanpa scroll ke
                                      atas), muncul cuma kalau ada kolom yg
                                      lagi disembunyikan. */}
                                  {anyColHidden && (
                                    <button onClick={() => setHiddenCols({ partner: false, region: false, branch: false, mc: false })} title="Tampilkan semua kolom yang disembunyikan"
                                      style={{ display: "flex", alignItems: "center", gap: 4, height: 22, padding: "0 7px", borderRadius: 6, border: "none", background: t.tealBg, color: t.teal, fontSize: 10, fontWeight: 700, cursor: "pointer", fontFamily: FONT, whiteSpace: "nowrap" }}>
                                      <Eye size={10} /> Tampilkan
                                    </button>
                                  )}
                                </>
                              ) : col.noFilterIcon ? null : col.key === "status" ? (
                                <StatusAgeFilterMenu t={t} d={d}
                                  statusOptions={colOptions.status}
                                  ageOptionsByStatus={ageOptionsByStatus}
                                  selectedStatus={colFilters.status}
                                  selectedAge={colFilters.statusAge}
                                  onApply={(statusVals, ageVals) => setColFilters((prev) => ({ ...prev, status: statusVals, statusAge: ageVals }))} />
                              ) : col.key ? (
                                <>
                                  <ExcelFilter t={t} d={d} label={col.label}
                                    options={colOptions[col.key]}
                                    selected={colFilters[col.key]}
                                    onApply={(vals) => setColFilter(col.key, vals)}
                                    onClear={() => resetOneFilter(col.key)}
                                    sortDir={sortConfig.key === col.key ? sortConfig.dir : null}
                                    onSort={(dir) => setSortConfig({ key: col.key, dir })} />
                                  {/* UPDATE (permintaan user - "untuk kolom
                                      partner region branch dan mc ada opsi
                                      untuk hide column"): tombol mata kecil
                                      di sebelah ikon filter - KHUSUS 4
                                      kolom struktural ini (hideable:true),
                                      klik langsung sembunyikan kolomnya
                                      (th + td, lihat hiddenCols). Cara
                                      nampilin lagi: tombol "Tampilkan
                                      Kolom" di toolbar atas (nempel sama
                                      tombol Reset Filter), muncul cuma
                                      kalau ada kolom yg lagi disembunyikan. */}
                                  {col.hideable && (
                                    <button onClick={() => toggleColHidden(col.key)} title={`Sembunyikan kolom ${col.label}`}
                                      style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 22, height: 22, borderRadius: 5, border: "none", background: "transparent", color: t.lo, cursor: "pointer", flexShrink: 0 }}>
                                      <EyeOff size={12} />
                                    </button>
                                  )}
                                </>
                              ) : null}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDseList.map((dse, dseIdx) => (
                      <DseInputRow key={dse.dse_code} t={t} profile={profile} isCardView={false} dse={dse} mode={dseInputMode} rank={dseIdx + 1} isToday={periodMode === "tanggal" && entryDate === todayISO()}
                        sellinUpload={sellinUploadByDseCode[dse.dse_code]}
                        sellinUploadAvailable={sellinUploadRosterAvailable}
                        sellinAppAsOfTotal={sellinAppAsOfByDseCode[dse.dse_code]}
                        sellinAppAsOfSp={sellinAppAsOfSpByDseCode[dse.dse_code]}
                        sellinAppAsOfVou={sellinAppAsOfVouByDseCode[dse.dse_code]}
                        sellinAppAsOfSaldo={sellinAppAsOfSaldoByDseCode[dse.dse_code]}
                        compareRoster={compareRoster}
                        entryDate={entryDate}
                        arMonth={calViewMonth}
                        periodMode={periodMode}
                        periodSubtitle={periodColumnSubtitle}
                        onPickDate={(iso) => runGuarded(() => { if (tab === "ar") setTab("input"); setPeriodMode("tanggal"); jumpToDay(iso); })}
                        onSwitchPeriodMode={(m) => runGuarded(() => switchPeriodMode(m))}
                  onDailyFloorPrev={() => runGuarded(() => { setPeriodMode("bulan"); jumpToMonth(shiftMonth(calViewMonth, -1)); })}
                  onMonthShift={(dir) => runGuarded(() => jumpToMonth(shiftMonth(calViewMonth, dir)))}
                  dailyDisabled={calViewMonth < DAILY_START_DATE.slice(0, 7)}
                        loadingDse={loadingDse}
                        autoOpenCode={autoOpenCode}
                        onAutoOpenHandled={() => setAutoOpenCode("")}
                        entry={entries[dse.dse_code]}
                        onEntryChange={handleEntryChange}
                        onIdentityChange={handleIdentityChange}
                        identityEdit={identity[dse.dse_code]}
                        onSave={handleSaveDse}
                        saving={savingCode === dse.dse_code}
                        dirty={!!dirty[dse.dse_code]}
                        prevOutstanding={prevAr[dse.dse_code]}
                        onShowHistory={(dseObj, tab, onBack) => { setHistoryFor(dseObj.dse_code); setHistoryDse(dseObj); setHistoryInitialTab(tab || "info"); setHistoryInitialMonth(entryDate ? entryDate.slice(0, 7) : ""); setHistoryOnBack(() => onBack); }}
                        readOnly={isRangeMode || dseEditLocked}
                        isAdminAreaRole={dseEditLocked}
                        infoPeriodsByDse={infoPeriodsByDse}
                        runGuarded={runGuarded}
                        statusEvents={statusEvents}
                        hiddenCols={hiddenCols}
                        audit={(() => { const be = entries[dse.dse_code]; return be?.updated_at || be?.uploaded_by ? { updated_at: be.updated_at, uploaded_at: be.uploaded_at, by: profilesMap[be.uploaded_by] } : null; })()} />
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── Import massal Excel (opsional, sekunder) ──
              UPDATE (permintaan user - "import massal juga dihilangkan saja"
              -> dikoreksi "sembunyikan fitur ini"): fitur ini DISEMBUNYIKAN
              dari UI (bukan dihapus kodenya) lewat SHOW_IMPORT_EXCEL = false
              di bawah, supaya gampang dinyalakan lagi nanti kalau perlu -
              semua state/handler/parser-nya tetap ada, cuma tidak dirender. */}
          {SHOW_IMPORT_EXCEL && (
          <div style={{ borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, overflow: "hidden" }}>
            <button onClick={() => setShowImport((v) => !v)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: 16, background: "none", border: "none", cursor: "pointer", color: t.mid, fontFamily: FONT }}>
              <FileSpreadsheet size={15} />
              <span style={{ fontSize: 13, fontWeight: 700, flex: 1, textAlign: "left" }}>Import Massal dari Excel (opsional — untuk isi data lama sekaligus)</span>
              {showImport ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
            {showImport && (
              <div style={{ padding: "0 16px 16px" }}>
                <div style={{ fontSize: 12, color: t.mid, marginBottom: 12, display: "flex", alignItems: "flex-start", gap: 6 }}>
                  <Info size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span style={{ flex: 1, minWidth: 0, lineHeight: 1.55 }}>
                    Kolom wajib: <b style={{ color: t.hi }}>Tanggal</b>, <b style={{ color: t.hi }}>Kode DSE</b>. Kolom <b style={{ color: t.hi }}>Brand</b> opsional (IM3/3ID, default IM3 kalau kosong).
                    Baris dengan tanggal+kode+brand yang sama akan menimpa data yang sudah ada (bukan menumpuk).
                  </span>
                </div>
                {isMPX && myMcNames.length > 1 && (
                  <div style={{ marginBottom: 12, maxWidth: 260 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: t.mid, textTransform: "uppercase", marginBottom: 6 }}>Import untuk District</div>
                    <select value={mpxMcFilter || myMcNames[0]} onChange={(e) => setMpxMcFilter(e.target.value)} style={{ ...inputStyle, cursor: "pointer" }}>
                      {myMcNames.map((mc) => <option key={mc} value={mc}>{mc}</option>)}
                    </select>
                  </div>
                )}
                <label style={{ display: "flex", alignItems: "center", gap: 8, height: 38, padding: "0 14px", borderRadius: 9, border: `1px dashed ${t.tealBd}`, background: t.tealBg, color: t.teal, fontSize: 13, fontWeight: 700, cursor: "pointer", width: "fit-content" }}>
                  <Upload size={14} /> Pilih File…
                  <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: "none" }} onChange={(e) => onPickFile(e.target.files)} />
                </label>
                {staged && (
                  <div style={{ marginTop: 14, padding: "10px 14px", borderRadius: 10, border: `1px solid ${staged.error ? t.redBg : t.line}`, background: staged.error ? t.redBg : t.sub }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <FileSpreadsheet size={15} color={staged.error ? t.red : t.teal} style={{ flexShrink: 0 }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{staged.fileName}</div>
                        {staged.error ? (
                          <div style={{ fontSize: 12, color: t.red, marginTop: 2 }}>{staged.error}</div>
                        ) : (
                          <div style={{ fontSize: 12, color: t.mid, marginTop: 2 }}>
                            {staged.totalRows} baris valid
                            {staged.errors?.length > 0 && <span style={{ color: t.amber, fontWeight: 700 }}> — {staged.errors.length} baris dilewati</span>}
                          </div>
                        )}
                      </div>
                      <button onClick={() => setStaged(null)} style={{ background: "none", border: "none", color: t.lo, cursor: "pointer", flexShrink: 0 }}><X size={15} /></button>
                    </div>
                    {!staged.error && staged.missingCols?.length > 0 && (
                      <div style={{ marginTop: 10, padding: "8px 10px", borderRadius: 8, border: `1px solid ${t.amberBd || t.redBg}`, background: t.amberBg || t.redBg, display: "flex", gap: 8, alignItems: "flex-start" }}>
                        <AlertTriangle size={14} color={t.amber || t.red} style={{ flexShrink: 0, marginTop: 1 }} />
                        <div style={{ fontSize: 12, color: t.amber || t.red, lineHeight: 1.5 }}>
                          Kolom tidak ditemukan di file ini (akan tersimpan sebagai 0): <b>{staged.missingCols.map((k) => COL_LABELS[k] || k).join(", ")}</b>. Cek nama header di baris pertama file Excel-nya.
                        </div>
                      </div>
                    )}
                  </div>
                )}
                {staged && !staged.error && staged.rows?.length > 0 && (
                  <button onClick={handleUpload} disabled={uploading}
                    style={{ marginTop: 14, display: "flex", alignItems: "center", gap: 8, height: 40, padding: "0 18px", borderRadius: 10, border: "none", background: t.teal, color: "#fff", fontSize: 13.5, fontWeight: 700, cursor: uploading ? "default" : "pointer", opacity: uploading ? 0.6 : 1 }}>
                    {uploading ? <Loader2 size={15} className="spin" /> : <Upload size={15} />}
                    {uploading ? "Menyimpan…" : `Simpan ${staged.rows.length} Baris`}
                  </button>
                )}
              </div>
            )}
          </div>
          )}
        </>
      ) : (
        <>
          {/* ── Ringkasan ── */}
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 20 }}>
            <StatTile t={t} icon={<SimCardIcon size={13} />} label="SP" value={fmtID(totals.qty_sp)} sub={`Rp ${fmtID(totals.nilai_sp)}`} />
            <StatTile t={t} icon={<Router size={13} />} label="FWA" value={`Rp ${fmtID(totals.nilai_fwa)}`} />
            <StatTile t={t} icon={<Wallet size={13} />} label="Saldo" value={fmtID(totals.qty_saldo)} sub={`Rp ${fmtID(totals.nilai_saldo)}`} />
            <StatTile t={t} icon={<TrendingUp size={13} />} label="Voucher" value={fmtID(totals.qty_voucher)} sub={`Rp ${fmtID(totals.nilai_voucher)}`} />
            <StatTile t={t} icon={<AlertTriangle size={13} />} label="AR / Piutang" value={`Rp ${fmtID(totals.ar_piutang)}`} sub="Total outstanding" />
          </div>

          <div style={{ borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, overflow: "hidden" }}>
            <div style={{ display: "flex", flexDirection: isCardView ? "column" : "row", alignItems: isCardView ? "stretch" : "center", gap: 10, padding: 16, borderBottom: `1px solid ${t.line}` }}>
              <div style={{ position: "relative", flex: isCardView ? "none" : 1, minWidth: isCardView ? 0 : 180 }}>
                <Search size={14} style={{ position: "absolute", left: 12, top: 12, color: t.lo }} />
                <input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Cari Kode DSE / District / Nama…" style={{ ...inputStyle, paddingLeft: 34 }} />
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, width: isCardView ? "100%" : "auto" }}>
                <Calendar size={14} color={t.lo} style={{ flexShrink: 0 }} />
                <input type="date" onClick={(ev) => { if (!ev.currentTarget.disabled) ev.currentTarget.showPicker?.(); }} value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} style={{ ...inputStyle, width: isCardView ? "100%" : 140, minWidth: 0 }} />
                <span style={{ color: t.mid, fontSize: 12, flexShrink: 0 }}>—</span>
                <input type="date" onClick={(ev) => { if (!ev.currentTarget.disabled) ev.currentTarget.showPicker?.(); }} value={dateTo} onChange={(e) => setDateTo(e.target.value)} style={{ ...inputStyle, width: isCardView ? "100%" : 140, minWidth: 0 }} />
              </div>
              <div style={{ display: "flex", gap: 10, width: isCardView ? "100%" : "auto" }}>
                <button onClick={() => fetchRiwayat(page, search)} title="Refresh" style={{ width: 38, height: 38, borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <RefreshCw size={14} className={fetching ? "spin" : ""} />
                </button>
                <button onClick={handleExport} disabled={exportLoading} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 7, height: 38, padding: "0 14px", borderRadius: 9, border: `1px solid ${t.tealBd}`, background: t.tealBg, color: t.teal, fontSize: 13, fontWeight: 700, cursor: "pointer", opacity: exportLoading ? 0.6 : 1, flexShrink: 0, flex: isCardView ? 1 : "none" }}>
                  {exportLoading ? <Loader2 size={14} className="spin" /> : <FileDown size={14} />}
                  Export
                </button>
                <button onClick={openCetakBulk} disabled={bulkLoading} title="Cetak laporan tunggakan semua DSE (akhir bulan terpilih di tab AR DSE)" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 7, height: 38, padding: "0 14px", borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 13, fontWeight: 700, cursor: "pointer", opacity: bulkLoading ? 0.6 : 1, flexShrink: 0, flex: isCardView ? 1 : "none" }}>
                  {bulkLoading ? <Loader2 size={14} className="spin" /> : <Printer size={14} />}
                  Cetak Tunggakan
                </button>
              </div>
            </div>

            <div style={{ padding: "6px 16px", fontSize: 12, color: t.mid, borderBottom: `1px solid ${t.line}` }}>
              {total.toLocaleString("id-ID")} baris
            </div>

            {isCardView ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 14 }}>
                {fetching ? (
                  <LoadingBlock t={t} label="Memuat data…" minHeight={140} />
                ) : rows.length === 0 ? (
                  <div style={{ padding: 28, textAlign: "center", color: t.mid }}>Belum ada data.</div>
                ) : rows.map((r) => (
                  <div key={r.id} style={{ borderRadius: 12, border: `1px solid ${t.line}`, background: t.sub, padding: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8, gap: 8 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 800 }}>
                          {r.dse_code}
                        </div>
                        <div style={{ fontSize: 11.5, color: t.mid }}>{r.mc || "-"} {r.branch ? `· ${r.branch}` : ""}</div>
                      </div>
                      <div style={{ fontSize: 11.5, color: t.mid, whiteSpace: "nowrap" }}>{r.tanggal}</div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 8, fontSize: 12 }}>
                      <div><div style={{ color: t.lo, fontSize: 10.5 }}>SP</div><div style={{ fontWeight: 700 }}>{fmtID(r.qty_sp)}</div><div style={{ color: t.mid }}>Rp {fmtID(r.nilai_sp)}</div></div>
                      <div><div style={{ color: t.lo, fontSize: 10.5 }}>FWA</div><div style={{ fontWeight: 700, color: t.mid }}>-</div><div style={{ color: t.mid }}>Rp {fmtID(r.nilai_fwa)}</div></div>
                      <div><div style={{ color: t.lo, fontSize: 10.5 }}>SALDO</div><div style={{ fontWeight: 700 }}>{fmtID(r.qty_saldo)}</div><div style={{ color: t.mid }}>Rp {fmtID(r.nilai_saldo)}</div></div>
                      <div><div style={{ color: t.lo, fontSize: 10.5 }}>VOUCHER</div><div style={{ fontWeight: 700 }}>{fmtID(r.qty_voucher)}</div><div style={{ color: t.mid }}>Rp {fmtID(r.nilai_voucher)}</div></div>
                    </div>
                    <div style={{ marginTop: 8, paddingTop: 8, borderTop: `1px solid ${t.line}`, display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 11.5, color: t.mid }}>Bayar AR</span>
                      <span style={{ fontSize: 12, fontWeight: 700, color: t.teal }}>Rp {fmtID(r.ar_bayar || 0)}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ fontSize: 11.5, color: t.mid }}>Sisa AR / Piutang</span>
                      <span style={{ fontSize: 12.5, fontWeight: 800, color: fRaw(r.ar_piutang) > 0 ? t.amber : t.hi }}>Rp {fmtID(r.ar_piutang)}</span>
                    </div>
                    {r.catatan && <div style={{ marginTop: 6, fontSize: 11.5, color: t.mid, fontStyle: "italic" }}>{r.catatan}</div>}
                    {r.updated_at && <div style={{ marginTop: 4, fontSize: 10.5, color: t.lo, display: "flex", alignItems: "center", gap: 4 }}><Clock size={9} />Diperbarui {fmtTime(r.updated_at)}</div>}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ background: t.sub }}>
                      {["Tanggal", "Kode DSE", "District", "Area", "Qty SP", "Nilai SP", "Nilai FWA", "Qty Saldo", "Nilai Saldo", "Qty Voucher", "Nilai Voucher", "AR/Piutang", "Catatan"].map((h, i) => (
                        <th key={i} style={{ textAlign: i >= 4 ? "right" : "left", padding: "9px 12px", color: t.mid, fontWeight: 700, whiteSpace: "nowrap", borderBottom: `1px solid ${t.line}` }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {fetching ? (
                      <tr><td colSpan={12} style={{ padding: 28, textAlign: "center", color: t.mid }}><Loader2 size={16} className="spin" /></td></tr>
                    ) : rows.length === 0 ? (
                      <tr><td colSpan={12} style={{ padding: 28, textAlign: "center", color: t.mid }}>Belum ada data.</td></tr>
                    ) : rows.map((r) => (
                      <tr key={r.id} style={{ borderBottom: `1px solid ${t.line}` }}>
                        <td style={{ padding: "8px 12px", whiteSpace: "nowrap" }}>{r.tanggal}</td>
                        <td style={{ padding: "8px 12px", whiteSpace: "nowrap", fontWeight: 700 }}>{r.dse_code}</td>
                        <td style={{ padding: "8px 12px", whiteSpace: "nowrap" }}>{r.mc || "-"}</td>
                        <td style={{ padding: "8px 12px", whiteSpace: "nowrap" }}>{r.branch || "-"}</td>
                        <td style={{ padding: "8px 12px", textAlign: "right" }}>{fmtID(r.qty_sp)}</td>
                        <td style={{ padding: "8px 12px", textAlign: "right" }}>{fmtID(r.nilai_sp)}</td>
                        <td style={{ padding: "8px 12px", textAlign: "right" }}>{fmtID(r.nilai_fwa)}</td>
                        <td style={{ padding: "8px 12px", textAlign: "right" }}>{fmtID(r.qty_saldo)}</td>
                        <td style={{ padding: "8px 12px", textAlign: "right" }}>{fmtID(r.nilai_saldo)}</td>
                        <td style={{ padding: "8px 12px", textAlign: "right" }}>{fmtID(r.qty_voucher)}</td>
                        <td style={{ padding: "8px 12px", textAlign: "right" }}>{fmtID(r.nilai_voucher)}</td>
                        <td style={{ padding: "8px 12px", textAlign: "right", fontWeight: 700, color: fRaw(r.ar_piutang) > 0 ? t.amber : t.hi }}>{fmtID(r.ar_piutang)}</td>
                        <td style={{ padding: "8px 12px", whiteSpace: "nowrap", color: t.mid }}>{r.catatan || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10, padding: 14, borderTop: `1px solid ${t.line}` }}>
              <button onClick={() => fetchRiwayat(page - 1, search)} disabled={page <= 1} style={{ height: 32, padding: "0 12px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12.5, cursor: page <= 1 ? "default" : "pointer", opacity: page <= 1 ? 0.5 : 1 }}>Sebelumnya</button>
              <span style={{ fontSize: 12.5, color: t.mid }}>Halaman {page} / {totalPages}</span>
              <button onClick={() => fetchRiwayat(page + 1, search)} disabled={page >= totalPages} style={{ height: 32, padding: "0 12px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 12.5, cursor: page >= totalPages ? "default" : "pointer", opacity: page >= totalPages ? 0.5 : 1 }}>Berikutnya</button>
            </div>
          </div>
        </>
      )}

      </>
      )}

      <style>{`button, select, input[type="date"], [tabindex] { outline: none; } button:focus, select:focus, input[type="date"]:focus, [tabindex]:focus, button:focus-visible, select:focus-visible, input[type="date"]:focus-visible, [tabindex]:focus-visible { outline: none; } .spin { animation: spin 0.8s linear infinite; } @keyframes spin { to { transform: rotate(360deg); } } @keyframes loadingSpin { to { transform: rotate(360deg); } } @keyframes loadingPulse { 0%, 100% { opacity: 0.4; transform: scale(0.85); } 50% { opacity: 1; transform: scale(1); } } @keyframes loadingFadeIn { from { opacity: 0; } to { opacity: 1; } } @keyframes claudeDotWave { 0%, 100% { opacity: 0.22; transform: scale(0.7); } 25% { opacity: 0.55; transform: scale(0.85); } 50% { opacity: 1; transform: scale(1); } 75% { opacity: 0.55; transform: scale(0.85); } } .periodFade { animation: periodFade 0.22s cubic-bezier(0.16, 1, 0.3, 1); } .noScrollbar::-webkit-scrollbar { display: none; } @keyframes periodFade { from { opacity: 0; transform: translateY(-3px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } } @keyframes modalPopIn { from { opacity: 0; transform: scale(0.94) translateY(6px); } to { opacity: 1; transform: scale(1) translateY(0); } } @keyframes drillCrumbIn { from { opacity: 0; transform: translateX(-6px); } to { opacity: 1; transform: translateX(0); } } @keyframes drillContentIn { from { opacity: 0; transform: translateY(8px) scale(0.985); } to { opacity: 1; transform: translateY(0) scale(1); } } @keyframes sheetUp { from { opacity: 0; transform: translateY(24px); } to { opacity: 1; transform: translateY(0); } }
        /* UPDATE (permintaan user - "pastikan responsive untuk ukuran
           layar kecil untuk menu DSE Prod & AR"): di layar sempit (hp,
           misal iPhone SE 375px) baris kontrol Periode (toggle Full
           Month/Daily + panah kiri/kanan + label tanggal lebar tetap
           186px) dan baris tab (Penjualan DSE/Riwayat & Laporan/Database
           DSE) lebih lebar dari layar, jadi terpotong & overflow-scroll
           horizontal (keliatan di screenshot: "Oktober 202.." & "Dat.."
           kepotong). Di bawah ini: kontrol Periode jadi full-width &
           wrap ke baris baru kalau perlu, label tanggal lebarnya
           menyesuaikan (bukan fix 186px lagi), dan baris tab jadi wrap
           (bukan inline-flex 1 baris maksa) - supaya semua elemen selalu
           kebaca utuh tanpa perlu scroll ke samping. */
        /* sama spt di atas - margin/padding negatif .dseprod-sticky
           disesuaikan lagi PERSIS di breakpoint mobile .content-pad
           sendiri (640px, padding jadi 20px/16px - lihat
           app/dashboard/page.jsx), bukan breakpoint 560px punya
           header/tabs di bawah ini. */
        /* UPDATE (permintaan user - screenshot 784px: "mengapa tidak
           langsung dipisah menjadi 2 baris" -> klarifikasi "maksudnya
           otomatis, jika sudah tidak muat groupnya langsung berubah
           format urutannya, jadi setiap ukuran layar benar2 rapi"): dulu
           di rentang ~641-900px, title & blok kontrol (collapseBtn+
           Daily/Full Month+nav tanggal) dipaksa MENGECIL (font/padding
           !important) biar tetap muat 1 baris - persis kebalikan dari yg
           diminta sekarang. Blok media query itu DIHAPUS total: .dseprod-
           header sudah flexWrap:"wrap" dari sononya, dan .dseprod-controls
           dirender sbg SATU blok (bukan display:contents) - jadi begitu
           title+kontrol kehabisan ruang di satu baris, browser OTOMATIS
           ngejatuhin seluruh blok kontrol ke baris ke-2 (native CSS wrap,
           bukan breakpoint JS manual), rapi di SEMUA lebar layar tanpa
           perlu dipatok per-pixel lagi. */
        @media (max-width: 640px) {
          .dseprod-sticky { margin-left: -16px !important; margin-right: -16px !important; padding-top: 20px !important; padding-left: 16px !important; padding-right: 16px !important; }
        }
        @media (max-width: 560px) {
          /* UPDATE (permintaan user - "ini juga pastikan satu line",
             screenshot: baris Filter + Cari Kode DSE + Refresh kebagi 2
             baris di mobile krn kotak "Cari Kode DSE" minWidth:180 ga
             muat sejajar dgn tombol Filter & Refresh di layar sempit).
             Filter & Refresh dikunci ga nyusut (flexShrink:0, udah
             dipasang inline), kotak Cari Kode DSE-nya yg nyusut
             (minWidth:0 ganti dari 180 cuma di breakpoint ini, flex:1
             udah ada dari sananya) - karena search-nya bisa nyusut
             sampai 0, flex-wrap:wrap bawaan ga akan pernah kepaksa
             mindahin Filter/Search/Refresh ke baris baru lagi; tombol
             "Simpan Semua" (cuma muncul kalau ada perubahan) tetap bebas
             wrap ke baris sendiri kalau ruang emang abis, bukan maksa
             nyempitin yg lain. */
          .dseprod-filtersearch { min-width: 0 !important; }
          .dseprod-filtersearch input { font-size: 12.5px !important; }

          /* UPDATE (permintaan user - "perbaiki total masih berantakan,
             pastikan mudah digunakan di mobile"): percobaan pertama cuma
             "wrap + center" bikin elemen2 nyebar ga rata (toggle
             Full Month/Daily ngambang di tengah dgn ruang kosong di
             kanan-kiri, panah nav kejauhan dari label, tab "Database DSE"
             sendirian misah di baris ke-2 ga sejajar dgn 2 tab lainnya).
             Sekarang re-desain PENUH jadi susunan vertikal yg jelas &
             konsisten lebarnya (semua elemen width:100%, bukan centered
             dgn sisa ruang kosong):
             1. Toggle Full Month/Daily → full width, 2 tombol dibagi rata.
             2. Baris nav tanggal (◀ label ▶) → full width, label di tengah
                mengisi SEMUA sisa ruang (flex:1, bukan lebar tetap 186px
                yg kekecilan/ga center sempurna).
             3. Tab (Penjualan DSE / Riwayat & Laporan / Database DSE) →
                SELALU 1 baris (3 kolom rata lebar, flex:1 masing2, TIDAK
                wrap lagi) - label boleh turun ke baris ke-2 DI DALAM
                tombolnya sendiri kalau teksnya kepanjangan, drpd 1 tab
                lompat ke baris terpisah sendirian & keliatan "nyasar". */
          .dseprod-header { padding: 10px 12px !important; row-gap: 8px !important; }
          .dseprod-title-icon { width: 30px !important; height: 30px !important; }
          .dseprod-title-text { font-size: 15.5px !important; }
          .dseprod-period-label { min-width: 0; }
          .dseprod-period-label span { overflow: hidden; text-overflow: ellipsis; }
          .dseprod-navbtn { flex-shrink: 0 !important; }
          /* UPDATE (permintaan user - sebelumnya icon dipindah ke ATAS
             label [lihat riwayat di bawah] krn ada 3 tab & salah satu
             labelnya ["Riwayat & Laporan"] suka wrap 2 baris. Sekarang
             tab tinggal 2 ("Penjualan DSE" & "AR DSE") & dua2nya label
             PENDEK, ga perlu wrap - jadi permintaan user "dibuat menjadi
             satu baris saja agar tidak makan space" diterapkan: icon &
             label balik SEJAJAR (row, bukan column) dlm 1 baris, padding
             vertikal dikecilin, drastis ngirit tinggi tab-bar di layar
             sempit dibanding versi icon-di-atas sebelumnya. */
          .dseprod-tabs { display: flex !important; flex-wrap: nowrap; align-items: stretch; width: 100%; gap: 2px; }
          .dseprod-tabs button { flex: 1 1 0; min-width: 0; flex-direction: row !important; justify-content: center; align-items: center; gap: 5px !important; white-space: nowrap !important; text-align: center; padding: 9px 6px !important; font-size: 11.5px !important; line-height: 1.2 !important; }
        }
      `}</style>
      {showCetakBulk && typeof document !== "undefined" && createPortal(
        <ArCetakBulkModal t={t} arMonth={calViewMonth} list={bulkList} profile={profile} onClose={() => setShowCetakBulk(false)} />,
        document.body
      )}
      {/* BARU (permintaan user - "buat langsung disini saja untuk
          perbandingannya"): modal upload & bandingkan sellin DSE, dibuka
          dari tombol "Upload Sellin DSE" di baris Partner/Region/Area/
          District/DSE. Habis upload sukses, regionSummary di-refresh
          biar kolom "Sellin Upload"/"Selisih" di tabel langsung update. */}
      {sellinCompareOpen && typeof document !== "undefined" && createPortal(
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,32,0.6)", zIndex: 9950, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={() => setSellinCompareOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 1400, maxHeight: "92vh", overflowY: "auto", borderRadius: 16, background: t.card, boxShadow: "0 24px 60px rgba(0,0,0,0.4)", padding: 22, position: "relative" }}>
            <button onClick={() => setSellinCompareOpen(false)} title="Tutup"
              style={{ position: "absolute", top: 16, right: 16, width: 32, height: 32, borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <X size={16} />
            </button>
            <AdminDseSellinCompare theme={d ? "dark" : "light"} onUploaded={() => loadRegionSummary()} initialPeriod={calViewMonth.slice(0, 7)} />
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
