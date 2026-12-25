/* ---------- Libros sin conexión ----------
   Cada libro que abres queda guardado en este aparato, así se puede leer sin internet.
   Se mantienen los que estás leyendo, los abiertos en el último mes y los que marques en Detalles.
   El avance, los subrayados y las notas se guardan aquí y se suben a Drive cuando vuelve la conexión. */
const CACHE_LIBROS = 'libros-offline';
const claveLibro = id => new URL('libro-offline/' + encodeURIComponent(id), location.href).href;
let librosEnEquipo = new Set();
let marcadosOffline = new Set(leerLocal('marcadosOffline') || []);
const guardarMarcados = () => guardarLocal('marcadosOffline', [...marcadosOffline]);
async function cargarLibrosEnEquipo() {
  try { librosEnEquipo = new Set((await (await caches.open(CACHE_LIBROS)).keys()).map(r => decodeURIComponent(r.url.split('/libro-offline/')[1] || ''))); } catch {}
}
async function libroDelEquipo(l) {
  try {
    const r = await (await caches.open(CACHE_LIBROS)).match(claveLibro(l.id)); if (!r) return null;
    // si en Drive hay una versión más nueva del archivo y hay internet, se baja de nuevo
    if (r.headers.get('X-Modificado') !== String(l.modificado || '') && navigator.onLine) return null;
    return await r.arrayBuffer();
  } catch { return null; }
}
async function guardarEnEquipo(l, datos) {
  try {
    await (await caches.open(CACHE_LIBROS)).put(claveLibro(l.id), new Response(datos, { headers:{ 'Content-Type':'application/epub+zip', 'X-Modificado':String(l.modificado || '') } }));
    librosEnEquipo.add(l.id);
  } catch {}
}
async function quitarDelEquipo(id) { try { await (await caches.open(CACHE_LIBROS)).delete(claveLibro(id)); } catch {} librosEnEquipo.delete(id); }
const debeQuedarse = l => marcadosOffline.has(l.id) || l.estado === 'leyendo' || Date.now() - (l.ultimoLeido || 0) < 30 * 864e5;
async function limpiarEquipo() { for (const id of [...librosEnEquipo]) { const l = libros.get(id); if (!l || !debeQuedarse(l)) await quitarDelEquipo(id); } }
async function bajarParaOffline(l) {
  if (!navigator.onLine) throw new Error('No hay conexión');
  if (!token) await pedirToken();
  await guardarEnEquipo(l, await descargar(l.id));
}
function iconoEnEquipo() {
  const s = el('span', { class:'enEquipo', title:'Disponible sin conexión', 'aria-label':'Disponible sin conexión', role:'img' });
  s.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4 V15 M7 10.5 L12 15.5 L17 10.5 M5 20 H19"></path></svg>';
  return s;
}
/* Aviso cuando no hay internet; al volver, se sincroniza solo */
function pintarConexion() {   // el aviso se ve unos segundos y se va, para no tapar la lectura
  const a = $('avisoConexion'); a.classList.toggle('oculto', navigator.onLine);
  clearTimeout(pintarConexion.t); if (!navigator.onLine) pintarConexion.t = setTimeout(() => a.classList.add('oculto'), 6000);
}
window.addEventListener('offline', pintarConexion);
window.addEventListener('online', () => {
  pintarConexion();
  const sesion = leerLocal('sesion');
  if (!token && sesion && sesion.vence > Date.now()) token = sesion.token;
  if (token) sincronizarListaDrive().then(() => sincronizar()).catch(() => {});
});

/* ---------- Abrir y leer ---------- */
async function abrirLibro(l, irA) {
  libroActual = l; ubicacionesListas = false;
  aplicarAjustes();   // cada libro trae su propio fondo
  $('biblioteca').classList.add('oculto'); $('vistaSaga').classList.add('oculto'); $('vistaCajon').classList.add('oculto');
  $('lector').classList.remove('oculto'); $('lector').classList.add('inmersivo');
  $('capituloLibro').textContent = ''; $('infoCapitulo').textContent = ''; $('cabeInfo').textContent = ''; $('piePagina').textContent = ''; $('piePct').textContent = '';
  $('cargando').classList.remove('oculto');
  $('cargando').textContent = 'Abriendo libro…';
  $('tituloLibro').textContent = l.titulo;
  $('progreso').disabled = true; $('porcentaje').textContent = '–';
  try {
    if (!token && navigator.onLine) { $('cargando').textContent = 'Conectando con Drive…'; await pedirToken(); sincronizarListaDrive().catch(() => {}); }
    let datos = await libroDelEquipo(l);
    if (!datos) {
      if (!navigator.onLine) throw new Error('este libro todavía no está guardado en el aparato. Ábrelo una vez con internet y después lo podrás leer sin conexión.');
      datos = await descargar(l.id);
      guardarEnEquipo(l, datos.slice(0));
    }
    if (l.escaneado !== l.modificado) zipLocal(datos.slice(0)).then(z => escanear(l, z)).then(pintarPronto).catch(() => {});
    libro = ePub(datos);
    aplicarMargenes();
    tocActual = -1; pasoPrevio = null; capituloDeUbicacion = null; tocPlano = [];
    if (token && navigator.onLine) {   // trae la posición del otro aparato antes de mostrar la página (espera máximo 4 s)
      $('cargando').textContent = 'Buscando dónde quedaste…';
      await Promise.race([sincronizar(), new Promise(ok => setTimeout(ok, 4000))]);
      if (libroActual !== l) return;
    }
    clearTimeout(trasCambioTamano); lugarAntes = null;
    cfiVisto = null; abiertoDesde = Infinity;
    await montarVisor(irA || l.cfi || undefined);
    $('cargando').classList.add('oculto');
    abiertoDesde = Date.now();
    hayActividad();
    revisarAudioDisponible(l);
    $('botonRecap').classList.toggle('oculto', !l.saga);
    ofrecerRecap(l);
    libro.loaded.navigation.then(n => pintarIndice(n.toc));
    libro.loaded.metadata.then(m => { idiomaLibro = ((m && m.language) || 'en').slice(0, 2).toLowerCase(); if (l.idioma !== idiomaLibro) { l.idioma = idiomaLibro; guardarLibro(l); } }).catch(() => {});
    libro.locations.generate(CARACTERES_UBICACION).then(() => {
      ubicacionesListas = true; $('progreso').disabled = false; prepararTiempoRestante();
      const loc = rendition && rendition.currentLocation(); if (loc && loc.start) alMoverse(loc);
    });
  } catch (e) {
    $('cargando').textContent = 'No se pudo abrir el libro: ' + e.message;
  }
}

async function montarVisor(irA) {
  rendition = libro.renderTo('visor', Object.assign({ width:'100%', height:'100%', allowScriptedContent:false }, opcionesPaginas()));
  if (esContinuo()) {
    // al deslizar, la librería no siempre deja la vista justo en el lugar pedido: se corrige después de cada salto
    const mostrar = rendition.display.bind(rendition);
    rendition.display = async target => {
      const r = await mostrar(target);
      if (typeof target === 'string' && target.startsWith('epubcfi(')) try {
        await new Promise(res => setTimeout(res, 150));   // la librería mueve la vista un poco después; se corrige al final
        const m = rendition.manager, v = m.views.first();
        m.container.scrollTop = Math.max(0, v.element.offsetTop + v.contents.range(target).getBoundingClientRect().top - 4);
      } catch {}
      return r;
    };
  }
  registrarTemas();
  rendition.hooks.content.register(conectarGestos);
  rendition.on('relocated', alMoverse);
  rendition.on('selected', alSeleccionar);
  $('lector').classList.toggle('continuo', esContinuo());
  await rendition.display(irA);
  if (irA) await volverAlAsentarse(irA);
  if (!esContinuo()) rendition.on('resized', alCambiarTamano);
  pintarTodasLasMarcas();
  if (esContinuo() && rendition.manager && rendition.manager.container) rendition.manager.container.addEventListener('scroll', revisarFinCapitulo, { passive:true });
  revisarFinCapitulo();
}

/* La letra termina de cargar después de mostrar la página y el texto se corre:
   cuando ya está todo en su sitio, se vuelve al lugar guardado. */
let trasCambioTamano = null, lugarAntes = null;
/* Si cambia el tamaño de la pantalla (girar, barra del navegador) no se guarda nada hasta volver al mismo lugar */
function alCambiarTamano() {
  if (!libroActual) return;
  const loc = rendition.location;
  if (!lugarAntes && loc && loc.start) {
    const visto = { start:loc.start, end:loc.end };
    lugarAntes = seVeElGuardado(visto, libroActual.cfi) ? libroActual.cfi : loc.start.cfi;
  }
  abiertoDesde = Infinity; cfiVisto = null;
  const esta = rendition;
  clearTimeout(trasCambioTamano);
  trasCambioTamano = setTimeout(async () => {
    try { if (rendition === esta && lugarAntes) await volverAlAsentarse(lugarAntes); } catch {}
    lugarAntes = null; abiertoDesde = Date.now();
  }, 500);
}
async function volverAlAsentarse(destino) {
  const esta = rendition;
  const espera = ms => new Promise(ok => setTimeout(ok, ms));
  const listas = esta.getContents().map(async c => {
    const doc = c.document, hoja = doc.getElementById('fuentes-lector');
    if (hoja && !hoja.sheet) await new Promise(ok => { hoja.addEventListener('load', ok); hoja.addEventListener('error', ok); });
    doc.body.getBoundingClientRect();   // obliga a acomodar el texto, así pide las letras que faltan
    if (doc.fonts) await doc.fonts.ready;
  });
  await Promise.race([Promise.all(listas), espera(3000)]);
  await espera(150);   // deja que se vuelva a medir el capítulo
  if (rendition === esta) await esta.display(destino);
}
/* true si el lugar guardado está en la página que se ve (con páginas; al deslizar no aplica) */
function seVeElGuardado(loc, cfi) {
  if (esContinuo() || !cfi || !loc.end) return false;
  try { const c = new ePub.CFI(); return c.compare(cfi, loc.start.cfi) >= 0 && c.compare(cfi, loc.end.cfi) < 0; } catch { return false; }
}

let guardadoPendiente = null;
let cfiVisto = null, abiertoDesde = 0;   // abrir un libro no cuenta como avanzar: solo cambiar de lugar
let posicionDescartada = 0;
function ofrecerPosicion(l, r) {
  if (r.ul === posicionDescartada) return;
  document.querySelectorAll('.avisoPosicion').forEach(x => x.remove());
  const caja = el('div', { class:'avisoSiguiente avisoPosicion' },
    el('div', { style:'flex:1;min-width:0;font-weight:700', text:'En el otro aparato vas' + (r.pct != null ? ' en ' + Math.round(r.pct) + '%' : ' en otra página') }),
    el('button', { class:'principal', style:'width:auto', text:'Ir ahí', onclick:() => { caja.remove(); if (libroActual !== l) return; l.cfi = r.cfi; l.pct = r.pct; l.ultimoLeido = r.ul; rendition.display(r.cfi); } }),
    el('button', { text:'✕', 'aria-label':'Quedarme aquí', style:'border:none;background:none', onclick:() => { posicionDescartada = r.ul; caja.remove(); } }));
  $('lector').append(caja);
}
function alMoverse(loc) {
  if (!loc || !loc.start || !libroActual) return;
  if (selPropia && !arrastrandoTirador) limpiarSeleccion();   // al cambiar de página la selección queda atrás
  let pct = null;
  if (ubicacionesListas) {
    pct = libro.locations.percentageFromCfi(loc.start.cfi) * 100;
    $('progreso').value = pct.toFixed(1);
    $('porcentaje').textContent = Math.round(pct) + '%';
  }
  const cap = nombreCapitulo(loc.start.href);
  const pag = loc.start.displayed || {};   // páginas dentro del capítulo actual
  hayActividad();
  let idxLoc = -1;
  if (ubicacionesListas) { idxLoc = libro.locations.locationFromCfi(loc.start.cfi); if (!esContinuo()) anotarRitmo(idxLoc); }
  const resta = tiempoRestante(idxLoc, loc.start.cfi);
  revisarFinCapitulo();
  $('cabeInfo').textContent = cap;
  $('piePagina').textContent = [!esContinuo() && pag.total ? 'Pág. ' + pag.page + ' / ' + pag.total : '', resta ? duracion(resta.cap) + ' de capítulo' : ''].filter(Boolean).join(' · ');
  $('restanteCap').textContent = resta ? 'Capítulo: ' + duracion(resta.cap) : '';
  $('restanteLibro').textContent = resta ? 'Libro: ' + duracion(resta.libro) + ' a tu ritmo' : '';
  const j = indiceToc(loc.start.href);
  if (j >= 0 && j !== tocActual) { const antes = tocActual; tocActual = j; if (antes !== -1 && !irPorAudio) textoCambioCapitulo(j); }
  $('piePct').textContent = pct != null ? Math.round(pct) + '%' : '';
  $('capituloLibro').textContent = cap; $('infoCapitulo').textContent = cap;
  const l = libroActual;
  const avanzo = cfiVisto !== null && loc.start.cfi !== cfiVisto && Date.now() - abiertoDesde > 1200;
  cfiVisto = loc.start.cfi;
  actualizarBotonMarcador();
  if (!avanzo) return;
  // si la página solo se reacomodó, se conserva el punto exacto: así no se va corriendo hacia atrás
  if (seVeElGuardado(loc, l.cfi) && !loc.atEnd) return;
  l.cfi = loc.start.cfi; if (pct != null) l.pct = pct; l.ultimoLeido = Date.now();
  if (l.estado === 'por leer') { l.estado = 'leyendo'; l.tDatos = Date.now(); }
  if (loc.atEnd && l.estado !== 'leido') { l.estado = 'leido'; l.pct = 100; l.tDatos = Date.now(); l.terminado = Date.now(); ofrecerSiguiente(l); }
  clearTimeout(guardadoPendiente);
  guardadoPendiente = setTimeout(() => { guardadoPendiente = null; guardarLibro(l); programarSubida(); }, 800);
}

let tocPlano = [];
function pintarIndice(toc) {
  tocPlano = [];
  // muchos libros guardan el índice en una subcarpeta: sus enlaces se convierten a la ruta que usa el libro
  const base = (libro.packaging && (libro.packaging.navPath || libro.packaging.ncxPath)) || '';
  const corregir = href => {
    const [ruta, ancla] = String(href || '').split('#'), cola = ancla ? '#' + ancla : '';
    const desdeIndice = decodeURIComponent(new URL(ruta || base.split('/').pop(), 'http://z/' + base).pathname.slice(1));
    const secciones = libro.spine.spineItems, archivo = desdeIndice.split('/').pop();
    const s = secciones.find(x => decodeURIComponent(x.href) === desdeIndice)
      || secciones.find(x => decodeURIComponent(x.href) === decodeURIComponent(ruta))
      || secciones.find(x => decodeURIComponent(x.href).split('/').pop() === archivo);
    return s ? s.href + cola : href;
  };
  const armar = items => {
    const ul = document.createElement('ul');
    items.forEach(it => {
      it.href = corregir(it.href);
      tocPlano.push(it);
      const li = document.createElement('li');
      const a = document.createElement('a'); a.href = '#'; a.textContent = it.label.trim();
      a.onclick = e => { e.preventDefault(); rendition.display(it.href); cerrarPaneles(); };
      li.appendChild(a);
      if (it.subitems && it.subitems.length) li.appendChild(armar(it.subitems));
      ul.appendChild(li);
    });
    return ul;
  };
  $('listaIndice').innerHTML = '';
  $('listaIndice').appendChild(toc.length ? armar(toc) : Object.assign(document.createElement('p'), { textContent:'Este libro no trae índice.' }));
  if (au && libroActual && au.libroId === libroActual.id) au.mapa = mapaCapitulos(au.caps, tocPlano);
}
function nombreCapitulo(href) {
  const base = (href || '').split('#')[0];
  const it = tocPlano.find(t => t.href.split('#')[0].endsWith(base) || base.endsWith(t.href.split('#')[0]));
  return it ? it.label.trim() : '';
}

$('progreso').onchange = e => {
  if (!ubicacionesListas) return;
  rendition.display(libro.locations.cfiFromPercentage(parseFloat(e.target.value) / 100));
};

function cerrarLibro() {
  if (libroActual) { clearTimeout(guardadoPendiente); guardadoPendiente = null; guardarLibro(libroActual); }
  document.querySelectorAll('.avisoSiguiente:not(#avisoSesion)').forEach(x => x.remove());
  limpiarSeleccion();
  detenerAudio(); cerrarPanelAudio(); $('avisoAudio').classList.add('oculto'); $('finCapitulo').classList.add('oculto');
  setTimeout(sincronizar, 0);
  if (libro) libro.destroy();
  libro = null; rendition = null; libroActual = null;
  cerrarPaneles();
  $('lector').classList.add('oculto');
  if (sagaAbierta) { $('vistaSaga').classList.remove('oculto'); pintarSaga(); }
  else if (cajonAbierto != null) { $('vistaCajon').classList.remove('oculto'); pintarCajon(); }
  else $('biblioteca').classList.remove('oculto');
  pintar();
}
$('volver').onclick = cerrarLibro;

function mostrarAccesoDrive() {
  if (token) return;
  if (libros.size) {
    // ya hay estantería guardada: se muestra igual, y Drive se conecta solo al abrir un libro
    $('conectar').classList.add('oculto'); $('actualizar').classList.remove('oculto');
    estado(libros.size + ' libros');
  } else $('conectar').classList.remove('oculto');
}
$('actualizar').onclick = async () => {
  try { await pedirToken(); await sincronizarListaDrive(); }
  catch (e) { estado('No se pudo conectar: ' + e.message, true); }
};
