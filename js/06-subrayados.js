/* ---------- Subrayados, notas y marcadores ---------- */
const COLORES_SUB = { amarillo:'#f7d354', verde:'#8ed1a5', azul:'#8cb8f0', rosa:'#f2a0c0' };
let seleccionActual = null;   // { cfi, texto, contents }

function marcasCambiaron(l) { l.tMarcas = Date.now(); guardarLibro(l); programarSubida(); }
function anotarBorrado(l, id) { l.marcasBorradas = Object.assign({}, l.marcasBorradas, { [id]:Date.now() }); }
/* Une las marcas de dos aparatos una por una: gana la versión más nueva de cada una, y lo borrado queda borrado */
function unirMarcas(a, b, borrados) {
  const m = new Map();
  for (const x of [...(a || []), ...(b || [])]) { const p = m.get(x.id); if (!p || (x.t || 0) > (p.t || 0)) m.set(x.id, x); }
  return [...m.values()].filter(x => !(borrados[x.id] && borrados[x.id] >= (x.t || 0)));
}
function unirBorrados(a, b) {
  const r = Object.assign({}, a), limite = Date.now() - 180 * 864e5;   // se olvidan después de 6 meses
  for (const [k, v] of Object.entries(b || {})) r[k] = Math.max(r[k] || 0, v);
  for (const k of Object.keys(r)) if (r[k] < limite) delete r[k];
  return r;
}
const huellaMarcas = l => JSON.stringify([(l.subrayados || []).map(x => x.id + ':' + (x.t || 0)).sort(), (l.marcadores || []).map(x => x.id + ':' + (x.t || 0)).sort()]);
const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function pintarSubrayado(s) {
  try { rendition.annotations.remove(s.cfi, 'highlight'); } catch {}
  rendition.annotations.add('highlight', s.cfi, { id:s.id }, () => editarSubrayado(s.id), 'sub-' + s.id,
    estiloSubrayado(s));
}
/* En e-ink los subrayados se ven grises, como en un lector de tinta; de noche, más tenues */
function estiloSubrayado(s) {
  const t = temaLibro(), oscuro = !!coloresLectura().oscuro;
  const fill = t === 'eink' ? '#9A988F' : (COLORES_SUB[s.color] || COLORES_SUB.amarillo);
  return { fill, 'fill-opacity': t === 'noche' ? '0.2' : oscuro ? '0.3' : '0.38', 'mix-blend-mode': oscuro ? 'normal' : 'multiply' };
}
function pintarTodasLasMarcas() {
  (libroActual.subrayados || []).forEach(pintarSubrayado);
  actualizarBotonMarcador();
}

function alSeleccionar(cfi, contents) {
  const texto = (contents.window.getSelection() || '').toString().trim();
  if (!texto) return;
  seleccionActual = { cfi, texto, contents };
  mostrarBarraSeleccion();
}

/* ---------- Selección propia ----------
   El navegador no puede seleccionar el texto del libro (así Chrome no muestra su menú ni la búsqueda de Google).
   Mantener el dedo sobre una palabra la marca; arrastrando el dedo o los tiradores dorados se alarga la selección. */
const CSS_SIN_SELECCION = 'html, body, body * { -webkit-user-select:none !important; user-select:none !important; -webkit-touch-callout:none !important; -webkit-tap-highlight-color:transparent !important; }';
const LETRA = /[\p{L}\p{N}'’\-]/u, BORDE_PALABRA = /['’\-]/;
let selPropia = null;   // { contents, doc, ancla, anclaFin, ini, fin, cajas }

function puntoEn(doc, x, y) {
  try {
    if (doc.caretRangeFromPoint) { const r = doc.caretRangeFromPoint(x, y); return r ? { n:r.startContainer, o:r.startOffset } : null; }
    if (doc.caretPositionFromPoint) { const p = doc.caretPositionFromPoint(x, y); return p ? { n:p.offsetNode, o:p.offset } : null; }
  } catch {}
  return null;
}
function palabraEn(p) {
  if (!p || !p.n || p.n.nodeType !== 3) return null;
  const t = p.n.data; let i = Math.min(p.o, t.length);
  if (!(i < t.length && LETRA.test(t[i]))) { if (i > 0 && LETRA.test(t[i - 1])) i--; else return null; }
  let a = i, b = i;
  while (a > 0 && LETRA.test(t[a - 1])) a--;
  while (b < t.length && LETRA.test(t[b])) b++;
  while (a < b && BORDE_PALABRA.test(t[a])) a++;
  while (b > a && BORDE_PALABRA.test(t[b - 1])) b--;
  return a < b ? { n:p.n, a, b } : null;
}
function palabraBajo(doc, x, y) {
  const w = palabraEn(puntoEn(doc, x, y)); if (!w) return null;
  const r = doc.createRange(); r.setStart(w.n, w.a); r.setEnd(w.n, w.b);
  // el punto tiene que caer de verdad sobre la palabra (no en un margen o entre párrafos)
  return [...r.getClientRects()].some(c => x >= c.left - 8 && x <= c.right + 8 && y >= c.top - 6 && y <= c.bottom + 6) ? w : null;
}
/* Si el dedo queda en el espacio vacío de una línea corta (el final de un párrafo, un diálogo breve),
   se toma la palabra más cercana de esa misma línea en vez de no hacer nada */
function sobreLaLinea(doc, w, y) {
  const r = doc.createRange(); r.setStart(w.n, w.a); r.setEnd(w.n, w.b);
  return [...r.getClientRects()].some(c => y >= c.top - 6 && y <= c.bottom + 6);
}
function palabraCerca(doc, x, y, preferirIzq) {
  const w = palabraEn(puntoEn(doc, x, y));
  if (w && sobreLaLinea(doc, w, y)) return w;
  for (let d = 12; d <= 420; d += 12) {
    for (const dx of preferirIzq ? [-d, d] : [d, -d]) {
      const w2 = palabraEn(puntoEn(doc, x + dx, y));
      if (w2 && sobreLaLinea(doc, w2, y)) return w2;
    }
  }
  return w;
}
function mismoOAntes(doc, p, q) {   // ¿p está antes que q (o en el mismo lugar)?
  try { const r = doc.createRange(); r.setStart(p.n, p.o); r.collapse(true); return r.comparePoint(q.n, q.o) >= 0; } catch { return true; }
}
function rangoSel() {
  const r = selPropia.doc.createRange(); r.setStart(selPropia.ini.n, selPropia.ini.o); r.setEnd(selPropia.fin.n, selPropia.fin.o); return r;
}
function cajasDeTexto(r) {   // rectángulos de cada línea seleccionada, solo del texto
  const doc = r.startContainer.ownerDocument, cajas = [];
  const raiz = r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentNode : r.commonAncestorContainer;
  const caminante = doc.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
  for (let n = caminante.currentNode.nodeType === 3 ? caminante.currentNode : caminante.nextNode(); n; n = caminante.nextNode()) {
    if (!r.intersectsNode(n)) continue;
    const parte = doc.createRange(); parte.selectNodeContents(n);
    if (n === r.startContainer) parte.setStart(n, r.startOffset);
    if (n === r.endContainer) parte.setEnd(n, r.endOffset);
    for (const c of parte.getClientRects()) if (c.width > .5 && c.height > .5) cajas.push(c);
  }
  return cajas;
}
function dibujarSeleccion() {
  const capa = $('capaSeleccion');
  if (!selPropia) { $('marcasSel').replaceChildren(); [capa, $('tirIni'), $('tirFin')].forEach(e => e.classList.add('oculto')); return; }
  const f = selPropia.contents.window.frameElement.getBoundingClientRect();
  const cajas = cajasDeTexto(rangoSel()).map(c => ({ left:f.left + c.left, top:f.top + c.top, right:f.left + c.right, bottom:f.top + c.bottom, width:c.width, height:c.height }))
    .filter(c => c.right > 0 && c.left < window.innerWidth);
  if (!cajas.length) return;
  $('marcasSel').replaceChildren(...cajas.map(c => {
    const d = el('div', { class:'marcaSel' });
    Object.assign(d.style, { left:c.left + 'px', top:c.top + 'px', width:c.width + 'px', height:c.height + 'px' });
    return d;
  }));
  const primera = cajas[0], ultima = cajas[cajas.length - 1];
  Object.assign($('tirIni').style, { left:primera.left + 'px', top:primera.bottom + 'px' });
  Object.assign($('tirFin').style, { left:ultima.right + 'px', top:ultima.bottom + 'px' });
  selPropia.cajas = { arriba:Math.min(...cajas.map(c => c.top)), abajo:Math.max(...cajas.map(c => c.bottom)) };
  [capa, $('tirIni'), $('tirFin')].forEach(e => e.classList.remove('oculto'));
}
function empezarSeleccion(contents, x, y) {
  const doc = contents.document;
  const w = palabraBajo(doc, x, y); if (!w) return false;
  limpiarSeleccion();
  selPropia = { contents, doc, ancla:{ n:w.n, o:w.a }, anclaFin:{ n:w.n, o:w.b }, ini:{ n:w.n, o:w.a }, fin:{ n:w.n, o:w.b } };
  try { if (navigator.vibrate) navigator.vibrate(12); } catch {}
  dibujarSeleccion();
  return true;
}
/* Arrastrar el dedo después de mantenerlo: la selección crece desde la primera palabra hasta donde está el dedo */
function extenderHasta(x, y) {
  if (!selPropia) return;
  const q = puntoEn(selPropia.doc, x, y);
  const avanza = !q || mismoOAntes(selPropia.doc, selPropia.ancla, q);   // hacia adelante: buscar a la izquierda del dedo
  const w = palabraCerca(selPropia.doc, x, y, avanza); if (!w) return;
  const p = { n:w.n, o:w.a };
  if (mismoOAntes(selPropia.doc, p, selPropia.ancla) && !(p.n === selPropia.ancla.n && p.o === selPropia.ancla.o)) { selPropia.ini = p; selPropia.fin = selPropia.anclaFin; }
  else { selPropia.ini = selPropia.ancla; selPropia.fin = { n:w.n, o:w.b }; }
  dibujarSeleccion();
}
/* Mover un tirador (coordenadas de la pantalla) */
function moverExtremo(cual, x, y) {
  if (!selPropia) return;
  const f = selPropia.contents.window.frameElement.getBoundingClientRect();
  const w = palabraCerca(selPropia.doc, x - f.left, y - f.top, cual === 'fin'); if (!w) return;
  if (cual === 'ini') {
    const p = { n:w.n, o:w.a };
    if (mismoOAntes(selPropia.doc, selPropia.fin, p)) return;   // no puede pasar al final
    selPropia.ini = p;
  } else {
    const p = { n:w.n, o:w.b };
    if (mismoOAntes(selPropia.doc, p, selPropia.ini)) return;
    selPropia.fin = p;
  }
  dibujarSeleccion();
}
/* Una frase subrayada incluye su puntuación: el punto final, las comillas o el signo de pregunta */
function sumarPuntuacion() {
  const { ini, fin } = selPropia;
  if (fin.n.nodeType === 3) { let o = fin.o; while (o < fin.n.data.length && /[.,;:!?…»”"’')\]]/.test(fin.n.data[o])) o++; selPropia.fin = { n:fin.n, o }; }
  if (ini.n.nodeType === 3) { let o = ini.o; while (o > 0 && /[«“"‘'¿¡(\[—–-]/.test(ini.n.data[o - 1])) o--; selPropia.ini = { n:ini.n, o }; }
}
function terminarSeleccion() {
  if (!selPropia) return;
  if (/\s/.test(rangoSel().toString().trim())) { sumarPuntuacion(); dibujarSeleccion(); }
  const r = rangoSel();
  const texto = r.toString().replace(/\s+/g, ' ').trim();
  let cfi = null; try { cfi = selPropia.contents.cfiFromRange(r); } catch {}
  if (!texto || !cfi) { limpiarSeleccion(); return; }
  seleccionActual = { cfi, texto, contents:selPropia.contents };
  mostrarBarraSeleccion();
}
let arrastrandoTirador = null;
['tirIni', 'tirFin'].forEach(id => {
  const t = $(id);
  t.addEventListener('pointerdown', e => { e.preventDefault(); try { t.setPointerCapture(e.pointerId); } catch {} arrastrandoTirador = id; $('barraSeleccion').classList.add('oculto'); });
  // el dedo tapa el texto: se apunta un poco más arriba del tirador
  t.addEventListener('pointermove', e => { if (arrastrandoTirador === id) moverExtremo(id === 'tirIni' ? 'ini' : 'fin', e.clientX, e.clientY - 30); });
  const soltar = () => { if (arrastrandoTirador !== id) return; arrastrandoTirador = null; terminarSeleccion(); };
  t.addEventListener('pointerup', soltar); t.addEventListener('pointercancel', soltar);
});

function limpiarSeleccion() {
  if (seleccionActual && seleccionActual.contents) { try { seleccionActual.contents.window.getSelection().removeAllRanges(); } catch {} }
  seleccionActual = null; selPropia = null; dibujarSeleccion();
  $('barraSeleccion').classList.add('oculto');
}
function idiomasTraduccion() {
  const de = IDIOMAS[idiomaLibro] ? idiomaLibro : 'en';
  let a = leerLocal('idiomaDestino') || (de === 'es' ? 'it' : 'es'); if (a === de) a = de === 'es' ? 'en' : 'es';
  return { de, a };
}
function ubicarBarraSeleccion() {
  const b = $('barraSeleccion'), alto = b.offsetHeight, margen = 12;
  const caj = selPropia && selPropia.cajas;
  let top = window.innerHeight - alto - 80;
  if (caj) {
    if (caj.arriba - alto - margen > 60) top = caj.arriba - alto - margen;   // arriba de la selección
    else top = caj.abajo + 44;                                               // o debajo, dejando ver los tiradores
  }
  b.style.top = Math.max(margen, Math.min(top, window.innerHeight - alto - margen)) + 'px';
}
function mostrarBarraSeleccion() {
  if (!seleccionActual) return;
  const sel = seleccionActual, texto = sel.texto;
  const esPalabra = !/\s/.test(texto) && texto.length < 40;
  const { de, a } = idiomasTraduccion();
  let traduccion = '';
  const trad = el('span', { class:'trad', text:'Traduciendo…' });
  const guardar = el('button', { class:'accionSel fuerte', text:'Guardar palabra', onclick:() => {
    if (!traduccion) return;
    agregarVocabulario({ id:nuevoId(), palabra:texto, traduccion, de, a, libro:libroActual.titulo, libroId:libroActual.id, cfi:sel.cfi, t:Date.now() });
    guardar.textContent = 'Guardada ✓'; guardar.disabled = true;
  } });
  const b = $('barraSeleccion');
  b.replaceChildren(...[
    esPalabra ? el('div', { class:'palabraSel' }, el('b', { text:texto }), trad) : null,
    el('div', { class:'filaSel' },
      ...Object.entries(COLORES_SUB).map(([nombre, c]) => {
        const bt = el('button', { class:'puntoColor', 'aria-label':'Subrayar en ' + nombre, onclick:() => crearSubrayado(nombre) });
        bt.style.background = c; return bt;
      }),
      el('button', { class:'accionSel', text:'Nota', onclick:() => crearSubrayado('amarillo', true) }),
      el('button', { class:'accionSel', text: esPalabra ? 'Ver más' : 'Traducir', onclick:abrirTraduccion })),
    el('div', { class:'filaSel' },
      esPalabra ? guardar : null,
      !esPalabra ? el('button', { class:'accionSel', text:'Imagen', onclick:() => { const t = sel.texto; limpiarSeleccion(); crearImagenCita(t, libroActual); } }) : null,
      el('button', { class:'accionSel', style:'margin-left:auto', 'aria-label':'Cancelar selección', text:'✕', onclick:limpiarSeleccion }))].filter(Boolean));
  b.classList.remove('oculto');
  ubicarBarraSeleccion();
  if (esPalabra) traducirTexto(texto, de, a)
    .then(t => { if (seleccionActual !== sel) return; traduccion = t.principal; trad.textContent = t.principal; ubicarBarraSeleccion(); })
    .catch(() => { trad.textContent = 'Sin conexión para traducir'; });
}
function crearSubrayado(color, conNota) {
  if (!seleccionActual) return;
  const l = libroActual;
  const s = { id:nuevoId(), cfi:seleccionActual.cfi, texto:seleccionActual.texto.slice(0, 1200), color, nota:'', t:Date.now(),
    pct: ubicacionesListas ? Math.round(libro.locations.percentageFromCfi(seleccionActual.cfi) * 100) : null };
  l.subrayados = [...(l.subrayados || []), s];
  limpiarSeleccion(); pintarSubrayado(s); marcasCambiaron(l);
  if (conNota) editarSubrayado(s.id, true);
}
function editarSubrayado(id, enfocarNota) {
  const l = libroActual; const s = (l.subrayados || []).find(x => x.id === id); if (!s) return;
  const area = el('textarea', { rows:'4', placeholder:'Escribe una nota…', style:'width:100%;font:inherit;padding:10px;border-radius:10px;border:1px solid var(--borde);background:var(--fondo);color:var(--texto);resize:vertical' });
  area.value = s.nota || '';
  const colores = el('div', { class:'opciones' });
  const pintarColores = () => colores.replaceChildren(...Object.entries(COLORES_SUB).map(([n, c]) => {
    const b = el('button', { class:'puntoColor' + (s.color === n ? ' activo' : ''), 'aria-label':n, onclick:() => { s.color = n; s.t = Date.now(); pintarColores(); } });
    b.style.background = c; return b;
  }));
  pintarColores();
  abrirHoja('Subrayado',
    el('blockquote', { class:'cita', text:s.texto }),
    el('div', { class:'campo' }, el('label', { text:'Color' }), colores),
    el('div', { class:'campo' }, el('label', { text:'Nota' }), area),
    el('div', { class:'acciones' },
      el('button', { text:'Borrar subrayado', onclick:() => {
        l.subrayados = l.subrayados.filter(x => x.id !== id); anotarBorrado(l, id);
        try { rendition.annotations.remove(s.cfi, 'highlight'); } catch {}
        marcasCambiaron(l); cerrarHoja(); pintarListasMarcas();
      } }),
      el('button', { text:'Imagen', onclick:() => crearImagenCita(s.texto, l) }),
      el('button', { class:'principal', text:'Guardar', onclick:() => {
        s.nota = area.value.trim(); s.t = Date.now(); pintarSubrayado(s); marcasCambiaron(l); cerrarHoja(); pintarListasMarcas();
      } })));
  if (enfocarNota) setTimeout(() => area.focus(), 100);
}

/* Marcador de la página actual */
function marcadorEnPagina() {
  const loc = rendition && rendition.currentLocation(); if (!loc || !loc.start) return null;
  const cfi = new ePub.CFI();
  return (libroActual.marcadores || []).find(m => {
    try { return cfi.compare(m.cfi, loc.start.cfi) >= 0 && cfi.compare(m.cfi, loc.end.cfi) <= 0; } catch { return false; }
  }) || null;
}
function actualizarBotonMarcador() {
  const b = $('botonMarcador'); if (!b || !libroActual) return;
  const m = marcadorEnPagina();
  b.classList.toggle('marcado', !!m);
  b.setAttribute('aria-label', m ? 'Quitar marcador' : 'Marcar esta página');
}
async function alternarMarcador() {
  const l = libroActual; if (!l || !rendition) return;
  const m = marcadorEnPagina();
  if (m) { l.marcadores = l.marcadores.filter(x => x.id !== m.id); anotarBorrado(l, m.id); }
  else {
    const loc = rendition.currentLocation();
    let texto = '';
    try { texto = (await libro.getRange(loc.start.cfi)).toString(); } catch {}
    if (!texto) try { const r = rendition.getContents()[0]; texto = (r.document.body.innerText || '').slice(0, 140); } catch {}
    l.marcadores = [...(l.marcadores || []), { id:nuevoId(), cfi:loc.start.cfi, pct: l.pct != null ? Math.round(l.pct) : null,
      capitulo: nombreCapitulo(loc.start.href), texto:texto.trim().slice(0, 140), t:Date.now() }];
  }
  marcasCambiaron(l); actualizarBotonMarcador(); pintarListasMarcas();
}

/* Listas en el panel */
function pintarListasMarcas() {
  if (!libroActual) return;
  const subs = [...(libroActual.subrayados || [])].sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0));
  $('listaSubrayados').replaceChildren(...(subs.length ? subs.map(s => {
    const punto = el('span', { class:'punto' }); punto.style.background = COLORES_SUB[s.color];
    return el('div', { class:'itemMarca', onclick:() => { rendition.display(s.cfi); cerrarPaneles(); } },
      el('div', { class:'cabItem' }, punto, el('span', { text: s.pct != null ? s.pct + '%' : '' }),
        el('button', { class:'mini', text:'Editar', onclick:e => { e.stopPropagation(); editarSubrayado(s.id); } })),
      el('div', { class:'textoItem', text:s.texto }),
      s.nota ? el('div', { class:'notaItem', text:s.nota }) : null);
  }) : [el('p', { class:'vacio', text:'Mantén el dedo sobre una palabra y arrastra para subrayar.' })]));
  const mars = [...(libroActual.marcadores || [])].sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0));
  $('listaMarcadores').replaceChildren(...(mars.length ? mars.map(m => el('div', { class:'itemMarca', onclick:() => { rendition.display(m.cfi); cerrarPaneles(); } },
    el('div', { class:'cabItem' }, el('span', { text:(m.capitulo ? m.capitulo + ' · ' : '') + (m.pct != null ? m.pct + '%' : '') }),
      el('button', { class:'mini', text:'Quitar', onclick:e => { e.stopPropagation(); libroActual.marcadores = libroActual.marcadores.filter(x => x.id !== m.id); anotarBorrado(libroActual, m.id); marcasCambiaron(libroActual); pintarListasMarcas(); actualizarBotonMarcador(); } })),
    el('div', { class:'textoItem', text:m.texto || 'Página marcada' }))) : [el('p', { class:'vacio', text:'Toca el marcador de arriba para guardar una página.' })]));
}
function verPestanaPanel(cual) {
  ['Indice','Subrayados','Marcadores'].forEach(n => {
    $('pp' + n).classList.toggle('activo', n === cual);
    $('caja' + n).classList.toggle('oculto', n !== cual);
  });
  if (cual !== 'Indice') pintarListasMarcas();
}
['Indice','Subrayados','Marcadores'].forEach(n => $('pp' + n).onclick = () => verPestanaPanel(n));
$('botonMarcador').onclick = alternarMarcador;

/* ---------- Diccionario y traducción (inglés, español, italiano) ---------- */
const IDIOMAS = { en:'Inglés', es:'Español', it:'Italiano' };
let idiomaLibro = 'en';

function limpiarHtml(h) { const d = document.createElement('div'); d.innerHTML = h; return d.textContent.trim(); }

async function traducirTexto(texto, de, a) {
  if (configHC().url) try {
    const d = await llamarPuente({ accion:'traducir', texto:texto.slice(0, 1500), de, a });
    if (d.traduccion) return { principal:d.traduccion, otras:[] };
  } catch {}   // puente antiguo o sin conexión: se usa el otro servicio
  const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(texto.slice(0, 480)) + '&langpair=' + de + '|' + a;
  const d = await (await fetch(url)).json();
  const principal = d.responseData && d.responseData.translatedText;
  const otras = [...new Set((d.matches || []).map(m => m.translation).filter(t => t && t.toLowerCase() !== (principal || '').toLowerCase()))].slice(0, 3);
  if (!principal || /MYMEMORY WARNING|QUERY LENGTH/i.test(principal)) throw new Error(principal || 'sin respuesta');
  return { principal, otras };
}
/* Textos largos (una cita, un subrayado): se traducen por frases, porque el servicio acepta ~480 letras por vez */
const cacheTraducciones = new Map();
async function traducirLargo(texto, de, a) {
  const clave = de + '|' + a + '|' + texto;
  if (cacheTraducciones.has(clave)) return cacheTraducciones.get(clave);
  const frases = texto.match(/[^.!?…]+[.!?…»”"']*\s*/g) || [texto], trozos = [];
  let t = '';
  frases.forEach(f => { if (t && (t + f).length > 450) { trozos.push(t); t = ''; } t += f; });
  if (t) trozos.push(t);
  const partes = [];
  for (const tr of trozos) partes.push((await traducirTexto(tr.trim(), de, a)).principal);
  const res = partes.join(' ').replace(/\s+/g, ' ').trim();
  cacheTraducciones.set(clave, res); return res;
}
/* Las citas se traducen al español; si el libro ya está en español, al inglés */
function idiomasCita(l) { const id = l ? (l.idioma || (l === libroActual ? idiomaLibro : 'en')) : idiomaLibro; const de = IDIOMAS[id] ? id : 'en'; return { de, a:de === 'es' ? 'en' : 'es' }; }
async function definiciones(palabra, idioma) {
  try {
    const d = await (await fetch('https://en.wiktionary.org/api/rest_v1/page/definition/' + encodeURIComponent(palabra.toLowerCase()))).json();
    return (d[idioma] || []).slice(0, 2).map(e => ({ tipo:e.partOfSpeech, defs:(e.definitions || []).slice(0, 2).map(x => limpiarHtml(x.definition)).filter(Boolean) }));
  } catch { return []; }
}

/* La oración que rodea a la palabra seleccionada */
function fraseDe(sel, palabra) {
  try {
    const rango = sel.contents.range(sel.cfi);
    let n = rango.startContainer; if (n.nodeType === 3) n = n.parentNode;
    const bloque = n.closest('p,li,blockquote,div,body') || n;
    const antes = rango.cloneRange(); antes.selectNodeContents(bloque); antes.setEnd(rango.startContainer, rango.startOffset);
    const t = bloque.textContent, pos = antes.toString().length;
    const ini = Math.max(...['.', '!', '?', '…'].map(c => t.lastIndexOf(c, pos - 1))) + 1;
    const fin = t.slice(pos + palabra.length).search(/[.!?…]/);
    return t.slice(ini, fin < 0 ? t.length : pos + palabra.length + fin + 1).replace(/\s+/g, ' ').trim().slice(0, 500);
  } catch { return ''; }
}
function abrirTraduccion() {
  if (!seleccionActual) return;
  const sel = seleccionActual;
  const texto = sel.texto.replace(/\s+/g, ' ').trim();
  const esPalabra = !/\s/.test(texto) && texto.length < 40;
  let de = IDIOMAS[idiomaLibro] ? idiomaLibro : 'en';
  let a = leerLocal('idiomaDestino') || (de === 'es' ? 'it' : 'es'); if (a === de) a = de === 'es' ? 'en' : 'es';
  const res = el('div', { class:'resTraduccion' });
  const selector = el('div', { class:'opciones' });
  const deSel = el('select', { 'aria-label':'Idioma del texto', style:'font:inherit;padding:6px;border-radius:8px;border:1px solid var(--borde);background:var(--fondo);color:var(--texto)' },
    ...Object.entries(IDIOMAS).map(([k, n]) => el('option', { value:k, text:n })));
  deSel.value = de;
  let ultima = '';
  const sentido = el('div', { style:'margin-top:12px;white-space:pre-wrap' });
  const frase = esPalabra ? fraseDe(sel, texto) : '';
  const verSentido = frase ? el('button', { class:'mini', style:'margin-top:10px', text:'✦ Qué significa en esta frase', onclick:async () => {
    if (!claveIA()) { configurarIA(); return; }
    sentido.textContent = 'Pensando…';
    try { sentido.textContent = await pedirIA('Explica en español, en texto plano y máximo 60 palabras, qué significa la palabra dentro de la frase dada y da su mejor traducción ahí.', 'Idioma: ' + IDIOMAS[de] + '\nPalabra: ' + texto + '\nFrase: ' + frase); }
    catch (e) { sentido.textContent = 'No se pudo: ' + e.message; }
  } }) : null;
  const traducir = async () => {
    selector.replaceChildren(...Object.entries(IDIOMAS).filter(([k]) => k !== de).map(([k, n]) =>
      el('button', { class: k === a ? 'activo' : '', text:'→ ' + n, onclick:() => { a = k; guardarLocal('idiomaDestino', a); traducir(); } })));
    res.replaceChildren(el('p', { style:'color:var(--suave)', text:'Traduciendo…' }));
    try {
      const [t, defs] = await Promise.all([esPalabra ? traducirTexto(texto, de, a) : traducirLargo(texto, de, a).then(p => ({ principal:p, otras:[] })), esPalabra ? definiciones(texto, de) : Promise.resolve([])]);
      ultima = t.principal;
      res.replaceChildren(...[
        el('div', { class:'traduccion', text:t.principal }),
        t.otras.length ? el('div', { style:'font-size:13px;color:var(--suave);margin-top:6px', text:'También: ' + t.otras.join(' · ') }) : null,
        ...defs.map(d => el('div', { style:'margin-top:12px' },
          el('div', { style:'font-size:12px;color:var(--suave);text-transform:lowercase', text:d.tipo + ' (definición en inglés)' }),
          ...d.defs.map(x => el('div', { style:'font-size:14px;margin-top:3px', text:'• ' + x }))))].filter(Boolean));
    } catch (e) {
      res.replaceChildren(el('p', { class:'error', text:'No se pudo traducir. Revisa tu conexión a internet.' }));
    }
  };
  deSel.onchange = () => { de = deSel.value; if (a === de) a = de === 'es' ? 'en' : 'es'; traducir(); };
  const parWR = { en:{ es:'enes', it:'enit' }, es:{ en:'esen', it:'esit' }, it:{ en:'iten', es:'ites' } };
  abrirHoja('Traducir',
    el('blockquote', { class:'cita', text:texto }),
    el('div', { style:'display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px' }, deSel, selector),
    res,
    verSentido, sentido,
    el('div', { class:'acciones' },
      esPalabra ? el('button', { text:'WordReference', onclick:() => window.open('https://www.wordreference.com/' + parWR[de][a] + '/' + encodeURIComponent(texto), '_blank') }) : null,
      el('button', { text:'Guardar palabra', onclick:e => {
        if (!ultima) return;
        agregarVocabulario({ id:nuevoId(), palabra:texto, traduccion:ultima, de, a, libro:libroActual.titulo, libroId:libroActual.id, cfi:sel.cfi, t:Date.now() });
        e.target.textContent = 'Guardada ✓'; e.target.disabled = true;
      } }),
      el('button', { class:'principal', text:'Subrayar con la traducción', onclick:() => {
        if (!ultima) return;
        seleccionActual = sel; crearSubrayado('azul');
        const s = libroActual.subrayados[libroActual.subrayados.length - 1];
        s.nota = ultima; s.t = Date.now(); marcasCambiaron(libroActual); cerrarHoja();
      } })));
  $('barraSeleccion').classList.add('oculto');
  traducir();
}
