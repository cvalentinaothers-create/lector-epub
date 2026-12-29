/* ---------- Para el bloqueo lector: cita a ciegas y frasco de la suerte ---------- */

/* Pendientes que se pueden empezar ya: de cada saga, solo el primer tomo que falta por leer */
function candidatosBloqueo() {
  return [...libros.values()].filter(l => {
    if (l.estado !== 'por leer') return false;
    if (!l.saga) return true;
    return tomosDeSaga(l.saga).find(t => t.estado !== 'leido') === l;
  });
}
const barajar = a => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

function abrirBloqueo() {
  abrirHoja('¿Bloqueo lector?',
    el('p', { class:'notaBloqueo', text:'Sin metas ni presión. Deja que el gabinete elija por ti entre tus pendientes.' }),
    el('button', { class:'principal', text:'Cita a ciegas', onclick:() => citaACiegas([]) }),
    el('p', { class:'notaBloqueo', text:'Lees el comienzo sin saber qué libro es.' }),
    el('button', { class:'principal', text:'Frasco de la suerte', onclick:() => abrirFrasco('todo') }),
    el('p', { class:'notaBloqueo', text:'Saca tres papelitos según tu ánimo.' }));
}

/* ---------- Cita a ciegas ---------- */
/* Primeros párrafos de la historia, saltando portadilla, créditos, índice y dedicatorias */
async function comienzoDe(datos) {
  const zip = await JSZip.loadAsync(datos);
  const xml = async ruta => new DOMParser().parseFromString(await zip.file(ruta).async('string'), 'application/xml');
  const opf = (await xml('META-INF/container.xml')).getElementsByTagName('rootfile')[0].getAttribute('full-path');
  const paquete = await xml(opf);
  const archivos = new Map([...paquete.getElementsByTagNameNS('*', 'item')].map(i => [i.getAttribute('id'), i.getAttribute('href')]));
  const base = new URL(opf, 'https://x/');
  const legal = /isbn|copyright|©|all rights reserved|derechos reservados|tutti i diritti/i;
  const aparte = /^(índice|indice|contenido|contents|table of contents|dedica|agradecimientos|acknowledg|also by|otros libros|sobre (el|la) autor|about the author|nota|author.s note|content warning|advertencia|sinopsis)/i;
  for (const ref of [...paquete.getElementsByTagNameNS('*', 'itemref')].slice(0, 30)) {
    const href = archivos.get(ref.getAttribute('idref'));
    if (!href) continue;
    const archivo = zip.file(decodeURIComponent(new URL(href, base).pathname.slice(1)));
    if (!archivo) continue;
    const doc = new DOMParser().parseFromString(await archivo.async('string'), 'text/html');
    const titulo = doc.body.querySelector('h1,h2,h3');
    if (titulo && aparte.test(titulo.textContent.trim())) continue;
    const parrafos = [...doc.body.querySelectorAll('p')].map(p => p.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const todo = parrafos.join(' ');
    if (todo.length < 1500 || legal.test(todo.slice(0, 1500))) continue;
    const salida = []; let largo = 0;
    for (const p of parrafos) {
      salida.push(p.length > 700 ? p.slice(0, p.lastIndexOf(' ', 700)) + '…' : p);
      largo += p.length;
      if (largo >= 450) break;
    }
    return salida;
  }
  return null;
}

async function citaACiegas(vistos) {
  const cola = barajar(candidatosBloqueo().filter(l => !vistos.includes(l.id)));
  if (!cola.length) { abrirHoja('Cita a ciegas', el('p', { class:'vacio', text: vistos.length ? 'Ya viste todos tus pendientes disponibles.' : 'No tienes libros marcados como "Por leer".' })); return; }
  const hoja = abrirHoja('Cita a ciegas', el('p', { class:'vacio', text:'Buscando una primera página…' }));
  const mostrar = (...c) => { if (hoja.isConnected) abrirHoja('Cita a ciegas', ...c); };
  try {
    // primero los que ya están en el aparato; si no, se baja uno de Drive
    cola.sort((a, b) => librosEnEquipo.has(b.id) - librosEnEquipo.has(a.id));
    const enAparato = cola.filter(l => librosEnEquipo.has(l.id));
    if (!navigator.onLine && !enAparato.length) throw new Error('Sin internet solo puedo usar libros guardados en el aparato, y no hay pendientes guardados.');
    if (navigator.onLine) barajar(cola).forEach((l, i) => cola[i] = l);
    if (navigator.onLine && !token) await pedirToken();
    for (const l of (navigator.onLine ? cola : enAparato).slice(0, 4)) {
      if (!hoja.isConnected) return;
      vistos = [...vistos, l.id];
      const datos = await libroDelEquipo(l) || await descargar(l.id);
      const texto = await comienzoDe(datos).catch(() => null);
      if (!texto) continue;
      mostrar(
        el('blockquote', { class:'citaCiega' }, ...texto.map(t => el('p', { text:t }))),
        el('div', { class:'acciones' },
          el('button', { text:'Otra cita', onclick:() => citaACiegas(vistos) }),
          el('button', { class:'principal', text:'¿Qué libro es?', onclick:() => revelar(l, vistos) })));
      return;
    }
    throw new Error('No pude sacar el comienzo de estos libros. Prueba otra vez.');
  } catch (e) {
    mostrar(el('p', { class:'vacio', text:e.message }), el('button', { class:'principal', text:'Intentar con otro', onclick:() => citaACiegas(vistos) }));
  }
}

function revelar(l, vistos) {
  abrirHoja('Era este',
    el('div', { class:'reveladoBloqueo' }, tapa(portadaDe(l), l.titulo),
      el('b', { text:l.titulo }), el('span', { text:[l.autor, l.saga && l.saga + (l.num != null ? ' · ' + l.num : '')].filter(Boolean).join(' · ') })),
    el('div', { class:'acciones' },
      el('button', { text:'Otra cita', onclick:() => citaACiegas(vistos) }),
      el('button', { class:'principal', text:'Empezar a leer', onclick:() => { cerrarHoja(); abrirLibro(l); } })));
}

/* ---------- Frasco de la suerte ---------- */
/* Cada ánimo busca en los géneros, tropes y ánimos de Hardcover y en tus categorías */
const ANIMOS = {
  todo:['Lo que salga', null],
  liviano:['Para reírme', /light ?hearted|funny|humou?r|comed|comedia/i],
  acogedor:['Acogedor', /cozy|relaxing|hopeful|feel.?good|comfort|found family|slice of life|acogedor/i],
  romance:['Romance', /roman|\blove\b|enemies to lovers|friends to lovers/i],
  llorar:['Para llorar', /\bsad\b|emotional|grief|tear|tragi|drama/i],
  adictivo:['Que no pueda soltar', /tense|fast.?paced|thriller|suspense|page.?turner|suspenso/i],
  misterio:['Intriga', /myster|crime|detective|misterio|policial/i],
  oscuro:['Oscuro', /\bdark|gothic|oscuro|g[oó]tico/i],
  terror:['Miedito', /horror|terror|paranormal|ghost|haunt|vampir/i],
  fantasia:['Fantasía', /fantas|magic|\bfae\b|dragon|magia/i],
  aventura:['Aventura', /adventur|quest|aventura|\baction\b/i],
  futuro:['Ciencia ficción', /science.?fiction|sci.?fi|dystop|space|ciencia ficci|distop/i],
  historico:['Otra época', /histor|hist[oó]ric/i],
  reflexivo:['Para pensar', /reflective|philosoph|inspiring|challenging|literary|reflexi|filosof/i],
  suelto:['Sin saga', null]
};
function sirveParaAnimo(l, animo) {
  if (animo === 'suelto') return !l.saga;
  const patron = ANIMOS[animo][1];
  if (!patron) return true;
  const hc = l.hc || {};
  return [...(hc.generos || []), ...(hc.tropes || []), ...(hc.moods || []), ...l.colecciones].some(x => patron.test(x));
}

function abrirFrasco(animo) {
  const posibles = candidatosBloqueo().filter(l => sirveParaAnimo(l, animo));
  const salidos = barajar(posibles).slice(0, 3);
  const frasco = ilus('frasco-polilla', 'frascoSuerte', 96, 135);
  abrirHoja('Frasco de la suerte',
    el('div', { class:'opciones' }, ...Object.entries(ANIMOS).filter(([k]) => k === 'todo' || candidatosBloqueo().some(l => sirveParaAnimo(l, k))).map(([k, [nombre]]) =>
      el('button', { class:k === animo ? 'activo' : '', 'aria-pressed':k === animo ? 'true' : 'false', text:nombre, onclick:() => abrirFrasco(k) }))),
    frasco,
    ...(salidos.length ? salidos.map(l => el('button', { class:'papelito', onclick:() => { cerrarHoja(); abrirLibro(l); } },
        tapa(portadaDe(l), l.titulo),
        el('span', {}, el('b', { text:l.titulo }), el('small', { text:l.saga ? l.saga + (l.num != null ? ' · ' + l.num : '') : (l.autor || '') }))))
      : [el('p', { class:'vacio', text:'No encontré pendientes para este ánimo. Prueba con otro.' })]),
    posibles.length > 3 ? el('button', { class:'principal', text:'Sacar otros tres', onclick:() => abrirFrasco(animo) }) : null);
}

$('botonBloqueo').onclick = abrirBloqueo;
