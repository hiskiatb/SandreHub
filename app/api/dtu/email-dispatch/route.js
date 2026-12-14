// ============================================================================
// POST /api/dtu/email-dispatch — kirim email DTU yang antre di dtu_email_outbox.
// Pemicu: pg_cron tiap 5 menit (header x-dtu-secret = secret di Supabase Vault)
// atau klien yang login (Authorization: Bearer <token>) sesaat setelah aksi.
// Hanya 4 jenis email: retur, awaiting_sender, bast (lampiran PDF), daily_report.
// ============================================================================
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { buildBastPdf } from "../../../../lib/dtu/bastPdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FROM = "SandraHub <no-reply@sandrahub.io>";
const uniq = (a) => [...new Set((a || []).filter(Boolean).map((x) => String(x).toLowerCase().trim()))];

function svc() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_SERVICE_ROLE_KEY belum diset");
  return createClient(url, key, { auth: { persistSession: false } });
}

async function authorized(req, db) {
  const hdr = req.headers.get("x-dtu-secret");
  if (hdr) {
    const { data } = await db.rpc("dtu_push_secret");
    return { ok: !!data?.webhook && hdr === data.webhook, cron: true };
  }
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return { ok: false };
  const { data } = await db.auth.getUser(token);
  return { ok: !!data?.user, cron: false };
}

async function ccFor(db, kind, ctx) {
  const { data } = await db.from("dtu_email_cc").select("cc_type,value").eq("kind", kind).eq("active", true);
  const out = [];
  for (const r of data || []) {
    if (r.cc_type === "fixed") out.push(r.value);
    else if (r.value === "spm") out.push(...((await db.rpc("dtu_role_emails", { p_role: "spm_sumatera" })).data || []));
    else if (r.value === "admin_circle") out.push(...((await db.rpc("dtu_role_emails", { p_role: "admin_circle" })).data || []));
    else if (r.value === "sender" && ctx.senderEmail) out.push(ctx.senderEmail);
    else if (r.value === "tl" && ctx.tlEmail) out.push(ctx.tlEmail);
  }
  return uniq(out);
}

const shell = (title, body) => `<!DOCTYPE html><html><body style="margin:0;background:#F4F5F7;font-family:Arial,Helvetica,sans-serif;color:#17181C">
<div style="max-width:620px;margin:0 auto;padding:24px 16px"><div style="background:#fff;border:1px solid #E9EAEE;border-radius:14px;overflow:hidden">
<div style="height:5px;background:linear-gradient(90deg,#ED1C24,#C6168D)"></div><div style="padding:22px 24px">
<div style="font-size:12px;font-weight:700;color:#C6168D;letter-spacing:.04em">DTU VANITY NUMBER · SANDRAHUB</div>
<h2 style="margin:8px 0 14px;font-size:19px">${title}</h2>${body}</div></div>
<div style="font-size:11px;color:#8A8A96;text-align:center;margin-top:12px">Email otomatis dari SandraHub. Mohon tidak membalas email ini.</div></div></body></html>`;
const table = (rows) => `<table style="border-collapse:collapse;width:100%;font-size:13px">${rows.map((r, i) => `<tr>${r.map((c) => i === 0 ? `<th style="text-align:left;padding:7px 9px;background:#F3F4F6;border:1px solid #E9EAEE">${c}</th>` : `<td style="padding:7px 9px;border:1px solid #E9EAEE">${c}</td>`).join("")}</tr>`).join("")}</table>`;
const btn = (url, label) => `<p style="margin:18px 0 4px"><a href="${url}" style="display:inline-block;background:#ED1C24;color:#fff;text-decoration:none;font-weight:700;padding:11px 18px;border-radius:10px">${label}</a></p>`;

async function profileEmail(db, id) {
  const { data } = await db.from("profiles").select("email,full_name").eq("id", id).maybeSingle();
  return data || {};
}

async function buildRetur(db, item, appUrl) {
  const ids = item.payload?.msisdn_ids || [];
  const { data: rows } = await db.from("dtu_msisdn").select("msisdn,mdi,branch,retur_reason,retur_note,tl_id").in("id", ids);
  const sender = await profileEmail(db, item.ref_id);
  if (!sender.email || !rows?.length) return null;
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("Retur");
  ws.columns = [{ header: "MSISDN", key: "msisdn", width: 18 }, { header: "MDI", key: "mdi", width: 30 }, { header: "Branch", key: "branch", width: 20 }, { header: "Alasan", key: "retur_reason", width: 24 }, { header: "Catatan", key: "retur_note", width: 30 }];
  rows.forEach((r) => ws.addRow(r));
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return {
    to: [sender.email], cc: await ccFor(db, "retur", {}),
    subject: `[DTU] ${rows.length} kartu diretur Admin Circle — mohon ganti MSISDN`,
    html: shell(`${rows.length} kartu diretur`, `<p>Halo ${sender.full_name || ""},</p><p>Admin Circle meretur kartu berikut. Silakan ganti MSISDN-nya di SandraHub › DTU Vanity › Whitelist.</p>
      ${table([["MSISDN", "Branch", "Alasan"], ...rows.slice(0, 40).map((r) => [r.msisdn, r.branch, r.retur_reason || "-"])])}
      ${rows.length > 40 ? `<p style="font-size:12px;color:#61616C">Daftar lengkap ada di lampiran.</p>` : ""}${btn(`${appUrl}/dashboard`, "Buka SandraHub")}`),
    attachments: [{ filename: "Daftar Retur DTU.xlsx", content: buf }],
  };
}

async function buildAwaiting(db, item, appUrl) {
  const { data: h } = await db.from("dtu_handover").select("*").eq("id", item.ref_id).maybeSingle();
  if (!h || !["awaiting_sender"].includes(h.status) && !item.payload?.tl_rejected) return null;
  const sender = await profileEmail(db, h.sender_id);
  const { data: tl } = await db.from("dtu_person").select("full_name,sales_code,city").eq("id", h.tl_id).maybeSingle();
  if (!sender.email) return null;
  const diff = (h.expected_count ?? 0) - (h.tl_count ?? 0);
  const rejected = item.payload?.tl_rejected;
  return {
    to: [sender.email], cc: await ccFor(db, "awaiting_sender", {}),
    subject: rejected ? `[DTU] TL ${tl?.full_name} tidak menyetujui tanda selisih` : `[DTU] Mohon konfirmasi serah terima — TL ${tl?.full_name} menghitung ${h.tl_count} dari ${h.expected_count} kartu`,
    html: shell(rejected ? "Tanda selisih ditolak TL" : "Serah terima menunggu persetujuan Anda",
      `<p>Halo ${sender.full_name || ""},</p>
      ${table([["TL", `${tl?.full_name} (${tl?.sales_code}) · ${tl?.city || ""}`], ["MDI / Branch", `${h.mdi} · ${h.branch}`], ["Jumlah di whitelist", h.expected_count], ["Jumlah dihitung TL", h.tl_count], ["Selisih", diff]])}
      <p>${rejected ? `Catatan TL: ${item.payload?.note || "-"}. TL akan menghitung ulang.` : diff === 0 ? "Jumlah sesuai. Tekan <b>Setuju</b> untuk menerbitkan BAST." : "Jumlah berbeda. Tandai MSISDN yang tidak diserahkan, atau tolak agar TL menghitung ulang. BAST hanya terbit setelah kedua pihak setuju."}</p>
      ${btn(`${appUrl}/dashboard`, "Buka Serah Terima")}`),
  };
}

async function buildBast(db, item, appUrl) {
  const { data: doc } = await db.rpc("dtu_bast_doc", { p_bast: item.ref_id });
  if (!doc) return null;
  const pdf = await buildBastPdf({ bast: doc.bast, tl: doc.tl, sender: doc.sender || {}, circle: doc.circle, items: doc.items, programName: doc.program_name, appUrl: doc.app_url || appUrl });
  const to = uniq([doc.sender?.email, doc.tl?.email]);
  if (!to.length) return null;
  const b = doc.bast;
  return {
    to, cc: (await ccFor(db, "bast", { senderEmail: doc.sender?.email, tlEmail: doc.tl?.email })).filter((e) => !to.includes(e)),
    subject: `[DTU] BAST ${b.number} terbit — ${b.handed_count} kartu ke TL ${doc.tl?.full_name}`,
    html: shell(`BAST ${b.number} terbit`, `${table([["Partner (MDI)", b.mdi], ["Branch", b.branch], ["Team Leader", `${doc.tl?.full_name} (${doc.tl?.sales_code})`], ["Whitelist", b.expected_count], ["Diserahkan", b.handed_count], ["Selisih", b.expected_count - b.handed_count], ["Kode verifikasi", b.verif_code]])}
      <p>Dokumen BAST terlampir. Kedua pihak telah mengonfirmasi jumlah di SandraHub.</p>${btn(`${appUrl}/dashboard`, "Lihat di SandraHub")}`),
    attachments: [{ filename: `BAST ${b.number.replace(/\//g, "-")}.pdf`, content: Buffer.from(pdf) }],
  };
}

async function buildDaily(db, appUrl) {
  const { data: prog } = await db.from("dtu_program").select("id,name").eq("status", "active").lte("period", new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7)).order("period", { ascending: false }).limit(1).maybeSingle();
  if (!prog) return null;
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await db.from("dtu_msisdn").select("status,tl_id,ga_before_delivery").eq("program_id", prog.id).range(from, from + 999);
    all.push(...(data || [])); if (!data || data.length < 1000) break;
  }
  const { data: people } = await db.from("dtu_person").select("id,full_name,city").eq("role", "tl");
  const pm = Object.fromEntries((people || []).map((p) => [p.id, p]));
  const S = ["uploaded", "verified", "retur", "bast", "di_ae", "delivered", "ga", "usage"];
  const LBL = { uploaded: "Uploaded", verified: "Verified", retur: "Retur", bast: "TL", di_ae: "AE", di_sm: "SM", delivered: "Delivered", ga: "GA", usage: "Usage" };
  const tot = Object.fromEntries(S.map((s) => [s, 0])); const byCity = {}; const byTl = {};
  all.forEach((r) => {
    tot[r.status]++;
    const tl = pm[r.tl_id] || {}; const c = tl.city || "-";
    (byCity[c] ||= Object.fromEntries(S.map((s) => [s, 0])))[r.status]++;
    (byTl[tl.full_name || "-"] ||= { city: c, ...Object.fromEntries(S.map((s) => [s, 0])) })[r.status]++;
  });
  const dist = (o) => o.delivered + o.ga + o.usage;
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const add = (name, head, rows) => { const ws = wb.addWorksheet(name); ws.addRow(head).font = { bold: true }; rows.forEach((r) => ws.addRow(r)); ws.columns.forEach((c) => { c.width = 16; }); };
  add("Per Kota", ["Kota", ...S.map((s) => LBL[s])], Object.entries(byCity).map(([k, v]) => [k, ...S.map((s) => v[s])]));
  add("Per TL", ["TL", "Kota", ...S.map((s) => LBL[s])], Object.entries(byTl).map(([k, v]) => [k, v.city, ...S.map((s) => v[s])]));
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const to = uniq([...((await db.rpc("dtu_role_emails", { p_role: "spm_sumatera" })).data || []), ...((await db.rpc("dtu_role_emails", { p_role: "admin_circle" })).data || [])]);
  if (!to.length) return null;
  return {
    to, cc: (await ccFor(db, "daily_report", {})).filter((e) => !to.includes(e)),
    subject: `[DTU] Daily Report ${today} — ${dist(tot)} delivered, ${tot.ga + tot.usage} GA, ${tot.usage} usage`,
    html: shell(`Daily Report DTU · ${today}`, `<p>${prog.name}</p>
      ${table([["Status", "Jumlah"], ...S.map((s) => [LBL[s], tot[s]]), ["<b>Total</b>", `<b>${all.length}</b>`]])}
      <h3 style="font-size:15px;margin:18px 0 8px">Per kota</h3>
      ${table([["Kota", "TL", "AE", "Delivered", "GA", "Usage"], ...Object.entries(byCity).sort().map(([k, v]) => [k, v.bast, v.di_ae, dist(v), v.ga + v.usage, v.usage])])}
      <p style="font-size:12px;color:#61616C">Rincian per TL ada di lampiran. Gambar untuk grup WA bisa diunduh dari SandraHub › DTU Vanity › Daily Report.</p>${btn(`${appUrl}/dashboard`, "Buka Daily Report")}`),
    attachments: [{ filename: `Daily Report DTU ${today}.xlsx`, content: buf }],
  };
}

export async function POST(req) {
  let db;
  try { db = svc(); } catch (e) { return NextResponse.json({ error: e.message }, { status: 500 }); }
  const auth = await authorized(req, db);
  if (!auth.ok) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!process.env.RESEND_API_KEY) return NextResponse.json({ error: "RESEND_API_KEY belum diset" }, { status: 500 });
  const resend = new Resend(process.env.RESEND_API_KEY);
  const body = await req.json().catch(() => ({}));
  const { data: s } = await db.from("dtu_setting").select("value").eq("key", "app_url").maybeSingle();
  const appUrl = (s?.value || "https://sandrahub.io").replace(/\/$/, "");
  const result = { sent: 0, failed: 0, skipped: 0 };

  const send = async (msg) => {
    const { error } = await resend.emails.send({ from: FROM, to: msg.to, cc: msg.cc?.length ? msg.cc : undefined, subject: msg.subject, html: msg.html, attachments: msg.attachments });
    if (error) throw new Error(error.message || String(error));
  };

  const { data: queue } = await db.from("dtu_email_outbox").select("*").eq("status", "pending").lt("attempts", 3).order("created_at").limit(25);
  for (const item of queue || []) {
    try {
      const msg = item.kind === "retur" ? await buildRetur(db, item, appUrl)
        : item.kind === "awaiting_sender" ? await buildAwaiting(db, item, appUrl)
        : item.kind === "bast" ? await buildBast(db, item, appUrl) : null;
      if (!msg) { await db.from("dtu_email_outbox").update({ status: "skipped", attempts: item.attempts + 1 }).eq("id", item.id); result.skipped++; continue; }
      await send(msg);
      await db.from("dtu_email_outbox").update({ status: "sent", sent_at: new Date().toISOString(), to_emails: msg.to, cc_emails: msg.cc, subject: msg.subject, attempts: item.attempts + 1 }).eq("id", item.id);
      result.sent++;
    } catch (e) {
      await db.from("dtu_email_outbox").update({ status: item.attempts + 1 >= 3 ? "failed" : "pending", error: String(e.message || e).slice(0, 500), attempts: item.attempts + 1 }).eq("id", item.id);
      result.failed++;
    }
  }

  if (body.daily_report && auth.cron) {
    try {
      const msg = await buildDaily(db, appUrl);
      if (msg) {
        await send(msg);
        await db.from("dtu_email_outbox").insert({ kind: "daily_report", status: "sent", to_emails: msg.to, cc_emails: msg.cc, subject: msg.subject, sent_at: new Date().toISOString(), attempts: 1 });
        result.daily = true;
      }
    } catch (e) { result.daily_error = String(e.message || e); }
  }
  return NextResponse.json(result);
}
