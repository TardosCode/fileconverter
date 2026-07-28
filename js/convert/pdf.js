/* Konverter — PDF conversions. pdf.js renders/extracts, pdf-lib assembles. */
(function () {
  'use strict';
  KV.pdf = {};

  async function openDoc(file) {
    await KV.need('pdfjs');
    const data = new Uint8Array(await file.arrayBuffer());
    return window.pdfjsLib.getDocument({ data: data }).promise;
  }

  /* "1-3,5,8-9" → sorted unique 1-based page numbers within [1, max].
   * Empty/undefined → all pages. Throws on nonsense input. */
  KV.pdf.parseRange = function (str, max) {
    const all = [];
    for (let i = 1; i <= max; i++) all.push(i);
    if (!str || !str.trim()) return all;
    const out = new Set();
    for (const part of str.split(',')) {
      const p = part.trim();
      if (!p) continue;
      const m = p.match(/^(\d+)\s*[-–]\s*(\d+)$/);
      if (m) {
        let a = parseInt(m[1], 10), b = parseInt(m[2], 10);
        if (a > b) { const t = a; a = b; b = t; }
        for (let i = a; i <= b; i++) if (i >= 1 && i <= max) out.add(i);
      } else if (/^\d+$/.test(p)) {
        const n = parseInt(p, 10);
        if (n >= 1 && n <= max) out.add(n);
      } else {
        throw new Error('Érvénytelen oldal-tartomány: „' + p + '” (példa: 1-3,5).');
      }
    }
    if (!out.size) throw new Error('Az oldal-tartomány egyetlen létező oldalt sem jelöl ki (a PDF ' + max + ' oldalas).');
    return Array.from(out).sort(function (a, b) { return a - b; });
  };

  /* PDF → one image per page. Single page → single file; multi → ZIP. */
  KV.pdf.toImages = async function (file, target, opts, onProgress) {
    opts = opts || {};
    const mime = target === 'jpeg' ? 'image/jpeg' : 'image/png';
    const ext = target === 'jpeg' ? 'jpg' : 'png';
    const scale = opts.pdfScale || 2;
    const doc = await openDoc(file);
    const base = KV.baseName(file.name);
    const wanted = KV.pdf.parseRange(opts.pdfPages, doc.numPages);
    const pages = [];
    let done = 0;
    for (const i of wanted) {
      const page = await doc.getPage(i);
      const viewport = page.getViewport({ scale: scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (mime === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
      await page.render({ canvasContext: ctx, viewport: viewport }).promise;
      const blob = await KV.canvasToBlob(canvas, mime, mime === 'image/jpeg' ? (opts.quality || 0.9) : undefined);
      pages.push({ name: base + '-' + String(i).padStart(2, '0') + '.' + ext, blob: blob });
      if (onProgress) onProgress(++done / wanted.length);
    }
    if (pages.length === 1) return pages;
    const entries = await Promise.all(pages.map(async function (p) {
      return { name: p.name, u8: new Uint8Array(await p.blob.arrayBuffer()) };
    }));
    return [{ name: base + '-' + ext + '.zip', blob: await KV.data.zipOf(entries) }];
  };

  KV.pdf.toText = async function (file, opts) {
    opts = opts || {};
    const doc = await openDoc(file);
    const base = KV.baseName(file.name);
    const wanted = KV.pdf.parseRange(opts.pdfPages, doc.numPages);
    const out = [];
    for (const i of wanted) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      const parts = [];
      tc.items.forEach(function (item) {
        if (item.str) parts.push(item.str);
        parts.push(item.hasEOL ? '\n' : ' ');
      });
      const text = parts.join('')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      out.push('──── ' + i + '. oldal ────\n\n' + text);
    }
    return [{ name: base + '.txt', blob: KV.textBlob(out.join('\n\n')) }];
  };

  /* Every (selected) page becomes its own single-page PDF, delivered in a ZIP. */
  KV.pdf.split = async function (file, opts, onProgress) {
    opts = opts || {};
    await KV.need('pdflib', 'fflate');
    const src = await window.PDFLib.PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
    const base = KV.baseName(file.name);
    const wanted = KV.pdf.parseRange(opts.pdfPages, src.getPageCount());
    if (src.getPageCount() < 2) throw new Error('Ez a PDF csak egy oldalból áll — nincs mit szétbontani.');
    const entries = [];
    let done = 0;
    for (const i of wanted) {
      const doc = await window.PDFLib.PDFDocument.create();
      const pages = await doc.copyPages(src, [i - 1]);
      doc.addPage(pages[0]);
      entries.push({ name: base + '-' + String(i).padStart(2, '0') + '.pdf', u8: await doc.save() });
      if (onProgress) onProgress(++done / wanted.length);
    }
    return [{ name: base + '-oldalak.zip', blob: await KV.data.zipOf(entries) }];
  };

  /* Selected pages → one new PDF (e.g. "1-3,7"). */
  KV.pdf.extractPages = async function (file, opts) {
    opts = opts || {};
    await KV.need('pdflib');
    const src = await window.PDFLib.PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
    const base = KV.baseName(file.name);
    const wanted = KV.pdf.parseRange(opts.pdfPages, src.getPageCount());
    if (wanted.length === src.getPageCount()) {
      throw new Error('Add meg a kiemelendő oldalakat a Beállítások → „PDF oldalak” mezőben (pl. 1-3,5) — üresen az egész PDF-et jelenti.');
    }
    const out = await window.PDFLib.PDFDocument.create();
    const pages = await out.copyPages(src, wanted.map(function (i) { return i - 1; }));
    pages.forEach(function (p) { out.addPage(p); });
    return [{ name: base + '-' + wanted.length + 'oldal.pdf', blob: new Blob([await out.save()], { type: 'application/pdf' }) }];
  };

  /* Multi-file tools ------------------------------------------------ */

  KV.pdf.merge = async function (files) {
    await KV.need('pdflib');
    const out = await window.PDFLib.PDFDocument.create();
    for (const f of files) {
      const src = await window.PDFLib.PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true });
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach(function (p) { out.addPage(p); });
    }
    return [{ name: 'osszefuzott.pdf', blob: new Blob([await out.save()], { type: 'application/pdf' }) }];
  };

  /* entries: [{file, info}] — every image lands on its own page. */
  KV.pdf.imagesToPdf = async function (entries, opts, onProgress) {
    await KV.need('pdflib');
    opts = opts || {};
    const out = await window.PDFLib.PDFDocument.create();
    let i = 0;
    for (const e of entries) {
      let canvas = await KV.img.decode(e.file, e.info.format);
      canvas = KV.img.resizeTo(canvas, opts.maxDim | 0);
      const png = new Uint8Array(await (await KV.canvasToBlob(canvas, 'image/png')).arrayBuffer());
      const img = await out.embedPng(png);
      const wpt = canvas.width * 72 / 96, hpt = canvas.height * 72 / 96;
      const page = out.addPage([wpt, hpt]);
      page.drawImage(img, { x: 0, y: 0, width: wpt, height: hpt });
      if (onProgress) onProgress(++i / entries.length);
    }
    return [{ name: 'kepek.pdf', blob: new Blob([await out.save()], { type: 'application/pdf' }) }];
  };
})();
