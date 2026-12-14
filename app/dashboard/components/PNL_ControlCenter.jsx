"use client";

import ExcelFilter from "./ExcelFilter";
import { Fragment, useMemo, useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import supabase from "../../../lib/supabase";
import { summarizePendapatan, MARGIN_ROWS } from "./PNL_FormPendapatanV2";
import { summarizePengeluaran, PENGELUARAN_CATALOG } from "./PNL_FormPengeluaranV2";
import {
  Search, CheckCircle2, Circle,
  ChevronDown, X, AlertCircle, RotateCcw,
  CalendarRange, EyeOff, XCircle, Image, Loader2,
} from "lucide-react";

// ─── Constants ────────────────────────────────────────────────────────────────
const MONTHS      = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
const MONTH_SHORT = ["Jan","Feb","Mar","Apr","Mei","Jun","Jul","Agu","Sep","Okt","Nov","Des"];
const START_YEAR  = 2026;

function getAvailableMonths(variant = "v1") {
  const now    = new Date();
  const curY   = now.getFullYear();
  const curM   = now.getMonth();
  const result = [];
  for (let y = START_YEAR; y <= curY; y++) {
    const maxM = y === curY ? curM : 11;
    for (let m = 0; m <= maxM; m++) {
      result.push({ month: MONTHS[m], year: y, label: `${MONTHS[m]} ${y}`, short: `${MONTH_SHORT[m]} ${y}` });
    }
  }
  // CUTOVER V1/V2 (permintaan user - "untuk start periode di v2 ini hanya
  // dari OKT 2026 dan untuk v1 hanya sampai SEP 2026"): V1 (pnl_reports)
  // dihentikan per September 2026, V2 (pnl_reports_v2) mulai Oktober 2026.
  const OCT_IDX = MONTHS.indexOf("Oktober");
  if (variant === "v2") {
    return result.filter((a) => a.year > START_YEAR || (a.year === START_YEAR && MONTHS.indexOf(a.month) >= OCT_IDX));
  }
  return result.filter((a) => a.year < START_YEAR || (a.year === START_YEAR && MONTHS.indexOf(a.month) < OCT_IDX));
}

const tk = (d) => ({
  card:         d ? "#1A1A1D"                  : "#FFFFFF",
  thead:        d ? "#161618"                  : "#F2F2F4",
  row:          d ? "#111113"                  : "#FFFFFF",
  rowAlt:       d ? "#141416"                  : "#FAFAFA",
  rowHov:       d ? "rgba(237,28,36,0.07)"     : "rgba(237,28,36,0.04)",
  line:         d ? "rgba(255,255,255,0.07)"   : "rgba(0,0,0,0.09)",
  lineH:        d ? "rgba(255,255,255,0.04)"   : "rgba(0,0,0,0.05)",
  hi:           d ? "#F2F2F3"                  : "#18181B",
  mid:          d ? "#8A8A96"                  : "#52525B",
  lo:           d ? "#4D4D58"                  : "#A1A1AA",
  blue:         "#ED1C24",
  blueBg:       d ? "rgba(237,28,36,0.12)"     : "rgba(237,28,36,0.07)",
  blueBd:       d ? "rgba(237,28,36,0.28)"     : "rgba(237,28,36,0.20)",
  green:        d ? "#32BCAD"                  : "#1A9E90",
  greenBg:      d ? "rgba(50,188,173,0.13)"    : "rgba(50,188,173,0.09)",
  greenBd:      d ? "rgba(50,188,173,0.30)"    : "rgba(50,188,173,0.22)",
  amber:        d ? "#FFCB05"                  : "#C49A00",
  amberBg:      d ? "rgba(255,203,5,0.12)"     : "rgba(255,203,5,0.10)",
  amberBd:      d ? "rgba(255,203,5,0.28)"     : "rgba(255,203,5,0.22)",
  red:          d ? "#FF6B6B"                  : "#DC2626",
  redBg:        d ? "rgba(255,107,107,0.13)"   : "rgba(220,38,38,0.08)",
  redBd:        d ? "rgba(255,107,107,0.30)"   : "rgba(220,38,38,0.22)",
  magenta:      "#C6168D",
  magentaBg:    d ? "rgba(198,22,141,0.12)"    : "rgba(198,22,141,0.07)",
  magentaBd:    d ? "rgba(198,22,141,0.28)"    : "rgba(198,22,141,0.18)",
  inputBg:      d ? "rgba(255,255,255,0.05)"   : "#FFFFFF",
  inputBd:      d ? "rgba(255,255,255,0.09)"   : "rgba(0,0,0,0.12)",
  shadow:       d ? "0 1px 3px rgba(0,0,0,0.6),0 0 0 1px rgba(255,255,255,0.04)"
                  : "0 1px 3px rgba(0,0,0,0.07),0 0 0 1px rgba(0,0,0,0.05)",
  shadowLg:     d ? "0 16px 48px rgba(0,0,0,0.7)"   : "0 16px 48px rgba(0,0,0,0.13)",
  tipShadow:    d ? "0 8px 32px rgba(0,0,0,0.80),0 0 0 1px rgba(255,255,255,0.06)"
                  : "0 8px 32px rgba(0,0,0,0.16),0 0 0 1px rgba(0,0,0,0.06)",
});

const DISABLED_COLOR  = "#DC2626";
const DISABLED_BG     = (d) => d ? "rgba(220,38,38,0.10)" : "rgba(220,38,38,0.07)";
const DISABLED_BD     = (d) => d ? "rgba(220,38,38,0.28)" : "rgba(220,38,38,0.20)";

// BARU (permintaan user - "tracking proses pengisian pendapatan
// pengeluaran bar progress dari total kolom yang ada"): daftar pasangan
// kolom [qty, nilai] PERSIS sesuai field yg ada di Form Pendapatan &
// Form Pengeluaran (pnl_reports V1) - dipakai utk hitung berapa dari
// total "kolom"/line-item form yg SUDAH diisi (qty atau nilainya > 0)
// per branch per bulan, ditampilkan sbg progress bar di Control Center.
// Field yg murni hasil kalkulasi (grand_total_*, partner_income,
// partner_expense, subtotal_sdm_*) & field opsional non-input (label_*,
// attachments_*) SENGAJA tidak dihitung - itu bukan "kolom yg diisi
// user", tapi turunan/pelengkap.
const REVENUE_COLS = [
  "qty_sp_3gb_im3","retail_sp_3gb_im3","qty_sp_0_im3","retail_sp_0_im3",
  "qty_sp_kpk_3id","retail_sp_kpk_3id","qty_sp_3gb_3id","retail_sp_3gb_3id",
  "qty_sp_3gb_im3_2","retail_sp_3gb_im3_2","qty_sp_0_im3_2","retail_sp_0_im3_2",
  "qty_sp_kpk_3id_2","retail_sp_kpk_3id_2","qty_sp_3gb_3id_2","retail_sp_3gb_3id_2",
  "qty_vc_0_im3","retail_vc_0_im3","qty_vc_2_5gb","retail_vc_2_5gb",
  "qty_vc_3gb_30","retail_vc_3gb_30","qty_vc_3_5gb_5d","retail_vc_3_5gb_5d",
  "qty_vc_5gb_5d","retail_vc_5gb_5d","qty_vc_7gb_7d","retail_vc_7gb_7d",
  "qty_vc_fi_4gb","retail_vc_fi_4gb","qty_vc_fi_1_5gb_1d","retail_vc_fi_1_5gb_1d",
  "qty_vc_fi_3gb_1d","retail_vc_fi_3gb_1d","qty_vc_fi_5gb_2d","retail_vc_fi_5gb_2d",
  "qty_vc_fi_3gb_3d","retail_vc_fi_3gb_3d","qty_vc_fi_5gb_3d","retail_vc_fi_5gb_3d",
  "qty_vc_fi_15gb_7d","retail_vc_fi_15gb_7d","qty_vc_0_3id","retail_vc_0_3id",
  "qty_vc_0_im3_2","retail_vc_0_im3_2","qty_vc_2_5gb_2","retail_vc_2_5gb_2",
  "qty_vc_3gb_30_2","retail_vc_3gb_30_2","qty_vc_3_5gb_5d_2","retail_vc_3_5gb_5d_2",
  "qty_vc_5gb_5d_2","retail_vc_5gb_5d_2","qty_vc_7gb_7d_2","retail_vc_7gb_7d_2",
  "qty_vc_fi_4gb_2","retail_vc_fi_4gb_2","qty_vc_fi_1_5gb_1d_2","retail_vc_fi_1_5gb_1d_2",
  "qty_vc_fi_3gb_1d_2","retail_vc_fi_3gb_1d_2","qty_vc_fi_5gb_2d_2","retail_vc_fi_5gb_2d_2",
  "qty_vc_fi_3gb_3d_2","retail_vc_fi_3gb_3d_2","qty_vc_fi_5gb_3d_2","retail_vc_fi_5gb_3d_2",
  "qty_vc_fi_15gb_7d_2","retail_vc_fi_15gb_7d_2","qty_vc_0_3id_2","retail_vc_0_3id_2",
  "mobo_modal","mobo_jual","realtime_margin","back_margin","sla_fee","special_program",
  "rewards_champions","rewards_lainnya",
];
// Setiap baris [qtyCol, nilaiCol] dihitung sbg SATU "kolom"/line-item
// (diisi kalau salah satu qty ATAU nilainya > 0) - pasangan singles
// (margin/sla/dst, tanpa qty) juga diperlakukan 1 line-item.
const REVENUE_PAIRS = pairUp(REVENUE_COLS, [
  "mobo_modal","mobo_jual","realtime_margin","back_margin","sla_fee","special_program","rewards_champions","rewards_lainnya",
]);
const EXPENSE_COLS = [
  "qty_opex_gedung","price_opex_gedung","qty_opex_kendaraan","price_opex_kendaraan",
  "qty_opex_listrik","price_opex_listrik","qty_opex_air","price_opex_air",
  "qty_opex_it","price_opex_it","qty_opex_logistik","price_opex_logistik",
  "qty_opex_asuransi","price_opex_asuransi","qty_opex_lain","price_opex_lain",
  "qty_sdm_bm","price_sdm_bm","qty_sdm_admin","price_sdm_admin",
  "qty_sdm_finance","price_sdm_finance","qty_sdm_md","price_sdm_md",
  "qty_sdm_ss","price_sdm_ss","qty_sdm_ops","price_sdm_ops",
  "qty_sdm_dinas","price_sdm_dinas","qty_sdm_tm","price_sdm_tm",
  "qty_sdm_om","price_sdm_om","qty_sdm_gm","price_sdm_gm",
  "qty_sdm_hrd","price_sdm_hrd","qty_sdm_mis","price_sdm_mis",
  "qty_sdm_som","price_sdm_som","qty_sdm_finance_spv","price_sdm_finance_spv",
  "qty_sdm_finance_staff","price_sdm_finance_staff","qty_sdm_ob","price_sdm_ob",
  "qty_sdm_tss","price_sdm_tss","qty_sdm_benefit_sales","price_sdm_benefit_sales",
  "qty_sdm_benefit_nonsales","price_sdm_benefit_nonsales",
  "qty_mkt_ws","price_mkt_ws","qty_mkt_retail","price_mkt_retail",
  "qty_mkt_event","price_mkt_event","qty_mkt_starter","price_mkt_starter",
  "qty_mkt_lain_1","price_mkt_lain_1","qty_mkt_lain_2","price_mkt_lain_2",
  "qty_mkt_lain_3","price_mkt_lain_3","qty_mkt_lain_4","price_mkt_lain_4",
  "qty_mkt_lain_5","price_mkt_lain_5","qty_mkt_lain_6","price_mkt_lain_6",
  "qty_mkt_lain_7","price_mkt_lain_7","qty_mkt_lain_8","price_mkt_lain_8",
  "qty_mkt_lain_9","price_mkt_lain_9","qty_mkt_lain_10","price_mkt_lain_10",
  "qty_com_admin","price_com_admin","qty_com_bunga","price_com_bunga",
];
const EXPENSE_PAIRS = pairUp(EXPENSE_COLS, []);

// helper: susun REVENUE_COLS/EXPENSE_COLS (flat qty,nilai,qty,nilai,...)
// jadi array pasangan [qtyCol,nilaiCol] - field singles (tanpa qty) yg
// namanya ada di `singles` dianggap 1 line-item tersendiri (bukan
// dipasangkan asal 2-2).
function pairUp(cols, singles) {
  const pairs = [];
  let i = 0;
  while (i < cols.length) {
    if (singles.includes(cols[i])) { pairs.push([cols[i], null]); i += 1; continue; }
    pairs.push([cols[i], cols[i + 1]]);
    i += 2;
  }
  return pairs;
}

// Hitung berapa line-item Pendapatan/Pengeluaran yg SUDAH diisi (qty
// atau nilainya > 0) dari TOTAL line-item yg ada di form tsb, termasuk
// baris custom (sp_custom/vc_custom di revenue_data, & custom sejenis di
// expense_data kalau ada) - setiap baris custom yg sudah ditambahkan
// user otomatis dihitung "sudah diisi" di pembilang MAUPUN penyebut.
function countFilled(item, pairs, customKeys) {
  let filled = 0, total = pairs.length;
  for (const [qCol, vCol] of pairs) {
    const qv = Number(item?.[qCol]) || 0;
    const vv = vCol ? (Number(item?.[vCol]) || 0) : 0;
    if (qv !== 0 || vv !== 0) filled += 1;
  }
  for (const key of customKeys) {
    const arr = item?.revenue_data?.[key] || item?.expense_data?.[key];
    if (Array.isArray(arr) && arr.length) { filled += arr.length; total += arr.length; }
  }
  return { filled, total };
}
// V2 (pnl_reports_v2) punya skema BEDA TOTAL dari V1 (bukan kolom
// qty_sp_* dkk) - Pendapatan cuma 6 MARGIN_ROWS x 2 brand (IM3/3ID) +
// "luar template" (13 kolom partner; 9 baris DATA_PROVIDED_ROWS lain di
// row yg sama SENGAJA tidak dihitung krn itu diisi Tim SPM, bukan
// partner - sama persis alasan "spmSum" di getStatusInfo V1), dan
// Pengeluaran-nya 1 JSONB `pengeluaran_data` keyed per PENGELUARAN_CATALOG
// (23 item).
function countFilledV2Pendapatan(item) {
  let filled = 0;
  const total = MARGIN_ROWS.length * 2 + 1;
  MARGIN_ROWS.forEach((r) => {
    if ((Number(item?.[`margin_${r.id}`]) || 0) !== 0) filled += 1;
    if ((Number(item?.[`margin_${r.id}_3id`]) || 0) !== 0) filled += 1;
  });
  if ((Number(item?.luar_template_amount) || 0) !== 0) filled += 1;
  return { filled, total };
}
function countFilledV2Pengeluaran(item) {
  let filled = 0;
  const total = PENGELUARAN_CATALOG.length;
  // BUGFIX (laporan user - "status baru income saja yg ter isi"): selain
  // kolom lama `pengeluaran_data` (beku sejak fitur Depo), ikut hitung jg
  // item yg sudah ada isinya di 5 tabel baru (Depo/MC/Area/Region/Partner
  // v2) - lihat `_pengFilledItemIds` yg disiapkan di useEffect loader.
  PENGELUARAN_CATALOG.forEach((it) => {
    if ((Number(item?.pengeluaran_data?.[it.id]?.total) || 0) !== 0 || item?._pengFilledItemIds?.has(it.id)) filled += 1;
  });
  return { filled, total };
}
function getFillInfo(item, isV2) {
  if (!item) {
    const pendTotal = isV2 ? MARGIN_ROWS.length * 2 + 1 : REVENUE_PAIRS.length;
    const pengTotal = isV2 ? PENGELUARAN_CATALOG.length : EXPENSE_PAIRS.length;
    return { pendPct: 0, pendFilled: 0, pendTotal, pengPct: 0, pengFilled: 0, pengTotal };
  }
  const pend = isV2 ? countFilledV2Pendapatan(item) : countFilled(item, REVENUE_PAIRS, ["sp_custom", "vc_custom"]);
  const peng = isV2 ? countFilledV2Pengeluaran(item) : countFilled(item, EXPENSE_PAIRS, []);
  return {
    pendPct: pend.total ? Math.round((pend.filled / pend.total) * 100) : 0,
    pendFilled: pend.filled, pendTotal: pend.total,
    pengPct: peng.total ? Math.round((peng.filled / peng.total) * 100) : 0,
    pengFilled: peng.filled, pengTotal: peng.total,
  };
}

const makeLocalKey = (row, month, year) =>
  `${row.partner_name}|${row.branch_name}|${row.mpc_mp3}|${month}|${year}`;

function MonthPicker({ selected, onChange, t, d, variant = "v1" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const panelRef = useRef(null);
  const available = useMemo(() => getAvailableMonths(variant), [variant]);

  useEffect(() => {
    const h = (e) => {
      if (!ref.current?.contains(e.target) && !panelRef.current?.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const allKeys    = available.map(a => `${a.month}|${a.year}`);
  const isAll      = selected.length === available.length;
  const hiddenCnt  = available.length - selected.length;

  const toggle = (key) => {
    if (selected.includes(key)) {
      if (selected.length <= 1) return;
      onChange(selected.filter(k => k !== key));
    } else {
      onChange([...selected, key]);
    }
  };

  const selectAll   = () => onChange(allKeys);

  const dispLabel = () => {
    if (isAll) return "Semua Bulan";
    if (selected.length === 1) {
      const [m, y] = selected[0].split("|");
      return `${MONTH_SHORT[MONTHS.indexOf(m)]} ${y}`;
    }
    return `${selected.length} bulan dipilih`;
  };

  const byYear = useMemo(() => {
    const map = {};
    available.forEach(a => {
      if (!map[a.year]) map[a.year] = [];
      map[a.year].push(a);
    });
    return map;
  }, [available]);

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          display: "flex", alignItems: "center", gap: 8,
          padding: "0 14px", height: 40, borderRadius: 10,
          border: `1px solid ${!isAll ? t.blueBd : t.inputBd}`,
          background: !isAll ? t.blueBg : t.inputBg,
          cursor: "pointer", fontSize: 13, fontWeight: 600,
          color: !isAll ? t.blue : t.hi,
          transition: "all 0.15s", whiteSpace: "nowrap",
        }}
      >
        <CalendarRange size={15} style={{ flexShrink: 0 }} />
        <span>
          {dispLabel()}
          {hiddenCnt > 0 && (
            <span style={{
              marginLeft: 6, fontSize: 10, fontWeight: 700,
              background: t.amberBg, color: t.amber,
              border: `1px solid ${t.amberBd}`,
              borderRadius: 4, padding: "1px 5px",
            }}>{hiddenCnt} hidden</span>
          )}
        </span>
        <ChevronDown size={13} style={{ opacity: 0.6, marginLeft: 2 }} />
      </button>

      {open && typeof document !== "undefined" && createPortal(
        (() => {
          const rect = ref.current?.getBoundingClientRect();
          if (!rect) return null;
          const W = 340;
          let left = rect.left;
          if (left + W > window.innerWidth - 8) left = window.innerWidth - W - 8;

          return (
            <div
              ref={panelRef}
              onClick={e => e.stopPropagation()}
              style={{
                position: "fixed", top: rect.bottom + 6, left, width: W,
                background: d ? "#1A1A1D" : "#FFFFFF",
                border: `1px solid ${t.line}`, borderRadius: 14,
                boxShadow: t.shadowLg, zIndex: 99999, padding: 14,
                maxHeight: 480, overflowY: "auto",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: t.hi }}>Filter Bulan Ditampilkan</span>
                <div style={{ display: "flex", gap: 6 }}>
                  <button onClick={selectAll} style={{
                    height: 24, padding: "0 9px", borderRadius: 6, cursor: "pointer",
                    border: `1px solid ${t.blueBd}`, background: t.blueBg,
                    fontSize: 10, fontWeight: 700, color: t.blue,
                  }}>Pilih Semua</button>
                  {!isAll && (
                    <button onClick={selectAll} style={{
                      height: 24, padding: "0 9px", borderRadius: 6, cursor: "pointer",
                      border: `1px solid ${t.line}`, background: "transparent",
                      fontSize: 10, fontWeight: 600, color: t.mid,
                      display: "flex", alignItems: "center", gap: 3,
                    }}>
                      <RotateCcw size={9} />Reset
                    </button>
                  )}
                </div>
              </div>

              {Object.entries(byYear).map(([year, months]) => (
                <div key={year} style={{ marginBottom: 14 }}>
                  <div style={{
                    fontSize: 10, fontWeight: 700, letterSpacing: "0.10em",
                    textTransform: "uppercase", color: t.mid,
                    marginBottom: 7, paddingBottom: 5,
                    borderBottom: `1px solid ${t.line}`,
                    display: "flex", alignItems: "center", justifyContent: "space-between",
                  }}>
                    <span>{year}</span>
                    <button
                      onClick={() => {
                        const yearKeys = months.map(m => `${m.month}|${m.year}`);
                        const allYearSel = yearKeys.every(k => selected.includes(k));
                        if (allYearSel) {
                          const remaining = selected.filter(k => !yearKeys.includes(k));
                          if (remaining.length > 0) onChange(remaining);
                        } else {
                          const merged = [...new Set([...selected, ...yearKeys])];
                          onChange(merged);
                        }
                      }}
                      style={{
                        fontSize: 9, fontWeight: 600, color: t.lo, background: "none",
                        border: "none", cursor: "pointer", textTransform: "uppercase",
                        letterSpacing: "0.06em",
                      }}
                    >
                      {months.every(m => selected.includes(`${m.month}|${m.year}`)) ? "Hapus" : "Pilih"} semua
                    </button>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 5 }}>
                    {months.map(({ month, year: y }) => {
                      const key   = `${month}|${y}`;
                      const isSel = selected.includes(key);
                      return (
                        <button
                          key={key}
                          onClick={() => toggle(key)}
                          style={{
                            padding: "7px 4px", borderRadius: 7,
                            border: `1px solid ${isSel ? t.blueBd : t.line}`,
                            background: isSel ? t.blueBg : "transparent",
                            color: isSel ? t.blue : t.mid,
                            fontSize: 11, fontWeight: isSel ? 700 : 500,
                            cursor: "pointer", transition: "all 0.1s",
                            display: "flex", flexDirection: "column",
                            alignItems: "center", gap: 2, position: "relative",
                          }}
                        >
                          <span>{MONTH_SHORT[MONTHS.indexOf(month)]}</span>
                          {!isSel && (
                            <EyeOff size={8} style={{ position: "absolute", top: 3, right: 3, opacity: 0.35, color: t.lo }} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div style={{
                paddingTop: 9, borderTop: `1px solid ${t.line}`,
                display: "flex", alignItems: "center", justifyContent: "space-between",
              }}>
                <span style={{ fontSize: 11, color: t.mid }}>
                  <strong style={{ color: t.hi }}>{selected.length}</strong> dari {available.length} bulan
                </span>
                <button
                  onClick={() => setOpen(false)}
                  style={{
                    fontSize: 11, fontWeight: 600, color: t.blue,
                    background: t.blueBg, border: `1px solid ${t.blueBd}`,
                    borderRadius: 7, padding: "4px 12px", cursor: "pointer",
                  }}
                >Selesai</button>
              </div>
            </div>
          );
        })(),
        document.body
      )}
    </div>
  );
}

function StatusCell({ statusInfo, t, d, dbDisabled, saving, onClick, onToggleDisabled, userRole, v2 }) {
  const { status, notes, updatedAt, fillInfo } = statusInfo || { status: "EMPTY", notes: null, updatedAt: null, fillInfo: null };
  // BARU - progress bar "kolom terisi": tidak ditampilkan kalau sel
  // Dinonaktifkan (dbDisabled, bar ga relevan) atau belum ada data sama
  // sekali (fillInfo null, mis. V2 blm sempat dihitung).
  const showFillBar = !dbDisabled && fillInfo && (fillInfo.pendTotal > 0 || fillInfo.pengTotal > 0);
  const fillBarColor = (pct) => (pct >= 100 ? "#32BCAD" : pct > 0 ? "#2DA8C9" : (d ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.08)"));
  const [tip, setTip] = useState(null);
  const btnRef        = useRef(null);
  // V2 (pnl_reports_v2): fitur nonaktifkan bulan TIDAK dipakai - tabel
  // pnl_disabled_months milik V1, jangan sampai V2 ikut mengubahnya.
  const canDisable = !v2 && userRole === "spm_sumatera";

  const fmt = (iso) => {
    if (!iso) return null;
    try { return new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }); }
    catch { return null; }
  };

  const hasNotes = Boolean(notes?.trim());

  const getConfig = () => {
    if (dbDisabled) return {
      bg:          DISABLED_BG(d),
      borderColor: DISABLED_BD(d),
      icon: saving
        ? <div style={{ width:12,height:12,borderRadius:"50%",border:"2px solid transparent",borderTopColor:DISABLED_COLOR,animation:"cc-spin 0.8s linear infinite" }}/>
        : <XCircle size={16} style={{ color: DISABLED_COLOR }} />,
      label: "Dinonaktifkan",
    };
    if (status === "FINALIZED") {
      const hasPendapatan = notes?.includes("pendapatan:final");
      const hasPengeluaran = notes?.includes("pengeluaran:final");
      const bothFinal = v2 || (hasPendapatan && hasPengeluaran);
      return {
        bg:          `rgba(50,188,173,${d?0.15:0.10})`,
        borderColor: `rgba(50,188,173,${d?0.35:0.25})`,
        icon: bothFinal
          ? <CheckCircle2 size={17} style={{ color:"#32BCAD" }}/>
          : (
            <div style={{
              width: 17, height: 17, borderRadius: "50%",
              background: "#32BCAD",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 10, fontWeight: 800, color: "#fff", lineHeight: 1,
              flexShrink: 0,
            }}>1</div>
          ),
        label: v2 ? "Lengkap" : "Finalized",
      };
    }
    if (status === "DRAFT") return {
      bg:          `rgba(255,203,5,${d?0.14:0.10})`,
      borderColor: `rgba(255,203,5,${d?0.35:0.25})`,
      icon:        <div style={{ width:9,height:9,borderRadius:"50%",background:"#FFCB05",boxShadow:"0 0 5px rgba(255,203,5,0.6)" }}/>,
      label:       v2 ? "Sebagian" : "Draft",
    };
    return { bg:"transparent", borderColor:"transparent", icon:<Circle size={15} style={{ color:t.lo,opacity:0.4 }}/>, label:"Kosong" };
  };
  const c = getConfig();

  const showTip = () => {
    const rect = btnRef.current?.getBoundingClientRect();
    if (rect) setTip({ x: rect.left + rect.width/2, y: rect.top });
  };
  const hideTip = () => setTip(null);

  const TOOLTIP_W = 240;
  const tooltipEl = tip && typeof document !== "undefined" && createPortal(
    (() => {
      const approxH = dbDisabled ? 88 : (hasNotes ? 150 : 94) + (showFillBar ? 64 : 0);
      const above   = tip.y > approxH + 12;
      const top     = above ? tip.y - approxH - 10 : tip.y + 40 + 6;
      let left      = tip.x - TOOLTIP_W/2;
      left = Math.max(8, Math.min(left, window.innerWidth - TOOLTIP_W - 8));
      const arrowL  = tip.x - left - 6;
      const bdColor = dbDisabled
        ? DISABLED_BD(d)
        : status === "FINALIZED" ? "rgba(50,188,173,0.35)"
        : status === "DRAFT"     ? "rgba(255,203,5,0.35)"
        : t.line;

      return (
        <div style={{ position:"fixed",top,left,width:TOOLTIP_W,background:d?"#1A1A1D":"#FFFFFF",border:`1px solid ${bdColor}`,borderRadius:10,boxShadow:t.tipShadow,padding:"10px 13px",zIndex:99999,pointerEvents:"none" }}>
          {above
            ? <div style={{ position:"absolute",top:"100%",left:Math.max(6,Math.min(arrowL,TOOLTIP_W-18)),width:0,height:0,borderLeft:"6px solid transparent",borderRight:"6px solid transparent",borderTop:`6px solid ${d?"#1A1A1D":"#FFFFFF"}` }}/>
            : <div style={{ position:"absolute",bottom:"100%",left:Math.max(6,Math.min(arrowL,TOOLTIP_W-18)),width:0,height:0,borderLeft:"6px solid transparent",borderRight:"6px solid transparent",borderBottom:`6px solid ${d?"#1A1A1D":"#FFFFFF"}` }}/>
          }
          {dbDisabled ? (
            <>
              <div style={{ display:"flex",alignItems:"center",gap:6,marginBottom:6 }}>
                <div style={{ display:"inline-flex",alignItems:"center",gap:5,padding:"2px 8px",borderRadius:5,background:DISABLED_BG(d),border:`1px solid ${DISABLED_BD(d)}` }}>
                  <XCircle size={9} style={{ color:DISABLED_COLOR }}/>
                  <span style={{ fontSize:10,fontWeight:700,letterSpacing:"0.06em",textTransform:"uppercase",color:DISABLED_COLOR }}>Dinonaktifkan</span>
                </div>
              </div>
              <div style={{ fontSize:11,color:t.lo,lineHeight:1.5,fontStyle:"italic" }}>Bulan ini dikecualikan dari kalkulasi progress untuk branch ini.</div>
              <div style={{ marginTop:7,paddingTop:7,borderTop:`1px solid ${t.line}`,fontSize:10.5,color:t.mid,display:"flex",alignItems:"center",gap:4 }}>
                {canDisable ? (
                  <><RotateCcw size={9}/> Klik kanan → aktifkan kembali</>
                ) : (
                  <><AlertCircle size={9}/> Hanya SPM Sumatera yang dapat mengubah status</>
                )}
              </div>
            </>
          ) : (
            <>
              <div style={{ display:"flex",alignItems:"center",gap:6,marginBottom:hasNotes?8:4 }}>
                {status !== "EMPTY" ? (
                  <div style={{ display:"inline-flex",alignItems:"center",gap:5,padding:"2px 8px",borderRadius:5,background:status==="FINALIZED"?"rgba(50,188,173,0.15)":"rgba(255,203,5,0.15)",border:`1px solid ${status==="FINALIZED"?"rgba(50,188,173,0.35)":"rgba(255,203,5,0.35)"}` }}>
                    {status==="FINALIZED"?<CheckCircle2 size={10} style={{ color:"#32BCAD" }}/>:<div style={{ width:6,height:6,borderRadius:"50%",background:"#FFCB05" }}/>}
                    <span style={{ fontSize:10,fontWeight:700,letterSpacing:"0.06em",textTransform:"uppercase",color:status==="FINALIZED"?"#32BCAD":"#C49A00" }}>{c.label}</span>
                  </div>
                ) : (
                  <span style={{ fontSize:10,fontWeight:700,letterSpacing:"0.06em",textTransform:"uppercase",color:t.lo }}>Kosong</span>
                )}
                {updatedAt && <span style={{ fontSize:10,color:t.lo,marginLeft:"auto" }}>{fmt(updatedAt)}</span>}
              </div>
              {showFillBar && (
                <div style={{ display:"flex", flexDirection:"column", gap:5, marginBottom:8 }}>
                  {[
                    { label:"Pendapatan", pct:fillInfo.pendPct, filled:fillInfo.pendFilled, total:fillInfo.pendTotal },
                    { label:"Pengeluaran", pct:fillInfo.pengPct, filled:fillInfo.pengFilled, total:fillInfo.pengTotal },
                  ].map(r => (
                    <div key={r.label}>
                      <div style={{ display:"flex", justifyContent:"space-between", fontSize:10, color:t.mid, marginBottom:2 }}>
                        <span>{r.label}</span>
                        <span style={{ fontWeight:700, color:t.hi }}>{r.pct}% <span style={{ fontWeight:400, color:t.lo }}>({r.filled}/{r.total} kolom)</span></span>
                      </div>
                      <div style={{ height:4, borderRadius:2, background:d?"rgba(255,255,255,0.08)":"rgba(0,0,0,0.06)", overflow:"hidden" }}>
                        <div style={{ height:"100%", width:`${Math.min(100,r.pct)}%`, borderRadius:2, background: fillBarColor(r.pct), transition:"width 0.2s" }}/>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {hasNotes && (
                <div style={{ fontSize:11.5,color:d?"#D0D2D8":"#374151",lineHeight:1.5,borderTop:`1px solid ${t.line}`,paddingTop:7 }}>
                  <span style={{ fontSize:10,fontWeight:600,letterSpacing:"0.06em",textTransform:"uppercase",color:t.mid,display:"block",marginBottom:4 }}>Keterangan</span>
                  {notes}
                </div>
              )}
              {!hasNotes && status !== "EMPTY" && <div style={{ fontSize:10.5,color:t.lo,fontStyle:"italic" }}>Tidak ada keterangan tambahan</div>}
              <div style={{ marginTop:7,paddingTop:7,borderTop:`1px solid ${t.line}`,fontSize:10.5,color:t.lo,display:"flex",alignItems:"center",gap:4 }}>
                {v2 ? (
                  <>Klik untuk membuka laporan</>
                ) : canDisable ? (
                  <><XCircle size={9}/> Klik kanan → nonaktifkan bulan ini</>
                ) : (
                  <><AlertCircle size={9}/> Hanya SPM Sumatera yang dapat mengubah status</>
                )}
              </div>
            </>
          )}
        </div>
      );
    })(),
    document.body
  );

  return (
    <>
      <div style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:3 }}>
        <button
          ref={btnRef}
          onClick={e => { if (!dbDisabled && !saving) { e.stopPropagation(); onClick(e); } }}
          onContextMenu={e => {
            e.preventDefault();
            e.stopPropagation();
            hideTip();
            if (canDisable && !saving) {
              onToggleDisabled();
            }
          }}
          onMouseEnter={showTip}
          onMouseLeave={hideTip}
          onFocus={showTip}
          onBlur={hideTip}
          style={{
            width:34,height:34,borderRadius:8,flexShrink:0,
            display:"flex",alignItems:"center",justifyContent:"center",
            backgroundColor: c.bg,
            backgroundImage: dbDisabled
              ? "repeating-linear-gradient(135deg,rgba(220,38,38,0.06) 0px,rgba(220,38,38,0.06) 1.5px,transparent 1.5px,transparent 8px)"
              : "none",
            border:`1px solid ${c.borderColor}`,
            cursor:dbDisabled?"not-allowed":saving?"wait":"pointer",
            transition:"opacity 0.12s",
            opacity: dbDisabled ? 0.70 : 1,
            position:"relative",
          }}
        >
          {c.icon}
          {!v2 && !dbDisabled && hasNotes && status !== "EMPTY" && (
            <div style={{ position:"absolute",top:3,right:3,width:6,height:6,borderRadius:"50%",background:status==="FINALIZED"?"#32BCAD":"#FFCB05",border:`1.5px solid ${d?"#1A1A1D":"#FFFFFF"}`,boxShadow:`0 0 4px ${status==="FINALIZED"?"rgba(50,188,173,0.7)":"rgba(255,203,5,0.7)"}` }}/>
          )}
        </button>
        {/* BARU - 2 bar tipis (Pendapatan di atas, Pengeluaran di bawah)
            selebar ikon status, teal makin penuh makin solid - ringkasan
            visual "proses pengisian" langsung di grid tanpa perlu hover. */}
        {showFillBar && (
          <div style={{ width:30, display:"flex", flexDirection:"column", gap:2 }} title={`Pendapatan ${fillInfo.pendPct}% · Pengeluaran ${fillInfo.pengPct}%`}>
            <div style={{ height:3, borderRadius:1.5, background:d?"rgba(255,255,255,0.08)":"rgba(0,0,0,0.06)", overflow:"hidden" }}>
              <div style={{ height:"100%", width:`${Math.min(100,fillInfo.pendPct)}%`, borderRadius:1.5, background:fillBarColor(fillInfo.pendPct), transition:"width 0.2s" }}/>
            </div>
            <div style={{ height:3, borderRadius:1.5, background:d?"rgba(255,255,255,0.08)":"rgba(0,0,0,0.06)", overflow:"hidden" }}>
              <div style={{ height:"100%", width:`${Math.min(100,fillInfo.pengPct)}%`, borderRadius:1.5, background:fillBarColor(fillInfo.pengPct), transition:"width 0.2s" }}/>
            </div>
          </div>
        )}
      </div>
      {tooltipEl}
      <style>{`@keyframes cc-spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}`}</style>
    </>
  );
}

function ConfirmDisableModal({ payload, onConfirm, onCancel, t, d }) {
  if (!payload) return null;
  const { row, month, year, isCurrentlyDisabled } = payload;
  const isDark = d;
  const accentColor = isCurrentlyDisabled ? "#32BCAD" : "#DC2626";
  const accentBg = isCurrentlyDisabled ? t.greenBg : "rgba(220,38,38,0.08)";

  return createPortal(
    <div
      style={{
        position:"fixed", inset:0, zIndex: 999999,
        background: isDark ? "rgba(0,0,0,0.8)" : "rgba(15, 23, 42, 0.45)",
        display:"flex", alignItems:"center", justifyContent:"center",
        backdropFilter:"blur(8px)", transition: "all 0.2s"
      }}
      onClick={onCancel}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          background: isDark ? "#1E1E22" : "#FFFFFF",
          border: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.05)"}`,
          borderRadius: 20, boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.5)",
          padding: 0, maxWidth: 420, width: "95%", overflow: "hidden"
        }}
      >
        <div style={{ height: 6, background: accentColor }} />
        <div style={{ padding: "32px 32px 24px 32px" }}>
          <div style={{
            width: 56, height: 56, borderRadius: 16,
            background: accentBg, display: "flex",
            alignItems: "center", justifyContent: "center",
            marginBottom: 20, margin: "0 auto 20px auto"
          }}>
            {isCurrentlyDisabled
              ? <RotateCcw size={28} style={{ color: accentColor }} />
              : <XCircle size={28} style={{ color: accentColor }} />
            }
          </div>
          <div style={{ textAlign: "center" }}>
            <h3 style={{ fontSize: 20, fontWeight: 800, color: t.hi, marginBottom: 8, letterSpacing: "-0.02em" }}>
              {isCurrentlyDisabled ? "Aktifkan Laporan?" : "Nonaktifkan Laporan?"}
            </h3>
            <p style={{ fontSize: 14, color: t.mid, lineHeight: 1.5 }}>
              Anda akan mengubah status operasional untuk branch:
            </p>
            <div style={{
              marginTop: 16, padding: "12px", borderRadius: 12,
              background: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
              border: `1px solid ${t.line}`
            }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: t.hi }}>{row.branch_name}</div>
              <div style={{ fontSize: 12, color: t.lo, marginTop: 4, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                {row.partner_name} • {month} {year}
              </div>
            </div>
          </div>
          <div style={{
            marginTop: 24, fontSize: 13, color: t.mid,
            textAlign: "center", lineHeight: 1.6, padding: "0 10px"
          }}>
            {isCurrentlyDisabled
              ? "Data akan kembali dihitung dalam akumulasi progress pencapaian tahunan."
              : "Branch ini akan diabaikan (X) dari perhitungan progress karena sedang tidak beroperasi pada periode ini."
            }
          </div>
        </div>
        <div style={{
          padding: "0 32px 32px 32px", display: "grid",
          gridTemplateColumns: "1fr 1fr", gap: 12
        }}>
          <button
            onClick={onCancel}
            style={{
              padding: "12px", borderRadius: 12, fontSize: 14, fontWeight: 600,
              border: `1px solid ${t.line}`, background: "transparent",
              color: t.mid, cursor: "pointer", transition: "all 0.2s"
            }}
          >
            Batal
          </button>
          <button
            onClick={onConfirm}
            style={{
              padding: "12px", borderRadius: 12, fontSize: 14, fontWeight: 700,
              border: "none", cursor: "pointer", color: "#FFFFFF",
              background: accentColor,
              boxShadow: `0 4px 12px ${isCurrentlyDisabled ? "rgba(50,188,173,0.3)" : "rgba(220,38,38,0.3)"}`
            }}
          >
            {isCurrentlyDisabled ? "Ya, Aktifkan" : "Ya, Nonaktifkan"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default function PNLControlCenter({
  theme, masterData, activeYear, activeMonth,
  onOpenBranch, userRole,
  // variant "v2" = MPX P&L Report V2: tampilan SAMA PERSIS, tapi datanya
  // dari tabel pnl_reports_v2 (permintaan user: "buat ketiga menu ini juga
  // sama persis di v2 nya"). V2 belum punya alur finalisasi, jadi status
  // sel diturunkan dari isian form: Lengkap = Form Pendapatan (bagian
  // partner) & Form Pengeluaran sudah diisi, Sebagian = baru salah satu.
  variant = "v1",
}) {
  const isV2 = variant === "v2";
  const d = theme === "dark";
  const t = tk(d);

  const availableMonths = useMemo(() => getAvailableMonths(variant), [variant]);
  const allKeys         = useMemo(() => availableMonths.map(a => `${a.month}|${a.year}`), [availableMonths]);

  const [selectedKeys, setSelectedKeys] = useState(() => allKeys);

  useEffect(() => {
    setSelectedKeys(allKeys);
  }, [allKeys.join(",")]);

  // BARU (permintaan user - "bisa pilih bulan mana yang ingin di
  // track"): bulan yg di-export sebagai gambar TIDAK HARUS sama dgn
  // bulan yg lagi ditampilkan di tabel (selectedKeys/visibleCols) -
  // dikasih MonthPicker SENDIRI (exportSelectedKeys) khusus utk Export
  // Gambar, defaultnya ngikutin selectedKeys tabel tapi bisa diubah
  // independen tanpa mengubah tampilan tabel.
  const [exportSelectedKeys, setExportSelectedKeys] = useState(() => allKeys);
  useEffect(() => {
    setExportSelectedKeys(allKeys);
  }, [allKeys.join(",")]);
  const exportVisibleCols = useMemo(() => {
    return availableMonths.filter(a => exportSelectedKeys.includes(`${a.month}|${a.year}`));
  }, [availableMonths, exportSelectedKeys]);

  const visibleCols = useMemo(() => {
    return availableMonths.filter(a => selectedKeys.includes(`${a.month}|${a.year}`));
  }, [availableMonths, selectedKeys]);

  const [dbDisabledMap,  setDbDisabledMap]  = useState(new Map());
  const [localDisabled,  setLocalDisabled]  = useState(new Set());
  const [savingKeys,     setSavingKeys]     = useState(new Set());
  const [confirmModal,   setConfirmModal]   = useState(null);

  const [statusMap, setStatusMap] = useState({});
  const [loading,   setLoading]   = useState(true);

  // BARU (permintaan user - "sediakan export gambar untuk saya share
  // progress pengisian ini"): capture node TERSEMBUNYI (lihat JSX di
  // bawah, exportCaptureRef) - dirender off-screen, bukan screenshot UI
  // tabel langsung (yg ada sticky header/scroll horizontal jadi ga rapi
  // kalau di-html2canvas) - isinya ringkasan sendiri yg dirancang utk
  // dibagikan (kartu ringkasan + progress bar + daftar branch).
  const exportCaptureRef = useRef(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [search,     setSearch]     = useState("");
  const [sortCol,    setSortCol]    = useState("partner");
  const [sortDir,    setSortDir]    = useState("asc");
  const [fType,      setFType]      = useState([]);
  const [fPartner,   setFPartner]   = useState([]);
  const [fBranch,    setFBranch]    = useState([]);
  const [fRegion,    setFRegion]    = useState([]);
  const [fDoneCount, setFDoneCount] = useState([]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      const { data: rawData, error } = isV2
        ? await supabase.from("pnl_reports_v2").select("*").eq("year", Number(activeYear))
        : await supabase
        .from("pnl_reports")
        .select(`partner_name,branch,mpc_mp3,month,year,is_finalized,validation_notes,finalized_at,updated_at,grand_total_revenue,realtime_margin,back_margin,sla_fee,special_program,rewards_champions,revenue_data,expense_data,${REVENUE_COLS.join(",")},${EXPENSE_COLS.join(",")}`)
        .eq("year", Number(activeYear));
      // BUGFIX (laporan user via WhatsApp - "status baru income saja yg ter
      // isi" padahal Sec Expense/Pengeluaran-nya sudah diisi): sejak fitur
      // Depo dibikin, Form Pengeluaran V2 TIDAK PERNAH lagi nulis ke kolom
      // `pnl_reports_v2.pengeluaran_data` (kolom itu BEKU/frozen, lihat
      // komentar sama di PNL_SummaryV2.jsx) - datanya sekarang tersebar di
      // 5 tabel baru per level (Depo/District/Area/Region/Partner). Status
      // "_pengFilled" di atas cuma baca kolom beku itu, jadi SELALU 0 utk
      // semua data yg diisi lewat Form Pengeluaran yg sekarang (walau
      // sudah diisi beneran) - persis gejala yg dilaporkan. Fix: tarik jg
      // dari 5 tabel baru itu, tandai (partner|branch|month) mana saja yg
      // SUNGGUHAN sudah ada isinya, gabung (OR) dgn cek kolom lama (biar
      // data lama yg masih nyangkut di kolom beku ttp kehitung).
      // `pengFilledItemIds`: key (partner|branch|month|year) -> Set item id
      // yg SUNGGUHAN sudah ada isinya di 5 tabel baru - dipakai bukan cuma
      // utk status ya/tidak, tapi jg biar persentase "X/40 kolom" di
      // tooltip ikut akurat (bukan cuma indikator hijau doang tapi
      // persennya masih 0%, yg bisa bikin bingung lagi).
      const pengFilledItemIds = new Map();
      // BARU (permintaan user - "beda warna utk Draft vs Final" di export
      // gambar): status Finalisasi Pengeluaran berlaku PER AREA (lihat
      // tombol "Simpan & Finalisasi Area" di PNL_FormPengeluaranV2.jsx) -
      // baris `pnl_pengeluaran_area_v2` (partner+branch+bulan) dipakai sbg
      // representasi status finalisasi SELURUH Area itu.
      const pengFinalizedKeys = new Set();
      if (isV2) {
        const year = Number(activeYear);
        const [{ data: depoRows }, { data: depoMcRows }, { data: dseRows }, { data: mcExp }, { data: depoExp }, { data: areaExp }, { data: regionExp }, { data: partnerExp }] = await Promise.all([
          supabase.from("pnl_v2_depo").select("id, partner_name").eq("active", true),
          supabase.from("pnl_v2_depo_mc").select("depo_id, mc"),
          supabase.from("mf_dse_database").select("mc, branch").eq("is_revoked", false).not("mc", "is", null),
          supabase.from("pnl_pengeluaran_mc_v2").select("partner_name, mc, month, year, pengeluaran_data").eq("year", year),
          supabase.from("pnl_pengeluaran_depo_v2").select("depo_id, month, year, pengeluaran_data").eq("year", year),
          supabase.from("pnl_pengeluaran_area_v2").select("partner_name, branch, month, year, pengeluaran_data, is_finalized").eq("year", year),
          supabase.from("pnl_pengeluaran_region_v2").select("partner_name, region, month, year, pengeluaran_data").eq("year", year),
          supabase.from("pnl_pengeluaran_partner_v2").select("partner_name, month, year, pengeluaran_data").eq("year", year),
        ]);
        const filledIdsOf = (vals) => Object.keys(vals || {}).filter((id) => Number(vals[id]?.total) > 0 || Number(vals[id]?.qty) > 0);
        const mcToBranch = {};
        (dseRows || []).forEach((r) => { if (!mcToBranch[r.mc]) mcToBranch[r.mc] = r.branch; });
        const depoToPartner = Object.fromEntries((depoRows || []).map((d) => [d.id, d.partner_name]));
        const depoToBranch = {};
        (depoMcRows || []).forEach((r) => { if (!depoToBranch[r.depo_id] && mcToBranch[r.mc]) depoToBranch[r.depo_id] = mcToBranch[r.mc]; });
        const branchesOf = {}; // `${partner}|${region}` -> Set branch, dari masterData
        const allBranchesOf = {}; // partner -> Set branch
        (masterData || []).forEach((m) => {
          if (!m?.partner_name || !m?.branch_name) return;
          const rk = `${m.partner_name}|${m.region || ""}`;
          (branchesOf[rk] ||= new Set()).add(m.branch_name);
          (allBranchesOf[m.partner_name] ||= new Set()).add(m.branch_name);
        });
        const mark = (partner, branch, month, year2, ids) => {
          if (!partner || !branch || ids.length === 0) return;
          const key = `${partner}|${branch}|${MONTHS[Number(month) - 1]}|${year2}`;
          const set = pengFilledItemIds.get(key) || new Set();
          ids.forEach((id) => set.add(id));
          pengFilledItemIds.set(key, set);
        };
        (mcExp || []).forEach((r) => mark(r.partner_name, mcToBranch[r.mc], r.month, r.year, filledIdsOf(r.pengeluaran_data)));
        (depoExp || []).forEach((r) => mark(depoToPartner[r.depo_id], depoToBranch[r.depo_id], r.month, r.year, filledIdsOf(r.pengeluaran_data)));
        (areaExp || []).forEach((r) => {
          mark(r.partner_name, r.branch, r.month, r.year, filledIdsOf(r.pengeluaran_data));
          if (r.is_finalized) pengFinalizedKeys.add(`${r.partner_name}|${r.branch}|${MONTHS[Number(r.month) - 1]}|${r.year}`);
        });
        (regionExp || []).forEach((r) => {
          const ids = filledIdsOf(r.pengeluaran_data);
          (branchesOf[`${r.partner_name}|${r.region}`] || []).forEach((b) => mark(r.partner_name, b, r.month, r.year, ids));
        });
        (partnerExp || []).forEach((r) => {
          const ids = filledIdsOf(r.pengeluaran_data);
          (allBranchesOf[r.partner_name] || []).forEach((b) => mark(r.partner_name, b, r.month, r.year, ids));
        });
      }
      // V2: bulan disimpan sbg angka (11) -> samakan ke nama bulan ("November")
      // spt V1, dan hitung apakah tiap form sudah diisi.
      const data = (isV2 && rawData) ? rawData.map(r => {
        const inc = summarizePendapatan(r), exp = summarizePengeluaran(r.pengeluaran_data);
        const hasQty = Object.values(r.pengeluaran_data || {}).some(v => Number(v?.qty) > 0);
        const monthName = MONTHS[Number(r.month) - 1];
        const key = `${r.partner_name}|${r.branch}|${monthName}|${r.year}`;
        const newIds = pengFilledItemIds.get(key);
        return { ...r, month: monthName, _pengFilledItemIds: newIds,
          _pendFilled: (inc.totalMargin + inc.luarTemplate) !== 0,
          _pengFilled: exp.grandTotal !== 0 || hasQty || !!(newIds && newIds.size > 0),
          _pengFinalized: pengFinalizedKeys.has(key) };
      }) : rawData;
      if (!error && data) {
        const map = {};
        data.forEach(item => {
          // FIX (bug "sudah isi tapi Control Center tetap Kosong"): sisi
          // masterData (dibangun di page.jsx, lihat mapDataV2.push) selalu
          // nyetel mpc_mp3: null khusus utk entri MDI/V2 - sedangkan baris DB
          // pnl_reports_v2.mpc_mp3 ternyata "" (string kosong), BUKAN null.
          // Key di sini (dari DB) jadi selalu beda drpd key di getStatusInfo
          // (dari masterData) persis di segmen mpc_mp3 ("" vs "null" stringified
          // di template literal) - akibatnya statusMap LOOKUP SELALU MISS,
          // partner yg udah isi data tetap kebaca Kosong/EMPTY. Disamakan:
          // kedua sisi normalisasi mpc_mp3 falsy (null/undefined/"") jadi "".
          const key = `${item.partner_name}|${item.branch}|${item.mpc_mp3 || ""}|${item.month}|${item.year}`;
          map[key] = item;
        });
        setStatusMap(map);
      }
      setLoading(false);
    })();
  }, [activeYear, isV2]);

  useEffect(() => {
    if (isV2) return;
    (async () => {
      try {
        const { data, error } = await supabase
          .from("pnl_disabled_months")
          .select("partner_name,branch_name,mpc_mp3,month,year");
        if (error) {
          if (error.code === "42P01") {
            console.warn("[pnl_disabled_months] Tabel belum dibuat.");
          } else {
            console.error("[pnl_disabled_months] Load error:", error.message);
          }
          return;
        }
        const map = new Map();
        (data || []).forEach(r => {
          const key = `${r.partner_name}|${r.branch_name}|${r.mpc_mp3}|${r.month}|${r.year}`;
          map.set(key, true);
        });
        setDbDisabledMap(map);
      } catch(e) {
        console.error("[pnl_disabled_months] Exception:", e?.message);
      }
    })();
  }, []);

  useEffect(() => {
    if (isV2) return;
    let channel;
    try {
      channel = supabase
        .channel("cc_disabled_months_all")
        .on("postgres_changes",
          { event: "*", schema: "public", table: "pnl_disabled_months" },
          (payload) => {
            const { eventType, new: n, old: o } = payload;
            setDbDisabledMap(prev => {
              const next = new Map(prev);
              if (eventType === "INSERT" && n) {
                const key = `${n.partner_name}|${n.branch_name}|${n.mpc_mp3}|${n.month}|${n.year}`;
                next.set(key, true);
                setLocalDisabled(p => { const s = new Set(p); s.delete(key); return s; });
              } else if (eventType === "DELETE" && o) {
                const key = `${o.partner_name}|${o.branch_name}|${o.mpc_mp3}|${o.month}|${o.year}`;
                next.delete(key);
                setLocalDisabled(p => { const s = new Set(p); s.delete(key); return s; });
              }
              return next;
            });
          }
        )
        .subscribe((status, err) => {
          if (err) console.warn("[pnl_disabled_months] Realtime:", err?.message);
        });
    } catch(e) {
      console.warn("[pnl_disabled_months] Realtime setup failed:", e?.message);
    }
    return () => { if (channel) supabase.removeChannel(channel); };
  }, []);

  const isDbDisabled = useCallback((row, month, year) => {
    const key = `${row.partner_name}|${row.branch_name}|${row.mpc_mp3}|${month}|${year}`;
    return localDisabled.has(key) || dbDisabledMap.has(key);
  }, [localDisabled, dbDisabledMap]);

  const isSaving = useCallback((row, month, year) => {
    const key = `${row.partner_name}|${row.branch_name}|${row.mpc_mp3}|${month}|${year}`;
    return savingKeys.has(key);
  }, [savingKeys]);

  const handleToggleDisabled = useCallback((row, month, year) => {
    if (isV2 || userRole !== "spm_sumatera") return;
    const key = `${row.partner_name}|${row.branch_name}|${row.mpc_mp3}|${month}|${year}`;
    const isCurrentlyDisabled = localDisabled.has(key) || dbDisabledMap.has(key);
    setConfirmModal({ row, month, year, isCurrentlyDisabled, key });
  }, [userRole, localDisabled, dbDisabledMap]);

  const handleConfirmDisable = useCallback(async () => {
    if (!confirmModal) return;
    const { row, month, year, isCurrentlyDisabled, key } = confirmModal;
    setConfirmModal(null);
    const yearNum = Number(year);
    setSavingKeys(prev => new Set([...prev, key]));
    if (isCurrentlyDisabled) {
      setLocalDisabled(prev => { const n = new Set(prev); n.delete(key); return n; });
      setDbDisabledMap(prev => { const n = new Map(prev); n.delete(key); return n; });
    } else {
      setLocalDisabled(prev => new Set([...prev, key]));
    }
    if (isCurrentlyDisabled) {
      const { error } = await supabase
        .from("pnl_disabled_months")
        .delete()
        .eq("partner_name", row.partner_name)
        .eq("branch_name",  row.branch_name)
        .eq("mpc_mp3",      row.mpc_mp3)
        .eq("month",        month)
        .eq("year",         yearNum);
      if (error) {
        console.error("Re-enable failed:", error);
        setDbDisabledMap(prev => { const n = new Map(prev); n.set(key, true); return n; });
        setLocalDisabled(prev => { const n = new Set(prev); n.delete(key); return n; });
      }
    } else {
      const { data: upserted, error } = await supabase
        .from("pnl_disabled_months")
        .upsert({
          partner_name: row.partner_name,
          branch_name:  row.branch_name,
          mpc_mp3:      row.mpc_mp3,
          month,
          year:         yearNum,
        }, { onConflict: "partner_name,branch_name,mpc_mp3,month,year" })
        .select();
      if (error) {
        console.error("Disable failed:", error);
        setLocalDisabled(prev => { const n = new Set(prev); n.delete(key); return n; });
      } else {
        setLocalDisabled(prev => { const n = new Set(prev); n.delete(key); return n; });
        setDbDisabledMap(prev => { const n = new Map(prev); n.set(key, true); return n; });
      }
    }
    setSavingKeys(prev => { const n = new Set(prev); n.delete(key); return n; });
  }, [confirmModal]);

  // BARU (permintaan user - "tracking proses pengisian pendapatan
  // pengeluaran bar progress dari total kolom yang ada"): `fillInfo`
  // (pendPct/pengPct dkk, lihat getFillInfo) SELALU disertakan di tiap
  // return getStatusInfo - dipakai StatusCell utk gambar progress bar,
  // independen dari status EMPTY/DRAFT/FINALIZED (sel EMPTY pun bisa
  // punya fillInfo >0% kalau partner baru mulai isi tapi belum lolos
  // heuristik "SPM-only" di bawah).
  const getStatusInfo = useCallback((row, month, year) => {
    const key  = `${row.partner_name}|${row.branch_name}|${row.mpc_mp3 || ""}|${month}|${year}`;
    const item = statusMap[key];
    const fillInfo = getFillInfo(item, isV2);
    if (!item) return { status: "EMPTY", notes: null, updatedAt: null, fillInfo, pendFilled: false, pengFilled: false, pendFinalized: false, pengFinalized: false };

    if (isV2) {
      const { _pendFilled: p, _pengFilled: e } = item;
      if (!p && !e) return { status: "EMPTY", notes: null, updatedAt: null, fillInfo, pendFilled: false, pengFilled: false, pendFinalized: false, pengFinalized: false };
      // BARU (permintaan user - "pastikan yang belum difinalisasi di
      // Control Center ditandai dengan baik, simpan sebelumnya belum
      // menandai sebagai final, hanya menggunakan button ini"): status
      // Finalisasi SUNGGUHAN (bukan cuma "ada isi") - Pendapatan dari
      // kolom is_finalized pnl_reports_v2 (baris `item` ini sendiri),
      // Pengeluaran dari status finalisasi Area (`_pengFinalized`,
      // ditandai lewat tombol "Simpan & Finalisasi Area"). SEBELUMNYA
      // status "FINALIZED" di Control Center cuma dicek dari "kedua form
      // sudah ADA ISINYA" (p && e) - BUG: itu artinya data yg cuma
      // "Simpan Draft" (belum pernah diklik tombol Finalisasi sama
      // sekali) tetap kelihatan "FINALIZED" di Control Center, padahal
      // user belum menekan tombol finalisasi apapun. Sekarang "FINALIZED"
      // HANYA kalau kedua form benar2 sudah di-Finalisasi lewat
      // tombolnya - kalau cuma ada isi (Draft) ttp ditandai "DRAFT"
      // walau datanya sudah lengkap.
      const pendFinalized = !!item.is_finalized;
      const pengFinalized = !!item._pengFinalized;
      const bothFinalized = p && e && pendFinalized && pengFinalized;
      return {
        status:    bothFinalized ? "FINALIZED" : "DRAFT",
        notes:     bothFinalized
          ? "Form Pendapatan & Form Pengeluaran sudah di-Finalisasi."
          : p && e
            ? "Form Pendapatan & Form Pengeluaran sudah diisi, tapi belum di-Finalisasi."
            : p
              ? (pendFinalized ? "Form Pendapatan sudah di-Finalisasi, Form Pengeluaran belum diisi." : "Baru Form Pendapatan yang diisi (belum Finalisasi).")
              : (pengFinalized ? "Form Pengeluaran sudah di-Finalisasi, Form Pendapatan belum diisi." : "Baru Form Pengeluaran yang diisi (belum Finalisasi)."),
        updatedAt: item.updated_at || null,
        fillInfo,
        pendFilled: !!p, pengFilled: !!e,
        pendFinalized, pengFinalized,
      };
    }

    // Jika laporan belum final dan SATU-SATUNYA data yang terisi adalah field
    // yang diisi otomatis Tim SPM (Realtime/Back Margin, SLA, Tactical Program,
    // Champions), maka partner belum mengisi apa pun -> jangan tandai Draft.
    if (!item.is_finalized) {
      const spmSum =
        (Number(item.realtime_margin)  || 0) +
        (Number(item.back_margin)      || 0) +
        (Number(item.sla_fee)          || 0) +
        (Number(item.special_program)  || 0) +
        (Number(item.rewards_champions)|| 0);
      const gtr = Number(item.grand_total_revenue) || 0;
      const partnerPortion = gtr - spmSum;

      // Januari & Februari: pada dua bulan ini data partner sempat diisi manual,
      // jadi JANGAN berlakukan aturan umum "SPM-only -> EMPTY" — biarkan tetap
      // Draft meski terlihat seperti hanya isian SPM. Pengecualian: bila yang
      // terisi MURNI Sales Fee + Hadiah Champions (tanpa kontribusi partner sama
      // sekali, partnerPortion = 0) maka tetap dianggap belum diisi (EMPTY).
      if (month === "Januari" || month === "Februari") {
        if (Math.abs(partnerPortion) < 1) {
          return { status: "EMPTY", notes: null, updatedAt: null, fillInfo, pendFilled: false, pengFilled: false, pendFinalized: false, pengFinalized: false };
        }
      }
      // Bulan lain: hanya anggap "SPM-only" bila total revenue tidak negatif
      // (nilai negatif = sudah ada input partner, jangan disembunyikan) dan
      // kontribusi partner ≤ 0.
      else if (gtr >= 0 && partnerPortion <= 0) {
        return { status: "EMPTY", notes: null, updatedAt: null, fillInfo, pendFilled: false, pengFilled: false, pendFinalized: false, pengFinalized: false };
      }
    }

    return {
      status:    item.is_finalized ? "FINALIZED" : "DRAFT",
      notes:     item.validation_notes || null,
      updatedAt: item.finalized_at || item.updated_at || null,
      fillInfo,
      // BARU (permintaan user - export gambar format tabel centang
      // Income/Expense per bulan): V1 cuma 1 baris gabungan utk
      // Pendapatan+Pengeluaran, jadi cek Income/Expense-nya dipisah lewat
      // pendekatan terbaik yg ada - "ada isi apapun" dari status di atas
      // dipakai utk kedua kolom (tidak sedetail V2 yg beneran pisah 2
      // sumber data).
      pendFilled: true, pengFilled: true,
      pendFinalized: !!item.is_finalized, pengFinalized: !!item.is_finalized,
    };
  }, [statusMap, isV2]);

  const clearFilters = () => { setSearch(""); setFType([]); setFRegion([]); setFPartner([]); setFBranch([]); setFDoneCount([]); };
  const hasFilter = Boolean(search || fType.length || fRegion.length || fPartner.length || fBranch.length || fDoneCount.length);

  // ── allRows: rangeStatuses/rangeDisabledMask dari availableMonths (semua bulan)
  //            visRange* dari visibleCols (bulan yang dipilih MonthPicker) ─────
  const allRows = useMemo(() =>
    masterData.map(row => {
      // rangeStatuses/rangeDisabledMask → semua availableMonths (untuk filter fDoneCount)
      const rangeStatuses     = availableMonths.map(a => getStatusInfo(row, a.month, a.year).status);
      const rangeDisabledMask = availableMonths.map(a => isDbDisabled(row, a.month, a.year));
      // vis* → hanya visibleCols (kolom tabel yang ditampilkan)
      const visStatusInfos    = visibleCols.map(a => getStatusInfo(row, a.month, a.year));
      const visDisabledMask   = visibleCols.map(a => isDbDisabled(row, a.month, a.year));
      const visSavingMask     = visibleCols.map(a => isSaving(row, a.month, a.year));
      // visRange* → STATUS di visibleCols → dipakai summary cards, progress bar, kolom Selesai
      const visRangeStatuses     = visibleCols.map(a => getStatusInfo(row, a.month, a.year).status);
      const visRangeDisabledMask = visibleCols.map(a => isDbDisabled(row, a.month, a.year));
      return { ...row, rangeStatuses, rangeDisabledMask, visStatusInfos, visDisabledMask, visSavingMask, visRangeStatuses, visRangeDisabledMask };
    }),
  [masterData, statusMap, dbDisabledMap, localDisabled, savingKeys, visibleCols, availableMonths, getStatusInfo, isDbDisabled, isSaving]);

  const typeOptions    = useMemo(() => [...new Set(masterData.map(r => r.mpc_mp3).filter(Boolean))].sort().map(v => ({ value:v, label:v })), [masterData]);
  const partnerOptions = useMemo(() => {
    let l = fType.length ? masterData.filter(r => fType.includes(r.mpc_mp3)) : masterData;
    return [...new Set(l.map(r => r.partner_name).filter(Boolean))].sort().map(v => ({ value:v, label:v }));
  }, [masterData, fType]);
  const branchOptions  = useMemo(() => {
    let l = masterData;
    if (fType.length)    l = l.filter(r => fType.includes(r.mpc_mp3));
    if (fPartner.length) l = l.filter(r => fPartner.includes(r.partner_name));
    return [...new Set(l.map(r => r.branch_name).filter(Boolean))].sort().map(v => ({ value:v, label:v }));
  }, [masterData, fType, fPartner]);
  const regionOptions  = useMemo(() => [...new Set(masterData.map(r => r.region).filter(Boolean))].sort().map(v => ({ value:v, label:v })), [masterData]);
  const doneCountOptions = useMemo(() => {
    const counts = [...new Set(allRows.map(r =>
      r.rangeStatuses.filter((s,i) => s==="FINALIZED" && !r.rangeDisabledMask[i]).length
    ))].sort((a,b) => a-b);
    return counts.map(c => ({ value:c, label:String(c) }));
  }, [allRows]);

  const rows = useMemo(() => {
    let list = allRows;
    if (search.trim()) {
      const s = search.toLowerCase();
      list = list.filter(r =>
        r.partner_name?.toLowerCase().includes(s) ||
        r.branch_name?.toLowerCase().includes(s)  ||
        r.mpc_mp3?.toLowerCase().includes(s)
      );
    }
    if (fType.length)      list = list.filter(r => fType.includes(r.mpc_mp3));
    if (fPartner.length)   list = list.filter(r => fPartner.includes(r.partner_name));
    if (fBranch.length)    list = list.filter(r => fBranch.includes(r.branch_name));
    if (fRegion.length)    list = list.filter(r => fRegion.includes(r.region));
    if (fDoneCount.length) {
      list = list.filter(r =>
        fDoneCount.includes(r.rangeStatuses.filter((s,i) => s==="FINALIZED" && !r.rangeDisabledMask[i]).length)
      );
    }
    list = [...list].sort((a,b) => {
      const dir = sortDir === "asc" ? 1 : -1;
      if (sortCol === "type")    return dir * (a.mpc_mp3      ||"").localeCompare(b.mpc_mp3      ||"");
      if (sortCol === "partner") return dir * (a.partner_name ||"").localeCompare(b.partner_name ||"");
      if (sortCol === "branch")  return dir * (a.branch_name  ||"").localeCompare(b.branch_name  ||"");
      if (sortCol === "done") {
        // Sort kolom Selesai juga pakai visRange agar konsisten
        const av = a.visRangeStatuses.filter((s,i) => s==="FINALIZED" && !a.visRangeDisabledMask[i]).length;
        const bv = b.visRangeStatuses.filter((s,i) => s==="FINALIZED" && !b.visRangeDisabledMask[i]).length;
        return dir * (av - bv);
      }
      return 0;
    });
    return list;
  }, [allRows, search, fType, fPartner, fBranch, fRegion, fDoneCount, sortCol, sortDir]);

  // ── Stats: dihitung dari visRangeStatuses/visRangeDisabledMask
  //           → mengikuti range bulan yang dipilih di MonthPicker ────────────
  const totalCells    = rows.reduce((a,r) => a + r.visRangeDisabledMask.filter(v=>!v).length, 0);
  const finalCells    = rows.reduce((a,r) => a + r.visRangeStatuses.filter((s,i)=>s==="FINALIZED"&&!r.visRangeDisabledMask[i]).length, 0);
  const draftCells    = rows.reduce((a,r) => a + r.visRangeStatuses.filter((s,i)=>s==="DRAFT"&&!r.visRangeDisabledMask[i]).length, 0);
  const emptyCells    = totalCells - finalCells - draftCells;
  const totalDisabled = rows.reduce((a,r) => a + r.visRangeDisabledMask.filter(Boolean).length, 0);
  const pct           = totalCells > 0 ? Math.round((finalCells/totalCells)*100) : 0;

  const handleExportImage = async () => {
    setExportBusy(true);
    try {
      const [{ default: html2canvas }] = await Promise.all([import("html2canvas")]);
      // kasih waktu 1 frame biar node tersembunyi (exportCaptureRef)
      // selesai render DOM-nya dulu sebelum di-capture.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const node = exportCaptureRef.current;
      if (!node) throw new Error("Gagal menyiapkan gambar.");
      const canvas = await html2canvas(node, { scale: 2, backgroundColor: "#ffffff", useCORS: true });
      const dataUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `pnl_control_center${isV2 ? "_v2" : ""}_${activeMonth}_${activeYear}.png`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    } catch (e) {
      console.error("Export gambar gagal:", e);
    } finally {
      setExportBusy(false);
    }
  };

  const COL_FIXED = [72, 110, 190, 190, 72];
  const colWidths = [...COL_FIXED, ...visibleCols.map(() => 54)];

  const TH = ({ colIdx, sortKey, children, filterConfig }) => {
    const isActiveSort = sortCol === sortKey;
    return (
      <th style={{ position:"sticky",top:0,zIndex:20,width:colWidths[colIdx],minWidth:colWidths[colIdx],padding:"0 14px",height:42,textAlign:"left",fontSize:11,fontWeight:700,letterSpacing:"0.07em",textTransform:"uppercase",color:isActiveSort?t.blue:t.mid,background:t.thead,borderBottom:`1px solid ${t.line}`,borderRight:`1px solid ${t.lineH}`,whiteSpace:"nowrap",overflow:"visible" }}>
        <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",width:"100%",overflow:"visible" }}>
          <span style={{ overflow:"hidden",textOverflow:"ellipsis",marginRight:8 }}>{children}</span>
          {filterConfig && <ExcelFilter {...filterConfig} t={t} d={d} />}
        </div>
      </th>
    );
  };

  return (
    <div style={{ display:"flex",flexDirection:"column",gap:22 }}>
      <style>{`@keyframes cc-spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}`}</style>
      <ConfirmDisableModal payload={confirmModal} onConfirm={handleConfirmDisable} onCancel={()=>setConfirmModal(null)} t={t} d={d}/>

      {/* Title */}
      <div>
        <div style={{ display:"flex",alignItems:"center",gap:8,marginBottom:8 }}>
          <div style={{ height:20,width:3,borderRadius:2,background:"linear-gradient(180deg,#ED1C24 0%,#C6168D 100%)" }}/>
          <div style={{ fontSize:10,fontWeight:700,letterSpacing:"0.16em",textTransform:"uppercase",color:"#ED1C24" }}>Laporan Tahun {activeYear}</div>
        </div>
        <h1 style={{ fontSize:28,fontWeight:800,letterSpacing:"-0.04em",color:t.hi,marginBottom:5 }}>PNL Control Center{isV2 ? " V2" : ""}</h1>
        <p style={{ fontSize:14,color:t.mid }}>
          Data s.d. <strong style={{ color:t.hi,fontWeight:600 }}>{activeMonth} {activeYear}</strong>
          {" · "}{rows.length} branch aktif
          {totalDisabled>0 && <span style={{ marginLeft:8,color:DISABLED_COLOR,fontSize:12 }}>· {totalDisabled} sel dinonaktifkan</span>}
          {visibleCols.length < availableMonths.length && (
            <span style={{ marginLeft:8,color:t.amber,fontSize:12 }}>
              · menampilkan {visibleCols.length} dari {availableMonths.length} bulan
            </span>
          )}
        </p>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        {[
          { label:"Pencapaian",    value:`${pct}%`,    sub:`${finalCells} dari ${totalCells} laporan aktif`,   color:t.green,      bg:t.greenBg },
          { label:isV2?"Lengkap":"Finalized", value:finalCells, sub:isV2?"pendapatan & pengeluaran sudah diisi":"laporan telah difinalisasi", color:t.green, bg:t.greenBg },
          { label:isV2?"Sebagian":"Draft",    value:draftCells, sub:isV2?"baru salah satu form yang diisi":"laporan belum difinalisasi",     color:t.amber, bg:t.amberBg },
          isV2
            ? { label:"Kosong",        value:emptyCells,   sub:"belum ada isian partner",                           color:t.mid,        bg:"transparent" }
            : { label:"Dinonaktifkan", value:totalDisabled,sub:"sel dikecualikan dari progress",                    color:DISABLED_COLOR,bg:d?"rgba(220,38,38,0.10)":"rgba(220,38,38,0.07)" },
        ].map(c => (
          <div key={c.label} style={{ padding:"18px 20px",borderRadius:12,border:`1px solid ${t.line}`,background:t.card,boxShadow:t.shadow }}>
            <div style={{ fontSize:11,fontWeight:700,letterSpacing:"0.07em",textTransform:"uppercase",color:t.mid,marginBottom:10 }}>{c.label}</div>
            <div style={{ fontSize:28,fontWeight:800,letterSpacing:"-0.04em",color:c.color,lineHeight:1 }}>{c.value}</div>
            <div style={{ fontSize:12,marginTop:7,fontWeight:500,color:t.mid }}>{c.sub}</div>
          </div>
        ))}
      </div>

      {/* Progress bar */}
      <div style={{ borderRadius:12,border:`1px solid ${t.line}`,background:t.card,padding:"16px 20px",boxShadow:t.shadow }}>
        <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:10 }}>
          <span style={{ fontSize:13,fontWeight:600,color:t.mid }}>
            Progress {visibleCols.length < availableMonths.length ? `(${visibleCols.length} bulan dipilih)` : `keseluruhan ${activeYear}`}
          </span>
          <span style={{ fontSize:13,fontWeight:700,color:t.hi }}>{pct}%</span>
        </div>
        <div style={{ height:8,borderRadius:99,background:t.line,overflow:"hidden" }}>
          <div style={{ height:"100%",borderRadius:99,background:"linear-gradient(90deg,#32BCAD 0%,#1A9E90 100%)",width:`${pct}%`,transition:"width 0.6s ease",boxShadow:pct>0?"0 0 8px rgba(50,188,173,0.4)":"none" }}/>
        </div>
        <div style={{ display:"flex",justifyContent:"space-between",marginTop:8 }}>
          <span style={{ fontSize:11,color:t.lo }}>
            {finalCells} {isV2?"lengkap":"finalized"} · {draftCells} {isV2?"sebagian":"draft"} · {emptyCells} kosong
            {totalDisabled>0&&<span style={{ color:DISABLED_COLOR }}> · {totalDisabled} dinonaktifkan</span>}
          </span>
          <span style={{ fontSize:11,color:t.lo }}>{visibleCols.length} kolom ditampilkan</span>
        </div>
      </div>

      {/* Toolbar */}
      <div style={{ display:"flex",alignItems:"center",gap:10,flexWrap:"wrap" }}>
        <div style={{ display:"flex",alignItems:"center",gap:8,flex:"1 1 200px",minWidth:160,border:`1px solid ${t.inputBd}`,borderRadius:10,background:t.inputBg,height:40,padding:"0 14px" }}>
          <Search size={15} style={{ color:t.mid,flexShrink:0 }}/>
          <input
            placeholder="Cari partner, branch..."
            value={search} onChange={e=>setSearch(e.target.value)}
            style={{ flex:1,background:"transparent",border:"none",fontSize:13,fontWeight:500,color:t.hi,outline:"none",minWidth:0 }}
          />
        </div>
        <MonthPicker selected={selectedKeys} onChange={setSelectedKeys} t={t} d={d} variant={variant}/>
        {/* BARU - "Export Gambar": unduh ringkasan progress pengisian sbg
            PNG, utk dibagikan ke grup/atasan tanpa perlu screenshot
            manual tabelnya. MonthPicker kecil di sampingnya KHUSUS milih
            bulan mana yg mau di-track di gambar - independen dari filter
            bulan tabel utama (bisa beda). */}
        <div style={{ display:"flex",alignItems:"center",gap:6,padding:"4px 4px 4px 12px",borderRadius:10,border:`1px solid ${t.inputBd}`,background:t.card }}>
          <span style={{ fontSize:11,fontWeight:700,color:t.mid,letterSpacing:"0.03em",whiteSpace:"nowrap" }}>Track:</span>
          <MonthPicker selected={exportSelectedKeys} onChange={setExportSelectedKeys} t={t} d={d} variant={variant}/>
          <button onClick={handleExportImage} disabled={exportBusy}
            style={{ display:"flex",alignItems:"center",gap:7,height:32,padding:"0 14px",borderRadius:8,border:"none",background:t.teal||"#0D9488",color:"#fff",fontSize:13,fontWeight:700,cursor:exportBusy?"wait":"pointer",flexShrink:0 }}>
            {exportBusy ? <Loader2 size={15} style={{ animation:"cc-spin 0.8s linear infinite" }}/> : <Image size={15}/>} Export Gambar
          </button>
        </div>
        {hasFilter && (
          <button onClick={clearFilters} style={{ display:"flex",alignItems:"center",gap:6,padding:"0 16px",height:40,borderRadius:10,background:d?"rgba(255,69,58,0.1)":"#FEE2E2",border:`1px solid ${d?"rgba(255,69,58,0.2)":"#FECACA"}`,cursor:"pointer",color:t.red,fontSize:13,fontWeight:600 }}>
            <X size={16} strokeWidth={2.5}/><span>Reset Filter</span>
          </button>
        )}
        <div style={{ marginLeft:"auto",fontSize:12,fontWeight:600,color:t.lo }}>{rows.length} Branch</div>
      </div>

      {/* Table */}
      <div style={{ borderRadius:12,border:`1px solid ${t.line}`,background:t.card,overflow:"hidden",boxShadow:t.shadow }}>
        <div style={{ display:"flex",alignItems:"center",gap:16,flexWrap:"wrap",padding:"10px 18px",borderBottom:`1px solid ${t.line}`,background:t.thead }}>
          {[
            { label:isV2?"Lengkap":"Finalized", color:"#32BCAD", dot:<CheckCircle2 size={12} style={{ color:"#32BCAD" }}/> },
            { label:isV2?"Sebagian":"Draft",    color:"#C49A00", dot:<div style={{ width:8,height:8,borderRadius:"50%",background:"#FFCB05",boxShadow:"0 0 4px rgba(255,203,5,0.6)" }}/> },
            { label:"Kosong",        color:t.lo,           dot:<Circle size={12} style={{ opacity:0.5,color:t.lo }}/> },
            !isV2 && { label:"Dinonaktifkan", color:DISABLED_COLOR, dot:<XCircle size={12} style={{ color:DISABLED_COLOR }}/> },
          ].filter(Boolean).map(l => (
            <div key={l.label} style={{ display:"flex",alignItems:"center",gap:5 }}>
              <span style={{ display:"flex" }}>{l.dot}</span>
              <span style={{ fontSize:11,fontWeight:600,color:t.mid }}>{l.label}</span>
            </div>
          ))}
          <div style={{ marginLeft:"auto",fontSize:11,color:t.lo }}>Hover → info · Klik → buka · Klik kanan → nonaktifkan</div>
        </div>

        {loading ? (
          <div style={{ height:280,display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",gap:12 }}>
            <div style={{ position:"relative",width:40,height:40 }}>
              <div style={{ position:"absolute",inset:0,borderRadius:"50%",border:"2px solid transparent",borderTopColor:"#ED1C24",borderRightColor:"#C6168D",animation:"cc-spin 0.9s linear infinite" }}/>
            </div>
            <span style={{ fontSize:12,color:t.mid,fontWeight:500 }}>Memuat data…</span>
            <style>{`@keyframes cc-spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}`}</style>
          </div>
        ) : rows.length === 0 ? (
          <div style={{ height:200,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:10 }}>
            <AlertCircle size={26} style={{ color:t.lo }}/>
            <span style={{ fontSize:14,color:t.mid }}>Tidak ada data yang cocok</span>
            {hasFilter && <button onClick={clearFilters} style={{ fontSize:13,color:t.blue,background:"none",border:"none",cursor:"pointer",fontWeight:600 }}>Hapus semua filter</button>}
          </div>
        ) : (
          <div style={{ overflowX:"auto",overflowY:"auto",maxHeight:"60vh" }}>
            <table style={{ borderCollapse:"collapse",fontSize:13,tableLayout:"fixed",width:"max-content",minWidth:"100%" }}>
              <colgroup>{colWidths.map((w,i)=><col key={i} style={{ width:w }}/>)}</colgroup>
              <thead>
                <tr>
                  <TH colIdx={0} sortKey="type"    filterConfig={{ label:"Tipe",          options:typeOptions,    selected:fType,    onApply:setFType,    onClear:()=>setFType([]),    sortDir:sortCol==="type"?sortDir:null,    onSort:dir=>{setSortCol("type");setSortDir(dir);} }}>Tipe</TH>
                  <TH colIdx={1} sortKey="partner" filterConfig={{ label:"Partner",        options:partnerOptions, selected:fPartner, onApply:v=>{setFPartner(v);setFBranch([]);}, onClear:()=>{setFPartner([]);setFBranch([]);}, sortDir:sortCol==="partner"?sortDir:null, onSort:dir=>{setSortCol("partner");setSortDir(dir);} }}>Partner</TH>
                  <TH colIdx={2} sortKey="branch"  filterConfig={{ label:"Kantor Cabang",  options:branchOptions,  selected:fBranch,  onApply:setFBranch,  onClear:()=>setFBranch([]),  sortDir:sortCol==="branch"?sortDir:null,  onSort:dir=>{setSortCol("branch");setSortDir(dir);} }}>Kantor Cabang</TH>
                  <TH colIdx={3} sortKey="region"  filterConfig={{ label:"Region",         options:regionOptions,  selected:fRegion,  onApply:setFRegion,  onClear:()=>setFRegion([]),  sortDir:sortCol==="region"?sortDir:null,  onSort:dir=>{setSortCol("region");setSortDir(dir);} }}>Region</TH>
                  <TH colIdx={4} sortKey="done"    filterConfig={{ label:"Jumlah Selesai", options:doneCountOptions,selected:fDoneCount,onApply:setFDoneCount,onClear:()=>setFDoneCount([]),sortDir:sortCol==="done"?sortDir:null, onSort:dir=>{setSortCol("done");setSortDir(dir);} }}>Selesai</TH>
                  {visibleCols.map((col) => {
                    const isActive = col.month === activeMonth && String(col.year) === String(activeYear);
                    return (
                      <th key={`${col.month}|${col.year}`} style={{
                        position:"sticky",top:0,zIndex:11,
                        width:54,minWidth:54,padding:"0 2px",height:42,
                        textAlign:"center",fontSize:10,fontWeight:700,
                        letterSpacing:"0.04em",textTransform:"uppercase",
                        background:isActive?(d?"#200506":"#FFF5F5"):t.thead,
                        borderBottom:isActive?"2px solid #ED1C24":`1px solid ${t.line}`,
                        borderRight:`1px solid ${t.lineH}`,
                        whiteSpace:"nowrap",userSelect:"none",overflow:"hidden",
                      }}>
                        <div style={{ color:isActive?t.blue:t.mid, lineHeight:1.2 }}>
                          <div>{MONTH_SHORT[MONTHS.indexOf(col.month)]}</div>
                          <div style={{ fontSize:9, opacity:0.7 }}>{col.year}</div>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => {
                  // finCount dan activeMonthCt menggunakan visRange agar konsisten dengan summary cards
                  const finCount      = row.visRangeStatuses.filter((s,i)=>s==="FINALIZED"&&!row.visRangeDisabledMask[i]).length;
                  const activeMonthCt = row.visRangeDisabledMask.filter(v=>!v).length;
                  const isEven        = idx%2===0;
                  const rowBg         = isEven ? t.row : t.rowAlt;
                  return (
                    <tr
                      key={`${row.partner_name}|${row.branch_name}|${row.mpc_mp3}`}
                      style={{ borderTop:`1px solid ${t.lineH}`,background:rowBg,transition:"background 0.12s" }}
                      onMouseEnter={e=>e.currentTarget.style.background=t.rowHov}
                      onMouseLeave={e=>e.currentTarget.style.background=rowBg}
                    >
                      <td style={{ padding:"9px 14px",borderRight:`1px solid ${t.lineH}`,overflow:"hidden" }}>
                        {/* BARU (permintaan user - "untuk tipenya gunakan MDI semua untuk
                            v2 ini"): V2 (mapping live dari mf_dse_database) sudah ga ada lagi
                            klasifikasi MPC/MP3 per baris (row.mpc_mp3 selalu null) - utk V2
                            tampilkan pill "MDI" drpd dash kosong, krn klasifikasinya sekarang
                            berbasis MDI (Partner). V1 tetap tampilkan nilai mpc_mp3 asli / dash. */}
                        {row.mpc_mp3 ? (
                          <span style={{ display:"inline-block",padding:"3px 8px",borderRadius:5,fontSize:10,fontWeight:700,letterSpacing:"0.06em",textTransform:"uppercase",background:t.magentaBg,color:t.magenta,border:`1px solid ${t.magentaBd}`,whiteSpace:"nowrap" }}>{row.mpc_mp3}</span>
                        ) : variant === "v2" ? (
                          <span style={{ display:"inline-block",padding:"3px 8px",borderRadius:5,fontSize:10,fontWeight:700,letterSpacing:"0.06em",textTransform:"uppercase",background:t.magentaBg,color:t.magenta,border:`1px solid ${t.magentaBd}`,whiteSpace:"nowrap" }}>MDI</span>
                        ) : (
                          <span style={{ fontSize:12,color:t.lo }}>—</span>
                        )}
                      </td>
                      <td style={{ padding:"9px 14px",borderRight:`1px solid ${t.lineH}`,overflow:"hidden" }}>
                        <div style={{ fontWeight:700,fontSize:13,color:t.hi,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",letterSpacing:"-0.01em" }}>{row.partner_name}</div>
                      </td>
                      <td style={{ padding:"9px 14px",borderRight:`1px solid ${t.lineH}`,overflow:"hidden" }}>
                        <div style={{ fontSize:12,color:t.mid,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis" }}>{row.branch_name}</div>
                      </td>
                      <td style={{ padding:"9px 14px",borderRight:`1px solid ${t.lineH}`,overflow:"hidden" }}>
                        <div style={{ fontSize:12,color:t.mid,whiteSpace:"nowrap" }}>{row.region}</div>
                      </td>
                      <td style={{ padding:"9px 14px",textAlign:"center",borderRight:`1px solid ${t.lineH}` }}>
                        <span style={{ fontSize:13,fontWeight:700,color:finCount===activeMonthCt&&activeMonthCt>0?"#32BCAD":finCount>0?"#C49A00":t.lo }}>
                          {finCount}<span style={{ fontSize:11,fontWeight:500,color:t.lo }}>/{activeMonthCt}</span>
                        </span>
                      </td>
                      {visibleCols.map((col, mi) => {
                        const cellDisabled = row.visDisabledMask[mi];
                        const cellSaving   = row.visSavingMask[mi];
                        const isActive     = col.month===activeMonth && String(col.year)===String(activeYear);
                        return (
                          <td key={`${col.month}|${col.year}`} style={{
                            padding:"5px 3px",textAlign:"center",
                            borderRight:`1px solid ${t.lineH}`,
                            background: cellDisabled
                              ? (d?"rgba(220,38,38,0.06)":"rgba(220,38,38,0.04)")
                              : isActive
                                ? (d?"rgba(237,28,36,0.04)":"rgba(237,28,36,0.03)")
                                : undefined,
                          }}>
                            <div style={{ display:"flex",justifyContent:"center" }}>
                              <StatusCell
                                statusInfo={row.visStatusInfos[mi]}
                                t={t} d={d}
                                dbDisabled={cellDisabled}
                                saving={cellSaving}
                                userRole={userRole}
                                v2={isV2}
                                onClick={e => {
                                  e.stopPropagation();
                                  onOpenBranch({ partner_name:row.partner_name,branch_name:row.branch_name,mpc_mp3:row.mpc_mp3,month:col.month,year:col.year });
                                }}
                                onToggleDisabled={() => handleToggleDisabled(row, col.month, col.year)}
                              />
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* BARU - node TERSEMBUNYI khusus utk di-capture handleExportImage
          (off-screen, bukan display:none, krn html2canvas ga bisa
          nge-capture elemen yg display:none) - dirancang sendiri spt
          "poster" ringkas (kartu ringkasan + progress bar + daftar
          branch sesuai filter aktif, pakai fillInfo bulan aktif saat
          ini) supaya enak dibagikan, BUKAN screenshot tabel mentah yg
          ada sticky header/scroll horizontal. */}
      {/* FIX (permintaan user - kirim contoh gambar "STATUS PENGISIAN P&I":
          layout "kartu per partner" di atas DIGANTI TOTAL jadi 1 TABEL
          "Partner | Branch | per-bulan (Income/Expense centang) |
          Progress%" persis contoh - header hitam, sel centang kotak
          hitam-putih, nama Partner cuma tampil di baris PERTAMA tiap
          grup (baris lain kolom Partner dikosongkan) spt contoh. */}
      <div ref={exportCaptureRef} style={{ position:"fixed", top:0, left:-99999, width:"max-content", background:"#FFFFFF", padding:28, fontFamily:`"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif` }}>
        <div style={{ marginBottom:16 }}>
          <div style={{ fontSize:22,fontWeight:800,letterSpacing:"-0.02em",color:"#0B0B0D" }}>STATUS PENGISIAN P&amp;L - SandraHub</div>
          <div style={{ fontSize:12.5,color:"#6B7280",marginTop:3 }}>Data as of {new Date().toLocaleDateString("id-ID", { day:"2-digit", month:"short", year:"2-digit" }).replace(/\. /g, "-").replace(/\./g, "")}</div>
          <div style={{ display:"flex", alignItems:"center", gap:16, marginTop:8 }}>
            {[{ l:"Belum diisi", bg:"#FFFFFF", bd:"#0B0B0D" }, { l:"Draft (belum Finalisasi)", bg:"#D1D5DB", bd:"#9CA3AF" }, { l:"Final", bg:"#0B0B0D", bd:"#0B0B0D" }].map((x) => (
              <div key={x.l} style={{ display:"flex", alignItems:"center", gap:5 }}>
                <div style={{ width:12, height:12, borderRadius:2, border:`1.4px solid ${x.bd}`, background:x.bg }} />
                <span style={{ fontSize:10.5, color:"#6B7280", fontWeight:600 }}>{x.l}</span>
              </div>
            ))}
          </div>
        </div>
        {(() => {
          // Baris tabel dikelompokkan per Partner (berurutan spt `rows`)
          // supaya nama Partner cuma ditulis sekali per grup, sisanya
          // dikosongkan (persis contoh gambar user).
          let prevPartner = null;
          const EXP_CELL = { padding:"7px 10px", borderBottom:"1px solid #2A2A2E", borderRight:"1px solid #2A2A2E", textAlign:"center", verticalAlign:"middle" };
          // BARU (permintaan user - "beda warna utk Draft vs Final"):
          // "empty" = belum diisi (kotak kosong), "draft" = sudah diisi
          // tapi belum di-Finalisasi (kotak abu-abu + centang abu-abu
          // gelap), "final" = sudah Finalisasi (kotak hitam penuh +
          // centang putih) - spt contoh gambar user tapi dgn 1 warna
          // tambahan utk bedain draft/final.
          const Check = ({ state }) => {
            const isFinal = state === "final", isDraft = state === "draft";
            return (
              <div style={{ width:16, height:16, margin:"0 auto", borderRadius:3, border: `1.6px solid ${isFinal ? "#0B0B0D" : isDraft ? "#9CA3AF" : "#0B0B0D"}`, background: isFinal ? "#0B0B0D" : isDraft ? "#D1D5DB" : "#FFFFFF", display:"flex", alignItems:"center", justifyContent:"center" }}>
                {isFinal && <svg width="9" height="9" viewBox="0 0 10 10"><path d="M1 5.2 L4 8 L9 1.5" stroke="#FFFFFF" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                {isDraft && <svg width="9" height="9" viewBox="0 0 10 10"><path d="M1 5.2 L4 8 L9 1.5" stroke="#4B5563" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>}
              </div>
            );
          };
          return (
            <table style={{ borderCollapse:"collapse", fontSize:12.5, background:"#FFFFFF" }}>
              <thead>
                <tr>
                  <th colSpan={2} style={{ background:"#0B0B0D", border:"1px solid #2A2A2E" }} />
                  {exportVisibleCols.map((col) => (
                    <th key={`${col.month}|${col.year}`} colSpan={2} style={{ padding:"8px 14px", background:"#4C6FA8", color:"#FFFFFF", fontSize:13, fontWeight:700, border:"1px solid #2A2A2E", whiteSpace:"nowrap" }}>{col.month} {col.year}</th>
                  ))}
                  <th rowSpan={2} style={{ padding:"8px 16px", background:"#ED1C24", color:"#FFFFFF", fontSize:13, fontWeight:800, border:"1px solid #2A2A2E" }}>Progress</th>
                </tr>
                <tr>
                  <th style={{ padding:"8px 16px", background:"#0B0B0D", color:"#FFFFFF", fontSize:11.5, fontWeight:700, border:"1px solid #2A2A2E", minWidth:220, textAlign:"left" }}>Partner</th>
                  <th style={{ padding:"8px 16px", background:"#0B0B0D", color:"#FFFFFF", fontSize:11.5, fontWeight:700, border:"1px solid #2A2A2E", minWidth:170, textAlign:"left" }}>Branch</th>
                  {exportVisibleCols.map((col) => (
                    <Fragment key={`${col.month}|${col.year}-h`}>
                      <th style={{ padding:"8px 12px", background:"#0B0B0D", color:"#FFFFFF", fontSize:11, fontWeight:700, border:"1px solid #2A2A2E", minWidth:64 }}>Income</th>
                      <th style={{ padding:"8px 12px", background:"#0B0B0D", color:"#FFFFFF", fontSize:11, fontWeight:700, border:"1px solid #2A2A2E", minWidth:64 }}>Expense</th>
                    </Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, ri) => {
                  const showPartner = row.partner_name !== prevPartner;
                  prevPartner = row.partner_name;
                  let checkedCount = 0;
                  const totalCount = exportVisibleCols.length * 2;
                  const stateOf = (filled, finalized) => (!filled ? "empty" : finalized ? "final" : "draft");
                  const cells = exportVisibleCols.map((col) => {
                    const info = getStatusInfo(row, col.month, col.year);
                    if (info.pendFilled) checkedCount += 1;
                    if (info.pengFilled) checkedCount += 1;
                    return { key: `${col.month}|${col.year}`, pend: stateOf(info.pendFilled, info.pendFinalized), peng: stateOf(info.pengFilled, info.pengFinalized) };
                  });
                  const pct = totalCount > 0 ? Math.round((checkedCount / totalCount) * 100) : 0;
                  return (
                    <tr key={`${row.partner_name}|${row.branch_name}|${row.mpc_mp3}|${ri}`}>
                      <td style={{ padding:"7px 16px", borderBottom:"1px solid #E5E7EB", borderRight:"1px solid #E5E7EB", fontSize:12.5, fontWeight:700, color:"#0B0B0D", whiteSpace:"nowrap" }}>{showPartner ? row.partner_name : ""}</td>
                      <td style={{ padding:"7px 16px", borderBottom:"1px solid #E5E7EB", borderRight:"1px solid #E5E7EB", fontSize:12.5, color:"#0B0B0D", whiteSpace:"nowrap" }}>{row.branch_name}</td>
                      {cells.map((c) => (
                        <Fragment key={c.key}>
                          <td style={EXP_CELL}><Check state={c.pend} /></td>
                          <td style={EXP_CELL}><Check state={c.peng} /></td>
                        </Fragment>
                      ))}
                      <td style={{ padding:"7px 16px", borderBottom:"1px solid #E5E7EB", textAlign:"right", fontSize:12.5, fontWeight:700, color:"#0B0B0D", whiteSpace:"nowrap" }}>{pct}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          );
        })()}
        <div style={{ marginTop:16, fontSize:10, color:"#9CA3AF", textAlign:"right" }}>
          Diekspor dari SandraHub · {new Date().toLocaleDateString("id-ID", { day:"numeric", month:"long", year:"numeric" })}
        </div>
      </div>
    </div>
  );
}