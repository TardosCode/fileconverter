/* Konverter — lazy script loader. Small libs ship in ./vendor, nothing is
 * fetched until a conversion actually needs it. */
(function () {
  'use strict';

  const LIBS = {
    fflate:   { src: 'vendor/fflate.min.js',    global: 'fflate' },
    yaml:     { src: 'vendor/js-yaml.min.js',   global: 'jsyaml' },
    marked:   { src: 'vendor/marked.min.js',    global: 'marked' },
    turndown: { src: 'vendor/turndown.min.js',  global: 'TurndownService' },
    xlsx:     { src: 'vendor/xlsx.full.min.js', global: 'XLSX' },
    pdflib:   { src: 'vendor/pdf-lib.min.js',   global: 'PDFLib' },
    pdfjs:    { src: 'vendor/pdf.min.js',       global: 'pdfjsLib' },
    heic2any: { src: 'vendor/heic2any.min.js',  global: 'heic2any' },
    utif:     { src: 'vendor/utif.min.js',      global: 'UTIF' },
    mammoth:  { src: 'vendor/mammoth.min.js',   global: 'mammoth' },
    qrcode:   { src: 'vendor/qrcode.min.js',    global: 'qrcode' },
    fontkit:  { src: 'vendor/fontkit.umd.min.js', global: 'fontkit' },
    ffmpeg:   { src: 'vendor/ffmpeg.js',        global: 'FFmpegWASM' }
  };

  const loading = {};

  function loadScript(src) {
    if (loading[src]) return loading[src];
    loading[src] = new Promise(function (resolve, reject) {
      const s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(); };
      s.onerror = function () {
        delete loading[src];
        reject(new Error('Nem sikerült betölteni: ' + src));
      };
      document.head.appendChild(s);
    });
    return loading[src];
  }

  /* KV.need('yaml', 'fflate') → resolves once the globals exist. */
  KV.need = async function () {
    const names = Array.prototype.slice.call(arguments);
    await Promise.all(names.map(function (n) {
      const lib = LIBS[n];
      if (!lib) return Promise.reject(new Error('Ismeretlen könyvtár: ' + n));
      if (window[lib.global]) return Promise.resolve();
      return loadScript(lib.src);
    }));
    for (const n of names) {
      const lib = LIBS[n];
      if (!window[lib.global]) throw new Error('A(z) ' + n + ' könyvtár nem állt fel betöltés után.');
    }
    if (names.indexOf('pdfjs') >= 0 && window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    }
  };

  /* fetch → blob URL with a proper HTTP status check (used by the ffmpeg core). */
  KV.fetchBlobURL = async function (url, type) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(url + ' → HTTP ' + res.status);
    return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: type }));
  };
})();
