/* Konverter — audio/video conversions via ffmpeg.wasm (single-thread core).
 * The small JS wrapper ships in ./vendor; the ~31 MB core is fetched on first
 * use from ./vendor (if self-hosted there) or a CDN, then cached by the browser. */
(function () {
  'use strict';
  KV.media = {};

  const CORE_BASES = [
    'vendor/ffmpeg-core/',                                            /* optional self-host */
    'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd/',
    'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd/'
  ];

  let ffPromise = null;
  const logTail = [];

  function ensure(onProgress) {
    if (!ffPromise) {
      ffPromise = (async function () {
        await KV.need('ffmpeg');
        const FFmpeg = window.FFmpegWASM.FFmpeg;
        const ff = new FFmpeg();
        ff.on('log', function (e) {
          logTail.push(e.message);
          if (logTail.length > 30) logTail.shift();
        });
        let lastErr = null;
        for (const base of CORE_BASES) {
          try {
            const coreURL = await KV.fetchBlobURL(base + 'ffmpeg-core.js', 'text/javascript');
            const wasmURL = await KV.fetchBlobURL(base + 'ffmpeg-core.wasm', 'application/wasm');
            await ff.load({ coreURL: coreURL, wasmURL: wasmURL });
            return ff;
          } catch (e) { lastErr = e; }
        }
        ffPromise = null;
        throw new Error('A hang/videó motor (ffmpeg.wasm, ~31 MB) nem tölthető be. ' +
          'Ellenőrizd az internetkapcsolatot — első használatkor CDN-ről töltődik. (' +
          (lastErr && lastErr.message) + ')');
      })();
    }
    return ffPromise;
  }

  /* "90", "1:30", "1:02:03" → seconds; empty → null */
  KV.media.parseTime = function (str) {
    if (!str || !String(str).trim()) return null;
    const parts = String(str).trim().split(':').map(Number);
    if (parts.some(isNaN)) throw new Error('Érvénytelen időpont: „' + str + '” (példa: 90 vagy 1:30).');
    let sec = 0;
    parts.forEach(function (v) { sec = sec * 60 + v; });
    return sec;
  };

  function trimArgs(opts) {
    const args = [];
    const start = KV.media.parseTime(opts.trimStart);
    const end = KV.media.parseTime(opts.trimEnd);
    if (start != null) args.push('-ss', String(start));
    if (end != null) {
      if (start != null && end <= start) throw new Error('A vágás vége korábbra esik, mint a kezdete.');
      args.push('-to', String(end));
    }
    return args;
  }

  function vScale(o) {
    return o.vHeight ? "scale=-2:'min(" + o.vHeight + ",ih)'" : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
  }

  const TARGETS = {
    mp3:  { ext: 'mp3',  mime: 'audio/mpeg',  args: function (o) { return ['-vn', '-b:a', o.kbps + 'k']; } },
    wav:  { ext: 'wav',  mime: 'audio/wav',   args: function ()  { return ['-vn']; } },
    ogg:  { ext: 'ogg',  mime: 'audio/ogg',   args: function ()  { return ['-vn', '-c:a', 'libvorbis', '-q:a', '5']; } },
    flac: { ext: 'flac', mime: 'audio/flac',  args: function ()  { return ['-vn', '-c:a', 'flac']; } },
    m4a:  { ext: 'm4a',  mime: 'audio/mp4',   args: function (o) { return ['-vn', '-c:a', 'aac', '-b:a', o.kbps + 'k']; } },
    mp4:  { ext: 'mp4',  mime: 'video/mp4',
            args: function () {
              /* even dimensions are mandatory for yuv420p h264 */
              return ['-vf', vScale(o),
                      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26',
                      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-c:a', 'aac', '-b:a', '128k'];
            } },
    webm: { ext: 'webm', mime: 'video/webm',
            args: function (o) {
              return ['-vf', vScale(o), '-c:v', 'libvpx', '-crf', '32', '-b:v', '1M', '-c:a', 'libvorbis'];
            } },
    gif:  { ext: 'gif',  mime: 'image/gif',
            args: function (o) {
              return ['-vf', 'fps=' + o.gifFps + ',scale=' + o.gifWidth + ':-2:flags=lanczos', '-loop', '0'];
            } }
  };

  /* video → numbered PNG frames, zipped */
  async function extractFrames(ff, file, opts, onProgress) {
    const inName = 'in.' + (KV.extOf(file.name) || 'bin');
    try {
      await ff.writeFile(inName, new Uint8Array(await file.arrayBuffer()));
      /* fixed 1 frame/second — keeps the output count sane for long videos */
      const ret = await ff.exec(['-i', inName, '-y'].concat(trimArgs(opts)).concat(['-vf', 'fps=1', 'frame-%04d.png']));
      if (ret !== 0) throw new Error('Az ffmpeg hibával állt le (' + ret + '). Részlet: … ' + logTail.slice(-4).join(' | '));
      const listing = await ff.listDir('/');
      const frames = listing.map(function (e) { return e.name; })
        .filter(function (n) { return /^frame-\d+\.png$/.test(n); }).sort();
      if (!frames.length) throw new Error('Nem sikerült képkockát kinyerni.');
      const base = KV.baseName(file.name);
      const entries = [];
      for (const n of frames) {
        entries.push({ name: base + '-' + n.slice(6), u8: await ff.readFile(n) });
        await ff.deleteFile(n).catch(function () {});
      }
      if (onProgress) onProgress(1);
      return [{ name: base + '-kepkockak.zip', blob: await KV.data.zipOf(entries) }];
    } finally {
      try { await ff.deleteFile(inName); } catch (e) { /* ignore */ }
    }
  }

  /* opts: { audioKbps, gifFps, gifWidth } */
  KV.media.convert = async function (file, srcFormat, target, opts, onProgress) {
    opts = opts || {};
    const ff = await ensure();
    if (target === 'frames') return extractFrames(ff, file, opts, onProgress);
    const t = TARGETS[target];
    if (!t) throw new Error('Ismeretlen média-célformátum: ' + target);

    const progressHandler = function (e) {
      if (onProgress && e.progress >= 0 && e.progress <= 1) onProgress(e.progress);
    };
    ff.on('progress', progressHandler);
    const inName = 'in.' + (KV.extOf(file.name) || srcFormat || 'bin');
    const outName = 'out.' + t.ext;
    try {
      await ff.writeFile(inName, new Uint8Array(await file.arrayBuffer()));
      const o = { kbps: opts.audioKbps || 192, gifFps: opts.gifFps || 10,
                  gifWidth: opts.gifWidth || 480, vHeight: parseInt(opts.vHeight, 10) || 0 };
      const ret = await ff.exec(['-i', inName, '-y'].concat(trimArgs(opts)).concat(t.args(o)).concat([outName]));
      if (ret !== 0) {
        throw new Error('Az ffmpeg hibával állt le (' + ret + '). Részlet: … ' +
          logTail.slice(-4).join(' | '));
      }
      const data = await ff.readFile(outName);
      if (!data || !data.length) throw new Error('Az ffmpeg üres kimenetet adott.');
      return [{ name: KV.baseName(file.name) + '.' + t.ext, blob: new Blob([data], { type: t.mime }) }];
    } finally {
      ff.off('progress', progressHandler);
      try { await ff.deleteFile(inName); } catch (e) { /* ignore */ }
      try { await ff.deleteFile(outName); } catch (e) { /* ignore */ }
    }
  };
})();
