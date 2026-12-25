/* ---------- Inicio: mostrar lo guardado en el dispositivo ---------- */
(async () => {
  $('orden').value = leerLocal('orden') || 'ultimo';
  try {
    await DB.abrir();
    (await DB.todos()).forEach(l => {
      // datos de versiones anteriores: marcarlos como cambios antiguos para que también se sincronicen
      if (!l.tDatos && (l.editados.length || l.colecciones.length || l.portadaPersonal || l.estado !== 'por leer')) l.tDatos = 1;
      libros.set(l.id, l);
    });
    sagasConfig = (await DB.leer('sagas')) || {};
    colecciones = (await DB.leer('colecciones')) || [];
    quitarCategoriasBorradas();
    vocabulario = (await DB.leer('vocabulario')) || [];
    tiempos = unirTiempos((await DB.leer('tiempos')) || {}, {});
  } catch (e) { estado('No se pudo abrir el almacenamiento del dispositivo: ' + e.message, true); }
  // pide que el sistema no borre lo descargado cuando falte espacio
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  await cargarLibrosEnEquipo();
  pintar(); pintarConexion();
  limpiarEquipo().then(pintar).catch(() => {});
  const sesion = leerLocal('sesion');
  if (!navigator.onLine) { if (sesion) token = sesion.token; }   // sin internet: se lee lo guardado y se sincroniza al volver
  else if (sesion && sesion.vence > Date.now()) {
    token = sesion.token;            // sesión todavía vigente: entra sin preguntar
    sincronizarListaDrive().catch(() => { token = null; mostrarAccesoDrive(); });
  } else mostrarAccesoDrive();
})();
