/* Konverter — which targets does a detected file get, and how do they run. */
(function () {
  'use strict';

  const T = function (id, label) { return { id: id, label: label }; };

  const IMG_TARGETS = function () {
    const list = [
      T('img:png', 'PNG kép'),
      T('img:jpeg', 'JPG kép'),
      T('img:webp', 'WebP kép')
    ];
    if (KV.caps['image/avif']) list.push(T('img:avif', 'AVIF kép'));
    list.push(
      T('img:bmp', 'BMP kép'),
      T('img:ico', 'ICO ikon (favicon)'),
      T('img:pdf', 'PDF dokumentum')
    );
    return list;
  };

  const TABLE_EXTRA = ['data:md-table|Markdown táblázat', 'data:sql|SQL INSERT (.sql)'];
  const DATA_TARGETS = {
    csv:  ['data:json|JSON', 'data:xlsx|Excel (XLSX)', 'data:csv|CSV', 'data:tsv|TSV (tabos)', 'data:yaml|YAML', 'data:html-table|HTML táblázat'].concat(TABLE_EXTRA),
    tsv:  ['data:json|JSON', 'data:xlsx|Excel (XLSX)', 'data:csv|CSV', 'data:yaml|YAML', 'data:html-table|HTML táblázat'].concat(TABLE_EXTRA),
    json: ['data:yaml|YAML', 'data:csv|CSV', 'data:xlsx|Excel (XLSX)', 'data:xml-out|XML', 'data:json-pretty|JSON (szépen formázva)', 'data:json-min|JSON (minimalizálva)', 'data:html-table|HTML táblázat'].concat(TABLE_EXTRA),
    yaml: ['data:json|JSON', 'data:csv|CSV', 'data:xlsx|Excel (XLSX)'],
    xml:  ['data:json|JSON', 'data:yaml|YAML'],
    xlsx: ['data:csv|CSV', 'data:tsv|TSV (tabos)', 'data:json|JSON', 'data:html-table|HTML táblázat'].concat(TABLE_EXTRA),
    xls:  ['data:csv|CSV', 'data:tsv|TSV (tabos)', 'data:json|JSON', 'data:html-table|HTML táblázat'].concat(TABLE_EXTRA),
    ods:  ['data:csv|CSV', 'data:tsv|TSV (tabos)', 'data:json|JSON', 'data:html-table|HTML táblázat'].concat(TABLE_EXTRA),
    vcf:  ['data:csv|CSV', 'data:xlsx|Excel (XLSX)', 'data:json|JSON'].concat(TABLE_EXTRA),
    ics:  ['data:csv|CSV', 'data:xlsx|Excel (XLSX)', 'data:json|JSON'].concat(TABLE_EXTRA),
    md:   ['data:html-doc|HTML oldal', 'data:pdf-doc|PDF dokumentum', 'data:doc-word|Word dokumentum (.doc)', 'data:txt|Sima szöveg (.txt)'],
    html: ['data:md|Markdown', 'data:doc-word|Word dokumentum (.doc)', 'data:txt|Sima szöveg (.txt)', 'data:csv-table|Táblázatok → CSV'],
    txt:  ['data:pdf-doc|PDF dokumentum', 'data:from-b64|Base64 → eredeti fájl (dekódolás)']
  };

  const DOC_TARGETS = ['doc:html|HTML oldal', 'doc:md|Markdown', 'doc:txt|Sima szöveg (.txt)'];
  const EBOOK_TARGETS = ['ebook:txt|Sima szöveg (.txt)', 'ebook:html|HTML oldal'];
  const FONT_TARGETS = {
    ttf:   ['font:woff|WOFF webfont', 'font:css|CSS @font-face (base64)'],
    otf:   ['font:woff|WOFF webfont', 'font:css|CSS @font-face (base64)'],
    woff:  ['font:ttf|TTF/OTF betűtípus', 'font:css|CSS @font-face (base64)'],
    woff2: ['font:css|CSS @font-face (base64)']
  };

  const MEDIA_AUDIO = ['med:mp3|MP3 hang', 'med:wav|WAV hang', 'med:ogg|OGG hang', 'med:flac|FLAC hang', 'med:m4a|M4A (AAC) hang'];
  const MEDIA_VIDEO = ['med:mp4|MP4 videó (H.264)', 'med:webm|WebM videó', 'med:gif|Animált GIF', 'med:mp3|MP3 (csak a hang)', 'med:wav|WAV (csak a hang)'];

  function parse(list) {
    return list.map(function (s) {
      const i = s.indexOf('|');
      return T(s.slice(0, i), s.slice(i + 1));
    });
  }

  const UNIVERSAL = [
    T('any:zip', 'ZIP archívum'),
    T('any:gz', 'GZip tömörítés (.gz)'),
    T('any:b64', 'Base64 szöveg (.txt)'),
    T('any:dataurl', 'Data-URI (.txt)')
  ];

  /* → [{group, targets:[{id,label}]}] */
  KV.targetsFor = function (info) {
    const groups = [];
    if (info.category === 'image') {
      groups.push({ group: 'Kép', targets: IMG_TARGETS() });
      if (info.format === 'gif') {
        /* animated GIF → real video via ffmpeg */
        groups.push({ group: 'Animáció', targets: parse(['med:mp4|MP4 videó (kisebb fájl)', 'med:webm|WebM videó']) });
      }
    } else if (info.category === 'pdf') {
      groups.push({
        group: 'PDF', targets: [
          T('pdf:png', 'PNG képek (oldalanként)'),
          T('pdf:jpeg', 'JPG képek (oldalanként)'),
          T('pdf:txt', 'Szöveg kinyerése (.txt)'),
          T('pdf:extract', 'Kijelölt oldalak új PDF-be'),
          T('pdf:split', 'Oldalak külön PDF-ekbe (ZIP)')
        ]
      });
    } else if (info.category === 'data' && DATA_TARGETS[info.format]) {
      groups.push({ group: 'Adat', targets: parse(DATA_TARGETS[info.format]) });
    } else if (info.category === 'doc') {
      groups.push({ group: 'Dokumentum', targets: parse(DOC_TARGETS) });
    } else if (info.category === 'ebook') {
      groups.push({ group: 'E-könyv', targets: parse(EBOOK_TARGETS) });
    } else if (info.category === 'font' && FONT_TARGETS[info.format]) {
      groups.push({ group: 'Betűtípus', targets: parse(FONT_TARGETS[info.format]) });
    } else if (info.category === 'archive') {
      if (info.format === 'zip') {
        groups.push({
          group: 'Archívum', targets: [
            T('zip:extract', 'Kicsomagolás (minden fájl)'),
            T('zip:list', 'Tartalomjegyzék (.txt)')
          ]
        });
      } else if (info.format === 'tar') {
        groups.push({ group: 'Archívum', targets: [T('tar:extract', 'Kicsomagolás (minden fájl)')] });
      } else { /* gz / tgz */
        groups.push({ group: 'Archívum', targets: [T('gz:extract', 'Kibontás')] });
      }
    } else if (info.category === 'audio') {
      groups.push({ group: 'Hang', targets: parse(MEDIA_AUDIO) });
    } else if (info.category === 'video') {
      groups.push({ group: 'Videó', targets: parse(MEDIA_VIDEO).concat([T('med:frames', 'Képkockák (1/mp, ZIP)')]) });
    }
    groups.push({ group: 'Egyéb', targets: UNIVERSAL });
    return groups;
  };

  /* Sensible default target per detected type. */
  KV.defaultTarget = function (info) {
    switch (info.category) {
      case 'image':
        if (info.format === 'png') return 'img:jpeg';
        return 'img:png';
      case 'pdf': return 'pdf:png';
      case 'data':
        switch (info.format) {
          case 'csv': case 'tsv': return 'data:xlsx';
          case 'json': return 'data:yaml';
          case 'yaml': case 'xml': return 'data:json';
          case 'xlsx': case 'xls': case 'ods': return 'data:csv';
          case 'vcf': case 'ics': return 'data:csv';
          case 'md': return 'data:html-doc';
          case 'html': return 'data:md';
          default: return 'any:zip';
        }
      case 'doc': return 'doc:html';
      case 'ebook': return 'ebook:txt';
      case 'font': return info.format === 'woff' ? 'font:ttf'
        : (info.format === 'woff2' ? 'font:css' : 'font:woff');
      case 'archive':
        if (info.format === 'tar') return 'tar:extract';
        if (info.format === 'gz' || info.format === 'tgz') return 'gz:extract';
        return 'zip:extract';
      case 'audio': return info.format === 'mp3' ? 'med:wav' : 'med:mp3';
      case 'video': return info.format === 'mp4' ? 'med:gif' : 'med:mp4';
      default: return 'any:zip';
    }
  };

  /* Run one conversion. entry: {file, info}. Returns [{name, blob}]. */
  KV.run = async function (entry, targetId, opts, onProgress) {
    const file = entry.file, info = entry.info;
    const kind = targetId.split(':')[0];
    const target = targetId.slice(kind.length + 1);

    switch (kind) {
      case 'img': return KV.img.convert(file, info.format, target, opts);
      case 'pdf':
        if (target === 'txt') return KV.pdf.toText(file, opts);
        if (target === 'split') return KV.pdf.split(file, opts, onProgress);
        if (target === 'extract') return KV.pdf.extractPages(file, opts);
        return KV.pdf.toImages(file, target, opts, onProgress);
      case 'data': return KV.data.convert(file, info.format, target, opts);
      case 'doc': return KV.doc.convert(file, target);
      case 'ebook': return KV.ebook.convert(file, target);
      case 'font': return KV.font.convert(file, info.format, target);
      case 'zip':
        if (target === 'list') return KV.archive.list(file);
        return KV.archive.unzip(file);
      case 'tar': return KV.archive.untarFile(file);
      case 'gz': return KV.archive.gunzip(file);
      case 'med': return KV.media.convert(file, info.format, target, opts, onProgress);
      case 'any': {
        const base = KV.baseName(file.name);
        if (target === 'zip') return KV.archive.pack([file], base + '.zip');
        if (target === 'gz') return KV.archive.gzip(file);
        if (target === 'b64') {
          return [{ name: base + '.b64.txt', blob: KV.textBlob(await KV.data.fileToBase64(file)) }];
        }
        if (target === 'dataurl') {
          const b64 = await KV.data.fileToBase64(file);
          const mime = file.type || 'application/octet-stream';
          return [{ name: base + '.datauri.txt', blob: KV.textBlob('data:' + mime + ';base64,' + b64) }];
        }
        throw new Error('Ismeretlen cél: ' + targetId);
      }
      default:
        throw new Error('Ismeretlen cél: ' + targetId);
    }
  };
})();
