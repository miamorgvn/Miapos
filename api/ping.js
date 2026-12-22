/* MIAPOS — API ping: deteksi mode cloud (Vercel). */
module.exports = async (req, res) => {
  // CORS: APK Android memanggil API ini lintas origin
  try {
    const origin = String(req.headers.origin || '');
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-backup-key, x-miapos-acc-pass');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Vary', 'Origin');
  } catch (e) {}
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    app: 'miapos',
    server: 'vercel',
    engine: 'cloud',
    version: '2.30',
    sync: true,
    time: new Date().toISOString()
  });
};
