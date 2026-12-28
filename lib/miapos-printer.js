/**
 * MIAPOS PRINTER - Pintu tunggal cetak nota Bluetooth Classic (SPP).
 * Plugin native: cordova-plugin-bluetooth-serial (window.bluetoothSerial).
 * 100% pure coding di dalam APK - tanpa Web Bluetooth, tanpa aplikasi
 * pihak ketiga (tanpa RawBT), cetak langsung tanpa pop-up konfirmasi.
 *
 * Fitur:
 * - listPaired()      : printer yang sudah dipasangkan di HP (mis. RPP02N)
 * - scanUnpaired()    : cari printer baru yang belum dipasangkan
 * - savePrinter()     : simpan MAC printer kasir ke localStorage 'miapos_kasir_mac'
 * - print(text, meta) : antrean cetak (printQueue + isPrinting) anti tabrakan
 *                       "Device busy", auto-connect saat belum tersambung,
 *                       kirim byte ESC/POS lewat bluetoothSerial.write()
 * - Notifikasi sukses "Nota Berhasil Dicetak" lewat event 'miapos-print-status'
 *   (ditampilkan oleh PrintStatusModal di index.html)
 */
(function () {
  'use strict';

  var LS_MAC = 'miapos_kasir_mac';
  var LS_NAME = 'miapos_kasir_name';
  var LS_MODE = 'miapos_single_printer'; // '1' = Mode 1 Printer (Kasir + Tiket Dapur)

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

  // ===== KONEKSI (SPP) =====
  var connecting = null;

  function isConnected() {
    var s = plugin();
    if (!s) return Promise.resolve(false);
    return new Promise(function (resolve) {
      s.isConnected(function () { resolve(true); }, function () { resolve(false); });
    });
  }

  function connect(mac) {
    if (connecting) return connecting;
    connecting = pSerial('connect', mac)
      .then(function (r) { connecting = null; return r; })
      .catch(function (e) { connecting = null; throw e; });
    return connecting;
  }

  function getSaved() {
    var mac = '';
    try { mac = String(localStorage.getItem(LS_MAC) || '').trim(); } catch (e) {}
    if (!mac) return null;
    var name = '';
    try { name = String(localStorage.getItem(LS_NAME) || ''); } catch (e) {}
    return { mac: mac, name: name || mac };
  }

  function ensureConnected() {
    var saved = getSaved();
    if (!saved || !saved.mac) return Promise.reject(new Error('PRINTER_BELUM_DIPILIH'));
    return isConnected().then(function (ok) {
      if (ok) return true;
      return connect(saved.mac);
    });
  }

  function disconnectNow() {
    return pSerial('disconnect').catch(function () { return false; });
  }

  // ===== PENYIMPANAN PRINTER & MODE =====
  function savePrinter(mac, name) {
    mac = String(mac || '').trim();
    if (!mac) return getSaved();
    try {
      localStorage.setItem(LS_MAC, mac);
      localStorage.setItem(LS_NAME, String(name || mac));
    } catch (e) {}
    disconnectNow(); // koneksi lama tidak dipakai lagi
    return getSaved();
  }

  function forgetPrinter() {
    try {
      localStorage.removeItem(LS_MAC);
      localStorage.removeItem(LS_NAME);
    } catch (e) {}
    return disconnectNow();
  }

  function isSingleMode() {
    try { return localStorage.getItem(LS_MODE) === '1'; } catch (e) { return false; }
  }

  function setSingleMode(on) {
    try { localStorage.setItem(LS_MODE, on ? '1' : '0'); } catch (e) {}
    return !!on;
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

  // ===== ANTREAN CETAK ANTI-TABRAKAN =====
  var printQueue = [];
  var isPrinting = false;

  function enqueue(job) {
    return new Promise(function (resolve, reject) {
      printQueue.push({ text: job.text, meta: job.meta, resolve: resolve, reject: reject });
      drain();
    });
  }

  function drain() {
    if (isPrinting) return;
    var job = printQueue.shift();
    if (!job) return;
    isPrinting = true;
    runJob(job)
      .then(function (r) { isPrinting = false; job.resolve(r); drain(); })
      .catch(function (e) { isPrinting = false; job.reject(e); drain(); });
  }

  function runJob(job) {
    return ensurePermissions()
      .then(function () { return ensureEnabled(); })
      .then(function () { return ensureConnected(); })
      .then(function () { return writeAll(job.text); });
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

  function writeAll(text) {
    var init = [0x1B, 0x40];       // ESC @  = init printer
    var cut = [0x1D, 0x56, 0x00];  // GS V 0 = potong kertas
    var body = strToBytes(text);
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
        return new Promise(function (r) { setTimeout(r, 10); });
      }).then(step);
    }
    return step();
  }

  // ===== NOTIFIKASI HASIL CETAK =====
  function notify(detail) {
    try { window.dispatchEvent(new CustomEvent('miapos-print-status', { detail: detail })); } catch (e) {}
  }

  // ===== PINTU TUNGGAL CETAK =====
  // Semua tombol cetak aplikasi lewat sini: window.miaposPrinter.print(text, meta)
  function print(text, meta) {
    meta = meta || {};
    var start = plugin() ? Promise.resolve(true) : whenReady();
    return start.then(function (ok) {
      if (!ok) {
        var e0 = new Error('PLUGIN_TIDAK_TERPASANG');
        notify({ ok: false, label: meta.label || '', error: e0.message, text: text });
        throw e0;
      }
      var saved = getSaved();
      if (!saved || !saved.mac) {
        var e1 = new Error('PRINTER_BELUM_DIPILIH');
        notify({ ok: false, label: meta.label || '', error: e1.message, text: text });
        throw e1;
      }
      return enqueue({ text: text, meta: meta }).then(function () {
        notify({ ok: true, label: meta.label || '', printer: saved.name || saved.mac });
        return true;
      }, function (e) {
        notify({
          ok: false, label: meta.label || '', printer: saved.name || '',
          error: (e && e.message) || String(e), text: text
        });
        throw e;
      });
    });
  }

  // ===== STATUS UNTUK UI =====
  function status() {
    return isConnected().then(function (connected) {
      return {
        available: !!plugin(),
        connected: connected,
        saved: getSaved(),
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
    savePrinter: savePrinter,
    forgetPrinter: forgetPrinter,
    isSingleMode: isSingleMode,
    setSingleMode: setSingleMode,
    isConnected: isConnected,
    connectNow: function () {
      return ensurePermissions().then(function () { return ensureEnabled(); })
        .then(function () {
          var s = getSaved();
          if (!s || !s.mac) throw new Error('PRINTER_BELUM_DIPILIH');
          return connect(s.mac);
        });
    },
    disconnectNow: disconnectNow,
    status: status,
    pendingCount: function () { return printQueue.length; },
    print: print
  };
})();
