/* Round-3 smoke test — rotate/target-size, multi-size ICO, favicon pack,
 * text→PDF (Unicode), Word .doc, MD-table/SQL/XML outputs, VCF/ICS,
 * QR generator, theme toggle, drag reorder, trim parsing. */
const { chromium } = require('playwright-core');

const BASE = process.env.KONVERTER_URL || 'http://localhost:4189/';
const results = [];
function report(name, ok, extra) {
  results.push({ name, ok });
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (extra ? '  — ' + extra : ''));
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/opt/pw-browsers/chromium' });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') pageErrors.push('console: ' + m.text()); });
  await page.goto(BASE, { waitUntil: 'load' });

  /* fixtures */
  const pngB64 = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 32;
    const g = c.getContext('2d');
    g.fillStyle = '#cc1f1f'; g.fillRect(0, 0, 64, 32);
    return c.toDataURL('image/png').split(',')[1];
  });
  const noiseB64 = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 700; c.height = 700;
    const g = c.getContext('2d');
    const d = g.createImageData(700, 700);
    for (let i = 0; i < d.data.length; i++) d.data[i] = (i * 2654435761) % 255;
    g.putImageData(d, 0, 0);
    return c.toDataURL('image/png').split(',')[1];
  });
  const vcf = 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Kovács Anna\r\nTEL;TYPE=CELL:+36301234567\r\nEMAIL:anna@example.hu\r\nORG:Szabitrans;Iroda\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:3.0\r\nFN:Tóth Béla\r\nTEL:+36209876543\r\nEND:VCARD\r\n';
  const ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nSUMMARY:Projektmegbeszél\r\n és\r\nDTSTART:20260801T100000Z\r\nDTEND:20260801T110000Z\r\nLOCATION:Keszthely\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';

  const fixtures = [
    { name: 'kicsi.png', mimeType: 'image/png', buffer: Buffer.from(pngB64, 'base64') },
    { name: 'zaj.png', mimeType: 'image/png', buffer: Buffer.from(noiseB64, 'base64') },
    { name: 'adat.csv', mimeType: 'text/csv', buffer: Buffer.from('nev,kor\nAnna,30\nBéla,25\n') },
    { name: 'adat.json', mimeType: 'application/json', buffer: Buffer.from('{"gyoker":{"cim":"Teszt","ertek":42}}') },
    { name: 'jegyzet.md', mimeType: 'text/markdown', buffer: Buffer.from('# Szia\n\nEz **teszt**.\n') },
    { name: 'iras.txt', mimeType: 'text/plain', buffer: Buffer.from('Árvíztűrő tükörfúrógép — őŰúŐüö.\n\nMásodik bekezdés, hosszabb szöveggel, hogy a sortörés is működjön: ' + 'szó '.repeat(80) + '\n') },
    { name: 'nevjegyek.vcf', mimeType: 'text/vcard', buffer: Buffer.from(vcf) },
    { name: 'naptar.ics', mimeType: 'text/calendar', buffer: Buffer.from(ics) }
  ];
  await page.setInputFiles('#file-input', fixtures);
  await page.waitForFunction(n => document.querySelectorAll('.file-row select.target').length === n, fixtures.length);

  const labels = await page.$$eval('.file-row', els => els.map(li => ({
    name: li.querySelector('.fmeta strong').textContent,
    label: li.querySelector('.fmeta span').textContent
  })));
  const lab = n => (labels.find(l => l.name === n) || {}).label || '?';
  report('detect vcf', /vCard/.test(lab('nevjegyek.vcf')), lab('nevjegyek.vcf'));
  report('detect ics', /iCalendar/.test(lab('naptar.ics')), lab('naptar.ics'));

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
  const fetchSize = href => page.evaluate(async h => (await (await fetch(h)).blob()).size, href);
  const grabB64 = href => page.evaluate(async h => {
    const u8 = new Uint8Array(await (await fetch(h)).arrayBuffer());
    let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return btoa(s);
  }, href);

  await page.evaluate(() => { document.querySelector('.options').open = true; });

  /* rotate 90 — output dimensions must swap (64x32 → 32x64) */
  await page.selectOption('#opt-rotate', '90');
  let r = await convertRow('kicsi.png', 'img:png');
  let dims = { w: 0, h: 0 };
  if (r.ok) {
    dims = await page.evaluate(async h => {
      const bmp = await createImageBitmap(await (await fetch(h)).blob());
      return { w: bmp.width, h: bmp.height };
    }, r.outputs[0].href);
  }
  report('rotate 90 swaps dimensions', r.ok && dims.w === 32 && dims.h === 64, r.err || JSON.stringify(dims));
  await page.selectOption('#opt-rotate', '0');

  /* target size: noisy 700px image → jpg under 30 KB */
  await page.fill('#opt-targetkb', '30');
  r = await convertRow('zaj.png', 'img:jpeg');
  let size = r.ok ? await fetchSize(r.outputs[0].href) : 0;
  report('target size ≤ 30 KB', r.ok && size > 0 && size <= 30 * 1024, r.err || (size + ' B'));
  await page.fill('#opt-targetkb', '');

  /* multi-size ICO: count field == 3 for a 64px source */
  r = await convertRow('kicsi.png', 'img:ico');
  let icoCount = 0;
  if (r.ok) {
    const b64 = await grabB64(r.outputs[0].href);
    const buf = Buffer.from(b64, 'base64');
    icoCount = buf.readUInt16LE(4);
  }
  report('ico is multi-size (3 entries)', r.ok && icoCount === 3, r.err || ('count=' + icoCount));

  /* favicon pack tool */
  await page.click('#tool-favicon');
  await page.waitForSelector('.tool-result', { timeout: 30000 });
  const chips = await page.$$eval('.tool-result .out-chip', els => els.map(a => ({ text: a.textContent.trim(), href: a.getAttribute('href') })));
  const packChip = chips.find(c => /favicon-csomag\.zip/.test(c.text));
  let packNames = [];
  if (packChip) {
    packNames = await page.evaluate(async h => {
      await KV.need('fflate');
      const u8 = new Uint8Array(await (await fetch(h)).arrayBuffer());
      return Object.keys(fflate.unzipSync(u8));
    }, packChip.href);
  }
  report('favicon pack (7 files)', !!packChip && packNames.length === 7 &&
    packNames.includes('favicon.ico') && packNames.includes('icon-512.png') && packNames.includes('beillesztes.txt'),
    packNames.join());

  /* txt → PDF with Hungarian accents, then round-trip text extraction */
  r = await convertRow('iras.txt', 'data:pdf-doc');
  let pdfOk = r.ok && /iras\.pdf/.test((r.outputs[0] || {}).text || '');
  report('txt → pdf (embedded font)', pdfOk, r.err || '');
  if (pdfOk) {
    const b64 = await grabB64(r.outputs[0].href);
    await page.setInputFiles('#file-input', [{ name: 'vissza3.pdf', mimeType: 'application/pdf', buffer: Buffer.from(b64, 'base64') }]);
    await page.waitForFunction(() => {
      const li = [...document.querySelectorAll('.file-row')].find(l => l.querySelector('.fmeta strong').textContent === 'vissza3.pdf');
      return li && li.querySelector('select.target');
    });
    r = await convertRow('vissza3.pdf', 'pdf:txt');
    const text = r.ok ? await fetchText(r.outputs[0].href) : '';
    report('pdf text keeps accents (árvíztűrő)', r.ok && /Árvíztűrő/.test(text) && /őŰúŐüö/.test(text), r.err || text.slice(0, 80));
  } else {
    report('pdf text keeps accents (árvíztűrő)', false, 'skipped');
  }

  /* md → Word .doc */
  r = await convertRow('jegyzet.md', 'data:doc-word');
  let docOk = r.ok && /jegyzet\.doc/.test((r.outputs[0] || {}).text || '');
  if (docOk) docOk = /(Szia)/.test(await fetchText(r.outputs[0].href));
  report('md → word .doc', docOk, r.err || '');

  /* csv → markdown table + sql */
  r = await convertRow('adat.csv', 'data:md-table');
  let t = r.ok ? await fetchText(r.outputs[0].href) : '';
  report('csv → md table', r.ok && /\| nev \| kor \|/.test(t) && /\| Anna \| 30 \|/.test(t), r.err || t.slice(0, 60));
  r = await convertRow('adat.csv', 'data:sql');
  t = r.ok ? await fetchText(r.outputs[0].href) : '';
  report('csv → sql inserts', r.ok && /CREATE TABLE IF NOT EXISTS adat/.test(t) && /INSERT INTO adat \(nev, kor\) VALUES \('Anna', 30\);/.test(t), r.err || t.slice(0, 120));

  /* json → xml */
  r = await convertRow('adat.json', 'data:xml-out');
  t = r.ok ? await fetchText(r.outputs[0].href) : '';
  report('json → xml', r.ok && /<gyoker>/.test(t) && /<ertek>42<\/ertek>/.test(t), r.err || t.slice(0, 120));

  /* vcf → csv, ics → json */
  r = await convertRow('nevjegyek.vcf', 'data:csv');
  t = r.ok ? await fetchText(r.outputs[0].href) : '';
  report('vcf → csv', r.ok && /Kovács Anna/.test(t) && /\+36301234567/.test(t) && /Tóth Béla/.test(t), r.err || t.slice(0, 100));
  r = await convertRow('naptar.ics', 'data:json');
  t = r.ok ? await fetchText(r.outputs[0].href) : '';
  report('ics → json (folded line + date)', r.ok && /Projektmegbeszélés/.test(t) && /2026-08-01 10:00 UTC/.test(t) && /Keszthely/.test(t), r.err || t.slice(0, 150));

  /* QR generator */
  await page.fill('#qr-text', 'https://tardoscode.github.io/fileconverter/');
  await page.click('#qr-make');
  await page.waitForSelector('#qr-out .out-chip', { timeout: 30000 });
  const qrChips = await page.$$eval('#qr-out .out-chip', els => els.map(a => a.textContent.trim()));
  const qrPreview = await page.$('#qr-out img.qr-preview');
  report('qr png + svg + preview', qrChips.length === 2 && /qr-kod\.png/.test(qrChips[0]) && /qr-kod\.svg/.test(qrChips[1]) && !!qrPreview, qrChips.join());

  /* theme toggle cycle: auto → light → dark → auto */
  const themes = [];
  for (let i = 0; i < 3; i++) {
    await page.click('#theme-toggle');
    themes.push(await page.evaluate(() => document.documentElement.dataset.theme || 'auto'));
  }
  report('theme toggle cycles', themes[0] === 'light' && themes[1] === 'dark' && themes[2] === 'auto', themes.join('→'));

  /* drag reorder via synthetic HTML5 DnD events */
  const orderBefore = await page.$$eval('.file-row .fmeta strong', els => els.map(e => e.textContent));
  await page.evaluate(() => {
    const list = document.getElementById('file-list');
    const rows = list.querySelectorAll('.file-row');
    const src = rows[0], handle = src.querySelector('.drag-handle');
    const dt = new DataTransfer();
    handle.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    const last = rows[rows.length - 1];
    const r = last.getBoundingClientRect();
    list.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: dt, clientY: r.bottom + 5 }));
    list.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt }));
    handle.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
  });
  const orderAfter = await page.$$eval('.file-row .fmeta strong', els => els.map(e => e.textContent));
  const stateFirst = await page.evaluate(() => KV._app.state.entries[0].file.name);
  report('drag reorder (row + state)', orderAfter[orderAfter.length - 1] === orderBefore[0] && stateFirst === orderAfter[0],
    orderBefore[0] + ' → last: ' + orderAfter[orderAfter.length - 1] + ', state[0]=' + stateFirst);

  /* trim time parser */
  const times = await page.evaluate(() => [KV.media.parseTime('90'), KV.media.parseTime('1:30'), KV.media.parseTime('1:02:03'), KV.media.parseTime('')]);
  report('trim time parser', times[0] === 90 && times[1] === 90 && times[2] === 3723 && times[3] === null, JSON.stringify(times));

  const realErrors = pageErrors.filter(e => !/ffmpeg|jsdelivr|unpkg|Failed to load resource|ERR_TUNNEL|403/i.test(e));
  report('no unexpected page errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

  await browser.close();
  const failed = results.filter(x => !x.ok);
  console.log('\n==== ' + (results.length - failed.length) + '/' + results.length + ' PASS ====');
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
