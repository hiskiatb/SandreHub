// ============================================================================
// Generator PDF BAST DTU Vanity Number (pdf-lib + qrcode) — dipakai di browser
// (unduh dari HP/dashboard) dan di server (lampiran email). Gaya mengikuti
// Berita Acara IOH: judul bergaris bawah, tabel identitas 2 kolom, paragraf
// pernyataan, tabel ringkasan, kotak pengesahan 3 pihak, lampiran MSISDN.
// ============================================================================

const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

function jkt(d) {
  // waktu Asia/Jakarta (UTC+7) tanpa bergantung zona waktu mesin
  const t = new Date(new Date(d).getTime() + 7 * 3600 * 1000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate(), wd: t.getUTCDay(), hh: t.getUTCHours(), mi: t.getUTCMinutes() };
}
const pad = (n) => String(n).padStart(2, "0");
export const fmtTglPanjang = (d) => { const x = jkt(d); return `${HARI[x.wd]}, ${x.d} ${BULAN[x.m]} ${x.y}`; };
const fmtStamp = (d) => { const x = jkt(d); return `${x.d} ${BULAN[x.m].slice(0, 3)} ${x.y} · ${pad(x.hh)}.${pad(x.mi)} WIB`; };

/**
 * @param {object} p
 *  p.bast    { number, verif_code, created_at, expected_count, handed_count, mdi, branch, tl_confirmed_at, sender_confirmed_at }
 *  p.tl      { full_name, sales_code, city }
 *  p.sender  { name, label }   label: "Admin Partner" | "Admin Area" | "SPM"
 *  p.circle  { name } (opsional)
 *  p.items   [{ msisdn, handed }]
 *  p.programName, p.appUrl
 * @returns Uint8Array
 */
export async function buildBastPdf(p) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const QR = (await import("qrcode")).default || (await import("qrcode"));
  const doc = await PDFDocument.create();
  doc.setTitle(`BAST ${p.bast.number}`);
  doc.setAuthor("SandraHub");
  const F = await doc.embedFont(StandardFonts.Helvetica);
  const B = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 42, CW = W - 2 * M;
  const black = rgb(0, 0, 0), grey = rgb(0.35, 0.35, 0.35), shade = rgb(0.9, 0.91, 0.93), green = rgb(0.1, 0.5, 0.29), red = rgb(0.75, 0.1, 0.1);

  let page = doc.addPage([W, H]);
  const text = (s, x, y, { f = F, size = 9.5, color = black, align = "left", maxW } = {}) => {
    let str = String(s ?? "");
    if (maxW) while (str.length > 1 && f.widthOfTextAtSize(str, size) > maxW) str = str.slice(0, -2) + "…";
    const w = f.widthOfTextAtSize(str, size);
    const xx = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
    page.drawText(str, { x: xx, y, size, font: f, color });
    return w;
  };
  const rect = (x, y, w, h, { fill, border = black, bw = 0.8 } = {}) =>
    page.drawRectangle({ x, y, width: w, height: h, color: fill, borderColor: border, borderWidth: bw });
  const line = (x1, y1, x2, y2, t = 0.6) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: t, color: black });
  const wrap = (s, f, size, maxW) => {
    const words = String(s).split(" "); const out = []; let cur = "";
    for (const w of words) { const t = cur ? cur + " " + w : w; if (f.widthOfTextAtSize(t, size) > maxW) { out.push(cur); cur = w; } else cur = t; }
    if (cur) out.push(cur); return out;
  };
  const footer = (n) => {
    text(`BAST No. ${p.bast.number}  ·  Kode verifikasi ${p.bast.verif_code}  ·  Dibuat otomatis oleh SandraHub`, M, 24, { size: 7, color: grey });
    text(`Halaman ${n}`, W - M, 24, { size: 7, color: grey, align: "right" });
  };

  // ── Judul ──
  let y = H - M;
  rect(M, y - 70, CW, 70);
  const MUT = p.mutasi || null;  // BAST mutasi (AE/TL/SM/Partner)
  const t1 = MUT ? "BERITA ACARA SERAH TERIMA (MUTASI) KARTU PERDANA" : "BERITA ACARA SERAH TERIMA KARTU PERDANA";
  const t2 = "SP NICE (VANITY NUMBER) — " + (p.programName || "PROGRAM DTU").toUpperCase().replace(/ — SP NICE \(VANITY NUMBER\)/, "");
  for (const [i, t] of [t1, t2].entries()) {
    const yy = y - 22 - i * 17; const w = B.widthOfTextAtSize(t, 11.5);
    text(t, W / 2, yy, { f: B, size: 11.5, align: "center", maxW: CW - 20 });
    line(W / 2 - Math.min(w, CW - 20) / 2, yy - 2, W / 2 + Math.min(w, CW - 20) / 2, yy - 2, 0.7);
  }
  text(`No. ${p.bast.number}`, W / 2, y - 60, { f: B, size: 10, align: "center" });
  y -= 70;

  // ── Identitas ──
  const L = MUT
    ? [["Program", p.programName || "-"], ["Jenis", "Mutasi kartu"], ["Alasan", MUT.reason || "-"], ["Dari", MUT.from.label], ["Kepada", MUT.to.label]]
    : [["Program", p.programName || "-"], ["Kota", p.tl.city || "-"], ["Branch", p.bast.branch], ["Partner (MDI)", p.bast.mdi], ["Pengirim", `${p.sender.name || "-"} (${p.sender.label || "-"})`]];
  const R = MUT
    ? [["Tanggal serah terima", fmtTglPanjang(p.bast.created_at)], ["Jumlah dikirim", `${p.bast.expected_count} kartu`], ["Jumlah diterima", `${p.bast.handed_count} kartu`], ["Catatan", MUT.note || "-"], ["Keterangan", MUT.giverAbsent ? "Pemberi tidak dapat konfirmasi" : p.bast.expected_count === p.bast.handed_count ? "Sesuai" : `Selisih ${p.bast.expected_count - p.bast.handed_count} kartu`]]
    : [["Tanggal serah terima", fmtTglPanjang(p.bast.created_at)], ["Jumlah di whitelist", `${p.bast.expected_count} kartu`], ["Jumlah diserahkan", `${p.bast.handed_count} kartu`], ["PIC Circle", p.circle?.name || "-"], ["Keterangan", p.bast.expected_count === p.bast.handed_count ? "Sesuai" : `Selisih ${p.bast.expected_count - p.bast.handed_count} kartu`]];
  const rh = 18, half = CW / 2;
  rect(M, y - rh * 5, CW, rh * 5);
  line(M + half, y, M + half, y - rh * 5, 0.8);
  for (let i = 0; i < 5; i++) {
    const yy = y - rh * (i + 1);
    if (i < 4) line(M, yy, M + CW, yy, 0.4);
    text(L[i][0], M + 5, yy + 5.5, { f: B, size: 8.5 }); text(": " + L[i][1], M + 82, yy + 5.5, { size: 8.5, maxW: half - 88 });
    text(R[i][0], M + half + 5, yy + 5.5, { f: B, size: 8.5 }); text(": " + R[i][1], M + half + 105, yy + 5.5, { size: 8.5, maxW: half - 110 });
  }
  y -= rh * 5 + 22;

  // ── Pembuka ──
  const x = jkt(p.bast.created_at);
  const pembuka = MUT
    ? `Pada hari ini ${HARI[x.wd]} tanggal ${x.d} bulan ${BULAN[x.m]} tahun ${x.y}, telah dilakukan mutasi kartu perdana SP NICE (Vanity Number) dari ${MUT.from.label} kepada ${MUT.to.label} dengan alasan ${MUT.reason || "-"}, dengan rincian sebagai berikut:`
    : `Pada hari ini ${HARI[x.wd]} tanggal ${x.d} bulan ${BULAN[x.m]} tahun ${x.y}, telah dilakukan serah terima kartu perdana SP NICE (Vanity Number) dari ${p.bast.mdi} kepada Team Leader ${p.tl.full_name} (${p.tl.sales_code}), ${p.tl.city || ""}, dengan rincian sebagai berikut:`;
  for (const l of wrap(pembuka, F, 9.5, CW)) { text(l, M, y, { size: 9.5 }); y -= 13.5; }
  y -= 6;

  // ── Ringkasan ──
  const cols = MUT ? [["Dari", 150], ["Kepada", 140], ["", 0], ["Dikirim", 75], ["Diterima", 75], ["Selisih", CW - 440]] : [["Kota", 90], ["Team Leader", 120], ["Sales Code", 80], ["Whitelist", 75], ["Diserahkan", 75], ["Selisih", CW - 440]];
  const hdrH = 22, rowH = 20;
  rect(M, y - hdrH, CW, hdrH, { fill: shade });
  let cx = M;
  for (const [h, w] of cols) { text(h, cx + w / 2, y - 14, { f: B, size: 8.5, align: "center" }); cx += w; }
  const vals = MUT ? [MUT.from.short || MUT.from.label, MUT.to.short || MUT.to.label, "", p.bast.expected_count, p.bast.handed_count, p.bast.expected_count - p.bast.handed_count]
    : [p.tl.city || "-", p.tl.full_name, p.tl.sales_code, p.bast.expected_count, p.bast.handed_count, p.bast.expected_count - p.bast.handed_count];
  rect(M, y - hdrH - rowH, CW, rowH);
  cx = M;
  for (const [i, [, w]] of cols.entries()) {
    if (i > 0) line(cx, y, cx, y - hdrH - rowH, 0.5);
    text(vals[i], i < 2 ? cx + 4 : cx + w / 2, y - hdrH - 13.5, { size: 8.5, align: i < 2 ? "left" : "center", maxW: w - 8 });
    cx += w;
  }
  rect(M, y - hdrH - rowH * 2, CW, rowH, { fill: shade });
  text("Grand Total", M + 4, y - hdrH - rowH - 13.5, { f: B, size: 8.5 });
  const off = cols.slice(0, 3).reduce((a, c) => a + c[1], 0);
  [p.bast.expected_count, p.bast.handed_count, p.bast.expected_count - p.bast.handed_count].forEach((v, i) => {
    const w = cols[3 + i][1]; const xx = M + off + cols.slice(3, 3 + i).reduce((a, c) => a + c[1], 0);
    text(v, xx + w / 2, y - hdrH - rowH - 13.5, { f: B, size: 8.5, align: "center" });
  });
  y -= hdrH + rowH * 2 + 18;

  const penutup = MUT
    ? (MUT.giverAbsent
        ? "Kartu ditarik oleh atasan langsung karena pemegang sebelumnya tidak dapat mengonfirmasi (mis. resign). Penerima telah memeriksa kartu melalui SandraHub. Daftar MSISDN terlampir dan merupakan bagian yang tidak terpisahkan dari Berita Acara ini."
        : "Mutasi telah dikonfirmasi kedua pihak melalui SandraHub dan kartu diterima dalam keadaan tersegel. MSISDN yang tidak diterima tetap tercatat pada pemberi. Daftar MSISDN terlampir dan merupakan bagian yang tidak terpisahkan dari Berita Acara ini.")
    : "Kartu telah dihitung oleh Team Leader dan disetujui oleh pihak pengirim melalui SandraHub, dan diterima dalam keadaan tersegel. Daftar MSISDN terlampir dan merupakan bagian yang tidak terpisahkan dari Berita Acara ini. Berita Acara ini selanjutnya digunakan sebagai dasar pengajuan klaim oleh Partner.";
  for (const l of wrap(penutup, F, 9.5, CW)) { text(l, M, y, { size: 9.5 }); y -= 13.5; }
  y -= 10;

  // ── Tanggal pemeriksaan & catatan ──
  rect(M, y - 44, CW, 44); line(M, y - 18, M + CW, y - 18, 0.4);
  text("Tanggal Pemeriksaan", M + 5, y - 12.5, { f: B, size: 8.5 }); text(": " + fmtTglPanjang(p.bast.created_at), M + 100, y - 12.5, { size: 8.5 });
  text("Catatan :", M + 5, y - 31, { f: B, size: 8.5 });
  y -= 60;

  // ── Pengesahan ──
  const sw = CW / 3, sh = 112;
  const boxes = MUT ? [
    ["Diserahkan", MUT.from.org, MUT.from.name, MUT.from.role, MUT.from.at, MUT.giverAbsent ? "TIDAK DAPAT KONFIRMASI" : null],
    ["Diterima", MUT.to.org, MUT.to.name, MUT.to.role, MUT.to.at],
    ["Diketahui", "SandraHub", "Sistem DTU Vanity", "Tercatat otomatis", null],
  ] : [
    ["Diserahkan", p.bast.mdi, p.sender.name, p.sender.label, p.bast.sender_confirmed_at],
    ["Diterima", "Team Leader", p.tl.full_name, `Team Leader · ${p.tl.sales_code}`, p.bast.tl_confirmed_at],
    ["Diketahui", "Circle", p.circle?.name || "Admin Circle", "Admin Circle", null],
  ];
  rect(M, y - sh, CW, sh);
  boxes.forEach((b, i) => {
    const bx = M + sw * i;
    if (i) line(bx, y, bx, y - sh, 0.8);
    text(b[1], bx + sw / 2, y - 13, { f: B, size: 8.5, align: "center", maxW: sw - 10 });
    line(bx, y - 18, bx + sw, y - 18, 0.4);
    text(b[2] || "-", bx + sw / 2, y - 31, { f: B, size: 8.5, align: "center", maxW: sw - 10 });
    if (b[5]) {
      text(b[5], bx + sw / 2, y - 58, { f: B, size: 7.5, align: "center", color: red });
      text("(mis. resign)", bx + sw / 2, y - 69, { size: 7.5, align: "center", color: grey });
    } else if (b[4]) {
      text("DIKONFIRMASI DI SANDRAHUB", bx + sw / 2, y - 58, { f: B, size: 7.5, align: "center", color: green });
      text(fmtStamp(b[4]), bx + sw / 2, y - 69, { f: B, size: 7.5, align: "center", color: green });
    } else {
      text(MUT ? "Riwayat mutasi tersimpan" : "Diverifikasi Admin Circle", bx + sw / 2, y - 58, { size: 7.5, align: "center", color: grey });
      text(MUT ? "di SandraHub" : "sebelum serah terima", bx + sw / 2, y - 69, { size: 7.5, align: "center", color: grey });
    }
    line(bx, y - 88, bx + sw, y - 88, 0.4);
    text(b[3] || "", bx + sw / 2, y - 83, { size: 8, align: "center", maxW: sw - 10 });
    text(b[0], bx + 5, y - 102, { f: B, size: 8.5 });
  });
  y -= sh + 14;

  // ── QR verifikasi ──
  const url = `${p.appUrl || ""}/dashboard?dtu_bast=${encodeURIComponent(p.bast.verif_code)}`;  // kode MUT- juga dicari di tab Mutasi
  const qrData = await QR.toDataURL(url, { margin: 0, width: 220 });
  const png = await doc.embedPng(qrData);
  page.drawImage(png, { x: M, y: y - 62, width: 62, height: 62 });
  text("Verifikasi keaslian", M + 72, y - 12, { f: B, size: 8, color: grey });
  wrap(`Pindai QR atau buka SandraHub › DTU Vanity › BAST & Klaim, lalu cari kode ${p.bast.verif_code}. Dokumen dibuat otomatis dan sah tanpa tanda tangan basah; konfirmasi tiap pihak tercatat di sistem.`, F, 8, CW - 72)
    .forEach((l, i) => text(l, M + 72, y - 24 - i * 10.5, { size: 8, color: grey }));
  footer(1);

  // ── Lampiran ──
  const items = p.items || [];
  const perCol = 25, perPage = perCol * 2;
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  for (let pg = 0; pg < pages; pg++) {
    page = doc.addPage([W, H]);
    let yy = H - M;
    const lt = `LAMPIRAN BAST No. ${p.bast.number}`; const lw = B.widthOfTextAtSize(lt, 10.5);
    text(lt, W / 2, yy - 10, { f: B, size: 10.5, align: "center" }); line(W / 2 - lw / 2, yy - 12, W / 2 + lw / 2, yy - 12, 0.6);
    text(MUT ? `Daftar MSISDN mutasi · ${p.bast.handed_count} diterima dari ${p.bast.expected_count} dikirim` : `Daftar MSISDN · TL ${p.tl.full_name} (${p.tl.sales_code}) · ${p.bast.handed_count} diserahkan dari ${p.bast.expected_count}`, W / 2, yy - 26, { size: 8.5, align: "center", color: grey, maxW: CW });
    yy -= 44;
    const cw = [28, 110, CW / 2 - 138];
    for (let c = 0; c < 2; c++) {
      const bx = M + c * (CW / 2);
      rect(bx, yy - 18, CW / 2, 18, { fill: shade, bw: 0.5 });
      let xx = bx; ["No", "MSISDN", "Status"].forEach((h, i) => { text(h, xx + cw[i] / 2, yy - 12.5, { f: B, size: 8, align: "center" }); xx += cw[i]; });
      for (let r = 0; r < perCol; r++) {
        const idx = pg * perPage + c * perCol + r; if (idx >= items.length) break;
        const it = items[idx]; const ry = yy - 18 - (r + 1) * 17;
        rect(bx, ry, CW / 2, 17, { bw: 0.4 });
        line(bx + cw[0], ry, bx + cw[0], ry + 17, 0.4); line(bx + cw[0] + cw[1], ry, bx + cw[0] + cw[1], ry + 17, 0.4);
        text(idx + 1, bx + cw[0] / 2, ry + 5, { size: 8, align: "center" });
        text(it.msisdn, bx + cw[0] + cw[1] / 2, ry + 5, { size: 8, align: "center" });
        text(it.handed ? (MUT ? "Diterima" : "Diserahkan") : (MUT ? "TIDAK DITERIMA" : "TIDAK DISERAHKAN"), bx + cw[0] + cw[1] + cw[2] / 2, ry + 5, { f: it.handed ? F : B, size: 8, align: "center", color: it.handed ? black : red });
      }
    }
    footer(pg + 2);
  }
  return await doc.save();
}

/** Ambil data BAST (RPC dtu_bast_doc, cek akses di server) lalu unduh PDF-nya di browser. */
export async function downloadBastPdf(supabase, bastId) {
  const { data, error } = await supabase.rpc("dtu_bast_doc", { p_bast: bastId });
  if (error) throw error;
  if (!data) throw new Error("BAST tidak ditemukan");
  const bytes = await buildBastPdf({
    bast: data.bast, tl: data.tl, sender: data.sender || {}, circle: data.circle, items: data.items,
    programName: data.program_name, appUrl: data.app_url,
  });
  const blob = new Blob([bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `BAST ${data.bast.number.replace(/\//g, "-")}.pdf`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Unduh PDF BAST mutasi (RPC dtu_transfer_doc). */
export async function downloadTransferPdf(supabase, transferId) {
  const { data, error } = await supabase.rpc("dtu_transfer_doc", { p_id: transferId });
  if (error) throw error;
  if (!data) throw new Error("BAST mutasi belum terbit");
  const t = data.transfer;
  const roleLbl = (r) => ({ ae: "AE FTTH", tl: "Team Leader", sm: "Sales Manager" }[r] || r);
  const side = (type, person, label, at) => type === "mdi"
    ? { label, short: (t.mdi || label), org: "Partner (MDI)", name: t.mdi, role: `Partner · ${t.branch || ""}`, at }
    : { label, short: person?.name, org: roleLbl(person?.role), name: person?.name || label, role: `${roleLbl(person?.role)} · ${person?.code || ""}`, at };
  const bytes = await buildBastPdf({
    bast: { number: t.number, verif_code: t.verif_code, created_at: t.updated_at, expected_count: t.count_sent, handed_count: t.count_received ?? t.count_sent },
    tl: {}, sender: {}, items: data.items, programName: data.program_name, appUrl: data.app_url,
    mutasi: { reason: t.reason, note: t.note, giverAbsent: t.giver_absent,
      from: side(t.from_type, data.from, t.from_label, t.giver_absent ? null : t.from_confirmed_at),
      to: side(t.to_type, data.to, t.to_label, t.to_confirmed_at) },
  });
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const a = document.createElement("a"); a.href = url; a.download = `BAST Mutasi ${t.number.replace(/\//g, "-")}.pdf`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
