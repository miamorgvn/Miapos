<div align="center">

<img src="icon-512.png" width="110" alt="Miapos" />

# Miapos

**Kasir & manajemen restoran untuk warung, kedai, kafe, dan restoran.**

Jalan penuh di HP Android tanpa internet: kasir, dapur, stok bahan,
laporan, sampai sinkron antar HP — dalam satu aplikasi.

![versi](https://img.shields.io/badge/versi-2.31-10b981?style=flat-square&labelColor=0f172a)
![platform](https://img.shields.io/badge/platform-Android%20%7C%20PWA-0f172a?style=flat-square&labelColor=0f172a)
![offline](https://img.shields.io/badge/jalan%20offline-100%25-10b981?style=flat-square&labelColor=0f172a)
![teknologi](https://img.shields.io/badge/React%20%2B%20Tailwind-single%20file%20HTML-f59e0b?style=flat-square&labelColor=0f172a)

[Unduh APK](releases/latest) · [Cara Pasang](#pasang) · [Fitur](#fitur)

</div>

---

## Buat Apa Aplikasi Ini

Miapos menggantikan buku catatan dan kalkulator di kasir warung. Satu HP cukup
untuk mencatat pesanan pelanggan, menghitung tagihan, menerima pembayaran
(tunai / QRIS / transfer), dan memberi struk. Pesanan yang belum dibayar bisa
disimpan dulu, diberi diskon atau biaya tambahan, lalu dibayar kapan saja
pelanggannya siap — persis cara kerja warung sehari-hari.

Di sisi dapur, Miapos mencetak nota pesanan ke printer dapur sehingga juru
masak tahu apa yang harus dimasak tanpa perlu berteriak ke kasir. Bahan baku
ikut berkurang otomatis setiap menu terjual, jadi sisa stok ayam, beras, atau
kopi selalu terlihat, lengkap dengan peringatan saat menipis.

Untuk pemilik usaha, semua yang terjadi tercatat jadi laporan: omzet per hari
dan per menu, menu terlaris, laba, pergerakan stok, sampai riwayat pesanan per
tanggal. Punya lebih dari satu cabang? Semua outlet dan semua kasir bisa
dikelola dari satu aplikasi, dan data tersinkron antar HP lewat satu akun.

## Fitur

| | |
| --- | --- |
| 🧾 **Kasir cepat** | Keranjang menu + varian + catatan per item ("pedas, tanpa es"), Dine In / Bawa Pulang, nomor meja, nomor antrian otomatis |
| 💰 **Diskon & biaya tambahan** | Diskon bisa diisi langsung di detail pesanan maupun saat membayar; biaya tambahan (packing, ongkir) lengkap dengan qty & catatan |
| ⏸️ **Pesanan ditahan** | Tombol "Bayar Nanti" menyimpan pesanan; dibayar kapan saja, metode bayar tetap bisa diganti meski sudah lunas, dan pesanan bisa dibatalkan tanpa data hilang |
| 🍳 **Nota dapur** | Cetak struk kasir, nota dapur, dan nota tambahan (item yang ditambah belakangan) ke printer thermal ESC/POS |
| 📦 **Stok bahan baku** | Resep per menu, stok berkurang otomatis saat terjual, peringatan stok menipis, riwayat pergerakan stok |
| 📊 **Laporan lengkap** | Omzet & laba per hari/bulan, menu terlaris, riwayat pesanan per tanggal, ekspor CSV |
| 🏪 **Multi outlet** | Beberapa cabang, beberapa kasir/karyawan, dengan hak akses masing-masing |
| ☁️ **Sinkron & backup** | Satu akun (nomor HP + sandi) untuk semua HP; data baru langsung terkirim ke HP lain; backup cloud otomatis |
| 🎨 **4 tema & 2 bahasa** | Emerald, Royal Purple, Charcoal Neon, Sunrise — teks Indonesia & Inggris |
| 📲 **APK & PWA** | Pasang sebagai aplikasi Android (APK dari Releases) atau sebagai PWA langsung dari browser |
| 🔙 **Tombol back aman** | Back HP selalu diproses di dalam aplikasi dulu — tidak keluar ke home tanpa konfirmasi |
| 🔄 **Update dari aplikasi** | Ada versi baru di GitHub Releases? Pop up muncul di tengah layar, sekali ketuk langsung mengunduh APK baru |

> **Data aman.** Semua data usaha tersimpan di perangkat dan di akun sinkron.
> Memperbarui aplikasi (APK atau PWA) tidak pernah menghapus data — akun,
> menu, dan riwayat pesanan tetap utuh.

## Pasang

### Android (APK)

1. Buka halaman [Releases](releases/latest) repo ini.
2. Unduh file `Miapos-vX.XX.apk` pada rilis terbaru.
3. Buka file hasil unduhan, pilih **Install** (izinkan sumber tidak dikenal
   bila diminta — wajar untuk APK di luar Play Store).
4. Selesai. Pembaruan berikutnya bisa langsung dari dalam aplikasi: pop up
   pembaruan muncul otomatis ketika ada rilis baru.

Membuat APK sendiri dari repo ini: tab **Actions** → **Build APK** → **Run
workflow**, atau push tag `v*` dan APK otomatis terpasang di Releases. Baca
catatan keystore di awal
[`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml) —
signature yang tetap diperlukan agar pembaruan bisa dipasang di atas APK lama
tanpa menghapus data.

### PWA (browser)

1. Host folder ini di Vercel / GitHub Pages / Netlify (statis, tanpa build).
2. Buka alamatnya di Chrome Android → menu → **Tambahkan ke layar utama**.
3. Aplikasi terpasang dengan ikon sendiri, layar penuh, dan tetap jalan offline.

### Server sendiri (opsional)

```bash
bash install.sh      # sekali saja (Termux)
python main.py       # server + API + auto-backup di HP/PC sendiri
```

`main.py` menyediakan API sinkron & backup, dan `engine/` berisi mesin
analitik C++ untuk prediksi omzet. Untuk sinkron antar HP lewat Vercel cukup
deploy `api/sync.js` — tanpa server sendiri.

## Konfigurasi Penting

Tiga konstanta di bagian atas `index.html` (blok "PEMBARUAN OTOMATIS +
SERVER SINKRON"):

| Konstanta | Isi | Kapan perlu diubah |
| --- | --- | --- |
| `MIAPOS_VERSION` | `2.31` | Setiap rilis baru |
| `MIA_RELEASE_REPO` | `miamorgvn/Miapos` | Ganti sesuai `<user>/<repo>` GitHub tempat rilis APK (otomatis terdeteksi di domain `github.io`) |
| `MIA_SERVER_URL` | otomatis: di APK diisi `https://miaposv2.vercel.app` | Di hosting web biasa kosong (pakai path relatif); di APK Android diisi otomatis saat app start supaya sinkron & backup cloud tetap jalan |

## Struktur Repo

```
index.html        aplikasi utama — satu file, tanpa build step
sw.js             service worker (auto-update & offline cache)
manifest.json     data PWA + ikon
lib/              library offline (React, Babel, Tailwind, Lucide, QR)
main.py           server Python + API sinkron/backup + auto-backup
api/sync.js       API sinkron antar HP untuk Vercel
engine/           mesin analitik C++ (prediksi omzet)
install.sh /      installer & launcher Termux
start.sh
.github/          workflow build APK otomatis (GitHub Actions)
```

## Teknologi

React (via Babel inline, tanpa build), Tailwind CSS, dan Lucide Icons — semua
di-bundle lokal di `lib/` agar 100% offline. Data disimpan di localStorage
per perangkat, dengan sinkronisasi per akun ke serverless function
(`api/sync.js`) atau server Python (`main.py`).

---

<div align="center">

**Dikembangkan oleh [morgvn](https://github.com/miamorgvn)**

Miapos — kasir warung yang gak ribet.

</div>
