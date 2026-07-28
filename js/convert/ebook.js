/* Konverter — EPUB → text/HTML. An EPUB is a ZIP: META-INF/container.xml
 * names the OPF, whose manifest+spine give the chapter files in reading order. */
(function () {
  'use strict';
  KV.ebook = {};

  function parseXml(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('Sérült EPUB (érvénytelen XML).');
    return doc;
  }

  function dirOf(path) {
    const i = path.lastIndexOf('/');
    return i >= 0 ? path.slice(0, i + 1) : '';
  }

  function normalize(path) {
    const parts = [];
    path.split('/').forEach(function (p) {
      if (p === '..') parts.pop();
      else if (p && p !== '.') parts.push(p);
    });
    return parts.join('/');
  }

  async function readSpine(file) {
    await KV.need('fflate');
    const u8 = await KV.readU8(file);
    const entries = await new Promise(function (resolve, reject) {
      window.fflate.unzip(u8, function (err, data) {
        if (err) reject(new Error('Az EPUB-ot nem sikerült kibontani.'));
        else resolve(data);
      });
    });
    const dec = new TextDecoder('utf-8');
    const read = function (path) {
      const e = entries[path];
      if (!e) throw new Error('Hiányzó EPUB-fájl: ' + path);
      return dec.decode(e);
    };

    const container = parseXml(read('META-INF/container.xml'));
    const rootfile = container.querySelector('rootfile');
    if (!rootfile) throw new Error('Sérült EPUB (nincs rootfile).');
    const opfPath = rootfile.getAttribute('full-path');
    const opfDir = dirOf(opfPath);
    const opf = parseXml(read(opfPath));

    const hrefById = {};
    opf.querySelectorAll('manifest > item').forEach(function (item) {
      hrefById[item.getAttribute('id')] = item.getAttribute('href');
    });
    const chapters = [];
    opf.querySelectorAll('spine > itemref').forEach(function (ref) {
      const href = hrefById[ref.getAttribute('idref')];
      if (href) chapters.push(normalize(opfDir + decodeURIComponent(href)));
    });
    if (!chapters.length) throw new Error('Az EPUB gerince (spine) üres.');

    const titleEl = opf.querySelector('metadata > title, title');
    return {
      title: titleEl ? titleEl.textContent.trim() : KV.baseName(file.name),
      docs: chapters.map(function (path) {
        return { path: path, html: entries[path] ? dec.decode(entries[path]) : '' };
      })
    };
  }

  function docBody(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script,style,link,img,svg,video,audio').forEach(function (el) { el.remove(); });
    return doc.body;
  }

  KV.ebook.convert = async function (file, target) {
    const base = KV.baseName(file.name);
    const spine = await readSpine(file);

    if (target === 'txt') {
      const parts = spine.docs.map(function (d) {
        const body = docBody(d.html);
        return body ? (body.innerText || body.textContent || '').trim() : '';
      }).filter(Boolean);
      const text = spine.title + '\n\n' +
        parts.join('\n\n' + '─'.repeat(30) + '\n\n').replace(/\n{3,}/g, '\n\n') + '\n';
      return [{ name: base + '.txt', blob: KV.textBlob(text) }];
    }

    if (target === 'html') {
      const sections = spine.docs.map(function (d) {
        const body = docBody(d.html);
        return body ? '<section>\n' + body.innerHTML + '\n</section>' : '';
      }).filter(Boolean);
      const html = '<!DOCTYPE html>\n<html lang="hu">\n<head>\n<meta charset="utf-8">\n' +
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
        '<title>' + KV.escapeHtml(spine.title) + '</title>\n<style>\n' +
        'body{font-family:Georgia,serif;max-width:680px;margin:2rem auto;padding:0 1rem;line-height:1.7;color:#222}\n' +
        'section{margin-bottom:3rem;border-bottom:1px solid #ddd;padding-bottom:2rem}\n' +
        'h1,h2,h3{line-height:1.25}\n' +
        '</style>\n</head>\n<body>\n<h1>' + KV.escapeHtml(spine.title) + '</h1>\n' +
        sections.join('\n') + '\n</body>\n</html>\n';
      return [{ name: base + '.html', blob: KV.textBlob(html, 'text/html') }];
    }

    throw new Error('Ismeretlen e-könyv célformátum: ' + target);
  };
})();
