/* Konverter — UI wiring: dropzone, file list, options, tools, results. */
(function () {
  'use strict';

  const state = { entries: [] };
  const $ = function (sel) { return document.querySelector(sel); };

  const els = {
    dropzone: $('#dropzone'),
    fileInput: $('#file-input'),
    list: $('#file-list'),
    listWrap: $('#list-wrap'),
    convertAll: $('#convert-all'),
    clearAll: $('#clear-all'),
    zipAll: $('#zip-all'),
    tools: $('#tools'),
    toolOut: $('#tool-outputs'),
    toolOutWrap: $('#tool-out-wrap')
  };

  function categoryTile(category) {
    const cat = category || 'unknown';
    return '<span class="ficon cat-' + cat + '" aria-hidden="true">' +
      KV.icon(KV.catIcon[cat] || 'box', 20) + '</span>';
  }

  /* ---------- options ---------- */

  function currentOpts() {
    return {
      quality: parseFloat($('#opt-quality').value),
      maxDim: parseInt($('#opt-maxdim').value, 10) || 0,
      jpgBg: $('#opt-bg').value,
      pdfScale: parseFloat($('#opt-pdfscale').value),
      pdfPages: $('#opt-pdfpages').value.trim(),
      audioKbps: parseInt($('#opt-kbps').value, 10),
      gifFps: parseInt($('#opt-giffps').value, 10) || 10,
      gifWidth: parseInt($('#opt-gifwidth').value, 10) || 480,
      csvDelim: $('#opt-delim').value === 'tab' ? '\t' : $('#opt-delim').value,
      rotate: parseInt($('#opt-rotate').value, 10) || 0,
      flip: $('#opt-flip').checked,
      targetKB: parseInt($('#opt-targetkb').value, 10) || 0,
      trimStart: $('#opt-trimstart').value,
      trimEnd: $('#opt-trimend').value,
      vHeight: $('#opt-vheight').value
    };
  }

  $('#opt-quality').addEventListener('input', function () {
    $('#opt-quality-val').textContent = Math.round(this.value * 100) + '%';
  });

  /* ---------- add files ---------- */

  const THUMB_FORMATS = { png: 1, jpeg: 1, webp: 1, gif: 1, bmp: 1, svg: 1, avif: 1, ico: 1 };

  async function addFiles(fileList) {
    const files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    for (const file of files) {
      const entry = {
        id: KV.uid(), file: file, info: null, thumb: null,
        targetId: null, status: 'detect', outputs: [], error: null
      };
      state.entries.push(entry);
      renderEntry(entry);
      try {
        entry.info = await KV.detect(file);
        entry.targetId = KV.defaultTarget(entry.info);
        entry.status = 'ready';
      } catch (e) {
        entry.info = { category: 'unknown', format: 'unknown', label: 'Ismeretlen fájl' };
        entry.targetId = 'any:zip';
        entry.status = 'ready';
      }
      /* inline thumbnail for natively decodable images */
      if (entry.info.category === 'image' && THUMB_FORMATS[entry.info.format]) {
        entry.thumb = URL.createObjectURL(file);
      }
      renderEntry(entry);
    }
    refreshChrome();
  }

  /* ---------- render ---------- */

  function targetSelectHtml(entry) {
    const groups = KV.targetsFor(entry.info);
    let html = '<select class="target" aria-label="Célformátum">';
    groups.forEach(function (g) {
      html += '<optgroup label="' + KV.escapeHtml(g.group) + '">';
      g.targets.forEach(function (t) {
        const sel = t.id === entry.targetId ? ' selected' : '';
        html += '<option value="' + t.id + '"' + sel + '>' + KV.escapeHtml(t.label) + '</option>';
      });
      html += '</optgroup>';
    });
    return html + '</select>';
  }

  function outputChips(outputs) {
    return outputs.map(function (o) {
      return '<a class="out-chip" href="' + o.url + '" download="' + KV.escapeHtml(o.name) + '">' +
        KV.icon('download', 14) +
        '<span class="chip-name">' + KV.escapeHtml(o.name) + '</span>' +
        '<span class="chip-size">(' + KV.fmtBytes(o.blob.size) + ')</span></a>';
    }).join('');
  }

  function renderEntry(entry) {
    let li = document.getElementById(entry.id);
    if (!li) {
      li = document.createElement('li');
      li.id = entry.id;
      li.className = 'file-row';
      els.list.appendChild(li);
    }
    let statusHtml = '';
    if (entry.status === 'detect') statusHtml = '<span class="st st-work"><span class="spin"></span>Felismerés…</span>';
    else if (entry.status === 'working') statusHtml = '<span class="st st-work"><span class="spin"></span>Konvertálás… <b class="pct"></b></span>';
    else if (entry.status === 'done') statusHtml = '<span class="st st-done">' + KV.icon('check', 14) + 'Kész</span>';
    else if (entry.status === 'error') statusHtml = '<span class="st st-err">' + KV.escapeHtml(entry.error || 'Hiba') + '</span>';

    li.innerHTML =
      '<div class="row-main">' +
        '<span class="drag-handle" draggable="true" title="Sorrend módosítása húzással">' + KV.icon('grip', 16) + '</span>' +
        (entry.thumb
          ? '<img class="fthumb" src="' + entry.thumb + '" alt="" loading="lazy">'
          : categoryTile(entry.info && entry.info.category)) +
        '<div class="fmeta"><strong>' + KV.escapeHtml(entry.file.name) + '</strong>' +
          '<span>' + KV.fmtBytes(entry.file.size) +
          (entry.info ? ' · ' + KV.escapeHtml(entry.info.label) : '') + '</span></div>' +
        '<div class="row-ctl">' +
          (entry.info ? targetSelectHtml(entry) : '') +
          '<button class="btn btn-primary btn-small convert-one" type="button"' +
            (entry.status === 'working' || entry.status === 'detect' ? ' disabled' : '') + '>Konvertálás</button>' +
          '<button class="row-remove" type="button" title="Eltávolítás" aria-label="Eltávolítás">' + KV.icon('x', 16) + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="row-status">' + statusHtml + '</div>' +
      '<div class="row-outputs">' + outputChips(entry.outputs) + '</div>';

    const sel = li.querySelector('select.target');
    if (sel) sel.addEventListener('change', function () { entry.targetId = this.value; });
    li.querySelector('.convert-one').addEventListener('click', function () { convertEntry(entry); });
    li.querySelector('.row-remove').addEventListener('click', function () {
      entry.outputs.forEach(function (o) { URL.revokeObjectURL(o.url); });
      if (entry.thumb) URL.revokeObjectURL(entry.thumb);
      state.entries = state.entries.filter(function (e) { return e !== entry; });
      li.remove();
      refreshChrome();
    });
    const handle = li.querySelector('.drag-handle');
    handle.addEventListener('dragstart', function (e) {
      li.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', entry.id);
      if (e.dataTransfer.setDragImage) e.dataTransfer.setDragImage(li, 20, 20);
    });
    handle.addEventListener('dragend', function () {
      li.classList.remove('dragging');
      syncOrder();
    });
  }

  /* keep state.entries in the same order as the DOM after a drag */
  function syncOrder() {
    const order = Array.prototype.map.call(els.list.children, function (li) { return li.id; });
    state.entries.sort(function (a, b) { return order.indexOf(a.id) - order.indexOf(b.id); });
  }

  function refreshChrome() {
    const n = state.entries.length;
    els.listWrap.hidden = n === 0;
    els.tools.hidden = n === 0;
    const anyOut = state.entries.some(function (e) { return e.outputs.length; });
    els.zipAll.hidden = !anyOut;
    const imgs = state.entries.filter(function (e) { return e.info && e.info.category === 'image' && e.info.format !== 'tiff'; }).length;
    const pdfs = state.entries.filter(function (e) { return e.info && e.info.category === 'pdf'; }).length;
    $('#tool-imgpdf').disabled = imgs < 1;
    $('#tool-imgpdf .cnt').textContent = imgs ? imgs + ' kép' : 'nincs kép';
    $('#tool-mergepdf').disabled = pdfs < 2;
    $('#tool-mergepdf .cnt').textContent = pdfs ? pdfs + ' PDF' : 'legalább 2 PDF kell';
    $('#tool-zipall').disabled = n < 1;
    $('#tool-favicon').disabled = imgs < 1;
    $('#tool-favicon .cnt').textContent = imgs ? 'a lista első képéből' : 'nincs kép';
    $('#tool-zipall .cnt').textContent = n + ' fájl';
  }

  /* ---------- convert ---------- */

  async function convertEntry(entry) {
    if (!entry.info || entry.status === 'working') return;
    entry.outputs.forEach(function (o) { URL.revokeObjectURL(o.url); });
    entry.outputs = [];
    entry.status = 'working';
    entry.error = null;
    renderEntry(entry);
    const li = document.getElementById(entry.id);
    const pct = li.querySelector('.pct');
    try {
      const outs = await KV.run(entry, entry.targetId, currentOpts(), function (p) {
        if (pct) pct.textContent = Math.round(Math.min(1, Math.max(0, p)) * 100) + '%';
      });
      entry.outputs = outs.map(function (o) {
        return { name: o.name, blob: o.blob, url: URL.createObjectURL(o.blob) };
      });
      entry.status = 'done';
    } catch (e) {
      console.error(e);
      entry.status = 'error';
      entry.error = e && e.message ? e.message : 'Ismeretlen hiba történt.';
    }
    renderEntry(entry);
    refreshChrome();
  }

  els.convertAll.addEventListener('click', async function () {
    const todo = state.entries.slice().filter(function (e) { return e.status !== 'working'; });
    els.convertAll.disabled = true;
    try {
      let done = 0;
      for (const entry of todo) {
        els.convertAll.textContent = 'Konvertálás… (' + (++done) + '/' + todo.length + ')';
        await convertEntry(entry);
      }
    } finally {
      els.convertAll.textContent = 'Összes konvertálása';
      els.convertAll.disabled = false;
    }
  });

  els.clearAll.addEventListener('click', function () {
    state.entries.forEach(function (e) {
      e.outputs.forEach(function (o) { URL.revokeObjectURL(o.url); });
      if (e.thumb) URL.revokeObjectURL(e.thumb);
    });
    state.entries = [];
    els.list.innerHTML = '';
    refreshChrome();
  });

  els.zipAll.addEventListener('click', async function () {
    const outs = [];
    state.entries.forEach(function (e) { outs.push.apply(outs, e.outputs); });
    if (!outs.length) return;
    els.zipAll.disabled = true;
    try {
      const entries = [];
      const used = {};
      for (const o of outs) {
        let name = o.name;
        let k = 2;
        while (used[name]) { name = KV.baseName(o.name) + '-' + (k++) + '.' + KV.extOf(o.name); }
        used[name] = true;
        entries.push({ name: name, u8: new Uint8Array(await o.blob.arrayBuffer()) });
      }
      const blob = await KV.data.zipOf(entries);
      triggerDownload('konvertalt-fajlok.zip', blob);
    } finally {
      els.zipAll.disabled = false;
    }
  });

  function triggerDownload(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  /* ---------- tools (multi-file) ---------- */

  function addToolOutputs(label, outs) {
    els.toolOutWrap.hidden = false;
    const div = document.createElement('div');
    div.className = 'tool-result';
    const withUrls = outs.map(function (o) {
      return { name: o.name, blob: o.blob, url: URL.createObjectURL(o.blob) };
    });
    div.innerHTML = '<span class="tool-result-label">' + KV.escapeHtml(label) + '</span>' + outputChips(withUrls);
    els.toolOut.appendChild(div);
  }

  async function runTool(btn, label, fn) {
    const old = btn.querySelector('.cnt').textContent;
    btn.disabled = true;
    btn.querySelector('.cnt').textContent = 'dolgozom…';
    try {
      const outs = await fn();
      addToolOutputs(label, outs);
    } catch (e) {
      console.error(e);
      alert('Hiba: ' + (e && e.message ? e.message : e));
    } finally {
      btn.querySelector('.cnt').textContent = old;
      btn.disabled = false;
      refreshChrome();
    }
  }

  $('#tool-imgpdf').addEventListener('click', function () {
    const imgs = state.entries.filter(function (e) { return e.info && e.info.category === 'image' && e.info.format !== 'tiff'; });
    runTool(this, 'Képek → egy PDF', function () {
      return KV.pdf.imagesToPdf(imgs, currentOpts());
    });
  });

  $('#tool-mergepdf').addEventListener('click', function () {
    const pdfs = state.entries
      .filter(function (e) { return e.info && e.info.category === 'pdf'; })
      .map(function (e) { return e.file; });
    runTool(this, 'PDF-ek összefűzése', function () { return KV.pdf.merge(pdfs); });
  });

  $('#tool-zipall').addEventListener('click', function () {
    const files = state.entries.map(function (e) { return e.file; });
    runTool(this, 'Minden fájl → ZIP', function () { return KV.archive.pack(files, 'csomag.zip'); });
  });

  $('#tool-favicon').addEventListener('click', function () {
    const img = state.entries.find(function (e) { return e.info && e.info.category === 'image' && e.info.format !== 'tiff'; }) ||
                state.entries.find(function (e) { return e.info && e.info.category === 'image'; });
    if (!img) return;
    runTool(this, 'Favicon-csomag (' + img.file.name + ')', function () {
      return KV.img.faviconPack(img);
    });
  });

  /* ---------- QR generator ---------- */

  async function makeQr() {
    const text = $('#qr-text').value.trim();
    const out = $('#qr-out');
    if (!text) { $('#qr-text').focus(); return; }
    const btn = $('#qr-make');
    btn.disabled = true;
    try {
      await KV.need('qrcode');
      if (window.qrcode.stringToBytesFuncs && window.qrcode.stringToBytesFuncs['UTF-8']) {
        window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs['UTF-8'];
      }
      const qr = window.qrcode(0, 'M');
      qr.addData(text, 'Byte');
      qr.make();
      const count = qr.getModuleCount();
      const size = parseInt($('#qr-size').value, 10) || 512;
      const cell = Math.max(2, Math.floor(size / (count + 8)));
      const dim = (count + 8) * cell;
      const canvas = document.createElement('canvas');
      canvas.width = dim; canvas.height = dim;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, dim, dim);
      ctx.fillStyle = '#000';
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) ctx.fillRect((c + 4) * cell, (r + 4) * cell, cell, cell);
        }
      }
      const png = await KV.canvasToBlob(canvas, 'image/png');
      const svg = qr.createSvgTag({ cellSize: 8, margin: 32, scalable: true });
      const outputs = [
        { name: 'qr-kod.png', blob: png, url: URL.createObjectURL(png) },
        { name: 'qr-kod.svg', blob: new Blob([svg], { type: 'image/svg+xml' }), url: null }
      ];
      outputs[1].url = URL.createObjectURL(outputs[1].blob);
      out.innerHTML = outputs.map(function (o) {
        return '<a class="out-chip" href="' + o.url + '" download="' + o.name + '">' +
          KV.icon('download', 14) + '<span class="chip-name">' + o.name + '</span>' +
          '<span class="chip-size">(' + KV.fmtBytes(o.blob.size) + ')</span></a>';
      }).join('') + '<img class="qr-preview" alt="QR-kód előnézet" src="' + outputs[0].url + '">';
    } catch (e) {
      console.error(e);
      out.innerHTML = '<span class="st st-err">' + KV.escapeHtml(e && e.message ? e.message : 'Hiba') + '</span>';
    } finally {
      btn.disabled = false;
    }
  }
  $('#qr-make').addEventListener('click', makeQr);
  $('#qr-text').addEventListener('keydown', function (e) { if (e.key === 'Enter') makeQr(); });

  /* ---------- list drag-reordering ---------- */

  els.list.addEventListener('dragover', function (e) {
    const dragging = els.list.querySelector('.file-row.dragging');
    if (!dragging) return;
    e.preventDefault();
    const rows = Array.prototype.filter.call(els.list.children, function (li) { return li !== dragging; });
    const after = rows.find(function (li) {
      const r = li.getBoundingClientRect();
      return e.clientY <= r.top + r.height / 2;
    });
    if (after) els.list.insertBefore(dragging, after);
    else els.list.appendChild(dragging);
  });
  els.list.addEventListener('drop', function (e) {
    if (els.list.querySelector('.file-row.dragging')) { e.preventDefault(); syncOrder(); }
  });

  /* ---------- theme toggle (auto → light → dark) ---------- */

  const THEME_ORDER = ['auto', 'light', 'dark'];
  const THEME_META = {
    auto: { icon: 'monitor', label: 'Téma: automatikus (rendszer)' },
    light: { icon: 'sun', label: 'Téma: világos' },
    dark: { icon: 'moon', label: 'Téma: sötét' }
  };
  function applyTheme(mode) {
    if (mode === 'light' || mode === 'dark') document.documentElement.dataset.theme = mode;
    else delete document.documentElement.dataset.theme;
    const btn = $('#theme-toggle');
    btn.innerHTML = KV.icon(THEME_META[mode].icon, 16);
    btn.title = THEME_META[mode].label + ' — kattints a váltáshoz';
    btn.setAttribute('aria-label', btn.title);
  }
  let themeMode = 'auto';
  try { themeMode = localStorage.getItem('kv-theme') || 'auto'; } catch (e) { /* ignore */ }
  if (THEME_ORDER.indexOf(themeMode) < 0) themeMode = 'auto';
  applyTheme(themeMode);
  $('#theme-toggle').addEventListener('click', function () {
    themeMode = THEME_ORDER[(THEME_ORDER.indexOf(themeMode) + 1) % THEME_ORDER.length];
    try { localStorage.setItem('kv-theme', themeMode); } catch (e) { /* ignore */ }
    applyTheme(themeMode);
  });

  /* ---------- dropzone + input + paste ---------- */

  els.dropzone.addEventListener('click', function (e) {
    if (e.target.closest('label')) return; /* the label opens the input itself */
    els.fileInput.click();
  });
  els.dropzone.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); els.fileInput.click(); }
  });
  els.fileInput.addEventListener('change', function () {
    addFiles(this.files);
    this.value = '';
  });

  ['dragenter', 'dragover'].forEach(function (ev) {
    els.dropzone.addEventListener(ev, function (e) {
      e.preventDefault();
      els.dropzone.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    els.dropzone.addEventListener(ev, function (e) {
      e.preventDefault();
      els.dropzone.classList.remove('dragover');
    });
  });
  /* Recursively collect files from dropped folders (webkitGetAsEntry API). */
  function readEntry(dirEntry) {
    return new Promise(function (resolve) {
      const out = [];
      const reader = dirEntry.createReader();
      const next = function () {
        reader.readEntries(function (entries) {
          if (!entries.length) return resolve(out);
          Promise.all(entries.map(function (en) {
            if (en.isFile) {
              return new Promise(function (res) { en.file(function (f) { out.push(f); res(); }, res); });
            }
            if (en.isDirectory && out.length < 500) {
              return readEntry(en).then(function (sub) { out.push.apply(out, sub); });
            }
            return Promise.resolve();
          })).then(next);
        }, function () { resolve(out); });
      };
      next();
    });
  }

  els.dropzone.addEventListener('drop', async function (e) {
    const dt = e.dataTransfer;
    if (!dt) return;
    const items = dt.items ? Array.prototype.slice.call(dt.items) : [];
    const hasEntries = items.length && items[0].webkitGetAsEntry;
    if (hasEntries) {
      const files = [];
      await Promise.all(items.map(function (item) {
        const en = item.webkitGetAsEntry && item.webkitGetAsEntry();
        if (!en) return Promise.resolve();
        if (en.isDirectory) return readEntry(en).then(function (sub) { files.push.apply(files, sub); });
        const f = item.getAsFile();
        if (f) files.push(f);
        return Promise.resolve();
      }));
      if (files.length) return addFiles(files);
    }
    if (dt.files) addFiles(dt.files);
  });

  document.addEventListener('paste', function (e) {
    if (!e.clipboardData) return;
    const files = [];
    for (const item of e.clipboardData.items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) {
          /* pasted screenshots arrive as "image.png" — stamp them unique */
          files.push(new File([f], f.name === 'image.png' ? 'vagolap-' + KV.uid() + '.png' : f.name, { type: f.type }));
        }
      }
    }
    if (files.length) addFiles(files);
  });

  /* ---------- boot ---------- */

  KV.detectCaps().then(function () {
    /* re-render selects once encoder capabilities are known */
    state.entries.forEach(renderEntry);
  });
  refreshChrome();

  /* PWA: offline app shell + install support (https or localhost only) */
  if ('serviceWorker' in navigator &&
      (location.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))) {
    navigator.serviceWorker.register('sw.js').catch(function (e) {
      console.warn('Service worker nem regisztrálható:', e);
    });
  }

  /* expose for tests */
  KV._app = { addFiles: addFiles, state: state, convertEntry: convertEntry };
})();
