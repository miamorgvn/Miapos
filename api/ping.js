/* ============================================================
   MIAPOS - API ping (Vercel): deteksi mode cloud + versi web.
   Respons: version = versi web/server (MiaposServer/x.y, ikut MIAPOS_VERSION).
   v2.42: field info versi update untuk notifikasi dihapus
   bersama fitur notifikasi update aplikasi (kembali sederhana).
   ============================================================ */
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    app: 'miapos',
    server: 'vercel',
    engine: 'cloud',
    version: '2.42',
    sync: true,
    time: new Date().toISOString()
  });
};
