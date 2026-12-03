// lib/smartMail/db.js — SALINAN db.js Smart Mail Sumatera (koneksi Postgres langsung lewat SUPABASE_DB_URL).
import pkg from 'pg';

// ============================================================================
// KONEKSI DATABASE: semua data aplikasi disimpan di Supabase (Postgres).
// Isi SUPABASE_DB_URL dengan connection string Supabase (Transaction pooler, port 6543).
// db.execute({ sql, args }) -> { rows }, placeholder "?" otomatis diubah ke $1, $2, ...
// ============================================================================

const { Pool } = pkg;

const postgresUrl = process.env.SUPABASE_DB_URL;

export const DB_BELUM_DISETEL = 'Database belum dikonfigurasi: isi environment variable SUPABASE_DB_URL dengan connection string Supabase TraceHub (Transaction pooler), lalu redeploy.';
// [SandraHub] MODE LOKAL: saat `npm run dev` tanpa SUPABASE_DB_URL, data disimpan di database
// lokal (PGlite, folder .tmp_smart_mail_db) supaya Partner SDP & MDI bisa dicoba penuh di
// localhost. Tidak pernah aktif di Vercel/production (NODE_ENV=production).
export const MODE_LOKAL = !postgresUrl && process.env.NODE_ENV !== 'production';
export const dbSiap = Boolean(postgresUrl) || MODE_LOKAL || Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NODE_ENV === 'production');
if (!dbSiap) console.error(`❌ ${DB_BELUM_DISETEL}`);

export const pool = postgresUrl
    ? new Pool({ connectionString: postgresUrl, ssl: /@(localhost|127\.0\.0\.1)[:/]/.test(postgresUrl) ? false : { rejectUnauthorized: false }, max: 3 })
    : null;

// [SandraHub] Host langsung Supabase (db.<ref>.supabase.co) hanya punya alamat IPv6, sedangkan Vercel
// hanya IPv4 -> "getaddrinfo ENOTFOUND". Kalau SUPABASE_DB_URL masih memakai host itu dan tidak bisa
// di-resolve, otomatis pakai Supavisor pooler (IPv4) dengan password yang sama:
//   user postgres.<ref>, host aws-<n>-<region>.pooler.supabase.com, port 6543.
// Region dicoba berurutan (atau isi SUPABASE_POOLER_HOST untuk menentukannya); yang berhasil disimpan.
const REGION_POOLER = ['ap-southeast-1', 'ap-northeast-1', 'ap-southeast-2', 'ap-south-1', 'ap-northeast-2', 'us-east-1', 'us-west-1', 'us-east-2', 'eu-central-1', 'eu-west-1', 'eu-west-2', 'eu-west-3', 'ca-central-1', 'sa-east-1'];
function infoHostLangsung(url) {
    try {
        const u = new URL(url);
        const m = u.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/);
        if (!m) return null;
        return { ref: m[1], password: decodeURIComponent(u.password), database: (u.pathname || '/postgres').slice(1) || 'postgres', host: u.hostname };
    } catch (e) { return null; }
}
let poolAktif = null;
async function ambilPool() {
    if (poolAktif) return poolAktif;
    const info = postgresUrl && infoHostLangsung(postgresUrl);
    if (!info) { poolAktif = pool; return poolAktif; }
    // Host langsung bisa di-resolve ke IPv4? Pakai apa adanya.
    try {
        const dns = await import('dns');
        await dns.promises.lookup(info.host, { family: 4 });
        poolAktif = pool; return poolAktif;
    } catch (e) { /* tidak ada IPv4: lanjut ke pooler */ }
    const kandidat = process.env.SUPABASE_POOLER_HOST
        ? [process.env.SUPABASE_POOLER_HOST]
        : [].concat(...REGION_POOLER.map(r => ['aws-0-' + r + '.pooler.supabase.com', 'aws-1-' + r + '.pooler.supabase.com']));
    let errTerakhir = null;
    for (const host of kandidat) {
        const p = new Pool({ host, port: 6543, user: 'postgres.' + info.ref, password: info.password, database: info.database, ssl: { rejectUnauthorized: false }, max: 3, connectionTimeoutMillis: 5000 });
        try {
            await p.query('select 1');
            console.log('ℹ️ Smart Mail: SUPABASE_DB_URL memakai host IPv6, otomatis pakai pooler ' + host + ':6543.');
            poolAktif = p;
            return poolAktif;
        } catch (e) {
            errTerakhir = e;
            p.end().catch(() => {});
            // Region salah -> "Tenant or user not found" / host tidak ada: coba berikutnya.
            if (/tenant or user not found|ENOTFOUND|ECONNREFUSED|timeout/i.test(String(e.message))) continue;
            throw e; // mis. password salah: berhenti, tampilkan pesan aslinya.
        }
    }
    throw new Error('Tidak bisa terhubung ke database Smart Mail lewat pooler Supabase (' + (errTerakhir ? errTerakhir.message : 'tidak ada kandidat') + '). Isi SUPABASE_DB_URL dengan connection string "Transaction pooler" dari Supabase.');
}

const toPostgresSql = (sql) => {
    let i = 0;
    return sql.replace(/\?/g, () => `$${++i}`);
};

async function bukaDbLokal() {
    const [{ PGlite }, fs, path] = await Promise.all([import('@electric-sql/pglite'), import('fs'), import('path')]);
    const lokasi = path.join(process.cwd(), '.tmp_smart_mail_db');
    const schema = fs.readFileSync(path.join(process.cwd(), 'docs', 'sql', 'smart_mail_schema.sql'), 'utf8');
    try {
        const pg = new PGlite(lokasi);
        await pg.exec(schema);
        console.log(`ℹ️ Smart Mail MODE LOKAL: database lokal di ${lokasi} (SUPABASE_DB_URL kosong).`);
        return pg;
    } catch (e) {
        // [SandraHub] Folder database lokal rusak (mis. server dev dimatikan saat sedang menulis):
        // pindahkan ke samping dan buat database lokal baru, supaya halaman tetap bisa dipakai.
        const cadangan = `${lokasi}.rusak-${Date.now()}`;
        try { fs.renameSync(lokasi, cadangan); } catch (_) { /* abaikan */ }
        console.error(`⚠️ Database lokal Smart Mail rusak (${e.message}). Dipindah ke ${cadangan}, dibuat database lokal baru.`);
        const pg = new PGlite(lokasi);
        await pg.exec(schema);
        return pg;
    }
}

async function dbLokal() {
    if (!globalThis.__smartMailPgliteV2) {
        globalThis.__smartMailPgliteV2 = bukaDbLokal().catch((e) => { globalThis.__smartMailPgliteV2 = null; throw e; });
    }
    return globalThis.__smartMailPgliteV2;
}

// Kesalahan WebAssembly (mis. "unreachable"/"Aborted") berarti instance PGlite sudah mati: buka ulang di query berikutnya.
const pgliteMati = (e) => e && (e.name === 'RuntimeError' || /unreachable|Aborted/i.test(String(e.message)));

// [SandraHub] Jalur tanpa password database: kalau fungsi public.sm_exec ada (docs/sql/sm_exec_rpc.sql),
// SQL dijalankan lewat Supabase REST memakai SUPABASE_SERVICE_ROLE_KEY (yang sudah dipakai fitur lain).
// Aktif di production (Vercel) atau kalau SM_DB_VIA=rpc. Kalau fungsi belum dibuat, kembali ke koneksi pg biasa.
const RPC_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const RPC_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const RPC_AKTIF = Boolean(RPC_URL && RPC_KEY) && (process.env.NODE_ENV === 'production' || process.env.SM_DB_VIA === 'rpc');
let rpcTidakAda = false;
async function jalankanRpc(sql, args) {
    const res = await fetch(RPC_URL.replace(/\/$/, '') + '/rest/v1/rpc/sm_exec', {
        method: 'POST',
        headers: { apikey: RPC_KEY, Authorization: 'Bearer ' + RPC_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: sql, params: args.map(a => (a === undefined ? null : a)) }),
    });
    const teks = await res.text();
    let data; try { data = JSON.parse(teks); } catch (e) { data = null; }
    if (!res.ok) {
        const pesan = (data && (data.message || data.error)) || teks || ('HTTP ' + res.status);
        // PGRST202 = fungsi tidak ditemukan -> pakai koneksi pg lama.
        if ((data && data.code === 'PGRST202') || /sm_exec/.test(pesan) && /not find|does not exist/i.test(pesan)) { rpcTidakAda = true; return null; }
        throw new Error(pesan);
    }
    return { rows: (data && data.rows) || [], rowsAffected: data ? data.rowCount : 0 };
}

export const db = {
    async execute(query) {
        if (RPC_AKTIF && !rpcTidakAda) {
            const sql = typeof query === 'string' ? query : query.sql;
            const args = typeof query === 'string' ? [] : (query.args || []).map(a => typeof a === 'boolean' ? (a ? 1 : 0) : a);
            const hasil = await jalankanRpc(toPostgresSql(sql), args);
            if (hasil) return hasil;
        }
        if (!pool && MODE_LOKAL) {
            const pg = await dbLokal();
            const sql = typeof query === 'string' ? query : query.sql;
            const args = typeof query === 'string' ? [] : (query.args || []).map(a => typeof a === 'boolean' ? (a ? 1 : 0) : a);
            try {
                const result = await pg.query(toPostgresSql(sql), args);
                return { rows: result.rows || [], rowsAffected: result.affectedRows ?? (result.rows || []).length };
            } catch (e) {
                if (pgliteMati(e)) globalThis.__smartMailPgliteV2 = null;
                throw e;
            }
        }
        if (!pool) throw new Error(DB_BELUM_DISETEL);
        const poolDipakai = await ambilPool();
        const sql = typeof query === 'string' ? query : query.sql;
        // Kolom flag disimpan sebagai INTEGER, jadi boolean dari client diubah ke 1/0
        const args = typeof query === 'string' ? [] : (query.args || []).map(a => typeof a === 'boolean' ? (a ? 1 : 0) : a);
        const result = await poolDipakai.query(toPostgresSql(sql), args);
        return { rows: result.rows || [], rowsAffected: result.rowCount };
    }
};
