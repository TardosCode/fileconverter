/* Round-2 smoke test — new converters: TIFF, DOCX, EPUB, fonts, TAR/GZ,
 * PDF ranges, HTML tables, GIF video targets, thumbnails, service worker. */
const { chromium } = require('playwright-core');
const zlib = require('zlib');

const BASE = process.env.KONVERTER_URL || 'http://localhost:4189/';
const results = [];
function report(name, ok, extra) {
  results.push({ name, ok });
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (extra ? '  — ' + extra : ''));
}

/* ---- fixture builders (Node side) ---- */

function tiffFixture() {
  // Minimal uncompressed 4x4 RGB TIFF, little-endian
  const w = 4, h = 4;
  const pixels = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) { pixels[i * 3] = 204; pixels[i * 3 + 1] = 31; pixels[i * 3 + 2] = 31; }
  const ifdOffset = 8 + pixels.length;
  const entries = [
    [256, 3, 1, w], [257, 3, 1, h], [258, 3, 3, 0 /*fixed later*/], [259, 3, 1, 1],
    [262, 3, 1, 2], [273, 4, 1, 8], [277, 3, 1, 3], [278, 4, 1, h], [279, 4, 1, pixels.length]
  ];
  const bpsOffset = ifdOffset + 2 + entries.length * 12 + 4;
  entries[2][3] = bpsOffset;
  const buf = Buffer.alloc(bpsOffset + 6);
  buf.write('II', 0); buf.writeUInt16LE(42, 2); buf.writeUInt32LE(ifdOffset, 4);
  pixels.copy(buf, 8);
  buf.writeUInt16LE(entries.length, ifdOffset);
  entries.forEach(([tag, type, count, value], i) => {
    const o = ifdOffset + 2 + i * 12;
    buf.writeUInt16LE(tag, o); buf.writeUInt16LE(type, o + 2); buf.writeUInt32LE(count, o + 4);
    if (type === 3 && count === 1) buf.writeUInt16LE(value, o + 8);
    else buf.writeUInt32LE(value, o + 8);
  });
  buf.writeUInt32LE(0, ifdOffset + 2 + entries.length * 12);
  buf.writeUInt16LE(8, bpsOffset); buf.writeUInt16LE(8, bpsOffset + 2); buf.writeUInt16LE(8, bpsOffset + 4);
  return buf;
}

function tarFixture() {
  // two small files in a ustar tar
  function entry(name, content) {
    const data = Buffer.from(content);
    const head = Buffer.alloc(512);
    head.write(name, 0);
    head.write('0000644\0', 100); head.write('0000000\0', 108); head.write('0000000\0', 116);
    head.write(data.length.toString(8).padStart(11, '0') + '\0', 124);
    head.write('00000000000\0', 136);
    head.write('        ', 148);           // checksum placeholder = spaces
    head.write('0', 156);
    head.write('ustar', 257); head.write('00', 263);
    let sum = 0;
    for (const b of head) sum += b;
    head.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    const padded = Buffer.alloc(Math.ceil(data.length / 512) * 512);
    data.copy(padded);
    return Buffer.concat([head, padded]);
  }
  return Buffer.concat([
    entry('elso.txt', 'Helló tar!'),
    entry('mappa/masodik.txt', 'Második fájl.'),
    Buffer.alloc(1024)
  ]);
}

function sfntFixture() {
  // Minimal structurally-valid sfnt: 1 table 'test' with 16 bytes
  const data = Buffer.from('0123456789abcdef');
  const buf = Buffer.alloc(12 + 16 + 16);
  buf.writeUInt32BE(0x00010000, 0);
  buf.writeUInt16BE(1, 4);                          // numTables
  buf.writeUInt16BE(16, 6); buf.writeUInt16BE(0, 8); buf.writeUInt16BE(0, 10);
  buf.write('test', 12);
  buf.writeUInt32BE(0xDEADBEEF, 16);                // checksum
  buf.writeUInt32BE(28, 20);                        // offset
  buf.writeUInt32BE(16, 24);                        // length
  data.copy(buf, 28);
  return buf;
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/opt/pw-browsers/chromium' });
  const context = await browser.newContext();
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') pageErrors.push('console: ' + m.text()); });

  await page.goto(BASE, { waitUntil: 'load' });

  /* build DOCX + EPUB zips inside the page with fflate */
  const zipsB64 = await page.evaluate(async () => {
    await KV.need('fflate');
    const enc = s => new TextEncoder().encode(s);
    const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
    const docx = fflate.zipSync({
      '[Content_Types].xml': enc('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
      '_rels/.rels': enc('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
      'word/document.xml': enc('<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Szia Word</w:t></w:r></w:p><w:p><w:r><w:t>Ez egy bekezdés árvíztűrő szöveggel.</w:t></w:r></w:p></w:body></w:document>')
    });
    const epub = fflate.zipSync({
      'mimetype': enc('application/epub+zip'),
      'META-INF/container.xml': enc('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
      'OEBPS/content.opf': enc('<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Teszt könyv</dc:title></metadata><manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>'),
      'OEBPS/ch1.xhtml': enc('<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Első fejezet</h1><p>Kezdet.</p></body></html>'),
      'OEBPS/ch2.xhtml': enc('<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Második fejezet</h1><p>Vége.</p></body></html>')
    });
    return { docx: b64(docx), epub: b64(epub) };
  });

  const fixtures = [
    { name: 'kep.tiff', mimeType: 'image/tiff', buffer: tiffFixture() },
    { name: 'irat.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(zipsB64.docx, 'base64') },
    { name: 'konyv.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(zipsB64.epub, 'base64') },
    { name: 'csomag.tar', mimeType: 'application/x-tar', buffer: tarFixture() },
    { name: 'archiv.tar.gz', mimeType: 'application/gzip', buffer: zlib.gzipSync(tarFixture()) },
    { name: 'szoveg.txt.gz', mimeType: 'application/gzip', buffer: zlib.gzipSync(Buffer.from('gzip tartalom')) },
    { name: 'betu.ttf', mimeType: 'font/ttf', buffer: sfntFixture() },
    { name: 'oldal.html', mimeType: 'text/html', buffer: Buffer.from('<html><body><h1>Cím</h1><table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table></body></html>') },
    { name: 'anim.gif', mimeType: 'image/gif', buffer: Buffer.from('R0lGODlhAQABAIAAAMwfHwAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64') }
  ];
  await page.setInputFiles('#file-input', fixtures);
  await page.waitForFunction(n => document.querySelectorAll('.file-row select.target').length === n, fixtures.length);

  const labels = await page.$$eval('.file-row', els => els.map(li => ({
    name: li.querySelector('.fmeta strong').textContent,
    label: li.querySelector('.fmeta span').textContent
  })));
  const lab = n => (labels.find(l => l.name === n) || {}).label || '?';
  report('detect tiff', /TIFF/.test(lab('kep.tiff')), lab('kep.tiff'));
  report('detect docx', /Word/.test(lab('irat.docx')), lab('irat.docx'));
  report('detect epub', /EPUB/.test(lab('konyv.epub')), lab('konyv.epub'));
  report('detect tar', /TAR archívum/.test(lab('csomag.tar')), lab('csomag.tar'));
  report('detect tar.gz', /TAR\.GZ/.test(lab('archiv.tar.gz')), lab('archiv.tar.gz'));
  report('detect gz', /GZip/.test(lab('szoveg.txt.gz')), lab('szoveg.txt.gz'));
  report('detect ttf', /TrueType/.test(lab('betu.ttf')), lab('betu.ttf'));

  async function convertRow(name, targetId) {
    await page.evaluate(({ nm, t }) => {
      const li = [...document.querySelectorAll('.file-row')].find(l => l.querySelector('.fmeta strong').textContent === nm);
      const s = li.querySelector('select.target');
      if (t) { s.value = t; s.dispatchEvent(new Event('change')); }
      li.querySelector('.convert-one').click();
    }, { nm: name, t: targetId });
    await page.waitForFunction(nm => {
      const li = [...document.querySelectorAll('.file-row')].find(l => l.querySelector('.fmeta strong').textContent === nm);
      return li && (li.querySelector('.st-done') || li.querySelector('.st-err'));
    }, name, { timeout: 60000 });
    return page.evaluate(nm => {
      const li = [...document.querySelectorAll('.file-row')].find(l => l.querySelector('.fmeta strong').textContent === nm);
      return {
        ok: !!li.querySelector('.st-done'),
        err: li.querySelector('.st-err') ? li.querySelector('.st-err').textContent : null,
        outputs: [...li.querySelectorAll('.out-chip')].map(a => ({ text: a.textContent.trim(), href: a.getAttribute('href') }))
      };
    }, name);
  }
  const fetchText = href => page.evaluate(async h => (await fetch(h)).text(), href);

  let r = await convertRow('kep.tiff', 'img:png');
  report('tiff → png (UTIF)', r.ok && /kep\.png/.test((r.outputs[0] || {}).text || ''), r.err || '');

  r = await convertRow('irat.docx', 'doc:html');
  let ok = r.ok;
  if (ok) { const t = await fetchText(r.outputs[0].href); ok = /Szia Word/.test(t) && /árvíztűrő/.test(t); }
  report('docx → html (mammoth)', ok, r.err || '');
  r = await convertRow('irat.docx', 'doc:md');
  report('docx → md', r.ok, r.err || '');

  r = await convertRow('konyv.epub', 'ebook:txt');
  ok = r.ok;
  if (ok) { const t = await fetchText(r.outputs[0].href); ok = /Első fejezet/.test(t) && /Vége\./.test(t) && t.indexOf('Első') < t.indexOf('Második'); }
  report('epub → txt (spine order)', ok, r.err || '');
  r = await convertRow('konyv.epub', 'ebook:html');
  report('epub → html', r.ok, r.err || '');

  r = await convertRow('csomag.tar', 'tar:extract');
  report('tar → extract', r.ok && r.outputs.length === 2 && r.outputs.some(o => /mappa__masodik\.txt/.test(o.text)), r.err || JSON.stringify(r.outputs));
  r = await convertRow('archiv.tar.gz', 'gz:extract');
  report('tar.gz → extract', r.ok && r.outputs.length === 2, r.err || '');
  r = await convertRow('szoveg.txt.gz', 'gz:extract');
  ok = r.ok && /szoveg\.txt/.test((r.outputs[0] || {}).text || '');
  if (ok) ok = (await fetchText(r.outputs[0].href)) === 'gzip tartalom';
  report('gz → original (content)', ok, r.err || '');
  r = await convertRow('oldal.html', 'any:gz');
  report('any → gz', r.ok && /oldal\.html\.gz/.test((r.outputs[0] || {}).text || ''), r.err || '');

  // font round-trip: ttf → woff, re-add, woff → ttf
  r = await convertRow('betu.ttf', 'font:woff');
  report('ttf → woff', r.ok && /betu\.woff/.test((r.outputs[0] || {}).text || ''), r.err || '');
  const woffB64 = await page.evaluate(async h => {
    const u8 = new Uint8Array(await (await fetch(h)).arrayBuffer());
    let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return btoa(s);
  }, r.outputs[0].href);
  await page.setInputFiles('#file-input', [{ name: 'vissza.woff', mimeType: 'font/woff', buffer: Buffer.from(woffB64, 'base64') }]);
  await page.waitForFunction(() => {
    const li = [...document.querySelectorAll('.file-row')].find(l => l.querySelector('.fmeta strong').textContent === 'vissza.woff');
    return li && li.querySelector('select.target');
  });
  r = await convertRow('vissza.woff', 'font:ttf');
  ok = r.ok && /vissza\.ttf/.test((r.outputs[0] || {}).text || '');
  if (ok) {
    const ttfB64 = await page.evaluate(async h => {
      const u8 = new Uint8Array(await (await fetch(h)).arrayBuffer());
      let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
      return btoa(s);
    }, r.outputs[0].href);
    ok = Buffer.from(ttfB64, 'base64').equals(sfntFixture());
  }
  report('woff → ttf (byte-identical round-trip)', ok, r.err || '');
  r = await convertRow('betu.ttf', 'font:css');
  ok = r.ok && /@font-face/.test(await fetchText(r.outputs[0].href));
  report('ttf → @font-face css', ok, r.err || '');

  r = await convertRow('oldal.html', 'data:csv-table');
  ok = r.ok;
  if (ok) { const t = await fetchText(r.outputs[0].href); ok = /a,b/.test(t) && /1,2/.test(t); }
  report('html table → csv', ok, r.err || '');

  // GIF gets video targets
  const gifTargets = await page.evaluate(() => {
    const li = [...document.querySelectorAll('.file-row')].find(l => l.querySelector('.fmeta strong').textContent === 'anim.gif');
    return [...li.querySelectorAll('option')].map(o => o.value);
  });
  report('gif has med:mp4 target', gifTargets.includes('med:mp4') && gifTargets.includes('img:png'), gifTargets.join());

  // thumbnails present for the gif image row
  const hasThumb = await page.evaluate(() => {
    const li = [...document.querySelectorAll('.file-row')].find(l => l.querySelector('.fmeta strong').textContent === 'anim.gif');
    return !!li.querySelector('img.fthumb');
  });
  report('image row shows thumbnail', hasThumb);

  // multi-page PDF: 2 images → 1 PDF (tool), re-add, pdf:extract range "2"
  const pngB64 = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 32; c.height = 32;
    c.getContext('2d').fillRect(0, 0, 32, 32);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.setInputFiles('#file-input', [
    { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(pngB64, 'base64') },
    { name: 'b.png', mimeType: 'image/png', buffer: Buffer.from(pngB64, 'base64') }
  ]);
  await page.waitForFunction(() => [...document.querySelectorAll('.file-row .fmeta strong')].filter(e => /^(a|b)\.png$/.test(e.textContent)).length === 2);
  await page.click('#tool-imgpdf');
  await page.waitForSelector('.tool-result', { timeout: 30000 });
  const chips = await page.$$eval('.tool-result .out-chip', els => els.map(a => ({ text: a.textContent.trim(), href: a.getAttribute('href') })));
  const pdfChip = chips.find(c => /kepek\.pdf/.test(c.text));
  const pdfB64 = await page.evaluate(async h => {
    const u8 = new Uint8Array(await (await fetch(h)).arrayBuffer());
    let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return btoa(s);
  }, pdfChip.href);
  await page.setInputFiles('#file-input', [{ name: 'ketoldalas.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdfB64, 'base64') }]);
  await page.waitForFunction(() => {
    const li = [...document.querySelectorAll('.file-row')].find(l => l.querySelector('.fmeta strong').textContent === 'ketoldalas.pdf');
    return li && li.querySelector('select.target');
  });
  await page.evaluate(() => { document.querySelector('.options').open = true; });
  await page.fill('#opt-pdfpages', '2');
  r = await convertRow('ketoldalas.pdf', 'pdf:extract');
  report('pdf extract page 2 → 1-page pdf', r.ok && /ketoldalas-1oldal\.pdf/.test((r.outputs[0] || {}).text || ''), r.err || JSON.stringify(r.outputs));
  r = await convertRow('ketoldalas.pdf', 'pdf:png');
  report('pdf → png honours range (single png)', r.ok && r.outputs.length === 1 && /ketoldalas-02\.png/.test(r.outputs[0].text), r.err || JSON.stringify(r.outputs));
  await page.fill('#opt-pdfpages', '');
  r = await convertRow('ketoldalas.pdf', 'pdf:split');
  report('pdf split → zip', r.ok && /oldalak\.zip/.test((r.outputs[0] || {}).text || ''), r.err || '');

  // service worker registered?
  const swState = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'unsupported';
    const reg = await navigator.serviceWorker.getRegistration();
    return reg ? 'registered' : 'none';
  });
  report('service worker registered', swState === 'registered', swState);

  const realErrors = pageErrors.filter(e => !/ffmpeg|jsdelivr|unpkg|Failed to load resource|ERR_TUNNEL|403/i.test(e));
  report('no unexpected page errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

  await page.screenshot({ path: __dirname + '/konverter-screenshot-2.png', fullPage: true });
  await browser.close();
  const failed = results.filter(x => !x.ok);
  console.log('\n==== ' + (results.length - failed.length) + '/' + results.length + ' PASS ====');
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
