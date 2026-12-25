/* ---------- Conexión con Drive ---------- */
function estado(t, err) { $('estado').textContent = t; $('estado').className = err ? 'error' : ''; }

function pedirToken() {
  return new Promise((resolver, rechazar) => {
    if (!window.google || !google.accounts) { rechazar(new Error('Google todavía está cargando. Intenta de nuevo.')); return; }
    clienteToken = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID, scope: SCOPE,
      callback: r => {
        if (r.error) { rechazar(new Error(r.error)); return; }
        token = r.access_token;
        guardarLocal('sesion', { token, vence: Date.now() + (parseInt(r.expires_in, 10) || 3600) * 1000 - 60000 });
        avisarTokenSW();
        resolver();
        if (!leerLocal('correo')) fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers:{ Authorization:'Bearer ' + token } })
          .then(x => x.json()).then(d => d.user && guardarLocal('correo', d.user.emailAddress)).catch(() => {});
      },
      error_callback: e => rechazar(new Error(e.type || 'No se abrió la ventana de Google'))
    });
    const correo = leerLocal('correo');
    // Si ya diste permiso antes, Google no vuelve a preguntar: la ventana se abre y se cierra sola.
    clienteToken.requestAccessToken(correo ? { prompt:'', hint:correo } : {});
  });
}

async function drive(url) {
  if (!token) await pedirToken();
  let r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
  if (r.status === 401) { await pedirToken(); r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } }); }
  if (!r.ok) throw new Error('Drive respondió ' + r.status);
  return r;
}
const descargar = id => drive('https://www.googleapis.com/drive/v3/files/' + id + '?alt=media').then(r => r.arrayBuffer());

$('conectar').onclick = async () => {
  try { await pedirToken(); await sincronizarListaDrive(); }
  catch (e) { estado('No se pudo conectar: ' + e.message, true); }
};

function libroNuevo(f) {
  const base = f.name.replace(/\.epub$/i, '');
  const l = { id:f.id, archivo:f.name, titulo:base, autor:'', saga:'', num:null, portada:null, portadaPersonal:null,
    estado:'por leer', colecciones:[], agregado:Date.parse(f.createdTime) || Date.now(), ultimoLeido:0, pct:null, cfi:null,
    modificado:f.modifiedTime, escaneado:null, editados:[] };
  const viejo = leerLocal('pos:' + f.id);   // progreso guardado por la versión anterior
  if (viejo) { l.cfi = viejo.cfi; l.pct = viejo.pct; l.ultimoLeido = viejo.fecha || 0; if (viejo.pct) l.estado = 'leyendo'; }
  sagaDesdeTexto(l, base);
  return l;
}

async function sincronizarListaDrive() {
  estado('Buscando tus libros en Drive…');
  let pagina = '', lista = [];
  do {
    const q = encodeURIComponent("(mimeType='application/epub+zip' or name contains '.epub') and trashed=false");
    const d = await (await drive('https://www.googleapis.com/drive/v3/files?q=' + q +
      '&fields=nextPageToken,files(id,name,size,createdTime,modifiedTime,parents)&pageSize=1000' + (pagina ? '&pageToken=' + pagina : ''))).json();
    lista = lista.concat(d.files || []); pagina = d.nextPageToken;
  } while (pagina);
  const enDrive = new Set(lista.map(f => f.id));
  for (const f of lista) {
    let l = libros.get(f.id);
    if (!l) l = libroNuevo(f);
    else if (l.modificado !== f.modifiedTime) { l.modificado = f.modifiedTime; l.archivo = f.name; }
    l.tam = parseInt(f.size, 10) || null;
    l.carpeta = (f.parents || [])[0] || null;
    if (!l.portada && l.titulo === l.archivo.replace(/\.epub$/i, '')) l.escaneado = null;   // reintentar los que quedaron sin leer
    if (!l.saga) sagaDesdeTexto(l, l.archivo.replace(/\.epub$/i, ''));
    libros.set(l.id, l);
  }
  for (const id of [...libros.keys()]) if (!enDrive.has(id)) { libros.delete(id); await DB.borrar(id); }
  await Promise.all([...libros.values()].map(l => DB.poner(l)));
  $('conectar').classList.add('oculto'); $('actualizar').classList.add('oculto');
  pintar();
  escanearPendientes();
  sincronizar();
}

/* ---------- Leer datos y portada de cada EPUB (una sola vez por libro) ----------
   En vez de bajar el libro entero, se leen solo los pedacitos necesarios
   (índice del archivo, ficha del libro y portada). Varios libros a la vez. */
let escaneando = false, ultimoPintado = 0;
function pintarPronto() {
  const ahora = Date.now();
  if (ahora - ultimoPintado > 1200) { ultimoPintado = ahora; pintar(); }
}
async function escanearPendientes() {
  if (escaneando) return; escaneando = true;
  const cola = [...libros.values()].filter(l => l.escaneado !== l.modificado);
  const total = cola.length; let hechos = 0;
  const trabajador = async () => {
    while (cola.length) {
      const l = cola.shift();
      try { await escanear(l, await zipRemoto(l)); }
      catch (e) {
        try { await escanear(l, await zipLocal(await descargar(l.id))); }
        catch (e2) { console.warn('No se pudo leer', l.archivo, e2); l.escaneado = l.modificado; await guardarLibro(l); }
      }
      hechos++;
      estado('Leyendo portadas y sagas: ' + hechos + ' de ' + total + '. Puedes ir leyendo mientras tanto.');
      pintarPronto();
    }
  };
  if (total) await Promise.all([trabajador(), trabajador(), trabajador(), trabajador()]);
  estado(libros.size + ' libros');
  pintar();
  escaneando = false;
  etiquetarNuevosHC();
}

/* Lector de ZIP a distancia: pide a Drive solo los bytes necesarios */
async function rango(id, desde, hasta) {
  const url = 'https://www.googleapis.com/drive/v3/files/' + id + '?alt=media';
  const pedir = () => fetch(url, { headers: { Authorization: 'Bearer ' + token, Range: 'bytes=' + desde + '-' + hasta } });
  let r = await pedir();
  if (r.status === 401) { await pedirToken(); r = await pedir(); }
  if (r.status !== 206) throw new Error('Drive no entregó el pedazo (' + r.status + ')');
  return new Uint8Array(await r.arrayBuffer());
}
const u16 = (b, i) => b[i] | (b[i + 1] << 8);
const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
async function inflar(bytes, metodo) {
  if (metodo === 0) return bytes;
  if (metodo !== 8) throw new Error('Compresión no soportada');
  const flujo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}
async function zipRemoto(l) {
  if (!token) await pedirToken();
  const tam = l.tam; if (!tam) throw new Error('Sin tamaño');
  const largoCola = Math.min(tam, 66000);
  const cola = await rango(l.id, tam - largoCola, tam - 1);
  let fin = -1;
  for (let i = cola.length - 22; i >= 0; i--) if (u32(cola, i) === 0x06054b50) { fin = i; break; }
  if (fin < 0) throw new Error('No es un ZIP normal');
  const tamDir = u32(cola, fin + 12), inicioDir = u32(cola, fin + 16);
  const inicioCola = tam - largoCola;
  const dir = inicioDir >= inicioCola ? cola.subarray(inicioDir - inicioCola, inicioDir - inicioCola + tamDir)
                                      : await rango(l.id, inicioDir, inicioDir + tamDir - 1);
  const entradas = new Map(), dec = new TextDecoder();
  for (let i = 0; i + 46 <= dir.length && u32(dir, i) === 0x02014b50;) {
    const n = u16(dir, i + 28), x = u16(dir, i + 30), c = u16(dir, i + 32);
    const nombre = dec.decode(dir.subarray(i + 46, i + 46 + n));
    entradas.set(nombre.toLowerCase(), { metodo:u16(dir, i + 10), comp:u32(dir, i + 20), local:u32(dir, i + 42) });
    i += 46 + n + x + c;
  }
  const bytes = async ruta => {
    const e = entradas.get(ruta.toLowerCase()); if (!e) return null;
    const trozo = await rango(l.id, e.local, Math.min(tam - 1, e.local + 30 + 1024 + e.comp));
    const ini = 30 + u16(trozo, 26) + u16(trozo, 28);
    return inflar(trozo.subarray(ini, ini + e.comp), e.metodo);
  };
  return { bytes, texto: async r => { const b = await bytes(r); return b && dec.decode(b); } };
}
async function zipLocal(datos) {
  const zip = await JSZip.loadAsync(datos);
  const buscar = ruta => zip.file(ruta) || zip.file(new RegExp('^' + ruta.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i'))[0] || null;
  return {
    bytes: async r => { const f = buscar(r); return f ? new Uint8Array(await f.async('arraybuffer')) : null; },
    texto: async r => { const f = buscar(r); return f ? f.async('string') : null; }
  };
}

const NS_DC = 'http://purl.org/dc/elements/1.1/';
function rutaJunta(base, href) {
  const partes = (base + decodeURIComponent(href.split('#')[0])).split('/'); const out = [];
  partes.forEach(p => { if (p === '..') out.pop(); else if (p !== '.' && p !== '') out.push(p); });
  return out.join('/');
}

async function escanear(l, zip) {
  const xml = t => new DOMParser().parseFromString(t, 'application/xml');
  const cont = xml(await zip.texto('META-INF/container.xml'));
  const rutaOpf = cont.getElementsByTagName('rootfile')[0].getAttribute('full-path');
  const base = rutaOpf.includes('/') ? rutaOpf.slice(0, rutaOpf.lastIndexOf('/') + 1) : '';
  const opf = xml(await zip.texto(rutaOpf));
  const metas = [...opf.getElementsByTagName('meta')];
  const meta = n => { const m = metas.find(x => x.getAttribute('name') === n); return m ? m.getAttribute('content') : null; };
  const editable = campo => !l.editados.includes(campo);

  const titulo = opf.getElementsByTagNameNS(NS_DC, 'title')[0];
  const autor = opf.getElementsByTagNameNS(NS_DC, 'creator')[0];
  if (titulo && titulo.textContent.trim() && editable('titulo')) l.titulo = titulo.textContent.trim();
  if (autor && autor.textContent.trim() && editable('autor')) l.autor = autor.textContent.trim();

  let saga = meta('calibre:series'), num = meta('calibre:series_index');
  if (!saga) {
    const col = metas.find(m => m.getAttribute('property') === 'belongs-to-collection');
    if (col) {
      saga = col.textContent.trim();
      const id = col.getAttribute('id');
      const pos = id && metas.find(m => m.getAttribute('refines') === '#' + id && m.getAttribute('property') === 'group-position');
      num = pos ? pos.textContent.trim() : null;
    }
  }
  if (saga && editable('saga')) { l.saga = saga.trim(); if (editable('num')) l.num = num ? parseFloat(num) : null; }
  else if (!l.saga) { sagaDesdeTexto(l, l.titulo); if (!l.saga) sagaDesdeTexto(l, l.archivo.replace(/\.epub$/i, '')); }

  const items = [...opf.getElementsByTagName('item')];
  let item = items.find(i => (i.getAttribute('properties') || '').split(/\s+/).includes('cover-image'));
  if (!item && meta('cover')) item = items.find(i => i.getAttribute('id') === meta('cover'));
  if (!item) item = items.find(i => /^image\//.test(i.getAttribute('media-type') || '') && /cover|portada/i.test((i.getAttribute('href') || '') + (i.getAttribute('id') || '')));
  if (item) {
    const b = await zip.bytes(rutaJunta(base, item.getAttribute('href')));
    if (b) l.portada = await miniatura(new Blob([b], { type:item.getAttribute('media-type') || 'image/jpeg' }));
  }
  l.escaneado = l.modificado;
  await guardarLibro(l);
}

/* Adivinar saga y número desde el nombre del archivo o el título.
   Ejemplos: "Título (Saga #2)", "Título [Saga, Libro 2]", "Saga 02 - Título", "Autor - Saga 3 - Título". */
const PALABRA_TOMO = '(?:#|book|libro|vol\\.?|volumen|volume|tomo|parte|part|n[ºo°]\\.?)';
function sagaDesdeTexto(l, texto) {
  if (!texto || l.editados.includes('saga')) return;
  const t = texto.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const tieneLetras = s => /[a-záéíóúñü]/i.test(s || '');
  const valido = (s, n) => tieneLetras(s) && n > 0 && n < 200;
  const ponerTitulo = nuevo => { if (nuevo && (!l.titulo || l.titulo === l.archivo.replace(/\.epub$/i, '')) && !l.editados.includes('titulo')) l.titulo = nuevo.trim(); };
  let m = t.match(new RegExp('^(.*?)\\s*[\\(\\[]\\s*(.+?)[,\\s]*' + PALABRA_TOMO + '?\\s*(\\d+(?:\\.\\d+)?)\\s*[\\)\\]]\\s*$', 'i'));
  if (m && valido(m[2], parseFloat(m[3]))) { l.saga = m[2].replace(/[,\s-]+$/, '').trim(); l.num = parseFloat(m[3]); ponerTitulo(m[1]); return; }
  m = t.match(new RegExp('^(?:(.+?)\\s+[-–]\\s+)?(.+?)[,\\s]*' + PALABRA_TOMO + '?\\s*0*(\\d{1,3}(?:\\.\\d)?)\\s*[-–:.]\\s+(.+)$', 'i'));
  if (m && valido(m[2], parseFloat(m[3]))) { l.saga = m[2].replace(/[,\s-]+$/, '').trim(); l.num = parseFloat(m[3]); if (m[1] && !l.autor) l.autor = m[1].trim(); ponerTitulo(m[4]); }
}

async function miniatura(blob, ancho = 320) {
  try {
    const img = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = ancho; c.height = Math.round(ancho * img.height / img.width);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } catch { return null; }
}
