/* ====================================================================
   Cita como imagen: una tarjeta con la estética del gabinete para Instagram
   ==================================================================== */
const FONDOS_CITA = {
  ciruela:{ nombre:'Ciruela', bg:'#2B2130', luz:'#3B2A42', texto:'#EADFCF', oro:'#C2A66B', suave:'#C9B3C4' },
  pergamino:{ nombre:'Pergamino', bg:'#E3D5BF', luz:'#F2E8D6', texto:'#2B2130', oro:'#8E6B3A', suave:'#6E3B5C' },
  salvia:{ nombre:'Salvia', bg:'#233023', luz:'#33452F', texto:'#EADFCF', oro:'#C2A66B', suave:'#B8C7A9' },
  noche:{ nombre:'Noche', bg:'#161219', luz:'#2A2030', texto:'#EADFCF', oro:'#C2A66B', suave:'#E89BB0' }
};
const FORMATOS_CITA = { post:[1080, 1350, 'Post'], historia:[1080, 1920, 'Historia'], cuadrado:[1080, 1080, 'Cuadrado'] };
const ADORNOS_CITA = [['vela', 'Vela'], ['cuervo', 'Cuervo'], ['craneo-vela', 'Cráneo'], ['frasco-polilla', 'Polilla'], ['helecho', 'Helecho'], ['lamina-mariposa', 'Mariposa'], ['gato', 'Gato'], ['', 'Ninguno']];
let opcionesCita = Object.assign({ estilo:'gabinete', fondo:'ciruela', formato:'post', adorno:'vela', portada:true }, leerLocal('opcionesCita') || {});
const ESTILOS_CITA = [['gabinete', 'Gabinete'], ['eink', 'Página e-ink']];

const cargarImagen = (src, cors) => new Promise(res => {
  const i = new Image(); if (cors) i.crossOrigin = 'anonymous';
  i.onload = () => res(i); i.onerror = () => res(null); i.src = src;
});
function svgComoImagen(svg, ancho, alto) {
  if (!svg) return Promise.resolve(null);
  if (!/xmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  svg = svg.replace('<svg', '<svg width="' + ancho + '" height="' + alto + '"');
  return cargarImagen('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
}
function partirLineas(c, texto, ancho) {
  const lineas = [];
  for (const parrafo of texto.split(/\n+/)) {
    let linea = '';
    for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
      const prueba = linea ? linea + ' ' + palabra : palabra;
      if (c.measureText(prueba).width > ancho && linea) { lineas.push(linea); linea = palabra; } else linea = prueba;
    }
    if (linea) lineas.push(linea);
  }
  return lineas;
}
function rombo(c, x, y, r, color) { c.fillStyle = color; c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.fill(); }
function estrellita(c, x, y, r, color) {
  c.fillStyle = color; c.beginPath(); c.moveTo(x, y - r);
  c.quadraticCurveTo(x + r * 0.15, y - r * 0.15, x + r, y); c.quadraticCurveTo(x + r * 0.15, y + r * 0.15, x, y + r);
  c.quadraticCurveTo(x - r * 0.15, y + r * 0.15, x - r, y); c.quadraticCurveTo(x - r * 0.15, y - r * 0.15, x, y - r); c.fill();
}
async function dibujarCita(cv, d) {
  if (d.estilo === 'eink') return dibujarCitaEink(cv, d);
  const [W, H] = FORMATOS_CITA[d.formato]; cv.width = W; cv.height = H;
  const c = cv.getContext('2d'), P = FONDOS_CITA[d.fondo];
  await Promise.all(['italic 500 60px "Cormorant Garamond"', '600 40px "Cormorant Garamond"', 'italic 600 40px "Cormorant Garamond"'].map(f => document.fonts.load(f))).catch(() => {});
  const serif = '"Cormorant Garamond", Georgia, serif';
  // fondo con una luz suave al centro
  const luz = c.createRadialGradient(W / 2, H * 0.42, 40, W / 2, H * 0.45, Math.max(W, H) * 0.7);
  luz.addColorStop(0, P.luz); luz.addColorStop(1, P.bg);
  c.fillStyle = luz; c.fillRect(0, 0, W, H);
  // marco doble dorado con rombos en las esquinas
  c.strokeStyle = P.oro; c.lineWidth = 3; c.strokeRect(44, 44, W - 88, H - 88);
  c.lineWidth = 1.2; c.strokeRect(60, 60, W - 120, H - 120);
  [[44, 44], [W - 44, 44], [44, H - 44], [W - 44, H - 44]].forEach(([x, y]) => rombo(c, x, y, 11, P.oro));
  // arabescos arriba, como en el título de la app
  const floreo = document.querySelector('.cabecera .floreo svg');
  const imgFloreo = floreo ? await svgComoImagen(new XMLSerializer().serializeToString(floreo), 168, 84) : null;
  const yFloreo = d.formato === 'historia' ? 170 : 118;
  if (imgFloreo) {
    c.drawImage(imgFloreo, W / 2 - 168 - 26, yFloreo, 168, 84);
    c.save(); c.translate(W / 2 + 168 + 26, yFloreo); c.scale(-1, 1); c.drawImage(imgFloreo, 0, 0, 168, 84); c.restore();
  }
  estrellita(c, W / 2, yFloreo + 40, 16, P.oro);

  // pie: adorno, portada, título y autor
  const adorno = d.adorno ? await svgComoImagen(ILUS[d.adorno], 150, 210) : null;
  const portada = d.portada && d.src ? await cargarImagen(d.src, !/^data:/.test(d.src)) : null;
  const yTitulo = H - (d.formato === 'historia' ? 250 : 170);
  let yFinTexto = yTitulo - 80;
  if (portada) {
    const ph = d.formato === 'cuadrado' ? 150 : 210, pw = Math.round(ph * portada.width / portada.height);
    const py = yTitulo - 70 - ph;
    c.save(); c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 18; c.shadowOffsetY = 6;
    c.drawImage(portada, W / 2 - pw / 2, py, pw, ph); c.restore();
    c.strokeStyle = P.oro; c.lineWidth = 2; c.strokeRect(W / 2 - pw / 2 - 6, py - 6, pw + 12, ph + 12);
    yFinTexto = py - 56;
  } else {
    c.strokeStyle = P.oro; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(W / 2 - 150, yTitulo - 78); c.lineTo(W / 2 - 22, yTitulo - 78); c.moveTo(W / 2 + 22, yTitulo - 78); c.lineTo(W / 2 + 150, yTitulo - 78); c.stroke();
    rombo(c, W / 2, yTitulo - 78, 7, P.oro);
    yFinTexto = yTitulo - 120;
  }
  if (adorno) { c.drawImage(adorno, 74, H - 74 - 210, 150, 210); c.save(); c.translate(W - 74, H - 74 - 210); c.scale(-1, 1); c.drawImage(adorno, 0, 0, 150, 210); c.restore(); }
  c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  let tam = 46;
  c.font = '600 ' + tam + 'px ' + serif; c.letterSpacing = '4px';
  const titulo = (d.titulo || '').toUpperCase();
  while (c.measureText(titulo).width > W - 460 && tam > 26) { tam -= 2; c.font = '600 ' + tam + 'px ' + serif; }
  c.fillStyle = P.oro; c.fillText(titulo, W / 2, yTitulo);
  c.letterSpacing = '0px';
  if (d.autor) { c.font = 'italic 500 34px ' + serif; c.fillStyle = P.suave; c.fillText(d.autor, W / 2, yTitulo + 48); }

  // la cita, con la letra más grande que quepa
  const yIni = yFloreo + 150, alto = yFinTexto - yIni, ancho = W - 300;
  let fs = 68, lineas, interl;
  const texto = '“' + d.texto.trim().replace(/^["“”«]+|["“”»]+$/g, '') + '”';
  for (;;) {
    c.font = 'italic 500 ' + fs + 'px ' + serif; interl = fs * 1.32;
    lineas = partirLineas(c, texto, ancho);
    if (lineas.length * interl <= alto || fs <= 30) break;
    fs -= 2;
  }
  const maxLineas = Math.max(1, Math.floor(alto / interl));
  if (lineas.length > maxLineas) { lineas = lineas.slice(0, maxLineas); lineas[maxLineas - 1] = lineas[maxLineas - 1].replace(/\s*\S*$/, '') + '…”'; }
  const y0 = yIni + (alto - lineas.length * interl) / 2 + fs;
  c.fillStyle = P.texto;
  lineas.forEach((ln, i) => c.fillText(ln, W / 2, y0 + i * interl));
}
function crearImagenCita(texto, l, estilo) {
  if (!texto) return;
  const d = Object.assign({}, opcionesCita, { texto, titulo:l ? l.titulo : '', autor:l ? l.autor : '', src:l ? portadaDe(l) : null, pct:l && l.pct != null ? l.pct : null });
  if (estilo) d.estilo = estilo;
  const cv = el('canvas', { class:'vistaCita', role:'img', 'aria-label':'Vista previa de la imagen' });
  let pend = null;
  const soloGabinete = [];
  const verCampos = () => soloGabinete.forEach(x => x.classList.toggle('oculto', d.estilo === 'eink'));
  const redibujar = () => { verCampos(); clearTimeout(pend); pend = setTimeout(() => dibujarCita(cv, d), 60); guardarLocal('opcionesCita', { estilo:d.estilo, fondo:d.fondo, formato:d.formato, adorno:d.adorno, portada:d.portada }); };
  const grupo = (campo, opciones) => {
    const caja = el('div', { class:'opciones' });
    const pintarG = () => caja.replaceChildren(...opciones.map(([v, t]) => el('button', { class: d[campo] === v ? 'activo' : '', text:t, onclick:() => { d[campo] = v; pintarG(); redibujar(); } })));
    pintarG(); return caja;
  };
  const area = el('textarea', { rows:'3', class:'areaCita', 'aria-label':'Texto de la cita' }); area.value = texto;
  // idioma: la cita original o traducida (posteas en español aunque leas en inglés)
  const { de, a } = idiomasCita(l);
  let original = texto, idioma = 'original';
  const avisoTrad = el('p', { class:'notaEstad' });
  const grupoIdioma = el('div', { class:'opciones' });
  const pintarIdioma = () => grupoIdioma.replaceChildren(...[['original', 'Original (' + IDIOMAS[de].toLowerCase() + ')'], ['traducida', IDIOMAS[a]]]
    .map(([v, t]) => el('button', { class:idioma === v ? 'activo' : '', 'aria-pressed':idioma === v ? 'true' : 'false', text:t, onclick:() => cambiarIdioma(v) })));
  const cambiarIdioma = async (v) => {
    if (v === idioma) return;
    idioma = v; pintarIdioma(); guardarLocal('idiomaCita', v);
    if (v === 'original') { area.value = original; d.texto = original; avisoTrad.textContent = ''; redibujar(); return; }
    avisoTrad.textContent = 'Traduciendo…';
    try {
      const t = await traducirLargo(original, de, a);
      if (idioma !== 'traducida') return;
      area.value = t; d.texto = t; redibujar();
      avisoTrad.textContent = 'Traducción automática: revísala y corrígela en el texto de abajo si hace falta.';
    } catch { idioma = 'original'; pintarIdioma(); avisoTrad.textContent = 'No se pudo traducir ahora. Revisa la conexión e inténtalo de nuevo.'; }
  };
  pintarIdioma();
  area.oninput = () => { d.texto = area.value; if (idioma === 'original') original = area.value; redibujar(); };
  const conPortada = el('input', { type:'checkbox' }); conPortada.checked = d.portada;
  conPortada.onchange = () => { d.portada = conPortada.checked; redibujar(); };
  const aviso = el('p', { class:'notaEstad' });
  const archivo = () => new Promise(res => cv.toBlob(b => res(b && new File([b], 'cita-' + (d.titulo || 'libro').replace(/[^\w]+/g, '-').toLowerCase() + '.png', { type:'image/png' })), 'image/png'));
  soloGabinete.push(
    el('div', { class:'campo' }, el('label', { text:'Fondo' }), grupo('fondo', Object.entries(FONDOS_CITA).map(([k, v]) => [k, v.nombre]))),
    el('div', { class:'campo' }, el('label', { text:'Adorno' }), grupo('adorno', ADORNOS_CITA)),
    el('label', { class:'check' }, conPortada, 'Mostrar la portada'));
  verCampos();
  abrirHoja('Imagen para compartir',
    cv,
    el('div', { class:'campo' }, el('label', { text:'Estilo' }), grupo('estilo', ESTILOS_CITA)),
    el('div', { class:'campo' }, el('label', { text:'Idioma' }), grupoIdioma, avisoTrad),
    el('div', { class:'campo' }, el('label', { text:'Formato' }), grupo('formato', Object.entries(FORMATOS_CITA).map(([k, v]) => [k, v[2]]))),
    ...soloGabinete,
    el('div', { class:'campo' }, el('label', { text:'Texto (puedes acortarlo)' }), area),
    aviso,
    el('div', { class:'acciones' },
      el('button', { text:'Descargar', onclick:async () => {
        const f = await archivo(); if (!f) { aviso.textContent = 'No se pudo crear la imagen.'; return; }
        const a = el('a', { href:URL.createObjectURL(f), download:f.name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      } }),
      el('button', { class:'principal', text:'Compartir', onclick:async () => {
        const f = await archivo(); if (!f) { aviso.textContent = 'No se pudo crear la imagen.'; return; }
        if (navigator.canShare && navigator.canShare({ files:[f] })) { try { await navigator.share({ files:[f] }); } catch {} }
        else aviso.textContent = 'Este navegador no permite compartir directo: usa Descargar y súbela desde tu galería.';
      } })));
  dibujarCita(cv, d);
  if (leerLocal('idiomaCita') === 'traducida') cambiarIdioma('traducida');   // recuerda si la última vez la tradujiste
}

/* ====================================================================
   Estilo e-ink para compartir: cita, página, subrayados y "leyendo ahora".
   Imágenes que parecen la pantalla de un lector de tinta electrónica, sin marca.
   ==================================================================== */
const EINK = { papel:'#F2F1EC', calido:'#EEE7D9', tinta:'#1C1C1A', gris:'#55554F', linea:'#C9C8C1', marca:'#CFCEC6', marcaCalida:'#DCD2BE', autor:'#3A3A36' };
const SERIF_EINK = '"LiterataEink", Georgia, serif', SANS_EINK = '"Nunito Sans", system-ui, sans-serif';
let letraEinkLista = null;
/* Literata se carga con nombre propio, para no chocar con la versión recortada que usan los botones de letra */
function cargarLetraEink() {
  if (!letraEinkLista) letraEinkLista = (async () => {
    try {
      const css = await (await fetch('https://fonts.googleapis.com/css2?family=Literata:ital,opsz,wght@0,7..72,400;0,7..72,600;1,7..72,400&display=swap')).text();
      const caras = [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map(m => m[1]);
      await Promise.all(caras.map(c => {
        const url = /url\(([^)]+)\)/.exec(c); if (!url) return null;
        const estilo = /font-style:\s*(\w+)/.exec(c), peso = /font-weight:\s*([\d ]+)/.exec(c), rango = /unicode-range:\s*([^;]+)/.exec(c);
        const desc = { style:estilo ? estilo[1] : 'normal', weight:peso ? peso[1].trim() : '400' };
        if (rango) desc.unicodeRange = rango[1].trim();
        const f = new FontFace('LiterataEink', 'url(' + url[1] + ')', desc);
        document.fonts.add(f); return f.load().catch(() => null);
      }));
    } catch {}
    await Promise.all(['400 20px "Nunito Sans"', '600 20px "Nunito Sans"'].map(f => document.fonts.load(f))).catch(() => {});
  })();
  return letraEinkLista;
}
function recortar(c, texto, ancho) {
  texto = texto || '';
  if (c.measureText(texto).width <= ancho) return texto;
  while (texto.length > 1 && c.measureText(texto + '…').width > ancho) texto = texto.slice(0, -1);
  return texto.trimEnd() + '…';
}
/* Reparte un texto en líneas. marcas: rangos [ini, fin) de caracteres que van subrayados */
function maquetar(c, texto, ancho, marcas) {
  const lineas = [], sp = c.measureText(' ').width;
  let pos = 0;
  texto.split('\n').forEach(parrafo => {
    const re = /\S+/g; let m, linea = [], w = 0, primera = true;
    while ((m = re.exec(parrafo))) {
      const p = { t:m[0], ini:pos + m.index, fin:pos + m.index + m[0].length };
      p.w = c.measureText(p.t).width;
      p.marca = (marcas || []).some(([a, b]) => p.ini < b && p.fin > a);
      if (linea.length && w + sp + p.w > ancho) { lineas.push({ palabras:linea, w, ultima:false, nuevo:primera }); primera = false; linea = []; w = 0; }
      w += (linea.length ? sp : 0) + p.w; linea.push(p);
    }
    if (linea.length) lineas.push({ palabras:linea, w, ultima:true, nuevo:primera });
    pos += parrafo.length + 1;
  });
  return lineas;
}
const altoTexto = (lineas, interl) => lineas.reduce((h, ln, i) => h + interl + (ln.nuevo && i ? interl * 0.35 : 0), 0);
/* Dibuja las líneas justificadas, con el subrayado gris detrás de las palabras marcadas */
function pintarLineas(c, lineas, x, y, ancho, fs, interl, colorMarca, alinear) {
  const centrar = alinear === 'centro', justificar = !alinear || alinear === 'justificar';
  const sp = c.measureText(' ').width;
  c.textAlign = 'left';
  lineas.forEach((ln, i) => {
    if (ln.nuevo && i) y += interl * 0.35;
    const n = ln.palabras.length;
    const hueco = justificar && !ln.ultima && n > 1 ? (ancho - ln.palabras.reduce((s, p) => s + p.w, 0)) / (n - 1) : sp;
    let px = centrar ? x + (ancho - ln.w) / 2 : x;
    const base = y + fs;
    ln.palabras.forEach((p, k) => {
      if (p.marca) {
        const sigue = k < n - 1 && ln.palabras[k + 1].marca;
        c.fillStyle = colorMarca; c.fillRect(px - 2, base - fs * 0.86, p.w + (sigue ? hueco : 0) + 4, fs * 1.16);
      }
      px += p.w + hueco;
    });
    px = centrar ? x + (ancho - ln.w) / 2 : x;
    c.fillStyle = EINK.tinta;
    ln.palabras.forEach(p => { c.fillText(p.t, px, base); px += p.w + hueco; });
    y += interl;
  });
  return y;
}
/* Busca la letra más grande con la que el texto cabe; si ni así cabe, lo corta con "…" */
function ajustarTexto(c, texto, ancho, alto, marcas, fsMax, fsMin, peso) {
  let fs = fsMax, lineas, interl;
  for (;;) {
    c.font = (peso || '400') + ' ' + fs + 'px ' + SERIF_EINK; interl = fs * 1.6;
    lineas = maquetar(c, texto, ancho, marcas);
    if (altoTexto(lineas, interl) <= alto || fs <= fsMin) break;
    fs -= 2;
  }
  let cortado = false;
  while (lineas.length > 1 && altoTexto(lineas, interl) > alto) { lineas.pop(); cortado = true; }
  if (cortado) {
    const u = lineas[lineas.length - 1]; u.ultima = true;
    const ult = u.palabras[u.palabras.length - 1]; ult.t += '…'; ult.w = c.measureText(ult.t).width;
  }
  return { lineas, fs, interl };
}
function barraProgreso(c, x, y, ancho, alto, pct) {
  c.fillStyle = EINK.linea; c.fillRect(x, y, ancho, alto);
  c.fillStyle = EINK.tinta; c.fillRect(x, y, ancho * Math.max(0, Math.min(100, pct || 0)) / 100, alto);
}
function lineaInfo(c, izq, der, x, y, ancho, tam) {
  c.font = '400 ' + (tam || 26) + 'px ' + SANS_EINK; c.fillStyle = EINK.gris;
  c.textAlign = 'right'; c.fillText(der || '', x + ancho, y);
  const wDer = der ? c.measureText(der).width + 30 : 0;
  c.textAlign = 'left'; c.fillText(recortar(c, izq, ancho - wDer), x, y);
}

/* Las tres pantallas verticales (1080 × 1920) */
async function dibujarPantalla(cv, tipo, d, op) {
  await cargarLetraEink();
  const W = 1080, H = 1920; cv.width = W; cv.height = H;
  const c = cv.getContext('2d'), marca = op.calido ? EINK.marcaCalida : EINK.marca;
  c.fillStyle = op.calido ? EINK.calido : EINK.papel; c.fillRect(0, 0, W, H);
  c.textBaseline = 'alphabetic';
  const X = 110, A = W - 2 * X, arriba = 150, abajo = H - (op.zonaIG ? 300 : 150);
  const pct = d.pct != null ? Math.round(d.pct) + ' %' : '';

  if (tipo === 'pagina') {
    c.font = '400 26px ' + SANS_EINK; c.fillStyle = EINK.gris; c.textAlign = 'center';
    c.fillText(recortar(c, d.titulo, A), W / 2, arriba + 26);
    barraProgreso(c, X, abajo - 54, A, 4, d.pct);
    lineaInfo(c, d.capitulo, pct, X, abajo, A);
    const yIni = arriba + 90, alto = abajo - 110 - yIni;
    const texto = d.textoPagina || 'No se pudo leer el texto de esta página.';
    const t = ajustarTexto(c, texto, A, alto, d.marcasPagina, 46, 30);
    pintarLineas(c, t.lineas, X, yIni + (alto - altoTexto(t.lineas, t.interl)) / 2, A, t.fs, t.interl, marca);
    return;
  }

  if (tipo === 'subrayados') {
    c.textAlign = 'left'; c.fillStyle = EINK.tinta; c.font = '600 64px ' + SERIF_EINK;
    c.fillText('Subrayados', X, arriba + 64);
    c.font = '400 28px ' + SANS_EINK; c.fillStyle = EINK.gris;
    c.fillText(recortar(c, [d.titulo, d.autor].filter(Boolean).join(' · '), A), X, arriba + 118);
    c.fillStyle = EINK.tinta; c.fillRect(X, arriba + 150, A, 2);
    const yIni = arriba + 210, alto = abajo - yIni;
    const subs = (d.subs || []).slice(0, 4);
    if (!subs.length) { c.font = 'italic 400 40px ' + SERIF_EINK; c.fillStyle = EINK.gris; c.fillText('Todavía no hay subrayados en este libro.', X, yIni + 40); return; }
    const meta = s => [s.pct != null ? s.pct + ' %' : '', s.nota ? 'Nota: ' + s.nota : ''].filter(Boolean).join(' · ') || 'Subrayado';
    // la letra baja hasta que caben todos; si no caben, cada cita se corta en menos líneas
    let fs = 42, bloques;
    const medir = (fsx, maxL) => {
      c.font = '400 ' + fsx + 'px ' + SERIF_EINK;
      return subs.map(s => {
        let lin = maquetar(c, '«' + s.texto.trim().replace(/\s+/g, ' ') + '»', A, []);
        if (lin.length > maxL) { lin = lin.slice(0, maxL); const u = lin[maxL - 1]; u.ultima = true; const p = u.palabras[u.palabras.length - 1]; p.t += '…'; p.w = c.measureText(p.t).width; }
        return { s, lin, h:lin.length * fsx * 1.55 + 16 + 30 };
      });
    };
    const total = bs => bs.reduce((h, b) => h + b.h, 0) + (bs.length - 1) * 96;
    for (let maxL = 8; ; ) {
      bloques = medir(fs, maxL);
      if (total(bloques) <= alto) break;
      if (fs > 32) fs -= 2; else if (maxL > 3) maxL--; else { while (bloques.length > 1 && total(bloques) > alto) bloques.pop(); break; }
    }
    let y = yIni;
    bloques.forEach((b, i) => {
      c.font = '400 ' + fs + 'px ' + SERIF_EINK;
      y = pintarLineas(c, b.lin, X, y, A, fs, fs * 1.55, marca);
      c.font = '400 26px ' + SANS_EINK; c.fillStyle = EINK.gris; c.textAlign = 'left';
      c.fillText(recortar(c, meta(b.s), A), X, y + 16 + 22);
      y += 16 + 30;
      if (i < bloques.length - 1) { c.fillStyle = EINK.linea; c.fillRect(X, y + 47, A, 1); y += 96; }
    });
    return;
  }

  // Leyendo ahora
  c.font = '600 28px ' + SANS_EINK; c.fillStyle = EINK.gris; c.textAlign = 'left'; c.letterSpacing = '4px';
  c.fillText('LEYENDO AHORA', X, arriba + 28); c.letterSpacing = '0px';
  c.fillStyle = EINK.tinta; c.fillRect(X, arriba + 54, A, 2);
  // abajo: progreso
  barraProgreso(c, X, abajo - 58, A, 8, d.pct);
  lineaInfo(c, pct ? pct.replace(' %', ' % leído') : '', d.resta ? 'Quedan ' + duracion(d.resta.libro) : '', X, abajo, A, 28);
  // título y autor
  c.font = '600 60px ' + SERIF_EINK;
  let tLineas = maquetar(c, d.titulo || '', A, []), tfs = 60;
  while (tLineas.length > 2 && tfs > 40) { tfs -= 4; c.font = '600 ' + tfs + 'px ' + SERIF_EINK; tLineas = maquetar(c, d.titulo || '', A, []); }
  tLineas = tLineas.slice(0, 2);
  const altoTitulo = tLineas.length * tfs * 1.2 + (d.autor ? 58 : 0);
  // portada en el espacio que queda
  const yCab = arriba + 110, hueco = abajo - 130 - yCab;
  const portada = d.src ? await cargarImagen(d.src, !/^data:/.test(d.src)) : null;
  let pw = 560, ph = Math.min(840, hueco - altoTitulo - 70);
  if (portada) { const r = portada.width / portada.height; pw = Math.min(560, ph * r); ph = pw / r; }
  const bloque = ph + 70 + altoTitulo, y0 = yCab + Math.max(0, (hueco - bloque) / 2);
  if (portada) {
    c.save(); if (!op.color) c.filter = 'grayscale(1) contrast(1.05)';
    c.drawImage(portada, W / 2 - pw / 2, y0, pw, ph); c.restore();
    c.strokeStyle = EINK.tinta; c.lineWidth = 2; c.strokeRect(W / 2 - pw / 2, y0, pw, ph);
  } else {
    c.strokeStyle = EINK.gris; c.lineWidth = 3; c.setLineDash([14, 10]); c.strokeRect(W / 2 - pw / 2, y0, pw, ph); c.setLineDash([]);
  }
  let y = y0 + ph + 70;
  c.fillStyle = EINK.tinta; c.font = '600 ' + tfs + 'px ' + SERIF_EINK; c.textAlign = 'center';
  tLineas.forEach(ln => { y += tfs; c.fillText(ln.palabras.map(p => p.t).join(' '), W / 2, y); y += tfs * 0.2; });
  if (d.autor) { c.font = 'italic 400 36px ' + SERIF_EINK; c.fillStyle = EINK.autor; c.fillText(recortar(c, d.autor, A), W / 2, y + 50); }
}

/* Cita en estilo e-ink: la frase subrayada sobre papel, con el libro arriba y el avance abajo */
async function dibujarCitaEink(cv, d) {
  await cargarLetraEink();
  const [W, H] = FORMATOS_CITA[d.formato]; cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = EINK.papel; c.fillRect(0, 0, W, H); c.textBaseline = 'alphabetic';
  const X = 110, A = W - 2 * X, arriba = d.formato === 'historia' ? 150 : 90, abajo = H - (d.formato === 'historia' ? 300 : 90);
  c.font = '400 26px ' + SANS_EINK; c.fillStyle = EINK.gris; c.textAlign = 'center';
  c.fillText(recortar(c, d.titulo, A), W / 2, arriba + 26);
  if (d.pct != null) barraProgreso(c, X, abajo - 54, A, 4, d.pct);
  lineaInfo(c, d.autor, d.pct != null ? Math.round(d.pct) + ' %' : '', X, abajo, A);
  const texto = d.texto.trim().replace(/\s+/g, ' ');
  const yIni = arriba + 90, alto = abajo - 110 - yIni;
  const t = ajustarTexto(c, texto, A, alto, [[0, texto.length]], 60, 32);
  pintarLineas(c, t.lineas, X, yIni + (alto - altoTexto(t.lineas, t.interl)) / 2, A, t.fs, t.interl, EINK.marca, 'izq');
}

/* ---------- Texto de la página que estás viendo ---------- */
function textoConParrafos(nodo) {
  const BLOQUE = /^(P|DIV|H[1-6]|LI|BLOCKQUOTE|SECTION|ARTICLE|TR|DD|DT|FIGCAPTION|PRE)$/;
  let out = '';
  const recorrer = n => {
    if (n.nodeType === 3) { out += n.nodeValue; return; }
    if (n.nodeType !== 1 && n.nodeType !== 11) return;
    const nombre = (n.nodeName || '').toUpperCase();
    if (nombre === 'BR') { out += '\n'; return; }
    if (nombre === 'SCRIPT' || nombre === 'STYLE') return;
    const bloque = BLOQUE.test(nombre);
    if (bloque) out += '\n';
    n.childNodes.forEach(recorrer);
    if (bloque) out += '\n';
  };
  recorrer(nodo);
  return out.replace(/[ \t\r\f\v ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim();
}
/* Dónde caen tus subrayados dentro del texto (también los que empiezan o terminan en otra página) */
function marcasEn(texto, subs) {
  const plano = texto.replace(/\n/g, ' '), marcas = [];
  (subs || []).forEach(s => {
    const t = (s.texto || '').trim().replace(/\s+/g, ' '); if (!t) return;
    const i = plano.indexOf(t);
    if (i >= 0) { marcas.push([i, i + t.length]); return; }
    for (let k = Math.min(t.length, plano.length) - 1; k >= 20; k--) {
      if (plano.endsWith(t.slice(0, k))) { marcas.push([plano.length - k, plano.length]); return; }
      if (plano.startsWith(t.slice(-k))) { marcas.push([0, k]); return; }
    }
  });
  return marcas;
}
function textoDePagina() {
  try {
    const loc = rendition.currentLocation();
    const a = rendition.getRange(loc.start.cfi), b = rendition.getRange(loc.end.cfi);
    const doc = a.startContainer.ownerDocument, r = doc.createRange();
    r.setStart(a.startContainer, a.startOffset);
    if (b && b.endContainer.ownerDocument === doc) r.setEnd(b.endContainer, b.endOffset); else r.setEndAfter(doc.body.lastChild);
    const texto = textoConParrafos(r.cloneContents());
    return { texto, marcas:marcasEn(texto, libroActual.subrayados) };
  } catch (e) { return { texto:'', marcas:[] }; }
}

/* ---------- Entregar las imágenes: compartir directo o descargar ---------- */
const nombreArchivo = (base, l) => base + '-' + ((l && l.titulo) || 'libro').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() + '.png';
const archivoDe = (cv, nombre) => new Promise(res => cv.toBlob(b => res(b && new File([b], nombre, { type:'image/png' })), 'image/png'));
async function entregarArchivos(archivos, compartir, aviso) {
  archivos = archivos.filter(Boolean);
  if (!archivos.length) { aviso.textContent = 'No se pudo crear la imagen.'; return; }
  if (compartir && navigator.canShare && navigator.canShare({ files:archivos })) { try { await navigator.share({ files:archivos }); } catch {} return; }
  if (compartir) aviso.textContent = 'Este navegador no permite compartir directo: se descargó para que la subas desde tu galería.';
  archivos.forEach((f, i) => setTimeout(() => {
    const a = el('a', { href:URL.createObjectURL(f), download:f.name }); document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }, i * 500));
}

/* ---------- Botón Compartir del lector ---------- */
let opcionesPantalla = Object.assign({ tipo:'pagina', zonaIG:true, calido:false, color:false }, leerLocal('opcionesPantalla') || {});
const TIPOS_PANTALLA = [['cita', 'Cita'], ['pagina', 'Página'], ['subrayados', 'Subrayados'], ['leyendo', 'Leyendo ahora']];
function abrirCompartir() {
  if (!libroActual) return;
  cerrarPaneles();
  const l = libroActual;
  const loc = rendition && rendition.currentLocation();
  let resta = null;
  try { if (ubicacionesListas && loc && loc.start) resta = tiempoRestante(libro.locations.locationFromCfi(loc.start.cfi), loc.start.cfi); } catch {}
  const pagina = textoDePagina();
  const subs = [...(l.subrayados || [])].sort((a, b) => (b.t || 0) - (a.t || 0));
  const elegidos = new Set(subs.slice(0, 3).map(s => s.id));
  const datos = () => ({ titulo:l.titulo, autor:l.autor, src:portadaDe(l), pct:l.pct, resta, capitulo:loc && loc.start ? nombreCapitulo(loc.start.href) : '',
    textoPagina:pagina.texto, marcasPagina:pagina.marcas, subs:subs.filter(s => elegidos.has(s.id)).sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0)) });
  const caja = el('div');
  const cv = el('canvas', { class:'vistaCita vistaPantalla', role:'img', 'aria-label':'Vista previa de la imagen' });
  const aviso = el('p', { class:'notaEstad' });
  const { de, a } = idiomasCita(l);
  // los subrayados se pueden mostrar traducidos
  const datosListos = async (tipo) => {
    const d = datos();
    if (tipo === 'subrayados' && opcionesPantalla.traducir && d.subs.length) {
      aviso.textContent = 'Traduciendo…';
      try {
        d.subs = await Promise.all(d.subs.map(async s => Object.assign({}, s, { texto:await traducirLargo(s.texto.trim().replace(/\s+/g, ' '), de, a) })));
        aviso.textContent = 'Traducción automática. Si una frase quedó rara, compártela como Cita: ahí la puedes corregir.';
      } catch { aviso.textContent = 'No se pudo traducir ahora: se muestran en el idioma original.'; }
    }
    return d;
  };
  let pend = null, turno = 0;
  const redibujar = () => {
    guardarLocal('opcionesPantalla', opcionesPantalla);
    if (opcionesPantalla.tipo === 'cita') return;
    clearTimeout(pend); const mio = ++turno;
    pend = setTimeout(async () => { const d = await datosListos(opcionesPantalla.tipo); if (mio === turno) dibujarPantalla(cv, opcionesPantalla.tipo, d, opcionesPantalla); }, 60);
  };
  const check = (campo, texto) => {
    const i = el('input', { type:'checkbox' }); i.checked = !!opcionesPantalla[campo];
    i.onchange = () => { opcionesPantalla[campo] = i.checked; redibujar(); };
    return el('label', { class:'check' }, i, texto);
  };
  const entregar = async (compartir) => {
    aviso.textContent = '';
    await entregarArchivos([await archivoDe(cv, nombreArchivo(opcionesPantalla.tipo, l))], compartir, aviso);
  };
  const lasTres = async (compartir) => {
    aviso.textContent = 'Preparando las tres imágenes…';
    const archivos = [];
    for (const t of ['pagina', 'subrayados', 'leyendo']) {
      const c2 = document.createElement('canvas');
      await dibujarPantalla(c2, t, await datosListos(t), opcionesPantalla);
      archivos.push(await archivoDe(c2, nombreArchivo(t, l)));
    }
    aviso.textContent = '';
    await entregarArchivos(archivos, compartir, aviso);
  };
  const pintarCaja = () => {
    const tipo = opcionesPantalla.tipo;
    const grupo = el('div', { class:'opciones' }, ...TIPOS_PANTALLA.map(([v, t]) => el('button', { class:tipo === v ? 'activo' : '', 'aria-pressed':tipo === v ? 'true' : 'false', text:t,
      onclick:() => { opcionesPantalla.tipo = v; pintarCaja(); redibujar(); } })));
    const que = el('div', { class:'campo' }, el('label', { text:'Qué compartir' }), grupo);
    if (tipo === 'cita') {
      caja.replaceChildren(que, subs.length
        ? el('div', { class:'campo' }, el('label', { text:'Elige el subrayado' }), ...subs.map(s => el('button', { class:'itemMarca eligeCita', onclick:() => { cerrarHoja(); crearImagenCita(s.texto, l, 'eink'); } },
            el('div', { class:'textoItem', text:s.texto.length > 160 ? s.texto.slice(0, 160) + '…' : s.texto }))))
        : el('p', { class:'vacio', text:'Todavía no tienes subrayados en este libro. Mantén el dedo sobre una palabra, arrastra y toca «Imagen».' }));
      return;
    }
    let extra = null;
    if (tipo === 'subrayados') extra = subs.length
      ? el('div', { class:'campo' }, check('traducir', 'Traducir al ' + IDIOMAS[a].toLowerCase()), el('label', { text:'Subrayados (hasta 4)' }), ...subs.map(s => {
          const i = el('input', { type:'checkbox' }); i.checked = elegidos.has(s.id);
          i.onchange = () => { if (i.checked) { if (elegidos.size >= 4) { i.checked = false; aviso.textContent = 'Caben hasta 4 subrayados.'; return; } elegidos.add(s.id); } else elegidos.delete(s.id); aviso.textContent = ''; redibujar(); };
          return el('label', { class:'check' }, i, s.texto.length > 90 ? s.texto.slice(0, 90) + '…' : s.texto);
        }))
      : el('p', { class:'notaEstad', text:'Este libro aún no tiene subrayados.' });
    if (tipo === 'leyendo') extra = check('color', 'Portada en color');
    caja.replaceChildren(...[que, cv,
      check('zonaIG', 'Dejar libre la zona de los botones de Instagram'), check('calido', 'Papel cálido en vez de gris'), extra, aviso,
      el('div', { class:'acciones' },
        el('button', { text:'Descargar', onclick:() => entregar(false) }),
        el('button', { text:'Las tres', 'aria-label':'Compartir las tres pantallas', onclick:() => lasTres(true) }),
        el('button', { class:'principal', text:'Compartir', onclick:() => entregar(true) }))].filter(Boolean));
  };
  pintarCaja();
  abrirHoja('Compartir', caja);
  redibujar();
}
$('abrirCompartir').onclick = abrirCompartir;
