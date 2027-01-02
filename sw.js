// Guarda la app para que abra rápido y se pueda instalar.
// Siempre intenta traer la versión nueva; si no hay internet, usa la guardada.
const CACHE = 'lector-v15';
const PROPIOS = ['./', './index.html', './manifest.webmanifest', './icono-192.png', './icono-512.png', './estilos.css',
  './js/01-base.js', './js/02-drive.js', './js/03-estanteria.js', './js/04-hojas-portadas.js', './js/05-lectura.js', './js/06-subrayados.js', './js/07-secciones.js', './js/08-sincronizacion.js', './js/09-estadisticas.js', './js/10-compartir.js', './js/11-audiolibros.js', './js/12-gestos-ajustes.js', './js/13-arranque.js', './js/14-bloqueo.js', './js/15-descripcion.js'];
const LIBRERIAS = [
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
  'https://cdn.jsdelivr.net/npm/epubjs@0.3.93/dist/epub.min.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll([...PROPIOS, ...LIBRERIAS]).catch(() => {})));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== 'audiolibros' && k !== 'libros-offline').map(k => caches.delete(k)))));
  self.clients.claim();
});
/* ---------- Audiolibros: el audio se pide a Drive por partes (o se lee del aparato si ya está descargado) ---------- */
let tokenDrive = null, esperandoToken = [];
self.addEventListener('message', e => {
  if (e.data && e.data.tipo === 'token') { tokenDrive = e.data.token; esperandoToken.forEach(f => f()); esperandoToken = []; }
});
async function pedirTokenALaApp() {
  const ventanas = await self.clients.matchAll({ type:'window' });
  ventanas.forEach(v => v.postMessage({ tipo:'pideToken' }));
  await new Promise(res => { esperandoToken.push(res); setTimeout(res, 8000); });
}
async function audioDesdeDrive(req, url) {
  const id = url.pathname.split('/audio/')[1];
  const tam = parseInt(url.searchParams.get('t'), 10) || 0;
  const tipo = url.searchParams.get('m') || 'audio/mp4';
  let desde = 0, hasta = tam - 1;
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  if (m) {
    if (m[1]) { desde = parseInt(m[1], 10); if (m[2]) hasta = Math.min(parseInt(m[2], 10), tam - 1); }
    else if (m[2]) desde = Math.max(0, tam - parseInt(m[2], 10));
  }
  if (desde >= tam) return new Response('', { status:416, headers:{ 'Content-Range':'bytes */' + tam } });
  const cabeceras = { 'Content-Type':tipo, 'Accept-Ranges':'bytes', 'Content-Range':'bytes ' + desde + '-' + hasta + '/' + tam, 'Content-Length':String(hasta - desde + 1) };
  const guardado = await (await caches.open('audiolibros')).match(new URL('audio/' + id, self.registration.scope).href);
  if (guardado) return new Response((await guardado.blob()).slice(desde, hasta + 1), { status:206, headers:cabeceras });
  for (let intento = 0; intento < 2; intento++) {
    if (!tokenDrive) await pedirTokenALaApp();
    const r = await fetch('https://www.googleapis.com/drive/v3/files/' + id + '?alt=media',
      { headers:{ Authorization:'Bearer ' + tokenDrive, Range:'bytes=' + desde + '-' + hasta } });
    if (r.status === 401 && intento === 0) { tokenDrive = null; continue; }
    if (!r.ok) return new Response('', { status:r.status });
    return new Response(r.body, { status:206, headers:cabeceras });
  }
  return new Response('', { status:401 });
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === self.location.origin && url.pathname.endsWith('/audio/prueba')) { e.respondWith(new Response('', { status:200, headers:{ 'X-Lector-Audio':'1' } })); return; }
  if (url.origin === self.location.origin && url.pathname.includes('/audio/')) { e.respondWith(audioDesdeDrive(e.request, url)); return; }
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
