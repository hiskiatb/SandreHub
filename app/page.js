"use client";
// Root page → redirect ke hub picker.
// Jika baru kembali dari login Google SandraHub Mobile (Supabase mengarahkan
// ke Site URL), lanjutkan ke halaman tujuan yang disimpan sebelum login.
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import supabase from "../lib/supabase";
import { resumeOAuthReturn } from "../lib/oauthReturn";

export default function RootPage() {
  const router = useRouter();
  useEffect(() => {
    let alive = true;
    resumeOAuthReturn(supabase).catch(() => null).then((next) => { if (alive) router.replace(next || "/login"); });
    return () => { alive = false; };
  }, [router]);
  return null;
}
