/* Konverter — file type detection: magic bytes first, extension as tiebreaker. */
(function () {
  'use strict';

  const HU_LABELS = {
    png: 'PNG kép', jpeg: 'JPG kép', webp: 'WebP kép', gif: 'GIF kép', bmp: 'BMP kép',
    svg: 'SVG vektorkép', avif: 'AVIF kép', heic: 'HEIC kép (iPhone)', ico: 'ICO ikon',
    tiff: 'TIFF kép',
    pdf: 'PDF dokumentum',
    csv: 'CSV táblázat', tsv: 'TSV táblázat', json: 'JSON adat', yaml: 'YAML adat',
    xml: 'XML adat', md: 'Markdown szöveg', html: 'HTML dokumentum', txt: 'Szöveges fájl',
    vcf: 'vCard névjegyek', ics: 'iCalendar naptár',
    xlsx: 'Excel táblázat (XLSX)', xls: 'Excel táblázat (XLS)', ods: 'ODS táblázat',
    zip: 'ZIP archívum', gz: 'GZip tömörített fájl', tgz: 'TAR.GZ archívum', tar: 'TAR archívum',
    docx: 'Word dokumentum (DOCX)', epub: 'EPUB e-könyv',
    ttf: 'TrueType betűtípus (TTF)', otf: 'OpenType betűtípus (OTF)',
    woff: 'WOFF webfont', woff2: 'WOFF2 webfont',
    mp3: 'MP3 hang', wav: 'WAV hang', ogg: 'OGG hang', flac: 'FLAC hang',
    m4a: 'M4A hang', aac: 'AAC hang', opus: 'Opus hang',
    mp4: 'MP4 videó', webm: 'WebM videó', mov: 'MOV videó (QuickTime)', avi: 'AVI videó',
    mkv: 'MKV videó', mpg: 'MPEG videó', '3gp': '3GP videó',
    unknown: 'Ismeretlen fájl'
  };

  function has(u8, offset, sig) {
    for (let i = 0; i < sig.length; i++) {
      if (u8[offset + i] !== sig[i]) return false;
    }
    return true;
  }
  function ascii(u8, offset, str) {
    for (let i = 0; i < str.length; i++) {
      if (u8[offset + i] !== str.charCodeAt(i)) return false;
    }
    return true;
  }

  function ftypBrand(u8) {
    if (u8.length < 12 || !ascii(u8, 4, 'ftyp')) return null;
    let s = '';
    for (let i = 8; i < 12; i++) s += String.fromCharCode(u8[i]);
    return s.trim().toLowerCase();
  }

  /* Returns {category, format} from the first bytes, or null when inconclusive. */
  function sniffBinary(u8, ext) {
    if (has(u8, 0, [0x89, 0x50, 0x4E, 0x47])) return { category: 'image', format: 'png' };
    if (has(u8, 0, [0xFF, 0xD8, 0xFF])) return { category: 'image', format: 'jpeg' };
    if (ascii(u8, 0, 'GIF8')) return { category: 'image', format: 'gif' };
    if (ascii(u8, 0, 'BM')) return { category: 'image', format: 'bmp' };
    if (has(u8, 0, [0x00, 0x00, 0x01, 0x00])) return { category: 'image', format: 'ico' };
    if (has(u8, 0, [0x49, 0x49, 0x2A, 0x00]) || has(u8, 0, [0x4D, 0x4D, 0x00, 0x2A])) {
      return { category: 'image', format: 'tiff' };
    }
    if (ascii(u8, 0, 'RIFF')) {
      if (ascii(u8, 8, 'WEBP')) return { category: 'image', format: 'webp' };
      if (ascii(u8, 8, 'WAVE')) return { category: 'audio', format: 'wav' };
      if (ascii(u8, 8, 'AVI ')) return { category: 'video', format: 'avi' };
    }
    if (ascii(u8, 0, '%PDF')) return { category: 'pdf', format: 'pdf' };
    if (ascii(u8, 0, 'PK')) {
      if (ext === 'xlsx' || ext === 'xlsm') return { category: 'data', format: 'xlsx' };
      if (ext === 'ods') return { category: 'data', format: 'ods' };
      if (ext === 'docx') return { category: 'doc', format: 'docx' };
      if (ext === 'epub') return { category: 'ebook', format: 'epub' };
      return { category: 'archive', format: 'zip' };
    }
    if (has(u8, 0, [0x1F, 0x8B])) {
      return { category: 'archive', format: ext === 'tgz' ? 'tgz' : 'gz' };
    }
    if (ascii(u8, 257, 'ustar')) return { category: 'archive', format: 'tar' };
    if (ascii(u8, 0, 'wOFF')) return { category: 'font', format: 'woff' };
    if (ascii(u8, 0, 'wOF2')) return { category: 'font', format: 'woff2' };
    if (has(u8, 0, [0x00, 0x01, 0x00, 0x00])) return { category: 'font', format: 'ttf' };
    if (ascii(u8, 0, 'OTTO')) return { category: 'font', format: 'otf' };
    if (ascii(u8, 0, 'true') && ext === 'ttf') return { category: 'font', format: 'ttf' };
    if (has(u8, 0, [0xD0, 0xCF, 0x11, 0xE0])) {
      if (ext === 'xls') return { category: 'data', format: 'xls' };
      return null; /* other OLE containers (doc, ppt) are unsupported */
    }
    if (ascii(u8, 0, 'ID3') || (u8[0] === 0xFF && (u8[1] & 0xE0) === 0xE0)) {
      return { category: 'audio', format: 'mp3' };
    }
    if (ascii(u8, 0, 'OggS')) {
      return { category: 'audio', format: ext === 'opus' ? 'opus' : 'ogg' };
    }
    if (ascii(u8, 0, 'fLaC')) return { category: 'audio', format: 'flac' };
    if (has(u8, 0, [0x1A, 0x45, 0xDF, 0xA3])) {
      return { category: 'video', format: ext === 'mkv' ? 'mkv' : 'webm' };
    }
    const brand = ftypBrand(u8);
    if (brand) {
      if (brand === 'avif' || brand === 'avis') return { category: 'image', format: 'avif' };
      if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].indexOf(brand) >= 0) {
        return { category: 'image', format: 'heic' };
      }
      if (brand === 'm4a') return { category: 'audio', format: 'm4a' };
      if (brand === 'qt') return { category: 'video', format: 'mov' };
      if (brand.indexOf('3g') === 0) return { category: 'video', format: '3gp' };
      return { category: 'video', format: 'mp4' };
    }
    return null;
  }

  const TEXT_BY_EXT = {
    csv: 'csv', tsv: 'tsv', json: 'json', yaml: 'yaml', yml: 'yaml', xml: 'xml',
    vcf: 'vcf', vcard: 'vcf', ics: 'ics', ical: 'ics',
    md: 'md', markdown: 'md', html: 'html', htm: 'html', txt: 'txt', log: 'txt',
    svg: 'svg', b64: 'txt'
  };

  function sniffText(text, ext) {
    if (TEXT_BY_EXT[ext]) {
      const f = TEXT_BY_EXT[ext];
      if (f === 'svg') return { category: 'image', format: 'svg' };
      return { category: 'data', format: f };
    }
    const t = text.trimStart().toLowerCase();
    if (t.startsWith('begin:vcard')) return { category: 'data', format: 'vcf' };
    if (t.startsWith('begin:vcalendar')) return { category: 'data', format: 'ics' };
    if (t.indexOf('<svg') >= 0 && t.indexOf('<svg') < 500) return { category: 'image', format: 'svg' };
    if (t.startsWith('<!doctype html') || t.startsWith('<html')) return { category: 'data', format: 'html' };
    if (t.startsWith('<?xml') || t.startsWith('<')) return { category: 'data', format: 'xml' };
    if (t.startsWith('{') || t.startsWith('[')) return { category: 'data', format: 'json' };
    return { category: 'data', format: 'txt' };
  }

  /* Rough "is this text?" probe on the first 4 KB. */
  function looksLikeText(u8) {
    const n = Math.min(u8.length, 4096);
    if (n === 0) return false;
    let bad = 0;
    for (let i = 0; i < n; i++) {
      const c = u8[i];
      if (c === 9 || c === 10 || c === 13) continue;
      if (c < 32 || c === 127) bad++;
    }
    return bad / n < 0.02;
  }

  const AV_BY_EXT = {
    mp3: ['audio', 'mp3'], wav: ['audio', 'wav'], ogg: ['audio', 'ogg'], oga: ['audio', 'ogg'],
    flac: ['audio', 'flac'], m4a: ['audio', 'm4a'], aac: ['audio', 'aac'], opus: ['audio', 'opus'],
    wma: ['audio', 'wma'],
    mp4: ['video', 'mp4'], m4v: ['video', 'mp4'], webm: ['video', 'webm'], mov: ['video', 'mov'],
    avi: ['video', 'avi'], mkv: ['video', 'mkv'], mpg: ['video', 'mpg'], mpeg: ['video', 'mpg'],
    '3gp': ['video', '3gp'], wmv: ['video', 'wmv']
  };
  const IMG_BY_EXT = {
    png: 'png', jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp', gif: 'gif', bmp: 'bmp',
    avif: 'avif', heic: 'heic', heif: 'heic', ico: 'ico', tif: 'tiff', tiff: 'tiff'
  };

  KV.detect = async function (file) {
    const ext = KV.extOf(file.name);
    const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());

    let res = sniffBinary(head, ext);
    if (!res && looksLikeText(head)) {
      let text = '';
      try { text = new TextDecoder('utf-8').decode(head); } catch (e) { /* ignore */ }
      res = sniffText(text, ext);
    }
    if (!res) {
      /* fall back to extension */
      if (IMG_BY_EXT[ext]) res = { category: 'image', format: IMG_BY_EXT[ext] };
      else if (AV_BY_EXT[ext]) res = { category: AV_BY_EXT[ext][0], format: AV_BY_EXT[ext][1] };
      else if (ext === 'pdf') res = { category: 'pdf', format: 'pdf' };
      else if (ext === 'zip') res = { category: 'archive', format: 'zip' };
      else if (ext === 'tar') res = { category: 'archive', format: 'tar' };
      else if (ext === 'xlsx') res = { category: 'data', format: 'xlsx' };
      else if (ext === 'docx') res = { category: 'doc', format: 'docx' };
      else if (ext === 'epub') res = { category: 'ebook', format: 'epub' };
      else if (ext === 'ttf' || ext === 'otf') res = { category: 'font', format: ext };
      else if (ext === 'woff' || ext === 'woff2') res = { category: 'font', format: ext };
      else res = { category: 'unknown', format: 'unknown' };
    }
    if (res.format === 'gz' && /\.tar\.gz$/i.test(file.name)) res.format = 'tgz';
    res.label = HU_LABELS[res.format] || (ext ? ext.toUpperCase() + ' fájl' : 'Ismeretlen fájl');
    return res;
  };

  KV.formatLabel = function (fmt) { return HU_LABELS[fmt] || fmt; };
})();
