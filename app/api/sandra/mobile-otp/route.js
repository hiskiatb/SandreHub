/**
 * /api/sandra/mobile-otp — login SandraHub Mobile dengan kode OTP email.
 *   { action: "check",  email }       → apakah email boleh masuk SandraHub Mobile
 *   { action: "verify", email, otp }  → cek OTP lalu kembalikan token_hash (magiclink)
 * Kode OTP dikirim lewat /api/send-otp yang sudah ada (tabel email_otps).
 *
 * Email yang boleh masuk:
 *   - sudah punya akun SandraHub (baris di profiles), atau
 *   - terdaftar sebagai Admin MC / Area / Partner / Circle / Region, atau
 *   - terdaftar aktif di roster DTU (TL, AE, SM).
 */
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function eligible(sb, email) {
  const { data: prof } = await sb.from("profiles").select("id").ilike("email", email).limit(1).maybeSingle();
  if (prof) return "akun";
  for (const rpc of ["mf_dse_admin_mc_lookup", "mf_dse_admin_area_lookup", "mf_dse_admin_partner_lookup", "mf_dse_admin_circle_lookup", "mf_dse_admin_region_lookup"]) {
    const { data } = await sb.rpc(rpc, { p_email: email });
    if (data?.found) return "admin";
  }
  const { data: norm } = await sb.rpc("dtu_email_norm", { p: email });
  if (norm) {
    const { data: p } = await sb.from("dtu_person").select("id").eq("email_norm", norm).eq("status", "active").limit(1).maybeSingle();
    if (p) return "dtu";
  }
  return null;
}

export async function POST(req) {
  const sb = admin();
  if (!sb) return NextResponse.json({ success: false, error: "Konfigurasi server belum lengkap." }, { status: 500 });
  try {
    const { action, email, otp } = await req.json();
    const cleanEmail = String(email ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return NextResponse.json({ success: false, error: "Masukkan email yang valid." }, { status: 400 });

    const kind = await eligible(sb, cleanEmail);
    if (!kind) return NextResponse.json({ success: false, error: "Email ini belum terdaftar di SandraHub. AE & TL: gunakan «Lanjutkan dengan Google» dengan Gmail yang didaftarkan TL/SPM." }, { status: 403 });
    if (action === "check") return NextResponse.json({ success: true, kind });

    if (action !== "verify") return NextResponse.json({ success: false, error: "Aksi tidak dikenal." }, { status: 400 });
    const cleanOtp = String(otp ?? "").trim();
    if (!cleanOtp) return NextResponse.json({ success: false, error: "Masukkan kode OTP." }, { status: 400 });
    const { data: row } = await sb.from("email_otps").select("*").eq("email", cleanEmail).eq("verified", false).order("id", { ascending: false }).limit(1).maybeSingle();
    if (!row) return NextResponse.json({ success: false, error: "Kode OTP tidak ditemukan. Kirim ulang OTP." }, { status: 400 });
    if (new Date(row.expires_at) < new Date()) return NextResponse.json({ success: false, error: "Kode OTP sudah kedaluwarsa. Kirim ulang OTP." }, { status: 400 });
    if (row.otp !== cleanOtp) return NextResponse.json({ success: false, error: "Kode OTP salah. Periksa kembali." }, { status: 400 });

    let link = null;
    for (let i = 1; i <= 3; i++) {
      const res = await sb.auth.admin.generateLink({ type: "magiclink", email: cleanEmail });
      if (!res.error && res.data?.properties?.hashed_token) { link = res.data; break; }
      if (i < 3) await new Promise((r) => setTimeout(r, 400 * i));
    }
    if (!link) return NextResponse.json({ success: false, error: "Gagal membuat sesi login. Coba lagi." }, { status: 500 });
    await sb.from("email_otps").update({ verified: true }).eq("id", row.id);
    return NextResponse.json({ success: true, token_hash: link.properties.hashed_token, kind });
  } catch (e) {
    console.error("[sandra/mobile-otp]", e);
    return NextResponse.json({ success: false, error: "Terjadi kesalahan internal. Coba lagi." }, { status: 500 });
  }
}
