import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiGetCarga } from '../api/endpoints';
import { CargaEstadoContext } from '../context/CargaEstadoContext';
import { crearSeguimientoCarga } from '../utils/seguimientoCarga';
import { ESTADOS_FINALES, esFinal } from '../utils/sondeo';

// Se re-exportan desde acá porque las pantallas ya los importaban de este hook.
export { ESTADOS_FINALES, esFinal };

/**
 * Sondea `GET /api/cargas/{id}` cada 2 s hasta que la carga termina.
 *
 * - Encadena `setTimeout` (no `setInterval`): nunca se solapan dos consultas
 *   si el servidor tarda, que era lo que dejaba peticiones en cola.
 * - Nunca quedan dos cadenas de sondeo ni un temporizador huérfano, tampoco
 *   con StrictMode ni con «Reintentar» a mitad de una consulta: cada arranque
 *   abre una generación nueva y solo cuenta la vigente (ver
 *   `utils/seguimientoCarga`, donde está la lógica y sus pruebas).
 * - Se detiene solo al llegar a un estado final y limpia el temporizador al
 *   desmontar: no quedan sondeos vivos si el usuario cambia de pantalla.
 * - **No se rinde mientras la carga no sea final** (nov-2026). Antes abandonaba
 *   tras cinco fallos seguidos (~10 s de red mala), y una aplicación dura
 *   hasta media hora: un bache de red la dejaba sin seguimiento y con un error
 *   rojo que parecía decir que la carga había fallado. Ahora un corte o un 5xx
 *   se reintenta con espera creciente (2 → 30 s) y se avisa con
 *   `reconectando`; al volver la red, sigue solo.
 * - Solo se detiene por un error que no va a cambiar: 403/404 (`error`) o 401
 *   (`sesionVencida`). El 401 NO recarga la página: la petición va marcada y
 *   se avisa a la franja global para que diga «tu sesión venció».
 *
 * @param {number|null} cargaId id devuelto por POST /api/cargas
 * @returns {{carga:object|null, error:object|null, sondeando:boolean,
 *            reconectando:boolean, sesionVencida:boolean, refrescar:Function}}
 */
export function useCargaJob(cargaId) {
  const ctx = useContext(CargaEstadoContext);
  // Por referencia: el controlador se crea una sola vez y tiene que llamar a
  // la versión vigente.
  const marcarRef = useRef(null);
  marcarRef.current = ctx?.marcarSesionVencida;
  const [estado, setEstado] = useState({
    carga: null, error: null, sondeando: false, reconectando: false, sesionVencida: false,
  });

  const ctlRef = useRef(null);
  if (!ctlRef.current) {
    ctlRef.current = crearSeguimientoCarga({
      obtener: apiGetCarga,
      alCambiar: (parcial) => setEstado((prev) => ({ ...prev, ...parcial })),
      alSesionVencida: () => marcarRef.current?.(),
    });
  }

  useEffect(() => {
    const ctl = ctlRef.current;
    ctl.seguir(cargaId);
    return () => ctl.detener();
  }, [cargaId]);

  const refrescar = useCallback(() => ctlRef.current.refrescar(), []);

  return { ...estado, refrescar };
}
