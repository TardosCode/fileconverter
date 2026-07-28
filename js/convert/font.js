/* Konverter — font conversions. TTF/OTF ⇄ WOFF with hand-rolled container
 * code (zlib via fflate); WOFF2 needs Brotli and is not supported. Also emits
 * ready-to-paste @font-face CSS with a base64 data URI. */
(function () {
  'use strict';
  KV.font = {};

  function rd32(u8, o) { return (u8[o] << 24 | u8[o + 1] << 16 | u8[o + 2] << 8 | u8[o + 3]) >>> 0; }
  function rd16(u8, o) { return u8[o] << 8 | u8[o + 1]; }
  function wr32(u8, o, v) { u8[o] = v >>> 24; u8[o + 1] = v >>> 16 & 255; u8[o + 2] = v >>> 8 & 255; u8[o + 3] = v & 255; }
  function wr16(u8, o, v) { u8[o] = v >>> 8 & 255; u8[o + 1] = v & 255; }
  function pad4(n) { return (n + 3) & ~3; }

  /* Parse an sfnt (TTF/OTF): header + table directory. */
  function parseSfnt(u8) {
    if (u8.length < 12) throw new Error('Túl rövid betűtípus-fájl.');
    const flavor = rd32(u8, 0);
    const num = rd16(u8, 4);
    if (!num || num > 512) throw new Error('Érvénytelen betűtípus (táblaszám: ' + num + ').');
    const tables = [];
    for (let i = 0; i < num; i++) {
      const o = 12 + i * 16;
      if (o + 16 > u8.length) throw new Error('Sérült betűtípus-táblajegyzék.');
      const off = rd32(u8, o + 8), len = rd32(u8, o + 12);
      if (off + len > u8.length) throw new Error('Sérült betűtípus (táblán kívüli hivatkozás).');
      tables.push({
        tag: rd32(u8, o), checksum: rd32(u8, o + 4),
        data: u8.subarray(off, off + len)
      });
    }
    return { flavor: flavor, tables: tables };
  }

  KV.font.ttfToWoff = async function (u8) {
    await KV.need('fflate');
    const sfnt = parseSfnt(u8);
    const entries = sfnt.tables.map(function (t) {
      const comp = window.fflate.zlibSync(t.data, { level: 9 });
      return { t: t, comp: comp.length < t.data.length ? comp : null };
    });
    const num = entries.length;
    let offset = 44 + num * 20;
    let total = offset;
    entries.forEach(function (e) { total += pad4((e.comp || e.t.data).length); });
    const out = new Uint8Array(total);
    out.set([0x77, 0x4F, 0x46, 0x46], 0);              /* 'wOFF' */
    wr32(out, 4, sfnt.flavor);
    wr32(out, 8, total);
    wr16(out, 12, num);
    /* totalSfntSize: rebuilt uncompressed size */
    let sfntSize = 12 + num * 16;
    entries.forEach(function (e) { sfntSize += pad4(e.t.data.length); });
    wr32(out, 16, sfntSize);
    wr16(out, 20, 1); wr16(out, 22, 0);                 /* woff version 1.0 */
    entries.forEach(function (e, i) {
      const d = e.comp || e.t.data;
      const o = 44 + i * 20;
      wr32(out, o, e.t.tag);
      wr32(out, o + 4, offset);
      wr32(out, o + 8, d.length);
      wr32(out, o + 12, e.t.data.length);
      wr32(out, o + 16, e.t.checksum);
      out.set(d, offset);
      offset += pad4(d.length);
    });
    return out;
  };

  KV.font.woffToTtf = async function (u8) {
    await KV.need('fflate');
    if (!(u8[0] === 0x77 && u8[1] === 0x4F && u8[2] === 0x46 && u8[3] === 0x46)) {
      throw new Error('Ez nem WOFF fájl. (A WOFF2 Brotli-tömörítést használ, azt nem támogatom.)');
    }
    const flavor = rd32(u8, 4);
    const num = rd16(u8, 12);
    const tables = [];
    for (let i = 0; i < num; i++) {
      const o = 44 + i * 20;
      const off = rd32(u8, o + 4), compLen = rd32(u8, o + 8), origLen = rd32(u8, o + 12);
      const raw = u8.subarray(off, off + compLen);
      const data = compLen === origLen ? raw : window.fflate.unzlibSync(raw);
      if (data.length !== origLen) throw new Error('Sérült WOFF-tábla.');
      tables.push({ tag: rd32(u8, o), checksum: rd32(u8, o + 16), data: data });
    }
    /* rebuild sfnt: header + directory (sorted by tag, as required) + tables */
    tables.sort(function (a, b) { return a.tag - b.tag; });
    let size = 12 + num * 16;
    tables.forEach(function (t) { size += pad4(t.data.length); });
    const out = new Uint8Array(size);
    wr32(out, 0, flavor);
    wr16(out, 4, num);
    let pow = 1, log = 0;
    while (pow * 2 <= num) { pow *= 2; log++; }
    wr16(out, 6, pow * 16);
    wr16(out, 8, log);
    wr16(out, 10, (num - pow) * 16);
    let offset = 12 + num * 16;
    tables.forEach(function (t, i) {
      const o = 12 + i * 16;
      wr32(out, o, t.tag);
      wr32(out, o + 4, t.checksum);
      wr32(out, o + 8, offset);
      wr32(out, o + 12, t.data.length);
      out.set(t.data, offset);
      offset += pad4(t.data.length);
    });
    return out;
  };

  const MIME = { ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' };

  KV.font.convert = async function (file, srcFormat, target) {
    const base = KV.baseName(file.name);
    if (srcFormat === 'woff2') {
      throw new Error('A WOFF2 Brotli-tömörítést használ, amit böngészőből nem tudok kibontani — TTF/OTF/WOFF fájllal működik.');
    }
    const u8 = await KV.readU8(file);

    if (target === 'woff') {
      if (srcFormat === 'woff') throw new Error('Ez a fájl már WOFF.');
      const out = await KV.font.ttfToWoff(u8);
      return [{ name: base + '.woff', blob: new Blob([out], { type: 'font/woff' }) }];
    }
    if (target === 'ttf') {
      if (srcFormat !== 'woff') throw new Error('TTF-be csak WOFF-ból tudok visszaalakítani.');
      const out = await KV.font.woffToTtf(u8);
      const otf = out[0] === 0x4F; /* 'OTTO' flavor → .otf */
      const ext = otf ? 'otf' : 'ttf';
      return [{ name: base + '.' + ext, blob: new Blob([out], { type: MIME[ext] }) }];
    }
    if (target === 'css') {
      const fmt = srcFormat === 'woff' ? 'woff' : (srcFormat === 'otf' ? 'opentype' : 'truetype');
      const b64 = await KV.data.fileToBase64(file);
      const css = "/* Generált @font-face — illeszd be a stíluslapodba. */\n" +
        "@font-face {\n" +
        "  font-family: '" + base.replace(/['\\]/g, '') + "';\n" +
        "  src: url('data:" + (MIME[srcFormat] || 'font/ttf') + ";base64," + b64 + "') format('" + fmt + "');\n" +
        "  font-weight: normal;\n  font-style: normal;\n  font-display: swap;\n}\n";
      return [{ name: base + '.font-face.css', blob: KV.textBlob(css, 'text/css') }];
    }
    throw new Error('Ismeretlen font-célformátum: ' + target);
  };
})();
