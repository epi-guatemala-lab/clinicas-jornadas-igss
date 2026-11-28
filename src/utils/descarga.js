/**
 * Descargas de archivos que manda el servidor (blob + nombre).
 *
 * Existe por el archivo ORIGINAL de una carga (`GET /api/cargas/{id}/archivo`):
 * el nombre lo pone el servidor en `Content-Disposition` y puede traer tildes
 * («12 - Análisis de Datos Petén.xlsm»). Va en `filename*` (UTF-8, codificado
 * en la URL) y en `filename` (respaldo ASCII, sin tildes); se prefiere el
 * primero porque es el nombre real.
 */

/**
 * Nombre del archivo según `Content-Disposition`, o `respaldo` si no viene.
 * @param {string|null|undefined} cabecera
 * @param {string} respaldo
 */
export function nombreDeDisposicion(cabecera, respaldo = 'archivo') {
  const texto = String(cabecera || '');
  const utf8 = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(texto);
  if (utf8) {
    try {
      const nombre = decodeURIComponent(utf8[1].trim().replace(/^"|"$/g, ''));
      if (nombre) return limpiarNombre(nombre, respaldo);
    } catch { /* codificación rota: se prueba con el respaldo ASCII */ }
  }
  const simple = /filename\s*=\s*"([^"]*)"/.exec(texto) || /filename\s*=\s*([^;]+)/.exec(texto);
  if (simple && simple[1].trim()) return limpiarNombre(simple[1].trim(), respaldo);
  return respaldo;
}

/** Sin carpetas: un nombre con barras no puede elegir dónde se guarda. */
function limpiarNombre(nombre, respaldo) {
  const solo = nombre.split(/[\\/]/).pop().trim();
  return solo || respaldo;
}

/**
 * Con `responseType: 'blob'` el error del servidor también llega como Blob: se
 * lee y se convierte a JSON para que `describirError` vea `detail.codigo` y el
 * mensaje, en vez de quedarse con «Código 404».
 */
export async function errorConCuerpoLegible(e) {
  const data = e?.response?.data;
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    try {
      e.response.data = JSON.parse(await data.text());
    } catch { /* no era JSON: queda el código de estado */ }
  }
  return e;
}

/** Ofrece el blob al navegador para guardarlo con ese nombre. */
export function guardarBlob(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
