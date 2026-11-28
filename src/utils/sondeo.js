/**
 * Reglas del sondeo de cargas, separadas de React para poder probarlas solas.
 *
 * Por qué existe (nov-2026): el 27-nov una aplicación tardó 30 minutos y la
 * pantalla dejó de seguirla a los pocos segundos. El sondeo anterior se rendía
 * tras cinco fallos seguidos (~10 s de red mala) y además, ante un 401, el
 * interceptor recargaba la página entera hacia /login. Las dos cosas juntas
 * hacen que quien está mirando una carga larga la pierda de vista justo cuando
 * más importa. Acá están las dos decisiones que lo evitan:
 *
 *  1. **Mientras la carga no sea final, no se abandona.** Un corte de red o un
 *     5xx se reintenta con una espera que crece (2 → 30 s) y se avisa
 *     «Reconectando…»; nunca se declara un error definitivo por eso.
 *  2. **Solo se deja de preguntar ante una respuesta que no va a cambiar**:
 *     403 (no tenés permiso), 404 (esa carga no existe) o 401 (la sesión
 *     venció). Y el 401 NO redirige: se avisa sin sacar a nadie de la pantalla.
 */

// Estados finales: al llegar a uno de estos el sondeo se detiene solo.
export const ESTADOS_FINALES = ['OK', 'BLOQUEADA', 'FALLIDA'];
export const esFinal = (estado) => ESTADOS_FINALES.includes(estado);

/** Estados de una carga que todavía está trabajando (o esperando turno). */
export const ESTADOS_EN_CURSO = ['EN_COLA', 'EN_PROCESO'];
export const estaEnCurso = (estado) => ESTADOS_EN_CURSO.includes(estado);

export const ESPERA_MIN_MS = 2000;
export const ESPERA_MAX_MS = 30000;

/**
 * Espera antes del siguiente intento tras `fallos` fallos SEGUIDOS.
 * 1 → 2 s, 2 → 4 s, 3 → 8 s, 4 → 16 s, 5 o más → 30 s (tope).
 * Con 0 fallos devuelve la espera mínima (el ritmo normal del sondeo).
 */
export function esperaReconexion(fallos) {
  const n = Math.max(0, Math.floor(Number(fallos) || 0));
  if (n <= 1) return ESPERA_MIN_MS;
  return Math.min(ESPERA_MAX_MS, ESPERA_MIN_MS * 2 ** (n - 1));
}

/**
 * Qué hacer con un error del sondeo.
 *
 * @returns {'sesion'|'definitivo'|'transitorio'}
 *   - `sesion`: 401, la sesión venció. Se deja de preguntar y se avisa, sin
 *     redirigir (el que redirige es el interceptor, y estas peticiones van
 *     marcadas para que no lo haga).
 *   - `definitivo`: 4xx que no mejora por insistir (403, 404, 422…).
 *   - `transitorio`: sin respuesta (red, VPN, servidor reiniciando), 408, 429
 *     o 5xx. Se reintenta con espera creciente, sin límite de intentos.
 */
export function clasificarErrorSondeo(e) {
  const st = e?.response?.status;
  if (!st) return 'transitorio';
  if (st === 401) return 'sesion';
  if (st === 408 || st === 429) return 'transitorio';
  if (st >= 400 && st < 500) return 'definitivo';
  return 'transitorio';
}
