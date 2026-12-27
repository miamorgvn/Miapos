/* MIAPOS — API sinkron antar HP (Vercel Serverless + GitHub).
   Satu file JSON per akun di folder sync/ repo GitHub.
   GET = tarik, PUT = kirim (deteksi konflik), DELETE = hapus. */
const crypto = require('crypto');

const OWNER = process.env.VERCEL_GIT_REPO_OWNER || process.env.GITHUB_OWNER || '';
const REPO = process.env.VERCEL_GIT_REPO_SLUG || process.env.GITHUB_REPO || '';
const TOKEN = process.env.GITHUB_TOKEN || '';
const KEY = process.env.BACKUP_KEY || '';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const DIR = 'sync';
const MAX_BODY = 30 * 1024 * 1024; // 30MB cukup untuk data usaha bertahun-tahun

function json(res, code, obj) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(code).json(obj);
}

function keyOk(req) {
  if (!KEY) return false;
  const got = Buffer.from(String(req.headers['x-backup-key'] || ''));
  const want = Buffer.from(KEY);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// header pass akun
function accPassHeader(req) {
  return String(req.headers['x-miapos-acc-pass'] || '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 40);
}
function accPassOk(req, data) {
  const got = accPassHeader(req);
  if (!got || !data || !data.acc || !data.acc.passHash) return false;
  const want = String(data.acc.passHash);
  if (got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
function authOk(req, data) { return keyOk(req) || accPassOk(req, data); }

function accFile(accRaw) {
  const digits = String(accRaw || '').replace(/[^0-9]/g, '').slice(0, 20);
  if (digits.length < 8) return null;
  return 'acc-' + digits + '.json';
}

async function gh(path, opts) {
  opts = opts || {};
  const headers = {
    'Authorization': 'Bearer ' + TOKEN,
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'miapos-sync'
  };
  if (opts.ifNoneMatch) headers['If-None-Match'] = opts.ifNoneMatch;
  if (opts.body) headers['Content-Type'] = 'application/json';
  const r = await fetch('https://api.github.com' + path, {
    method: opts.method || 'GET',
    headers: headers,
    body: opts.body
  });
  let body = null;
  try { body = await r.json(); } catch (e) { body = null; }
  return { ok: r.ok, status: r.status, body: body, etag: r.headers.get('etag') || '' };
}

function readRawBody(req) {
  return new Promise((resolve) => {
    if (req.body) return resolve(req.body);
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { resolve(null); }
    });
    req.on('error', () => resolve(null));
  });
}

module.exports = async (req, res) => {
  // CORS: APK Android memanggil API ini lintas origin
  try {
    const origin = String(req.headers.origin || '');
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-backup-key, x-miapos-acc-pass');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Vary', 'Origin');
  } catch (e) {}
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  let url;
  try { url = new URL(req.url, 'http://x'); } catch (e) { return json(res, 400, { ok: false, error: 'BAD_URL' }); }
  const file = accFile(url.searchParams.get('acc'));
  if (!file) return json(res, 400, { ok: false, error: 'ACC_TIDAK_VALID' });

  // ----- proteksi env (key dipakai sbg jalur auth alternatif) -----
  if (!TOKEN || !OWNER || !REPO || !KEY) {
    return json(res, 500, { ok: false, error: 'SERVER_BELUM_DISET (env GITHUB_TOKEN / BACKUP_KEY)' });
  }

  const base = '/repos/' + OWNER + '/' + REPO + '/contents/' + DIR + '/' + file;

  try {
    // ===== TARIK (GET) =====
    if (req.method === 'GET') {
      const rev = (url.searchParams.get('rev') || '').replace(/[^a-f0-9"]/gi, '');
      if (rev && keyOk(req)) {
        const g0 = await gh(base + '?ref=' + encodeURIComponent(BRANCH), { ifNoneMatch: '"' + rev.replace(/"/g, '') + '"' });
        if (g0.status === 304 || (g0.status === 200 && g0.etag && g0.etag.indexOf(rev) !== -1)) {
          return json(res, 200, { ok: true, unchanged: true, sha: rev });
        }
      }
      const g = await gh(base + '?ref=' + encodeURIComponent(BRANCH));
      if (g.status === 404) return json(res, 404, { ok: false, error: 'AKUN_BELUM_ADA_DI_CLOUD' });
      if (!g.ok) return json(res, 502, { ok: false, error: 'GITHUB_ERROR' });
      const sha = (g.body && g.body.sha) || '';
      let data;
      try { data = JSON.parse(Buffer.from((g.body && g.body.content) || '', 'base64').toString('utf8')); }
      catch (e) { return json(res, 500, { ok: false, error: 'FILE_RUSAK' }); }
      // autentikasi — key backup ATAU pass akun
      if (!authOk(req, data)) {
        return json(res, 401, { ok: false, error: accPassHeader(req) ? 'ACC_PASS_SALAH' : 'PERLU_KEY' });
      }
      return json(res, 200, { ok: true, data: data, sha: sha, updatedAt: (data && data.updatedAt) || '' });
    }

    // ===== KIRIM (PUT) =====
    if (req.method === 'PUT') {
      const body = await readRawBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body) || !body.store) {
        return json(res, 400, { ok: false, error: 'DATA_TIDAK_VALID' });
      }
      if (!body.acc || !/^[0-9]{8,20}$/.test(String(body.acc.phone || ''))) {
        return json(res, 400, { ok: false, error: 'ACC_TIDAK_VALID' });
      }
      // ===== MERGE by ORDER ID (anti-hilang) =====
      // Jangan timpa seluruh store dgn payload satu HP: pesanan HP lain yang sudah
      // ada di server WAJIB tetap hidup. Acuan versi per pesanan = clientUpdatedAt;
      // server mencatat waktu pertama melihat tiap pesanan (orderTs) supaya urutan
      // aman dari clock-drift antar HP kasir.
      function orderKeyTs(o) {
        var c = Number((o && o.clientUpdatedAt) || 0);
        if (c) return c;
        return Date.parse((o && (o.updatedAt || o.paidAt || o.createdAt)) || '') || 0;
      }
      function mergeOrdersById(listServer, listIncoming) {
        var map = {}, order = [];
        (listServer || []).forEach(function (o) {
          if (o && o.id && !map[o.id]) { map[o.id] = o; order.push(o.id); }
        });
        (listIncoming || []).forEach(function (o) {
          if (!o || !o.id) return;
          var cur = map[o.id];
          if (!cur) { map[o.id] = o; order.push(o.id); }
          else if (orderKeyTs(o) >= orderKeyTs(cur)) map[o.id] = o; // versi terbaru menang
        });
        return order.map(function (id) { return map[id]; });
      }
      var serverNow = Date.now();
      var exStore = (existing && existing.store) || {};
      var mergedStore = body.store;
      if (existing && exStore) {
        mergedStore = Object.assign({}, exStore, body.store);
        mergedStore.orders = mergeOrdersById(exStore.orders, body.store.orders);
        mergedStore.archivedOrders = mergeOrdersById(exStore.archivedOrders, body.store.archivedOrders);
      }
      var orderTs = Object.assign({}, (existing && existing.orderTs) || {});
      ((mergedStore && mergedStore.orders) || []).concat((mergedStore && mergedStore.archivedOrders) || []).forEach(function (o) {
        if (o && o.id && !orderTs[o.id]) orderTs[o.id] = serverNow; // waktu SERVER, bukan jam HP
      });
      const payload = {
        v: 2,
        acc: body.acc,
        store: mergedStore,
        orderTs: orderTs,
        deviceId: String(body.deviceId || '').slice(0, 40),
        updatedAt: new Date().toISOString()
      };
      const content = Buffer.from(JSON.stringify(payload)).toString('base64');

      let sha = (url.searchParams.get('base') || '').replace(/[^a-f0-9]/g, '');
      let existing = null;
      if (!sha || !keyOk(req)) {
        const ex = await gh(base + '?ref=' + encodeURIComponent(BRANCH));
        if (ex.ok && ex.body && ex.body.sha) {
          if (!sha) sha = ex.body.sha;
          try { existing = JSON.parse(Buffer.from((ex.body && ex.body.content) || '', 'base64').toString('utf8')); } catch (e) { existing = null; }
        }
      }
      if (existing && !authOk(req, existing)) {
        return json(res, 401, { ok: false, error: accPassHeader(req) ? 'ACC_PASS_SALAH' : 'PERLU_KEY' });
      }

      const p = await gh(base, {
        method: 'PUT',
        body: JSON.stringify({
          message: 'sinkron akun ' + body.acc.phone.slice(0, 5) + '****',
          content: content,
          branch: BRANCH,
          sha: sha || undefined
        })
      });
      if (p.ok) {
        return json(res, 200, { ok: true, sha: (p.body && p.body.content && p.body.content.sha) || '', updatedAt: payload.updatedAt });
      }
      if (p.status === 409 || p.status === 422) {
        const ex2 = await gh(base + '?ref=' + encodeURIComponent(BRANCH));
        return json(res, 200, { ok: false, error: 'CONFLICT', sha: (ex2.ok && ex2.body && ex2.body.sha) || '' });
      }
      return json(res, 502, { ok: false, error: 'GAGAL_COMMIT_GITHUB' });
    }

    // ===== HAPUS (khusus: keluar & hapus akun dari cloud) =====
    if (req.method === 'DELETE') {
      const ex = await gh(base + '?ref=' + encodeURIComponent(BRANCH));
      if (ex.status === 404) return json(res, 200, { ok: true, deleted: true });
      if (!ex.ok) return json(res, 502, { ok: false, error: 'GITHUB_ERROR' });
      let existing = null;
      try { existing = JSON.parse(Buffer.from((ex.body && ex.body.content) || '', 'base64').toString('utf8')); } catch (e) { existing = null; }
      if (!authOk(req, existing)) {
        return json(res, 401, { ok: false, error: accPassHeader(req) ? 'ACC_PASS_SALAH' : 'PERLU_KEY' });
      }
      const d = await gh(base, {
        method: 'DELETE',
        body: JSON.stringify({ message: 'hapus sinkron akun', branch: BRANCH, sha: ex.body && ex.body.sha })
      });
      return json(res, d.ok ? 200 : 502, { ok: d.ok });
    }

    return json(res, 405, { ok: false, error: 'METHOD_TIDAK_DUKUNG' });
  } catch (e) {
    return json(res, 500, { ok: false, error: 'SERVER_ERROR' });
  }
};
