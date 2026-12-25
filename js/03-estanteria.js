/* ---------- Estantería ---------- */
const ESTADOS = { 'por leer':'Por leer', 'leyendo':'Leyendo', 'leido':'Leído', 'dnf':'DNF' };   // DNF: lo dejaste sin terminar
const claveSaga = s => (s || '').trim().toLowerCase();
const portadaDe = l => l.portadaPersonal || l.portada;

function tapa(src, texto) {
  if (src) return el('div', { class:'tapa' }, el('img', { src, alt:'', loading:'lazy' }));
  let h = 0; for (const ch of texto || '') h = (h * 31 + ch.charCodeAt(0)) % 360;
  const t = el('div', { class:'tapa' }, el('div', { class:'sinTapa', text:texto }));
  t.style.background = `hsl(${h}, 30%, 42%)`;
  return t;
}

function tomosDeSaga(nombre) {
  return [...libros.values()].filter(l => claveSaga(l.saga) === claveSaga(nombre))
    .sort((a, b) => (a.num ?? 999) - (b.num ?? 999) || a.titulo.localeCompare(b.titulo));
}

function portadaSaga(nombre, tomos) {
  const cfg = sagasConfig[claveSaga(nombre)] || {};
  if (cfg.modo === 'imagen' && cfg.imagen) return cfg.imagen;
  if (cfg.modo === 'primero') return portadaDe(tomos[0]);
  const leyendo = tomos.filter(t => t.estado === 'leyendo').sort((a, b) => b.ultimoLeido - a.ultimoLeido)[0];
  const siguiente = leyendo || tomos.find(t => t.estado !== 'leido') || tomos[0];
  return portadaDe(siguiente) || portadaDe(tomos[0]);
}

function pasaFiltro(l, q) {
  if (filtro === 'leyendo' || filtro === 'por leer' || filtro === 'leido') { if (l.estado !== filtro) return false; }
  else if (filtro.startsWith('col:') && !l.colecciones.includes(filtro.slice(4))) return false;
  if (!q) return true;
  return [l.titulo, l.autor, l.saga].some(x => (x || '').toLowerCase().includes(q));
}

function pintarFiltros() {
  const todos = [...libros.values()];
  const cuenta = e => todos.filter(l => l.estado === e).length;
  const tarjetas = [['leyendo','Leyendo','t-verde'], ['por leer','Por leer','t-naranja'], ['leido','Leídos','t-lila']];
  $('contadores').replaceChildren(...tarjetas.map(([v, t, c]) => el('button', { class: c + (filtro === v ? ' activo' : ''),
    'aria-pressed': filtro === v ? 'true' : 'false', onclick:() => { filtro = filtro === v ? 'todos' : v; pintar(); } },
    el('b', { text:String(cuenta(v)) }), el('span', { text:t }))));

}

function pintarAhora() {
  const leyendo = [...libros.values()].filter(l => l.estado === 'leyendo').sort((a, b) => (b.ultimoLeido || 0) - (a.ultimoLeido || 0));
  const mostrar = leyendo.length && filtro === 'todos' && !$('buscar').value.trim() && !seleccionando;
  $('bloqueAhora').classList.toggle('oculto', !mostrar);
  if (!mostrar) return;
  $('carrusel').replaceChildren(...leyendo.map(l => el('div', { class:'ahora', onclick:() => abrirLibro(l) },
    tapa(portadaDe(l), l.titulo),
    el('div', { class:'info' },
      el('div', {}, el('div', { class:'t', text:l.titulo }), el('div', { class:'s', text: l.saga ? l.saga + (l.num != null ? ' · ' + l.num : '') : (l.autor || '') })),
      el('div', { class:'p', text: l.pct != null ? Math.round(l.pct) + '%' : 'Recién empezado' })))));
  if (adornosCada()) { const g = ilus('gato').firstChild; g.setAttribute('class', 'gatito'); g.setAttribute('aria-hidden', 'true'); $('carrusel').firstChild.append(g); }
}

function pintarBiblioteca() {
  pintarFiltros();
  pintarAhora();
  pintarAvisoSagas();
  const q = $('buscar').value.trim().toLowerCase();
  const orden = $('orden').value;
  const visibles = [...libros.values()].filter(l => pasaFiltro(l, q));
  const items = armarItems(visibles);
  const enPestana = pestana === 'sagas' ? items.filter(it => it.saga) : pestana === 'sueltos' ? items.filter(it => !it.saga) : items.slice();
  document.querySelectorAll('#pestanas button').forEach(b => { const a = b.dataset.p === pestana; b.classList.toggle('activo', a); b.setAttribute('aria-selected', a); });
  items.length = 0; items.push(...enPestana);
  const est = $('estante');
  if (!libros.size) { est.replaceChildren(el('p', { class:'vacio', text:'Conecta tu Drive para ver tus libros.' })); return; }
  if (!items.length) { est.replaceChildren(el('p', { class:'vacio', text:'No hay libros con este filtro.' })); return; }
  est.replaceChildren(...conCuriosidades(items.map(it => it.saga ? tarjetaSaga(it) : tarjetaLibro(it.libro, false))));
}
function pintarResumen() {
  const todos = [...libros.values()];
  const sagas = new Set(todos.filter(l => l.saga).map(l => claveSaga(l.saga))).size;
  $('resumen').textContent = seccion === 'biblioteca' && todos.length
    ? todos.length + (todos.length === 1 ? ' libro' : ' libros') + (sagas ? ' · ' + sagas + (sagas === 1 ? ' saga' : ' sagas') : '') : '';
}

function armarItems(visibles) {
  const orden = $('orden').value;
  const grupos = new Map(), items = [];
  visibles.forEach(l => {
    if (l.saga) { const k = claveSaga(l.saga); if (!grupos.has(k)) { grupos.set(k, []); items.push({ saga:l.saga, k }); } grupos.get(k).push(l); }
    else items.push({ libro:l });
  });
  items.forEach(it => {
    if (it.saga) {
      const ts = grupos.get(it.k).sort((a, b) => (a.num ?? 999) - (b.num ?? 999));
      it.tomos = ts; it.titulo = it.saga; it.autor = ts[0].autor;
      it.ultimo = Math.max(...ts.map(t => t.ultimoLeido || 0)); it.agregado = Math.max(...ts.map(t => t.agregado || 0));
    } else { const l = it.libro; it.titulo = l.titulo; it.autor = l.autor; it.ultimo = l.ultimoLeido || 0; it.agregado = l.agregado || 0; }
  });
  const txt = (a, b) => (a || '').localeCompare(b || '', 'es', { sensitivity:'base' });
  items.sort((a, b) =>
    orden === 'autor' ? txt(a.autor, b.autor) || txt(a.titulo, b.titulo) :
    orden === 'titulo' ? txt(a.titulo, b.titulo) :
    orden === 'agregado' ? b.agregado - a.agregado :
    b.ultimo - a.ultimo || txt(a.titulo, b.titulo));
  return items;
}

const COLOR_ESTADO = { 'leyendo':'t-verde', 'por leer':'t-naranja', 'leido':'t-lila', 'dnf':'t-gris' };

/* ---------- Ilustraciones del gabinete (dibujos fijos, sin datos del usuario) ---------- */
const ILUS = {
  vela:'<svg viewBox="8 28 36 72"><circle cx="24" cy="43" r="14" fill="#F2B8A2" opacity=".12"/><path d="M24 34 Q31 44 24 49 Q17 44 24 34Z" fill="#F2B8A2"/><path d="M24 40 Q27.5 45 24 48 Q20.5 45 24 40Z" fill="#FCE7C8"/><path d="M24 49 V53" stroke="#2B2130"/><rect x="18" y="53" width="12" height="33" fill="#EADFCF"/><path d="M30 55 Q31.5 63 29.5 68 Q28 64 28 56Z M18 55 Q17 59 18.5 61 Q19.5 58 19.5 55Z" fill="#D9CBB6"/><ellipse cx="24" cy="86" rx="11" ry="2.6" fill="#C2A66B"/><rect x="21" y="86" width="6" height="9" fill="#A88C55"/><ellipse cx="24" cy="97" rx="14" ry="3" fill="#C2A66B"/><path d="M36 82 Q42 82 40 90" fill="none" stroke="#C2A66B" stroke-width="1.5"/></svg>',
  cristales:'<svg viewBox="153 42 42 58"><g stroke="#2B2130" stroke-width=".8"><polygon points="155,100 158,76 164,71 167,100" fill="#C57A93"/><polygon points="165,100 170,58 178,50 183,100" fill="#E89BB0"/><polygon points="170,58 176,64 178,50" fill="#F6C9D6"/><polygon points="176,64 178,100 170,100" fill="#F6C9D6" fill-opacity=".5"/><polygon points="180,100 186,74 193,78 191,100" fill="#C57A93"/><polygon points="186,74 190,80 193,78" fill="#F6C9D6"/></g><path d="M174 44 Q174.6 46 176.5 46.5 Q174.6 47 174 49 Q173.4 47 171.5 46.5 Q173.4 46 174 44Z" fill="#EADFCF"/></svg>',
  campana:'<svg viewBox="92 24 56 76"><ellipse cx="120" cy="58" rx="22" ry="34" fill="#F2B8A2" opacity=".06"/><path d="M98 95 V52 Q98 30 120 30 Q142 30 142 52 V95" fill="#EADFCF" fill-opacity=".08" stroke="#EADFCF" stroke-opacity=".55" stroke-width="1.2"/><circle cx="120" cy="27" r="3" fill="#EADFCF" fill-opacity=".6"/><path d="M104 54 Q104 40 112 36" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.5" stroke-linecap="round"/><path d="M120 94 Q118 76 121 56" fill="none" stroke="#556B47" stroke-width="1.5"/><path d="M120 82 Q110 76 108 82 Q114 87 120 82Z M120 72 Q130 64 132 70 Q126 76 120 72Z M121 62 Q113 54 111 60 Q116 65 121 62Z M121 56 Q126 48 129 53 Q125 58 121 56Z" fill="#6F8A5E" stroke="#3F5235" stroke-width=".6"/><rect x="94" y="94" width="52" height="6" rx="2" fill="#4A3226"/></svg>',
  mariposa:'<svg viewBox="122 37 56 64"><rect x="126" y="40" width="48" height="58" fill="#EADFCF" stroke="#C2A66B" stroke-width="3"/><rect x="131" y="45" width="38" height="48" fill="none" stroke="#C2A66B" stroke-width=".8"/><g fill="#C2A66B"><circle cx="126" cy="40" r="2.5"/><circle cx="174" cy="40" r="2.5"/><circle cx="126" cy="98" r="2.5"/><circle cx="174" cy="98" r="2.5"/></g><path d="M150 68 Q137 52 134 62 Q133 71 150 68Z M150 68 Q163 52 166 62 Q167 71 150 68Z" fill="#6E3B5C" stroke="#2B2130" stroke-width=".6"/><path d="M150 69 Q140 80 143 84 Q147 86 150 69Z M150 69 Q160 80 157 84 Q153 86 150 69Z" fill="#B07AA1" stroke="#2B2130" stroke-width=".6"/><circle cx="140" cy="61" r="2" fill="#E89BB0"/><circle cx="160" cy="61" r="2" fill="#E89BB0"/><path d="M150 61 V81" stroke="#2B2130" stroke-width="1.6" stroke-linecap="round"/><path d="M150 61 Q147 55 145 54 M150 61 Q153 55 155 54" fill="none" stroke="#2B2130" stroke-width=".7"/></svg>',
  gato:'<svg viewBox="192 22 58 74"><path d="M226 62 Q240 66 238 80 Q237 92 246 94" fill="none" stroke="#0E0A10" stroke-width="4" stroke-linecap="round"/><g fill="#0E0A10" stroke="#4A3548" stroke-width=".8"><ellipse cx="214" cy="55" rx="11.5" ry="14"/><ellipse cx="208" cy="68" rx="4" ry="2"/><ellipse cx="217" cy="68" rx="4" ry="2"/><circle cx="210" cy="37" r="8.5"/><polygon points="202.5,34 203.5,24 209,30"/><polygon points="211,30 217,24 217.5,34"/></g><ellipse cx="207" cy="37" rx="1.6" ry="1.3" fill="#C2A66B"/><ellipse cx="213" cy="37" rx="1.6" ry="1.3" fill="#C2A66B"/><path d="M200 40 H194 M200 42 L195 44 M220 40 H226 M220 42 L225 44" stroke="#6B5A6E" stroke-width=".5"/></svg>',
  luna:'<svg viewBox="0 0 60 54"><path d="M34 6 A20 20 0 1 0 50 38 A16 16 0 1 1 34 6Z" fill="#EADFCF"/><path d="M12 10 Q12.8 13 15.5 13.5 Q12.8 14 12 17 Q11.2 14 8.5 13.5 Q11.2 13 12 10Z" fill="#C2A66B"/><path d="M52 8 Q52.5 10 54.5 10.5 Q52.5 11 52 13 Q51.5 11 49.5 10.5 Q51.5 10 52 8Z" fill="#E89BB0"/><circle cx="8" cy="40" r="1.3" fill="#C2A66B"/><circle cx="46" cy="50" r="1.1" fill="#EADFCF"/></svg>',
  rosa:'<svg viewBox="0 0 54 58"><path d="M27 32 Q26 46 28 56" fill="none" stroke="#556B47" stroke-width="2"/><path d="M27 44 Q16 38 13 45 Q20 50 27 44Z M28 50 Q38 44 41 50 Q34 55 28 50Z" fill="#6F8A5E" stroke="#3F5235" stroke-width=".6"/><circle cx="27" cy="20" r="14" fill="#E89BB0" stroke="#6E3B5C" stroke-width=".8"/><path d="M27 10 Q36 13 34 22 Q31 29 23 27 Q17 23 21 17 Q25 13 30 17 Q32 22 27 23" fill="none" stroke="#C57A93" stroke-width="1.6" stroke-linecap="round"/></svg>',
  llave:'<svg viewBox="0 0 62 40"><circle cx="14" cy="20" r="11" fill="none" stroke="#C2A66B" stroke-width="3"/><circle cx="14" cy="20" r="4" fill="none" stroke="#C2A66B" stroke-width="1.5"/><path d="M25 20 H58 M46 20 V30 M52 20 V27 M58 20 V31" stroke="#C2A66B" stroke-width="3" stroke-linecap="round"/></svg>',
  pluma:'<svg viewBox="0 0 56 58"><path d="M14 40 H34 L32 54 H16Z" fill="#1A1320"/><rect x="12" y="38" width="24" height="4" rx="1" fill="#6E3B5C"/><path d="M24 40 L46 4 Q52 10 44 22 Q38 30 28 34Z" fill="#B07AA1" stroke="#6E3B5C" stroke-width=".8"/><path d="M24 40 L44 10 M34 26 L40 24 M38 19 L44 17" stroke="#6E3B5C" stroke-width=".8"/></svg>',
  fantasma:'<svg viewBox="0 0 50 58"><path d="M25 4 Q8 4 8 26 L6 54 Q12 50 16 54 Q21 50 25 54 Q29 50 34 54 Q38 50 44 54 L42 26 Q42 4 25 4Z" fill="#EADFCF" stroke="#B07AA1" stroke-width=".8"/><ellipse cx="19" cy="24" rx="2.6" ry="3.6" fill="#2B2130"/><ellipse cx="31" cy="24" rx="2.6" ry="3.6" fill="#2B2130"/></svg>',
  hoja:'<svg viewBox="0 0 46 60"><path d="M23 58 Q22 34 24 6" fill="none" stroke="#556B47" stroke-width="1.4"/><path d="M23 46 Q10 42 8 48 Q15 53 23 46Z M23 34 Q36 28 38 34 Q31 40 23 34Z M24 22 Q12 16 10 22 Q17 27 24 22Z M24 12 Q32 4 35 10 Q30 15 24 12Z" fill="#6F8A5E" stroke="#3F5235" stroke-width=".6"/></svg>',
  flor:'<svg viewBox="0 0 40 40"><g fill="#E89BB0" stroke="#C57A93" stroke-width=".6"><circle cx="20" cy="11" r="7"/><circle cx="20" cy="29" r="7"/><circle cx="11" cy="20" r="7"/><circle cx="29" cy="20" r="7"/></g><circle cx="20" cy="20" r="4" fill="#C2A66B"/></svg>',
  "helecho":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 90\"><g transform=\"translate(32,90) scale(0.95,0.95) translate(-45,-200)\"><path d=\"M30,200 L26,176 H64 L60,200 Z\" fill=\"#6b3a5e\"/><rect x=\"24\" y=\"172\" width=\"42\" height=\"5\" rx=\"1\" fill=\"#82476f\"/><path d=\"M30,200 L28,186 H62 L60,200 Z\" fill=\"#4f2945\"/><g fill=\"none\" stroke=\"#8fa889\" stroke-width=\"1.2\" stroke-linecap=\"round\"><path d=\"M45,172 Q40,140 26,128\"/><path d=\"M45,172 Q50,135 66,122\"/><path d=\"M45,172 Q45,140 46,112\"/><path d=\"M45,172 Q32,155 18,152\"/><path d=\"M45,172 Q60,158 72,156\"/></g><g stroke=\"#8fa889\" stroke-width=\"1\" stroke-linecap=\"round\"><path d=\"M40,150 l-5,-2 M37,142 l-5,-1 M33,135 l-4,0 M42,146 l3,-4 M38,139 l3,-4 M51,148 l5,-2 M55,140 l5,-1 M59,133 l4,0 M49,144 l-3,-4 M54,137 l-3,-4 M45,150 l-4,-3 M45,140 l-4,-3 M45,130 l-4,-3 M46,150 l4,-3 M46,140 l4,-3 M46,128 l4,-3 M36,161 l-2,-4 M30,157 l-2,-4 M56,163 l2,-4 M63,159 l2,-4\"/></g></g></svg>",
  "frasco-escarabajo":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 90\"><g transform=\"translate(32,90) scale(1.2,1.2) translate(-158,-200)\"><rect x=\"140\" y=\"152\" width=\"36\" height=\"48\" rx=\"6\" fill=\"#d8cde6\" fill-opacity=\"0.12\" stroke=\"#d8cde6\" stroke-opacity=\"0.65\" stroke-width=\"1\"/><rect x=\"143\" y=\"144\" width=\"30\" height=\"9\" rx=\"2\" fill=\"#8a6248\"/><rect x=\"143\" y=\"144\" width=\"30\" height=\"2\" fill=\"#a87a5a\"/><path d=\"M145,158 V192\" stroke=\"#fff\" stroke-opacity=\"0.45\" stroke-width=\"1.5\" stroke-linecap=\"round\"/><g stroke=\"#2e3b33\" stroke-width=\"0.8\" stroke-linecap=\"round\"><path d=\"M154,170 l-5,-3 M154,175 l-6,0 M154,180 l-5,3 M162,170 l5,-3 M162,175 l6,0 M162,180 l5,3\"/></g><ellipse cx=\"158\" cy=\"176\" rx=\"6\" ry=\"9\" fill=\"#4f6e5e\"/><line x1=\"158\" y1=\"169\" x2=\"158\" y2=\"185\" stroke=\"#2e3b33\" stroke-width=\"0.7\"/><ellipse cx=\"158\" cy=\"166\" rx=\"3.5\" ry=\"2.5\" fill=\"#3a5246\"/><path d=\"M155,172 Q156,170 157,173\" fill=\"none\" stroke=\"#a9c9b4\" stroke-width=\"0.7\"/><rect x=\"148\" y=\"186\" width=\"20\" height=\"8\" rx=\"1\" fill=\"#efe3d0\"/><line x1=\"151\" y1=\"190\" x2=\"165\" y2=\"190\" stroke=\"#6b3a5e\" stroke-width=\"0.6\"/></g></svg>",
  "cuervo":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 90\"><g transform=\"translate(32,90) scale(1.0,1.0) translate(-267.5,-122)\"><path d=\"M276,106 L296,92 L294,104 Z\" fill=\"#2a2030\"/><ellipse cx=\"268\" cy=\"104\" rx=\"15\" ry=\"10\" fill=\"#2a2030\" transform=\"rotate(-15 268 104)\"/><path d=\"M258,100 Q272,96 284,104 Q272,108 260,106 Z\" fill=\"#3d3045\"/><g stroke=\"#4a3b55\" stroke-width=\"0.6\" fill=\"none\"><path d=\"M266,101 q6,2 12,6\"/><path d=\"M263,103 q6,2 12,5\"/></g><circle cx=\"254\" cy=\"92\" r=\"7\" fill=\"#2a2030\"/><path d=\"M248,90 L239,94 L248,95 Z\" fill=\"#6f6676\"/><circle cx=\"252\" cy=\"90.5\" r=\"1.4\" fill=\"#e4a3bf\"/><circle cx=\"251.6\" cy=\"90.1\" r=\"0.5\" fill=\"#fff\"/><g stroke=\"#6f6676\" stroke-width=\"1.1\" stroke-linecap=\"round\"><path d=\"M265,113 L264,122 M270,113 L271,122 M262,122 h4 M269,122 h4\"/></g></g></svg>",
  "craneo-pajaro":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 90\"><g transform=\"translate(32,90) scale(1.1,1.1) translate(-333,-200)\"><rect x=\"306\" y=\"188\" width=\"54\" height=\"12\" rx=\"1\" fill=\"#8a6248\"/><rect x=\"306\" y=\"188\" width=\"54\" height=\"2\" fill=\"#a87a5a\"/><rect x=\"310\" y=\"193\" width=\"46\" height=\"1\" fill=\"#efe3d0\" fill-opacity=\"0.5\"/><ellipse cx=\"342\" cy=\"176\" rx=\"12\" ry=\"10\" fill=\"#e8dcc6\"/><path d=\"M332,178 L306,184 L332,183 Z\" fill=\"#d8cab0\"/><path d=\"M332,178 L306,184\" stroke=\"#b8a88a\" stroke-width=\"0.6\"/><ellipse cx=\"337\" cy=\"174\" rx=\"4\" ry=\"3.5\" fill=\"#2a1f2a\"/><path d=\"M345,170 q5,2 6,8\" fill=\"none\" stroke=\"#c9b99a\" stroke-width=\"0.7\"/><path d=\"M338,184 q4,3 9,1\" fill=\"none\" stroke=\"#b8a88a\" stroke-width=\"0.6\"/></g></svg>",
  "campana-rosa":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 90\"><g transform=\"translate(32,90) scale(0.7,0.7) translate(-86,-172)\"><rect x=\"48\" y=\"158\" width=\"82\" height=\"14\" fill=\"#6b3a5e\"/><rect x=\"48\" y=\"166\" width=\"82\" height=\"6\" fill=\"#4f2945\"/><rect x=\"56\" y=\"158\" width=\"2\" height=\"14\" fill=\"#c9a35a\"/><rect x=\"120\" y=\"158\" width=\"2\" height=\"14\" fill=\"#c9a35a\"/><rect x=\"74\" y=\"162\" width=\"30\" height=\"2\" fill=\"#c9a35a\"/><rect x=\"42\" y=\"147\" width=\"88\" height=\"11\" fill=\"#8fa889\"/><rect x=\"42\" y=\"153\" width=\"88\" height=\"5\" fill=\"#6e8a69\"/><rect x=\"64\" y=\"151\" width=\"40\" height=\"1.5\" fill=\"#e8d8b0\"/><rect x=\"56\" y=\"139\" width=\"63\" height=\"8\" rx=\"2\" fill=\"#c9a35a\"/><rect x=\"56\" y=\"143\" width=\"63\" height=\"4\" fill=\"#9c7a3c\"/><rect x=\"58\" y=\"140\" width=\"59\" height=\"1\" fill=\"#f0d9a0\"/><path d=\"M60,139 V90 A27.5,27.5 0 0 1 115,90 V139 Z\" fill=\"#d8cde6\" fill-opacity=\"0.12\" stroke=\"#d8cde6\" stroke-opacity=\"0.7\" stroke-width=\"1\"/><path d=\"M66,134 V92 A22,22 0 0 1 78,70\" fill=\"none\" stroke=\"#fff\" stroke-opacity=\"0.55\" stroke-width=\"2\" stroke-linecap=\"round\"/><circle cx=\"87.5\" cy=\"58\" r=\"4.5\" fill=\"#c9a35a\"/><circle cx=\"86\" cy=\"56.5\" r=\"1.3\" fill=\"#f0d9a0\"/><path d=\"M87.5,139 Q85,122 87.5,110\" fill=\"none\" stroke=\"#6e8a69\" stroke-width=\"2\"/><path d=\"M86.5,126 Q74,124 72,116 Q82,115 86.5,126 Z\" fill=\"#8fa889\"/><path d=\"M88,120 Q100,119 102,111 Q92,111 88,120 Z\" fill=\"#8fa889\"/><ellipse cx=\"80\" cy=\"103\" rx=\"7\" ry=\"8\" fill=\"#b06a8c\"/><ellipse cx=\"95\" cy=\"103\" rx=\"7\" ry=\"8\" fill=\"#b06a8c\"/><ellipse cx=\"87.5\" cy=\"106\" rx=\"9\" ry=\"7\" fill=\"#c2789b\"/><circle cx=\"87.5\" cy=\"99\" r=\"8\" fill=\"#e4a3bf\"/><path d=\"M84,99 Q87.5,94 91,99 Q87.5,103 85.5,99.5\" fill=\"none\" stroke=\"#a85a80\" stroke-width=\"1.2\"/><ellipse cx=\"104\" cy=\"137\" rx=\"3.5\" ry=\"1.8\" fill=\"#c2789b\"/></g></svg>",
  "planta-colgante":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 90\"><g fill=\"none\" stroke=\"#6e8a69\" stroke-width=\"1\"><path d=\"M32,68 Q20,56 8,62\"/><path d=\"M32,68 Q46,52 56,60\"/><path d=\"M32,68 Q28,46 34,26\"/><path d=\"M32,68 Q40,40 46,34\"/></g><path d=\"M0,0 C-5,-4 -5,-10 0,-7 C5,-10 5,-4 0,0 Z\" transform=\"translate(8,62) rotate(-60)\" fill=\"#8fa889\"/><path d=\"M0,0 C-5,-4 -5,-10 0,-7 C5,-10 5,-4 0,0 Z\" transform=\"translate(15,58) rotate(-40)\" fill=\"#a9c9a0\"/><path d=\"M0,0 C-5,-4 -5,-10 0,-7 C5,-10 5,-4 0,0 Z\" transform=\"translate(23,60) rotate(-20)\" fill=\"#8fa889\"/><path d=\"M0,0 C-5,-4 -5,-10 0,-7 C5,-10 5,-4 0,0 Z\" transform=\"translate(56,60) rotate(60)\" fill=\"#8fa889\"/><path d=\"M0,0 C-5,-4 -5,-10 0,-7 C5,-10 5,-4 0,0 Z\" transform=\"translate(49,55) rotate(40)\" fill=\"#a9c9a0\"/><path d=\"M0,0 C-5,-4 -5,-10 0,-7 C5,-10 5,-4 0,0 Z\" transform=\"translate(41,58) rotate(20)\" fill=\"#8fa889\"/><path d=\"M0,0 C-5,-4 -5,-10 0,-7 C5,-10 5,-4 0,0 Z\" transform=\"translate(34,26) rotate(0)\" fill=\"#a9c9a0\"/><path d=\"M0,0 C-5,-4 -5,-10 0,-7 C5,-10 5,-4 0,0 Z\" transform=\"translate(30,37) rotate(-30)\" fill=\"#8fa889\"/><path d=\"M0,0 C-5,-4 -5,-10 0,-7 C5,-10 5,-4 0,0 Z\" transform=\"translate(31,49) rotate(-20)\" fill=\"#a9c9a0\"/><path d=\"M0,0 C-5,-4 -5,-10 0,-7 C5,-10 5,-4 0,0 Z\" transform=\"translate(46,34) rotate(25)\" fill=\"#8fa889\"/><path d=\"M0,0 C-5,-4 -5,-10 0,-7 C5,-10 5,-4 0,0 Z\" transform=\"translate(41,44) rotate(30)\" fill=\"#a9c9a0\"/><rect x=\"15\" y=\"68\" width=\"34\" height=\"5\" rx=\"1\" fill=\"#82476f\"/><path d=\"M20,90 L17,73 H47 L44,90 Z\" fill=\"#6b3a5e\"/><path d=\"M20,90 L19,82 H45 L44,90 Z\" fill=\"#4f2945\"/><path d=\"M22,77 h20\" stroke=\"#c9a35a\" stroke-width=\"0.8\"/></svg>",
  "frasco-polilla":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 90\"><rect x=\"16\" y=\"26\" width=\"32\" height=\"64\" rx=\"6\" fill=\"#d8cde6\" fill-opacity=\"0.12\" stroke=\"#d8cde6\" stroke-opacity=\"0.65\" stroke-width=\"1\"/><rect x=\"19\" y=\"18\" width=\"26\" height=\"9\" rx=\"2\" fill=\"#8a6248\"/><rect x=\"19\" y=\"18\" width=\"26\" height=\"2\" fill=\"#a87a5a\"/><path d=\"M19,22 q-3,2 -1,6\" fill=\"none\" stroke=\"#c9a35a\" stroke-width=\"0.8\"/><path d=\"M24,88 Q28,68 40,52 M31,72 l-6,-5\" fill=\"none\" stroke=\"#6b4a38\" stroke-width=\"1.6\" stroke-linecap=\"round\"/><ellipse cx=\"32\" cy=\"50\" rx=\"8\" ry=\"5.5\" fill=\"#8a5f80\" transform=\"rotate(-25 32 50)\"/><ellipse cx=\"44\" cy=\"45\" rx=\"8\" ry=\"5.5\" fill=\"#8a5f80\" transform=\"rotate(25 44 45)\"/><ellipse cx=\"31\" cy=\"44\" rx=\"9\" ry=\"6\" fill=\"#a5779a\" transform=\"rotate(-35 31 44)\"/><ellipse cx=\"45\" cy=\"39\" rx=\"9\" ry=\"6\" fill=\"#a5779a\" transform=\"rotate(35 45 39)\"/><circle cx=\"31\" cy=\"44\" r=\"2.2\" fill=\"#e4a3bf\"/><circle cx=\"31\" cy=\"44\" r=\"0.9\" fill=\"#2a1f2a\"/><circle cx=\"45\" cy=\"39\" r=\"2.2\" fill=\"#e4a3bf\"/><circle cx=\"45\" cy=\"39\" r=\"0.9\" fill=\"#2a1f2a\"/><rect x=\"37\" y=\"38\" width=\"2.4\" height=\"14\" rx=\"1.2\" fill=\"#4f2945\" transform=\"rotate(10 38 45)\"/><path d=\"M37,38 q-3,-5 -7,-5 M39,38 q2,-5 6,-6\" fill=\"none\" stroke=\"#4f2945\" stroke-width=\"0.6\"/><path d=\"M20,32 V82\" stroke=\"#fff\" stroke-opacity=\"0.45\" stroke-width=\"1.5\" stroke-linecap=\"round\"/><rect x=\"24\" y=\"76\" width=\"18\" height=\"8\" rx=\"1\" fill=\"#efe3d0\"/><line x1=\"27\" y1=\"80\" x2=\"39\" y2=\"80\" stroke=\"#6b3a5e\" stroke-width=\"0.6\"/></svg>",
  "cuervo-llave":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 90\"><rect x=\"6\" y=\"78\" width=\"52\" height=\"12\" fill=\"#5d4a6e\"/><rect x=\"6\" y=\"84\" width=\"52\" height=\"6\" fill=\"#463756\"/><rect x=\"20\" y=\"81\" width=\"24\" height=\"1.5\" fill=\"#c9a35a\"/><rect x=\"10\" y=\"68\" width=\"46\" height=\"10\" fill=\"#c2789b\"/><rect x=\"10\" y=\"73\" width=\"46\" height=\"5\" fill=\"#a85a80\"/><rect x=\"22\" y=\"71\" width=\"22\" height=\"1.3\" fill=\"#efe3d0\"/><g transform=\"translate(32,68) scale(-0.95,0.95) translate(-267.5,-122)\"><path d=\"M276,106 L296,92 L294,104 Z\" fill=\"#2a2030\"/><ellipse cx=\"268\" cy=\"104\" rx=\"15\" ry=\"10\" fill=\"#2a2030\" transform=\"rotate(-15 268 104)\"/><path d=\"M258,100 Q272,96 284,104 Q272,108 260,106 Z\" fill=\"#3d3045\"/><g stroke=\"#4a3b55\" stroke-width=\"0.6\" fill=\"none\"><path d=\"M266,101 q6,2 12,6\"/><path d=\"M263,103 q6,2 12,5\"/></g><circle cx=\"254\" cy=\"92\" r=\"7\" fill=\"#2a2030\"/><path d=\"M248,90 L239,94 L248,95 Z\" fill=\"#6f6676\"/><circle cx=\"252\" cy=\"90.5\" r=\"1.4\" fill=\"#e4a3bf\"/><circle cx=\"251.6\" cy=\"90.1\" r=\"0.5\" fill=\"#fff\"/><g stroke=\"#6f6676\" stroke-width=\"1.1\" stroke-linecap=\"round\"><path d=\"M265,113 L264,122 M270,113 L271,122 M262,122 h4 M269,122 h4\"/></g></g><g fill=\"none\" stroke=\"#c9a35a\" stroke-width=\"1.1\" stroke-linecap=\"round\"><circle cx=\"58\" cy=\"43\" r=\"2.4\"/><path d=\"M58,45.4 V54 M58,51 h2.5 M58,53.5 h2\"/></g></svg>",
  "craneo-vela":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 90\"><ellipse cx=\"32\" cy=\"68\" rx=\"18\" ry=\"16\" fill=\"#e8dcc6\"/><path d=\"M44,58 Q52,70 44,82\" fill=\"none\" stroke=\"#d0c2a6\" stroke-width=\"3\"/><rect x=\"22\" y=\"76\" width=\"20\" height=\"14\" rx=\"3\" fill=\"#e8dcc6\"/><ellipse cx=\"25\" cy=\"69\" rx=\"5\" ry=\"4.5\" fill=\"#2a1f2a\"/><ellipse cx=\"39\" cy=\"69\" rx=\"5\" ry=\"4.5\" fill=\"#2a1f2a\"/><path d=\"M32,74 l-2.5,5 h5 Z\" fill=\"#2a1f2a\"/><g stroke=\"#b8a88a\" stroke-width=\"0.7\"><line x1=\"26\" y1=\"82\" x2=\"26\" y2=\"89\"/><line x1=\"30\" y1=\"82\" x2=\"30\" y2=\"89\"/><line x1=\"34\" y1=\"82\" x2=\"34\" y2=\"89\"/><line x1=\"38\" y1=\"82\" x2=\"38\" y2=\"89\"/><line x1=\"23\" y1=\"82\" x2=\"41\" y2=\"82\"/></g><rect x=\"28\" y=\"30\" width=\"8\" height=\"24\" fill=\"#efe3d0\"/><rect x=\"33\" y=\"30\" width=\"3\" height=\"24\" fill=\"#d8cab0\"/><path d=\"M28,32 q-1,6 1,8 q1,-3 0,-8 Z M36,31 q2,8 0,12 q-1,-5 0,-12 Z M30,53 q-6,1 -8,6 q4,-1 8,-4 Z\" fill=\"#efe3d0\"/><line x1=\"32\" y1=\"30\" x2=\"32\" y2=\"27\" stroke=\"#2a1f2a\" stroke-width=\"0.8\"/><path d=\"M32,15 q5,7 0,12 q-5,-5 0,-12 Z\" fill=\"#f0d9a0\"/><path d=\"M32,20 q2,3 0,6 q-2,-3 0,-6 Z\" fill=\"#fff\" fill-opacity=\"0.85\"/></svg>",
  "lamina-mariposa":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 90\"><path d=\"M14,90 L18,84 H46 L50,90 Z\" fill=\"#3e2a20\"/><rect x=\"10\" y=\"22\" width=\"44\" height=\"64\" rx=\"1\" fill=\"#5a3d2f\" transform=\"rotate(-4 32 54)\"/><g transform=\"rotate(-4 32 54)\"><rect x=\"12\" y=\"24\" width=\"40\" height=\"60\" fill=\"#8a6248\"/><rect x=\"15\" y=\"27\" width=\"34\" height=\"54\" fill=\"#efe3d0\"/><path d=\"M32,50 C22,36 14,40 18,50 C20,54 28,53 32,52 Z\" fill=\"#6e8a69\"/><path d=\"M32,50 C42,36 50,40 46,50 C44,54 36,53 32,52 Z\" fill=\"#6e8a69\"/><path d=\"M32,52 C24,54 20,62 26,64 C29,64 31,58 32,54 Z\" fill=\"#6b3a5e\"/><path d=\"M32,52 C40,54 44,62 38,64 C35,64 33,58 32,54 Z\" fill=\"#6b3a5e\"/><circle cx=\"22\" cy=\"46\" r=\"2\" fill=\"#e4a3bf\"/><circle cx=\"42\" cy=\"46\" r=\"2\" fill=\"#e4a3bf\"/><path d=\"M19,44 q3,-3 6,-1 M45,44 q-3,-3 -6,-1\" fill=\"none\" stroke=\"#4f6e5e\" stroke-width=\"0.6\"/><rect x=\"31.2\" y=\"45\" width=\"1.6\" height=\"14\" rx=\"0.8\" fill=\"#2a1f2a\"/><path d=\"M31.5,45 q-3,-5 -6,-6 M32.5,45 q3,-5 6,-6\" fill=\"none\" stroke=\"#2a1f2a\" stroke-width=\"0.5\"/><line x1=\"32\" y1=\"40\" x2=\"32\" y2=\"47\" stroke=\"#c9a35a\" stroke-width=\"0.8\"/><circle cx=\"32\" cy=\"40\" r=\"1\" fill=\"#c9a35a\"/><rect x=\"23\" y=\"71\" width=\"18\" height=\"5\" fill=\"#fff\" stroke=\"#c9b99a\" stroke-width=\"0.4\"/><line x1=\"25\" y1=\"73.5\" x2=\"39\" y2=\"73.5\" stroke=\"#6b3a5e\" stroke-width=\"0.5\"/></g></svg>"
};
function ilus(nombre, clase, ancho, alto) {
  const s = el('span', { class:clase || '', 'aria-hidden':'true' });
  s.innerHTML = ILUS[nombre];   // dibujo fijo de la app, nunca texto del usuario
  const svg = s.firstChild; if (ancho) svg.setAttribute('width', ancho); if (alto) svg.setAttribute('height', alto);
  return s;
}
const esGabinete = () => true;   // el gabinete es la única estética; sus modos y colores se eligen en Apariencia
const ACENTOS = {
  rosa:{ nombre:'Rosa', oscuro:['#E89BB0', '#B07AA1'], claro:['#B4517A', '#E8C3D3'] },
  salvia:{ nombre:'Salvia', oscuro:['#9FC28A', '#6F8A5E'], claro:['#4F7340', '#C9DBBE'] },
  lavanda:{ nombre:'Lavanda', oscuro:['#B9A2DE', '#8E7BB8'], claro:['#6A4F9C', '#D6CBEA'] },
  oro:{ nombre:'Oro', oscuro:['#D9BC7A', '#A8864A'], claro:['#8E6B2A', '#E6D3A6'] },
  coral:{ nombre:'Coral', oscuro:['#F0A38A', '#C07A62'], claro:['#A8492B', '#F0C9B9'] }
};
const MADERAS = {
  nogal:{ nombre:'Nogal', fondo:'#3A2A22', madera:'#6B4836', borde:'#8A5E46', sombra:'#5E3F30', cajon:'#2E211B', repisa:'#5A3E2E', repisaSombra:'#4A3226' },
  roble:{ nombre:'Roble', fondo:'#7A5440', madera:'#B88A66', borde:'#C99B76', sombra:'#A57A58', cajon:'#5A3E2E', repisa:'#9A6B4F', repisaSombra:'#7A5440' },
  ebano:{ nombre:'Ébano', fondo:'#151012', madera:'#2E2426', borde:'#4A3A3C', sombra:'#231B1D', cajon:'#0E0B0C', repisa:'#2A2124', repisaSombra:'#151012' }
};
const modoBiblioteca = () => temaActual() === 'oscuro' ? 'oscuro' : 'claro';
function aplicarApariencia() {
  const modo = modoBiblioteca(), b = document.body.style;
  const [fuerte, suave] = (ACENTOS[ajustes.acento] || ACENTOS.rosa)[modo];
  const m = MADERAS[ajustes.madera] || MADERAS.nogal;
  document.documentElement.dataset.modo = modo;
  b.setProperty('--acento', fuerte); b.setProperty('--acento-suave', suave); b.setProperty('--sobre-acento', modo === 'claro' ? '#FBF6EC' : '#2B2130');
  [['--madera-fondo', m.fondo], ['--madera', m.madera], ['--madera-borde', m.borde], ['--madera-sombra', m.sombra], ['--madera-cajon', m.cajon], ['--repisa', m.repisa], ['--repisa-sombra', m.repisaSombra]]
    .forEach(([k, v]) => b.setProperty(k, v));
  document.documentElement.style.background = modo === 'claro' ? '#E8DCC5' : '#211826';
}
/* Cuántos adornos del gabinete se ven entre los libros */
const adornosCada = () => ajustes.adornos === 'ninguno' ? 0 : ajustes.adornos === 'algunos' ? 14 : 7;
/* objetos de 64x90 con la base abajo, para las repisas */
const CURIOSIDADES = ['vela', 'helecho', 'cristales', 'frasco-escarabajo', 'cuervo', 'campana-rosa', 'craneo-pajaro', 'planta-colgante', 'mariposa', 'frasco-polilla', 'cuervo-llave', 'campana', 'craneo-vela', 'lamina-mariposa', 'gato'];
function curiosidad(i) {
  const caja = el('div', { class:'abanico' }); caja.append(ilus(CURIOSIDADES[(i + 1) % CURIOSIDADES.length]).firstChild);
  return el('div', { class:'tarjeta curiosidad', 'aria-hidden':'true' }, caja);
}
/* Intercala objetos del gabinete entre los libros: uno cada 7, en posiciones que no dependen del orden */
function conCuriosidades(tarjetas) {
  const cada = adornosCada();
  if (!cada || seleccionando || tarjetas.length < 4) return tarjetas;
  const salida = []; let n = 0;
  tarjetas.forEach((t, i) => { salida.push(t); if (i % cada === 2) salida.push(curiosidad(n++)); });
  return salida;
}
function hashTexto(t) { let h = 0; for (const ch of t || '') h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; }

function abanico(portadas, titulo, insignia, claseInsignia) {
  const caja = el('div', { class:'abanico' });
  portadas.slice(0, 3).forEach((src, i) => { const t = tapa(src, i === 0 ? titulo : ''); t.classList.add('c' + i); caja.append(t); });
  if (insignia) caja.append(el('span', { class:'insignia ' + claseInsignia, text:insignia }));
  return caja;
}

function tarjetaLibro(l, enSaga) {
  const detalle = enSaga ? (l.num != null ? 'Tomo ' + l.num : (l.autor || '')) : (l.autor || '');
  const t = el('div', { class:'tarjeta' + (seleccion.includes(l.id) ? ' elegido' : ''), onclick:() => seleccionando ? alternar([l.id]) : abrirLibro(l) },
    abanico([portadaDe(l)], l.titulo, ESTADOS[l.estado], COLOR_ESTADO[l.estado]),
    el('div', { class:'nombre', text:l.titulo }),
    el('div', { class:'detalle', text:detalle || ' ' }),
    el('button', { class:'mas', 'aria-label':'Detalles de ' + l.titulo, text:'⋯', onclick:e => { e.stopPropagation(); fichaLibro(l); } }));
  if (librosEnEquipo.has(l.id)) t.append(iconoEnEquipo());
  if (l.estado === 'leyendo' && l.pct != null) {
    const b = el('div', { class:'barrita' }, el('div')); b.firstChild.style.width = Math.round(l.pct) + '%'; t.insertBefore(b, t.lastChild);
  }
  return t;
}

function tarjetaSaga(it) {
  const tomos = tomosDeSaga(it.saga);
  const total = tomos.length, leidos = tomos.filter(t => t.estado === 'leido').length;
  const ids = tomos.map(t => t.id);
  const todos = ids.every(id => seleccion.includes(id));
  // la primera portada es la elegida para la saga; detrás, las de otros tomos
  const principal = portadaSaga(it.saga, tomos);
  const otras = tomos.map(portadaDe).filter(p => p && p !== principal);
  const portadas = [principal, ...otras, null, null].slice(0, Math.min(3, total));
  const actual = tomos.filter(t => t.estado === 'leyendo').sort((a, b) => b.ultimoLeido - a.ultimoLeido)[0];
  const detalle = actual ? 'Vas en el tomo ' + (actual.num ?? '?') : leidos === total ? 'Saga terminada' : leidos + ' de ' + total + ' leídos';
  return el('div', { class:'tarjeta esSaga' + (seleccionando && todos ? ' elegido' : ''), onclick:() => seleccionando ? alternar(ids) : abrirSaga(it.saga) },
    abanico(portadas, it.saga, total + (total === 1 ? ' tomo' : ' tomos'), actual ? 't-verde' : leidos === total ? 't-lila' : 't-naranja'),
    el('div', { class:'nombre', text:it.saga }),
    el('div', { class:'detalle', text:detalle }));
}

function abrirSaga(nombre) {
  sagaAbierta = nombre;
  $('biblioteca').classList.add('oculto'); $('vistaCajon').classList.add('oculto'); $('vistaSaga').classList.remove('oculto');
  pintarSaga(); window.scrollTo(0, 0);
}
function pintarSaga() {
  const tomos = tomosDeSaga(sagaAbierta);
  if (!tomos.length) { cerrarSaga(); return; }
  $('nombreSaga').textContent = tomos[0].saga;
  $('tomos').replaceChildren(...tomos.map(l => tarjetaLibro(l, true)));
}
function cerrarSaga() { sagaAbierta = null; $('vistaSaga').classList.add('oculto'); if (cajonAbierto != null) { $('vistaCajon').classList.remove('oculto'); pintarCajon(); } else $('biblioteca').classList.remove('oculto'); pintar(); }
$('salirSaga').onclick = cerrarSaga;
$('portadaSaga').onclick = () => fichaSaga(sagaAbierta);
$('buscar').oninput = e => pintar(e);
document.querySelectorAll('#pestanas button').forEach(b => b.onclick = () => { pestana = b.dataset.p; guardarLocal('pestana', pestana); pintar(); window.scrollTo({ top: $('pestanas').offsetTop - 80 }); });
$('orden').onchange = () => { guardarLocal('orden', $('orden').value); pintar(); };

/* ---------- Seleccionar varios libros y agruparlos en una saga ---------- */
let seleccionando = false, seleccion = [];
function modoSeleccion(activo) {
  seleccionando = activo; seleccion = [];
  document.body.classList.toggle('modoSel', activo);
  $('seleccionar').classList.toggle('activo', activo); $('seleccionar').setAttribute('aria-label', activo ? 'Terminar selección' : 'Seleccionar libros');
  actualizarBarraSel(); pintar();
}
function alternar(ids) {
  const todos = ids.every(id => seleccion.includes(id));
  if (todos) seleccion = seleccion.filter(id => !ids.includes(id));
  else ids.forEach(id => { if (!seleccion.includes(id)) seleccion.push(id); });
  actualizarBarraSel(); pintar();
}
function actualizarBarraSel() {
  $('barraSel').classList.toggle('oculto', !seleccionando);
  $('cuentaSel').textContent = seleccion.length ? seleccion.length + (seleccion.length === 1 ? ' libro' : ' libros') : 'Elige libros';
}
$('seleccionar').onclick = () => modoSeleccion(!seleccionando);
$('cancelarSel').onclick = () => modoSeleccion(false);
$('agruparSel').onclick = () => {
  if (!seleccion.length) return;
  const elegidos = seleccion.map(id => libros.get(id)).filter(Boolean);
  const sagaComun = elegidos.find(l => l.saga)?.saga || '';
  const iSaga = el('input', { type:'text', value:sagaComun, placeholder:'Nombre de la saga', list:'listaSagas2' });
  const lista = el('datalist', { id:'listaSagas2' }, ...[...new Set([...libros.values()].map(x => x.saga).filter(Boolean))].map(s => el('option', { value:s })));
  const nums = elegidos.map((l, i) => el('input', { type:'number', step:'0.5', min:'0', value: l.saga && l.saga === sagaComun && l.num != null ? l.num : i + 1 }));
  abrirHoja('Agrupar en saga',
    el('div', { class:'campo' }, el('label', { text:'Saga' }), iSaga), lista,
    el('p', { style:'font-size:13px;color:var(--suave);margin:4px 0 8px', text:'Revisa el número de cada tomo:' }),
    ...elegidos.map((l, i) => el('div', { class:'filaTomo' }, el('span', { text:l.titulo }), nums[i])),
    el('div', { class:'acciones' },
      el('button', { text:'Quitar de su saga', onclick:async () => {
        for (const l of elegidos) { l.saga = ''; l.num = null; ['saga','num'].forEach(k => l.editados.includes(k) || l.editados.push(k)); await cambioUsuario(l); }
        cerrarHoja(); modoSeleccion(false);
      } }),
      el('button', { class:'principal', text:'Guardar', onclick:async () => {
        const nombre = iSaga.value.trim(); if (!nombre) { iSaga.focus(); return; }
        for (const [i, l] of elegidos.entries()) {
          l.saga = nombre; l.num = nums[i].value === '' ? null : parseFloat(nums[i].value);
          ['saga','num'].forEach(k => l.editados.includes(k) || l.editados.push(k));
          await cambioUsuario(l);
        }
        cerrarHoja(); modoSeleccion(false);
      } })));
};
