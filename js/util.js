/* Konverter — shared helpers. Everything lives under the KV namespace. */
(function () {
  'use strict';
  window.KV = window.KV || {};

  /* Encoder capabilities detected at startup (webp/avif canvas encode). */
  KV.caps = { 'image/webp': true, 'image/avif': false, ready: false };

  KV.fmtBytes = function (n) {
    if (n == null) return '';
    if (n < 1024) return n + ' B';
    const units = ['KB', 'MB', 'GB'];
    let u = -1;
    do { n /= 1024; u++; } while (n >= 1024 && u < units.length - 1);
    return n.toLocaleString('hu-HU', { maximumFractionDigits: 1 }) + ' ' + units[u];
  };

  KV.escapeHtml = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  KV.baseName = function (name) {
    const i = name.lastIndexOf('.');
    return i > 0 ? name.slice(0, i) : name;
  };

  KV.extOf = function (name) {
    const i = name.lastIndexOf('.');
    return i >= 0 ? name.slice(i + 1).toLowerCase() : '';
  };

  KV.readText = function (file) { return file.text(); };
  KV.readBuf = function (file) { return file.arrayBuffer(); };
  KV.readU8 = async function (file) { return new Uint8Array(await file.arrayBuffer()); };

  KV.canvasToBlob = function (canvas, type, quality) {
    return new Promise(function (resolve, reject) {
      try {
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob);
          else reject(new Error('A böngésző nem tudta előállítani a(z) ' + type + ' formátumot.'));
        }, type, quality);
      } catch (e) { reject(e); }
    });
  };

  KV.textBlob = function (text, mime) {
    return new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' });
  };

  KV.loadImage = function (src) {
    return new Promise(function (resolve, reject) {
      const img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('A képet nem sikerült dekódolni.')); };
      img.src = src;
    });
  };

  /* uid for list rows */
  let seq = 0;
  KV.uid = function () { return 'f' + (++seq); };

  /* Detect canvas encode support for webp/avif (Chrome tud AVIF-et, más nem biztos). */
  KV.detectCaps = async function () {
    const c = document.createElement('canvas');
    c.width = 2; c.height = 2;
    for (const type of ['image/webp', 'image/avif']) {
      try {
        const b = await KV.canvasToBlob(c, type, 0.8).catch(function () { return null; });
        KV.caps[type] = !!(b && b.type === type);
      } catch (e) { KV.caps[type] = false; }
    }
    KV.caps.ready = true;
  };
})();
