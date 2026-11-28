import {
  ESPERA_MIN_MS, clasificarErrorSondeo, esFinal, esperaReconexion,
} from './sondeo';

/**
 * El sondeo de `GET /api/cargas/{id}` hasta que la carga termina, sin React
 * (lo envuelve `hooks/useCargaJob`; acá se puede probar con un reloj de
 * mentira).
 *
 * La regla que no se puede romper: **nunca dos cadenas de sondeo vivas ni un
 * temporizador huérfano.** Antes la vigencia de una respuesta se decidía por
 * «el hook sigue montado» y «es la misma carga». Con eso, una respuesta que
 * llegaba tarde de una corrida anterior del efecto (StrictMode la monta dos
 * veces en desarrollo) o de antes de un «Reintentar» pasaba el control y
 * programaba un segundo temporizador encima del primero, que quedaba sin
 * nadie que lo cancelara: dos consultas cada 2 s sobre la misma carga.
 *
 * Ahora cada arranque (`seguir`, `refrescar`) y cada `detener` abre una
 * GENERACIÓN nueva. Una consulta solo cuenta si su generación sigue siendo la
 * vigente, y antes de programar la siguiente se cancela cualquier temporizador
 * que hubiera.
 *
 * Lo demás es lo de siempre (ver `utils/sondeo`): no se rinde mientras la
 * carga no sea final (un corte se reintenta con espera creciente y avisa
 * `reconectando`), se detiene en un estado final, en un 403/404 (`error`) o en
 * un 401 (`sesionVencida`, sin recargar la página: la petición va marcada).
 *
 * @param {{
 *   obtener: (id:number, cfg:object) => Promise<object>,
 *   alCambiar: (parcial:object) => void,
 *   alSesionVencida?: () => void,
 *   programar?: (fn:Function, ms:number) => any,
 *   cancelar?: (t:any) => void,
 * }} deps `alCambiar` recibe solo las claves que cambian de
 *   {carga, error, sondeando, reconectando, sesionVencida}.
 */
export function crearSeguimientoCarga({
  obtener, alCambiar, alSesionVencida,
  programar = (fn, ms) => setTimeout(fn, ms),
  cancelar = (t) => clearTimeout(t),
}) {
  let generacion = 0;
  let timer = null;
  let id = null;
  let fallos = 0;

  const quitarTemporizador = () => {
    if (timer != null) {
      cancelar(timer);
      timer = null;
    }
  };

  async function consultar(gen) {
    let espera = ESPERA_MIN_MS;
    try {
      const data = await obtener(id, { sinRedirigir401: true });
      if (gen !== generacion) return;
      fallos = 0;
      if (esFinal(data?.estado)) {
        alCambiar({ carga: data, error: null, reconectando: false, sondeando: false });
        return;                      // fin: no se reprograma
      }
      alCambiar({ carga: data, error: null, reconectando: false });
    } catch (e) {
      if (gen !== generacion) return;
      const clase = clasificarErrorSondeo(e);
      if (clase === 'sesion') {
        alCambiar({ sesionVencida: true, reconectando: false, sondeando: false });
        alSesionVencida?.();
        return;
      }
      // Un 403/404 no se arregla reintentando: es «no tenés permiso» o «esa
      // carga no existe». Insistir solo deja al usuario frente a una pantalla
      // vacía sin saber qué pasó.
      if (clase === 'definitivo') {
        alCambiar({ error: e, reconectando: false, sondeando: false });
        return;
      }
      fallos += 1;
      alCambiar({ reconectando: true });
      espera = esperaReconexion(fallos);
    }
    if (gen !== generacion) return;
    quitarTemporizador();
    timer = programar(() => {
      timer = null;
      consultar(gen);
    }, espera);
  }

  return {
    /** Empieza a seguir otra carga (o ninguna, con null). La anterior se suelta. */
    seguir(nuevoId) {
      generacion += 1;
      quitarTemporizador();
      id = nuevoId || null;
      fallos = 0;
      // La carga anterior no se muestra mientras llega la nueva: es otra carga.
      alCambiar({
        carga: null, error: null, reconectando: false, sesionVencida: false, sondeando: Boolean(id),
      });
      if (id) consultar(generacion);
    },
    /** «Reintentar»: vuelve a preguntar ya, sin dejar viva la cadena anterior. */
    refrescar() {
      if (!id) return;
      generacion += 1;
      quitarTemporizador();
      fallos = 0;
      alCambiar({ error: null, sesionVencida: false, sondeando: true });
      consultar(generacion);
    },
    /** Desmontaje: lo que esté en vuelo ya no cuenta y no queda nada programado. */
    detener() {
      generacion += 1;
      quitarTemporizador();
    },
  };
}
