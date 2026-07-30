/* Konverter — image conversions. Canvas-based, no server. BMP and ICO are
 * hand-rolled encoders; HEIC decodes through heic2any; SVG renders via <img>. */
(function () {
  'use strict';
  KV.img = {};

  /* ---------- decode: any supported image file → canvas ---------- */

  function svgSize(text) {
    /* Try width/height attrs, then viewBox; default 1024. */
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const svg = doc.documentElement;
    if (svg && svg.tagName.toLowerCase() === 'svg') {
      const w = parseFloat(svg.getAttribute('width'));
      const h = parseFloat(svg.getAttribute('height'));
      if (w > 0 && h > 0) return { w: w, h: h };
      const vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
      if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) return { w: vb[2], h: vb[3] };
    }
    return { w: 1024, h: 1024 };
  }

  async function decodeSvg(file) {
    const text = await KV.readText(file);
    const size = svgSize(text);
    const scale = Math.max(1, 1600 / Math.max(size.w, size.h)); /* render crisp */
    const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
    try {
      const img = await KV.loadImage(url);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || Math.round(size.w * scale);
      canvas.height = img.naturalHeight || Math.round(size.h * scale);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function decodeHeic(file) {
    await KV.need('heic2any');
    let out = await window.heic2any({ blob: file, toType: 'image/png' });
    if (Array.isArray(out)) out = out[0];
    return blobToCanvas(out);
  }

  async function decodeTiff(file) {
    await KV.need('utif');
    const buf = await KV.readBuf(file);
    const ifds = window.UTIF.decode(buf);
    if (!ifds || !ifds.length) throw new Error('A TIFF fájlt nem sikerült beolvasni.');
    window.UTIF.decodeImage(buf, ifds[0]);
    const rgba = window.UTIF.toRGBA8(ifds[0]);
    const canvas = document.createElement('canvas');
    canvas.width = ifds[0].width; canvas.height = ifds[0].height;
    const ctx = canvas.getContext('2d');
    const imgData = ctx.createImageData(canvas.width, canvas.height);
    imgData.data.set(rgba);
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  }

  async function blobToCanvas(blob) {
    let bmp = null;
    /* honour EXIF rotation where the browser supports the option */
    try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
    catch (e) {
      try { bmp = await createImageBitmap(blob); } catch (e2) { /* fallback below */ }
    }
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (bmp) {
      canvas.width = bmp.width; canvas.height = bmp.height;
      ctx.drawImage(bmp, 0, 0);
      bmp.close();
      return canvas;
    }
    const url = URL.createObjectURL(blob);
    try {
      const img = await KV.loadImage(url);
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
      ctx.drawImage(img, 0, 0);
      return canvas;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  KV.img.decode = async function (file, format) {
    if (format === 'svg') return decodeSvg(file);
    if (format === 'heic') return decodeHeic(file);
    if (format === 'tiff') return decodeTiff(file);
    return blobToCanvas(file);
  };

  /* ---------- transform (rotate / flip / resize) ---------- */

  KV.img.resizeTo = function (canvas, maxDim) {
    if (!maxDim || (canvas.width <= maxDim && canvas.height <= maxDim)) return canvas;
    const scale = maxDim / Math.max(canvas.width, canvas.height);
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(canvas.width * scale));
    out.height = Math.max(1, Math.round(canvas.height * scale));
    const ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, out.width, out.height);
    return out;
  };

  function rotateFlip(canvas, deg, flip) {
    deg = ((deg | 0) % 360 + 360) % 360;
    if (!deg && !flip) return canvas;
    const swap = deg === 90 || deg === 270;
    const out = document.createElement('canvas');
    out.width = swap ? canvas.height : canvas.width;
    out.height = swap ? canvas.width : canvas.height;
    const ctx = out.getContext('2d');
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate(deg * Math.PI / 180);
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
    return out;
  }

  /* decode → rotate/flip → resize, from the shared options */
  KV.img.prepare = async function (file, format, opts) {
    opts = opts || {};
    let canvas = await KV.img.decode(file, format);
    canvas = rotateFlip(canvas, opts.rotate | 0, !!opts.flip);
    return KV.img.resizeTo(canvas, opts.maxDim | 0);
  };

  /* ---------- encoders ---------- */

  function flattenOn(canvas, bg) {
    /* JPG/BMP cannot store alpha — composite on a background color first. */
    const out = document.createElement('canvas');
    out.width = canvas.width; out.height = canvas.height;
    const ctx = out.getContext('2d');
    ctx.fillStyle = bg || '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, 0, 0);
    return out;
  }

  function encodeBMP(canvas) {
    const w = canvas.width, h = canvas.height;
    const data = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    const rowSize = Math.floor((24 * w + 31) / 32) * 4;
    const pixelBytes = rowSize * h;
    const buf = new ArrayBuffer(54 + pixelBytes);
    const dv = new DataView(buf);
    dv.setUint8(0, 0x42); dv.setUint8(1, 0x4D);          /* 'BM' */
    dv.setUint32(2, 54 + pixelBytes, true);
    dv.setUint32(10, 54, true);                           /* pixel data offset */
    dv.setUint32(14, 40, true);                           /* BITMAPINFOHEADER */
    dv.setInt32(18, w, true);
    dv.setInt32(22, h, true);                             /* bottom-up */
    dv.setUint16(26, 1, true);
    dv.setUint16(28, 24, true);                           /* 24 bpp */
    dv.setUint32(34, pixelBytes, true);
    dv.setInt32(38, 2835, true); dv.setInt32(42, 2835, true); /* 72 DPI */
    const u8 = new Uint8Array(buf);
    for (let y = 0; y < h; y++) {
      let off = 54 + rowSize * (h - 1 - y);
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const a = data[i + 3] / 255;
        u8[off++] = Math.round(data[i + 2] * a + 255 * (1 - a)); /* B */
        u8[off++] = Math.round(data[i + 1] * a + 255 * (1 - a)); /* G */
        u8[off++] = Math.round(data[i] * a + 255 * (1 - a));     /* R */
      }
    }
    return new Blob([buf], { type: 'image/bmp' });
  }

  KV.img.squareAt = async function (canvas, dim) {
    /* letterboxed square PNG at the given size */
    const sq = document.createElement('canvas');
    sq.width = dim; sq.height = dim;
    const ctx = sq.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    const scale = Math.min(dim / canvas.width, dim / canvas.height);
    const w = Math.max(1, Math.round(canvas.width * scale));
    const h = Math.max(1, Math.round(canvas.height * scale));
    ctx.drawImage(canvas, Math.round((dim - w) / 2), Math.round((dim - h) / 2), w, h);
    return new Uint8Array(await (await KV.canvasToBlob(sq, 'image/png')).arrayBuffer());
  };

  /* Multi-size ICO with embedded PNGs (Vista+): 16/32/48 (+256 for big sources). */
  async function encodeICO(canvas) {
    const sizes = [16, 32, 48];
    if (Math.max(canvas.width, canvas.height) >= 128) sizes.push(256);
    const pngs = [];
    for (const dim of sizes) pngs.push(await KV.img.squareAt(canvas, dim));
    const headSize = 6 + sizes.length * 16;
    let total = headSize;
    pngs.forEach(function (p) { total += p.length; });
    const buf = new Uint8Array(total);
    const dv = new DataView(buf.buffer);
    dv.setUint16(2, 1, true);                    /* type: icon */
    dv.setUint16(4, sizes.length, true);         /* count */
    let offset = headSize;
    sizes.forEach(function (dim, i) {
      const o = 6 + i * 16;
      dv.setUint8(o, dim >= 256 ? 0 : dim);      /* width (0 = 256) */
      dv.setUint8(o + 1, dim >= 256 ? 0 : dim);  /* height */
      dv.setUint16(o + 4, 1, true);              /* planes */
      dv.setUint16(o + 6, 32, true);             /* bpp */
      dv.setUint32(o + 8, pngs[i].length, true); /* data size */
      dv.setUint32(o + 12, offset, true);        /* data offset */
      buf.set(pngs[i], offset);
      offset += pngs[i].length;
    });
    return new Blob([buf], { type: 'image/x-icon' });
  }
  KV.img.encodeICO = encodeICO;

  async function encodeSinglePagePdf(canvas) {
    await KV.need('pdflib');
    const doc = await window.PDFLib.PDFDocument.create();
    const png = new Uint8Array(await (await KV.canvasToBlob(canvas, 'image/png')).arrayBuffer());
    const img = await doc.embedPng(png);
    /* 96 px/inch → 72 pt/inch */
    const wpt = canvas.width * 72 / 96, hpt = canvas.height * 72 / 96;
    const page = doc.addPage([wpt, hpt]);
    page.drawImage(img, { x: 0, y: 0, width: wpt, height: hpt });
    return new Blob([await doc.save()], { type: 'application/pdf' });
  }

  /* ---------- public entry ---------- */

  const TARGETS = {
    png:  { ext: 'png',  mime: 'image/png' },
    jpeg: { ext: 'jpg',  mime: 'image/jpeg', lossy: true, flatten: true },
    webp: { ext: 'webp', mime: 'image/webp', lossy: true },
    avif: { ext: 'avif', mime: 'image/avif', lossy: true },
    bmp:  { ext: 'bmp' },
    ico:  { ext: 'ico' },
    pdf:  { ext: 'pdf' }
  };

  /* Binary-search the quality so the encoded size fits under targetKB. */
  async function encodeToTargetSize(canvas, mime, targetKB) {
    const limit = targetKB * 1024;
    let lo = 0.05, hi = 1, best = null;
    for (let i = 0; i < 8; i++) {
      const q = (lo + hi) / 2;
      const blob = await KV.canvasToBlob(canvas, mime, q);
      if (blob.size <= limit) { best = blob; lo = q; }
      else hi = q;
    }
    if (best) return best;
    const floor = await KV.canvasToBlob(canvas, mime, 0.05);
    if (floor.size <= limit) return floor;
    throw new Error('A kért ' + targetKB + ' KB nem érhető el ennél a felbontásnál — ' +
      'kicsinyítsd a képet is (Beállítások → Átméretezés). Legkisebb elérhető: ' +
      KV.fmtBytes(floor.size) + '.');
  }

  /* opts: { quality, maxDim, jpgBg, rotate, flip, targetKB } */
  KV.img.convert = async function (file, srcFormat, target, opts) {
    opts = opts || {};
    const t = TARGETS[target];
    if (!t) throw new Error('Ismeretlen kép-célformátum: ' + target);
    let canvas = await KV.img.prepare(file, srcFormat, opts);

    let blob;
    if (target === 'bmp') blob = encodeBMP(canvas);
    else if (target === 'ico') blob = await encodeICO(canvas);
    else if (target === 'pdf') blob = await encodeSinglePagePdf(canvas);
    else {
      if (t.flatten) canvas = flattenOn(canvas, opts.jpgBg);
      if (t.mime === 'image/avif' && !KV.caps['image/avif']) {
        throw new Error('Ez a böngésző nem tud AVIF formátumba kódolni (Chrome-ban működik).');
      }
      if (t.lossy && (opts.targetKB | 0) > 0) {
        blob = await encodeToTargetSize(canvas, t.mime, opts.targetKB | 0);
      } else {
        blob = await KV.canvasToBlob(canvas, t.mime, t.lossy ? (opts.quality || 0.9) : undefined);
      }
      if (blob.type !== t.mime) {
        throw new Error('Ez a böngésző nem támogatja a(z) ' + t.mime + ' kódolást.');
      }
    }
    return [{ name: KV.baseName(file.name) + '.' + t.ext, blob: blob }];
  };

  /* Favicon pack: one source image → multi-size ICO + PNG set + HTML snippet, zipped. */
  KV.img.faviconPack = async function (entry) {
    const canvas = await KV.img.decode(entry.file, entry.info.format);
    const files = [];
    files.push({ name: 'favicon.ico', u8: new Uint8Array(await (await encodeICO(canvas)).arrayBuffer()) });
    const sizes = [16, 32, 180, 192, 512];
    const names = { 16: 'favicon-16.png', 32: 'favicon-32.png', 180: 'apple-touch-icon.png', 192: 'icon-192.png', 512: 'icon-512.png' };
    for (const dim of sizes) files.push({ name: names[dim], u8: await KV.img.squareAt(canvas, dim) });
    const snippet = '<!-- Favicon csomag — másold a <head>-be: -->\n' +
      '<link rel="icon" href="/favicon.ico" sizes="any">\n' +
      '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">\n' +
      '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png">\n' +
      '<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n\n' +
      '<!-- manifest.webmanifest-hez: -->\n' +
      '"icons": [\n' +
      '  { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },\n' +
      '  { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png" }\n]\n';
    files.push({ name: 'beillesztes.txt', u8: new TextEncoder().encode(snippet) });
    return [{ name: 'favicon-csomag.zip', blob: await KV.data.zipOf(files) }];
  };
})();
