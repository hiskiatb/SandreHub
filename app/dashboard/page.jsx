"use client";
/**
 * page.jsx
 *
 * CHANGES:
 * - Tambah SDP Status Form
 * - Role lapangan: cse_rse (akses per cluster, aplikasi mobile)
 * - Tambah userRole prop ke FormPendapatan
 * - Tambah Import Data Otomatis (PNL_ImportWizard) untuk role spm_sumatera
 */
import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import supabase from "../../lib/supabase";
import { useRouter } from "next/navigation";
import { HubLogo } from "../../components/HubLogo";
import { HubLogoLoader, HubLogoLoaderDark } from "../../components/HubLogoLoader";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowUpRight, ArrowDownLeft, LayoutGrid, PieChart, Sun, Moon,
  Menu, X, ChevronLeft, AlertTriangle, MapPin, ChevronDown,
  LogOut, ChevronRight, Calendar, Box, Layers,
  Shield, Globe, Building2, Store, SlidersHorizontal,
  Table2, Wallet, PanelLeftClose, PanelLeftOpen,
  FileSpreadsheet, Users, Key, Briefcase, Wrench, Mail, Sparkles, Archive,
  Database, TrendingUp, UserRoundCog, Landmark,
  Pencil, Check, Loader2, Upload, Trophy, CardSim,
} from "lucide-react";

import FormPendapatan   from "./components/PNL_FormPendapatan";
import FormPengeluaran  from "./components/PNL_FormPengeluaran";
import FormPendapatanV2  from "./components/PNL_FormPendapatanV2";
import FormPengeluaranV2 from "./components/PNL_FormPengeluaranV2";
// BARU (permintaan user - "ini fitur untuk upload di sisi spm_sumatera
// untuk semuanya ... kita yang sediakan datanya untuk semua branch dari
// semua partner"): bulk upload Data Provided HARUS jadi menu sendiri yg
// bisa langsung diakses SPM TANPA perlu pilih Partner/Branch dulu (beda
// dari "Laporan P&L" yg scoped ke 1 Partner+Branch) - makanya dipasang
// sbg menu terpisah di sini, bukan cuma tombol di dalam Form Pendapatan.
import PNL_DataProvidedBulkUpload from "./components/PNL_DataProvidedBulkUpload";
import { DATA_PROVIDED_ROWS } from "./components/PNL_FormPendapatanV2";
import { mk as mkV2Theme } from "./components/PNL_V2Shared";
import FormSummaryV2     from "./components/PNL_SummaryV2";
import FormSummary      from "./components/PNL_MPX_Summary";
import PNLControlCenter from "./components/PNL_ControlCenter.jsx";
import PNLPivotSummary  from "./components/PNL_PivotSummary";
import PayoutTracker    from "./components/PayoutTracker";
import NotificationBell from "./components/NotificationBell";
import AdminPanel       from "./components/PNL_AdminPanel";
import PNL_ImportWizard from "./components/PNL_ImportWizard";
import MDI_Dashboard    from "./components/MDI_Dashboard";
import SDP_StatusForm   from "./components/SDP_StatusForm";
import SDP2_StatusForm  from "./components/SDP2_StatusForm";
import MC_ClusterMapping from "./components/MC_ClusterMapping";
import KodeOtoritas     from "./components/KodeOtoritas";
import MFTS_Module      from "./components/MFTS_Module";
import MenuAccessManager from "./components/MenuAccessManager";
import PTS_Module        from "./components/PTS_Module";
import DTU_Module, { DTU_RosterManager } from "./components/DTU_Module"; // DTU Vanity Number (pelacakan SP NICE) — akses SPM, Admin Circle, Admin Partner, Admin Area; Admin MC tidak
import ReportMerge_Module from "./components/ReportMerge_Module";
import PNL_MPX_Menu       from "./components/PNL_MPX_Menu";
import AdminMcMapping     from "./components/AdminMcMapping";
import AdminAreaMapping   from "./components/AdminAreaMapping";
import AdminLevelMapping  from "./components/AdminLevelMapping";
import CombinedEmailExport from "./components/CombinedEmailExport";
import RoleAccessMatrix from "./components/RoleAccessMatrix";
import MonitoringMapping from "./components/MonitoringMapping";
import RoleDebugLookup from "./components/RoleDebugLookup";
import DSE_ProdAR, { CATEGORY_OPTIONS as DSE_CATEGORY_OPTIONS, getCategoryOptionsForRoles, hasRole, hasAnyRole } from "./components/DSE_ProdAR";
import AdminDseSellinCompare from "./components/AdminDseSellinCompare"; // BARU (permintaan user - fitur upload file DSE PROD xlsx utk dibandingkan dgn input DSE, khusus spm_sumatera)
import PNL_SdmLevelConfig from "./components/PNL_SdmLevelConfig"; // BARU (permintaan user - "apakah memungkinkan semuanya menjadi drag and drop... yang bisa digeser geser itu hanya yang di sdm"): admin atur level tiap item SDM (Partner/Region/Area/MC/Depo) via drag & drop, khusus spm_sumatera

// ─── Role Maps ────────────────────────────────────────────────────────────────
const IOH_ROLE_REGION_MAP = {
  "internal_ioh":         null,
  "ioh_north_sumatera":   "NORTH SUMATERA",
  "ioh_central_sumatera": "CENTRAL SUMATERA",
  "ioh_south_sumatera":   "SOUTH SUMATERA",
  "cse_rse":              null,   // akses per cluster (mobile)
  // Salesforce Management (MFTS)
  "salesforce_mgmt_sumatera": null,             // L2 — seluruh Sumatera (Circle)
  "region_sfm_north":         "NORTH SUMATERA", // L3
  "region_sfm_central":       "CENTRAL SUMATERA",
  "region_sfm_south":         "SOUTH SUMATERA",
};
const IOH_ROLES = new Set(["internal_ioh","ioh_north_sumatera","ioh_central_sumatera","ioh_south_sumatera"]);
const SFM_ROLES = new Set(["salesforce_mgmt_sumatera","region_sfm_north","region_sfm_central","region_sfm_south"]);

const ROLE_BADGE = {
  "spm_sumatera":         { bg: "magentaBg", bd: "magentaBd", color: "magenta" },
  "admin_circle":         { bg: "magentaBg", bd: "magentaBd", color: "magenta" },
  "admin_partner_mdi":          { bg: "greenBg",   bd: "greenBd",   color: "green"   },
  "admin_mc":             { bg: "greenBg",   bd: "greenBd",   color: "green"   },
  "internal_ioh":         { bg: "yellowBg",  bd: "yellowBd",  color: "yellow"  },
  "ioh_north_sumatera":   { bg: "yellowBg",  bd: "yellowBd",  color: "yellow"  },
  "ioh_central_sumatera": { bg: "yellowBg",  bd: "yellowBd",  color: "yellow"  },
  "ioh_south_sumatera":   { bg: "yellowBg",  bd: "yellowBd",  color: "yellow"  },
  "cse_rse":              { bg: "blueBg",    bd: "blueBd",    color: "blue"    },
};

// ─── Theme ────────────────────────────────────────────────────────────────────
const tk = (d) => ({
  appBg:     d ? "#0D0D0E" : "#F5F5F6",
  sidebar:   d ? "#111113" : "#FFFFFF",
  surface:   d ? "#161618" : "#FFFFFF",
  card:      d ? "#1A1A1D" : "#FFFFFF",
  hover:     d ? "#202024" : "#F0F0F2",
  line:      d ? "#2A2A2F" : "#E2E2E6",
  lineSoft:  d ? "#222226" : "#EBEBEF",
  hi:        d ? "#F2F2F3" : "#1A1A1D",
  mid:       d ? "#8A8A96" : "#5A5A68",
  lo:        d ? "#5A5A68" : "#8A8A96",
  blue:      "#ED1C24",
  blueBg:    d ? "#2A0708" : "#FEECEC",
  blueBd:    d ? "#5C1012" : "#F8B4B6",
  blueSoft:  d ? "#200506" : "#FFF5F5",
  green:     d ? "#32BCAD" : "#1A9E90",
  greenBg:   d ? "#0A2421" : "#E6F8F6",
  greenBd:   d ? "#1A4E49" : "#A8E6E0",
  red:       d ? "#F87171" : "#DC2626",
  redBg:     d ? "#2A1414" : "#FEEDEC",
  yellow:    d ? "#FFCB05" : "#946400",
  yellowBg:  d ? "#2A2200" : "#FFFBEA",
  yellowBd:  d ? "#5C4B00" : "#FFE680",
  magenta:   "#C6168D",
  magentaBg: d ? "#270016" : "#FEECF8",
  magentaBd: d ? "#520030" : "#F0A8DC",
  // blue token repurposed for CSE/SDP badge (distinct from t.blue=red brand)
  blueBadge: d ? "#0A84FF" : "#0066CC",
  blueBadgeBg: d ? "rgba(10,132,255,0.13)" : "rgba(0,102,204,0.08)",
  blueBadgeBd: d ? "rgba(10,132,255,0.30)" : "rgba(0,102,204,0.20)",
  pink:      "#EC008C",
  inputBg:   d ? "#161618" : "#FFFFFF",
  inputBd:   d ? "#2A2A2F" : "#D4D4DA",
  shadowSm:  d ? "0 1px 2px rgba(0,0,0,0.55)"   : "0 1px 2px rgba(26,26,29,0.06)",
  shadowMd:  d ? "0 6px 18px rgba(0,0,0,0.50)"  : "0 6px 18px rgba(26,26,29,0.09)",
  shadowLg:  d ? "0 20px 48px rgba(0,0,0,0.65)" : "0 20px 48px rgba(26,26,29,0.16)",
});

const FONT_STACK = `"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", "SF Pro Text", Roboto, system-ui, sans-serif`;

const buildGlobalCSS = (d, t) => `
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&display=swap');
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  ::-webkit-scrollbar { width: 6px; height: 6px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: ${d ? "#3A3A40" : "#C8C8D0"}; border-radius: 99px; }
  ::-webkit-scrollbar-thumb:hover { background: ${d ? "#4D4D4F" : "#A8A8B0"}; }
  select option { background: ${t.card}; color: ${t.hi}; }
  @media (max-width: 640px) {
    .tab-label { display: none !important; }
    .hide-mobile { display: none !important; }
    .header-pad { padding-left: 12px !important; padding-right: 12px !important; gap: 6px !important; overflow-x: auto !important; }
    .content-pad { padding: 20px 16px !important; }
          .content-pad-dse { padding: 0 16px 20px !important; }
    /* Header mobile sering kepotong/ketutup (tombol dark mode dkk kedorong
       keluar layar) krn date-picker (Bulan+Tahun) & grup kanan (theme/bell/
       profil) sama2 flexShrink:0 & lebar penuh seperti di desktop, padahal
       layar sempit — di bawah ini dirapatkan/diperkecil KHUSUS mobile
       (desktop/tablet tetap seperti semula, aturan ini cuma aktif <=640px). */
    .hdr-left { gap: 4px !important; }
    .hdr-right { gap: 4px !important; }
    .hdr-right .icon-btn { width: 32px !important; height: 32px !important; }
    .hdr-datepicker { height: 32px !important; }
    .hdr-datepicker select { height: 32px !important; font-size: 12px !important; padding-left: 4px !important; }
    /* Padding-right select Bulan & Tahun DIBEDAKAN krn posisi ChevronDown-nya
       beda jarak dari tepi (right:6 utk Bulan, right:9 utk Tahun, lihat JSX
       di atas) — kalau disamakan rata (spt sblmnya) teks & panah jadi
       tumpang-tindih, terutama di select Tahun yg chevron-nya lebih ke
       dalam. Rumus: padding-right >= posisi-chevron + lebar-ikon(12) + sisa
       jarak nafas (4px) spy teks & panah tidak pernah saling sentuh. */
    .hdr-datepicker select:first-of-type { padding-left: 2px !important; padding-right: 22px !important; }
    .hdr-datepicker select:last-of-type { padding-right: 25px !important; }
    .hdr-cal-icon { margin-left: 6px !important; }
    .hdr-profile-name { display: none !important; }

  }
  .dash-card-chevron-mobile { display: none; }
  /* ── Daftar Menu → gaya list menu app mobile (permintaan user -
     "redesign seperti menu yang baik tampil di app mobile") ── HANYA di
     layar SEMPIT beneran (hp, max-width 520px): kartu besar yg di-stack
     vertikal diubah jadi baris horizontal ringkas (icon kiri lebih kecil,
     judul 1 baris di tengah, chevron kanan) ala list iOS Settings / menu
     app native. UPDATE (permintaan user - "pada ukuran layar fold yang
     dibentangkan [Galaxy Z Fold 6 unfolded, 744px] dia seharusnya dapat
     tampilan seperti desktop"): breakpoint SEBELUMNYA sempat dilebarin ke
     860px utk benerin grid 2-kolom yg timpang di lebar tablet, tapi itu
     malah bikin layar Fold-dibentangkan (744px, jelas cukup lebar utk
     grid multi-kolom spt desktop) ikut kepaksa jadi list 1-kolom polos -
     breakpoint diciutin lagi ke 520px (phone asli / Fold TERLIPAT) supaya
     Fold-dibentangkan & tablet dapat grid multi-kolom responsive spt
     desktop (grid default-nya sendiri sudah auto-fit minmax(250px,1fr),
     otomatis jadi 2-3 kolom sesuai lebar layar, tidak perlu override). */
  @media (max-width: 520px) {
    .dash-grid { grid-template-columns: 1fr !important; gap: 10px !important; }
    .dash-card {
      flex-direction: row !important;
      align-items: center !important;
      padding: 13px 14px !important;
      gap: 13px !important;
      border-radius: 14px !important;
    }
    .dash-card-stripe { display: none !important; }
    .dash-card-top { flex: 0 0 auto !important; }
    .dash-card-icon { width: 42px !important; height: 42px !important; border-radius: 11px !important; }
    .dash-card-text { flex: 1 1 auto !important; min-width: 0 !important; }
    .dash-card-text h3 { font-size: 14.5px !important; margin-bottom: 2px !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; }
    .dash-card-text p { display: none !important; }
    .dash-card-footer { display: none !important; }
    .dash-card-chevron-mobile { display: flex !important; flex-shrink: 0; }
  }
  .snav {
    width: 100%; display: flex; align-items: center; gap: 10px;
    padding: 9px 11px; border-radius: 8px; border: none;
    background: transparent; cursor: pointer;
    font-size: 13.5px; font-weight: 500; letter-spacing: -0.005em;
    color: ${t.mid}; transition: background .14s, color .14s;
    text-align: left; outline: none; font-family: inherit;
  }
  .snav:hover  { background: ${t.hover}; color: ${t.hi}; }
  .snav.active { background: ${t.blueBg}; color: ${t.blue}; font-weight: 600; }
  .snav:disabled { opacity: 0.36; cursor: not-allowed; pointer-events: none; }
  .back-btn {
    display: inline-flex; align-items: center; gap: 5px;
    background: none; border: none; cursor: pointer;
    font-size: 13px; font-weight: 500;
    color: ${t.mid}; transition: color .14s; outline: none; padding: 6px 0; font-family: inherit;
  }
  .back-btn:hover { color: ${t.blue}; }
  .tab-pill {
    display: inline-flex; align-items: center; gap: 7px;
    padding: 8px 16px; border-radius: 7px; border: none;
    font-size: 13.5px; font-weight: 500; cursor: pointer;
    transition: all .14s; white-space: nowrap; outline: none;
    letter-spacing: -0.005em; font-family: inherit;
  }
  .tab-pill.off { background: transparent; color: ${t.mid}; }
  .tab-pill.off:hover { background: ${t.hover}; color: ${t.hi}; }
  .tab-pill.on { background: ${t.blue}; color: #fff; font-weight: 600; }
  .danger-btn {
    width: 100%; display: flex; align-items: center; gap: 10px;
    padding: 10px 12px; border-radius: 8px; border: none;
    background: transparent; cursor: pointer;
    font-size: 13.5px; font-weight: 500; color: ${t.red};
    transition: background .14s; outline: none; font-family: inherit;
  }
  .danger-btn:hover { background: ${t.redBg}; }
  .icon-btn {
    display: inline-flex; align-items: center; justify-content: center;
    border: 1px solid ${t.line}; background: ${t.inputBg};
    border-radius: 8px; cursor: pointer; color: ${t.mid};
    transition: border-color .14s, color .14s, background .14s; outline: none;
  }
  .icon-btn:hover { border-color: ${t.blueBd}; color: ${t.blue}; background: ${t.blueSoft}; }
  /* FIX (permintaan user - "jangan ada outline saat focus button", lihat
     screenshot FilterSelect "SOLOK" kena garis hitam tebal pas diklik):
     beberapa browser (terutama Chrome/Edge di macOS) tetap menggambar
     focus ring bawaan native di elemen <select>/<button> walau sudah ada
     outline:"none" inline - inline style kadang kalah spesifisitas dari
     User-Agent stylesheet utk :focus-visible. Rule global ini (bukan
     scoped) ngunci outline/box-shadow mati total saat focus utk semua
     select & button di dashboard, apapun browser-nya. */
  select:focus, select:focus-visible,
  button:focus, button:focus-visible {
    outline: none !important;
    box-shadow: none !important;
    -webkit-tap-highlight-color: transparent;
  }
`;

// ─── Constants ────────────────────────────────────────────────────────────────
const MONTHS              = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
const CURRENT_DATE        = new Date();
const CURRENT_MONTH_INDEX = CURRENT_DATE.getMonth();
const CURRENT_YEAR        = CURRENT_DATE.getFullYear();
const getCurrentMonth     = () => MONTHS[CURRENT_MONTH_INDEX];
const getCurrentYear      = () => CURRENT_YEAR.toString();

// UPDATE (permintaan user - "perbaiki total bagian ini, sehingga tidak
// perlu lagi pemilihan periode di kiri atas"): "dse-prod-ar" ditambahkan ke
// sini krn halaman DSE Prod. & AR sekarang punya pemilihan Tanggal/Periode
// sendiri (lihat DSE_ProdAR.jsx) - date picker bulan/tahun di header jadi
// redundan & membingungkan kalau tetap tampil di halaman ini.
const DATA_PROVIDED_BULK_VIEW = "data-provided-bulk-v2"; // dideklarasikan di sini (BUKAN di dekat PNL_VIEWS_V2 di bawah) krn dipakai duluan oleh HIDE_DATE_PICKER_VIEWS tepat di bawah ini - const harus sudah ada sebelum dipakai (TDZ).
const DSE_SELLIN_COMPARE_VIEW = "dse-sellin-compare"; // BARU (permintaan user - "fitur upload file ini... khusus utk tampilan spm_sumatera dulu... dibandingkan dengan data penjualan dse")
const SDM_LEVEL_CONFIG_VIEW = "sdm-level-config"; // BARU - admin atur level tiap item SDM via drag & drop (lihat PNL_SdmLevelConfig.jsx)
const HIDE_DATE_PICKER_VIEWS    = new Set(["overview","dtu-vanity","control-center","pivot-summary","pnl-mpx-v2","control-center-v2","pivot-summary-v2","payout-tracker","admin-panel","import-wizard","sdp-status","sdp2","mc-cluster","kode-otoritas","mfts","menu-access","promotor-tracking","pnl-mpx","dse-prod-ar","user-management","summary-v2","pendapatan-v2","pengeluaran-v2",DATA_PROVIDED_BULK_VIEW,DSE_SELLIN_COMPARE_VIEW,SDM_LEVEL_CONFIG_VIEW]); // UPDATE (permintaan user - "pindahkan period selector yg sebelumnya disamping navbar, jadi di sebelah kanan button pengeluaran, rata kanan"): date picker global di navbar disembunyikan khusus utk 3 tab Summary/Pendapatan/Pengeluaran V2 - gantinya dipasang ulang di baris tab (lihat blok "Laporan P&L" V2 di bawah).

// Daftar role di tabel profiles, dipakai dropdown "Pilih Role" di menu
// User Management (permintaan user - "beda beda untuk detailnya"). ready:
// false = belum ada UI kelolanya, tampil placeholder "Segera hadir".
const USER_MGMT_ROLES = [
  { k: "admin_mc",                    label: "District Admin",                ready: true },
  { k: "admin_area",                  label: "Admin Area",                    ready: true },
  { k: "admin_partner",               label: "Partner Level",                 ready: true },
  { k: "admin_circle",                label: "Monitoring Circle",             ready: true },
  { k: "admin_region",                label: "Region Level",                  ready: true },
  { k: "dtu_roster",                  label: "DTU FTTH",                      ready: true },
  { k: "monitoring_area",             label: "Monitoring Area (HOA)",         ready: true },
  { k: "monitoring_region",           label: "Monitoring Region (HOR)",       ready: true },
  { k: "monitoring_district",         label: "Monitoring District (DSO/DSP)", ready: true },
  { k: "spm_sumatera",                label: "SPM Sumatera",                  ready: false },
  { k: "marketing_sumatera_program",  label: "Marketing Sumatera Program",    ready: false },
  { k: "ioh_north_sumatera",          label: "IOH North Sumatera",            ready: false },
  { k: "ioh_central_sumatera",        label: "IOH Central Sumatera",          ready: false },
  { k: "ioh_south_sumatera",          label: "IOH South Sumatera",            ready: false },
  { k: "internal_ioh",                label: "Internal IOH",                  ready: false },
  { k: "martahub_super_user",         label: "MartaHub Super User",           ready: false },
  { k: "agency",                      label: "Agency",                        ready: false },
];
const PNL_VIEWS = new Set(["summary","pendapatan","pengeluaran"]);
// MPX P&L Report V2 (permintaan user - "MPX P&L Report V2 yang akan
// disederhanakan ... berdampingan sebagai menu terpisah") - menu & tabel
// data (pnl_reports_v2) TERPISAH TOTAL dari V1 di atas, 3 tab (Summary
// V2, Pendapatan V2, Pengeluaran V2 - tanpa Control Center/Pivot/Import
// dulu di versi awal ini).
const PNL_VIEWS_V2 = new Set(["summary-v2","pendapatan-v2","pengeluaran-v2"]);
// BARU (permintaan user - "mengapa masih ada tampilan [PnlPickerPrompt]
// ... harusnya langsung saja, semisal dia partner langsung diarahkan ke
// total semua area di partner tersebut, untuk level region circle juga
// gitu konsep, namun scopenya menjadi lebih luas"): Pendapatan V2 &
// Pengeluaran V2 adalah FORM isian (wajib 1 Partner+Cabang spesifik,
// beda dari Summary V2 yg bisa aggregate "ALL") - dulu kalau belum ada
// Partner+Cabang terpilih, user diblok layar penuh PnlPickerPrompt dan
// harus manual pilih. Sekarang auto-pilih Partner+Cabang PERTAMA yang
// tersedia (tetap bisa diganti dari filter bar di atas tab) supaya tidak
// pernah nyangkut di layar pemilih itu lagi.
const PNL_V2_FORM_VIEWS = new Set(["pendapatan-v2","pengeluaran-v2"]);
// Filter Laporan (Region/Partner/Branch) di sidebar HANYA relevan untuk 4
// modul di dalam menu "MPX P&L Report" — di luar situ disembunyikan
// (bukan lagi daftar "sembunyikan di view X", tapi allow-list "tampilkan
// hanya di view Y", supaya menu baru otomatis tidak menampilkannya).
// UPDATE (permintaan user - "pindahkan filter cabang yg ada di sidebar
// ke tengah ... region dan nama partner juga buat diatas tombol
// summary/pendapatan/pengeluaran"): utk 3 tab V2 (summary-v2/
// pendapatan-v2/pengeluaran-v2) filter Region/Nama Partner/Cabang TIDAK
// lagi tampil di sidebar kiri - dipindah jadi baris horizontal di atas +
// di antara tab & date picker (lihat blok render PNL_VIEWS_V2 di bawah).
// control-center-v2/pivot-summary-v2 TIDAK berubah, tetap pakai sidebar.
const SHOW_SIDEBAR_FILTER_VIEWS = new Set(["control-center","pivot-summary","import-wizard","summary","pendapatan","pengeluaran","control-center-v2","pivot-summary-v2"]);
// Semua view di dalam menu "MPX P&L Report" — dipakai untuk menandai item
// sidebar-nya aktif walau user sedang di salah satu dari 4 modul di dalamnya.
const PNL_MPX_VIEWS = new Set(["pnl-mpx","control-center","pivot-summary","import-wizard","summary","pendapatan","pengeluaran"]);
// Sama perannya dgn PNL_MPX_VIEWS, tapi utk grup sidebar "MPX P&L Report V2".
const PNL_MPX_V2_VIEWS = new Set(["pnl-mpx-v2","summary-v2","pendapatan-v2","pengeluaran-v2","control-center-v2","pivot-summary-v2",DATA_PROVIDED_BULK_VIEW]);

// Sub-menu yang ketersediaannya dapat dikontrol SPM per-role (maintenance).
const CONTROLLABLE_MENUS = {
  "summary":        "Laporan P&L",
  "control-center": "PNL Control Center",
  "pivot-summary":  "Pivot P&L Summary",
  "payout-tracker": "Payout Tracker",
  "sdp-status":     "SDP Management (Archive)",
  "mfts":           "Pemenuhan Manpower",
  "dtu-vanity":     "DTU Vanity Number",
};
const menuKeyForView = (v) => (PNL_VIEWS.has(v) ? "summary" : v);

// ─── Sub-components ───────────────────────────────────────────────────────────
function FilterSelect({ label, value, onChange, children, t, d, disabled, icon, displayValue }) {
  // BARU (permintaan user - "tapi disini nya tetap dibuat berapa region
  // berapa areanya, hanya saja pas di klik cukup menampilkan nama
  // partnernya"): native <select> SELALU menampilkan teks <option> yg
  // lagi kepilih persis sama baik pas tertutup (kotak) maupun pas
  // terbuka (daftar pilihan) - tidak ada cara bawaan HTML utk beda-in
  // keduanya. Trik yg dipakai: teks asli select-nya dibikin transparent
  // (opacity:0, tapi select-nya TETAP di-klik & dropdown-nya TETAP
  // kebuka normal - popup/daftar pilihan dirender terpisah oleh browser,
  // TIDAK ikut transparent), terus kotak yg keliatan ("closed state")
  // diisi <div> overlay terpisah (pointerEvents:none, supaya klik tetap
  // tembus ke select di bawahnya) yg nampilin `displayValue` - teks lebih
  // ringkas pilihan si pemanggil (co: nama partner polos tanpa embel2
  // region/area). Kalau `displayValue` tidak dikasih (prop lain spt
  // Region/Tipe), fallback ke rendering native biasa spt sebelumnya.
  const useOverlay = displayValue !== undefined && displayValue !== "";
  return (
    <div style={{ opacity: disabled ? 0.4 : 1, pointerEvents: disabled ? "none" : "auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6, paddingLeft: 2 }}>
        <span style={{ color: t.lo, display: "flex" }}>{icon}</span>
        <span style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: t.mid }}>{label}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", border: `1px solid ${t.inputBd}`, borderRadius: 8, background: t.inputBg, height: 36, position: "relative", transition: "border-color .12s" }}>
        <select value={value} onChange={e => onChange(e.target.value)}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", appearance: "none", WebkitAppearance: "none", background: "transparent", border: "none", fontSize: 13.5, fontWeight: 500, color: useOverlay ? "transparent" : t.hi, outline: "none", cursor: "pointer", paddingLeft: 12, paddingRight: 32, fontFamily: "inherit" }}>
          {children}
        </select>
        {useOverlay && (
          <div style={{ position: "absolute", left: 12, right: 32, top: 0, height: "100%", display: "flex", alignItems: "center", pointerEvents: "none", fontSize: 13.5, fontWeight: 500, color: t.hi, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {displayValue}
          </div>
        )}
        <div style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", color: t.lo, pointerEvents: "none", display: "flex" }}>
          <ChevronDown size={14} />
        </div>
      </div>
    </div>
  );
}

function SNavItem({ icon, label, active, onClick, disabled, maint }) {
  return (
    <button onClick={onClick} disabled={disabled} className={`snav${active ? " active" : ""}`}>
      <span style={{ flexShrink: 0, display: "flex", opacity: active ? 1 : 0.7 }}>{icon}</span>
      <span style={{ flex: 1, textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>{label}</span>
      {maint && <span title="Sedang dalam pemeliharaan" style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", width: 16, height: 16, borderRadius: 5, background: "rgba(255,176,32,0.16)", color: "#FFB020" }}><Wrench size={10} /></span>}
    </button>
  );
}

// Panel pemberitahuan saat sebuah menu ditandai "dalam pemeliharaan" untuk role user.
function MaintenanceView({ t, label, note, onBack }) {
  const amber = "#FFB020";
  return (
    <div style={{ maxWidth: 560, margin: "48px auto 0", padding: "40px 32px", borderRadius: 16, border: `1px solid ${t.line}`, background: t.surface, textAlign: "center", boxShadow: t.shadowSm }}>
      <div style={{ width: 62, height: 62, borderRadius: 16, margin: "0 auto 20px", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(255,176,32,0.13)", border: "1px solid rgba(255,176,32,0.30)" }}>
        <Wrench size={27} color={amber} strokeWidth={2.1} />
      </div>
      <h3 style={{ fontSize: 19, fontWeight: 800, letterSpacing: "-0.02em", color: t.hi, marginBottom: 8 }}>
        {label} sedang dalam pemeliharaan
      </h3>
      <p style={{ fontSize: 13.5, color: t.mid, lineHeight: 1.6, maxWidth: 400, margin: "0 auto" }}>
        Menu ini untuk sementara kami nonaktifkan karena sedang ditingkatkan. Tim SPM Sumatera sedang mengerjakannya — silakan cek kembali beberapa saat lagi. Terima kasih atas pengertiannya.
      </p>
      {note && (
        <div style={{ marginTop: 18, padding: "11px 14px", borderRadius: 10, background: "rgba(255,176,32,0.09)", border: "1px solid rgba(255,176,32,0.24)", fontSize: 12.5, color: t.hi, lineHeight: 1.55, textAlign: "left", display: "flex", gap: 9 }}>
          <AlertTriangle size={15} color={amber} style={{ flexShrink: 0, marginTop: 1 }} />
          <span><b style={{ color: amber }}>Catatan:</b> {note}</span>
        </div>
      )}
      <button className="back-btn" onClick={onBack} style={{ marginTop: 24, display: "inline-flex" }}>
        <ChevronLeft size={15} /> Kembali ke Daftar Menu
      </button>
    </div>
  );
}

function DashCard({ icon, title, desc, tag, active, onClick, t, d, accent = {} }) {
  const [hov, setHov] = useState(false);
  const ac = {
    color:  accent.color  || t.blue,
    bg:     accent.bg     || t.blueBg,
    bd:     accent.bd     || t.blueBd,
    shadow: accent.shadow || "rgba(237,28,36,0.18)",
  };
  // UPDATE (permintaan user - "redesign seperti menu yang baik tampil di
  // app mobile"): kartu vertikal besar yg di-stack ke bawah (icon di atas,
  // judul, deskripsi 2 baris, baris "Buka modul" terpisah) makan banyak
  // layar & terasa seperti web-card yg di-skala-kecilkan, bukan menu app
  // mobile asli. className "dash-card*" di bawah dipakai CSS media query
  // (lihat buildGlobalCSS, blok @media max-width:640px) utk UBAH TOTAL
  // layout di layar sempit jadi baris horizontal ringkas ala list menu app
  // (icon kiri + judul/subjudul 1 baris + chevron kanan, mirip iOS
  // Settings / app launcher row) - desktop/tablet TIDAK berubah sama
  // sekali, cuma style default (dipakai desktop) + override mobile.
  return (
    <div
      className="dash-card"
      onClick={active ? onClick : undefined}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      style={{
        position: "relative", padding: "23px 22px 20px", borderRadius: 16, overflow: "hidden",
        border: `1px solid ${hov && active ? ac.bd : t.line}`,
        background: t.card, cursor: active ? "pointer" : "not-allowed",
        opacity: active ? 1 : 0.5,
        transition: "border-color .16s, box-shadow .16s, transform .16s",
        boxShadow: hov && active ? `0 14px 30px ${ac.shadow}, ${t.shadowSm}` : t.shadowSm,
        transform: hov && active ? "translateY(-3px)" : "translateY(0)",
        display: "flex", flexDirection: "column", gap: 16,
      }}
    >
      <div className="dash-card-stripe" style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, background: ac.color, opacity: hov && active ? 1 : 0, transition: "opacity .16s" }} />
      <div className="dash-card-top" style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <div className="dash-card-icon" style={{
          width: 44, height: 44, borderRadius: 12, flexShrink: 0,
          display: "flex", alignItems: "center", justifyContent: "center",
          background: hov && active ? ac.color : ac.bg,
          color: hov && active ? "#FFFFFF" : ac.color,
          border: `1px solid ${hov && active ? ac.color : ac.bd}`,
          transition: "background .16s, color .16s, border-color .16s",
        }}>{icon}</div>
        {/* badge "tag" dihapus dari tampilan (permintaan user - "hilangkan
            semua badge nya") - prop `tag` masih diterima/dilewatkan di
            tiap pemanggilan DashCard, cuma ga dirender lagi di sini. */}
      </div>
      <div className="dash-card-text">
        <h3 style={{ fontSize: 16, fontWeight: 700, letterSpacing: "-0.015em", color: t.hi, marginBottom: 6, lineHeight: 1.3 }}>{title}</h3>
        <p style={{
          fontSize: 13, color: t.mid, lineHeight: 1.55, fontWeight: 400,
          display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden",
        }}>{desc}</p>
      </div>
      <div className="dash-card-footer" style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11.5, fontWeight: 600, letterSpacing: "0.02em", color: active ? ac.color : t.lo }}>
        {active ? "Buka modul" : "Terkunci"}<ChevronRight size={13} strokeWidth={2} style={{ transform: hov && active ? "translateX(2px)" : "none", transition: "transform .16s" }} />
      </div>
      {/* Chevron khusus mobile - sembunyi di desktop (CSS), muncul di kanan
          tengah baris saat layout jadi horizontal. */}
      <div className="dash-card-chevron-mobile" style={{ color: active ? ac.color : t.lo }}>
        <ChevronRight size={18} strokeWidth={2.2} />
      </div>
    </div>
  );
}

function LoadingScreen({ blank }) {
  // BARU (permintaan user - "animasinya sudah bagus saat berhasil login
  // sehingga tidak perlu lagi ada logo sandra loadingnya setelah berhasil
  // masuk, langsung masuk ke halaman beranda saja"): animasi sukses di
  // halaman login (LoginSuccessOverlay) sudah cukup sbg transisi - logo
  // Sandra yang muter2 lagi di sini (loading screen dashboard) jadi
  // duplikat/berlebihan kalau baru saja lewat animasi sukses login.
  // `blank` di-set true HANYA utk render loading PERTAMA persis sesudah
  // login (lihat flag sessionStorage "sandra_skip_dashboard_loading" di
  // bawah) - render background polos tanpa logo sampai data siap, BUKAN
  // dihilangkan sepenuhnya utk semua kasus (refresh manual/navigasi
  // langsung ke /dashboard tetap tampilkan logo loading seperti biasa).
  if (blank) {
    return <div style={{ width:"100%", height:"100vh", background:"var(--background,#F4F4F7)" }} />;
  }
  return (
    <div style={{ width:"100%", height:"100vh", display:"flex", alignItems:"center", justifyContent:"center", background:"var(--background,#F4F4F7)" }}>
      <HubLogoLoader variant="sandra" logoSize={88} />
    </div>
  );
}

function SidebarToggleBtn({ collapsed, onToggle, t }) {
  const [hov, setHov] = useState(false);
  return (
    <button onClick={onToggle} onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      title={collapsed ? "Tampilkan sidebar" : "Sembunyikan sidebar"}
      style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 32, height: 32, borderRadius: 8, border: `1px solid ${hov ? t.blueBd : t.line}`, background: hov ? t.blueSoft : t.inputBg, cursor: "pointer", outline: "none", flexShrink: 0, color: hov ? t.blue : t.mid, transition: "all .15s" }}>
      {collapsed ? <PanelLeftOpen size={15} strokeWidth={1.8} /> : <PanelLeftClose size={15} strokeWidth={1.8} />}
    </button>
  );
}

function RoleBadge({ role, t }) {
  const cfg = ROLE_BADGE[role] || ROLE_BADGE["admin_partner_mdi"];
  // CSE/SDP use blue badge colors (not t.blue which is the brand red)
  const isSdpRole = role === "cse_rse";
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 4,
      fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase",
      padding: "2px 7px", borderRadius: 4,
      background: isSdpRole ? t.blueBadgeBg : t[cfg.bg],
      color:      isSdpRole ? t.blueBadge   : t[cfg.color],
      border:     `1px solid ${isSdpRole ? t.blueBadgeBd : t[cfg.bd]}`,
    }}>
      <Shield size={9} />{role?.replace(/_/g, " ")}
    </span>
  );
}

function PnlPickerPrompt({
  t, d, isSPM, isMPX, isIOHAny, iohLockedRegion,
  regions, filteredPartners, availableTypes, availableBranches,
  activeRegion, setActiveRegion, activePartner, setActivePartner,
  activeType, setActiveType, activeBranch, setActiveBranch, onBack,
  partnerOptionLabel,
}) {
  const hasPartner    = !!activePartner;
  const hasBranch     = !!activeBranch;
  const typeAmbiguous = hasPartner && availableTypes.length > 1 && activeType === "ALL";
  const headline = !hasPartner
    ? (isMPX ? "Partner kamu sedang dimuat" : iohLockedRegion ? `Pilih partner dari region ${iohLockedRegion}` : "Pilih partner untuk membuka laporan")
    : typeAmbiguous ? "Partner ini punya beberapa tipe (MPC/MP3)"
    : !hasBranch ? "Partner ini punya beberapa area" : "Konteks laporan siap";
  const sub = !hasPartner ? "Filter di bawah ini sinkron dengan sidebar — atur dari mana saja."
    : typeAmbiguous ? "Pilih salah satu tipe agar daftar area tepat."
    : !hasBranch ? "Pilih salah satu area untuk melanjutkan." : "Memuat tab laporan…";

  return (
    <div style={{ maxWidth: 560, margin: "40px auto 0", padding: "36px 32px 32px", borderRadius: 14, border: `1px dashed ${t.blueBd}`, background: t.blueSoft }}>
      <div style={{ textAlign: "center", marginBottom: 24 }}>
        <div style={{ width: 56, height: 56, borderRadius: 14, background: "linear-gradient(135deg, #ED1C24 0%, #C6168D 100%)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px", boxShadow: "0 6px 18px rgba(237,28,36,0.30)" }}>
          <SlidersHorizontal size={24} color="#FFFFFF" strokeWidth={2.2} />
        </div>
        <h3 style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-0.025em", color: t.hi, marginBottom: 6 }}>{headline}</h3>
        <p style={{ fontSize: 13, color: t.mid, lineHeight: 1.55, maxWidth: 380, margin: "0 auto" }}>{sub}</p>
      </div>
      <div style={{ padding: 18, borderRadius: 10, background: t.card, border: `1px solid ${t.line}`, display: "flex", flexDirection: "column", gap: 14 }}>
        {isSPM && (
          <FilterSelect label="Region" icon={<Globe size={12} />} value={activeRegion}
            onChange={v => { setActiveRegion(v); setActivePartner(""); setActiveBranch(""); setActiveType("ALL"); }} t={t} d={d}>
            <option value="SUMATERA">Seluruh Sumatera</option>
            {regions.map(r => <option key={r} value={r}>{r}</option>)}
          </FilterSelect>
        )}
        {iohLockedRegion && (
          <div style={{ padding: "8px 11px", borderRadius: 7, fontSize: 11.5, fontWeight: 600, background: t.yellowBg, border: `1px solid ${t.yellowBd}`, color: t.yellow, display: "flex", alignItems: "center", gap: 7 }}>
            <Globe size={12} style={{ flexShrink: 0 }} />Region terkunci: {iohLockedRegion}
          </div>
        )}
        <FilterSelect label="Nama Partner" icon={<Building2 size={12} />} value={activePartner} displayValue={activePartner}
          onChange={v => { setActivePartner(v); setActiveBranch(""); setActiveType("ALL"); }} t={t} d={d} disabled={isMPX}>
          <option value="" disabled>Pilih Partner</option>
          {filteredPartners.map(p => <option key={p} value={p} style={{ color: t.hi }}>{partnerOptionLabel ? partnerOptionLabel(p) : p}</option>)}
        </FilterSelect>
        {hasPartner && availableTypes.length > 1 && (
          <FilterSelect label="Tipe (MPC / MP3)" icon={<SlidersHorizontal size={12} />} value={activeType}
            onChange={v => { setActiveType(v); setActiveBranch(""); }} t={t} d={d}>
            <option value="ALL">Semua Tipe</option>
            {availableTypes.map(tp => <option key={tp} value={tp}>{tp}</option>)}
          </FilterSelect>
        )}
        <FilterSelect
          label={typeAmbiguous ? "Area (pilih Tipe dulu)" : availableBranches.length > 1 ? "Area (pilih salah satu)" : "Area"}
          icon={<Store size={12} />} value={activeBranch} onChange={v => setActiveBranch(v)}
          t={t} d={d} disabled={!hasPartner || typeAmbiguous}>
          <option value="" disabled>Pilih Area</option>
          {availableBranches.map(b => <option key={b} value={b}>{b}</option>)}
        </FilterSelect>
      </div>
      <div style={{ marginTop: 18, display: "flex", justifyContent: "center" }}>
        <button onClick={onBack} className="back-btn"><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function DashboardPage() {
  const router = useRouter();
  const [loading,           setLoading]          = useState(true);
  // BARU: true HANYA utk 1x render loading PERTAMA tepat sesudah login
  // sukses (lihat LoginSuccessOverlay di /sandra/login) - supaya tidak ada
  // logo Sandra loading screen yang terasa duplikat sesudah animasi sukses
  // login. Dibaca sekali dari sessionStorage lalu LANGSUNG dihapus, jadi
  // refresh manual/navigasi lain ke /dashboard tetap dapat loading screen
  // normal (dgn logo) seperti biasa.
  const [skipLoadingLogo] = useState(() => {
    try {
      if (typeof window !== "undefined" && sessionStorage.getItem("sandra_skip_dashboard_loading") === "1") {
        sessionStorage.removeItem("sandra_skip_dashboard_loading");
        return true;
      }
    } catch { /* sessionStorage bisa diblokir di beberapa browser/mode - aman diabaikan */ }
    return false;
  });
  const [profile,           setProfile]          = useState(null);
  // FIX (permintaan user - "mengapa saat refresh browser dia selalu kembali
  // ke Daftar Menu bukan ke laman terakhir yg sedang dibuka"): seluruh
  // dashboard ini 1 halaman (/dashboard), modul aktif cuma disimpan di state
  // `view` - begitu di-refresh, reset ke "overview". Sekarang view terakhir
  // di-restore dari localStorage (pola sama spt init `theme` di bawah).
  const [view,              setView]             = useState(() => {
    try {
      if (typeof window !== "undefined") return localStorage.getItem("sh-last-view") || "overview";
    } catch { /* localStorage bisa diblokir di beberapa browser/mode - aman diabaikan */ }
    return "overview";
  });
  const [theme,             setTheme]            = useState(() =>
    typeof window !== "undefined"
      ? (localStorage.getItem("hub-theme") || localStorage.getItem("sh-theme") || "dark")
      : "dark"
  );
  const [profileOpen,       setProfileOpen]      = useState(false);
  const [editingName,       setEditingName]      = useState(false);
  const [nameDraft,         setNameDraft]        = useState("");
  const [savingName,        setSavingName]       = useState(false);
  const [navOpen,           setNavOpen]          = useState(true);
  const [sidebarCollapsed,  setSidebarCollapsed] = useState(false);
  // CUTOVER V2 (permintaan user - "untuk v2 gunakan mapping partner ke mc
  // menggunakan mf_dse_database"): V1 (pnl_reports) masih pakai
  // partner_branches (dikelola manual lewat PNL Admin Panel, lihat
  // refreshBranches di bawah) - V2 (pnl_reports_v2) sekarang live dari
  // mf_dse_database (mdi=partner, mc=branch, region) supaya SELALU ikut
  // data User Management terbaru, ga ada lagi daftar partner yg beda
  // ejaan/basi kayak di partner_branches. RLS mf_dse_database sendiri yg
  // membatasi baris sesuai role (admin_mc/admin_area/dst), jadi query V2
  // di bawah TIDAK perlu filter manual partner_name/region lagi.
  const [masterDataV1,      setMasterDataV1]     = useState([]);
  const [masterDataV2,      setMasterDataV2]     = useState([]);
  const masterData = useMemo(() => (PNL_MPX_V2_VIEWS.has(view) ? masterDataV2 : masterDataV1), [view, masterDataV1, masterDataV2]);
  // regions diturunkan otomatis dari masterData yg lagi aktif (bukan state
  // terpisah yg di-set manual) - supaya daftar Region di sidebar selalu
  // konsisten sama sumber data V1/V2 yg lagi dipakai.
  const regions = useMemo(() => [...new Set(masterData.map(i => i.region).filter(Boolean))].sort(), [masterData]);
  const [activeRegion,      setActiveRegion]     = useState("SUMATERA");
  const [activePartner,     setActivePartner]    = useState("");
  const [activeType,        setActiveType]       = useState("ALL");
  const [activeBranch,      setActiveBranch]     = useState("");
  const [activeMonth,       setActiveMonth]      = useState(getCurrentMonth);
  const [activeYear,        setActiveYear]       = useState(getCurrentYear);
  const [formDirty,         setFormDirty]        = useState(false);
  // BARU (permintaan user - "berarti dihilangkan saja khusus saat step
  // 2"): Langkah 2 (SDM) di Form Pengeluaran ga pernah pakai filter Area
  // global ini (punya filter Region/Area/Depo sendiri) - dilaporkan dari
  // PNL_FormPengeluaranV2 lewat onStepChange, dipakai utk nyembunyiin
  // filter Area di navbar atas khusus pas di Langkah itu, spy ga kesan
  // keliru seolah2 ngaruh ke SDM.
  const [pengeluaranStep,   setPengeluaranStep]  = useState(1);
  const [exitConfirm,       setExitConfirm]      = useState(false);
  const [pendingView,       setPendingView]      = useState(null);
  const [mobileOpen,        setMobileOpen]       = useState(false);
  const [disabledMonthsMap, setDisabledMonthsMap] = useState(new Map());
  // UPDATE (permintaan user - "untuk menu besarnya akan muncul di header
  // atas saja dan bisa dropdown dengan arrow penanda dan ui yang sangat
  // bagus, disamping kiri dari button show sidebar"): `category` modul DSE
  // Prod & AR (Penjualan&AR DSE / AR DSO / AR HoA) di-LIFT ke sini (dulu
  // state lokal di dalam DSE_ProdAR.jsx) supaya bisa dikontrol dari
  // dropdown di header - dikirim turun ke <DSE_ProdAR /> sebagai props.
  // UPDATE (permintaan user - "pindahin dropdown-nya ke dalam card title,
  // bukan di app bar lagi"): dropdown pemilih category (tombol + portal
  // menu) dipindah seluruhnya ke dalam DSE_ProdAR.jsx (nempel di title
  // card-nya sendiri) - state `dseCategory` TETAP di-lift di sini (masih
  // dipakai sidebar submenu "Prod. & AR" & dikirim turun sbg props ke
  // <DSE_ProdAR category=.. setCategory=.. />), cuma UI dropdown app-bar-nya
  // (dseCategoryOpen/Pos + refs + effect positioning) sudah tidak dipakai lagi
  // & dihapus.
  const [dseCategory,       setDseCategory]      = useState("dse");
  // Grup "Archive" di Overview — menu lama yang dipertimbangkan dihapus ke
  // depannya, tapi code-nya sengaja belum disentuh/dihapus. Lihat-lihat saja
  // di sini, disembunyikan (collapsed) secara default supaya overview tidak
  // penuh; tidak mengubah role gating/akses sama sekali.
  const [archiveOpen,       setArchiveOpen]      = useState(false);
  const [sidebarArchiveOpen, setSidebarArchiveOpen] = useState(false);
  // "User Management" bisa kelola beberapa role berbeda, tapi detail
  // tiap role beda-beda (permintaan user - "ada button Pilih Role, karena
  // beda beda untuk detailnya") - umRole nyimpen role yg sedang dipilih,
  // defaultnya admin_partner_mdi karena itu yg udah ada implementasinya (bukan
  // "Admin MC" - itu istilah beda, permintaan user: "admin MC itu bukan
  // finance mpx").
  const [umRole,            setUmRole]             = useState("admin_mc");
  // DTU: mapping TL/AE/SM bisa diubah dari menu DTU (tab Roster) maupun User Management - tab awal saat pindah laman
  const [dtuInitTab,        setDtuInitTab]         = useState(null);
  // Sub-menu langsung ke 4 modul di dalam "MPX P&L Report" — collapsed
  // default; klik label menu tetap buka layar PNL_MPX_Menu, chevron ini
  // cuma pintasan sidebar.
  const [pnlGroupOpen,      setPnlGroupOpen]     = useState(false);
  const [pnlV2GroupOpen,    setPnlV2GroupOpen]   = useState(false);
  const [prodArOpen,        setProdArOpen]       = useState(false);

  // ── Role flags ────────────────────────────────────────────────────────────
  // MULTI-ROLE (permintaan user - role bisa ganda, hak akses digabung,
  // "kalau terdaftar di dua role... bisa edit maka dia akan bisa edit"):
  // isSPM/isMPX/isAdminArea sekarang baca GABUNGAN role (profile.roles,
  // lihat my_roles() RPC di atas), bukan cuma profile.role tunggal -
  // supaya akun yg terdaftar di >1 role (co: admin_partner_mdi + admin_area)
  // dapat SEMUA gate yg relevan utk SETIAP role-nya, bukan cuma satu.
  // FIX (permintaan user - "di level circle dia bisa export data seperti
  // SPM Sumatera, circle di atas partner jadi bisa lihat semua partner, UI
  // sama persis spt SPM Sumatera, akses penuh MDI PNL Report"): role yg
  // sebenarnya ditulis ke profiles.role oleh mf_dse_admin_circle_login_apply
  // adalah "admin_circle" (lihat ROLE_LABEL di /sandra/login: admin_circle
  // = "Circle") - tapi gate isSPM di sini SELAMA INI cuma cek string
  // "circle" (TIDAK PERNAH ada baris profiles.role = 'circle' di DB sama
  // sekali, murni typo/salah nama) - jadi akun Circle sebenarnya TIDAK
  // PERNAH dapat isSPM=true, meski kodenya kelihatan sudah menyediakan
  // slot utk itu. Diganti ke nama role yg benar - RLS tabel PNL V2
  // (pnl_reports_v2 + 5 tabel pnl_pengeluaran_*_v2) sudah dilengkapi policy
  // SELECT read-only utk admin_circle (lihat migrasi
  // add_admin_circle_read_access_pnl_v2) yg otomatis mencakup SEMUA
  // partner/branch/mc di dalam circle yg dia pegang (bukan cuma 1 partner).
  const isSPM       = hasAnyRole(profile, ["spm_sumatera", "admin_circle"]);
  // "User Management" HARUS tetap eksklusif spm_sumatera asli - role
  // "admin_circle" dapat semua gate isSPM lainnya, tapi bukan ini.
  const isTrueSPM   = hasRole(profile, "spm_sumatera");
  // MIGRASI ROLE (permintaan user - Admin MC pindah dari "admin_partner_mdi"
  // ke "admin_mc" sbg role sendiri) - dual-support sementara spy akun
  // yg belum/sudah dimigrasi di DB sama2 tetap dikenali.
  const isMPX       = hasAnyRole(profile, ["admin_partner_mdi", "finance_mpx", "admin_mc"]);
  // FIX AKSES (permintaan user - "admin mc sama sekali tidak bisa akses
  // laporan pnl"): isMPX sengaja men-cakup admin_mc utk keperluan LAIN
  // (akses Prod & AR, exclusion eksplisit "!isMPX" di menu2 V1/Payout
  // Tracker) - tapi utk menu "MDI P&L Report" V2 (summary-v2/pendapatan-v2/
  // pengeluaran-v2/control-center-v2/pivot-summary-v2), isMPX dipakai
  // sbg syarat AKSES (bukan exclude), jadi admin_mc ikut ke-include scr
  // tidak sengaja. Dipisah jadi flag sendiri, HANYA dipakai di gate2 MDI
  // P&L Report V2 di bawah - tidak mengubah perilaku isMPX di tempat lain.
  const isAdminMcOnlyRole = hasRole(profile, "admin_mc");
  const isMpxPnlV2Allowed = isMPX && !isAdminMcOnlyRole;
  // FIX AKSES (audit user - "pastikan 100persen tidak ada bug"): role baru
  // admin_area sebelumnya ga ke-handle sama sekali di gating sidebar/menu
  // halaman ini - karena kebanyakan gate di bawah pakai pola "!isMPX" (bukan
  // whitelist role), admin_area ke-lolos ke menu2 yg bukan wewenangnya (MPX
  // P&L Report, Payout Tracker) SEKALIGUS ke-block dari menu yg SEHARUSNYA
  // dia akses (Prod. & AR, khususnya tab HoA AR). isAdminArea ditambahkan
  // eksplisit supaya kedua arah itu dibenerin.
  const isAdminArea = hasRole(profile, "admin_area");
  // Partner Level/Circle/Region Level (permintaan user - "Tambahkan
  // Partner Level, Circle, Region Level dari data dse itu juga") - awalnya
  // READ-ONLY total (cuma lihat Prod. & AR scoped ke pt_name/circle/region
  // masing2 via RLS di DB). UPDATE (permintaan user - "mengapa view only
  // harusnya partner bisa isi"): admin_partner (Partner Level SEBENARNYA,
  // 1 MDI) SEKARANG dapat EDIT juga - diikutkan ke canEditPendapatan/
  // canEdit & menu "MDI P&L Report" (lihat isAdminPartnerRole di bawah),
  // partner-nya dikunci ke profile.partner_name sendiri (lihat canPnl).
  // admin_circle/admin_region TETAP read-only & tidak dapat akses PNL MPX
  // (scope mereka lintas-partner, bukan 1 partner spesifik).
  // UPDATE (permintaan user - "1. Dashboard, DF&Champions, Raw Data = per
  // partner, 2. +YTD Summary = per region, 3. +Forecast = all circle
  // Sumatera"): ketiga role ini SEKARANG dapat akses Payout Tracker juga,
  // tapi scoped bertingkat sesuai role - admin_partner cuma lihat
  // Dashboard/Distribution Fee & Champions/Raw Data partner sendiri,
  // admin_region tambah YTD Summary (region sendiri), admin_circle tambah
  // Forecast (tanpa filter - circle Sumatera penuh). Scope tab diatur di
  // ROLE_VIEWS/ROLE_KIND PayoutTracker.jsx, scope DATA (partnerName/
  // regionFilter) dikunci dari profiles.partner_name (diisi otomatis oleh
  // mf_dse_admin_partner_login_apply / mf_dse_admin_region_login_apply -
  // bisa berisi >1 nilai dipisah koma kalau 1 email terdaftar di >1
  // partner/region).
  const isAdminLevel = hasAnyRole(profile, ["admin_partner", "admin_circle", "admin_region"]);
  const isAdminPartnerRole = hasRole(profile, "admin_partner");
  const isAdminRegionRole  = hasRole(profile, "admin_region");
  // FIX (permintaan user - "menu yang muncul hanyalah MDI P&L Report & Prod.
  // & AR untuk admin_circle, admin_region"): akun yg MURNI admin_circle dan/
  // atau admin_region (bukan sekaligus spm_sumatera / admin_partner yg punya
  // set menu sendiri) dibatasi HANYA 2 menu itu - Payout Tracker, Smart Mail,
  // SDP Management, DTU Vanity Number & grup Archive disembunyikan utk mereka.
  const isCircleOrRegionOnly = hasAnyRole(profile, ["admin_circle", "admin_region"])
    && !hasRole(profile, "spm_sumatera") && !hasRole(profile, "admin_partner");
  // ROLE MONITORING (view-only, HOA/HOR/DSO-DSP) - hanya boleh lihat MDI P&L
  // Report + Prod & AR (incl. Control Center), semua read-only & scoped (RLS).
  // Menu lain (Payout, Smart Mail, SDP, DTU, Archive, MDI Dashboard) disembunyikan.
  const isMonitoring = hasAnyRole(profile, ["monitoring_area", "monitoring_region", "monitoring_district"]);
  // Gabungan "viewer terbatas": circle/region-only ATAU monitoring -> set menu minimal.
  const isRestrictedViewer = isCircleOrRegionOnly || isMonitoring;
  const isIOHAny    = IOH_ROLES.has(profile?.role);
  const isSFM       = SFM_ROLES.has(profile?.role);
  const canMfts     = isSPM || isIOHAny || isSFM;
  const isCSE       = profile?.role === "cse_rse";
  const isBSM       = profile?.role === "bsm";
  const isPICRegion = profile?.role === "pic_region";
  const isSDPMember = isCSE || isBSM || isPICRegion;   // bisa akses SDP Status Form

  const iohLockedRegion = IOH_ROLE_REGION_MAP[profile?.role] ?? null;
  // Region efektif untuk memfilter tampilan (payout/MFTS):
  //  • IOH regional  → region terkunci (mis. NORTH SUMATERA)
  //  • IOH Sumatera (internal_ioh) → mengikuti pilihan "Region View" di sidebar
  //    ("SUMATERA" = seluruh region → null = tidak difilter)
  const iohRegionView   = iohLockedRegion || (isIOHAny && activeRegion !== "SUMATERA" ? activeRegion : null);
  const isReadOnly      = isIOHAny;
  const canMonitor      = isSPM || isIOHAny || isMPX;
  const canSdp          = isSPM || isSDPMember || isIOHAny;   // IOH: lihat saja (read-only)
  // DTU Vanity Number: SPM, Admin Circle (verifikasi + upload GA), Admin Partner (MDI) & Admin Area (upload/alokasi). Admin MC sengaja TIDAK.
  const canDtu          = hasAnyRole(profile, ["spm_sumatera", "admin_circle", "admin_partner", "admin_area"]);
  const canReportMerge   = isSPM || isIOHAny;   // Report Merge: SPM Sumatera + Internal IOH, Admin Partner (MDI) TIDAK boleh
  // Audiens asli menu "MPX P&L Report V1" di sidebar (permintaan user -
  // "untuk mpx p&l report v1 pindahkan ke archive") - dipisah jadi
  // variabel sendiri krn skrg dipakai di 2 tempat: nentuin isi grup
  // Archive (lihat di bawah) DAN nentuin apakah header "Archive" itu
  // sendiri perlu tampil utk user yg cuma eligible V1 ini (bukan isSPM).
  const canSeeV1PnL      = !isMPX && !isAdminArea && (canMonitor || !isSDPMember || isSPM);

  // ── Kontrol ketersediaan menu (maintenance per-role, diatur SPM) ────────────
  const [menuStatus, setMenuStatus] = useState(new Map()); // menu_key -> { status, note }
  useEffect(() => {
    if (!profile?.role || isSPM) { setMenuStatus(new Map()); return; } // SPM tak terpengaruh
    let alive = true;
    supabase.from("app_menu_status").select("menu_key, status, note").eq("role", profile.role)
      .then(({ data }) => { if (alive) setMenuStatus(new Map((data || []).map(r => [r.menu_key, r]))); });
    return () => { alive = false; };
  }, [profile?.role, isSPM]);
  const menuMaint  = (mk) => !isSPM && menuStatus.get(mk)?.status === "maintenance";
  const viewMenuKey    = menuKeyForView(view);
  const viewUnderMaint = !!CONTROLLABLE_MENUS[viewMenuKey] && menuMaint(viewMenuKey);

  // ── PNL form access ───────────────────────────────────────────────────────


  const availableYears  = useMemo(() => Array.from({ length: CURRENT_YEAR - 2026 + 1 }, (_, i) => (2026 + i).toString()).reverse(), []);
  // CUTOVER V1/V2 (permintaan user - "untuk start periode di v2 ini hanya
  // dari OKT 2026 dan untuk v1 hanya sampai SEP 2026"): sidebar date-picker
  // ini SATU state global (activeMonth/activeYear) dipakai bareng oleh form
  // V1 (summary/pendapatan/pengeluaran, nulis ke pnl_reports) & V2
  // (summary-v2/pendapatan-v2/pengeluaran-v2, nulis ke pnl_reports_v2) -
  // supaya ga ada bulan yg kepilih dobel di 2 sistem, daftar bulan yg
  // tampil dibatasi sesuai modul mana yg lagi dibuka (PNL_MPX_VIEWS vs
  // PNL_MPX_V2_VIEWS, sudah didefinisikan di atas).
  const availableMonths = useMemo(() => {
    const base = Number(activeYear) === CURRENT_YEAR ? MONTHS.slice(0, CURRENT_MONTH_INDEX + 1) : MONTHS;
    const y = Number(activeYear);
    if (PNL_MPX_V2_VIEWS.has(view)) {
      if (y < 2026) return [];
      if (y === 2026) return base.slice(9); // Oktober, November, Desember
      return base; // 2027 dst: tanpa batas atas
    }
    if (PNL_MPX_VIEWS.has(view)) {
      if (y > 2026) return []; // V1 dihentikan per September 2026, tidak ada periode setelahnya
      if (y === 2026) return base.slice(0, 9); // Januari..September
      return base;
    }
    return base;
  }, [activeYear, view]);

  const activeContextDisabledMonths = useMemo(() => {
    if (!activePartner || !activeBranch) return new Set();
    const resolvedType = (activeType && activeType !== "ALL") ? activeType
      : masterData.find(i => i.partner_name === activePartner && i.branch_name === activeBranch)?.mpc_mp3;
    if (!resolvedType) return new Set();
    const key = `${activePartner}|${activeBranch}|${resolvedType}|${activeYear}`;
    return disabledMonthsMap.get(key) || new Set();
  }, [disabledMonthsMap, activePartner, activeBranch, activeType, activeYear, masterData]);

  useEffect(() => {
    if (activeContextDisabledMonths.has(activeMonth)) {
      const fallback = availableMonths.find(m => !activeContextDisabledMonths.has(m));
      if (fallback) setActiveMonth(fallback);
    }
  }, [activeContextDisabledMonths, activeMonth, availableMonths]);

  const d = theme === "dark";
  const v2t = useMemo(() => mkV2Theme(d), [d]);
  const t = tk(d);
  const toggleTheme = () => { const next = d ? "light" : "dark"; setTheme(next); localStorage.setItem("hub-theme", next); localStorage.setItem("sh-theme", next); };

  // ── Init ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    setTheme(localStorage.getItem("hub-theme") || localStorage.getItem("sh-theme") || "dark");
    const sc = localStorage.getItem("sh-sidebar-collapsed");
    if (sc) setSidebarCollapsed(sc === "true");

    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return router.push("/sandra/login");

      // FIX (temuan user - "saya memindahkan mapping partnernya namun saat
      // saya refresh ini dia tetap akses partner lamanya"): profiles.role/
      // partner_name/dst cuma di-generate SEKALI saat login (lihat
      // handleVerifyOtp di /sandra/login), jadi kalau admin ganti mapping
      // Partner/Circle/Region/MC/Area SETELAH user itu login, sesi yang
      // sedang aktif tidak pernah tahu - tetap pakai partner_name lama
      // sampai user logout+login ulang manual. Sekarang re-sync OTOMATIS
      // best-effort di setiap load dashboard (refresh termasuk) - panggil
      // ulang SEMUA login_apply RPC (persis pola di /sandra/login) sebelum
      // baca tabel profiles, supaya profiles selalu mengikuti mapping yg
      // LIVE tanpa perlu logout manual.
      // FIX (ditemukan saat audit menyeluruh admin_partner/admin_region -
      // permintaan user "coba check sekali lagi fitur2 di admin region dan
      // partner apakah sudah berjalan sempurna"): urutan panggilan di sini
      // MENENTUKAN siapa yg "menang" menulis profiles.partner_name (semua
      // RPC ini upsert ke kolom yg SAMA, yg terakhir jalan menimpa yg
      // sebelumnya). Urutan lama (mc, area, partner, circle, region) bikin
      // akun dgn role geografis (area/circle/region) YG JUGA punya role
      // mc/partner (akun dobel-role, mis. mc+area atau partner+region)
      // berakhir dgn profiles.partner_name berisi daftar BRANCH/REGION,
      // BUKAN nama Partner/mdi asli - padahal partner_name dipakai di
      // banyak tempat (canPnl, PayoutTracker, dll) sbg "partner tunggal
      // milik user ini". Ditemukan nyata di 6+ akun produksi kombinasi
      // mc+area & 1 akun admin_partner+admin_region - bikin Form
      // Pendapatan/Pengeluaran V2 macet selamanya di layar "Memuat tab
      // laporan...". Fix: role GEOGRAFIS (area/circle/region) dipanggil
      // DULU, baru mc/partner TERAKHIR - supaya identitas partner/mdi
      // (yg lebih sering dipakai sbg "partner tunggal") selalu menang
      // kalau akunnya dobel-role. Urutan ini WAJIB disamakan persis di
      // /sandra/login/page.jsx (handleVerifyOtp) - jangan diubah salah
      // satu saja.
      try { await supabase.rpc("mf_dse_admin_area_login_apply", { p_email: user.email }); } catch { /* best-effort */ }
      try { await supabase.rpc("mf_dse_admin_circle_login_apply", { p_email: user.email }); } catch { /* best-effort */ }
      try { await supabase.rpc("mf_dse_admin_region_login_apply", { p_email: user.email }); } catch { /* best-effort */ }
      // ROLE MONITORING (HOA/HOR/DSO-DSP dari file IS_Participant) - set role
      // monitoring_area/region/district bila email terdaftar (view-only).
      // Tidak men-demote role admin yg lebih tinggi (lihat fungsi SQL-nya).
      try { await supabase.rpc("mf_monitoring_login_apply", { p_email: user.email }); } catch { /* best-effort */ }
      try { await supabase.rpc("mf_dse_admin_mc_login_apply", { p_email: user.email }); } catch { /* best-effort */ }
      try { await supabase.rpc("mf_dse_admin_partner_login_apply", { p_email: user.email }); } catch { /* best-effort */ }

      const { data: prof } = await supabase.from("profiles").select("*").eq("id", user.id).single();

      // MULTI-ROLE (permintaan user - "ini role akan ada beberapa dan bisa
      // menggunakan email yang sama, jadi nanti hak akses teratas digabung
      // gabung"): selain role utama (profiles.role, TIDAK diubah/dihapus -
      // tetap dipakai sbg fallback), 1 akun sekarang bisa punya role
      // TAMBAHAN (tabel profile_extra_roles). my_roles() RPC mengembalikan
      // gabungan role utama + tambahan sbg array - dipasang sbg prof.roles
      // supaya semua pengecekan akses di komponen (isMPX/isAdminArea/dst)
      // bisa baca SELURUH role yg dimiliki, bukan cuma satu. Kalau RPC
      // gagal/kosong, fallback ke [prof.role] saja (perilaku lama, aman).
      if (prof && prof.role) {
        const { data: rolesData } = await supabase.rpc("my_roles");
        prof.roles = Array.isArray(rolesData) && rolesData.length ? rolesData : [prof.role];
      }

      // FIX KEAMANAN (permintaan user - "saya takutnya bisa mengakses data
      // lain padahal login gagal"): sebelumnya kalau baris `profiles` tidak
      // ada / role-nya null (misal krn RPC mf_dse_admin_mc_login_apply gagal
      // diam2 - lihat bug yg baru diperbaiki), SEMUA pengecekan "role ===
      // admin_partner_mdi" dst di bawah ini jadi FALSE, jadi query partner_branches
      // MELEWATI filter partner_name/region yang seharusnya membatasi akses -
      // akibatnya user yg profilnya rusak/kosong ini tetap bisa lihat SEMUA
      // partner (termasuk yang bukan tanggung jawabnya), bukan cuma yg
      // ditentukan role-nya. Sekarang: profil tidak ditemukan = jangan
      // percaya sesi ini sama sekali - paksa logout & balik ke login, JANGAN
      // lanjut render dashboard dengan akses default yang longgar.
      if (!prof || !prof.role) {
        await supabase.auth.signOut();
        router.replace("/sandra/login?error=profile_missing");
        return;
      }

      // Agency: bukan user dashboard internal → arahkan ke portal agency
      if (prof?.role === "agency") return router.replace("/agency");

      // CSE/SDP/BSM/PIC: tidak perlu load partner_branches
      const isCseOrSdp = prof?.role === "cse_rse" || prof?.role === "bsm" || prof?.role === "pic_region";
      let mapData = [];
      if (!isCseOrSdp) {
        let query = supabase.from("partner_branches").select("*").order("partner_name", { ascending: true });
        if (prof?.role === "admin_partner_mdi" || prof?.role === "admin_mc" || prof?.role === "admin_partner") query = query.eq("partner_name", prof?.partner_name);
        const lockedRegion = IOH_ROLE_REGION_MAP[prof?.role];
        if (lockedRegion) query = query.eq("region", lockedRegion);
        const { data } = await query;
        mapData = data || [];
      }

      // V2 (mf_dse_database): live, RLS-scoped - lihat komentar di deklarasi
      // masterDataV2 di atas. Skip utk role CSE/SDP/BSM/PIC sama seperti V1
      // (role2 itu ga pernah masuk ke modul PNL sama sekali).
      let mapDataV2 = [];
      if (!isCseOrSdp) {
        // FIX (temuan user - "ini harusnya isinya area / branch , bukan mc"):
        // kolom "Kantor Cabang" di grid P&L V2 harus nampilin AREA (branch),
        // BUKAN District (mc) - Pendapatan V2 memang levelnya Area (lihat
        // komentar "untuk income levelnya area" / "area = branch ya").
        // mc tetap dipakai terpisah di modul Depo/Pengeluaran V2 (level
        // District), bukan di sini.
        const { data: dseRows } = await supabase.from("mf_dse_database")
          .select("mdi, branch, region").eq("is_revoked", false).not("mdi", "is", null).not("branch", "is", null);
        const seen = new Set();
        (dseRows || []).forEach((r) => {
          const key = `${r.mdi}|${r.branch}`;
          if (seen.has(key)) return;
          seen.add(key);
          mapDataV2.push({ partner_name: r.mdi, branch_name: r.branch, region: r.region, mpc_mp3: null });
        });
        mapDataV2.sort((a, b) => a.partner_name.localeCompare(b.partner_name));
      }

      setProfile(prof);
      setMasterDataV1(mapData);
      setMasterDataV2(mapDataV2);
      if (prof?.role === "admin_partner_mdi" || prof?.role === "admin_mc" || prof?.role === "admin_partner") setActivePartner(prof?.partner_name || "");
      const lockedRegion = IOH_ROLE_REGION_MAP[prof?.role];
      if (lockedRegion) setActiveRegion(lockedRegion);

      // CSE: default ke SDP Management (Baru) — modul Registrasi hasil rebuild.
      // BSM/PIC Region masih ke sdp-status (Archive) karena modul mereka
      // belum dibangun ulang.
      if (prof?.role === "cse_rse") setView("sdp2");
      else if (isCseOrSdp) setView("sdp-status");

      setLoading(false);
    })();
  }, [router]);

  // ── Disabled months ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!activeYear) return;
    (async () => {
      try {
        const { data, error } = await supabase.from("pnl_disabled_months").select("partner_name,branch_name,mpc_mp3,month,year");
        if (error) { setDisabledMonthsMap(new Map()); return; }
        const map = new Map();
        (data || []).forEach(r => {
          const key = `${r.partner_name}|${r.branch_name}|${r.mpc_mp3}|${String(r.year)}`;
          if (!map.has(key)) map.set(key, new Set());
          map.get(key).add(r.month);
        });
        setDisabledMonthsMap(map);
      } catch (e) { setDisabledMonthsMap(new Map()); }
    })();
  }, [activeYear]);

  useEffect(() => {
    if (!activeYear) return;
    const channel = supabase.channel(`page_dm_${activeYear}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "pnl_disabled_months", filter: `year=eq.${activeYear}` }, (payload) => {
        const { eventType, new: n, old: o } = payload;
        setDisabledMonthsMap(prev => {
          const next = new Map(prev);
          if (eventType === "INSERT" && n) {
            const key = `${n.partner_name}|${n.branch_name}|${n.mpc_mp3}|${String(n.year)}`;
            if (!next.has(key)) next.set(key, new Set());
            next.get(key).add(n.month);
          } else if (eventType === "DELETE" && o) {
            const key = `${o.partner_name}|${o.branch_name}|${o.mpc_mp3}|${String(o.year)}`;
            if (next.has(key)) { const s = new Set(next.get(key)); s.delete(o.month); if (s.size === 0) next.delete(key); else next.set(key, s); }
          }
          return next;
        });
      }).subscribe();
    return () => supabase.removeChannel(channel);
  }, [activeYear]);

  // Auto-refresh saat ROLE akun ini berubah (mis. dipindahkan SPM lewat
  // "Pindahkan" di Mapping & User Management). Begitu profiles.role berubah,
  // laman dimuat ulang supaya langsung tampil sesuai role baru - tanpa logout.
  useEffect(() => {
    if (!profile?.id) return;
    const baselineRole = profile.role;
    const ch = supabase.channel(`profile_role_${profile.id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "profiles", filter: `id=eq.${profile.id}` }, (payload) => {
        const newRole = payload?.new?.role;
        if (newRole && newRole !== baselineRole) {
          try { window.location.reload(); } catch { /* no-op */ }
        }
      }).subscribe();
    return () => supabase.removeChannel(ch);
  }, [profile?.id, profile?.role]);

  const handleToggleSidebar = () => { const next = !sidebarCollapsed; setSidebarCollapsed(next); localStorage.setItem("sh-sidebar-collapsed", String(next)); };

  // UPDATE (permintaan user - "coba perbaiki agar mereka bisa edit nama
  // mereka sendiri"): Admin MC (role admin_partner_mdi, login via OTP email -
  // lihat app/sandra/login-admin-mc) dulu nama tampilannya (profiles.
  // full_name) cuma bisa keisi SEKALI dari RPC mf_dse_admin_mc_login_apply
  // (atau diubah SPM lewat tab Mapping & User Management), tidak pernah
  // bisa diubah sendiri oleh pemiliknya. Sekarang bisa, lewat dropdown
  // profil (pojok kanan atas) - update profiles.full_name milik akun
  // SENDIRI saja (RLS policy "profiles_update_own": id = auth.uid()).
  const saveOwnName = async () => {
    const newName = nameDraft.trim();
    if (!newName || !profile?.id) { setEditingName(false); return; }
    if (newName === profile.full_name) { setEditingName(false); return; }
    setSavingName(true);
    try {
      const { error } = await supabase.from("profiles").update({ full_name: newName }).eq("id", profile.id);
      if (error) throw error;
      setProfile((prev) => (prev ? { ...prev, full_name: newName } : prev));
      setEditingName(false);
    } catch {
      // best-effort - dropdown kecil, cukup biarkan draft tetap kebuka kalau gagal
    } finally {
      setSavingName(false);
    }
  };

  useEffect(() => {
    if (!activePartner || iohLockedRegion) return;
    // FIX (temuan user - "sebutkan region yang ada, misal ada partner
    // yang punya lebih dari satu region"): ada Partner yg beroperasi di
    // >1 region sekaligus (mis. PT Mari Kerja Bersama / PT Sarana Putra
    // Cemerlang di NORTH+SOUTH SUMATERA, PT Trimindo Jaya Mandiri di
    // CENTRAL+NORTH SUMATERA) - utk partner begini, region yg BENAR
    // tergantung Cabang mana yg dipilih, bukan cuma baris pertama partner
    // itu yg kebetulan ketemu duluan di masterData.
    if (activeBranch) {
      const row = masterData.find(i => i.partner_name === activePartner && i.branch_name === activeBranch);
      if (row?.region) setActiveRegion(row.region);
      return;
    }
    // FIX (user - "harusnya tetap bisa dipilih regionnya namun misal
    // regionnya diganti ... tetap bisa otomatis akan pilih salah satu
    // area di region baru yang dipilih"): kalau Cabang BELUM dipilih dan
    // partner-nya multi-region, JANGAN paksa activeRegion ke baris
    // pertama partner itu (dulu bikin race - begitu user ganti Region
    // sendiri & activeBranch sempat kekosongkan, effect ini balik
    // nimpa pilihan user sebelum effect auto-pick cabang sempat jalan).
    // Biarkan activeRegion apa adanya (bisa jadi baru saja diganti user)
    // - begitu cabang baru kepilih (lewat effect auto-pick di bawah),
    // cabang path di atas yg akan mengunci activeRegion dgn benar.
    // Partner SATU region tetap auto-diisi langsung spt sebelumnya.
    const partnerRows = masterData.filter(i => i.partner_name === activePartner);
    const distinctRegions = new Set(partnerRows.map(r => r.region));
    if (distinctRegions.size === 1 && partnerRows[0]?.region) setActiveRegion(partnerRows[0].region);
  }, [activePartner, activeBranch, masterData, iohLockedRegion]);

  const filteredPartners = useMemo(() => {
    let list = masterData;
    if (iohLockedRegion) list = list.filter(i => i.region === iohLockedRegion);
    // BARU (permintaan user - "setelah pilih salah satu partner di
    // central ... harusnya tetap bisa semua partner yang ada"): begitu
    // sudah ada Partner terpilih, activeRegion jadi LABEL turunan dari
    // partner itu (dikunci, lihat FilterSelect Region di atas), BUKAN
    // filter manual lagi - jadi daftar Partner tidak boleh ikut
    // menyempit ke region tsb, supaya user tetap bisa ganti ke partner
    // manapun (termasuk dari region lain). Filter Region hanya
    // menyempitkan daftar Partner SEBELUM ada partner yang dipilih.
    else if (!activePartner && activeRegion !== "SUMATERA") list = list.filter(i => i.region === activeRegion);
    return [...new Set(list.map(i => i.partner_name))];
  }, [masterData, activeRegion, iohLockedRegion, activePartner]);

  // FIX (bugreport user - akun multi-role admin_partner+admin_region
  // "nyangkut" selamanya di layar PnlPickerPrompt walau Partner+Area
  // sudah keisi/"Konteks laporan siap"): dulu isAdminPartnerRole dikunci
  // via exact-string `activePartner !== profile?.partner_name` - utk akun
  // yg JUGA punya role lain (mis. admin_region), auto re-sync profil di
  // tiap load dashboard (lihat fetch user/profiles di atas) memanggil
  // SEMUA login_apply RPC berurutan & yang TERAKHIR jalan "menang" nulis
  // ke profiles.partner_name/role - jadi utk akun ini profiles.partner_name
  // malah kebawa nilai REGION (mis. "CENTRAL SUMATERA") dari
  // mf_dse_admin_region_login_apply, bukan nama Partner - exact-match ke
  // activePartner (nama Partner asli) jadi TIDAK PERNAH cocok, canPnl
  // selalu false. Sekarang cek keanggotaan di `filteredPartners`
  // (sudah RLS-scoped & role-aware lewat masterData) - lebih benar &
  // sekalian membereskan bug lama lain: admin_partner yg pegang >1 mdi
  // (profile.partner_name jadi "PT A, PT B") juga dulu ketolak di partner
  // ke-2 & seterusnya krn exact-string-compare.
  const canPnl = useMemo(() => {
    if (!activePartner || !activeBranch) return false;
    if (isMPX && activePartner !== profile?.partner_name) return false;
    if (isAdminPartnerRole && !filteredPartners.includes(activePartner)) return false;
    const partnerTypes = [...new Set(masterData.filter(i => i.partner_name === activePartner).map(i => i.mpc_mp3))];
    if (partnerTypes.length > 1 && (!activeType || activeType === "ALL")) return false;
    return true;
  }, [activePartner, activeBranch, activeType, isMPX, isAdminPartnerRole, profile?.partner_name, filteredPartners, masterData]);

  const availableTypes = useMemo(() => {
    if (!activePartner) return [];
    return [...new Set(masterData.filter(i => i.partner_name === activePartner).map(i => i.mpc_mp3))];
  }, [masterData, activePartner]);

  const availableBranches = useMemo(() => {
    if (!activePartner) return [];
    return [...new Set(masterData.filter(i => i.partner_name === activePartner && (activeType === "ALL" || i.mpc_mp3 === activeType)).map(i => i.branch_name))];
  }, [masterData, activePartner, activeType]);

  // Kelompokkan availableBranches per region (permintaan user - "pada
  // area juga dibagi sectionnya per region ... tetap menampilkan semua
  // area yang ada di partner dipilih namun disection sesuai regionnya,
  // agar pindah pindahnya tetap mudah dipahami"): daftar Cabang TETAP
  // menampilkan SEMUA cabang milik partner yg aktif (lintas region, TIDAK
  // difilter ke 1 region saja) - cuma dikelompokkan jadi <optgroup> per
  // region spy kelihatan jelas cabang mana masuk region mana, terutama utk
  // partner yg beroperasi di >1 region (co: PT Trimindo Jaya Mandiri).
  const availableBranchGroups = useMemo(() => {
    if (!activePartner || availableBranches.length === 0) return [];
    const byRegion = new Map();
    masterData.forEach(i => {
      if (i.partner_name !== activePartner || !availableBranches.includes(i.branch_name)) return;
      if (!byRegion.has(i.region)) byRegion.set(i.region, new Set());
      byRegion.get(i.region).add(i.branch_name);
    });
    return regions.filter(r => byRegion.has(r)).map(r => ({ region: r, branches: [...byRegion.get(r)] }));
  }, [masterData, activePartner, availableBranches, regions]);

  // Region2 tempat partner yg sedang aktif beroperasi - dipakai utk
  // membatasi opsi dropdown Region begitu Partner terpilih (lihat
  // FilterSelect Region di bawah) supaya Region TETAP bisa diganti, tapi
  // cuma ke region lain milik partner yg sama (bukan clear partner).
  const partnerRegions = useMemo(() => availableBranchGroups.map(g => g.region), [availableBranchGroups]);

  // BARU (permintaan user - "disini bisa ada info berapa region dan
  // berapa area yang dihandle partner tersebut? namun tetap rapi" + lanjutan
  // "tapi disini nya tetap dibuat berapa region berapa areanya, hanya
  // saja pas di klik cukup menampilkan nama partnernya"): dipakai cuma di
  // DAFTAR PILIHAN dropdown Nama Partner (lihat `displayValue` di
  // FilterSelect - kotak yg sudah kepilih tetap nama partner polos).
  const partnerStats = useMemo(() => {
    const map = new Map();
    masterData.forEach(i => {
      if (!i.partner_name) return;
      if (!map.has(i.partner_name)) map.set(i.partner_name, { regions: new Set(), branches: new Set() });
      const e = map.get(i.partner_name);
      if (i.region) e.regions.add(i.region);
      if (i.branch_name) e.branches.add(i.branch_name);
    });
    return map;
  }, [masterData]);
  const partnerOptionLabel = useCallback((p) => {
    const st = partnerStats.get(p);
    if (!st) return p;
    const area = st.branches.size, reg = st.regions.size;
    return reg > 1 ? `${p} — ${reg} region · ${area} area` : `${p} — ${area} area`;
  }, [partnerStats]);

  // BARU (permintaan user - "jika partner dan region belum ada dipilih,
  // berarti bisa langsung pilih cabangnya dulu, nanti bagian partner dan
  // region menyesuaikan"): kalau Partner BELUM dipilih, dropdown Cabang
  // sebelumnya selalu disabled/kosong (availableBranches butuh
  // activePartner). Sekarang begitu Partner belum ada, dropdown Cabang
  // diisi daftar SEMUA kombinasi Partner+Cabang yg ada (ikut filter
  // Region kalau sedang aktif), dikelompokkan per region, label tiap opsi
  // "Nama Partner — Cabang" (karena nama Cabang bisa sama persis milik
  // partner lain, jadi harus digabung sama nama partner spy unik) - pilih
  // salah satu langsung setActivePartner + setActiveBranch sekaligus,
  // Region menyesuaikan sendiri lewat effect yg sudah ada.
  const BRANCH_PICKER_SEP = "\u241F"; // unit separator, aman dari nama partner/cabang asli
  const branchPickerGroups = useMemo(() => {
    if (activePartner) return [];
    let list = masterData;
    if (iohLockedRegion) list = list.filter(i => i.region === iohLockedRegion);
    else if (activeRegion !== "SUMATERA") list = list.filter(i => i.region === activeRegion);
    const seen = new Set();
    const byRegion = new Map();
    list.forEach(i => {
      if (!i.partner_name || !i.branch_name || !i.region) return;
      const key = `${i.partner_name}${BRANCH_PICKER_SEP}${i.branch_name}`;
      if (seen.has(key)) return;
      seen.add(key);
      if (!byRegion.has(i.region)) byRegion.set(i.region, []);
      byRegion.get(i.region).push({ partner_name: i.partner_name, branch_name: i.branch_name });
    });
    return regions.filter(r => byRegion.has(r)).map(r => ({
      region: r,
      items: byRegion.get(r).sort((a, b) => a.partner_name.localeCompare(b.partner_name) || a.branch_name.localeCompare(b.branch_name)),
    }));
  }, [masterData, activePartner, iohLockedRegion, activeRegion, regions]);
  const handleBranchPickerChange = (v) => {
    if (activePartner) { setActiveBranch(v); return; }
    const sepIdx = v.lastIndexOf(BRANCH_PICKER_SEP);
    if (sepIdx < 0) return;
    const partnerName = v.slice(0, sepIdx), branchName = v.slice(sepIdx + BRANCH_PICKER_SEP.length);
    if (!partnerName || !branchName) return;
    setActivePartner(partnerName);
    setActiveType("ALL");
    setActiveBranch(branchName);
  };


  useEffect(() => {
    if (availableTypes.length === 1) setActiveType(availableTypes[0]);
    else if (activeType !== "ALL" && !availableTypes.includes(activeType)) setActiveType("ALL");
  }, [availableTypes, activePartner]);

  useEffect(() => {
    if (availableBranches.length === 1) setActiveBranch(availableBranches[0]);
    else if (!availableBranches.includes(activeBranch)) setActiveBranch("");
  }, [availableBranches]);

  // Auto-pilih Partner+Cabang pertama khusus di tab Pendapatan V2 /
  // Pengeluaran V2 (lihat komentar PNL_V2_FORM_VIEWS di atas) - partner
  // MPX scope-nya sudah pasti 1 (filteredPartners cuma berisi partner dia
  // sendiri), SPM/Circle scope-nya ikut filter Region yang aktif
  // (filteredPartners sudah menghormati iohLockedRegion/activeRegion).
  // FIX (user - "bukannya ada partner yang memiliki area di lebih dari
  // satu region?"): availableBranches TIDAK difilter per region (dia
  // mengumpulkan semua cabang milik partner itu, lintas region) - utk
  // partner yg beroperasi di >1 region (mis. PT TRIMINDO JAYA MANDIRI:
  // CENTRAL + NORTH SUMATERA), auto-pick asal availableBranches[0] bisa
  // kebetulan ambil cabang dari region yg BEDA dari region yg sedang
  // terkunci/difilter (iohLockedRegion/activeRegion) - dibenarkan dgn
  // mengutamakan cabang yg region-nya cocok dgn kuncian tsb, baru fallback
  // ke availableBranches[0] kalau tidak ada kuncian region sama sekali.
  // UPDATE (permintaan user - "harus ada pilihan untuk semua area...
  // lebih dari 6 area, pastikan ui nya tetap rapi"): dulu di tab
  // Pendapatan V2/Pengeluaran V2, Area SELALU dipaksa ke-pilih salah satu
  // (branch pertama yg cocok) begitu Partner dipilih - "Semua Area"
  // (activeBranch kosong) TIDAK PERNAH bisa dipakai di 2 tab ini, beda
  // dgn Summary V2 yg sudah boleh. Paksaan itu tadinya DIHAPUS total -
  // tapi ternyata itu bikin PnlPickerPrompt (layar penuh "Partner ini
  // punya beberapa area, pilih salah satu") nyangkut lagi begitu buka tab
  // ini (krn canPnl butuh activeBranch terisi) - PERSIS masalah lama yg
  // efek ini awalnya dibikin utk mengatasi (lihat komentar PNL_V2_FORM_VIEWS
  // di atas). UPDATE LAGI (permintaan user - "langsung saja pilih salah
  // satu area"): auto-pick Area dikembalikan, TAPI cuma jalan SEKALI per
  // (tab, Partner) - begitu baru masuk tab ini / baru ganti Partner,
  // Area pertama otomatis kepilih (ga nyangkut di PnlPickerPrompt lagi).
  // Kalau user SESUDAH itu sengaja pilih "Semua Area" dari filter atas,
  // auto-pick TIDAK menimpa lagi pilihan itu (pakai pnlV2AutoPickedRef
  // sbg penanda "sudah pernah di-auto-pick utk kombinasi ini") - beda dgn
  // versi dulu yg maksa ulang Branch tiap kali activeBranch kosong,
  // walau kosongnya itu pilihan sengaja.
  const pnlV2AutoPickedRef = useRef({ view: null, partner: null });
  useEffect(() => {
    if (!PNL_V2_FORM_VIEWS.has(view)) return;
    if (!activePartner) { if (filteredPartners.length > 0) setActivePartner(filteredPartners[0]); return; }
    const already = pnlV2AutoPickedRef.current.view === view && pnlV2AutoPickedRef.current.partner === activePartner;
    if (already) return;
    if (!activeBranch && availableBranches.length > 0) {
      const wantRegion = iohLockedRegion || (activeRegion !== "SUMATERA" ? activeRegion : null);
      const regionMatch = wantRegion
        ? masterData.find(i => i.partner_name === activePartner && availableBranches.includes(i.branch_name) && i.region === wantRegion)
        : null;
      setActiveBranch(regionMatch?.branch_name || availableBranches[0]);
    }
    if (activeBranch || availableBranches.length > 0) pnlV2AutoPickedRef.current = { view, partner: activePartner };
  }, [view, activePartner, activeBranch, filteredPartners, availableBranches, iohLockedRegion, activeRegion, masterData]);

  useEffect(() => {
    if (!activePartner || !activeBranch) return;
    if (activeType && activeType !== "ALL") return;
    const branchTypes = [...new Set(masterData.filter(i => i.partner_name === activePartner && i.branch_name === activeBranch).map(i => i.mpc_mp3))];
    if (branchTypes.length === 1) setActiveType(branchTypes[0]);
  }, [activeBranch, activeType, activePartner, masterData]);

  useEffect(() => {
    if (!availableMonths.includes(activeMonth)) setActiveMonth(availableMonths[availableMonths.length - 1]);
  }, [activeYear, availableMonths, activeMonth]);

  const mpxType = activeType !== "ALL" ? activeType
    : masterData.find(i => i.partner_name === activePartner && i.branch_name === activeBranch)?.mpc_mp3;

  const clearFilters = () => {
    if (!iohLockedRegion) setActiveRegion("SUMATERA");
    if (!isMPX) setActivePartner("");
    setActiveBranch("");
    setActiveType("ALL");
  };

  // Muat ulang daftar partner/branch (dipakai setelah Admin Panel menambah/
  // mengubah/menghapus branch) supaya selektor & Control Center langsung sinkron.
  const refreshBranches = useCallback(async () => {
    if (!profile) return;
    const isCseOrSdp = profile.role === "cse_rse" || profile.role === "bsm" || profile.role === "pic_region";
    if (isCseOrSdp) return;
    let query = supabase.from("partner_branches").select("*").order("partner_name", { ascending: true });
    if (profile.role === "admin_partner_mdi" || profile.role === "admin_mc") query = query.eq("partner_name", profile.partner_name);
    const lockedRegion = IOH_ROLE_REGION_MAP[profile.role];
    if (lockedRegion) query = query.eq("region", lockedRegion);
    const { data } = await query;
    const mapData = data || [];
    setMasterDataV1(mapData);
  }, [profile]);

  const navigate = (viewId) => {
    if (formDirty) { setPendingView(viewId); setExitConfirm(true); }
    else { setView(viewId); setMobileOpen(false); }
  };

  // Begitu masuk ke menu yang punya sub-menu (MPX P&L Report), langsung
  // buka sub-menunya di sidebar — tidak perlu klik chevron dulu. Pakai
  // effect (bukan dihitung langsung dari `view`) supaya user masih bisa
  // menutupnya manual lewat chevron tanpa langsung dipaksa terbuka lagi.
  useEffect(() => {
    if (PNL_MPX_VIEWS.has(view)) setPnlGroupOpen(true);
  }, [view]);

  useEffect(() => {
    if (PNL_MPX_V2_VIEWS.has(view)) setPnlV2GroupOpen(true);
  }, [view]);

  // Monitoring = view-only: selalu diarahkan ke Laporan P&L (summary-v2) yg
  // read-only. Landing pnl-mpx-v2 (berisi modul edit) & form Pendapatan/
  // Pengeluaran/Control Center/Pivot tidak untuk mereka -> redirect.
  useEffect(() => {
    if (isMonitoring && ["pnl-mpx-v2", "pendapatan-v2", "pengeluaran-v2", "control-center-v2", "pivot-summary-v2", DATA_PROVIDED_BULK_VIEW].includes(view)) {
      setView("summary-v2");
    }
  }, [isMonitoring, view]);

  // Sama seperti grup "MPX P&L Report" di atas — begitu masuk ke
  // "DSE Prod. & AR" (view === "dse-prod-ar"), sub-menunya (DSE/DSO-DSP/HoA)
  // langsung dibuka otomatis di sidebar.
  useEffect(() => {
    if (view === "dse-prod-ar") setProdArOpen(true);
  }, [view]);

  // FIX (lihat catatan di init `view` di atas): simpan view terakhir yg
  // dibuka ke localStorage setiap kali berubah, supaya refresh browser balik
  // ke modul terakhir, bukan selalu ke "Daftar Menu".
  useEffect(() => {
    try { localStorage.setItem("sh-last-view", view); } catch { /* aman diabaikan */ }
  }, [view]);

  const navigateTab = (tabId) => {
    if (tabId === view) return;
    if (formDirty) { setPendingView(tabId); setExitConfirm(true); }
    else setView(tabId);
  };

  const HEADER_H  = 60;
  const SIDEBAR_W = 252;
  const hideDatePicker    = HIDE_DATE_PICKER_VIEWS.has(view);
  const hideSidebarFilter = !SHOW_SIDEBAR_FILTER_VIEWS.has(view);

  if (loading) return <LoadingScreen blank={skipLoadingLogo} />;

  // ── Sidebar ───────────────────────────────────────────────────────────────
  const SidebarInner = () => (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", userSelect: "none" }}>
      <div style={{ height: HEADER_H, display: "flex", alignItems: "center", padding: "0 20px", flexShrink: 0, borderBottom: `1px solid ${t.line}`, background: d ? "linear-gradient(135deg, #1A0506 0%, #111113 100%)" : "linear-gradient(135deg, #FFF5F5 0%, #FFFFFF 100%)" }}>
        <div style={{ width: 32, height: 32, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <HubLogo variant="sandra" size={32} dark={d} shadow={false} />
        </div>
        <div style={{ marginLeft: 10 }}>
          <span style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-0.03em", color: t.hi, lineHeight: 1 }}>
            Sandra<span style={{ background: "linear-gradient(90deg, #ED1C24, #C6168D)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>Hub</span>
          </span>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "20px 14px 24px", display: "flex", flexDirection: "column", gap: 26 }}>
        {/* Filter laporan (hanya tampil untuk role yang akses PNL) */}
        {!hideSidebarFilter && !isSDPMember && !isAdminArea && !isAdminLevel && (
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 2px", marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                <SlidersHorizontal size={12} style={{ color: t.lo }} />
                <span style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: "0.10em", textTransform: "uppercase", color: t.mid }}>Filter Laporan</span>
              </div>
              <button onClick={clearFilters} style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "transparent", border: `1px solid ${t.line}`, cursor: "pointer", fontSize: 10.5, fontWeight: 500, color: t.mid, padding: "3px 8px", borderRadius: 5, fontFamily: "inherit" }}>
                <X size={10} />Reset
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {(isSPM || isIOHAny) && (
                <FilterSelect label={iohLockedRegion ? "Region (terkunci)" : (isIOHAny ? "Region View" : "Region")} icon={<Globe size={12} />} value={activeRegion}
                  onChange={v => {
                    if (iohLockedRegion) return;
                    // FIX (user - "harusnya tetap bisa dipilih regionnya
                    // namun misal regionnya diganti saat region lain
                    // terpilih tetap bisa otomatis akan pilih salah satu
                    // area di region baru yang dipilih"): kalau partner
                    // beroperasi di >1 region, Region TETAP bisa diganti
                    // TANPA clear Partner - cuma clear Cabang, nanti
                    // effect auto-pick di atas akan milih cabang lain yg
                    // ada di region baru itu.
                    if (activePartner) { setActiveRegion(v); setActiveBranch(""); return; }
                    setActiveRegion(v); setActivePartner(""); setActiveBranch("");
                  }}
                  t={t} d={d} disabled={!!iohLockedRegion || (!!activePartner && partnerRegions.length <= 1)}>
                  {!activePartner && <option value="SUMATERA">Seluruh Sumatera</option>}
                  {(activePartner ? partnerRegions : regions).map(r => <option key={r} value={r}>{r}</option>)}
                </FilterSelect>
              )}
              {iohLockedRegion && (
                <div style={{ padding: "8px 11px", borderRadius: 7, fontSize: 11.5, fontWeight: 600, background: t.yellowBg, border: `1px solid ${t.yellowBd}`, color: t.yellow, display: "flex", alignItems: "center", gap: 7 }}>
                  <Globe size={12} style={{ flexShrink: 0 }} />Akses dibatasi: {iohLockedRegion}
                </div>
              )}
              <FilterSelect label="Nama Partner" icon={<Building2 size={12} />} value={activePartner} displayValue={activePartner}
                onChange={v => { setActivePartner(v); setActiveBranch(""); setActiveType("ALL"); }} t={t} d={d} disabled={isMPX}>
                <option value="" disabled>Pilih Partner</option>
                {filteredPartners.map(p => <option key={p} value={p} style={{ color: t.hi }}>{partnerOptionLabel(p)}</option>)}
              </FilterSelect>
              {activePartner && availableTypes.length > 1 && (
                <FilterSelect label="Tipe (MPC / MP3)" icon={<SlidersHorizontal size={12} />} value={activeType}
                  onChange={v => { setActiveType(v); setActiveBranch(""); }} t={t} d={d}>
                  <option value="ALL">Semua Tipe</option>
                  {availableTypes.map(tp => <option key={tp} value={tp}>{tp}</option>)}
                </FilterSelect>
              )}
              {/* BARU (permintaan user - "berarti dihilangkan saja khusus
                  saat step 2"): Langkah 2 (SDM) di Form Pengeluaran V2 ga
                  pernah pakai filter Area GLOBAL ini sama sekali (py
                  filter Region/Area/Depo sendiri, independen) - disembunyikan
                  total khusus saat Langkah 2 aktif (dilaporkan lewat
                  onStepChange/pengeluaranStep), spy ga kesan keliru
                  seolah2 ngaruh ke SDM. Di step lain / view lain, perilaku
                  SAMA PERSIS spt sebelumnya. */}
              {!(view === "pengeluaran-v2" && pengeluaranStep === 2) && (
              <FilterSelect label={activePartner ? (PNL_VIEWS_V2.has(view) ? "Area (atau Semua Area)" : availableBranches.length > 1 ? "Area (pilih salah satu)" : "Area") : "Area (bisa pilih langsung)"}
                icon={<Store size={12} />} value={activePartner ? activeBranch : ""} onChange={handleBranchPickerChange}
                t={t} d={d} disabled={!activePartner && branchPickerGroups.length === 0}>
                {PNL_VIEWS_V2.has(view) && activePartner
                  ? <option value="">— Semua Area (akumulasi Partner ini) —</option>
                  : <option value="" disabled>Pilih Area</option>}
                {activePartner
                  ? (availableBranchGroups.length > 1
                      ? availableBranchGroups.map(g => (
                          <optgroup key={g.region} label={g.region}>
                            {g.branches.map(b => <option key={b} value={b}>{b}</option>)}
                          </optgroup>
                        ))
                      : availableBranches.map(b => <option key={b} value={b}>{b}</option>))
                  : branchPickerGroups.map(g => (
                      <optgroup key={g.region} label={g.region}>
                        {g.items.map(it => (
                          <option key={`${it.partner_name}${BRANCH_PICKER_SEP}${it.branch_name}`} value={`${it.partner_name}${BRANCH_PICKER_SEP}${it.branch_name}`}>
                            {it.partner_name} — {it.branch_name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
              </FilterSelect>
              )}
              {activePartner && ((!activeBranch && !PNL_VIEWS_V2.has(view)) || (availableTypes.length > 1 && activeType === "ALL")) && (
                <div style={{ padding: "8px 11px", borderRadius: 7, fontSize: 11, fontWeight: 500, background: t.yellowBg, border: `1px solid ${t.yellowBd}`, color: t.yellow, display: "flex", alignItems: "flex-start", gap: 7, lineHeight: 1.45 }}>
                  <AlertTriangle size={11} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{availableTypes.length > 1 && activeType === "ALL" ? "Pilih tipe MPC/MP3 untuk melanjutkan." : "Pilih area untuk membuka laporan."}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Navigasi */}
        <div>
          <div style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: "0.10em", textTransform: "uppercase", color: t.mid, paddingLeft: 2, marginBottom: 8 }}>Navigasi</div>
          <div style={{ display: "flex", alignItems: "center", gap: 2, marginBottom: 2 }}>
            <button onClick={() => { navigate("overview"); setNavOpen(true); }} className={`snav${view === "overview" ? " active" : ""}`} style={{ flex: 1 }}>
              <span style={{ display: "flex", opacity: view === "overview" ? 1 : 0.7 }}><LayoutGrid size={15} /></span>
              <span style={{ flex: 1 }}>Daftar Menu</span>
            </button>
            <button onClick={() => setNavOpen(!navOpen)} title={navOpen ? "Sembunyikan navigasi" : "Tampilkan navigasi"}
              style={{ flexShrink: 0, width: 26, height: 26, display: "flex", alignItems: "center", justifyContent: "center", background: "none", border: "none", cursor: "pointer", color: t.lo, borderRadius: 6, fontFamily: "inherit" }}>
              <span style={{ display: "flex", transform: navOpen ? "rotate(180deg)" : "rotate(0)", transition: "transform .18s" }}><ChevronDown size={13} /></span>
            </button>
          </div>
          <AnimatePresence>
            {navOpen && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.17 }} style={{ overflow: "hidden" }}>
                <div style={{ marginLeft: 14, paddingLeft: 10, borderLeft: `1px solid ${t.line}`, paddingTop: 4, paddingBottom: 4, display: "flex", flexDirection: "column", gap: 2 }}>
                  {/* MPX P&L Report — klik label buka layar menunya
                      (PNL_MPX_Menu), klik chevron buka pintasan langsung
                      ke 4 modul di dalamnya tanpa pindah halaman dulu. */}
                  {/* FIX AKSES (permintaan user - "untuk admin mc mengapa dia bisa
                      mengakses mpx p&l report dan payout tracker"): Admin MC
                      (admin_partner_mdi) HANYA boleh akses "Prod. & AR" - tidak boleh
                      lihat menu ini sama sekali, makanya "&& !isMPX" ditambahkan
                      eksplisit (canMonitor/!isSDPMember sebelumnya ikut
                      meng-include isMPX secara tidak sengaja). */}
                  {/* BARU (permintaan user - "untuk mpx p&l report v1
                      pindahkan ke archive"): sub-menu "MPX P&L Report V1"
                      (dgn 4 modulnya) dipindah ke dalam grup Archive di
                      bawah - lihat di sana. Kondisi akses aslinya
                      dipertahankan persis (lihat canSeeV1PnL di bawah). */}
                  {/* MPX P&L Report V2 (permintaan user - "MPX P&L Report V2 yang
                      akan disederhanakan ... berdampingan sebagai menu
                      terpisah") - BEDA audiens dari V1 di atas: V1
                      sengaja menyembunyikan isMPX/isAdminArea (mereka
                      pakai "Prod. & AR"), tapi V2 justru dibuat UNTUK
                      partner itu sendiri (mengisi "Form Pendapatan Area
                      Level") + SPM (mengisi "Data Provided Area Level") -
                      jadi gate-nya isSPM || isMPX || isAdminArea, bukan
                      exclude seperti V1. */}
                  {/* REVERT (permintaan user - "jangan tidak boleh harusnya
                      baik dari ui juga tidak boleh, admin partner yang bisa,
                      dan admin region [juga tidak boleh]"): admin_area &
                      admin_region sebelumnya ikut dibukakan akses PNL V2 di
                      sini - sekarang DITUTUP lagi dari UI (bukan cuma RLS),
                      HANYA admin_partner (+ isMPX/isSPM, audiens asli modul
                      ini) yg boleh akses MDI P&L Report V2. */}
                  {(isSPM || isMpxPnlV2Allowed || isAdminPartnerRole || isAdminRegionRole || isMonitoring) && (
                    <>
                      <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                        <button onClick={() => navigate(isMonitoring ? "summary-v2" : "pnl-mpx-v2")} className={`snav${(view === "pnl-mpx-v2" || PNL_MPX_V2_VIEWS.has(view)) ? " active" : ""}`} style={{ flex: 1 }}>
                          <span style={{ flexShrink: 0, display: "flex", opacity: (view === "pnl-mpx-v2" || PNL_MPX_V2_VIEWS.has(view)) ? 1 : 0.7 }}><PieChart size={14} /></span>
                          <span style={{ flex: 1, textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>MDI P&amp;L Report</span>
                        </button>
                        <button onClick={(e) => { e.stopPropagation(); setPnlV2GroupOpen(v => !v); }} title={pnlV2GroupOpen ? "Sembunyikan sub-menu" : "Tampilkan sub-menu"}
                          style={{ flexShrink: 0, width: 26, height: 26, display: "flex", alignItems: "center", justifyContent: "center", background: "none", border: "none", cursor: "pointer", color: t.lo, borderRadius: 6, fontFamily: "inherit" }}>
                          {pnlV2GroupOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        </button>
                      </div>
                      {pnlV2GroupOpen && (
                        <div style={{ marginLeft: 10, paddingLeft: 8, borderLeft: `1px solid ${t.line}`, display: "flex", flexDirection: "column", gap: 2 }}>
                          {/* Sama persis dgn sub-menu V1 di atas. Control Center &
                              Pivot V2 hanya utk SPM (menampilkan data SEMUA partner). */}
                          <SNavItem icon={<PieChart size={13} />} label="Laporan P&L"        active={PNL_VIEWS_V2.has(view)}        onClick={() => navigate("summary-v2")} />
                          {(isSPM || isAdminPartnerRole || isAdminRegionRole) && <SNavItem icon={<Layers size={13} />} label="PNL Control Center" active={view === "control-center-v2"} onClick={() => navigate("control-center-v2")} />}
                          {(isSPM || isAdminPartnerRole || isAdminRegionRole) && <SNavItem icon={<Table2 size={13} />} label="Pivot P&L Summary"  active={view === "pivot-summary-v2"}  onClick={() => navigate("pivot-summary-v2")} />}
                          {/* BARU (permintaan user - "tambahkan satu Menu
                              MDI Dashboard ... dipakai utk analisis"): slide
                              per Partner per bulan (KPI score, leaderboard
                              PNL/AR/produktivitas DSE per Area) - lihat
                              MDI_Dashboard.jsx.
                              UPDATE (permintaan user - "mengapa saat login
                              di partner level masih ada sub menu mdi
                              dashboard, itu masih khusus spm_sumatera
                              saja"): sempat dibuka juga ke isAdminLevel
                              (admin_partner/circle/region), SEKARANG
                              ditutup lagi balik ke SPM-only sesuai
                              instruksi user ini - data lintas semua
                              Partner, sama scope-nya dgn Control
                              Center/Pivot Summary di atas. */}
                          {isSPM && !isRestrictedViewer && <SNavItem icon={<Trophy size={13} />} label="MDI Dashboard" active={view === "mdi-dashboard"} onClick={() => navigate("mdi-dashboard")} />}
                          {isTrueSPM && <SNavItem icon={<Upload size={13} />} label="Upload Data Provided" active={view === DATA_PROVIDED_BULK_VIEW} onClick={() => navigate(DATA_PROVIDED_BULK_VIEW)} />}
                        </div>
                      )}
                    </>
                  )}
                  {!isRestrictedViewer && !isSDPMember && !isMPX && (!isAdminArea || isAdminLevel) && <SNavItem icon={<Wallet size={14} />}      label="Payout Tracker"       active={view === "payout-tracker"} maint={menuMaint("payout-tracker")} onClick={() => navigate("payout-tracker")} />}
                  {/* Smart Mail Sumatera dikeluarkan dari Archive, ditaruh tepat di bawah Payout Tracker (permintaan Saila 2026-11-27). */}
                  {!isRestrictedViewer && canReportMerge && <SNavItem icon={<Mail size={14} />}         label="Smart Mail Sumatera" active={view === "report-merge"}     onClick={() => navigate("report-merge")} />}
                  {!isRestrictedViewer && canSdp       && <SNavItem icon={<Store size={14} />}       label="SDP Management"       active={view === "sdp2"}           onClick={() => navigate("sdp2")} />}
                  {!isRestrictedViewer && canDtu       && <SNavItem icon={<CardSim size={14} />}  label="DTU Vanity Number"    active={view === "dtu-vanity"}     maint={menuMaint("dtu-vanity")} onClick={() => { setDtuInitTab(null); navigate("dtu-vanity"); }} />}
                  {/* UPDATE (permintaan user - "mapping admin mc itu
                      seharusnya didalam dse prod, bukan menjadi menu
                      terpisah, namanya user management"): nav item & card
                      "Mapping Admin MC" yg terpisah DIHAPUS - fitur yg sama
                      skrg jadi tab "User Management" DI DALAM DSE Prod. &
                      AR itu sendiri (lihat DSE_ProdAR.jsx). */}
                  {(isSPM || isMPX || isAdminArea || isAdminLevel || isMonitoring) && (
                    <>
                      <button onClick={() => setProdArOpen(v => !v)}
                        style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", background: (view === "dse-prod-ar") ? t.blueBg : "transparent", border: "none", borderRadius: 8, cursor: "pointer", padding: "9px 11px", color: (view === "dse-prod-ar") ? t.blue : t.mid, fontFamily: "inherit", fontSize: 13.5, fontWeight: (view === "dse-prod-ar") ? 600 : 500 }}>
                        <Wallet size={14} style={{ flexShrink: 0, opacity: (view === "dse-prod-ar") ? 1 : 0.7 }} />
                        <span style={{ flex: 1, textAlign: "left", textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>Prod. & AR</span>
                        {prodArOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      </button>
                      {prodArOpen && (
                        <div style={{ marginLeft: 10, paddingLeft: 8, borderLeft: `1px solid ${t.line}`, display: "flex", flexDirection: "column", gap: 2 }}>
                          {/* FIX AKSES (audit user): tab kategori difilter sesuai role -
                              District Admin cuma DSE+DSO/DSP, Admin Area cuma HoA (lihat
                              getCategoryOptionsForRole di DSE_ProdAR.jsx). */}
                          {getCategoryOptionsForRoles(Array.isArray(profile?.roles) && profile.roles.length ? profile.roles : [profile?.role]).map((opt) => (
                            <SNavItem key={opt.k} icon={<Wallet size={13} />} label={opt.label}
                              active={view === "dse-prod-ar" && dseCategory === opt.k}
                              onClick={() => { setDseCategory(opt.k); navigate("dse-prod-ar"); }} />
                          ))}
                        </div>
                      )}
                    </>
                  )}
                  {/* BARU (permintaan user - "tampilkan satu menu lagi
                      yang merupakan mapping MC, dan judul berubah menjadi
                      mapping & user management"): shortcut langsung ke
                      tab "District Admin" (Mapping MC) di dalam halaman
                      Mapping & User Management, biar ga perlu buka
                      dropdown "Pilih Role" dulu. */}
                  {/* BARU (permintaan user - "lah kenapa disitu, ini kan untuk
                      menu DSE prod & AR"): dipindah dari dalam grup "MDI
                      P&L Report" ke sini, jadi sibling langsung di bawah
                      grup "Prod. & AR" - lebih kontekstual krn fitur ini
                      membandingkan upload sellin dgn data Prod & AR DSE. */}
                  {isTrueSPM && <SNavItem icon={<FileSpreadsheet size={14} />} label="Upload Sellin DSE (Bandingkan)" active={view === DSE_SELLIN_COMPARE_VIEW} onClick={() => navigate(DSE_SELLIN_COMPARE_VIEW)} />}
                  {isTrueSPM    && <SNavItem icon={<MapPin size={14} />}       label="Mapping MC"               active={view === "user-management" && umRole === "admin_mc"} onClick={() => { setUmRole("admin_mc"); navigate("user-management"); }} />}
                  {isTrueSPM    && <SNavItem icon={<UserRoundCog size={14} />}   label="Mapping & User Management" active={view === "user-management"} onClick={() => navigate("user-management")} />}
                  {isTrueSPM    && <SNavItem icon={<Layers size={14} />}         label="Pengaturan Level SDM"      active={view === SDM_LEVEL_CONFIG_VIEW} onClick={() => navigate(SDM_LEVEL_CONFIG_VIEW)} />}

                  {/* Archive — menu lama, dipertimbangkan dihapus ke depannya;
                      code TIDAK dihapus, cuma dikumpulkan & collapsed di sini.
                      UPDATE (permintaan user - "untuk mpx p&l report v1
                      pindahkan ke archive"): header Archive ini sekarang
                      JUGA tampil kalau user cuma eligible utk MPX P&L
                      Report V1 (canSeeV1PnL) - sebelumnya cuma isSPM -
                      supaya user non-SPM yg sebelumnya bisa akses V1 ga
                      kehilangan akses begitu dipindah ke sini. */}
                  {!isRestrictedViewer && (isSPM || canSeeV1PnL) && (
                    <>
                      <button onClick={() => setSidebarArchiveOpen(v => !v)}
                        style={{ display: "flex", alignItems: "center", gap: 6, width: "100%", background: "none", border: "none", cursor: "pointer", padding: "8px 8px 4px", marginTop: 2, color: t.lo, fontFamily: "inherit" }}>
                        <Archive size={12} />
                        <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", flex: 1, textAlign: "left" }}>Archive</span>
                        {sidebarArchiveOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      </button>
                      {sidebarArchiveOpen && (
                        <>
                          {canSeeV1PnL && (
                            <>
                              <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                                <button onClick={() => navigate("pnl-mpx")} className={`snav${(view === "pnl-mpx" || PNL_MPX_VIEWS.has(view)) ? " active" : ""}`} style={{ flex: 1 }}>
                                  <span style={{ flexShrink: 0, display: "flex", opacity: (view === "pnl-mpx" || PNL_MPX_VIEWS.has(view)) ? 1 : 0.7 }}><PieChart size={14} /></span>
                                  <span style={{ flex: 1, textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>MPX P&amp;L Report V1</span>
                                </button>
                                <button onClick={(e) => { e.stopPropagation(); setPnlGroupOpen(v => !v); }} title={pnlGroupOpen ? "Sembunyikan sub-menu" : "Tampilkan sub-menu"}
                                  style={{ flexShrink: 0, width: 26, height: 26, display: "flex", alignItems: "center", justifyContent: "center", background: "none", border: "none", cursor: "pointer", color: t.lo, borderRadius: 6, fontFamily: "inherit" }}>
                                  {pnlGroupOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                </button>
                              </div>
                              {pnlGroupOpen && (
                                <div style={{ marginLeft: 10, paddingLeft: 8, borderLeft: `1px solid ${t.line}`, display: "flex", flexDirection: "column", gap: 2 }}>
                                  {!isSDPMember && !isMPX && <SNavItem icon={<PieChart size={13} />}    label="Laporan P&L"          active={PNL_VIEWS.has(view)}       maint={menuMaint("summary")} onClick={() => navigate("summary")} />}
                                  {canMonitor && !isMPX && <SNavItem icon={<Layers size={13} />}        label="PNL Control Center"   active={view === "control-center"} maint={menuMaint("control-center")} onClick={() => navigate("control-center")} />}
                                  {canMonitor && !isMPX && <SNavItem icon={<Table2 size={13} />}        label="Pivot P&L Summary"    active={view === "pivot-summary"}  maint={menuMaint("pivot-summary")} onClick={() => navigate("pivot-summary")} />}
                                  {isSPM        && <SNavItem icon={<FileSpreadsheet size={13} />} label="Import Data"      active={view === "import-wizard"}  onClick={() => navigate("import-wizard")} />}
                                </div>
                              )}
                            </>
                          )}
                          {canSdp       && <SNavItem icon={<Users size={14} />}       label="SDP Management (Archive)" active={view === "sdp-status"}  maint={menuMaint("sdp-status")} onClick={() => navigate("sdp-status")} />}
                          {canMfts && <SNavItem icon={<Briefcase size={14} />} label="Pemenuhan Manpower" active={view === "mfts"}          maint={menuMaint("mfts")} onClick={() => navigate("mfts")} />}
                          {(isSPM || isPICRegion || isSFM || isCSE) && <SNavItem icon={<Store size={14} />} label="Promotor Tracking" active={view === "promotor-tracking"} onClick={() => navigate("promotor-tracking")} />}
                          {isSPM        && <SNavItem icon={<Wrench size={14} />}      label="Kelola Menu"          active={view === "menu-access"}    onClick={() => navigate("menu-access")} />}
                          {isSPM        && <SNavItem icon={<MapPin size={14} />}           label="MC/Cluster Mapping" active={view === "mc-cluster"}       onClick={() => navigate("mc-cluster")} />}
                          {isSPM        && <SNavItem icon={<Key size={14} />}              label="Kode Otoritas"      active={view === "kode-otoritas"}    onClick={() => navigate("kode-otoritas")} />}
                          {isSPM        && <SNavItem icon={<Shield size={14} />}            label="Kode Otoritas MPX"  active={view === "admin-panel"}      onClick={() => navigate("admin-panel")} />}
                        </>
                      )}
                    </>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div style={{ display: "flex", height: "100vh", background: t.appBg, color: t.hi, fontFamily: FONT_STACK, WebkitFontSmoothing: "antialiased", overflow: "hidden" }}>
      <style>{buildGlobalCSS(d, t)}</style>

      <aside className="lg-sidebar" style={{ width: sidebarCollapsed ? 0 : SIDEBAR_W, flexShrink: 0, background: t.sidebar, borderRight: sidebarCollapsed ? "none" : `1px solid ${t.line}`, height: "100vh", position: "sticky", top: 0, zIndex: 50, overflow: "hidden", transition: "width .22s cubic-bezier(0.4,0,0.2,1)", display: "none" }}>
        <div style={{ width: SIDEBAR_W, height: "100%", flexShrink: 0 }}><SidebarInner /></div>
      </aside>

      <main style={{ flex: 1, display: "flex", flexDirection: "column", height: "100vh", overflow: "hidden", minWidth: 0 }}>
        {/* Header */}
        <header className="header-pad" style={{ height: HEADER_H, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 20px", gap: 12, background: d ? "rgba(17,17,19,0.92)" : "rgba(255,255,255,0.92)", borderBottom: `1px solid ${t.line}`, backdropFilter: "blur(24px)", zIndex: 100, position: "relative" }}>
          <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 2, background: "linear-gradient(90deg, #ED1C24 0%, #FFCB05 33%, #32BCAD 66%, #C6168D 100%)" }} />
          <div className="hdr-left" style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <div className="lg-sidebar-toggle" style={{ display: "none" }}>
              <SidebarToggleBtn collapsed={sidebarCollapsed} onToggle={handleToggleSidebar} t={t} />
            </div>
            <button className="mob-hamburger" onClick={() => setMobileOpen(true)} style={{ display: "none", width: 36, height: 36, alignItems: "center", justifyContent: "center", border: `1px solid ${t.line}`, background: t.inputBg, borderRadius: 8, cursor: "pointer", color: t.mid }}>
              <Menu size={17} />
            </button>
            {/* UPDATE (permintaan user - "di samping kanan button show hide
                sidebar tambahkan title Productivity & AR"): judul halaman
                di header atas - CUMA utk view "dse-prod-ar" (menu Prod &
                AR), krn header-nya kosong di situ (hideDatePicker=true,
                ga ada datepicker yg biasanya ngisi slot ini) - jadi kalau
                nanti ada view lain yg butuh judul serupa, tinggal tambah
                kondisi baru di sini, bukan di-generic-kan dulu skrg krn
                cuma 1 kebutuhan konkret. */}
            {view === "dse-prod-ar" && (
              <span style={{ fontSize: 15, fontWeight: 800, color: t.hi, whiteSpace: "nowrap", flexShrink: 0 }}>Productivity &amp; AR</span>
            )}
            {!hideDatePicker && (
              <div className="hdr-datepicker" style={{ display: "flex", alignItems: "center", border: `1px solid ${t.inputBd}`, borderRadius: 8, background: t.inputBg, height: 36, overflow: "hidden", flexShrink: 0, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", borderRight: `1px solid ${t.inputBd}`, height: "100%", position: "relative", minWidth: 0 }}>
                  <Calendar size={13} className="hdr-cal-icon" style={{ color: t.blue, marginLeft: 11, flexShrink: 0 }} />
                  <div style={{ position: "relative", display: "flex", alignItems: "center", minWidth: 0 }}>
                    <select value={activeMonth} onChange={e => setActiveMonth(e.target.value)}
                      style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", background: "transparent", border: "none", fontSize: 13.5, fontWeight: 500, color: t.hi, cursor: "pointer", paddingLeft: 7, paddingRight: 24, height: 36, fontFamily: "inherit", minWidth: 0 }}>
                      {availableMonths.map(m => (
                        <option key={m} value={m} disabled={activeContextDisabledMonths.has(m)}>{m}{activeContextDisabledMonths.has(m) ? " (nonaktif)" : ""}</option>
                      ))}
                    </select>
                    <ChevronDown size={12} style={{ position: "absolute", right: 6, pointerEvents: "none", color: t.lo }} />
                  </div>
                </div>
                <div style={{ position: "relative", display: "flex", alignItems: "center", minWidth: 0 }}>
                  <select value={activeYear} onChange={e => setActiveYear(e.target.value)} style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", background: "transparent", border: "none", fontSize: 13.5, fontWeight: 500, color: t.hi, cursor: "pointer", paddingLeft: 12, paddingRight: 28, height: 36, fontFamily: "inherit", minWidth: 0 }}>
                    {availableYears.map(year => <option key={year} value={year}>{year}</option>)}
                  </select>
                  <ChevronDown size={12} style={{ position: "absolute", right: 9, pointerEvents: "none", color: t.lo }} />
                </div>
              </div>
            )}
          </div>

          <div className="hdr-right" style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            <button className="icon-btn" onClick={toggleTheme} style={{ width: 36, height: 36 }}>{d ? <Sun size={15} /> : <Moon size={15} />}</button>
            {/* UPDATE (bug report - "mengapa admin mc bisa mengakses ini",
                screenshot: Admin MC lihat notifikasi finalisasi laporan
                P&L milik Partner/MC LAIN - PT ADI CIPTA SURYA TEKNIK, PT
                PRIMA SENTRAL DISTRIBUSI, dst): bell ini bagian dari modul
                MPX P&L yg sudah diputuskan DISEMBUNYIKAN TOTAL dari Admin
                MC (lihat semua `!isMPX` di sekitar MPX P&L Report/Payout
                Tracker) - tapi ke-lewat di sini krn propnya `isSPM={canMonitor}`,
                dan `canMonitor` SENDIRI didefinisikan termasuk isMPX
                (`isSPM || isIOHAny || isMPX`), jadi Admin MC tetep lolos
                gate `if (!isSPM) return null;` di dalam NotificationBell &
                liat SEMUA notifikasi P&L lintas Partner/MC tanpa filter
                sama sekali (bukan cuma salah tampil, beneran data orang
                lain). Fix: exclude isMPX eksplisit di sini. */}
            <NotificationBell t={t} d={d} isSPM={canMonitor && !isMPX} activeYear={activeYear} masterData={masterData} disabledMonthsMap={disabledMonthsMap} />
            <div style={{ position: "relative" }}>
              <button onClick={() => setProfileOpen(!profileOpen)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 10px 0 4px", height: 36, borderRadius: 8, border: `1px solid ${profileOpen ? t.blueBd : t.line}`, background: profileOpen ? t.blueSoft : t.inputBg, cursor: "pointer", fontFamily: "inherit" }}>
                <div style={{ width: 26, height: 26, borderRadius: 6, background: "linear-gradient(135deg, #ED1C24 0%, #C6168D 100%)", display: "flex", alignItems: "center", justifyContent: "center", color: "#FFFFFF", fontSize: 12, fontWeight: 700 }}>
                  {profile?.full_name?.charAt(0) || "U"}
                </div>
                <span style={{ fontSize: 13.5, fontWeight: 500, color: t.hi, maxWidth: 120, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} className="lg-hide-text hdr-profile-name">
                  {profile?.full_name?.split(" ")[0]}
                </span>
                <ChevronDown size={12} style={{ color: t.lo, transform: profileOpen ? "rotate(180deg)" : "rotate(0)" }} />
              </button>
              <AnimatePresence>
                {profileOpen && (
                  <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.13 }}
                    style={{ position: "absolute", right: 0, top: "calc(100% + 8px)", width: 232, background: t.surface, border: `1px solid ${t.line}`, borderRadius: 12, boxShadow: t.shadowLg, zIndex: 200, overflow: "hidden" }}>
                    <div style={{ padding: "16px 16px 12px", borderBottom: `1px solid ${t.lineSoft}` }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 11, marginBottom: 10 }}>
                        <div style={{ width: 36, height: 36, borderRadius: 8, background: "linear-gradient(135deg, #ED1C24 0%, #C6168D 100%)", display: "flex", alignItems: "center", justifyContent: "center", color: "#FFFFFF", fontSize: 14, fontWeight: 700 }}>{profile?.full_name?.charAt(0) || "U"}</div>
                        <div style={{ overflow: "hidden", minWidth: 0, flex: 1 }}>
                          {editingName ? (
                            <div style={{ display: "flex", alignItems: "center", gap: 5 }} onClick={(ev) => ev.stopPropagation()}>
                              <input
                                autoFocus
                                value={nameDraft}
                                onChange={(ev) => setNameDraft(ev.target.value)}
                                onKeyDown={(ev) => { if (ev.key === "Enter") saveOwnName(); if (ev.key === "Escape") setEditingName(false); }}
                                style={{ flex: 1, minWidth: 0, height: 28, padding: "0 8px", borderRadius: 6, border: `1px solid ${t.blueBd}`, background: t.inputBg, color: t.hi, fontSize: 13, fontFamily: "inherit", outline: "none" }}
                              />
                              <button onClick={saveOwnName} disabled={savingName} title="Simpan nama" style={{ width: 26, height: 26, borderRadius: 6, border: "none", background: t.blue, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: savingName ? "not-allowed" : "pointer", flexShrink: 0 }}>
                                {savingName ? <Loader2 size={12} className="spin" /> : <Check size={12} />}
                              </button>
                            </div>
                          ) : (
                            <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                              <div style={{ fontSize: 13.5, fontWeight: 600, color: t.hi, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{profile?.full_name || "Member"}</div>
                              {/* UPDATE (permintaan user - "coba perbaiki agar mereka bisa edit
                                  nama mereka sendiri"): tombol pensil ini sengaja cuma muncul utk
                                  Admin MC (isMPX) - edit profiles.full_name milik akun sendiri. */}
                              {isMPX && (
                                <button onClick={(ev) => { ev.stopPropagation(); setNameDraft(profile?.full_name || ""); setEditingName(true); }} title="Ubah nama saya" style={{ width: 20, height: 20, borderRadius: 5, border: "none", background: "transparent", color: t.lo, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
                                  <Pencil size={11} />
                                </button>
                              )}
                            </div>
                          )}
                          <div style={{ fontSize: 11.5, color: t.mid, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{profile?.email}</div>
                        </div>
                      </div>
                      <RoleBadge role={profile?.role} t={t} />
                    </div>
                    <div style={{ padding: 6 }}>
                      <button className="danger-btn" onClick={async () => { await supabase.auth.signOut(); router.replace("/sandra/login"); }}><LogOut size={14} /> Keluar dari Akun</button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        {/* Content */}
        <div className={`content-pad${view === "dse-prod-ar" ? " content-pad-dse" : ""}`} style={{ flex: 1, overflowY: "auto", padding: view === "dse-prod-ar" ? "0 28px 48px" : "28px 28px 48px" }}>
          <AnimatePresence mode="wait">

            {/* ── Overview ── */}
            {view === "overview" && (
              <motion.div key="ov" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} style={{ maxWidth: 980, margin: "0 auto" }}>
                {/* UPDATE (permintaan user - "daftar menu ini redesign...
                    maksud saya title daftar menunya" + contoh gambar header
                    DSE Prod. & AR "seperti ini dengan icon namun tidak
                    perlu pemilihan periode"): judul "Daftar Menu" diganti
                    pola card-bar yg sama kayak header modul lain (icon box
                    + title, dibungkus 1 card), cuma TANPA bagian
                    Periode/Full Month-Daily (ga relevan di overview). */}
                <div style={{ display: "flex", alignItems: "center", gap: 12, borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, padding: "10px 16px", marginBottom: 20 }}>
                  <div style={{ width: 36, height: 36, borderRadius: 10, background: t.blueBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <LayoutGrid size={17} color={t.blue} />
                  </div>
                  <div style={{ fontSize: 19, fontWeight: 700, letterSpacing: -0.3 }}>Daftar Menu</div>
                </div>

                {/* Partner/branch yang sedang aktif (kalau ada) tetap ditampilkan
                    sekilas — bukan lagi sebagai ajakan mengisi filter, karena
                    filter kini hanya relevan di dalam menu MPX P&L Report. */}
                {!isSDPMember && activePartner && (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 14px", marginBottom: 24, borderRadius: 9, border: `1px solid ${t.blueBd}`, background: t.blueSoft }}>
                    <MapPin size={14} style={{ color: t.blue, flexShrink: 0 }} />
                    <span style={{ fontSize: 13, color: t.hi, lineHeight: 1.5, minWidth: 0 }}>
                      <strong style={{ fontWeight: 600 }}>{activePartner}</strong>{activeBranch && <> &middot; <strong style={{ fontWeight: 600 }}>{activeBranch}</strong></>}{iohLockedRegion && <span style={{ color: t.yellow, fontSize: 12, marginLeft: 8 }}>({iohLockedRegion})</span>}
                    </span>
                  </div>
                )}

                <div className="dash-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: 14 }}>

                  {/* BARU (permintaan user - "untuk mpx p&l report v1
                      pindahkan ke archive"): kartu "MPX P&L Report V1" di
                      Daftar Menu utama DIHAPUS - akses modul ini sekarang
                      cuma lewat grup "Archive" di sidebar (canSeeV1PnL),
                      sama seperti menu2 lama lain yg sudah diarsipkan. */}

                  {/* MPX P&L Report V2 — kartu Overview, kartu BARU terpisah
                      dari V1 di atas (permintaan user - lihat PNL_FormPendapatanV2.
                      jsx / PNL_FormPengeluaranV2.jsx). Audiens: SPM + Admin MC/
                      Area (beda dari V1 yg justru menyembunyikan dua role itu). */}
                  {/* FIX (permintaan user - "harusnya disini ada mdi P&L
                      Report" - kartu ini di Daftar Menu utama ketinggalan
                      waktu isAdminPartnerRole dibuka di sidebar/gate lain,
                      sekarang disamakan). */}
                  {/* REVERT (permintaan user - admin_area & admin_region
                      TIDAK BOLEH akses PNL V2 dari UI, hanya admin_partner). */}
                  {(isSPM || isMpxPnlV2Allowed || isAdminPartnerRole || isAdminRegionRole || isMonitoring) && (
                    <DashCard icon={<PieChart size={20} />} title="MDI P&L Report"
                      desc="Laporan Pendapatan & Pengeluaran per Partner MDI."
                      tag="Baru" active={true} onClick={() => navigate(isMonitoring ? "summary-v2" : "pnl-mpx-v2")} t={t} d={d}
                      accent={{ color: "#2563EB", bg: d ? "rgba(37,99,235,0.14)" : "rgba(37,99,235,0.08)", bd: d ? "rgba(37,99,235,0.32)" : "rgba(37,99,235,0.20)", shadow: "rgba(37,99,235,0.20)" }} />
                  )}

                  {/* BARU (permintaan user - "tambahkan satu Menu MDI
                      Dashboard ... slide per Partner per bulan, KPI
                      score + leaderboard PNL/AR/produktivitas DSE per
                      Area, dipakai utk analisis"): lihat MDI_Dashboard.jsx.
                      SPM-only - data lintas semua Partner, sama scope-nya
                      dgn Control Center/Pivot Summary.
                      SEMPAT dibuka juga ke admin_partner/admin_region/
                      admin_circle (isAdminLevel) per permintaan user saat
                      itu, TAPI SEKARANG ditutup lagi balik ke SPM-only
                      sesuai instruksi user terbaru ("mengapa saat login di
                      partner level masih ada sub menu mdi dashboard, itu
                      masih khusus spm_sumatera saja"). */}
                  {isSPM && !isRestrictedViewer && (
                    <DashCard icon={<Trophy size={20} />} title="MDI Dashboard"
                      desc="Slide analisis per Partner per bulan — KPI score, leaderboard PNL, AR, dan produktivitas DSE per Area."
                      tag="Baru" active={true} onClick={() => navigate("mdi-dashboard")} t={t} d={d}
                      accent={{ color: d ? "#FFCB05" : "#C49A00", bg: d ? "rgba(255,203,5,0.13)" : "rgba(255,203,5,0.09)", bd: d ? "rgba(255,203,5,0.30)" : "rgba(255,203,5,0.22)", shadow: "rgba(255,203,5,0.20)" }} />
                  )}

                  {/* FIX (bug ditemukan user - "admin region ko ga dapat Payout
                      Tracker, padahal udah SEHARUSNYA bisa"): akun multi-role
                      (admin_region + admin_area sekaligus, lihat profile_extra_
                      roles) tadinya SELALU kena blokir `!isAdminArea` di sini -
                      exclusion itu ditujukan utk admin_area MURNI (domainnya
                      cuma Prod & AR/HoA), tapi jadi ikut memblokir akun yg
                      JUGA punya admin_partner/circle/region (yang SEHARUSNYA
                      dapat Payout Tracker scoped, lihat ROLE_VIEWS di
                      PayoutTracker.jsx). Sekarang exclusion admin_area
                      dilonggarkan kalau akun itu JUGA isAdminLevel - sejalan
                      dgn filosofi "hak akses teratas digabung" yg sudah
                      dipakai di tempat lain (mis. getCategoryOptionsForRoles). */}
                  {!isRestrictedViewer && !isSDPMember && !isMPX && (!isAdminArea || isAdminLevel) && (
                    <DashCard icon={<Wallet size={20} />} title="Payout Tracker"
                      desc="Monitoring pembayaran Partner & Agency Prepaid — SLA, funnel, heatmap, dan raw data."
                      tag="Payout" active={true} onClick={() => navigate("payout-tracker")} t={t} d={d}
                      accent={{ color: "#C6168D", bg: d ? "rgba(198,22,141,0.11)" : "rgba(198,22,141,0.07)", bd: d ? "rgba(198,22,141,0.28)" : "rgba(198,22,141,0.16)", shadow: "rgba(198,22,141,0.16)" }} />
                  )}

                  {/* Smart Mail Sumatera: keluar dari Archive, di samping Payout Tracker. */}
                  {!isRestrictedViewer && canReportMerge && (
                    <DashCard icon={<Mail size={20} />} title="Smart Mail Sumatera"
                      desc="Blast Email Report serta surat Partner SDP & MDI: generate PDF, approval, dan kirim email."
                      tag={isSPM ? "SPM" : "IOH"} active={true} onClick={() => navigate("report-merge")} t={t} d={d}
                      accent={{ color: d ? "#818CF8" : "#4F46E5", bg: d ? "rgba(129,140,248,0.11)" : "rgba(79,70,229,0.07)", bd: d ? "rgba(129,140,248,0.28)" : "rgba(79,70,229,0.16)", shadow: "rgba(79,70,229,0.16)" }} />
                  )}

                  {/* DTU Vanity Number — SPM, Admin Circle, Admin Partner, Admin Area (Admin MC tidak) */}
                  {!isRestrictedViewer && canDtu && (
                    <DashCard icon={<CardSim size={20} />} title="DTU Vanity Number"
                      desc="Lacak kartu SP NICE dari whitelist MDI ke TL, AE, pelanggan FTTH, sampai GA & usage."
                      tag="Baru" active={true} onClick={() => { setDtuInitTab(null); navigate("dtu-vanity"); }} t={t} d={d}
                      accent={{ color: d ? "#F472B6" : "#C6168D", bg: d ? "rgba(244,114,182,0.12)" : "rgba(198,22,141,0.07)", bd: d ? "rgba(244,114,182,0.3)" : "rgba(198,22,141,0.18)", shadow: "rgba(198,22,141,0.16)" }} />
                  )}

                  {/* SDP Management — SPM, BSM, CSE, PIC, dan IOH (lihat saja) */}
                  {!isRestrictedViewer && canSdp && (
                    <DashCard icon={<Store size={20} />} title="SDP Management"
                      desc="Versi baru — registrasi SDP dengan progres 1 tahapan yang jelas, lebih sedikit langkah."
                      tag="Baru" active={true} onClick={() => navigate("sdp2")} t={t} d={d}
                      accent={{ color: d ? "#32BCAD" : "#1A9E90", bg: d ? "rgba(50,188,173,0.12)" : "rgba(26,158,144,0.08)", bd: d ? "rgba(50,188,173,0.3)" : "rgba(26,158,144,0.2)", shadow: "rgba(50,188,173,0.16)" }} />
                  )}

                  {/* UPDATE (permintaan user - "mapping admin mc itu
                      seharusnya didalam dse prod, bukan menjadi menu
                      terpisah, namanya user management"): DashCard
                      "Mapping Admin MC" yg terpisah DIHAPUS - fiturnya skrg
                      tab "User Management" di dalam kartu DSE Prod. & AR
                      ini sendiri (lihat DSE_ProdAR.jsx), bukan tujuan
                      navigasi sendiri lagi. */}
                  {/* UPDATE (permintaan user - "ubah title menjadi Prod. & AR
                      saja dan subtitle juga sesuaikan karena isinya bukan
                      hanya DSE prod & ar"): modul ini sekarang mencakup 3
                      kategori (lihat CATEGORY_OPTIONS di DSE_ProdAR.jsx -
                      DSE Prod & AR, DSO/DSP AR, HoA AR), jadi title/desc
                      kartu di dashboard ini ga boleh nyebut "DSE" doang
                      lagi supaya ga menyesatkan. */}
                  {(isSPM || isMPX || isAdminArea || isAdminLevel || isMonitoring) && (
                    <DashCard icon={<Wallet size={20} />} title="Prod. & AR"
                      desc="Upload penjualan harian & kelola AR/piutang outstanding — level DSE, DSO/DSP, maupun HoA."
                      tag={isMPX ? "Admin MC" : isAdminArea ? "Admin Area" : isAdminLevel ? "Level" : "SPM"} active={true} onClick={() => navigate("dse-prod-ar")} t={t} d={d}
                      accent={{ color: d ? "#32BCAD" : "#1A9E90", bg: d ? "rgba(50,188,173,0.11)" : "rgba(26,158,144,0.07)", bd: d ? "rgba(50,188,173,0.28)" : "rgba(26,158,144,0.20)", shadow: "rgba(26,158,144,0.16)" }} />
                  )}

                  {/* User Management diletakkan paling akhir (permintaan
                      user - "user management paling akhir") */}
                  {isTrueSPM && (
                    <DashCard icon={<MapPin size={20} />} title="Mapping MC"
                      desc="Shortcut langsung ke mapping District Admin (MC) — tanpa perlu pilih role dulu."
                      tag="Sistem" active={true} onClick={() => { setUmRole("admin_mc"); navigate("user-management"); }} t={t} d={d}
                      accent={{ color: d ? "#60A5FA" : "#2563EB", bg: d ? "rgba(96,165,250,0.11)" : "rgba(37,99,235,0.07)", bd: d ? "rgba(96,165,250,0.28)" : "rgba(37,99,235,0.18)", shadow: "rgba(37,99,235,0.18)" }} />
                  )}
                  {isTrueSPM && (
                    <DashCard icon={<UserRoundCog size={20} />} title="Mapping & User Management"
                      desc="Kelola user & role untuk setiap modul, dalam satu tempat."
                      tag="Sistem" active={true} onClick={() => navigate("user-management")} t={t} d={d}
                      accent={{ color: d ? "#A78BFA" : "#7C3AED", bg: d ? "rgba(167,139,250,0.11)" : "rgba(124,58,237,0.07)", bd: d ? "rgba(167,139,250,0.28)" : "rgba(124,58,237,0.18)", shadow: "rgba(124,58,237,0.18)" }} />
                  )}
                </div>

                {/* ── Archive — menu lama, dipertimbangkan dihapus ke depannya.
                     Code TIDAK dihapus, hanya dikumpulkan & disembunyikan di
                     sini (collapsed default) supaya overview lebih rapi. ── */}
                {!isRestrictedViewer && isSPM && (
                  <div style={{ marginTop: 28 }}>
                    {/* UPDATE (permintaan user - "rapikan", versi
                        sebelumnya: icon+label+chevron di baris atas, lalu
                        deskripsi 2-baris di bawah dgn chevron nongkrong
                        sendirian di pojok atas-kanan, ga sejajar sama
                        konten di bawahnya - keliatan ga seimbang):
                        sekarang baris menu sungguhan ala list - icon kiri
                        (center vertikal thdp SELURUH konten), label +
                        deskripsi ditumpuk di tengah, chevron kanan (center
                        vertikal juga) - 1 kesatuan baris yg rapi, konsisten
                        sama pola DashCard mobile (icon-kiri/teks-tengah/
                        chevron-kanan), bukan 2 baris terpisah yg chevronnya
                        nyasar ke atas. */}
                    <button onClick={() => setArchiveOpen(v => !v)} className="archive-toggle-btn"
                      style={{ display: "flex", alignItems: "center", gap: 12, width: "100%",
                        background: t.card, border: `1px solid ${t.line}`, borderRadius: 12, cursor: "pointer",
                        padding: "13px 14px", color: t.mid, fontFamily: "inherit", textAlign: "left" }}>
                      <div style={{
                        width: 32, height: 32, borderRadius: 9, flexShrink: 0,
                        display: "flex", alignItems: "center", justifyContent: "center",
                        background: t.hover, color: t.mid,
                      }}>
                        <Archive size={15} />
                      </div>
                      {/* UPDATE (permintaan user - "tidak perlu ada
                          subtitle agar lebih rapi"): deskripsi di bawah
                          label dihapus, cukup label "ARCHIVE" saja. */}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase", color: t.mid }}>Archive</div>
                      </div>
                      {archiveOpen ? <ChevronDown size={16} style={{ flexShrink: 0 }} /> : <ChevronRight size={16} style={{ flexShrink: 0 }} />}
                    </button>

                    {archiveOpen && (
                      <div className="dash-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 14, marginTop: 4, paddingTop: 4 }}>

                        {canSdp && (
                          <DashCard icon={<Users size={20} />} title="SDP Management (Archive)"
                            desc={
                              isSPM       ? "Upload territory, mapping kode otoritas, rekap data, dan pantau status seluruh SDP Sumatera." :
                              isCSE       ? `Isi formulir data SDP di cluster ${profile?.cluster || "Anda"}.` :
                              isBSM       ? "Kelola kode otoritas CSE/RGE, rekap data SDP, dan konfirmasi di branch Anda." :
                              isPICRegion ? "Monitor progres pengisian dan konfirmasi BSM seluruh SDP." :
                              isIOHAny    ? "Pantau data SDP" + (iohLockedRegion ? ` region ${iohLockedRegion}` : " seluruh Sumatera") + " — tampilan baca-saja." :
                                            `Isi dan submit data SDP Anda.`
                            }
                            tag={isSPM ? "SPM" : isBSM ? "BSM" : isPICRegion ? "PIC" : isIOHAny ? "Monitor" : "SDP"} active={true} onClick={() => navigate("sdp-status")} t={t} d={d}
                            accent={{ color: d ? "#30D158" : "#1A9E5A", bg: d ? "rgba(48,209,88,0.11)" : "rgba(26,158,90,0.07)", bd: d ? "rgba(48,209,88,0.28)" : "rgba(26,158,90,0.20)", shadow: "rgba(48,209,88,0.16)" }} />
                        )}

                        {canMfts && (
                          <DashCard icon={<Briefcase size={20} />} title="Pemenuhan Manpower"
                            desc="Lacak pemenuhan DSF: alokasi per cluster, vacancy yang sedang digarap, roster manpower, dan progres agency."
                            tag="Manpower" active={true} onClick={() => navigate("mfts")} t={t} d={d}
                            accent={{ color: d ? "#0A84FF" : "#2563EB", bg: d ? "rgba(10,132,255,0.12)" : "rgba(37,99,235,0.07)", bd: d ? "rgba(10,132,255,0.28)" : "rgba(37,99,235,0.18)", shadow: "rgba(37,99,235,0.16)" }} />
                        )}

                        {(isSPM || isPICRegion || isSFM || isCSE) && (
                          <DashCard icon={<Store size={20} />} title="Promotor Tracking System"
                            desc="Roster identitas promotor, mapping outlet per bulan (dual brand IM3/3ID), geofence, dan pantau klaim penjualan SP dengan validasi GA."
                            tag={isSPM ? "SPM" : isSFM ? "SFM" : isCSE ? "CSE" : "PIC"} active={true} onClick={() => navigate("promotor-tracking")} t={t} d={d}
                            accent={{ color: "#ED1C24", bg: d ? "rgba(237,28,36,0.12)" : "rgba(237,28,36,0.07)", bd: d ? "rgba(237,28,36,0.28)" : "rgba(237,28,36,0.18)", shadow: "rgba(237,28,36,0.18)" }} />
                        )}

                        {isSPM && (
                          <DashCard icon={<Wrench size={20} />} title="Kelola Menu"
                            desc="Atur ketersediaan tiap sub-menu per role. Tandai menu 'dalam pemeliharaan' — role tetap melihatnya dengan pemberitahuan."
                            tag="Pengaturan" active={true} onClick={() => navigate("menu-access")} t={t} d={d}
                            accent={{ color: d ? "#FFB020" : "#B7791F", bg: d ? "rgba(255,176,32,0.12)" : "rgba(183,121,31,0.08)", bd: d ? "rgba(255,176,32,0.30)" : "rgba(183,121,31,0.22)", shadow: "rgba(183,121,31,0.16)" }} />
                        )}

                        {isSPM && (
                          <DashCard icon={<MapPin size={20} />} title="MC / Cluster Mapping"
                            desc="Kelola mapping MC (IM3) dan Cluster (3ID) per branch. Upload CSV atau tambah data manual."
                            tag="Mapping" active={true} onClick={() => navigate("mc-cluster")} t={t} d={d}
                            accent={{ color: d ? "#32BCAD" : "#1A9E90", bg: d ? "rgba(50,188,173,0.12)" : "rgba(50,188,173,0.08)", bd: d ? "rgba(50,188,173,0.30)" : "rgba(50,188,173,0.20)", shadow: "rgba(50,188,173,0.20)" }} />
                        )}

                        {isSPM && (
                          <DashCard icon={<Key size={20} />} title="Kode Otoritas"
                            desc="Kelola semua kode otoritas BSM, Sales Team (MC/Cluster), dan Partner dalam satu tempat."
                            tag="Kode Akses" active={true} onClick={() => navigate("kode-otoritas")} t={t} d={d}
                            accent={{ color: "#C6168D", bg: d ? "rgba(198,22,141,0.11)" : "rgba(198,22,141,0.07)", bd: d ? "rgba(198,22,141,0.28)" : "rgba(198,22,141,0.16)", shadow: "rgba(198,22,141,0.16)" }} />
                        )}

                        {isSPM && (
                          <DashCard icon={<Shield size={20} />} title="Kode Otoritas MPX"
                            desc="Kelola kode otoritas dan daftar partner branches seluruh Sumatera."
                            tag="Sistem" active={true} onClick={() => navigate("admin-panel")} t={t} d={d}
                            accent={{ color: d ? "#A78BFA" : "#7C3AED", bg: d ? "rgba(167,139,250,0.11)" : "rgba(124,58,237,0.07)", bd: d ? "rgba(167,139,250,0.28)" : "rgba(124,58,237,0.18)", shadow: "rgba(124,58,237,0.18)" }} />
                        )}

                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            )}

            {/* ── PNL Control Center ── */}
            {view === "control-center" && canMonitor && !isMPX && !viewUnderMaint && (
              <motion.div key="cc" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
                <PNLControlCenter
                  theme={theme} masterData={masterData} activeYear={activeYear} activeMonth={activeMonth}
                  disabledMonthsMap={disabledMonthsMap} userRole={profile?.role}
                  partnerName={isMPX ? profile?.partner_name : null}
                  onOpenBranch={p => { setActivePartner(p.partner_name); setActiveBranch(p.branch_name); setActiveType(p.mpc_mp3); setActiveMonth(p.month); setView("summary"); }}
                />
              </motion.div>
            )}

            {/* ── Pivot P&L Summary ── */}
            {view === "pivot-summary" && canMonitor && !isMPX && !viewUnderMaint && (
              <motion.div key="ps" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
                <PNLPivotSummary theme={theme} activeYear={activeYear} userRole={profile?.role} partnerName={isMPX ? profile?.partner_name : null} onOpenBranch={p => { setActivePartner(p.partner_name); setActiveBranch(p.branch_name); setActiveType(p.mpc_mp3); setActiveMonth(p.month); setView("summary"); }} />
              </motion.div>
            )}

            {/* ── PNL Control Center V2 (data pnl_reports_v2) ── */}
            {view === "control-center-v2" && (isSPM || isAdminPartnerRole || isAdminRegionRole) && (
              <motion.div key="cc2" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("pnl-mpx-v2")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke MDI P&amp;L Report</button>
                <PNLControlCenter
                  variant="v2"
                  theme={theme} masterData={masterData} activeYear={activeYear} activeMonth={activeMonth}
                  userRole={profile?.role}
                  onOpenBranch={p => { setActivePartner(p.partner_name); setActiveBranch(p.branch_name); setActiveType(p.mpc_mp3); setActiveMonth(p.month); setView("summary-v2"); }}
                />
              </motion.div>
            )}

            {/* ── Pivot P&L Summary V2 (data pnl_reports_v2) ── */}
            {view === "pivot-summary-v2" && (isSPM || isAdminPartnerRole || isAdminRegionRole) && (
              <motion.div key="ps2" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("pnl-mpx-v2")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke MDI P&amp;L Report</button>
                <PNLPivotSummary variant="v2" theme={theme} activeYear={activeYear} userRole={profile?.role} partnerName={null} onOpenBranch={p => { setActivePartner(p.partner_name); setActiveBranch(p.branch_name); setActiveType(p.mpc_mp3); setActiveMonth(p.month); setView("summary-v2"); }} />
              </motion.div>
            )}

            {/* ── Upload Data Provided (bulk, SEMUA Branch SEMUA Partner) ──
                Menu TERPISAH (bukan di dalam "Laporan P&L") krn SPM
                menyediakan data ini utk SEMUA Partner+Branch sekaligus,
                bukan scoped ke 1 Partner+Branch spt alur Laporan P&L biasa. */}
            {view === DATA_PROVIDED_BULK_VIEW && isTrueSPM && (
              <motion.div key="dpbulk" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("pnl-mpx-v2")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke MDI P&amp;L Report</button>
                <PNL_DataProvidedBulkUpload t={v2t} d={d} masterData={masterDataV2} dataProvidedRows={DATA_PROVIDED_ROWS} profile={profile}
                  onClose={() => navigate("pnl-mpx-v2")} />
              </motion.div>
            )}

            {/* ── Upload & Bandingkan Sellin DSE (BARU - permintaan user:
                upload file DSE PROD [sheet IM3 & 3ID], dijumlahkan per DSE,
                dibandingkan dgn input DSE di app [SP/Voucher/Saldo saja,
                FWA tidak dibandingkan]. Khusus spm_sumatera dulu.) ── */}
            {view === DSE_SELLIN_COMPARE_VIEW && isTrueSPM && (
              <motion.div key="dsesellin" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("pnl-mpx-v2")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke MDI P&amp;L Report</button>
                <AdminDseSellinCompare theme={d ? "dark" : "light"} />
              </motion.div>
            )}

            {view === SDM_LEVEL_CONFIG_VIEW && isTrueSPM && (
              <motion.div key="sdmlevelconfig" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("pnl-mpx-v2")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke MDI P&amp;L Report</button>
                <PNL_SdmLevelConfig theme={d ? "dark" : "light"} />
              </motion.div>
            )}

            {/* ── Payout Tracker ── */}
            {view === "payout-tracker" && !isSDPMember && !isMPX && (!isAdminArea || isAdminLevel) && !viewUnderMaint && (
              <motion.div key="pt" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
                <PayoutTracker theme={theme} profile={profile} regionFilter={isAdminRegionRole ? (profile?.partner_name || null) : iohRegionView} partnerName={isMPX ? (profile?.partner_name || null) : isAdminPartnerRole ? (profile?.partner_name || null) : (activePartner || null)} filterType={activeType !== "ALL" ? activeType : null} readOnly={isReadOnly || isAdminLevel} masterData={masterData} />
              </motion.div>
            )}

            {/* ── MDI Dashboard — slide analisis per Partner per bulan ── */}
            {view === "mdi-dashboard" && isSPM && !viewUnderMaint && (
              <motion.div key="mdidash" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
                <MDI_Dashboard theme={theme} profile={profile} masterData={masterData} />
              </motion.div>
            )}

            {/* ── MFTS — Pemenuhan Manpower ── */}
            {view === "mfts" && canMfts && !viewUnderMaint && (
              <motion.div key="mfts" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
                <MFTS_Module supabase={supabase} theme={theme} profile={profile} scopeRegion={iohRegionView} />
              </motion.div>
            )}

            {/* ── Promotor Tracking System ── */}
            {view === "promotor-tracking" && (isSPM || isPICRegion || isSFM || isCSE) && (
              <motion.div key="pts" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
                <div style={{ borderRadius: 12, border: `1px solid ${t.line}`, background: t.surface, boxShadow: t.shadowSm, overflow: "hidden" }}>
                  <div style={{ padding: "24px 28px" }}>
                    <PTS_Module supabase={supabase} theme={theme} profile={profile} />
                  </div>
                </div>
              </motion.div>
            )}

            {/* ── Admin Panel ── */}
            {view === "admin-panel" && isSPM && (
              <motion.div key="ap" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
                <AdminPanel theme={theme} profile={profile} onBranchesChanged={refreshBranches} />
              </motion.div>
            )}

            {/* ── Import Data Otomatis ── */}
            {view === "import-wizard" && isSPM && (
              <motion.div key="iw" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
                <div style={{ borderRadius: 12, border: `1px solid ${t.line}`, background: t.surface, boxShadow: t.shadowSm, overflow: "hidden" }}>
                  <div style={{ padding: "28px 32px" }}>
                    <PNL_ImportWizard theme={theme} supabase={supabase} />
                  </div>
                </div>
              </motion.div>
            )}

            {/* ── MC / Cluster Mapping ── */}
            {view === "mc-cluster" && isSPM && (
              <motion.div key="mc" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
                <MC_ClusterMapping theme={theme} profile={profile} />
              </motion.div>
            )}

            {/* ── DSE Prod. & AR ── */}
            {view === "dse-prod-ar" && (isSPM || isMPX || isAdminArea || isAdminLevel || isMonitoring) && (
              <motion.div key="dse-prod-ar" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <DSE_ProdAR theme={theme} profile={profile} onBack={() => navigate("overview")} category={dseCategory} setCategory={setDseCategory} />
              </motion.div>
            )}

            {/* ── User Management (migrasi dari tab "Mapping & User
                Management" di dalam DSE Prod. & AR - permintaan user:
                "mulai dari migrasi user management untuk Admin Micro
                Cluster" - jadi menu sidebar sendiri, isSPM saja).
                UPDATE (permintaan user - "ada button Pilih Role, karena
                beda beda untuk detailnya"): dropdown "Pilih Role"
                ditambahkan karena tiap role di tabel profiles punya
                detail/cara kelola yg beda-beda. Baru role admin_partner_mdi
                yg ada implementasinya (AdminMcMapping, migrasi dari DSE
                Prod & AR) - role lain tampil "Segera hadir" dulu. */}
            {view === "user-management" && isTrueSPM && (
              <motion.div key="user-mgmt" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>

                {/* FITUR (permintaan user - "sediakan fitur export laporan yang bisa
                    menandai role yang dipilih misal admin mc dan admin area... export
                    datanya langsung di dalam excel yang sama... dipisahkan untuk
                    masing masing region... ada fitur untuk upload kembali" ->
                    diklarifikasi: soal Download/Upload Daftar Email di User
                    Management, bukan laporan data): card gabungan - export 1 file
                    Excel multi-sheet (Admin MC + Admin Area, dipecah per Region) &
                    upload baliknya - ditaruh di sini, SELALU tampil terlepas dari
                    role mana yg sedang dipilih di bawah (umRole). */}
                {/* PANEL BARU (permintaan user - "pada user management ada
                    informasi untuk menampilkan hak akses menu untuk
                    setiap role... jika misal dia terdaftar di dua role
                    hanya edit dan bisa edit maka dia akan bisa edit"):
                    matrix referensi role x tab DSE Prod&AR + daftar akun
                    multi-role & akses gabungannya - SELALU tampil di atas
                    terlepas dari role mana yg sedang dipilih (umRole),
                    sama seperti CombinedEmailExport. */}
                <RoleAccessMatrix theme={theme} />

                <RoleDebugLookup theme={theme} />

                <CombinedEmailExport theme={theme} />

                {/* UPDATE (permintaan user - "pilih role di kiri pencarian"):
                    dropdown "Pilih Role" dipindah ke dalam baris pencarian
                    AdminMcMapping (lewat prop roleValue/roleOptions/
                    onRoleChange) supaya sejajar & lebih simpel - row
                    terpisah di sini cuma dipertahankan utk role yg BELUM
                    ready (placeholder "Segera hadir" tidak punya baris
                    pencarian sendiri). */}
                {umRole === "admin_mc" ? (
                  <AdminMcMapping theme={theme} roleValue={umRole} roleOptions={USER_MGMT_ROLES} onRoleChange={setUmRole} />
                ) : umRole === "admin_area" ? (
                  <AdminAreaMapping theme={theme} roleValue={umRole} roleOptions={USER_MGMT_ROLES} onRoleChange={setUmRole} />
                ) : umRole === "admin_partner" ? (
                  <AdminLevelMapping theme={theme} roleValue={umRole} roleOptions={USER_MGMT_ROLES} onRoleChange={setUmRole}
                    col="mdi" roleKey="admin_partner" label="Partner Level" maxSlots={10} searchPlaceholder="Cari nama Partner (MDI)..." />
                ) : umRole === "admin_circle" ? (
                  <AdminLevelMapping theme={theme} roleValue={umRole} roleOptions={USER_MGMT_ROLES} onRoleChange={setUmRole}
                    col="circle" roleKey="admin_circle" label="Monitoring Circle" maxSlots={10} />
                ) : umRole === "dtu_roster" ? (
                  <>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16, flexWrap: "wrap" }}>
                      <div style={{ fontSize: 11, fontWeight: 600, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3 }}>Pilih Role</div>
                      <div style={{ position: "relative" }}>
                        <select value={umRole} onChange={(e) => setUmRole(e.target.value)}
                          style={{ appearance: "none", WebkitAppearance: "none", height: 38, padding: "0 32px 0 14px", borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                          {USER_MGMT_ROLES.filter((r) => r.ready).map((r) => (
                            <option key={r.k} value={r.k}>{r.label}</option>
                          ))}
                        </select>
                        <ChevronDown size={14} color={t.lo} style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }} />
                      </div>
                    </div>
                    <DTU_RosterManager theme={theme} onOpenDtu={() => { setDtuInitTab("roster"); navigate("dtu-vanity"); }} />
                  </>
                ) : umRole === "admin_region" ? (
                  <AdminLevelMapping theme={theme} roleValue={umRole} roleOptions={USER_MGMT_ROLES} onRoleChange={setUmRole}
                    col="region" roleKey="admin_region" label="Region Level" maxSlots={10} />
                ) : umRole === "monitoring_area" ? (
                  <MonitoringMapping theme={theme} level="area" roleValue={umRole} roleOptions={USER_MGMT_ROLES} onRoleChange={setUmRole} />
                ) : umRole === "monitoring_region" ? (
                  <MonitoringMapping theme={theme} level="region" roleValue={umRole} roleOptions={USER_MGMT_ROLES} onRoleChange={setUmRole} />
                ) : umRole === "monitoring_district" ? (
                  <MonitoringMapping theme={theme} level="district" roleValue={umRole} roleOptions={USER_MGMT_ROLES} onRoleChange={setUmRole} />
                ) : (
                  <>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 20, flexWrap: "wrap" }}>
                      <div style={{ fontSize: 11, fontWeight: 600, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3 }}>Pilih Role</div>
                      <div style={{ position: "relative" }}>
                        <select value={umRole} onChange={(e) => setUmRole(e.target.value)}
                          style={{ appearance: "none", WebkitAppearance: "none", height: 38, padding: "0 32px 0 14px", borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 13, fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>
                          {USER_MGMT_ROLES.filter((r) => r.ready).map((r) => (
                            <option key={r.k} value={r.k}>{r.label}</option>
                          ))}
                        </select>
                        <ChevronDown size={14} color={t.lo} style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }} />
                      </div>
                    </div>
                    <div style={{ borderRadius: 14, border: `1px solid ${t.line}`, background: t.card, boxShadow: t.shadowSm, padding: "40px 24px", textAlign: "center", color: t.mid, fontSize: 13 }}>
                      Pengelolaan user untuk role &ldquo;{USER_MGMT_ROLES.find((r) => r.k === umRole)?.label}&rdquo; belum tersedia — segera hadir.
                    </div>
                  </>
                )}
              </motion.div>
            )}

            {/* ── Kode Otoritas ── */}
            {view === "kode-otoritas" && isSPM && (
              <motion.div key="ko" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
                <KodeOtoritas theme={theme} profile={profile} />
              </motion.div>
            )}

            {/* ── SDP Status ── */}
            {view === "report-merge" && canReportMerge && !viewUnderMaint && (
              <motion.div key="report-merge" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <ReportMerge_Module t={t} profile={profile} />
              </motion.div>
            )}

            {view === "pnl-mpx" && !isMPX && !isAdminArea && (canMonitor || !isSDPMember || isSPM) && (
              <motion.div key="pnl-mpx" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <div style={{ borderRadius: 12, border: `1px solid ${t.line}`, background: t.surface, boxShadow: t.shadowSm, overflow: "hidden" }}>
                  <div style={{ padding: "24px 28px" }}>
                    <PNL_MPX_Menu theme={theme} title="MPX P&L Report V1" onExit={() => navigate("overview")} onSelect={(id) => navigate(id)}
                      items={[
                        !isSDPMember && !isMPX && { id: "summary", icon: PieChart, label: "Laporan P&L",
                          desc: "Analisis pendapatan harian, margin produk, dan pengeluaran operasional partner.", tag: "Profit & Loss",
                          accent: { color: d ? "#32BCAD" : "#1A9E90", bg: d ? "rgba(50,188,173,0.12)" : "rgba(50,188,173,0.08)", bd: d ? "rgba(50,188,173,0.30)" : "rgba(50,188,173,0.20)" } },
                        canMonitor && !isMPX && { id: "control-center", icon: Layers, label: "PNL Control Center",
                          desc: isMPX ? "Monitoring progres pengisian laporan branch-branch di partner Anda." : "Monitoring progres pengisian laporan seluruh branch di wilayah Sumatera.", tag: "Monitoring",
                          accent: { color: "#ED1C24", bg: d ? "rgba(237,28,36,0.10)" : "rgba(237,28,36,0.06)", bd: d ? "rgba(237,28,36,0.26)" : "rgba(237,28,36,0.16)" } },
                        canMonitor && !isMPX && { id: "pivot-summary", icon: Table2, label: "Pivot P&L Summary",
                          desc: isMPX ? "Ringkasan REV, EXP, dan P/L branch-branch partner Anda dalam pivot table." : "Ringkasan REV, EXP, dan P/L seluruh MPX per bulan dalam format pivot table.", tag: "Ringkasan",
                          accent: { color: d ? "#C49A00" : "#9A7400", bg: d ? "rgba(255,203,5,0.11)" : "rgba(255,203,5,0.09)", bd: d ? "rgba(255,203,5,0.28)" : "rgba(255,203,5,0.20)" } },
                        isSPM && { id: "import-wizard", icon: FileSpreadsheet, label: "Import Data Otomatis",
                          desc: "Upload Excel/CSV, mapping kolom drag-and-drop, lalu import massal ke database laporan.", tag: "Import",
                          accent: { color: d ? "#60C8F0" : "#0284C7", bg: d ? "rgba(96,200,240,0.11)" : "rgba(2,132,199,0.07)", bd: d ? "rgba(96,200,240,0.28)" : "rgba(2,132,199,0.18)" } },
                      ].filter(Boolean)} />
                  </div>
                </div>
              </motion.div>
            )}

            {/* ── Landing "MPX P&L Report V2" — 3 modul yang sama dgn V1 ── */}
            {/* REVERT (permintaan user - admin_area & admin_region TIDAK
                BOLEH akses view PNL V2, hanya admin_partner). */}
            {view === "pnl-mpx-v2" && (isSPM || isMpxPnlV2Allowed || isAdminPartnerRole) && (
              <motion.div key="pnl-mpx-v2" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <div style={{ borderRadius: 12, border: `1px solid ${t.line}`, background: t.surface, boxShadow: t.shadowSm, overflow: "hidden" }}>
                  <div style={{ padding: "24px 28px" }}>
                    <PNL_MPX_Menu theme={theme} title="MDI P&L Report" onExit={() => navigate("overview")} onSelect={(id) => navigate(id)}
                      items={[
                        { id: "summary-v2", icon: PieChart, label: "Laporan P&L",
                          desc: "Summary, Form Pendapatan, dan Form Pengeluaran versi ringkas (V2).", tag: "Profit & Loss",
                          accent: { color: d ? "#32BCAD" : "#1A9E90", bg: d ? "rgba(50,188,173,0.12)" : "rgba(50,188,173,0.08)", bd: d ? "rgba(50,188,173,0.30)" : "rgba(50,188,173,0.20)" } },
                        (isSPM || isAdminPartnerRole || isAdminRegionRole) && { id: "control-center-v2", icon: Layers, label: "PNL Control Center",
                          desc: "Monitoring progres pengisian laporan V2 seluruh branch di wilayah Sumatera.", tag: "Monitoring",
                          accent: { color: "#ED1C24", bg: d ? "rgba(237,28,36,0.10)" : "rgba(237,28,36,0.06)", bd: d ? "rgba(237,28,36,0.26)" : "rgba(237,28,36,0.16)" } },
                        (isSPM || isAdminPartnerRole || isAdminRegionRole) && { id: "pivot-summary-v2", icon: Table2, label: "Pivot P&L Summary",
                          desc: "Ringkasan REV, EXP, dan P/L V2 seluruh MDI per bulan dalam format pivot table.", tag: "Ringkasan",
                          accent: { color: d ? "#C49A00" : "#9A7400", bg: d ? "rgba(255,203,5,0.11)" : "rgba(255,203,5,0.09)", bd: d ? "rgba(255,203,5,0.28)" : "rgba(255,203,5,0.20)" } },
                        isTrueSPM && { id: DATA_PROVIDED_BULK_VIEW, icon: Upload, label: "Upload Data Provided",
                          desc: "Bulk upload Data Provided (SLA Fee, TDS, dst) semua Branch semua Partner sekaligus, lewat template Excel.", tag: "Bulk Upload",
                          accent: { color: "#C6168D", bg: d ? "rgba(198,22,141,0.11)" : "rgba(198,22,141,0.07)", bd: d ? "rgba(198,22,141,0.28)" : "rgba(198,22,141,0.18)" } },
                      ].filter(Boolean)} />
                  </div>
                </div>
              </motion.div>
            )}

            {view === "sdp2" && canSdp && (
              <motion.div key="sdp2" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                {/* SDP Management (Baru) — rebuild bertahap, dimulai dari modul
                    Registrasi (lihat docs plan). Modul lain masih di Archive. */}
                <div style={{ borderRadius: 12, border: `1px solid ${t.line}`, background: t.surface, boxShadow: t.shadowSm, overflow: "hidden" }}>
                  <div style={{ padding: "24px 28px" }}>
                    <SDP2_StatusForm supabase={supabase} theme={theme} profile={profile} onExit={() => navigate("overview")} />
                  </div>
                </div>
              </motion.div>
            )}

            {view === "sdp-status" && canSdp && !viewUnderMaint && (
              <motion.div key="sdp" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                {/* Tombol "Kembali ke Daftar Menu" ditangani DI DALAM SDP_StatusForm
                    (hanya tampil di landing SDP) agar tidak menumpuk dengan tombol
                    kembali sub-view. */}
                <div style={{ borderRadius: 12, border: `1px solid ${t.line}`, background: t.surface, boxShadow: t.shadowSm, overflow: "hidden" }}>
                  <div style={{ padding: "24px 28px" }}>
                    <SDP_StatusForm
                      supabase={supabase}
                      theme={theme}
                      profile={profile}
                      readOnly={isIOHAny}
                      lockRegion={iohLockedRegion}
                      showOverviewBack={!isSDPMember}
                      onBackToOverview={() => navigate("overview")}
                    />
                  </div>
                </div>
              </motion.div>
            )}

            {/* ── Kelola Menu (SPM) ── */}
            {view === "dtu-vanity" && canDtu && !viewUnderMaint && (
              <motion.div key="dtu" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
                <div style={{ borderRadius: 12, border: `1px solid ${t.line}`, background: t.surface, boxShadow: t.shadowSm, overflow: "hidden" }}>
                  <div style={{ padding: "24px 28px" }}>
                    <DTU_Module theme={theme} profile={profile} initialTab={dtuInitTab}
                      onOpenUserMgmt={isTrueSPM ? () => { setUmRole("dtu_roster"); navigate("user-management"); } : null} />
                  </div>
                </div>
              </motion.div>
            )}

            {view === "menu-access" && isSPM && (
              <motion.div key="ma" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
                <div style={{ borderRadius: 12, border: `1px solid ${t.line}`, background: t.surface, boxShadow: t.shadowSm, overflow: "hidden" }}>
                  <div style={{ padding: "24px 28px" }}>
                    <MenuAccessManager supabase={supabase} theme={theme} profile={profile} />
                  </div>
                </div>
              </motion.div>
            )}

            {/* ── Pemberitahuan menu sedang dipelihara ── */}
            {viewUnderMaint && (
              <motion.div key="maint" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 22 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
                <MaintenanceView t={t} label={CONTROLLABLE_MENUS[viewMenuKey]} note={menuStatus.get(viewMenuKey)?.note} onBack={() => navigate("overview")} />
              </motion.div>
            )}

            {/* ── Laporan P&L (Summary / Pendapatan / Pengeluaran) ── */}
            {PNL_VIEWS.has(view) && !isMPX && !isAdminArea && !viewUnderMaint && (
              <motion.div key="fv" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} style={{ maxWidth: 920, margin: "0 auto" }}>
                <button className="back-btn" onClick={() => navigate("overview")} style={{ marginBottom: 20 }}><ChevronLeft size={15} /> Kembali ke Daftar Menu</button>
                {!canPnl ? (
                  <PnlPickerPrompt t={t} d={d} isSPM={isSPM} isMPX={isMPX} isIOHAny={isIOHAny} iohLockedRegion={iohLockedRegion}
                    regions={regions} filteredPartners={filteredPartners} availableTypes={availableTypes} availableBranches={availableBranches}
                    partnerOptionLabel={partnerOptionLabel}
                    activeRegion={activeRegion} setActiveRegion={setActiveRegion}
                    activePartner={activePartner} setActivePartner={setActivePartner}
                    activeType={activeType} setActiveType={setActiveType}
                    activeBranch={activeBranch} setActiveBranch={setActiveBranch}
                    onBack={() => navigate("overview")} />
                ) : (
                  <>
                    <div style={{ display: "flex", justifyContent: "center", marginBottom: 22 }}>
                      <div style={{ display: "inline-flex", gap: 2, padding: 4, borderRadius: 10, border: `1px solid ${t.line}`, background: t.card }}>
                        {[
                          { id: "summary",     label: "Summary",     icon: <LayoutGrid size={14} /> },
                          { id: "pendapatan",  label: "Pendapatan",  icon: <ArrowUpRight size={14} /> },
                          { id: "pengeluaran", label: "Pengeluaran", icon: <ArrowDownLeft size={14} /> },
                        ].map(tab => (
                          <button key={tab.id} onClick={() => navigateTab(tab.id)} className={`tab-pill ${view === tab.id ? "on" : "off"}`}>
                            {tab.icon}<span className="tab-label">{tab.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <div style={{ borderRadius: 12, border: `1px solid ${t.line}`, background: t.surface, boxShadow: t.shadowSm, overflow: "hidden" }}>
                      <div style={{ padding: "28px 32px" }}>
                        <AnimatePresence mode="wait">
                          {view === "summary" && (
                            <motion.div key="sv" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.13 }}>
                              <FormSummary theme={theme} activeContext={{ branch: activeBranch, month: activeMonth, year: activeYear, mpxName: activePartner, mpxType }} />
                            </motion.div>
                          )}
                          {view === "pendapatan" && (
                            <motion.div key="pv" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.13 }}>
                              <FormPendapatan
                                theme={theme}
                                setIsFormDirty={isReadOnly ? undefined : setFormDirty}
                                readOnly={isReadOnly}
                                userRole={profile?.role}
                                activeContext={{ branch: activeBranch, month: activeMonth, year: activeYear, mpxName: activePartner, mpxType }}
                                disabledMonths={activeContextDisabledMonths}
                                onMonthChange={setActiveMonth}
                              />
                            </motion.div>
                          )}
                          {view === "pengeluaran" && (
                            <motion.div key="ev" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.13 }}>
                              <FormPengeluaran
                                theme={theme}
                                setIsFormDirty={isReadOnly ? undefined : setFormDirty}
                                readOnly={isReadOnly}
                                activeContext={{ branch: activeBranch, month: activeMonth, year: activeYear, mpxName: activePartner, mpxType }}
                                disabledMonths={activeContextDisabledMonths}
                                onMonthChange={setActiveMonth}
                              />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>
                  </>
                )}
              </motion.div>
            )}

            {/* ── MPX P&L Report V2 (Pendapatan/Pengeluaran) — menu BARU,
                terpisah total dari V1 di atas (tabel pnl_reports_v2).
                Audiens BEDA dari V1: di sini isMPX/isAdminArea JUSTRU
                yang mengisi "Form Pendapatan Area Level" (dan
                "Pengeluaran"), SPM mengisi "Data Provided Area Level". ── */}
            {PNL_VIEWS_V2.has(view) && !isAdminMcOnlyRole && !viewUnderMaint && (
              <motion.div key="fv2" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} style={{ maxWidth: 920, margin: "0 auto" }}>
                <button className="back-btn" onClick={() => navigate("pnl-mpx-v2")} style={{ marginBottom: 20 }}><ChevronLeft size={15} /> Kembali ke MDI P&amp;L Report</button>
                {/* BARU (permintaan user - "secara default dia akan all
                    dulu, akumulasi dari semua sumatera semua partner dan
                    semua area, baru nanti kita bisa pilih filter yang
                    sesuai"): tab Summary V2 TIDAK perlu Partner/Cabang
                    dipilih dulu - langsung tampil akumulasi ALL, baru
                    menyempit begitu Region/Partner/Cabang di atas diisi.
                    Pendapatan/Pengeluaran V2 TETAP wajib pilih Partner+
                    Cabang dulu krn itu form ISIAN utk 1 partner/branch
                    spesifik, bukan laporan baca-saja. */}
                {(!canPnl && view !== "summary-v2") ? (
                  // REVERT (permintaan user): admin_area & admin_region dicopot
                  // dari sini juga - jangan sampai PnlPickerPrompt tetap
                  // menampilkan UI "isMPX-style" utk mereka.
                  <PnlPickerPrompt t={t} d={d} isSPM={isSPM} isMPX={isMPX || isAdminPartnerRole} isIOHAny={isIOHAny} iohLockedRegion={iohLockedRegion}
                    regions={regions} filteredPartners={filteredPartners} availableTypes={availableTypes} availableBranches={availableBranches}
                    partnerOptionLabel={partnerOptionLabel}
                    activeRegion={activeRegion} setActiveRegion={setActiveRegion}
                    activePartner={activePartner} setActivePartner={setActivePartner}
                    activeType={activeType} setActiveType={setActiveType}
                    activeBranch={activeBranch} setActiveBranch={setActiveBranch}
                    onBack={() => navigate("overview")} />
                ) : (
                  <>
                    {/* FIX (permintaan user - "rata kanan 3 button di sejajar
                        kiri"): tab Summary/Pendapatan/Pengeluaran V2 DULU
                        rata tengah (justifyContent:"center") - sekarang
                        rata kiri, nyatu sejajar sama tombol "Kembali ke
                        MPX P&L Report V2" di atasnya. */}
                    {/* UPDATE (permintaan user - "pindahkan period selector yg
                        sebelumnya disamping navbar, jadi di sebelah kanan
                        button pengeluaran, rata kanan sejajar tepi kanan
                        container dibawahnya"): datepicker month/year yg
                        tadinya di navbar global (disembunyikan di situ
                        khusus 3 tab ini - lihat HIDE_DATE_PICKER_VIEWS)
                        dipindah ke sini, satu baris sama tab Summary/
                        Pendapatan/Pengeluaran - justifyContent diganti ke
                        space-between (bukan flex-start lagi) biar
                        datepicker-nya nempel ke kanan, rata sama tepi
                        kanan card "Laporan P&L" di bawahnya (sama2 dalam
                        parent maxWidth:920 yg sama). */}
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 22, flexWrap: "wrap" }}>
                      <div style={{ display: "inline-flex", gap: 2, padding: 4, borderRadius: 10, border: `1px solid ${t.line}`, background: t.card }}>
                        {[
                          { id: "summary-v2",     label: "Summary",     icon: <LayoutGrid size={14} /> },
                          { id: "pendapatan-v2",  label: "Pendapatan",  icon: <ArrowUpRight size={14} /> },
                          { id: "pengeluaran-v2", label: "Pengeluaran", icon: <ArrowDownLeft size={14} /> },
                        ].filter(tab => !isMonitoring || tab.id === "summary-v2").map(tab => (
                          <button key={tab.id} onClick={() => navigateTab(tab.id)} className={`tab-pill ${view === tab.id ? "on" : "off"}`}>
                            {tab.icon}<span className="tab-label">{tab.label}</span>
                          </button>
                        ))}
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                        {/* BARU (permintaan user - "pemilihan nama partner
                            dipindah ke posisi pemilihan periode saat
                            ini"): pill Nama Partner (+ Tipe kalau partner
                            punya >1 tipe MPC/MP3), gaya sama persis dgn
                            pill date picker di sebelahnya biar senada. */}
                        <div style={{ display: "flex", alignItems: "center", border: `1px solid ${t.inputBd}`, borderRadius: 8, background: t.inputBg, height: 36, overflow: "hidden", flexShrink: 0, minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", borderRight: (activePartner && availableTypes.length > 1) ? `1px solid ${t.inputBd}` : "none", height: "100%", position: "relative", minWidth: 0 }}>
                            <Building2 size={13} style={{ color: t.blue, marginLeft: 11, flexShrink: 0 }} />
                            <div style={{ position: "relative", display: "flex", alignItems: "center", minWidth: 0 }}>
                              <select value={activePartner} disabled={isMPX || isAdminPartnerRole}
                                onChange={e => { setActivePartner(e.target.value); setActiveBranch(""); setActiveType("ALL"); }}
                                style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", background: "transparent", border: "none", fontSize: 13.5, fontWeight: 600, color: t.hi, cursor: (isMPX || isAdminPartnerRole) ? "default" : "pointer", paddingLeft: 7, paddingRight: 24, height: 36, fontFamily: "inherit" }}>
                                <option value="" disabled>Pilih Partner</option>
                                {filteredPartners.map(pn => <option key={pn} value={pn}>{pn}</option>)}
                              </select>
                              {!(isMPX || isAdminPartnerRole) && <ChevronDown size={12} style={{ position: "absolute", right: 6, pointerEvents: "none", color: t.lo }} />}
                            </div>
                          </div>
                          {activePartner && availableTypes.length > 1 && (
                            <div style={{ position: "relative", display: "flex", alignItems: "center", minWidth: 0 }}>
                              <select value={activeType} onChange={e => { setActiveType(e.target.value); setActiveBranch(""); }}
                                style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", background: "transparent", border: "none", fontSize: 13.5, fontWeight: 500, color: t.hi, cursor: "pointer", paddingLeft: 12, paddingRight: 28, height: 36, fontFamily: "inherit", minWidth: 0 }}>
                                <option value="ALL">Semua Tipe</option>
                                {availableTypes.map(tp => <option key={tp} value={tp}>{tp}</option>)}
                              </select>
                              <ChevronDown size={12} style={{ position: "absolute", right: 9, pointerEvents: "none", color: t.lo }} />
                            </div>
                          )}
                        </div>
                        {/* BARU (permintaan user - "harusnya bisa pilih area
                            juga disamping partner ini"): pill header V2
                            sebelumnya cuma ada Partner(+Tipe), TANPA Area
                            sama sekali - beda dari sidebar Laporan P&L V1
                            yg sudah punya Area. Tambah pill Area di sini,
                            gaya sama persis. Khusus tab Summary V2: opsi
                            "Semua Area" ikut tersedia (akumulasi 1 Partner,
                            lihat PNL_SummaryV2.jsx) - tab Pendapatan/
                            Pengeluaran V2 tetap wajib pilih 1 Area spesifik
                            spt sebelumnya (effect auto-pick di atas yg
                            urus default-nya). */}
                        {activePartner && !(availableTypes.length > 1 && activeType === "ALL") && (
                          <div style={{ display: "flex", alignItems: "center", border: `1px solid ${t.inputBd}`, borderRadius: 8, background: t.inputBg, height: 36, overflow: "hidden", flexShrink: 0, minWidth: 0 }}>
                            <div style={{ display: "flex", alignItems: "center", height: "100%", position: "relative", minWidth: 0 }}>
                              <Store size={13} style={{ color: t.blue, marginLeft: 11, flexShrink: 0 }} />
                              <div style={{ position: "relative", display: "flex", alignItems: "center", minWidth: 0 }}>
                                <select value={activeBranch} onChange={e => setActiveBranch(e.target.value)}
                                  style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", background: "transparent", border: "none", fontSize: 13.5, fontWeight: 500, color: t.hi, cursor: "pointer", paddingLeft: 7, paddingRight: 24, height: 36, fontFamily: "inherit", minWidth: 0, maxWidth: 180, textOverflow: "ellipsis" }}>
                                  {view === "summary-v2"
                                    ? <option value="">Semua Area</option>
                                    : <option value="" disabled>Pilih Area</option>}
                                  {availableBranches.map(b => <option key={b} value={b}>{b}</option>)}
                                </select>
                                <ChevronDown size={12} style={{ position: "absolute", right: 6, pointerEvents: "none", color: t.lo }} />
                              </div>
                            </div>
                          </div>
                        )}
                        {view !== "pengeluaran-v2" && view !== "pendapatan-v2" && (
                          <div style={{ display: "flex", alignItems: "center", border: `1px solid ${t.inputBd}`, borderRadius: 8, background: t.inputBg, height: 36, overflow: "hidden", flexShrink: 0, minWidth: 0 }}>
                            <div style={{ display: "flex", alignItems: "center", borderRight: `1px solid ${t.inputBd}`, height: "100%", position: "relative", minWidth: 0 }}>
                              <Calendar size={13} style={{ color: t.blue, marginLeft: 11, flexShrink: 0 }} />
                              <div style={{ position: "relative", display: "flex", alignItems: "center", minWidth: 0 }}>
                                <select value={activeMonth} onChange={e => setActiveMonth(e.target.value)}
                                  style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", background: "transparent", border: "none", fontSize: 13.5, fontWeight: 500, color: t.hi, cursor: "pointer", paddingLeft: 7, paddingRight: 24, height: 36, fontFamily: "inherit", minWidth: 0 }}>
                                  {availableMonths.map(m => (
                                    <option key={m} value={m} disabled={activeContextDisabledMonths.has(m)}>{m}{activeContextDisabledMonths.has(m) ? " (nonaktif)" : ""}</option>
                                  ))}
                                </select>
                                <ChevronDown size={12} style={{ position: "absolute", right: 6, pointerEvents: "none", color: t.lo }} />
                              </div>
                            </div>
                            <div style={{ position: "relative", display: "flex", alignItems: "center", minWidth: 0 }}>
                              <select value={activeYear} onChange={e => setActiveYear(e.target.value)} style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", background: "transparent", border: "none", fontSize: 13.5, fontWeight: 500, color: t.hi, cursor: "pointer", paddingLeft: 12, paddingRight: 28, height: 36, fontFamily: "inherit", minWidth: 0 }}>
                                {availableYears.map(year => <option key={year} value={year}>{year}</option>)}
                              </select>
                              <ChevronDown size={12} style={{ position: "absolute", right: 9, pointerEvents: "none", color: t.lo }} />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                    <div style={{ borderRadius: 12, border: `1px solid ${t.line}`, background: t.surface, boxShadow: t.shadowSm, overflow: "hidden" }}>
                      <div style={{ padding: "28px 32px" }}>
                        <AnimatePresence mode="wait">
                          {view === "summary-v2" && (
                            <motion.div key="sv2" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.13 }}>
                              {/* REVERT (permintaan user): admin_area & admin_region TIDAK
                                  dapat hak edit Summary V2 lagi - hanya
                                  isMPX/isSPM/admin_partner. */}
                              <FormSummaryV2 theme={theme} activeContext={{ branch: activeBranch, month: activeMonth, year: activeYear, mpxName: activePartner, mpxType }} partnerScope={filteredPartners} canEdit={isMPX || isSPM || isAdminPartnerRole} />
                            </motion.div>
                          )}
                          {view === "pendapatan-v2" && (
                            <motion.div key="pv2" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.13 }}>
                              <FormPendapatanV2
                                theme={theme}
                                profile={profile}
                                setIsFormDirty={isReadOnly ? undefined : setFormDirty}
                                readOnly={isReadOnly}
                                // REVERT (permintaan user): admin_area & admin_region TIDAK
                                // boleh edit Form Pendapatan V2 lagi.
                                canEditPendapatan={isMPX || isSPM || isAdminPartnerRole}
                                activeContext={{ branch: activeBranch, month: activeMonth, year: activeYear, mpxName: activePartner, mpxType }}
                                masterData={masterData}
                                showRegionPicker={isSPM || isIOHAny}
                                regionLabel={iohLockedRegion ? "Region (terkunci)" : (isIOHAny ? "Region View" : "Region")}
                                activeRegion={activeRegion}
                                regionOptions={partnerRegions}
                                regionLocked={!!iohLockedRegion || partnerRegions.length <= 1}
                                onRegionChange={iohLockedRegion ? undefined : (v) => { setActiveRegion(v); setActiveBranch(""); }}
                                areaOptions={availableBranches}
                                onAreaChange={isReadOnly ? undefined : setActiveBranch}
                                periodControl={(
                                  <div style={{ display: "flex", alignItems: "center", border: `1px solid ${t.inputBd}`, borderRadius: 8, background: t.inputBg, height: 34, overflow: "hidden", flexShrink: 0 }}>
                                    <div style={{ display: "flex", alignItems: "center", borderRight: `1px solid ${t.inputBd}`, height: "100%", position: "relative" }}>
                                      <Calendar size={12} style={{ color: t.blue, marginLeft: 10, flexShrink: 0 }} />
                                      <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                                        <select value={activeMonth} onChange={e => setActiveMonth(e.target.value)}
                                          style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", background: "transparent", border: "none", fontSize: 12.5, fontWeight: 600, color: t.hi, cursor: "pointer", paddingLeft: 6, paddingRight: 22, height: 34, fontFamily: "inherit" }}>
                                          {availableMonths.map(m => (
                                            <option key={m} value={m} disabled={activeContextDisabledMonths.has(m)}>{m}{activeContextDisabledMonths.has(m) ? " (nonaktif)" : ""}</option>
                                          ))}
                                        </select>
                                        <ChevronDown size={11} style={{ position: "absolute", right: 5, pointerEvents: "none", color: t.lo }} />
                                      </div>
                                    </div>
                                    <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                                      <select value={activeYear} onChange={e => setActiveYear(e.target.value)}
                                        style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", background: "transparent", border: "none", fontSize: 12.5, fontWeight: 600, color: t.hi, cursor: "pointer", paddingLeft: 10, paddingRight: 26, height: 34, fontFamily: "inherit" }}>
                                        {availableYears.map(year => <option key={year} value={year}>{year}</option>)}
                                      </select>
                                      <ChevronDown size={11} style={{ position: "absolute", right: 8, pointerEvents: "none", color: t.lo }} />
                                    </div>
                                  </div>
                                )}
                              />
                            </motion.div>
                          )}
                          {view === "pengeluaran-v2" && (
                            <motion.div key="ev2" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.13 }}>
                              <FormPengeluaranV2
                                theme={theme}
                                profile={profile}
                                setIsFormDirty={isReadOnly ? undefined : setFormDirty}
                                readOnly={isReadOnly}
                                // REVERT (permintaan user): admin_area & admin_region TIDAK
                                // boleh edit Form Pengeluaran V2 lagi.
                                canEdit={isMPX || isSPM || isAdminPartnerRole}
                                activeContext={{ branch: activeBranch, month: activeMonth, year: activeYear, mpxName: activePartner, mpxType }}
                                areaOptions={availableBranches}
                                onAreaChange={isReadOnly ? undefined : setActiveBranch}
                                onStepChange={setPengeluaranStep}
                                periodControl={(
                                  <div style={{ display: "flex", alignItems: "center", border: `1px solid ${t.inputBd}`, borderRadius: 8, background: t.inputBg, height: 34, overflow: "hidden", flexShrink: 0 }}>
                                    <div style={{ display: "flex", alignItems: "center", borderRight: `1px solid ${t.inputBd}`, height: "100%", position: "relative" }}>
                                      <Calendar size={12} style={{ color: t.blue, marginLeft: 10, flexShrink: 0 }} />
                                      <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                                        <select value={activeMonth} onChange={e => setActiveMonth(e.target.value)}
                                          style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", background: "transparent", border: "none", fontSize: 12.5, fontWeight: 600, color: t.hi, cursor: "pointer", paddingLeft: 6, paddingRight: 22, height: 34, fontFamily: "inherit" }}>
                                          {availableMonths.map(m => (
                                            <option key={m} value={m} disabled={activeContextDisabledMonths.has(m)}>{m}{activeContextDisabledMonths.has(m) ? " (nonaktif)" : ""}</option>
                                          ))}
                                        </select>
                                        <ChevronDown size={11} style={{ position: "absolute", right: 5, pointerEvents: "none", color: t.lo }} />
                                      </div>
                                    </div>
                                    <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                                      <select value={activeYear} onChange={e => setActiveYear(e.target.value)}
                                        style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", background: "transparent", border: "none", fontSize: 12.5, fontWeight: 600, color: t.hi, cursor: "pointer", paddingLeft: 10, paddingRight: 26, height: 34, fontFamily: "inherit" }}>
                                        {availableYears.map(year => <option key={year} value={year}>{year}</option>)}
                                      </select>
                                      <ChevronDown size={11} style={{ position: "absolute", right: 8, pointerEvents: "none", color: t.lo }} />
                                    </div>
                                  </div>
                                )}
                              />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>
                  </>
                )}
              </motion.div>
            )}

          </AnimatePresence>
        </div>
      </main>

      {/* Mobile Sidebar Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div style={{ position: "fixed", inset: 0, zIndex: 100 }}>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileOpen(false)}
              style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.55)", backdropFilter: "blur(8px)" }} />
            <motion.aside initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ type: "spring", damping: 30, stiffness: 300 }}
              style={{ position: "absolute", top: 0, left: 0, bottom: 0, width: 268, maxWidth: "85vw", background: t.sidebar, borderRight: `1px solid ${t.line}`, display: "flex", flexDirection: "column", zIndex: 50 }}>
              <button onClick={() => setMobileOpen(false)} style={{ position: "absolute", top: 12, right: 12, width: 30, height: 30, borderRadius: 7, border: `1px solid ${t.line}`, background: t.inputBg, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: t.mid, zIndex: 10 }}>
                <X size={14} />
              </button>
              <SidebarInner />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Exit Confirm Modal */}
      <AnimatePresence>
        {exitConfirm && (
          <div style={{ position: "fixed", inset: 0, zIndex: 300, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, background: "rgba(10,12,18,0.62)", backdropFilter: "blur(14px)" }}>
            <motion.div initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.96, opacity: 0 }} transition={{ duration: 0.14 }}
              style={{ maxWidth: 340, width: "100%", background: t.surface, border: `1px solid ${t.line}`, borderRadius: 14, boxShadow: t.shadowLg, overflow: "hidden" }}>
              <div style={{ padding: 26, textAlign: "center" }}>
                <div style={{ width: 48, height: 48, borderRadius: 11, background: t.redBg, margin: "0 auto 16px", display: "flex", alignItems: "center", justifyContent: "center", color: t.red }}>
                  <AlertTriangle size={22} />
                </div>
                <h3 style={{ fontSize: 17, fontWeight: 700, color: t.hi, marginBottom: 7 }}>Batalkan Progress?</h3>
                <p style={{ fontSize: 13.5, color: t.mid, lineHeight: 1.55, marginBottom: 22 }}>Data yang belum disimpan akan terhapus.</p>
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  <button onClick={() => { setFormDirty(false); setView(pendingView); setExitConfirm(false); setPendingView(null); }}
                    style={{ width: "100%", padding: 11, background: "linear-gradient(135deg, #ED1C24 0%, #C6168D 100%)", color: "#FFFFFF", border: "none", borderRadius: 8, fontSize: 13.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                    Hapus & Lanjutkan
                  </button>
                  <button onClick={() => { setExitConfirm(false); setPendingView(null); }}
                    style={{ width: "100%", padding: 11, background: "transparent", color: t.mid, border: `1px solid ${t.line}`, borderRadius: 8, fontSize: 13.5, fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>
                    Kembali ke Form
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <style>{`
        @media (min-width: 1024px) {
          aside.lg-sidebar { display: flex !important; }
          .lg-sidebar-toggle { display: flex !important; }
          .mob-hamburger { display: none !important; }
          .lg-hide-text { display: inline !important; }
        }
        @media (max-width: 1023px) {
          aside.lg-sidebar { display: none !important; }
          .lg-sidebar-toggle { display: none !important; }
          .mob-hamburger { display: flex !important; }
        }
        .spin { animation: dash-spin 0.8s linear infinite; }
        @keyframes dash-spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
} 