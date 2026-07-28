/* Konverter — ZIP pack/unpack via fflate. */
(function () {
  'use strict';
  KV.archive = {};

  const MIME_BY_EXT = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
    gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', pdf: 'application/pdf',
    txt: 'text/plain', csv: 'text/csv', json: 'application/json', html: 'text/html',
    mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', zip: 'application/zip'
  };

  KV.archive.unzip = async function (file) {
    await KV.need('fflate');
    const u8 = await KV.readU8(file);
    const entries = await new Promise(function (resolve, reject) {
      window.fflate.unzip(u8, function (err, data) {
        if (err) reject(new Error('Nem sikerült kicsomagolni — sérült vagy jelszavas ZIP?'));
        else resolve(data);
      });
    });
    const out = [];
    for (const name of Object.keys(entries)) {
      if (name.endsWith('/')) continue; /* directory entry */
      const data = entries[name];
      if (!data || !data.length) continue;
      const flat = name.split('/').filter(Boolean).join('__');
      const mime = MIME_BY_EXT[KV.extOf(flat)] || 'application/octet-stream';
      out.push({ name: flat, blob: new Blob([data], { type: mime }) });
    }
    if (!out.length) throw new Error('A ZIP üres (vagy csak mappákat tartalmaz).');
    return out;
  };

  KV.archive.list = async function (file) {
    await KV.need('fflate');
    const u8 = await KV.readU8(file);
    const entries = await new Promise(function (resolve, reject) {
      window.fflate.unzip(u8, function (err, data) {
        if (err) reject(new Error('Nem sikerült beolvasni a ZIP-et.'));
        else resolve(data);
      });
    });
    const lines = Object.keys(entries)
      .filter(function (n) { return !n.endsWith('/'); })
      .sort()
      .map(function (n) { return KV.fmtBytes(entries[n].length).padStart(10) + '  ' + n; });
    const text = file.name + ' — ' + lines.length + ' fájl\n\n' + lines.join('\n') + '\n';
    return [{ name: KV.baseName(file.name) + '-tartalom.txt', blob: KV.textBlob(text) }];
  };

  /* ---------- TAR / GZ ---------- */

  /* Minimal untar: 512-byte headers, octal size, GNU longname support. */
  function untar(u8) {
    const dec = new TextDecoder('utf-8');
    const files = [];
    let pos = 0, longName = null;
    while (pos + 512 <= u8.length) {
      const block = u8.subarray(pos, pos + 512);
      if (block.every(function (b) { return b === 0; })) break; /* end marker */
      let name = dec.decode(block.subarray(0, 100)).replace(/\0.*$/, '');
      const sizeStr = dec.decode(block.subarray(124, 136)).replace(/\0.*$/, '').trim();
      const size = parseInt(sizeStr, 8) || 0;
      const type = String.fromCharCode(block[156] || 48);
      const prefix = dec.decode(block.subarray(345, 500)).replace(/\0.*$/, '');
      if (prefix) name = prefix + '/' + name;
      pos += 512;
      const data = u8.subarray(pos, pos + size);
      pos += Math.ceil(size / 512) * 512;
      if (type === 'L') { longName = dec.decode(data).replace(/\0.*$/, ''); continue; }
      if (longName) { name = longName; longName = null; }
      if (type === '0' || type === '\0' || type === '') {
        if (name && !name.endsWith('/')) files.push({ name: name, data: data.slice() });
      }
      /* directories (5), pax headers (x/g), links (1/2) are skipped */
    }
    return files;
  }

  function tarEntriesToOutputs(entries) {
    return entries.map(function (f) {
      const flat = f.name.split('/').filter(Boolean).join('__');
      const mime = MIME_BY_EXT[KV.extOf(flat)] || 'application/octet-stream';
      return { name: flat, blob: new Blob([f.data], { type: mime }) };
    });
  }

  /* .gz / .tgz / .tar.gz → files (auto-detects a tar inside the gzip). */
  KV.archive.gunzip = async function (file) {
    await KV.need('fflate');
    const u8 = await KV.readU8(file);
    let inner;
    try { inner = window.fflate.gunzipSync(u8); }
    catch (e) { throw new Error('Nem sikerült kibontani — sérült GZip fájl?'); }
    const innerIsTar = inner.length > 262 &&
      inner[257] === 0x75 && inner[258] === 0x73 && inner[259] === 0x74 && inner[260] === 0x61 && inner[261] === 0x72;
    if (innerIsTar || /\.(tgz|tar\.gz)$/i.test(file.name)) {
      const entries = untar(inner);
      if (!entries.length) throw new Error('A TAR archívum üres (vagy csak mappákat tartalmaz).');
      return tarEntriesToOutputs(entries);
    }
    /* plain single-file gzip: strip the .gz extension */
    let name = file.name.replace(/\.gz$/i, '');
    if (name === file.name) name = KV.baseName(file.name) + '.bin';
    const mime = MIME_BY_EXT[KV.extOf(name)] || 'application/octet-stream';
    return [{ name: name, blob: new Blob([inner], { type: mime }) }];
  };

  KV.archive.untarFile = async function (file) {
    const entries = untar(await KV.readU8(file));
    if (!entries.length) throw new Error('A TAR archívum üres (vagy csak mappákat tartalmaz).');
    return tarEntriesToOutputs(entries);
  };

  /* any file → file.gz */
  KV.archive.gzip = async function (file) {
    await KV.need('fflate');
    const u8 = await KV.readU8(file);
    const out = window.fflate.gzipSync(u8, { level: 6, filename: file.name });
    return [{ name: file.name + '.gz', blob: new Blob([out], { type: 'application/gzip' }) }];
  };

  /* files: File[] → single ZIP */
  KV.archive.pack = async function (files, zipName) {
    const entries = [];
    const used = {};
    for (const f of files) {
      let name = f.name;
      while (used[name]) name = KV.baseName(name) + '_' + Object.keys(used).length + '.' + KV.extOf(name);
      used[name] = true;
      entries.push({ name: name, u8: await KV.readU8(f) });
    }
    return [{ name: zipName || 'csomag.zip', blob: await KV.data.zipOf(entries) }];
  };
})();
