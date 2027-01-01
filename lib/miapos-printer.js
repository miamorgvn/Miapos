/**
 * MIAPOS PRINTER v2 - Pintu tunggal cetak Bluetooth Classic (SPP) DUA SLOT.
 * Plugin native: cordova-plugin-bluetooth-serial (window.bluetoothSerial).
 * 100% pure coding di dalam APK - tanpa Web Bluetooth, tanpa aplikasi
 * pihak ketiga (tanpa RawBT), cetak langsung tanpa pop-up konfirmasi.
 *
 * SLOT PRINTER:
 * - 'kasir' -> localStorage 'miapos_kasir_mac'  (mis. RPP02N)  = Struk Pembayaran
 * - 'dapur' -> localStorage 'miapos_dapur_mac'  (mis. DIGIT UP) = Tiket Dapur
 *
 * FITUR:
 * - printToTarget(targetType, payloadBytes) : pintu utama per slot.
 *     Smart Auto-Switch:
 *     - sudah nyambung KE PRINTER YANG SAMA  -> langsung bluetoothSerial.write()
 *       detik itu juga (tanpa disconnect/reconnect).
 *     - sedang nyambung KE PRINTER LAIN      -> bluetoothSerial.disconnect(),
 *       jeda 250ms, bluetoothSerial.connect(targetMac), lalu write().
 * - printQueue + isPrinting              : antrean sekuensial anti tabrakan
 *     ("Cetak Kasir" lalu "Cetak Dapur" ditekan cepat berturut-turut tetap
 *      dieksekusi mulus, tanpa error "Device busy").
 * - Pop-up sukses HANYA SETELAH cetak selesai ("Nota Kasir berhasil dicetak!"
 *     / "Tiket Dapur berhasil dicetak!") lewat event 'miapos-print-status'
 *     (ditampilkan oleh PrintStatusModal di index.html). Sebelum cetak: TIDAK
 *     ada pop-up/dialog konfirmasi apa pun.
 * - disconnectPrinter(targetType)        : putus Bluetooth aktif, reset
 *     currentConnectedMac, hapus MAC slot tsb dari localStorage.
 * - Sinkron UI: event 'miapos-printer-connection' ditembakkan tiap koneksi
 *     berubah (detail: connected, connectedMac, connectedTarget) + status()
 *     mengembalikan connectedTarget — badge "Tersambung" & tombol "Sambungkan"
 *     di halaman Nota & Printer ikut keadaan koneksi yang sebenarnya.
 * - Mode 1 Printer (localStorage 'miapos_single_printer'): kalau slot Dapur
 *     masih kosong, tiket dapur dicetak ke printer kasir juga (satu kertas).
 */
(function () {
  'use strict';

  var SLOT = {
    kasir: { mac: 'miapos_kasir_mac', name: 'miapos_kasir_name', label: 'Nota Kasir', okMsg: 'Nota Kasir berhasil dicetak!' },
    dapur: { mac: 'miapos_dapur_mac', name: 'miapos_dapur_name', label: 'Tiket Dapur', okMsg: 'Tiket Dapur berhasil dicetak!' }
  };
  var LS_MODE = 'miapos_single_printer'; // '1' = Mode 1 Printer (fallback dapur -> kasir)
  var LS_LAST = 'miapos_last_mac';       // MAC printer saat koneksi terakhir (v2.43)
                                         // -> cetak langsung instan setelah app reload,
                                         //    tanpa putus-sambung ulang

  // ===== PLUGIN NATIVE =====
  function plugin() {
    if (typeof window === 'undefined') return null;
    if (window.bluetoothSerial) return window.bluetoothSerial;
    if (window.cordova && window.cordova.plugins && window.cordova.plugins.bluetoothSerial) {
      return window.cordova.plugins.bluetoothSerial;
    }
    return null;
  }

  function permsPlugin() {
    if (typeof window === 'undefined') return null;
    if (window.permissions) return window.permissions;
    if (window.cordova && window.cordova.plugins && window.cordova.plugins.permissions) {
      return window.cordova.plugins.permissions;
    }
    return null;
  }

  function isApk() {
    try {
      var proto = String(location.protocol || '');
      var host = String(location.hostname || '');
      return proto === 'capacitor:' || proto === 'ionic:' || proto === 'android:' ||
        (proto === 'https:' && (host === 'localhost' || host === '127.0.0.1'));
    } catch (e) { return false; }
  }

  function androidMajor() {
    try {
      var m = String(navigator.userAgent || '').match(/Android\s+(\d+)/i);
      return m ? parseInt(m[1], 10) : 0;
    } catch (e) { return 0; }
  }

  // tunggu plugin siap (APK memuat cordova.js sedikit setelah halaman)
  function whenReady() {
    return new Promise(function (resolve) {
      if (plugin()) { resolve(true); return; }
      if (typeof window.cordova === 'undefined') { resolve(false); return; }
      var done = false;
      var fin = function (ok) { if (!done) { done = true; resolve(ok); } };
      document.addEventListener('deviceready', function () { fin(!!plugin()); }, false);
      setTimeout(function () { fin(!!plugin()); }, 6000);
    });
  }

  function call(fn) {
    return new Promise(function (resolve, reject) {
      try { fn(resolve, reject); } catch (e) { reject(e); }
    });
  }

  function pSerial(method) {
    var args = Array.prototype.slice.call(arguments, 1);
    return call(function (resolve, reject) {
      var s = plugin();
      if (!s || typeof s[method] !== 'function') { reject(new Error('PLUGIN_TIDAK_TERPASANG')); return; }
      args.push(resolve, reject);
      s[method].apply(s, args);
    });
  }

  // ===== IZIN RUNTIME (Android 12+ wajib BLUETOOTH_CONNECT/SCAN) =====
  function hasPerm(P, name) {
    return call(function (resolve) {
      P.hasPermission(name, function (r) { resolve(!!(r && r.hasPermission)); }, function () { resolve(false); });
    });
  }
  function reqPerm(P, name) {
    return call(function (resolve) {
      P.requestPermission(name, function (r) { resolve(!!(r && r.hasPermission)); }, function () { resolve(false); });
    });
  }
  function ensurePermissions() {
    return new Promise(function (resolve) {
      var P = permsPlugin();
      if (!P || !isApk() || typeof P.requestPermission !== 'function') { resolve(true); return; }
      var names = androidMajor() >= 12
        ? ['android.permission.BLUETOOTH_CONNECT', 'android.permission.BLUETOOTH_SCAN']
        : ['android.permission.ACCESS_FINE_LOCATION'];
      var i = 0;
      var next = function () {
        if (i >= names.length) { resolve(true); return; }
        var nm = names[i]; i++;
        hasPerm(P, nm).then(function (ok) {
          if (ok) { next(); return; }
          reqPerm(P, nm).then(function () { next(); });
        });
      };
      next();
    });
  }

  // ===== BLUETOOTH AKTIF? =====
  function ensureEnabled() {
    return pSerial('isEnabled').catch(function () {
      // mati -> minta Android menyalakan lewat dialog sistem
      return pSerial('enable');
    });
  }

  // ===== SLOT & PENYIMPANAN =====
  function slotKey(tt) { return tt === 'dapur' ? 'dapur' : 'kasir'; }
  function slotDef(tt) { return SLOT[slotKey(tt)]; }

  function labelFor(tt) { return slotDef(tt).label; }
  function okMsgFor(tt) { return slotDef(tt).okMsg; }

  function belumDipilihErr(tt) {
    return new Error(slotKey(tt) === 'dapur' ? 'PRINTER_DAPUR_BELUM_DIPILIH' : 'PRINTER_KASIR_BELUM_DIPILIH');
  }

  function printErrMsg(e) {
    var s = String((e && e.message) || e || '');
    if (s === 'PLUGIN_TIDAK_TERPASANG') return 'Modul cetak belum siap - buka ulang aplikasi Miapos.';
    if (s === 'PRINTER_KASIR_BELUM_DIPILIH') return 'Printer Kasir belum dipilih - atur di Pengaturan > Nota & Printer (Slot Printer Kasir).';
    if (s === 'PRINTER_DAPUR_BELUM_DIPILIH') return 'Printer Dapur belum dipilih - atur di Pengaturan > Nota & Printer (Slot Printer Dapur).';
    if (s.indexOf('PRINTER_BELUM_DIPILIH') !== -1) return 'Printer belum dipilih - atur di Pengaturan > Nota & Printer.';
    return s;
  }

  function delay(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  }

  // MAC target sesuai slot; slot Dapur kosong -> pakai printer kasir (v2.43:
  // fallback SELALU, bukan hanya Mode 1 Printer, supaya "Cetak Dapur" tidak
  // pernah buntu hanya karena slot Dapur belum diatur). Mode 1 Printer tetap
  // berlaku untuk menggabungkan struk kasir + tiket dapur dalam SATU kertas.
  function resolveMac(tt) {
    tt = slotKey(tt);
    var mac = '';
    try { mac = String(localStorage.getItem(SLOT[tt].mac) || '').trim(); } catch (e) {}
    if (mac) return mac;
    if (tt === 'dapur') {
      try { mac = String(localStorage.getItem(SLOT.kasir.mac) || '').trim(); } catch (e) {}
      if (mac) return mac;
    }
    return null;
  }

  function getSaved(tt) {
    var key = slotKey(tt || 'kasir');
    var mac = '';
    try { mac = String(localStorage.getItem(SLOT[key].mac) || '').trim(); } catch (e) {}
    if (!mac) return null;
    var name = '';
    try { name = String(localStorage.getItem(SLOT[key].name) || ''); } catch (e) {}
    return { mac: mac, name: name || mac, slot: key };
  }

  function getSavedAll() {
    return { kasir: getSaved('kasir'), dapur: getSaved('dapur') };
  }

  function savePrinter(mac, name, tt) {
    var key = slotKey(tt || 'kasir');
    mac = String(mac || '').trim();
    if (!mac) return getSaved(key);
    try {
      localStorage.setItem(SLOT[key].mac, mac);
      localStorage.setItem(SLOT[key].name, String(name || mac));
    } catch (e) {}
    if (currentConnectedMac && currentConnectedMac !== mac) {
      disconnectNow(); // sambungan lama tidak dipakai lagi; cetak berikutnya auto-connect
    }
    return getSaved(key);
  }

  // ===== KONEKSI (SPP) + SMART AUTO-SWITCH =====
  var currentConnectedMac = null; // MAC printer yang sedang nyambung (radio Bluetooth satu koneksi)
  var connecting = null;

  // Slot yang sedang terhubung aktif: 'kasir' | 'dapur' | null (untuk status UI)
  function connectedTarget() {
    if (!currentConnectedMac) return null;
    var k = getSaved('kasir'), d = getSaved('dapur');
    if (k && k.mac === currentConnectedMac) return 'kasir';
    if (d && d.mac === currentConnectedMac) return 'dapur';
    return null;
  }

  // Kabari UI (React) SETIAP kali koneksi berubah — event 'miapos-printer-connection'.
  // Dipakai halaman Nota & Printer supaya badge "Tersambung"/"Belum terhubung" dan
  // tombol "Sambungkan" selalu akurat, juga kalau koneksi berubah di luar halaman
  // itu (mis. smart auto-switch saat mencetak dari halaman transaksi).
  function emitConnection() {
    try {
      window.dispatchEvent(new CustomEvent('miapos-printer-connection', {
        detail: {
          connected: !!currentConnectedMac,
          connectedMac: currentConnectedMac,
          connectedTarget: connectedTarget()
        }
      }));
    } catch (e) {}
  }

  // Satu pintu perubahan state koneksi (dipanggil di semua titik connect/disconnect).
  // v2.43: MAC aktif juga DISIMPAN ke localStorage, jadi setelah app di-reload
  // (mis. habis update APK) koneksi Bluetooth yang masih hidup langsung dikenali
  // -> cetak berikutnya INSTAN tanpa putus-sambung ulang.
  function setConnectedMac(mac) {
    currentConnectedMac = mac || null;
    try {
      if (currentConnectedMac) localStorage.setItem(LS_LAST, currentConnectedMac);
      else localStorage.removeItem(LS_LAST);
    } catch (e) {}
    emitConnection();
    return currentConnectedMac;
  }

  // v2.43: pulihkan MAC koneksi terakhir saat modul dimuat (WebView reload).
  try { currentConnectedMac = String(localStorage.getItem(LS_LAST) || '').trim() || null; } catch (e) {}

  function isConnected() {
    var s = plugin();
    if (!s) return Promise.resolve(false);
    return new Promise(function (resolve) {
      s.isConnected(function () { resolve(true); }, function () { resolve(false); });
    });
  }

  function doConnect(mac) {
    if (connecting) return connecting;
    connecting = pSerial('connect', mac)
      .then(function (r) { connecting = null; return mac; })
      .catch(function (e) { connecting = null; throw e; });
    return connecting;
  }

  function disconnectNow() {
    return pSerial('disconnect').catch(function () { return false; })
      .then(function (r) { setConnectedMac(null); return r; });
  }

  // Nyambung ke MAC target dengan auto-switch kalau sedang nyambung ke printer lain
  function connectSmart(mac) {
    return isConnected().then(function (conn) {
      if (conn && currentConnectedMac === mac) return mac; // sudah pas -> langsung pakai
      var pre;
      if (conn) {
        // nyambung ke printer lain -> putus, jeda 250ms, sambung ke target
        pre = disconnectNow().then(function () { return delay(250); });
      } else {
        pre = Promise.resolve();
      }
      return pre.then(function () { return doConnect(mac); })
        .then(function (m) { return setConnectedMac(m); });
    });
  }

  function connectNow(tt) {
    var key = slotKey(tt || 'kasir');
    return ensurePermissions().then(function () { return ensureEnabled(); })
      .then(function () {
        var mac = resolveMac(key);
        if (!mac) throw belumDipilihErr(key);
        return connectSmart(mac);
      });
  }

  // ===== ANTREAN ANTI-TABRAKAN (printQueue + isPrinting) =====
  var printQueue = [];
  var isPrinting = false;

  // v2.43 FIX PENTING: resolve/reject job HARUS ikut masuk antrean. Di v2.42
  // resolve/reject tidak ikut disimpan, sehingga begitu ada >= 2 cetak menumpuk
  // rantai antrean putus (job.resolve is not a function) -> cetakan berikutnya
  // macet/keluar tidak berurutan (keluhan "cetak jadi susah, tiket dapur yang
  // keluar malah struk kasir"). Sekarang antrean jalan mulus lagi.
  function enqueue(job) {
    return new Promise(function (resolve, reject) {
      job.resolve = resolve;
      job.reject = reject;
      printQueue.push(job);
      drain();
    });
  }

  function drain() {
    if (isPrinting) return;
    var job = printQueue.shift();
    if (!job) return;
    isPrinting = true;
    var run = job.kind === 'disconnect' ? runDisconnect(job.targetType) : runPrintJob(job);
    run.then(
      function (r) { isPrinting = false; job.resolve(r); drain(); },
      function (e) { isPrinting = false; job.reject(e); drain(); }
    );
  }

  // Tulis byte; kalau koneksi putus di tengah (stale) -> sekali retry:
  // putus, jeda 250ms, sambung ulang ke MAC slot, tulis lagi.
  function writeAllResilient(job) {
    return writeAll(job.bytes).catch(function () {
      return disconnectNow()
        .then(function () { return delay(250); })
        .then(function () { return doConnect(resolveMac(job.targetType)); })
        .then(function (m) { setConnectedMac(m); return writeAll(job.bytes); });
    });
  }

  function runPrintJob(job) {
    return ensurePermissions()
      .then(function () { return ensureEnabled(); })
      .then(function () {
        var mac = resolveMac(job.targetType);
        if (!mac) throw belumDipilihErr(job.targetType);
        return isConnected().then(function (conn) {
          if (conn && currentConnectedMac === mac) {
            // SUDAH NYAMBUNG KE PRINTER YANG SAMA -> langsung kirim, tanpa reconnect
            return writeAllResilient(job);
          }
          if (conn) {
            // SEDANG NYAMBUNG KE PRINTER LAIN -> auto-switch: putus + 250ms + sambung
            return disconnectNow()
              .then(function () { return delay(250); })
              .then(function () { return doConnect(mac); })
              .then(function (m) { setConnectedMac(m); return writeAllResilient(job); });
          }
          // BELUM NYAMBUNG -> langsung sambung lalu kirim
          return doConnect(mac)
            .then(function (m) { setConnectedMac(m); return writeAllResilient(job); });
        });
      })
      .then(function () {
        // SETELAH cetak selesai -> pop-up sukses (bukti cetak buat kasir).
        // v2.43: bila slot Dapur kosong dan tiket jatuh ke printer kasir,
        // pop-up memberi tahu agar kasir tahu kertas keluar dari printer mana.
        var detail = {
          ok: true, targetType: slotKey(job.targetType),
          label: (job.meta && job.meta.label) || labelFor(job.targetType),
          okMsg: (job.meta && job.meta.okMsg) || okMsgFor(job.targetType),
          printer: (getSaved(job.targetType) || {}).name || ''
        };
        if (slotKey(job.targetType) === 'dapur') {
          var dmac = '', kmac = '';
          try { dmac = String(localStorage.getItem(SLOT.dapur.mac) || '').trim(); } catch (e) {}
          try { kmac = String(localStorage.getItem(SLOT.kasir.mac) || '').trim(); } catch (e) {}
          if (!dmac && kmac) {
            detail.note = 'Slot Printer Dapur masih kosong — tiket dapur dicetak di printer kasir.';
            detail.printer = (getSaved('kasir') || {}).name || detail.printer;
          }
        }
        notify(detail);
        return true;
      }, function (e) {
        notify({
          ok: false, targetType: slotKey(job.targetType),
          label: (job.meta && job.meta.label) || labelFor(job.targetType),
          error: printErrMsg(e),
          text: job.text || '',
          printer: (getSaved(job.targetType) || {}).name || ''
        });
        throw e;
      });
  }

  // ===== PUTUS / GANTI PRINTER PER SLOT =====
  function runDisconnect(tt) {
    return pSerial('disconnect').catch(function () { return false; })
      .then(function () {
        setConnectedMac(null);
        try {
          localStorage.removeItem(SLOT[slotKey(tt)].mac);
          localStorage.removeItem(SLOT[slotKey(tt)].name);
        } catch (e) {}
        return true;
      });
  }

  function disconnectPrinter(tt) {
    return enqueue({ kind: 'disconnect', targetType: slotKey(tt) });
  }

  function forgetPrinter(tt) {
    return disconnectPrinter(tt || 'kasir');
  }

  // ===== DAFTAR PRINTER =====
  function normDevice(d) {
    var addr = String((d && (d.address || d.id)) || '');
    return { id: addr, address: addr, name: String((d && d.name) || '') || 'Tanpa Nama', paired: true };
  }

  function listPaired() {
    return ensurePermissions().then(function () {
      return pSerial('list');
    }).then(function (list) {
      return (list || []).map(normDevice);
    });
  }

  function scanUnpaired() {
    return ensurePermissions().then(function () {
      return pSerial('discoverUnpaired');
    }).then(function (list) {
      return (list || []).map(function (d) {
        var x = normDevice(d);
        x.paired = false;
        return x;
      });
    });
  }

  // ===== DATA ESC/POS =====
  function strToBytes(text) {
    var out = new Uint8Array(text.length);
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      out[i] = c > 255 ? 63 : c; // karakter non-latin1 diganti '?'
    }
    return out;
  }

  function toBytes(payload) {
    if (payload instanceof ArrayBuffer) return new Uint8Array(payload);
    if (payload && payload.buffer instanceof ArrayBuffer) {
      return new Uint8Array(payload.buffer, payload.byteOffset || 0, payload.byteLength || payload.buffer.byteLength);
    }
    return strToBytes(String(payload == null ? '' : payload));
  }

  function writeAll(bytes) {
    var init = [0x1B, 0x40];       // ESC @  = init printer
    var cut = [0x1D, 0x56, 0x00];  // GS V 0 = potong kertas
    var body = bytes instanceof Uint8Array ? bytes : toBytes(bytes);
    var all = new Uint8Array(init.length + body.length + cut.length);
    all.set(init, 0);
    all.set(body, init.length);
    all.set(cut, init.length + body.length);
    var CHUNK = 512;
    var i = 0;
    function step() {
      if (i >= all.length) return Promise.resolve(true);
      var end = Math.min(i + CHUNK, all.length);
      var slice = all.slice(i, end); // salinan: buffer-nya pas sepotong ini
      i = end;
      return pSerial('write', slice.buffer).then(function () {
        return delay(10);
      }).then(step);
    }
    return step();
  }

  // ===== NOTIFIKASI HASIL CETAK =====
  function notify(detail) {
    try { window.dispatchEvent(new CustomEvent('miapos-print-status', { detail: detail })); } catch (e) {}
  }

  // ===== PINTU TUNGGAL CETAK (teks ESC/POS) =====
  // Semua tombol cetak aplikasi lewat sini: window.miaposPrinter.print(text, meta)
  // meta: { targetType: 'kasir'|'dapur', label, okMsg } - opsional, default kasir.
  function print(text, meta) {
    meta = meta || {};
    var targetType = slotKey(meta.targetType);
    var bytes = strToBytes(String(text == null ? '' : text));
    var start = plugin() ? Promise.resolve(true) : whenReady();
    return start.then(function (ok) {
      if (!ok) {
        var e0 = new Error('PLUGIN_TIDAK_TERPASANG');
        notify({ ok: false, targetType: targetType, label: meta.label || labelFor(targetType), error: printErrMsg(e0), text: text });
        throw e0;
      }
      return enqueue({ kind: 'print', targetType: targetType, bytes: bytes, text: text, meta: meta });
    });
  }

  // ===== PINTU CETAK PER SLOT (byte ESC/POS jadi) =====
  // printToTarget('kasir', payloadBytes)  -> struk kasir ke miapos_kasir_mac
  // printToTarget('dapur', payloadBytes)  -> tiket dapur ke miapos_dapur_mac
  // Smart auto-switch + antrean + pop-up sukses setelah cetak. Tanpa konfirmasi.
  function printToTarget(targetType, payloadBytes) {
    var tt = slotKey(targetType);
    var bytes = toBytes(payloadBytes);
    var start = plugin() ? Promise.resolve(true) : whenReady();
    return start.then(function (ok) {
      if (!ok) {
        var e0 = new Error('PLUGIN_TIDAK_TERPASANG');
        notify({ ok: false, targetType: tt, label: labelFor(tt), error: printErrMsg(e0) });
        throw e0;
      }
      return enqueue({ kind: 'print', targetType: tt, bytes: bytes, meta: { label: labelFor(tt), okMsg: okMsgFor(tt) } });
    });
  }

  // ===== MODE 1 PRINTER (Kasir + Tiket Dapur jadi satu kertas) =====
  function isSingleMode() {
    try { return localStorage.getItem(LS_MODE) === '1'; } catch (e) { return false; }
  }

  function setSingleMode(on) {
    try { localStorage.setItem(LS_MODE, on ? '1' : '0'); } catch (e) {}
    return !!on;
  }

  // ===== STATUS UNTUK UI =====
  function status() {
    return isConnected().then(function (connected) {
      return {
        available: !!plugin(),
        connected: connected,
        connectedMac: connected ? currentConnectedMac : null,
        connectedTarget: connected ? connectedTarget() : null,
        kasir: getSaved('kasir'),
        dapur: getSaved('dapur'),
        single: isSingleMode(),
        pending: printQueue.length
      };
    });
  }

  window.miaposPrinter = {
    available: function () { return !!plugin(); },
    whenReady: whenReady,
    listPaired: listPaired,
    scanUnpaired: scanUnpaired,
    getSaved: getSaved,
    getSavedAll: getSavedAll,
    savePrinter: savePrinter,
    forgetPrinter: forgetPrinter,
    disconnectPrinter: disconnectPrinter,
    isSingleMode: isSingleMode,
    setSingleMode: setSingleMode,
    isConnected: isConnected,
    connectedMac: function () { return currentConnectedMac; },
    connectedTarget: connectedTarget,
    connectNow: connectNow,
    disconnectNow: disconnectNow,
    status: status,
    pendingCount: function () { return printQueue.length; },
    print: print,
    printToTarget: printToTarget
  };
})();
