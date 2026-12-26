/* ---------- Gestos: tocar bordes, deslizar, tocar el centro ---------- */
const PULSACION_LARGA = 450;   // milisegundos manteniendo el dedo para seleccionar
/* La librería mide cuántas páginas tiene el capítulo apenas lo abre. Si después termina de cargar la letra
   (o una imagen) y el texto ocupa más, la última página quedaba fuera y se saltaba al capítulo siguiente.
   Aquí se vuelve a medir cuando pasa eso. */
function vistaDe(contents) { const m = rendition && rendition.manager; return m && m.views && m.views.all().find(v => v.contents === contents); }
function remedir(contents) {
  const v = vistaDe(contents); if (!v || esContinuo()) return false;
  const doc = contents.document, ancho = v.element.offsetWidth;
  if (doc.documentElement.scrollWidth <= ancho + 2) return false;   // el texto cabe: no hay nada que hacer
  try { v._expanding = false; v.expand(true); } catch {}
  return v.element.offsetWidth > ancho;
}
/* Antes de pasar al capítulo siguiente: ¿ya se vio la última línea? Si no, se muestra la página que falta */
function faltaUltimaPagina() {
  const m = rendition && rendition.manager, v = m && m.views && m.views.last();
  if (!v || !v.contents || esContinuo() || !m.layout) return false;
  const doc = v.contents.document, c = m.container;
  const w = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT); let ult = null, n;
  while ((n = w.nextNode())) if (n.textContent.trim()) ult = n;
  // lo último del capítulo puede ser una imagen (sin texto después): también cuenta
  const imgs = doc.querySelectorAll('img, svg'); const ultImg = imgs.length ? imgs[imgs.length - 1] : null;
  let fin = null;
  if (ult) {
    const r = doc.createRange(); r.selectNodeContents(ult);
    const cajas = r.getClientRects(); if (cajas.length) fin = cajas[cajas.length - 1];
  }
  if (ultImg) {
    const b = ultImg.getBoundingClientRect();
    if (b.width && b.height && (!fin || b.right > fin.right)) fin = b;
  }
  if (!fin) return false;
  const vistaHasta = c.scrollLeft - v.element.offsetLeft + c.offsetWidth;   // hasta dónde se ve, medido dentro del capítulo
  if (fin.left < vistaHasta - 2) return false;   // la última línea ya está a la vista (o atrás)
  const paso = m.layout.delta, necesario = Math.ceil((fin.right + 1) / paso) * paso;
  if (necesario > v.element.offsetWidth) { try { v.reframe(necesario, v.element.offsetHeight); } catch {} }
  m.scrollBy(paso, 0, true);   // mostrar la página siguiente del mismo capítulo
  setTimeout(() => { try { const l = rendition.currentLocation(); if (l && l.start) alMoverse(l); } catch {} }, 60);
  return true;
}
function conectarGestos(contents) {
  const doc = contents.document, win = contents.window;
  const reajustar = () => setTimeout(() => remedir(contents), 50);
  if (doc.fonts) { doc.fonts.addEventListener('loadingdone', reajustar); doc.fonts.ready.then(reajustar); }
  doc.querySelectorAll('img, image').forEach(i => { if (!i.complete) i.addEventListener('load', reajustar); });
  // el navegador no selecciona: la app maneja la selección (ver "Selección propia")
  const st = doc.createElement('style'); st.textContent = CSS_SIN_SELECCION; (doc.head || doc.documentElement).appendChild(st);
  doc.addEventListener('contextmenu', e => e.preventDefault());
  doc.addEventListener('selectstart', e => e.preventDefault());
  doc.addEventListener('dragstart', e => e.preventDefault());
  let x0 = null, y0 = null, t0 = 0, reloj = null, largo = false;
  const xEnPantalla = (e, x) => win.frameElement.getBoundingClientRect().left + x;
  const pararReloj = () => { clearTimeout(reloj); reloj = null; };
  doc.addEventListener('touchstart', e => {
    pararReloj();
    if (e.touches.length > 1) { x0 = null; return; }
    const t = e.changedTouches[0]; x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); largo = false; hayActividad();
    reloj = setTimeout(() => { reloj = null; if (x0 !== null && empezarSeleccion(contents, x0, y0)) largo = true; }, PULSACION_LARGA);
  }, { passive:true });
  doc.addEventListener('touchmove', e => {
    const t = e.changedTouches[0];
    if (largo) { e.preventDefault(); extenderHasta(t.clientX, t.clientY); return; }
    if (x0 !== null && Math.hypot(t.clientX - x0, t.clientY - y0) > 10) pararReloj();
  }, { passive:false });
  doc.addEventListener('touchend', e => {
    pararReloj();
    if (largo) { largo = false; x0 = null; e.preventDefault(); terminarSeleccion(); return; }
    if (x0 === null) return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    const x = xEnPantalla(e, t.clientX); x0 = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { if (!esContinuo()) avanzar(dx < 0 ? 1 : -1); return; }
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && Date.now() - t0 < 400) tocar(x, doc);
  });
  doc.addEventListener('touchcancel', () => { pararReloj(); x0 = null; if (largo) { largo = false; terminarSeleccion(); } });
  // con mouse (computador): mantener apretado el botón también selecciona
  let mx = null, my = null, mReloj = null, mLargo = false, saltarClick = false;
  doc.addEventListener('mousedown', e => {
    if ('ontouchstart' in window || e.button !== 0) return;
    mx = e.clientX; my = e.clientY; mLargo = false; clearTimeout(mReloj);
    mReloj = setTimeout(() => { if (mx !== null && empezarSeleccion(contents, mx, my)) mLargo = true; }, PULSACION_LARGA);
  });
  doc.addEventListener('mousemove', e => {
    if (mLargo) { extenderHasta(e.clientX, e.clientY); return; }
    if (mx !== null && Math.hypot(e.clientX - mx, e.clientY - my) > 6) { clearTimeout(mReloj); mx = null; }
  });
  doc.addEventListener('mouseup', () => { clearTimeout(mReloj); mx = null; if (mLargo) { mLargo = false; saltarClick = true; terminarSeleccion(); } });
  doc.addEventListener('click', e => {
    if (saltarClick) { saltarClick = false; return; }
    if (!('ontouchstart' in window)) tocar(xEnPantalla(e, e.clientX), doc);
  });
  doc.addEventListener('keydown', teclas);
}
function tocar(x, doc) {
  const sel = doc.getSelection && doc.getSelection();
  if (sel && sel.toString().length) return;
  if (selPropia || !$('barraSeleccion').classList.contains('oculto')) { limpiarSeleccion(); return; }
  if (!$('indice').classList.contains('oculto') || !$('ajustes').classList.contains('oculto') || !$('panelAudio').classList.contains('oculto')) { cerrarPaneles(); return; }
  const ancho = window.innerWidth;
  if (x < ancho * 0.3) avanzar(-1);
  else if (x > ancho * 0.7) avanzar(1);
  else $('lector').classList.toggle('inmersivo');
}
function teclas(e) {
  if (!rendition) return;
  if (e.key === 'ArrowRight') avanzar(1);
  if (e.key === 'ArrowLeft') avanzar(-1);
  if (e.key === ' ' && au && !/INPUT|TEXTAREA/.test((e.target && e.target.tagName) || '')) { e.preventDefault(); alternarAudio(); }
}
document.addEventListener('keydown', teclas);

/* ---------- Paneles ---------- */
function cerrarPaneles() { $('indice').classList.add('oculto'); $('ajustes').classList.add('oculto'); $('panelAudio').classList.add('oculto'); }
$('botonRecap').onclick = () => { if (libroActual) abrirRecap(libroActual); };
$('abrirIndice').onclick = () => { cerrarPaneles(); verPestanaPanel('Indice'); $('indice').classList.remove('oculto'); };
$('abrirAjustes').onclick = () => { cerrarPaneles(); $('ajustes').classList.remove('oculto'); };
$('abrirSubrayados').onclick = () => { cerrarPaneles(); verPestanaPanel('Subrayados'); $('indice').classList.remove('oculto'); };
$('abrirBuscar').onclick = abrirBusquedaLibro;
/* Temas y tamaño de letra desde el menú de abajo */
function abrirFondos(abrir) { $('menuFondos').classList.toggle('oculto', !abrir); $('botonFondo').setAttribute('aria-expanded', abrir ? 'true' : 'false'); }
$('botonFondo').onclick = () => abrirFondos($('menuFondos').classList.contains('oculto'));
// al esconderse el menú de lectura, los fondos quedan cerrados para la próxima vez
new MutationObserver(() => { if ($('lector').classList.contains('inmersivo')) abrirFondos(false); }).observe($('lector'), { attributes:true, attributeFilter:['class'] });
$('botonNoche').onclick = () => alternarNoche();
const cambiarLetra = d => { ajustes.tam = Math.max(60, Math.min(300, ajustes.tam + d)); ajustes.t = Date.now(); aplicarAjustes(); programarSubida(); };
$('letraMenos').onclick = () => cambiarLetra(-10);
$('letraMas').onclick = () => cambiarLetra(10);
function pintarMuestrasTema() {
  const activo = temaDelLibro(), menu = $('menuFondos');
  if (!menu.children.length) Object.entries(TEMAS_LECTURA).forEach(([tema, nombre]) => {
    const m = el('span', { class:'muestraFondo', 'aria-hidden':'true' }); m.style.background = COLORES[tema].bg;
    const b = el('button', { class:'opcionFondo', onclick:() => elegirTemaLectura(tema) }, m, el('span', { text:nombre }));
    b.dataset.tema = tema; menu.appendChild(b);
  });
  menu.querySelectorAll('.opcionFondo').forEach(b => {
    const es = !modoNoche && b.dataset.tema === activo;
    b.classList.toggle('activo', es); b.setAttribute('aria-pressed', es ? 'true' : 'false');
  });
  const nombre = modoNoche ? 'Noche' : TEMAS_LECTURA[activo];
  $('botonFondo').querySelector('.muestraFondo').style.background = coloresLectura().bg;
  $('nombreFondo').textContent = nombre; $('botonFondo').setAttribute('aria-label', 'Fondo del libro: ' + nombre);
  $('botonNoche').setAttribute('aria-pressed', modoNoche ? 'true' : 'false');
}

/* Buscar dentro del libro abierto */
async function buscarEnLibro(q, alAvanzar) {
  const res = [], items = libro.spine.spineItems;
  for (const [i, item] of items.entries()) {
    try { await item.load(libro.load.bind(libro)); res.push(...item.find(q).map(r => ({ cfi:r.cfi, extracto:r.excerpt, capitulo:nombreCapitulo(item.href) }))); } catch {}
    try { item.unload(); } catch {}
    alAvanzar(Math.round((i + 1) / items.length * 100));
    if (res.length >= 200) break;
  }
  return res;
}
function abrirBusquedaLibro() {
  if (!libro) return;
  cerrarPaneles();
  const campo = el('input', { type:'search', placeholder:'Palabra o frase', 'aria-label':'Buscar en el libro' });
  const lista = el('div');
  let busquedaId = 0;
  const buscar = async () => {
    const q = campo.value.trim(); if (q.length < 2) { lista.replaceChildren(el('p', { class:'vacio', text:'Escribe al menos dos letras.' })); return; }
    const id = ++busquedaId;
    lista.replaceChildren(el('p', { class:'vacio', text:'Buscando…' }));
    const res = await buscarEnLibro(q, pct => { if (id === busquedaId && lista.firstChild) lista.firstChild.textContent = 'Buscando… ' + pct + '%'; });
    if (id !== busquedaId) return;
    lista.replaceChildren(...(res.length ? [el('p', { style:'font-size:13px;color:var(--suave);margin:4px 0', text:res.length + (res.length >= 200 ? '+ resultados' : res.length === 1 ? ' resultado' : ' resultados') })].concat(
      res.map(r => el('div', { class:'itemMarca', onclick:() => { cerrarHoja(); rendition.display(r.cfi); } },
        r.capitulo ? el('div', { class:'cabItem' }, el('span', { text:r.capitulo })) : null,
        el('div', { class:'textoItem', text:r.extracto })))) : [el('p', { class:'vacio', text:'No aparece en este libro.' })]));
  };
  campo.onkeydown = e => { if (e.key === 'Enter') buscar(); };
  abrirHoja('Buscar en el libro', el('div', { class:'campo', style:'display:flex;gap:8px' }, campo, el('button', { class:'principal', style:'width:auto', text:'Buscar', onclick:buscar })), lista);
  setTimeout(() => campo.focus(), 100);
}
document.querySelectorAll('[data-cerrar]').forEach(b => b.onclick = cerrarPaneles);

/* ---------- Ajustes de lectura ---------- */
/* bg: fondo de la página · fg: letra · titulo: títulos, ❦ y letra capital · oscuro: fondo oscuro · sobrio: sin adornos */
const COLORES = {
  pergamino:{ bg:'#EADFCF', fg:'#2B2130', titulo:'#6E3B5C' },
  salvia:{ bg:'#DDE5D8', fg:'#26302A', titulo:'#47624F' },
  rosa:{ bg:'#F3E1E1', fg:'#3A2430', titulo:'#8A3F5C' },
  eink:{ bg:'#F2F1EC', fg:'#1C1C1A', titulo:'#1C1C1A' },
  ciruela:{ bg:'#241A28', fg:'#EADFCF', titulo:'#C2A66B', oscuro:true },
  bosque:{ bg:'#18231D', fg:'#DCE3D3', titulo:'#A9BF8F', oscuro:true },
  tinta:{ bg:'#171E2B', fg:'#D9DEE8', titulo:'#D3A96A', oscuro:true },
  cacao:{ bg:'#251B16', fg:'#E8D9C5', titulo:'#D08F6A', oscuro:true },
  noche:{ bg:'#121014', fg:'#B8A99A', titulo:'#8E8078', oscuro:true, sobrio:true }
};
/* ---------- Fondo de lectura ----------
   La app tiene su propio modo oscuro o claro (Apariencia). Dentro del lector, cada libro guarda su fondo
   (ajustes.temasLibro, se sincroniza con la tablet). Los libros sin fondo propio usan el último que elegiste.
   El modo noche es aparte y solo de este aparato: pone todos los libros oscuros sin borrar el fondo de cada uno. */
/* Fondos que se pueden elegir, en el orden del menú (4 claros arriba, 4 oscuros abajo) */
const TEMAS_LECTURA = { pergamino:'Pergamino', salvia:'Salvia', rosa:'Rosa', eink:'E-ink', ciruela:'Ciruela', bosque:'Bosque', tinta:'Tinta', cacao:'Cacao' };
const temaVigente = t => t === 'sepia' ? 'pergamino' : t;   // el sepia ya no existe: esos libros pasan a pergamino
let modoNoche = !!leerLocal('noche');
function temaDelLibro() {
  const propio = temaVigente(libroActual && (ajustes.temasLibro || {})[libroActual.id]), ultimo = temaVigente(ajustes.lectura);
  if (TEMAS_LECTURA[propio]) return propio;
  if (TEMAS_LECTURA[ultimo]) return ultimo;
  return modoBiblioteca() === 'oscuro' ? 'ciruela' : 'pergamino';
}
const temaLibro = () => modoNoche ? 'noche' : temaDelLibro();
function elegirTemaLectura(t) {
  if (t === 'noche') { alternarNoche(true); return; }
  if (!TEMAS_LECTURA[t]) return;
  if (modoNoche) { modoNoche = false; guardarLocal('noche', false); }
  if (libroActual) ajustes.temasLibro = Object.assign({}, ajustes.temasLibro, { [libroActual.id]:t });
  ajustes.lectura = t; ajustes.t = Date.now();
  aplicarAjustes(); programarSubida();
}
function alternarNoche(forzar) {
  modoNoche = forzar != null ? !!forzar : !modoNoche; guardarLocal('noche', modoNoche);
  aplicarAjustes();
  avisoBreve(modoNoche ? 'Modo noche · el fondo de cada libro vuelve al apagarlo' : 'Modo noche apagado');
}
function avisoBreve(texto) {
  const a = $('avisoLector');
  a.textContent = texto; a.classList.remove('oculto');
  clearTimeout(avisoBreve.t); avisoBreve.t = setTimeout(() => a.classList.add('oculto'), 2600);
}
/* Letras para leer: [nombre, valor CSS, familia de Google Fonts (null si ya viene en el teléfono)] */
const ITAL = ':ital,wght@0,400;0,700;1,400';
/* [nombre, valor CSS, familia en Google Fonts, grupo, descripción] */
const FUENTES = [
  ['Literata', 'Literata, Georgia, serif', 'Literata' + ITAL, 'Para leer', 'La más parecida a Kindle'],
  ['Lora', 'Lora, Georgia, serif', 'Lora' + ITAL, 'Para leer', 'Cálida y redondeada'],
  ['Source Serif', "'Source Serif 4', Georgia, serif", 'Source+Serif+4' + ITAL, 'Para leer', 'Sobria, de pantalla'],
  ['Merriweather', 'Merriweather, Georgia, serif', 'Merriweather' + ITAL, 'Para leer', 'Firme, buena en letra chica'],
  ['Crimson Pro', "'Crimson Pro', Georgia, serif", 'Crimson+Pro' + ITAL, 'Para leer', 'De libro impreso'],
  ['EB Garamond', "'EB Garamond', Georgia, serif", 'EB+Garamond' + ITAL, 'Para leer', 'Clásica antigua'],
  ['Libre Baskerville', "'Libre Baskerville', Georgia, serif", 'Libre+Baskerville' + ITAL, 'Para leer', 'Elegante y amplia'],
  ['Alegreya', 'Alegreya, Georgia, serif', 'Alegreya' + ITAL, 'Para leer', 'Con aire caligráfico'],
  ['Georgia', 'Georgia, serif', null, 'Para leer', 'Del sistema'],
  ['Palatino', "'Palatino Linotype', Palatino, serif", null, 'Para leer', 'Del sistema'],
  ['Cormorant', "'Cormorant Garamond', Georgia, serif", 'Cormorant+Garamond' + ITAL, 'Con carácter', 'La de los títulos del gabinete'],
  ['IM Fell', "'IM Fell English', Georgia, serif", 'IM+Fell+English:ital@0;1', 'Con carácter', 'De imprenta antigua'],
  ['Atkinson', "'Atkinson Hyperlegible', sans-serif", 'Atkinson+Hyperlegible' + ITAL, 'Sin serifa', 'Muy legible'],
  ['Nunito Sans', "'Nunito Sans', sans-serif", 'Nunito+Sans' + ITAL, 'Sin serifa', 'Redonda y suave'],
  ['Sans', 'system-ui, sans-serif', null, 'Sin serifa', 'Del sistema'],
  ['Del libro', 'original', null, 'Original', 'La que trae el EPUB']
];
/* El libro solo descarga la letra elegida, más Cormorant para los títulos del gabinete */
function fuentesLector() {
  const f = FUENTES.find(x => x[1] === ajustes.letra), fams = [];
  if (!(f && f[2] && f[2].startsWith('Cormorant'))) fams.push('Cormorant+Garamond:wght@500;600');
  if (f && f[2]) fams.push(f[2]);
  return 'https://fonts.googleapis.com/css2?' + fams.map(x => 'family=' + x).join('&') + '&display=swap';
}
/* Botones de letras, cada uno escrito con su propia letra (se descargan solo las letras de los nombres) */
(function pintarOpcionesLetra() {
  const conGoogle = FUENTES.filter(f => f[2]);
  const letras = [...new Set(conGoogle.map(f => f[0]).join(''))].join('');
  const vista = document.createElement('link'); vista.rel = 'stylesheet';
  vista.href = 'https://fonts.googleapis.com/css2?' + conGoogle.map(f => 'family=' + f[2].split(':')[0]).join('&') + '&text=' + encodeURIComponent(letras);
  document.head.appendChild(vista);
  const items = [];
  FUENTES.forEach(([nombre, valor, , grupo, desc], i) => {
    if (!i || FUENTES[i - 1][3] !== grupo) items.push(el('div', { class:'grupoLetra', text:grupo }));
    const nom = el('span', { text:nombre }); if (valor !== 'original') nom.style.fontFamily = valor;
    const b = el('button', {}, nom, el('small', { text:desc })); b.dataset.v = valor;
    items.push(b);
  });
  $('opLetra').replaceChildren(...items);
})();
/* Un solo botón con la letra elegida; al tocarlo se abre la lista */
function pintarBotonLetra() {
  const f = FUENTES.find(x => x[1] === ajustes.letra) || FUENTES[0];
  const n = $('nombreLetra'); n.textContent = f[0]; n.style.fontFamily = f[1] === 'original' ? '' : f[1];
}
function abrirListaLetras(abrir) {
  $('opLetra').classList.toggle('oculto', !abrir); $('botonElegirLetra').setAttribute('aria-expanded', abrir ? 'true' : 'false');
  if (abrir) { const a = $('opLetra').querySelector('button.activo'); if (a) a.scrollIntoView({ block:'nearest' }); }
}
$('botonElegirLetra').onclick = () => abrirListaLetras($('opLetra').classList.contains('oculto'));
function coloresLectura() { return COLORES[temaLibro()] || COLORES.ciruela; }
const TAM_BASE_PX = 21;
function cssLectura() {
  const c = coloresLectura();
  const px = (TAM_BASE_PX * ajustes.tam / 100).toFixed(1);
  const letra = ajustes.letra === 'original' ? '' :
    `body, body *:not(svg):not(math) { font-family: ${ajustes.letra} !important; }`;
  const adornos = !esGabinete() || c.sobrio ? '' : `
    html body h1, html body h2, html body h3 { font-family: 'Cormorant Garamond', Georgia, serif !important; font-weight: 600 !important;
      color: ${c.titulo || c.fg} !important; text-align: center !important; letter-spacing: .02em; }
    html body h1::after, html body h2::after { content: '❦'; display: block; font-size: .6em; margin-top: .35em; color: ${c.titulo || c.fg}; }
    body h1 + p::first-letter, body h2 + p::first-letter, body h3 + p::first-letter {
      float: left; font-family: 'Cormorant Garamond', Georgia, serif; font-weight: 600; font-size: 3.3em; line-height: .8;
      padding: .1em .1em 0 0; color: ${c.titulo || c.fg}; }`;
  // constelación sobre el título de cada capítulo: va en todos los fondos, con el color de los títulos
  const estrella = (x, y, r) => `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`;
  const constelacion = encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 30"><path fill="${c.titulo || c.fg}" d="${
    [[20, 23, 3.5], [39, 16, 6], [60, 10, 9.5], [81, 17, 6], [100, 23, 3.5]].map(e => estrella(...e)).join('')}"/></svg>`);
  const estrellas = `
    html body h1::before, html body h2::before { content: '' !important; display: block !important; width: 120px; height: 30px;
      margin: 0 auto .3em !important; background: url("data:image/svg+xml,${constelacion}") center / contain no-repeat !important; }
    html body h1, html body h2 { text-align: center !important; }
    html body h1 + h2::before { display: none !important; }
    html [data-constelacion]::before { content: '' !important; display: block !important; width: 120px; height: 30px;
      margin: 0 auto .6em !important; background: url("data:image/svg+xml,${constelacion}") center / contain no-repeat !important; }`;
  // imágenes: nunca más anchas ni más altas que la página, centradas y sin partirse entre dos páginas
  const altoImg = Math.round((window.innerHeight || 800) * 0.8);
  const imagenes = `
    body img, body svg:not([width="0"]):not([height="0"]) {
      max-width: 100% !important; max-height: ${altoImg}px !important; width: auto !important; height: auto !important;
      object-fit: contain; display: block !important; float: none !important;
      margin-left: auto !important; margin-right: auto !important; break-inside: avoid;
      ${c.oscuro ? 'filter: invert(1) hue-rotate(180deg); mix-blend-mode: screen;' : 'mix-blend-mode: multiply;'} }
    body figure, body p:has(> img:only-child), body div:has(> img:only-child),
    body p:has(> svg:only-child), body div:has(> svg:only-child) {
      text-align: center !important; text-indent: 0 !important; width: auto !important; max-width: 100% !important;
      margin-left: 0 !important; margin-right: 0 !important; padding-left: 0 !important; padding-right: 0 !important;
      break-inside: avoid; }`;
  return `
    html, body { background: ${c.bg} !important; color: ${c.fg} !important; }
    html { font-size: ${px}px !important; -webkit-text-size-adjust: 100% !important; }
    ${imagenes}
    body { font-size: ${px}px !important; line-height: ${ajustes.inter} !important; }
    body p, body div, body span, body li, body blockquote, body a, body em, body i, body b,
    body strong, body small, body td, body th, body dd, body dt, body section, body article {
      font-size: 1em !important; line-height: ${ajustes.inter} !important;
      color: ${c.fg} !important; background-color: transparent !important; }
    body h1 { font-size: 1.6em !important; } body h2 { font-size: 1.4em !important; }
    body h3 { font-size: 1.2em !important; } body h4, body h5, body h6 { font-size: 1.05em !important; }
    body h1, body h2, body h3, body h4, body h5, body h6 { color: ${c.fg} !important; line-height: 1.3 !important; }
    ${letra}
    ${adornos}
    ${estrellas}
  `;
}
/* Muchos libros no marcan el título del capítulo como h1 o h2: ahí se usa el índice del libro para saber dónde empieza cada uno.
   Solo se agrega un atributo, así los subrayados y la página guardada no se mueven. */
function marcarCapitulos(contents) {
  const doc = contents.document, seccion = libro && libro.spine.get(contents.sectionIndex);
  if (!seccion || !doc.body) return;
  const archivo = h => decodeURIComponent((h || '').split('#')[0]).split('/').pop();
  const recorrer = lista => (lista || []).flatMap(x => [x, ...recorrer(x.subitems)]);
  for (const x of recorrer(libro.navigation && libro.navigation.toc)) {
    if (archivo(x.href) !== archivo(seccion.href)) continue;
    const ancla = (x.href.split('#')[1] || '');
    let el = ancla ? doc.getElementById(ancla) : doc.body;
    // una marca al comienzo del archivo suele estar vacía o dentro de otra cosa: ahí las estrellas van arriba de todo
    if (el && el !== doc.body) {
      const antes = doc.createRange(); antes.setStart(doc.body, 0); antes.setEndBefore(el);
      if (!antes.toString().trim()) el = doc.body;
    }
    if (!el) el = doc.body;
    // si ahí ya hay un h1 o h2, las estrellas ya salen
    if (el === doc.body ? el.querySelector('h1, h2')
      : el.closest('h1, h2') || el.querySelector('h1, h2') || (el.nextElementSibling && el.nextElementSibling.matches('h1, h2'))) continue;
    // portadas, dedicatorias y otras páginas casi vacías quedan sin adorno
    if (el === doc.body && el.textContent.trim().length < 600) continue;
    el.setAttribute('data-constelacion', '');
  }
}
function ponerEstilo(contents) {
  const doc = contents.document;
  try { marcarCapitulos(contents); } catch (e) { console.warn('No se pudieron marcar los capítulos', e); }
  let f = doc.getElementById('fuentes-lector');
  if (!f) { f = doc.createElement('link'); f.id = 'fuentes-lector'; f.rel = 'stylesheet'; (doc.head || doc.documentElement).appendChild(f); }
  const url = fuentesLector(); if (f.href !== url) f.href = url;
  let st = doc.getElementById('ajustes-lector');
  if (!st) { st = doc.createElement('style'); st.id = 'ajustes-lector'; (doc.head || doc.documentElement).appendChild(st); }
  st.textContent = cssLectura();
}
function registrarTemas() {
  rendition.hooks.content.register(ponerEstilo);
}
let reacomodo = null;
function reacomodar() {
  clearTimeout(reacomodo);
  reacomodo = setTimeout(() => {
    if (!rendition || !rendition.manager) return;
    const loc = rendition.currentLocation();
    const lugar = loc && loc.start && (libroActual && seVeElGuardado(loc, libroActual.cfi) ? libroActual.cfi : loc.start.cfi);
    try { rendition.resize(); } catch (e) {}
    const repintar = () => { try { if (libroActual) (libroActual.subrayados || []).forEach(pintarSubrayado); } catch {} };
    // al cambiar letra o fondo el texto se mueve: los subrayados se vuelven a dibujar en su nuevo lugar
    if (lugar) Promise.resolve(rendition.display(lugar)).then(() => volverAlAsentarse(lugar)).then(repintar, repintar); else repintar();
  }, 350);
}
/* Una o dos páginas. Se guarda solo en este dispositivo (en el PC puedes querer dos y en el celular una).
   Automático: dos páginas cuando el lector mide al menos ANCHO_DOS_PAGINAS px de ancho (PC, tablet horizontal). */
const ANCHO_DOS_PAGINAS = 900;
let modoPaginas = leerLocal('paginas') || 'auto';
function opcionesPaginas() {
  if (esContinuo()) return { flow:'scrolled-doc', spread:'none' };
  if (modoPaginas === 'una') return { flow:'paginated', spread:'none' };
  return { flow:'paginated', spread:'auto', minSpreadWidth: modoPaginas === 'dos' ? 1 : ANCHO_DOS_PAGINAS };
}
function aplicarPaginas() {
  marcarActivo('opPag', modoPaginas);
  if (!rendition || !rendition.manager || esContinuo()) return;
  const o = opcionesPaginas();
  try { rendition.spread(o.spread, o.minSpreadWidth); } catch (e) {}
  reacomodar();
}
document.querySelectorAll('#opPag button').forEach(b => b.onclick = () => {
  modoPaginas = b.dataset.v; guardarLocal('paginas', modoPaginas); aplicarPaginas();
});
function aplicarMargenes() {
  $('visor').style.paddingLeft = $('visor').style.paddingRight = ajustes.marg + 'px';
}
/* Modo oscuro: por defecto sigue al teléfono; si eliges un tema en Aa se respeta */
const oscuroDelSistema = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
/* Modo de la app (oscuro o claro); el fondo de lectura va aparte, en temaLibro() */
function temaActual() {
  if (ajustes.modo !== 'manual') return oscuroDelSistema && oscuroDelSistema.matches ? 'oscuro' : 'claro';
  return ajustes.tema === 'oscuro' ? 'oscuro' : 'claro';
}
if (oscuroDelSistema) oscuroDelSistema.addEventListener('change', () => { aplicarAjustes(); });

function aplicarAjustes() {
  // antes el sepia era un modo de toda la app; ahora es un fondo de lectura
  if (ajustes.tema === 'sepia') { ajustes.tema = 'claro'; if (!ajustes.lectura) ajustes.lectura = 'pergamino'; }
  const tema = temaActual();
  document.body.classList.toggle('oscuro', tema === 'oscuro');
  document.body.classList.remove('sepia');
  $('lector').dataset.tema = temaLibro();
  ajustes.color = 'gabinete';
  document.documentElement.dataset.color = 'gabinete';
  aplicarApariencia();
  ['estante', 'estanteCat', 'tomos'].forEach(id => { const g = $(id); g.classList.remove('grande', 'mediana', 'pequena'); g.classList.add(ajustes.vista || 'grande'); });
  document.querySelector('meta[name=theme-color]').content = modoBiblioteca() === 'claro' ? '#F1E8D8' : '#2B2130';
  $('lector').style.background = coloresLectura().bg;
  $('lector').style.setProperty('--info', coloresLectura().titulo || coloresLectura().fg);
  document.documentElement.style.colorScheme = modoBiblioteca() === 'oscuro' ? 'dark' : 'light';
  pintarMuestrasTema();
  if (rendition && rendition.manager) { try { (libroActual.subrayados || []).forEach(pintarSubrayado); } catch {} }
  aplicarMargenes();
  if (rendition && rendition.manager) {
    rendition.getContents().forEach(ponerEstilo);
    reacomodar();
  }
  $('tam').value = ajustes.tam; $('vTam').textContent = ajustes.tam + '%';
  $('inter').value = ajustes.inter; $('vInter').textContent = ajustes.inter.toFixed(1);
  $('marg').value = ajustes.marg; $('vMarg').textContent = ajustes.marg + ' px';
  marcarActivo('opLetra', ajustes.letra); pintarBotonLetra(); marcarActivo('opPag', modoPaginas); marcarFlujo();
  guardarLocal('ajustes', ajustes);
}
function marcarActivo(id, v) { document.querySelectorAll('#' + id + ' button').forEach(b => b.classList.toggle('activo', b.dataset.v === v)); }
document.querySelectorAll('#opLetra button').forEach(b => b.onclick = () => { ajustes.letra = b.dataset.v; ajustes.t = Date.now(); abrirListaLetras(false); aplicarAjustes(); programarSubida(); });
$('tam').oninput = e => { ajustes.tam = parseInt(e.target.value, 10); ajustes.t = Date.now(); aplicarAjustes(); programarSubida(); };
$('inter').oninput = e => { ajustes.inter = Math.round(parseFloat(e.target.value) * 10) / 10; ajustes.t = Date.now(); aplicarAjustes(); programarSubida(); };
$('marg').oninput = e => { ajustes.marg = parseInt(e.target.value, 10); ajustes.t = Date.now(); aplicarAjustes(); programarSubida(); };

/* Estreno del diseño "Gabinete de curiosidades": se activa una vez; después se puede cambiar en Apariencia */
if (!ajustes.gabinete) {
  ajustes.gabinete = 1; ajustes.color = 'gabinete'; ajustes.modo = 'manual'; ajustes.tema = 'oscuro';
  if (!ajustes.letra || ajustes.letra === 'Georgia, serif') ajustes.letra = 'Lora, Georgia, serif';
}
aplicarAjustes();

/* ---------- Botón "atrás" del teléfono: cierra lo último que abriste ----------
   Cada cosa abierta (saga, libro, panel, ficha, búsqueda) deja un paso en el historial.
   Al apretar atrás se cierra la capa de más arriba en vez de salir de la app. */
let pasosHistoria = 0, ignorarRetroceso = 0, revisionPendiente = false;
const visible = id => !$(id).classList.contains('oculto');
function capasAbiertas() {
  return document.querySelectorAll('.fondoHoja').length
    + (visible('barraSeleccion') ? 1 : 0)
    + (visible('indice') ? 1 : 0) + (visible('ajustes') ? 1 : 0) + (visible('panelAudio') ? 1 : 0)
    + (visible('lector') ? 1 : 0)
    + (seleccionando ? 1 : 0)
    + (visible('vistaSaga') ? 1 : 0) + (cajonAbierto != null ? 1 : 0)
    + (seccion !== 'biblioteca' ? 1 : 0);
}
function cerrarCapaSuperior() {
  const busqueda = [...document.body.children].filter(e => e.classList.contains('fondoHoja')).pop();
  if (busqueda) { busqueda.click(); return; }
  if ($('hojas').children.length) { cerrarHoja(); return; }
  if (visible('barraSeleccion')) { limpiarSeleccion(); return; }
  if (visible('indice') || visible('ajustes') || visible('panelAudio')) { cerrarPaneles(); return; }
  if (visible('lector')) { cerrarLibro(); return; }
  if (seleccionando) { modoSeleccion(false); return; }
  if (visible('vistaSaga')) { cerrarSaga(); return; }
  if (cajonAbierto != null) { cerrarCajon(); return; }
  if (seccion !== 'biblioteca') { irSeccion('biblioteca'); return; }
}
function ajustarHistoria() {
  revisionPendiente = false;
  const n = capasAbiertas();
  while (pasosHistoria < n) { history.pushState({ capa: ++pasosHistoria }, ''); }
  if (pasosHistoria > n) {
    // se cerró algo con un botón de la app: quitar sus pasos del historial
    ignorarRetroceso++; history.go(n - pasosHistoria); pasosHistoria = n;
  }
}
function revisarHistoria() { if (!revisionPendiente) { revisionPendiente = true; setTimeout(ajustarHistoria, 0); } }
window.addEventListener('popstate', () => {
  if (ignorarRetroceso > 0) { ignorarRetroceso--; return; }
  pasosHistoria = Math.max(0, pasosHistoria - 1);
  cerrarCapaSuperior();
  revisarHistoria();
});
new MutationObserver(revisarHistoria).observe(document.body, { attributes:true, attributeFilter:['class'], subtree:true, childList:true });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
