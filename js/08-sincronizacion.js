/* ---------- Sincronización con la tablet (un archivo en tu Drive) ----------
   Guarda en "Lector - datos de sincronizacion.json": estado, página, colecciones, sagas,
   portadas elegidas y ajustes de lectura. Si dos dispositivos cambian lo mismo,
   gana el cambio más reciente. */
const NOMBRE_DATOS = 'Lector - datos de sincronizacion.json';
let idDatos = leerLocal('idDatos'), subiendo = false, subidaPendiente = null, ultimaSync = 0;

async function driveEnviar(url, opciones) {
  if (!token) await pedirToken();
  const hacer = () => fetch(url, Object.assign({}, opciones, { headers: Object.assign({ Authorization: 'Bearer ' + token }, opciones.headers || {}) }));
  let r = await hacer();
  if (r.status === 401) { await pedirToken(); r = await hacer(); }
  if (!r.ok) throw new Error('Drive respondió ' + r.status);
  return r;
}

async function buscarArchivoDatos() {
  if (idDatos) return idDatos;
  const q = encodeURIComponent("name='" + NOMBRE_DATOS + "' and trashed=false");
  const d = await (await drive('https://www.googleapis.com/drive/v3/files?q=' + q + '&fields=files(id)&orderBy=modifiedTime desc')).json();
  idDatos = d.files && d.files[0] ? d.files[0].id : null;
  if (idDatos) guardarLocal('idDatos', idDatos);
  return idDatos;
}

async function leerDatosRemotos() {
  const id = await buscarArchivoDatos();
  if (!id) return null;
  try { return await (await drive('https://www.googleapis.com/drive/v3/files/' + id + '?alt=media')).json(); }
  catch (e) { if (/404/.test(e.message)) { idDatos = null; guardarLocal('idDatos', null); return null; } throw e; }
}

function mezclar(remoto) {
  let cambiosAqui = false;
  remoto = remoto || {};
  const rl = remoto.libros || {};
  for (const [id, r] of Object.entries(rl)) {
    const l = libros.get(id); if (!l) continue;
    if ((r.td || 0) > (l.tDatos || 0)) {
      l.estado = r.e || l.estado; l.colecciones = r.col || [];
      Object.entries(r.ed || {}).forEach(([k, v]) => { l[k] = v; if (!l.editados.includes(k)) l.editados.push(k); });
      l.portadaPersonal = r.pp || null; if ('lp' in r) { l.lomoPersonal = r.lp; l.lomoProp = r.lr; } if ('cl' in r) l.colorLomo = r.cl; if ('tl' in r) l.tituloLomo = r.tl; l.calificacion = r.cal || null; if (r.fin) l.terminado = r.fin; l.tDatos = r.td; cambiosAqui = true;
    }
    const abierto = libroActual && libroActual.id === id && !!rendition;   // mientras se está abriendo, todavía acepta lo remoto
    if ((r.ul || 0) > (l.ultimoLeido || 0) && !abierto) {
      l.cfi = r.cfi; l.pct = r.pct; l.ultimoLeido = r.ul; cambiosAqui = true;
    } else if (abierto && (r.ul || 0) > (l.ultimoLeido || 0) && r.cfi && r.cfi !== l.cfi) ofrecerPosicion(l, r);
    if ((r.hb || 0) > (l.hcBuscado || 0)) { l.hc = r.hc || null; l.hcBuscado = r.hb; cambiosAqui = true; }
    if ((r.at || 0) > (l.audioT || 0) && !(au && au.libroId === id)) { l.audioPos = r.ap; l.audioT = r.at; cambiosAqui = true; }
    if (r.m) {
      const antes = huellaMarcas(l), subsAntes = l.subrayados || [];
      l.marcasBorradas = unirBorrados(l.marcasBorradas, r.m.x);
      l.subrayados = unirMarcas(l.subrayados, r.m.s, l.marcasBorradas);
      l.marcadores = unirMarcas(l.marcadores, r.m.b, l.marcasBorradas);
      l.tMarcas = Math.max(l.tMarcas || 0, r.m.t || 0);
      if (huellaMarcas(l) !== antes) {
        cambiosAqui = true;
        if (abierto) {
          const quedan = new Set(l.subrayados.map(x => x.id));
          subsAntes.filter(x => !quedan.has(x.id)).forEach(x => { try { rendition.annotations.remove(x.cfi, 'highlight'); } catch {} });
          try { pintarTodasLasMarcas(); } catch {} actualizarBotonMarcador(); pintarListasMarcas();
        }
      }
    }
  }
  for (const [k, r] of Object.entries(remoto.sagas || {})) {
    if ((r.t || 0) > ((sagasConfig[k] || {}).t || 0)) { sagasConfig[k] = r; cambiosAqui = true; }
  }
  if (remoto.colecciones && (remoto.colecciones.t || 0) > (leerLocal('tColecciones') || 0)) {
    colecciones = remoto.colecciones.lista || []; guardarLocal('tColecciones', remoto.colecciones.t); cambiosAqui = true;
  }
  if (unirEstadoCategorias(remoto.estadoCategorias)) cambiosAqui = true;
  // las creadas en el otro aparato se suman; las borradas en cualquiera de los dos se quitan
  for (const c of (remoto.colecciones && remoto.colecciones.lista) || []) if (!colecciones.includes(c) && !categoriaBorrada(c) && estadoCategorias[c]) { colecciones.push(c); cambiosAqui = true; }
  if (quitarCategoriasBorradas()) cambiosAqui = true;
  if (remoto.vocabulario && (remoto.vocabulario.t || 0) > (leerLocal('tVocab') || 0)) {
    vocabulario = remoto.vocabulario.lista || []; guardarLocal('tVocab', remoto.vocabulario.t); DB.escribir('vocabulario', vocabulario); cambiosAqui = true;
  }
  if (remoto.ajustes && (leerLocal('aparatoNuevo') || (remoto.ajustes.t || 0) > (ajustes.t || 0))) { ajustes = Object.assign({}, AJUSTES_BASE, remoto.ajustes); aplicarAjustes(); }
  if (remoto.tiempos) { const antes = JSON.stringify(tiempos); tiempos = unirTiempos(tiempos, remoto.tiempos); if (JSON.stringify(tiempos) !== antes) DB.escribir('tiempos', tiempos); }

  // armar lo que se sube: lo de aquí + lo remoto de libros que este dispositivo aún no conoce
  const salida = { v:1, libros:Object.assign({}, rl), sagas:Object.assign({}, remoto.sagas || {}, sagasConfig),
    colecciones:{ lista:colecciones, t:leerLocal('tColecciones') || 0 }, estadoCategorias, vocabulario:{ lista:vocabulario, t:leerLocal('tVocab') || 0 }, ajustes, tiempos };
  for (const l of libros.values()) {
    const ed = {}; l.editados.forEach(k => { ed[k] = l[k]; });
    const previo = rl[l.id] || {};
    const td = Math.max(l.tDatos || 0, previo.td || 0), ul = Math.max(l.ultimoLeido || 0, previo.ul || 0);
    const tm = Math.max(l.tMarcas || 0, (previo.m && previo.m.t) || 0);
    const hb = Math.max(l.hcBuscado || 0, previo.hb || 0);
    const at = Math.max(l.audioT || 0, previo.at || 0);
    if (!td && !ul && !tm && !hb && !at) continue;
    // si lo remoto es más nuevo (libro abierto aquí), se conserva lo remoto
    const pos = (previo.ul || 0) > (l.ultimoLeido || 0) ? { cfi:previo.cfi, pct:previo.pct } : { cfi:l.cfi, pct:l.pct };
    const m = l.tMarcas || previo.m ? { s:l.subrayados || [], b:l.marcadores || [], x:l.marcasBorradas || {}, t:tm } : undefined;   // ya unidas arriba
    salida.libros[l.id] = { e:l.estado, col:l.colecciones, ed, pp:l.portadaPersonal || null, lp:l.lomoPersonal || null, lr:l.lomoProp || null, cl:l.colorLomo || null, tl:l.tituloLomo || null, cal:l.calificacion || null, fin:l.terminado || null, hc:(previo.hb || 0) > (l.hcBuscado || 0) ? previo.hc : (l.hc || null), hb, td, cfi:pos.cfi, pct:pos.pct, ul, m,
      ap:(previo.at || 0) > (l.audioT || 0) ? previo.ap : (l.audioPos || null), at:at || undefined };
  }
  return { cambiosAqui, salida };
}

async function subirDatos(salida) {
  const cuerpo = JSON.stringify(salida);
  const id = await buscarArchivoDatos();
  if (id) {
    await driveEnviar('https://www.googleapis.com/upload/drive/v3/files/' + id + '?uploadType=media',
      { method:'PATCH', headers:{ 'Content-Type':'application/json' }, body:cuerpo });
  } else {
    const limite = 'lector' + Date.now();
    const meta = JSON.stringify({ name:NOMBRE_DATOS, mimeType:'application/json' });
    const multi = `--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${limite}\r\nContent-Type: application/json\r\n\r\n${cuerpo}\r\n--${limite}--`;
    const r = await (await driveEnviar('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      { method:'POST', headers:{ 'Content-Type':'multipart/related; boundary=' + limite }, body:multi })).json();
    idDatos = r.id; guardarLocal('idDatos', idDatos);
  }
}

let sincroEnCurso = null, sincroOtraVez = false;
function sincronizar() {
  if (!token) return Promise.resolve();
  // si ya se está subiendo, lo nuevo no va en esa subida: se hace otra apenas termine
  if (subiendo) { sincroOtraVez = true; return sincroEnCurso; }
  // con el permiso vencido, Google solo deja renovarlo tocando algo
  if (sesionVencida() && !(navigator.userActivation && navigator.userActivation.isActive)) { avisarSesion(); return Promise.resolve(); }
  subiendo = true;
  sincroEnCurso = (async () => {
    try { do { sincroOtraVez = false; await hacerSincronizacion(); } while (sincroOtraVez); }
    finally { subiendo = false; }
  })();
  return sincroEnCurso;
}
function sesionVencida() { const s = leerLocal('sesion'); return !!s && s.vence <= Date.now(); }
let avisoSesionCerrado = 0;
function avisarSesion() {
  if (!navigator.onLine || $('avisoSesion') || Date.now() - avisoSesionCerrado < 15 * 60000) return;
  const caja = el('div', { id:'avisoSesion', class:'avisoSiguiente', style:'position:fixed;z-index:61' },
    el('div', { style:'flex:1;min-width:0;font-weight:700', text:'Drive se desconectó: tu avance no se está subiendo' }),
    el('button', { class:'principal', style:'width:auto', text:'Reconectar', onclick:async () => {
      try { await pedirToken(); caja.remove(); await sincronizar(); } catch (e) { console.warn('No se pudo reconectar', e); } } }),
    el('button', { text:'✕', 'aria-label':'Cerrar aviso', style:'border:none;background:none', onclick:() => { avisoSesionCerrado = Date.now(); caja.remove(); } }));
  document.body.append(caja);
}
/* ---------- Copias de seguridad ----------
   Antes de sobrescribir los datos en Drive se guarda una copia de lo que había (una por día, se conservan 10). */
const NOMBRE_RESPALDO = 'Lector - respaldo ';
const COPIAS_MAX = 10;
const hoyLocal = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
async function listarRespaldos() {
  const q = encodeURIComponent("name contains '" + NOMBRE_RESPALDO.trim() + "' and trashed=false");
  const d = await (await drive('https://www.googleapis.com/drive/v3/files?q=' + q + '&orderBy=name%20desc&pageSize=100&fields=files(id,name)')).json();
  return (d.files || []).filter(f => f.name.startsWith(NOMBRE_RESPALDO)).sort((a, b) => b.name.localeCompare(a.name));
}
async function respaldar(remoto) {
  if (!remoto || !Object.keys(remoto.libros || {}).length || leerLocal('diaRespaldo') === hoyLocal()) return;
  try {
    const nombre = NOMBRE_RESPALDO + hoyLocal() + '.json';
    let copias = await listarRespaldos();
    if (!copias.some(f => f.name === nombre)) {
      const limite = 'lector' + Date.now();
      const meta = JSON.stringify({ name:nombre, mimeType:'application/json' });
      const multi = `--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${limite}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(remoto)}\r\n--${limite}--`;
      const nueva = await (await driveEnviar('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
        { method:'POST', headers:{ 'Content-Type':'multipart/related; boundary=' + limite }, body:multi })).json();
      copias = [{ id:nueva.id, name:nombre }, ...copias];
    }
    guardarLocal('diaRespaldo', hoyLocal());
    for (const vieja of copias.slice(COPIAS_MAX))   // van a la papelera de Drive
      await driveEnviar('https://www.googleapis.com/drive/v3/files/' + vieja.id, { method:'PATCH', headers:{ 'Content-Type':'application/json' }, body:'{"trashed":true}' });
  } catch (e) { console.warn('No se pudo hacer la copia de seguridad', e); }
}
/* Recuperar SUMA lo que falte; con conPagina además vuelve cada libro al lugar que tenía en la copia */
async function recuperarCopia(copia, conPagina) {
  let marcas = 0, palabras = 0, paginas = 0;
  const clave = x => x.cfi + '|' + (x.texto || '');
  for (const [id, r] of Object.entries(copia.libros || {})) {
    const l = libros.get(id); if (!l) continue;
    let cambio = false;
    for (const [campo, origen] of [['subrayados', r.m && r.m.s], ['marcadores', r.m && r.m.b]]) {
      const hay = new Set((l[campo] || []).map(clave));
      // con identificador nuevo, para que el borrado anterior no vuelva a quitarlos
      const faltan = (origen || []).filter(x => !hay.has(clave(x))).map(x => Object.assign({}, x, { id:nuevoId(), t:Date.now() }));
      if (faltan.length) { l[campo] = [...(l[campo] || []), ...faltan]; l.tMarcas = Date.now(); marcas += faltan.length; cambio = true; }
    }
    if (!l.calificacion && r.cal) { l.calificacion = r.cal; l.tDatos = Date.now(); cambio = true; }
    if (conPagina && r.cfi && r.cfi !== l.cfi) { l.cfi = r.cfi; l.pct = r.pct; l.ultimoLeido = Date.now(); paginas++; cambio = true; }
    if (cambio) await guardarLibro(l);
  }
  const clavePalabra = v => (v.palabra || '') + '|' + (v.libroId || '');
  const hay = new Set(vocabulario.map(clavePalabra));
  const nuevas = ((copia.vocabulario && copia.vocabulario.lista) || []).filter(v => !hay.has(clavePalabra(v)));
  if (nuevas.length) { vocabulario = [...vocabulario, ...nuevas]; palabras = nuevas.length; guardarVocabulario(); }
  programarSubida(); pintar();
  return { marcas, palabras, paginas };
}
async function abrirRespaldos() {
  const caja = el('div', { class:'botonesCol' }, el('p', { text:'Buscando copias en Drive…' }));
  abrirHoja('Copias de seguridad', caja);
  const texto = t => el('p', { style:'font-size:13px;color:var(--suave)', text:t });
  try {
    const copias = await listarRespaldos();
    const protegido = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false;
    const pie = texto(protegido ? 'Los libros descargados están protegidos contra el borrado automático.' : 'Este aparato todavía puede borrar los libros descargados si le falta espacio.');
    if (!copias.length) { caja.replaceChildren(texto('Todavía no hay copias. Se crea una sola, cada día que la app sincroniza.'), pie); return; }
    const elegir = copia => {
      const fecha = copia.name.slice(NOMBRE_RESPALDO.length).replace('.json', '');
      const usar = conPagina => async () => {
        caja.replaceChildren(texto('Recuperando…'));
        try {
          const datos = await (await drive('https://www.googleapis.com/drive/v3/files/' + copia.id + '?alt=media')).json();
          const n = await recuperarCopia(datos, conPagina);
          caja.replaceChildren(texto('Listo. Marcas recuperadas: ' + n.marcas + ' · palabras: ' + n.palabras + (conPagina ? ' · páginas cambiadas: ' + n.paginas : '')));
        } catch (e) { caja.replaceChildren(texto('No se pudo recuperar: ' + e.message)); }
      };
      caja.replaceChildren(
        texto('Copia del ' + fecha + '. Se agregan los subrayados, marcadores y palabras que falten, incluso los que borraste a propósito. No se borra nada.'),
        el('button', { class:'principal', text:'Recuperar lo que falta', onclick:usar(false) }),
        el('button', { text:'Recuperar y volver a las páginas de ese día', onclick:usar(true) }));
    };
    caja.replaceChildren(...copias.map(c => el('button', { text:c.name.slice(NOMBRE_RESPALDO.length).replace('.json', ''), onclick:() => elegir(c) })), pie);
  } catch (e) { caja.replaceChildren(texto('No se pudieron leer las copias: ' + e.message)); }
}

async function hacerSincronizacion() {
  try {
    const remoto = await leerDatosRemotos();
    await respaldar(remoto);
    const { cambiosAqui, salida } = mezclar(remoto);
    if (cambiosAqui) {
      await Promise.all([...libros.values()].map(l => DB.poner(l)));
      await guardarSagas(); await guardarColecciones();
      if ($('lector').classList.contains('oculto')) pintar();
    }
    await subirDatos(salida);
    guardarLocal('aparatoNuevo', false);
    ultimaSync = Date.now();
    if ($('avisoSesion')) $('avisoSesion').remove();
  } catch (e) {
    console.warn('No se pudo sincronizar', e);
    if (sesionVencida() || /401|popup/.test(e.message)) avisarSesion();
  }
}
function programarSubida() {
  clearTimeout(subidaPendiente);
  subidaPendiente = setTimeout(sincronizar, 4000);
}
// con la app abierta, cada minuto trae lo que hayas hecho en el otro aparato
setInterval(() => { if (document.visibilityState === 'visible' && token && Date.now() - ultimaSync > 55000) sincronizar(); }, 60000);
// al volver a la app (por ejemplo, después de leer en la tablet) trae lo último
function guardarYa() {
  if (!guardadoPendiente || !libroActual) return false;
  clearTimeout(guardadoPendiente); guardadoPendiente = null;
  guardarLibro(libroActual); return true;
}
window.addEventListener('pagehide', guardarYa);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && guardarYa()) { clearTimeout(subidaPendiente); sincronizar(); return; }
  if (document.visibilityState === 'visible' && token && Date.now() - ultimaSync > 15000) sincronizar();
  if (document.visibilityState === 'hidden' && subidaPendiente) { clearTimeout(subidaPendiente); sincronizar(); }
});

function cambioUsuario(l) { l.tDatos = Date.now(); programarSubida(); return guardarLibro(l); }

/* ---------- Recap de sagas: resumen con IA (Gemini) hecho a partir de tus propios EPUB ---------- */
const MODELOS_IA = ['gemini-3.8-flash', 'gemini-flash-latest'];
const claveIA = () => (ajustes.ia || '').trim();
async function pedirIA(instruccion, texto) {
  let ultimo = 'sin respuesta';
  for (const modelo of MODELOS_IA) {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + modelo + ':generateContent', {
      method:'POST', headers:{ 'Content-Type':'application/json', 'x-goog-api-key':claveIA() },
      body:JSON.stringify({ systemInstruction:{ parts:[{ text:instruccion }] }, contents:[{ role:'user', parts:[{ text:texto }] }] }) });
    if (res.status === 404) { ultimo = 'el modelo de IA ya no está disponible'; continue; }
    if (res.status === 429) throw new Error('llegaste al límite gratuito de la IA. Espera un minuto (o hasta mañana) e inténtalo de nuevo.');
    if (res.status === 400 || res.status === 401 || res.status === 403) throw new Error('la IA rechazó la solicitud (' + res.status + '). Revisa la clave.');
    if (!res.ok) throw new Error('la IA respondió ' + res.status);
    const d = await res.json();
    const salida = (((d.candidates || [])[0] || {}).content || {}).parts;
    const t = (salida || []).filter(x => !x.thought).map(x => x.text || '').join('').trim();
    if (!t) throw new Error('la IA no devolvió texto');
    return t;
  }
  throw new Error(ultimo);
}
/* Texto de un EPUB en orden de lectura; "hasta" deja fuera desde esa sección (para no adelantar nada) */
async function textoDeEpub(datos, hasta) {
  const zip = await JSZip.loadAsync(datos);
  const xml = async ruta => new DOMParser().parseFromString(await zip.file(ruta).async('string'), 'application/xml');
  const opfRuta = (await xml('META-INF/container.xml')).getElementsByTagName('rootfile')[0].getAttribute('full-path');
  const opf = await xml(opfRuta), base = opfRuta.includes('/') ? opfRuta.slice(0, opfRuta.lastIndexOf('/') + 1) : '';
  const items = {}; [...opf.getElementsByTagName('item')].forEach(i => { items[i.getAttribute('id')] = i.getAttribute('href'); });
  let refs = [...opf.getElementsByTagName('itemref')];
  if (hasta != null) refs = refs.slice(0, hasta);
  const partes = [];
  for (const ref of refs) {
    const href = items[ref.getAttribute('idref')]; if (!href) continue;
    const f = zip.file(decodeURIComponent(new URL(href, 'http://z/' + base).pathname.slice(1))); if (!f) continue;
    const doc = new DOMParser().parseFromString(await f.async('string'), 'text/html');
    if (doc.body) partes.push(doc.body.textContent.replace(/\s+/g, ' ').trim());
  }
  return partes.join('\n\n').slice(0, 1500000);
}
const tomosAnteriores = l => (l.saga && l.num != null) ? tomosDeSaga(l.saga).filter(t => t.num != null && t.num < l.num && t.id !== l.id) : [];
const INSTRUCCION_RECAP = 'Eres una ayuda de memoria para quien lee una saga. Responde en español, en texto plano sin markdown. ' +
  'Usa únicamente el texto entregado: no agregues nada que sepas por otras fuentes ni adelantes lo que pasa después. ' +
  'Escribe: "Qué pasó" (lo esencial, en orden), "Personajes" (quién es cada uno) y "Cómo quedó todo" (asuntos abiertos al final del texto). Máximo 450 palabras.';
async function resumirTomo(t, hasta, rehacer) {
  const llave = 'resumen:' + t.id + (hasta != null ? ':' + hasta : '');
  const guardado = !rehacer && await DB.leer(llave);
  if (guardado) return guardado;
  let datos = await libroDelEquipo(t);
  if (!datos) {
    if (!token) await pedirToken();
    datos = await descargar(t.id);
  }
  const texto = await textoDeEpub(datos, hasta);
  if (texto.length < 500) throw new Error('todavía no hay suficiente texto para resumir');
  const res = await pedirIA(INSTRUCCION_RECAP, 'Libro: ' + t.titulo + '\n\n' + texto);
  await DB.escribir(llave, res);
  return res;
}
function configurarIA(despues) {
  const campo = el('input', { type:'password', value:claveIA(), placeholder:'Pega aquí tu clave', autocomplete:'off' });
  abrirHoja('Activar la IA',
    el('p', { text:'Crea una clave gratuita en aistudio.google.com/apikey y pégala aquí. Se guarda con tus datos en tu Drive.' }),
    el('p', { class:'notaEstad', text:'En el plan gratuito, Google puede usar lo que se envía (el texto del libro) para mejorar sus productos.' }),
    el('div', { class:'campo' }, campo),
    el('div', { class:'acciones' }, el('button', { class:'principal', text:'Guardar', onclick:() => {
      ajustes.ia = campo.value.trim(); ajustes.t = Date.now(); guardarLocal('ajustes', ajustes); programarSubida();
      cerrarHoja(); if (claveIA() && despues) despues();
    } })));
}
function abrirRecap(l) {
  cerrarPaneles();
  if (!claveIA()) { configurarIA(() => abrirRecap(l)); return; }
  const previos = tomosAnteriores(l);
  const loc = libroActual === l && rendition && rendition.currentLocation();
  const hasta = loc && loc.start ? loc.start.index : 0;
  const res = el('div', { style:'white-space:pre-wrap;line-height:1.5;max-height:50vh;overflow:auto' });
  let pedido = 0;
  const mostrar = async (t, corte) => {
    const n = ++pedido;
    res.textContent = 'Leyendo y resumiendo… puede tardar un minuto.';
    try { const texto = await resumirTomo(t, corte); if (n === pedido) res.textContent = texto; }
    catch (e) { if (n === pedido) res.textContent = 'No se pudo: ' + e.message; }
  };
  abrirHoja('¿Qué pasó antes?',
    el('div', { class:'opciones', style:'flex-wrap:wrap' },
      ...previos.map(t => el('button', { text:'Tomo ' + t.num, onclick:() => mostrar(t) })),
      hasta > 0 ? el('button', { text:'Lo que va de este', onclick:() => mostrar(l, hasta) }) : null),
    res,
    el('div', { class:'acciones' }, el('button', { text:'Cambiar clave', onclick:() => configurarIA(() => abrirRecap(l)) })));
  if (previos.length) mostrar(previos[previos.length - 1]);
  else res.textContent = hasta > 0 ? 'Elige qué quieres recordar.' : 'Todavía no hay nada anterior que resumir.';
}
function ofrecerRecap(l) {
  if (!tomosAnteriores(l).length || (l.pct || 0) > 3) return;
  const caja = el('div', { class:'avisoSiguiente avisoRecap' },
    el('div', { style:'flex:1;min-width:0;font-weight:700', text:'¿Recordar qué pasó antes?' }),
    el('button', { class:'principal', style:'width:auto', text:'Ver', onclick:() => { caja.remove(); abrirRecap(l); } }),
    el('button', { text:'✕', 'aria-label':'Cerrar aviso', style:'border:none;background:none', onclick:() => caja.remove() }));
  $('lector').append(caja);
}

/* ---------- Aviso del tomo siguiente ---------- */
function tomoSiguiente(l) {
  if (!l.saga || l.num == null) return null;
  return tomosDeSaga(l.saga).filter(t => t.num != null && t.num > l.num && t.estado !== 'leido')[0] || null;
}
function ofrecerSiguiente(l) {
  const sig = tomoSiguiente(l); if (!sig) return;
  const caja = el('div', { class:'avisoSiguiente' },
    el('div', { style:'flex:1;min-width:0' },
      el('div', { style:'font-size:13px;color:var(--suave)', text:'Terminaste ' + l.titulo }),
      el('div', { style:'font-weight:700;margin-top:2px', text:'¿Seguir con el tomo ' + sig.num + '?' }),
      el('div', { style:'font-size:13px;color:var(--suave);white-space:nowrap;overflow:hidden;text-overflow:ellipsis', text:sig.titulo })),
    el('button', { class:'principal', style:'width:auto', text:'Abrir', onclick:() => { caja.remove(); cerrarLibro(); abrirLibro(sig); } }),
    el('button', { text:'✕', 'aria-label':'Cerrar aviso', style:'border:none;background:none', onclick:() => caja.remove() }));
  $('lector').append(caja);
}
