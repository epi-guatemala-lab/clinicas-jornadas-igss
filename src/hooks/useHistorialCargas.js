import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiListCargas } from '../api/endpoints';
import { CargaEstadoContext } from '../context/CargaEstadoContext';
import { describirError } from '../utils/apiError';
import { crearHistorialVivo } from '../utils/historialVivo';

/**
 * El historial de cargas, vivo.
 *
 * El 27-nov, después de aplicar, el historial NO se refrescó: la primera fila
 * siguió siendo la previsualización #16 «Correcta», y abrirla fue lo que dejó
 * de seguir la aplicación #17. Ahora se vuelve a pedir al instante cuando la
 * pantalla avisa que creó o aplicó una carga (`recargar`, o un cambio de
 * `token`), cada 5 s mientras alguna fila siga en curso, y con espera
 * creciente si falla a mitad de una carga.
 *
 * Esos refrescos corren solos: con la sesión vencida no recargan la página
 * (van marcados `sinRedirigir401`), se detienen y la franja global avisa.
 * La lógica y sus pruebas están en `utils/historialVivo`.
 *
 * @param {{token?:any, limite?:number}} opts `token`: cualquier valor que,
 *        al cambiar, fuerza una recarga (por ejemplo, la carga activa).
 */
export function useHistorialCargas({ token = 0, limite = 20 } = {}) {
  const ctx = useContext(CargaEstadoContext);
  // Por referencia: el controlador se crea una sola vez y tiene que usar los
  // valores vigentes.
  const marcarRef = useRef(null);
  marcarRef.current = ctx?.marcarSesionVencida;
  const limiteRef = useRef(limite);
  limiteRef.current = limite;

  const [estado, setEstado] = useState({
    filas: [], error: null, cargando: true, reintentando: false,
  });

  const ctlRef = useRef(null);
  if (!ctlRef.current) {
    ctlRef.current = crearHistorialVivo({
      listar: (cfg) => apiListCargas(limiteRef.current, cfg),
      alCambiar: (parcial) => setEstado((prev) => ({ ...prev, ...parcial })),
      alSesionVencida: () => marcarRef.current?.(),
      describir: (e) => describirError(e, 'leer el historial'),
    });
  }

  useEffect(() => {
    ctlRef.current.recargar();
  }, [token, limite]);

  useEffect(() => {
    const ctl = ctlRef.current;
    return () => ctl.detener();
  }, []);

  const recargar = useCallback(() => ctlRef.current.recargar(), []);

  const { filas } = estado;
  /** La carga con ese id, si está en lo cargado (para los rótulos «Aplicada en #N»). */
  const buscar = useCallback((id) => filas.find((f) => f.id === id) || null, [filas]);

  return { ...estado, recargar, buscar };
}
