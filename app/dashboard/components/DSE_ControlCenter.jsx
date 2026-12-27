"use client";
/**
 * DSE_ControlCenter.jsx — "Control Center" (sub-menu Prod & AR, khusus role spm_sumatera)
 *
 * Permintaan user (awal): "untuk pengisian DSE prod, atau penjualan DSE, di
 * level MC, jadi kita bisa pilih bulan nanti kita akan tracking hari demi
 * hari dalam bulan tersebut mc mana saja yang sudah mulai pengisian
 * penjualan, dan juga ada satu kolom untuk informasi dse, akan checklist
 * jika sudah dilengkapi semuanya, kuning jika belum sepenuhnya namun sudah
 * mulai isi, buat ui nya mirip dengan PNL control center bisa di hover
 * juga untuk menampilkan detail."
 *
 * UPDATE (permintaan user - "perbaiki ui nya secara total, seharusnya bisa
 * pilih region / di filter per partner juga"): versi awal nampilin SEMUA
 * ~175 District (MC) sbg 1 tabel flat panjang - ga kepakai (harus scroll
 * sangat jauh). Sekarang:
 *  - Filter bar (Partner/Agency, Region, Branch - cascading, Branch
 *    kefilter sesuai Region yg dipilih) + search tetap ada.
 *  - Baris dikelompokkan PER REGION (section header sendiri, bisa
 *    expand/collapse per region + tombol Expand All/Collapse All) biar ga
 *    nampilin ratusan baris sekaligus - defaultnya collapsed semua supaya
 *    user pilih dulu baru buka region yg relevan (atau tinggal filter).
 *  - "MDI" TIDAK dipakai sbg label - field roster `mdi` ditampilkan sbg
 *    "Partner"/"Agency" sesuai istilah IOH (bukan kata "MDI" yg ada di DB).
 *  - Polish visual: hero tile lebih ringkas, filter bar bergaya chip/
 *    dropdown konsisten t.teal, section header sticky, row lebih lega.
 */

import { useState, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import supabase from "../../../lib/supabase";
import * as XLSX from "xlsx";
import {
  Loader2, Layers, CheckCircle2, AlertTriangle, Circle, ChevronDown, ChevronRight,
  Search, CalendarDays, X, Building2, MapPin, ChevronsDown, ChevronsUp, Filter, RefreshCw, Download,
  Image as ImageIcon,
} from "lucide-react";

const FONT = `"DM Sans",-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",system-ui,sans-serif`;
const MONTH_NAMES = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

// BUGFIX MENYELURUH (dilaporkan user - "mengapa hasilnya menjadi lebih
// banyak dari data awal, lakukan sangat teliti"): akar masalah SEBENARNYA
// bukan cuma di 1 query mf_dse_prod_ar - SEMUA fetch tanpa .range() di
// halaman ini (roster mf_dse_database = 1078+ baris, prodRows SATU BULAN
// SAJA bisa >4000 baris, infoRows) diam-diam kepotong di limit default
// PostgREST (1000 baris/request) tanpa error - jadi roster/transaksi yg
// dipakai buat SEMUA perhitungan di halaman ini (bukan cuma kartu "Belum
// Pernah Mengisi") selama ini TIDAK LENGKAP, besarannya beda2 setiap kali
// query jalan (urutan default Postgres tanpa ORDER BY tidak stabil) -
// itu sebabnya angkanya berubah2 (77 -> 120) padahal "diperbaiki". Helper
// generik ini dipakai utk SEMUA fetch di bawah: iterasi .range() dengan
// .order("id") eksplisit sampai benar2 habis, jadi hasilnya selalu
// LENGKAP & KONSISTEN berapa pun jumlah barisnya.
// BUGFIX #2 (DB "statement timeout" setelah bugfix #1): pagination berbasis
// .range(from, to) (OFFSET) butuh DB men-scan & membuang ulang SEMUA baris
// sebelumnya di setiap halaman -> makin dalam offsetnya, makin berat (biaya
// ~O(n^2) utk keseluruhan loop). Dengan 4 query paginated jalan bersamaan
// saat halaman ini dibuka, DB jadi overload dan kena statement timeout.
// Solusi: keyset/cursor pagination - urutkan oleh "id", lalu setiap halaman
// minta baris dengan id > id_terakhir_yang_didapat (pakai index id secara
// efisien, TANPA OFFSET sama sekali) -> biaya total tetap O(n) walau
// jumlah baris/halaman terus bertambah besar.
// buildQuery(afterId, limit) WAJIB meng-select kolom "id" juga.
async function fetchAllRows(buildQuery, pageSize = 1000) {
  const rows = [];
  let afterId = 0;
  for (;;) {
    const { data, error } = await buildQuery(afterId, pageSize);
    if (error) { console.error("[DSE_ControlCenter] fetchAllRows error:", error.message); break; }
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
    afterId = data[data.length - 1].id;
  }
  return rows;
}
const START_YEAR = 2026;

function fmtID(n) {
  const v = Number(n) || 0;
  return v.toLocaleString("id-ID");
}
function daysInMonth(year, month1to12) {
  return new Date(year, month1to12, 0).getDate();
}
function pad2(n) { return String(n).padStart(2, "0"); }
// Label ringkas "17 Des" utk header kartu "MC Belum Mengisi Penjualan" pas
// scope-nya rentang custom (beda dari MONTH_NAMES yg nama bulan penuh).
const MONTH_NAMES_SHORT3 = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
function fmtDayMonthShort(dateStr) {
  if (!dateStr) return "-";
  const [y, m, dd] = dateStr.split("-").map(Number);
  if (!y || !m || !dd) return dateStr;
  return `${dd} ${MONTH_NAMES_SHORT3[m - 1]} ${y}`;
}

function getAvailableMonths() {
  const now = new Date();
  const out = [];
  for (let y = START_YEAR; y <= now.getFullYear() + 1; y++) {
    for (let m = 1; m <= 12; m++) {
      if (y === now.getFullYear() + 1 && m > now.getMonth() + 2) continue;
      if (y === START_YEAR && m < 1) continue;
      out.push({ year: y, month: m, key: `${y}-${pad2(m)}` });
    }
  }
  return out;
}

// BARU (permintaan user - "saya ingin bisa tracking juga siapa saja yang
// belum mengisi bulan oktober / november / sepanjang waktu"): daftar bulan
// utk selector kartu "Belum Mengisi Penjualan" - beda keperluan dari
// getAvailableMonths() di atas (itu utk grid harian, boleh "mepet" ke bulan
// depan; ini cuma relevan sampai BULAN INI saja, diurutkan terbaru dulu
// biar bulan yg paling sering dicek ada di atas dropdown).
function getNeverFilledMonthOptions() {
  const now = new Date();
  const curY = now.getFullYear(), curM = now.getMonth() + 1;
  const out = [];
  for (let y = curY; y >= START_YEAR; y--) {
    const mStart = y === curY ? curM : 12;
    const mEnd = y === START_YEAR ? 1 : 1;
    for (let m = mStart; m >= mEnd; m--) {
      out.push({ year: y, month: m, key: `${y}-${pad2(m)}`, label: `${MONTH_NAMES[m - 1]} ${y}` });
    }
  }
  return out;
}
// Rentang tanggal [awal, akhir] 1 bulan kalender - dipakai filter query
// mf_dse_prod_ar.tanggal, BUKAN dibatasi "sampai hari ini" sama sekali:
// hari2 yg belum kejadian otomatis ga punya baris apa pun, jadi aman
// disertakan di rentang tanpa bikin hasil salah.
function monthDateRange(year, month) {
  return { start: `${year}-${pad2(month)}-01`, end: `${year}-${pad2(month)}-${pad2(daysInMonth(year, month))}` };
}

function Select({ t, value, onChange, options, placeholder, icon: Icon }) {
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
      {Icon && <Icon size={13} color={t.mid} style={{ position: "absolute", left: 10, pointerEvents: "none" }} />}
      <select value={value} onChange={(e) => onChange(e.target.value)}
        style={{
          appearance: "none", WebkitAppearance: "none", MozAppearance: "none",
          background: value ? t.tealBg : t.card, border: `1px solid ${value ? t.tealBd : t.line}`, borderRadius: 9,
          color: value ? t.teal : t.hi, fontFamily: "inherit", fontSize: 12.5, fontWeight: value ? 700 : 500,
          padding: Icon ? "8px 26px 8px 30px" : "8px 26px 8px 11px", cursor: "pointer", minWidth: 150, maxWidth: 220,
          outline: "none",
        }}>
        <option value="">{placeholder}</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
      <ChevronDown size={12} color={t.mid} style={{ position: "absolute", right: 9, pointerEvents: "none" }} />
    </div>
  );
}

export default function DSE_ControlCenter({ theme, profile }) {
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
    shadowSm: d ? "0 1px 4px rgba(0,0,0,0.4)" : "0 1px 3px rgba(0,0,0,0.07)",
  };

  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const monthBtnRef = useRef(null);
  const monthMenuRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [roster, setRoster] = useState([]);
  const [prodRows, setProdRows] = useState([]);
  // BARU (permintaan user): konfirmasi eksplisit "hari itu memang tidak ada
  // penjualan" dari District - lihat tabel mf_dse_no_sales. HANYA dipakai
  // utk status pengisian, TIDAK PERNAH masuk hitungan nilai penjualan.
  const [noSalesRows, setNoSalesRows] = useState([]);
  const [infoRows, setInfoRows] = useState([]);
  const [search, setSearch] = useState("");
  const [hover, setHover] = useState(null);
  // UPDATE (permintaan user - "summary card yang bisa di-screenshot utk
  // pengisian SELAMA INI, mc mana yang BELUM SAMA SEKALI mengisi,
  // dikelompokkan per branch"): ini konsep "sepanjang waktu" (ALL-TIME),
  // terpisah dari grid utama yg scoped ke 1 bulan terpilih - jadi di-fetch
  // SEKALI saat mount (bukan ikut berubah2 ketika ganti bulan di atas).
  // Cuma ambil kolom `mc` (bukan semua kolom) biar ringan meski row-nya
  // banyak - MC dianggap "pernah mengisi" kalau MUNCUL SATU KALI SAJA di
  // mf_dse_prod_ar, kapanpun tanggalnya.
  const [everFilledMc, setEverFilledMc] = useState(null); // null = belum selesai load, Set kalau sudah
  // FIX (bugreport user - "MC MEDAN PETISAH/MEDAN BARU sudah isi Oktober
  // tapi masih ditandai belum mengisi"): root cause-nya BUKAN logic
  // query-nya (data di DB sudah benar & query-nya sudah benar ketika
  // di-cek manual via SQL) - tapi cache di state React (everFilledMc utk
  // "Sepanjang Waktu" & monthFilledCache utk bulan spesifik) TIDAK PERNAH
  // di-invalidate. Kasus nyata: user buka Control Center & pilih
  // "Oktober 2026" SEBELUM entri penjualan DSE utk kedua MC itu
  // di-input (datanya baru masuk beberapa menit kemudian di hari yg
  // sama) - begitu data baru masuk di tabel, cache di browser yg sudah
  // kepalang ke-fetch TIDAK tahu & tetap nampilin hasil lama sampai
  // halaman di-reload penuh. Makanya ditambah refreshTick + tombol
  // Refresh manual di bawah biar user bisa minta data terbaru tanpa
  // reload halaman.
  const [refreshTick, setRefreshTick] = useState(0);
  const [everFilledLoading, setEverFilledLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setEverFilledLoading(true);
      // FIX (error "canceling statement due to statement timeout"): dulu
      // fetchAllRows scan SELURUH mf_dse_prod_ar (28rb+ baris, puluhan
      // request paginated) cuma utk ambil `mc` unik - DIBARENGI 3 query
      // berat lain yg jalan bersamaan (lihat effect roster/prodRows/
      // infoRows di bawah) bikin DB overload & timeout. Diganti 1 RPC
      // DISTINCT server-side (mf_dse_prod_ar_distinct_mc, lihat migration
      // add_distinct_mc_rpc_for_control_center) - 1 round-trip saja.
      const { data, error } = await supabase.rpc("mf_dse_prod_ar_distinct_mc");
      if (cancelled) return;
      if (error) { console.error("[DSE_ControlCenter] everFilledMc rpc error:", error.message); setEverFilledLoading(false); return; }
      setEverFilledMc(new Set((data || []).map((r) => (r.mc || "").toLowerCase()).filter(Boolean)));
      setEverFilledLoading(false);
    })();
    return () => { cancelled = true; };
  }, [refreshTick]);

  // BARU (permintaan user - selector Oktober/November/Sepanjang Waktu utk
  // kartu "Belum Mengisi Penjualan"): "" = Sepanjang Waktu (pakai
  // everFilledMc di atas, TIDAK diubah sama sekali - tetap all-time persis
  // spt semula). Kalau user pilih 1 bulan spesifik, fetch BARU yg di-scope
  // tanggal bulan itu SAJA (pola fetchAllRows sama persis spt everFilledMc -
  // WAJIB paginated, krn 1 bulan transaksi DSE bisa >1000 baris & gampang
  // kepotong diam2 kalau query tanpa .range()/.gt("id",...) - lihat catatan
  // bugfix fetchAllRows di atas). Hasil per-bulan di-cache di ref (key
  // "YYYY-MM") supaya gonta-ganti antar bulan yg sudah pernah dibuka ga
  // nge-query ulang ke server.
  const [neverFilledScope, setNeverFilledScope] = useState(""); // "" | "YYYY-MM"
  // BARU (permintaan user via WA - "bisa ubah rentang juga semisal saya mau
  // lihat mc mana yang belum isi dari tanggal sekian sampai tanggal
  // sekian"): opsi ke-3 di selector Periode di samping "Sepanjang Waktu" &
  // bulan kalender penuh - "custom" biarkan user pilih RENTANG TANGGAL
  // BEBAS (tidak harus 1 bulan kalender utuh, bisa tanggal 5-20 misalnya).
  // Default rentang: 1 s.d. hari ini di bulan berjalan - titik awal yg
  // masuk akal, user tinggal ganti.
  const [customFrom, setCustomFrom] = useState(`${now.getFullYear()}-${pad2(now.getMonth() + 1)}-01`);
  const [customTo, setCustomTo] = useState(`${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`);
  // FIX (lint react-hooks/refs - "Cannot access refs during render"): cache
  // hasil per-bulan DULU disimpan di useRef lalu dibaca langsung di dalam
  // useMemo (render path) - itu dilarang krn ref.current bisa berubah tanpa
  // React tahu perlu re-render. Sekarang cache-nya state biasa (plain
  // object, bukan Map, biar gampang di-spread immutable) - setiap fetch
  // bulan baru selesai, di-merge ke state ini via setState normal.
  const [monthFilledCache, setMonthFilledCache] = useState({}); // { "YYYY-MM": Set<mc lowercase> }
  const monthFilledInFlightRef = useRef(new Set()); // dedupe fetch concurrent - CUMA dibaca/ditulis di dalam effect, bukan di render
  const [monthFilledLoadingKey, setMonthFilledLoadingKey] = useState(null);
  // Kunci cache & rentang tanggal AKTUAL (beda jalur: bulan kalender penuh
  // via "YYYY-MM", vs rentang bebas via "custom" + customFrom/customTo) -
  // dipusatkan di 1 fungsi biar efek fetch & neverFilledScopeSet/
  // handleRefreshNeverFilled di bawah SELALU konsisten baca kunci yg sama.
  const activeNeverFilledRange = useMemo(() => {
    if (!neverFilledScope) return null; // Sepanjang Waktu
    if (neverFilledScope === "custom") {
      if (!customFrom || !customTo || customFrom > customTo) return null; // rentang belum lengkap/tidak valid
      return { key: `custom:${customFrom}_${customTo}`, start: customFrom, end: customTo };
    }
    const [yStr, mStr] = neverFilledScope.split("-");
    const { start, end } = monthDateRange(Number(yStr), Number(mStr));
    return { key: neverFilledScope, start, end };
  }, [neverFilledScope, customFrom, customTo]);
  useEffect(() => {
    if (!activeNeverFilledRange) return; // Sepanjang Waktu, atau rentang custom belum valid
    const { key, start, end } = activeNeverFilledRange;
    if (key in monthFilledCache) return; // sudah di-cache
    if (monthFilledInFlightRef.current.has(key)) return; // sudah lagi di-fetch (mis. efek ini re-run krn dependency lain)
    monthFilledInFlightRef.current.add(key);
    let cancelled = false;
    setMonthFilledLoadingKey(key);
    (async () => {
      // FIX sama spt everFilledMc di atas - RPC DISTINCT di-scope tanggal
      // (p_start/p_end) drpd fetchAllRows paginated penuh per bulan.
      const { data, error } = await supabase.rpc("mf_dse_prod_ar_distinct_mc", { p_start: start, p_end: end });
      monthFilledInFlightRef.current.delete(key);
      if (cancelled) return;
      if (error) { console.error("[DSE_ControlCenter] monthFilled rpc error:", error.message); setMonthFilledLoadingKey(null); return; }
      const set = new Set((data || []).map((r) => (r.mc || "").toLowerCase()).filter(Boolean));
      setMonthFilledCache((prev) => ({ ...prev, [key]: set }));
      setMonthFilledLoadingKey(null);
    })();
    return () => { cancelled = true; };
  }, [activeNeverFilledRange, monthFilledCache]);
  // Set yg BENAR2 dipakai utk perbandingan "sudah pernah isi" - null kalau
  // scope bulan tsb MASIH loading (bukan Set kosong!), supaya kartu ga
  // sempat salah nampilin "SEMUA MC belum isi" selagi data belum datang.
  const neverFilledScopeSet = useMemo(() => {
    if (!neverFilledScope) return everFilledLoading ? null : everFilledMc;
    if (!activeNeverFilledRange) return null; // rentang custom belum lengkap/valid
    if (monthFilledLoadingKey === activeNeverFilledRange.key) return null;
    return monthFilledCache[activeNeverFilledRange.key] || null;
  }, [neverFilledScope, activeNeverFilledRange, everFilledMc, everFilledLoading, monthFilledLoadingKey, monthFilledCache]);
  // Tombol Refresh manual: buang cache bulan yg lagi dipilih (biar effect
  // di atas fetch ulang krn "neverFilledScope in monthFilledCache" jadi
  // false lagi) + trigger ulang fetch "Sepanjang Waktu" via refreshTick.
  const handleRefreshNeverFilled = () => {
    setRefreshTick((x) => x + 1);
    if (activeNeverFilledRange) {
      const key = activeNeverFilledRange.key;
      setMonthFilledCache((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };
  const neverFilledMonthOptions = useMemo(() => getNeverFilledMonthOptions(), []);

  // UPDATE (permintaan user - "seharusnya bisa pilih region / di filter
  // per partner juga"): filter cascading Partner -> Region -> Branch.
  // Istilah "Partner"/"Agency" dipakai di UI, BUKAN "MDI" (field DB `mdi`
  // tetap dipakai internal, cuma labelnya diganti sesuai preferensi user).
  const [partnerFilter, setPartnerFilter] = useState("");
  const [regionFilter, setRegionFilter] = useState("");
  const [branchFilter, setBranchFilter] = useState("");
  const [collapsedRegions, setCollapsedRegions] = useState(() => new Set());
  const [allCollapsed, setAllCollapsed] = useState(true);
  // UPDATE (permintaan user - "gampang jika kita ingin mengelompokkan mc
  // ini per partner, region, branch"): grouping sekarang BISA DIPILIH
  // (dulu hardcoded per Region saja) - toggle Partner/Region/Branch/Semua.
  const [groupBy, setGroupBy] = useState("region"); // "partner" | "region" | "branch" | "none"

  const periodKey = `${year}-${pad2(month)}`;
  const monthLabel = `${MONTH_NAMES[month - 1]} ${year}`;
  const totalDays = daysInMonth(year, month);
  const monthStart = `${periodKey}-01`;
  const monthEnd = `${periodKey}-${pad2(totalDays)}`;
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth() + 1;
  const daysElapsed = isCurrentMonth ? now.getDate() : (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) ? totalDays : 0;

  // BARU (permintaan user - "tandai hari minggunya, namun mereka tetap bisa
  // melakukan pengisian di hari minggu jika memang ada penjualan hari
  // tersebut, namun ini tidak wajib sehingga pada control center pengisian
  // progress tidak include hari minggu"): hari Minggu TETAP bisa diisi &
  // tetap ditampilkan isinya kalau memang ada penjualan - cuma TIDAK
  // dihitung sbg kewajiban. Jadi status "lengkap" dinilai dari hari kerja
  // (Senin-Sabtu) saja, baik pembilang maupun penyebutnya.
  const sundaySet = useMemo(() => {
    const set = new Set();
    for (let d = 1; d <= totalDays; d++) if (new Date(year, month - 1, d).getDay() === 0) set.add(d);
    return set;
  }, [year, month, totalDays]);
  // Jumlah hari kerja (non-Minggu) yang sudah lewat di bulan ini.
  const workDaysElapsed = useMemo(() => {
    let n = 0;
    for (let d = 1; d <= daysElapsed; d++) if (!sundaySet.has(d)) n++;
    return n;
  }, [daysElapsed, sundaySet]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const [rosterRows, prodRowsAll, infoRowsAll, noSalesAll] = await Promise.all([
        fetchAllRows((afterId, limit) => supabase.from("mf_dse_database").select("id, dse_code, mc, branch, region, mdi, dse_status").or("is_revoked.is.null,is_revoked.eq.false").gt("id", afterId).order("id", { ascending: true }).limit(limit)),
        fetchAllRows((afterId, limit) => supabase.from("mf_dse_prod_ar").select("id, mc, tanggal, nilai_sp, nilai_fwa, nilai_voucher, nilai_saldo, qty_sp, qty_voucher, qty_saldo").gte("tanggal", monthStart).lte("tanggal", monthEnd).gt("id", afterId).order("id", { ascending: true }).limit(limit)),
        fetchAllRows((afterId, limit) => supabase.from("mf_dse_info_periods").select("id, dse_code, mc").eq("period", periodKey).gt("id", afterId).order("id", { ascending: true }).limit(limit)),
        fetchAllRows((afterId, limit) => supabase.from("mf_dse_no_sales").select("id, mc, tanggal").gte("tanggal", monthStart).lte("tanggal", monthEnd).gt("id", afterId).order("id", { ascending: true }).limit(limit)),
      ]);
      if (cancelled) return;
      setRoster(rosterRows);
      setProdRows(prodRowsAll);
      setInfoRows(infoRowsAll);
      setNoSalesRows(noSalesAll);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [periodKey, monthStart, monthEnd]);

  // mc -> Set(tanggal) yang sudah dikonfirmasi "tidak ada penjualan".
  const noSalesByMc = useMemo(() => {
    const map = new Map();
    for (const r of noSalesRows) {
      if (!r.mc) continue;
      if (!map.has(r.mc)) map.set(r.mc, new Set());
      map.get(r.mc).add(Number(String(r.tanggal).slice(8, 10)));
    }
    return map;
  }, [noSalesRows]);

  const mcRows = useMemo(() => {
    const map = new Map();
    for (const r of roster) {
      if (!r.mc) continue;
      if (!map.has(r.mc)) map.set(r.mc, { mc: r.mc, branch: r.branch || "", region: r.region || "", partner: r.mdi || "", dseCodes: [], activeCount: 0, vacantCount: 0 });
      const row = map.get(r.mc);
      row.dseCodes.push(r.dse_code);
      if (String(r.dse_status || "").toLowerCase() === "vacant") row.vacantCount += 1;
      else row.activeCount += 1;
    }
    const prodByMc = new Map();
    for (const p of prodRows) {
      if (!p.mc) continue;
      if (!prodByMc.has(p.mc)) prodByMc.set(p.mc, new Map());
      const dayMap = prodByMc.get(p.mc);
      const day = Number(String(p.tanggal).slice(8, 10));
      if (!dayMap.has(day)) dayMap.set(day, { count: 0, sp: 0, fwa: 0, voucher: 0, saldo: 0 });
      const agg = dayMap.get(day);
      agg.count += 1;
      agg.sp += Number(p.nilai_sp) || 0;
      agg.fwa += Number(p.nilai_fwa) || 0;
      agg.voucher += Number(p.nilai_voucher) || 0;
      agg.saldo += Number(p.nilai_saldo) || 0;
    }
    const infoByMc = new Map();
    for (const i of infoRows) {
      if (!i.mc) continue;
      if (!infoByMc.has(i.mc)) infoByMc.set(i.mc, new Set());
      infoByMc.get(i.mc).add(i.dse_code);
    }

    const out = [];
    for (const row of map.values()) {
      const dayMap = prodByMc.get(row.mc) || new Map();
      // Hari yg dikonfirmasi "tidak ada penjualan" - dianggap SUDAH mengisi
      // utk keperluan STATUS saja. Kalau hari itu ternyata ada data
      // penjualan betulan, data penjualan yg menang (dayMap) & tanda ini
      // otomatis terabaikan - sesuai permintaan user.
      const noSalesDays = noSalesByMc.get(row.mc) || new Set();
      const reportedDays = new Set([...dayMap.keys(), ...noSalesDays]);
      const filledDays = reportedDays.size;
      // Hari kerja yg sudah dilaporkan (Minggu tidak ikut dihitung).
      const filledWorkDays = [...reportedDays].filter((d) => !sundaySet.has(d)).length;
      const infoSet = infoByMc.get(row.mc) || new Set();
      const totalDse = row.dseCodes.length;
      const infoFilled = row.dseCodes.filter((c) => infoSet.has(c)).length;
      let infoStatus = "empty";
      if (totalDse > 0 && infoFilled >= totalDse) infoStatus = "full";
      else if (infoFilled > 0) infoStatus = "partial";
      let salesStatus = "empty";
      if (filledWorkDays >= workDaysElapsed && workDaysElapsed > 0) salesStatus = "full";
      else if (filledDays > 0) salesStatus = "partial";
      const totalPenjualan = [...dayMap.values()].reduce((s, a) => s + a.sp + a.fwa + a.voucher + a.saldo, 0);
      out.push({ ...row, dayMap, noSalesDays, filledDays, filledWorkDays, infoFilled, totalDse, infoStatus, salesStatus, totalPenjualan });
    }
    out.sort((a, b) => a.mc.localeCompare(b.mc));
    return out;
  }, [roster, prodRows, infoRows, noSalesByMc, daysElapsed, workDaysElapsed, sundaySet]);

  // UPDATE (permintaan user - "mc mana yang belum sama sekali mengisi,
  // dikelompokkan per branch"): daftar MC yg BELUM PERNAH SAMA SEKALI ada
  // baris Penjualan di mf_dse_prod_ar (ALL-TIME, dari everFilledMc di
  // atas - BUKAN dari bulan yg lagi dipilih di toolbar), dikelompokkan per
  // Branch lalu per Partner di dalamnya biar gampang ditindaklanjuti.
  // UPDATE (permintaan user - "tambahkan yang dibagi per partner"): kartu
  // ini sekarang bisa toggle pengelompokan Branch <-> Partner (dulu
  // hardcoded per Branch saja) - helper generik `groupNeverFilled` dipakai
  // utk kedua mode biar logicnya satu sumber, ga duplikat.
  // FIX (scope-aware): dulu SELALU pakai everFilledMc (all-time) - sekarang
  // pakai neverFilledScopeSet, yg otomatis = everFilledMc kalau scope
  // "Sepanjang Waktu", atau Set hasil fetch bulan terpilih. Kalau scope set
  // masih null (lagi loading / belum sempat ke-fetch) -> list kosong DULU
  // (bukan "semua MC dianggap belum isi") supaya kartu ga sempat nampilin
  // angka yg salah sebelum data bulan itu selesai di-fetch.
  const neverFilledMcs = useMemo(() => {
    if (!neverFilledScopeSet) return [];
    return mcRows.filter((r) => !neverFilledScopeSet.has(r.mc.toLowerCase()));
  }, [mcRows, neverFilledScopeSet]);
  const groupNeverFilled = (field, fallbackLabel) => {
    const map = new Map();
    for (const r of neverFilledMcs) {
      const key = r[field] || fallbackLabel;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(r);
    }
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length).map(([label, items]) => ({ label, items: items.sort((a, b) => a.mc.localeCompare(b.mc)) }));
  };
  const [neverGroupMode, setNeverGroupMode] = useState("branch"); // "branch" | "partner"
  const neverFilledGrouped = useMemo(() => groupNeverFilled(neverGroupMode === "branch" ? "branch" : "partner", neverGroupMode === "branch" ? "(Tanpa Branch)" : "(Tanpa Partner)"), [neverFilledMcs, neverGroupMode]);
  const neverFilledTotal = neverFilledMcs.length;
  const [neverCardCollapsed, setNeverCardCollapsed] = useState(false);

  // Opsi filter - cascading: Region cuma nampilin yg cocok dgn Partner
  // terpilih, Branch cuma yg cocok dgn Partner+Region terpilih.
  const partnerOptions = useMemo(() => [...new Set(mcRows.map((r) => r.partner).filter(Boolean))].sort(), [mcRows]);
  const regionOptions = useMemo(() => {
    const base = partnerFilter ? mcRows.filter((r) => r.partner === partnerFilter) : mcRows;
    return [...new Set(base.map((r) => r.region).filter(Boolean))].sort();
  }, [mcRows, partnerFilter]);
  const branchOptions = useMemo(() => {
    let base = mcRows;
    if (partnerFilter) base = base.filter((r) => r.partner === partnerFilter);
    if (regionFilter) base = base.filter((r) => r.region === regionFilter);
    return [...new Set(base.map((r) => r.branch).filter(Boolean))].sort();
  }, [mcRows, partnerFilter, regionFilter]);

  // Reset filter turunan kalau filter induknya berubah & opsi lama jadi
  // tidak valid lagi (mis. ganti Partner, Region yg kepilih sebelumnya
  // bukan bagian dari Partner baru).
  useEffect(() => { if (regionFilter && !regionOptions.includes(regionFilter)) setRegionFilter(""); }, [regionOptions]); // eslint-disable-line
  useEffect(() => { if (branchFilter && !branchOptions.includes(branchFilter)) setBranchFilter(""); }, [branchOptions]); // eslint-disable-line

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mcRows.filter((r) => {
      if (partnerFilter && r.partner !== partnerFilter) return false;
      if (regionFilter && r.region !== regionFilter) return false;
      if (branchFilter && r.branch !== branchFilter) return false;
      if (q && !(r.mc.toLowerCase().includes(q) || r.branch.toLowerCase().includes(q) || r.region.toLowerCase().includes(q) || r.partner.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [mcRows, search, partnerFilter, regionFilter, branchFilter]);

  const totals = useMemo(() => {
    const totalMc = filteredRows.length;
    const salesFull = filteredRows.filter((r) => r.salesStatus === "full").length;
    const salesPartial = filteredRows.filter((r) => r.salesStatus === "partial").length;
    const infoFull = filteredRows.filter((r) => r.infoStatus === "full").length;
    const infoPartial = filteredRows.filter((r) => r.infoStatus === "partial").length;
    return { totalMc, salesFull, salesPartial, infoFull, infoPartial };
  }, [filteredRows]);

  // Kelompokkan hasil filter sesuai `groupBy` terpilih (Partner/Region/
  // Branch/Tanpa pengelompokan), biar ga nampilin ratusan baris District
  // sekaligus - tiap grup bisa expand/collapse. UPDATE (permintaan user -
  // "gampang jika kita ingin mengelompokkan mc ini per partner, region,
  // branch"): dulu hardcoded per Region, sekarang dipilih via groupBy.
  const GROUP_FIELD = { partner: "partner", region: "region", branch: "branch" };
  const GROUP_LABEL = { partner: "Partner", region: "Region", branch: "Branch" };
  // UPDATE (permintaan user - "urutkan dari pengisian terlengkap"): baris
  // District DALAM tiap grup sekarang diurutkan dari pengisian TERLENGKAP
  // dulu (Penjualan full > partial > kosong, lalu jumlah hari terisi,
  // lalu status Informasi DSE) - BUKAN lagi alfabetis. Nama grup (Partner/
  // Region/Branch) sendiri tetap alfabetis biar gampang dicari.
  const STATUS_RANK = { full: 2, partial: 1, empty: 0 };
  const sortByCompletion = (rows) => [...rows].sort((a, b) =>
    (STATUS_RANK[b.salesStatus] - STATUS_RANK[a.salesStatus]) ||
    (b.filledWorkDays - a.filledWorkDays) ||
    (STATUS_RANK[b.infoStatus] - STATUS_RANK[a.infoStatus]) ||
    (b.infoFilled - a.infoFilled) ||
    a.mc.localeCompare(b.mc)
  );
  const regionGroups = useMemo(() => {
    if (groupBy === "none") return [["__ALL__", sortByCompletion(filteredRows)]];
    const field = GROUP_FIELD[groupBy] || "region";
    const map = new Map();
    for (const r of filteredRows) {
      const key = r[field] || `(Tanpa ${GROUP_LABEL[groupBy]})`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(r);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([key, rows]) => [key, sortByCompletion(rows)]);
  }, [filteredRows, groupBy]);

  const activeFilterCount = [partnerFilter, regionFilter, branchFilter].filter(Boolean).length;

  const toggleRegion = (key) => {
    setCollapsedRegions((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };
  const expandAll = () => { setCollapsedRegions(new Set()); setAllCollapsed(false); };
  const collapseAll = () => { setCollapsedRegions(new Set(regionGroups.map(([key]) => key))); setAllCollapsed(true); };

  // Default: semua region collapsed dulu (daftar region jadi ringkas),
  // kecuali hasil filter sudah menyempit ke <= 2 region (langsung dibuka
  // semua biar ga perlu klik lagi).
  useEffect(() => {
    if (regionGroups.length <= 2) {
      setCollapsedRegions(new Set());
    } else if (allCollapsed) {
      setCollapsedRegions(new Set(regionGroups.map(([key]) => key)));
    }
  }, [regionGroups.length === 0 ? "" : regionGroups.map(([k]) => k).join("|")]); // eslint-disable-line

  const months = useMemo(() => getAvailableMonths(), []);
  const monthsByYear = useMemo(() => {
    const map = new Map();
    for (const m of months) {
      if (!map.has(m.year)) map.set(m.year, []);
      map.get(m.year).push(m);
    }
    return map;
  }, [months]);

  useEffect(() => {
    if (!monthPickerOpen) return;
    const onClick = (ev) => {
      if (monthBtnRef.current?.contains(ev.target)) return;
      if (monthMenuRef.current?.contains(ev.target)) return;
      setMonthPickerOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [monthPickerOpen]);

  // UPDATE (permintaan user - "contoh persis PNL Control Center yang
  // sudah rapi"): badge harian DIGANTI TOTAL dari kotak datar polos jadi
  // pola StatusCell PNL PERSIS - lingkaran kecil dgn ICON di dalamnya
  // (check utk lengkap, badge angka utk sebagian, outline kosong utk
  // kosong), SATU bentuk konsisten dipakai di semua baris/kolom (dulu
  // kotak mentah tanpa icon, ukurannya juga kurang presisi antar baris).
  // Status harian SEKARANG 3 tingkat (dulu cuma terisi/kosong biner):
  // "full" = SEMUA DSE aktif di MC itu sudah input hari itu, "partial" =
  // SEBAGIAN (badge angka = jumlah DSE yg sudah input), "empty" = belum
  // ada sama sekali - PERSIS pola Finalized(✓)/Draft(angka)/Kosong(○) PNL.
  const DayStatusBadge = ({ agg, totalDse, future, sunday, noSales }) => {
    const count = agg?.count || 0;
    const status = count === 0 ? "empty" : (totalDse > 0 && count >= totalDse) ? "full" : "partial";
    // Dikonfirmasi "tidak ada penjualan" & memang belum ada data penjualan:
    // dihitung SUDAH melapor (bukan bolong), tapi dibedakan visualnya dari
    // hari yg ada transaksinya - strip di dalam kotak biru.
    if (count === 0 && noSales) return (
      <div title="Dikonfirmasi: tidak ada penjualan" style={{ width: 24, height: 24, borderRadius: 7, border: `1.5px solid ${d ? "rgba(96,165,250,0.35)" : "rgba(37,99,235,0.28)"}`, background: t.blueBg, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ width: 10, height: 2.5, borderRadius: 2, background: t.blue }} />
      </div>
    );
    // Minggu TANPA entri: bukan "belum mengisi" (memang tidak wajib), jadi
    // ditampilkan sbg strip redup - beda jelas dari lingkaran kosong yg
    // artinya "hari kerja tapi belum diisi".
    if (status === "empty" && sunday) return (
      <div style={{ width: 24, height: 24, borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ width: 9, height: 2, borderRadius: 2, background: t.line }} />
      </div>
    );
    if (status === "empty") return (
      <div style={{ width: 24, height: 24, borderRadius: 7, border: `1.5px solid ${t.line}`, background: "transparent", display: "flex", alignItems: "center", justifyContent: "center", opacity: future ? 0.4 : 0.7 }}>
        <Circle size={11} color={t.lo} strokeWidth={2} style={{ opacity: 0.5 }} />
      </div>
    );
    if (status === "full") return (
      <div style={{ width: 24, height: 24, borderRadius: 7, border: `1.5px solid ${t.tealBd}`, background: t.tealBg, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <CheckCircle2 size={14} color={t.teal} strokeWidth={2.4} />
      </div>
    );
    return (
      <div style={{ width: 24, height: 24, borderRadius: 7, border: `1.5px solid rgba(251,191,36,0.35)`, background: t.amberBg, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span style={{ fontSize: 10.5, fontWeight: 800, color: t.amber, lineHeight: 1 }}>{count}</span>
      </div>
    );
  };

  const StatusBadge = ({ status }) => {
    const cfg = status === "full"
      ? { color: t.teal, bg: t.tealBg, bd: t.tealBd, icon: CheckCircle2 }
      : status === "partial"
      ? { color: t.amber, bg: t.amberBg, bd: "rgba(251,191,36,0.3)", icon: AlertTriangle }
      : { color: t.lo, bg: t.sub, bd: t.line, icon: Circle };
    const Icon = cfg.icon;
    return (
      <div style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 28, height: 28, borderRadius: 999, background: cfg.bg, border: `1px solid ${cfg.bd}` }}>
        <Icon size={14} color={cfg.color} strokeWidth={2.4} />
      </div>
    );
  };

  // BARU (permintaan user - "saya ingin bisa export data ini dan di akhir
  // ada summarynya dan diurutkan dari yang terlengkap, maksudnya itu hari
  // hari yang bolong sama sekali tidak melakukan penjualan dan minggu juga
  // tidak dihitung dan hasilnya sangat rapi saya akan kirimkan per region
  // datanya, dan ranking juga per region"): export grid pengisian
  // penjualan DSE (SEMUA District, bukan cuma yg lolos filter UI saat ini
  // - biar hasil export selalu lengkap apa pun filter yg lagi aktif di
  // layar) ke Excel: 1 sheet Ringkasan (ranking per region + ranking
  // keseluruhan), + 1 sheet per Region (grid harian, diurutkan dari yang
  // paling lengkap). "Kelengkapan" dihitung HANYA dari hari kerja efektif:
  // hari Minggu DAN hari yang sama sekali tidak ada penjualan dari
  // District manapun (brarti bukan hari kerja / belum ada aktivitas sama
  // sekali) TIDAK ikut dihitung sbg penyebut.
  const [exporting, setExporting] = useState(false);
  // Export PNG: 1 gambar siap kirim berisi ranking pengisian per Region
  // (lihat drawProgressPng di bawah - digambar langsung ke <canvas>).
  const [pngBusy, setPngBusy] = useState(false);
  // Pilihan pengelompokan khusus export PNG (permintaan user): per Region
  // (3 kartu berdampingan) atau per Partner (16 partner - kartunya disusun
  // jadi grid kolom otomatis, lihat drawProgressPng).
  const [pngGroupBy, setPngGroupBy] = useState("region");

  const buildGridSheet = (title, legend, head, body, numericCols) => {
    const aoa = [[title], [legend], [], head, ...body];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const headerRowIdx = 3; // baris ke-4 (0-based idx 3) = header tabel
    ws["!freeze"] = { xSplit: 1, ySplit: headerRowIdx + 1 };
    ws["!merges"] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: Math.max(head.length - 1, 1) } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: Math.max(head.length - 1, 1) } },
    ];
    ws["!cols"] = head.map((h, c) => {
      let maxLen = String(h ?? "").length;
      body.forEach((row) => { const v = row[c]; const len = v == null ? 0 : String(v).length; if (len > maxLen) maxLen = len; });
      return { wch: Math.max(c === 0 ? 24 : c <= 3 ? 14 : 6, Math.min(maxLen + 2, 30)) };
    });
    const numSet = new Set(numericCols);
    body.forEach((row, r) => {
      numSet.forEach((c) => {
        const addr = XLSX.utils.encode_cell({ r: headerRowIdx + 1 + r, c });
        if (ws[addr] && typeof ws[addr].v === "number") ws[addr].z = "#,##0";
      });
    });
    return ws;
  };

  // Logika skor pengisian - DIPAKAI BERSAMA oleh export Excel & export PNG
  // (jadi angkanya selalu identik di kedua jenis export): "hari valid" =
  // hari yang BUKAN hari Minggu DAN bukan hari yang sama sekali tidak ada
  // penjualan dari District manapun.
  const sortDesc = (a, b) => (b.pct - a.pct) || (b.filledValid - a.filledValid) || a.mc.localeCompare(b.mc);
  const computeScoreData = (groupField = "region") => {
    const dayNums = Array.from({ length: totalDays }, (_, i) => i + 1);
    const lastDay = isCurrentMonth ? daysElapsed : totalDays;
    const isSunday = (dd) => new Date(year, month - 1, dd).getDay() === 0;

    // Total gabungan SEMUA District per tanggal - dipakai utk deteksi
    // "hari yang bolong sama sekali tidak ada penjualan" (bukan Minggu
    // tapi global-nya 0, mis. tanggal yg belum lewat / anomali lain).
    const globalByDay = new Map();
    dayNums.forEach((dd) => {
      let sum = 0;
      mcRows.forEach((r) => {
        sum += r.dayMap.get(dd)?.count || 0;
        // Konfirmasi "tidak ada penjualan" juga dihitung sbg laporan masuk,
        // supaya hari itu tidak dianggap "bolong total" lalu dibuang dari
        // penyebut kelengkapan - orangnya sudah melapor, cuma nihil nilai.
        if (r.noSalesDays?.has(dd)) sum += 1;
      });
      globalByDay.set(dd, sum);
    });

    const validDays = dayNums.filter((dd) => dd <= lastDay && !isSunday(dd) && (globalByDay.get(dd) || 0) > 0);
    const validDaySet = new Set(validDays);

    const withScore = mcRows.map((r) => {
      const filledValid = validDays.filter((dd) => (r.dayMap.get(dd)?.count || 0) > 0 || r.noSalesDays?.has(dd)).length;
      const pct = validDays.length ? (filledValid / validDays.length) * 100 : 0;
      return { ...r, filledValid, validTotal: validDays.length, pct };
    });

    // Pengelompokan bisa per Region (default, dipakai export Excel) atau
    // per Partner (opsi baru di export PNG - permintaan user "buat agar
    // pengelompokkan ada pilihan per partner").
    const byRegion = new Map();
    withScore.forEach((r) => {
      const key = (groupField === "partner" ? r.partner : r.region) || (groupField === "partner" ? "(Tanpa Partner)" : "(Tanpa Region)");
      if (!byRegion.has(key)) byRegion.set(key, []);
      byRegion.get(key).push(r);
    });
    const regionRanking = [...byRegion.entries()].map(([region, rows]) => {
      const avgPct = rows.reduce((s, r) => s + r.pct, 0) / rows.length;
      const fullCount = rows.filter((r) => r.pct >= 99.999).length;
      return { region, totalMc: rows.length, avgPct, fullCount };
    }).sort((a, b) => b.avgPct - a.avgPct);

    const overallSorted = [...withScore].sort(sortDesc);
    const asOfDay = Math.max(lastDay, 1);
    const asOfDate = new Date(year, month - 1, asOfDay);

    return { dayNums, lastDay, isSunday, validDays, validDaySet, withScore, byRegion, regionRanking, overallSorted, asOfDate };
  };

  const handleExportGrid = () => {
    if (exporting) return;
    setExporting(true);
    try {
      const { dayNums, isSunday, validDays, validDaySet, byRegion, regionRanking, overallSorted } = computeScoreData();
      const wb = XLSX.utils.book_new();
      const overallHead = ["Rank", "Region", "Partner", "Branch", "District (MC)", "Hari Terisi (Valid)", "Total Hari Valid", "Kelengkapan (%)"];
      const overallBody = overallSorted.map((r, i) => [i + 1, r.region, r.partner, r.branch, r.mc, r.filledValid, r.validTotal, Number(r.pct.toFixed(1))]);

      const summaryAoa = [
        [`Ringkasan Pengisian Penjualan DSE — ${monthLabel}`],
        [`Dihasilkan ${new Date().toLocaleString("id-ID")} — Total hari kerja efektif bulan ini: ${validDays.length} hari (hari Minggu & hari tanpa penjualan sama sekali dari District manapun tidak dihitung)`],
        [],
        ["RANKING PER REGION"],
        ["Rank", "Region", "Jumlah District", "District Full (100%)", "Rata-rata Kelengkapan (%)"],
        ...regionRanking.map((r, i) => [i + 1, r.region, r.totalMc, r.fullCount, Number(r.avgPct.toFixed(1))]),
        [],
        ["RANKING KESELURUHAN (SEMUA DISTRICT)"],
        overallHead,
        ...overallBody,
      ];
      const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa);
      wsSummary["!cols"] = [{ wch: 8 }, { wch: 22 }, { wch: 22 }, { wch: 20 }, { wch: 26 }, { wch: 18 }, { wch: 15 }, { wch: 16 }];
      wsSummary["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 7 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: 7 } }];
      XLSX.utils.book_append_sheet(wb, wsSummary, "Ringkasan & Ranking");

      // ---- 1 sheet per Region: grid harian, diurutkan dari paling lengkap ----
      const regionKeys = [...byRegion.keys()].sort((a, b) => a.localeCompare(b));
      regionKeys.forEach((region) => {
        const rows = [...byRegion.get(region)].sort(sortDesc);
        const dayHeaders = dayNums.map((dd) => `${dd}${isSunday(dd) ? "*" : !validDaySet.has(dd) ? "**" : ""}`);
        const head = ["Rank", "District (MC)", "Branch", "Partner", ...dayHeaders, "Hari Terisi (Valid)", "Total Hari Valid", "Kelengkapan (%)"];
        const body = rows.map((r, i) => {
          const dayVals = dayNums.map((dd) => r.dayMap.get(dd)?.count || 0);
          return [i + 1, r.mc, r.branch, r.partner, ...dayVals, r.filledValid, r.validTotal, Number(r.pct.toFixed(1))];
        });
        const dayColStart = 4;
        const numericCols = [
          ...dayNums.map((_, i) => dayColStart + i),
          dayColStart + dayNums.length,
          dayColStart + dayNums.length + 1,
          dayColStart + dayNums.length + 2,
        ];
        const title = `${region} — Pengisian Penjualan DSE Harian (${monthLabel})`;
        const legend = "* = hari Minggu (tidak dihitung)   ** = hari tanpa penjualan sama sekali dari District manapun (tidak dihitung)   — diurutkan dari paling lengkap";
        const ws = buildGridSheet(title, legend, head, body, numericCols);
        const safeName = region.replace(/[\\/?*\[\]:]/g, " ").slice(0, 31) || "Region";
        XLSX.utils.book_append_sheet(wb, ws, safeName);
      });

      const fname = `Rekap_Pengisian_DSE_${MONTH_NAMES[month - 1]}_${year}.xlsx`;
      XLSX.writeFile(wb, fname);
    } catch (err) {
      console.error("[DSE_ControlCenter] export error:", err);
      alert("Gagal export: " + (err?.message || "unknown error"));
    } finally {
      setExporting(false);
    }
  };

  const handleExportPng = async () => {
    if (pngBusy) return;
    setPngBusy(true);
    try {
      // Pastikan font kustom (DM Sans) benar2 siap sebelum menggambar -
      // lebar teks diukur pakai ctx.measureText, jadi font harus sudah
      // ter-load biar lebar kolomnya presisi.
      if (typeof document !== "undefined" && document.fonts && document.fonts.ready) {
        try { await document.fonts.ready; } catch (e) { /* browser lama tanpa Font Loading API */ }
      }
      const canvas = drawProgressPng(computeScoreData(pngGroupBy), monthLabel, pngGroupBy);
      const fname = `Progress_Pengisian_DSE_per_${pngGroupBy === "partner" ? "Partner" : "Region"}_${MONTH_NAMES[month - 1]}_${year}.png`;
      // toBlob (bukan toDataURL): file HD resolusi 3x bisa puluhan MB, dan
      // data-URL base64 sebesar itu boros memori & bisa gagal di sebagian
      // browser. Blob + objectURL jauh lebih ringan. toDataURL dipakai
      // sbg cadangan kalau toBlob tidak tersedia.
      const saveBlob = (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = fname;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      };
      if (canvas.toBlob) {
        await new Promise((resolve) => canvas.toBlob((blob) => {
          if (blob) saveBlob(blob);
          else {
            const a = document.createElement("a");
            a.href = canvas.toDataURL("image/png"); a.download = fname;
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
          }
          resolve();
        }, "image/png"));
      } else {
        const a = document.createElement("a");
        a.href = canvas.toDataURL("image/png"); a.download = fname;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
      }
    } catch (err) {
      console.error("[DSE_ControlCenter] export png error:", err);
      alert("Gagal export PNG: " + (err?.message || "unknown error"));
    } finally {
      setPngBusy(false);
    }
  };

  const clearFilters = () => { setPartnerFilter(""); setRegionFilter(""); setBranchFilter(""); setSearch(""); };

  return (
    <div style={{ fontFamily: FONT, display: "flex", flexDirection: "column", gap: 16, padding: "0 2px 24px" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
          <div style={{ width: 38, height: 38, borderRadius: 12, background: t.tealBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Layers size={18} color={t.teal} />
          </div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800, color: t.hi, letterSpacing: -0.2 }}>Control Center — DSE Prod. & AR</div>
            <div style={{ fontSize: 12, color: t.mid, marginTop: 1 }}>Pantau pengisian penjualan harian & Informasi DSE per District (MC)</div>
          </div>
        </div>

        <div style={{ position: "relative" }}>
          <button ref={monthBtnRef} onClick={() => setMonthPickerOpen((v) => !v)}
            style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 14px", borderRadius: 10, background: t.card, border: `1px solid ${t.line}`, color: t.hi, fontFamily: "inherit", fontSize: 13, fontWeight: 700, cursor: "pointer", boxShadow: t.shadowSm }}>
            <CalendarDays size={14} color={t.teal} />
            {monthLabel}
            <ChevronRight size={12} style={{ transform: monthPickerOpen ? "rotate(90deg)" : "rotate(0deg)", transition: "transform 0.15s", color: t.mid }} />
          </button>
          {monthPickerOpen && (
            <div ref={monthMenuRef} style={{ position: "absolute", top: "calc(100% + 6px)", right: 0, zIndex: 300, width: 260, maxHeight: 320, overflowY: "auto", background: t.card, border: `1px solid ${t.line}`, borderRadius: 12, boxShadow: "0 16px 40px rgba(0,0,0,0.22)", padding: 8 }}>
              {[...monthsByYear.keys()].sort((a, b) => b - a).map((y) => (
                <div key={y} style={{ marginBottom: 6 }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: t.mid, padding: "4px 8px" }}>{y}</div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 4 }}>
                    {monthsByYear.get(y).map((m) => (
                      <button key={m.key} onClick={() => { setYear(m.year); setMonth(m.month); setMonthPickerOpen(false); }}
                        style={{ padding: "7px 4px", borderRadius: 8, border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: 11.5, fontWeight: 700, background: (m.year === year && m.month === month) ? t.teal : t.sub, color: (m.year === year && m.month === month) ? "#fff" : t.mid }}>
                        {MONTH_NAMES[m.month - 1].slice(0, 3)}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* UPDATE (permintaan user - "buat sangat bagus ui nya... ada
          summary card yang sangat bagus jika kita ss"): hero stat tiles
          kecil2 DIGANTI 1 kartu ringkasan besar, gradient teal, dgn 2
          progress ring (Penjualan & Informasi DSE) + breakdown chip -
          didesain supaya enak di-screenshot (big numbers, kontras jelas,
          proporsional di light & dark mode). */}
      <SummaryHeroCard t={t} d={d} monthLabel={monthLabel} totals={totals} />

      {/* UPDATE (permintaan user - "satu summary card yang bisa saya
          screenshot, untuk pengisian selama ini, menampilkan mc mana saja
          yang belum sama sekali melakukan pengisian, dikelompokkan per
          branch"): kartu BARU, TERPISAH dari grid bulanan di atas - scope
          ALL-TIME (bukan bulan yg lagi dipilih), didesain utk di-screenshot
          & dikirim langsung ke Branch terkait (judul tegas, dikelompokkan
          per Branch, MC ditampilkan sbg chip biar ringkas). */}
      {(neverFilledScopeSet || monthFilledLoadingKey) && (
        <div style={{ background: t.card, border: `1.5px solid ${d ? "rgba(248,113,113,0.28)" : "rgba(220,38,38,0.22)"}`, borderRadius: 18, overflow: "hidden", boxShadow: t.shadowSm }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "16px 18px" }}>
            <button onClick={() => setNeverCardCollapsed((v) => !v)} style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12, background: "none", border: "none", cursor: "pointer", fontFamily: "inherit", textAlign: "left", padding: 0 }}>
              <div style={{ width: 38, height: 38, borderRadius: 12, background: t.redBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <AlertTriangle size={18} color={t.red} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: 800, color: t.hi }}>
                  MC Belum Mengisi Penjualan {neverFilledScope === "custom" ? `(${fmtDayMonthShort(customFrom)} – ${fmtDayMonthShort(customTo)})` : neverFilledScope ? `(${neverFilledMonthOptions.find((o) => o.key === neverFilledScope)?.label || neverFilledScope})` : "(Sepanjang Waktu)"}
                </div>
                <div style={{ fontSize: 11.5, color: t.mid, marginTop: 1 }}>
                  {neverFilledScope === "custom"
                    ? (!activeNeverFilledRange
                        ? "Pilih rentang tanggal yang valid (Dari harus ≤ Sampai)."
                        : monthFilledLoadingKey === activeNeverFilledRange.key
                        ? "Memuat data rentang terpilih..."
                        : `${neverFilledTotal} District belum ada entri Penjualan DSE di rentang ini`)
                    : neverFilledScope
                    ? (monthFilledLoadingKey === neverFilledScope
                        ? "Memuat data bulan terpilih..."
                        : `${neverFilledTotal} District belum ada entri Penjualan DSE di bulan ini`)
                    : (everFilledLoading
                        ? "Memuat data..."
                        : `${neverFilledTotal} District belum pernah ada entri Penjualan DSE sejak awal`)}
                </div>
              </div>
              {neverFilledScopeSet && <span style={{ flexShrink: 0, padding: "5px 12px", borderRadius: 999, background: t.redBg, color: t.red, fontSize: 13, fontWeight: 800 }}>{neverFilledTotal}</span>}
              {neverCardCollapsed ? <ChevronRight size={15} color={t.mid} /> : <ChevronDown size={15} color={t.mid} />}
            </button>
          </div>
          {!neverCardCollapsed && (
            <>
              {/* UPDATE (permintaan user - "tambahkan yang dibagi per
                  partner"): toggle pengelompokan Branch <-> Partner.
                  BARU (permintaan user - "saya ingin bisa tracking juga
                  siapa saja yang belum mengisi bulan oktober / november /
                  sepanjang waktu"): selector scope di baris yg sama. */}
              <div style={{ padding: "0 18px 12px", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: t.mid }}>Kelompokkan:</span>
                <div style={{ display: "flex", background: t.sub, border: `1px solid ${t.line}`, borderRadius: 9, padding: 3, gap: 2 }}>
                  {[{ k: "branch", label: "Per Branch" }, { k: "partner", label: "Per Partner" }].map((opt) => (
                    <button key={opt.k} onClick={() => setNeverGroupMode(opt.k)}
                      style={{ border: "none", borderRadius: 7, padding: "6px 12px", fontFamily: "inherit", fontSize: 11.5, fontWeight: 700, cursor: "pointer", background: neverGroupMode === opt.k ? t.red : "transparent", color: neverGroupMode === opt.k ? "#fff" : t.mid, transition: "background 0.12s" }}>
                      {opt.label}
                    </button>
                  ))}
                </div>
                <span style={{ fontSize: 11, fontWeight: 700, color: t.mid, marginLeft: 6 }}>Periode:</span>
                <select value={neverFilledScope} onChange={(e) => setNeverFilledScope(e.target.value)}
                  style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", background: t.sub, border: `1px solid ${t.line}`, borderRadius: 9, color: t.hi, fontFamily: "inherit", fontSize: 11.5, fontWeight: 700, padding: "7px 11px", cursor: "pointer" }}>
                  <option value="">Sepanjang Waktu</option>
                  {neverFilledMonthOptions.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                  <option value="custom">Rentang Custom...</option>
                </select>
                {/* BARU (permintaan user via WA - "bisa ubah rentang juga
                    semisal saya mau lihat mc mana yang belum isi dari
                    tanggal sekian sampai tanggal sekian"): 2 date picker
                    Dari/Sampai, CUMA muncul begitu "Rentang Custom..."
                    dipilih di atas - rentangnya bebas, tidak harus 1 bulan
                    kalender utuh. */}
                {neverFilledScope === "custom" && (
                  <>
                    <input type="date" value={customFrom} max={customTo || undefined} onChange={(e) => setCustomFrom(e.target.value)}
                      style={{ background: t.sub, border: `1px solid ${customFrom > customTo ? t.red : t.line}`, borderRadius: 9, color: t.hi, fontFamily: "inherit", fontSize: 11.5, fontWeight: 700, padding: "6.5px 9px", cursor: "pointer" }} />
                    <span style={{ fontSize: 11, color: t.mid }}>s/d</span>
                    <input type="date" value={customTo} min={customFrom || undefined} onChange={(e) => setCustomTo(e.target.value)}
                      style={{ background: t.sub, border: `1px solid ${customFrom > customTo ? t.red : t.line}`, borderRadius: 9, color: t.hi, fontFamily: "inherit", fontSize: 11.5, fontWeight: 700, padding: "6.5px 9px", cursor: "pointer" }} />
                  </>
                )}
                <button type="button" onClick={handleRefreshNeverFilled} title="Muat ulang data terbaru (data baru yg baru diinput ga otomatis masuk tanpa ini)"
                  style={{ display: "flex", alignItems: "center", gap: 5, border: `1px solid ${t.line}`, borderRadius: 9, padding: "7px 11px", background: t.sub, color: t.mid, fontFamily: "inherit", fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}>
                  <RefreshCw size={12} /> Refresh
                </button>
              </div>
              <div style={{ padding: "0 18px 18px", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 10 }}>
                {neverFilledGrouped.map(({ label, items }) => (
                  <div key={label} style={{ border: `1px solid ${t.line}`, borderRadius: 12, padding: "11px 13px", background: t.sub }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 800, color: t.hi, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</div>
                      <span style={{ flexShrink: 0, fontSize: 10.5, fontWeight: 800, color: t.red, background: t.redBg, borderRadius: 999, padding: "2px 8px" }}>{items.length}</span>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                      {items.map((r) => (
                        <span key={r.mc} title={neverGroupMode === "branch" ? (r.partner ? `${r.mc} · ${r.partner}` : r.mc) : (r.branch ? `${r.mc} · ${r.branch}` : r.mc)} style={{ fontSize: 11, fontWeight: 700, color: t.hi, background: t.card, border: `1px solid ${t.line}`, borderRadius: 7, padding: "4px 8px" }}>{r.mc.replace(/^MC-/, "")}</span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Filter bar */}
      <div style={{ background: t.card, border: `1px solid ${t.line}`, borderRadius: 14, padding: 12, boxShadow: t.shadowSm, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, color: t.mid, fontSize: 11.5, fontWeight: 700, marginRight: 2 }}>
            <Layers size={12} /> Kelompokkan:
          </div>
          <div style={{ display: "flex", background: t.sub, border: `1px solid ${t.line}`, borderRadius: 9, padding: 3, gap: 2 }}>
            {[{ k: "partner", label: "Partner" }, { k: "region", label: "Region" }, { k: "branch", label: "Branch" }, { k: "none", label: "Tanpa" }].map((opt) => (
              <button key={opt.k} onClick={() => setGroupBy(opt.k)}
                style={{ border: "none", borderRadius: 7, padding: "6px 11px", fontFamily: "inherit", fontSize: 11.5, fontWeight: 700, cursor: "pointer", background: groupBy === opt.k ? t.teal : "transparent", color: groupBy === opt.k ? "#fff" : t.mid, transition: "background 0.12s" }}>
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, color: t.mid, fontSize: 11.5, fontWeight: 700, marginRight: 2 }}>
            <Filter size={12} /> Filter:
          </div>
          <Select t={t} value={partnerFilter} onChange={setPartnerFilter} options={partnerOptions} placeholder="Semua Partner" icon={Building2} />
          <Select t={t} value={regionFilter} onChange={setRegionFilter} options={regionOptions} placeholder="Semua Region" icon={MapPin} />
          <Select t={t} value={branchFilter} onChange={setBranchFilter} options={branchOptions} placeholder="Semua Branch" icon={MapPin} />
          <div style={{ display: "flex", alignItems: "center", gap: 8, background: t.inputBg, border: `1px solid ${t.inputBd}`, borderRadius: 9, padding: "7px 11px", flex: "1 1 200px", minWidth: 160, maxWidth: 280 }}>
            <Search size={13} color={t.mid} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari District / Branch / Region..."
              style={{ flex: 1, border: "none", outline: "none", background: "transparent", color: t.hi, fontFamily: "inherit", fontSize: 12.5 }} />
            {search && <button onClick={() => setSearch("")} style={{ border: "none", background: "transparent", cursor: "pointer", color: t.mid, display: "flex" }}><X size={12} /></button>}
          </div>
          {activeFilterCount > 0 && (
            <button onClick={clearFilters} style={{ display: "flex", alignItems: "center", gap: 5, border: "none", background: t.redBg, color: t.red, borderRadius: 9, padding: "7px 11px", fontFamily: "inherit", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
              <X size={12} /> Reset ({activeFilterCount})
            </button>
          )}
          <div style={{ flex: 1 }} />
          <button onClick={handleExportGrid} disabled={exporting || loading} title="Export grid pengisian penjualan DSE bulan ini ke Excel (ringkasan + ranking per region)"
            style={{ display: "flex", alignItems: "center", gap: 6, border: "none", background: t.teal, color: "#fff", borderRadius: 9, padding: "7px 13px", fontFamily: "inherit", fontSize: 11.5, fontWeight: 800, cursor: exporting || loading ? "default" : "pointer", opacity: exporting || loading ? 0.6 : 1 }}>
            {exporting ? <Loader2 size={12} style={{ animation: "spin 0.8s linear infinite" }} /> : <Download size={12} />} Export Excel
          </button>
          <select value={pngGroupBy} onChange={(e) => setPngGroupBy(e.target.value)} title="Pengelompokan kartu di gambar PNG"
            style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", background: t.sub, border: `1px solid ${t.line}`, borderRadius: 9, color: t.mid, fontFamily: "inherit", fontSize: 11.5, fontWeight: 700, padding: "7px 10px", cursor: "pointer" }}>
            <option value="region">PNG: per Region</option>
            <option value="partner">PNG: per Partner</option>
          </select>
          <button onClick={handleExportPng} disabled={pngBusy || loading} title="Export ringkasan progress pengisian sbg 1 gambar PNG (siap kirim)"
            style={{ display: "flex", alignItems: "center", gap: 6, border: `1.5px solid ${t.tealBd}`, background: t.tealBg, color: t.teal, borderRadius: 9, padding: "7px 13px", fontFamily: "inherit", fontSize: 11.5, fontWeight: 800, cursor: pngBusy || loading ? "default" : "pointer", opacity: pngBusy || loading ? 0.6 : 1 }}>
            {pngBusy ? <Loader2 size={12} style={{ animation: "spin 0.8s linear infinite" }} /> : <ImageIcon size={12} />} Export PNG
          </button>
          <button onClick={expandAll} style={{ display: "flex", alignItems: "center", gap: 5, border: `1px solid ${t.line}`, background: t.sub, color: t.mid, borderRadius: 9, padding: "7px 11px", fontFamily: "inherit", fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}>
            <ChevronsDown size={12} /> Buka Semua
          </button>
          <button onClick={collapseAll} style={{ display: "flex", alignItems: "center", gap: 5, border: `1px solid ${t.line}`, background: t.sub, color: t.mid, borderRadius: 9, padding: "7px 11px", fontFamily: "inherit", fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}>
            <ChevronsUp size={12} /> Tutup Semua
          </button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", fontSize: 11, color: t.mid, borderTop: `1px solid ${t.line}`, paddingTop: 10 }}>
          <span style={{ fontWeight: 700, color: t.hi }}>Keterangan harian:</span>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ width: 18, height: 18, borderRadius: 5, border: `1.5px solid ${t.tealBd}`, background: t.tealBg, display: "flex", alignItems: "center", justifyContent: "center" }}><CheckCircle2 size={11} color={t.teal} /></div>
            Semua DSE sudah input
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ width: 18, height: 18, borderRadius: 5, border: "1.5px solid rgba(251,191,36,0.35)", background: t.amberBg, display: "flex", alignItems: "center", justifyContent: "center" }}><span style={{ fontSize: 9, fontWeight: 800, color: t.amber }}>2</span></div>
            Sebagian DSE sudah input
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ width: 18, height: 18, borderRadius: 5, border: `1.5px solid ${t.line}`, display: "flex", alignItems: "center", justifyContent: "center" }}><Circle size={10} color={t.lo} style={{ opacity: 0.5 }} /></div>
            Belum ada input
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ width: 18, height: 18, borderRadius: 5, background: t.blueBg, border: `1.5px solid ${d ? "rgba(96,165,250,0.35)" : "rgba(37,99,235,0.28)"}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <div style={{ width: 8, height: 2, borderRadius: 2, background: t.blue }} />
            </div>
            Dikonfirmasi tidak ada penjualan
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ width: 18, height: 18, borderRadius: 5, background: t.amberBg, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <div style={{ width: 8, height: 2, borderRadius: 2, background: t.amber }} />
            </div>
            <span>Minggu <span style={{ color: t.amber, fontWeight: 700 }}>(boleh diisi, tidak wajib & tidak dihitung)</span></span>
          </span>
          <span style={{ width: 1, height: 16, background: t.line }} />
          <span style={{ fontWeight: 700, color: t.hi }}>Informasi DSE:</span>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}><CheckCircle2 size={12} color={t.teal} /> Lengkap</span>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}><AlertTriangle size={12} color={t.amber} /> Sebagian</span>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}><Circle size={12} color={t.lo} /> Belum diisi</span>
        </div>
      </div>

      {/* Grid grouped per Region */}
      <div style={{ background: t.card, border: `1px solid ${t.line}`, borderRadius: 16, overflow: "hidden", boxShadow: t.shadowSm }}>
        {loading ? (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: 48, color: t.mid, fontSize: 13 }}>
            <Loader2 size={16} style={{ animation: "spin 0.8s linear infinite" }} /> Memuat data...
          </div>
        ) : regionGroups.length === 0 ? (
          <div style={{ padding: 48, textAlign: "center", color: t.mid, fontSize: 13 }}>Tidak ada District yang cocok dengan filter ini.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 760 + totalDays * 30 }}>
              <thead>
                <tr style={{ background: t.sub }}>
                  <th style={{ position: "sticky", left: 0, zIndex: 3, background: t.sub, textAlign: "left", padding: "10px 14px", fontSize: 11, fontWeight: 800, color: t.mid, borderBottom: `2px solid ${t.line}`, borderRight: `1px solid ${t.line}`, minWidth: 220 }}>District (MC)</th>
                  {Array.from({ length: totalDays }, (_, i) => i + 1).map((day) => {
                    const sunday = sundaySet.has(day);
                    const future = day > daysElapsed && isCurrentMonth;
                    return (
                      <th key={day} title={sunday ? "Minggu - pengisian tidak wajib & tidak dihitung di progress" : undefined}
                        style={{ textAlign: "center", padding: "10px 1px 6px", fontSize: 10, fontWeight: 700, color: future ? t.lo : sunday ? t.amber : t.mid, borderBottom: `2px solid ${t.line}`, width: 30, opacity: future ? 0.5 : 1, background: sunday ? t.amberBg : "transparent" }}>
                        <div>{day}</div>
                        <div style={{ fontSize: 8, fontWeight: 800, letterSpacing: 0.2, color: sunday ? t.amber : "transparent", marginTop: 1 }}>MIN</div>
                      </th>
                    );
                  })}
                  <th style={{ position: "sticky", right: 0, zIndex: 3, background: t.sub, textAlign: "center", padding: "10px 14px", fontSize: 11, fontWeight: 800, color: t.mid, borderBottom: `2px solid ${t.line}`, borderLeft: `1px solid ${t.line}`, minWidth: 130 }}>Informasi DSE</th>
                </tr>
              </thead>
              <tbody>
                {regionGroups.map(([regionKey, rows]) => {
                  const collapsed = collapsedRegions.has(regionKey);
                  const regionInfoFull = rows.filter((r) => r.infoStatus === "full").length;
                  const regionSalesFull = rows.filter((r) => r.salesStatus === "full").length;
                  return (
                    <RegionGroupRows key={regionKey} t={t} regionKey={regionKey} rows={rows} collapsed={collapsed}
                      onToggle={() => toggleRegion(regionKey)} totalDays={totalDays} daysElapsed={daysElapsed} isCurrentMonth={isCurrentMonth} sundaySet={sundaySet}
                      regionInfoFull={regionInfoFull} regionSalesFull={regionSalesFull}
                      DayStatusBadge={DayStatusBadge} StatusBadge={StatusBadge} setHover={setHover} />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {hover && typeof document !== "undefined" && createPortal(
        <div style={{ position: "fixed", zIndex: 500, top: Math.max(8, hover.rect.top - 10), left: Math.min(window.innerWidth - 280, Math.max(8, hover.rect.left - 110)), transform: "translateY(-100%)", pointerEvents: "none" }}>
          <div style={{ background: t.hi, color: d ? "#1A1A1D" : "#fff", borderRadius: 12, padding: "12px 14px", fontSize: 11.5, boxShadow: "0 12px 32px rgba(0,0,0,0.35)", minWidth: 210, maxWidth: 260 }}>
            {hover.kind === "day" ? (
              <>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
                  <div style={{ fontWeight: 800, fontSize: 12.5 }}>{hover.mc}</div>
                  <div style={{ fontSize: 10.5, opacity: 0.65, fontWeight: 600, whiteSpace: "nowrap" }}>{hover.day} {MONTH_NAMES[month - 1]}{hover.sunday ? " · Minggu" : ""}</div>
                </div>
                {hover.agg ? (
                  <>
                    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                      {[
                        { label: "SP", value: hover.agg.sp },
                        { label: "FWA", value: hover.agg.fwa },
                        { label: "Voucher", value: hover.agg.voucher },
                        { label: "Saldo", value: hover.agg.saldo },
                      ].map((row) => (
                        <div key={row.label} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, opacity: 0.88 }}>
                          <span>{row.label}</span>
                          <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>Rp {fmtID(row.value)}</span>
                        </div>
                      ))}
                    </div>
                    <div style={{ height: 1, background: "rgba(255,255,255,0.18)", margin: "8px 0" }} />
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                      <span style={{ fontWeight: 800, fontSize: 12 }}>Total Penjualan</span>
                      <span style={{ fontWeight: 800, fontSize: 12.5, color: "#5EEAD4", fontVariantNumeric: "tabular-nums" }}>Rp {fmtID(hover.agg.sp + hover.agg.fwa + hover.agg.voucher + hover.agg.saldo)}</span>
                    </div>
                    <div style={{ marginTop: 6, fontSize: 10, opacity: 0.6 }}>{hover.agg.count} / {hover.totalDse} DSE sudah input hari ini</div>
                  </>
                ) : hover.noSales ? (
                  <div>
                    <div style={{ fontWeight: 700 }}>Dikonfirmasi: tidak ada penjualan</div>
                    <div style={{ opacity: 0.75, marginTop: 3 }}>District sudah melapor hari ini memang nihil penjualan - dihitung sudah mengisi.</div>
                  </div>
                ) : (
                  <div style={{ opacity: 0.8 }}>{hover.sunday ? "Tidak ada entri (hari Minggu - tidak wajib)." : "Belum ada entri penjualan."}</div>
                )}
                {hover.sunday && <div style={{ marginTop: 6, fontSize: 10, opacity: 0.6 }}>Hari Minggu tidak dihitung dalam progress pengisian.</div>}
              </>
            ) : (
              <>
                <div style={{ fontWeight: 800, marginBottom: 4 }}>{hover.mc} — Informasi DSE</div>
                <div style={{ opacity: 0.9 }}>{hover.row.infoFilled} / {hover.row.totalDse} DSE sudah diisi</div>
                <div style={{ opacity: 0.9, marginTop: 2 }}>Periode: {monthLabel}</div>
              </>
            )}
          </div>
        </div>,
        document.body
      )}

      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

// BARU (permintaan user - "tambahkan satu fitur export as png dengan ui
// yang bagus, dimana langsung dalam satu gambar rank pengisian mc dibagi
// 3 tabel region, masing masing tabel ada Nama Mc, progress pengisian
// isinya berapa yang sudah diisi / jumlah hari valid exclude minggu, dan
// di title ada data as of tanggal berapa, buat uinya bagus dan rapi"):
// dokumen 1-gambar siap kirim - judul + "data as of" + 1 tabel per Region
// (urut dari region paling lengkap rata2), tiap tabel diurutkan dari MC
// paling lengkap dulu. Warna FIXED (tidak ikut dark/light mode toggle
// aplikasi) krn ini file gambar yg dikirim keluar, bukan tampilan UI biasa.
const PNG_PALETTE = {
  ink: "#15181C", mid: "#5B6472", soft: "#8A93A3", line: "#E4E7EC", card: "#FFFFFF", pageBg: "#F3F5F8",
  teal: "#0E8F82", tealBg: "#E3F6F3", tealBd: "#BFE9E3",
  amber: "#B45309", amberBg: "#FEF3E0", amberBd: "#FBDFAE",
  red: "#B42318", redBg: "#FDEDEC", redBd: "#F6CFCB",
};

// UPDATE (permintaan user - "coba buat 6 kolom buat lebih simple namun
// rank jelas dan tidak ada text yang tertutup bar progress tidak perlu,
// buat lebih rapi"): bar progress inline DIHAPUS TOTAL (itu yg bikin
// nama MC kepotong/ketutupan) - diganti badge "X/Y (Z%)" polos. Tiap
// tabel Region sekarang displit jadi 2 sub-kolom berdampingan (urut
// ranking lanjut dari sub-kolom kiri ke kanan, BUKAN selang-seling),
// jadi 3 Region x 2 sub-kolom = 6 kolom total di 1 baris - daftar jadi
// jauh lebih pendek/rapi drpd 1 kolom panjang per Region spt sebelumnya.
// Rank #1-3 dikasih badge medali emas/perak/perunggu biar "rank jelas".
const MEDAL = ["#D4A72C", "#9AA4B2", "#B8713E"]; // emas, perak, perunggu

// ── Penggambar PNG langsung via Canvas API (BUKAN html2canvas) ────────────
// LATAR BELAKANG (setelah 6x percobaan perbaikan & pengukuran piksel dari
// hasil export user): html2canvas punya layout engine teks sendiri, dan di
// lingkungan aplikasi ini SEMUA teks digambar ~8px lebih bawah dari posisi
// seharusnya (kotak/garisnya tetap benar) - konstan, tidak peduli
// line-height, flexbox, transform, atau offset piksel yg dipakai. Begitu
// kotak pembungkusnya dibuat pas, teksnya malah kepotong.
//
// Solusi final: JANGAN pakai html2canvas utk gambar ini. Tabelnya sederhana
// (header + baris teks), jadi digambar LANGSUNG ke <canvas> pakai Canvas 2D
// API. Dgn ctx.textBaseline = "middle", teks center-nya dihitung matematis
// oleh browser itu sendiri - presisi, deterministik, dan identik di semua
// browser. Tidak ada lagi DOM/CSS/library perantara yg bisa menggeser teks.
function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function drawProgressPng(scoreData, monthLabel, groupMode = "region") {
  const BY_PARTNER = groupMode === "partner";
  const P = PNG_PALETTE;
  const F = '"DM Sans",-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",system-ui,sans-serif';
  const PAD = 36, CARD_PAD = 30, CARD_R = 22;
  const ROW_H = 34, COLHEAD_H = 32;
  const RANK_W = 30, GAP1 = 14, GAP2 = 22, PROG_W = 112;
  const COL_GAP = 28, REG_GAP = 20, REG_PAD = 18, REG_HEAD_H = 60, REG_R = 16;
  const RANK_R = 11, PILL_H = 22, PILL_PAD = 10;
  const MAX_ROWS = 20;
  const HEAD_BLOCK = 120, FOOT_H = 50;
  // Teks nama MC huruf kapital semua: textBaseline "middle" memusatkan
  // pakai titik tengah font (yg ikut menghitung ruang descender yg tidak
  // terpakai di huruf kapital), jadi secara OPTIS keliatan naik ~0,75px.
  // Diukur dari render uji, dikoreksi di sini supaya benar2 pas di mata.
  const OPT = 0.75;

  const { byRegion, regionRanking, validDays, asOfDate } = scoreData;
  const asOfLabel = asOfDate.toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" });
  const genLabel = new Date().toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  const sortDesc = (a, b) => (b.pct - a.pct) || (b.filledValid - a.filledValid) || a.mc.localeCompare(b.mc);
  const regions = regionRanking.map((rr, idx) => {
    const rows = [...(byRegion.get(rr.region) || [])].sort(sortDesc);
    const nCols = BY_PARTNER ? 1 : Math.max(1, Math.ceil(rows.length / MAX_ROWS));
    const per = Math.ceil(rows.length / nCols);
    const cols = [];
    for (let i = 0; i < nCols; i++) {
      const slice = rows.slice(i * per, (i + 1) * per);
      if (slice.length) cols.push(slice);
    }
    return { region: rr.region, idx, rows, cols, per, rr };
  });

  // Ukur lebar nama MC terpanjang supaya lebar kolom pas (tidak ada yg kepotong)
  const meas = document.createElement("canvas").getContext("2d");
  meas.font = `700 13px ${F}`;
  let nameW = 130;
  regions.forEach((r) => r.rows.forEach((x) => { nameW = Math.max(nameW, meas.measureText(x.mc).width); }));
  nameW = Math.ceil(nameW) + 8;

  const subColW = RANK_W + GAP1 + nameW + GAP2 + PROG_W;
  regions.forEach((r) => {
    r.w = REG_PAD * 2 + r.cols.length * subColW + (r.cols.length - 1) * COL_GAP;
    r.bodyRows = Math.max(...r.cols.map((c) => c.length));
    r.h = REG_HEAD_H + REG_PAD + COLHEAD_H + r.bodyRows * ROW_H + REG_PAD;
  });

  // ── Tata letak kartu ────────────────────────────────────────────────
  // Region (3 kartu): berdampingan dalam 1 baris, spt sebelumnya.
  // Partner (bisa belasan kartu & jumlah MC-nya timpang, 4 s/d 29):
  // kalau dipaksa 1 baris gambarnya jadi melebar ga karuan. Jadi kartu
  // disusun jadi beberapa KOLOM yg diisi berurutan sesuai ranking sampai
  // tingginya seimbang, dan jumlah kolomnya dipilih otomatis supaya
  // proporsi gambarnya mendekati landscape (enak dikirim/di-screenshot).
  const CHROME_W = PAD * 2 + CARD_PAD * 2;
  const CHROME_H = PAD * 2 + CARD_PAD * 2 + HEAD_BLOCK + FOOT_H;
  let layoutCols;
  if (!BY_PARTNER) {
    layoutCols = [regions];
  } else {
    // Bagi kartu ke K kolom secara SEIMBANG tapi TETAP URUT ranking
    // (kartu #1 di kiri-atas). Caranya: cari tinggi kolom maksimum
    // terkecil yg masih muat K kolom (binary search) - hasilnya tinggi
    // antar kolom jadi rata, tidak ada kolom yg nyaris kosong.
    const cardW = regions[0].w;
    const heights = regions.map((r) => r.h + REG_GAP);
    const totalH = heights.reduce((a, b) => a + b, 0);
    const tallest = Math.max(...heights);
    const packInto = (limit) => {
      const cols = [];
      let cur = [], curH = 0;
      regions.forEach((r, i) => {
        if (cur.length && curH + heights[i] > limit) { cols.push(cur); cur = []; curH = 0; }
        cur.push(r); curH += heights[i];
      });
      if (cur.length) cols.push(cur);
      return cols;
    };
    const balancedFor = (k) => {
      let lo = tallest, hi = totalH, bestCols = packInto(hi);
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        const cols = packInto(mid);
        if (cols.length <= k) { bestCols = cols; hi = mid - 1; } else { lo = mid + 1; }
      }
      return bestCols;
    };
    let best = null;
    for (let k = 1; k <= Math.min(8, regions.length); k++) {
      const cols = balancedFor(k);
      if (cols.length !== k) continue; // k ini tidak terpakai penuh
      const w = CHROME_W + k * cardW + (k - 1) * REG_GAP;
      const h = CHROME_H + Math.max(...cols.map((c) => c.reduce((sum, r) => sum + r.h + REG_GAP, 0) - REG_GAP));
      const score = Math.abs(w / h - 1.6);
      if (!best || score < best.score) best = { score, cols };
    }
    layoutCols = best ? best.cols : [regions];
  }

  const cardsW = !BY_PARTNER
    ? regions.reduce((s, r) => s + r.w, 0) + REG_GAP * (regions.length - 1)
    : layoutCols.length * regions[0].w + REG_GAP * (layoutCols.length - 1);
  const maxCardH = !BY_PARTNER
    ? Math.max(...regions.map((r) => r.h))
    : Math.max(...layoutCols.map((c) => c.reduce((sum, r) => sum + r.h + REG_GAP, 0) - REG_GAP));
  const W = CHROME_W + cardsW;
  const H = CHROME_H + maxCardH;

  // Resolusi HD: pakai 3x bila ukuran kanvasnya masih aman utk browser
  // (batas dimensi ~16k px & batas area memori); kalau kebesaran, turun
  // bertahap ke 2x - setajam mungkin TANPA resiko gagal render.
  let DPR = 3;
  const MAX_DIM = 15000, MAX_AREA = 90e6;
  while (DPR > 2 && (W * DPR > MAX_DIM || H * DPR > MAX_DIM || W * H * DPR * DPR > MAX_AREA)) DPR -= 0.5;

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(W * DPR);
  canvas.height = Math.ceil(H * DPR);
  const ctx = canvas.getContext("2d");
  ctx.scale(DPR, DPR);
  ctx.textBaseline = "middle";

  const text = (str, x, y, { size = 13, weight = 700, color = P.ink, align = "left", spacing = 0 } = {}) => {
    ctx.font = `${weight} ${size}px ${F}`;
    ctx.fillStyle = color;
    ctx.textAlign = spacing ? "left" : align;
    if (!spacing) { ctx.fillText(str, x, y); return; }
    const total = [...str].reduce((s, ch) => s + ctx.measureText(ch).width + spacing, 0) - spacing;
    let cx = align === "right" ? x - total : align === "center" ? x - total / 2 : x;
    for (const ch of str) { ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + spacing; }
  };

  // Latar + kartu utama
  ctx.fillStyle = P.pageBg; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.shadowColor = "rgba(15,24,36,0.08)"; ctx.shadowBlur = 18; ctx.shadowOffsetY = 4;
  roundRectPath(ctx, PAD, PAD, W - PAD * 2, H - PAD * 2, CARD_R);
  ctx.fillStyle = P.card; ctx.fill();
  ctx.restore();
  roundRectPath(ctx, PAD, PAD, W - PAD * 2, H - PAD * 2, CARD_R);
  ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.stroke();

  const x0 = PAD + CARD_PAD, y0 = PAD + CARD_PAD;

  // Badge + judul
  ctx.font = `800 11.5px ${F}`;
  const badgeLabel = "DSE PROD. & AR \u2014 CONTROL CENTER";
  const badgeW = ctx.measureText(badgeLabel).width + 24 + badgeLabel.length * 0.2;
  roundRectPath(ctx, x0, y0, badgeW, 26, 13);
  ctx.fillStyle = P.tealBg; ctx.fill();
  text(badgeLabel, x0 + 12, y0 + 13, { size: 11.5, weight: 800, color: P.teal, spacing: 0.2 });

  text("Progress Pengisian Penjualan DSE", x0, y0 + 26 + 12 + 17, { size: 26, weight: 800, color: P.ink });
  text(`Periode ${monthLabel}  \u00b7  Data as of ${asOfLabel}`, x0, y0 + 26 + 12 + 34 + 6 + 10, { size: 14, weight: 600, color: P.mid });

  // Blok kanan: hari kerja efektif
  const xR = W - PAD - CARD_PAD;
  text("Hari Kerja Efektif", xR, y0 + 8, { size: 11, weight: 700, color: P.soft, align: "right" });
  ctx.font = `800 28px ${F}`;
  const numStr = String(validDays.length);
  const numW = ctx.measureText(numStr).width;
  ctx.font = `700 13px ${F}`;
  const hariW = ctx.measureText(" hari").width;
  text(numStr, xR - hariW, y0 + 30, { size: 28, weight: 800, color: P.teal, align: "right" });
  text(" hari", xR, y0 + 34, { size: 13, weight: 700, color: P.mid, align: "right" });
  const note = ["Minggu & hari tanpa penjualan sama sekali", "dari District manapun tidak dihitung"];
  note.forEach((ln, i) => text(ln, xR, y0 + 54 + i * 14, { size: 10.5, weight: 600, color: P.soft, align: "right" }));

  // Garis pemisah header
  const sepY = y0 + HEAD_BLOCK - 22;
  ctx.strokeStyle = P.line; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x0, sepY); ctx.lineTo(xR, sepY); ctx.stroke();

  // Kartu per region
  let rx = x0;
  const ryTop = y0 + HEAD_BLOCK;
  layoutCols.forEach((colCards, colIdx) => {
  let ry = ryTop;
  colCards.forEach((r) => {
    ctx.save();
    roundRectPath(ctx, rx, ry, r.w, r.h, REG_R);
    ctx.fillStyle = P.card; ctx.fill();
    ctx.strokeStyle = P.line; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.clip();

    const grad = ctx.createLinearGradient(rx, ry, rx + r.w, ry + REG_HEAD_H);
    grad.addColorStop(0, P.teal); grad.addColorStop(1, "#0B6E64");
    ctx.fillStyle = grad; ctx.fillRect(rx, ry, r.w, REG_HEAD_H);

    text(`${BY_PARTNER ? "PARTNER" : "REGION"} #${r.idx + 1}`, rx + REG_PAD, ry + 19, { size: 10.5, weight: 800, color: "rgba(255,255,255,0.75)", spacing: 0.5 });
    // Nama grup: nama PT bisa panjang (mis. "PT INDOCEN SYSTEM
    // TELECOMUNICATION"), jadi ukurannya dikecilkan bertahap sampai muat,
    // baru dipotong kalau benar2 masih kelebihan - supaya tidak pernah
    // bertabrakan dgn angka persentase di kanan header kartu.
    const titleMaxW = r.w - REG_PAD * 2 - 86;
    let tSize = 16.5, tStr = r.region;
    ctx.font = `800 ${tSize}px ${F}`;
    while (tSize > 12 && ctx.measureText(tStr).width > titleMaxW) {
      tSize -= 0.5; ctx.font = `800 ${tSize}px ${F}`;
    }
    if (ctx.measureText(tStr).width > titleMaxW) {
      while (tStr.length > 4 && ctx.measureText(tStr + "…").width > titleMaxW) tStr = tStr.slice(0, -1);
      tStr += "…";
    }
    text(tStr, rx + REG_PAD, ry + 40, { size: tSize, weight: 800, color: "#ffffff" });
    text(`${r.rr.avgPct.toFixed(1)}%`, rx + r.w - REG_PAD, ry + 23, { size: 19, weight: 800, color: "#ffffff", align: "right" });
    text(`${r.rr.fullCount}/${r.rows.length} full`, rx + r.w - REG_PAD, ry + 42, { size: 10.5, weight: 700, color: "rgba(255,255,255,0.8)", align: "right" });

    r.cols.forEach((colRows, ci) => {
      const cx = rx + REG_PAD + ci * (subColW + COL_GAP);
      const cyTop = ry + REG_HEAD_H + REG_PAD;
      const xRank = cx + RANK_W;
      const xName = cx + RANK_W + GAP1;
      const xProg = cx + subColW;

      if (ci > 0) {
        ctx.strokeStyle = P.line; ctx.lineWidth = 1;
        const lx = cx - COL_GAP / 2;
        ctx.beginPath(); ctx.moveTo(lx, cyTop); ctx.lineTo(lx, cyTop + COLHEAD_H + colRows.length * ROW_H); ctx.stroke();
      }

      // Header kolom
      const hy = cyTop + COLHEAD_H / 2 + OPT;
      text("#", xRank, hy, { size: 10.5, weight: 800, color: P.soft, align: "right", spacing: 0.3 });
      text("NAMA MC", xName, hy, { size: 10.5, weight: 800, color: P.soft, spacing: 0.3 });
      text("PROGRESS", xProg, hy, { size: 10.5, weight: 800, color: P.soft, align: "right", spacing: 0.3 });
      ctx.strokeStyle = P.line; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(cx, cyTop + COLHEAD_H); ctx.lineTo(cx + subColW, cyTop + COLHEAD_H); ctx.stroke();

      colRows.forEach((row, i) => {
        const rankNo = ci * r.per + i + 1;
        const top = cyTop + COLHEAD_H + i * ROW_H;
        const mid = top + ROW_H / 2;        // titik tengah geometris (utk bentuk)
        const tmid = mid + OPT;             // titik tengah optis (utk teks)
        const st = row.pct >= 99.999
          ? { c: P.teal, bg: P.tealBg, bd: P.tealBd }
          : row.pct > 0
          ? { c: P.amber, bg: P.amberBg, bd: P.amberBd }
          : { c: P.red, bg: P.redBg, bd: P.redBd };

        // Rank: medali bulat utk 3 besar, angka polos utk sisanya. Lingkaran
        // dipusatkan di `mid`, angkanya di `tmid` - dua2nya dihitung dari
        // koordinat yg sama, jadi dijamin sejajar sempurna.
        const rankCx = cx + RANK_W - RANK_R;
        const medal = MEDAL[rankNo - 1];
        if (medal) {
          ctx.beginPath(); ctx.arc(rankCx, mid, RANK_R, 0, Math.PI * 2);
          ctx.fillStyle = medal; ctx.fill();
        }
        text(String(rankNo), rankCx, tmid, { size: medal ? 12 : 13, weight: 800, color: medal ? "#ffffff" : P.soft, align: "center" });

        text(row.mc, xName, tmid, { size: 13, weight: 700, color: P.ink });

        // Pill progress: lebarnya mengikuti isi teks (diukur presisi via
        // measureText), rata kanan, teksnya digambar tepat di tengah pill.
        const pTxt = `${row.filledValid}/${row.validTotal} · ${row.pct.toFixed(0)}%`;
        ctx.font = `800 12px ${F}`;
        const pw = Math.ceil(ctx.measureText(pTxt).width) + PILL_PAD * 2;
        const px = xProg - pw, py = mid - PILL_H / 2;
        roundRectPath(ctx, px, py, pw, PILL_H, PILL_H / 2);
        ctx.fillStyle = st.bg; ctx.fill();
        ctx.strokeStyle = st.bd; ctx.lineWidth = 1; ctx.stroke();
        text(pTxt, px + pw / 2, tmid, { size: 12, weight: 800, color: st.c, align: "center" });
        if (i < colRows.length - 1) {
          ctx.strokeStyle = P.line; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(cx, top + ROW_H); ctx.lineTo(cx + subColW, top + ROW_H); ctx.stroke();
        }
      });
    });

    ctx.restore();
    if (BY_PARTNER) { ry += r.h + REG_GAP; } else { rx += r.w + REG_GAP; }
  });
  if (BY_PARTNER) rx += regions[0].w + REG_GAP;
  });

  // Footer
  const fy = H - PAD - CARD_PAD + 2;
  ctx.strokeStyle = P.line; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x0, fy - 22); ctx.lineTo(xR, fy - 22); ctx.stroke();
  text("Dihasilkan otomatis dari SandraHub \u00b7 Control Center DSE Prod. & AR", x0, fy - 6, { size: 10.5, weight: 600, color: P.soft });
  text(`Dibuat ${genLabel}`, xR, fy - 6, { size: 10.5, weight: 600, color: P.soft, align: "right" });

  return canvas;
}

// UPDATE (permintaan user - "atau maksimal row itu per kolom 20 agar
// sangat rapi dan besar textnya"): bukan lagi displit rata 2 sub-kolom -
// sekarang MAKSIMAL 20 District per sub-kolom (makin banyak District di
// 1 Region, makin banyak sub-kolom dibuat otomatis spy tetap <=20 baris/
// kolom), lebar kartu Region disesuaikan proporsional dgn jumlah
// sub-kolomnya (flex: jumlah sub-kolom) biar lebar tiap sub-kolom SAMA di
// seluruh gambar, & teksnya dibikin lebih besar krn baris per kolom jadi
// lebih sedikit/lega.
const MAX_ROWS_PER_COL = 20;
function chunkRowsMax(rows, maxPerCol) {
  if (rows.length === 0) return [[]];
  const numCols = Math.max(1, Math.ceil(rows.length / maxPerCol));
  const colSize = Math.ceil(rows.length / numCols);
  const cols = [];
  for (let i = 0; i < numCols; i++) {
    const slice = rows.slice(i * colSize, (i + 1) * colSize);
    if (slice.length > 0) cols.push(slice);
  }
  return cols;
}

function ProgressRing({ t, pct, color, bg, size = 86, stroke = 9, label, value }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (Math.min(100, Math.max(0, pct)) / 100) * c;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
      <div style={{ position: "relative", width: size, height: size }}>
        <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={bg} strokeWidth={stroke} />
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeDasharray={c} strokeDashoffset={offset} strokeLinecap="round" style={{ transition: "stroke-dashoffset 0.5s ease" }} />
        </svg>
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          <div style={{ fontSize: 18, fontWeight: 800, color: "#fff", lineHeight: 1 }}>{Math.round(pct)}%</div>
        </div>
      </div>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: "rgba(255,255,255,0.92)", textAlign: "center" }}>{label}</div>
      <div style={{ fontSize: 10, color: "rgba(255,255,255,0.65)" }}>{value}</div>
    </div>
  );
}

function SummaryHeroCard({ t, d, monthLabel, totals }) {
  const salesPct = totals.totalMc > 0 ? (totals.salesFull / totals.totalMc) * 100 : 0;
  const infoPct = totals.totalMc > 0 ? (totals.infoFull / totals.totalMc) * 100 : 0;
  const salesEmpty = Math.max(0, totals.totalMc - totals.salesFull - totals.salesPartial);
  const infoEmpty = Math.max(0, totals.totalMc - totals.infoFull - totals.infoPartial);
  const gradient = d
    ? "linear-gradient(135deg, #0F3D38 0%, #113A36 45%, #0B2B28 100%)"
    : "linear-gradient(135deg, #1A9E90 0%, #15837A 55%, #0E6961 100%)";
  return (
    <div style={{ position: "relative", borderRadius: 20, padding: "22px 24px", background: gradient, overflow: "hidden", boxShadow: "0 18px 44px rgba(16,110,100,0.28)" }}>
      <div style={{ position: "absolute", top: -60, right: -40, width: 220, height: 220, borderRadius: "50%", background: "rgba(255,255,255,0.06)" }} />
      <div style={{ position: "absolute", bottom: -70, left: -30, width: 180, height: 180, borderRadius: "50%", background: "rgba(255,255,255,0.05)" }} />
      <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24, flexWrap: "wrap" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 220, flex: "1 1 240px" }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: "rgba(255,255,255,0.7)", letterSpacing: 0.4, textTransform: "uppercase" }}>Ringkasan — {monthLabel}</div>
            <div style={{ fontSize: 26, fontWeight: 800, color: "#fff", marginTop: 3, letterSpacing: -0.4 }}>{fmtID(totals.totalMc)} District</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {[
              { label: "Penjualan Lengkap", value: totals.salesFull, tone: "#fff" },
              { label: "Penjualan Sebagian", value: totals.salesPartial, tone: "rgba(255,255,255,0.85)" },
              { label: "Penjualan Kosong", value: salesEmpty, tone: "rgba(255,255,255,0.65)" },
            ].map((row) => (
              <div key={row.label} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                <span style={{ width: 7, height: 7, borderRadius: 999, background: row.tone, flexShrink: 0 }} />
                <span style={{ color: "rgba(255,255,255,0.85)", flex: 1 }}>{row.label}</span>
                <span style={{ fontWeight: 800, color: "#fff" }}>{fmtID(row.value)}</span>
              </div>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", gap: 28, flexWrap: "wrap" }}>
          <ProgressRing t={t} pct={salesPct} color="#fff" bg="rgba(255,255,255,0.22)" label="Penjualan Harian" value={`${fmtID(totals.salesFull)} / ${fmtID(totals.totalMc)} District`} />
          <ProgressRing t={t} pct={infoPct} color="#FDE68A" bg="rgba(255,255,255,0.22)" label="Informasi DSE" value={`${fmtID(totals.infoFull)} / ${fmtID(totals.totalMc)} District`} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 160 }}>
          {[
            { label: "Info DSE Lengkap", value: totals.infoFull, tone: "#FDE68A" },
            { label: "Info DSE Sebagian", value: totals.infoPartial, tone: "rgba(255,255,255,0.85)" },
            { label: "Info DSE Kosong", value: infoEmpty, tone: "rgba(255,255,255,0.6)" },
          ].map((row) => (
            <div key={row.label} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
              <span style={{ width: 7, height: 7, borderRadius: 999, background: row.tone, flexShrink: 0 }} />
              <span style={{ color: "rgba(255,255,255,0.85)", flex: 1 }}>{row.label}</span>
              <span style={{ fontWeight: 800, color: "#fff" }}>{fmtID(row.value)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function RegionGroupRows({ t, regionKey, rows, collapsed, onToggle, totalDays, daysElapsed, isCurrentMonth, sundaySet, regionInfoFull, regionSalesFull, DayStatusBadge, StatusBadge, setHover }) {
  const isFlat = regionKey === "__ALL__";
  return (
    <>
      {!isFlat && (
        <tr onClick={onToggle} style={{ cursor: "pointer", background: t.tealBg }}>
          <td colSpan={totalDays + 2} style={{ padding: "9px 14px", borderBottom: `1px solid ${t.tealBd}`, borderTop: `1px solid ${t.tealBd}` }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {collapsed ? <ChevronRight size={13} color={t.teal} /> : <ChevronDown size={13} color={t.teal} />}
              <MapPin size={13} color={t.teal} />
              <span style={{ fontSize: 12.5, fontWeight: 800, color: t.hi }}>{regionKey}</span>
              <span style={{ fontSize: 11, color: t.mid, fontWeight: 600 }}>({rows.length} District)</span>
              <span style={{ flex: 1 }} />
              <span style={{ fontSize: 10.5, color: t.mid }}>Penjualan lengkap: <b style={{ color: t.teal }}>{regionSalesFull}/{rows.length}</b></span>
              <span style={{ fontSize: 10.5, color: t.mid }}>Info DSE lengkap: <b style={{ color: t.teal }}>{regionInfoFull}/{rows.length}</b></span>
            </div>
          </td>
        </tr>
      )}
      {(isFlat || !collapsed) && rows.map((row, idx) => {
        const rowBg = idx % 2 === 1 ? t.sub : t.card;
        return (
        <tr key={row.mc} style={{ background: rowBg }}>
          <td style={{ position: "sticky", left: 0, zIndex: 1, background: rowBg, padding: "8px 14px 8px 30px", borderBottom: `1px solid ${t.line}`, borderRight: `1px solid ${t.line}` }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: t.hi }}>{row.mc}</div>
            <div style={{ fontSize: 10.5, color: t.mid, marginTop: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 180 }}>{row.branch}{row.partner ? ` · ${row.partner}` : ""}</div>
          </td>
          {Array.from({ length: totalDays }, (_, i) => i + 1).map((day) => {
            const agg = row.dayMap.get(day);
            const future = isCurrentMonth && day > daysElapsed;
            const sunday = sundaySet.has(day);
            const noSales = row.noSalesDays?.has(day);
            return (
              <td key={day} style={{ textAlign: "center", padding: "6px 3px", borderBottom: `1px solid ${t.line}`, background: sunday ? t.amberBg : "transparent" }}
                onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover({ kind: "day", mc: row.mc, day, agg, totalDse: row.totalDse, sunday, noSales, rect: r }); }}
                onMouseLeave={() => setHover(null)}>
                <div style={{ display: "inline-flex", cursor: "default" }}>
                  <DayStatusBadge agg={agg} totalDse={row.totalDse} future={future} sunday={sunday} noSales={noSales} />
                </div>
              </td>
            );
          })}
          <td style={{ position: "sticky", right: 0, zIndex: 1, background: rowBg, textAlign: "center", padding: "9px 14px", borderBottom: `1px solid ${t.line}`, borderLeft: `1px solid ${t.line}` }}
            onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover({ kind: "info", mc: row.mc, row, rect: r }); }}
            onMouseLeave={() => setHover(null)}>
            <StatusBadge status={row.infoStatus} />
          </td>
        </tr>
        );
      })}
    </>
  );
}
