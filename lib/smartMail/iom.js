// lib/smartMail/iom.js — IOM Payout (Inter Office Memo / Nota Dinas) untuk Smart Mail Sumatera.
//
// Satu template umum untuk semua jenis IOM Payout (ONO, Champions, Voucher Game, Adjustment, dst):
// kop & footer Indosat, nomor, Kepada/Dari/Hal, bagian bernomor (teks, tabel dari Excel, hitung pajak),
// lampiran, dan blok penandatangan. Halaman public/report-merge/iom.html mengirim isi IOM sebagai JSON;
// HTML selalu dibuat di server dari JSON itu (semua teks di-escape), lalu dirender jadi PDF A4 dengan
// Chromium yang sama dengan alur Partner SDP/MDI, atau jadi Word (.docx) lewat iomDocx.js.
// Tanda tangan TIDAK dilakukan di sini: draft diupload ke sistem e-approval kantor.
//
// Endpoint (dipanggil lewat /api/smart-mail/iom/...):
//   GET  /api/iom/penandatangan  daftar penandatangan bawaan + apakah file TTD-nya tersedia
//   POST /api/iom/preview        { doc } -> HTML pratinjau
//   POST /api/iom/pdf            { doc } -> file PDF
//   POST /api/iom/docx           { doc } -> file Word (.docx)
import path from 'path';
import fs from 'fs';

// Penandatangan yang biasa muncul di IOM Payout Circle Sumatera. Jabatan tetap bisa diubah per IOM.
// NIK sengaja tidak disimpan di kode: diisi di halaman sekali, lalu diingat browser (localStorage).
// Tanda tangan dilakukan lewat e-approval kantor, jadi dokumen ini hanya draft tanpa gambar TTD.
export const PENANDATANGAN = [
    { id: 'rengga', nama: 'Rengga Permana', jabatan: 'Head of Channel Operation' },
    { id: 'erna', nama: 'Erna Kurniawati', jabatan: 'VP-Head of Finance Operation' },
    { id: 'david', nama: 'David Ferdinand', jabatan: 'SVP-Head of Prepaid Sales & Distribution' },
    { id: 'agus', nama: 'Agus Sulistio', jabatan: 'EVP-Head of Circle Sumatera' },
];

const BULAN_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const BULAN_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// "96,760,558" / "96.760.558" / "(1,935,212)" / "-1.935.212" / 96760558 -> angka bulat (rupiah, tanpa desimal)
export const keAngka = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    const s = String(v ?? '').trim();
    if (!s || s === '-') return 0;
    const negatif = /^\(.*\)$/.test(s) || /^-/.test(s.replace(/^(rp\.?|idr)\s*/i, ''));
    // Desimal hanya dikenali kalau angka di belakang pemisah terakhir bukan 3 digit (mis. "2098574.5")
    const m = s.replace(/[^0-9.,]/g, '');
    let n;
    const last = Math.max(m.lastIndexOf('.'), m.lastIndexOf(','));
    if (last >= 0 && m.length - last - 1 !== 3) n = Number(m.slice(0, last).replace(/[.,]/g, '') + '.' + m.slice(last + 1));
    else n = Number(m.replace(/[.,]/g, ''));
    if (!Number.isFinite(n)) return 0;
    return negatif ? -n : n;
};

export const formatAngka = (n, gaya = 'en', kurung = true) => {
    const r = Math.round(Number(n) || 0);
    const t = Math.abs(r).toLocaleString(gaya === 'id' ? 'id-ID' : 'en-US');
    if (r < 0) return kurung ? `(${t})` : `-${t}`;
    return t;
};

// ---------------------------------------------------------------- terbilang
const SATUAN_EN = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const PULUHAN_EN = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const ratusanEn = (n) => {
    const out = [];
    if (n >= 100) { out.push(`${SATUAN_EN[Math.floor(n / 100)]} Hundred`); n %= 100; }
    if (n >= 20) { out.push(PULUHAN_EN[Math.floor(n / 10)] + (n % 10 ? `-${SATUAN_EN[n % 10]}` : '')); }
    else if (n > 0) out.push(SATUAN_EN[n]);
    return out.join(' ');
};
export const terbilangEn = (angka) => {
    let n = Math.round(Math.abs(Number(angka) || 0));
    if (n === 0) return 'Zero Rupiah';
    const skala = ['', 'Thousand', 'Million', 'Billion', 'Trillion'];
    const bagian = [];
    for (let i = 0; n > 0 && i < skala.length; i++) {
        const k = n % 1000;
        if (k) bagian.unshift(ratusanEn(k) + (skala[i] ? ` ${skala[i]}` : ''));
        n = Math.floor(n / 1000);
    }
    return `${bagian.join(' ')} Rupiah`;
};
const SATUAN_ID = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
const bilangId = (n) => {
    if (n < 12) return SATUAN_ID[n];
    if (n < 20) return `${bilangId(n - 10)} belas`;
    if (n < 100) return `${bilangId(Math.floor(n / 10))} puluh ${bilangId(n % 10)}`;
    if (n < 200) return `seratus ${bilangId(n - 100)}`;
    if (n < 1000) return `${bilangId(Math.floor(n / 100))} ratus ${bilangId(n % 100)}`;
    if (n < 2000) return `seribu ${bilangId(n - 1000)}`;
    if (n < 1e6) return `${bilangId(Math.floor(n / 1000))} ribu ${bilangId(n % 1000)}`;
    if (n < 1e9) return `${bilangId(Math.floor(n / 1e6))} juta ${bilangId(n % 1e6)}`;
    if (n < 1e12) return `${bilangId(Math.floor(n / 1e9))} miliar ${bilangId(n % 1e9)}`;
    return `${bilangId(Math.floor(n / 1e12))} triliun ${bilangId(n % 1e12)}`;
};
export const terbilangId = (angka) => {
    const n = Math.round(Math.abs(Number(angka) || 0));
    if (n === 0) return 'Nol Rupiah';
    const t = bilangId(n).replace(/\s+/g, ' ').trim();
    return `${t.replace(/(^|\s)\S/g, (c) => c.toUpperCase())} Rupiah`;
};

// ---------------------------------------------------------------- tabel
// Isi tabel = teks yang di-copy dari Excel (kolom dipisah TAB, baris dipisah ENTER; sel yang mengandung
// ENTER diberi tanda kutip oleh Excel) atau array baris dari upload Excel.
export const parseTsv = (teks) => {
    if (Array.isArray(teks)) return teks.map((r) => (Array.isArray(r) ? r : []).map((c) => String(c ?? '')));
    const s = String(teks ?? '').replace(/\r\n?/g, '\n');
    const rows = [];
    let row = [], cell = '', i = 0, kutip = false;
    while (i < s.length) {
        const ch = s[i];
        if (kutip) {
            if (ch === '"' && s[i + 1] === '"') { cell += '"'; i += 2; continue; }
            if (ch === '"') { kutip = false; i++; continue; }
            cell += ch; i++; continue;
        }
        if (ch === '"' && cell === '') { kutip = true; i++; continue; }
        if (ch === '\t') { row.push(cell); cell = ''; i++; continue; }
        if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
        cell += ch; i++;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    // buang baris kosong di akhir & kolom kosong di kanan
    while (rows.length && rows[rows.length - 1].every((c) => !String(c).trim())) rows.pop();
    let lebar = 0;
    rows.forEach((r) => r.forEach((c, j) => { if (String(c).trim()) lebar = Math.max(lebar, j + 1); }));
    return rows.map((r) => { const x = r.slice(0, lebar); while (x.length < lebar) x.push(''); return x; });
};

const ANGKA_RE = /^\(?-?\s*(rp\.?\s*|idr\s*)?[\d.,]+\)?%?$/i;
const isAngka = (s) => ANGKA_RE.test(String(s).trim()) || String(s).trim() === '-';

// Model tabel (dipakai HTML/PDF dan Word): baris -> sel { v, span, kanan }, plus penanda header/total.
export const modelTabel = (tabel) => {
    const rows = parseTsv(tabel?.isi ?? tabel?.rows ?? '');
    if (!rows.length) return null;
    const nHeader = Math.min(Math.max(Number(tabel?.header ?? 1) || 0, 0), rows.length);
    const lebar = rows[0].length;
    const totalOtomatis = tabel?.tebalTotal !== false;
    const baris = rows.map((r, ri) => {
        const header = ri < nHeader;
        const total = !header && totalOtomatis && ri === rows.length - 1 && /total|jumlah|grand/i.test(r.join(' '));
        const sel = [];
        for (let j = 0; j < lebar; j++) {
            const v = String(r[j] ?? '');
            // sel header kosong = lanjutan judul di kirinya (merge di Excel), digabung
            if (header && j > 0 && !v.trim() && sel.length && tabel?.gabungHeader !== false) { sel[sel.length - 1].span++; continue; }
            sel.push({ v, span: 1, kanan: !header && v.trim() !== '' && isAngka(v) });
        }
        return { header, header2: header && ri > 0, total, sel };
    });
    return { baris, lebar, kecil: lebar > 8, penuh: tabel?.penuh !== false };
};

const renderModelTabel = (m) => {
    if (!m) return '';
    const html = m.baris.map((b) => {
        const tag = b.header ? 'th' : 'td';
        return `<tr class="${b.header ? 'h' : ''}${b.total ? ' t' : ''}">${b.sel.map((c) => `<${tag}${c.span > 1 ? ` colspan="${c.span}"` : ''}${c.kanan ? ' class="r"' : ''}>${esc(c.v) || '&nbsp;'}</${tag}>`).join('')}</tr>`;
    }).join('');
    return `<table class="data${m.kecil ? ' kecil' : ''}${m.penuh ? '' : ' auto'}">${html}</table>`;
};

// ---------------------------------------------------------------- pajak
// baris: "Label <TAB> DPP [<TAB> VAT <TAB> WHT]". VAT/WHT dihitung per baris (dibulatkan) kalau tidak diisi.
export const hitungPajak = (pajak = {}) => {
    const vatOn = pajak.vat !== false;
    const whtOn = pajak.wht !== false;
    const vatRate = pajak.vatRate === undefined || pajak.vatRate === '' ? 11 : Number(pajak.vatRate);
    const whtRate = pajak.whtRate === undefined || pajak.whtRate === '' ? 2 : Number(pajak.whtRate);
    const baris = parseTsv(pajak.isi || '')
        .filter((r) => r.some((c) => String(c).trim()))
        .filter((r) => !/^total$/i.test(String(r[0]).trim()))
        .filter((r) => r.length > 1 && /\d/.test(r[1]))
        .map((r) => {
            const dpp = keAngka(r[1]);
            const vat = vatOn ? (r[2] && /\d/.test(r[2]) ? keAngka(r[2]) : Math.round(dpp * vatRate / 100)) : 0;
            const whtRaw = whtOn ? (r[3] && /\d/.test(r[3]) ? Math.abs(keAngka(r[3])) : Math.round(dpp * whtRate / 100)) : 0;
            return { label: String(r[0]).trim(), dpp, vat, wht: -whtRaw, total: dpp + vat - whtRaw };
        });
    const sum = (k) => baris.reduce((a, b) => a + b[k], 0);
    return { baris, vatOn, whtOn, total: { dpp: sum('dpp'), vat: sum('vat'), wht: sum('wht'), total: sum('total') } };
};

// Tabel pajak sebagai model tabel biasa (angka sudah diformat).
export const modelPajak = (pajak, gaya) => {
    const h = hitungPajak(pajak || {});
    if (!h.baris.length) return { m: null, h };
    const f = (n) => formatAngka(n, gaya);
    const kol = [pajak.kolomLabel || 'Partner', pajak.kolomDpp || 'Net Value (DPP)'];
    if (h.vatOn) kol.push(pajak.kolomVat || 'VAT');
    if (h.whtOn) kol.push(pajak.kolomWht || 'WHT');
    kol.push(pajak.kolomTotal || 'Fee After Tax');
    const isi = pajak.ringkas ? [{ label: pajak.labelRingkas || h.baris[0].label, ...h.total }] : h.baris;
    const baris = (b, total) => ({ header: false, total, sel: [{ v: b.label, span: 1 }, { v: f(b.dpp), span: 1, kanan: true }, ...(h.vatOn ? [{ v: f(b.vat), span: 1, kanan: true }] : []), ...(h.whtOn ? [{ v: f(b.wht), span: 1, kanan: true }] : []), { v: f(b.total), span: 1, kanan: true }] });
    const m = { lebar: kol.length, kecil: false, penuh: pajak.penuh !== false,
        baris: [{ header: true, total: false, sel: kol.map((v) => ({ v, span: 1 })) }, ...isi.map((b) => baris(b, false)), baris({ label: 'TOTAL', ...h.total }, true)] };
    return { m, h };
};

// ---------------------------------------------------------------- teks
// Baris "- x" / "• x" = poin, "a. x" = sub-poin huruf, baris kosong = paragraf baru, **tebal**, {variabel}.
// Model teks: [{ t: 'p', baris: [str] } | { t: 'ul'|'ol', item: [str] }] (str masih teks mentah).
export const isiVariabel = (s, vars) => String(s ?? '').replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] !== undefined ? String(vars[k]) : m));
export const modelTeks = (teks, vars) => {
    const lines = isiVariabel(teks, vars).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let list = null, para = null;
    const tutup = () => { para = null; list = null; };
    for (const raw of lines) {
        const l = raw.trimEnd();
        let m;
        if (!l.trim()) { tutup(); continue; }
        if ((m = l.match(/^\s*[-•·*]\s+(.*)$/)) || (m = l.match(/^\s*([a-z])[.)]\s+(.*)$/))) {
            const t = m.length === 3 ? 'ol' : 'ul';
            para = null;
            if (!list || list.t !== t) { list = { t, item: [] }; out.push(list); }
            list.item.push(m[m.length - 1]);
            continue;
        }
        list = null;
        if (!para) { para = { t: 'p', baris: [] }; out.push(para); }
        para.baris.push(l.trim());
    }
    return out;
};
// "**a** b" -> [{ s: 'a', b: true }, { s: ' b', b: false }]
export const potongTebal = (s) => String(s).split(/(\*\*.+?\*\*)/).filter(Boolean).map((x) => (/^\*\*.+\*\*$/.test(x) ? { s: x.slice(2, -2), b: true } : { s: x, b: false }));
const inline = (s, vars) => potongTebal(isiVariabel(s, vars)).map((x) => (x.b ? `<b>${esc(x.s)}</b>` : esc(x.s))).join('');

// ---------------------------------------------------------------- aset
const cacheAset = {};
const dataUrlFile = (rootDir, rel, mime) => {
    const key = rel;
    if (cacheAset[key] !== undefined) return cacheAset[key];
    try { cacheAset[key] = `data:${mime};base64,${fs.readFileSync(path.join(rootDir, rel)).toString('base64')}`; }
    catch (e) { cacheAset[key] = ''; }
    return cacheAset[key];
};
const fontCss = (rootDir) => {
    const reg = dataUrlFile(rootDir, 'Indosat Regular.ttf', 'font/truetype');
    const med = dataUrlFile(rootDir, 'Indosat Medium.ttf', 'font/truetype');
    const bold = dataUrlFile(rootDir, 'INDOSAT BOLD.TTF', 'font/truetype');
    return [reg && `@font-face{font-family:'Indosat';src:url(${reg}) format('truetype');font-weight:400}`,
        med && `@font-face{font-family:'Indosat';src:url(${med}) format('truetype');font-weight:500}`,
        bold && `@font-face{font-family:'Indosat';src:url(${bold}) format('truetype');font-weight:700}`].filter(Boolean).join('\n');
};

const formatTanggal = (iso, bahasa) => {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
    const bulan = (bahasa === 'id' ? BULAN_ID : BULAN_EN)[d.getMonth()];
    return `${String(d.getDate()).padStart(2, '0')} ${bulan} ${d.getFullYear()}`;
};

// ---------------------------------------------------------------- dokumen
const CSS = `
@page { size: A4; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: 'Indosat', Arial, sans-serif; font-size: 10.5pt; color: #111; line-height: 1.38; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.isi { padding: 0 20mm 0 22mm; }
.judul { text-align: center; margin: 2mm 0 6mm; }
.judul .jenis { font-size: 12.5pt; text-decoration: underline; letter-spacing: .2px; }
.judul .no { font-size: 11pt; margin-top: 1mm; }
table.kop { border-collapse: collapse; margin: 0 0 3mm 8mm; font-size: 11pt; }
table.kop td { padding: 1.4mm 0; vertical-align: top; }
table.kop td.l { width: 34mm; }
table.kop td.c { width: 5mm; }
hr.garis { border: 0; border-top: 1px solid #555; margin: 2mm 0 6mm; }
.bagian { display: flex; gap: 0; margin: 0 0 4.5mm; }
.bagian .n { width: 9mm; flex: none; }
.bagian .b { flex: 1; min-width: 0; }
.bagian .jdl { font-weight: 500; margin-bottom: 1.5mm; }
.bagian.tebal .jdl { font-weight: 700; }
p { margin: 0 0 2mm; }
ul.poin { margin: 0 0 2mm; padding-left: 6mm; }
ol.huruf { margin: 0 0 2mm; padding-left: 6mm; list-style: lower-alpha; }
li { margin: 0 0 .6mm; }
table.data { border-collapse: collapse; width: 100%; margin: 1.5mm 0 3mm; font-size: 9pt; page-break-inside: auto; }
table.data.auto { width: auto; }
table.data.kecil { font-size: 7.6pt; }
table.data th, table.data td { border: 1px solid #8a8a8a; padding: .9mm 1.6mm; vertical-align: middle; }
table.data tr.h th { background: #3f3f3f; color: #fff; font-weight: 500; text-align: center; }
table.data tr.h + tr.h th { background: #6b6b6b; }
table.data td.r { text-align: right; white-space: nowrap; }
table.data tr.t td { font-weight: 700; background: #e6e6e6; }
table.data tr { page-break-inside: avoid; }
.catatan { font-size: 9.5pt; }
.ttd-wrap { page-break-inside: avoid; margin-top: 6mm; }
.ttd-tgl { margin-bottom: 5mm; }
.ttd-grid { display: grid; grid-template-columns: 1fr 1fr; column-gap: 12mm; row-gap: 8mm; }
.ttd { page-break-inside: avoid; }
.ttd .lbl { margin-bottom: .5mm; }
.ttd .jab { min-height: 5mm; }
.ttd .img { height: 24mm; display: flex; align-items: center; }
.ttd .img img { max-height: 22mm; max-width: 55mm; }
.ttd .nm { font-weight: 700; text-decoration: underline; }
.lampiran { page-break-before: always; }
.lampiran .jdl-lamp { font-weight: 700; font-size: 12pt; margin-bottom: 1mm; }
.lampiran .no-lamp { margin-bottom: 4mm; }
.pisah { page-break-before: always; }
/* pratinjau di layar (bukan PDF): halaman putih dengan kop & footer */
body.layar { background: #e9ecef; padding: 16px 0; }
body.layar .kertas { width: 210mm; min-height: 297mm; margin: 0 auto; background: #fff; box-shadow: 0 2px 12px rgba(0,0,0,.15); padding: 36mm 0 34mm; position: relative; overflow: hidden; }
body.layar .kertas .kop-l { position: absolute; top: 9mm; left: 20mm; height: 22mm; }
body.layar .kertas .foot { position: absolute; left: 20mm; right: 0; bottom: 0; height: 30mm; }
body.layar .lampiran, body.layar .pisah { page-break-before: auto; border-top: 2px dashed #f0a; margin-top: 10mm; padding-top: 8mm; position: relative; }
body.layar .lampiran::before, body.layar .pisah::before { content: 'halaman baru'; position: absolute; top: -9px; right: 0; font-size: 9px; background: #f0a; color: #fff; padding: 1px 6px; border-radius: 8px; }
`;

const footHtml = (circles) => `
<div style="position:relative;width:100%;height:100%;font-family:'Indosat',Arial,sans-serif;">
  <div style="position:absolute;left:0;bottom:10mm;font-size:7pt;line-height:1.25;color:#222;">
    <div style="font-size:8pt;">Head Office</div>Jalan Medan Merdeka Barat No. 21<br>Jakarta 10110, Indonesia<br>P: (62-21) 3000 3001
  </div>
  <div style="position:absolute;left:78mm;bottom:12mm;font-size:11pt;color:#222;">www.ioh.co.id</div>
  ${circles ? `<img src="${circles}" style="position:absolute;right:0;bottom:0;height:33mm;">` : ''}
</div>`;

/** Model dokumen IOM dari JSON halaman (dipakai renderIsi untuk PDF dan iomDocx.js untuk Word). */
export const modelDokumen = (doc = {}) => {
    const bahasa = doc.bahasa === 'id' ? 'id' : 'en';
    const gaya = doc.formatAngka === 'id' ? 'id' : 'en';
    const L = bahasa === 'id' ? { to: 'Kepada', from: 'Dari', subj: 'Hal' } : { to: 'To', from: 'From', subj: 'Subject' };
    const nomor = String(doc.nomor || '').trim();
    const kepada = (Array.isArray(doc.kepada) ? doc.kepada : String(doc.kepada || '').split('\n')).map((s) => String(s).trim()).filter(Boolean);
    const kop = [];
    (kepada.length ? kepada : ['']).forEach((k, i) => kop.push([i === 0 ? L.to : '', k]));
    kop.push([L.from, String(doc.dari || '')]);
    kop.push([L.subj, String(doc.hal || '')]);

    const varsUmum = {};
    const bagian = [];
    let no = 0;
    for (const s of Array.isArray(doc.bagian) ? doc.bagian : []) {
        if (!s || s.sembunyi) continue;
        let tabel = null;
        const vars = { ...varsUmum };
        if (s.jenis === 'pajak') {
            const { m, h } = modelPajak(s.pajak || {}, gaya);
            tabel = m;
            Object.assign(vars, {
                total: formatAngka(h.total.total, gaya, false), dpp: formatAngka(h.total.dpp, gaya, false),
                vat: formatAngka(h.total.vat, gaya, false), wht: formatAngka(Math.abs(h.total.wht), gaya, false),
                terbilang: bahasa === 'id' ? terbilangId(h.total.total) : terbilangEn(h.total.total),
                terbilang_en: terbilangEn(h.total.total), terbilang_id: terbilangId(h.total.total),
            });
            Object.assign(varsUmum, { total_pajak: vars.total, terbilang_pajak: vars.terbilang });
        } else if (s.tabel && (s.tabel.isi || s.tabel.rows)) {
            tabel = modelTabel(s.tabel);
        }
        if (!s.tanpaNomor) no++;
        bagian.push({
            no: s.tanpaNomor ? '' : `${no}.`, judul: s.judul ? isiVariabel(s.judul, vars) : '', tebal: Boolean(s.tebal), halamanBaru: Boolean(s.halamanBaru),
            teks: modelTeks(s.isi, vars), tabel, catatan: modelTeks(s.catatan, vars),
        });
    }
    if (String(doc.penutup || '').trim()) {
        if (!doc.penutupTanpaNomor) no++;
        bagian.push({ no: doc.penutupTanpaNomor ? '' : `${no}.`, judul: '', teks: modelTeks(doc.penutup, varsUmum), tabel: null, catatan: [] });
    }
    const ttd = (Array.isArray(doc.ttd) ? doc.ttd : []).filter((s) => s && (s.nama || s.jabatan))
        .map((s) => ({ label: String(s.label || 'Approved by:'), jabatan: String(s.jabatan || ''), nama: String(s.nama || ''), nik: String(s.nik || ''), lebar: Boolean(s.lebar) }));
    const lamp = doc.lampiran || {};
    const lampiran = lamp.aktif && (lamp.tabel?.isi || lamp.judul) ? {
        label: String(lamp.label || 'ATTACHMENT'), no: nomor ? `No. ${nomor}` : '', judul: lamp.judul ? isiVariabel(lamp.judul, varsUmum) : '',
        tabel: modelTabel(lamp.tabel || {}), catatan: modelTeks(lamp.catatan, varsUmum),
    } : null;
    return {
        jenis: String(doc.jenis || 'INTER OFFICE MEMO'), nomorTeks: nomor ? `${doc.tanpaNo ? '' : 'No. '}${nomor}` : '',
        kop, bagian, tanggal: `${String(doc.tempat || 'Medan')}, ${formatTanggal(doc.tanggal, bahasa)}`, ttd, lampiran,
    };
};

/** Isi IOM (tanpa kop/footer halaman). */
export const renderIsi = (doc = {}) => {
    const M = modelDokumen(doc);
    const teks = (blok) => blok.map((b) => (b.t === 'p'
        ? `<p>${b.baris.map((l) => inline(l)).join('<br>')}</p>`
        : `<${b.t} class="${b.t === 'ul' ? 'poin' : 'huruf'}">${b.item.map((i) => `<li>${inline(i)}</li>`).join('')}</${b.t}>`)).join('');
    const bagian = M.bagian.map((s) => `<div class="bagian${s.tebal ? ' tebal' : ''}${s.halamanBaru ? ' pisah' : ''}"><div class="n">${s.no}</div><div class="b">`
        + (s.judul ? `<div class="jdl">${inline(s.judul)}</div>` : '') + teks(s.teks) + renderModelTabel(s.tabel)
        + (s.catatan.length ? `<div class="catatan">${teks(s.catatan)}</div>` : '') + '</div></div>').join('');
    // TTD lewat e-approval kantor: blok penandatangan hanya berisi label, jabatan, ruang kosong, nama, NIK.
    const ttd = M.ttd.length ? `<div class="ttd-wrap"><div class="ttd-tgl">${esc(M.tanggal)}</div><div class="ttd-grid">${M.ttd.map((s) => `<div class="ttd"${s.lebar ? ' style="grid-column:1 / span 2"' : ''}>`
        + `<div class="lbl">${esc(s.label)}</div><div class="jab">${esc(s.jabatan).replace(/\n/g, '<br>')}</div><div class="img"></div>`
        + `<div class="nm">${esc(s.nama)}</div><div>NIK: ${esc(s.nik)}</div></div>`).join('')}</div></div>` : '';
    const L = M.lampiran;
    const lamp = L ? `<div class="lampiran"><div class="jdl-lamp">${esc(L.label)}</div><div class="no-lamp">${esc(L.no)}</div>`
        + (L.judul ? `<p>${inline(L.judul)}</p>` : '') + renderModelTabel(L.tabel) + teks(L.catatan) + '</div>' : '';
    return `<div class="isi"><div class="judul"><div class="jenis">${esc(M.jenis)}</div><div class="no">${esc(M.nomorTeks) || '&nbsp;'}</div></div>`
        + `<table class="kop">${M.kop.map(([l, v]) => `<tr><td class="l">${esc(l)}</td><td class="c">:</td><td>${esc(v)}</td></tr>`).join('')}</table><hr class="garis">`
        + bagian + ttd + lamp + '</div>';
};

export const renderHtml = (doc, rootDir, { layar = false } = {}) => {
    const logo = dataUrlFile(rootDir, 'ioh-logo.png', 'image/png');
    const circles = dataUrlFile(rootDir, 'ioh-circles.png', 'image/png');
    const isi = renderIsi(doc);
    const body = layar
        ? `<body class="layar"><div class="kertas">${logo ? `<img class="kop-l" src="${logo}">` : ''}${isi}<div class="foot">${footHtml(circles)}</div></div></body>`
        : `<body>${isi}</body>`;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(doc?.hal || 'IOM Payout')}</title><style>${fontCss(rootDir)}\n${CSS}</style></head>${body}</html>`;
};

const namaFileAman = (doc) => {
    const dasar = [String(doc?.nomor || '').split('/')[0], doc?.hal || 'IOM Payout'].filter((x) => String(x).trim()).join(' - ');
    return (dasar.replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) || 'IOM Payout') + '.pdf';
};

export function registerIomRoutes(app, { getBrowser, rootDir }) {
    app.get('/api/iom/penandatangan', async (req, res) => {
        res.json({ success: true, data: PENANDATANGAN });
    });

    app.post('/api/iom/preview', async (req, res) => {
        try {
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.send(renderHtml(req.body?.doc || {}, rootDir, { layar: true }));
        } catch (e) {
            res.status(400).json({ success: false, error: `Pratinjau gagal: ${e.message}` });
        }
    });

    app.post('/api/iom/docx', async (req, res) => {
        try {
            const { buatDocx } = await import('./iomDocx.js');
            const buf = await buatDocx(req.body?.doc || {}, rootDir);
            const nama = namaFileAman(req.body?.doc).replace(/\.pdf$/, '.docx');
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
            res.setHeader('Content-Disposition', `attachment; filename="${nama.replace(/[^\x20-\x7e]/g, '-')}"; filename*=UTF-8''${encodeURIComponent(nama)}`);
            res.send(buf);
        } catch (e) {
            console.error('[smart-mail] IOM Word gagal:', e.message);
            res.status(500).json({ success: false, error: `File Word gagal dibuat: ${e.message}` });
        }
    });

    app.post('/api/iom/pdf', async (req, res) => {
        const doc = req.body?.doc || {};
        let browser;
        try {
            const logo = dataUrlFile(rootDir, 'ioh-logo.png', 'image/png');
            const circles = dataUrlFile(rootDir, 'ioh-circles.png', 'image/png');
            browser = await getBrowser();
            const page = await browser.newPage();
            await page.setContent(renderHtml(doc, rootDir), { waitUntil: 'load', timeout: 45000 });
            const pdf = await page.pdf({
                format: 'A4',
                printBackground: true,
                displayHeaderFooter: true,
                margin: { top: '36mm', bottom: '34mm', left: '0', right: '0' },
                headerTemplate: `<div style="width:100%;margin:0;padding:9mm 0 0 20mm;-webkit-print-color-adjust:exact;">${logo ? `<img src="${logo}" style="height:22mm;">` : ''}</div>`,
                footerTemplate: `<div style="width:100%;height:34mm;margin:0;padding:0 0 0 20mm;-webkit-print-color-adjust:exact;">${footHtml(circles)}</div>`,
            });
            await page.close();
            const nama = namaFileAman(doc);
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `inline; filename="${nama.replace(/[^\x20-\x7e]/g, '-')}"; filename*=UTF-8''${encodeURIComponent(nama)}`);
            res.send(Buffer.from(pdf));
        } catch (e) {
            console.error('[smart-mail] IOM PDF gagal:', e.message);
            res.status(500).json({ success: false, error: `PDF gagal dibuat: ${e.message}` });
        } finally {
            if (browser) await browser.close().catch(() => {});
        }
    });
}
