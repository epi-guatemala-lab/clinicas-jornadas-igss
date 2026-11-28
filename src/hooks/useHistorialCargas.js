import { useCallback, useEffect, useRef, useState } from 'react';
import { apiListCargas } from '../api/endpoints';
import { describirError } from '../utils/apiError';
import { clasificarErrorSondeo, esperaReconexion, estaEnCurso } from '../utils/sondeo';

const REFRESCO_EN_CURSO_MS = 5000;

/**
 * El historial de cargas, vivo.
 *
 * El 27-nov, después de aplicar, el historial NO se refrescó: la primera fila
 * siguió siendo la previsualización #16 «Correcta», y abrirla fue lo que dejó
 * de seguir la aplicación #17. Ahora se vuelve a pedir:
 *  - al instante cuando la pantalla avisa que creó o aplicó una carga
 *    (`recargar`, o un cambio de `token`);
 *  - cada 5 s mientras alguna fila siga en curso, hasta que todas terminen;
 *  - y si la consulta falla con una carga en curso (red caída, servidor
 *    reiniciando), se sigue intentando con espera creciente: un historial que
 *    se congela con un error a mitad de una carga es otra forma de perderla.
 *
 * @param {{token?:any, limite?:number}} opts `token`: cualquier valor que,
 *        al cambiar, fuerza una recarga (por ejemplo, la carga activa).
 */
export function useHistorialCargas({ token = 0, limite = 20 } = {}) {
  const [filas, setFilas] = useState([]);
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [reintentando, setReintentando] = useState(false);
  const timerRef = useRef(null);
  const filasRef = useRef([]);
  const fallosRef = useRef(0);
  const vivoRef = useRef(true);
  const pedidoRef = useRef(0);

  const recargar = useCallback(async () => {
    clearTimeout(timerRef.current);
    timerRef.current = null;
    const mio = ++pedidoRef.current;
    setCargando(true);
    let espera = null;
    try {
      const r = await apiListCargas(limite);
      if (!vivoRef.current || mio !== pedidoRef.current) return;
      const lista = Array.isArray(r) ? r : (r?.data || []);
      filasRef.current = lista;
      fallosRef.current = 0;
      setFilas(lista);
      setError(null);
      setReintentando(false);
      if (lista.some((f) => estaEnCurso(f?.estado))) espera = REFRESCO_EN_CURSO_MS;
    } catch (e) {
      if (!vivoRef.current || mio !== pedidoRef.current) return;
      setError(describirError(e, 'leer el historial'));
      // Sin respuesta o 5xx con alguna carga en curso: se insiste solo.
      if (clasificarErrorSondeo(e) === 'transitorio' && filasRef.current.some((f) => estaEnCurso(f?.estado))) {
        fallosRef.current += 1;
        espera = esperaReconexion(fallosRef.current);
      }
      setReintentando(espera != null);
    } finally {
      if (vivoRef.current && mio === pedidoRef.current) setCargando(false);
    }
    if (vivoRef.current && mio === pedidoRef.current && espera != null) {
      timerRef.current = setTimeout(recargar, espera);
    }
  }, [limite]);

  useEffect(() => {
    vivoRef.current = true;
    recargar();
  }, [recargar, token]);

  useEffect(() => () => {
    vivoRef.current = false;
    clearTimeout(timerRef.current);
  }, []);

  /** La carga con ese id, si está en lo cargado (para los rótulos «Aplicada en #N»). */
  const buscar = useCallback((id) => filas.find((f) => f.id === id) || null, [filas]);

  return { filas, error, cargando, reintentando, recargar, buscar };
}
