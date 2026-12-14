import { createRoot } from "react-dom/client";
import { ChevronDown, Layers, Building2, MapPin, AlertTriangle, RefreshCw, Download } from "lucide-react";
const FF = `"DM Sans",system-ui,sans-serif`;
const t = { line: "#E2E2E6", inputBg: "#fff", hi: "#1A1A1D", lo: "#8A8A96", brand: "#ED1C24", card: "#fff", mid: "#5A5A68" };
const Sel = ({ t, style, children, icon, minWidth = 150, ...p }) => (
  <div style={{ position: "relative", display: "inline-flex", alignItems: "center", height: 40, minWidth, borderRadius: 10, border: `1px solid ${t.line}`, background: t.inputBg, ...style }}>
    {icon && <span style={{ position: "absolute", left: 12, display: "flex", color: t.brand, pointerEvents: "none" }}>{icon}</span>}
    <select {...p} style={{ appearance: "none", WebkitAppearance: "none", width: "100%", height: "100%", border: "none", outline: "none", background: "transparent", color: t.hi, fontFamily: FF, fontSize: 13.5, fontWeight: 600, cursor: "pointer", paddingLeft: icon ? 38 : 14, paddingRight: 38 }}>{children}</select>
    <span style={{ position: "absolute", right: 12, display: "flex", color: t.lo, pointerEvents: "none" }}><ChevronDown size={15} /></span>
  </div>);
const Btn = ({ children }) => <button style={{ height: 40, padding: "0 16px", borderRadius: 10, border: `1px solid ${t.line}`, background: "#fff", fontFamily: FF, fontSize: 13.5, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 7 }}>{children}</button>;
const Inp = (p) => <input {...p} style={{ height: 40, borderRadius: 10, border: `1px solid ${t.line}`, padding: "0 14px", fontFamily: FF, fontSize: 13.5, boxSizing: "border-box", ...p.style }} />;
createRoot(document.getElementById("r")).render(<div style={{ padding: 24, fontFamily: FF, display: "flex", flexDirection: "column", gap: 18, width: 900 }}>
  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}><Sel t={t} icon={<Layers size={15} />} minWidth={170}><option>Per kota</option></Sel><Btn><RefreshCw size={14} /></Btn><Btn><Download size={14} /> Export semua MSISDN</Btn></div>
  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
    <Sel t={t} icon={<Building2 size={15} />} style={{ width: "100%" }}><option>JAMBI · PT ULTIMA MULTIMEDIA JAYA</option></Sel>
    <div style={{ display: "flex", gap: 8 }}><Sel t={t} icon={<MapPin size={15} />} style={{ width: 190, flexShrink: 0 }}><option>Semua kota</option></Sel><Inp placeholder="Cari nama atau Sales Code" style={{ flex: 1 }} /></div>
  </div>
  <div style={{ display: "flex", gap: 8 }}><Sel t={t} icon={<AlertTriangle size={15} />} minWidth={170}><option>Segel rusak</option></Sel><Inp placeholder="Catatan retur (opsional)" style={{ width: 220 }} /></div>
</div>);
