// lib/smartMail/iomDocx.js — IOM Payout sebagai file Word (.docx), dari model yang sama dengan PDF (iom.js).
// File .docx dirakit langsung (Office Open XML + jszip, tanpa library tambahan) supaya draft masih bisa
// diedit di Word sebelum diupload ke e-approval: kop logo Indosat di header, footer Head Office +
// www.ioh.co.id + lingkaran Indosat, tabel asli Word (bisa diedit), blok penandatangan tanpa gambar TTD.
import path from 'path';
import fs from 'fs';
import JSZip from 'jszip';
import { modelDokumen, potongTebal } from './iom.js';

const x = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const MM = 56.7;            // twips per mm
const EMU_MM = 36000;       // EMU per mm
const FONT = 'Indosat';

const rPr = ({ b, u, sz = 21, color } = {}) => `<w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}"/>${b ? '<w:b/>' : ''}${u ? '<w:u w:val="single"/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>`;
const run = (t, o) => `<w:r>${rPr(o)}<w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
const runs = (t, o = {}) => potongTebal(t).map((s) => run(s.s, { ...o, b: o.b || s.b })).join('');
const para = (isi, { jc, ind, spAfter = 60, keep, pageBreak, border } = {}) => `<w:p><w:pPr>${keep ? '<w:keepNext/>' : ''}${pageBreak ? '<w:pageBreakBefore/>' : ''}${border ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="555555"/></w:pBdr>' : ''}<w:spacing w:before="0" w:after="${spAfter}" w:line="264" w:lineRule="auto"/>${ind ? `<w:ind w:left="${ind.left || 0}"${ind.hanging ? ` w:hanging="${ind.hanging}"` : ''}/>` : ''}${jc ? `<w:jc w:val="${jc}"/>` : ''}</w:pPr>${isi}</w:p>`;

const tanpaBorder = '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';

// Model tabel iom.js -> tabel Word. lebarTw = lebar total tabel (twips).
const tabelWord = (m, lebarTw, indTw = 0) => {
    if (!m) return '';
    const sz = m.kecil ? 15 : 18;
    const colW = Math.floor(lebarTw / m.lebar);
    const grid = Array.from({ length: m.lebar }, () => `<w:gridCol w:w="${colW}"/>`).join('');
    const rows = m.baris.map((b) => `<w:tr><w:trPr><w:cantSplit/>${b.header ? '<w:tblHeader/>' : ''}</w:trPr>${b.sel.map((c) => {
        const fill = b.header ? (b.header2 ? '6B6B6B' : '3F3F3F') : (b.total ? 'E6E6E6' : null);
        return `<w:tc><w:tcPr><w:tcW w:w="${colW * c.span}" w:type="dxa"/>${c.span > 1 ? `<w:gridSpan w:val="${c.span}"/>` : ''}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>`
            + para(run(c.v, { b: b.total || b.header, sz, color: b.header ? 'FFFFFF' : null }), { jc: b.header ? 'center' : (c.kanan ? 'right' : 'left'), spAfter: 0 }) + '</w:tc>';
    }).join('')}</w:tr>`).join('');
    return `<w:tbl><w:tblPr><w:tblW w:w="${m.penuh ? lebarTw : 0}" w:type="${m.penuh ? 'dxa' : 'auto'}"/>${indTw ? `<w:tblInd w:w="${indTw}" w:type="dxa"/>` : ''}<w:tblBorders><w:top w:val="single" w:sz="4" w:color="8A8A8A"/><w:left w:val="single" w:sz="4" w:color="8A8A8A"/><w:bottom w:val="single" w:sz="4" w:color="8A8A8A"/><w:right w:val="single" w:sz="4" w:color="8A8A8A"/><w:insideH w:val="single" w:sz="4" w:color="8A8A8A"/><w:insideV w:val="single" w:sz="4" w:color="8A8A8A"/></w:tblBorders><w:tblLayout w:type="${m.penuh ? 'fixed' : 'autofit'}"/><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`
        + para('', { spAfter: 80 });
};

// Model teks -> paragraf Word. ind = indent kiri (twips).
const teksWord = (blok, ind, sz = 21) => blok.map((b) => {
    if (b.t === 'p') return b.baris.map((l, i) => para(runs(l, { sz }), { ind: { left: ind }, spAfter: i === b.baris.length - 1 ? 100 : 0 })).join('');
    return b.item.map((it, i) => para(run(b.t === 'ul' ? '•\t' : `${String.fromCharCode(97 + i)}.\t`, { sz }) + runs(it, { sz }), { ind: { left: ind + 340, hanging: 340 }, spAfter: 40 })).join('');
}).join('');

const gambarInline = (rid, id, wMm, hMm, nama) => `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${Math.round(wMm * EMU_MM)}" cy="${Math.round(hMm * EMU_MM)}"/><wp:docPr id="${id}" name="${nama}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${nama}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(wMm * EMU_MM)}" cy="${Math.round(hMm * EMU_MM)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
// Lingkaran Indosat menempel di pojok kanan bawah halaman (anchor relatif ke halaman).
const gambarAnchor = (rid, id, wMm, hMm, nama) => `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:align>right</wp:align></wp:positionH><wp:positionV relativeFrom="page"><wp:align>bottom</wp:align></wp:positionV><wp:extent cx="${Math.round(wMm * EMU_MM)}" cy="${Math.round(hMm * EMU_MM)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="${nama}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${nama}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(wMm * EMU_MM)}" cy="${Math.round(hMm * EMU_MM)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';

export async function buatDocx(doc, rootDir) {
    const M = modelDokumen(doc);
    const lebarIsi = Math.round((210 - 22 - 20) * MM); // twips
    const IND = Math.round(9 * MM);                   // indent isi bagian bernomor
    const b = [];

    b.push(para(run(M.jenis, { u: true, sz: 25 }), { jc: 'center', spAfter: 0 }));
    b.push(para(run(M.nomorTeks, { sz: 22 }), { jc: 'center', spAfter: 200 }));
    // Kepada / Dari / Hal
    const kopRows = M.kop.map(([l, v]) => `<w:tr><w:tc><w:tcPr><w:tcW w:w="${Math.round(34 * MM)}" w:type="dxa"/></w:tcPr>${para(run(l, { sz: 22 }), { spAfter: 60 })}</w:tc><w:tc><w:tcPr><w:tcW w:w="${Math.round(5 * MM)}" w:type="dxa"/></w:tcPr>${para(run(':', { sz: 22 }), { spAfter: 60 })}</w:tc><w:tc><w:tcPr><w:tcW w:w="${lebarIsi - Math.round(47 * MM)}" w:type="dxa"/></w:tcPr>${para(run(v, { sz: 22 }), { spAfter: 60 })}</w:tc></w:tr>`).join('');
    b.push(`<w:tbl><w:tblPr><w:tblW w:w="${lebarIsi - Math.round(8 * MM)}" w:type="dxa"/><w:tblInd w:w="${Math.round(8 * MM)}" w:type="dxa"/>${tanpaBorder}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="${Math.round(34 * MM)}"/><w:gridCol w:w="${Math.round(5 * MM)}"/><w:gridCol w:w="${lebarIsi - Math.round(47 * MM)}"/></w:tblGrid>${kopRows}</w:tbl>`);
    b.push(para('', { border: true, spAfter: 240 }));

    for (const s of M.bagian) {
        const judul = s.judul ? runs(s.judul, { b: s.tebal }) : '';
        const pertama = s.judul || !s.teks.length ? null : s.teks[0];
        // nomor + judul dalam satu paragraf dengan indent gantung
        if (s.judul) b.push(para(run(s.no ? `${s.no}\t` : '\t') + judul, { ind: { left: IND, hanging: IND }, spAfter: 80, keep: true, pageBreak: s.halamanBaru }));
        else if (s.no || s.halamanBaru) b.push(para(run(s.no ? `${s.no}\t` : '\t') + (pertama && pertama.t === 'p' ? runs(pertama.baris[0]) : ''), { ind: { left: IND, hanging: IND }, spAfter: 80, pageBreak: s.halamanBaru }));
        let teks = s.teks;
        if (!s.judul && pertama && pertama.t === 'p' && (s.no || s.halamanBaru)) teks = [{ ...pertama, baris: pertama.baris.slice(1) }, ...s.teks.slice(1)].filter((x) => x.t !== 'p' || x.baris.length);
        b.push(teksWord(teks, IND));
        b.push(tabelWord(s.tabel, lebarIsi - IND, IND));
        if (s.catatan.length) b.push(teksWord(s.catatan, IND, 19));
    }

    if (M.ttd.length) {
        b.push(para(run(M.tanggal), { spAfter: 200, keep: true }));
        const kol = Math.floor(lebarIsi / 2);
        const sel = (t) => `<w:tc><w:tcPr><w:tcW w:w="${t ? kol * (t.lebar ? 2 : 1) : kol}" w:type="dxa"/>${t && t.lebar ? '<w:gridSpan w:val="2"/>' : ''}</w:tcPr>${t ? [
            para(run(t.label), { spAfter: 0, keep: true }),
            ...t.jabatan.split('\n').map((j) => para(run(j), { spAfter: 0, keep: true })),
            para('', { spAfter: 900, keep: true }),
            para(run(t.nama, { b: true, u: true }), { spAfter: 0, keep: true }),
            para(run(`NIK: ${t.nik}`), { spAfter: 240 }),
        ].join('') : para('')}</w:tc>`;
        const baris = [];
        let cur = [];
        for (const t of M.ttd) {
            if (t.lebar) { if (cur.length) { baris.push(cur); cur = []; } baris.push([t]); continue; }
            cur.push(t);
            if (cur.length === 2) { baris.push(cur); cur = []; }
        }
        if (cur.length) baris.push(cur);
        const rows = baris.map((r) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map(sel).join('')}${r.length === 1 && !r[0].lebar ? sel(null) : ''}</w:tr>`).join('');
        b.push(`<w:tbl><w:tblPr><w:tblW w:w="${lebarIsi}" w:type="dxa"/>${tanpaBorder}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="${kol}"/><w:gridCol w:w="${kol}"/></w:tblGrid>${rows}</w:tbl>`);
    }

    if (M.lampiran) {
        const L = M.lampiran;
        b.push(para(run(L.label, { b: true, sz: 24 }), { pageBreak: true, spAfter: 0 }));
        b.push(para(run(L.no), { spAfter: 160 }));
        if (L.judul) b.push(para(runs(L.judul), { spAfter: 100 }));
        b.push(tabelWord(L.tabel, lebarIsi));
        b.push(teksWord(L.catatan, 0, 19));
    }

    const logo = fs.readFileSync(path.join(rootDir, 'ioh-logo.png'));
    const circles = fs.readFileSync(path.join(rootDir, 'ioh-circles.png'));

    const sect = `<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${Math.round(36 * MM)}" w:right="${Math.round(20 * MM)}" w:bottom="${Math.round(34 * MM)}" w:left="${Math.round(22 * MM)}" w:header="${Math.round(9 * MM)}" w:footer="${Math.round(8 * MM)}" w:gutter="0"/></w:sectPr>`;
    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${b.join('')}${sect}</w:body></w:document>`;
    const headerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS}>${para(gambarInline('rIdLogo', 1, 22 * 2560 / 891, 22, 'Logo Indosat'), { spAfter: 0, ind: { left: -Math.round(2 * MM) } })}</w:hdr>`;
    const footerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}>`
        + para(gambarAnchor('rIdCircles', 2, 33 * 514 / 540, 33, 'Lingkaran Indosat') + run('Head Office', { sz: 16 }) + run('\t\twww.ioh.co.id', { sz: 22 }), { spAfter: 0 }).replace('<w:pPr>', `<w:pPr><w:tabs><w:tab w:val="left" w:pos="${Math.round(56 * MM)}"/><w:tab w:val="left" w:pos="${Math.round(58 * MM)}"/></w:tabs>`)
        + ['Jalan Medan Merdeka Barat No. 21', 'Jakarta 10110, Indonesia', 'P: (62-21) 3000 3001'].map((t) => para(run(t, { sz: 14 }), { spAfter: 0 })).join('')
        + '</w:ftr>';
    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}" w:eastAsia="${FONT}"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="60" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;

    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>');
    zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    zip.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>');
    zip.file('word/_rels/header1.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/ioh-logo.png"/></Relationships>');
    zip.file('word/_rels/footer1.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdCircles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/ioh-circles.png"/></Relationships>');
    zip.file('word/document.xml', documentXml);
    zip.file('word/styles.xml', stylesXml);
    zip.file('word/header1.xml', headerXml);
    zip.file('word/footer1.xml', footerXml);
    zip.file('word/media/ioh-logo.png', logo);
    zip.file('word/media/ioh-circles.png', circles);
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
