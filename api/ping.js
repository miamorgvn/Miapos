/* ============================================================
   MIAPOS — API ping (Vercel): deteksi mode cloud + INFO VERSI APP TERBARU.
   ------------------------------------------------------------
   Respons:
   - version        : versi web/server (MiaposServer/x.y, ikut MIAPOS_VERSION)
   - latestVersion  : versi build APK terbaru, format '1.0.<run_number>'
                      (bandingnya window.MIAPOS_APP_VERSION di index.html)
   - downloadUrl    : halaman rilis GitHub (dipakai tombol update)
   - releaseNotes   : catatan rilis singkat

   Sumber latestVersion (berurutan):
   1. env Vercel: MIAPOS_LATEST_VERSION (+ MIAPOS_DOWNLOAD_URL, MIAPOS_RELEASE_NOTES)
   2. file api/app-release.json di repo — ditulis OTOMATIS oleh
      .github/workflows/build-apk.yml setiap rilis tag v* (via GitHub Contents API)
   Kalau keduanya tidak ada, latestVersion = null (app tidak menampilkan notif).
   ============================================================ */
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  let latestVersion = null, downloadUrl = '', releaseNotes = '';
  try {
    const owner = process.env.VERCEL_GIT_REPO_OWNER || 'miamorgvn';
    const repo = process.env.VERCEL_GIT_REPO_SLUG || 'Miapos';
    const tok = process.env.GITHUB_TOKEN || '';
    if (process.env.MIAPOS_LATEST_VERSION) {
      // Mode manual: owner set versi terbaru langsung di env Vercel
      latestVersion = String(process.env.MIAPOS_LATEST_VERSION);
      downloadUrl = String(process.env.MIAPOS_DOWNLOAD_URL || '');
      releaseNotes = String(process.env.MIAPOS_RELEASE_NOTES || '');
    } else {
      let data = null;
      if (tok) {
        // Repo privat/public via Contents API (token backup yang sudah dipakai app)
        const r = await fetch('https://api.github.com/repos/' + owner + '/' + repo + '/contents/api/app-release.json', {
          cache: 'no-store',
          headers: { 'Authorization': 'Bearer ' + tok, 'Accept': 'application/vnd.github+json', 'User-Agent': 'miapos-ping' }
        });
        if (r.ok) {
          const j = await r.json();
          try { data = JSON.parse(Buffer.from(j.content || '', 'base64').toString('utf8')); } catch (e) { data = null; }
        }
      }
      if (!data) {
        // Fallback tanpa token (repo public)
        const r2 = await fetch('https://raw.githubusercontent.com/' + owner + '/' + repo + '/main/api/app-release.json', { cache: 'no-store' });
        if (r2.ok) { try { data = await r2.json(); } catch (e) { data = null; } }
      }
      if (data && data.latestVersion) {
        latestVersion = String(data.latestVersion);
        downloadUrl = String(data.downloadUrl || '');
        releaseNotes = String(data.releaseNotes || '');
      }
    }
  } catch (e) { /* offline-safe: ping tetap 200 */ }
  res.status(200).json({
    ok: true,
    app: 'miapos',
    server: 'vercel',
    engine: 'cloud',
    version: '2.41',
    latestVersion: latestVersion,
    downloadUrl: downloadUrl,
    releaseNotes: releaseNotes,
    sync: true,
    time: new Date().toISOString()
  });
};
