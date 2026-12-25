const CLIENT_ID = '398448852310-1854s5s2fae8g7cej5dklcrldkuho77r.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive';
const $ = id => document.getElementById(id);

let token = null, clienteToken = null;
let libro = null, rendition = null, libroActual = null, ubicacionesListas = false;

/* ---------- Ajustes (se guardan en el dispositivo; la sincronización llega después) ---------- */
const AJUSTES_BASE = { tema:'claro', modo:'auto', letra:'Georgia, serif', tam:100, inter:1.5, marg:20, vista:'grande', color:'lila' };
// un aparato recién instalado (o con los datos borrados) toma los ajustes de Drive en su primera sincronización
if (!leerLocal('ajustes') && !leerLocal('idDatos')) guardarLocal('aparatoNuevo', true);
let ajustes = Object.assign({}, AJUSTES_BASE, leerLocal('ajustes') || {});
function leerLocal(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function guardarLocal(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

/* ---------- Pequeña ayuda para crear elementos sin riesgos ---------- */
function el(tag, props, ...hijos) {
  const e = document.createElement(tag);
  Object.entries(props || {}).forEach(([k, v]) => {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e[k] = v;
    else if (k === 'text') e.textContent = v;
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  });
  hijos.flat().forEach(h => { if (h != null) e.append(h instanceof Node ? h : document.createTextNode(h)); });
  return e;
}

/* ---------- Base de datos del dispositivo (IndexedDB) ---------- */
const DB = {
  db: null,
  abrir() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('lector', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('libros', { keyPath:'id' }); r.result.createObjectStore('kv'); };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  op(store, modo, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, modo); const pet = fn(t.objectStore(store));
      t.oncomplete = () => res(pet && pet.result); t.onerror = () => rej(t.error);
    });
  },
  todos() { return this.op('libros', 'readonly', s => s.getAll()); },
  poner(l) { return this.op('libros', 'readwrite', s => s.put(l)); },
  borrar(id) { return this.op('libros', 'readwrite', s => s.delete(id)); },
  leer(k) { return this.op('kv', 'readonly', s => s.get(k)); },
  escribir(k, v) { return this.op('kv', 'readwrite', s => s.put(v, k)); }
};

let libros = new Map();          // id -> datos del libro
let sagasConfig = {};            // nombre de saga (minúsculas) -> { modo, imagen }
let colecciones = [];            // nombres de colecciones
let filtro = 'todos', sagaAbierta = null, pestana = leerLocal('pestana') || 'todo';

function guardarLibro(l) { libros.set(l.id, l); return DB.poner(l); }
function guardarSagas() { return DB.escribir('sagas', sagasConfig); }
function guardarColecciones() { return DB.escribir('colecciones', colecciones); }
/* Categorías borradas: se recuerda cada una con su fecha, para que otro aparato o Hardcover no las vuelvan a crear.
   Si la creas de nuevo a mano, vuelve. */
let estadoCategorias = leerLocal('estadoCategorias') || {};   // nombre -> { t, borrada }
const categoriaBorrada = c => !!(estadoCategorias[c] && estadoCategorias[c].borrada);
function anotarCategoria(c, borrada) { estadoCategorias[c] = { t:Date.now(), borrada }; guardarLocal('estadoCategorias', estadoCategorias); }
function unirEstadoCategorias(remoto) {
  let cambio = false;
  for (const [c, e] of Object.entries(remoto || {})) if (!estadoCategorias[c] || (e.t || 0) > (estadoCategorias[c].t || 0)) { estadoCategorias[c] = e; cambio = true; }
  if (cambio) guardarLocal('estadoCategorias', estadoCategorias);
  return cambio;
}
function quitarCategoriasBorradas() {
  let cambio = false;
  const antes = colecciones.length; colecciones = colecciones.filter(c => !categoriaBorrada(c)); if (colecciones.length !== antes) { guardarColecciones(); cambio = true; }
  for (const l of libros.values()) if (l.colecciones.some(categoriaBorrada)) { l.colecciones = l.colecciones.filter(c => !categoriaBorrada(c)); DB.poner(l); cambio = true; }
  return cambio;
}
function crearCategoria(n) {
  if (categoriaBorrada(n) || !estadoCategorias[n]) anotarCategoria(n, false);
  if (!colecciones.includes(n)) { colecciones.push(n); marcarColecciones(); }
}
async function borrarCategorias(nombres) {
  nombres.forEach(c => anotarCategoria(c, true));
  colecciones = colecciones.filter(c => !nombres.includes(c)); marcarColecciones();
  for (const l of libros.values()) if (l.colecciones.some(c => nombres.includes(c))) { l.colecciones = l.colecciones.filter(c => !nombres.includes(c)); await cambioUsuario(l); }
  if (nombres.includes(catActiva)) catActiva = null;
}
