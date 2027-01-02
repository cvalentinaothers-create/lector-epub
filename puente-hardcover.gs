/**
 * Puente entre tu Lector EPUB y Hardcover.
 * Tu clave de Hardcover queda guardada aquí (en tu cuenta de Google), nunca en la app.
 * La app le pide los datos de un libro y este puente responde con sus géneros, moods, tropes y su saga.
 *
 * Configuración (una sola vez): Configuración del proyecto → Propiedades del script:
 *   HARDCOVER_TOKEN = la clave que te da hardcover.app/account/api
 *   CLAVE_APP       = una palabra secreta que inventes (la misma que pondrás en la app)
 */
const PROPS = PropertiesService.getScriptProperties();

function doGet(e) {
  const p = (e && e.parameter) || {};
  const clave = PROPS.getProperty('CLAVE_APP');
  if (!clave || p.clave !== clave) return responder({ error: 'clave incorrecta' });
  try {
    if (p.accion === 'probar') {
      return responder({ ok: true, resultado: buscar('The Name of the Wind', 'Patrick Rothfuss') });
    }
    if (p.accion === 'traducir') {
      return responder({ ok: true, traduccion: LanguageApp.translate(p.texto || '', p.de || '', p.a || 'es') });
    }
    if (p.accion === 'lote') {
      const libros = JSON.parse(p.libros || '[]').slice(0, 20);
      const res = [];
      libros.forEach(function (l, i) {
        if (i) Utilities.sleep(1100); // Hardcover permite unas 60 consultas por minuto
        let r;
        try { r = buscar(l.titulo, l.autor); } catch (err) { r = { encontrado: false, error: String(err) }; }
        res.push(Object.assign({ id: l.id }, r));
      });
      return responder({ ok: true, libros: res });
    }
    return responder({ error: 'acción desconocida' });
  } catch (err) {
    return responder({ error: String(err) });
  }
}

function responder(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function normalizar(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

/* La saga principal del libro y su número de tomo */
function sagaDe(d) {
  const fs = d.featured_series;
  let nombre = null;
  if (fs) nombre = (fs.series && fs.series.name) || fs.name || (typeof fs === 'string' ? fs : null);
  if (!nombre && d.series_names && d.series_names.length) nombre = d.series_names[0];
  let pos = d.featured_series_position;
  if (pos == null && fs) pos = fs.position != null ? fs.position : fs.details;
  return { serie: nombre || null, posicion: pos != null && !isNaN(parseFloat(pos)) ? parseFloat(pos) : null };
}

function buscar(titulo, autor, intento) {
  intento = intento || 0;
  let token = (PROPS.getProperty('HARDCOVER_TOKEN') || '').trim();
  if (!token) throw new Error('Falta HARDCOVER_TOKEN en las propiedades del script');
  if (!/^Bearer /i.test(token)) token = 'Bearer ' + token;
  const consulta = 'query Buscar($q: String!) { search(query: $q, query_type: "Book", per_page: 8, page: 1) { results } }';
  const r = UrlFetchApp.fetch('https://api.hardcover.app/v1/graphql', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { authorization: token, 'user-agent': 'LectorEPUB (uso personal)' },
    payload: JSON.stringify({ query: consulta, variables: { q: (titulo + ' ' + (autor || '')).trim() } })
  });
  if (r.getResponseCode() === 429 && intento < 3) { Utilities.sleep(6000); return buscar(titulo, autor, intento + 1); }
  if (r.getResponseCode() === 401 || r.getResponseCode() === 403) throw new Error('Hardcover rechazó la clave (revisa HARDCOVER_TOKEN)');
  const datos = JSON.parse(r.getContentText());
  if (datos.errors) throw new Error(datos.errors[0].message);
  let resultados = datos.data && datos.data.search && datos.data.search.results;
  if (typeof resultados === 'string') resultados = JSON.parse(resultados);
  const hits = ((resultados && resultados.hits) || []).map(function (h) { return h.document || h; });
  if (!hits.length) return { encontrado: false };

  const t = normalizar(titulo);
  const apellido = normalizar(autor).split(' ').pop();
  function puntaje(d) {
    let s = 0;
    const dt = normalizar(d.title);
    if (dt === t) s += 5; else if (dt && t && (dt.indexOf(t) >= 0 || t.indexOf(dt) >= 0)) s += 3;
    if (apellido && (d.author_names || []).some(function (a) { return normalizar(a).indexOf(apellido) >= 0; })) s += 3;
    s += Math.min(2, (d.users_count || 0) / 500);
    return s;
  }
  hits.sort(function (a, b) { return puntaje(b) - puntaje(a); });
  const d = hits[0];
  if (puntaje(d) < 3) return { encontrado: false };
  const saga = sagaDe(d);
  return {
    encontrado: true, titulo: d.title, autores: d.author_names || [],
    generos: d.genres || [], moods: d.moods || [], tags: d.tags || [], avisos: d.content_warnings || [], slug: d.slug || '', descripcion: d.description || '',
    serie: saga.serie, posicion: saga.posicion
  };
}

/** Para probar desde el editor: elige esta función y presiona "Ejecutar". Debería mostrar la saga "The Kingkiller Chronicle", tomo 1. */
function probar() {
  Logger.log(JSON.stringify(buscar('The Name of the Wind', 'Patrick Rothfuss'), null, 2));
}
