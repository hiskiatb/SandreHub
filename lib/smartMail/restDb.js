// lib/smartMail/restDb.js — [SandraHub] menjalankan query Smart Mail lewat API tabel Supabase (PostgREST)
// memakai SUPABASE_SERVICE_ROLE_KEY yang sudah dipakai fitur SandraHub lain. Dengan ini Smart Mail
// tidak butuh password database (SUPABASE_DB_URL). Bukan pengeksekusi SQL bebas: hanya bentuk query
// yang dipakai lib/smartMail/server.js dan mdi.js yang dikenali (SELECT/INSERT/UPDATE/DELETE sederhana
// pada tabel sm_*), lalu diterjemahkan ke permintaan REST biasa.

const BASE = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
export const REST_TERSEDIA = Boolean(BASE && KEY);

const TABEL = new Set(['sm_jenis_surat', 'sm_history_surat', 'sm_approvals', 'sm_mdi_template', 'sm_mdi_email_template']);

async function rest(method, path, body, prefer) {
    const headers = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
    if (prefer) headers.Prefer = prefer;
    const res = await fetch(BASE + '/rest/v1/' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const teks = await res.text();
    let data = null;
    try { data = teks ? JSON.parse(teks) : null; } catch (e) { data = null; }
    if (!res.ok) throw new Error((data && (data.message || data.error)) || teks || ('HTTP ' + res.status));
    const range = res.headers.get('content-range') || '';
    const total = /\/(\d+)$/.test(range) ? Number(range.split('/')[1]) : null;
    return { data, total };
}

const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
const kolomBersih = (c) => c.trim().replace(/^\w+\./, '');

// Pisah berdasarkan koma / AND di level teratas (tidak di dalam kurung atau tanda kutip).
function pisahAtas(s, pemisah) {
    const out = []; let dalam = 0, kutip = false, mulai = 0;
    const re = pemisah === ',' ? null : new RegExp('^\\s+' + pemisah + '\\s+', 'i');
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (ch === "'") { if (kutip && s[i + 1] === "'") { i++; continue; } kutip = !kutip; continue; }
        if (kutip) continue;
        if (ch === '(') dalam++;
        else if (ch === ')') dalam--;
        else if (dalam === 0) {
            if (pemisah === ',' && ch === ',') { out.push(s.slice(mulai, i)); mulai = i + 1; }
            else if (re && /\s/.test(ch)) {
                const m = s.slice(i).match(re);
                if (m) { out.push(s.slice(mulai, i)); i += m[0].length - 1; mulai = i + 1; }
            }
        }
    }
    out.push(s.slice(mulai));
    return out.map(x => x.trim()).filter(x => x.length);
}

function pembacaNilai(args) {
    let i = 0;
    return {
        baca(tok, baris) {
            tok = tok.trim();
            if (tok === '?') { const v = args[i++]; return v === undefined ? null : v; }
            if (/^'.*'$/s.test(tok)) return tok.slice(1, -1).replace(/''/g, "'");
            if (/^null$/i.test(tok)) return null;
            if (/^-?\d+(\.\d+)?$/.test(tok)) return Number(tok);
            const ex = tok.match(/^excluded\.(\w+)$/i);
            if (ex && baris) return baris[ex[1]];
            throw new Error('Nilai SQL tidak dikenali oleh adapter REST: ' + tok);
        },
    };
}

const encEq = (v) => encodeURIComponent(String(v));
const encIn = (vals) => '(' + vals.map(v => '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').map(encodeURIComponent).join(',') + ')';

// WHERE -> query string PostgREST.
function filterDari(where, nilai) {
    if (!where) return [];
    const q = [];
    for (const kond of pisahAtas(where, 'AND')) {
        let m;
        if ((m = kond.match(/^\(\s*([\w.]+) IS NULL OR ([\w.]+) <> (.+)\)$/i))) {
            const v = nilai.baca(m[3]);
            q.push('or=' + encodeURIComponent(`(${kolomBersih(m[1])}.is.null,${kolomBersih(m[2])}.neq.${v})`));
        } else if ((m = kond.match(/^([\w.]+) IS NOT NULL$/i))) q.push(kolomBersih(m[1]) + '=not.is.null');
        else if ((m = kond.match(/^([\w.]+) IS NULL$/i))) q.push(kolomBersih(m[1]) + '=is.null');
        else if ((m = kond.match(/^([\w.]+) IN \((.*)\)$/i))) {
            const vals = pisahAtas(m[2], ',').map(t => nilai.baca(t));
            q.push(kolomBersih(m[1]) + '=in.' + encIn(vals));
        } else if ((m = kond.match(/^([\w.]+) (=|<>|!=) (.+)$/))) {
            const v = nilai.baca(m[3]);
            if (v === null) q.push(kolomBersih(m[1]) + (m[2] === '=' ? '=is.null' : '=not.is.null'));
            else q.push(kolomBersih(m[1]) + (m[2] === '=' ? '=eq.' : '=neq.') + encEq(v));
        } else throw new Error('Kondisi WHERE tidak dikenali oleh adapter REST: ' + kond);
    }
    return q;
}

function pastikanTabel(t) {
    if (!TABEL.has(t)) throw new Error('Tabel tidak diizinkan untuk adapter REST: ' + t);
}

async function ambilSemua(tabel, params) {
    // Ambil per halaman 1000 baris (batas default PostgREST).
    const hasil = [];
    for (let off = 0; ; off += 1000) {
        const { data } = await rest('GET', `${tabel}?${params.concat(['limit=1000', 'offset=' + off]).join('&')}`);
        hasil.push(...(data || []));
        if (!data || data.length < 1000) break;
    }
    return hasil;
}

// Riwayat + status approval (SELECT ... FROM sm_history_surat h LEFT JOIN sm_approvals a ...).
async function riwayatGabung(sql, nilai) {
    const m = sql.match(/^SELECT (.+?), COALESCE\(a\.is_approved, h\.is_approved\) AS is_approved, a\.approver_name, COALESCE\(a\.status, h\.status\) AS status, a\.rejection_reason FROM sm_history_surat h LEFT JOIN sm_approvals a ON h\.batch_id = a\.batch_id(?: WHERE (.+?))?(?: ORDER BY h\.created_at DESC)?$/i);
    if (!m) throw new Error('Query riwayat tidak dikenali oleh adapter REST.');
    const kolom = pisahAtas(m[1], ',').map(kolomBersih);
    const params = ['select=' + kolom.concat(['is_approved', 'status']).join(','), ...filterDari(m[2], nilai), 'order=created_at.desc'];
    const rows = await ambilSemua('sm_history_surat', params);
    const ids = Array.from(new Set(rows.map(r => r.batch_id).filter(Boolean)));
    const appr = {};
    for (let i = 0; i < ids.length; i += 80) {
        const { data } = await rest('GET', 'sm_approvals?select=batch_id,is_approved,status,approver_name,rejection_reason&batch_id=in.' + encIn(ids.slice(i, i + 80)));
        (data || []).forEach(a => { appr[a.batch_id] = a; });
    }
    const out = rows.map(r => {
        const a = appr[r.batch_id];
        return Object.assign({}, r, {
            is_approved: a && a.is_approved != null ? a.is_approved : r.is_approved,
            approver_name: a ? a.approver_name : null,
            status: a && a.status != null ? a.status : r.status,
            rejection_reason: a ? a.rejection_reason : null,
        });
    });
    return { rows: out, rowsAffected: out.length };
}

export async function restExecute(query) {
    const sql = norm(typeof query === 'string' ? query : query.sql);
    const args = typeof query === 'string' ? [] : (query.args || []).map(a => typeof a === 'boolean' ? (a ? 1 : 0) : a);
    const nilai = pembacaNilai(args);
    let m;

    if (/^CREATE TABLE IF NOT EXISTS sm_\w+/i.test(sql)) return { rows: [], rowsAffected: 0 }; // tabel sudah dibuat di Supabase

    if (/LEFT JOIN sm_approvals a ON h\.batch_id = a\.batch_id/i.test(sql)) return riwayatGabung(sql, nilai);

    // SELECT
    if ((m = sql.match(/^SELECT (.+?) FROM (\w+)(?: WHERE (.+?))?(?: ORDER BY (.+?))?(?: LIMIT (\?|\d+))?$/i))) {
        const [, kolomTeks, tabel, where, order, limit] = m;
        pastikanTabel(tabel);
        const filter = filterDari(where, nilai);
        if (/^COUNT\(\*\)( AS (\w+))?$/i.test(kolomTeks)) {
            const alias = (kolomTeks.match(/ AS (\w+)$/i) || [])[1] || 'count';
            const { total } = await rest('GET', `${tabel}?${filter.concat(['select=*', 'limit=1']).join('&')}`, undefined, 'count=exact');
            return { rows: [{ [alias]: total || 0 }], rowsAffected: 1 };
        }
        const cols = kolomTeks.trim() === '*' ? '*' : pisahAtas(kolomTeks, ',').map(kolomBersih).join(',');
        const params = ['select=' + cols, ...filter];
        if (order) params.push('order=' + pisahAtas(order, ',').map(o => { const p = o.split(/\s+/); return kolomBersih(p[0]) + '.' + (/desc/i.test(p[1] || '') ? 'desc' : 'asc'); }).join(','));
        if (limit) {
            const n = Number(nilai.baca(limit));
            const { data } = await rest('GET', `${tabel}?${params.concat(['limit=' + n]).join('&')}`);
            return { rows: data || [], rowsAffected: (data || []).length };
        }
        const rows = await ambilSemua(tabel, params);
        return { rows, rowsAffected: rows.length };
    }

    // INSERT [ON CONFLICT (k) DO NOTHING | DO UPDATE SET ...]
    if ((m = sql.match(/^INSERT INTO (\w+) ?\((.+?)\) VALUES ?\((.+?)\)(?: ON CONFLICT ?\((\w+)\) DO (NOTHING|UPDATE SET (.+)))?$/i))) {
        const [, tabel, kolomTeks, nilaiTeks, kunci, aksi, setTeks] = m;
        pastikanTabel(tabel);
        const kolom = pisahAtas(kolomTeks, ',');
        const vals = pisahAtas(nilaiTeks, ',');
        if (kolom.length !== vals.length) throw new Error('Jumlah kolom dan nilai INSERT tidak sama.');
        const baris = {};
        kolom.forEach((c, i) => { baris[c.trim()] = nilai.baca(vals[i]); });
        if (!kunci) {
            const { data } = await rest('POST', tabel, baris, 'return=representation');
            const r = (data || [])[0] || {};
            return { rows: data || [], rowsAffected: (data || []).length, lastInsertRowid: r.id };
        }
        const { data } = await rest('POST', `${tabel}?on_conflict=${kunci}`, baris, 'return=representation,resolution=ignore-duplicates');
        if ((data || []).length || /^NOTHING$/i.test(aksi)) return { rows: data || [], rowsAffected: (data || []).length, lastInsertRowid: ((data || [])[0] || {}).id };
        // Sudah ada: perbarui hanya kolom di DO UPDATE SET (sama seperti SQL aslinya).
        const set = {};
        for (const bagian of pisahAtas(setTeks, ',')) {
            const s = bagian.match(/^(\w+) = (.+)$/);
            if (!s) throw new Error('SET tidak dikenali oleh adapter REST: ' + bagian);
            set[s[1]] = nilai.baca(s[2], baris);
        }
        const r = await rest('PATCH', `${tabel}?${kunci}=eq.${encEq(baris[kunci])}`, set, 'return=minimal,count=exact');
        return { rows: [], rowsAffected: r.total || 1 };
    }

    // UPDATE t SET ... WHERE ...
    if ((m = sql.match(/^UPDATE (\w+) SET (.+?) WHERE (.+)$/i))) {
        const [, tabel, setTeks, where] = m;
        pastikanTabel(tabel);
        const set = {};
        for (const bagian of pisahAtas(setTeks, ',')) {
            const s = bagian.match(/^(\w+) = (.+)$/);
            if (!s) throw new Error('SET tidak dikenali oleh adapter REST: ' + bagian);
            set[s[1]] = nilai.baca(s[2]);
        }
        const filter = filterDari(where, nilai);
        const r = await rest('PATCH', `${tabel}?${filter.join('&')}`, set, 'return=minimal,count=exact');
        return { rows: [], rowsAffected: r.total || 0 };
    }

    // DELETE dari sm_approvals yang batch-nya sudah tidak ada di riwayat.
    if (/^DELETE FROM sm_approvals WHERE batch_id NOT IN \(SELECT DISTINCT batch_id FROM sm_history_surat WHERE batch_id IS NOT NULL\)$/i.test(sql)) {
        const ada = await ambilSemua('sm_history_surat', ['select=batch_id', 'batch_id=not.is.null']);
        const ids = Array.from(new Set(ada.map(r => r.batch_id)));
        const filter = ids.length ? 'batch_id=not.in.' + encIn(ids) : 'batch_id=not.is.null';
        const r = await rest('DELETE', `sm_approvals?${filter}`, undefined, 'return=minimal,count=exact');
        return { rows: [], rowsAffected: r.total || 0 };
    }

    // DELETE FROM t WHERE ...
    if ((m = sql.match(/^DELETE FROM (\w+) WHERE (.+)$/i))) {
        const [, tabel, where] = m;
        pastikanTabel(tabel);
        const r = await rest('DELETE', `${tabel}?${filterDari(where, nilai).join('&')}`, undefined, 'return=minimal,count=exact');
        return { rows: [], rowsAffected: r.total || 0 };
    }

    throw new Error('Query Smart Mail tidak dikenali oleh adapter REST: ' + sql.slice(0, 120));
}
