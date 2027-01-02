/* ---------- Descripción breve en la ficha: la del propio EPUB y, si no trae, la de Hardcover ---------- */
const textoPlano = html => {
  const d = new DOMParser().parseFromString(String(html || '').replace(/<\/(p|div)>|<br\s*\/?>/gi, '$& '), 'text/html');
  return d.body.textContent.replace(/\s+/g, ' ').trim();
};

async function descripcionDelEpub(datos) {
  const zip = await JSZip.loadAsync(datos);
  const xml = async ruta => new DOMParser().parseFromString(await zip.file(ruta).async('string'), 'application/xml');
  const opf = (await xml('META-INF/container.xml')).getElementsByTagName('rootfile')[0].getAttribute('full-path');
  const d = (await xml(opf)).getElementsByTagNameNS('*', 'description')[0];
  return d ? textoPlano(d.textContent) : '';
}

async function buscarDescripcion(l) {
  if (l.desc) return l.desc;
  let texto = '';
  const datos = await libroDelEquipo(l).catch(() => null);
  if (datos) texto = await descripcionDelEpub(datos).catch(() => '');
  if (texto.length < 60) texto = textoPlano(l.hc && l.hc.desc);
  // libros etiquetados antes: se le pregunta a Hardcover solo por la descripción
  if (!texto && hcListo() && navigator.onLine) {
    const d = await llamarPuente({ accion:'lote', libros:JSON.stringify([{ id:l.id, titulo:l.titulo, autor:l.autor || '' }]) });
    texto = textoPlano(d.libros && d.libros[0] && d.libros[0].descripcion);
  }
  if (texto) { l.desc = texto; await guardarLibro(l); }
  return texto;
}

function bloqueDescripcion(l) {
  const parrafo = el('p', { class:'descLibro corta', text:'Buscando descripción…' });
  const botones = el('div', { style:'display:flex;gap:8px' });
  const caja = el('div', { class:'campo' }, el('label', { text:'De qué trata' }), parrafo, botones);
  buscarDescripcion(l).then(texto => {
    if (!texto) { parrafo.textContent = 'Este libro no trae descripción y no encontré una en Hardcover.'; return; }
    parrafo.textContent = texto;
    if (texto.length > 220) {
      const mas = el('button', { class:'mini', text:'Leer más', onclick:() => { mas.textContent = parrafo.classList.toggle('corta') ? 'Leer más' : 'Leer menos'; } });
      botones.append(mas);
    }
    if (hcListo()) {
      const trad = el('button', { class:'mini', text:'Traducir', onclick:async () => {
        trad.disabled = true; trad.textContent = 'Traduciendo…';
        try {
          const d = await llamarPuente({ accion:'traducir', texto:texto.slice(0, 1500), a:'es' });
          parrafo.textContent = d.traduccion + (texto.length > 1500 ? '…' : ''); trad.remove();
        } catch { trad.disabled = false; trad.textContent = 'No se pudo. Reintentar'; }
      } });
      botones.append(trad);
    }
  }).catch(() => { parrafo.textContent = 'No pude buscar la descripción ahora.'; });
  return caja;
}
