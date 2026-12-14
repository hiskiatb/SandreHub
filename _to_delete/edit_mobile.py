import sys, os
root = sys.argv[1]
def edit(p, pairs):
    p = os.path.join(root, p); s = open(p).read()
    for a, b in pairs:
        if b in s and a not in s: continue
        assert a in s, (p, a[:60]); s = s.replace(a, b, 1)
    open(p, 'w').write(s)
edit('app/dtu/page.jsx', [
 ('if (!u?.user) { router.replace("/dtu/login"); return; }','if (!u?.user) { router.replace("/sandra/m/login?next=%2Fdtu"); return; }'),
 ('const signOut = async () => { await supabase.auth.signOut(); router.replace("/dtu/login"); };','const signOut = async () => { await supabase.auth.signOut(); router.replace("/sandra/m/login"); };'),
 ('<button onClick={() => router.push("/dashboard")} style={{ height: 32, padding: "0 11px"','<button onClick={() => (window.history.length > 1 ? router.back() : router.push("/dashboard"))} style={{ height: 32, padding: "0 11px"'),
 ('<ArrowLeft size={14} /> Dashboard</button>','<ArrowLeft size={14} /> Kembali</button>'),
 ('onSignOut={preview ? () => router.push("/dashboard") : signOut}','onSignOut={preview ? () => (window.history.length > 1 ? router.back() : router.push("/dashboard")) : signOut}'),
])
open(os.path.join(root,'app/dtu/login/page.jsx'),'w').write('''"use client";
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
''')
edit('app/sandra/login/page.jsx', [
 ('''                {/* DTU FTTH — aplikasi HP untuk TL, AE & SM (scan, serah terima,
                    mutasi kartu SP NICE). Login Google di /dtu/login. */}
                <motion.button variants={appsItemVariants} onClick={() => router.push("/dtu/login")}''',
  '''                {/* SandraHub Mobile — satu pintu untuk semua fitur versi HP (DTU FTTH,
                    dan fitur lain menyusul). Login: email + OTP (SPM & peran lain)
                    atau Google (AE & TL FTTH). Fitur yang tampil menyesuaikan peran. */}
                <motion.button variants={appsItemVariants} onClick={() => router.push("/sandra/m/login")}'''),
 ('''                  <span style={{ width:42, height:42, borderRadius:12, flexShrink:0, overflow:"hidden", display:"flex", alignItems:"center", justifyContent:"center", background:`linear-gradient(135deg,${RED},${MAGA})`, color:"#fff", boxShadow:"0 4px 14px rgba(198,22,141,0.30)" }}>
                    <CardSim size={21} strokeWidth={2.2} />
                  </span>
                  <span style={{ flex:1, minWidth:0 }}>
                    <span style={{ display:"block", fontSize:15, fontWeight:800, letterSpacing:"-0.02em", color:t.hi }}>DTU FTTH</span>
                    <span style={{ display:"block", fontSize:11.5, color:t.mid, marginTop:1 }}>TL, AE &amp; SM · scan &amp; serah terima kartu SP NICE</span>
                  </span>''',
  '''                  <span style={{ width:42, height:42, borderRadius:12, flexShrink:0, overflow:"hidden", display:"flex", alignItems:"center", justifyContent:"center", boxShadow:"0 4px 14px rgba(198,22,141,0.18)" }}>
                    <HubLogo variant="sandra" size={42} shadow={false} pad={0} />
                  </span>
                  <span style={{ flex:1, minWidth:0 }}>
                    <span style={{ display:"block", fontSize:15, fontWeight:800, letterSpacing:"-0.02em", color:t.hi }}>SandraHub Mobile</span>
                    <span style={{ display:"block", fontSize:11.5, color:t.mid, marginTop:1 }}>DTU FTTH · fitur lain menyusul</span>
                  </span>'''),
 ('''>DTU FTTH{SHOW_PROMOTOR_LOGIN ? " · Promotor" : ""} · versi mobile</span>''','''>SandraHub Mobile{SHOW_PROMOTOR_LOGIN ? " · Promotor" : ""}</span>'''),
 ('ChevronDown, ShieldCheck, LayoutGrid, CardSim } from "lucide-react";','ChevronDown, ShieldCheck, LayoutGrid } from "lucide-react";'),
])
print("ok")
