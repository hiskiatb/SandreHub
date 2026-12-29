"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Search, ChevronDown, Info, UserCircle2, CircleSlash, Plus, Trash2, X, Loader2, Check } from "lucide-react";
import supabase from "../../../lib/supabase";

const SLOTS = 3; // kapasitas slot peserta monitoring per unit wilayah
const SOURCE_BY_LEVEL = { area: "HOA", region: "HOR", district: "DSO/DSP" };

// Panel pengelola peserta Monitoring (role view-only). Menampilkan SEMUA unit
// wilayah utk level terkait (Area=branch, Region, District=mc) dengan 3 slot
// per unit. Peserta bisa ditambah manual (1 per slot) ATAU lewat upload Excel.
// 1 email hanya boleh di 1 role monitoring (unique index di DB) - hapus dari
// role lama dulu baru bisa didaftarkan ke role baru. Hanya SPM yg bisa buka
// panel ini (gate isTrueSPM di page.jsx) & menulis (RLS spm_sumatera).
export default function MonitoringMapping({ theme, level, roleValue, roleOptions = [], onRoleChange }) {
  const d = theme === "dark";
  const t = {
    hi: d ? "#F3F4F6" : "#111827", mid: d ? "#9CA3AF" : "#6B7280", lo: d ? "#6B7280" : "#9CA3AF",
    line: d ? "#2A2E37" : "#E5E7EB", card: d ? "#141821" : "#FFFFFF", sub: d ? "#1B2029" : "#F8F9FB",
    inputBg: d ? "#1B2029" : "#FFFFFF", inputBd: d ? "#2A2E37" : "#D1D5DB",
    teal: d ? "#32BCAD" : "#1A9E90", tealBg: d ? "rgba(50,188,173,0.12)" : "rgba(26,158,144,0.08)",
    amber: d ? "#FBBF24" : "#D97706", amberBg: d ? "rgba(251,191,36,0.12)" : "rgba(217,119,6,0.08)",
    red: d ? "#F87171" : "#DC2626", redBg: d ? "rgba(248,113,113,0.12)" : "rgba(220,38,38,0.08)",
    blueSoft: d ? "rgba(37,99,235,0.12)" : "rgba(37,99,235,0.07)", blueBd: d ? "rgba(37,99,235,0.3)" : "rgba(37,99,235,0.2)", blue: d ? "#60A5FA" : "#2563EB",
  };
  const FONT = "'Plus Jakarta Sans', system-ui, sans-serif";
  const levelLabel = level === "area" ? "Area" : level === "region" ? "Region" : "District";
  const unitNoun = level === "area" ? "Area" : level === "region" ? "Region" : "District (MC)";

  const [units, setUnits] = useState([]);        // [{ key, label, sub }]
  const [byUnit, setByUnit] = useState({});       // key -> [participant]
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  // state tambah manual
  const [addKey, setAddKey] = useState(null);     // unit.key yg sedang ditambah
  const [addName, setAddName] = useState("");
  const [addEmail, setAddEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [deletingId, setDeletingId] = useState(null);
  const [conflict, setConflict] = useState(null); // {label, scope, role} role lama bila email sudah terdaftar
  const [moveBusy, setMoveBusy] = useState(false);

  const loadParticipants = useCallback(async () => {
    const PAGE = 1000;
    const parts = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.from("mf_monitoring_participant")
        .select("id, email, full_name, source_role, scope_value, active")
        .eq("level", level).range(from, from + PAGE - 1);
      if (error) break;
      parts.push(...(data || []));
      if (!data || data.length < PAGE) break;
    }
    const grouped = {};
    (parts || []).forEach((p) => { const k = (p.scope_value || "").trim().toUpperCase(); (grouped[k] ||= []).push(p); });
    setByUnit(grouped);
  }, [level]);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      setAddKey(null); setErr("");
      const PAGE = 1000;
      const dseRows = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase.from("mf_dse_database").select("region, branch, mc").eq("is_revoked", false).range(from, from + PAGE - 1);
        if (error) break;
        dseRows.push(...(data || []));
        if (!data || data.length < PAGE) break;
      }
      const unitMap = new Map();
      (dseRows || []).forEach((r) => {
        let key, label, sub;
        if (level === "area") { if (!r.branch) return; key = r.branch.trim().toUpperCase(); label = r.branch.trim(); sub = (r.region || "").trim(); }
        else if (level === "region") { if (!r.region) return; key = r.region.trim().toUpperCase(); label = r.region.trim(); sub = "Region"; }
        else { if (!r.mc) return; key = r.mc.trim().toUpperCase(); label = r.mc.trim(); sub = `${(r.branch || "").trim()}${r.region ? " · " + r.region.trim() : ""}`; }
        if (!unitMap.has(key)) unitMap.set(key, { key, label, sub });
      });
      const unitArr = Array.from(unitMap.values()).sort((a, b) => a.label.localeCompare(b.label));
      await loadParticipants();
      if (alive) { setUnits(unitArr); setLoading(false); }
    })();
    return () => { alive = false; };
  }, [level, loadParticipants]);

  const stats = useMemo(() => {
    let filled = 0, people = 0;
    units.forEach((u) => { const arr = byUnit[u.key] || []; if (arr.length) filled++; people += arr.length; });
    return { total: units.length, filled, empty: units.length - filled, people };
  }, [units, byUnit]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return units;
    return units.filter((u) => {
      if (u.label.toLowerCase().includes(q) || (u.sub || "").toLowerCase().includes(q)) return true;
      return (byUnit[u.key] || []).some((p) => (p.full_name || "").toLowerCase().includes(q) || (p.email || "").toLowerCase().includes(q));
    });
  }, [units, byUnit, search]);

  function startAdd(key) { setAddKey(key); setAddName(""); setAddEmail(""); setErr(""); setConflict(null); }
  function cancelAdd() { setAddKey(null); setAddName(""); setAddEmail(""); setErr(""); setConflict(null); }

  async function saveAdd(unit) {
    const name = addName.trim();
    const email = addEmail.trim().toLowerCase();
    setErr(""); setConflict(null);
    if (!name) { setErr("Nama wajib diisi."); return; }
    if (!email.endsWith("@ioh.co.id")) { setErr("Email harus @ioh.co.id."); return; }
    setSaving(true);
    try {
      // Cek dulu apakah email sudah ada di salah satu role keluarga monitoring.
      // Jika ada -> jangan tolak mentah, tapi tawarkan PINDAHKAN.
      const { data: look, error: lookErr } = await supabase.rpc("mf_monitoring_lookup", { p_email: email });
      if (!lookErr && look && look.found) {
        setConflict({ label: look.label || "role monitoring lain", scope: look.scope || null, role: look.role || null });
        setSaving(false); return;
      }
      const payload = {
        email, full_name: name, source_role: SOURCE_BY_LEVEL[level] || null,
        level, scope_value: unit.key, active: true,
        ...(level === "area" ? { area: unit.label } : level === "region" ? { region: unit.label } : { district: unit.label }),
      };
      const { error } = await supabase.from("mf_monitoring_participant").insert(payload);
      if (error) {
        const msg = error.message || "";
        const isDup = error.code === "23505" || /duplicate|unique|terdaftar/i.test(msg);
        if (isDup) {
          const friendly = /terdaftar|Monitoring/i.test(msg) && !/duplicate key|unique constraint/i.test(msg);
          setErr(friendly ? msg : "Email sudah terdaftar di salah satu role monitoring (termasuk Monitoring Circle). Hapus dulu dari sana, lalu daftarkan lagi.");
        } else { setErr(msg || "Gagal menyimpan."); }
        setSaving(false); return;
      }
      await loadParticipants();
      cancelAdd();
    } finally { setSaving(false); }
  }

  async function doMove(unit) {
    const name = addName.trim();
    const email = addEmail.trim().toLowerCase();
    setMoveBusy(true); setErr("");
    try {
      const { error } = await supabase.rpc("mf_monitoring_move_to", {
        p_email: email, p_level: level, p_scope_value: unit.key,
        p_full_name: name, p_source_role: SOURCE_BY_LEVEL[level] || null,
      });
      if (error) { setErr(error.message || "Gagal memindahkan."); setMoveBusy(false); return; }
      await loadParticipants();
      cancelAdd();
    } finally { setMoveBusy(false); }
  }

  async function removeParticipant(p) {
    if (deletingId) return;
    setDeletingId(p.id);
    try {
      const { error } = await supabase.from("mf_monitoring_participant").delete().eq("id", p.id);
      if (!error) await loadParticipants();
      else setErr(error.message || "Gagal menghapus.");
    } finally { setDeletingId(null); }
  }

  return (
    <div style={{ fontFamily: FONT }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: t.mid, textTransform: "uppercase", letterSpacing: 0.3 }}>Pilih Role</div>
        <div style={{ position: "relative" }}>
          <select value={roleValue} onChange={(e) => onRoleChange?.(e.target.value)}
            style={{ appearance: "none", WebkitAppearance: "none", height: 38, padding: "0 32px 0 14px", borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: FONT }}>
            {roleOptions.filter((r) => r.ready).map((r) => (<option key={r.k} value={r.k}>{r.label}</option>))}
          </select>
          <ChevronDown size={14} color={t.lo} style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }} />
        </div>
        <div style={{ position: "relative", flex: "1 1 240px", minWidth: 180 }}>
          <Search size={15} color={t.lo} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)" }} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Cari ${unitNoun} / nama / email...`}
            style={{ width: "100%", height: 38, padding: "0 12px 0 34px", borderRadius: 9, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 13, fontFamily: FONT, outline: "none", boxSizing: "border-box" }} />
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "10px 14px", borderRadius: 10, border: `1px solid ${t.blueBd}`, background: t.blueSoft, marginBottom: 14 }}>
        <Info size={15} color={t.blue} style={{ flexShrink: 0, marginTop: 1 }} />
        <div style={{ fontSize: 12, color: t.mid, lineHeight: 1.5 }}>
          Peserta <b style={{ color: t.hi }}>Monitoring {levelLabel}</b> bersifat <b style={{ color: t.hi }}>view-only</b> ({SLOTS} slot per {unitNoun}). Tambah peserta <b style={{ color: t.hi }}>langsung</b> di slot kosong, atau massal lewat <b style={{ color: t.hi }}>upload Excel</b>. Satu email hanya boleh di satu role monitoring — hapus dulu dari role lama bila ingin pindah. Mereka login via OTP dengan email @ioh.
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <StatChip t={t} color={t.hi} label={`${stats.total} ${unitNoun}`} />
        <StatChip t={t} color={t.teal} bg={t.tealBg} label={`${stats.filled} terisi`} />
        <StatChip t={t} color={t.amber} bg={t.amberBg} label={`${stats.empty} kosong`} />
        <StatChip t={t} color={t.mid} label={`${stats.people} peserta`} />
      </div>

      {loading ? (
        <div style={{ padding: 28, textAlign: "center", color: t.mid, fontSize: 13 }}>Memuat data…</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: "62vh", overflowY: "auto", paddingRight: 2 }}>
          {filtered.map((u) => {
            const arr = byUnit[u.key] || [];
            const emptyCount = Math.max(0, SLOTS - arr.length);
            const isAdding = addKey === u.key;
            return (
              <div key={u.key} style={{ flexShrink: 0, border: `1px solid ${t.line}`, borderRadius: 12, background: t.card, overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 14px", background: t.sub, borderBottom: `1px solid ${t.line}` }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 800, color: t.hi, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.label}</div>
                    {u.sub ? <div style={{ fontSize: 11, color: t.lo, marginTop: 1 }}>{u.sub}</div> : null}
                  </div>
                  <span style={{ flexShrink: 0, fontSize: 11, fontWeight: 800, color: arr.length ? t.teal : t.amber, background: arr.length ? t.tealBg : t.amberBg, borderRadius: 999, padding: "3px 10px" }}>{arr.length}/{SLOTS}</span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 8, padding: 10 }}>
                  {arr.map((p) => (
                    <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 9, padding: "9px 11px", borderRadius: 9, border: `1px solid ${t.line}`, background: t.sub }}>
                      <UserCircle2 size={22} color={t.teal} style={{ flexShrink: 0 }} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: t.hi, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.full_name || "—"}</div>
                        <div style={{ fontSize: 11, color: t.mid, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.email}</div>
                      </div>
                      {p.source_role ? <span style={{ flexShrink: 0, fontSize: 9.5, fontWeight: 700, color: t.teal, background: t.tealBg, borderRadius: 999, padding: "2px 7px" }}>{p.source_role}</span> : null}
                      <button type="button" title="Hapus peserta" onClick={() => removeParticipant(p)} disabled={deletingId === p.id}
                        style={{ flexShrink: 0, width: 24, height: 24, borderRadius: 6, border: "none", background: "transparent", color: t.red, cursor: deletingId === p.id ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        {deletingId === p.id ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />}
                      </button>
                    </div>
                  ))}
                  {emptyCount > 0 && !isAdding && Array.from({ length: emptyCount }).map((_, i) => (
                    <button key={`e${i}`} type="button" onClick={() => startAdd(u.key)}
                      style={{ display: "flex", alignItems: "center", gap: 9, padding: "9px 11px", borderRadius: 9, border: `1px dashed ${t.inputBd}`, background: "transparent", cursor: "pointer", textAlign: "left", fontFamily: FONT }}>
                      {i === 0 ? <Plus size={18} color={t.teal} style={{ flexShrink: 0 }} /> : <CircleSlash size={18} color={t.lo} style={{ flexShrink: 0 }} />}
                      <span style={{ fontSize: 12, color: i === 0 ? t.teal : t.lo, fontWeight: i === 0 ? 700 : 400, fontStyle: i === 0 ? "normal" : "italic" }}>{i === 0 ? "Tambah peserta" : "Slot kosong"}</span>
                    </button>
                  ))}
                </div>
                {isAdding && (
                  <div style={{ padding: "0 10px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <input autoFocus value={addName} onChange={(e) => { setAddName(e.target.value); setErr(""); setConflict(null); }} placeholder="Nama lengkap"
                        style={{ flex: "1 1 200px", minWidth: 160, height: 36, padding: "0 12px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 13, fontFamily: FONT, outline: "none" }} />
                      <input value={addEmail} onChange={(e) => { setAddEmail(e.target.value); setErr(""); setConflict(null); }} placeholder="nama@ioh.co.id"
                        onKeyDown={(e) => { if (e.key === "Enter" && !conflict) saveAdd(u); }}
                        style={{ flex: "1 1 220px", minWidth: 180, height: 36, padding: "0 12px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.hi, fontSize: 13, fontFamily: FONT, outline: "none" }} />
                      {!conflict && (
                        <button type="button" onClick={() => saveAdd(u)} disabled={saving}
                          style={{ display: "flex", alignItems: "center", gap: 6, height: 36, padding: "0 14px", borderRadius: 8, border: "none", background: t.teal, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: saving ? "default" : "pointer", opacity: saving ? 0.6 : 1, fontFamily: FONT }}>
                          {saving ? <Loader2 size={13} className="spin" /> : <Check size={13} />} Simpan
                        </button>
                      )}
                      <button type="button" onClick={cancelAdd} disabled={saving || moveBusy}
                        style={{ display: "flex", alignItems: "center", gap: 5, height: 36, padding: "0 12px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT }}>
                        <X size={13} /> Batal
                      </button>
                    </div>
                    {conflict ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8, border: `1px solid ${t.amberBg}`, background: t.amberBg, borderRadius: 9, padding: "10px 12px" }}>
                        <div style={{ fontSize: 12, color: t.hi, lineHeight: 1.5 }}>
                          Email ini sedang terdaftar sebagai <b>{conflict.label}</b>{conflict.scope ? <> — <b>{conflict.scope}</b></> : null}. Pindahkan ke <b>Monitoring {levelLabel} — {u.label}</b>?
                        </div>
                        <div style={{ fontSize: 11, color: t.mid, lineHeight: 1.45 }}>
                          Role lama akan dilepas dan diganti role baru ini. Jika user sedang login, tampilannya otomatis berganti ke role baru tanpa perlu logout.
                        </div>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          <button type="button" onClick={() => doMove(u)} disabled={moveBusy}
                            style={{ display: "flex", alignItems: "center", gap: 6, height: 34, padding: "0 14px", borderRadius: 8, border: "none", background: t.amber, color: "#fff", fontSize: 12, fontWeight: 800, cursor: moveBusy ? "default" : "pointer", opacity: moveBusy ? 0.6 : 1, fontFamily: FONT }}>
                            {moveBusy ? <Loader2 size={13} className="spin" /> : <Check size={13} />} Pindahkan ke sini
                          </button>
                          <button type="button" onClick={() => setConflict(null)} disabled={moveBusy}
                            style={{ height: 34, padding: "0 12px", borderRadius: 8, border: `1px solid ${t.inputBd}`, background: t.inputBg, color: t.mid, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: FONT }}>
                            Batal pindah
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {err ? <div style={{ fontSize: 11.5, color: t.red, background: t.redBg, borderRadius: 7, padding: "7px 10px" }}>{err}</div> : null}
                  </div>
                )}
              </div>
            );
          })}
          {filtered.length === 0 ? <div style={{ padding: 24, textAlign: "center", color: t.mid, fontSize: 13 }}>Tidak ada {unitNoun} yang cocok.</div> : null}
        </div>
      )}
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}.spin{animation:spin 0.8s linear infinite}`}</style>
    </div>
  );
}

function StatChip({ t, color, bg, label }) {
  return (
    <span style={{ fontSize: 12, fontWeight: 700, color, background: bg || "transparent", border: bg ? "none" : `1px solid ${t.line}`, borderRadius: 999, padding: "5px 12px" }}>{label}</span>
  );
}
