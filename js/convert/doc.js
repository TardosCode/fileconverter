/* Konverter — Word (DOCX) → HTML / Markdown / text via mammoth.js. */
(function () {
  'use strict';
  KV.doc = {};

  async function docxToHtml(file) {
    await KV.need('mammoth');
    const result = await window.mammoth.convertToHtml({ arrayBuffer: await KV.readBuf(file) });
    return result.value || '';
  }

  KV.doc.convert = async function (file, target) {
    const base = KV.baseName(file.name);
    const html = await docxToHtml(file);
    if (!html.trim()) throw new Error('A dokumentumból nem sikerült tartalmat kinyerni (üres vagy nem támogatott DOCX?).');

    if (target === 'html') {
      const doc = '<!DOCTYPE html>\n<html lang="hu">\n<head>\n<meta charset="utf-8">\n' +
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
        '<title>' + KV.escapeHtml(base) + '</title>\n<style>\n' +
        'body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;max-width:820px;' +
        'margin:2rem auto;padding:0 1rem;line-height:1.65;color:#222}\n' +
        'table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:.35rem .6rem}\n' +
        'img{max-width:100%}\n</style>\n</head>\n<body>\n' + html + '\n</body>\n</html>\n';
      return [{ name: base + '.html', blob: KV.textBlob(doc, 'text/html') }];
    }
    if (target === 'md') {
      await KV.need('turndown');
      const td = new window.TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
      return [{ name: base + '.md', blob: KV.textBlob(td.turndown(html), 'text/markdown') }];
    }
    if (target === 'txt') {
      const dom = new DOMParser().parseFromString(html, 'text/html');
      const text = dom.body ? (dom.body.innerText || dom.body.textContent || '') : '';
      return [{ name: base + '.txt', blob: KV.textBlob(text.replace(/\n{3,}/g, '\n\n').trim() + '\n') }];
    }
    throw new Error('Ismeretlen dokumentum-célformátum: ' + target);
  };
})();
