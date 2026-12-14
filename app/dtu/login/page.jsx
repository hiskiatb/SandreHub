"use client";
/**
 * /dtu/login — sudah digabung ke SandraHub Mobile (/sandra/m/login).
 * Halaman ini tetap ada supaya tautan & PWA lama tidak rusak.
 */
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function DtuLoginRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/sandra/m/login?next=%2Fdtu"); }, [router]);
  return (
    <div style={{ minHeight: "100svh", display: "flex", alignItems: "center", justifyContent: "center", background: "#F4F5F7" }}>
      <Loader2 size={26} color="#ED1C24" style={{ animation: "pspin 1s linear infinite" }} />
      <style>{`@keyframes pspin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}
