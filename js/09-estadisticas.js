/* ====================================================================
   Tiempo de lectura (para las estadísticas) y tu ritmo (para el tiempo restante)
   ==================================================================== */
const ID_EQUIPO = leerLocal('idEquipo') || (() => { const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7); guardarLocal('idEquipo', id); return id; })();
let tiempos = {};          // { aparato: { 'AAAA-MM-DD': segundos } }: cada aparato anota lo suyo y en las estadísticas se suman
let ultimaActividad = 0, ultimoLatido = Date.now(), tiemposPendientes = null;
const diaClave = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function hayActividad() { ultimaActividad = Date.now(); }
function unirTiempos(a, b) {
  const r = JSON.parse(JSON.stringify(a || {}));
  for (const [eq, dias] of Object.entries(b || {})) {
    r[eq] = r[eq] || {};
    for (const [d, s] of Object.entries(dias)) r[eq][d] = Math.max(r[eq][d] || 0, s);
  }
  return r;
}
// cada 15 segundos: si el libro está abierto y lo estás leyendo (o escuchando), suma ese rato al día de hoy
setInterval(() => {
  const ahora = Date.now(), paso = Math.min(70, (ahora - ultimoLatido) / 1000); ultimoLatido = ahora;
  if (!libroActual) return;
  const escuchando = audioSonando();
  if (!escuchando && (document.visibilityState !== 'visible' || ahora - ultimaActividad > 3 * 60000)) return;   // sin tocar nada hace rato: no cuenta
  const d = diaClave(ahora), mio = tiempos[ID_EQUIPO] = tiempos[ID_EQUIPO] || {};
  mio[d] = Math.round((mio[d] || 0) + paso);
  libroActual.segLeidos = Math.round((libroActual.segLeidos || 0) + paso);
  clearTimeout(tiemposPendientes);
  tiemposPendientes = setTimeout(() => { DB.escribir('tiempos', tiempos); if (libroActual) guardarLibro(libroActual); programarSubida(); }, 20000);
}, 15000);

/* Ritmo: cuántos caracteres lees por segundo, medido al pasar páginas (solo en este aparato) */
const CARACTERES_UBICACION = 1600;   // cada "ubicación" del libro tiene unos 1600 caracteres
let ritmo = leerLocal('ritmo') || { c:0, s:0 };
let pasoPrevio = null;
function anotarRitmo(idx) {
  const ahora = Date.now();
  if (pasoPrevio && idx >= pasoPrevio.idx && idx - pasoPrevio.idx <= 3) {
    const dt = (ahora - pasoPrevio.t) / 1000;
    if (dt >= 2 && dt <= 300) {   // más de 5 minutos en una página: te fuiste a otra cosa, no cuenta
      ritmo.c += (idx - pasoPrevio.idx) * CARACTERES_UBICACION; ritmo.s += dt;
      if (ritmo.s > 6 * 3600) { ritmo.c /= 2; ritmo.s /= 2; }   // pesa más lo reciente
      guardarLocal('ritmo', ritmo);
    }
  }
  pasoPrevio = { idx, t:ahora };
}
// sin datos todavía se supone un ritmo común (unas 190 palabras por minuto)
const caracteresPorSegundo = () => ritmo.s > 600 ? Math.max(5, Math.min(60, ritmo.c / ritmo.s)) : 17;

let capituloDeUbicacion = null;   // para cada ubicación, en qué archivo (capítulo) del libro está
function prepararTiempoRestante() {
  try { capituloDeUbicacion = libro.locations._locations.map(c => new ePub.CFI(c).spinePos); }
  catch { capituloDeUbicacion = null; }
}
function tiempoRestante(idx, cfi) {
  const u = capituloDeUbicacion;
  if (!u || !u.length || idx < 0) return null;
  // la librería a veces entrega la ubicación siguiente, que puede ser ya del capítulo que viene
  let sp = null; try { sp = new ePub.CFI(cfi).spinePos; } catch {}
  let k = Math.min(u.length - 1, idx);
  if (sp != null && u[k] !== sp && k > 0 && u[k - 1] === sp) k--;
  let fin = k; while (fin + 1 < u.length && u[fin + 1] === u[k]) fin++;
  const v = caracteresPorSegundo();
  return { cap:(fin - k + 0.5) * CARACTERES_UBICACION / v, libro:(u.length - k - 0.5) * CARACTERES_UBICACION / v };
}
function duracion(seg) {
  const m = Math.round(seg / 60);
  if (m < 1) return 'menos de 1 min';
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), r = m % 60;
  return h + ' h' + (r ? ' ' + r + ' min' : '');
}

/* ====================================================================
   Modo deslizar: cada capítulo se lee bajando, como una página web
   ==================================================================== */
let modoFlujo = leerLocal('flujo') || 'paginas';
const esContinuo = () => modoFlujo === 'continuo';
function avanzar(dir) {
  if (!rendition) return;
  hayActividad(); pausaSeguimiento();
  const c = esContinuo() && rendition.manager && rendition.manager.container;
  if (c) {
    // deslizar: se baja (o sube) una pantalla; en el borde del capítulo se pasa al siguiente (o al anterior, desde su final)
    if (dir > 0 && c.scrollTop + c.clientHeight >= c.scrollHeight - 4) rendition.next();
    else if (dir < 0 && c.scrollTop <= 2) rendition.prev().then(() => { const k = rendition.manager && rendition.manager.container; if (k) k.scrollTop = k.scrollHeight; });
    else c.scrollBy({ top: dir * c.clientHeight * 0.85, behavior:'smooth' });
    return;
  }
  if (dir > 0) {
    const m = rendition.manager, v = m && m.views && m.views.last();
    if (v && v.contents) remedir(v.contents);
    const c = m && m.container, alFinal = c && c.scrollLeft + c.offsetWidth + (m.layout ? m.layout.delta : 0) > c.scrollWidth + 1;
    if (alFinal && faltaUltimaPagina()) return;
    rendition.next();
  } else rendition.prev();
}
function revisarFinCapitulo() {
  const c = esContinuo() && rendition && rendition.manager && rendition.manager.container;
  const alFinal = !!c && c.scrollHeight > c.clientHeight + 10 && c.scrollTop + c.clientHeight >= c.scrollHeight - 30;
  const hay = c && rendition.manager.views.last() && rendition.manager.views.last().section.next();
  $('finCapitulo').classList.toggle('oculto', !(alFinal && hay));
}
$('finCapitulo').onclick = () => { $('finCapitulo').classList.add('oculto'); rendition.next(); };
async function rearmarVisor() {
  if (!rendition || !libro) return;
  const loc = rendition.currentLocation();
  const cfi = loc && loc.start && !seVeElGuardado(loc, libroActual.cfi) ? loc.start.cfi : libroActual.cfi;
  limpiarSeleccion();
  try { rendition.destroy(); } catch {}
  $('visor').replaceChildren();
  await montarVisor(cfi || undefined);
}
document.querySelectorAll('#opFlujo button').forEach(b => b.onclick = () => {
  if (b.dataset.v === modoFlujo) return;
  modoFlujo = b.dataset.v; guardarLocal('flujo', modoFlujo);
  marcarFlujo(); rearmarVisor();
});
function marcarFlujo() { marcarActivo('opFlujo', modoFlujo); $('filaPag').classList.toggle('oculto', esContinuo()); }

/* ====================================================================
   Estadísticas: meta del año, libros por mes, tiempo leyendo, rachas
   ==================================================================== */
let anioEstad = new Date().getFullYear();
const anioDe = t => t ? new Date(t).getFullYear() : null;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function segundosPorDia() {
  const total = {};
  Object.values(tiempos).forEach(dias => Object.entries(dias).forEach(([d, s]) => { total[d] = (total[d] || 0) + s; }));
  return total;
}
function rachaActual(dias) {
  let n = 0; const d = new Date();
  if (!(dias[diaClave(d)] >= 60)) d.setDate(d.getDate() - 1);   // si hoy todavía no lees, la racha sigue viva desde ayer
  while (dias[diaClave(d)] >= 60) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function columnas(valores, formato) {
  const max = Math.max(1, ...valores);
  return el('div', { class:'columnas' }, ...valores.map((v, i) => {
    const c = el('div', { class:'col' }, el('span', { class:'v', text: v ? formato(v) : '' }), el('div', { class:'pila' }, el('i')), el('span', { class:'m', text:MESES[i] }));
    c.querySelector('i').style.height = (v ? Math.max(4, Math.round(v / max * 100)) : 0) + '%';
    return c;
  }));
}
function ranking(pares) {
  const max = Math.max(1, ...pares.map(p => p[1]));
  return el('div', {}, ...pares.map(([nombre, n]) => {
    const b = el('div', { class:'barraRank' }, el('i')); b.firstChild.style.width = Math.round(n / max * 100) + '%';
    return el('div', { class:'filaRank' }, el('span', { class:'nom', text:nombre }), b, el('span', { class:'n', text:String(n) }));
  }));
}
function contar(lista) { const m = new Map(); lista.forEach(x => m.set(x, (m.get(x) || 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])); }

function pintarEstadisticas() {
  const todos = [...libros.values()];
  const dias = segundosPorDia();
  const hoyAnio = new Date().getFullYear();
  const anios = new Set([hoyAnio]);
  todos.forEach(l => { if (l.estado === 'leido' && l.terminado) anios.add(anioDe(l.terminado)); });
  Object.keys(dias).forEach(d => anios.add(parseInt(d, 10)));
  const lista = [...anios].sort((a, b) => b - a);
  if (!anios.has(anioEstad)) anioEstad = lista[0];
  const A = anioEstad, esteAnio = A === hoyAnio;
  $('chipsAnio').replaceChildren(...lista.map(a => el('button', { class: a === A ? 'activo' : '', text:String(a), onclick:() => { anioEstad = a; pintar(); } })));

  const leidos = todos.filter(l => l.estado === 'leido' && anioDe(l.terminado) === A).sort((a, b) => a.terminado - b.terminado);
  const sinFecha = todos.filter(l => l.estado === 'leido' && !l.terminado).length;
  const meta = (ajustes.metas || {})[A] || 0;
  const n = leidos.length;
  const diasA = Object.entries(dias).filter(([d]) => d.startsWith(A + '-'));
  const seg = diasA.reduce((s, [, v]) => s + v, 0);
  const diasConLectura = diasA.filter(([, v]) => v >= 60).length;
  const q = $('buscar').value.trim().toLowerCase();

  // meta del año
  const cambiarMeta = () => {
    const v = prompt('¿Cuántos libros quieres leer en ' + A + '?', meta || '');
    if (v === null) return;
    const num = parseInt(v, 10);
    ajustes.metas = Object.assign({}, ajustes.metas, { [A]: num > 0 ? num : 0 });
    ajustes.t = Date.now(); guardarLocal('ajustes', ajustes); programarSubida(); pintar();
  };
  let cuerpoMeta;
  if (meta) {
    const barra = el('div', { class:'barraMeta' }, el('i')); barra.firstChild.style.width = Math.min(100, n / meta * 100) + '%';
    let ritmoMeta = '';
    if (esteAnio) {
      const inicio = new Date(A, 0, 1), fin = new Date(A + 1, 0, 1), ahora = new Date();
      const esperado = Math.floor(meta * (ahora - inicio) / (fin - inicio));
      const dif = n - esperado, quedan = meta - n, diasQuedan = Math.ceil((fin - ahora) / 864e5);
      ritmoMeta = n >= meta ? '¡Meta cumplida! Llevas ' + (n - meta) + ' de más.'
        : (dif > 0 ? 'Vas ' + dif + (dif === 1 ? ' libro adelantada' : ' libros adelantada') : dif === 0 ? 'Vas justo al día' : 'Te faltan ' + (-dif) + (dif === -1 ? ' libro' : ' libros') + ' para ir al día')
          + '. Para cumplirla: un libro cada ' + Math.max(1, Math.round(diasQuedan / quedan)) + ' días.';
    } else ritmoMeta = n >= meta ? 'Cumpliste la meta.' : 'Quedaste a ' + (meta - n) + (meta - n === 1 ? ' libro' : ' libros') + ' de la meta.';
    cuerpoMeta = [el('div', { class:'metaNum' }, el('b', { text:String(n) }), el('span', { text:' de ' + meta + ' libros' })), barra, el('p', { class:'notaEstad', text:ritmoMeta })];
  } else cuerpoMeta = [el('div', { class:'metaNum' }, el('b', { text:String(n) }), el('span', { text: n === 1 ? ' libro leído' : ' libros leídos' })),
    el('p', { class:'notaEstad', text:'Todavía no tienes una meta para ' + A + '.' })];
  const tarjetaMeta = el('div', { class:'tarjetaEstad tarjetaMeta' },
    esGabinete() ? ilus('cuervo', 'adornoMeta', 52, 72) : null,
    el('div', { class:'titEstad' }, el('span', { text:'Meta de ' + A }), el('button', { class:'mini', text: meta ? 'Cambiar' : 'Ponerme una meta', onclick:cambiarMeta })),
    ...cuerpoMeta);

  // cuadros con cifras
  const conNota = leidos.filter(l => l.calificacion);
  const promedio = conNota.length ? conNota.reduce((s, l) => s + l.calificacion, 0) / conNota.length : 0;
  const sagasTerminadas = new Set();
  todos.filter(l => l.saga).forEach(l => {
    const tomos = tomosDeSaga(l.saga);
    if (tomos.length > 1 && tomos.every(t => t.estado === 'leido') && anioDe(Math.max(...tomos.map(t => t.terminado || 0))) === A) sagasTerminadas.add(claveSaga(l.saga));
  });
  const abandonados = todos.filter(l => l.estado === 'dnf' && anioDe(l.abandonado) === A).length;
  const cuadro = (valor, etiqueta) => el('div', { class:'cuadro' }, el('b', { text:valor }), el('span', { text:etiqueta }));
  const racha = esteAnio ? rachaActual(dias) : 0;
  const cuadros = el('div', { class:'cuadros' },
    cuadro(seg ? duracion(seg) : '—', 'leyendo y escuchando'),
    cuadro(String(diasConLectura), diasConLectura === 1 ? 'día con lectura' : 'días con lectura'),
    esteAnio ? cuadro(String(racha), racha === 1 ? 'día seguido (racha)' : 'días seguidos (racha)') : cuadro(n ? String(Math.round(leidos.length / 12 * 10) / 10) : '0', 'libros por mes'),
    cuadro(promedio ? '★ ' + promedio.toFixed(1) : '—', 'calificación promedio'),
    cuadro(String(sagasTerminadas.size), sagasTerminadas.size === 1 ? 'saga terminada' : 'sagas terminadas'),
    cuadro(String(abandonados), 'sin terminar (DNF)'));

  // gráficos por mes
  const porMes = Array(12).fill(0); leidos.forEach(l => porMes[new Date(l.terminado).getMonth()]++);
  const horasMes = Array(12).fill(0); diasA.forEach(([d, s]) => { horasMes[parseInt(d.slice(5, 7), 10) - 1] += s / 3600; });
  const graficoLibros = el('div', { class:'tarjetaEstad' }, el('div', { class:'titEstad' }, el('span', { text:'Libros terminados por mes' })), columnas(porMes, v => String(v)));
  const graficoHoras = seg ? el('div', { class:'tarjetaEstad' }, el('div', { class:'titEstad' }, el('span', { text:'Horas de lectura por mes' })),
    columnas(horasMes, v => v >= 10 ? String(Math.round(v)) : v.toFixed(1).replace('.0', ''))) : null;

  // categorías y autores
  const cats = contar(leidos.flatMap(l => l.colecciones)).slice(0, 6);
  const autores = contar(leidos.map(l => l.autor).filter(Boolean)).filter(a => a[1] > 1).slice(0, 5);
  const bloqueCats = cats.length ? el('div', { class:'tarjetaEstad' }, el('div', { class:'titEstad' }, el('span', { text:'Lo que más leíste' })), ranking(cats)) : null;
  const bloqueAut = autores.length ? el('div', { class:'tarjetaEstad' }, el('div', { class:'titEstad' }, el('span', { text:'Autores que repetiste' })), ranking(autores)) : null;

  // los libros del año
  const visibles = leidos.filter(l => coincide(l, q)).reverse();
  const bloqueLibros = el('div', { class:'tarjetaEstad' },
    el('div', { class:'titEstad' }, el('span', { text:'Terminados en ' + A })),
    visibles.length ? el('div', { class:'mosaico' }, ...visibles.map(l => el('button', { class:'mosaicoLibro', 'aria-label':l.titulo, onclick:() => fichaLibro(l) },
      tapa(portadaDe(l), l.titulo), el('span', { text:new Date(l.terminado).getDate() + ' ' + MESES[new Date(l.terminado).getMonth()] }))))
      : el('p', { class:'notaEstad', text: q ? 'Ningún libro coincide con tu búsqueda.' : 'Cuando termines un libro, aparecerá aquí.' }));

  const notas = [];
  if (ritmo.s > 600) notas.push('En este aparato lees unas ' + Math.round(caracteresPorSegundo() * 60 / 6) + ' palabras por minuto.');
  if (sinFecha) notas.push(sinFecha + (sinFecha === 1 ? ' libro leído no tiene' : ' libros leídos no tienen') + ' fecha de término, así que no cuentan en ningún año. Puedes ponérsela en su ficha (⋯).');
  notas.push('El tiempo de lectura se cuenta desde que llegó esta versión de la app.');
  if (esGabinete()) {
    // cuaderno de laboratorio: pergamino con renglones, el frasco de la meta y la repisa de los meses
    const textoMeta = (tarjetaMeta.querySelector('.notaEstad') || {}).textContent || '';
    const espacios = Math.min(60, Math.max(meta || 0, n, 12));
    const altoLomo = Math.max(2, Math.floor((128 - espacios * 2) / espacios));
    const frasco = el('div', { class:'frasco', role:'img', 'aria-label':n + (meta ? ' de ' + meta : '') + ' libros' },
      el('span', { class:'tapaFrasco' }), el('span', { class:'cuelloFrasco' }),
      el('span', { class:'vidrio' }, ...leidos.slice(0, espacios).map((l, i) => {
        const b = el('i'); b.style.height = altoLomo + 'px'; b.style.background = LOMOS[hashTexto(l.saga ? claveSaga(l.saga) : l.titulo) % LOMOS.length][0]; b.style.marginInline = (i % 3) + 'px';
        return b;
      })));
    const fila = (etq, val) => el('div', { class:'filaCuad' }, el('span', { text:etq }), el('span', { class:'puntos' }), el('b', { text:val }));
    const cuaderno = el('div', { class:'cuaderno' },
      el('div', { class:'cabCuaderno' }, el('span', { class:'titCuad', text:'Registro de lecturas' }), el('span', { class:'anioCuad', text:String(A) })),
      el('div', { class:'metaCuad' }, frasco,
        el('div', { style:'flex:1;min-width:0' },
          el('div', { class:'etqCuad', text:'Meta del año' }),
          el('div', { class:'cifraCuad' }, String(n), el('i', { text: meta ? ' de ' + meta : (n === 1 ? ' libro' : ' libros') })),
          el('p', { class:'tintaCuad', text:textoMeta }),
          el('button', { class:'mini', text: meta ? 'Cambiar meta' : 'Ponerme una meta', onclick:cambiarMeta }))),
      el('div', {}, el('div', { class:'etqCuad', text:'Libros por mes' }), columnas(porMes, v => String(v))),
      seg ? el('div', {}, el('div', { class:'etqCuad', text:'Horas por mes' }), columnas(horasMes, v => v >= 10 ? String(Math.round(v)) : v.toFixed(1).replace('.0', ''))) : null,
      el('div', { class:'filasCuad' },
        fila('Horas leyendo y escuchando', seg ? duracion(seg) : '—'),
        fila('Días con lectura', String(diasConLectura)),
        esteAnio ? null : fila('Libros por mes', n ? String(Math.round(n / 12 * 10) / 10) : '0'),
        fila('Calificación promedio', promedio ? '★ ' + promedio.toFixed(1).replace('.', ',') : '—'),
        fila('Sagas terminadas', String(sagasTerminadas.size)),
        fila('Sin terminar', String(abandonados))),
      cats.length ? el('div', {}, el('div', { class:'etqCuad', text:'Lo que más leíste' }), ranking(cats)) : null,
      autores.length ? el('div', {}, el('div', { class:'etqCuad', text:'Autores que repetiste' }), ranking(autores)) : null,
      esteAnio && racha ? el('span', { class:'sello', text:'racha · ' + racha + (racha === 1 ? ' día' : ' días') }) : null,
      el('div', {}, el('div', { class:'etqCuad', text:'Terminados en ' + A }), bloqueLibros.lastChild));
    $('cajaEstad').replaceChildren(cuaderno, ...notas.map(t => el('p', { class:'notaEstad', text:t })));
    return;
  }
  $('cajaEstad').replaceChildren(tarjetaMeta, cuadros, graficoLibros, graficoHoras, bloqueCats, bloqueAut, bloqueLibros,
    ...notas.map(t => el('p', { class:'notaEstad', text:t })));
}

/* ====================================================================
   Repaso del vocabulario: tarjetas que vuelven más seguido si te cuestan
   ==================================================================== */
const INTERVALOS = [0, 1, 3, 7, 16, 35];   // días hasta el próximo repaso, según cuántas veces seguidas la supiste
const VOZ_IDIOMA = { en:'en-US', es:'es-ES', it:'it-IT' };
const vocabDelFiltro = () => vocabulario.filter(v => filtroVocab === 'todos' || v.de === filtroVocab);
const tocaRepasar = v => !v.prox || v.prox <= Date.now();
function pronunciar(texto, idioma) {
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(texto); u.lang = VOZ_IDIOMA[idioma] || idioma; u.rate = 0.9;
    const voz = speechSynthesis.getVoices().find(v => v.lang.replace('_', '-').toLowerCase().startsWith((VOZ_IDIOMA[idioma] || idioma).toLowerCase().slice(0, 2)));
    if (voz) u.voice = voz;
    speechSynthesis.speak(u);
  } catch {}
}
function abrirRepaso() {
  const base = vocabDelFiltro();
  const cola = base.filter(tocaRepasar).sort((a, b) => (a.prox || 0) - (b.prox || 0) || (a.t || 0) - (b.t || 0)).slice(0, 20);
  const caja = el('div', { class:'repaso' });
  let hechas = 0, sabidas = 0;
  const total = cola.length, fallos = new Map();
  const fin = () => {
    const manana = new Date(); manana.setHours(23, 59, 59); manana.setDate(manana.getDate() + 1);
    const prox = base.filter(v => (v.prox || 0) <= manana.getTime()).length;
    caja.replaceChildren(
      esGabinete() ? ilus('vela', 'adornoRepaso', 44, 88) : null,
      el('p', { class:'finRepaso', text: total ? 'Repasaste ' + hechas + (hechas === 1 ? ' palabra' : ' palabras') + ' y sabías ' + sabidas + '.' : 'No tienes palabras pendientes por hoy.' }),
      el('p', { class:'notaEstad', style:'text-align:center', text: prox ? 'Mañana te tocan ' + prox + (prox === 1 ? ' palabra.' : ' palabras.') : 'Mañana no tienes palabras pendientes.' }),
      el('div', { class:'acciones' }, el('button', { class:'principal', text:'Listo', onclick:() => { cerrarHoja(); pintar(); } })));
  };
  const mostrar = () => {
    if (!cola.length) { fin(); return; }
    const v = cola[0];
    const respuesta = el('div', { class:'respRepaso oculto' }, el('div', { class:'tradRep', text:v.traduccion }), el('div', { class:'notaEstad', text:IDIOMAS[v.a] || v.a }));
    const calificar = nivel => {
      const ahora = Date.now();
      if (nivel === 0) {   // no la sabía: vuelve al final de esta misma ronda (máximo dos veces)
        v.nivel = 0; v.prox = ahora + 10 * 60000;
        const veces = (fallos.get(v.id) || 0) + 1; fallos.set(v.id, veces);
        cola.shift(); if (veces < 3) cola.push(v);
      } else {
        v.nivel = nivel === 1 ? Math.max(1, v.nivel || 0) : Math.min(5, (v.nivel || 0) + 1);
        v.prox = ahora + (nivel === 1 ? 1 : INTERVALOS[v.nivel]) * 864e5;
        if (nivel === 2 && !fallos.has(v.id)) sabidas++;
        cola.shift(); hechas++;
      }
      v.tRep = ahora; guardarVocabulario(); mostrar();
    };
    const botonesResp = el('div', { class:'botonesRep oculto' },
      el('button', { text:'No la sabía', onclick:() => calificar(0) }),
      el('button', { text:'Más o menos', onclick:() => calificar(1) }),
      el('button', { class:'principal', text:'La sabía', onclick:() => calificar(2) }));
    // la carta: al frente la palabra, al reverso la traducción; se da vuelta al tocarla
    const carta = el('div', { class:'carta' });
    const voltear = () => { carta.classList.add('vuelta'); botonesResp.classList.remove('oculto'); ver.classList.add('oculto'); pista.classList.add('oculto'); };
    const ver = el('button', { class:'principal', text:'Ver traducción', onclick:voltear });
    const pista = el('p', { class:'pistaCarta', text:'Toca la carta para darla vuelta' });
    const escuchar = el('button', { class:'mini escucharRep', 'aria-label':'Escuchar ' + v.palabra, onclick:e => { e.stopPropagation(); pronunciar(v.palabra, v.de); } });
    escuchar.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"></path><path d="M16 9a4 4 0 0 1 0 6"></path></svg>';
    escuchar.append(' Escuchar');
    carta.append(el('div', { class:'interiorCarta' },
      el('div', { class:'caraCarta frente' },
        esGabinete() ? ilus('luna', 'lunaCarta', 54, 46) : null,
        el('div', { class:'idiomaCarta', text:(IDIOMAS[v.de] || v.de) }),
        el('div', { class:'palabraRep', text:v.palabra }), escuchar,
        v.libro ? el('div', { class:'libroCarta', text:'de «' + v.libro + '»' }) : el('span')),
      el('div', { class:'caraCarta reverso' },
        el('div', { class:'idiomaCarta', text:(IDIOMAS[v.a] || v.a) }),
        el('div', { class:'tradRep', text:v.traduccion }),
        el('div', { class:'libroCarta', text:v.palabra }))));
    carta.onclick = voltear;
    caja.replaceChildren(
      el('div', { class:'avanceRep', text:(hechas + 1) + ' de ' + (hechas + cola.length) }),
      carta, pista, ver, botonesResp);
  };
  abrirHoja('Repasar vocabulario', caja);
  mostrar();
}
