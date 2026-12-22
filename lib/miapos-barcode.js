/* Miapos — BarcodeDetector polyfill untuk WebView APK (Android WebView
   tidak punya API BarcodeDetector bawaan). Memakai ZXing (UMD) untuk
   mendeteksi QR + barcode produk (EAN/UPC/Code39/Code128/ITF).
   Di Chrome/PWA API native dipakai, file ini tidak melakukan apa-apa. */
(function () {
  if (window.BarcodeDetector) return;
  var Z = window.ZXing;
  if (!Z || !Z.MultiFormatReader || !Z.BinaryBitmap || !Z.HybridBinarizer || !Z.HTMLCanvasElementLuminanceSource) return;
  var FORMATS = {
    ean_13: 'EAN_13', ean_8: 'EAN_8', code_128: 'CODE_128', code_39: 'CODE_39',
    upc_a: 'UPC_A', upc_e: 'UPC_E', qr_code: 'QR_CODE', itf: 'ITF'
  };
  var FMT_NAMES = {};
  Object.keys(Z.BarcodeFormat || {}).forEach(function (k) { FMT_NAMES[Z.BarcodeFormat[k]] = k; });
  function MiaDetector(opts) {
    var fmts = (opts && opts.formats || []).map(function (f) { return FORMATS[f]; }).filter(function (f) { return f && Z.BarcodeFormat[f] !== undefined; });
    if (!fmts.length) fmts = Object.keys(FORMATS).map(function (f) { return FORMATS[f]; });
    var hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, fmts.map(function (f) { return Z.BarcodeFormat[f]; }));
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    this._hints = hints;
    this._reader = new Z.MultiFormatReader();
    try { this._reader.setHints(hints); } catch (e) {}
    this._cv = document.createElement('canvas');
    this._cx = this._cv.getContext('2d', { willReadFrequently: true });
  }
  MiaDetector.prototype.detect = function (src) {
    var self = this;
    try {
      var w = src.videoWidth || src.naturalWidth || src.width;
      var h = src.videoHeight || src.naturalHeight || src.height;
      if (!w || !h) return Promise.resolve([]);
      if (this._cv.width !== w || this._cv.height !== h) { this._cv.width = w; this._cv.height = h; }
      try { this._cx.drawImage(src, 0, 0); } catch (e) { return Promise.resolve([]); }
      var source = new Z.HTMLCanvasElementLuminanceSource(this._cv);
      var bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(source));
      var out = [];
      try {
        var res = this._reader.decode(bmp, this._hints);
        if (res) out.push({ rawValue: String(res.getText()), format: FMT_NAMES[res.getBarcodeFormat()] || 'unknown' });
      } catch (e) { /* tidak ketemu — normal */ }
      try { this._reader.reset(); } catch (e) {}
      return Promise.resolve(out);
    } catch (e) { return Promise.resolve([]); }
  };
  MiaDetector.prototype.getSupportedFormats = function () { return Promise.resolve(['ean_13','ean_8','code_128','code_39','upc_a','upc_e','qr_code','itf']); };
  window.BarcodeDetector = MiaDetector;
})();
