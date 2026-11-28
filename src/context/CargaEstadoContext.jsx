import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { apiEstadoCarga } from '../api/endpoints';
import { useAuth } from '../hooks/useAuth';
import {
  CLAVE_CERRADAS, agregarCerrada, claveFranja, franjaActiva, franjaFinal,
  hayVersionNueva, intervaloSondeo, normalizarEstado,
} from '../utils/estadoCarga';
import { clasificarErrorSondeo } from '../utils/sondeo';

/**
 * Estado global de las cargas de datos: lo que pasa en el servidor, visto
 * desde CUALQUIER pantalla del portal.
 *
 * Por qué existe (27-nov-2026): la carga #17 tardó 30 minutos y solo la
 * pantalla de carga la seguía. Bastó un «Ver» en otra fila del historial para
 * que esa pantalla la soltara, y el resto del portal nunca supo nada: quien
 * cargó creyó que había terminado y Epidemiología mostró cifras a medias sin
 * avisar. Acá se pregunta en UN solo lugar, para todos, y ninguna acción de
 * una pantalla puede hacer que se deje de preguntar.
 *
 * - Sondea `GET /api/cargas/estado`: cada 20 s en reposo y cada 5 s con una
 *   aplicación o un cierre en curso; nada con la pestaña oculta.
 * - Esas peticiones van marcadas para que un 401 NO recargue la página (ver
 *   api/client.js): se avisa «tu sesión venció» y se deja de preguntar.
 *   403, 404 y los cortes de red no se anuncian: no son de quien mira.
 * - `dataVersion` sube cuando alguien toca «Actualizar datos»; `useApi` lo
 *   tiene en sus dependencias, así que todas las pantallas montadas vuelven a
 *   pedir sus datos sin recargar.
 */
export const CargaEstadoContext = createContext(null);

const CLAVE_VISTAS = 'jornadas_cargas_vistas';   // sessionStorage: muere con la pestaña
const MAX_VISTAS = 20;

// El almacenamiento del navegador puede no existir o tirar error (navegación
// privada, cuota llena): nada de esto es imprescindible, así que se degrada a
// «no se recuerda» en vez de romper el portal.
function leer(almacen, clave, porDefecto) {
  try {
    const v = window[almacen].getItem(clave);
    return v ? JSON.parse(v) : porDefecto;
  } catch {
    return porDefecto;
  }
}
function guardar(almacen, clave, valor) {
  try { window[almacen].setItem(clave, JSON.stringify(valor)); } catch { /* sin almacenamiento */ }
}

const pestanaVisible = () => (typeof document === 'undefined' ? true : !document.hidden);

export function CargaEstadoProvider({ children }) {
  const { user } = useAuth();
  const esAdmin = user?.rol === 'admin';

  const [estado, setEstado] = useState(() => normalizarEstado(null));
  const [respondio, setRespondio] = useState(false);
  const [sesionVencida, setSesionVencida] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const [cerradas, setCerradas] = useState(() => leer('localStorage', CLAVE_CERRADAS, []));
  // Cargas que ESTA pestaña vio en curso, con su modo y tipo: el aviso de
  // «terminó» solo tiene sentido para quien la vio trabajando (si alguien entra
  // después, sus pantallas ya traen los datos nuevos). Sobrevive a recargar.
  const [vistas, setVistas] = useState(() => leer('sessionStorage', CLAVE_VISTAS, []));

  const estadoRef = useRef(estado);
  const rapidosRef = useRef(0);
  const consultarRef = useRef(() => {});

  const marcarVista = useCallback((cargaId, { modo = null, tipo = null } = {}) => {
    if (cargaId == null) return;
    setVistas((prev) => {
      const previa = prev.find((v) => v.carga_id === cargaId);
      if (previa && previa.modo === (modo ?? previa.modo) && previa.tipo === (tipo ?? previa.tipo)) {
        return prev;
      }
      const sig = [...prev.filter((v) => v.carga_id !== cargaId),
        { carga_id: cargaId, modo: modo ?? previa?.modo ?? null, tipo: tipo ?? previa?.tipo ?? null }]
        .slice(-MAX_VISTAS);
      guardar('sessionStorage', CLAVE_VISTAS, sig);
      return sig;
    });
  }, []);

  // Al cambiar de usuario (o volver a entrar) se vuelve a preguntar desde cero.
  useEffect(() => { setSesionVencida(false); }, [user]);

  useEffect(() => {
    if (!user || sesionVencida) {
      consultarRef.current = () => {};
      return undefined;
    }
    let vivo = true;
    let timer = null;
    let enVuelo = false;
    let otraVez = false;

    const programar = (ms) => {
      clearTimeout(timer);
      timer = null;
      if (vivo && ms != null) timer = setTimeout(consultar, ms);
    };

    async function consultar() {
      // Nunca dos consultas a la vez: si alguien pide refrescar con una en
      // vuelo, se repite apenas vuelva (así no se arman dos cadenas de sondeo).
      if (enVuelo) { otraVez = true; return; }
      clearTimeout(timer);
      timer = null;
      if (!pestanaVisible()) return;          // pausa: al volver a la pestaña se retoma
      enVuelo = true;
      let siguiente = null;
      try {
        const raw = await apiEstadoCarga({ sinRedirigir401: true });
        if (!vivo) return;
        const e = normalizarEstado(raw);
        estadoRef.current = e;
        setEstado(e);
        setRespondio(true);
        if (e.activa && e.carga_id != null) marcarVista(e.carga_id, { modo: e.modo, tipo: e.tipo });
        siguiente = intervaloSondeo(e, { visible: pestanaVisible(), rapido: rapidosRef.current > 0 });
      } catch (err) {
        if (!vivo) return;
        const clase = clasificarErrorSondeo(err);
        if (clase === 'sesion') {
          setSesionVencida(true);              // el efecto se desarma solo
          return;
        }
        // 403/404: este usuario o este servidor no lo tienen, y no va a
        // cambiar; se calla. Red o 5xx: se calla y se sigue preguntando.
        if (clase === 'transitorio') {
          siguiente = intervaloSondeo(estadoRef.current,
            { visible: pestanaVisible(), rapido: rapidosRef.current > 0 });
        }
      } finally {
        enVuelo = false;
      }
      if (!vivo) return;
      if (otraVez) { otraVez = false; consultar(); return; }
      programar(siguiente);
    }

    const alCambiarVisibilidad = () => {
      if (pestanaVisible()) consultar();
      else { clearTimeout(timer); timer = null; }
    };

    consultarRef.current = consultar;
    document.addEventListener('visibilitychange', alCambiarVisibilidad);
    consultar();
    return () => {
      vivo = false;
      clearTimeout(timer);
      consultarRef.current = () => {};
      document.removeEventListener('visibilitychange', alCambiarVisibilidad);
    };
  }, [user, sesionVencida, marcarVista]);

  /** Pregunta YA (tras crear o aplicar una carga, para no esperar 20 s). */
  const refrescarEstado = useCallback(() => { consultarRef.current(); }, []);

  /**
   * Una pantalla que sigue una carga de cerca (Carga de datos, análisis de
   * una jornada) pide el ritmo rápido mientras está montada. Devuelve la
   * función que lo libera.
   */
  const registrarRapido = useCallback(() => {
    rapidosRef.current += 1;
    consultarRef.current();
    return () => { rapidosRef.current = Math.max(0, rapidosRef.current - 1); };
  }, []);

  const marcarSesionVencida = useCallback(() => setSesionVencida(true), []);

  const cerrarFranja = useCallback((cargaId, fase) => {
    if (cargaId == null) return;
    setCerradas((prev) => {
      const sig = agregarCerrada(prev, claveFranja(cargaId, fase));
      guardar('localStorage', CLAVE_CERRADAS, sig);
      return sig;
    });
  }, []);

  /** «Actualizar datos»: todas las pantallas montadas vuelven a pedir lo suyo. */
  const actualizarDatos = useCallback((cargaIdFinal = null) => {
    setDataVersion((v) => v + 1);
    if (cargaIdFinal != null) cerrarFranja(cargaIdFinal, 'final');
  }, [cerrarFranja]);

  // Qué franja corresponde mostrar ahora (o ninguna).
  const franja = useMemo(() => {
    if (!user) return null;
    const ahoraMs = Date.now();
    if (estado.activa) {
      if (cerradas.includes(claveFranja(estado.carga_id, 'activa'))) return null;
      return franjaActiva(estado, { esAdmin, ahoraMs });
    }
    // Terminó: con el servidor nuevo manda `ultima`; con el anterior (que no
    // la manda) se usa la última que esta pestaña vio en curso.
    let candidata = null;
    if (estado.trae_ultima) {
      const u = estado.ultima;
      const vista = u ? vistas.find((v) => v.carga_id === u.carga_id) : null;
      if (u && vista) candidata = franjaFinal(u, vista, { esAdmin, ahoraMs });
    } else if (respondio && vistas.length) {
      candidata = franjaFinal(null, vistas[vistas.length - 1], { esAdmin, ahoraMs });
    }
    if (!candidata || cerradas.includes(claveFranja(candidata.carga_id, 'final'))) return null;
    return candidata;
  }, [user, estado, esAdmin, cerradas, vistas, respondio]);

  const valor = useMemo(() => ({
    estado,
    respondio,
    sesionVencida,
    versionNueva: hayVersionNueva(estado.api_version),
    franja,
    dataVersion,
    actualizarDatos,
    cerrarFranja,
    refrescarEstado,
    registrarRapido,
    marcarVista,
    marcarSesionVencida,
  }), [estado, respondio, sesionVencida, franja, dataVersion, actualizarDatos, cerrarFranja,
    refrescarEstado, registrarRapido, marcarVista, marcarSesionVencida]);

  return <CargaEstadoContext.Provider value={valor}>{children}</CargaEstadoContext.Provider>;
}

/** El contexto; fuera del proveedor devuelve null (pruebas, pantallas sueltas). */
export const useCargaEstado = () => useContext(CargaEstadoContext);

/** Pide el sondeo rápido mientras el componente que lo llama esté montado. */
export function useSondeoRapido() {
  const ctx = useContext(CargaEstadoContext);
  const registrar = ctx?.registrarRapido;
  useEffect(() => (registrar ? registrar() : undefined), [registrar]);
}
