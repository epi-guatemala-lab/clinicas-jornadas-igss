import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiAplicarCarga, apiCrearCarga, descartarSubida } from '../api/endpoints';
import { useAuth } from '../hooks/useAuth';
import { useCargaJob, esFinal } from '../hooks/useCargaJob';
import { useHistorialCargas } from '../hooks/useHistorialCargas';
import { useCargaEstado, useSondeoRapido } from '../context/CargaEstadoContext';
import { datosDeError, describirError } from '../utils/apiError';
import {
  estadoDeAplicacion, etiquetaEstadoCarga, fmtBytes, ofreceAplicarCarga, reconciliacionDe,
  resultadoCarga, separarBloqueoEmpresa, textoDuracionEsperada, ultimaAplicacionParecida,
} from '../utils/carga';
import { avisoSiHayCargaEnCurso } from '../utils/carrilCarga';
import { fmtN } from '../utils/format';
import { estaEnCurso } from '../utils/sondeo';
import ResumenCarga from '../components/cargas/ResumenCarga';
import BloqueAplicar from '../components/cargas/BloqueAplicar';
import BloqueosCarga from '../components/cargas/BloqueosCarga';
import ConflictosCarga from '../components/cargas/ConflictosCarga';
import DescargarOriginal from '../components/cargas/DescargarOriginal';
import HistorialCargas from '../components/cargas/HistorialCargas';
import PanelCargaEnCurso from '../components/cargas/PanelCargaEnCurso';
import ProgresoSubida from '../components/cargas/ProgresoSubida';
import ReconciliacionCarga from '../components/cargas/ReconciliacionCarga';
import TamizajesPendientes from '../components/cargas/TamizajesPendientes';

const EXTENSIONES = ['.xlsx', '.xlsm'];
// Un pelo por debajo de config.CARGA_MAX_MB (120) a propósito: el servidor
// corta por Content-Length, que es el archivo MÁS la envoltura multipart
// (~176 bytes). Con el mismo número de los dos lados, un archivo de exactamente
// 120 MB pasa el filtro de acá y allá lo rechaza un 413 que sale ANTES de leer
// el cuerpo — o sea, la barra congelada otra vez. El maestro real pesa ~34 MB,
// así que este margen no le quita nada a nadie.
const LIMITE_MB = 119;   // config.CARGA_MAX_MB del backend es 120

/**
 * Carga de datos — el Excel maestro (BASE_EPIDE) en una sola pantalla.
 *
 * Reemplaza al acordeón escondido dentro de Epidemiología: la carga ya no toca
 * solo el tamizaje, sino jornadas, empresas, personal, viáticos y laboratorio,
 * así que vive en su propia sección del menú y no colgando de un tablero.
 *
 * Tres cosas que esta pantalla NO puede hacer, porque desde acá se decide
 * sobrescribir datos reales:
 *  1. Decir «ya estaba cargado, no cambió nada» mirando solo la capa
 *     epidemiológica: la operativa vuelve a escribir aunque el archivo sea el
 *     mismo (ver `resultadoCarga`).
 *  2. Enterrar lo que SÍ se sobrescribe debajo de lo meramente informativo.
 *  3. Prometerle a quien no puede cargar un formulario que el servidor le va a
 *     rechazar: el visor de solo lectura ve el historial, no el formulario.
 *
 * El archivo se sube UNA sola vez: la aplicación reusa el que quedó en el
 * servidor de la previsualización (`POST /api/cargas/{id}/aplicar`). Subir
 * 34 MB desde una máquina real toma unos 80 segundos, así que hacerlo dos
 * veces era minuto y medio de espera regalado.
 *
 * Lo que cambió tras el 27-nov-2026 (la carga #17 tardó 30 minutos y quien la
 * hizo la perdió de vista al tocar «Ver» en la previsualización #16):
 *  - El panel «Carga en curso» sale del estado GLOBAL, no de la carga abierta:
 *    nada de lo que se toque acá lo esconde, y al entrar se engancha solo a la
 *    carga que esté trabajando.
 *  - El historial se refresca al instante tras previsualizar o aplicar, y cada
 *    5 s mientras haya una fila en curso.
 *  - Una previsualización revisada no es «Correcta» en verde: es «Revisada,
 *    sin aplicar» o dice en qué carga se aplicó.
 *  - Los errores se leen por su código, y el archivo solo se reenvía si el
 *    servidor dice que venció (`ARCHIVO_VENCIDO`): reenviarlo por cualquier
 *    410 podía aplicar dos veces la misma previsualización.
 *  - Con el servidor que guarda el archivo de cada carga, una previsualización
 *    se puede aplicar también abierta desde el historial o tras recargar la
 *    página, si el servidor dice que se puede (`puede_aplicar`).
 */
export default function Cargas() {
  const { user, canWrite } = useAuth();
  const esAdminEditor = user?.rol === 'admin' && canWrite;
  const [archivo, setArchivo] = useState(null);
  // Qué tipo de carga se eligió antes de elegir el archivo: 'EPIDEMIOLOGIA' o 'MAESTRO'.
  const [tipoCarga, setTipoCarga] = useState(null);
  // Segunda confirmación para aplicar una carga completa.
  const [entiendeCompleta, setEntiendeCompleta] = useState(false);
  const [textoCompleta, setTextoCompleta] = useState('');
  const [cargaId, setCargaId] = useState(null);
  const [soloLectura, setSoloLectura] = useState(false);   // viendo una del historial
  const [pctSubida, setPctSubida] = useState(null);
  // Fase de la subida (subiendo / reintentando / reanudando…). La barra la usa
  // para decir qué está pasando durante un corte en vez de quedarse muda.
  const [estadoSubida, setEstadoSubida] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [reenviando, setReenviando] = useState(false);     // el servidor pidió el archivo otra vez
  const [error, setError] = useState(null);               // {titulo, detalle, sugerencia}
  // Acción que quedó sin hacer porque el servidor estaba ocupado, para ofrecer
  // «Reintentar» sin tener que volver a elegir el archivo.
  const [reintento, setReintento] = useState(null);       // 'previsualizar' | 'aplicar' | null
  const [tokenHistorial, setTokenHistorial] = useState(0);
  const inputRef = useRef(null);
  const abortRef = useRef(null);
  // Id de la subida en curso del lado del servidor: hace falta para descartar
  // sus bytes si quien carga cancela.
  const subidaRef = useRef(null);

  // Confirmación de la reconciliación (hallazgos que se retiran y datos de
  // personas que cambian). Es de ESTA previsualización: se borra al cambiar.
  const [confirmaReconciliacion, setConfirmaReconciliacion] = useState(false);

  const {
    carga, error: errorSondeo, sondeando, reconectando, sesionVencida, refrescar,
  } = useCargaJob(cargaId);

  // Estado global del carril (lo comparte todo el portal). Mientras esta
  // pantalla está abierta, el sondeo va al ritmo rápido.
  const cargaCtx = useCargaEstado();
  const estadoGlobal = cargaCtx?.estado || null;
  useSondeoRapido();

  const hist = useHistorialCargas({
    token: `${tokenHistorial}|${estadoGlobal?.carga_id ?? ''}|${estadoGlobal?.activa ? 1 : 0}|${
      estadoGlobal?.ultima?.carga_id ?? ''}`,
  });

  // Al entrar, engancharse a la carga que esté trabajando (también tras
  // recargar la página a mitad de una carga). Una sola vez: después manda lo
  // que la persona abra.
  const enganchado = useRef(false);
  useEffect(() => {
    if (enganchado.current || !cargaCtx?.respondio) return;
    enganchado.current = true;
    if (!cargaId && estadoGlobal?.activa && estadoGlobal.carga_id != null) {
      setCargaId(estadoGlobal.carga_id);
      if (estadoGlobal.tipo === 'EPIDEMIOLOGIA' || estadoGlobal.tipo === 'MAESTRO') {
        setTipoCarga(estadoGlobal.tipo);
      }
    }
  }, [cargaCtx?.respondio, estadoGlobal, cargaId]);

  // Al terminar el trabajo, refrescar el historial una sola vez, y el estado
  // global en el acto: el detalle se pregunta cada 2 s y el carril cada 5, y
  // sin esto el panel «Carga en curso» seguía unos segundos diciendo que
  // trabajaba una carga que abajo ya figuraba terminada.
  const estadoPrevio = useRef(null);
  useEffect(() => {
    if (carga && esFinal(carga.estado) && estadoPrevio.current !== carga.id + carga.estado) {
      estadoPrevio.current = carga.id + carga.estado;
      setTokenHistorial((t) => t + 1);
      cargaCtx?.refrescarEstado();
    }
  }, [carga, cargaCtx]);

  // Si el usuario cierra la pestaña mientras sube, cortar la petición.
  useEffect(() => () => abortRef.current?.abort(), []);

  const limpiar = useCallback(() => {
    setEntiendeCompleta(false); setTextoCompleta('');
    abortRef.current?.abort();
    abortRef.current = null;
    setArchivo(null); setCargaId(null); setSoloLectura(false);
    setPctSubida(null); setEnviando(false); setReenviando(false); setError(null);
    setReintento(null); setConfirmaReconciliacion(false);
    if (inputRef.current) inputRef.current.value = '';
  }, []);

  // Cada carga nueva exige su propia confirmación de carga completa y de la
  // reconciliación.
  useEffect(() => {
    setEntiendeCompleta(false); setTextoCompleta(''); setConfirmaReconciliacion(false);
  }, [cargaId]);

  function elegirTipo(t) {
    if (cargaId && soloLectura) limpiar();   // salir de una carga del historial
    setTipoCarga(t);
  }

  function elegir(f) {
    setError(null); setCargaId(null); setSoloLectura(false); setPctSubida(null);
    setReintento(null);
    if (!f) { setArchivo(null); return; }
    const nombre = f.name.toLowerCase();
    if (!EXTENSIONES.some((x) => nombre.endsWith(x))) {
      setArchivo(null);
      setError({
        titulo: 'Ese archivo no es un Excel',
        detalle: `Elegiste «${f.name}».`,
        sugerencia: `Tiene que ser el archivo maestro con extensión ${EXTENSIONES.join(' o ')}.`,
      });
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    if (f.size > LIMITE_MB * 1024 * 1024) {
      setArchivo(null);
      setError({
        titulo: 'El archivo es demasiado grande',
        detalle: `Pesa ${fmtBytes(f.size)} y el límite del servidor es de ${LIMITE_MB} MB.`,
        sugerencia: 'Confirmá que estás subiendo el Excel maestro y no un respaldo con hojas de más.',
      });
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    setArchivo(f);
  }

  async function previsualizar() {
    if (!archivo) return;
    setError(null); setReintento(null); setEnviando(true); setReenviando(false);
    setPctSubida(null);
    // El servidor atiende UNA carga por vez (SQLite tiene un solo escritor).
    // Preguntar antes de empezar ahorra subir 34 MB —80 segundos medidos— para
    // que después lo rechacen, y evita que el rechazo llegue a mitad de la
    // subida, que es cuando el navegador no lo muestra (ver utils/carrilCarga).
    const ocupado = await avisoSiHayCargaEnCurso();
    if (ocupado) {
      setError(ocupado); setReintento('previsualizar'); setEnviando(false);
      return;
    }
    setPctSubida(0); setCargaId(null); setSoloLectura(false);
    abortRef.current = new AbortController();
    try {
      const r = await apiCrearCarga(archivo, 'PREVIEW', {
        tipo: tipoCarga || 'MAESTRO',
        signal: abortRef.current.signal,
        onProgreso: setPctSubida,
        onEstado: setEstadoSubida,
        onSesion: (id) => { subidaRef.current = id; },
      });
      setPctSubida(100);
      setCargaId(r.id);
      subidaRef.current = null;    // ya es una carga: no queda nada que descartar
      avisarCargaNueva(r.id, 'PREVIEW');
    } catch (e) {
      const d = describirError(e, 'subir el archivo');
      setError(d);
      if (d.codigo === 'CARGA_EN_CURSO') setReintento('previsualizar');
      setPctSubida(null);
    } finally {
      setEnviando(false);
      setEstadoSubida(null);
      abortRef.current = null;
    }
  }

  async function aplicar() {
    if (!cargaId) return;
    if (exigeConfirmacionCompleta && !confirmacionCompletaOk) return;
    if (faltaConfirmarReconciliacion) return;
    // La duración sale de la última aplicación parecida del historial, no de
    // una promesa: el 27-nov el texto decía «unos segundos» y fueron 30 min.
    const ok = window.confirm(
      'Vas a aplicar la carga: los datos entran a la base y quedan visibles para todos.\n\n'
      + `${textoDuracionEsperada(duracionRef)} Mientras se aplica, el portal queda en solo `
      + 'lectura: las demás personas pueden consultar, pero nadie puede guardar cambios '
      + 'hasta que termine.\n\n'
      + 'Podés cerrar esta pantalla: la carga sigue en el servidor y el aviso de arriba '
      + 'dice cuándo termina.\n\n'
      + '¿Confirmás?',
    );
    if (!ok) return;
    setError(null); setReintento(null); setEnviando(true); setReenviando(false);
    setPctSubida(null);
    // Aplicar normalmente no sube nada (reusa el archivo del servidor), pero si
    // ese archivo venció reenvía los 34 MB: mismo riesgo, misma comprobación.
    const ocupado = await avisoSiHayCargaEnCurso();
    if (ocupado) {
      setError(ocupado); setReintento('aplicar'); setEnviando(false);
      return;
    }
    abortRef.current = new AbortController();
    try {
      const r = await apiAplicarCarga(cargaId, archivo, {
        tipo: tipoActual || 'MAESTRO',
        confirmoReconciliacion: Boolean(reconciliacion?.requiereConfirmacion && confirmaReconciliacion),
        signal: abortRef.current.signal,
        // Solo si el servidor dice que el archivo de la previsualización venció
        // (`ARCHIVO_VENCIDO`): se manda otra vez el que está elegido acá.
        onReenvio: () => { setReenviando(true); setPctSubida(0); },
        onProgreso: setPctSubida,
        onEstado: setEstadoSubida,
        onSesion: (id) => { subidaRef.current = id; },
      });
      if (r?.id && r.id !== cargaId) {
        setSoloLectura(false);
        setCargaId(r.id);
        avisarCargaNueva(r.id, 'APLICAR');
      } else {
        refrescar();
        avisarCargaNueva(null, 'APLICAR');
      }
    } catch (e) {
      // Por CÓDIGO: cada caso tiene su salida (ver utils/apiError).
      const d = describirError(e, 'aplicar la carga');
      const extra = datosDeError(e);
      setError({ ...d, aplicadaEn: extra.aplicada_en ?? null });
      if (d.codigo === 'CARGA_EN_CURSO') setReintento('aplicar');
      // Pase lo que haya pasado del otro lado —una aplicación que sí arrancó
      // aunque la respuesta se perdió, u otra que ya terminó—, el aviso global
      // y el historial lo muestran ya y no en el sondeo siguiente: si no, la
      // franja seguía en «se está aplicando… 92 %» al lado de «ya se aplicó».
      cargaCtx?.refrescarEstado();
      hist.recargar();
      if (d.codigo === 'REQUIERE_CONFIRMAR_RECONCILIACION'
        || d.codigo === 'PREVISUALIZACION_YA_APLICADA') {
        // El detalle de esta previsualización cambió (trae la reconciliación,
        // o ya quedó vinculada a su aplicación): volver a pedirlo.
        refrescar();
      }
    } finally {
      setEnviando(false);
      setReenviando(false);
      setPctSubida(null);
      abortRef.current = null;
    }
  }

  /** Recién creada o aplicada: que el aviso global y el historial lo sepan YA. */
  function avisarCargaNueva(id, modo) {
    if (id != null) cargaCtx?.marcarVista(id, { modo, tipo: tipoActual || null });
    cargaCtx?.refrescarEstado();
    hist.recargar();
  }

  /**
   * Abrir una carga (desde el historial o el panel) sin tocar el panel de arriba.
   *
   * La que ya está abierta no se vuelve a abrir: solo se sube hasta ella.
   * Reabrirla la pasaba a solo lectura, y con eso desaparecían «Aplicar la
   * carga» y la casilla de confirmación de una previsualización recién hecha
   * (volver a tenerlos costaba previsualizar otra vez: 12 minutos).
   */
  function verCarga(id, { soloVer = true } = {}) {
    if (id === cargaId) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setSoloLectura(soloVer);
    setError(null);
    setReintento(null);
    setCargaId(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** El botón que acompaña a un error, según su código. */
  function accionDeError(err) {
    if (!err) return null;
    if (reintento) {
      return (
        <button type="button" className="btn-secondary text-xs whitespace-nowrap"
          disabled={enviando}
          onClick={() => (reintento === 'aplicar' ? aplicar() : previsualizar())}>
          Reintentar
        </button>
      );
    }
    if (err.codigo === 'PREVISUALIZACION_YA_APLICADA' && err.aplicadaEn != null) {
      return (
        <button type="button" className="btn-secondary text-xs whitespace-nowrap"
          onClick={() => verCarga(Number(err.aplicadaEn))}>
          Ver la carga #{err.aplicadaEn}
        </button>
      );
    }
    if ((err.codigo === 'PREVISUALIZACION_VIEJA' || err.codigo === 'ARCHIVO_VENCIDO') && archivo && canWrite) {
      return (
        <button type="button" className="btn-secondary text-xs whitespace-nowrap"
          disabled={enviando} onClick={previsualizar}>
          Previsualizar de nuevo
        </button>
      );
    }
    return null;
  }

  /** Cancelar de verdad: además de cortar, descarta en el servidor los bytes
   *  ya subidos (son un Excel con DPI en claro; no esperan al vencimiento). */
  function cancelarSubida() {
    abortRef.current?.abort();
    abortRef.current = null;
    descartarSubida(subidaRef.current);
    subidaRef.current = null;
    setEnviando(false);
    setReenviando(false);
    setPctSubida(null);
    setEstadoSubida(null);
  }

  const tipoActual = carga?.tipo || tipoCarga;
  const exigeConfirmacionCompleta = tipoActual === 'MAESTRO';
  const confirmacionCompletaOk = entiendeCompleta && textoCompleta.trim() === 'CARGA COMPLETA';
  const enProceso = carga && !esFinal(carga.estado);
  const estadoBadge = carga ? etiquetaEstadoCarga(carga, hist.buscar) : null;
  const esPreview = carga?.modo === 'PREVIEW';
  // ¿Esta previsualización ya se usó para aplicar? Entonces se dice arriba en
  // qué carga y en qué quedó, y no que «el archivo venció» (se lo llevó la
  // aplicación). Solo se vuelve a ofrecer aplicarla si el servidor lo permite
  // (una aplicación que falló sin guardar nada).
  const aplicadaEn = esPreview && carga?.aplicada_en != null ? Number(carga.aplicada_en) : null;
  const reconciliacion = reconciliacionDe(carga?.resumen);
  const faltaConfirmarReconciliacion = Boolean(esPreview && reconciliacion?.requiereConfirmacion
    && !confirmaReconciliacion);
  const duracionRef = ultimaAplicacionParecida(hist.filas, tipoActual);
  // El avance de la carga que el servidor está procesando ya se ve arriba, en
  // «Carga en curso»: no se repite la barra.
  const esLaActiva = Boolean(carga && estadoGlobal?.activa && estadoGlobal.carga_id === carga.id);
  // ¿Se ofrece aplicar? Con el servidor nuevo lo dice él (`puede_aplicar`),
  // también para una previsualización abierta desde el historial o tras
  // recargar. Con el anterior, la regla de siempre: el Excel de la
  // previsualización dura unas horas en el servidor (`archivo_disponible`) y
  // con el archivo todavía en memoria se puede reenviar. Ver
  // `utils/carga.ofreceAplicarCarga`.
  //
  // La casilla de la reconciliación solo tiene sentido donde se puede aplicar:
  // en una previsualización ya aplicada sería una casilla que no lleva a
  // ningún lado.
  const ofreceAplicar = ofreceAplicarCarga(carga, {
    puedeEditar: canWrite, soloLectura, archivoLocal: Boolean(archivo),
  });
  const servidorDecideAplicar = Boolean(carga) && Object.prototype.hasOwnProperty.call(carga, 'puede_aplicar');
  const previewSinUsar = carga?.estado === 'OK' && esPreview && canWrite && aplicadaEn == null;
  // Servidor anterior: el archivo venció y el navegador no lo tiene.
  const archivoVencidoSinLocal = !servidorDecideAplicar && previewSinUsar && !soloLectura
    && !archivo && !carga?.archivo_disponible;
  // Servidor nuevo: dice que esta previsualización ya no se puede aplicar.
  const noSePuedeAplicar = servidorDecideAplicar && previewSinUsar && !ofreceAplicar;
  // En qué quedó la aplicación de esta previsualización (si se usó).
  const estadoAplicacion = aplicadaEn != null ? estadoDeAplicacion(carga, hist.buscar) : null;

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">Carga de datos</h1>
        <p className="text-sm text-fg-muted max-w-3xl">
          Subí el Excel maestro <b>BASE_EPIDE</b>. Lo habitual es cargar solo los datos
          epidemiológicos; la carga completa también reescribe jornadas, empresas, personal y
          viáticos. Primero vas a ver una previsualización de lo que entraría; nada se guarda hasta
          que lo aplicás.
        </p>
      </header>

      {/* Lo que está trabajando en el servidor, sea cual sea la carga abierta abajo. */}
      <PanelCargaEnCurso estado={estadoGlobal} cargaAbierta={cargaId}
        onVer={(id) => verCarga(id, { soloVer: false })} />

      {!canWrite && (
        <div className="rounded-lg border border-info/40 bg-info-soft/40 p-3 text-sm space-y-1">
          <p>
            <b className="text-info">Tu usuario es de solo lectura.</b> Podés revisar el historial
            de cargas y abrir el detalle de cualquiera de ellas.
          </p>
          <p className="text-fg-muted text-xs">
            Subir el Excel maestro reescribe jornadas, empresas, viáticos y fichas de personas, así
            que está reservado a un administrador con permiso de edición. Por eso no aparece acá el
            formulario de carga: pedirle el archivo al servidor sería un rechazo seguro.
          </p>
        </div>
      )}

      {/* ── Paso 1: elegir el archivo (solo quien puede cargar) ────── */}
      {canWrite && (
        <section className="card p-4 space-y-3">
          <h2 className="font-semibold text-fg">1. Elegí qué vas a cargar</h2>
          <div className="grid gap-3 md:grid-cols-[3fr_2fr]" role="radiogroup" aria-label="Tipo de carga">
            <button type="button" role="radio" aria-checked={tipoCarga === 'EPIDEMIOLOGIA'}
              disabled={enviando || enProceso || (Boolean(cargaId) && !soloLectura)}
              onClick={() => elegirTipo('EPIDEMIOLOGIA')}
              className={`text-left rounded-xl border-2 p-4 transition disabled:opacity-60 ${
                tipoCarga === 'EPIDEMIOLOGIA' ? 'border-accent bg-accent-soft/40' : 'border-line hover:bg-surface-elev'}`}>
              <div className="font-semibold text-fg">Cargar datos epidemiológicos</div>
              <p className="text-xs text-fg-muted mt-1">
                Solo tamizaje: personas, hallazgos, ficha de la persona y laboratorio. No cambia
                empresas, jornadas, personal ni viáticos. Hojas obligatorias: BASE_PERSONAS y
                BASE_HALLAZGOS.
              </p>
            </button>
            <button type="button" role="radio" aria-checked={tipoCarga === 'MAESTRO'}
              disabled={enviando || enProceso || (Boolean(cargaId) && !soloLectura)}
              onClick={() => elegirTipo('MAESTRO')}
              className={`text-left rounded-xl border-2 p-3 transition disabled:opacity-60 ${
                tipoCarga === 'MAESTRO' ? 'border-warning bg-warning-soft/40' : 'border-warning/40 hover:bg-warning-soft/20'}`}>
              <div className="text-sm font-semibold text-warning">Carga completa</div>
              <p className="text-xs text-fg-muted mt-1">
                También reescribe empresas, jornadas, personal y viáticos con lo que trae el Excel.
                Úsala solo si el archivo está al día en todas sus hojas.
              </p>
            </button>
          </div>

          {!tipoCarga && (
            <p className="text-xs text-fg-muted">Elegí una de las dos opciones para continuar.</p>
          )}
        </section>
      )}

      {canWrite && tipoCarga && (
        <section className="card p-4 space-y-3">
          <h2 className="font-semibold text-fg">
            2. Elegí el archivo{' '}
            <span className={tipoCarga === 'MAESTRO' ? 'badge-warning' : 'badge-info'}>
              {tipoCarga === 'MAESTRO' ? 'Carga completa' : 'Datos epidemiológicos'}
            </span>
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            {/* El botón nativo del navegador dice "Choose File" en inglés: se
                oculta el input y se usa una etiqueta propia, en español. */}
            <label className={`btn-secondary inline-flex items-center gap-2 ${
              (enviando || enProceso) ? 'opacity-50 pointer-events-none' : 'cursor-pointer'}`}>
              <input
                ref={inputRef} type="file" accept=".xlsx,.xlsm" className="sr-only"
                disabled={enviando || enProceso}
                onChange={(e) => elegir(e.target.files?.[0])}
              />
              Elegir archivo…
            </label>
            {archivo ? (
              <span className="text-sm text-fg">
                {archivo.name} <span className="text-fg-muted text-xs">· {fmtBytes(archivo.size)}</span>
              </span>
            ) : (
              <span className="text-sm text-fg-muted">Ningún archivo elegido</span>
            )}
            {(archivo || cargaId) && (
              <button type="button" className="btn-secondary text-xs"
                onClick={limpiar} disabled={enviando}>
                Empezar de nuevo
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn-primary"
              onClick={previsualizar}
              disabled={!archivo || enviando || enProceso}>
              {enviando && pctSubida !== null ? 'Subiendo…' : 'Previsualizar la carga'}
            </button>
            <p className="text-xs text-fg-muted">
              La previsualización no guarda nada: te muestra qué entraría y qué cambiaría antes de
              decidir. Se sube una sola vez — al aplicar se reusa este mismo archivo.
            </p>
          </div>

          {pctSubida !== null && enviando && (
            <div className="space-y-1">
              <ProgresoSubida pct={pctSubida} estado={estadoSubida}
                onCancelar={cancelarSubida} />
              {reenviando && (
                <p className="text-[11px] text-fg-subtle">
                  El archivo que quedó en el servidor ya venció (se guarda solo unas horas): se
                  vuelve a enviar el que tenés elegido, atado a esta previsualización. Es la parte
                  lenta: no cierres la pantalla.
                </p>
              )}
            </div>
          )}

          {error && <BannerError error={error} accion={accionDeError(error)} />}
        </section>
      )}

      {/* Sin el formulario (usuario de solo lectura) el error igual se ve. */}
      {!(canWrite && tipoCarga) && error && <BannerError error={error} accion={accionDeError(error)} />}

      {/* ── Paso 2: avance del proceso ────────────────────────────── */}
      {carga && (
        <section className="card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-fg">
              {canWrite ? '3. ' : ''}Proceso {soloLectura ? `de la carga #${carga.id}` : 'en el servidor'}
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {estadoBadge && <span className={`${estadoBadge.clase} whitespace-nowrap`}>{estadoBadge.texto}</span>}
              {tipoActual && (
                <span className={`${tipoActual === 'MAESTRO' ? 'badge-warning' : 'badge-info'} whitespace-nowrap`}>
                  {etiquetaTipo(tipoActual)}
                </span>
              )}
              <span className="text-fg-subtle whitespace-nowrap">carga #{carga.id}</span>
            </div>
          </div>

          {/* El original se guarda cifrado para siempre (nov-2026): sirve para
              revisar qué decía el archivo aunque la carga haya fallado. */}
          <DescargarOriginal carga={carga} esAdmin={user?.rol === 'admin'} puedeEditar={canWrite} />

          {enProceso && esLaActiva && (
            <p className="text-xs text-fg-muted">
              Está trabajando: el avance se ve arriba, en «Carga en curso». Cuando termine, el
              resultado aparece acá solo.
            </p>
          )}
          {enProceso && !esLaActiva && (
            <div className="space-y-1">
              <Barra pct={carga.progreso || 0} />
              <div className="flex items-center justify-between text-xs text-fg-muted">
                <span>{carga.etapa || 'Preparando…'}</span>
                <span className="tabular-nums">{carga.progreso ?? 0}%</span>
              </div>
              <p className="text-[11px] text-fg-subtle">
                El proceso corre en el servidor. Podés cerrar esta pantalla: al volver lo
                encontrás arriba, en «Carga en curso», y en el historial.
              </p>
            </div>
          )}

          {reconectando && !esFinal(carga.estado) && (
            <div className="rounded-lg border border-info/40 bg-info-soft/40 p-2 text-xs text-fg-muted"
              role="status">
              <b className="text-info">Reconectando…</b> Se perdió la conexión con el servidor por
              un momento. La carga sigue allá; en cuanto vuelva la conexión, esto se actualiza solo.
            </div>
          )}
          {sesionVencida && (
            <BannerError error={{
              titulo: 'Tu sesión venció',
              detalle: 'La carga sigue en el servidor, pero esta pantalla ya no puede consultarla.',
              sugerencia: 'Volvé a entrar para ver cómo terminó: queda en el historial.',
            }} />
          )}

          {!canWrite && !enProceso && (
            <p className="text-xs text-fg-muted">
              Estás viendo el resultado de una carga que hizo otra persona.
            </p>
          )}

          {errorSondeo && (
            <BannerError error={describirError(errorSondeo, 'consultar el avance')}
              accion={<button type="button" className="btn-secondary text-xs" onClick={refrescar}>
                Reintentar
              </button>} />
          )}

          {!enProceso && !sondeando && carga.estado === 'FALLIDA' && (
            <div className="rounded-lg border border-danger/40 bg-danger-soft/40 p-3 space-y-2">
              <h3 className="font-semibold text-danger">La carga falló y no se guardó nada</h3>
              {carga.error && (
                <p className="text-sm text-fg-muted break-words">{carga.error}</p>
              )}
              <p className="text-xs text-fg-muted">
                La base quedó como estaba. Si el mensaje no dice qué corregir en el archivo,
                avisale al equipo técnico con el número de carga y la hora.
              </p>
              {archivo && canWrite && (
                <button type="button" className="btn-secondary text-xs" onClick={previsualizar}>
                  Reintentar con el mismo archivo
                </button>
              )}
            </div>
          )}

          {carga.estado === 'BLOQUEADA' && (
            <div className="space-y-3">
              {/* Un cierre detenido por el nombre de la empresa se resuelve en
                  la pantalla de ESA jornada, que es donde están los dos nombres
                  y el botón de confirmar. Acá solo se lee el motivo. */}
              {separarBloqueoEmpresa(carga.bloqueos).empresa && carga.jornada_id != null && (
                <div className="rounded-lg border border-warning/50 bg-warning-soft/40 p-3 text-sm">
                  <b className="text-warning">
                    Esta carga espera que alguien confirme de qué empresa es el archivo.
                  </b>{' '}
                  <span className="text-fg-muted">
                    Se decide en la pantalla de análisis de esa jornada, donde están los dos
                    nombres y las empresas parecidas.
                  </span>
                  <div className="mt-2">
                    <Link className="btn-secondary text-xs"
                      to={`/jornadas/${carga.jornada_id}/analisis`}>
                      Ir a la jornada para resolverlo
                    </Link>
                  </div>
                </div>
              )}
              <BloqueosCarga
                bloqueos={carga.bloqueos}
                canWrite={canWrite}
                onReintentar={archivo && canWrite ? previsualizar : null}
              />
            </div>
          )}

          {carga.estado === 'OK' && (
            <div className="space-y-4">
              {aplicadaEn != null ? (
                <AvisoPreviewAplicada aplicadaEn={aplicadaEn} estado={estadoAplicacion}
                  sePuedeReintentar={ofreceAplicar} onVer={() => verCarga(aplicadaEn)} />
              ) : (
                <BannerResultado carga={carga} esPreview={esPreview} />
              )}

              {/* Primero lo que toca datos que ya estaban en la base: lo que el
                  Excel ya no trae y los datos de personas que corrige. */}
              <ReconciliacionCarga
                resumen={carga.resumen}
                aplicado={!esPreview}
                confirmado={confirmaReconciliacion}
                onConfirmar={setConfirmaReconciliacion}
                mostrarCasilla={ofreceAplicar}
                deshabilitado={enviando}
              />

              <ConflictosCarga conflictos={carga.conflictos} aplicado={!esPreview} />

              {ofreceAplicar && (
                <BloqueAplicar
                  enviando={enviando}
                  exigeConfirmacionCompleta={exigeConfirmacionCompleta}
                  entiendeCompleta={entiendeCompleta}
                  onEntiendeCompleta={setEntiendeCompleta}
                  textoCompleta={textoCompleta}
                  onTextoCompleta={setTextoCompleta}
                  faltaConfirmarReconciliacion={faltaConfirmarReconciliacion}
                  textoDuracion={textoDuracionEsperada(duracionRef)}
                  onAplicar={aplicar}
                  onDescartar={limpiar}
                />
              )}
              {archivoVencidoSinLocal && (
                <div className="rounded-lg border border-warning/50 bg-warning-soft/40 p-3 text-sm">
                  <p className="font-semibold text-warning">
                    El archivo de esta previsualización ya venció
                  </p>
                  <p className="mt-1 text-xs text-fg-muted max-w-3xl">
                    Por seguridad (trae datos personales) el servidor lo guarda solo unas horas y ya
                    lo borró. Los números de arriba siguen siendo válidos como referencia, pero para
                    aplicarlos hay que elegir el archivo otra vez y previsualizar de nuevo.
                  </p>
                </div>
              )}
              {noSePuedeAplicar && (
                <div className="rounded-lg border border-line bg-surface-elev p-3 text-sm">
                  <p className="font-semibold text-fg">Esta previsualización ya no se puede aplicar</p>
                  <p className="mt-1 text-xs text-fg-muted max-w-3xl">
                    Desde que se hizo se aplicó otra carga o se cerró una jornada, o el servidor ya no
                    tiene su archivo. Los números de arriba quedan como referencia; para aplicar, elegí
                    el archivo y previsualizá de nuevo.
                  </p>
                </div>
              )}

              {/* Después, el comprobante: es informativo, no decide nada. */}
              <ResumenCarga resumen={carga.resumen} aplicado={!esPreview} puedeEnlazar={esAdminEditor} />

              {!esPreview && (
                <div className="flex flex-wrap items-center gap-3 border-t border-line-subtle pt-3 text-sm">
                  <span className="text-fg-muted">Revisá el resultado en:</span>
                  <Link className="btn-secondary text-xs" to="/hallazgos">Epidemiología</Link>
                  <Link className="btn-secondary text-xs" to="/jornadas">Jornadas</Link>
                  <Link className="btn-secondary text-xs" to="/viaticos">Viáticos</Link>
                  <Link className="btn-secondary text-xs" to="/empresas">Empresas</Link>
                  {canWrite && (
                    <button type="button" className="btn-secondary text-xs" onClick={limpiar}>
                      Cargar otro archivo
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* El detalle todavía no llegó: pidiéndolo, o no se pudo. Sin esto, un
          403 o un 404 al abrir una carga del historial dejaba la pantalla
          exactamente igual que antes de hacer clic. */}
      {cargaId && !carga && (
        <section className="card p-4">
          {errorSondeo ? (
            <BannerError error={describirError(errorSondeo, 'abrir el detalle de la carga')}
              accion={<button type="button" className="btn-secondary text-xs" onClick={refrescar}>
                Reintentar
              </button>} />
          ) : (
            <p className="text-sm text-fg-muted">Abriendo el detalle de la carga #{cargaId}…</p>
          )}
        </section>
      )}

      {/* ── Tamizajes sin jornada (administración) ───────────────────
          Solo para quien los puede enlazar: el servidor le niega la lista al
          administrador de solo lectura, que veía «No tenés permiso para esta
          acción» sin haber tocado nada. */}
      {esAdminEditor && (
        <TamizajesPendientes puedeEditar recargarToken={tokenHistorial} />
      )}

      {/* ── Historial ─────────────────────────────────────────────── */}
      <HistorialCargas
        filas={hist.filas}
        error={hist.error}
        cargando={hist.cargando}
        reintentando={hist.reintentando}
        buscar={hist.buscar}
        onRecargar={hist.recargar}
        seleccionada={cargaId}
        onVerCarga={(id) => verCarga(id)}
        esAdmin={user?.rol === 'admin'}
        puedeEditar={canWrite}
      />
    </div>
  );
}

const etiquetaTipo = (t) => ({
  EPIDEMIOLOGIA: 'Datos epidemiológicos',
  MAESTRO: 'Carga completa',
  CIERRE_JORNADA: 'Cierre de jornada',
}[t] || t);

/**
 * Qué pasó, mirando las DOS capas.
 *
 * La capa epidemiológica es idempotente por archivo y avisa con `NOOP` cuando
 * reconoce uno ya cargado. La operativa no: vuelve a escribir jornadas,
 * empresas, viáticos y fichas. Anunciar «este archivo ya se había cargado, no
 * se duplicó nada» mirando solo el epi es faltar a la verdad justo cuando se
 * acaban de sobrescribir seis jornadas.
 */
function BannerResultado({ carga, esPreview }) {
  const res = resultadoCarga(carga.resumen);

  if (res.sinNingunCambio) {
    return (
      <Aviso tono="info" titulo="No hay nada que cambiar">
        Ni el tamizaje ni la parte operativa tienen novedades respecto de lo que ya está en el
        sistema{res.epiNoop ? ', y este archivo ya se había cargado antes' : ''}. Si esperabas datos
        nuevos, revisá que el Excel sea el del mes que querés cargar.
      </Aviso>
    );
  }

  if (res.epiNoop) {
    return (
      <Aviso tono="warning" titulo="El tamizaje de este archivo ya estaba cargado">
        No se duplica ninguna persona ni ningún hallazgo
        {res.lotePrevio != null ? ` (ya entró con el lote ${res.lotePrevio})` : ''}.{' '}
        {res.operativaVolvioAEscribir ? (
          <>
            Pero la carga <b>no es inocua</b>: la parte operativa —jornadas, empresas, viáticos y
            fichas— {esPreview ? 'se vuelve a escribir' : 'se volvió a escribir'} igual.
            {res.cambiosJornadas > 0 && (
              <> {esPreview ? 'Cambian' : 'Cambiaron'} <b>{fmtN(res.cambiosJornadas)}</b>{' '}
                {res.cambiosJornadas === 1 ? 'jornada' : 'jornadas'} que ya estaban guardadas.</>
            )}
            {res.cambiosJornadas === 0 && res.repaso > 0 && (
              <> Ninguna jornada cambia de contenido.</>
            )}
            {res.familiasSinMedir.length > 0 && (
              <> El servidor no informa cuántas empresas, fichas o registros de personal cambian de
                verdad: solo que se repasaron uno por uno contra el archivo.</>
            )}
            {' '}El detalle está abajo.
          </>
        ) : (
          <>La parte operativa tampoco cambia nada.</>
        )}
      </Aviso>
    );
  }

  return esPreview ? (
    <Aviso tono="neutral" titulo="Previsualización lista. Todavía no se escribió nada.">
      Revisá primero lo que se sobrescribe y después el comprobante; nada entra hasta que aplicás.
    </Aviso>
  ) : (
    <Aviso tono="success" titulo="Carga aplicada. Los datos ya están en el sistema.">
      Antes de escribir se guardó un respaldo de la base.
    </Aviso>
  );
}

/**
 * Una previsualización que ya se usó para aplicar. Lo dice ARRIBA, antes que
 * cualquier número, y cuenta en qué quedó esa aplicación: abrir la #16 el
 * 27-nov mostraba «Previsualización lista» como si nada hubiera pasado.
 *
 * `estado` sale de `estadoDeAplicacion`: lo que manda el servidor con la
 * previsualización, o la fila del historial si está más al día.
 */
function AvisoPreviewAplicada({ aplicadaEn, estado: est, sePuedeReintentar = false, onVer }) {
  let tono = 'neutral';
  let titulo = `Esta previsualización se usó en la carga #${aplicadaEn}.`;
  let texto = 'Lo que sigue es lo que se revisó antes de aplicar.';
  if (estaEnCurso(est)) {
    tono = 'info';
    titulo = `Esta previsualización se está aplicando en la carga #${aplicadaEn}.`;
    texto = 'El avance se ve arriba, en «Carga en curso». Lo que sigue es lo que se revisó antes de aplicar.';
  } else if (est === 'OK') {
    tono = 'success';
    titulo = `Esta previsualización ya se aplicó en la carga #${aplicadaEn}.`;
  } else if (est === 'FALLIDA' || est === 'BLOQUEADA') {
    tono = 'warning';
    titulo = `Esta previsualización se intentó aplicar en la carga #${aplicadaEn} y no se guardó nada.`;
    texto = sePuedeReintentar
      ? 'El motivo está en esa carga. Si ya está resuelto, podés volver a aplicarla desde acá abajo.'
      : 'El motivo está en esa carga. Para volver a intentarlo, elegí el archivo y previsualizá de nuevo.';
  }
  return (
    <div className="space-y-2">
      <Aviso tono={tono} titulo={titulo}>{texto}</Aviso>
      <button type="button" className="btn-secondary text-xs" onClick={onVer}>
        Ver la carga #{aplicadaEn}
      </button>
    </div>
  );
}

const TONOS = {
  info: { caja: 'border-info/40 bg-info-soft/40', titulo: 'text-info' },
  warning: { caja: 'border-warning/40 bg-warning-soft/40', titulo: 'text-warning' },
  success: { caja: 'border-success/40 bg-success-soft/40', titulo: 'text-success' },
  neutral: { caja: 'border-line bg-surface-elev', titulo: 'text-fg' },
};

function Aviso({ tono = 'neutral', titulo, children }) {
  const t = TONOS[tono] || TONOS.neutral;
  return (
    <div className={`rounded-lg border p-3 text-sm ${t.caja}`}>
      <b className={t.titulo}>{titulo}</b>{' '}
      <span className="text-fg-muted">{children}</span>
    </div>
  );
}

function Barra({ pct }) {
  const v = Math.max(0, Math.min(100, Number(pct) || 0));
  return (
    <div className="h-2 w-full rounded-full bg-sunken overflow-hidden"
      role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full bg-accent transition-[width] duration-300 ease-out"
        style={{ width: `${v}%` }} />
    </div>
  );
}

function BannerError({ error, accion }) {
  return (
    <div className="rounded-lg border border-danger/40 bg-danger-soft/40 p-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-semibold text-danger">{error.titulo}</div>
          {error.detalle && <div className="text-fg-muted mt-0.5 break-words">{error.detalle}</div>}
          {error.sugerencia && <div className="text-xs text-fg-muted mt-1">{error.sugerencia}</div>}
        </div>
        {accion}
      </div>
    </div>
  );
}
