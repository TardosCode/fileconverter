/* Konverter — service worker. Precaches the app shell; vendor libraries are
 * cached on first use, so after one visit the whole app works offline
 * (except the CDN-hosted ffmpeg core, which the browser HTTP-caches itself). */
const VERSION = 'konverter-v3';

const SHELL = [
  './',
  'index.html',
  'css/app.css',
  'manifest.webmanifest',
  'icon.svg',
  'js/util.js',
  'js/icons.js',
  'js/detect.js',
  'js/libloader.js',
  'js/registry.js',
  'js/app.js',
  'js/convert/image.js',
  'js/convert/data.js',
  'js/convert/pdf.js',
  'js/convert/archive.js',
  'js/convert/media.js',
  'js/convert/font.js',
  'js/convert/ebook.js',
  'js/convert/doc.js'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(VERSION)
      .then(function (cache) { return cache.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== VERSION; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  /* same-origin GET: cache-first, populate from network (vendor libs land here) */
  e.respondWith(
    caches.match(e.request).then(function (hit) {
      if (hit) return hit;
      return fetch(e.request).then(function (res) {
        if (res.ok && (res.type === 'basic' || res.type === 'default')) {
          const copy = res.clone();
          caches.open(VERSION).then(function (cache) { cache.put(e.request, copy); });
        }
        return res;
      });
    })
  );
});
