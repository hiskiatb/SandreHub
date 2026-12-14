const tls = [["Ismail Gunawan","Kota Medan"],["Sri Jumiarsih","Kota Bengkulu"],["Rizal","Kota Palembang"],["Devi Mulyanti","Kota Jambi"],["Puput Fairus","Kota Banda Aceh"]];
const st = ["bast","di_ae","delivered","ga","usage"];
const rows = []; let seed = 7; const rnd = (n) => { seed = (seed * 9301 + 49297) % 233280; return Math.floor((seed / 233280) * n); };
tls.forEach(([n, c], i) => { for (let a = 0; a < 4; a++) st.forEach((s, k) => rows.push({ tl_id: "t" + i, tl_name: n, tl_code: "SUMA-" + (247100 + i), tl_city: c, ae_id: s === "bast" ? null : `a${i}${a}`, ae_name: s === "bast" ? null : ["Andi","Sinta","Rudi","Maya"][a] + " " + n.split(" ")[0], status: s, n: s === "bast" ? (a === 0 ? 4 + rnd(30) : 0) : 1 + rnd(k === 2 ? 14 : 9 - k) })); });
rows.push({ tl_id: "t0", tl_name: "x", status: "uploaded", n: 12 }); rows.push({ tl_id: "t1", status: "retur", n: 3 });
const team = tls.map(([n, c], i) => ({ id: "t" + i, full_name: n, sales_code: "SUMA-" + (247100 + i), city: c, phone: "0812345" + i, linked: true, ae_total: 4 + i, ae_linked: 4 + i - (i % 3), open_cases: i === 2 ? 2 : 0, pending_handover: i === 1 ? 1 : 0 }));
const supabase = { rpc: async (fn) => ({ data: fn === "dtu_sm_stats" ? rows.filter(r=>r.status) : team, error: null }), from: () => ({ select: () => ({ ilike: () => ({ limit: async () => ({ data: [] }) }), eq: () => ({ order: async () => ({ data: [] }) }) }) }) };
export default supabase;
