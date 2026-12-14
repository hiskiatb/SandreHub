"use client";
/**
 * Mutasi kartu di aplikasi /dtu — AE, TL, dan SM.
 * - Pindahkan kartu yang sedang dipegang (pilih MSISDN satu per satu; kartu yang
 *   sudah terjual / GA tidak muncul) ke TL, SM, AE, TL lain, atau kembali ke Partner.
 * - Konfirmasi mutasi masuk (centang kartu yang benar-benar diterima).
 * - TL/SM: tarik kartu dari bawahan, termasuk bila bawahan resign (tanpa konfirmasi).
 * Setiap mutasi yang selesai menerbitkan BAST mutasi (PDF).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, Send, Inbox, Search, CheckCircle2, X, FileDown, UserMinus, ChevronRight, Building2, User, Users, Clock, AlertTriangle, Undo2 } from "lucide-react";
import supabase from "../../lib/supabase";
import { Sheet, Spinner } from "./components";
import { downloadTransferPdf } from "../../lib/dtu/bastPdf";

const FF = `"DM Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif`;
const C = {
  card: "#FFFFFF", sub: "#F6F7F9", line: "#E9EAEE", hi: "#17181C", mid: "#61616C", lo: "#A2A2AD",
  brand: "#ED1C24", mag: "#C6168D", green: "#1A9E5A", amber: "#B7791F", blue: "#2563EB", red: "#DC2626",
  md: "0 1px 3px rgba(23,24,28,0.06), 0 10px 26px rgba(23,24,28,0.05)", grad: "linear-gradient(135deg,#ED1C24 0%,#C6168D 100%)",
};
const REASONS = [["resign", "Resign"], ["redistribusi", "Redistribusi"], ["retur ke partner", "Retur ke Partner"], ["lainnya", "Lainnya"]];
const TYPE_ICON = { tl: User, ae: User, sm: Users, mdi: Building2 };
const TYPE_LBL = { tl: "Team Leader", ae: "AE", sm: "Sales Manager", mdi: "Partner" };
const ST = { awaiting: ["Menunggu konfirmasi", C.amber], approved: ["BAST terbit", C.green], rejected: ["Ditolak", C.red], cancelled: ["Dibatalkan", C.lo] };
const fmtDT = (iso) => iso ? new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const errMsg = (e) => (e?.message || String(e || "Terjadi kesalahan")).replace(/^.*?ERROR:\s*/, "");

const Card = ({ children, style, onClick }) => <div onClick={onClick} style={{ background: C.card, borderRadius: 18, border: `1px solid ${C.line}`, boxShadow: C.md, padding: 16, cursor: onClick ? "pointer" : "default", ...style }}>{children}</div>;
const Title = ({ children, right }) => <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "20px 2px 10px" }}><div style={{ fontSize: 15, fontWeight: 800, color: C.hi }}>{children}</div>{right}</div>;
const Btn = ({ children, onClick, kind = "primary", disabled, style }) => {
  const k = { primary: { background: C.brand, color: "#fff", border: "none" }, ghost: { background: "#fff", color: C.mid, border: `1px solid ${C.line}` }, green: { background: C.green, color: "#fff", border: "none" }, danger: { background: "#fff", color: C.red, border: "1px solid #F5C2C2" } }[kind];
  return <button onClick={disabled ? undefined : onClick} style={{ height: 48, borderRadius: 13, padding: "0 16px", fontFamily: FF, fontSize: 14.5, fontWeight: 700, cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, ...k, ...style }}>{children}</button>;
};
const Chip = ({ on, children, onClick }) => <button onClick={onClick} style={{ height: 36, padding: "0 13px", borderRadius: 99, border: `1px solid ${on ? C.brand : C.line}`, background: on ? "rgba(237,28,36,0.08)" : "#fff", color: on ? C.brand : C.mid, fontFamily: FF, fontSize: 12.5, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>{children}</button>;

/** Daftar kartu dengan centang + cari + pilih semua. */
function CardPicker({ cards, selected, setSelected, labelOn = "Dipilih" }) {
  const [q, setQ] = useState("");
  const shown = cards.filter((c) => !q || c.msisdn.includes(q.replace(/\D/g, "")));
  const all = shown.length > 0 && shown.every((c) => selected.has(c.id));
  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  return (
    <div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <div style={{ position: "relative", flex: 1 }}>
          <Search size={15} color={C.lo} style={{ position: "absolute", left: 12, top: 14 }} />
          <input value={q} onChange={(e) => setQ(e.target.value)} inputMode="numeric" placeholder="Cari MSISDN" style={{ width: "100%", height: 44, borderRadius: 12, border: `1px solid ${C.line}`, background: C.sub, padding: "0 12px 0 36px", fontFamily: FF, fontSize: 14.5, outline: "none", boxSizing: "border-box" }} />
        </div>
        <button onClick={() => setSelected((s) => { const n = new Set(s); shown.forEach((c) => all ? n.delete(c.id) : n.add(c.id)); return n; })} style={{ height: 44, padding: "0 12px", borderRadius: 12, border: `1px solid ${C.line}`, background: "#fff", fontFamily: FF, fontSize: 12.5, fontWeight: 700, color: C.mid, cursor: "pointer", whiteSpace: "nowrap" }}>{all ? "Hapus semua" : "Pilih semua"}</button>
      </div>
      <div style={{ fontSize: 12, fontWeight: 700, color: C.mid, margin: "9px 2px 6px" }}>{labelOn} {selected.size} dari {cards.length} kartu</div>
      <div style={{ maxHeight: "34vh", overflow: "auto", border: `1px solid ${C.line}`, borderRadius: 13 }}>
        {shown.length === 0 && <div style={{ padding: 16, fontSize: 13, color: C.lo, textAlign: "center" }}>Tidak ada kartu.</div>}
        {shown.map((c) => {
          const on = selected.has(c.id);
          return (
            <label key={c.id} style={{ display: "flex", alignItems: "center", gap: 11, padding: "11px 13px", borderBottom: `1px solid ${C.line}`, background: on ? "rgba(237,28,36,0.035)" : "#fff", cursor: "pointer" }}>
              <input type="checkbox" checked={on} onChange={() => toggle(c.id)} style={{ width: 19, height: 19, accentColor: C.brand }} />
              <span style={{ fontSize: 14.5, fontWeight: 800, letterSpacing: "0.01em", flex: 1 }}>{c.msisdn}</span>
              {c.mdi && <span style={{ fontSize: 10.5, fontWeight: 700, color: C.lo }}>{c.branch}</span>}
            </label>);
        })}
      </div>
    </div>
  );
}

export default function MutasiScreen({ me, preview, flash, setSuccess }) {
  const [list, setList] = useState(null);
  const [mine, setMine] = useState([]);
  const [targets, setTargets] = useState([]);
  const [team, setTeam] = useState([]);
  const [send, setSend] = useState(null);      // { step, target, selected:Set, reason, note }
  const [resp, setResp] = useState(null);      // { t, items, notReceived:Set }
  const [pull, setPull] = useState(null);      // { person, cards, selected, absent, reason }
  const [busy, setBusy] = useState(false);
  const guard = () => { if (preview) { flash("Mode pratinjau: hanya lihat", "err"); return true; } return false; };

  const load = useCallback(async () => {
    const [t, h, g] = await Promise.all([
      supabase.from("dtu_transfer").select("*").or(`from_person.eq.${me.id},to_person.eq.${me.id}`).order("created_at", { ascending: false }).limit(60),
      supabase.rpc("dtu_holdings", { p_person: me.id }),
      preview ? Promise.resolve({ data: [] }) : supabase.rpc("dtu_transfer_targets"),
    ]);
    setList(t.data || []); setMine(h.data || []); setTargets(g.data || []);
    if (me.role === "tl") { const { data } = await supabase.from("dtu_person").select("id,full_name,sales_code,role,status").eq("tl_id", me.id).eq("status", "active").order("full_name"); setTeam(data || []); }
    if (me.role === "sm") { const { data } = await supabase.from("dtu_person").select("id,full_name,sales_code,role,status,tl_id,city").in("role", ["tl", "ae"]).eq("status", "active").order("role", { ascending: false }).order("full_name"); setTeam(data || []); }
  }, [me.id, me.role, preview]);
  useEffect(() => { load(); }, [load]);

  const incoming = useMemo(() => (list || []).filter((t) => t.status === "awaiting" && ((t.initiated_side === "from" && t.to_person === me.id) || (t.initiated_side === "to" && t.from_person === me.id))), [list, me.id]);
  const outgoing = useMemo(() => (list || []).filter((t) => t.status === "awaiting" && !incoming.includes(t)), [list, incoming]);
  const done = useMemo(() => (list || []).filter((t) => t.status !== "awaiting"), [list]);

  const openResp = async (t) => {
    const { data } = await supabase.from("dtu_transfer_item").select("msisdn_id, m:dtu_msisdn(msisdn)").eq("transfer_id", t.id);
    setResp({ t, items: (data || []).map((x) => ({ id: x.msisdn_id, msisdn: x.m?.msisdn })).sort((a, b) => a.msisdn.localeCompare(b.msisdn)), received: new Set((data || []).map((x) => x.msisdn_id)) });
  };
  const doResp = async (accept) => {
    if (guard()) return;
    setBusy(true);
    const notReceived = resp.items.filter((i) => !resp.received.has(i.id)).map((i) => i.id);
    const { data, error } = await supabase.rpc("dtu_transfer_respond", { p_id: resp.t.id, p_accept: accept, p_not_received: notReceived, p_note: null });
    setBusy(false);
    if (error) { flash(errMsg(error), "err"); return; }
    setResp(null);
    if (accept) setSuccess({ title: "BAST mutasi terbit", sub: `${data.number} · ${data.received} kartu` }); else flash("Mutasi ditolak");
    load();
  };
  const doSend = async () => {
    if (guard()) return;
    const tg = send.target;
    setBusy(true);
    const { data, error } = await supabase.rpc("dtu_transfer_create", { p_to_type: tg.type, p_to_person: tg.id || null, p_to_mdi: tg.mdi || null, p_msisdn_ids: [...send.selected], p_reason: send.reason, p_note: send.note || null });
    setBusy(false);
    if (error) { flash(errMsg(error), "err"); return; }
    setSend(null);
    if (data.status === "approved") setSuccess({ title: "BAST mutasi terbit", sub: `${data.number} · ${data.count} kartu ke ${tg.label}${data.auto ? " (penerima belum punya login, langsung tercatat)" : ""}` });
    else setSuccess({ title: "Mutasi dikirim", sub: `${data.count} kartu ke ${tg.label}. BAST terbit setelah penerima konfirmasi.` });
    load();
  };
  const openPull = async (person) => {
    const { data, error } = await supabase.rpc("dtu_holdings", { p_person: person.id });
    if (error) { flash(errMsg(error), "err"); return; }
    setPull({ person, cards: data || [], selected: new Set((data || []).map((c) => c.id)), absent: true, reason: "resign" });
  };
  const doPull = async () => {
    if (guard()) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("dtu_transfer_create", { p_to_type: me.role, p_to_person: me.id, p_to_mdi: null, p_msisdn_ids: [...pull.selected], p_reason: pull.reason, p_note: pull.absent ? "Pemegang tidak dapat konfirmasi" : null, p_from_person: pull.person.id, p_giver_absent: pull.absent });
    setBusy(false);
    if (error) { flash(errMsg(error), "err"); return; }
    setPull(null);
    if (data.status === "approved") setSuccess({ title: "Kartu ditarik", sub: `BAST ${data.number} · ${data.count} kartu kembali ke Anda` });
    else flash(`Permintaan tarik ${data.count} kartu dikirim ke ${pull.person.full_name}`);
    load();
  };
  const pdf = async (t) => { try { await downloadTransferPdf(supabase, t.id); } catch (e) { flash(errMsg(e), "err"); } };
  const cancel = async (t) => { if (guard() || !confirm("Batalkan mutasi ini?")) return; const { error } = await supabase.rpc("dtu_transfer_cancel", { p_id: t.id }); if (error) flash(errMsg(error), "err"); else { flash("Mutasi dibatalkan"); load(); } };

  if (!list) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={26} color={C.brand} /></div>;
  const subordinates = team.filter((p) => p.role === (me.role === "tl" ? "ae" : p.role));

  return (
    <>
      <Card style={{ background: C.grad, color: "#fff", border: "none" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ width: 44, height: 44, borderRadius: 13, background: "rgba(255,255,255,0.18)", display: "flex", alignItems: "center", justifyContent: "center" }}><ArrowLeftRight size={21} /></div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 16, fontWeight: 800 }}>Mutasi kartu</div>
            <div style={{ fontSize: 12.5, fontWeight: 600, opacity: 0.92 }}>{mine.length} kartu bisa dipindah · kartu terjual/GA tidak ikut</div>
          </div>
        </div>
        <Btn onClick={() => setSend({ step: 1, target: null, selected: new Set(), reason: me.role === "ae" ? "resign" : "redistribusi", note: "" })} disabled={!mine.length}
          style={{ width: "100%", marginTop: 14, background: "#fff", color: C.brand }}><Send size={16} /> Pindahkan kartu</Btn>
      </Card>

      {incoming.length > 0 && <>
        <Title>Perlu konfirmasi Anda</Title>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {incoming.map((t) => (
            <Card key={t.id} style={{ borderColor: "rgba(183,121,31,0.35)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 38, height: 38, borderRadius: 12, background: "rgba(183,121,31,0.1)", color: C.amber, display: "flex", alignItems: "center", justifyContent: "center" }}>{t.initiated_side === "from" ? <Inbox size={18} /> : <Undo2 size={18} />}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 800 }}>{t.initiated_side === "from" ? `${t.count_sent} kartu dari ${t.from_label}` : `${t.to_label} meminta ${t.count_sent} kartu dikembalikan`}</div>
                  <div style={{ fontSize: 12, color: C.mid, fontWeight: 600 }}>{t.reason}{t.note ? ` · ${t.note}` : ""} · {fmtDT(t.created_at)}</div>
                </div>
              </div>
              <Btn style={{ width: "100%", marginTop: 12 }} onClick={() => openResp(t)}><CheckCircle2 size={16} /> Periksa & konfirmasi</Btn>
            </Card>))}
        </div>
      </>}

      {(me.role === "tl" || me.role === "sm") && (
        <>
          <Title>Tarik kartu dari {me.role === "tl" ? "AE" : "TL / AE"}</Title>
          <Card style={{ padding: 6 }}>
            {subordinates.length === 0 && <div style={{ padding: 16, fontSize: 13, color: C.lo, textAlign: "center" }}>Belum ada bawahan.</div>}
            {subordinates.map((p) => (
              <div key={p.id} onClick={() => openPull(p)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 10px", borderBottom: `1px solid ${C.line}`, cursor: "pointer" }}>
                <div style={{ width: 34, height: 34, borderRadius: 10, background: C.sub, color: C.mid, display: "flex", alignItems: "center", justifyContent: "center" }}><UserMinus size={16} /></div>
                <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 13.5, fontWeight: 800 }}>{p.full_name}</div><div style={{ fontSize: 11.5, color: C.mid, fontWeight: 600 }}>{p.role === "tl" ? "TL" : "AE"} · {p.sales_code}{p.city ? ` · ${p.city}` : ""}</div></div>
                <ChevronRight size={16} color={C.lo} />
              </div>))}
          </Card>
          <div style={{ fontSize: 11.5, color: C.lo, fontWeight: 600, margin: "6px 4px 0" }}>Untuk bawahan yang resign: kartu langsung kembali ke Anda dan BAST mutasi terbit tanpa konfirmasi mereka.</div>
        </>
      )}

      {outgoing.length > 0 && <>
        <Title>Menunggu konfirmasi pihak lain</Title>
        <Card style={{ padding: 6 }}>
          {outgoing.map((t) => (
            <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 10px", borderBottom: `1px solid ${C.line}` }}>
              <Clock size={17} color={C.amber} />
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 13.5, fontWeight: 800 }}>{t.count_sent} kartu → {t.to_label}</div><div style={{ fontSize: 11.5, color: C.mid }}>{t.reason} · {fmtDT(t.created_at)}</div></div>
              <button onClick={() => cancel(t)} style={{ height: 32, padding: "0 10px", borderRadius: 9, border: `1px solid ${C.line}`, background: "#fff", color: C.mid, fontFamily: FF, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Batal</button>
            </div>))}
        </Card>
      </>}

      <Title>Riwayat mutasi</Title>
      <Card style={{ padding: 6 }}>
        {done.length === 0 && <div style={{ padding: 18, fontSize: 13, color: C.lo, textAlign: "center" }}>Belum ada mutasi.</div>}
        {done.map((t) => {
          const [lbl, col] = ST[t.status]; const out = t.from_person === me.id;
          return (
            <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 10px", borderBottom: `1px solid ${C.line}` }}>
              <div style={{ width: 34, height: 34, borderRadius: 10, background: out ? "rgba(237,28,36,0.07)" : "rgba(26,158,90,0.09)", color: out ? C.brand : C.green, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 800 }}>{out ? "↑" : "↓"}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{out ? `Ke ${t.to_label}` : `Dari ${t.from_label}`}</div>
                <div style={{ fontSize: 11.5, color: C.mid }}>{t.number || "—"} · {t.count_received ?? t.count_sent} kartu · <span style={{ color: col, fontWeight: 700 }}>{lbl}</span></div>
              </div>
              {t.status === "approved" && <button onClick={() => pdf(t)} style={{ width: 36, height: 36, borderRadius: 10, border: `1px solid ${C.line}`, background: "#fff", color: C.mid, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><FileDown size={16} /></button>}
            </div>);
        })}
      </Card>

      {/* ── Kirim mutasi: 2 langkah ── */}
      {send && (
        <Sheet title={send.step === 1 ? "Pindahkan ke siapa?" : `Pilih kartu untuk ${send.target.label}`} onClose={() => setSend(null)}>
          <div style={{ padding: "0 18px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
            {send.step === 1 ? (
              <>
                {targets.length === 0 && <div style={{ fontSize: 13, color: C.lo }}>Tidak ada tujuan yang tersedia.</div>}
                {["tl", "sm", "ae", "mdi"].map((type) => {
                  const items = targets.filter((x) => x.type === type); if (!items.length) return null;
                  const Icon = TYPE_ICON[type];
                  return (
                    <div key={type}>
                      <div style={{ fontSize: 11.5, fontWeight: 800, color: C.lo, letterSpacing: "0.05em", textTransform: "uppercase", margin: "4px 2px 6px" }}>{TYPE_LBL[type]}</div>
                      <div style={{ border: `1px solid ${C.line}`, borderRadius: 14, overflow: "hidden" }}>
                        {items.map((x) => (
                          <div key={(x.id || x.mdi) + x.branch} onClick={() => setSend({ ...send, step: 2, target: x, reason: type === "mdi" ? "retur ke partner" : send.reason, selected: new Set(mine.filter((c) => type !== "mdi" || c.mdi === x.mdi).map((c) => c.id)) })}
                            style={{ display: "flex", alignItems: "center", gap: 11, padding: "12px 13px", borderBottom: `1px solid ${C.line}`, cursor: "pointer" }}>
                            <div style={{ width: 36, height: 36, borderRadius: 11, background: C.sub, color: C.mag, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon size={17} /></div>
                            <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 14, fontWeight: 800 }}>{x.label}</div><div style={{ fontSize: 11.5, color: C.mid, fontWeight: 600 }}>{x.sub}</div></div>
                            <ChevronRight size={16} color={C.lo} />
                          </div>))}
                      </div>
                    </div>);
                })}
              </>
            ) : (
              <>
                <CardPicker cards={mine.filter((c) => send.target.type !== "mdi" || c.mdi === send.target.mdi)} selected={send.selected} setSelected={(f) => setSend((s) => ({ ...s, selected: typeof f === "function" ? f(s.selected) : f }))} />
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: C.mid, marginBottom: 7 }}>Alasan</div>
                  <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>{REASONS.map(([k, l]) => <Chip key={k} on={send.reason === k} onClick={() => setSend({ ...send, reason: k })}>{l}</Chip>)}</div>
                </div>
                <input value={send.note} onChange={(e) => setSend({ ...send, note: e.target.value })} placeholder="Catatan (opsional)" style={{ height: 46, borderRadius: 12, border: `1px solid ${C.line}`, background: C.sub, padding: "0 13px", fontFamily: FF, fontSize: 14.5, outline: "none" }} />
                <div style={{ display: "flex", gap: 8 }}>
                  <Btn kind="ghost" onClick={() => setSend({ ...send, step: 1 })}>Kembali</Btn>
                  <Btn style={{ flex: 1 }} onClick={doSend} disabled={busy || !send.selected.size}>{busy ? <Spinner size={17} color="#fff" /> : <><Send size={16} /> Kirim {send.selected.size} kartu</>}</Btn>
                </div>
              </>
            )}
          </div>
        </Sheet>
      )}

      {/* ── Konfirmasi mutasi masuk ── */}
      {resp && (
        <Sheet title={resp.t.initiated_side === "from" ? "Terima kartu" : "Kembalikan kartu"} onClose={() => setResp(null)}>
          <div style={{ padding: "0 18px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 13, color: C.mid, fontWeight: 600, lineHeight: 1.5 }}>
              {resp.t.initiated_side === "from"
                ? <>Dari <b style={{ color: C.hi }}>{resp.t.from_label}</b>. Hapus centang kartu yang <b style={{ color: C.hi }}>tidak</b> Anda terima — kartu itu tetap tercatat pada pengirim.</>
                : <><b style={{ color: C.hi }}>{resp.t.to_label}</b> meminta kartu ini dikembalikan. Hapus centang kartu yang tidak Anda serahkan.</>}
            </div>
            <CardPicker cards={resp.items} selected={resp.received} setSelected={(f) => setResp((r) => ({ ...r, received: typeof f === "function" ? f(r.received) : f }))} labelOn="Diterima" />
            <Btn kind="green" onClick={() => doResp(true)} disabled={busy || !resp.received.size}>{busy ? <Spinner size={17} color="#fff" /> : <><CheckCircle2 size={16} /> Setuju, terbitkan BAST ({resp.received.size})</>}</Btn>
            <Btn kind="danger" onClick={() => doResp(false)} disabled={busy}><X size={16} /> Tolak mutasi</Btn>
          </div>
        </Sheet>
      )}

      {/* ── Tarik dari bawahan ── */}
      {pull && (
        <Sheet title={`Tarik kartu dari ${pull.person.full_name}`} onClose={() => setPull(null)}>
          <div style={{ padding: "0 18px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
            {pull.cards.length === 0 ? <div style={{ padding: 14, borderRadius: 12, background: C.sub, fontSize: 13, color: C.mid, fontWeight: 600 }}>Tidak ada kartu yang dipegang (kartu terjual/GA tidak bisa ditarik).</div> : <>
              <CardPicker cards={pull.cards} selected={pull.selected} setSelected={(f) => setPull((p) => ({ ...p, selected: typeof f === "function" ? f(p.selected) : f }))} />
              <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>{REASONS.filter(([k]) => k !== "retur ke partner").map(([k, l]) => <Chip key={k} on={pull.reason === k} onClick={() => setPull({ ...pull, reason: k })}>{l}</Chip>)}</div>
              <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: 12, borderRadius: 13, border: `1px solid ${pull.absent ? C.brand : C.line}`, background: pull.absent ? "rgba(237,28,36,0.04)" : "#fff", cursor: "pointer" }}>
                <input type="checkbox" checked={pull.absent} onChange={(e) => setPull({ ...pull, absent: e.target.checked })} style={{ marginTop: 3, width: 18, height: 18, accentColor: C.brand }} />
                <span style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.45 }}>{pull.person.full_name} tidak bisa konfirmasi (resign)<br /><span style={{ fontWeight: 600, color: C.mid }}>{pull.absent ? "Kartu langsung kembali ke Anda dan BAST mutasi terbit sekarang." : "Permintaan dikirim; BAST terbit setelah mereka konfirmasi."}</span></span>
              </label>
              {pull.absent && <div style={{ display: "flex", gap: 8, fontSize: 12, color: C.amber, fontWeight: 600 }}><AlertTriangle size={15} style={{ flexShrink: 0 }} /> Pastikan kartu fisiknya sudah ada di tangan Anda.</div>}
              <Btn onClick={doPull} disabled={busy || !pull.selected.size}>{busy ? <Spinner size={17} color="#fff" /> : <><Undo2 size={16} /> Tarik {pull.selected.size} kartu</>}</Btn>
            </>}
          </div>
        </Sheet>
      )}
    </>
  );
}
