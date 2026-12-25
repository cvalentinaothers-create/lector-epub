/* ====================================================================
   Sagas sugeridas para los libros nuevos (con los datos de Hardcover)
   ==================================================================== */
if (!leerLocal('sagasDesde')) guardarLocal('sagasDesde', Date.now());
const normSaga = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\b(the|a|la|el|los|las|saga|series|serie|trilogy|trilogia|cycle|ciclo|chronicles|cronicas|duology|bilogia)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
function nombreSagaExistente(nombre) {
  const n = normSaga(nombre); if (!n) return nombre;
  for (const l of libros.values()) if (l.saga && normSaga(l.saga) === n) return l.saga;
  return nombre;
}
function sugerenciasSaga() {
  const desde = leerLocal('sagasDesde') || Infinity;
  return [...libros.values()].filter(l => !l.saga && l.hc && l.hc.serie && !l.sagaDescartada && !l.editados.includes('saga') && (l.agregado || 0) > desde);
}
function pintarAvisoSagas() {
  const n = sugerenciasSaga().length;
  $('avisoSagas').classList.toggle('oculto', !n || seleccionando);
  $('avisoSagas').textContent = n === 1 ? '✦ Un libro nuevo parece ser parte de una saga · Revisar' : '✦ ' + n + ' libros nuevos parecen ser parte de una saga · Revisar';
}
function revisarSagas() {
  const lista = sugerenciasSaga();
  if (!lista.length) return;
  const caja = el('div');
  const quitarFila = fila => { fila.remove(); if (!caja.children.length) { cerrarHoja(); pintar(); } };
  const filas = lista.map(l => {
    const iSaga = el('input', { type:'text', value:nombreSagaExistente(l.hc.serie), list:'listaSagasSug', 'aria-label':'Saga' });
    const iNum = el('input', { type:'number', step:'0.5', min:'0', value:l.hc.pos ?? '', 'aria-label':'Tomo', placeholder:'Tomo' });
    const fila = el('div', { class:'filaSug' },
      tapa(portadaDe(l), l.titulo),
      el('div', { class:'datosSug' },
        el('div', { class:'t', text:l.titulo }), el('div', { class:'s', text:l.autor || '' }),
        el('div', { class:'dosCampos' }, iSaga, iNum),
        el('div', { class:'opciones' },
          el('button', { class:'activo', text:'Agregar a la saga', onclick:async () => {
            if (!iSaga.value.trim()) return;
            l.saga = iSaga.value.trim(); l.num = iNum.value === '' ? null : parseFloat(iNum.value);
            ['saga', 'num'].forEach(k => { if (!l.editados.includes(k)) l.editados.push(k); });
            await cambioUsuario(l); quitarFila(fila);
          } }),
          el('button', { text:'No es de una saga', onclick:async () => {
            l.sagaDescartada = true; if (!l.editados.includes('sagaDescartada')) l.editados.push('sagaDescartada');
            await cambioUsuario(l); quitarFila(fila);
          } }))));
    return fila;
  });
  caja.append(...filas);
  abrirHoja('Sagas sugeridas',
    el('p', { class:'notaEstad', text:'Hardcover dice que estos libros son parte de una saga. Revisa el nombre y el tomo antes de agregarlos.' }),
    el('datalist', { id:'listaSagasSug' }, ...[...new Set([...libros.values()].map(x => x.saga).filter(Boolean))].map(s => el('option', { value:s }))),
    caja);
}
$('avisoSagas').onclick = revisarSagas;

/* ====================================================================
   Audiolibros desde Drive
   Carpeta "Audiolibros" en tu Drive, con una subcarpeta por libro (con el nombre del libro)
   y adentro el archivo .m4b (o varios .mp3). El audio se escucha por partes desde Drive,
   o desde el aparato si lo descargaste, y el texto lo sigue capítulo a capítulo.
   ==================================================================== */
const reproductor = new Audio(); reproductor.preload = 'metadata';
const EXT_AUDIO = /\.(m4b|m4a|mp3|aac|ogg|opus)$/i;
const CACHE_AUDIO = 'audiolibros';
let au = null;              // audiolibro cargado: { libroId, carpeta, pistas, caps, mapa, pista, cap }
let carpetasAudio = null;   // subcarpetas dentro de "Audiolibros"
let seguirAudio = leerLocal('seguirAudio') !== false;
let velAudio = leerLocal('velAudio') || 1;
let irPorAudio = false, tocActual = -1, temporizador = null, finDeCapitulo = false, avisoAudioPend = null;
const normTxt = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\.(m4b|m4a|mp3|epub)$/, '').replace(/[^a-z0-9]+/g, ' ').trim();
function audioSonando() { return !!au && !reproductor.paused; }
const reloj = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };

/* --- Buscar el audiolibro en Drive --- */
async function listarDrive(q, campos) {
  let pagina = '', lista = [];
  do {
    const d = await (await drive('https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent(q) + '&fields=nextPageToken,files(' + campos + ')&pageSize=1000'
      + '&supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives' + (pagina ? '&pageToken=' + pagina : ''))).json();
    lista = lista.concat(d.files || []); pagina = d.nextPageToken;
  } while (pagina);
  return lista;
}
async function cargarCarpetasAudio(forzar) {
  if (carpetasAudio && !forzar) return carpetasAudio;
  // acepta "Audiolibros", "audiolibros", "Audiolibro", "Audio libros", "Audiobooks"… (con o sin tilde, espacios de más, etc.)
  const NOMBRES_RAIZ = ['audiolibros', 'audiolibro', 'audio libros', 'audio libro', 'audiobooks', 'audiobook', 'audio books'];
  const posibles = await listarDrive("mimeType='application/vnd.google-apps.folder' and trashed=false and (name contains 'udio' or name contains 'Audio' or name contains 'audio' or name contains 'AUDIO')", 'id,name');
  const raices = posibles.filter(c => NOMBRES_RAIZ.includes(normTxt(c.name)));
  const lista = [];
  for (const r of raices) lista.push(...await listarDrive("'" + r.id + "' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false", 'id,name'));
  lista.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  lista.hayRaiz = raices.length > 0;
  carpetasAudio = lista;
  return lista;
}
function carpetaDeLibro(l, carpetas) {
  if (l.audioCarpeta) return carpetas.find(c => c.id === l.audioCarpeta) || { id:l.audioCarpeta, name:'(carpeta elegida a mano)' };
  const nombres = [l.titulo, (l.archivo || '').replace(/\.epub$/i, '')].map(normTxt).filter(Boolean);
  let mejor = null, puntos = 0;
  for (const c of carpetas) {
    const n = normTxt(c.name);
    for (const t of nombres) {
      const p = n === t ? 3 : ((n.length >= 6 && t.includes(n)) || (t.length >= 6 && n.includes(t))) ? 2 : 0;
      if (p > puntos) { puntos = p; mejor = c; }
    }
  }
  return mejor;
}
const tipoAudio = nombre => /\.mp3$/i.test(nombre) ? 'audio/mpeg' : /\.(ogg|opus)$/i.test(nombre) ? 'audio/ogg' : /\.aac$/i.test(nombre) ? 'audio/aac' : 'audio/mp4';
const esAudio = f => EXT_AUDIO.test(f.name) || /^audio\//.test(f.mimeType || '');
async function pistasDe(carpeta) {
  const archivos = await listarDrive("'" + carpeta.id + "' in parents and trashed=false", 'id,name,size,mimeType');
  return archivos.filter(f => EXT_AUDIO.test(f.name) || /^audio\//.test(f.mimeType || ''))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric:true }))
    .map(f => ({ id:f.id, nombre:f.name, tam:parseInt(f.size, 10) || 0, tipo:tipoAudio(f.name) }));
}

/* --- Capítulos que trae el .m4b por dentro --- */
async function leerCapitulosMp4(p) {
  let pos = 0, moov = null, vueltas = 0;
  while (pos + 8 <= p.tam && vueltas++ < 60) {
    const h = await rango(p.id, pos, Math.min(p.tam - 1, pos + 15));
    const dv = new DataView(h.buffer, h.byteOffset, h.byteLength);
    let tam = dv.getUint32(0); const tipo = String.fromCharCode(h[4], h[5], h[6], h[7]);
    if (tam === 1) tam = Number(dv.getBigUint64(8)); else if (tam === 0) tam = p.tam - pos;
    if (tam < 8) break;
    if (tipo === 'moov') { moov = await rango(p.id, pos, pos + tam - 1); break; }
    pos += tam;
  }
  if (!moov) throw new Error('No encontré los datos del audio');
  return analizarMoov(moov, p);
}
async function analizarMoov(b, p) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), dec = new TextDecoder();
  const tipoEn = i => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
  const hijos = (ini, fin) => {
    const out = []; let q = ini;
    while (q + 8 <= fin) {
      let t = dv.getUint32(q), cab = 8; const tipo = tipoEn(q + 4);
      if (t === 1) { t = Number(dv.getBigUint64(q + 8)); cab = 16; } else if (t === 0) t = fin - q;
      if (t < 8) break;
      out.push({ tipo, ini:q + cab, fin:Math.min(q + t, fin) }); q += t;
    }
    return out;
  };
  const uno = (lista, tipo) => lista.find(x => x.tipo === tipo);
  const moov = hijos(0, b.length)[0];
  if (!moov || moov.tipo !== 'moov') throw new Error('Audio sin ficha');
  const enMoov = hijos(moov.ini, moov.fin);
  let dur = null;
  const mvhd = uno(enMoov, 'mvhd');
  if (mvhd) {
    const v1 = b[mvhd.ini] === 1, escala = dv.getUint32(mvhd.ini + (v1 ? 20 : 12));
    const d = v1 ? Number(dv.getBigUint64(mvhd.ini + 24)) : dv.getUint32(mvhd.ini + 16);
    if (escala) dur = d / escala;
  }
  // 1) capítulos "Nero" (chpl), los que escriben casi todos los programas
  const udta = uno(enMoov, 'udta'), chpl = udta && uno(hijos(udta.ini, udta.fin), 'chpl');
  if (chpl) {
    let q = chpl.ini; const v = b[q]; q += 4; if (v === 1) q += 4;
    const n = b[q]; q += 1; const caps = [];
    for (let i = 0; i < n && q + 9 <= chpl.fin; i++) {
      const ini = Number(dv.getBigUint64(q)) / 1e7; q += 8;
      const largo = b[q]; q += 1;
      caps.push({ inicio:ini, titulo:dec.decode(b.subarray(q, q + largo)).trim() }); q += largo;
    }
    if (caps.length) return { dur, caps };
  }
  // 2) pista de texto con los capítulos (como los hace Apple)
  const pistas = enMoov.filter(x => x.tipo === 'trak').map(t => {
    const info = { id:null, chap:[], escala:1, manejador:'', stbl:null }, enT = hijos(t.ini, t.fin);
    const tkhd = uno(enT, 'tkhd'); if (tkhd) info.id = dv.getUint32(tkhd.ini + (b[tkhd.ini] === 1 ? 20 : 12));
    const tref = uno(enT, 'tref'), chap = tref && uno(hijos(tref.ini, tref.fin), 'chap');
    if (chap) for (let q = chap.ini; q + 4 <= chap.fin; q += 4) info.chap.push(dv.getUint32(q));
    const mdia = uno(enT, 'mdia');
    if (mdia) {
      const enM = hijos(mdia.ini, mdia.fin), mdhd = uno(enM, 'mdhd'), hdlr = uno(enM, 'hdlr'), minf = uno(enM, 'minf');
      if (mdhd) info.escala = dv.getUint32(mdhd.ini + (b[mdhd.ini] === 1 ? 20 : 12)) || 1;
      if (hdlr) info.manejador = tipoEn(hdlr.ini + 8);
      if (minf) info.stbl = uno(hijos(minf.ini, minf.fin), 'stbl');
    }
    return info;
  });
  const idsCap = pistas.flatMap(t => t.chap);
  const ct = pistas.find(t => idsCap.includes(t.id) && t.manejador !== 'soun') || pistas.find(t => t.manejador === 'text' || t.manejador === 'sbtl');
  if (!ct || !ct.stbl) return { dur, caps:[] };
  const enS = hijos(ct.stbl.ini, ct.stbl.fin);
  const stts = uno(enS, 'stts'), stsz = uno(enS, 'stsz'), stsc = uno(enS, 'stsc'), stco = uno(enS, 'stco') || uno(enS, 'co64');
  if (!stts || !stsz || !stsc || !stco) return { dur, caps:[] };
  const inicios = []; let acum = 0;
  for (let i = 0, n = dv.getUint32(stts.ini + 4), q = stts.ini + 8; i < n; i++, q += 8) {
    const cuenta = dv.getUint32(q), delta = dv.getUint32(q + 4);
    for (let k = 0; k < cuenta && inicios.length < 5000; k++) { inicios.push(acum / ct.escala); acum += delta; }
  }
  const fijo = dv.getUint32(stsz.ini + 4), nm = Math.min(5000, dv.getUint32(stsz.ini + 8)), tams = [];
  for (let i = 0; i < nm; i++) tams.push(fijo || dv.getUint32(stsz.ini + 12 + 4 * i));
  const es64 = stco.tipo === 'co64', trozos = [];
  for (let i = 0, nc = dv.getUint32(stco.ini + 4); i < nc; i++) trozos.push(es64 ? Number(dv.getBigUint64(stco.ini + 8 + 8 * i)) : dv.getUint32(stco.ini + 8 + 4 * i));
  const reglas = [];
  for (let i = 0, nr = dv.getUint32(stsc.ini + 4); i < nr; i++) { const q = stsc.ini + 8 + 12 * i; reglas.push([dv.getUint32(q), dv.getUint32(q + 4)]); }
  const offs = []; let m = 0;
  for (let c = 0; c < trozos.length && m < nm; c++) {
    let porTrozo = reglas.length ? reglas[0][1] : 1;
    for (const [primero, s] of reglas) if (primero <= c + 1) porTrozo = s;
    let o = trozos[c];
    for (let k = 0; k < porTrozo && m < nm; k++) { offs.push(o); o += tams[m]; m++; }
  }
  if (!offs.length) return { dur, caps:[] };
  const minO = Math.min(...offs), maxO = Math.max(...offs.map((o, i) => o + tams[i]));
  const bloque = maxO - minO < 512 * 1024 ? await rango(p.id, minO, maxO - 1) : null;   // si están juntos, se piden de una vez
  const caps = [];
  for (let i = 0; i < offs.length; i++) {
    const s = bloque ? bloque.subarray(offs[i] - minO, offs[i] - minO + tams[i]) : await rango(p.id, offs[i], offs[i] + tams[i] - 1);
    if (s.length < 2) continue;
    const largo = (s[0] << 8) | s[1];
    const txt = largo >= 2 && s[2] === 0xFE && s[3] === 0xFF ? new TextDecoder('utf-16be').decode(s.subarray(4, 2 + largo)) : dec.decode(s.subarray(2, 2 + largo));
    caps.push({ inicio:inicios[i] || 0, titulo:txt.trim() });
  }
  return { dur, caps };
}
async function capitulosDe(pistas) {
  if (pistas.length === 1 && pistas[0].tipo === 'audio/mp4') {
    const p = pistas[0], clave = 'caps:' + p.id + ':' + p.tam;
    let info = await DB.leer(clave).catch(() => null);
    if (!info) {
      try { info = await leerCapitulosMp4(p); } catch (e) { console.warn('Capítulos del audio', e); info = { caps:[], dur:null }; }
      DB.escribir(clave, info).catch(() => {});
    }
    const caps = info.caps.filter((c, i, a) => i === 0 || c.inicio > a[i - 1].inicio);
    if (caps.length) return caps.map((c, i) => ({ titulo:c.titulo || 'Capítulo ' + (i + 1), pista:0, inicio:c.inicio, fin:i + 1 < caps.length ? caps[i + 1].inicio : info.dur }));
    return [{ titulo:'Audiolibro', pista:0, inicio:0, fin:info.dur }];
  }
  return pistas.map((p, i) => ({ titulo:p.nombre.replace(EXT_AUDIO, ''), pista:i, inicio:0, fin:null }));
}

/* --- Emparejar capítulos del audio con los del libro --- */
const NUM_PALABRAS = { one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10, eleven:11, twelve:12, thirteen:13, fourteen:14,
  fifteen:15, sixteen:16, seventeen:17, eighteen:18, nineteen:19, twenty:20, thirty:30, forty:40, fifty:50, sixty:60, seventy:70, eighty:80, ninety:90,
  uno:1, una:1, dos:2, tres:3, cuatro:4, cinco:5, seis:6, siete:7, ocho:8, nueve:9, diez:10, once:11, doce:12, trece:13, catorce:14, quince:15,
  dieciseis:16, diecisiete:17, dieciocho:18, diecinueve:19, veinte:20, treinta:30, cuarenta:40, cincuenta:50,
  due:2, tre:3, quattro:4, cinque:5, sei:6, sette:7, otto:8, nove:9, dieci:10, undici:11, dodici:12, venti:20, trenta:30,
  first:1, second:2, third:3, primero:1, primo:1, segundo:2, secondo:2, tercero:3, terzo:3 };
const romano = t => { const v = { i:1, v:5, x:10, l:50, c:100 }; let n = 0; for (let k = 0; k < t.length; k++) { const a = v[t[k]], b = v[t[k + 1]] || 0; n += a < b ? -a : a; } return n; };
function numeroEn(tk, i) {
  const t = tk[i]; if (!t) return null;
  if (/^\d{1,3}$/.test(t)) return parseInt(t, 10);
  if (/^[ivxlc]{1,7}$/.test(t)) return romano(t);
  let n = NUM_PALABRAS[t]; if (n == null) return null;
  const sig = NUM_PALABRAS[tk[i + 1]]; if (n >= 20 && sig && sig < 10) n += sig;
  return n;
}
function claveCapitulo(titulo) {
  const n = normTxt(titulo); if (!n) return null;
  if (/\b(prologue|prologo)\b/.test(n)) return 'prologo';
  if (/\b(epilogue|epilogo)\b/.test(n)) return 'epilogo';
  const tk = n.split(' ');
  for (let i = 0; i < tk.length; i++) {
    if (/^(chapter|capitulo|capitolo|cap|ch|chap)$/.test(tk[i])) { const v = numeroEn(tk, i + 1); if (v != null) return 'c' + v; }
    if (/^(part|parte|book|libro)$/.test(tk[i])) { const v = numeroEn(tk, i + 1); if (v != null) return 'p' + v; }
  }
  if (/^\d{1,3}$/.test(tk[0])) return 'c' + parseInt(tk[0], 10);   // "1", "12 La tormenta"
  return 't:' + n;
}
const RELLENO = /\b(cover|portada|title page|copyright|derechos|contents|indice|dedication|dedicatoria|epigraph|acknowledg\w*|agradecimientos?|about the author|sobre el autor|acerca del autor|also by|praise|credits|creditos|newsletter|map|mapa)\b/;
function mapaCapitulos(caps, toc) {
  const kT = toc.map(t => claveCapitulo(t.label)), kA = caps.map(c => claveCapitulo(c.titulo));
  const mapa = caps.map(() => -1); let desde = 0, hallados = 0;
  kA.forEach((k, i) => {
    if (!k) return;
    let j = kT.indexOf(k, desde); if (j < 0) j = kT.indexOf(k);
    if (j >= 0) { mapa[i] = j; desde = j + 1; hallados++; }
  });
  caps.forEach((c, i) => {   // mismo título escrito distinto ("Chapter 3: The Storm" y "The Storm")
    if (mapa[i] >= 0) return;
    const a = normTxt(c.titulo); if (a.length < 4) return;
    const j = toc.findIndex(t => { const b = normTxt(t.label); return b.length >= 4 && (a === b || (b.length >= 6 && a.includes(b)) || (a.length >= 6 && b.includes(a))); });
    if (j >= 0) { mapa[i] = j; hallados++; }
  });
  const utiles = caps.map((c, i) => i).filter(i => !RELLENO.test(normTxt(caps[i].titulo)));
  if (hallados < utiles.length * 0.5) {   // casi nada coincide por nombre: se emparejan en orden
    const tocUtil = toc.map((t, j) => j).filter(j => !RELLENO.test(normTxt(toc[j].label)));
    if (utiles.length && Math.abs(tocUtil.length - utiles.length) <= 2) utiles.forEach((i, k) => { mapa[i] = k < tocUtil.length ? tocUtil[k] : -1; });
  }
  return mapa;
}
function tocDeCap(i) {
  if (!au || i < 0 || au.mapa[i] == null || au.mapa[i] < 0) return -1;
  return Math.max(0, Math.min(tocPlano.length - 1, au.mapa[i] + (libros.get(au.libroId).audioDesfase || 0)));
}
function capDeToc(j) { if (!au) return -1; for (let i = 0; i < au.caps.length; i++) if (tocDeCap(i) === j) return i; return -1; }
function indiceToc(href) {
  const base = (href || '').split('#')[0]; if (!base) return -1;
  const cand = [];
  tocPlano.forEach((t, j) => { const b = t.href.split('#')[0]; if (b.endsWith(base) || base.endsWith(b)) cand.push(j); });
  if (!cand.length) return -1;
  if (au) { const conAudio = cand.find(j => capDeToc(j) >= 0); if (conAudio != null) return conAudio; }
  return cand[0];
}

/* --- Reproducir --- */
function avisarTokenSW() {
  if (token && navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage({ tipo:'token', token });
}
if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', async e => {
  if (!e.data || e.data.tipo !== 'pideToken') return;
  try { if (!token) await pedirToken(); else if ((leerLocal('sesion') || {}).vence < Date.now()) await pedirToken(); } catch {}
  avisarTokenSW();
});
const claveCache = id => new URL('audio/' + id, location.href).href;
async function estaEnEquipo(p) { try { return !!(await (await caches.open(CACHE_AUDIO)).match(claveCache(p.id))); } catch { return false; } }
let urlTemporal = null, swAudioListo = false;
/* ¿El ayudante de la app (service worker) ya sabe entregar audio? Recién actualizada la app, puede seguir el antiguo un rato */
async function hayAyudanteDeAudio() {
  if (swAudioListo) return true;
  if (!navigator.serviceWorker || !navigator.serviceWorker.controller) return false;
  try { const r = await fetch('audio/prueba', { cache:'no-store' }); swAudioListo = r.headers.get('X-Lector-Audio') === '1'; } catch {}
  return swAudioListo;
}
async function bajarPistaEntera(p) {
  const cache = await caches.open(CACHE_AUDIO);
  let resp = await cache.match(claveCache(p.id));
  if (!resp) {
    const r = await drive('https://www.googleapis.com/drive/v3/files/' + p.id + '?alt=media');
    let hecho = 0;
    const contar = new TransformStream({ transform(t, ctl) { hecho += t.byteLength; estadoAudio('Bajando el audio al aparato… ' + Math.round(hecho / (p.tam || 1) * 100) + '%'); ctl.enqueue(t); } });
    await cache.put(claveCache(p.id), new Response(r.body.pipeThrough(contar), { headers:{ 'Content-Type':p.tipo, 'Content-Length':String(p.tam) } }));
    resp = await cache.match(claveCache(p.id));
  }
  estadoAudio('');
  return resp.blob();
}
async function urlPista(p) {
  if (!(au && au.sinAyudante) && await hayAyudanteDeAudio()) {
    if (!token) await pedirToken();
    avisarTokenSW();
    return 'audio/' + p.id + '?t=' + p.tam + '&m=' + encodeURIComponent(p.tipo);
  }
  // sin el ayudante: se baja el archivo entero al aparato (una sola vez) y se escucha desde ahí
  if (urlTemporal) URL.revokeObjectURL(urlTemporal);
  const b = await bajarPistaEntera(p);
  urlTemporal = URL.createObjectURL(b.type ? b : new Blob([b], { type:p.tipo }));
  return urlTemporal;
}
async function cargarPista(i, t) {
  const p = au.pistas[i]; au.pista = i;
  const src = await urlPista(p);
  await new Promise(res => {
    const listo = () => { reproductor.removeEventListener('loadedmetadata', listo); reproductor.removeEventListener('error', listo); res(); };
    reproductor.addEventListener('loadedmetadata', listo); reproductor.addEventListener('error', listo);
    reproductor.src = src; reproductor.load();
  });
  if (t) try { reproductor.currentTime = t; } catch {}
  reproductor.playbackRate = velAudio;
}
function capituloEn(pista, t) {
  let k = 0;
  au.caps.forEach((c, i) => { if (c.pista < pista || (c.pista === pista && c.inicio <= t + 0.3)) k = i; });
  return k;
}
async function prepararAudio(l, forzar) {
  if (au && au.libroId === l.id && !forzar) return au;
  detenerAudio();
  let carpeta, pistas;
  if (l.audioArchivo) {   // archivo elegido a mano
    const f = await (await drive('https://www.googleapis.com/drive/v3/files/' + l.audioArchivo + '?fields=id,name,size,mimeType&supportsAllDrives=true')).json();
    carpeta = { id:null, name:f.name };
    pistas = [{ id:f.id, nombre:f.name, tam:parseInt(f.size, 10) || 0, tipo:tipoAudio(f.name) }];
  } else {
    const carpetas = l.audioCarpeta ? [] : await cargarCarpetasAudio(forzar);
    carpeta = carpetaDeLibro(l, carpetas);
    if (!carpeta) return null;
    if (l.audioCarpeta) try { carpeta = await (await drive('https://www.googleapis.com/drive/v3/files/' + l.audioCarpeta + '?fields=id,name&supportsAllDrives=true')).json(); } catch {}
    pistas = await pistasDe(carpeta);
  }
  if (!pistas.length) return { sinAudio:true, carpeta };
  estadoAudio('Leyendo los capítulos del audio…');
  const caps = await capitulosDe(pistas);
  estadoAudio('');
  if (!libroActual || libroActual.id !== l.id) return null;
  au = { libroId:l.id, carpeta, pistas, caps, mapa:[], pista:-1, cap:-1 };
  au.mapa = mapaCapitulos(caps, tocPlano);
  const pos = l.audioPos || { p:0, t:0 };
  await cargarPista(Math.min(pos.p || 0, pistas.length - 1), pos.t || 0);
  au.cap = capituloEn(au.pista, reproductor.currentTime);
  $('botonAudio').classList.add('conAudio');
  actualizarMediaSession(); pintarAudio();
  return au;
}
function detenerAudio() {
  if (!au) return;
  guardarPosAudio();
  reproductor.pause(); reproductor.removeAttribute('src'); try { reproductor.load(); } catch {}
  clearTimeout(temporizador); temporizador = null; finDeCapitulo = false;
  au = null; pintarAudio();
}
async function irACapitulo(i, tocar, moverTexto) {
  if (!au || !au.caps[i]) return;
  const c = au.caps[i];
  if (c.pista !== au.pista) await cargarPista(c.pista, c.inicio); else reproductor.currentTime = c.inicio;
  au.cap = i;
  if (moverTexto) llevarTextoAlAudio();
  if (tocar) reproductor.play().catch(() => {});
  guardarPosAudio(); actualizarMediaSession(); pintarAudio();
}
function saltar(seg) {
  if (!au) return;
  const d = reproductor.duration || Infinity;
  reproductor.currentTime = Math.max(0, Math.min(d - 1, reproductor.currentTime + seg));
}
function alternarAudio() {
  if (!au) return;
  if (reproductor.paused) reproductor.play().catch(e => estadoAudio('No se pudo reproducir: ' + e.message));
  else reproductor.pause();
}
function llevarTextoAlAudio() {
  if (!au || !rendition) return;
  const j = tocDeCap(au.cap); if (j < 0 || !tocPlano[j] || j === tocActual) return;
  irPorAudio = true; tocActual = j;
  rendition.display(tocPlano[j].href).catch(() => {}).finally(() => setTimeout(() => { irPorAudio = false; }, 800));
}
function textoCambioCapitulo(j) {
  if (!au || !libroActual || au.libroId !== libroActual.id) return;
  const i = capDeToc(j); if (i < 0 || i === au.cap) return;
  if (reproductor.paused) { irACapitulo(i, false, false); return; }   // pausado: el audio te espera donde vas leyendo
  const c = au.caps[i];
  $('avisoAudio').replaceChildren(el('span', { text:'¿Llevo el audio a «' + c.titulo + '»?' }),
    el('button', { text:'Llevar', onclick:() => { irACapitulo(i, true, false); $('avisoAudio').classList.add('oculto'); } }),
    el('button', { 'aria-label':'Cerrar aviso', text:'✕', onclick:() => $('avisoAudio').classList.add('oculto') }));
  $('avisoAudio').classList.remove('oculto');
  clearTimeout(avisoAudioPend); avisoAudioPend = setTimeout(() => $('avisoAudio').classList.add('oculto'), 8000);
}
let guardadoAudioPend = null;
function guardarPosAudio() {
  if (!au) return;
  const l = libros.get(au.libroId); if (!l) return;
  l.audioPos = { p:au.pista, t:Math.max(0, (reproductor.currentTime || 0) - 2) }; l.audioT = Date.now();
  guardarLibro(l); programarSubida();
}
reproductor.addEventListener('timeupdate', () => {
  if (!au) return;
  const i = capituloEn(au.pista, reproductor.currentTime);
  if (i !== au.cap) {
    au.cap = i;
    if (finDeCapitulo && !reproductor.paused) { reproductor.pause(); finDeCapitulo = false; }
    if (seguirAudio && !reproductor.paused) llevarTextoAlAudio();
    actualizarMediaSession();
    if (!$('panelAudio').classList.contains('oculto')) pintarPanelAudio();
  }
  if (!reproductor.paused) hayActividad();
  seguirAprox();
  pintarTiempoAudio();
  if (!guardadoAudioPend) guardadoAudioPend = setTimeout(() => { guardadoAudioPend = null; guardarPosAudio(); }, 15000);
});
reproductor.addEventListener('ended', async () => {
  if (au && au.pista + 1 < au.pistas.length) { await cargarPista(au.pista + 1, 0); reproductor.play().catch(() => {}); }
  else pintarAudio();
});
['play', 'pause'].forEach(ev => reproductor.addEventListener(ev, () => { if (ev === 'pause') guardarPosAudio(); pintarAudio(); }));
reproductor.addEventListener('error', async () => {
  if (!au || !reproductor.getAttribute('src')) return;
  // si falla escuchando por partes, se prueba bajando el archivo al aparato
  if (!au.sinAyudante && reproductor.src.includes('/audio/')) {
    au.sinAyudante = true; const t0 = reproductor.currentTime;
    estadoAudio('Probando de otra forma…');
    try { await cargarPista(au.pista, t0); reproductor.play().catch(() => {}); } catch (e) { estadoAudio('No se pudo cargar el audio: ' + e.message); }
    return;
  }
  // lo más común: se venció el permiso de Drive; se pide uno nuevo y se retoma
  const t = reproductor.currentTime;
  if (au.reintento && Date.now() - au.reintento < 30000) { estadoAudio('No se pudo cargar el audio. Revisa tu conexión.'); return; }
  au.reintento = Date.now();
  try { await pedirToken(); avisarTokenSW(); await cargarPista(au.pista, t); } catch { estadoAudio('No se pudo cargar el audio.'); }
});
// el permiso de Drive dura una hora: si estás escuchando, se renueva antes de que venza
setInterval(() => {
  const s = leerLocal('sesion');
  if (audioSonando() && document.visibilityState === 'visible' && s && s.vence - Date.now() < 8 * 60000) pedirToken().then(avisarTokenSW).catch(() => {});
}, 60000);

/* --- Seguimiento aproximado: el texto avanza al ritmo del narrador ---
   Se sabe dónde empieza y termina cada capítulo en el audio y cuánto texto tiene en el libro;
   como el narrador lee parejo, se calcula por dónde va y se pasa la página sola. */
let modoAudio = leerLocal('modoAudio') || 'capitulo';   // 'capitulo' o 'aprox'
let manualHasta = 0, ultimoSeguimiento = 0, finas = null, preparandoFinas = null;
async function prepararUbicacionesFinas() {
  if (finas && finas.libro === libro) return finas;
  if (preparandoFinas) return preparandoFinas;
  const esteLibro = libro;
  preparandoFinas = (async () => {
    try {
      const L = new esteLibro.locations.constructor(esteLibro.spine, esteLibro.load.bind(esteLibro));
      await L.generate(350);   // trozos de unos 350 caracteres: más o menos un párrafo
      if (libro !== esteLibro) return null;
      finas = { libro:esteLibro, cfis:L._locations.slice(), sec:L._locations.map(c => { try { return new ePub.CFI(c).spinePos; } catch { return -1; } }) };
    } catch (e) { console.warn('Ubicaciones finas', e); finas = null; }
    preparandoFinas = null;
    return finas;
  })();
  return preparandoFinas;
}
function seguirAprox() {
  if (modoAudio !== 'aprox' || !seguirAudio || !au || reproductor.paused || !rendition || !libroActual || au.libroId !== libroActual.id) return;
  const ahora = Date.now();
  if (ahora < manualHasta || ahora - ultimoSeguimiento < 1200) return;
  ultimoSeguimiento = ahora;
  if (!finas || finas.libro !== libro) { prepararUbicacionesFinas(); return; }
  const c = au.caps[au.cap], j = tocDeCap(au.cap); if (!c || j < 0) return;
  const fin = c.fin || reproductor.duration; if (!fin || fin <= c.inicio) return;
  const frac = Math.max(0, Math.min(0.999, (reproductor.currentTime - c.inicio) / (fin - c.inicio)));
  const idxSpine = href => { try { const x = libro.spine.get(href); return x ? x.index : null; } catch { return null; } };
  const desde = idxSpine(tocPlano[j].href); if (desde == null) return;
  // el capítulo del libro va desde su archivo hasta el archivo donde empieza el capítulo siguiente del índice
  let hasta = null;
  for (let k = j + 1; k < tocPlano.length && hasta == null; k++) { const x = idxSpine(tocPlano[k].href); if (x != null && x > desde) hasta = x; }
  const enCap = []; finas.sec.forEach((sp, i) => { if (sp >= desde && (hasta == null ? sp === desde : sp < hasta)) enCap.push(i); });
  if (!enCap.length) return;
  const i = enCap[Math.min(enCap.length - 1, Math.floor(frac * enCap.length))], cfi = finas.cfis[i];
  const loc = rendition.currentLocation(); if (!loc || !loc.start) return;
  const comp = new ePub.CFI();
  if (esContinuo()) {
    // deslizando: se baja suave hasta dejar la parte que se escucha en el tercio de arriba
    const m = rendition.manager, v = m.views.first();
    if (v && v.section.index === finas.sec[i]) {
      try {
        const y = v.element.offsetTop + v.contents.range(cfi).getBoundingClientRect().top - m.container.clientHeight * 0.3;
        if (Math.abs(m.container.scrollTop - y) > m.container.clientHeight * 0.25) { irPorAudio = true; m.container.scrollTo({ top:Math.max(0, y), behavior:'smooth' }); setTimeout(() => { irPorAudio = false; }, 900); }
      } catch {}
      return;
    }
  } else {
    try { if (comp.compare(cfi, loc.start.cfi) >= 0 && comp.compare(cfi, loc.end.cfi) <= 0) return; } catch { return; }   // ya está en pantalla
  }
  irPorAudio = true;
  rendition.display(cfi).catch(() => {}).finally(() => setTimeout(() => { irPorAudio = false; }, 900));
}
// si pasas la página a mano, el seguimiento espera un rato para no quitarte la página de las manos
function pausaSeguimiento() { manualHasta = Date.now() + 20000; }

/* --- Temporizador para dormir --- */
function ponerTemporizador(min) {
  clearTimeout(temporizador); temporizador = null; finDeCapitulo = false;
  if (au) au.minTemp = min || 0;
  if (min === 'cap') finDeCapitulo = true;
  else if (min) { au.hasta = Date.now() + min * 60000; temporizador = setTimeout(() => { reproductor.pause(); temporizador = null; pintarPanelAudio(); }, min * 60000); }
  if (au && (!min || min === 'cap')) au.hasta = null;
  pintarPanelAudio();
}

/* --- Bajar el audio al aparato (para escuchar sin gastar datos ni depender de la conexión) --- */
async function descargarAudio(alAvanzar) {
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch {}
  const cache = await caches.open(CACHE_AUDIO);
  const total = au.pistas.reduce((s, p) => s + p.tam, 0); let hecho = 0;
  for (const p of au.pistas) {
    if (await cache.match(claveCache(p.id))) { hecho += p.tam; continue; }
    const r = await drive('https://www.googleapis.com/drive/v3/files/' + p.id + '?alt=media');
    const contar = new TransformStream({ transform(trozo, ctl) { hecho += trozo.byteLength; alAvanzar(hecho / total); ctl.enqueue(trozo); } });
    await cache.put(claveCache(p.id), new Response(r.body.pipeThrough(contar), { headers:{ 'Content-Type':p.tipo, 'Content-Length':String(p.tam) } }));
  }
}
async function borrarAudioDelEquipo() {
  const cache = await caches.open(CACHE_AUDIO);
  for (const p of au.pistas) await cache.delete(claveCache(p.id));
}

/* --- Controles en la pantalla de bloqueo del teléfono --- */
function actualizarMediaSession() {
  if (!('mediaSession' in navigator) || !au) return;
  const l = libros.get(au.libroId), c = au.caps[au.cap] || au.caps[0], portada = l && portadaDe(l);
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title:c ? c.titulo : l.titulo, artist:(l && l.autor) || '', album:l ? l.titulo : '',
      artwork: portada ? [{ src:portada, sizes:'320x480', type:'image/jpeg' }] : [] });
  } catch {}
}
if ('mediaSession' in navigator) {
  const acciones = { play:() => reproductor.play(), pause:() => reproductor.pause(), seekbackward:() => saltar(-30), seekforward:() => saltar(30),
    previoustrack:() => au && irACapitulo(Math.max(0, au.cap - 1), true, seguirAudio), nexttrack:() => au && irACapitulo(Math.min(au.caps.length - 1, au.cap + 1), true, seguirAudio) };
  Object.entries(acciones).forEach(([k, f]) => { try { navigator.mediaSession.setActionHandler(k, f); } catch {} });
}

/* --- Pantalla --- */
function estadoAudio(t) { const e = $('estadoAudio'); if (e) e.textContent = t || ''; }
function pintarAudio() {
  const hay = !!au && !!libroActual && au.libroId === libroActual.id;
  $('miniAudio').classList.toggle('oculto', !hay);
  $('pildoraAudio').classList.toggle('oculto', !hay);
  $('lector').classList.toggle('conAudio', hay);
  const icono = reproductor.paused ? '▶' : '❚❚', etiqueta = reproductor.paused ? 'Reproducir audiolibro' : 'Pausar audiolibro';
  [$('audPlay'), $('pildoraAudio')].forEach(b => { b.textContent = icono; b.setAttribute('aria-label', etiqueta); });
  if (hay) { const c = au.caps[au.cap]; $('audCap').textContent = c ? c.titulo : ''; }
  pintarTiempoAudio();
  if (!$('panelAudio').classList.contains('oculto')) pintarPanelAudio();
}
function pintarTiempoAudio() {
  if (!au) return;
  const c = au.caps[au.cap]; if (!c) return;
  const fin = c.fin || reproductor.duration || 0, t = reproductor.currentTime - c.inicio;
  $('audTiempo').textContent = reloj(t) + (fin ? ' / ' + reloj(fin - c.inicio) : '');
  const barra = $('barraAudio');
  if (barra && fin) { barra.max = String(Math.round(fin - c.inicio)); if (!barra.arrastrando) barra.value = String(Math.round(t)); }
}
$('audPlay').onclick = alternarAudio;
$('pildoraAudio').onclick = e => { e.stopPropagation(); alternarAudio(); };
$('audAtras').onclick = () => saltar(-30);
$('audAdelante').onclick = () => saltar(30);
$('audMas').onclick = () => abrirPanelAudio();
$('botonAudio').onclick = () => abrirPanelAudio();

async function abrirPanelAudio() {
  cerrarPaneles();
  $('panelAudio').classList.remove('oculto');
  if (au && au.libroId === libroActual.id) { pintarPanelAudio(); return; }
  $('cuerpoAudio').replaceChildren(el('p', { class:'notaEstad', id:'estadoAudio', text:'Buscando el audiolibro en tu Drive…' }));
  try {
    const r = await prepararAudio(libroActual);
    if (r && !r.sinAudio) { pintarPanelAudio(); return; }
    pintarSinAudio(r);
  } catch (e) { $('cuerpoAudio').replaceChildren(el('p', { class:'error', text:'No se pudo buscar el audio: ' + e.message })); }
}
function pintarSinAudio(r) {
  const l = libroActual, carpetas = carpetasAudio || [];
  const elegir = async c => {
    l.audioCarpeta = c.id; if (!l.editados.includes('audioCarpeta')) l.editados.push('audioCarpeta');
    await cambioUsuario(l);
    $('cuerpoAudio').replaceChildren(el('p', { class:'notaEstad', id:'estadoAudio', text:'Abriendo el audio…' }));
    const r2 = await prepararAudio(l, true).catch(() => null);
    if (r2 && !r2.sinAudio) pintarPanelAudio(); else pintarSinAudio(r2);
  };
  const explicacion = r && r.sinAudio
    ? 'Encontré la carpeta «' + r.carpeta.name + '», pero no tiene archivos de audio (.m4b o .mp3).'
    : !carpetas.hayRaiz
      ? 'No encontré la carpeta «Audiolibros» en tu Drive. Créala, y adentro una carpeta por libro con el mismo nombre del libro y su archivo .m4b.'
      : 'No encontré una carpeta para este libro dentro de «Audiolibros». Ponle a la carpeta el mismo nombre del libro, o elígela aquí abajo.';
  $('cuerpoAudio').replaceChildren(
    el('p', { class:'notaEstad', id:'estadoAudio', text:explicacion }),
    carpetas.length ? el('div', { class:'campo' }, el('label', { text:'Elegir la carpeta de este libro' }),
      el('div', { class:'listaCarpetas' }, ...carpetas.map(c => el('button', { class: l.audioCarpeta === c.id ? 'activo' : '', text:c.name, onclick:() => elegir(c) })))) : null,
    el('div', { class:'acciones' }, el('button', { class:'principal', text:'Elegir en mi Drive', onclick:explorarDrive }), el('button', { text:'Buscar de nuevo', onclick:async () => {
      $('cuerpoAudio').replaceChildren(el('p', { class:'notaEstad', id:'estadoAudio', text:'Buscando…' }));
      const r2 = await prepararAudio(l, true).catch(() => null);
      if (r2 && !r2.sinAudio) pintarPanelAudio(); else pintarSinAudio(r2);
    } })));
}
/* Elegir a mano la carpeta o el archivo del audiolibro, recorriendo tu Drive */
function explorarDrive() {
  const l = libroActual, CARPETA = 'application/vnd.google-apps.folder';
  const pila = [{ id:'root', name:'Mi unidad' }];
  const lista = el('div', { class:'listaCarpetas explorador' });
  const ruta = el('div', { class:'rutaDrive' });
  const accion = el('div');
  const buscador = el('input', { type:'search', placeholder:'Buscar por nombre en tu Drive', 'aria-label':'Buscar en tu Drive' });
  const guardarEleccion = async (campo, id) => {
    l.audioCarpeta = campo === 'audioCarpeta' ? id : null; l.audioArchivo = campo === 'audioArchivo' ? id : null;
    ['audioCarpeta', 'audioArchivo'].forEach(k => { if (!l.editados.includes(k)) l.editados.push(k); });
    l.audioDesfase = 0;
    await cambioUsuario(l);
    $('cuerpoAudio').replaceChildren(el('p', { class:'notaEstad', id:'estadoAudio', text:'Abriendo el audio…' }));
    const r = await prepararAudio(l, true).catch(e => { estadoAudio('No se pudo abrir: ' + e.message); return null; });
    if (r && !r.sinAudio) pintarPanelAudio(); else pintarSinAudio(r);
  };
  const fila = f => f.mimeType === CARPETA
    ? el('button', { onclick:() => { pila.push({ id:f.id, name:f.name }); buscador.value = ''; abrir(); } }, el('span', { text:'📁  ' + f.name }), el('span', { class:'dur', text:'›' }))
    : el('button', { onclick:() => guardarEleccion('audioArchivo', f.id) }, el('span', { text:'♪  ' + f.name }), el('span', { class:'dur', text: f.size ? Math.round(f.size / 1048576) + ' MB' : '' }));
  const mostrar = (items, titulo, carpetaActual) => {
    const carpetas = items.filter(f => f.mimeType === CARPETA).sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric:true }));
    const audios = items.filter(f => f.mimeType !== CARPETA && esAudio(f)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric:true }));
    ruta.replaceChildren(
      pila.length > 1 && !titulo ? el('button', { class:'mini', text:'‹ Atrás', onclick:() => { pila.pop(); abrir(); } }) : null,
      el('span', { text: titulo || pila.map(x => x.name).join(' › ') }));
    lista.replaceChildren(...(carpetas.length || audios.length ? [...carpetas, ...audios].map(fila)
      : [el('p', { class:'notaEstad', style:'padding:10px 12px;margin:0', text: titulo ? 'No encontré nada con ese nombre.' : 'Esta carpeta no tiene subcarpetas ni audios.' })]));
    accion.replaceChildren(carpetaActual && audios.length
      ? el('button', { class:'principal', text: audios.length === 1 ? 'Usar el audio de esta carpeta' : 'Usar esta carpeta (' + audios.length + ' audios, en orden)', onclick:() => guardarEleccion('audioCarpeta', carpetaActual) })
      : el('p', { class:'notaEstad', text:'Entra a la carpeta del audiolibro y toca el archivo (♪), o usa la carpeta completa si el audio viene en varias partes.' }));
  };
  const cargando = () => lista.replaceChildren(el('p', { class:'notaEstad', style:'padding:10px 12px;margin:0', text:'Cargando…' }));
  const abrir = async () => {
    cargando();
    const actual = pila[pila.length - 1];
    try {
      const items = actual.id === 'compartidos'
        ? await listarDrive("sharedWithMe=true and trashed=false", 'id,name,size,mimeType')
        : await listarDrive("'" + actual.id + "' in parents and trashed=false", 'id,name,size,mimeType');
      mostrar(items, null, actual.id === 'compartidos' ? null : actual.id);
    } catch (e) { lista.replaceChildren(el('p', { class:'error', text:'No se pudo abrir: ' + e.message })); }
  };
  let pendiente = null;
  buscador.oninput = () => {
    clearTimeout(pendiente);
    const q = buscador.value.trim();
    if (q.length < 2) { abrir(); return; }
    pendiente = setTimeout(async () => {
      cargando();
      try {
        const items = await listarDrive("trashed=false and name contains '" + q.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'", 'id,name,size,mimeType');
        mostrar(items, 'Resultados para «' + q + '»', null);
      } catch (e) { lista.replaceChildren(el('p', { class:'error', text:'No se pudo buscar: ' + e.message })); }
    }, 400);
  };
  $('cuerpoAudio').replaceChildren(
    el('p', { class:'notaEstad', id:'estadoAudio', text:'Elige el audiolibro de «' + l.titulo + '».' }),
    buscador,
    el('div', { class:'opciones', style:'margin:8px 0' },
      el('button', { text:'Mi unidad', onclick:() => { pila.length = 1; pila[0] = { id:'root', name:'Mi unidad' }; buscador.value = ''; abrir(); } }),
      el('button', { text:'Compartidos conmigo', onclick:() => { pila.length = 1; pila[0] = { id:'compartidos', name:'Compartidos conmigo' }; buscador.value = ''; abrir(); } })),
    ruta, lista, accion,
    el('button', { class:'mini', style:'margin-top:8px', text:'Volver', onclick:() => { au && au.libroId === l.id ? pintarPanelAudio() : abrirPanelAudio(); } }));
  abrir();
}

async function pintarPanelAudio() {
  if (!au || $('panelAudio').classList.contains('oculto')) return;
  const l = libros.get(au.libroId), c = au.caps[au.cap] || au.caps[0];
  const barra = el('input', { type:'range', id:'barraAudio', min:'0', step:'1', 'aria-label':'Avance en el capítulo' });
  barra.oninput = () => { barra.arrastrando = true; };
  barra.onchange = () => { barra.arrastrando = false; reproductor.currentTime = c.inicio + parseFloat(barra.value); };
  const chips = (opciones, actual, alElegir) => el('div', { class:'opciones' }, ...opciones.map(([v, t]) => el('button', { class: v === actual ? 'activo' : '', text:t, onclick:() => alElegir(v) })));
  const vel = chips([0.8, 1, 1.1, 1.2, 1.3, 1.5, 1.75, 2].map(v => [v, String(v).replace('.', ',') + '×']), velAudio, v => {
    velAudio = v; guardarLocal('velAudio', v); reproductor.playbackRate = v; pintarPanelAudio();
  });
  const actualTemp = finDeCapitulo ? 'cap' : temporizador ? 'x' : 0;
  const temp = chips([[0, 'Apagado'], [15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '1 hora'], ['cap', 'Fin del capítulo']], actualTemp, ponerTemporizador);
  const restaTemp = temporizador && au.hasta ? el('p', { class:'notaEstad', text:'Se apaga en ' + duracion((au.hasta - Date.now()) / 1000) + '.' }) : null;
  const seguir = el('input', { type:'checkbox' }); seguir.checked = seguirAudio;
  seguir.onchange = () => { seguirAudio = seguir.checked; guardarLocal('seguirAudio', seguirAudio); };
  // emparejar: a qué capítulo del libro corresponde el del audio
  const j = tocDeCap(au.cap);
  const mover = async d => {
    if (au.mapa[au.cap] < 0) return;
    l.audioDesfase = (l.audioDesfase || 0) + d;
    if (!l.editados.includes('audioDesfase')) l.editados.push('audioDesfase');
    await cambioUsuario(l); llevarTextoAlAudio(); pintarPanelAudio();
  };
  const pareja = el('div', { class:'parejaCap' },
    el('button', { 'aria-label':'Capítulo anterior del libro', text:'◀', onclick:() => mover(-1) }),
    el('span', { text: j >= 0 ? tocPlano[j].label.trim() : 'Sin pareja en el libro' }),
    el('button', { 'aria-label':'Capítulo siguiente del libro', text:'▶', onclick:() => mover(1) }));
  // en el aparato
  const enEquipo = (await Promise.all(au.pistas.map(estaEnEquipo))).every(Boolean);
  const pesoMB = Math.round(au.pistas.reduce((s, p) => s + p.tam, 0) / 1048576);
  const avance = el('p', { class:'notaEstad' });
  const botonBajar = enEquipo
    ? el('button', { text:'Quitar del aparato (' + pesoMB + ' MB)', onclick:async () => { await borrarAudioDelEquipo(); pintarPanelAudio(); } })
    : el('button', { text:'Descargar al aparato (' + pesoMB + ' MB)', onclick:async e => {
      e.target.disabled = true;
      try { await descargarAudio(f => { avance.textContent = 'Descargando… ' + Math.round(f * 100) + '%'; }); avance.textContent = 'Listo: ya puedes escucharlo sin conexión.'; }
      catch (err) { avance.textContent = 'No se pudo descargar: ' + err.message; }
      pintarPanelAudio();
    } });
  const lista = el('div', { class:'listaCapsAudio' }, ...au.caps.map((cap, i) => el('button', { class: i === au.cap ? 'activo' : '', onclick:() => irACapitulo(i, true, seguirAudio) },
    el('span', { text:cap.titulo }), el('span', { class:'dur', text: cap.fin ? reloj(cap.fin - cap.inicio) : '' }))));
  $('cuerpoAudio').replaceChildren(
    ...(esGabinete() ? radioAntigua(c, barra, restaTemp) : [
    el('div', { class:'capAudio', text:c ? c.titulo : '' }),
    barra, el('div', { class:'tiempoAudio' }, el('span', { id:'audTiempoPanel' })),
    el('div', { class:'controlesAudio' },
      el('button', { 'aria-label':'Capítulo anterior', text:'⏮', onclick:() => irACapitulo(Math.max(0, au.cap - 1), !reproductor.paused, seguirAudio) }),
      el('button', { 'aria-label':'Retroceder 30 segundos', text:'↺30', onclick:() => saltar(-30) }),
      el('button', { class:'grande', 'aria-label': reproductor.paused ? 'Reproducir' : 'Pausar', text: reproductor.paused ? '▶' : '❚❚', onclick:alternarAudio }),
      el('button', { 'aria-label':'Adelantar 30 segundos', text:'30↻', onclick:() => saltar(30) }),
      el('button', { 'aria-label':'Capítulo siguiente', text:'⏭', onclick:() => irACapitulo(Math.min(au.caps.length - 1, au.cap + 1), !reproductor.paused, seguirAudio) })),
    el('p', { class:'notaEstad', id:'estadoAudio' }),
    el('div', { class:'campo' }, el('label', { text:'Velocidad' }), vel),
    el('div', { class:'campo' }, el('label', { text:'Apagar automáticamente' }), temp, restaTemp)]),
    el('label', { class:'check' }, seguir, 'El texto sigue al audio'),
    el('div', { class:'campo' }, el('label', { text:'Cómo lo sigue' }),
      chips([['capitulo', 'Normal (por capítulo)'], ['aprox', 'Aproximado (pasa las páginas)']], modoAudio, v => {
        modoAudio = v; guardarLocal('modoAudio', v); if (v === 'aprox') { seguirAudio = true; guardarLocal('seguirAudio', true); prepararUbicacionesFinas(); }
        pintarPanelAudio();
      }),
      modoAudio === 'aprox' ? el('p', { class:'notaEstad', text:'Calcula por dónde va el narrador y pasa la página sola. Puede ir un párrafo adelante o atrás; se reajusta en cada capítulo. Si pasas la página a mano, espera 20 segundos antes de seguir.' }) : null),
    el('div', { class:'campo' }, el('label', { text:'Este capítulo del audio va con este del libro' }), pareja,
      el('div', { class:'opciones', style:'margin-top:8px' },
        el('button', { text:'Llevar el texto al audio', onclick:() => { tocActual = -2; llevarTextoAlAudio(); cerrarPanelAudio(); } }),
        el('button', { text:'Llevar el audio al texto', onclick:() => { const i = capDeToc(tocActual); if (i >= 0) irACapitulo(i, !reproductor.paused, false); } }))),
    el('div', { class:'campo' }, el('label', { text:'Capítulos del audio' }), lista),
    el('div', { class:'campo' }, el('label', { text:'En este aparato' }), botonBajar, avance),
    el('p', { class:'notaEstad', text:(au.carpeta.id ? 'Carpeta: ' : 'Archivo: ') + (au.carpeta.name || '') + (au.carpeta.id ? ' · ' + au.pistas.length + (au.pistas.length === 1 ? ' archivo' : ' archivos') : '') }),
    el('button', { class:'mini', text:'Elegir otro audio en mi Drive', onclick:explorarDrive }),
    el('button', { class:'mini', style:'margin-left:6px', text:'Revisar por qué no suena', onclick:e => { const caja = el('pre', { class:'diagAudio' }); e.target.after(caja); diagnosticoAudio(caja); } }));
  pintarTiempoAudio();
  $('audTiempoPanel').textContent = $('audTiempo').textContent;
}
/* Revisar por qué no suena: junta datos para saber qué pasa */
async function diagnosticoAudio(caja) {
  const p = au.pistas[au.pista] || au.pistas[0], lineas = [];
  const poner = t => { lineas.push(t); caja.textContent = lineas.join('\n'); };
  poner('Archivo: ' + p.nombre + ' · ' + Math.round(p.tam / 1048576) + ' MB');
  poner('Ayudante de la app: ' + (await hayAyudanteDeAudio() ? 'listo' : navigator.serviceWorker && navigator.serviceWorker.controller ? 'versión antigua' : 'no activo') + (au.sinAyudante ? ' (usando descarga)' : ''));
  poner('Reproductor: estado ' + reproductor.readyState + '/' + reproductor.networkState + (reproductor.error ? ' · error ' + reproductor.error.code + ' ' + (reproductor.error.message || '') : '') + ' · volumen ' + Math.round(reproductor.volume * 100) + '%' + (reproductor.muted ? ' (silenciado)' : '') + ' · t=' + Math.round(reproductor.currentTime));
  if (reproductor.src.includes('/audio/')) try {
    const r = await fetch(reproductor.src, { headers:{ Range:'bytes=0-15' } });
    poner('Pedido del audio: ' + r.status + ' ' + (r.headers.get('content-type') || ''));
  } catch (e) { poner('Pedido del audio falló: ' + e.message); }
  try {
    const h = await rango(p.id, 0, Math.min(p.tam - 1, 2000000));
    const txt = new TextDecoder('latin1').decode(h);
    const i = txt.indexOf('stsd');
    let codec = '?';
    for (let k = i; k >= 0 && k < txt.length; k = txt.indexOf('stsd', k + 4)) { const c = txt.substr(k + 16, 4); if (c !== 'text' && /^[\x20-\x7e]{4}$/.test(c)) { codec = c; break; } }
    const nombres = { mp4a:'AAC', 'ec-3':'Dolby E-AC-3', 'ac-3':'Dolby AC-3', alac:'Apple Lossless', 'Opus':'Opus', fLaC:'FLAC', mp3:'MP3' };
    const prueba = { 'ec-3':'audio/mp4; codecs="ec-3"', 'ac-3':'audio/mp4; codecs="ac-3"', mp4a:'audio/mp4; codecs="mp4a.40.2"', alac:'audio/mp4; codecs="alac"' }[codec];
    poner('Formato: ' + (nombres[codec] || codec) + (prueba ? ' · este navegador ' + (reproductor.canPlayType(prueba) ? 'lo reproduce' : 'NO lo reproduce') : '') + (i < 0 ? ' (datos al final del archivo)' : ''));
  } catch (e) { poner('Formato: no se pudo leer (' + e.message + ')'); }
}
/* En el gabinete, el reproductor es una radio antigua: dial de capítulos, perillas de velocidad y temporizador */
function radioAntigua(c, barra, restaTemp) {
  const VELS = [0.8, 1, 1.1, 1.2, 1.3, 1.5, 1.75, 2];
  const TEMPS = [[0, 'Apagado'], [15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '1 hora'], ['cap', 'Fin cap.']];
  const perilla = (titulo, valor, i, total, alTocar, etiqueta) => {
    const b = el('button', { class:'perilla', 'aria-label':etiqueta, onclick:alTocar }, el('span', { class:'valorPerilla', text:valor }), el('span', { class:'aguja', 'aria-hidden':'true' }));
    b.style.setProperty('--ang', (total > 1 ? -120 + 240 * i / (total - 1) : 0) + 'deg');
    return el('div', { class:'grupoPerilla' }, b, el('span', { class:'nomPerilla', text:titulo }));
  };
  const iv = Math.max(0, VELS.indexOf(velAudio));
  const tActual = finDeCapitulo ? 'cap' : temporizador ? (au.minTemp || 0) : 0;
  const it = Math.max(0, TEMPS.findIndex(t => t[0] === tActual));
  // dial: los capítulos cercanos, como estaciones; la aguja muestra cuánto va del capítulo
  const desde = Math.max(0, Math.min(au.cap - 2, au.caps.length - 6)), hasta = Math.min(au.caps.length, desde + 6);
  const enDial = []; for (let i = desde; i < hasta; i++) enDial.push(i);
  const fin = c && (c.fin || reproductor.duration), avance = c && fin ? Math.max(0, Math.min(1, (reproductor.currentTime - c.inicio) / (fin - c.inicio))) : 0;
  const aguja = el('span', { class:'agujaDial', id:'agujaDial', 'aria-hidden':'true' });
  aguja.style.left = ((enDial.indexOf(au.cap) + avance) / enDial.length * 100) + '%';
  const dial = el('div', { class:'dial' },
    el('div', { class:'numsDial' }, ...enDial.map(i => el('button', { class: i === au.cap ? 'activo' : '', 'aria-label':'Ir a ' + au.caps[i].titulo, text:String(i + 1), onclick:() => irACapitulo(i, !reproductor.paused, seguirAudio) }))),
    el('div', { class:'rayasDial', 'aria-hidden':'true' }), aguja,
    el('div', { class:'nomDial', text:'capítulos' }));
  barra.classList.add('barraRadio');
  return [el('div', { class:'radio' },
    el('div', { class:'parlante', 'aria-hidden':'true' }),
    el('div', { class:'capRadio', text:c ? c.titulo : '' }),
    el('div', { class:'tiempoAudio' }, el('span', { id:'audTiempoPanel' })),
    dial, barra,
    el('div', { class:'controlesAudio' },
      el('button', { 'aria-label':'Capítulo anterior', text:'⏮', onclick:() => irACapitulo(Math.max(0, au.cap - 1), !reproductor.paused, seguirAudio) }),
      el('button', { class:'redondo', 'aria-label':'Retroceder 30 segundos', text:'↺30', onclick:() => saltar(-30) }),
      el('button', { class:'grande', 'aria-label': reproductor.paused ? 'Reproducir' : 'Pausar', text: reproductor.paused ? '▶' : '❚❚', onclick:alternarAudio }),
      el('button', { class:'redondo', 'aria-label':'Adelantar 30 segundos', text:'30↻', onclick:() => saltar(30) }),
      el('button', { 'aria-label':'Capítulo siguiente', text:'⏭', onclick:() => irACapitulo(Math.min(au.caps.length - 1, au.cap + 1), !reproductor.paused, seguirAudio) })),
    el('div', { class:'perillas' },
      perilla('Velocidad', String(velAudio).replace('.', ',') + '×', iv, VELS.length, () => {
        velAudio = VELS[(iv + 1) % VELS.length]; guardarLocal('velAudio', velAudio); reproductor.playbackRate = velAudio; pintarPanelAudio();
      }, 'Velocidad ' + velAudio + ', toca para cambiar'),
      el('div', { class:'grupoPerilla centro' }, el('span', { class:'tintaRadio', text: seguirAudio ? 'El texto sigue' : 'El texto no sigue' }), el('span', { class:'nomPerilla', text: seguirAudio ? (modoAudio === 'aprox' ? 'aproximado' : 'por capítulo') : '' })),
      perilla('Dormir', TEMPS[it][1], it, TEMPS.length, () => ponerTemporizador(TEMPS[(it + 1) % TEMPS.length][0]), 'Apagar: ' + TEMPS[it][1] + ', toca para cambiar')),
    restaTemp), el('p', { class:'notaEstad', id:'estadoAudio' })];
}
// la aguja del dial avanza mientras suena
reproductor.addEventListener('timeupdate', () => {
  const a = $('agujaDial'); if (!a || !au) return;
  const c = au.caps[au.cap], fin = c && (c.fin || reproductor.duration); if (!c || !fin) return;
  const botones = [...document.querySelectorAll('.numsDial button')], k = botones.findIndex(b => b.classList.contains('activo'));
  if (k < 0) return;
  a.style.left = ((k + Math.max(0, Math.min(1, (reproductor.currentTime - c.inicio) / (fin - c.inicio)))) / botones.length * 100) + '%';
});
function cerrarPanelAudio() { $('panelAudio').classList.add('oculto'); }
reproductor.addEventListener('timeupdate', () => { const t = $('audTiempoPanel'); if (t) t.textContent = $('audTiempo').textContent; });

/* Al abrir un libro: si tiene audiolibro en Drive, el botón de los audífonos se marca */
async function revisarAudioDisponible(l) {
  $('botonAudio').classList.remove('conAudio');
  try {
    const carpetas = await cargarCarpetasAudio();
    if (libroActual === l && carpetaDeLibro(l, carpetas)) $('botonAudio').classList.add('conAudio');
  } catch {}
}
