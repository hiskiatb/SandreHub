/*
 * perf-report.js — menu "Performance Report" di Smart Mail Sumatera.
 *
 * Halaman ini = Blast Email Report (index.html) yang dibuka dengan
 * ?flow=performance. Kerangka halaman, step rail, preview email, kirim satu /
 * kirim semua, jeda/batal, kirim ulang yang gagal, dan arsip memakai kode
 * Blast Email Report. Skrip ini mengganti isinya:
 *
 *   Tahap 1  Upload 1 folder berisi file sumber apa adanya (Skor Internal Sales,
 *            SLA MDI, SLA SDP, ...). Semua file + sheet ditampilkan, pengguna memilih
 *            manual sheet untuk tiap bagian: Internal Sales ringkasan (blok Circle /
 *            Region / Area / Cluster), Internal Sales per sales, Email Internal Sales,
 *            MDI, SDP, Master_Mapping. Hanya sheet terpilih yang dibaca (lihat readSheets).
 *   Tahap 2  Visualisasi pencapaian (kartu KPI, perbandingan region, heatmap
 *            Area x KPI, ranking MDI, sebaran SDP) + pilih jenis kiriman.
 *   Tahap 3  Preview & kirim. Dua jenis email:
 *            - Per entitas: tiap MDI (partner + area) dan tiap ID SDP (MIM3 dan
 *              3KIOSK terpisah). To/Cc dari Master_Mapping.
 *            - Head of Area: 1 email bulk per region berisi ringkasan, insight,
 *              tabel area/MDI/SDP + lampiran Excel. To dari daftar Head of Area
 *              (disimpan di SandraHub), Cc = alamat Cc yang ada di SEMUA baris
 *              Master_Mapping region itu.
 *
 * Status (ubah di THRESHOLD): ON TRACK >= 90%, PUSH 80-89%, WARNING 70-79%, CRITICAL < 70%.
 * Di luar ?flow=performance skrip ini tidak melakukan apa-apa.
 */
(function () {
  if (new URLSearchParams(location.search).get('flow') !== 'performance') return;

  /* =========================== Util =========================== */
  var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var norm = function (s) { return String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').trim().replace(/\s+/g, ' ').toUpperCase(); };
  var normKey = function (s) { return norm(s).replace(/[.,]/g, '').replace(/\s+/g, ' '); };
  var splitEmails = function (s) { return String(s == null ? '' : s).split(/[;,\s]+/).map(function (e) { return e.trim(); }).filter(function (e) { return /@/.test(e); }); };
  var num = function (v) {
    if (v === '' || v == null) return null;
    var n = typeof v === 'number' ? v : Number(String(v).replace(/%$/, '').replace(/,/g, '.'));
    if (!isFinite(n)) return null;
    if (typeof v === 'string' && /%$/.test(v.trim())) n = n / 100;
    return n;
  };
  var pct = function (v) { return v == null ? '–' : (v * 100).toFixed(1).replace('.', ',') + '%'; };
  var fmt = function (v) { return v == null ? '–' : Math.round(v).toLocaleString('id-ID'); };
  // Ambang warna — cukup ubah dua angka ini (dalam pecahan, 0.83 = 83%).
  var THRESHOLD = { onTrack: 0.90, push: 0.80, warning: 0.70 };
  var tp = function (v) { return Math.round(v * 100) + '%'; };
  var LBL = { g: '≥' + tp(THRESHOLD.onTrack), y: tp(THRESHOLD.push) + '–' + (Math.round(THRESHOLD.onTrack * 100) - 1) + '%', o: tp(THRESHOLD.warning) + '–' + (Math.round(THRESHOLD.push * 100) - 1) + '%', r: '<' + tp(THRESHOLD.warning) };
  // g = ON TRACK, y = PUSH, o = WARNING, r = CRITICAL
  var band = function (v) { return v == null ? 'na' : v >= THRESHOLD.onTrack ? 'g' : v >= THRESHOLD.push ? 'y' : v >= THRESHOLD.warning ? 'o' : 'r'; };
  var BKEYS = ['g', 'y', 'o', 'r'];
  var BAND_TXT = { g: 'On Track (' + LBL.g + ')', y: 'Push (' + LBL.y + ')', o: 'Warning (' + LBL.o + ')', r: 'Critical (' + LBL.r + ')', na: 'data tidak tersedia' };
  var countBands = function (list) { var n = { g: 0, y: 0, o: 0, r: 0 }; list.forEach(function (x) { var b = band(x.score); if (n[b] != null) n[b]++; }); return n; };
  var MAIL = { g: ['#E3F5F2', '#1D8078'], y: ['#FFF4CC', '#8A6A00'], r: ['#FDE4E4', '#B3121A'], na: ['#F2F2F6', '#6B6B78'] };
  var title = function (s) { return String(s || '').toLowerCase().replace(/\b\w/g, function (c) { return c.toUpperCase(); }).replace(/\b(Pt|Cv|Sdp|Mdi|Mc)\b/g, function (w) { return w.toUpperCase(); }); };
  var avg = function (arr) { var a = arr.filter(function (x) { return x != null; }); return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : null; };
  var byScoreDesc = function (a, b) { return (b.score == null ? -1 : b.score) - (a.score == null ? -1 : a.score); };

  var KPIS = [
    { id: 'trad', label: 'RGUGA Trad w/ Usage', short: 'RGUGA Trad', re: /TRAD/ },
    { id: 'dse', label: 'DSE Prod Compliance', short: 'DSE Prod', re: /DSE/ },
    { id: 'fwa', label: 'RGUGA FWA / Sell-in FWA', short: 'FWA', re: /FWA/ },
  ];
  var DEFAULT_HOA = [
    { kunci: 'CENTRAL SUMATERA', nama: 'Agung Purwanto', to: 'agung.purwanto@ioh.co.id', cc: '' },
    { kunci: 'NORTH SUMATERA', nama: 'Ahmad Mujaini', to: 'ahmad.mujaini@ioh.co.id', cc: '' },
    { kunci: 'SOUTH SUMATERA', nama: 'Pompi Saefudin', to: 'pompi.saefudin@ioh.co.id', cc: '' },
  ];

  var P = {
    data: null,          // hasil parse Excel
    jenis: 'hor',        // 'hor' | 'hoa' | 'mdi' | 'sdp'
    region: '',          // filter visual
    hoa: DEFAULT_HOA.slice(),
    hoaLoaded: false,
  };
  window.__perfReport = P;

  /* ======================= Baca Excel ======================= */
  function dateOf(rows) {
    for (var i = 0; i < Math.min(rows.length, 4); i++) {
      for (var j = 0; j < rows[i].length; j++) {
        var m = String(rows[i][j]).trim().match(/^(20\d\d)(\d\d)(\d\d)$/);
        if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
      }
    }
    return null;
  }
  var kpiOf = function (txt) { var t = norm(txt); if (/SCORE/.test(t)) return 'score'; for (var i = 0; i < KPIS.length; i++) if (KPIS[i].re.test(t)) return KPIS[i].id; return null; };

  // Header blok = baris berisi judul KPI "RGUGA ... TRAD" yang diikuti baris sub-header berisi ACH.
  // (Jangan cuma cari kata TRAD: nama orang seperti "ESTRADA" juga mengandungnya.)
  function isHeaderAt(rows, i) {
    var h = rows[i], s = rows[i + 1];
    if (!h || !s) return false;
    return h.some(function (c) { return /RGUGA.*TRAD|TRAD.*USAGE/.test(norm(c)); }) && s.some(function (c) { return norm(c) === 'ACH'; });
  }
  var levelOf = function (t) { return /CLUSTER|^MC\b/.test(t) ? 'CLUSTER' : /AREA|BRANCH/.test(t) ? 'AREA' : /REGION/.test(t) ? 'REGION' : /CIRCLE/.test(t) ? 'CIRCLE' : t; };
  var isNameCol = function (t) { return /^(NAME|NAMA)$/.test(t); };

  // Sheet Internal Sales: satu atau beberapa blok, tiap blok = baris header KPI + baris
  // sub-header (TARGET/ACTUAL/ACH). Kolom sebelum KPI pertama = dimensi (NIK, NAME, CLUSTER, AREA, ...).
  //   mode 'summary': blok Circle / Region / Area / Cluster (mis. REPORT!!! file Skor Internal
  //                   Sales). Level & nama diambil dari kolom wilayah pertama, kolom NAME = pimpinan.
  //   mode 'people' : tabel per orang (mis. SKOR DSO / SKOR DSP). Nama dari kolom NAME.
  // Score: kolom FINAL (setelah compliance) bila ada, selain itu kolom SCORE pertama.
  function parseBlocks(rows, mode) {
    var blocks = [];
    for (var i = 0; i < rows.length - 1; i++) {
      if (!isHeaderAt(rows, i)) continue;
      var h = rows[i], s = rows[i + 1];
      var dims = [], cols = { score: null, final: null }, cur = null, kpiMulai = false;
      KPIS.forEach(function (k) { cols[k.id] = {}; });
      for (var c = 0; c < Math.max(h.length, s.length); c++) {
        var ht = typeof h[c] === 'number' ? '' : norm(h[c]); // angka di baris header = bobot (0,5 / 0,35 / 0,15)
        if (ht) {
          var k = /FINAL/.test(ht) ? 'final' : kpiOf(ht);
          if (k === 'final') { cols.final = c; cur = null; kpiMulai = true; continue; }
          if (k === 'score') { if (cols.score == null) cols.score = c; cur = null; kpiMulai = true; continue; }
          if (k) { cur = cols[k].ach != null ? null : k; kpiMulai = true; }
          else { cur = null; if (!kpiMulai) dims.push({ c: c, name: ht }); }
        }
        if (cur) {
          var st = norm(s[c]);
          if (st === 'TARGET' || st === '#SKOR' || st === '#SCORE') cols[cur].t = c;
          else if (st === 'ACTUAL' || st === '#DSE') cols[cur].a = c;
          else if (st === 'ACH') cols[cur].ach = c;
        }
      }
      if (!dims.length) continue;
      var nameD = dims.filter(function (d) { return isNameCol(d.name); })[0];
      var terr = dims.filter(function (d) { return d !== nameD && /CIRCLE|REGION|AREA|BRANCH|CLUSTER|^MC\b/.test(d.name); });
      var keyD = mode === 'summary' ? (terr[0] || nameD || dims[0]) : (nameD || dims[0]);
      var level = mode === 'summary' ? levelOf(keyD.name) : 'NAME';
      var list = [], kosong = 0, r;
      for (r = i + 2; r < rows.length; r++) {
        var row = rows[r] || [];
        if (isHeaderAt(rows, r)) break;
        var isi = dims.some(function (d) { return String(row[d.c] == null ? '' : row[d.c]).trim(); });
        if (!isi) {
          // Baris kosong: lewati sela kosong, berhenti kalau sudah 2 berturut-turut setelah ada data.
          if (++kosong >= 2 && list.length) break;
          if (kosong >= 3) break;
          continue;
        }
        kosong = 0;
        var key = String(row[keyD.c] == null ? '' : row[keyD.c]).trim();
        if (!key) continue;
        var o = { nama: key, level: level };
        dims.forEach(function (d) { o[d.name] = String(row[d.c] == null ? '' : row[d.c]).trim(); });
        if (mode === 'summary' && nameD) o.pimpinan = o[nameD.name];
        KPIS.forEach(function (k) {
          var cc = cols[k.id];
          o[k.id] = { t: cc.t != null ? num(row[cc.t]) : null, a: cc.a != null ? num(row[cc.a]) : null, ach: cc.ach != null ? num(row[cc.ach]) : null };
        });
        var sf = cols.final != null ? num(row[cols.final]) : null;
        o.score = sf != null ? sf : cols.score != null ? num(row[cols.score]) : null;
        list.push(o);
      }
      blocks.push({ level: level, rows: list });
      i = r - 1;
    }
    return blocks;
  }

  // Rumus sama dengan file Performance Report: Ach RGUGA Trad = actual/target,
  // Ach DSE = #skor/#DSE, Ach FWA = actual/target maksimal 130%,
  // Score = 50% Trad + 35% DSE + 15% FWA.
  var SCORE_W = { trad: 0.5, dse: 0.35, fwa: 0.15 }, FWA_CAP = 1.3;
  function aggregateBy(rows, key, keepDims) {
    var map = new Map();
    rows.forEach(function (r) {
      var k = String(r[key] || '').trim();
      if (!k) return;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(r);
    });
    return Array.from(map.entries()).map(function (e) {
      var list = e[1], o = { nama: e[0], level: key, jumlah: list.length };
      keepDims.forEach(function (dk) { o[dk] = list[0][dk] || ''; });
      KPIS.forEach(function (k) {
        var t = 0, a = 0, ada = false;
        list.forEach(function (r) { if (r[k.id].t != null) { t += r[k.id].t; ada = true; } if (r[k.id].a != null) a += r[k.id].a; });
        var ach = null;
        if (ada) {
          if (k.id === 'dse') ach = a ? t / a : null;
          else ach = t ? a / t : null;
          if (k.id === 'fwa' && ach != null) ach = Math.min(ach, FWA_CAP);
        }
        o[k.id] = { t: ada ? t : null, a: ada ? a : null, ach: ach };
      });
      o.score = (o.trad.ach != null && o.dse.ach != null && o.fwa.ach != null)
        ? SCORE_W.trad * o.trad.ach + SCORE_W.dse * o.dse.ach + SCORE_W.fwa * o.fwa.ach
        : avg(list.map(function (r) { return r.score; }));
      return o;
    });
  }

  function headerIdx(rows, re) { for (var i = 0; i < Math.min(rows.length, 15); i++) if (rows[i].some(function (c) { return re.test(norm(c)); })) return i; return -1; }
  function colIdx(h, re) { for (var c = 0; c < h.length; c++) if (re.test(norm(h[c]))) return c; return -1; }

  // Sheet datar (MDI / SDP): 1 baris header, opsional baris sub-header. Kalau KPI punya sub-kolom
  // (TARGET / ACTUAL / ACH, mis. sheet MDI SLA), yang dipakai kolom ACH-nya.
  function parseFlat(rows, headerRe, dimDefs) {
    var hi = headerIdx(rows, headerRe);
    if (hi < 0) return null;
    var h = rows[hi], sub = rows[hi + 1] || [];
    var kc = {};
    h.forEach(function (c, i) {
      var k = kpiOf(c);
      if (!k || kc[k] != null) return;
      kc[k] = i;
      if (k === 'score') return;
      for (var j = i; j < h.length && (j === i || !String(h[j]).trim()); j++) if (norm(sub[j]) === 'ACH') { kc[k] = j; break; }
    });
    var dc = {};
    Object.keys(dimDefs).forEach(function (k) { dc[k] = colIdx(h, dimDefs[k]); });
    var out = [];
    for (var r = hi + 1; r < rows.length; r++) {
      var row = rows[r] || [];
      if (kc.score == null || num(row[kc.score]) == null) continue;
      var o = {};
      Object.keys(dc).forEach(function (k) { o[k] = dc[k] >= 0 ? String(row[dc[k]] == null ? '' : row[dc[k]]).trim() : ''; });
      KPIS.forEach(function (k) { o[k.id] = { ach: kc[k.id] != null ? num(row[kc[k.id]]) : null }; });
      o.score = num(row[kc.score]);
      out.push(o);
    }
    return out;
  }

  var MAP_COLS = ['BRAND', 'TYPE', 'ID', 'PARTNER_NAME', 'BRANCH', 'REGION', 'EMAIL_TO', 'EMAIL_CC', 'ROLE', 'STATUS'];
  function parseMasterMapping(rows) {
    var mh = headerIdx(rows, /EMAIL_TO/);
    if (mh < 0) return null;
    var h = rows[mh], mc = {};
    MAP_COLS.forEach(function (k) { mc[k] = colIdx(h, new RegExp('^' + k + '$')); });
    return rows.slice(mh + 1).filter(function (r) { return r.some(function (c) { return String(c).trim(); }); }).map(function (r) {
      var o = {};
      Object.keys(mc).forEach(function (k) { o[k] = mc[k] >= 0 ? String(r[mc[k]] == null ? '' : r[mc[k]]).trim() : ''; });
      return o;
    });
  }
  // Daftar email Internal Sales (mis. sheet PARTICIPANT INTERNAL SALES: NIK, NAME, ROLE, TERRITORY,
  // REGION, CIRCLE, EMAIL) -> baris Master_Mapping TYPE "INTERNAL SALES".
  // TERRITORY dipakai sebagai BRANCH (untuk HOA = nama area).
  function parseIsEmail(rows) {
    var mh = -1;
    for (var i = 0; i < Math.min(rows.length, 15); i++) {
      var t = (rows[i] || []).map(norm);
      if (t.indexOf('EMAIL_TO') >= 0) return null;
      if (t.some(function (c) { return /EMAIL/.test(c); }) && t.some(isNameCol)) { mh = i; break; }
    }
    if (mh < 0) return null;
    var h = rows[mh];
    var ci = function (re) { return colIdx(h, re); };
    var c = { nik: ci(/^NIK$/), nama: ci(/^(NAME|NAMA)$/), role: ci(/^ROLE$/), terr: ci(/^(TERRITORY|BRANCH|AREA)$/), region: ci(/^REGION$/), to: ci(/^(EMAIL|EMAIL_TO)$/), cc: ci(/^(CC|EMAIL_CC)$/), status: ci(/^STATUS$/) };
    if (c.to < 0) c.to = ci(/EMAIL/);
    var val = function (r, k) { return c[k] >= 0 ? String(r[c[k]] == null ? '' : r[c[k]]).trim() : ''; };
    return rows.slice(mh + 1).filter(function (r) { return val(r, 'nama'); }).map(function (r) {
      return { BRAND: '', TYPE: 'INTERNAL SALES', ID: val(r, 'nik'), PARTNER_NAME: val(r, 'nama'), BRANCH: val(r, 'terr'), REGION: val(r, 'region'), EMAIL_TO: val(r, 'to'), EMAIL_CC: val(r, 'cc'), ROLE: val(r, 'role'), STATUS: val(r, 'status') };
    });
  }

  // src = baris (array of array) per bagian yang dipilih di Tahap 1:
  //   { isSum, isPeople: [..], isEmail, mdi, sdp, map }  (semua opsional)
  // Hasil = struktur P.data yang dipakai visualisasi & email (sama dengan versi 1 file).
  function buildData(src) {
    var d = { warn: [], is: {} };
    var all = [src.isSum, src.isEmail, src.mdi, src.sdp, src.map].concat(src.isPeople || []).filter(Boolean);
    d.tanggal = null;
    for (var x = 0; x < all.length && !d.tanggal; x++) d.tanggal = dateOf(all[x]);

    if (src.isSum) {
      var sb = parseBlocks(src.isSum, 'summary');
      if (!sb.length) throw new Error('Sheet Internal Sales — ringkasan tidak punya header KPI (RGUGA TRAD … dengan sub-kolom TARGET / ACTUAL / ACH).');
      sb.forEach(function (b) { if (b.rows.length && !(d.is[b.level] && d.is[b.level].length)) d.is[b.level] = b.rows; });
    }
    if (src.isPeople && src.isPeople.length) {
      var people = [];
      src.isPeople.forEach(function (rows, n) {
        var pb = parseBlocks(rows, 'people');
        if (!pb.length) throw new Error('Sheet Internal Sales — per sales #' + (n + 1) + ' tidak punya header KPI (RGUGA TRAD … dengan sub-kolom TARGET / ACTUAL / ACH).');
        pb.forEach(function (b) { people = people.concat(b.rows); });
      });
      // TERRITORY "MC-..." = cluster; area dicari dari blok Cluster di sheet ringkasan.
      var areaOfCluster = {};
      (d.is.CLUSTER || []).forEach(function (c) { if (c.AREA) areaOfCluster[norm(c.nama)] = c.AREA; });
      var areaNames = new Set((d.is.AREA || []).map(function (a) { return norm(a.nama); }));
      people.forEach(function (p) {
        if (!p.CLUSTER && p.TERRITORY) {
          if (/^MC\b/.test(norm(p.TERRITORY))) p.CLUSTER = p.TERRITORY;
          else if (!p.AREA && areaNames.has(norm(p.TERRITORY))) p.AREA = p.TERRITORY;
        }
        if (!p.AREA && p.CLUSTER && areaOfCluster[norm(p.CLUSTER)]) p.AREA = areaOfCluster[norm(p.CLUSTER)];
      });
      var tanpaArea = people.filter(function (p) { return !p.AREA; }).length;
      if (tanpaArea) d.warn.push(tanpaArea + ' sales tidak punya AREA' + (src.isSum ? ' (cluster-nya tidak ada di blok Cluster sheet ringkasan)' : ' — pilih juga sheet ringkasan supaya cluster bisa dipetakan ke area') + '.');
      d.people = people;
      // Tanpa sheet ringkasan: angka Cluster / Area / Region / Sumatera dihitung dari baris per orang.
      if (!d.is.CLUSTER) d.is.CLUSTER = aggregateBy(people, 'CLUSTER', ['AREA', 'REGION', 'CIRCLE']);
      if (!d.is.AREA) d.is.AREA = aggregateBy(people, 'AREA', ['REGION', 'CIRCLE']);
      if (!d.is.REGION) d.is.REGION = aggregateBy(people, 'REGION', ['CIRCLE']);
      if (!d.is.CIRCLE) d.is.CIRCLE = aggregateBy(people, 'CIRCLE', []);
    }
    d.circle = (d.is.CIRCLE || [])[0] || null;
    d.regions = d.is.REGION || [];
    d.areas = d.is.AREA || [];
    d.clusters = d.is.CLUSTER || [];

    d.mdi = [];
    if (src.mdi) {
      d.mdi = parseFlat(src.mdi, /PARTNER_NAME/, { circle: /^CIRCLE$/, region: /^REGION$/, area: /^AREA$/, partner: /PARTNER_NAME_IM3|^PARTNER_NAME$/, partner3: /PARTNER_NAME_3ID/ });
      if (!d.mdi) throw new Error('Sheet MDI tidak punya kolom PARTNER_NAME di 15 baris pertama.');
      if (!d.mdi.length) throw new Error('Sheet MDI tidak berisi baris dengan SCORE.');
    }
    d.sdpRows = [];
    if (src.sdp) {
      d.sdpRows = parseFlat(src.sdp, /ID_MIM3/, { idMim3: /^ID_MIM3$/, namaMim3: /^NAME_MIM3$/, territory: /TERRITORY/, mc: /MICROCLUSTER/, area: /^AREA$/, region: /^REGION$/, circle: /^CIRCLE$/, id3k: /^ID_3KIOSK$/, nama3k: /^NAME_3KIOSK$/ });
      if (!d.sdpRows) throw new Error('Sheet SDP tidak punya kolom ID_MIM3 di 15 baris pertama.');
      if (!d.sdpRows.length) throw new Error('Sheet SDP tidak berisi baris dengan SCORE.');
    }

    // Penerima: email Internal Sales (bila dipilih) didahulukan, lalu Master_Mapping.
    d.map = [];
    if (src.isEmail) {
      // Bisa sheet peserta (NAME + EMAIL) atau sheet berformat Master_Mapping (EMAIL_TO, TYPE INTERNAL SALES).
      var em = parseIsEmail(src.isEmail);
      if (!em) {
        var mmIs = src.isEmail === src.map ? [] : parseMasterMapping(src.isEmail);
        if (!mmIs) throw new Error('Sheet Email Internal Sales tidak punya kolom NAME + EMAIL atau EMAIL_TO di 15 baris pertama.');
        em = mmIs.map(function (m) { return norm(m.TYPE) ? m : Object.assign({}, m, { TYPE: 'INTERNAL SALES' }); });
      }
      d.map = d.map.concat(em);
    }
    if (src.map) {
      var mm = parseMasterMapping(src.map);
      if (!mm) throw new Error('Sheet Master_Mapping tidak punya kolom EMAIL_TO di 15 baris pertama.');
      d.map = d.map.concat(mm);
    }
    if (!src.map && (d.mdi.length || d.sdpRows.length)) d.warn.push('Master_Mapping tidak dipilih: email MDI & SDP belum punya alamat To/Cc (bisa diisi manual di Tahap 3).');

    d.mapById = {};
    d.mapMdi = {};
    d.map.forEach(function (m) {
      if (m.ID && !/INTERNAL/.test(norm(m.TYPE))) d.mapById[normKey(m.ID)] = m;
      if (norm(m.TYPE) === 'MDI') d.mapMdi[normKey(m.PARTNER_NAME) + '|' + normKey(m.BRANCH)] = m;
    });
    // Pimpinan dari Master_Mapping (TYPE INTERNAL SALES): HOR per region, HOA per area (BRANCH).
    d.hor = {};
    d.hoaMap = {};
    d.map.forEach(function (m) {
      if (!/INTERNAL/.test(norm(m.TYPE))) return;
      if (/VACANT/.test(norm(m.STATUS))) return;
      if (norm(m.ROLE) === 'HOR' && !d.hor[norm(m.REGION)]) d.hor[norm(m.REGION)] = m;
      if (norm(m.ROLE) === 'HOA' && !d.hoaMap[norm(m.BRANCH)]) d.hoaMap[norm(m.BRANCH)] = m;
    });
    // Sales per orang (DSO/DSP) dicocokkan lewat nama (kolom NAME di sheet Internal Sales = PARTNER_NAME di Master_Mapping).
    d.mapIs = {};
    d.map.forEach(function (m) {
      if (!/INTERNAL/.test(norm(m.TYPE)) || /^HO[AR]$/.test(norm(m.ROLE)) || /VACANT/.test(norm(m.STATUS))) return;
      var k = normKey(m.PARTNER_NAME);
      if (k && !d.mapIs[k]) d.mapIs[k] = m;
    });
    (d.people || []).forEach(function (r) { r.map = d.mapIs[normKey(r.nama)] || null; });
    // MDI per partner (semua area dalam 1 email).
    var pm = new Map();
    d.mdi.forEach(function (r) { var k = normKey(r.partner); if (!pm.has(k)) pm.set(k, []); pm.get(k).push(r); });
    d.mdiPartners = Array.from(pm.entries()).map(function (e) { return { key: e[0], partner: e[1][0].partner, rows: e[1].slice().sort(byScoreDesc) }; });

    // Entitas SDP: 1 per ID (MIM3 dan 3KIOSK masing-masing).
    d.sdp = [];
    d.sdpRows.forEach(function (r) {
      [['MIM3', r.idMim3, r.namaMim3], ['3KIOSK', r.id3k, r.nama3k]].forEach(function (x) {
        if (!x[1]) return;
        d.sdp.push({ brand: x[0], id: x[1], nama: x[2] || x[1], row: r, map: d.mapById[normKey(x[1])] || null });
      });
    });
    d.mdi.forEach(function (r) {
      r.map = d.mapMdi[normKey(r.partner) + '|' + normKey(r.area)] || (r.partner3 ? d.mapMdi[normKey(r.partner3) + '|' + normKey(r.area)] : null) || null;
    });
    d.regionNames = d.regions.map(function (r) { return r.nama; });
    if (!d.regionNames.length) d.regionNames = Array.from(new Set(d.mdi.map(function (r) { return r.region; }).concat(d.sdpRows.map(function (r) { return r.region; })).filter(Boolean)));
    return d;
  }

  // Cc HOR = alamat Cc yang muncul di SEMUA baris Master_Mapping region itu.
  function regionCc(region) {
    var rows = P.data.map.filter(function (m) { return norm(m.REGION) === norm(region) && !/INTERNAL/.test(norm(m.TYPE)); });
    if (!rows.length) return [];
    var common = null;
    rows.forEach(function (m) {
      var set = new Set(splitEmails(m.EMAIL_CC).map(function (e) { return e.toLowerCase(); }));
      common = common ? new Set(Array.from(common).filter(function (e) { return set.has(e); })) : set;
    });
    return Array.from(common || []);
  }

  /* ======================= Insight ======================= */
  function weakest(o) {
    var ks = KPIS.filter(function (k) { return o[k.id] && o[k.id].ach != null; });
    if (!ks.length) return null;
    ks.sort(function (a, b) { return o[a.id].ach - o[b.id].ach; });
    return { k: ks[0], v: o[ks[0].id].ach };
  }
  function strongest(o) {
    var ks = KPIS.filter(function (k) { return o[k.id] && o[k.id].ach != null; });
    if (!ks.length) return null;
    ks.sort(function (a, b) { return o[b.id].ach - o[a.id].ach; });
    return { k: ks[0], v: o[ks[0].id].ach };
  }
  function rankIn(list, item) {
    var sorted = list.slice().sort(byScoreDesc);
    return { r: sorted.indexOf(item) + 1, n: sorted.length };
  }

  // Insight memakai penanda: [[0.709]] = angka persen berwarna (pill), **teks** = tebal.
  var Q = function (v) { return '[[' + (v == null ? 'null' : v) + ']]'; };
  var kpiLine = function (o) { return KPIS.map(function (k) { return k.short + ' ' + Q(o[k.id] && o[k.id].ach); }).join(' · '); };
  // Jumlah berstatus Warning/Critical (di bawah batas Push).
  var countRed = function (list) { return list.filter(function (x) { var b = band(x.score); return b === 'o' || b === 'r'; }).length; };
  function sdpPairTxt(row) { return [row.idMim3, row.id3k].filter(Boolean).join(' / '); }

  function insightSdp(e) {
    var r = e.row, d = P.data, out = [];
    out.push('Pencapaian::**Score ' + Q(r.score) + '**.');
    out.push('KPI::' + kpiLine(r) + '.');
    var w = weakest(r);
    if (w && band(w.v) !== 'g') out.push('Prioritas::Perbaikan pada **' + w.k.label + '** ' + Q(w.v) + '.');
    var peers = d.sdpRows.filter(function (x) { return norm(x.area) === norm(r.area); });
    if (peers.length > 1) { var rk = rankIn(peers, r); out.push('Peringkat::**' + rk.r + ' dari ' + rk.n + '** SDP di Area ' + title(r.area) + ' (rata-rata area ' + Q(avg(peers.map(function (x) { return x.score; }))) + ').'); }
    return out;
  }
  function insightMdi(r) {
    var d = P.data, out = [];
    out.push('Pencapaian::**Score ' + Q(r.score) + '**.');
    out.push('KPI::' + kpiLine(r) + '.');
    var w = weakest(r);
    if (w && band(w.v) !== 'g') out.push('Prioritas::Perbaikan pada **' + w.k.label + '** ' + Q(w.v) + '.');
    var peers = d.mdi.filter(function (x) { return norm(x.region) === norm(r.region); });
    if (peers.length > 1) { var rk = rankIn(peers, r); out.push('Peringkat::**' + rk.r + ' dari ' + rk.n + '** MDI di ' + title(r.region) + '.'); }
    var sdps = d.sdpRows.filter(function (x) { return norm(x.area) === norm(r.area); });
    if (sdps.length) out.push('SDP Area::**' + countRed(sdps) + ' dari ' + sdps.length + '** SDP di Area ' + title(r.area) + ' berstatus Warning/Critical.');
    return out;
  }
  function insightMdiPartner(pt, agg) {
    var rows = pt.rows, out = [];
    if (rows.length > 1) {
      out.push('Pencapaian::Rata-rata **Score ' + Q(agg.score) + '** dari **' + rows.length + ' area**.');
      out.push('Area::Tertinggi ' + title(rows[0].area) + ' ' + Q(rows[0].score) + '; terendah **' + title(rows[rows.length - 1].area) + '** ' + Q(rows[rows.length - 1].score) + '.' + (countRed(rows) ? ' **' + countRed(rows) + ' area** berstatus Warning/Critical.' : ''));
    } else {
      out.push('Pencapaian::**Score ' + Q(rows[0].score) + '**.');
    }
    out.push('KPI::' + kpiLine(agg) + '.');
    var w = weakest(agg);
    if (w && band(w.v) !== 'g') out.push('Prioritas::Perbaikan pada **' + w.k.label + '** ' + Q(w.v) + '.');
    return out;
  }
  function insightPerson(r) {
    var d = P.data, out = [];
    out.push('Pencapaian::**Score ' + Q(r.score) + '**.');
    out.push('KPI::' + kpiLine(r) + '.');
    var w = weakest(r);
    if (w && band(w.v) !== 'g') out.push('Prioritas::Perbaikan pada **' + w.k.label + '** ' + Q(w.v) + '.');
    var peers = (d.people || []).filter(function (x) { return norm(x.AREA) === norm(r.AREA); });
    if (peers.length > 1) { var rk = rankIn(peers, r); out.push('Peringkat::**' + rk.r + ' dari ' + rk.n + '** sales di Area ' + title(r.AREA) + '.'); }
    var regPeers = (d.people || []).filter(function (x) { return norm(x.REGION) === norm(r.REGION); });
    if (regPeers.length > 1) { var rr = rankIn(regPeers, r); out.push('Region::Peringkat **' + rr.r + ' dari ' + rr.n + '** sales di ' + title(r.REGION) + '.'); }
    return out;
  }
  function regionPack(region) {
    var d = P.data, R = norm(region);
    var reg = d.regions.filter(function (x) { return norm(x.nama) === R; })[0] || null;
    var areas = d.areas.filter(function (x) { return norm(x.REGION) === R; }).sort(byScoreDesc);
    var clusters = d.clusters.filter(function (x) { return norm(x.REGION) === R; });
    var mdi = d.mdi.filter(function (x) { return norm(x.region) === R; }).sort(byScoreDesc);
    var sdpRows = d.sdpRows.filter(function (x) { return norm(x.region) === R; });
    var sdpEnt = d.sdp.filter(function (x) { return norm(x.row.region) === R; });
    var areaNames = Array.from(new Set(areas.map(function (a) { return a.nama; }).concat(sdpRows.map(function (x) { return x.area; }))));
    var sdpByArea = areaNames.map(function (a) {
      var list = sdpRows.filter(function (x) { return norm(x.area) === norm(a); });
      return {
        area: a, n: list.length, avg: avg(list.map(function (x) { return x.score; })),
      };
    }).filter(function (x) { return x.n; }).map(function (x) {
      return Object.assign(x, countBands(sdpRows.filter(function (r) { return norm(r.area) === norm(x.area); })));
    }).sort(function (a, b) { return ((b.o + b.r) / b.n) - ((a.o + a.r) / a.n); });
    return { region: region, reg: reg, areas: areas, clusters: clusters, mdi: mdi, sdpRows: sdpRows, sdpEnt: sdpEnt, sdpByArea: sdpByArea };
  }
  function insightRegion(p) {
    var d = P.data, out = [], reg = p.reg;
    if (reg) {
      out.push('Pencapaian::**Score ' + title(p.region) + ' ' + Q(reg.score) + '**' + (d.circle && d.circle.score != null ? ' dibanding Sumatera ' + Q(d.circle.score) : '') + '.');
      var w = weakest(reg);
      out.push('KPI::' + kpiLine(reg) + (w ? '. KPI terendah: **' + w.k.label + '**.' : '.'));
    }
    if (p.areas.length) {
      var top = p.areas.slice(0, 2).map(function (a) { return title(a.nama) + ' ' + Q(a.score); });
      var bot = p.areas.slice(-3).reverse().map(function (a) { return title(a.nama) + ' ' + Q(a.score); });
      out.push('Area::**' + countRed(p.areas) + ' dari ' + p.areas.length + '** area berstatus Warning/Critical. Capaian tertinggi: ' + top.join(', ') + '. Memerlukan perhatian: **' + bot.join(', ') + '**.');
    }
    if (p.mdi.length) {
      var lo = p.mdi[p.mdi.length - 1];
      out.push('MDI::**' + countRed(p.mdi) + ' dari ' + p.mdi.length + '** partner berstatus Warning/Critical. Capaian terendah: ' + title(lo.partner) + ' (' + title(lo.area) + ') ' + Q(lo.score) + '.');
    }
    if (p.sdpRows.length) out.push('SDP::**' + countRed(p.sdpRows) + ' dari ' + p.sdpRows.length + '** SDP berstatus Warning/Critical, rata-rata ' + Q(avg(p.sdpRows.map(function (x) { return x.score; }))) + '.');
    var unmapped = p.sdpRows.filter(function (r) { return !P.data.mapById[normKey(r.idMim3)] && !P.data.mapById[normKey(r.id3k)]; });
    if (unmapped.length) out.push('Data::**' + unmapped.length + ' SDP** belum terdaftar di Master_Mapping: ' + unmapped.slice(0, 4).map(sdpPairTxt).join(', ') + (unmapped.length > 4 ? ', dan lainnya' : '') + '.');
    return out;
  }
  /* ======================= HTML email (tema SandraHub) ======================= */
  // Semua gaya inline + tabel (klien email seperti Outlook membuang <style>, flex, dan gradient).
  // Font SandraHub = DM Sans. Klien email yang tidak punya DM Sans memakai Segoe UI (Windows) / San Francisco (Mac).
  var FS = "'DM Sans','Segoe UI',-apple-system,BlinkMacSystemFont,Helvetica,Arial,sans-serif";
  var F = 'font-family:' + FS + ';';
  // Warna mengikuti token tk() dashboard SandraHub (mode terang) + aksen merah-magenta brand.
  var C = { ink: '#1A1A1D', body: '#3A3A42', muted: '#5A5A68', lo: '#8A8A96', line: '#E2E2E6', bg: '#F5F5F6', card: '#FFFFFF', dark: '#0D0D0E', teal: '#C6168D', tealDk: '#A3126F', magenta: '#C6168D', red: '#ED1C24', yellow: '#FFCB05', soft: '#FBF2F8', softLine: '#F2DCEB' };
  // Warna status standar laporan performa (RAG): isi solid hijau / kuning-amber / merah.
  var BAR = { g: '#12A150', y: '#E0A100', o: '#EE6A1F', r: '#E03A2F', na: '#D5D5DD' };
  // Gaya status mengikuti contoh Saila: latar lembut + teks/titik berwarna tegas.
  var PILL = { g: ['#E2F3E8', '#0E7A3E'], y: ['#FBF0CC', '#A67600'], o: ['#FCE3D3', '#C2560F'], r: ['#F9DEDA', '#C42318'], na: ['#EEEEF2', '#6B6B78'] };
  var INK = { g: '#0E7A3E', y: '#A67600', o: '#C2560F', r: '#C42318', na: '#6B6B78' };
  var DOT = { g: '#12A150', y: '#E0A100', o: '#EE6A1F', r: '#E03A2F', na: '#B5B5C0' };
  var STATUS = {
    g: { label: 'ON TRACK', aksi: 'Jaga momentum, dorong capaian hingga 100%.' },
    y: { label: 'PUSH', aksi: 'Dorong KPI yang tertinggal agar naik ke On Track.' },
    o: { label: 'WARNING', aksi: 'Fokus mengejar KPI terendah untuk keluar dari zona Warning.' },
    r: { label: 'CRITICAL', aksi: 'Perlu intervensi dan review harian.' },
  };
  // Kartu ringkasan status: jumlah item per status (mis. area, sales, SDP).
  function mStatus(list, unit) {
    var n = countBands(list);
    var cell = function (k) {
      return '<td width="' + TILE_W + '" valign="top" bgcolor="' + PILL[k][0] + '" style="' + F + 'width:' + TILE_W + 'px;background:' + PILL[k][0] + ';border-radius:14px;padding:12px 14px;">'
        + '<table role="presentation" width="' + (TILE_W - 28) + '" cellpadding="0" cellspacing="0" style="width:' + (TILE_W - 28) + 'px;border-collapse:collapse;table-layout:fixed;"><tr>'
        + '<td width="' + (TILE_W - 28 - 62) + '" valign="top" style="' + F + 'font-size:12px;line-height:1.35;"><span style="color:' + DOT[k] + ';font-size:14px;">&#9679;</span>&nbsp;<b style="color:' + INK[k] + ';letter-spacing:.3px;">' + STATUS[k].label + '</b><br><span style="color:' + C.muted + ';">' + esc(LBL[k]) + '</span></td>'
        + '<td width="62" align="right" valign="top" style="' + F + 'width:62px;white-space:nowrap;"><b style="font-size:26px;line-height:28px;color:' + INK[k] + ';">' + n[k] + '</b><br><span style="font-size:11px;color:' + C.muted + ';">' + esc(unit) + '</span></td>'
        + '</tr></table>'
        + '<div style="' + F + 'font-size:12px;color:' + C.body + ';margin-top:6px;line-height:1.45;">' + STATUS[k].aksi + '</div></td>';
    };
    return '<table role="presentation" width="' + EW + '" cellpadding="0" cellspacing="0" style="width:' + EW + 'px;border-collapse:collapse;table-layout:fixed;margin:4px 0 8px 0;"><tr>'
      + BKEYS.map(cell).join(gapTd()) + '</tr></table>';
  }
  function mP(txt) { return '<p style="' + F + 'font-size:14px;color:' + C.body + ';line-height:1.65;margin:0 0 14px 0;">' + txt + '</p>'; }
  function mText(raw) { return String(raw || '').split(/\n\s*\n/).filter(function (b) { return b.trim(); }).map(function (b) { return mP(esc(b).replace(/\n/g, '<br>')); }).join(''); }
  function mH(txt) { return '<p style="' + F + 'font-size:13px;font-weight:bold;color:' + C.ink + ';text-transform:uppercase;letter-spacing:.6px;margin:22px 0 10px 0;">' + txt + '</p>'; }
  // Lebar konten email tetap (px) supaya tidak bergeser di Outlook Windows: 820 - 2x28 padding.
  var EW = 764;
  var TD0 = 'font-size:1px;line-height:1px;';
  function mSec(no, txt, sub) {
    return '<table role="presentation" width="' + EW + '" cellpadding="0" cellspacing="0" style="width:' + EW + 'px;border-collapse:collapse;margin:30px 0 6px 0;"><tr>'
      + '<td width="34" height="34" align="center" valign="middle" style="' + F + 'width:34px;height:34px;background:' + C.magenta + ';color:#fff;font-size:15px;font-weight:bold;text-align:center;border-radius:9px;">' + esc(no) + '</td>'
      + '<td width="' + (EW - 34) + '" valign="middle" style="' + F + 'padding-left:12px;"><div style="font-size:18px;font-weight:bold;color:' + C.ink + ';">' + esc(txt) + '</div>'
      + (sub ? '<div style="font-size:12.5px;color:' + C.muted + ';margin-top:2px;">' + esc(sub) + '</div>' : '') + '</td></tr></table>'
      + '<table role="presentation" width="' + EW + '" cellpadding="0" cellspacing="0" style="width:' + EW + 'px;border-collapse:collapse;margin:10px 0 4px 0;"><tr><td height="2" bgcolor="' + C.line + '" style="height:2px;' + TD0 + 'background:' + C.line + ';">&nbsp;</td></tr></table>';
  }
  // Pill di dalam kalimat (span). Outlook Windows mengabaikan padding pada span, jadi diberi border warna sama sebagai "padding".
  function pill(v) { var b = band(v), p = PILL[b]; return '<span style="' + F + 'display:inline-block;background-color:' + p[0] + ';border:2px solid ' + p[0] + ';color:' + p[1] + ';font-weight:bold;font-size:12px;padding:1px 7px;border-radius:999px;white-space:nowrap;"><span style="color:' + DOT[b] + ';">&#9679;</span>&nbsp;' + pct(v) + '</span>'; }
  // Pill ringkas untuk sel tabel & grafik (markup kecil supaya email tidak terpotong Gmail >102 KB).
  function pillS(v) { var b = band(v), p = PILL[b]; return '<span style="background-color:' + p[0] + ';border:2px solid ' + p[0] + ';color:' + p[1] + ';font-weight:bold;font-size:11px;' + F + 'border-radius:9px;white-space:nowrap;"><span style="color:' + DOT[b] + ';">&#9679;</span>&nbsp;' + pct(v) + '</span>'; }
  // Pill sebagai tabel kecil: tampil rapi juga di Outlook Windows (mesin Word).
  function pillBox(v, size, align) {
    var p = PILL[band(v)], big = size > 14;
    return '<table role="presentation" cellpadding="0" cellspacing="0" border="0"' + (align ? ' align="' + align + '"' : '') + ' style="border-collapse:separate;"><tr><td bgcolor="' + p[0] + '" style="' + F + 'background:' + p[0] + ';color:' + p[1] + ';font-weight:bold;font-size:' + (size || 12) + 'px;line-height:1.2;padding:' + (big ? '5px 12px' : '2px 7px') + ';border-radius:999px;white-space:nowrap;mso-line-height-rule:exactly;"><span style="color:' + DOT[band(v)] + ';">&#9679;</span>&nbsp;' + pct(v) + '</td></tr></table>';
  }
  // Bar progres berukuran tetap (px). Lebar penuh = 130%.
  function mBar(v, h, width) {
    h = h || 8; width = width || 150;
    var w = v == null ? 0 : Math.max(1, Math.round(Math.min(v, 1.3) / 1.3 * width));
    return '<table role="presentation" width="' + width + '" cellpadding="0" cellspacing="0" style="width:' + width + 'px;border-collapse:collapse;table-layout:fixed;"><tr>'
      + (w ? '<td width="' + w + '" height="' + h + '" style="width:' + w + 'px;height:' + h + 'px;' + TD0 + 'background:' + C.teal + ';border-radius:' + h + 'px 0 0 ' + h + 'px;">&nbsp;</td>' : '')
      + (w < width ? '<td width="' + (width - w) + '" height="' + h + '" style="width:' + (width - w) + 'px;height:' + h + 'px;' + TD0 + 'background:#EDEDF2;border-radius:0 ' + h + 'px ' + h + 'px 0;">&nbsp;</td>' : '')
      + '</tr></table>';
  }
  // 4 kolom kartu: 4 x 185 + 3 x 8 = 764.
  var TILE_W = 185, GAP = 8;
  function gapTd() { return '<td width="' + GAP + '" style="width:' + GAP + 'px;' + TD0 + '">&nbsp;</td>'; }
  function mTiles(o, compare, cmpLbl) {
    var cells = [{ lbl: 'Score', v: o.score, cmp: compare && compare.score, big: true }].concat(KPIS.map(function (k) { return { lbl: k.label, v: o[k.id] && o[k.id].ach, cmp: compare && compare[k.id] && compare[k.id].ach }; }));
    return '<table role="presentation" width="' + EW + '" cellpadding="0" cellspacing="0" style="width:' + EW + 'px;border-collapse:collapse;table-layout:fixed;margin:0 0 6px 0;"><tr>' + cells.map(function (c, ci) {
      return (ci ? gapTd() : '') + '<td width="' + TILE_W + '" bgcolor="#FFFFFF" valign="top" style="' + F + 'width:' + TILE_W + 'px;background:#fff;border:1px solid ' + C.line + ';border-top:3px solid ' + C.teal + ';border-radius:12px;padding:12px 14px;vertical-align:top;">'
        + '<div style="font-size:10.5px;color:' + C.muted + ';text-transform:uppercase;letter-spacing:.5px;font-weight:bold;height:28px;line-height:14px;overflow:hidden;">' + esc(c.lbl) + '</div>'
        + '<div style="margin:6px 0 8px 0;">' + pillBox(c.v, c.big ? 20 : 18) + '</div>'
        + mBar(c.v, 6, TILE_W - 30)
        + (c.cmp != null ? '<div style="font-size:11px;color:' + C.muted + ';margin-top:7px;white-space:nowrap;">' + esc(cmpLbl || 'Sumatera') + ' <b style="color:' + C.body + ';">' + pct(c.cmp) + '</b></div>' : '')
        + '</td>';
    }).join('') + '</tr></table>';
  }
  function insHtml(t) {
    return esc(String(t).replace(/^[^:]{1,24}::/, '')).replace(/\[\[(null|-?[\d.e-]+)\]\]/g, function (_, v) { return pill(v === 'null' ? null : Number(v)); }).replace(/\*\*(.+?)\*\*/g, '<b style="color:' + C.ink + ';">$1</b>');
  }
  function insPlain(list) { return list.map(function (t) { return t.replace(/^([^:]{1,24})::/, '$1: ').replace(/\[\[(null|-?[\d.e-]+)\]\]/g, function (_, v) { return pct(v === 'null' ? null : Number(v)); }).replace(/\*\*/g, ''); }).join('\n'); }
  function mInsight(list, judul) {
    var inner = EW - 4 - 36;
    return '<table role="presentation" width="' + EW + '" cellpadding="0" cellspacing="0" style="width:' + EW + 'px;border-collapse:collapse;table-layout:fixed;margin:14px 0 6px 0;"><tr>'
      + '<td width="4" style="width:4px;' + TD0 + 'background:' + C.teal + ';">&nbsp;</td>'
      + '<td width="' + (EW - 4) + '" style="' + F + 'background:' + C.soft + ';padding:14px 18px;border-radius:0 12px 12px 0;">'
      + '<div style="font-size:12px;font-weight:bold;color:' + C.tealDk + ';text-transform:uppercase;letter-spacing:.6px;margin-bottom:8px;">' + esc(judul || 'Insight') + '</div>'
      + '<table role="presentation" width="' + inner + '" cellpadding="0" cellspacing="0" style="width:' + inner + 'px;border-collapse:collapse;table-layout:fixed;">'
      + list.map(function (t, i) {
        var m = String(t).match(/^([^:]{1,24})::/);
        var bt = i ? 'border-top:1px solid ' + C.softLine + ';' : '';
        return '<tr><td width="100" valign="top" style="' + F + 'width:100px;font-size:11px;font-weight:bold;color:' + C.tealDk + ';text-transform:uppercase;letter-spacing:.5px;padding:7px 10px 7px 0;' + bt + '">' + esc(m ? m[1] : '') + '</td>'
          + '<td width="' + (inner - 100) + '" valign="top" style="' + F + 'font-size:13.5px;color:' + C.body + ';line-height:1.8;padding:4px 0;word-wrap:break-word;' + bt + '">' + insHtml(t) + '</td></tr>';
      }).join('') + '</table>'
      + '</td></tr></table>';
  }
  // Grafik batang horizontal (lebar tetap): nama 170 | batang 504 | nilai 90.
  function mBars(items) {
    var NW = 170, VW = 90, BW = EW - NW - VW;
    return '<table role="presentation" width="' + EW + '" cellpadding="0" cellspacing="0" style="width:' + EW + 'px;border-collapse:collapse;table-layout:fixed;">' + items.map(function (it) {
      return '<tr><td width="' + NW + '" style="font-size:12.5px;' + F + 'color:' + C.ink + ';padding:5px 10px 5px 0;">' + esc(it.nama) + (it.sub ? '<div style="font-size:10.5px;color:' + C.muted + ';">' + esc(it.sub) + '</div>' : '') + '</td>'
        + '<td width="' + BW + '" style="padding:5px 0;">' + mBar(it.v, 10, BW) + '</td>'
        + '<td width="' + VW + '" align="right" style="padding:5px 0;white-space:nowrap;">' + pillS(it.v) + '</td></tr>';
    }).join('') + '</table>';
  }
  // Batang bertumpuk sebaran status (lebar tetap): nama 170 | batang 464 | jumlah 130.
  function mStack(items) {
    var NW = 170, CW = 130, BW = EW - NW - CW;
    return '<table role="presentation" width="' + EW + '" cellpadding="0" cellspacing="0" style="width:' + EW + 'px;border-collapse:collapse;table-layout:fixed;">' + items.map(function (it) {
      var sisa = BW, segs = BKEYS.filter(function (k) { return it[k]; });
      var html = segs.map(function (k, idx) {
        var w = idx === segs.length - 1 ? sisa : Math.max(1, Math.round(it[k] / it.n * BW));
        sisa -= w;
        return '<td width="' + w + '" height="12" style="width:' + w + 'px;height:12px;' + TD0 + 'background:' + BAR[k] + ';">&nbsp;</td>';
      }).join('');
      return '<tr><td width="' + NW + '" style="' + F + 'width:' + NW + 'px;font-size:12.5px;color:' + C.ink + ';padding:5px 10px 5px 0;">' + esc(it.nama) + '</td>'
        + '<td width="' + BW + '" style="width:' + BW + 'px;padding:5px 0;"><table role="presentation" width="' + BW + '" cellpadding="0" cellspacing="0" style="width:' + BW + 'px;border-collapse:collapse;table-layout:fixed;"><tr>' + html + '</tr></table></td>'
        + '<td width="' + CW + '" align="right" style="' + F + 'width:' + CW + 'px;font-size:11.5px;color:' + C.muted + ';text-align:right;padding:5px 0 5px 10px;white-space:nowrap;">' + BKEYS.map(function (k) { return '<b style="color:' + INK[k] + ';">' + (it[k] || 0) + '</b>'; }).join(' · ') + '</td></tr>';
    }).join('') + '</table>'
      + '<p style="' + F + 'font-size:11px;color:' + C.muted + ';margin:6px 0 0 0;">Urutan angka: ' + BKEYS.map(function (k) { return STATUS[k].label; }).join(' · ') + '</p>';
  }
  // Tabel lebar tetap (764px, table-layout fixed): kolom persen 88px, angka 76px, sisa dibagi rata ke kolom teks.
  var COLW = { pct: 88, num: 76 };
  function mTable(cols, rows) {
    var fixed = 0, nText = 0;
    cols.forEach(function (c) { if (c.kind === 'pct' || c.kind === 'num') fixed += COLW[c.kind]; else nText++; });
    var tw = nText ? Math.floor((EW - 2 - fixed) / nText) : 0;
    var widths = cols.map(function (c) { return c.kind === 'pct' || c.kind === 'num' ? COLW[c.kind] : tw; });
    var th = F + 'background:' + C.bg + ';color:' + C.muted + ';font-size:10px;font-weight:bold;text-transform:uppercase;letter-spacing:.3px;padding:9px 6px;border-bottom:1px solid ' + C.line + ';word-wrap:break-word;';
    var html = '<table role="presentation" width="' + EW + '" cellpadding="0" cellspacing="0" style="width:' + EW + 'px;border-collapse:separate;border-spacing:0;table-layout:fixed;border:1px solid ' + C.line + ';border-radius:12px;margin:0 0 6px 0;"><tr>'
      + cols.map(function (c, ci) { var right = c.kind === 'pct' || c.kind === 'num'; return '<th width="' + widths[ci] + '" align="' + (right ? 'right' : 'left') + '" style="' + th + 'width:' + widths[ci] + 'px;text-align:' + (right ? 'right' : 'left') + ';' + (ci === 0 ? 'padding-left:12px;' : '') + '">' + esc(c.label) + '</th>'; }).join('') + '</tr>';
    // Baris data: lebar kolom cukup di baris header (table-layout fixed), warna baris di <tr bgcolor>.
    rows.forEach(function (r, i) {
      var last = i === rows.length - 1, bg = i % 2 ? '#FAFAFC' : '#FFFFFF';
      html += '<tr bgcolor="' + bg + '">' + cols.map(function (c, ci) {
        var v = c.get(r), st = 'font-size:12.5px;' + F + 'color:' + C.body + ';padding:7px 6px' + (ci === 0 ? ' 7px 12px' : '') + ';' + (last ? '' : 'border-bottom:1px solid #F0F0F4;');
        if (c.kind === 'pct') return '<td align="right" style="' + st + 'white-space:nowrap;">' + pillS(v) + '</td>';
        if (c.kind === 'num') return '<td align="right" style="' + st + 'white-space:nowrap;">' + fmt(v) + '</td>';
        return '<td style="' + st + 'word-wrap:break-word;' + (c.bold ? 'font-weight:bold;color:' + C.ink + ';' : '') + '">' + esc(v) + '</td>';
      }).join('') + '</tr>';
    });
    return html + '</table>';
  }
  var achCols = function () { return KPIS.map(function (k) { return { label: k.short, kind: 'pct', get: function (r) { return r[k.id] && r[k.id].ach; } }; }).concat([{ label: 'Score', kind: 'pct', get: function (r) { return r.score; } }]); };
  function mLegend() {
    var chip = function (k, t) { return '<span style="display:inline-block;background-color:' + PILL[k][0] + ';border:2px solid ' + PILL[k][0] + ';color:' + PILL[k][1] + ';font-weight:bold;font-size:11px;padding:1px 8px;border-radius:999px;margin-left:6px;"><span style="color:' + DOT[k] + ';">&#9679;</span>&nbsp;' + esc(t) + '</span>'; };
    return '<p style="' + F + 'font-size:11.5px;color:' + C.muted + ';margin:10px 0 0 0;">Status:' + BKEYS.map(function (k) { return chip(k, STATUS[k].label + ' ' + LBL[k]); }).join('') + '</p>';
  }
  // Kerangka email: header gelap ala SandraHub + kartu putih + footer.
  function wrap(inner, head) { return outlookify(wrapRaw(inner, head)); }
  function wrapRaw(inner, head) {
    head = head || {};
    // Garis merah→magenta (gradien brand SandraHub, dibuat bertahap karena gradien CSS tidak didukung Outlook).
    var GRAD = ['#ED1C24', '#E51B3F', '#DD1A57', '#D5186E', '#CD1780', '#C6168D'];
    var stripe = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;"><tr>'
      + GRAD.map(function (c) { return '<td width="' + (100 / GRAD.length).toFixed(2) + '%" height="4" style="height:4px;font-size:1px;line-height:4px;background:' + c + ';">&nbsp;</td>'; }).join('') + '</tr></table>';
    // Outlook Windows: kalau font pertama (DM Sans) tidak ada, Outlook bisa jatuh ke Times New Roman. Paksa Segoe UI di Outlook.
    return '<!--[if mso]><style type="text/css">body, table, td, th, div, p, span, b, a { font-family: "Segoe UI", Arial, sans-serif !important; }</style><![endif]-->'
      + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:' + C.bg + ';"><tr><td align="center" style="padding:24px 12px;">'
      + '<!--[if mso]><table role="presentation" width="820" align="center" cellpadding="0" cellspacing="0"><tr><td><![endif]-->'
      + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;max-width:820px;background:#FFFFFF;border:1px solid ' + C.line + ';border-radius:16px;">'
      + '<tr><td style="padding:0;">' + stripe + '</td></tr>'
      + '<tr><td style="' + F + 'background:' + C.dark + ';padding:22px 28px;">'
      + '<div style="font-size:13px;font-weight:bold;letter-spacing:-0.2px;color:#F2F2F3;">Sandra<span style="color:#EC3D9C;">Hub</span> <span style="font-weight:normal;color:#8A8A96;">· Smart Mail Sumatera</span></div>'
      + '<div style="font-size:24px;font-weight:bold;letter-spacing:-0.3px;color:#F2F2F3;margin-top:8px;">' + esc(head.title || 'Performance Report') + '</div>'
      + (head.sub ? '<div style="font-size:13px;color:#8A8A96;margin-top:4px;">' + esc(head.sub) + '</div>' : '')
      + '</td></tr>'
      + '<tr><td width="820" style="' + F + 'padding:26px 28px 10px 28px;">' + inner + '</td></tr>'
      + '<tr><td style="' + F + 'padding:16px 28px 22px 28px;border-top:1px solid ' + C.line + ';font-size:11.5px;color:' + C.muted + ';line-height:1.6;">'
      + 'Email ini dikirim otomatis dari SandraHub (Smart Mail Sumatera) — Sales &amp; Distribution, Indosat Circle Sumatera.</td></tr>'
      + '</table>'
      + '<!--[if mso]></td></tr></table><![endif]-->'
      + '</td></tr></table>';
  }
  // Outlook Windows memakai mesin Word: warna latar CSS sering diabaikan. Tambahkan atribut bgcolor
  // ke setiap td/th/table yang punya background warna hex.
  function outlookify(html) {
    return html.replace(/<(td|th|table)\b((?:(?!bgcolor)[^>])*?)style="([^"]*?)background:(#[0-9A-Fa-f]{6})/g, function (m, tag, pre, st, col) {
      return '<' + tag + pre + 'bgcolor="' + col + '" style="' + st + 'background:' + col;
    });
  }

  /* ======================= Bentuk penerima ======================= */
  var tanggalTxt = function () { return P.data.tanggal ? P.data.tanggal.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) : '-'; };
  function introFor(group, defaultTxt) {
    var ta = document.getElementById('perfIntro');
    var txt = ta && ta.value.trim() ? ta.value : defaultTxt;
    if (!P.data.tanggal) txt = txt.replace(/\s*\(data per \{tanggal\}\)/g, '');
    return txt.replace(/\{nama\}/g, group.name).replace(/\{periode\}/g, P.periode).replace(/\{tanggal\}/g, tanggalTxt());
  }
  function closingTxt() { var ta = document.getElementById('perfClosing'); return ta ? ta.value : ''; }
  var INTRO_DEF = 'Yth. Bapak/Ibu {nama},\n\nBerikut kami sampaikan Performance Report periode {periode} (data per {tanggal}).';

  function buildGroups() {
    var d = P.data, groups = [];
    P.periode = (document.getElementById('perfPeriode').value || '').trim() || tanggalTxt();
    var subHead = function (x) { return x + ' · Periode ' + P.periode + (d.tanggal ? ' · Data per ' + tanggalTxt() : ''); };
    if (P.jenis === 'hoa') {
      buildAreaGroups(groups, subHead);
    } else if (P.jenis === 'hor') {
      d.regionNames.forEach(function (region) {
        var p = regionPack(region);
        var L = leaderRow('hor', region);
        var h = L.nama ? { nama: L.nama } : null;
        var to = splitEmails(L.to);
        var ccSet = new Set(splitEmails(L.cc).map(function (e) { return e.toLowerCase(); }));
        to.forEach(function (e) { ccSet.delete(e.toLowerCase()); });
        var name = (h && h.nama ? h.nama + ' — ' : '') + title(region);
        var ins = insightRegion(p);
        var people = (d.people || []).filter(function (x) { return norm(x.REGION) === norm(region); });
        var html = wrap(
          mText(introFor({ name: h && h.nama ? h.nama : 'Head of Region' }, 'Yth. Bapak/Ibu {nama},\n\nBerikut kami sampaikan Performance Report ' + title(region) + ' periode {periode} (data per {tanggal}).'))
          + mH('Ringkasan Kinerja ' + esc(title(region))) + (p.reg ? mTiles(p.reg, d.circle) : '')
          + (p.areas.length ? mH('Status Area (' + p.areas.length + ' area)') + mStatus(p.areas, 'area') : '')
          + mInsight(ins, 'Insight Utama')
          + mSec('1', 'Internal Sales', p.areas.length + ' area' + (people.length ? ' · ' + people.length + ' sales' : ''))
          + (p.areas.length ? mH('Score per Area') + mBars(p.areas.map(function (a) { return { nama: title(a.nama), v: a.score }; })) : '')
          + (p.areas.length ? mH('Detail per Area') + mTable([
            { label: 'Area', bold: true, get: function (r) { return title(r.nama); } },
            { label: 'Trad Target', kind: 'num', get: function (r) { return r.trad.t; } },
            { label: 'Trad Actual', kind: 'num', get: function (r) { return r.trad.a; } },
          ].concat(achCols()), p.areas) : '')
          + (people.length ? mH('10 Sales dengan Score Terendah') + mTable([
            { label: 'Nama', bold: true, get: function (r) { return title(r.nama); } },
            { label: 'Cluster', get: function (r) { return r.CLUSTER; } },
            { label: 'Area', get: function (r) { return title(r.AREA); } },
          ].concat(achCols()), people.slice().sort(byScoreDesc).reverse().slice(0, 10)) : '')
          + mSec('2', 'MDI', p.mdi.length + ' partner-area')
          + (p.mdi.length ? mH('Score per Partner') + mBars(p.mdi.map(function (r) { return { nama: title(r.area), sub: title(r.partner), v: r.score }; }))
            + mH('Detail Partner') + mTable([
              { label: 'Area', bold: true, get: function (r) { return title(r.area); } },
              { label: 'Partner', get: function (r) { return r.partner; } },
            ].concat(achCols()), p.mdi) : '')
          + mSec('3', 'SDP', p.sdpRows.length + ' SDP · rata-rata score ' + pct(avg(p.sdpRows.map(function (x) { return x.score; }))))
          + (p.sdpByArea.length ? mH('Sebaran Status SDP per Area (On Track · Push · Warning · Critical)') + mStack(p.sdpByArea.map(function (x) { return { nama: title(x.area), n: x.n, g: x.g, y: x.y, o: x.o, r: x.r }; }))
            + mH('Rekap per Area') + mTable([
              { label: 'Area', bold: true, get: function (r) { return title(r.area); } },
              { label: 'SDP', kind: 'num', get: function (r) { return r.n; } },
              { label: 'Rata-rata', kind: 'pct', get: function (r) { return r.avg; } },
              { label: 'On Track', kind: 'num', get: function (r) { return r.g; } },
              { label: 'Push', kind: 'num', get: function (r) { return r.y; } },
              { label: 'Warning', kind: 'num', get: function (r) { return r.o; } },
              { label: 'Critical', kind: 'num', get: function (r) { return r.r; } },
            ], p.sdpByArea) : '')
          + (p.sdpRows.length ? mH('10 SDP dengan Score Terendah') + mTable([
            { label: 'Nama', bold: true, get: function (r) { return r.namaMim3; } },
            { label: 'Area', get: function (r) { return title(r.area); } },
          ].concat(achCols()), p.sdpRows.slice().sort(byScoreDesc).reverse().slice(0, 10)) : '')
          + '<div style="height:18px;"></div>' + mP('Rincian lengkap Internal Sales (area, cluster' + (people.length ? ', per sales' : '') + '), MDI, dan seluruh SDP ' + esc(title(region)) + ' ada di lampiran Excel (3 sheet).')
          + mText(closingTxt()),
          { title: 'Performance Report ' + title(region), sub: subHead('Head of Region') }
        );
        var isRows = p.areas.map(function (r) { return Object.assign({ Level: 'Area' }, flatIsRow(r)); })
          .concat(p.clusters.map(function (r) { return Object.assign({ Level: 'Cluster' }, flatIsRow(r)); }))
          .concat(people.map(function (r) { return Object.assign({ Level: 'Sales', Cluster: r.CLUSTER || '' }, flatIsRow(r)); }));
        groups.push({
          key: 'hor|' + norm(region), name: name, emails: to, ccs: Array.from(ccSet),
          rows: p.areas.map(flatRow), unmatched: !to.length,
          unmatchedWhy: 'Alamat To HOR untuk ' + title(region) + ' kosong. Isi di Tahap 2 (daftar Head of Region) atau di kolom To di atas.',
          perf: {
            subject: 'Performance Report ' + title(region) + ' — ' + P.periode,
            html: html, insight: insPlain(ins),
            attName: 'Performance Report ' + title(region) + ' ' + P.periode,
            sheets: [['Internal Sales', isRows], ['MDI', p.mdi.map(flatRow)], ['SDP', p.sdpRows.map(flatSdpRow)]],
          },
        });
      });
    } else if (P.jenis === 'mdi') {
      d.mdiPartners.forEach(function (pt) {
        var rows = pt.rows, to = [], cc = [], miss = [];
        rows.forEach(function (r) {
          if (!r.map || !splitEmails(r.map.EMAIL_TO).length) { miss.push(title(r.area)); return; }
          to = to.concat(splitEmails(r.map.EMAIL_TO)); cc = cc.concat(splitEmails(r.map.EMAIL_CC));
        });
        var uniq = function (a) { var seen = {}; return a.filter(function (e) { var k = e.toLowerCase(); if (seen[k]) return false; seen[k] = 1; return true; }); };
        to = uniq(to); cc = uniq(cc).filter(function (e) { return to.map(function (x) { return x.toLowerCase(); }).indexOf(e.toLowerCase()) < 0; });
        var agg = { score: avg(rows.map(function (r) { return r.score; })) };
        KPIS.forEach(function (k) { agg[k.id] = { ach: avg(rows.map(function (r) { return r[k.id].ach; })) }; });
        var ins = insightMdiPartner(pt, agg);
        groups.push({
          key: 'mdi|' + pt.key, name: title(pt.partner) + ' (' + rows.length + ' area)',
          emails: to, ccs: cc, rows: rows.map(flatRow),
          unmatched: !to.length,
          unmatchedWhy: 'Partner "' + pt.partner + '" belum ada di Master_Mapping (TYPE MDI).',
          perf: {
            subject: 'Performance Report MDI ' + title(pt.partner) + ' — ' + P.periode,
            html: wrap(mText(introFor({ name: 'Pimpinan ' + title(pt.partner).replace(/^(.*),\s*PT$/, 'PT $1') }, INTRO_DEF))
              + mH(rows.length > 1 ? 'Ringkasan Kinerja (rata-rata ' + rows.length + ' area)' : 'Ringkasan Kinerja ' + esc(title(rows[0].area))) + mTiles(agg, null)
              + (rows.length > 1 ? mH('Status Area (' + rows.length + ' area)') + mStatus(rows, 'area') : '')
              + mInsight(ins, 'Insight Utama')
              + (rows.length > 1 ? mH('Score per Area') + mBars(rows.map(function (r) { return { nama: title(r.area), sub: title(r.region), v: r.score }; })) : '')
              + mH('Detail per Area') + mTable([{ label: 'Area', bold: true, get: function (x) { return title(x.area); } }, { label: 'Region', get: function (x) { return title(x.region); } }].concat(achCols()), rows)
              + (miss.length ? mP('<i>Catatan: area ' + esc(miss.join(', ')) + ' belum terdaftar di Master_Mapping.</i>') : '')
              + '<div style="height:14px;"></div>' + mText(closingTxt()),
              { title: title(pt.partner), sub: subHead('MDI · ' + rows.length + ' area') }),
            insight: insPlain(ins),
            attName: 'Performance Report ' + title(pt.partner),
            sheets: [['MDI', rows.map(flatRow)]],
          },
        });
      });
    } else if (P.jenis === 'is') {
      (d.people || []).filter(function (r) { return !/VACANT/.test(norm(r.nama)); }).forEach(function (r) {
        var m = r.map, ins = insightPerson(r);
        var area = d.areas.filter(function (a) { return norm(a.nama) === norm(r.AREA); })[0] || null;
        groups.push({
          key: 'is|' + normKey(r.nama), name: title(r.nama) + ' — ' + (r.CLUSTER || title(r.AREA)),
          emails: m ? splitEmails(m.EMAIL_TO) : [],
          // Cc = Cc di Master_Mapping (kalau ada) + HOA area sales tersebut (ikut alamat HOA yang tersimpan, kalau diubah).
          ccs: (function () {
            var to = m ? splitEmails(m.EMAIL_TO).map(function (e) { return e.toLowerCase(); }) : [];
            var list = (m ? splitEmails(m.EMAIL_CC) : []).concat(splitEmails(leaderRow('hoa', r.AREA).to));
            var seen = {};
            return list.filter(function (e) { var k = e.toLowerCase(); if (seen[k] || to.indexOf(k) >= 0) return false; seen[k] = 1; return true; });
          })(),
          rows: [flatIsRow(r)],
          unmatched: !m || !splitEmails(m.EMAIL_TO).length,
          unmatchedWhy: 'Sales "' + r.nama + '" belum ada di Master_Mapping (TYPE INTERNAL SALES, PARTNER_NAME = nama sales) atau EMAIL_TO kosong.',
          perf: {
            subject: 'Performance Report ' + title(r.nama) + ' — ' + P.periode,
            html: wrap(mText(introFor({ name: title(r.nama) }, INTRO_DEF))
              + mH('Ringkasan Kinerja') + mTiles(r, area, area ? 'Area ' + title(area.nama) : '')
              + mInsight(ins, 'Insight Utama')
              + mH('Detail') + mTable([
                { label: 'Cluster', bold: true, get: function (x) { return x.CLUSTER; } },
                { label: 'Trad Target', kind: 'num', get: function (x) { return x.trad.t; } },
                { label: 'Trad Actual', kind: 'num', get: function (x) { return x.trad.a; } },
                { label: 'FWA Target', kind: 'num', get: function (x) { return x.fwa.t; } },
                { label: 'FWA Actual', kind: 'num', get: function (x) { return x.fwa.a; } },
              ].concat(achCols()), [r])
              + '<div style="height:14px;"></div>' + mText(closingTxt()),
              { title: title(r.nama), sub: subHead('Internal Sales' + (m && m.ROLE ? ' ' + m.ROLE : '') + ' · ' + (r.CLUSTER || '') + ' · ' + title(r.AREA)) }),
            insight: insPlain(ins),
            attName: 'Performance Report ' + title(r.nama),
            sheets: [['Internal Sales', [Object.assign({ Cluster: r.CLUSTER || '' }, flatIsRow(r))]]],
          },
        });
      });
    } else {
      d.sdp.forEach(function (e) {
        var r = e.row, m = e.map, ins = insightSdp(e);
        groups.push({
          key: 'sdp|' + normKey(e.id), name: e.nama + ' (' + e.id + ')',
          emails: m ? splitEmails(m.EMAIL_TO) : [], ccs: m ? splitEmails(m.EMAIL_CC) : [], rows: [flatSdpRow(r)],
          unmatched: !m || !splitEmails(m.EMAIL_TO).length,
          unmatchedWhy: 'ID ' + e.id + ' belum ada di Master_Mapping.',
          perf: {
            subject: 'Performance Report ' + e.nama + ' — ' + P.periode,
            html: wrap(mText(introFor({ name: e.nama }, INTRO_DEF))
              + mH('Pencapaian') + mTiles(r, null) + mLegend()
              + mInsight(ins)
              + mH('Detail') + mTable([{ label: 'ID MIM3 / ID 3KIOSK', bold: true, get: function (x) { return sdpPairTxt(x); } }, { label: 'Area', get: function (x) { return title(x.area); } }, { label: 'Microcluster', get: function (x) { return x.mc; } }].concat(achCols()), [r])
              + '<div style="height:14px;"></div>' + mText(closingTxt()),
              { title: e.nama, sub: subHead('SDP ' + sdpPairTxt(r) + ' · ' + title(r.area)) }),
            insight: insPlain(ins),
            attName: 'Performance Report ' + e.id,
            sheets: [['SDP', [flatSdpRow(r)]]],
          },
        });
      });
    }
    return groups;
  }
  // Email Head of Area: 1 per area, isinya khusus area itu.
  function buildAreaGroups(groups, subHead) {
    var d = P.data;
    d.areas.slice().sort(function (a, b) { return norm(a.REGION).localeCompare(norm(b.REGION)) || a.nama.localeCompare(b.nama); }).forEach(function (area) {
      var A = norm(area.nama);
      var reg = d.regions.filter(function (x) { return norm(x.nama) === norm(area.REGION); })[0] || null;
      var people = (d.people || []).filter(function (x) { return norm(x.AREA) === A; }).sort(byScoreDesc);
      var clusters = d.clusters.filter(function (x) { return norm(x.AREA) === A; }).sort(byScoreDesc);
      var mdi = d.mdi.filter(function (x) { return norm(x.area) === A; }).sort(byScoreDesc);
      var sdp = d.sdpRows.filter(function (x) { return norm(x.area) === A; }).sort(byScoreDesc);
      var L = leaderRow('hoa', area.nama);
      var to = splitEmails(L.to);
      var cc = splitEmails(L.cc).filter(function (e) { return to.map(function (x) { return x.toLowerCase(); }).indexOf(e.toLowerCase()) < 0; });
      var nmHoa = L.nama || 'Head of Area';
      var ins = insightArea(area, reg, people, mdi, sdp);
      var mcAvg = {};
      sdp.forEach(function (x) { (mcAvg[x.mc] = mcAvg[x.mc] || []).push(x); });
      var html = wrap(
        mText(introFor({ name: nmHoa }, 'Yth. Bapak/Ibu {nama},\n\nBerikut kami sampaikan Performance Report area ' + title(area.nama) + ' periode {periode} (data per {tanggal}).'))
        + mH('Ringkasan Kinerja Area ' + esc(title(area.nama))) + mTiles(area, reg, reg ? title(reg.nama) : '')
        + (people.length ? mH('Status Sales (' + people.length + ' sales)') + mStatus(people, 'sales') : '')
        + mInsight(ins, 'Insight Utama')
        + mSec('1', 'Internal Sales', (people.length || clusters.length) + (people.length ? ' sales' : ' cluster'))
        + (people.length ? mH('Score per Sales') + mBars(people.map(function (x) { return { nama: title(x.nama), sub: x.CLUSTER, v: x.score }; }))
          + mH('Detail per Sales') + mTable([
            { label: 'Nama', bold: true, get: function (r) { return title(r.nama); } },
            { label: 'Cluster', get: function (r) { return r.CLUSTER; } },
            { label: 'Trad Target', kind: 'num', get: function (r) { return r.trad.t; } },
            { label: 'Trad Actual', kind: 'num', get: function (r) { return r.trad.a; } },
          ].concat(achCols()), people)
          : (clusters.length ? mH('Score per Cluster') + mBars(clusters.map(function (x) { return { nama: x.nama, v: x.score }; })) + mH('Detail per Cluster') + mTable([{ label: 'Cluster', bold: true, get: function (r) { return r.nama; } }].concat(achCols()), clusters) : ''))
        + mSec('2', 'MDI', mdi.length + ' partner')
        + (mdi.length ? mTable([{ label: 'Partner', bold: true, get: function (r) { return r.partner; } }].concat(achCols()), mdi) : mP('Tidak ada data MDI untuk area ini.'))
        + mSec('3', 'SDP', sdp.length + ' SDP · rata-rata score ' + pct(avg(sdp.map(function (x) { return x.score; }))))
        + (sdp.length ? mH('Sebaran Status SDP (On Track · Push · Warning · Critical)') + mStack([Object.assign({ nama: title(area.nama), n: sdp.length }, countBands(sdp))])
          + mH('Detail SDP (score terendah di atas)') + mTable([
            { label: 'Nama', bold: true, get: function (r) { return r.namaMim3; } },
            { label: 'Microcluster', get: function (r) { return r.mc; } },
          ].concat(achCols()), sdp.slice().reverse()) : mP('Tidak ada data SDP untuk area ini.'))
        + '<div style="height:18px;"></div>' + mP('Rincian lengkap ada di lampiran Excel (3 sheet: Internal Sales, MDI, SDP).')
        + mText(closingTxt()),
        { title: 'Performance Report Area ' + title(area.nama), sub: subHead('Head of Area · ' + title(area.REGION)) }
      );
      var isRows = [Object.assign({ Level: 'Area' }, flatIsRow(area))]
        .concat(clusters.map(function (r) { return Object.assign({ Level: 'Cluster' }, flatIsRow(r)); }))
        .concat(people.map(function (r) { return Object.assign({ Level: 'Sales', Cluster: r.CLUSTER || '' }, flatIsRow(r)); }));
      groups.push({
        key: 'hoa|' + A, name: nmHoa + ' — ' + title(area.nama), emails: to, ccs: cc,
        rows: [flatRow(area)], unmatched: !to.length,
        unmatchedWhy: 'Alamat To HOA area ' + title(area.nama) + ' kosong. Isi di Tahap 2 (daftar Head of Area) atau di kolom To di atas.',
        perf: {
          subject: 'Performance Report Area ' + title(area.nama) + ' — ' + P.periode,
          html: html, insight: insPlain(ins),
          attName: 'Performance Report Area ' + title(area.nama) + ' ' + P.periode,
          sheets: [['Internal Sales', isRows], ['MDI', mdi.map(flatRow)], ['SDP', sdp.map(flatSdpRow)]],
        },
      });
    });
  }
  function insightArea(area, reg, people, mdi, sdp) {
    var out = [];
    var peers = P.data.areas.filter(function (x) { return norm(x.REGION) === norm(area.REGION); });
    var rk = peers.length > 1 ? rankIn(peers, area) : null;
    out.push('Pencapaian::**Score ' + title(area.nama) + ' ' + Q(area.score) + '**' + (reg ? ' dibanding ' + title(reg.nama) + ' ' + Q(reg.score) : '') + (rk ? '. Peringkat **' + rk.r + ' dari ' + rk.n + '** area.' : '.'));
    var w = weakest(area);
    out.push('KPI::' + kpiLine(area) + (w ? '. KPI terendah: **' + w.k.label + '**.' : '.'));
    if (people.length) {
      var red = people.filter(function (x) { var b = band(x.score); return b === 'o' || b === 'r'; });
      out.push('Sales::**' + red.length + ' dari ' + people.length + '** sales berstatus Warning/Critical' + (red.length ? '. Capaian terendah: ' + red.slice(-2).reverse().map(function (x) { return title(x.nama) + ' ' + Q(x.score); }).join(', ') : '') + '.');
    }
    if (mdi.length) out.push('MDI::' + mdi.map(function (x) { return title(x.partner) + ' ' + Q(x.score); }).join(', ') + '.');
    if (sdp.length) out.push('SDP::**' + countRed(sdp) + ' dari ' + sdp.length + '** SDP berstatus Warning/Critical, rata-rata ' + Q(avg(sdp.map(function (x) { return x.score; }))) + '. Capaian terendah: ' + sdp[sdp.length - 1].namaMim3 + ' ' + Q(sdp[sdp.length - 1].score) + '.');
    return out;
  }
  var r4 = function (v) { return v == null ? '' : Math.round(v * 10000) / 10000; };
  function flatIsRow(r) {
    var o = { Nama: r.nama, Area: r.AREA || '', Region: r.REGION || '' };
    KPIS.forEach(function (k) { o[k.short + ' Target'] = r[k.id].t == null ? '' : r[k.id].t; o[k.short + ' Actual'] = r[k.id].a == null ? '' : r[k.id].a; o[k.short + ' Ach'] = r4(r[k.id].ach); });
    o.Score = r4(r.score);
    return o;
  }
  function flatRow(r) {
    var o = { Nama: r.partner || r.nama, Area: r.area || r.AREA || '', Region: r.region || r.REGION || '' };
    KPIS.forEach(function (k) { o[k.short + ' Ach'] = r4(r[k.id] && r[k.id].ach); });
    o.Score = r4(r.score);
    return o;
  }
  function flatSdpRow(r) {
    var o = { 'ID MIM3': r.idMim3, 'Nama MIM3': r.namaMim3, 'ID 3KIOSK': r.id3k, 'Nama 3KIOSK': r.nama3k, Microcluster: r.mc, Area: r.area, Region: r.region };
    KPIS.forEach(function (k) { o[k.short + ' Ach'] = r4(r[k.id].ach); });
    o.Score = r4(r.score);
    return o;
  }

  /* ======================= Gaya ======================= */
  var css = document.createElement('style');
  css.textContent = [
    '.pf-sec{ margin-top:18px; }',
    '.pf-fsec{ margin-top:14px; border:1px solid var(--line); border-radius:14px; background:var(--surf); padding:14px 16px; }',
    '.pf-fhead{ display:flex; gap:10px; align-items:baseline; justify-content:space-between; flex-wrap:wrap; margin-bottom:10px; } .pf-fhead span{ font-size:12px; color:var(--muted); }',
    '.pf-flist{ display:flex; flex-direction:column; gap:8px; max-height:420px; overflow:auto; }',
    '.pf-frow{ display:flex; flex-direction:column; gap:6px; padding:8px 10px; border:1px solid var(--line2); border-radius:10px; background:var(--surf2); }',
    '.pf-fname{ display:flex; gap:10px; align-items:center; min-width:0; } .pf-xi{ width:30px; height:34px; font-size:8.5px; }',
    '.pf-fsheets{ display:flex; flex-wrap:wrap; gap:4px; padding-left:40px; } .pf-fsheets span{ font-size:11px; padding:2px 7px; border-radius:6px; background:var(--surf); border:1px solid var(--line2); color:var(--ink2); } .pf-fsheets span.h{ opacity:.55; font-style:italic; }',
    '.pf-ferr{ color:var(--red); }',
    '.pf-slots{ display:flex; flex-direction:column; }',
    '.pf-slot{ display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.1fr); gap:14px; padding:11px 0; border-top:1px solid var(--line); } .pf-slot:first-child{ border-top:0; }',
    '.pf-slab > b{ display:block; font-size:13.5px; } .pf-slab small{ display:block; font-size:12px; color:var(--muted); margin-top:2px; line-height:1.45; }',
    '.pf-ssel{ display:flex; flex-direction:column; gap:6px; align-items:flex-start; } .pf-sline{ display:flex; gap:6px; width:100%; } .pf-sline select{ flex:1; min-width:0; }',
    '.pf-ssel .btn-sm{ padding:4px 10px; font-size:12px; }',
    '.pf-sres{ font-size:12px; font-weight:600; } .pf-sres.ok{ color:var(--teal-d, #27A093); } .pf-sres.bad{ color:var(--red); }',
    '.pf-factions{ display:flex; gap:12px; align-items:center; margin-top:12px; padding-top:12px; border-top:1px solid var(--line); }',
    '.pf-auto{ display:inline-block; margin-left:6px; padding:1px 7px; border-radius:999px; font-size:10.5px; font-weight:600; vertical-align:1px; background:rgba(50,188,173,.14); color:var(--teal-d, #27A093); }',
    '.pf-fwarn{ display:block; font-size:12.5px; color:var(--ink2); background:rgba(255,203,5,.12); }',
    '@media (max-width:720px){ .pf-slot{ grid-template-columns:1fr; } }',
    '.pf-cards{ display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; }',
    '.pf-card{ position:relative; overflow:hidden; border:1px solid var(--line); border-radius:14px; padding:16px 16px 14px; background:var(--surf); box-shadow:var(--shadow1); }',
    '.pf-card::before{ content:""; position:absolute; left:0; top:0; right:0; height:3px; background:linear-gradient(90deg,#ED1C24,#C6168D); }',
    '.pf-box{ box-shadow:var(--shadow1); }',
    // Mode gelap: status memakai latar gelap bernuansa (seperti token greenBg/yellowBg/redBg dashboard), bukan pastel terang.
    '[data-theme="dark"] .pf-bg-g{ background:#0A2421 !important; color:#5FD49A !important; } [data-theme="dark"] .pf-bg-y{ background:#2A2200 !important; color:#FFCB05 !important; } [data-theme="dark"] .pf-bg-o{ background:#2C1608 !important; color:#FF9A5C !important; } [data-theme="dark"] .pf-bg-r{ background:#2A1414 !important; color:#F87171 !important; }',
    '[data-theme="dark"] .pf-st.g{ background:#0A2421; color:#5FD49A; box-shadow:inset 0 0 0 1px #1A4E49; } [data-theme="dark"] .pf-st.y{ background:#2A2200; color:#FFCB05; box-shadow:inset 0 0 0 1px #5C4B00; } [data-theme="dark"] .pf-st.o{ background:#2C1608; color:#FF9A5C; box-shadow:inset 0 0 0 1px #5C2E10; } [data-theme="dark"] .pf-st.r{ background:#2A1414; color:#F87171; box-shadow:inset 0 0 0 1px #5C1012; }',
    '[data-theme="dark"] .pf-st .a{ color:var(--ink2); opacity:1; } [data-theme="dark"] .pf-legend .g{ background:#0A2421; color:#5FD49A; } [data-theme="dark"] .pf-legend .y{ background:#2A2200; color:#FFCB05; } [data-theme="dark"] .pf-legend .o{ background:#2C1608; color:#FF9A5C; } [data-theme="dark"] .pf-legend .r{ background:#2A1414; color:#F87171; }',
    '.pf-card .v .pf-pill::before{ font-size:.6em; vertical-align:.2em; }',
    '.pf-box h4{ font-weight:700; letter-spacing:-0.01em; }',
    '.pf-card .l{ font-size:11px; font-weight:700; letter-spacing:.05em; text-transform:uppercase; color:var(--muted); }',
    '.pf-card .v{ font-size:26px; font-weight:800; margin-top:4px; font-family:var(--font-brand); }',
    '.pf-card .s{ font-size:12px; color:var(--muted); margin-top:2px; }',
    '.pf-g{ color:#00A651; } .pf-y{ color:#E0A800; } .pf-r{ color:#FF3B3B; } .pf-na{ color:var(--muted); }',
    '.pf-bg-o{ background:#FCE3D3 !important; color:#C2560F !important; } .pf-pill.pf-bg-o::before{ color:#EE6A1F; } .pf-st.o{ background:#FCE3D3; color:#C2560F; } .pf-st.o .k::before{ color:#EE6A1F; } .pf-s-o{ background:#EE6A1F; } .pf-o{ color:#EE6A1F; } .pf-legend .o{ background:#FCE3D3; color:#C2560F; }',
    '.pf-bg-g{ background:#E2F3E8 !important; color:#0E7A3E !important; } .pf-bg-y{ background:#FBF0CC !important; color:#A67600 !important; } .pf-bg-r{ background:#F9DEDA !important; color:#C42318 !important; } .pf-bg-na{ color:var(--muted); }',
    '.pf-pill::before{ content:"\\25CF"; margin-right:5px; } .pf-pill.pf-bg-g::before{ color:#12A150; } .pf-pill.pf-bg-y::before{ color:#E0A100; } .pf-pill.pf-bg-r::before{ color:#E03A2F; }',
    '.pf-status{ display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; }',
    '.pf-st{ border-radius:14px; padding:14px 16px; }',
    '.pf-st .h{ display:flex; align-items:baseline; justify-content:space-between; gap:8px; }',
    '.pf-st .k{ font-weight:800; letter-spacing:.03em; font-size:13px; } .pf-st .k::before{ content:"\\25CF"; margin-right:7px; font-size:15px; }',
    '.pf-st .h{ align-items:flex-start; } .pf-st .k{ white-space:nowrap; } .pf-st .rg{ display:block; font-weight:500; opacity:.75; margin:3px 0 0 22px; } .pf-st .n{ font-size:28px; font-weight:800; } .pf-st .u{ font-size:12px; opacity:.75; margin-left:3px; }',
    '.pf-st .a{ font-size:12px; margin-top:6px; opacity:.9; }',
    '.pf-st.g{ background:#E2F3E8; color:#0E7A3E; } .pf-st.y{ background:#FBF0CC; color:#A67600; } .pf-st.r{ background:#F9DEDA; color:#C42318; }',
    '.pf-st.g .k::before{ color:#12A150; } .pf-st.y .k::before{ color:#E0A100; } .pf-st.r .k::before{ color:#E03A2F; }',
    '.pf-card.pf-bg-g .l, .pf-card.pf-bg-r .l, .pf-card.pf-bg-g .s, .pf-card.pf-bg-r .s{ color:rgba(255,255,255,.88); } .pf-card.pf-bg-y .l, .pf-card.pf-bg-y .s{ color:rgba(59,44,0,.85); } .pf-card[class*=pf-bg-]{ border:0; }',
    '.pf-grid2{ display:grid; grid-template-columns:1fr 1fr; gap:16px; }',
    '.pf-box{ border:1px solid var(--line); border-radius:14px; padding:14px 16px; background:var(--surf); min-width:0; }',
    '.pf-box h4{ margin:0 0 10px; font-size:13.5px; }',
    '.pf-bars{ display:flex; flex-direction:column; gap:7px; }',
    '.pf-bar{ display:grid; grid-template-columns:minmax(90px,170px) 1fr 68px; gap:8px; align-items:center; font-size:12.5px; }',
    '.pf-bar .n{ overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--ink2); }',
    '.pf-bar .t{ height:12px; border-radius:6px; background:var(--surf2); position:relative; overflow:hidden; }',
    '.pf-bar .t i{ position:absolute; left:0; top:0; bottom:0; border-radius:6px; }',
    '.pf-bar .t b{ position:absolute; top:-2px; bottom:-2px; width:2px; background:var(--ink2); opacity:.45; }',
    '.pf-bar .p{ text-align:right; font-weight:700; font-variant-numeric:tabular-nums; }',
    '.pf-i-g, .pf-i-y, .pf-i-o, .pf-i-r{ background:linear-gradient(90deg,#ED1C24,#C6168D); } .pf-i-na{ background:var(--line); }',
    '.pf-s-g{ background:#12A150; } .pf-s-y{ background:#E0A100; } .pf-s-r{ background:#E03A2F; }',
    '.pf-card .v .pf-pill{ font-size:24px; padding:4px 12px; border-radius:10px; }',
    '.pf-reg{ display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; }',
    '.pf-reg .pf-bar{ grid-template-columns:78px 1fr 64px; }',
    '.pf-box h4, .pf-card .v{ color:var(--ink); } .pf-tbl td{ color:var(--ink2); } .pf-bar .n{ color:var(--ink2); }',
    '.pf-tbl td.c{ padding:4px 3px; text-align:center; } .pf-tbl .pf-pill{ font-size:11px; padding:2px 6px; }',
    '.pf-low{ table-layout:fixed; } .pf-low td{ overflow:hidden; text-overflow:ellipsis; } .pf-low th:nth-child(1){ width:36%; } .pf-low th:nth-child(2){ width:20%; } .pf-low th:nth-child(4){ width:18%; } .pf-hm td:first-child{ white-space:nowrap; }',
    '.pf-hm{ table-layout:fixed; } .pf-hm th:first-child, .pf-hm td:first-child{ width:30%; overflow:hidden; text-overflow:ellipsis; }',
    '.pf-pill{ display:inline-block; padding:2px 8px; border-radius:999px; font-size:12px; font-weight:700; }',
    '.pf-tbl{ width:100%; border-collapse:collapse; font-size:12.5px; }',
    '.pf-tbl th{ text-align:left; font-size:10.5px; text-transform:uppercase; letter-spacing:.05em; color:var(--muted); padding:6px 8px; border-bottom:1px solid var(--line); cursor:pointer; white-space:nowrap; }',
    '.pf-tbl td{ padding:5px 8px; border-bottom:1px solid var(--line); white-space:nowrap; }',
    '.pf-tbl td.c{ text-align:center; font-weight:700; font-variant-numeric:tabular-nums; border-radius:6px; }',
    '.pf-scroll{ max-height:420px; overflow:auto; }',
    '.pf-stack{ display:flex; height:12px; border-radius:6px; overflow:hidden; background:var(--surf2); }',
    '.pf-legend{ display:flex; gap:14px; flex-wrap:wrap; font-size:12px; color:var(--muted); }',
    '.pf-legend span::before{ content:""; display:inline-block; width:10px; height:10px; border-radius:3px; margin-right:6px; vertical-align:-1px; }',
    '.pf-legend span{ padding:3px 10px; border-radius:999px; font-weight:700; } .pf-legend span::before{ display:none; }',
    '.pf-legend .g{ background:#E2F3E8; color:#0E7A3E; } .pf-legend .y{ background:#FBF0CC; color:#A67600; } .pf-legend .r{ background:#F9DEDA; color:#C42318; }',
    '.pf-toolbar{ display:flex; gap:10px; flex-wrap:wrap; align-items:center; justify-content:space-between; }',
    '.pf-toolbar select{ width:auto; min-width:200px; }',
    '.pf-jenis{ display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:10px; }',
    '.pf-jenis label{ border:1px solid var(--line); border-radius:12px; padding:12px 14px; cursor:pointer; background:var(--surf2); display:block; }',
    '.pf-jenis label.on{ border-color:#C6168D; box-shadow:0 0 0 2px rgba(198,22,141,.22); background:var(--surf); }',
    '.pf-jenis input{ margin-right:8px; }',
    '.pf-jenis small{ display:block; color:var(--muted); margin-top:4px; line-height:1.45; }',
    '.pf-match{ margin-top:10px; font-size:12.5px; padding:9px 12px; border-radius:10px; border:1px solid var(--line); }',
    '.pf-hoa input{ width:100%; font:inherit; font-size:12.5px; padding:6px 8px; border-radius:7px; border:1px solid var(--line); background:var(--surf); color:var(--ink); }',
    '.pf-warn{ margin:14px 20px 0; padding:10px 14px; border-radius:10px; font-size:13px; line-height:1.5; color:var(--bad-ink); background:var(--bad-bg); border:1px solid var(--bad-bd); }',
    '.recipient-item.perf-unmatched .rname{ color:var(--bad-ink); }',
    '.pf-edit{ border:1px solid var(--line); border-radius:12px; padding:12px 14px; margin-bottom:12px; background:var(--surf2); display:flex; flex-direction:column; gap:8px; }',
    '.pf-edit-row{ display:grid; grid-template-columns:120px 1fr; gap:10px; align-items:center; }',
    '.pf-edit-row .token-hint{ grid-column:2; }',
    '.pf-edit-row label{ font-size:12px; font-weight:700; color:var(--ink2); }',
    '.pf-edit-row input{ width:100%; font:inherit; font-size:13px; padding:7px 10px; border-radius:8px; border:1px solid var(--line); background:var(--surf); color:var(--ink); }',
    '@media (max-width:900px){ .pf-cards{ grid-template-columns:1fr 1fr; } .pf-grid2, .pf-reg, .pf-jenis, .pf-status{ grid-template-columns:1fr; } }',
  ].join('\n');
  document.head.appendChild(css);

  /* ======================= Visualisasi (Tahap 2) ======================= */
  function cellPct(v) { return '<td class="c"><span class="pf-pill pf-bg-' + band(v) + '">' + pct(v) + '</span></td>'; }
  function card(lbl, v, sub) {
    return '<div class="pf-card"><div class="l">' + esc(lbl) + '</div><div class="v"><span class="pf-pill pf-bg-' + band(v) + '">' + pct(v) + '</span></div>' + (sub ? '<div class="s">' + sub + '</div>' : '') + '</div>';
  }
  function bar(name, v, title2) {
    var w = v == null ? 0 : Math.min(v, 1.3) / 1.3 * 100;
    return '<div class="pf-bar" title="' + esc(title2 || name) + '"><div class="n">' + esc(name) + '</div><div class="t"><i class="pf-i-' + band(v) + '" style="width:' + w.toFixed(1) + '%"></i><b style="left:' + (100 / 1.3).toFixed(1) + '%"></b></div><div class="p"><span class="pf-pill pf-bg-' + band(v) + '">' + pct(v) + '</span></div></div>';
  }
  var inRegion = function (r) { return !P.region || norm(r) === norm(P.region); };

  function renderDashboard() {
    var d = P.data, host = document.getElementById('pfDash');
    if (!host || !d) return;
    var c = d.circle;
    var html = '';
    html += '<div class="pf-toolbar"><div class="hint" style="margin:0;">' + (d.tanggal ? 'Data per <b>' + esc(tanggalTxt()) + '</b> · ' : '') + (d.people ? d.people.length + ' sales · ' : '') + d.areas.length + ' area · ' + d.mdi.length + ' MDI · ' + d.sdpRows.length + ' SDP</div>'
      + '<div class="pf-legend">' + BKEYS.map(function (k) { return '<span class="' + k + '">' + STATUS[k].label + ' ' + esc(LBL[k]) + '</span>'; }).join('') + '</div></div>';

    // Kartu KPI Sumatera
    if (c) {
      html += '<div class="pf-sec pf-cards">' + card('Score Sumatera', c.score, '') + KPIS.map(function (k) {
        var sub = k.id === 'dse' ? 'Skor ' + fmt(c.dse.t) + ' · DSE ' + fmt(c.dse.a) : 'Target ' + fmt(c[k.id].t) + ' · Actual ' + fmt(c[k.id].a);
        return card(k.label, c[k.id].ach, sub);
      }).join('') + '</div>';
    }

    // Status area (gaya kartu status)
    if (d.areas.length) {
      var cnt = countBands(d.areas);
      html += '<div class="pf-sec"><div class="field-group-label">Status Area (' + d.areas.length + ' area)</div><div class="pf-status">' + BKEYS.map(function (k) {
        return '<div class="pf-st ' + k + '"><div class="h"><span class="k">' + STATUS[k].label + '<span class="rg">' + esc(LBL[k]) + '</span></span><span><span class="n">' + cnt[k] + '</span><span class="u">area</span></span></div><div class="a">' + STATUS[k].aksi + '</div></div>';
      }).join('') + '</div></div>';
    }

    // Perbandingan region
    if (d.regions.length) {
      html += '<div class="pf-sec"><div class="field-group-label">Perbandingan Region</div><div class="pf-reg">' + d.regions.map(function (r) {
        return '<div class="pf-box"><h4>' + esc(title(r.nama)) + ' <span class="pf-pill pf-bg-' + band(r.score) + '" style="float:right;">' + pct(r.score) + '</span></h4><div class="pf-bars">'
          + KPIS.map(function (k) { return bar(k.short, r[k.id].ach, k.label); }).join('') + bar('Score', r.score) + '</div></div>';
      }).join('') + '</div></div>';
    }

    // Filter region
    html += '<div class="pf-sec pf-toolbar"><div class="field-group-label" style="margin:0;">Detail</div><select id="pfRegion"><option value="">Semua region</option>'
      + d.regionNames.map(function (r) { return '<option value="' + esc(r) + '"' + (norm(r) === norm(P.region) ? ' selected' : '') + '>' + esc(title(r)) + '</option>'; }).join('') + '</select></div>';

    // Heatmap Area x KPI + ranking area
    var areas = d.areas.filter(function (a) { return inRegion(a.REGION); }).sort(byScoreDesc);
    html += '<div class="pf-sec pf-grid2">';
    var hmKosong = !areas.length ? '<tr><td colspan="5" class="hint" style="white-space:normal;padding:14px 8px;">' + (d.areas.length ? 'Tidak ada area untuk region ini.' : 'Blok AREA tidak ditemukan di sheet Internal Sales (blok yang terbaca: ' + esc(Object.keys(d.is).join(', ') || '-') + '). Pastikan ada tabel dengan header kolom pertama "AREA" dan baris sub-header TARGET / ACTUAL / ACH.') + '</td></tr>' : '';
    html += '<div class="pf-box"><h4>Heatmap Area × KPI</h4><div class="pf-scroll"><table class="pf-tbl pf-hm"><thead><tr><th>Area</th>' + KPIS.map(function (k) { return '<th>' + esc(k.short) + '</th>'; }).join('') + '<th>Score</th></tr></thead><tbody>'
      + areas.map(function (a) {
        return '<tr><td title="' + esc(title(a.REGION)) + '">' + esc(title(a.nama)) + '</td>' + KPIS.map(function (k) { return cellPct(a[k.id].ach); }).join('') + cellPct(a.score) + '</tr>';
      }).join('') + hmKosong + '</tbody></table></div></div>';
    var mdi = d.mdi.filter(function (r) { return inRegion(r.region); }).sort(byScoreDesc);
    html += '<div class="pf-box"><h4>Ranking MDI (Score)</h4><div class="pf-scroll"><div class="pf-bars">' + mdi.map(function (r) {
      return bar(title(r.area) + ' · ' + title(r.partner).replace(/,? PT$/, ''), r.score, r.partner + ' — ' + r.area + (r.map ? '' : ' (belum ada di Master_Mapping)'));
    }).join('') + '</div></div></div>';
    html += '</div>';

    // Sebaran SDP per area + 10 terendah
    var sdp = d.sdpRows.filter(function (r) { return inRegion(r.region); });
    var areaNames = Array.from(new Set(sdp.map(function (r) { return r.area; })));
    var dist = areaNames.map(function (a) {
      var l = sdp.filter(function (r) { return r.area === a; });
      return Object.assign({ a: a, n: l.length, avg: avg(l.map(function (r) { return r.score; })) }, countBands(l));
    }).sort(function (x, y) { return ((y.o + y.r) / y.n) - ((x.o + x.r) / x.n); });
    var tot = countBands(sdp);
    html += '<div class="pf-sec pf-grid2">';
    html += '<div class="pf-box"><h4>Sebaran Status SDP per Area <span class="hint" style="float:right;margin:0;">' + sdp.length + ' SDP · ' + BKEYS.map(function (k) { return '<span class="pf-' + k + '">' + tot[k] + '</span>'; }).join(' / ') + '</span></h4><div class="pf-scroll"><table class="pf-tbl"><thead><tr><th>Area</th><th>SDP</th><th style="width:45%">Sebaran</th><th>Rata-rata</th></tr></thead><tbody>'
      + dist.map(function (x) {
        var seg = function (k, n) { return n ? '<i class="pf-s-' + k + '" style="width:' + (n / x.n * 100) + '%" title="' + n + ' SDP"></i>' : ''; };
        return '<tr><td>' + esc(title(x.a)) + '</td><td>' + x.n + '</td><td><div class="pf-stack">' + BKEYS.map(function (k) { return seg(k, x[k]); }).join('') + '</div></td>' + cellPct(x.avg) + '</tr>';
      }).join('') + '</tbody></table></div></div>';
    var low = sdp.slice().sort(byScoreDesc).reverse().slice(0, 10);
    html += '<div class="pf-box"><h4>10 SDP Score Terendah</h4><div class="pf-scroll"><table class="pf-tbl pf-low"><thead><tr><th>SDP</th><th>Area</th><th>KPI terendah</th><th>Score</th></tr></thead><tbody>'
      + low.map(function (r) {
        var w = weakest(r);
        return '<tr><td title="' + esc(r.idMim3 + ' / ' + r.id3k) + '">' + esc(r.namaMim3) + '</td><td>' + esc(title(r.area)) + '</td><td>' + (w ? esc(w.k.short) + ' ' + '<span class="pf-pill pf-bg-' + band(w.v) + '">' + pct(w.v) + '</span>' : '–') + '</td>' + cellPct(r.score) + '</tr>';
      }).join('') + '</tbody></table></div></div>';
    html += '</div>';

    host.innerHTML = html;
    document.getElementById('pfRegion').onchange = function (e) { P.region = e.target.value; renderDashboard(); };
  }

  /* ======================= Pengaturan kirim (Tahap 2) ======================= */
  function renderMatchInfo() {
    var box = document.getElementById('pfMatch');
    if (!box || !P.data) return;
    var d = P.data, txt, bad = 0;
    if (P.jenis === 'is') {
      var vac = (d.people || []).filter(function (r) { return /VACANT/.test(norm(r.nama)); }).length;
      var ppl = (d.people || []).filter(function (r) { return !/VACANT/.test(norm(r.nama)); });
      var noIs = ppl.filter(function (r) { return !r.map || !splitEmails(r.map.EMAIL_TO).length; });
      bad = ppl.length ? noIs.length : 1;
      txt = ppl.length ? (ppl.length - noIs.length) + ' dari ' + ppl.length + ' sales punya email di Master_Mapping (TYPE INTERNAL SALES, dicocokkan lewat nama). 1 email per sales, Cc ke HOA area masing-masing.' + (vac ? ' ' + vac + ' posisi VACANT dilewati.' : '') + (noIs.length ? ' Belum ada: ' + noIs.slice(0, 8).map(function (r) { return title(r.nama); }).join(', ') + (noIs.length > 8 ? ', dan lainnya' : '') + '.' : '') : 'Sheet Internal Sales di file ini bukan format per orang (kolom NAME), jadi tidak bisa dikirim per sales.';
    } else if (P.jenis === 'mdi') {
      var ptMiss = d.mdiPartners.filter(function (pt) { return !pt.rows.some(function (r) { return r.map && splitEmails(r.map.EMAIL_TO).length; }); });
      bad = d.mdi.filter(function (r) { return !r.map; }).length;
      txt = d.mdiPartners.length + ' email (1 per partner, semua area partner dalam 1 email) untuk ' + d.mdi.length + ' baris partner-area. ' + (d.mdi.length - bad) + ' dari ' + d.mdi.length + ' baris cocok dengan Master_Mapping.' + (ptMiss.length ? ' Partner tanpa alamat: ' + ptMiss.map(function (pt) { return title(pt.partner); }).join(', ') + '.' : '');
      box.className = 'pf-match ' + (bad ? 'pf-bg-r' : 'pf-bg-g'); box.textContent = txt; return;
      txt = (d.mdi.length - bad) + ' dari ' + d.mdi.length + ' MDI cocok dengan Master_Mapping (PARTNER_NAME + BRANCH).';
    } else if (P.jenis === 'sdp') {
      var miss = d.sdp.filter(function (e) { return !e.map; });
      bad = miss.length;
      var missPair = d.sdpRows.filter(function (r) { return !d.mapById[normKey(r.idMim3)] || !d.mapById[normKey(r.id3k)]; });
      txt = (d.sdpRows.length - missPair.length) + ' dari ' + d.sdpRows.length + ' SDP (pasangan ID MIM3 / ID 3KIOSK) cocok dengan Master_Mapping → ' + (d.sdp.length - bad) + ' email (1 per ID).' + (missPair.length ? ' Belum ada: ' + missPair.slice(0, 6).map(sdpPairTxt).join(', ') + (missPair.length > 6 ? ', dan lainnya' : '') + '. Tidak akan dikirim.' : '');
    } else {
      var rows = leaderRows(P.jenis);
      var kosong = rows.filter(function (r) { return !splitEmails(r.to).length; });
      bad = kosong.length;
      var tersimpan = rows.filter(function (r) { return r.sumber === 'tersimpan'; }).length;
      txt = rows.length + ' email ' + (P.jenis === 'hor' ? 'Head of Region (1 per region)' : 'Head of Area (1 per area, isi khusus area tersebut)') + '. Penerima diambil dari Master_Mapping' + (tersimpan ? ', ' + tersimpan + ' di antaranya memakai alamat yang sudah kamu simpan' : '') + '. Ubah To/Cc di daftar bawah lalu klik Simpan.' + (bad ? ' To masih kosong untuk: ' + kosong.map(function (r) { return title(r.kunci); }).join(', ') + '.' : '');
    }
    box.className = 'pf-match ' + (bad ? 'pf-bg-r' : 'pf-bg-g');
    box.textContent = txt;
  }

  // Daftar penerima Head of Region / Head of Area: bawaan dari Master_Mapping, bisa diedit
  // dan disimpan di SandraHub (rm_app_settings key perf_recipients_hor / perf_recipients_hoa).
  // Alamat yang tersimpan dipakai terus sampai diubah lagi atau dikembalikan ke Master_Mapping.
  P.saved = { hor: [], hoa: [] };
  P.edit = { hor: null, hoa: null };
  function leaderDefault(kind, key) {
    var d = P.data;
    if (kind === 'hor') {
      var m = d.hor[norm(key)];
      var to = m ? splitEmails(m.EMAIL_TO) : [];
      var cc = regionCc(key).concat(m ? splitEmails(m.EMAIL_CC) : []).filter(function (e) { return to.map(function (x) { return x.toLowerCase(); }).indexOf(e.toLowerCase()) < 0; });
      return { kunci: key, nama: m ? title(m.PARTNER_NAME) : '', to: to.join('; '), cc: Array.from(new Set(cc)).join('; '), sumber: 'mapping' };
    }
    var area = d.areas.filter(function (a) { return norm(a.nama) === norm(key); })[0];
    var hm = d.hoaMap[norm(key)], hor = area ? leaderRowRaw('hor', area.REGION) : null;
    var cc2 = (hm ? splitEmails(hm.EMAIL_CC) : []).concat(hor ? splitEmails(hor.to) : []);
    return { kunci: key, nama: hm ? title(hm.PARTNER_NAME) : '', to: hm ? splitEmails(hm.EMAIL_TO).join('; ') : '', cc: Array.from(new Set(cc2)).join('; '), sumber: 'mapping' };
  }
  function leaderRowRaw(kind, key) {
    var sv = (P.saved[kind] || []).filter(function (r) { return norm(r.kunci) === norm(key); })[0];
    return sv ? { kunci: key, nama: sv.nama || '', to: sv.to || '', cc: sv.cc || '', sumber: 'tersimpan' } : leaderDefault(kind, key);
  }
  function leaderKeys(kind) { return kind === 'hor' ? P.data.regionNames.slice() : P.data.areas.slice().sort(function (a, b) { return norm(a.REGION).localeCompare(norm(b.REGION)) || a.nama.localeCompare(b.nama); }).map(function (a) { return a.nama; }); }
  function leaderRows(kind) {
    if (!P.edit[kind]) P.edit[kind] = leaderKeys(kind).map(function (k) { return leaderRowRaw(kind, k); });
    return P.edit[kind];
  }
  function leaderRow(kind, key) { return leaderRows(kind).filter(function (r) { return norm(r.kunci) === norm(key); })[0] || leaderDefault(kind, key); }

  function renderHoaEditor() {
    var host = document.getElementById('pfHoa');
    if (!host) return;
    var kind = P.jenis;
    if (!P.data || (kind !== 'hor' && kind !== 'hoa')) { host.style.display = 'none'; return; }
    host.style.display = '';
    var rows = leaderRows(kind);
    var area = kind === 'hoa';
    host.innerHTML = '<div class="field-group-label">' + (area ? 'Penerima Head of Area (per area)' : 'Penerima Head of Region (per region)') + '</div><div class="group-box pf-hoa"><div class="pf-scroll" style="max-height:360px;"><table class="pf-tbl"><thead><tr><th>' + (area ? 'Area' : 'Region') + '</th><th>Nama</th><th>To</th><th>Cc</th><th>Sumber</th></tr></thead><tbody>'
      + rows.map(function (h, i) {
        return '<tr data-i="' + i + '"><td>' + esc(title(h.kunci)) + '</td><td><input data-f="nama" value="' + esc(h.nama) + '"></td><td><input data-f="to" value="' + esc(h.to) + '"></td><td><input data-f="cc" value="' + esc(h.cc) + '" placeholder="pisahkan dengan ;"></td><td class="hint" style="margin:0;">' + (h.sumber === 'tersimpan' ? 'Tersimpan' : h.sumber === 'diubah' ? '<b style="color:var(--warn-ink);">Diubah (belum disimpan)</b>' : 'Master_Mapping') + '</td></tr>';
      }).join('') + '</tbody></table></div>'
      + '<div class="actions" style="justify-content:space-between;margin-top:10px;flex-wrap:wrap;gap:8px;"><span class="token-hint" style="margin:0;">Alamat yang disimpan tersimpan di SandraHub dan dipakai lagi di kiriman berikutnya, menggantikan Master_Mapping untuk ' + (area ? 'area' : 'region') + ' tersebut.</span>'
      + '<span style="display:flex;gap:8px;"><button class="btn btn-secondary" type="button" id="pfLeadReset">↺ Kembalikan ke Master_Mapping</button><button class="btn btn-primary" type="button" id="pfLeadSave">💾 Simpan</button></span></div></div>';
    host.querySelectorAll('input').forEach(function (inp) {
      inp.oninput = function () {
        var r = rows[+inp.closest('tr').dataset.i];
        r[inp.dataset.f] = inp.value;
        r.sumber = 'diubah';
        var cell = inp.closest('tr').lastElementChild;
        cell.innerHTML = '<b style="color:var(--warn-ink);">Diubah (belum disimpan)</b>';
        renderMatchInfo();
      };
    });
    document.getElementById('pfLeadSave').onclick = function () { saveLeaders(kind); };
    document.getElementById('pfLeadReset').onclick = function () { resetLeaders(kind); };
  }

  async function loadSavedLeaders() {
    try {
      var res = await fetch('/api/perf-recipients');
      var data = await res.json();
      if (data.ok && data.recipients) {
        P.saved.hor = data.recipients.hor || [];
        P.saved.hoa = data.recipients.hoa || [];
        P.edit = { hor: null, hoa: null };
      }
    } catch (e) { /* tetap pakai Master_Mapping */ }
    renderHoaEditor();
    renderMatchInfo();
  }
  async function putLeaders(kind, rows) {
    var res = await fetch('/api/perf-recipients', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kategori: kind, rows: rows }) });
    var data = await res.json();
    if (!data.ok) throw new Error(data.error || 'gagal menyimpan');
    return data.rows;
  }
  async function saveLeaders(kind) {
    var btn = document.getElementById('pfLeadSave');
    btn.disabled = true;
    try {
      // Simpan hanya baris yang berbeda dari Master_Mapping (atau yang memang sudah tersimpan).
      var rows = leaderRows(kind).filter(function (r) {
        var def = leaderDefault(kind, r.kunci);
        return r.sumber === 'tersimpan' || def.to !== r.to || def.cc !== r.cc || def.nama !== r.nama;
      }).map(function (r) { return { kunci: r.kunci, nama: r.nama, to: r.to, cc: r.cc }; });
      P.saved[kind] = await putLeaders(kind, rows);
      P.edit[kind] = null;
      toast('Penerima ' + (kind === 'hor' ? 'Head of Region' : 'Head of Area') + ' tersimpan (' + rows.length + ' diubah dari Master_Mapping).');
    } catch (e) {
      toast('Gagal menyimpan: ' + e.message);
    } finally { btn.disabled = false; }
    renderHoaEditor();
    renderMatchInfo();
  }
  async function resetLeaders(kind) {
    if (!confirm('Kembalikan semua alamat ' + (kind === 'hor' ? 'Head of Region' : 'Head of Area') + ' ke Master_Mapping? Alamat yang tersimpan akan dihapus.')) return;
    try {
      P.saved[kind] = await putLeaders(kind, []);
      P.edit[kind] = null;
      toast('Alamat dikembalikan ke Master_Mapping.');
    } catch (e) { toast('Gagal: ' + e.message); }
    renderHoaEditor();
    renderMatchInfo();
  }

  function setJenis(j) {
    P.jenis = j;
    document.querySelectorAll('#pfJenis label').forEach(function (l) { l.classList.toggle('on', l.dataset.j === j); });
    renderHoaEditor();
    renderMatchInfo();
  }

  function buildStep2() {
    var step2 = document.getElementById('step2');
    // Sembunyikan isi Blast (pemetaan, narasi, kolom tabel), tapi biarkan elemennya ada (dibaca kode Blast).
    Array.prototype.slice.call(step2.children).forEach(function (ch) { if (!ch.classList.contains('panel-head')) ch.style.display = 'none'; });
    var util = step2.querySelector('.panel-head-utility');
    if (util) util.style.display = 'none';
    step2.querySelector('.panel-head h2').textContent = '2. Visualisasi & pengaturan kirim';
    var bulan = new Date(); bulan.setMonth(bulan.getMonth());
    var box = document.createElement('div');
    box.id = 'pfStep2';
    box.innerHTML = '<p class="hint">Ringkasan pencapaian dari file yang diupload. Di bawahnya pilih jenis email yang mau dikirim.</p>'
      + '<div id="pfDash"></div>'
      + '<div class="pf-sec"><div class="field-group-label">Jenis kiriman</div><div class="pf-jenis" id="pfJenis">'
      + '<label data-j="hor"><input type="radio" name="pfJenis" value="hor"><b>Head of Region</b><small>1 email per region ke HOR (Master_Mapping): ringkasan &amp; insight, Internal Sales, MDI, SDP + lampiran 3 sheet.</small></label>'
      + '<label data-j="hoa"><input type="radio" name="pfJenis" value="hoa"><b>Head of Area</b><small>1 email per area ke HOA (Master_Mapping): ringkasan area, sales, MDI, SDP area itu + lampiran 3 sheet.</small></label>'
      + '<label data-j="is"><input type="radio" name="pfJenis" value="is"><b>Per Internal Sales</b><small>1 email per sales (DSO/DSP) berisi capaiannya sendiri. To/Cc dari Master_Mapping (TYPE INTERNAL SALES).</small></label>'
      + '<label data-j="mdi"><input type="radio" name="pfJenis" value="mdi"><b>Per MDI</b><small>1 email per partner, berisi semua area partner tersebut. To/Cc dari Master_Mapping (TYPE MDI).</small></label>'
      + '<label data-j="sdp"><input type="radio" name="pfJenis" value="sdp"><b>Per SDP</b><small>1 email per ID (MIM3 & 3KIOSK terpisah). To/Cc dari Master_Mapping.</small></label>'
      + '</div><div id="pfMatch" class="pf-match"></div></div>'
      + '<div class="pf-sec" id="pfHoa"></div>'
      + '<div class="pf-sec grid2"><div><div class="field-group-label">Narasi</div><div class="group-box">'
      + '<div class="field"><label class="field-label">Periode laporan</label><input type="text" id="pfPeriodeInput" placeholder="mis. November 2026"><div class="token-hint">Dipakai di subjek dan token <code>{periode}</code>.</div></div>'
      + '<div class="field"><label class="field-label">Paragraf pembuka</label><textarea id="perfIntro" rows="4"></textarea><div class="token-hint">Token: <code>{nama}</code> <code>{periode}</code> <code>{tanggal}</code>. Kosongkan untuk teks bawaan.</div></div>'
      + '</div></div><div><div class="field-group-label">&nbsp;</div><div class="group-box">'
      + '<div class="field"><label class="field-label">Paragraf penutup</label><textarea id="perfClosing" rows="7"></textarea></div>'
      + '</div></div></div>';
    step2.appendChild(box);
    document.getElementById('pfPeriodeInput').id = 'perfPeriode';
    document.getElementById('perfIntro').value = 'Yth. Bapak/Ibu {nama},\n\nBerikut kami sampaikan Performance Report periode {periode} (data per {tanggal}).';
    document.getElementById('perfClosing').value = 'Mohon dapat dijadikan perhatian dan ditindaklanjuti, khususnya untuk KPI yang belum mencapai target. Apabila ada pertanyaan terkait data di atas, silakan menghubungi kami.\n\nTerima kasih atas kerja samanya.\n\nWarm regards,\nSales & Distribution — Indosat Circle Sumatera';
    document.querySelectorAll('#pfJenis input').forEach(function (r) { r.onchange = function () { setJenis(r.value); }; });
    document.querySelector('#pfJenis input[value="hor"]').checked = true;
    setJenis('hor');
  }

  /* ================= Baca Excel besar tanpa memuat seluruh file =================
   * File .xlsx / .xlsm = arsip zip. File sumber (SLA MDI, SLA SDP, ...) bisa 50 MB lebih
   * dengan belasan sheet raksasa, padahal yang dipakai cuma 1-2 sheet kecil. Jadi kita baca
   * daftar isi zip-nya saja, ambil workbook.xml + sharedStrings + styles + sheet yang dipilih,
   * susun jadi zip kecil, baru diserahkan ke SheetJS. File lain (.xls, .xlsb, zip64) memakai
   * SheetJS biasa.
   */
  var u8text = function (u8) { return new TextDecoder('utf-8').decode(u8); };
  var xmlDec = function (s) { return String(s).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); };
  var attr = function (tag, a) { var m = tag.match(new RegExp('\\b' + a + '="([^"]*)"')); return m ? xmlDec(m[1]) : null; };
  function sliceBuf(file, a, b) { return file.slice(a, b).arrayBuffer().then(function (x) { return new Uint8Array(x); }); }
  function inflateRaw(u8) {
    return new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer().then(function (x) { return new Uint8Array(x); });
  }
  function zipOpen(file) {
    if (file._zip) return file._zip;
    var tailLen = Math.min(file.size, 65557);
    file._zip = sliceBuf(file, file.size - tailLen, file.size).then(function (t) {
      var dv = new DataView(t.buffer, t.byteOffset, t.byteLength), e = -1;
      for (var i = t.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
      if (e < 0) throw new Error('bukan zip');
      var cdSize = dv.getUint32(e + 12, true), cdOff = dv.getUint32(e + 16, true);
      if (cdOff === 0xFFFFFFFF || cdSize === 0xFFFFFFFF) throw new Error('zip64');
      return sliceBuf(file, cdOff, cdOff + cdSize);
    }).then(function (cd) {
      var dv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength), ents = {};
      for (var p = 0; p + 46 <= cd.length && dv.getUint32(p, true) === 0x02014b50;) {
        var n = dv.getUint16(p + 28, true), x = dv.getUint16(p + 30, true), c = dv.getUint16(p + 32, true);
        ents[u8text(cd.subarray(p + 46, p + 46 + n))] = { m: dv.getUint16(p + 10, true), cs: dv.getUint32(p + 20, true), lo: dv.getUint32(p + 42, true) };
        p += 46 + n + x + c;
      }
      var dataStart = function (en) {
        return sliceBuf(file, en.lo, en.lo + 30).then(function (lh) {
          var ldv = new DataView(lh.buffer, lh.byteOffset, lh.byteLength);
          return en.lo + 30 + ldv.getUint16(26, true) + ldv.getUint16(28, true);
        });
      };
      return {
        has: function (name) { return !!ents[name]; },
        entry: function (name) { return ents[name] || null; },
        dataStart: dataStart,
        get: function (name) {
          var en = ents[name];
          if (!en) return Promise.resolve(null);
          return dataStart(en).then(function (st) {
            return sliceBuf(file, st, st + en.cs);
          }).then(function (d) {
            if (en.m === 0) return d;
            if (en.m === 8) return inflateRaw(d);
            throw new Error('kompresi zip tidak dikenal');
          });
        },
      };
    });
    file._zip.catch(function () {});
    return file._zip;
  }
  // Daftar sheet: [{ name, hidden }]
  function listSheets(file) {
    return zipOpen(file).then(function (z) {
      return z.get('xl/workbook.xml').then(function (wbx) {
        if (!wbx) throw new Error('bukan xlsx');
        return (u8text(wbx).match(/<sheet\b[^>]*>/g) || []).map(function (t) { return { name: attr(t, 'name'), hidden: /hidden/i.test(attr(t, 'state') || '') }; });
      });
    }).catch(function () {
      return file.arrayBuffer().then(function (b) {
        var wb = XLSX.read(new Uint8Array(b), { type: 'array', bookSheets: true });
        return wb.SheetNames.map(function (n, i) { var s = (wb.Workbook && wb.Workbook.Sheets || [])[i]; return { name: n, hidden: !!(s && s.Hidden) }; });
      });
    });
  }
  var toRows = function (ws) { return ws ? XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true, blankrows: true }) : null; };
  // Baca sheet tertentu -> { namaSheet: rows }
  function readSheets(file, names) {
    return zipOpen(file).then(function (z) {
      return Promise.all(['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', '[Content_Types].xml'].map(z.get)).then(function (r) {
        if (!r[0] || !r[1] || !r[2]) throw new Error('bukan xlsx');
        var wbx = u8text(r[0]), rels = u8text(r[1]);
        var tags = (wbx.match(/<sheet\b[^>]*>/g) || []).filter(function (t) { return names.indexOf(attr(t, 'name')) >= 0; });
        var parts = {};
        tags.forEach(function (t) {
          var rid = attr(t, 'r:id');
          var rel = (rels.match(/<Relationship\b[^>]*>/g) || []).filter(function (x) { return attr(x, 'Id') === rid; })[0];
          var tg = rel && attr(rel, 'Target');
          if (tg) parts[tg.charAt(0) === '/' ? tg.slice(1) : 'xl/' + tg.replace(/^\.\//, '')] = 1;
        });
        // workbook.xml cukup berisi sheet terpilih; definedNames dibuang karena merujuk sheet lain.
        var wbNew = wbx.replace(/<sheets>[\s\S]*?<\/sheets>/, '<sheets>' + tags.join('') + '</sheets>').replace(/<definedNames>[\s\S]*?<\/definedNames>/, '').replace(/<definedNames\/>/, '');
        var need = ['_rels/.rels', 'xl/styles.xml', 'xl/sharedStrings.xml'].concat(Object.keys(parts));
        return Promise.all(need.map(z.get)).then(function (bufs) {
          var files = { 'xl/workbook.xml': new TextEncoder().encode(wbNew), 'xl/_rels/workbook.xml.rels': r[1] };
          need.forEach(function (n, i) { if (bufs[i]) files[n] = bufs[i]; });
          files['[Content_Types].xml'] = new TextEncoder().encode(u8text(r[2]).replace(/<Override\b[^>]*\/>/g, function (m) {
            var pn = attr(m, 'PartName'); return pn && files[pn.replace(/^\//, '')] ? m : '';
          }));
          var cfb = XLSX.CFB.utils.cfb_new({ type: 'zip' });
          Object.keys(files).forEach(function (n) { XLSX.CFB.utils.cfb_add(cfb, n, files[n]); });
          var out = XLSX.CFB.write(cfb, { fileType: 'zip', type: 'array', compression: false });
          return XLSX.read(out, { type: 'array' });
        });
      });
    }).catch(function () {
      return file.arrayBuffer().then(function (b) { return XLSX.read(new Uint8Array(b), { type: 'array', sheets: names }); });
    }).then(function (wb) {
      var o = {};
      names.forEach(function (n) { o[n] = toRows(wb.Sheets[n]); });
      return o;
    });
  }

  /* ======================= Tahap 1: upload folder ======================= */
  var SLOTS = [
    { k: 'isSum', label: 'Internal Sales — ringkasan', desc: 'Sheet berblok Circle / Region / Area / Cluster. Contoh: <b>REPORT!!!</b> di file Skor Internal Sales.' },
    { k: 'isPeople', multi: true, label: 'Internal Sales — per sales', desc: 'Sheet per orang, bisa lebih dari satu. Contoh: <b>SKOR DSO</b> dan <b>SKOR DSP</b>.' },
    { k: 'isEmail', label: 'Email Internal Sales', desc: 'Sheet berisi NAME + EMAIL untuk HOR / HOA / sales, mis. <b>PARTICIPANT INTERNAL SALES</b>. Boleh dikosongkan kalau email Internal Sales sudah ada di Master_Mapping.' },
    { k: 'mdi', label: 'MDI', desc: 'Sheet per partner + area berisi ach KPI dan SCORE. Contoh: <b>REPORT!!!</b> di file SLA MDI.' },
    { k: 'sdp', label: 'SDP', desc: 'Sheet per ID MIM3 / 3KIOSK berisi ach KPI dan SCORE. Contoh: <b>REPORT!!!</b> di file SLA SDP.' },
    { k: 'map', label: 'Master_Mapping (To / Cc)', desc: 'Sheet berkolom EMAIL_TO / EMAIL_CC untuk penerima MDI &amp; SDP.' },
  ];
  var PICK_KEY = 'perfReportFolderPick2';
  var F = { files: [], sel: {}, folder: '' };
  P.folder = F;
  var fmtSize = function (b) { return b >= 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; };
  var isExcel = function (n) { return /\.(xlsx|xlsm|xlsb|xls)$/i.test(n) && !/^~\$/.test(n.split('/').pop()); };

  function buildStep1() {
    var hint = document.querySelector('#step1 > p.hint');
    if (hint) hint.innerHTML = 'Pilih <b>folder</b> berisi file sumber apa adanya (mis. SLA DSE, Skor Internal Sales &amp; KAM, SLA MDI, SLA SDP). Semua file Excel di folder itu beserta sheet-nya akan tampil, lalu SandraHub otomatis mengenali sheet Internal Sales, MDI, SDP, dan Master_Mapping, langsung membacanya, dan membuka Tahap 2. Pilihan sheet tetap bisa diubah di sini. File dibaca di browser, tidak diunggah ke server.';
    var h2 = document.querySelector('#step1 .panel-head h2');
    if (h2) h2.textContent = '1. Upload folder data';
    var dz = document.getElementById('dropzone');
    if (dz) dz.style.display = 'none';
    var nextBtn = document.querySelector('#step1Actions .btn-primary');
    if (nextBtn) nextBtn.textContent = 'Lanjut: Visualisasi →';
    var box = document.createElement('div');
    box.id = 'pfFolder';
    box.innerHTML = '<div class="dropzone pf-fdrop" id="pfDrop">'
      + '<div class="icon">📁</div>'
      + '<div><span class="cta" id="pfDropCta">Klik untuk pilih folder</span> atau drag &amp; drop folder / file di sini</div>'
      + '<div class="hint" style="margin-top:6px; margin-left:0;">.xlsx, .xlsm, .xlsb, .xls — subfolder ikut dibaca. <a href="#" id="pfPickFiles">Pilih file satu per satu</a></div>'
      + '<input type="file" id="pfDirInput" webkitdirectory directory multiple style="display:none">'
      + '<input type="file" id="pfFileInput" multiple accept=".xlsx,.xlsm,.xlsb,.xls" style="display:none">'
      + '</div><div id="pfFolderBody"></div>';
    var info = document.getElementById('fileInfo');
    info.parentNode.insertBefore(box, info);
    var drop = document.getElementById('pfDrop'), dirIn = document.getElementById('pfDirInput'), fileIn = document.getElementById('pfFileInput');
    drop.addEventListener('click', function (e) { if (e.target.id === 'pfPickFiles' || e.target.tagName === 'INPUT') return; dirIn.click(); });
    document.getElementById('pfPickFiles').addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); fileIn.click(); });
    dirIn.addEventListener('change', function () { setFiles(Array.from(dirIn.files)); dirIn.value = ''; });
    fileIn.addEventListener('change', function () { setFiles(Array.from(fileIn.files)); fileIn.value = ''; });
    drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('drag'); });
    drop.addEventListener('dragleave', function () { drop.classList.remove('drag'); });
    drop.addEventListener('drop', function (e) {
      e.preventDefault(); drop.classList.remove('drag');
      var items = Array.from(e.dataTransfer.items || []).map(function (it) { return it.webkitGetAsEntry && it.webkitGetAsEntry(); }).filter(Boolean);
      if (!items.length) { setFiles(Array.from(e.dataTransfer.files || [])); return; }
      Promise.all(items.map(walkEntry)).then(function (lists) { setFiles([].concat.apply([], lists)); });
    });
  }
  // Isi folder hasil drag & drop (rekursif).
  function walkEntry(entry, path) {
    path = path || '';
    if (entry.isFile) return new Promise(function (ok) { entry.file(function (f) { f._path = path + f.name; ok([f]); }, function () { ok([]); }); });
    if (!entry.isDirectory) return Promise.resolve([]);
    return new Promise(function (ok) {
      var rd = entry.createReader(), all = [];
      (function more() {
        rd.readEntries(function (ents) {
          if (!ents.length) { Promise.all(all.map(function (en) { return walkEntry(en, path + entry.name + '/'); })).then(function (l) { ok([].concat.apply([], l)); }); return; }
          all = all.concat(Array.from(ents)); more();
        }, function () { ok([]); });
      })();
    });
  }

  function setFiles(list) {
    var xs = list.filter(function (f) { return isExcel(f.name); });
    if (!xs.length) { toast(list.length ? 'Tidak ada file Excel (.xlsx / .xlsm / .xlsb / .xls) di pilihan itu.' : 'Tidak ada file yang terbaca.'); return; }
    var pathOf = function (f) { return f._path || f.webkitRelativePath || f.name; };
    var root = pathOf(xs[0]).split('/');
    F.folder = root.length > 1 ? root[0] : '';
    F.files = xs.sort(function (a, b) { return pathOf(a).localeCompare(pathOf(b), 'id', { numeric: true }); }).map(function (f) {
      var p = pathOf(f);
      return { file: f, name: f.name, path: F.folder && p.indexOf(F.folder + '/') === 0 ? p.slice(F.folder.length + 1) : p, size: f.size, sheets: null, err: '' };
    });
    F.sel = {};
    F.auto = null;
    F.status = '';
    F.result = null;
    document.getElementById('pfDropCta').textContent = 'Klik untuk ganti folder';
    document.getElementById('pfDrop').classList.add('has-file');
    renderFolder();
    // Daftar sheet dibaca satu per satu supaya tidak berebut memori.
    F.files.reduce(function (pr, fe) {
      return pr.then(function () {
        return listSheets(fe.file).then(function (s) { fe.sheets = s; }, function (err) { fe.sheets = []; fe.err = 'Tidak bisa dibaca: ' + (err && err.message || err); }).then(function () {
          renderFolder();
        });
      });
    }, Promise.resolve()).then(function () {
      // Sheet dikenali otomatis; pilihan terakhir pengguna (file + sheet yang sama) didahulukan.
      return autoDetect().then(function (auto) {
        F.auto = auto;
        F.sel = Object.assign({}, auto);
        restorePick();
        F.status = '';
        renderFolder();
        var ada = ['isSum', 'isPeople', 'mdi', 'sdp'].some(function (k) { return [].concat(F.sel[k] || []).filter(Boolean).length; });
        if (ada) readSelected(true);
        else toast('Sheet Internal Sales / MDI / SDP tidak dikenali otomatis. Silakan pilih manual di bawah.');
      });
    });
  }

  /* ============ Deteksi otomatis sheet per bagian ============
   * Tiap sheet cukup diintip ±400 KB XML pertamanya (beberapa puluh baris), lalu dinilai
   * dari isi header-nya. Pengguna tetap bisa mengubah pilihan di Tahap 1.
   */
  var PEEK_BYTES = 150000;
  function inflateHead(file, st, cs, method, limit) {
    if (method === 0) return sliceBuf(file, st, Math.min(st + cs, st + limit));
    var rd = file.slice(st, st + cs).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    var parts = [], n = 0;
    return (function next() {
      return rd.read().then(function (r) {
        if (!r.done) { parts.push(r.value); n += r.value.length; }
        if (r.done || n >= limit) {
          if (!r.done) rd.cancel().catch(function () {});
          var out = new Uint8Array(n), o = 0;
          parts.forEach(function (p) { out.set(p, o); o += p.length; });
          return out;
        }
        return next();
      });
    })();
  }
  // Intip semua sheet satu file -> { namaSheet: baris-baris awal }
  function peekFile(file) {
    return zipOpen(file).then(function (z) {
      if (!z.entry) throw new Error('bukan xlsx');
      return Promise.all(['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', '[Content_Types].xml', '_rels/.rels', 'xl/styles.xml', 'xl/sharedStrings.xml'].map(z.get)).then(function (r) {
        if (!r[0] || !r[1] || !r[2]) throw new Error('bukan xlsx');
        var wbx = u8text(r[0]), rels = u8text(r[1]);
        var tags = wbx.match(/<sheet\b[^>]*>/g) || [];
        var targets = tags.map(function (t) {
          var rel = (rels.match(/<Relationship\b[^>]*>/g) || []).filter(function (x) { return attr(x, 'Id') === attr(t, 'r:id'); })[0];
          var tg = rel && attr(rel, 'Target');
          return tg ? (tg.charAt(0) === '/' ? tg.slice(1) : 'xl/' + tg.replace(/^\.\//, '')) : null;
        });
        return targets.reduce(function (pr, tg) {
          return pr.then(function (acc) {
            var en = tg && z.entry(tg);
            if (!en) { acc.push(null); return acc; }
            return z.dataStart(en).then(function (st) { return inflateHead(file, st, en.cs, en.m, PEEK_BYTES); }).then(function (u8) {
              var x = u8text(u8);
              // Cukup 40 baris pertama untuk mengenali header.
              var pos = -1;
              for (var k = 0; k < 40; k++) { var nx = x.indexOf('</row>', pos + 1); if (nx < 0) break; pos = nx; }
              if (k === 40) x = x.slice(0, pos + 6);
              if (x.indexOf('</sheetData>') < 0 && !/<sheetData\s*\/>/.test(x)) {
                var cut = x.lastIndexOf('</row>');
                x = cut < 0 ? x.replace(/<sheetData>[\s\S]*$/, '') + '<sheetData/></worksheet>' : x.slice(0, cut + 6) + '</sheetData></worksheet>';
              }
              acc.push(new TextEncoder().encode(x));
              return acc;
            });
          });
        }, Promise.resolve([])).then(function (bodies) {
          var files = { 'xl/workbook.xml': new TextEncoder().encode(wbx.replace(/<definedNames>[\s\S]*?<\/definedNames>/, '')), 'xl/_rels/workbook.xml.rels': r[1], '_rels/.rels': r[3] };
          if (r[4]) files['xl/styles.xml'] = r[4];
          if (r[5]) files['xl/sharedStrings.xml'] = r[5];
          targets.forEach(function (tg, i) { if (tg) files[tg] = bodies[i] || new TextEncoder().encode('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>'); });
          files['[Content_Types].xml'] = new TextEncoder().encode(u8text(r[2]).replace(/<Override\b[^>]*\/>/g, function (m) { var pn = attr(m, 'PartName'); return pn && files[pn.replace(/^\//, '')] ? m : ''; }));
          var cfb = XLSX.CFB.utils.cfb_new({ type: 'zip' });
          Object.keys(files).forEach(function (n) { if (files[n]) XLSX.CFB.utils.cfb_add(cfb, n, files[n]); });
          var wb = XLSX.read(XLSX.CFB.write(cfb, { fileType: 'zip', type: 'array', compression: false }), { type: 'array', sheetRows: 40, cellFormula: false, cellHTML: false, cellText: false });
          var o = {};
          wb.SheetNames.forEach(function (n) { o[n] = toRows(wb.Sheets[n]); });
          return o;
        });
      });
    }).catch(function () {
      // .xls / .xlsb / zip64: baca biasa, 40 baris pertama saja.
      return file.arrayBuffer().then(function (b) {
        var wb = XLSX.read(new Uint8Array(b), { type: 'array', sheetRows: 40 });
        var o = {};
        wb.SheetNames.forEach(function (n) { o[n] = toRows(wb.Sheets[n]); });
        return o;
      });
    });
  }
  function headRowWith(rows, test) {
    for (var i = 0; i < Math.min(rows.length, 15); i++) { var t = (rows[i] || []).map(norm); if (test(t)) return { i: i, t: t }; }
    return null;
  }
  // Nilai kecocokan sheet untuk tiap bagian (0 = tidak cocok).
  function classify(rows, name) {
    var nm = norm(name), sc = {};
    if (!rows || !rows.length) return sc;
    var blocks = 0, firstBlock = -1;
    for (var i = 0; i < rows.length - 1; i++) if (isHeaderAt(rows, i)) { blocks++; if (firstBlock < 0) firstBlock = i; }
    var isRep = /REPORT/.test(nm);
    if (blocks >= 2) sc.isSum = 10 + (isRep ? 2 : 0);
    if (blocks === 1) {
      var h = (rows[firstBlock] || []).map(norm), firstKpi = h.findIndex(function (c) { return kpiOf(c); });
      var dims = h.slice(0, firstKpi < 0 ? h.length : firstKpi);
      var roleC = dims.indexOf('ROLE'), data = rows[firstBlock + 2] || [];
      var pimpinan = /HOA|HOR|HOC|KAM/.test(nm) || (roleC >= 0 && /^(HOA|HOR|HOC|KAM)$/.test(norm(data[roleC])));
      if (dims.some(isNameCol) && !pimpinan) sc.isPeople = 5 + (/SKOR|SCORE/.test(nm) ? 5 : 0);
    }
    var mh = headRowWith(rows, function (t) { return t.indexOf('EMAIL_TO') >= 0; });
    if (mh) sc.map = 10 + (/MAPPING/.test(nm) ? 2 : 0);
    var eh = headRowWith(rows, function (t) { return t.some(isNameCol) && t.some(function (c) { return /^(EMAIL|E-MAIL)$/.test(c); }); });
    if (eh && !mh) sc.isEmail = 5 + (/PARTICIPANT|PESERTA/.test(nm) ? 5 : 0);
    var flat = function (re) {
      var fh = headRowWith(rows, function (t) { return t.some(function (c) { return re.test(c); }) && t.some(function (c) { return kpiOf(c) === 'score'; }); });
      if (!fh) return 0;
      var kpis = KPIS.filter(function (k) { return fh.t.some(function (c) { return kpiOf(c) === k.id; }); }).length;
      if (kpis < 2) return 0;
      var lebar = fh.t.filter(Boolean).length;
      return 5 + (isRep ? 4 : 0) + (lebar > 18 ? -3 : 0);
    };
    var m = flat(/PARTNER_NAME/); if (m > 0) sc.mdi = m + (/^MDI$/.test(nm) ? 3 : 0);
    var s = flat(/^ID_MIM3$/); if (s > 0) sc.sdp = s + (/^SDP$/.test(nm) ? 3 : 0);
    return sc;
  }
  function autoDetect() {
    var cand = {};
    SLOTS.forEach(function (s) { cand[s.k] = []; });
    return F.files.reduce(function (pr, fe, i) {
      return pr.then(function () {
        if (!fe.sheets || !fe.sheets.length) return;
        F.status = 'Mengenali isi ' + fe.path + '…';
        renderFolder();
        return peekFile(fe.file).then(function (o) {
          fe.sheets.forEach(function (sh) {
            var sc = classify(o[sh.name], sh.name);
            Object.keys(sc).forEach(function (k) { cand[k].push({ v: i + '::' + sh.name, sc: sc[k], file: i }); });
          });
        }, function () { /* file tidak bisa diintip: lewati */ });
      });
    }, Promise.resolve()).then(function () {
      var auto = {};
      SLOTS.forEach(function (s) {
        var list = cand[s.k].sort(function (a, b) { return b.sc - a.sc; });
        if (!list.length) return;
        if (s.multi) {
          // Sheet per sales: semua sheet bernilai tertinggi dari file yang sama (mis. SKOR DSO + SKOR DSP).
          auto[s.k] = list.filter(function (c) { return c.sc === list[0].sc && c.file === list[0].file; }).map(function (c) { return c.v; });
        } else auto[s.k] = list[0].v;
      });
      // Daftar email Internal Sales sudah ikut di Master_Mapping (TYPE INTERNAL SALES) bila tidak ada sheet peserta.
      return auto;
    });
  }

  // Pilihan terakhir diingat per nama file + nama sheet (localStorage browser ini).
  function savePick() {
    var o = {};
    Object.keys(F.sel).forEach(function (k) {
      o[k] = [].concat(F.sel[k]).filter(Boolean).map(function (v) { var x = splitVal(v); return x && { file: F.files[x.i].name, sheet: x.sheet }; }).filter(Boolean);
    });
    try { localStorage.setItem(PICK_KEY, JSON.stringify(o)); } catch (e) { /* abaikan */ }
  }
  function restorePick() {
    var o = null;
    try { o = JSON.parse(localStorage.getItem(PICK_KEY) || 'null'); } catch (e) { o = null; }
    if (!o) return;
    SLOTS.forEach(function (s) {
      var vals = (o[s.k] || []).map(function (p) {
        var i = F.files.findIndex(function (fe) { return fe.name === p.file && (fe.sheets || []).some(function (x) { return x.name === p.sheet; }); });
        return i >= 0 ? i + '::' + p.sheet : '';
      }).filter(Boolean);
      if (vals.length) F.sel[s.k] = s.multi ? vals : vals[0];
    });
  }
  function splitVal(v) { var m = /^(\d+)::([\s\S]*)$/.exec(v || ''); return m ? { i: +m[1], sheet: m[2] } : null; }
  function sheetOptions(cur) {
    var o = '<option value="">— tidak dipakai —</option>';
    F.files.forEach(function (fe, i) {
      if (!fe.sheets || !fe.sheets.length) return;
      o += '<optgroup label="' + esc(fe.path) + '">' + fe.sheets.map(function (s) {
        var v = i + '::' + s.name;
        return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(s.name) + (s.hidden ? ' (tersembunyi)' : '') + '</option>';
      }).join('') + '</optgroup>';
    });
    return o;
  }

  function renderFolder() {
    var body = document.getElementById('pfFolderBody');
    if (!F.files.length) { body.innerHTML = ''; return; }
    var loading = F.files.some(function (fe) { return !fe.sheets; }) || !!F.status;
    var h = '<div class="pf-fsec"><div class="pf-fhead"><b>' + (F.folder ? '📁 ' + esc(F.folder) : 'File terpilih') + '</b><span>' + F.files.length + ' file Excel' + (F.status ? ' · ' + esc(F.status) : loading ? ' · membaca daftar sheet…' : '') + '</span></div>'
      + '<div class="pf-flist">' + F.files.map(function (fe) {
        return '<div class="pf-frow"><div class="pf-fname"><span class="xlsx-icon pf-xi">' + esc(fe.name.split('.').pop().toUpperCase().slice(0, 4)) + '</span><div><div class="xlsx-name">' + esc(fe.path) + '</div><div class="xlsx-sub">' + fmtSize(fe.size)
          + (fe.sheets ? (fe.err ? ' · <span class="pf-ferr">' + esc(fe.err) + '</span>' : ' · ' + fe.sheets.length + ' sheet') : ' · membaca…') + '</div></div></div>'
          + (fe.sheets && fe.sheets.length ? '<div class="pf-fsheets">' + fe.sheets.map(function (s) { return '<span' + (s.hidden ? ' class="h"' : '') + '>' + esc(s.name) + '</span>'; }).join('') + '</div>' : '') + '</div>';
      }).join('') + '</div></div>';
    if (!loading) {
      h += '<div class="pf-fsec"><div class="pf-fhead"><b>Sheet untuk tiap bagian</b><span>Dipilih otomatis dari isi file. Ubah kalau perlu, lalu klik Baca data.</span></div><div class="pf-slots">'
        + SLOTS.map(function (s) {
          var vals = s.multi ? (F.sel[s.k] && F.sel[s.k].length ? F.sel[s.k] : ['']) : [F.sel[s.k] || ''];
          var res = F.result && F.result[s.k];
          var isAuto = F.auto && JSON.stringify([].concat(F.auto[s.k] || [])) === JSON.stringify([].concat(F.sel[s.k] || [])) && [].concat(F.sel[s.k] || []).filter(Boolean).length;
          return '<div class="pf-slot"><div class="pf-slab"><b>' + s.label + (isAuto ? ' <span class="pf-auto">otomatis</span>' : '') + '</b><small>' + s.desc + '</small></div><div class="pf-ssel">'
            + vals.map(function (v, n) {
              return '<div class="pf-sline"><select data-slot="' + s.k + '" data-n="' + n + '">' + sheetOptions(v) + '</select>'
                + (s.multi && vals.length > 1 ? '<button type="button" class="btn btn-secondary btn-sm" data-del="' + s.k + '" data-n="' + n + '" title="Hapus">✕</button>' : '') + '</div>';
            }).join('')
            + (s.multi ? '<button type="button" class="btn btn-secondary btn-sm" data-add="' + s.k + '">+ Tambah sheet</button>' : '')
            + (res ? '<div class="pf-sres ' + (res.ok ? 'ok' : 'bad') + '">' + esc(res.txt) + '</div>' : '')
            + '</div></div>';
        }).join('') + '</div>'
        + '<div class="pf-factions"><button type="button" class="btn btn-primary" id="pfReadBtn">Baca data terpilih →</button><span class="hint" id="pfReadMsg" style="margin:0;"></span></div></div>';
    }
    body.innerHTML = h;
    if (loading) return;
    body.querySelectorAll('select[data-slot]').forEach(function (sel) {
      sel.onchange = function () {
        var k = sel.getAttribute('data-slot'), n = +sel.getAttribute('data-n');
        if (SLOTS.filter(function (s) { return s.k === k; })[0].multi) { F.sel[k] = (F.sel[k] || ['']).slice(); F.sel[k][n] = sel.value; }
        else F.sel[k] = sel.value;
        if (F.result) F.result[k] = null;
      };
    });
    body.querySelectorAll('[data-add]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-add'); F.sel[k] = (F.sel[k] && F.sel[k].length ? F.sel[k] : ['']).concat(['']); renderFolder(); }; });
    body.querySelectorAll('[data-del]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-del'); F.sel[k] = (F.sel[k] || []).filter(function (_, i) { return i !== +b.getAttribute('data-n'); }); renderFolder(); }; });
    document.getElementById('pfReadBtn').onclick = readSelected;
  }

  function readSelected(otomatis) {
    var picks = {};
    SLOTS.forEach(function (s) { picks[s.k] = [].concat(F.sel[s.k] || []).filter(Boolean).map(splitVal).filter(Boolean); });
    if (!picks.isSum.length && !picks.isPeople.length && !picks.mdi.length && !picks.sdp.length) { toast('Pilih minimal satu sheet data: Internal Sales, MDI, atau SDP.'); return; }
    var byFile = {};
    Object.keys(picks).forEach(function (k) { picks[k].forEach(function (p) { (byFile[p.i] = byFile[p.i] || new Set()).add(p.sheet); }); });
    var btn = document.getElementById('pfReadBtn'), msg = document.getElementById('pfReadMsg');
    btn.disabled = true;
    var t0 = Date.now(), got = {};
    Object.keys(byFile).reduce(function (pr, i) {
      return pr.then(function () {
        msg.textContent = 'Membaca ' + F.files[i].path + '…';
        return readSheets(F.files[i].file, Array.from(byFile[i])).then(function (o) { got[i] = o; });
      });
    }, Promise.resolve()).then(function () {
      var rowsOf = function (p) { return got[p.i] && got[p.i][p.sheet]; };
      var src = { isPeople: picks.isPeople.map(rowsOf).filter(Boolean) };
      ['isSum', 'isEmail', 'mdi', 'sdp', 'map'].forEach(function (k) { src[k] = picks[k].length ? rowsOf(picks[k][0]) : null; });
      var d = buildData(src);
      var ket = function (p) { return F.files[p.i].name + ' › ' + p.sheet; };
      var cnt = {
        isSum: function () { return ['CIRCLE', 'REGION', 'AREA', 'CLUSTER'].filter(function (l) { return d.is[l] && d.is[l].length; }).map(function (l) { return d.is[l].length + ' ' + l.toLowerCase(); }).join(' · ') || 'tidak ada blok'; },
        isPeople: function () { return d.people.length + ' sales'; },
        isEmail: function () { return d.map.filter(function (m) { return /INTERNAL/.test(norm(m.TYPE)); }).length + ' orang'; },
        mdi: function () { return d.mdi.length + ' baris MDI'; },
        sdp: function () { return d.sdpRows.length + ' baris SDP'; },
        map: function () { return d.map.filter(function (m) { return !/INTERNAL/.test(norm(m.TYPE)) || !picks.isEmail.length; }).length + ' baris'; },
      };
      F.result = {};
      SLOTS.forEach(function (s) { if (picks[s.k].length) F.result[s.k] = { ok: true, txt: '✓ ' + cnt[s.k]() }; });
      F.sources = SLOTS.filter(function (s) { return picks[s.k].length; }).map(function (s) { return { label: s.label, ket: picks[s.k].map(ket).join(', ') }; });
      savePick();
      renderFolder();
      document.getElementById('pfReadMsg').textContent = 'Selesai dalam ' + ((Date.now() - t0) / 1000).toFixed(1).replace('.', ',') + ' detik.';
      loaded(d);
      if (otomatis) toast('Sheet dikenali otomatis dari folder. Kalau ada yang keliru, kembali ke Tahap 1 untuk mengubahnya.');
    }).catch(function (err) {
      btn.disabled = false;
      msg.textContent = '';
      toast((otomatis ? 'Pilihan otomatis belum pas — ' : 'Gagal membaca: ') + (err && err.message || err) + (otomatis ? ' Silakan cek pilihan sheet di bawah.' : ''));
    });
  }

  function loaded(d) {
    P.data = d;
    state.workbook = null;
    state.fileName = F.folder || (F.files[0] && F.files[0].name) || 'Performance Report';
    state.rows = d.sdpRows.map(flatSdpRow);
    state.columns = state.rows.length ? Object.keys(state.rows[0]) : [];
    sendStatus.clear();
    refreshRetryButton();
    document.getElementById('fileInfo').innerHTML = '<div class="filebar-group"><div class="filebar"><div><b>' + esc(state.fileName) + '</b>' + (d.tanggal ? ' · data per <b>' + esc(tanggalTxt()) + '</b>' : '') + '</div>'
      + '<div class="stat">' + (d.people ? d.people.length + ' sales · ' : '') + d.regions.length + ' region · ' + d.areas.length + ' area · ' + d.clusters.length + ' cluster · ' + d.mdi.length + ' MDI · ' + d.sdpRows.length + ' SDP · ' + d.map.length + ' baris penerima</div></div>'
      + (d.warn.length ? '<div class="filebar pf-fwarn">' + d.warn.map(function (w) { return '<div>⚠ ' + esc(w) + '</div>'; }).join('') + '</div>' : '') + '</div>';
    document.getElementById('rawPreviewWrap').innerHTML = '';
    document.getElementById('step1Actions').style.display = 'flex';
    var t = d.tanggal || new Date();
    document.getElementById('perfPeriode').value = t.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    renderDashboard();
    P.edit = { hor: null, hoa: null };
    renderHoaEditor();
    renderMatchInfo();
    goStep(2);
  }
  // Kompatibel dengan dropzone lama (kalau dipanggil): 1 file = folder berisi 1 file.
  window.handleFile = function (file) { setFiles([file]); };

  /* ======================= Hook ke Blast Email Report ======================= */
  var origSwitch = window.switchAppMode;
  window.switchAppMode = function (mode) { origSwitch(mode); applyLabels(); };
  function applyLabels() {
    document.title = 'Performance Report — Sales & Distribution Sumatera';
    var sub = document.getElementById('appSubtitle');
    if (sub) sub.textContent = 'Performance Report — pencapaian Internal Sales, MDI & SDP';
    var btn = document.getElementById('modeBtnEmail');
    if (btn) { var sp = btn.querySelector('span'); if (sp) sp.textContent = 'Performance Report'; }
  }
  if (typeof stepsMeta !== 'undefined') {
    stepsMeta[0][1] = 'Upload Folder';
    stepsMeta[0][2] = 'Pilih folder file sumber, lalu pilih sheet untuk Internal Sales, MDI, SDP, dan penerima.';
    stepsMeta[1][1] = 'Visual & Atur';
    stepsMeta[1][2] = 'Lihat visualisasi pencapaian, lalu pilih jenis email: Head of Area, per MDI, atau per SDP.';
  }

  window.buildGroupsAndGoStep3 = function () {
    if (!P.data) { toast('Upload file Excel performa dulu.'); return; }
    state.sender = { name: document.getElementById('senderName').value.trim(), email: document.getElementById('senderEmail').value.trim() };
    if (!state.sender.email) { toast('Pengirim belum termuat dari server. Tunggu sebentar lalu coba lagi.'); return; }
    var groups = buildGroups();
    if (!groups.length) { toast('Tidak ada penerima untuk jenis kiriman ini.'); return; }
    var label = { hor: 'Head of Region', hoa: 'Head of Area', is: 'Internal Sales', mdi: 'MDI', sdp: 'SDP' }[P.jenis];
    state.narrative = { judul: 'Performance Report ' + label, periode: P.periode, subjectTpl: '§subject', intro: '§insight', closing: '§closing' };
    var cols = Object.keys(groups[0].rows[0] || { Nama: '' });
    state.tableCols = cols.map(function (k) { return { key: k, label: k, included: true }; });
    groups.sort(function (a, b) { return (b.unmatched ? 1 : 0) - (a.unmatched ? 1 : 0) || a.name.localeCompare(b.name, 'id', { numeric: true }); });
    state.groups = groups;
    state.activeIndex = 0;
    renderRecipientList();
    renderMailCard();
    goStep(3);
  };

  var origFill = window.fillTemplate;
  window.fillTemplate = function (tpl, group) {
    if (group && group.perf && typeof tpl === 'string' && tpl.charAt(0) === '§') {
      var k = tpl.slice(1);
      return k === 'closing' ? closingTxt() : (group.perf[k] || '');
    }
    return origFill(tpl, group);
  };
  window.buildEmailBodyHtml = function (group) { return group.perf ? group.perf.html : ''; };
  window.groupExcelFilename = function (group) {
    var n = String((group.perf && group.perf.attName) || group.name || 'Performance Report').replace(/[\\/:*?"<>|]/g, '-').trim().slice(0, 90);
    return n + '.xlsx';
  };
  window.buildGroupExcelAttachment = function (group) {
    var wb = XLSX.utils.book_new();
    (group.perf.sheets || []).forEach(function (s) {
      var rows = s[1];
      var ws = rows.length ? XLSX.utils.json_to_sheet(rows) : XLSX.utils.aoa_to_sheet([['Tidak ada data']]);
      if (rows.length) {
        var keys = Object.keys(rows[0]);
        ws['!cols'] = keys.map(function (k) { return { wch: Math.min(40, Math.max(k.length, ...rows.map(function (r) { return String(r[k]).length; })) + 2) }; });
        // Kolom Ach & Score sebagai persen.
        var range = XLSX.utils.decode_range(ws['!ref']);
        keys.forEach(function (k, ci) {
          if (!/Ach$|^Score$/.test(k)) return;
          for (var ri = 1; ri <= range.e.r; ri++) { var cell = ws[XLSX.utils.encode_cell({ r: ri, c: ci })]; if (cell && typeof cell.v === 'number') cell.z = '0.0%'; }
        });
      }
      XLSX.utils.book_append_sheet(wb, ws, s[0]);
    });
    return { filename: window.groupExcelFilename(group), content: XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) };
  };
  window.autoSaveTemplateFromCurrentNarrative = async function () { /* Performance Report tidak menyimpan preset Blast */ };

  var origArchivePayload = window.buildRecipientArchivePayload;
  window.buildRecipientArchivePayload = function (group, status, err) {
    var o = origArchivePayload(group, status, err);
    var uji = splitEmails(P.sampleTo || '');
    if (uji.length) { o.emails = uji.join('; '); o.ccs = ''; o.subject = '[UJI] ' + o.subject; }
    return o;
  };
  var origSendGroup = window.sendGroupViaResend;
  window.sendGroupViaResend = async function (group) {
    var uji = splitEmails(P.sampleTo || '');
    if (uji.length) {
      // Mode sampling: kirim ke alamat uji saja, tanpa Cc, subjek diberi tanda [UJI].
      var salin = Object.assign({}, group, { emails: uji, ccs: [], perf: Object.assign({}, group.perf, { subject: '[UJI] ' + group.perf.subject }) });
      return origSendGroup(salin);
    }
    if (group.unmatched) throw new Error(group.unmatchedWhy || 'Penerima belum ada.');
    return origSendGroup(group);
  };

  window.confirmSendAll = function () {
    var siap = splitEmails(P.sampleTo || '').length ? state.groups.slice() : state.groups.filter(function (g) { return !g.unmatched; });
    var lewat = state.groups.length - siap.length;
    if (!siap.length) { toast('Belum ada penerima yang punya alamat To.'); return; }
    if (splitEmails(P.sampleTo || '').length) {
      document.getElementById('confirmText').textContent = 'MODE SAMPLING: ' + siap.length + ' email ' + state.narrative.judul + ' akan dikirim HANYA ke ' + P.sampleTo + ' (tanpa Cc, subjek [UJI]). Penerima asli tidak menerima apa pun. Lanjutkan?';
      document.getElementById('confirmModal').style.display = 'flex';
      document.getElementById('confirmModalOk').onclick = function () { closeConfirmModal(); startSendRun(siap, false); };
      return;
    }
    document.getElementById('confirmText').textContent = 'Kamu akan MENGIRIM LANGSUNG ' + siap.length + ' email ' + state.narrative.judul + ', masing-masing ke penerimanya sendiri.'
      + (lewat ? ' ' + lewat + ' penerima tanpa alamat (belum ada di Master_Mapping) DILEWATI.' : '')
      + ' Kalau di tengah jalan berubah pikiran, ada tombol "Jeda". Lanjutkan?';
    document.getElementById('confirmModal').style.display = 'flex';
    document.getElementById('confirmModalOk').onclick = function () { closeConfirmModal(); startSendRun(siap, false); };
  };

  var origRenderList = window.renderRecipientList;
  window.renderRecipientList = function () {
    origRenderList();
    var filter = (state.recipientFilter || '').trim().toLowerCase();
    var shown = state.groups.filter(function (g) { return !filter || g.name.toLowerCase().indexOf(filter) >= 0; });
    document.querySelectorAll('#recipientItems .recipient-item').forEach(function (el, i) {
      var g = shown[i];
      if (!g || !g.unmatched || sendStatus.get(g.key)) return;
      el.classList.add('perf-unmatched');
      var top = el.querySelector('.rtop');
      if (top) top.insertAdjacentHTML('beforeend', '<span class="rstatus err">Tanpa alamat</span>');
    });
    var un = state.groups.filter(function (g) { return g.unmatched; }).length;
    if (un) document.getElementById('recipientCount').textContent += ' · ' + un + ' tanpa alamat';
  };

  var origRenderCard = window.renderMailCard;
  window.renderMailCard = function () {
    origRenderCard();
    var g = state.groups[state.activeIndex];
    if (g && g.unmatched && !splitEmails(P.sampleTo || '').length) document.getElementById('mailCard').insertAdjacentHTML('afterbegin', '<div class="pf-warn">' + esc(g.unmatchedWhy) + ' Isi alamat To di bawah, atau email ini tidak akan dikirim.</div>');
    if (g) renderRecipientEditor(g);
    // Email berlebar tetap 820px: perkecil tampilan preview supaya muat tanpa geser ke samping.
    fitPreview();
    setTimeout(fitPreview, 60);
    var xs = document.querySelector('#mailCard .xlsx-sub');
    if (xs && g && g.perf) xs.textContent = 'Excel · ' + g.perf.sheets.map(function (s) { return s[0] + ' (' + s[1].length + ')'; }).join(' · ');
  };

  function fitPreview() {
    var mb = document.querySelector('#mailCard .mail-body');
    if (!mb || !mb.firstElementChild || !mb.clientWidth) return;
    var inner = mb.firstElementChild;
    inner.style.zoom = '';
    var cs = getComputedStyle(mb);
    var avail = mb.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0) - 4;
    var z = avail / Math.max(1, inner.getBoundingClientRect().width);
    if (z > 0 && z < 1) inner.style.zoom = z.toFixed(3);
  }
  window.addEventListener('resize', fitPreview);
  // Edit To/Cc per email sebelum kirim + mode sampling (kirim semua ke alamat uji).
  function renderRecipientEditor(g) {
    var host = document.getElementById('pfRcptEdit');
    if (!host) {
      host = document.createElement('div');
      host.id = 'pfRcptEdit';
      host.className = 'pf-edit';
      var card = document.getElementById('mailCard');
      card.parentNode.insertBefore(host, card);
    }
    var uji = P.sampleTo || '';
    host.innerHTML = '<div class="pf-edit-row"><label>🧪 Mode sampling</label><input id="pfSample" type="text" value="' + esc(uji) + '" placeholder="isi email uji, mis. emailmu sendiri">'
      + '<span class="token-hint" style="margin:0;">' + (splitEmails(uji).length ? '<b style="color:var(--bad-ink);">AKTIF:</b> semua email (satu atau semua penerima) dikirim HANYA ke alamat ini, tanpa Cc, subjek diawali [UJI].' : 'Kosongkan untuk kirim ke penerima asli.') + '</span></div>'
      + '<div class="pf-edit-row"><label>To</label><input id="pfEditTo" type="text" value="' + esc(g.emails.join('; ')) + '"></div>'
      + '<div class="pf-edit-row"><label>Cc</label><input id="pfEditCc" type="text" value="' + esc(g.ccs.join('; ')) + '"></div>'
      + '<div class="token-hint" style="margin:2px 0 0 0;">To/Cc di atas bisa diedit untuk email yang sedang ditampilkan (hanya untuk kiriman ini, Master_Mapping tidak berubah). Pisahkan beberapa alamat dengan <code>;</code>.</div>';
    var apply = function () {
      g.emails = splitEmails(document.getElementById('pfEditTo').value);
      g.ccs = splitEmails(document.getElementById('pfEditCc').value);
      g.unmatched = !g.emails.length;
      if (!g.unmatched) g.unmatchedWhy = '';
      else if (!g.unmatchedWhy) g.unmatchedWhy = 'Alamat To kosong.';
      renderRecipientList();
      renderMailCard();
    };
    document.getElementById('pfEditTo').onchange = apply;
    document.getElementById('pfEditCc').onchange = apply;
    document.getElementById('pfSample').onchange = function (e) { P.sampleTo = e.target.value.trim(); renderMailCard(); };
  }

  /* ======================= Mulai ======================= */
  function init() {
    applyLabels();
    buildStep1();
    buildStep2();
    renderStepsNav();
    loadSavedLeaders();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
