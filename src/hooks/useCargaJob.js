import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiGetCarga } from '../api/endpoints';
import { CargaEstadoContext } from '../context/CargaEstadoContext';
import {
  ESPERA_MIN_MS, ESTADOS_FINALES, clasificarErrorSondeo, esFinal, esperaReconexion,
} from '../utils/sondeo';

// Se re-exportan desde acá porque las pantallas ya los importaban de este hook.
export { ESTADOS_FINALES, esFinal };

/**
 * Sondea `GET /api/cargas/{id}` cada 2 s hasta que la carga termina.
 *
 * - Encadena `setTimeout` (no `setInterval`): nunca se solapan dos consultas
 *   si el servidor tarda, que era lo que dejaba peticiones en cola.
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
  const marcarSesionVencida = ctx?.marcarSesionVencida;
  const [carga, setCarga] = useState(null);
  const [error, setError] = useState(null);
  const [sondeando, setSondeando] = useState(false);
  const [reconectando, setReconectando] = useState(false);
  const [sesionVencida, setSesionVencida] = useState(false);

  const timerRef = useRef(null);
  const vivoRef = useRef(true);
  const fallosRef = useRef(0);
  // Con qué carga se está trabajando AHORA: una respuesta que llega tarde de
  // la carga anterior (se tocó «Ver» en otra fila) no puede pisar la nueva.
  const idRef = useRef(cargaId);

  const limpiar = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const consultar = useCallback(async (id) => {
    let espera = ESPERA_MIN_MS;
    try {
      const data = await apiGetCarga(id, { sinRedirigir401: true });
      if (!vivoRef.current || idRef.current !== id) return;
      fallosRef.current = 0;
      setError(null);
      setReconectando(false);
      setCarga(data);
      if (esFinal(data?.estado)) {
        setSondeando(false);
        return;                      // fin: no se reprograma
      }
    } catch (e) {
      if (!vivoRef.current || idRef.current !== id) return;
      const clase = clasificarErrorSondeo(e);
      if (clase === 'sesion') {
        setSesionVencida(true);
        setReconectando(false);
        setSondeando(false);
        marcarSesionVencida?.();
        return;
      }
      // Un 403/404 no se arregla reintentando: es «no tenés permiso» o «esa
      // carga no existe». Insistir solo deja al usuario frente a una pantalla
      // vacía sin saber qué pasó.
      if (clase === 'definitivo') {
        setError(e);
        setReconectando(false);
        setSondeando(false);
        return;
      }
      fallosRef.current += 1;
      setReconectando(true);
      espera = esperaReconexion(fallosRef.current);
    }
    if (!vivoRef.current || idRef.current !== id) return;
    timerRef.current = setTimeout(() => consultar(id), espera);
  }, [marcarSesionVencida]);

  useEffect(() => {
    vivoRef.current = true;
    idRef.current = cargaId;
    limpiar();
    fallosRef.current = 0;
    setReconectando(false);
    setSesionVencida(false);
    setError(null);
    // La carga anterior no se muestra mientras llega la nueva: es otra carga.
    setCarga(null);
    if (!cargaId) {
      setSondeando(false);
      return undefined;
    }
    setSondeando(true);
    consultar(cargaId);
    return () => {
      vivoRef.current = false;
      limpiar();
    };
  }, [cargaId, consultar, limpiar]);

  // Desmontaje definitivo (por si el efecto de arriba ya corrió su limpieza).
  useEffect(() => () => { vivoRef.current = false; limpiar(); }, [limpiar]);

  const refrescar = useCallback(() => {
    if (!cargaId) return;
    vivoRef.current = true;
    fallosRef.current = 0;
    limpiar();
    setError(null);
    setSesionVencida(false);
    setSondeando(true);
    consultar(cargaId);
  }, [cargaId, consultar, limpiar]);

  return { carga, error, sondeando, reconectando, sesionVencida, refrescar };
}
