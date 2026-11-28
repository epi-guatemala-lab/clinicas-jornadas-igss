/**
 * «La sesión venció», sabido en UN solo lugar que comparten el interceptor de
 * axios (api/client.js) y el aviso global (context/CargaEstadoContext).
 *
 * Por qué existe (nov-2026): el token dura 24 h y no se renueva. Las consultas
 * que el portal hace solo, en segundo plano, ya no recargaban la página ante
 * un 401 (van marcadas `sinRedirigir401`) y en su lugar avisaban «tu sesión
 * venció: copiá aparte lo que estés escribiendo». Pero quien obedecía y tocaba
 * «Guardar» disparaba una petición SIN marca, el interceptor recargaba hacia
 * /login y se perdía justo el formulario que el aviso quería proteger.
 *
 * Regla: una vez avisado, ningún 401 recarga la página. El error llega a la
 * pantalla diciendo que la sesión venció y que no se guardó, y la recarga
 * queda en el botón «Volver a entrar» del aviso, que la persona toca cuando ya
 * puso a salvo lo suyo.
 */

let vencida = false;
const oyentes = new Set();

const avisar = () => { oyentes.forEach((fn) => { try { fn(vencida); } catch { /* un oyente roto no frena a los demás */ } }); };

/** La sesión venció (lo dice un 401 de una consulta en segundo plano). */
export function marcarSesionVencida() {
  if (vencida) return;
  vencida = true;
  avisar();
}

/** Volvió a entrar (o entró otra persona): se olvida el aviso. */
export function olvidarSesionVencida() {
  if (!vencida) return;
  vencida = false;
  avisar();
}

export const sesionVencidaMarcada = () => vencida;

/** Se suscribe a los cambios; devuelve la función que cancela la suscripción. */
export function alCambiarSesion(fn) {
  oyentes.add(fn);
  return () => { oyentes.delete(fn); };
}

const esLectura = (cfg) => !cfg?.method || String(cfg.method).toLowerCase() === 'get';

/**
 * Texto para una acción de la persona que rebotó porque la sesión ya venció.
 * Va en `detail`, que es lo que muestran tal cual varias pantallas viejas
 * (`e.response?.data?.detail || 'Error'`): sin esto decían «Token inválido o
 * expirado», que no es castellano de la oficina ni dice que no se guardó.
 */
export function textoSinSesion(cfg) {
  return esLectura(cfg)
    ? 'Tu sesión venció y no se pudo traer esta información. Tocá «Volver a entrar» en el aviso.'
    : 'Tu sesión venció y este cambio no se guardó. Copiá aparte lo que escribiste y tocá «Volver a entrar» en el aviso.';
}

/** El error queda marcado y dice, con palabras de la oficina, qué pasó. */
function marcarError(err, cfg) {
  err.sesionVencida = true;
  const data = err.response.data;
  const previo = data && typeof data === 'object' && !(typeof Blob !== 'undefined' && data instanceof Blob)
    ? data : {};
  err.response.data = { ...previo, detail: textoSinSesion(cfg) };
}

/**
 * Qué hace el interceptor con un 401. Separado de axios para poder probarlo
 * en Node con una ventana y un almacenamiento de mentira.
 *
 * - Petición en segundo plano (`sinRedirigir401`): se anota que la sesión
 *   venció (el aviso global aparece) y no se recarga.
 * - Acción de la persona con la sesión YA avisada: tampoco se recarga.
 * - En los dos casos el error se marca (`sesionVencida`) y su `detail` pasa a
 *   decir que la sesión venció y, si era un cambio, que no se guardó.
 * - Acción de la persona sin aviso previo: como siempre, se limpia la sesión y
 *   se vuelve a /login recordando dónde estaba.
 *
 * @param {object} err error de axios
 * @param {{ventana: Window, base: string}} entorno `base`: el BASE_URL sin la barra final
 * @returns {'segundo-plano'|'sin-recargar'|'a-login'|null}
 */
export function atender401(err, { ventana, base }) {
  if (err?.response?.status !== 401) return null;
  const cfg = err.config || {};
  if (cfg.sinRedirigir401) {
    marcarSesionVencida();
    marcarError(err, cfg);
    return 'segundo-plano';
  }
  // El 401 del login es «usuario o contraseña incorrectos», no una sesión vencida.
  if (vencida && !/\/api\/auth\/login\/?$/.test(cfg.url || '')) {
    marcarError(err, cfg);
    return 'sin-recargar';
  }

  ventana.localStorage.removeItem('jornadas_token');
  ventana.localStorage.removeItem('jornadas_user');
  const loginPath = `${base}/login`;
  const { pathname, search, hash } = ventana.location;
  if (pathname === loginPath) return null;
  // El token dura horas y NO se renueva: con la pestaña abierta del día
  // anterior la pantalla se ve normal (estado cacheado) y el primer clic
  // dispara el 401. Este redirect es una recarga completa, así que sin
  // apuntar dónde estaba, quien venía trabajando en una ficha reaparece
  // en el tablero sin explicación (el «se sale» que reportó la sección).
  // Se guarda la ruta RELATIVA al basename de GitHub Pages, que es como
  // navega el router; sessionStorage muere con la pestaña.
  const ruta = pathname.startsWith(base) ? pathname.slice(base.length) : pathname;
  const destino = `${ruta || '/'}${search}${hash}`;
  try {
    if (destino !== '/login') ventana.sessionStorage.setItem('post_login', destino);
  } catch { /* navegación privada sin almacenamiento: se pierde el regreso, no la sesión */ }
  ventana.location.href = loginPath;
  return 'a-login';
}
