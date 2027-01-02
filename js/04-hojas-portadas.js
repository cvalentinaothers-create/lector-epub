/* ---------- Hojas (fichas que suben desde abajo) ---------- */
function abrirHoja(titulo, ...contenido) {
  const fondo = el('div', { class:'fondoHoja', onclick:cerrarHoja });
  const hoja = el('div', { class:'hoja' }, el('h2', {}, el('span', { text:titulo }), el('button', { text:'✕', 'aria-label':'Cerrar', onclick:cerrarHoja })), ...contenido);
  $('hojas').replaceChildren(fondo, hoja);
  return hoja;
}
function cerrarHoja() { $('hojas').replaceChildren(); }

function fichaLibro(l) {
  const datos = { titulo:l.titulo, autor:l.autor, saga:l.saga, num:l.num, estado:l.estado, colecciones:[...l.colecciones], portadaPersonal:l.portadaPersonal, lomoPersonal:l.lomoPersonal || null, lomoProp:l.lomoProp || null, colorLomo:l.colorLomo || null, cal:l.calificacion || 0 };
  const estrellas = el('div', { class:'opciones', role:'radiogroup', 'aria-label':'Calificación' });
  const pintarEstrellas = () => estrellas.replaceChildren(...[1,2,3,4,5].map(n => el('button', { class:'estrella' + (n <= datos.cal ? ' llena' : ''), 'aria-label':n + (n === 1 ? ' estrella' : ' estrellas'),
    text: n <= datos.cal ? '★' : '☆', onclick:() => { datos.cal = datos.cal === n ? 0 : n; pintarEstrellas(); } })));
  pintarEstrellas();
  const campo = (etq, input) => el('div', { class:'campo' }, el('label', { text:etq }), input);
  const iTitulo = el('input', { type:'text', value:datos.titulo });
  const iLomo = el('input', { type:'text', value:l.tituloLomo || '', placeholder:tituloCorto(l) });
  const iAutor = el('input', { type:'text', value:datos.autor });
  const iSaga = el('input', { type:'text', value:datos.saga, placeholder:'Sin saga', list:'listaSagas' });
  const iNum = el('input', { type:'number', step:'0.5', min:'0', value:datos.num ?? '' });
  const finOriginal = l.terminado ? diaClave(l.terminado) : '';
  const iFin = el('input', { type:'date', value:finOriginal, max:diaClave(Date.now()) });
  const listaSagas = el('datalist', { id:'listaSagas' }, ...[...new Set([...libros.values()].map(x => x.saga).filter(Boolean))].map(s => el('option', { value:s })));

  const cajaTapa = el('div');
  let alCambiarTapa = () => {};
  const pintarTapa = () => { cajaTapa.replaceChildren(tapa(datos.portadaPersonal || l.portada, datos.titulo)); alCambiarTapa(); };
  pintarTapa();

  const vistaLomo = el('div', { class:'vistaLomo' });
  const pintarLomo = () => vistaLomo.replaceChildren(...[
    datos.lomoPersonal && el('img', { src:datos.lomoPersonal, alt:'Lomo que subiste' }),
    el('button', { text:datos.lomoPersonal ? 'Cambiar lomo' : 'Subir foto del lomo', onclick:async () => { const r = await lomoDesdeGaleria(); if (r) { datos.lomoPersonal = r.src; datos.lomoProp = r.prop; pintarLomo(); } } }),
    datos.lomoPersonal && el('button', { text:'Volver al de la portada', onclick:() => { datos.lomoPersonal = null; datos.lomoProp = null; pintarLomo(); } })
  ].filter(Boolean));
  pintarLomo();

  /* Color del degradado: los principales de la portada, o cualquier otro */
  const cajaColor = el('div', { class:'coloresLomo' });
  const pintarColor = async () => {
    const src = datos.portadaPersonal || l.portada;
    const cs = src ? await coloresPortada(src) : [];
    const elegir = c => { datos.colorLomo = c; pintarColor(); };
    const otro = el('input', { type:'color', 'aria-label':'Otro color', title:'Otro color', value:datos.colorLomo || cs[0] || '#6e3b5c' });
    otro.onchange = () => elegir(otro.value);
    cajaColor.replaceChildren(
      el('button', { class:datos.colorLomo ? '' : 'activo', 'aria-pressed':datos.colorLomo ? 'false' : 'true', text:'Automático', onclick:() => elegir(null) }),
      ...cs.map(c => { const b = el('button', { class:'color' + (datos.colorLomo === c ? ' activo' : ''), 'aria-label':'Color ' + c, 'aria-pressed':datos.colorLomo === c ? 'true' : 'false', onclick:() => elegir(c) }); b.style.background = c; return b; }),
      otro);
  };
  alCambiarTapa = pintarColor;
  pintarColor();

  const botonesEstado = el('div', { class:'opciones' });
  const pintarEstados = () => botonesEstado.replaceChildren(...Object.entries(ESTADOS).map(([v, t]) =>
    el('button', { class: datos.estado === v ? 'activo' : '', text:t, onclick:() => { datos.estado = v; pintarEstados(); } })));
  pintarEstados();

  const cajaCol = el('div');
  const pintarCol = () => cajaCol.replaceChildren(...colecciones.map(c => {
    const cb = el('input', { type:'checkbox', checked: datos.colecciones.includes(c) });
    cb.onchange = () => { datos.colecciones = cb.checked ? [...datos.colecciones, c] : datos.colecciones.filter(x => x !== c); };
    return el('label', { class:'check' }, cb, c);
  }));
  pintarCol();
  const iNuevaCol = el('input', { type:'text', placeholder:'Nueva categoría' });
  const agregarCol = () => {
    const n = iNuevaCol.value.trim(); if (!n) return;
    crearCategoria(n);
    if (!datos.colecciones.includes(n)) datos.colecciones.push(n);
    iNuevaCol.value = ''; pintarCol();
  };

  const cbOffline = el('input', { type:'checkbox' }); cbOffline.checked = marcadosOffline.has(l.id) || librosEnEquipo.has(l.id);
  const estadoOffline = el('p', { class:'notaEstad', text:librosEnEquipo.has(l.id) ? 'Guardado en este aparato: lo puedes leer sin internet.' : '' });
  cbOffline.onchange = async () => {
    if (cbOffline.checked) {
      marcadosOffline.add(l.id); guardarMarcados();
      if (librosEnEquipo.has(l.id)) { estadoOffline.textContent = 'Guardado en este aparato: lo puedes leer sin internet.'; return; }
      estadoOffline.textContent = 'Descargando…';
      try { await bajarParaOffline(l); estadoOffline.textContent = 'Listo: ya lo puedes leer sin internet.'; pintar(); }
      catch (e) { cbOffline.checked = false; marcadosOffline.delete(l.id); guardarMarcados(); estadoOffline.textContent = 'No se pudo descargar: ' + e.message; }
    } else {
      marcadosOffline.delete(l.id); guardarMarcados(); await quitarDelEquipo(l.id); pintar();
      estadoOffline.textContent = 'Quitado de este aparato. Si lo vuelves a abrir con internet, se guarda de nuevo.';
    }
  };
  abrirHoja('Detalles del libro',
    el('div', { class:'portadaFicha' }, cajaTapa, el('div', { class:'botonesCol' },
      el('button', { text:'Buscar portada en internet', onclick:() => buscarPortada([iTitulo.value, iAutor.value].join(' '), src => { datos.portadaPersonal = src; pintarTapa(); }) }),
      el('button', { text:'Elegir de la galería', onclick:async () => { const src = await desdeGaleria(); if (src) { datos.portadaPersonal = src; pintarTapa(); } } }),
      el('button', { text:'Pegar enlace de imagen', onclick:async () => { const src = await desdeEnlace(); if (src) { datos.portadaPersonal = src; pintarTapa(); } } }),
      el('button', { text:'Usar la del libro', onclick:() => { datos.portadaPersonal = null; pintarTapa(); } }))),
    el('div', { class:'campo' }, el('label', { text:'Lomo en la repisa' }), vistaLomo, el('label', { text:'Título en el lomo (vacío: automático)' }), iLomo, el('label', { text:'Color (si no hay foto del lomo)' }), cajaColor),
    campo('Título', iTitulo), campo('Autor', iAutor),
    el('div', { class:'dosCampos' }, campo('Saga', iSaga), campo('Tomo', iNum)), listaSagas,
    el('div', { class:'campo' }, el('label', { text:'Estado' }), botonesEstado),
    el('div', { class:'campo' }, el('label', { text:'Terminado el (para tus estadísticas)' }), iFin),
    bloqueDescripcion(l),
    bloqueHardcover(l),
    el('div', { class:'campo' }, el('label', { class:'check' }, cbOffline, 'Disponible sin conexión en este aparato'), estadoOffline),
    el('div', { class:'campo' }, el('label', { text:'Tu calificación' }), estrellas),
    el('div', { class:'campo' }, el('label', { text:'Categorías' }), cajaCol,
      el('div', { style:'display:flex;gap:8px;margin-top:6px' }, iNuevaCol, el('button', { text:'Agregar', onclick:agregarCol }))),
    el('div', { class:'acciones' },
      el('button', { class:'peligro', text:'Borrar', onclick:() => borrarLibro(l) }),
      el('button', { text:'Abrir', onclick:() => { cerrarHoja(); abrirLibro(l); } }),
      el('button', { class:'principal', text:'Guardar', onclick:async () => {
        const nuevos = { titulo:iTitulo.value.trim() || l.titulo, autor:iAutor.value.trim(), saga:iSaga.value.trim(),
          num: iNum.value === '' ? null : parseFloat(iNum.value) };
        if (nuevos.titulo !== l.titulo || nuevos.autor !== l.autor) l.hcBuscado = null;   // volver a buscar en Hardcover
        Object.entries(nuevos).forEach(([k, v]) => { if (v !== l[k] && !l.editados.includes(k)) l.editados.push(k); l[k] = v; });
        if (datos.estado === 'leido' && l.estado !== 'leido') l.terminado = Date.now();
        if (iFin.value && iFin.value !== finOriginal) l.terminado = new Date(iFin.value + 'T12:00:00').getTime();
        if (datos.estado === 'dnf' && l.estado !== 'dnf') l.abandonado = Date.now();
        l.estado = datos.estado; l.colecciones = datos.colecciones; l.portadaPersonal = datos.portadaPersonal; l.lomoPersonal = datos.lomoPersonal; l.lomoProp = datos.lomoProp; l.colorLomo = datos.colorLomo; l.tituloLomo = iLomo.value.trim() || null; l.calificacion = datos.cal || null;
        await cambioUsuario(l); cerrarHoja(); pintar();
      } })));
}

function fichaSaga(nombre) {
  const k = claveSaga(nombre);
  const cfg = Object.assign({ modo:'actual', imagen:null }, sagasConfig[k]);
  const caja = el('div');
  const opciones = el('div');
  const pintarTodo = () => {
    caja.replaceChildren(tapa(cfg.modo === 'imagen' && cfg.imagen ? cfg.imagen :
      portadaSaga(nombre, tomosDeSaga(nombre).map(t => t)) , nombre));
    opciones.replaceChildren(...[['actual','El tomo que estoy leyendo'], ['primero','Siempre el primer tomo'], ['imagen','Una imagen que elijo']].map(([v, t]) => {
      const r = el('input', { type:'radio', name:'modoSaga', checked: cfg.modo === v });
      r.onchange = () => { cfg.modo = v; sagasConfig[k] = cfg; pintarTodo(); };
      return el('label', { class:'check' }, r, t);
    }));
  };
  sagasConfig[k] = sagasConfig[k] || cfg;
  pintarTodo();
  const elegir = src => { cfg.imagen = src; cfg.modo = 'imagen'; sagasConfig[k] = cfg; pintarTodo(); };
  abrirHoja('Portada de la saga',
    el('div', { class:'portadaFicha' }, caja, el('div', { class:'botonesCol' }, opciones,
      el('button', { text:'Buscar en internet', onclick:() => buscarPortada(nombre + ' ' + (tomosDeSaga(nombre)[0]?.autor || ''), elegir) }),
      el('button', { text:'Elegir de la galería', onclick:async () => { const s = await desdeGaleria(); if (s) elegir(s); } }),
      el('button', { text:'Pegar enlace de imagen', onclick:async () => { const s = await desdeEnlace(); if (s) elegir(s); } }))),
    el('div', { class:'acciones' }, el('button', { class:'principal', text:'Listo', onclick:async () => { cfg.t = Date.now(); sagasConfig[k] = cfg; await guardarSagas(); programarSubida(); cerrarHoja(); pintar(); } })));
}

/* ---------- Buscar portadas en internet ---------- */
async function imagenADatos(url) {
  if (/^data:image\//i.test(url)) return (await miniatura(await (await fetch(url)).blob(), 400)) || url;
  // 1) directo; 2) a través de un servicio que entrega la imagen a cualquier página
  for (const u of [url, 'https://images.weserv.nl/?url=' + encodeURIComponent(url.replace(/^https?:\/\//, '')) + '&w=500']) {
    try { const r = await fetch(u); if (!r.ok) continue; const m = await miniatura(await r.blob(), 400); if (m) return m; } catch {}
  }
  return url;
}

/* Acepta cualquier enlace: de imagen (con o sin .jpg), de Google Imágenes o de una página (Goodreads, Amazon, etc.) */
function esImagen(url) {
  return new Promise(res => {
    const img = new Image(); const t = setTimeout(() => res(false), 8000);
    img.onload = () => { clearTimeout(t); res(img.naturalWidth > 40 && img.naturalHeight > 40); };
    img.onerror = () => { clearTimeout(t); res(false); };
    img.src = url;
  });
}
function imagenDentroDeEnlace(url) {
  try {
    const u = new URL(url);
    for (const k of ['imgurl', 'mediaurl', 'image_url', 'img_url', 'url']) {
      const v = u.searchParams.get(k);
      if (v && /^https?:\/\//i.test(v) && (k !== 'url' || /google\.|bing\./.test(u.host))) return v;
    }
  } catch {}
  return null;
}
async function resolverImagen(texto) {
  let url = (texto || '').trim();
  if (/^data:image\//i.test(url)) return imagenADatos(url);
  if (!/^https?:\/\//i.test(url)) return null;
  url = imagenDentroDeEnlace(url) || url;
  if (await esImagen(url)) return imagenADatos(url);
  // es una página: buscar su imagen principal (la que aparece al compartirla)
  try {
    const d = await (await fetch('https://api.microlink.io/?url=' + encodeURIComponent(url))).json();
    const candidatos = [d.data && d.data.url && imagenDentroDeEnlace(d.data.url), d.data && d.data.image && d.data.image.url].filter(Boolean);
    for (const c of candidatos) if (await esImagen(c)) return imagenADatos(c);
  } catch {}
  return null;
}
/* Portada desde la galería del teléfono */
function desdeGaleria() {
  return new Promise(resolver => {
    const entrada = el('input', { type:'file', accept:'image/*' });
    entrada.onchange = async () => {
      const f = entrada.files && entrada.files[0];
      resolver(f ? await miniatura(f, 500) : null);
    };
    entrada.click();
  });
}
/* Foto del lomo real: si viene acostada se endereza, y se guarda pequeña para sincronizarla */
function lomoDesdeGaleria() {
  return new Promise(resolver => {
    const entrada = el('input', { type:'file', accept:'image/*' });
    entrada.onchange = async () => {
      const f = entrada.files && entrada.files[0];
      if (!f) return resolver(null);
      try {
        const img = await createImageBitmap(f);
        const acostada = img.width > img.height;
        const ancho = acostada ? img.height : img.width, alto = acostada ? img.width : img.height;
        const c = document.createElement('canvas');
        c.height = Math.min(400, alto); c.width = Math.max(1, Math.round(c.height * ancho / alto));
        const g = c.getContext('2d');
        if (acostada) { g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(img, 0, 0, c.height, c.width); }
        else g.drawImage(img, 0, 0, c.width, c.height);
        resolver({ src:c.toDataURL('image/jpeg', 0.82), prop:c.width / c.height });
      } catch { alert('No se pudo leer esa imagen. Prueba con otra.'); resolver(null); }
    };
    entrada.click();
  });
}
async function desdeEnlace() {
  const texto = (prompt('Pega el enlace de la imagen o de la página donde está la portada:') || '').trim();
  if (!texto) return null;
  const src = await resolverImagen(texto);
  if (!src) alert('No encontré una imagen en ese enlace. Prueba manteniendo el dedo sobre la portada y eligiendo "Copiar dirección de la imagen".');
  return src;
}
function buscarPortada(textoInicial, alElegir) {
  const iBusq = el('input', { type:'search', value:textoInicial.trim() });
  const res = el('div', { class:'resultados' });
  const aviso = el('p', { style:'font-size:13px;color:var(--suave)' });
  const buscar = async () => {
    const q = encodeURIComponent(iBusq.value.trim()); if (!q) return;
    aviso.textContent = 'Buscando…'; res.replaceChildren();
    const urls = [];
    try {
      const ol = await (await fetch('https://openlibrary.org/search.json?q=' + q + '&fields=cover_i&limit=24')).json();
      (ol.docs || []).forEach(d => d.cover_i && urls.push({ chica:`https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg`, grande:`https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` }));
    } catch {}
    try {
      const gb = await (await fetch('https://www.googleapis.com/books/v1/volumes?q=' + q + '&maxResults=20')).json();
      (gb.items || []).forEach(it => { const im = it.volumeInfo && it.volumeInfo.imageLinks; if (im && im.thumbnail) {
        const u = im.thumbnail.replace('http://', 'https://').replace('&edge=curl', ''); urls.push({ chica:u, grande:u.replace('zoom=1', 'zoom=2') }); } });
    } catch {}
    const unicas = [...new Map(urls.map(u => [u.chica, u])).values()];
    aviso.textContent = unicas.length ? 'Toca la portada que quieras.' : 'No encontré portadas. Prueba con otras palabras o pega un enlace.';
    res.replaceChildren(...unicas.map(u => {
      const t = tapa(u.chica, '');
      t.onclick = async () => { aviso.textContent = 'Guardando portada…'; const src = await imagenADatos(u.grande); cerrarBusqueda(); alElegir(src); };
      return t;
    }));
  };
  // la búsqueda se abre encima de la ficha actual
  const fondo = el('div', { class:'fondoHoja', style:'z-index:30', onclick:() => cerrarBusqueda() });
  const hoja = el('div', { class:'hoja', style:'z-index:31' },
    el('h2', {}, el('span', { text:'Buscar portada' }), el('button', { text:'✕', onclick:() => cerrarBusqueda() })),
    el('div', { style:'display:flex;gap:8px' }, iBusq, el('button', { text:'Buscar', onclick:buscar })),
    el('div', { class:'cajaGoogle' },
      el('p', { text:'¿No está? Búscala en Google Imágenes, mantén el dedo sobre la portada, elige "Copiar dirección de la imagen" y vuelve aquí.' }),
      el('div', { style:'display:flex;gap:8px;flex-wrap:wrap' },
        el('button', { text:'Buscar en Google Imágenes', onclick:() => window.open('https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(iBusq.value.trim() + ' portada'), '_blank') }),
        el('button', { class:'principal', style:'width:auto', text:'Pegar portada', onclick:async () => { const src = await pegarPortada(); if (src) { cerrarBusqueda(); alElegir(src); } } }),
        el('button', { text:'Elegir de la galería', onclick:async () => { const src = await desdeGaleria(); if (src) { cerrarBusqueda(); alElegir(src); } } }))),
    aviso, res);
  iBusq.onkeydown = e => { if (e.key === 'Enter') buscar(); };
  iBusq.style.cssText = 'flex:1;font:inherit;padding:10px;border-radius:8px;border:1px solid var(--borde);background:var(--fondo);color:var(--texto)';
  const cerrarBusqueda = () => { fondo.remove(); hoja.remove(); };
  document.body.append(fondo, hoja);
  buscar();
}
