// Guarda la app para que abra rápido y se pueda instalar.
// Siempre intenta traer la versión nueva; si no hay internet, usa la guardada.
const CACHE = 'lector-v1';
const PROPIOS = ['./', './index.html', './manifest.webmanifest', './icono-192.png', './icono-512.png'];
const LIBRERIAS = [
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
  'https://cdn.jsdelivr.net/npm/epubjs@0.3.93/dist/epub.min.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll([...PROPIOS, ...LIBRERIAS]).catch(() => {})));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Drive, Google y búsquedas de portadas siempre van directo a internet
  if (/googleapis\.com|google\.com|gstatic\.com|openlibrary\.org/.test(url.host)) return;
  const esPropio = url.origin === self.location.origin;
  const esLibreria = LIBRERIAS.includes(e.request.url) || url.host === 'fonts.googleapis.com' || url.host === 'fonts.gstatic.com';
  if (!esPropio && !esLibreria) return;
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copia)); }
      return r;
    }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
  );
});
