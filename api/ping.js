/* MIAPOS — API ping: deteksi mode cloud (Vercel). */
module.exports = async (req, res) => {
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
