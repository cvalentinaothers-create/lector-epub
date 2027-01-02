/* ---------- Agregar libros desde el celular a tu carpeta de Drive ---------- */
function carpetaPrincipal() {
  const cuenta = {};
  for (const l of libros.values()) if (l.carpeta) cuenta[l.carpeta] = (cuenta[l.carpeta] || 0) + 1;
  return Object.entries(cuenta).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}
async function subirLibros(archivos) {
  const lista = [...archivos].filter(f => /\.epub$/i.test(f.name));
  if (!lista.length) { alert('Elige archivos .epub'); return; }
  const carpeta = carpetaPrincipal();
  let hechos = 0;
  for (const f of lista) {
    estado('Subiendo ' + (++hechos) + ' de ' + lista.length + ': ' + f.name + '…');
    try {
      const meta = { name:f.name, mimeType:'application/epub+zip' }; if (carpeta) meta.parents = [carpeta];
      const ini = await driveEnviar('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,createdTime,modifiedTime,parents',
        { method:'POST', headers:{ 'Content-Type':'application/json; charset=UTF-8', 'X-Upload-Content-Type':'application/epub+zip' }, body:JSON.stringify(meta) });
      const destino = ini.headers.get('Location');
      if (!destino) throw new Error('Drive no entregó la dirección de subida');
      const r = await fetch(destino, { method:'PUT', headers:{ 'Content-Type':'application/epub+zip' }, body:f });
      if (!r.ok) throw new Error('Drive respondió ' + r.status);
      const info = await r.json();
      const l = libroNuevo(info); l.tam = f.size; l.carpeta = (info.parents || [carpeta])[0] || null;
      l.agregado = Date.now();
      try { await escanear(l, await zipLocal(await f.arrayBuffer())); } catch { await guardarLibro(l); }
      pintar();
    } catch (e) { alert('No se pudo subir ' + f.name + ': ' + e.message); }
  }
  estado(lista.length === 1 ? 'Libro agregado a tu Drive.' : lista.length + ' libros agregados a tu Drive.');
  etiquetarNuevosHC();
}
$('archivoNuevo').onchange = e => { const fs = e.target.files; if (fs && fs.length) subirLibros(fs).finally(() => { e.target.value = ''; }); };

/* ---------- Borrar un libro (va a la papelera de Drive) ---------- */
async function moverAPapelera(l) {
  await driveEnviar('https://www.googleapis.com/drive/v3/files/' + l.id, { method:'PATCH', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ trashed:true }) });
  libros.delete(l.id); await DB.borrar(l.id);
}
async function borrarLibro(l) {
  if (!confirm('¿Borrar "' + l.titulo + '"?\n\nEl archivo se mueve a la papelera de tu Google Drive. Desde ahí lo puedes recuperar durante 30 días.')) return;
  try {
    await moverAPapelera(l);
    cerrarHoja(); if (sagaAbierta) pintarSaga(); pintar();
    estado('"' + l.titulo + '" se movió a la papelera de Drive.');
  } catch (e) { alert('No se pudo borrar: ' + e.message); }
}

/* ---------- Secciones: Biblioteca, Categorías, Notas, Vocabulario ---------- */
let seccion = 'biblioteca', vocabulario = [], filtroVocab = 'todos', catActiva = leerLocal('catActiva') || null;
const SECCIONES = { biblioteca:'secBiblioteca', leidos:'secLeidos', categorias:'secCategorias', notas:'secNotas', vocabulario:'secVocabulario', estadisticas:'secEstadisticas' };
const AYUDA_BUSCAR = { biblioteca:'Buscar en tu biblioteca', leidos:'Buscar en tus lecturas', categorias:'Buscar en esta categoría', notas:'Buscar en tus subrayados y notas', vocabulario:'Buscar palabras', estadisticas:'Buscar en los libros del año' };
const TITULOS = { biblioteca:'Mi estantería', leidos:'Leyendo y leídos', categorias:'Categorías', notas:'Notas y vocabulario', vocabulario:'Notas y vocabulario', estadisticas:'Estadísticas' };

function irSeccion(s) {
  if (sagaAbierta) { sagaAbierta = null; $('vistaSaga').classList.add('oculto'); $('biblioteca').classList.remove('oculto'); }
  if (cajonAbierto != null) { cajonAbierto = null; $('vistaCajon').classList.add('oculto'); $('biblioteca').classList.remove('oculto'); }
  seccion = s;
  Object.entries(SECCIONES).forEach(([k, id]) => $(id).classList.toggle('oculto', k !== s));
  const enNav = s === 'vocabulario' ? 'notas' : s;   // notas y vocabulario comparten pestaña
  document.querySelectorAll('#navInferior button').forEach(b => { const a = b.dataset.s === enNav; b.classList.toggle('activo', a); b.setAttribute('aria-current', a ? 'page' : 'false'); });
  $('segNotas').classList.toggle('oculto', enNav !== 'notas');
  document.querySelectorAll('#segNotas button').forEach(b => { const a = b.dataset.n === s; b.classList.toggle('activo', a); b.setAttribute('aria-pressed', a ? 'true' : 'false'); });
  $('tituloSeccion').textContent = TITULOS[s];
  $('buscar').placeholder = AYUDA_BUSCAR[s]; $('buscar').value = '';
  window.scrollTo(0, 0); pintar();
}
document.querySelectorAll('#navInferior button').forEach(b => b.onclick = () => irSeccion(b.dataset.s === 'notas' ? (leerLocal('subNotas') || 'notas') : b.dataset.s));
document.querySelectorAll('#segNotas button').forEach(b => b.onclick = () => { guardarLocal('subNotas', b.dataset.n); irSeccion(b.dataset.n); });

function pintar() {
  if (seccion === 'biblioteca') pintarBiblioteca();
  else if (seccion === 'leidos') pintarLeidos();
  else if (seccion === 'categorias') pintarCategorias();
  else if (seccion === 'notas') pintarNotas();
  else if (seccion === 'estadisticas') pintarEstadisticas();
  else pintarVocabulario();
  pintarResumen();
  if (sagaAbierta) pintarSaga();
  if (cajonAbierto != null && !$('vistaCajon').classList.contains('oculto')) pintarCajon();
}

/* Leyendo y leídos: lo que lees ahora y una repisa con los lomos de lo que terminaste */
const LOMOS = [['#6E3B5C','#EADFCF','#C2A66B'], ['#556B47','#EADFCF','#C2A66B'], ['#B07AA1','#2B2130','#6E3B5C'], ['#8E5E82','#EADFCF','#EADFCF'],
  ['#3F5235','#EADFCF','#C2A66B'], ['#E89BB0','#2B2130','#6E3B5C'], ['#4A3548','#EADFCF','#C2A66B'], ['#6F8A5E','#2B2130','#EADFCF']];
const SIMBOLOS = ['✦', '❀', '☾', '✧', '❦'];
const ROMANOS = n => { if (n == null || n < 1 || n > 39 || n % 1) return null; const d = ['', 'X', 'XX', 'XXX'], u = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX']; return d[Math.floor(n / 10)] + u[n % 10]; };
/* Colores principales de una portada: primero el que más se ve (los muy grises o negros pesan menos) */
const coloresGuardados = new Map();
function coloresPortada(src) {
  if (!coloresGuardados.has(src)) coloresGuardados.set(src, new Promise(res => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onerror = () => res([]);
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = 40; c.height = 60;
        const g = c.getContext('2d'); g.drawImage(img, 0, 0, 40, 60);
        const d = g.getImageData(0, 0, 40, 60).data, grupos = new Map();
        for (let i = 0; i < d.length; i += 4) {
          const k = (d[i] >> 5) * 64 + (d[i + 1] >> 5) * 8 + (d[i + 2] >> 5);
          const x = grupos.get(k) || [0, 0, 0, 0]; x[0]++; x[1] += d[i]; x[2] += d[i + 1]; x[3] += d[i + 2]; grupos.set(k, x);
        }
        const lista = [...grupos.values()].map(([n, r, v, a]) => {
          const rgb = [r / n, v / n, a / n], max = Math.max(...rgb), min = Math.min(...rgb);
          return { rgb, peso:n * (0.25 + (max ? (max - min) / max : 0) * (max / 255)) };
        }).sort((a, b) => b.peso - a.peso);
        const elegidos = [];
        for (const { rgb } of lista) {
          if (elegidos.every(e => Math.hypot(e[0] - rgb[0], e[1] - rgb[1], e[2] - rgb[2]) > 60)) elegidos.push(rgb);
          if (elegidos.length === 5) break;
        }
        res(elegidos.map(rgb => '#' + rgb.map(n => Math.round(n).toString(16).padStart(2, '0')).join('')));
      } catch { res([]); }
    };
    img.src = src;
  }));
  return coloresGuardados.get(src);
}
function pintarDegradado(b, color) {
  const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const tono = (hacia, p) => 'rgb(' + rgb.map(n => Math.round(n + (hacia - n) * p)).join(',') + ')';
  const clara = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] > 140;
  b.style.background = 'linear-gradient(180deg, ' + tono(255, 0.18) + ', ' + color + ' 45%, ' + tono(0, 0.3) + ')';
  // texto oscuro sobre colores claros, crema sobre los oscuros; en los claros el pie no se oscurece tanto
  if (clara) b.style.background = 'linear-gradient(180deg, ' + tono(255, 0.3) + ', ' + color + ' 55%, ' + tono(0, 0.12) + ')';
  b.style.color = clara ? '#24182A' : '#FFF8EC';
  b.style.borderTopColor = b.style.borderBottomColor = clara ? 'rgba(36,24,42,.55)' : '#C2A66B';
}
/* Título para el lomo: sin paréntesis ni subtítulo y, en las sagas, sin repetir el nombre del nicho */
function tituloCorto(l) {
  const base = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const limpio = (l.titulo || '').replace(/\s*[([][^)\]]*[)\]]/g, '').trim() || l.titulo || '';
  const saga = base((l.saga || '').trim());
  let t = limpio;
  if (saga && base(t.normalize('NFC')).startsWith(saga)) {
    const resto = t.normalize('NFC').slice(l.saga.trim().length);
    if (/^[\s:,\-–—]/.test(resto)) {
      const r = resto.replace(/^[\s:,\-–—#]*(\d+(\.\d+)?[\s:,.\-–—]+)?((y|and|e)\s+)?/i, '');
      if (r.length >= 3) t = r;
    }
  }
  const partes = t.split(/\s*:\s*|\s+[\-–—]\s+/).filter(Boolean);
  if (partes.length > 1) {   // "Saga 2: Título" se queda con el título; "Título: subtítulo", con lo primero
    const esRotulo = /(\d+|\b(book|libro|vol\.?|volume|volumen|tomo)\s+\w+)$/i.test(partes[0]) || (saga && base(partes[0]) === saga);
    t = esRotulo ? partes.slice(1).join(': ') : partes[0];
  }
  return t.charAt(0).toUpperCase() + t.slice(1);
}
/* Una línea si cabe; si no, dos líneas en un lomo más ancho; y recién entonces letra más chica (mínimo 12) */
const reglaLomo = document.createElement('canvas').getContext('2d');
function ajusteTitulo(texto, largo) {
  const mide = px => { reglaLomo.font = '600 ' + px + "px 'Cormorant Garamond', Georgia, serif"; return reglaLomo.measureText(texto).width; };
  if (mide(14) <= largo) return { lineas:1, letra:14 };
  for (const letra of [14, 13]) if (mide(letra) <= largo * 1.65) return { lineas:2, letra };
  return { lineas:2, letra:12 };
}
document.fonts && document.fonts.ready.then(() => { if (seccion === 'leidos') pintarLeidos(); });
function lomo(l) {
  const h = hashTexto(l.saga ? claveSaga(l.saga) : l.titulo);   // los tomos de una saga comparten color
  const [fondo, letra, banda] = LOMOS[h % LOMOS.length];
  const alto = 132 + hashTexto(l.titulo) % 22, ancho = 34 + (hashTexto(l.id) % 4) * 4;
  const dnf = l.estado === 'dnf';
  const marca = dnf ? (l.pct != null ? Math.round(l.pct) + '%' : 'DNF') : (l.saga && ROMANOS(l.num)) || SIMBOLOS[h % SIMBOLOS.length];
  const b = el('button', { class:'lomo' + (dnf ? ' dnf' : ''), title:l.titulo, 'aria-label':l.titulo + (l.autor ? ', de ' + l.autor : '') + (dnf ? ', sin terminar' : ''), onclick:() => fichaLibro(l) });
  Object.assign(b.style, { background:fondo, color:letra, borderTopColor:banda, borderBottomColor:banda, width:ancho + 'px', height:alto + 'px' });
  b.dataset.ancho = ancho;
  if (l.lomoPersonal) {   // la foto del lomo real: el grosor sale de la proporción de la imagen
    const img = el('img', { src:l.lomoPersonal, alt:'' });
    const w = Math.round(Math.min(64, Math.max(22, alto * (l.lomoProp || ancho / alto))));
    b.classList.add('real'); b.style.width = w + 'px'; b.dataset.ancho = w;
    b.append(img);
  } else {
    const portada = portadaDe(l);
    if (l.colorLomo) pintarDegradado(b, l.colorLomo);
    else if (portada) coloresPortada(portada).then(cs => { if (cs.length) pintarDegradado(b, cs[0]); });
    const texto = l.tituloLomo || tituloCorto(l);
    let largo = alto - 40, { lineas, letra:px } = ajusteTitulo(texto, largo);
    if (px < 14 || (lineas > 1 && !l.tituloLomo && texto.length > 24)) {   // los muy largos, además, en un lomo un poco más alto
      largo = 142; b.style.height = (largo + 40) + 'px'; ({ lineas, letra:px } = ajusteTitulo(texto, largo));
    }
    const tl = el('span', { class:'tl' + (lineas > 1 ? ' doble' : ''), text:texto });
    tl.style.fontSize = px + 'px';
    if (lineas > 1) {
      tl.style.height = largo + 'px';
      const w = Math.max(ancho, 42); b.style.width = w + 'px'; b.dataset.ancho = w;
    }
    b.append(tl, el('span', { class:'sim', text:marca }));
  }
  b.append(el('span', { class:'brillo', 'aria-hidden':'true' }));
  return b;
}
/* Las sagas van juntas y por tomo; cada saga o libro suelto se ubica según lo último que terminaste */
function bloquesLeidos(lista) {
  const grupos = new Map();
  for (const l of lista) {
    const k = l.saga ? 'saga:' + claveSaga(l.saga) : l.id;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(l);
  }
  const fin = g => Math.max(...g.map(l => l.terminado || 0));
  return [...grupos.values()]
    .map(g => g.sort((a, b) => (a.num ?? 999) - (b.num ?? 999) || a.titulo.localeCompare(b.titulo)))
    .sort((a, b) => fin(b) - fin(a) || (a[0].autor || '').localeCompare(b[0].autor || '') || a[0].titulo.localeCompare(b[0].titulo));
}
/* Reparte los lomos en repisas según el ancho, con los adornos entre bloques (nunca dentro de una saga) */
function armarEstantes(bloques, anchoUtil) {
  const cuantos = adornosCada() === 0 ? 0 : adornosCada() > 8 ? 1 : 2;
  const chico = anchoUtil < 500, anchoAdorno = chico ? 42 : 56, hueco = 3;
  const libre = anchoUtil - cuantos * (anchoAdorno + hueco);
  const filas = [[]]; let usado = 0;
  bloques.forEach((g, nBloque) => {
    const piezas = g.map(l => { const n = lomo(l); return { n, w:Number(n.dataset.ancho) + hueco, bloque:nBloque }; });
    const total = piezas.reduce((t, p) => t + p.w, 0);
    if (usado && usado + total > libre && total <= libre) { filas.push([]); usado = 0; }   // la saga que cabe entera no se corta
    for (const p of piezas) {
      if (usado && usado + p.w > libre) { filas.push([]); usado = 0; }
      filas[filas.length - 1].push(p); usado += p.w;
    }
  });
  let nAdorno = 0;
  return filas.map((fila, f) => {
    const nodos = fila.map(p => p.n);
    const cortes = [];
    for (let i = 1; i <= fila.length; i++) if (i === fila.length ? !(filas[f + 1] && filas[f + 1][0].bloque === fila[i - 1].bloque) : fila[i].bloque !== fila[i - 1].bloque) cortes.push(i);
    const sobra = libre - fila.reduce((t, p) => t + p.w, 0);
    const ultimo = fila[fila.length - 1];
    const alto = parseInt(ultimo.n.style.height, 10), apoyo = Math.round(alto * Math.sin(8 * Math.PI / 180));
    // como máximo un libro inclinado por repisa: el último suelto, y solo si queda espacio
    if (f % 2 === 0 && fila.length > 1 && sobra > apoyo && bloques[ultimo.bloque].length === 1) { ultimo.n.classList.add('inclinado'); ultimo.n.style.marginLeft = apoyo + 'px'; }
    const elegidos = [...new Set([cortes[Math.floor((cortes.length - 1) / 2)], cortes[cortes.length - 1]])].filter(x => x != null).slice(0, cuantos);
    elegidos.reverse().forEach(pos => {
      const o = CURIOSIDADES[(nAdorno++ * 3 + 2) % CURIOSIDADES.length], gato = o === 'gato';
      nodos.splice(pos, 0, ilus(o, 'adorno', Math.round((gato ? 50 : 58) * anchoAdorno / 58), Math.round((gato ? 64 : 82) * anchoAdorno / 58)));
    });
    return el('div', { class:'estante' }, ...nodos);
  });
}
/* Nichos de vitrina: un arco por saga y uno al final para los libros sueltos */
function armarNichos(bloques) {
  const sagas = bloques.filter(g => g[0].saga), sueltos = bloques.filter(g => !g[0].saga).flat();
  let n = 0;
  const nicho = (nombre, lista, clase) => {
    const piezas = lista.map(lomo);
    if (lista.length < 3 && adornosCada()) {   // los nichos con pocos libros se acompañan con un adorno
      const o = CURIOSIDADES[(n++ * 3 + 2) % CURIOSIDADES.length], gato = o === 'gato';
      piezas.push(ilus(o, 'adorno', gato ? 42 : 46, gato ? 54 : 65));
    }
    return el('div', { class:'nicho' + clase }, el('div', { class:'hueco' }, ...piezas), el('p', { class:'placa', text:nombre }));
  };
  const nichos = sagas.map(g => nicho(g[0].saga, g, ''));
  if (sueltos.length) nichos.push(nicho('Libros sueltos', sueltos, ' ancho'));
  return nichos;
}
/* Al girar la tablet cambia cuántos lomos caben */
let anchoVentana = window.innerWidth, pendienteEstantes = null;
window.addEventListener('resize', () => {
  if (window.innerWidth === anchoVentana) return;
  anchoVentana = window.innerWidth; clearTimeout(pendienteEstantes);
  pendienteEstantes = setTimeout(() => { if (seccion === 'leidos') pintarLeidos(); }, 200);
});
function pintarLeidos() {
  const q = $('buscar').value.trim().toLowerCase();
  const leyendo = [...libros.values()].filter(l => l.estado === 'leyendo' && coincide(l, q)).sort((a, b) => (b.ultimoLeido || 0) - (a.ultimoLeido || 0));
  $('bloqueLeyendo').classList.toggle('oculto', !leyendo.length);
  $('listaLeyendo').replaceChildren(...leyendo.map(l => {
    const barra = el('div', { class:'barrita' }, el('div')); barra.firstChild.style.width = Math.round(l.pct || 0) + '%';
    return el('button', { class:'miniLeyendo', onclick:() => abrirLibro(l) }, tapa(portadaDe(l), l.titulo),
      el('div', { style:'min-width:0;flex:1' }, el('div', { class:'t', text:l.titulo }), barra,
        el('div', { class:'s', text: l.pct != null ? Math.round(l.pct) + '%' : 'Recién empezado' })));
  }));
  const leidos = [...libros.values()].filter(l => l.estado === 'leido' && coincide(l, q));
  pintarDnf(q);
  $('cuentaLeidos').textContent = leidos.length ? leidos.length + (leidos.length === 1 ? ' libro' : ' libros') : '';
  if (!leidos.length) {
    $('repisaLeidos').replaceChildren(el('p', { class:'vacio', text: q ? 'Nada coincide con tu búsqueda.' : 'Cuando termines un libro, su lomo aparecerá aquí en la repisa.' }));
    return;
  }
  const enNichos = (ajustes.repisaEstilo || 'nichos') === 'nichos';
  const caja = el('div', { class:'repisa ' + (enNichos ? 'porNichos' : 'porFilas') });
  $('repisaLeidos').replaceChildren(caja, el('p', { class:'notaRepisa', text:'Toca un lomo para ver su ficha y su portada' }));
  const anchoUtil = (caja.clientWidth || Math.min(window.innerWidth - 32, 900)) - 28;   // menos el margen interior
  caja.append(...(enNichos ? armarNichos(bloquesLeidos(leidos)) : armarEstantes(bloquesLeidos(leidos), anchoUtil)));
}
/* Sin terminar: una repisa aparte; la cinta rosa marca hasta dónde llegaste */
function pintarDnf(q) {
  const dnf = [...libros.values()].filter(l => l.estado === 'dnf' && coincide(l, q))
    .sort((a, b) => (b.abandonado || b.ultimoLeido || 0) - (a.abandonado || a.ultimoLeido || 0));
  $('bloqueDnf').classList.toggle('oculto', !dnf.length);
  $('cuentaDnf').textContent = dnf.length ? dnf.length + (dnf.length === 1 ? ' libro' : ' libros') : '';
  if (dnf.length) $('repisaDnf').replaceChildren(el('div', { class:'repisa' }, ...dnf.map(lomo)));
}

const coincide = (l, q) => !q || [l.titulo, l.autor, l.saga, ...((l.hc && l.hc.tropes) || [])].some(x => (x || '').toLowerCase().includes(q));
function tarjetasDe(lista) { return armarItems(lista).map(it => it.saga ? tarjetaSaga(it) : tarjetaLibro(it.libro, false)); }

/* Categorías */
function pintarCategorias() {
  document.querySelectorAll('#modoCat button').forEach(b => b.classList.toggle('activo', b.dataset.m === modoCat));
  $('secCategorias').classList.toggle('conCajones', esGabinete() && modoCat !== 'tropes');
  $('chipsCat').classList.toggle('mueble', esGabinete() && modoCat !== 'tropes');
  if (modoCat === 'tropes') { pintarTropes(); return; }
  const todos = [...libros.values()];
  const cuenta = c => todos.filter(l => l.colecciones.includes(c)).length;
  const sinCat = todos.filter(l => !l.colecciones.length).length;
  if (!catActiva || (catActiva !== '__sin' && !colecciones.includes(catActiva))) catActiva = colecciones[0] || '__sin';
  const ops = [...colecciones.map(c => [c, c + ' · ' + cuenta(c)]), ['__sin', 'Sin categoría · ' + sinCat]];
  const elegir = v => () => { catActiva = v; guardarLocal('catActiva', v); pintar(); };
  $('chipsCat').classList.remove('galeria');
  $('chipsCat').classList.toggle('mueble', esGabinete());
  if (esGabinete()) {
    // mueble de botica: cada categoría es un cajón con su etiqueta de bronce y las portadas asomando
    const q = $('buscar').value.trim().toLowerCase();
    const delCajon = c => todos.filter(l => c === '__sin' ? !l.colecciones.length : l.colecciones.includes(c));
    const cajon = (c, nombre) => {
      const ls = delCajon(c), n = ls.length;
      const tapas = ls.filter(l => portadaDe(l)).sort((a, b) => (b.ultimoLeido || 0) - (a.ultimoLeido || 0)).slice(0, 3);
      return el('button', { class:'cajon', 'aria-label':nombre + ', ' + n + (n === 1 ? ' libro' : ' libros'), onclick:() => abrirCajon(c) },
        el('span', { class:'asoman', 'aria-hidden':'true' }, ...tapas.map(l => el('img', { src:portadaDe(l), alt:'', loading:'lazy' }))),
        el('span', { class:'frente' },
          el('span', { class:'etiqueta' }, el('span', { class:'nom', text:nombre }), el('span', { class:'num', text:n + (n === 1 ? ' libro' : ' libros') })),
          el('span', { class:'perillaCajon', 'aria-hidden':'true' })));
    };
    const visibles = colecciones.filter(c => !q || c.toLowerCase().includes(q) || delCajon(c).some(l => coincide(l, q)));
    $('chipsCat').replaceChildren(
      ...visibles.map(c => cajon(c, c)),
      !q && sinCat ? cajon('__sin', 'Sin categoría') : null,
      !q ? el('button', { class:'cajon nuevo', onclick:nuevaCategoria }, el('span', { class:'frente' }, el('span', { class:'etiqueta' }, el('span', { class:'nom', text:'+ Nueva' }), el('span', { class:'num', text:'categoría' })))) : null);
    $('borrarVariasCat').classList.toggle('oculto', !colecciones.length);
    return;
  } else $('chipsCat').replaceChildren(
    ...ops.map(([v, t]) => el('button', { class: catActiva === v ? 'activo' : '', text:t, onclick:elegir(v) })),
    el('button', { text:'+ Nueva', onclick:nuevaCategoria }));
  $('tituloCat').textContent = catActiva === '__sin' ? 'Sin categoría' : catActiva;
  $('editarCat').classList.toggle('oculto', catActiva === '__sin');
  $('borrarVariasCat').classList.toggle('oculto', !colecciones.length);
  const q = $('buscar').value.trim().toLowerCase();
  const vis = todos.filter(l => (catActiva === '__sin' ? !l.colecciones.length : l.colecciones.includes(catActiva)) && coincide(l, q));
  const est = $('estanteCat');
  if (!colecciones.length && !q) est.replaceChildren(el('p', { class:'vacio', text:'Todavía no tienes categorías. Toca "+ Nueva", o usa Seleccionar en la biblioteca para darle una categoría a varios libros a la vez.' }));
  else if (!vis.length) est.replaceChildren(el('p', { class:'vacio', text:'No hay libros aquí.' }));
  else est.replaceChildren(...conCuriosidades(tarjetasDe(vis)));
}
/* El cajón abierto: los libros de una categoría */
let cajonAbierto = null, filtroCajon = 'todos';
function abrirCajon(c) {
  cajonAbierto = c; filtroCajon = 'todos'; catActiva = c; guardarLocal('catActiva', c);
  $('biblioteca').classList.add('oculto'); $('vistaCajon').classList.remove('oculto');
  pintarCajon(); window.scrollTo(0, 0);
}
function cerrarCajon() { cajonAbierto = null; $('vistaCajon').classList.add('oculto'); $('biblioteca').classList.remove('oculto'); pintar(); }
function pintarCajon() {
  const c = cajonAbierto; if (c == null) return;
  const todos = [...libros.values()].filter(l => c === '__sin' ? !l.colecciones.length : l.colecciones.includes(c));
  if (c !== '__sin' && !colecciones.includes(c)) { cerrarCajon(); return; }
  $('nombreCajon').textContent = c === '__sin' ? 'Sin categoría' : c;
  const leyendo = todos.filter(l => l.estado === 'leyendo').length;
  $('cuentaCajon').textContent = todos.length + (todos.length === 1 ? ' libro' : ' libros') + (leyendo ? ' · ' + leyendo + ' leyendo' : '');
  $('editarCajon').classList.toggle('oculto', c === '__sin');
  const FILTROS = [['todos', 'Todos'], ['por leer', 'Por leer'], ['leyendo', 'Leyendo'], ['leido', 'Leídos'], ['sagas', 'Sagas']];
  $('filtroCajon').replaceChildren(...FILTROS.filter(([v]) => v === 'todos' || (v === 'sagas' ? todos.some(l => l.saga) : todos.some(l => l.estado === v)))
    .map(([v, t]) => el('button', { class: filtroCajon === v ? 'activo' : '', text:t, onclick:() => { filtroCajon = v; pintarCajon(); } })));
  const vis = todos.filter(l => filtroCajon === 'todos' || (filtroCajon === 'sagas' ? !!l.saga : l.estado === filtroCajon));
  $('librosCajon').className = 'grilla ' + (ajustes.vista || 'grande');
  $('librosCajon').replaceChildren(...(vis.length ? tarjetasDe(vis) : [el('p', { class:'vacio', text:'Este cajón está vacío.' })]));
}
$('salirCajon').onclick = cerrarCajon;
$('cerrarCajon').onclick = cerrarCajon;
$('editarCajon').onclick = () => { catActiva = cajonAbierto; $('editarCat').onclick(); };

function marcarColecciones() { guardarColecciones(); guardarLocal('tColecciones', Date.now()); programarSubida(); }
function nuevaCategoria() {
  const n = (prompt('Nombre de la nueva categoría (por ejemplo: Fantasía, Romance, En inglés):') || '').trim();
  if (!n) return;
  crearCategoria(n);
  catActiva = n; guardarLocal('catActiva', n); pintar();
}
$('borrarVariasCat').onclick = () => {
  const elegidas = new Set();
  const todos = [...libros.values()];
  const boton = el('button', { class:'principal peligroFondo', text:'Elige las categorías que quieres borrar' });
  const actualizar = () => { boton.textContent = elegidas.size ? 'Borrar ' + elegidas.size + (elegidas.size === 1 ? ' categoría' : ' categorías') : 'Elige las categorías que quieres borrar'; };
  const lista = el('div', {}, ...[...colecciones].sort((a, b) => a.localeCompare(b, 'es')).map(c => {
    const n = todos.filter(l => l.colecciones.includes(c)).length;
    const cb = el('input', { type:'checkbox' }); cb.onchange = () => { cb.checked ? elegidas.add(c) : elegidas.delete(c); actualizar(); };
    return el('label', { class:'check' }, cb, c + ' · ' + n + (n === 1 ? ' libro' : ' libros'));
  }));
  boton.onclick = async () => {
    if (!elegidas.size) return;
    if (!confirm('¿Borrar ' + elegidas.size + (elegidas.size === 1 ? ' categoría' : ' categorías') + '? Los libros no se borran, solo dejan de estar en ellas.')) return;
    await borrarCategorias([...elegidas]); cerrarHoja(); pintar();
  };
  abrirHoja('Borrar categorías', el('p', { class:'notaEstad', text:'Marca las que ya no quieres. Los libros quedan en tu estantería. Hardcover no las volverá a crear; si quieres alguna de vuelta, créala de nuevo con "+ Nueva".' }), lista, el('div', { class:'acciones' }, boton));
};
$('editarCat').onclick = () => {
  const viejo = catActiva; if (!viejo || viejo === '__sin') return;
  const iNombre = el('input', { type:'text', value:viejo });
  abrirHoja('Editar categoría',
    el('div', { class:'campo' }, el('label', { text:'Nombre' }), iNombre),
    el('div', { class:'acciones' },
      el('button', { class:'peligro', text:'Eliminar categoría', onclick:async () => {
        if (!confirm('¿Eliminar la categoría "' + viejo + '"? Los libros no se borran.')) return;
        await borrarCategorias([viejo]);
        catActiva = null; cerrarHoja(); pintar();
      } }),
      el('button', { class:'principal', text:'Guardar', onclick:async () => {
        const nuevo = iNombre.value.trim(); if (!nuevo || nuevo === viejo) { cerrarHoja(); return; }
        anotarCategoria(viejo, true); anotarCategoria(nuevo, false);
        colecciones = [...new Set(colecciones.map(c => c === viejo ? nuevo : c))]; marcarColecciones();
        for (const l of libros.values()) if (l.colecciones.includes(viejo)) { l.colecciones = [...new Set(l.colecciones.map(c => c === viejo ? nuevo : c))]; await cambioUsuario(l); }
        catActiva = nuevo; guardarLocal('catActiva', nuevo); cerrarHoja(); pintar();
      } })));
};

/* Notas: todos los subrayados de todos los libros */
function pintarNotas() {
  const q = $('buscar').value.trim().toLowerCase();
  const todas = [];
  for (const l of libros.values()) (l.subrayados || []).forEach(s => todas.push({ l, s }));
  const vis = todas.filter(({ l, s }) => !q || [s.texto, s.nota, l.titulo, l.autor].some(x => (x || '').toLowerCase().includes(q)))
    .sort((a, b) => (b.s.t || 0) - (a.s.t || 0));
  $('cuentaNotas').textContent = todas.length ? todas.length + (todas.length === 1 ? ' subrayado' : ' subrayados') : '';
  if (!vis.length) {
    $('listaNotas').replaceChildren(el('p', { class:'vacio', text: todas.length ? 'Nada coincide con tu búsqueda.' : 'Cuando subrayes algo en un libro, aparecerá aquí.' }));
    return;
  }
  const PAPEL = { amarillo:'#F3E3A6', verde:'#CFE3CF', azul:'#CFDDF2', rosa:'#F2C9D6' };
  $('listaNotas').classList.toggle('corcho', esGabinete());
  $('listaNotas').replaceChildren(...vis.slice(0, 400).map(({ l, s }) => {
    const punto = el('span', { class:'punto' }); punto.style.background = COLORES_SUB[s.color] || COLORES_SUB.amarillo;
    const papel = el('div', { class:'itemMarca tarjetaNota', onclick:() => abrirLibro(l, s.cfi) });
    if (esGabinete()) {
      papel.style.setProperty('--papel', PAPEL[s.color] || PAPEL.amarillo);
      papel.style.setProperty('--giro', ((hashTexto(s.id) % 50) / 10 - 2.5).toFixed(1) + 'deg');
      papel.append(el('span', { class:'alfiler', 'aria-hidden':'true' }));
    }
    papel.append(
      el('div', { class:'cabItem' }, punto, el('span', { text: l.titulo + (s.pct != null ? ' · ' + s.pct + '%' : '') }),
        el('button', { class:'mini', text:'Imagen', 'aria-label':'Crear imagen de esta cita', onclick:e => { e.stopPropagation(); crearImagenCita(s.texto, l); } })),
      el('div', { class:'textoItem', text:s.texto }),
      s.nota ? el('div', { class:'notaItem', text:s.nota }) : '');
    return papel;
  }));
}

/* Vocabulario: palabras que tradujiste */
function guardarVocabulario() { DB.escribir('vocabulario', vocabulario); guardarLocal('tVocab', Date.now()); programarSubida(); }
function agregarVocabulario(e) {
  const clave = (e.palabra + '|' + e.de + '|' + e.a).toLowerCase();
  vocabulario = vocabulario.filter(v => (v.palabra + '|' + v.de + '|' + v.a).toLowerCase() !== clave);
  vocabulario.unshift(e); guardarVocabulario();
}
function pintarVocabulario() {
  const q = $('buscar').value.trim().toLowerCase();
  const pend = vocabDelFiltro().filter(tocaRepasar).length;
  $('repasarVocab').textContent = pend ? 'Repasar (' + pend + ')' : 'Repasar';
  $('repasarVocab').classList.toggle('oculto', !vocabulario.length);
  const cuenta = k => vocabulario.filter(v => v.de === k).length;
  $('chipsVocab').replaceChildren(...[['todos', 'Todas · ' + vocabulario.length], ...Object.entries(IDIOMAS).filter(([k]) => cuenta(k)).map(([k, n]) => [k, n + ' · ' + cuenta(k)])]
    .map(([v, t]) => el('button', { class: filtroVocab === v ? 'activo' : '', text:t, onclick:() => { filtroVocab = v; pintar(); } })));
  const vis = vocabulario.filter(v => (filtroVocab === 'todos' || v.de === filtroVocab) && (!q || [v.palabra, v.traduccion].some(x => (x || '').toLowerCase().includes(q))));
  if (!vis.length) {
    $('listaVocab').replaceChildren(el('p', { class:'vacio', text: vocabulario.length ? 'Nada coincide.' : 'Cuando traduzcas una palabra en un libro, toca "Guardar palabra" y aparecerá aquí.' }));
    return;
  }
  $('listaVocab').classList.toggle('fichero', esGabinete());
  $('listaVocab').replaceChildren(...vis.map((v, i) => el('div', { class:'itemMarca tarjetaNota palabraVocab' },
    el('div', { style:'flex:1;min-width:0' },
      el('div', { class:'lineaFicha' }, el('b', { text:v.palabra }), el('span', { class:'flechaVocab', text:'  →  ' }), el('span', { class:'tradVocab', text:v.traduccion }),
        el('span', { class:'nivelVocab', title:'Cuánto la sabes', text:'●'.repeat(v.nivel || 0) + '○'.repeat(5 - (v.nivel || 0)) })),
      el('div', { class:'cabItem', style:'margin-top:4px' }, el('span', { text:(IDIOMAS[v.de] || v.de) + ' → ' + (IDIOMAS[v.a] || v.a) + (v.libro ? ' · ' + v.libro : '') }))),
    el('button', { class:'mini', 'aria-label':'Quitar ' + v.palabra, text:'✕', onclick:() => { vocabulario = vocabulario.filter(x => x.id !== v.id); guardarVocabulario(); pintar(); } }))));
}

/* Descargas (vocabulario para Parla y lecturas para el recomendador) */
const celda = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
function bajarArchivo(nombre, texto, tipo) {
  const b = new Blob(['﻿' + texto], { type:(tipo || 'text/csv') + ';charset=utf-8' });
  const a = el('a', { href:URL.createObjectURL(b), download:nombre });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
function exportarVocabulario() {
  if (!vocabulario.length) { alert('Todavía no tienes palabras guardadas.'); return; }
  const filas = [['palabra','traduccion','idioma_origen','idioma_destino','libro','fecha']]
    .concat(vocabulario.map(v => [v.palabra, v.traduccion, v.de, v.a, v.libro || '', new Date(v.t).toISOString().slice(0, 10)]));
  bajarArchivo('vocabulario-lector.csv', filas.map(f => f.map(celda).join(',')).join('\n'));
}
function exportarLecturas() {
  const fecha = t => t ? new Date(t).toISOString().slice(0, 10).replace(/-/g, '/') : '';
  const estante = { 'leido':'read', 'leyendo':'currently-reading', 'por leer':'to-read', 'dnf':'did-not-finish' };
  const filas = [['Title','Author','My Rating','Exclusive Shelf','Date Read','Date Added','Bookshelves','Series','Series Number']]
    .concat([...libros.values()].map(l => [
      l.saga && l.num != null ? l.titulo + ' (' + l.saga + ', #' + l.num + ')' : l.titulo, l.autor, l.calificacion || 0, estante[l.estado],
      l.estado === 'leido' ? fecha(l.terminado) : '', fecha(l.agregado), l.colecciones.join(', '), l.saga || '', l.num ?? '']));
  bajarArchivo('mis-lecturas.csv', filas.map(f => f.map(celda).join(',')).join('\n'));
}
$('menuMas').onclick = () => abrirHoja('Más opciones',
  el('div', { class:'botonesCol' },
    el('button', { text:'Apariencia: portadas y colores', onclick:() => { cerrarHoja(); abrirApariencia(); } }),
    el('button', { text:'Hardcover: géneros y tropes', onclick:() => { cerrarHoja(); abrirHardcover(); } }),
    el('button', { text:'Copias de seguridad', onclick:() => { cerrarHoja(); abrirRespaldos(); } }),
    el('button', { text:'Actualizar libros desde Drive', onclick:() => { cerrarHoja(); $('actualizar').onclick(); } }),
    el('button', { text:'Exportar mis lecturas (recomendador / Goodreads)', onclick:() => { exportarLecturas(); cerrarHoja(); } }),
    el('button', { text:'Exportar vocabulario (para Parla)', onclick:() => { exportarVocabulario(); cerrarHoja(); } })),
  el('p', { style:'font-size:13px;color:var(--suave);margin-top:14px', text:'Las exportaciones se descargan como planillas CSV, con el formato que usa Goodreads para las lecturas.' }));
$('exportarVocab').onclick = exportarVocabulario;
$('repasarVocab').onclick = () => abrirRepaso();

/* Apariencia: tamaño de portadas y color */
function cambiarApariencia(campo, valor) { ajustes[campo] = valor; ajustes.t = Date.now(); aplicarAjustes(); programarSubida(); pintar(); }
function abrirApariencia() {
  const caja = el('div');
  const op = (activo, contenido, alTocar, etiqueta) => el('button', { class:'opcionApariencia' + (activo ? ' activo' : ''), 'aria-pressed':activo ? 'true' : 'false', 'aria-label':etiqueta || null, onclick:alTocar }, ...contenido);
  const guardar = (campo, valor) => { if (campo) ajustes[campo] = valor; ajustes.t = Date.now(); aplicarAjustes(); programarSubida(); pintar(); pintarTodo(); };
  const pintarTodo = () => {
    const modoActual = ajustes.modo !== 'manual' ? 'auto' : (ajustes.tema === 'oscuro' ? 'oscuro' : 'claro');
    const modo = modoBiblioteca();
    caja.replaceChildren(
      el('div', { class:'campo' }, el('label', { text:'Modo' }), el('div', { style:'display:flex;gap:8px' },
        ...[['oscuro', 'Oscuro', '#2B2130'], ['claro', 'Claro', '#F1E8D8'], ['auto', 'Automático', 'linear-gradient(90deg, #F1E8D8 50%, #2B2130 50%)']].map(([v, t, fondo]) => {
          const muestra = el('span', { class:'muestraModo' }); muestra.style.background = fondo;
          return op(modoActual === v, [muestra, el('span', { text:t })], () => {
            if (v === 'auto') ajustes.modo = 'auto'; else { ajustes.modo = 'manual'; ajustes.tema = v; }
            guardar();
          });
        }))),
      el('div', { class:'campo' }, el('label', { text:'Color de acento: ' + (ACENTOS[ajustes.acento] || ACENTOS.rosa).nombre }), el('div', { style:'display:flex;gap:12px;flex-wrap:wrap' },
        ...Object.entries(ACENTOS).map(([k, a]) => {
          const b = el('button', { class:'acentoBoton' + ((ajustes.acento || 'rosa') === k ? ' activo' : ''), 'aria-label':a.nombre, title:a.nombre, onclick:() => guardar('acento', k) });
          b.style.background = a[modo][0]; return b;
        }))),
      el('div', { class:'campo' }, el('label', { text:'Madera de las repisas y cajones' }), el('div', { style:'display:flex;gap:8px' },
        ...Object.entries(MADERAS).map(([k, m]) => {
          const muestra = el('span', { class:'muestraMadera' }); muestra.style.background = m.repisa; muestra.style.borderColor = m.repisaSombra;
          return op((ajustes.madera || 'nogal') === k, [muestra, el('span', { text:m.nombre })], () => guardar('madera', k));
        }))),
      el('div', { class:'campo' }, el('label', { text:'Adornos del gabinete' }), el('div', { style:'display:flex;gap:8px' },
        ...[['todos', 'Todos'], ['algunos', 'Algunos'], ['ninguno', 'Ninguno']].map(([k, t]) => op((ajustes.adornos || 'todos') === k, [el('span', { text:t })], () => guardar('adornos', k))))),
      el('div', { class:'campo' }, el('label', { text:'Leídos' }), el('div', { style:'display:flex;gap:8px' },
        ...[['nichos', 'Nichos por saga'], ['corrida', 'Repisas corridas']].map(([k, t]) => op((ajustes.repisaEstilo || 'nichos') === k, [el('span', { text:t })], () => guardar('repisaEstilo', k))))),
      el('div', { class:'campo' }, el('label', { text:'Tamaño de las portadas' }), el('div', { style:'display:flex;gap:8px' },
        ...[['grande', 'Grande', 2], ['mediana', 'Mediana', 3], ['pequena', 'Pequeña', 4]].map(([v, t, n]) => {
          const mini = el('div', { class:'miniGrilla' }, ...Array.from({ length:n * 2 }, () => el('i')));
          mini.style.gridTemplateColumns = 'repeat(' + n + ', 1fr)';
          return el('button', { class:'opcionVista' + (ajustes.vista === v ? ' activo' : ''), 'aria-pressed': ajustes.vista === v ? 'true' : 'false', onclick:() => guardar('vista', v) }, mini, el('span', { text:t }));
        }))),
      el('p', { style:'font-size:13px;color:var(--suave)', text:'Los cambios se ven al instante y se guardan también en la tablet. El modo claro u oscuro es para la app; el fondo de cada libro y el modo noche se eligen dentro del lector.' }));
  };
  pintarTodo();
  abrirHoja('Apariencia', caja);
}
$('cambiarVista').onclick = () => { const orden = ['grande', 'mediana', 'pequena']; cambiarApariencia('vista', orden[(orden.indexOf(ajustes.vista || 'grande') + 1) % 3]); };

/* Seleccionar: categoría y borrar en bloque */
$('catSel').onclick = () => {
  const elegidos = seleccion.map(id => libros.get(id)).filter(Boolean);
  if (!elegidos.length) return;
  const marca = {};   // 'todos' | 'ninguno' | 'algunos'
  colecciones.forEach(c => { const n = elegidos.filter(l => l.colecciones.includes(c)).length; marca[c] = n === elegidos.length ? 'todos' : n ? 'algunos' : 'ninguno'; });
  const caja = el('div');
  const pintarCajas = () => caja.replaceChildren(...colecciones.map(c => {
    const cb = el('input', { type:'checkbox' }); cb.checked = marca[c] === 'todos'; cb.indeterminate = marca[c] === 'algunos';
    cb.onchange = () => { marca[c] = cb.checked ? 'todos' : 'ninguno'; };
    return el('label', { class:'check' }, cb, c);
  }));
  pintarCajas();
  const iNueva = el('input', { type:'text', placeholder:'Nueva categoría' });
  iNueva.style.cssText = 'flex:1;font:inherit;padding:10px;border-radius:8px;border:1px solid var(--borde);background:var(--fondo);color:var(--texto)';
  abrirHoja('Categoría de ' + elegidos.length + (elegidos.length === 1 ? ' libro' : ' libros'), caja,
    el('div', { style:'display:flex;gap:8px;margin-top:8px' }, iNueva, el('button', { text:'Agregar', onclick:() => {
      const n = iNueva.value.trim(); if (!n) return;
      crearCategoria(n);
      marca[n] = 'todos'; iNueva.value = ''; pintarCajas();
    } })),
    el('div', { class:'acciones' }, el('button', { class:'principal', text:'Guardar', onclick:async () => {
      for (const l of elegidos) {
        const antes = l.colecciones.join('|');
        Object.entries(marca).forEach(([c, m]) => {
          if (m === 'todos' && !l.colecciones.includes(c)) l.colecciones.push(c);
          if (m === 'ninguno') l.colecciones = l.colecciones.filter(x => x !== c);
        });
        if (l.colecciones.join('|') !== antes) await cambioUsuario(l);
      }
      cerrarHoja(); modoSeleccion(false);
    } })));
};
$('borrarSel').onclick = async () => {
  const elegidos = seleccion.map(id => libros.get(id)).filter(Boolean);
  if (!elegidos.length) return;
  if (!confirm('¿Borrar ' + elegidos.length + (elegidos.length === 1 ? ' libro' : ' libros') + '?\n\nLos archivos se mueven a la papelera de tu Google Drive. Desde ahí los puedes recuperar durante 30 días.')) return;
  let hechos = 0, fallos = 0;
  for (const l of elegidos) {
    estado('Borrando ' + (++hechos) + ' de ' + elegidos.length + '…');
    try { await moverAPapelera(l); } catch { fallos++; }
  }
  modoSeleccion(false);
  estado(fallos ? 'No se pudieron borrar ' + fallos + ' libros.' : (elegidos.length === 1 ? 'Libro movido' : elegidos.length + ' libros movidos') + ' a la papelera de Drive.', !!fallos);
};

/* Portada pegada desde Google Imágenes */
async function pegarPortada() {
  let texto = '';
  try { texto = (await navigator.clipboard.readText()).trim(); } catch {}
  if (!/^(https?:\/\/|data:image\/)/i.test(texto)) texto = (prompt('Pega aquí el enlace de la imagen o de la página donde está la portada:') || '').trim();
  if (!texto) return null;
  estado('Buscando la imagen…');
  const src = await resolverImagen(texto);
  estado('');
  if (!src) alert('No encontré una imagen en ese enlace. Prueba manteniendo el dedo sobre la portada y eligiendo "Copiar dirección de la imagen".');
  return src;
}

/* ---------- Hardcover: géneros, tropes y moods (a través de tu puente de Google Apps Script) ---------- */
const GENEROS_ES = {
  'fantasy':'Fantasía', 'romance':'Romance', 'romantasy':'Romantasy', 'science fiction':'Ciencia ficción', 'sci-fi':'Ciencia ficción',
  'mystery':'Misterio', 'thriller':'Thriller', 'suspense':'Suspenso', 'horror':'Terror', 'young adult':'Juvenil', 'new adult':'New adult',
  'historical fiction':'Ficción histórica', 'historical':'Histórica', 'contemporary':'Contemporánea', 'contemporary romance':'Romance contemporáneo',
  'classics':'Clásicos', 'nonfiction':'No ficción', 'non-fiction':'No ficción', 'paranormal':'Paranormal', 'dystopia':'Distopía', 'dystopian':'Distopía',
  'lgbtq':'LGBTQ+', 'lgbt':'LGBTQ+', 'queer':'LGBTQ+', 'adventure':'Aventura', 'humor':'Humor', 'poetry':'Poesía', 'biography':'Biografía',
  'memoir':'Memorias', 'self help':'Autoayuda', 'literary fiction':'Ficción literaria', 'dark fantasy':'Fantasía oscura', 'urban fantasy':'Fantasía urbana',
  'epic fantasy':'Fantasía épica', 'high fantasy':'Fantasía épica', 'crime':'Policial', 'graphic novels':'Novela gráfica', 'manga':'Manga',
  'dark romance':'Romance oscuro', 'historical romance':'Romance histórico', 'paranormal romance':'Romance paranormal', 'mythology':'Mitología',
  'magical realism':'Realismo mágico', 'gothic':'Gótico', 'childrens':'Infantil', "children's":'Infantil', 'middle grade':'Infantil-juvenil',
  'philosophy':'Filosofía', 'history':'Historia', 'science':'Ciencia', 'psychology':'Psicología', 'erotica':'Erótica', 'sports':'Deportes'
};
const IGNORAR_GENERO = ['fiction', 'novels', 'literature', 'audiobook', 'ebook', 'adult', 'adult fiction', 'books'];

function configHC() { return ajustes.hc || {}; }
function hcListo() { const c = configHC(); return !!(c.url && c.clave); }

async function llamarPuente(params) {
  const c = configHC();
  const url = c.url + (c.url.includes('?') ? '&' : '?') + new URLSearchParams(Object.assign({ clave:c.clave }, params)).toString();
  const r = await fetch(url, { redirect:'follow' });
  if (!r.ok) throw new Error('El puente respondió ' + r.status);
  const d = await r.json();
  if (d.error) throw new Error(d.error);
  return d;
}

function aplicarHardcover(l, r) {
  l.hcBuscado = Date.now();
  if (!r || !r.encontrado) { l.hc = null; return; }
  l.hc = { tropes:(r.tags || []).slice(0, 15), moods:(r.moods || []).slice(0, 8), generos:r.generos || [], avisos:(r.avisos || []).slice(0, 8), slug:r.slug || '', desc:r.descripcion || '',
    serie:r.serie || null, pos:r.posicion != null && !isNaN(parseFloat(r.posicion)) ? parseFloat(r.posicion) : null };
  // géneros → Categorías (en español, máximo 3)
  const nuevos = [];
  for (const g of r.generos || []) {
    const k = String(g).toLowerCase().trim();
    if (IGNORAR_GENERO.includes(k)) continue;
    const nombre = GENEROS_ES[k];
    if (nombre && !nuevos.includes(nombre) && !categoriaBorrada(nombre)) nuevos.push(nombre);
    if (nuevos.length >= 3) break;
  }
  let cambio = false;
  nuevos.forEach(n => {
    if (!colecciones.includes(n)) { colecciones.push(n); cambio = true; }
    if (!l.colecciones.includes(n)) l.colecciones.push(n);
  });
  if (cambio) marcarColecciones();
  l.tDatos = Date.now();
}

let etiquetando = false;
async function etiquetarConHardcover(soloNuevos, desde) {
  if (!hcListo() || etiquetando) return;
  etiquetando = true;
  const cola = [...libros.values()].filter(l => (!l.hcBuscado || (!soloNuevos && !l.hc)) && (!desde || (l.agregado || 0) > desde));
  const total = cola.length; let hechos = 0, hallados = 0;
  try {
    while (cola.length) {
      const lote = cola.splice(0, 15);
      estado('Buscando géneros y tropes en Hardcover: ' + hechos + ' de ' + total + '…');
      const d = await llamarPuente({ accion:'lote', libros:JSON.stringify(lote.map(l => ({ id:l.id, titulo:l.titulo, autor:l.autor || '' }))) });
      for (const r of d.libros || []) {
        const l = libros.get(r.id); if (!l) continue;
        aplicarHardcover(l, r); if (l.hc) hallados++;
        await guardarLibro(l);
      }
      hechos += lote.length;
      programarSubida(); pintarPronto();
    }
    estado(total ? 'Hardcover: encontré ' + hallados + ' de ' + total + ' libros.' : 'Todos tus libros ya tienen sus etiquetas de Hardcover.');
  } catch (e) {
    estado('Hardcover se detuvo: ' + e.message + '. Puedes retomarlo después; lo ya etiquetado queda guardado.', true);
  }
  etiquetando = false;
  pintar();
}

function abrirHardcover() {
  const c = configHC();
  const iUrl = el('input', { type:'text', value:c.url || '', placeholder:'https://script.google.com/macros/s/…/exec' });
  const iClave = el('input', { type:'text', value:c.clave || '', placeholder:'La palabra secreta que inventaste' });
  const auto = el('input', { type:'checkbox' }); auto.checked = c.auto !== false;
  const aviso = el('p', { style:'font-size:13px;color:var(--suave)' });
  const sinEtiquetar = [...libros.values()].filter(l => !l.hcBuscado).length;
  const guardar = () => {
    ajustes.hc = { url:iUrl.value.trim(), clave:iClave.value.trim(), auto:auto.checked, desde:c.desde || Date.now() };
    ajustes.t = Date.now(); guardarLocal('ajustes', ajustes); programarSubida();
  };
  abrirHoja('Hardcover: géneros y tropes',
    el('p', { style:'font-size:14px;margin:0 0 6px', text:'Pega aquí la dirección de tu puente de Google Apps Script y la palabra secreta.' }),
    el('div', { class:'campo' }, el('label', { text:'Dirección del puente' }), iUrl),
    el('div', { class:'campo' }, el('label', { text:'Palabra secreta' }), iClave),
    el('label', { class:'check' }, auto, 'Etiquetar solos los libros nuevos'),
    aviso,
    el('div', { class:'acciones' },
      el('button', { text:'Probar conexión', onclick:async () => {
        guardar(); aviso.className = ''; aviso.textContent = 'Probando…';
        try {
          const d = await llamarPuente({ accion:'probar' });
          const r = d.resultado || {};
          aviso.textContent = r.encontrado ? 'Funciona. Ejemplo: ' + r.titulo + ' → ' + (r.generos || []).slice(0, 3).join(', ') + (r.tags && r.tags.length ? ' · tropes: ' + r.tags.slice(0, 3).join(', ') : '')
            + ('serie' in r ? (r.serie ? ' · saga: ' + r.serie + (r.posicion != null ? ' #' + r.posicion : '') : '') : '. Tu puente es la versión antigua: actualízalo para que también traiga las sagas.') : 'El puente responde, pero no encontró el libro de prueba.';
        } catch (e) { aviso.className = 'error'; aviso.textContent = 'No funcionó: ' + e.message; }
      } }),
      el('button', { class:'principal', text: sinEtiquetar ? 'Etiquetar ' + sinEtiquetar + ' libros' : 'Volver a buscar los no encontrados', onclick:() => {
        guardar(); cerrarHoja(); etiquetarConHardcover(sinEtiquetar > 0);
      } })));
}

/* Tropes en la sección Categorías */
let modoCat = leerLocal('modoCat') || 'categorias', tropeActivo = null;
function contarTropes() {
  const cuenta = new Map();
  for (const l of libros.values()) (l.hc && l.hc.tropes || []).forEach(t => cuenta.set(t, (cuenta.get(t) || 0) + 1));
  return [...cuenta.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
function pintarTropes() {
  const lista = contarTropes();
  const q = $('buscar').value.trim().toLowerCase();
  if (!lista.length) {
    $('chipsCat').classList.remove('galeria');
    $('chipsCat').replaceChildren();
    $('tituloCat').textContent = 'Tropes'; $('editarCat').classList.add('oculto'); $('borrarVariasCat').classList.add('oculto');
    $('estanteCat').replaceChildren(el('p', { class:'vacio', text: hcListo() ? 'Todavía no hay tropes. Ve a ⋮ → Hardcover y toca "Etiquetar".' : 'Conecta Hardcover en ⋮ → Hardcover para traer los tropes de tus libros.' }));
    return;
  }
  $('chipsCat').classList.remove('galeria');
  if (!tropeActivo || !lista.some(([t]) => t === tropeActivo)) tropeActivo = lista[0][0];
  const visiblesChips = q ? lista.filter(([t]) => t.toLowerCase().includes(q)) : lista.slice(0, 40);
  $('chipsCat').replaceChildren(...visiblesChips.map(([t, n]) => el('button', { class: tropeActivo === t ? 'activo' : '', text:t + ' · ' + n, onclick:() => { tropeActivo = t; pintar(); } })));
  $('tituloCat').textContent = tropeActivo; $('editarCat').classList.add('oculto'); $('borrarVariasCat').classList.add('oculto');
  const vis = [...libros.values()].filter(l => l.hc && (l.hc.tropes || []).includes(tropeActivo));
  $('estanteCat').replaceChildren(...tarjetasDe(vis));
}
document.querySelectorAll('#modoCat button').forEach(b => b.onclick = () => { modoCat = b.dataset.m; guardarLocal('modoCat', modoCat); pintar(); });

/* Chips de tropes y ánimo en la ficha de un libro */
function bloqueHardcover(l) {
  if (!l.hc) return l.hcBuscado ? el('p', { style:'font-size:13px;color:var(--suave)', text:'Hardcover no encontró este libro. Si el título está en español, prueba corrigiéndolo al título original y vuelve a etiquetar.' }) : null;
  const chips = (lista, clase) => el('div', { class:'chipsMini' }, ...lista.map(t => el('span', { class:clase, text:t })));
  return el('div', { class:'campo' },
    l.hc.tropes.length ? el('div', {}, el('label', { text:'Tropes (Hardcover)' }), chips(l.hc.tropes, 'chipTrope')) : null,
    l.hc.moods.length ? el('div', { style:'margin-top:10px' }, el('label', { text:'Ánimo' }), chips(l.hc.moods, 'chipMood')) : null,
    l.hc.avisos.length ? el('div', { style:'margin-top:10px' }, el('label', { text:'Advertencias de contenido' }), chips(l.hc.avisos, 'chipMood')) : null,
    l.hc.slug ? el('button', { class:'mini', style:'margin-top:10px', text:'Ver en Hardcover', onclick:() => window.open('https://hardcover.app/books/' + encodeURIComponent(l.hc.slug), '_blank') }) : null);
}

function etiquetarNuevosHC() {
  const c = configHC();
  if (!hcListo() || c.auto === false || etiquetando) return;
  const nuevos = [...libros.values()].filter(l => !l.hcBuscado && (l.agregado || 0) > (c.desde || Infinity));
  if (nuevos.length) etiquetarConHardcover(true, c.desde);
}
