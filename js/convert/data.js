/* Konverter — text/data conversions: CSV/TSV, JSON, YAML, XLSX/XLS/ODS, XML,
 * Markdown, HTML, Base64. CSV parsing is quote-aware with delimiter sniffing. */
(function () {
  'use strict';
  KV.data = {};

  /* ---------------- CSV ---------------- */

  function countOutsideQuotes(line, delim) {
    let n = 0, inQ = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') inQ = !inQ;
      else if (c === delim && !inQ) n++;
    }
    return n;
  }

  function sniffDelim(text) {
    const lines = text.slice(0, 8192).split(/\r?\n/).filter(function (l) { return l.trim(); }).slice(0, 20);
    let best = ',', bestScore = -1;
    for (const d of [',', ';', '\t', '|']) {
      const counts = lines.map(function (l) { return countOutsideQuotes(l, d); });
      const nonzero = counts.filter(function (c) { return c > 0; }).length;
      if (!nonzero) continue;
      const first = counts[0];
      const consistent = counts.filter(function (c) { return c === first; }).length;
      const score = nonzero + consistent * 2 + Math.min(first, 20);
      if (score > bestScore) { bestScore = score; best = d; }
    }
    return best;
  }

  KV.data.parseCSV = function (text, delim) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    delim = delim || sniffDelim(text);
    const rows = [];
    let row = [], field = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQ) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQ = false;
        } else field += c;
      } else if (c === '"' && field === '') {
        inQ = true;
      } else if (c === delim) {
        row.push(field); field = '';
      } else if (c === '\n') {
        row.push(field); field = '';
        rows.push(row); row = [];
      } else if (c !== '\r') {
        field += c;
      }
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    while (rows.length && rows[rows.length - 1].every(function (f) { return f === ''; })) rows.pop();
    return { rows: rows, delim: delim };
  };

  KV.data.toCSV = function (rows, delim) {
    delim = delim || ',';
    const needsQuote = new RegExp('["\\r\\n' + (delim === '\t' ? '\\t' : '\\' + delim) + ']');
    return rows.map(function (row) {
      return row.map(function (cell) {
        const s = cell == null ? '' : String(cell);
        return needsQuote.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(delim);
    }).join('\r\n') + '\r\n';
  };

  function smartValue(s) {
    if (s === '') return '';
    if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(s) && s.length < 16) return Number(s);
    if (s === 'true') return true;
    if (s === 'false') return false;
    if (s === 'null') return null;
    return s;
  }

  KV.data.rowsToObjects = function (rows) {
    if (!rows.length) return [];
    const seen = {};
    const headers = rows[0].map(function (h, i) {
      let name = String(h).trim() || ('oszlop_' + (i + 1));
      while (seen[name]) name += '_' + (i + 1);
      seen[name] = true;
      return name;
    });
    return rows.slice(1).map(function (row) {
      const obj = {};
      headers.forEach(function (h, i) { obj[h] = smartValue(row[i] == null ? '' : row[i]); });
      return obj;
    });
  };

  function cellStr(v) {
    if (v == null) return '';
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v);
  }

  KV.data.jsonToRows = function (data) {
    if (Array.isArray(data)) {
      if (data.length && data.every(Array.isArray)) {
        return data.map(function (r) { return r.map(cellStr); });
      }
      if (data.length && data.every(function (x) { return x && typeof x === 'object' && !Array.isArray(x); })) {
        const keys = [];
        data.forEach(function (o) {
          Object.keys(o).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
        });
        return [keys].concat(data.map(function (o) { return keys.map(function (k) { return cellStr(o[k]); }); }));
      }
      return data.map(function (v) { return [cellStr(v)]; });
    }
    if (data && typeof data === 'object') {
      return [['kulcs', 'ertek']].concat(Object.entries(data).map(function (kv) { return [kv[0], cellStr(kv[1])]; }));
    }
    return [[cellStr(data)]];
  };

  /* ---------------- XML → JSON ---------------- */

  function xmlNodeToJson(node) {
    const obj = {};
    if (node.attributes) {
      for (const a of node.attributes) obj['@' + a.name] = a.value;
    }
    const children = Array.prototype.slice.call(node.childNodes);
    const elems = children.filter(function (n) { return n.nodeType === 1; });
    const text = children
      .filter(function (n) { return n.nodeType === 3 || n.nodeType === 4; })
      .map(function (n) { return n.nodeValue; }).join('').trim();
    if (!elems.length) {
      if (!Object.keys(obj).length) return text;
      if (text) obj['#text'] = text;
      return obj;
    }
    for (const el of elems) {
      const v = xmlNodeToJson(el);
      if (obj[el.tagName] === undefined) obj[el.tagName] = v;
      else {
        if (!Array.isArray(obj[el.tagName])) obj[el.tagName] = [obj[el.tagName]];
        obj[el.tagName].push(v);
      }
    }
    if (text) obj['#text'] = text;
    return obj;
  }

  function xmlToJson(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('Érvénytelen XML — nem sikerült beolvasni.');
    const root = {};
    root[doc.documentElement.tagName] = xmlNodeToJson(doc.documentElement);
    return root;
  }

  /* ---------------- HTML wrappers ---------------- */

  function htmlDoc(title, body, extraCss) {
    return '<!DOCTYPE html>\n<html lang="hu">\n<head>\n<meta charset="utf-8">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<title>' + KV.escapeHtml(title) + '</title>\n<style>\n' +
      'body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;max-width:860px;' +
      'margin:2rem auto;padding:0 1rem;line-height:1.6;color:#222}\n' +
      'table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:.4rem .6rem;text-align:left}\n' +
      'th{background:#f0f0f0}tr:nth-child(even) td{background:#fafafa}\n' +
      'pre{background:#f5f5f5;padding:1rem;overflow:auto;border-radius:6px}\n' +
      'code{background:#f0f0f0;padding:.1em .3em;border-radius:4px}\n' +
      'img{max-width:100%}\n' + (extraCss || '') +
      '</style>\n</head>\n<body>\n' + body + '\n</body>\n</html>\n';
  }

  function rowsToHtmlTable(rows, title) {
    let out = '<table>\n';
    rows.forEach(function (row, ri) {
      const tag = ri === 0 ? 'th' : 'td';
      out += '<tr>' + row.map(function (c) { return '<' + tag + '>' + KV.escapeHtml(c == null ? '' : c) + '</' + tag + '>'; }).join('') + '</tr>\n';
    });
    out += '</table>';
    return htmlDoc(title, out);
  }

  /* ---------------- vCard (VCF) / iCalendar (ICS) ---------------- */

  function unfoldLines(text) {
    /* RFC 5545/6350 folding: a line starting with space/tab continues the previous one */
    return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  }

  function propOf(line) {
    const i = line.indexOf(':');
    if (i < 0) return null;
    const left = line.slice(0, i).split(';');
    return { name: left[0].toUpperCase(), params: left.slice(1), value: line.slice(i + 1) };
  }

  function unescapeText(v) {
    return v.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\;/g, ';').replace(/\\\\/g, '\\');
  }

  function vcfToRows(text) {
    const rows = [['nev', 'telefon', 'email', 'ceg', 'beosztas', 'cim', 'szuletesnap', 'weboldal', 'megjegyzes']];
    let card = null;
    unfoldLines(text).forEach(function (line) {
      const prop = propOf(line.trim());
      if (!prop) return;
      if (prop.name === 'BEGIN' && prop.value.toUpperCase() === 'VCARD') {
        card = { tel: [], email: [] };
      } else if (prop.name === 'END' && card) {
        rows.push([card.fn || '', card.tel.join('; '), card.email.join('; '), card.org || '',
                   card.title || '', card.adr || '', card.bday || '', card.url || '', card.note || '']);
        card = null;
      } else if (card) {
        const v = unescapeText(prop.value).trim();
        if (prop.name === 'FN') card.fn = v;
        else if (prop.name === 'N' && !card.fn) card.fn = v.split(';').filter(Boolean).reverse().join(' ');
        else if (prop.name === 'TEL' && v) card.tel.push(v);
        else if (prop.name === 'EMAIL' && v) card.email.push(v);
        else if (prop.name === 'ORG') card.org = v.split(';')[0];
        else if (prop.name === 'TITLE') card.title = v;
        else if (prop.name === 'ADR' && !card.adr) card.adr = v.split(';').filter(Boolean).join(', ');
        else if (prop.name === 'BDAY') card.bday = v;
        else if (prop.name === 'URL' && !card.url) card.url = v;
        else if (prop.name === 'NOTE') card.note = v.replace(/\n/g, ' ');
      }
    });
    if (rows.length < 2) throw new Error('A fájlban nem található vCard névjegy.');
    return rows;
  }

  function icsDate(v) {
    let m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5] + (m[7] ? ' UTC' : '');
    m = v.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    return v;
  }

  function icsToRows(text) {
    const rows = [['targy', 'kezdet', 'vege', 'helyszin', 'leiras', 'ismetlodes']];
    let ev = null;
    unfoldLines(text).forEach(function (line) {
      const prop = propOf(line.trim());
      if (!prop) return;
      if (prop.name === 'BEGIN' && prop.value.toUpperCase() === 'VEVENT') ev = {};
      else if (prop.name === 'END' && prop.value.toUpperCase() === 'VEVENT' && ev) {
        rows.push([ev.summary || '', ev.start || '', ev.end || '', ev.loc || '', ev.desc || '', ev.rrule || '']);
        ev = null;
      } else if (ev) {
        const v = unescapeText(prop.value).trim();
        if (prop.name === 'SUMMARY') ev.summary = v;
        else if (prop.name === 'DTSTART') ev.start = icsDate(v);
        else if (prop.name === 'DTEND') ev.end = icsDate(v);
        else if (prop.name === 'LOCATION') ev.loc = v;
        else if (prop.name === 'DESCRIPTION') ev.desc = v.replace(/\n/g, ' ');
        else if (prop.name === 'RRULE') ev.rrule = v;
      }
    });
    if (rows.length < 2) throw new Error('A fájlban nem található naptáresemény (VEVENT).');
    return rows;
  }

  /* ---------------- rows → Markdown table / SQL ---------------- */

  function rowsToMarkdown(rows) {
    if (!rows.length) return '';
    const esc = function (c) { return String(c == null ? '' : c).replace(/\|/g, '\\|').replace(/\n/g, ' '); };
    const head = rows[0].map(esc);
    let out = '| ' + head.join(' | ') + ' |\n| ' + head.map(function () { return '---'; }).join(' | ') + ' |\n';
    rows.slice(1).forEach(function (r) {
      out += '| ' + head.map(function (_, i) { return esc(r[i]); }).join(' | ') + ' |\n';
    });
    return out;
  }

  function rowsToSql(rows, tableName) {
    if (rows.length < 2) throw new Error('Az SQL-hez fejléc + legalább egy adatsor kell.');
    const ident = function (n, i) {
      const clean = String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/\W+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();
      return clean || ('oszlop_' + (i + 1));
    };
    const table = ident(tableName, 0) || 'adatok';
    const cols = rows[0].map(ident);
    const lit = function (v) {
      const s = String(v == null ? '' : v);
      if (s === '') return 'NULL';
      if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(s) && s.length < 16) return s;
      return "'" + s.replace(/'/g, "''") + "'";
    };
    let out = '-- Generalta: Fajlkonverter\n' +
      'CREATE TABLE IF NOT EXISTS ' + table + ' (\n  ' +
      cols.map(function (c) { return c + ' TEXT'; }).join(',\n  ') + '\n);\n\n';
    rows.slice(1).forEach(function (r) {
      out += 'INSERT INTO ' + table + ' (' + cols.join(', ') + ') VALUES (' +
        cols.map(function (_, i) { return lit(r[i]); }).join(', ') + ');\n';
    });
    return out;
  }

  /* ---------------- JSON → XML ---------------- */

  function xmlName(k) {
    let n = String(k).replace(/^@/, '').replace(/[^\w.-]/g, '_');
    if (!/^[A-Za-z_]/.test(n)) n = '_' + n;
    return n;
  }

  function jsonToXmlNode(key, value, indent) {
    const pad = '  '.repeat(indent);
    const tag = xmlName(key);
    if (value == null) return pad + '<' + tag + '/>';
    if (Array.isArray(value)) {
      return value.map(function (v) { return jsonToXmlNode(key, v, indent); }).join('\n');
    }
    if (typeof value === 'object') {
      const attrs = [];
      const children = [];
      Object.keys(value).forEach(function (k) {
        if (k.charAt(0) === '@' && typeof value[k] !== 'object') {
          attrs.push(' ' + xmlName(k) + '="' + KV.escapeHtml(String(value[k])) + '"');
        } else if (k === '#text') {
          children.push(pad + '  ' + KV.escapeHtml(String(value[k])));
        } else {
          children.push(jsonToXmlNode(k, value[k], indent + 1));
        }
      });
      if (!children.length) return pad + '<' + tag + attrs.join('') + '/>';
      return pad + '<' + tag + attrs.join('') + '>\n' + children.join('\n') + '\n' + pad + '</' + tag + '>';
    }
    return pad + '<' + tag + '>' + KV.escapeHtml(String(value)) + '</' + tag + '>';
  }

  function jsonToXml(data) {
    let root = 'gyoker', value = data;
    if (data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length === 1) {
      root = Object.keys(data)[0];
      value = data[root];
    }
    if (Array.isArray(value)) value = { elem: value };
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + jsonToXmlNode(root, value, 0) + '\n';
  }

  /* ---------------- table sources (csv/tsv/json/yaml/xlsx) → rows ---------------- */

  async function sourceRows(file, format, opts) {
    if (format === 'vcf') return vcfToRows(await KV.readText(file));
    if (format === 'ics') return icsToRows(await KV.readText(file));
    if (format === 'csv' || format === 'tsv') {
      const text = await KV.readText(file);
      return KV.data.parseCSV(text, format === 'tsv' ? '\t' : null).rows;
    }
    if (format === 'json') {
      return KV.data.jsonToRows(JSON.parse(await KV.readText(file)));
    }
    if (format === 'yaml') {
      await KV.need('yaml');
      return KV.data.jsonToRows(window.jsyaml.load(await KV.readText(file)));
    }
    if (format === 'xlsx' || format === 'xls' || format === 'ods') {
      await KV.need('xlsx');
      const wb = window.XLSX.read(await KV.readBuf(file), { type: 'array' });
      const name = wb.SheetNames[0];
      return window.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' });
    }
    throw new Error('Ebből a formátumból nem tudok táblázatot készíteni.');
  }

  /* Full workbook → one {sheetName: rows} map (multi-sheet aware). */
  async function workbookSheets(file) {
    await KV.need('xlsx');
    const wb = window.XLSX.read(await KV.readBuf(file), { type: 'array' });
    const sheets = {};
    wb.SheetNames.forEach(function (n) {
      sheets[n] = window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' });
    });
    return sheets;
  }

  async function rowsToXlsxBlob(rows, sheetName) {
    await KV.need('xlsx');
    const ws = window.XLSX.utils.aoa_to_sheet(rows);
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, (sheetName || 'Munka1').slice(0, 31));
    const out = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  async function zipOf(files) {
    /* files: [{name, u8}] */
    await KV.need('fflate');
    const entry = {};
    files.forEach(function (f) { entry[f.name] = f.u8; });
    return new Promise(function (resolve, reject) {
      window.fflate.zip(entry, { level: 6 }, function (err, data) {
        if (err) reject(err);
        else resolve(new Blob([data], { type: 'application/zip' }));
      });
    });
  }

  /* ---------------- base64 ---------------- */

  function u8ToBase64(u8) {
    let out = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < u8.length; i += CHUNK) {
      out += String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK));
    }
    return btoa(out);
  }

  KV.data.fileToBase64 = async function (file) {
    return u8ToBase64(await KV.readU8(file));
  };

  KV.data.base64ToBlob = function (text) {
    let s = text.trim();
    let mime = 'application/octet-stream';
    const m = s.match(/^data:([^;,]+)?(;base64)?,/);
    if (m) { if (m[1]) mime = m[1]; s = s.slice(m[0].length); }
    s = s.replace(/\s+/g, '');
    const bin = atob(s);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mime });
  };

  const B64_EXT_BY_MIME = {
    'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
    'application/pdf': 'pdf', 'application/zip': 'zip', 'text/plain': 'txt',
    'audio/mpeg': 'mp3', 'video/mp4': 'mp4'
  };

  /* ---------------- public entry ---------------- */

  /* opts: { csvDelim: 'auto'|','|';'|'\t' } */
  KV.data.convert = async function (file, format, target, opts) {
    opts = opts || {};
    const base = KV.baseName(file.name);
    const outDelim = opts.csvDelim && opts.csvDelim !== 'auto' ? opts.csvDelim : ',';

    switch (target) {
      case 'json': {
        if (format === 'yaml') {
          await KV.need('yaml');
          const data = window.jsyaml.load(await KV.readText(file));
          return [{ name: base + '.json', blob: KV.textBlob(JSON.stringify(data, null, 2), 'application/json') }];
        }
        if (format === 'xml') {
          const data = xmlToJson(await KV.readText(file));
          return [{ name: base + '.json', blob: KV.textBlob(JSON.stringify(data, null, 2), 'application/json') }];
        }
        if (format === 'xlsx' || format === 'xls' || format === 'ods') {
          const sheets = await workbookSheets(file);
          const names = Object.keys(sheets);
          const data = names.length === 1
            ? KV.data.rowsToObjects(sheets[names[0]])
            : names.reduce(function (acc, n) { acc[n] = KV.data.rowsToObjects(sheets[n]); return acc; }, {});
          return [{ name: base + '.json', blob: KV.textBlob(JSON.stringify(data, null, 2), 'application/json') }];
        }
        /* csv / tsv */
        const rows = await sourceRows(file, format, opts);
        const objs = KV.data.rowsToObjects(rows);
        return [{ name: base + '.json', blob: KV.textBlob(JSON.stringify(objs, null, 2), 'application/json') }];
      }

      case 'csv':
      case 'tsv': {
        const delim = target === 'tsv' ? '\t' : outDelim;
        const ext = target === 'tsv' ? 'tsv' : 'csv';
        if (format === 'xlsx' || format === 'xls' || format === 'ods') {
          const sheets = await workbookSheets(file);
          const names = Object.keys(sheets);
          if (names.length === 1) {
            return [{ name: base + '.' + ext, blob: KV.textBlob('\uFEFF' + KV.data.toCSV(sheets[names[0]], delim), 'text/csv') }];
          }
          const files = names.map(function (n) {
            return { name: base + ' - ' + n + '.' + ext, u8: new TextEncoder().encode('\uFEFF' + KV.data.toCSV(sheets[n], delim)) };
          });
          return [{ name: base + '-' + ext + '.zip', blob: await zipOf(files) }];
        }
        const rows = await sourceRows(file, format, opts);
        return [{ name: base + '.' + ext, blob: KV.textBlob('\uFEFF' + KV.data.toCSV(rows, delim), 'text/csv') }];
      }

      case 'xlsx': {
        const rows = await sourceRows(file, format, opts);
        return [{ name: base + '.xlsx', blob: await rowsToXlsxBlob(rows, base) }];
      }

      case 'yaml': {
        await KV.need('yaml');
        let data;
        if (format === 'json') data = JSON.parse(await KV.readText(file));
        else if (format === 'xml') data = xmlToJson(await KV.readText(file));
        else data = KV.data.rowsToObjects(await sourceRows(file, format, opts));
        return [{ name: base + '.yaml', blob: KV.textBlob(window.jsyaml.dump(data, { lineWidth: 120 }), 'text/yaml') }];
      }

      case 'html-table': {
        const rows = await sourceRows(file, format, opts);
        return [{ name: base + '.html', blob: KV.textBlob(rowsToHtmlTable(rows, file.name), 'text/html') }];
      }

      case 'html-doc': { /* markdown → standalone HTML page */
        await KV.need('marked');
        const html = window.marked.parse(await KV.readText(file));
        return [{ name: base + '.html', blob: KV.textBlob(htmlDoc(base, html), 'text/html') }];
      }

      case 'md': { /* html → markdown */
        await KV.need('turndown');
        const td = new window.TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
        return [{ name: base + '.md', blob: KV.textBlob(td.turndown(await KV.readText(file)), 'text/markdown') }];
      }

      case 'txt': {
        let text;
        if (format === 'html') {
          const doc = new DOMParser().parseFromString(await KV.readText(file), 'text/html');
          doc.querySelectorAll('script,style,noscript').forEach(function (el) { el.remove(); });
          text = doc.body ? doc.body.innerText || doc.body.textContent : '';
        } else if (format === 'md') {
          await KV.need('marked');
          const doc = new DOMParser().parseFromString(window.marked.parse(await KV.readText(file)), 'text/html');
          text = doc.body ? doc.body.innerText || doc.body.textContent : '';
        } else {
          text = await KV.readText(file);
        }
        return [{ name: base + '.txt', blob: KV.textBlob(text.replace(/\n{3,}/g, '\n\n').trim() + '\n') }];
      }

      case 'json-pretty': {
        const data = JSON.parse(await KV.readText(file));
        return [{ name: base + '.json', blob: KV.textBlob(JSON.stringify(data, null, 2), 'application/json') }];
      }
      case 'json-min': {
        const data = JSON.parse(await KV.readText(file));
        return [{ name: base + '.min.json', blob: KV.textBlob(JSON.stringify(data), 'application/json') }];
      }

      case 'csv-table': { /* html → extract <table> elements as CSV */
        const doc = new DOMParser().parseFromString(await KV.readText(file), 'text/html');
        const tables = Array.prototype.slice.call(doc.querySelectorAll('table'));
        if (!tables.length) throw new Error('A HTML-ben nem található <table> elem.');
        const toRows = function (table) {
          return Array.prototype.map.call(table.querySelectorAll('tr'), function (tr) {
            return Array.prototype.map.call(tr.querySelectorAll('th,td'), function (c) {
              return c.textContent.replace(/\s+/g, ' ').trim();
            });
          }).filter(function (r) { return r.length; });
        };
        if (tables.length === 1) {
          return [{ name: base + '.csv', blob: KV.textBlob('\uFEFF' + KV.data.toCSV(toRows(tables[0]), outDelim), 'text/csv') }];
        }
        const files = tables.map(function (t, i) {
          return { name: base + '-tabla' + (i + 1) + '.csv', u8: new TextEncoder().encode('\uFEFF' + KV.data.toCSV(toRows(t), outDelim)) };
        });
        return [{ name: base + '-tablak.zip', blob: await zipOf(files) }];
      }

      case 'md-table': {
        const rows = await sourceRows(file, format, opts);
        return [{ name: base + '.md', blob: KV.textBlob(rowsToMarkdown(rows), 'text/markdown') }];
      }

      case 'sql': {
        const rows = await sourceRows(file, format, opts);
        return [{ name: base + '.sql', blob: KV.textBlob(rowsToSql(rows, base), 'application/sql') }];
      }

      case 'xml-out': {
        const data = format === 'json'
          ? JSON.parse(await KV.readText(file))
          : KV.data.rowsToObjects(await sourceRows(file, format, opts));
        return [{ name: base + '.xml', blob: KV.textBlob(jsonToXml(data), 'text/xml') }];
      }

      case 'doc-word': {
        /* HTML saved as .doc — Word and LibreOffice open it natively */
        let inner;
        if (format === 'md') {
          await KV.need('marked');
          inner = window.marked.parse(await KV.readText(file));
        } else {
          const dom = new DOMParser().parseFromString(await KV.readText(file), 'text/html');
          dom.querySelectorAll('script,style').forEach(function (el) { el.remove(); });
          inner = dom.body ? dom.body.innerHTML : '';
        }
        const doc = '<html xmlns:o="urn:schemas-microsoft-com:office:office" ' +
          'xmlns:w="urn:schemas-microsoft-com:office:word" lang="hu">' +
          '<head><meta charset="utf-8"><title>' + KV.escapeHtml(base) + '</title>' +
          '<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View></w:WordDocument></xml><![endif]-->' +
          '<style>body{font-family:Calibri,Arial,sans-serif;font-size:11pt;line-height:1.4}' +
          'table{border-collapse:collapse}td,th{border:1pt solid #999;padding:3pt 6pt}</style>' +
          '</head><body>' + inner + '</body></html>';
        return [{ name: base + '.doc', blob: new Blob(['﻿', doc], { type: 'application/msword' }) }];
      }

      case 'pdf-doc': {
        /* plain-text PDF with an embedded Unicode font */
        let text;
        if (format === 'md') {
          await KV.need('marked');
          const dom = new DOMParser().parseFromString(window.marked.parse(await KV.readText(file)), 'text/html');
          text = dom.body ? (dom.body.innerText || dom.body.textContent || '') : '';
        } else {
          text = await KV.readText(file);
        }
        return KV.pdf.fromText(text, base);
      }

      case 'from-b64': {
        const blob = KV.data.base64ToBlob(await KV.readText(file));
        const ext = B64_EXT_BY_MIME[blob.type] || 'bin';
        return [{ name: base + '.' + ext, blob: blob }];
      }

      default:
        throw new Error('Ismeretlen adat-célformátum: ' + target);
    }
  };

  KV.data.zipOf = zipOf;
  KV.data.u8ToBase64 = u8ToBase64;
})();
