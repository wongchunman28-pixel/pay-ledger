// Keeps the whole app on the device. The block below is written by scripts/stamp-sw.mjs.
/* files */
const VERSION = '1ac17c0e06ae';
const FILES = [
  "./",
  "app.css",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "index.html",
  "js/app.js",
  "js/dom.js",
  "js/fx.js",
  "js/ledger.js",
  "js/money.js",
  "js/split.js",
  "js/statement.js",
  "js/store.js",
  "js/theme.js",
  "js/time.js",
  "js/views/edit.js",
  "js/views/entries.js",
  "js/views/entry.js",
  "js/views/events.js",
  "js/views/offset.js",
  "js/views/overview.js",
  "js/views/parts.js",
  "js/views/pay.js",
  "js/views/person.js",
  "js/views/settings.js",
  "js/views/settle.js",
  "manifest.webmanifest"
];
/* end */
const PREFIX = 'pay-ledger-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))));
});
self.addEventListener('message', (e) => {
  if (e.data === 'activate') self.skipWaiting();
  if (e.data === 'version') e.ports[0].postMessage(VERSION);
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })) ?? fetch(e.request)));
});
