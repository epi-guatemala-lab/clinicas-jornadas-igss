import { clasificarErrorSondeo, esperaReconexion, estaEnCurso } from './sondeo';

export const REFRESCO_EN_CURSO_MS = 5000;

/** Lo que dice el historial cuando la sesión venció (el aviso global dice el resto). */
export const ERROR_HISTORIAL_SESION = {
  titulo: 'Tu sesión venció',
  detalle: '',
  sugerencia: 'Volvé a entrar con el botón del aviso para ver el historial al día.',
  codigo: null,
};

/**
 * El historial de cargas, vivo, sin React (lo envuelve
 * `hooks/useHistorialCargas`; acá se puede probar con un reloj de mentira).
 *
 * El 27-nov, después de aplicar, el historial NO se refrescó: la primera fila
 * siguió siendo la previsualización #16 «Correcta», y abrirla fue lo que dejó
 * de seguir la aplicación #17. Ahora se vuelve a pedir:
 *  - al instante cuando la pantalla avisa que creó o aplicó una carga;
 *  - cada 5 s mientras alguna fila siga en curso, hasta que todas terminen;
 *  - y si la consulta falla con una carga en curso (red caída, servidor
 *    reiniciando), se sigue intentando con espera creciente.
 *
 * Ese refresco corre SOLO, en segundo plano, así que va marcado
 * `sinRedirigir401`: con el token vencido, recargaba la página hacia /login
 * en medio de lo que la persona estuviera haciendo (lo encontró la revisión de
 * nov-2026). Ante un 401 se detiene, avisa que la sesión venció
 * (`alSesionVencida`) y no vuelve a preguntar solo.
 *
 * Como en `utils/seguimientoCarga`, cada recarga abre una generación nueva:
 * una respuesta vieja no pisa a una nueva y nunca quedan dos temporizadores.
 *
 * @param {{
 *   listar: (cfg:object) => Promise<object[]|{data:object[]}>,
 *   alCambiar: (parcial:object) => void,
 *   alSesionVencida?: () => void,
 *   describir: (e:Error) => object,
 *   programar?: (fn:Function, ms:number) => any,
 *   cancelar?: (t:any) => void,
 * }} deps `alCambiar` recibe solo las claves que cambian de
 *   {filas, error, cargando, reintentando}.
 */
export function crearHistorialVivo({
  listar, alCambiar, alSesionVencida, describir,
  programar = (fn, ms) => setTimeout(fn, ms),
  cancelar = (t) => clearTimeout(t),
}) {
  let generacion = 0;
  let timer = null;
  let filas = [];
  let fallos = 0;

  const quitarTemporizador = () => {
    if (timer != null) {
      cancelar(timer);
      timer = null;
    }
  };

  async function recargar() {
    generacion += 1;
    const gen = generacion;
    quitarTemporizador();
    alCambiar({ cargando: true });
    let espera = null;
    try {
      const r = await listar({ sinRedirigir401: true });
      if (gen !== generacion) return;
      const lista = Array.isArray(r) ? r : (r?.data || []);
      filas = lista;
      fallos = 0;
      alCambiar({ filas: lista, error: null, reintentando: false, cargando: false });
      if (lista.some((f) => estaEnCurso(f?.estado))) espera = REFRESCO_EN_CURSO_MS;
    } catch (e) {
      if (gen !== generacion) return;
      const clase = clasificarErrorSondeo(e);
      if (clase === 'sesion') {
        // Con la sesión vencida, insistir solo junta más 401: se deja de
        // preguntar hasta que la persona vuelva a entrar.
        alCambiar({ error: ERROR_HISTORIAL_SESION, reintentando: false, cargando: false });
        alSesionVencida?.();
        return;
      }
      // Sin respuesta o 5xx con alguna carga en curso: se insiste solo. Un
      // historial que se congela con un error a mitad de una carga es otra
      // forma de perderla.
      if (clase === 'transitorio' && filas.some((f) => estaEnCurso(f?.estado))) {
        fallos += 1;
        espera = esperaReconexion(fallos);
      }
      alCambiar({ error: describir(e), reintentando: espera != null, cargando: false });
    }
    if (gen !== generacion || espera == null) return;
    quitarTemporizador();
    timer = programar(() => {
      timer = null;
      recargar();
    }, espera);
  }

  return {
    recargar,
    /** Desmontaje: lo que esté en vuelo ya no cuenta y no queda nada programado. */
    detener() {
      generacion += 1;
      quitarTemporizador();
    },
  };
}
