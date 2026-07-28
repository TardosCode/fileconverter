/* Smoke test for the konverter webapp — drives the real UI in headless Chromium. */
const { chromium } = require('playwright-core');

const BASE = process.env.KONVERTER_URL || 'http://localhost:4189/';
const results = [];
function report(name, ok, extra) {
  results.push({ name, ok, extra: extra || '' });
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (extra ? '  — ' + extra : ''));
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/opt/pw-browsers/chromium' });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') pageErrors.push('console: ' + m.text()); });

  await page.goto(BASE, { waitUntil: 'load' });
  report('page loads', true);

  // --- generate a PNG fixture inside the page (canvas → dataURL → bytes) ---
  const pngB64 = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#cc1f1f'; ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#fff'; ctx.fillRect(16, 16, 32, 32);
    return c.toDataURL('image/png').split(',')[1];
  });

  // --- minimal WAV fixture (RIFF header + 1000 samples of silence) ---
  function wavFixture() {
    const n = 1000, buf = Buffer.alloc(44 + n * 2);
    buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
    buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
    buf.writeUInt16LE(1, 22); buf.writeUInt32LE(8000, 24); buf.writeUInt32LE(16000, 28);
    buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
    buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
    return buf;
  }

  const fixtures = [
    { name: 'kep.png', mimeType: 'image/png', buffer: Buffer.from(pngB64, 'base64') },
    { name: 'adat.csv', mimeType: 'text/csv', buffer: Buffer.from('nev;kor;varos\r\n"Kovács Anna";30;Keszthely\r\nBéla;25;Hévíz\r\n') },
    { name: 'adat.json', mimeType: 'application/json', buffer: Buffer.from('[{"a":1,"b":"x"},{"a":2,"b":"őű árvíztűrő"}]') },
    { name: 'jegyzet.md', mimeType: 'text/markdown', buffer: Buffer.from('# Cím\n\nEz **félkövér** és *dőlt*.\n\n- lista\n') },
    { name: 'beallitas.yaml', mimeType: 'text/yaml', buffer: Buffer.from('szerver:\n  port: 8080\n  nev: teszt\n') },
    { name: 'adat.xml', mimeType: 'text/xml', buffer: Buffer.from('<?xml version="1.0"?><gyoker><elem id="1">alma</elem><elem id="2">körte</elem></gyoker>') },
    { name: 'hang.wav', mimeType: 'audio/wav', buffer: wavFixture() }
  ];
  await page.setInputFiles('#file-input', fixtures);
  await page.waitForFunction(n => document.querySelectorAll('.file-row').length === n, fixtures.length);
  // wait until detection settles (every row has a select)
  await page.waitForFunction(n => document.querySelectorAll('.file-row select.target').length === n, fixtures.length);

  // --- check detected labels ---
  const labels = await page.$$eval('.file-row .fmeta span', els => els.map(e => e.textContent));
  report('detect png', /PNG kép/.test(labels[0]), labels[0]);
  report('detect csv', /CSV/.test(labels[1]), labels[1]);
  report('detect json', /JSON/.test(labels[2]), labels[2]);
  report('detect md', /Markdown/.test(labels[3]), labels[3]);
  report('detect yaml', /YAML/.test(labels[4]), labels[4]);
  report('detect xml', /XML/.test(labels[5]), labels[5]);
  report('detect wav', /WAV/.test(labels[6]), labels[6]);

  async function rowByName(name) {
    const handle = await page.evaluateHandle(nm => {
      return [...document.querySelectorAll('.file-row')]
        .find(li => li.querySelector('.fmeta strong').textContent === nm);
    }, name);
    return handle.asElement();
  }

  async function convertRow(name, targetId) {
    const row = await rowByName(name);
    if (targetId) await row.$eval('select.target', (s, t) => { s.value = t; s.dispatchEvent(new Event('change')); }, targetId);
    await (await row.$('.convert-one')).click();
    await page.waitForFunction(nm => {
      const li = [...document.querySelectorAll('.file-row')]
        .find(l => l.querySelector('.fmeta strong').textContent === nm);
      return li && (li.querySelector('.st-done') || li.querySelector('.st-err'));
    }, name, { timeout: 60000 });
    return page.evaluate(nm => {
      const li = [...document.querySelectorAll('.file-row')]
        .find(l => l.querySelector('.fmeta strong').textContent === nm);
      return {
        ok: !!li.querySelector('.st-done'),
        err: li.querySelector('.st-err') ? li.querySelector('.st-err').textContent : null,
        outputs: [...li.querySelectorAll('.out-chip')].map(a => ({ text: a.textContent.trim(), href: a.getAttribute('href') }))
      };
    }, name);
  }

  // --- single-file conversions across all modules ---
  let r = await convertRow('kep.png', 'img:jpeg');
  report('png → jpg', r.ok && r.outputs.length === 1 && /kep\.jpg/.test(r.outputs[0].text), r.err || r.outputs.map(o => o.text).join());
  r = await convertRow('kep.png', 'img:ico');
  report('png → ico', r.ok && /kep\.ico/.test((r.outputs[0] || {}).text || ''), r.err || '');
  r = await convertRow('kep.png', 'img:bmp');
  report('png → bmp', r.ok && /kep\.bmp/.test((r.outputs[0] || {}).text || ''), r.err || '');
  r = await convertRow('kep.png', 'img:webp');
  report('png → webp', r.ok, r.err || '');
  r = await convertRow('kep.png', 'img:pdf');
  report('png → pdf (pdf-lib)', r.ok && /kep\.pdf/.test((r.outputs[0] || {}).text || ''), r.err || '');

  r = await convertRow('adat.csv', 'data:xlsx');
  report('csv → xlsx (SheetJS)', r.ok && /adat\.xlsx/.test((r.outputs[0] || {}).text || ''), r.err || '');
  r = await convertRow('adat.csv', 'data:json');
  report('csv → json (; sniff)', r.ok, r.err || '');
  r = await convertRow('adat.json', 'data:yaml');
  report('json → yaml', r.ok && /adat\.yaml/.test((r.outputs[0] || {}).text || ''), r.err || '');
  r = await convertRow('adat.json', 'data:csv');
  report('json → csv', r.ok, r.err || '');
  r = await convertRow('jegyzet.md', 'data:html-doc');
  report('md → html (marked)', r.ok, r.err || '');
  r = await convertRow('beallitas.yaml', 'data:json');
  report('yaml → json', r.ok, r.err || '');
  r = await convertRow('adat.xml', 'data:json');
  report('xml → json', r.ok, r.err || '');
  r = await convertRow('adat.json', 'any:b64');
  report('any → base64', r.ok && /b64\.txt/.test((r.outputs[0] || {}).text || ''), r.err || '');

  // csv→json content check
  r = await convertRow('adat.csv', 'data:json');
  const jsonOut = await page.evaluate(async href => (await fetch(href)).text(), r.outputs[0].href);
  const parsed = JSON.parse(jsonOut);
  report('csv → json content', parsed.length === 2 && parsed[0].nev === 'Kovács Anna' && parsed[0].kor === 30, JSON.stringify(parsed[0]));

  // --- multi-file tools ---
  await page.click('#tool-imgpdf');
  await page.waitForSelector('.tool-result', { timeout: 30000 });
  let toolChips = await page.$$eval('.tool-result .out-chip', els => els.map(a => ({ text: a.textContent.trim(), href: a.getAttribute('href') })));
  report('images → single PDF tool', toolChips.some(c => /kepek\.pdf/.test(c.text)), toolChips.map(c => c.text).join());

  await page.click('#tool-zipall');
  await page.waitForFunction(() => document.querySelectorAll('.tool-result').length >= 2, null, { timeout: 30000 });
  toolChips = await page.$$eval('.tool-result .out-chip', els => els.map(a => ({ text: a.textContent.trim(), href: a.getAttribute('href') })));
  report('files → zip tool (fflate)', toolChips.some(c => /csomag\.zip/.test(c.text)), '');

  // --- round-trip: produced PDF back in as input → PDF→PNG + text + split needs 1 page so skip split ---
  async function grabB64(href) {
    return page.evaluate(async h => {
      const buf = await (await fetch(h)).arrayBuffer();
      const u8 = new Uint8Array(buf); let s = '';
      for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
      return btoa(s);
    }, href);
  }
  const pdfChip = toolChips.find(c => /kepek\.pdf/.test(c.text));
  await page.setInputFiles('#file-input', [{ name: 'vissza.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await grabB64(pdfChip.href), 'base64') }]);
  await page.waitForFunction(() => [...document.querySelectorAll('.file-row .fmeta strong')].some(e => e.textContent === 'vissza.pdf'));
  await page.waitForFunction(() => {
    const li = [...document.querySelectorAll('.file-row')].find(l => l.querySelector('.fmeta strong').textContent === 'vissza.pdf');
    return li && li.querySelector('select.target');
  });
  r = await convertRow('vissza.pdf', 'pdf:png');
  report('pdf → png (pdf.js render)', r.ok && /vissza-01\.png/.test((r.outputs[0] || {}).text || ''), r.err || JSON.stringify(r.outputs));
  r = await convertRow('vissza.pdf', 'pdf:txt');
  report('pdf → txt (pdf.js text)', r.ok, r.err || '');

  // zip round-trip: grab csomag.zip → re-add → extract
  const zipChip = toolChips.find(c => /csomag\.zip/.test(c.text));
  await page.setInputFiles('#file-input', [{ name: 'vissza.zip', mimeType: 'application/zip', buffer: Buffer.from(await grabB64(zipChip.href), 'base64') }]);
  await page.waitForFunction(() => {
    const li = [...document.querySelectorAll('.file-row')].find(l => l.querySelector('.fmeta strong').textContent === 'vissza.zip');
    return li && li.querySelector('select.target');
  });
  r = await convertRow('vissza.zip', 'zip:extract');
  report('zip → extract', r.ok && r.outputs.length >= 7, r.err || ('outputs: ' + r.outputs.length));

  // --- ffmpeg path: in this container the CDN is blocked → expect graceful error ---
  r = await convertRow('hang.wav', 'med:mp3');
  if (r.ok) report('wav → mp3 (ffmpeg)', true, 'CDN elérhető volt, valódi konverzió történt');
  else report('wav → mp3 graceful error', /motor|betölteni|ffmpeg/i.test(r.err || ''), r.err || '');

  // --- page errors? (ffmpeg fetch failures show up as console errors — filter those) ---
  const realErrors = pageErrors.filter(e =>
    !/ffmpeg|jsdelivr|unpkg|Failed to load resource|ERR_TUNNEL|403/i.test(e));
  report('no unexpected page errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

  await page.screenshot({ path: __dirname + '/konverter-screenshot.png', fullPage: true });

  await browser.close();
  const failed = results.filter(x => !x.ok);
  console.log('\n==== ' + (results.length - failed.length) + '/' + results.length + ' PASS ====');
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
