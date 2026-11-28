import { api } from './client';
import { subirReanudable } from './subidaReanudable';
import { exigeReenvioDelArchivo } from '../utils/apiError';
import { errorConCuerpoLegible, nombreDeDisposicion } from '../utils/descarga';

export { descartarSubida } from './subidaReanudable';

// ── Auth ────────────────────────────────────────────────────────────
export const apiLogin = (username, password) =>
  api.post('/api/auth/login', { username, password }).then((r) => r.data);

export const apiMe = () => api.get('/api/auth/me').then((r) => r.data);

// ── Empresas ────────────────────────────────────────────────────────
export const apiListEmpresas = (params = {}) =>
  api.get('/api/empresas', { params }).then((r) => r.data);

export const apiCreateEmpresa = (body, { confirmarParecida = false } = {}) =>
  api.post('/api/empresas', body, { params: confirmarParecida ? { confirmar_parecida: true } : {} })
    .then((r) => r.data);

export const apiUpdateEmpresa = (id, body) =>
  api.put(`/api/empresas/${id}`, body).then((r) => r.data);

// CE: inauguración de la clínica (fecha/lugar/horario) → alimenta el calendario
export const apiSetInauguracion = (id, body) =>
  api.patch(`/api/empresas/${id}/inauguracion`, body).then((r) => r.data);

// CE: fecha de firma del convenio. Mismo patrón que la inauguración (el
// calendario la pinta como evento propio 'conv-{id}'), pero SÍ admite fechas
// pasadas: un convenio se registra después de firmarlo.
export const apiSetConvenio = (id, body) =>
  api.patch(`/api/empresas/${id}/convenio`, body).then((r) => r.data);

// A5: valores de 'grupo' para el combobox abierto
export const apiEmpresaGrupos = () =>
  api.get('/api/empresas/grupos').then((r) => r.data);

// Catálogos CE
export const apiCatalogoSectores = () =>
  api.get('/api/catalogos/sectores').then((r) => r.data);
export const apiCatalogoUnidadesAdscripcion = () =>
  api.get('/api/catalogos/unidades-adscripcion').then((r) => r.data);

// ── Personal ────────────────────────────────────────────────────────
export const apiListPersonal = (params = {}) =>
  api.get('/api/personal', { params }).then((r) => r.data);

export const apiCreatePersonal = (body) =>
  api.post('/api/personal', body).then((r) => r.data);

export const apiUpdatePersonal = (id, body) =>
  api.put(`/api/personal/${id}`, body).then((r) => r.data);

// ── Jornadas ────────────────────────────────────────────────────────
export const apiListJornadas = (params = {}) =>
  api.get('/api/jornadas', { params }).then((r) => r.data);

export const apiGetJornada = (id) =>
  api.get(`/api/jornadas/${id}`).then((r) => r.data);

export const apiCreateJornada = (body) =>
  api.post('/api/jornadas', body).then((r) => r.data);

export const apiUpdateJornada = (id, body) =>
  api.put(`/api/jornadas/${id}`, body).then((r) => r.data);

export const apiCorregirJornadaCerrada = (id, body) =>
  api.post(`/api/admin/jornadas/${id}/corregir`, body).then((r) => r.data);

export const apiEliminarJornadaDuplicada = (id, body) =>
  api.post(`/api/admin/jornadas/${id}/eliminar-duplicada`, body).then((r) => r.data);
// Duplicadas: candidatas (misma fecha y empresa equivalente), plan y fusión.
// `atendidos`: la cifra que se estaba por cerrar (desde el aviso del cierre).
const conCifra = (params, atendidos) => (atendidos != null ? { ...params, atendidos } : params);
export const apiDuplicadasDe = (id, atendidos = null) =>
  api.get(`/api/admin/jornadas/${id}/duplicadas`, { params: conCifra({}, atendidos) })
    .then((r) => r.data.candidatas || []);
export const apiPlanFusion = (id, con, empresaDe = null, atendidos = null) =>
  api.get(`/api/admin/jornadas/${id}/fusion`,
    { params: conCifra(empresaDe ? { con, empresa_de: empresaDe } : { con }, atendidos) }).then((r) => r.data);
export const apiFusionarJornadas = (id, body) =>
  api.post(`/api/admin/jornadas/${id}/fusionar`, body).then((r) => r.data);

// Agenda efectiva del personal: incluye la jornada y, cuando corresponde, el
// día calendario anterior reservado para traslado.
export const apiDisponibilidadPersonal = (params) =>
  api.get('/api/jornadas/disponibilidad-personal', { params }).then((r) => r.data);

// Jornadas de la misma sección que terminan el mismo día o hasta dos días antes:
// de ahí se copia el equipo cuando se va en ruta de una jornada a la siguiente.
export const apiAnterioresEnRuta = (params) =>
  api.get('/api/jornadas/anteriores-en-ruta', { params }).then((r) => r.data);

export const apiCerrarJornada = (id, body) =>
  api.post(`/api/jornadas/${id}/cerrar`, body).then((r) => r.data);

// Rescate del amarre de clínica cuando una inauguración se cerró sin confirmarlo
// (/cerrar ya devuelve 409). Amarra la empresa en cualquier estado, idempotente.
export const apiAmarrarClinica = (id) =>
  api.post(`/api/jornadas/${id}/amarrar-clinica`).then((r) => r.data);

export const apiCancelarJornada = (id, body) =>
  api.post(`/api/jornadas/${id}/cancelar`, body).then((r) => r.data);

export const apiReprogramarJornada = (id, body) =>
  api.post(`/api/jornadas/${id}/reprogramar`, body).then((r) => r.data);

// F1: material entregado (solo Berkin en backend)
export const apiSetMaterial = (id, entregado) =>
  api.patch(`/api/jornadas/${id}/material`, { entregado }).then((r) => r.data);

// D4: reemplazar las charlas de una jornada
export const apiSetCharlas = (id, charlas) =>
  api.put(`/api/jornadas/${id}/charlas`, { charlas }).then((r) => r.data);

// D2: catálogo fijo de charlas (15)
export const apiCatalogoCharlas = () =>
  api.get('/api/catalogos/charlas').then((r) => r.data);

// ── Sorteo de personal ──────────────────────────────────────────────
/**
 * Propone un equipo para la jornada que se está programando.
 *
 * NO guarda nada: devuelve una PROPUESTA (personas, roles, cupos cubiertos y
 * lo que faltó) y quien programa decide si la adopta, la ajusta o la descarta.
 * Se manda la jornada COMPLETA —fechas, traslado, si es departamental,
 * afiliados proyectados— porque de ahí salen los cupos y la agenda que hay que
 * respetar; el servidor la valida con las mismas reglas que el alta.
 *
 * @param {object} body jornada + `{jornada_id, modo, excluir_personal_ids}`
 * @returns {Promise<{corrida_id:string, lider_personal_id:?number,
 *                    personal:Array, cupos:object, cubiertos:object,
 *                    faltantes:Array, avisos:string[],
 *                    disponibles_por_rol:object, presion_dia:object,
 *                    explicacion:string}>}
 */
export const apiSorteoPropuesta = (body) =>
  api.post('/api/jornadas/sorteo/propuesta', body).then((r) => r.data);

// ── Admin (usuarios + auditoría) ────────────────────────────────────
// Configuración del sorteo de personal: lista de líderes, comodines y perfiles
// (solo administración y coordinación).
export const apiSorteoConfiguracion = () =>
  api.get('/api/admin/sorteo/configuracion').then((r) => r.data);
export const apiGuardarSorteoConfiguracion = (body) =>
  api.put('/api/admin/sorteo/configuracion', body).then((r) => r.data);

export const apiAdminUsers = (params = {}) =>
  api.get('/api/admin/users', { params }).then((r) => r.data);
// Alta de usuario desde la pantalla de administración. La contraseña es
// OPCIONAL: si no se manda, el servidor genera una y la devuelve UNA sola vez
// (misma mecánica que reset-password).
export const apiAdminCreateUser = (body) =>
  api.post('/api/admin/users', body).then((r) => r.data);
// Cambio de rol/permiso/sección/personal. El servidor rechaza degradar al
// último admin-editor (si no, bajar el permiso sería desactivar por la puerta
// de al lado) y rechaza crear o promover a rol=gerencia.
export const apiAdminPatchUser = (id, body) =>
  api.patch(`/api/admin/users/${id}`, body).then((r) => r.data);
export const apiAdminActivateUser = (id) =>
  api.post(`/api/admin/users/${id}/activar`).then((r) => r.data);
export const apiAdminDeactivateUser = (id) =>
  api.post(`/api/admin/users/${id}/desactivar`).then((r) => r.data);
export const apiAdminResetPassword = (id) =>
  api.post(`/api/admin/users/${id}/reset-password`).then((r) => r.data);
export const apiAdminAuditJornadas = (params = {}) =>
  api.get('/api/admin/audit/jornadas', { params }).then((r) => r.data);
export const apiAdminAuditAuth = (params = {}) =>
  api.get('/api/admin/audit/auth', { params }).then((r) => r.data);

// Config editable (módulo admin): meta mensual de afiliados
export const apiGetConfig = () =>
  api.get('/api/config').then((r) => r.data);
export const apiSetMetaAfiliados = (valor) =>
  api.put('/api/config/meta-afiliados', { valor }).then((r) => r.data);

// ── Reportes ────────────────────────────────────────────────────────
// Programación mensual (PDF o Excel). Devuelve el Blob del archivo; el PDF lo
// arma Chromium en el servidor y puede tardar unos segundos.
export const apiDescargarProgramacion = (params) =>
  api.get('/api/reportes/programacion', { params, responseType: 'blob', timeout: 90000 })
    .then((r) => r.data);

// Jornadas que ya existen esos días para la misma empresa o una equivalente
// (aviso del formulario: dos sedes el mismo día son legítimas).
export const apiPosiblesDuplicadas = (params) =>
  api.get('/api/jornadas/posibles-duplicadas', { params }).then((r) => r.data.jornadas || []);

export const apiCalendario = (desde, hasta, seccion) =>
  api.get('/api/jornadas/calendario', {
    params: { desde, hasta, seccion },
  }).then((r) => r.data);

// ── Viáticos ────────────────────────────────────────────────────────
export const apiListViaticos = (params = {}) =>
  api.get('/api/viaticos', { params }).then((r) => r.data);

export const apiNextCorrelativo = () =>
  api.get('/api/viaticos/next-correlativo').then((r) => r.data);

export const apiCreateViatico = (body) =>
  api.post('/api/viaticos', body).then((r) => r.data);

export const apiUpdateViatico = (id, body) =>
  api.put(`/api/viaticos/${id}`, body).then((r) => r.data);

// ── Kit lab ─────────────────────────────────────────────────────────
export const apiKitTotal = (fecha) =>
  api.get('/api/kit-lab/total', { params: { fecha } }).then((r) => r.data);

export const apiListKitPrecios = (params = {}) =>
  api.get('/api/kit-lab', { params }).then((r) => r.data);

// ── Metas ───────────────────────────────────────────────────────────
export const apiListMetas = (params = {}) =>
  api.get('/api/metas', { params }).then((r) => r.data);

export const apiCreateMeta = (body) =>
  api.post('/api/metas', body).then((r) => r.data);

export const apiMetasPorEmpresa = (params = {}) =>
  api.get('/api/metas/empresas', { params }).then((r) => r.data);

// ── Dashboards ──────────────────────────────────────────────────────
export const apiDashboard = (rol, params = {}) =>
  api.get(`/api/dashboard/${rol}`, { params }).then((r) => r.data);

// ── Charts ──────────────────────────────────────────────────────────
export const apiAlertasUnificadas = (params = {}) =>
  api.get('/api/charts/alertas-unificadas', { params }).then((r) => r.data);

export const apiSerieDiariaMes = (params = {}) =>
  api.get('/api/charts/serie-diaria-mes', { params }).then((r) => r.data);

// ── Carga del Excel maestro (solo admin + editor) ───────────────────
// El servidor procesa en segundo plano: POST devuelve 202 con el id de la
// carga y el avance se consulta con apiGetCarga. El archivo pesa ~34 MB, así
// que la subida lleva su tiempo: timeout amplio + progreso de subida real.
const SUBIDA_TIMEOUT_MS = 15 * 60 * 1000;   // 15 min: red institucional lenta

/**
 * Sube el Excel y encola la carga.
 * @param {File} fileObj archivo elegido por el usuario
 * @param {'PREVIEW'|'APLICAR'} modo
 * Va por la subida REANUDABLE en trozos (`/api/subidas`): el archivo de cierre
 * pesa ~37 MB y en un solo POST se moría a los 15 segundos desde la red del
 * IGSS, sin dejar rastro en el servidor y sin nada que reanudar.
 *
 * @param {{onProgreso?:Function, onEstado?:Function, onSesion?:Function,
 *          onUploadProgress?:Function, signal?:AbortSignal, jornadaId?:number,
 *          confirmarEmpresa?:boolean}} opts
 * @returns {Promise<{id:number, estado:string, mensaje?:string}>}
 */
/**
 * Vínculo con la previsualización y confirmación de la reconciliación
 * (contrato de nov-2026). Van como parámetros de la URL, igual que `modo`; el
 * servidor anterior los ignora. Solo se mandan cuando hay algo que decir.
 */
function paramsDeAplicacion(opts = {}) {
  const p = {};
  if (opts.previsualizacionId != null) p.previsualizacion_id = opts.previsualizacionId;
  if (opts.confirmoReconciliacion === true) p.confirmo_reconciliacion = true;
  return p;
}

const _subirEnUnPost = (fileObj, modo, opts) => {
  const fd = new FormData();
  fd.append('file', fileObj);
  const extra = paramsDeAplicacion(opts);
  // También en el formulario: el contrato no fija si el servidor los lee de la
  // URL o del cuerpo, y mandarlos en los dos lados no cambia nada si sobra.
  Object.entries(extra).forEach(([k, v]) => fd.append(k, String(v)));
  const qs = Object.entries(extra).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
  // opts.jornadaId → la carga es el CIERRE de ESA jornada (el backend registra
  // tipo='CIERRE_JORNADA' y ancla el job a la jornada operativa).
  // opts.confirmarEmpresa → la operadora YA respondió «sí, es la misma empresa»
  // para ESTE archivo y esta jornada, y el archivo que tenía el servidor venció
  // (se guarda unas horas porque trae datos personales), así que hay que
  // subirlo de nuevo. El servidor solo se salta esa comprobación —fecha, DPI y
  // el resto se revisan igual— y deja constancia en la auditoría.
  const url = opts.jornadaId
    ? `/api/jornadas/${opts.jornadaId}/carga-cierre?modo=${modo}${
      opts.confirmarEmpresa ? '&confirmar_empresa=true' : ''}${qs}`
    : `/api/cargas?modo=${modo}&tipo=${opts.tipo || 'MAESTRO'}${qs}`;
  return api.post(url, fd, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: SUBIDA_TIMEOUT_MS,
    onUploadProgress: opts.onUploadProgress,
    signal: opts.signal,
  }).then((r) => r.data);
};

export const apiCrearCarga = async (fileObj, modo = 'PREVIEW', opts = {}) => {
  // Camino de «confirmar empresa» reenviando el archivo: sigue yendo por el
  // POST de una sola vez. El servidor amarra esa confirmación al SHA-256 de una
  // carga BLOQUEADA anterior —es lo que impide meter el archivo de una empresa
  // en la jornada de otra— y ese cotejo todavía no existe en `/finalizar`.
  // Reimplementarlo a medias sería aflojar justo el invariante que protege.
  // Es además el caso raro: lo normal es confirmar SIN reenviar nada
  // (POST …/carga-cierre/{carga_id}/confirmar-empresa reusa el archivo).
  if (opts.confirmarEmpresa) return _subirEnUnPost(fileObj, modo, opts);

  try {
    return await subirReanudable(fileObj, {
      tipo: opts.jornadaId ? 'CIERRE_JORNADA' : (opts.tipo || 'MAESTRO'),
      jornadaId: opts.jornadaId || null,
      modo,
      paramsFinalizar: paramsDeAplicacion(opts),
      onProgreso: opts.onProgreso,
      onEstado: opts.onEstado,
      onSesion: opts.onSesion,
      signal: opts.signal,
    });
  } catch (e) {
    // Plan B para un único caso: que el backend desplegado todavía no exponga
    // `/api/subidas`. Así el portal no se rompe si el frontend llega antes que
    // el backend. Cualquier OTRO error se propaga tal cual — reintentar 37 MB
    // por el camino que ya se sabe que falla sería cambiar un error claro por
    // una espera larga y el mismo error.
    const esBackendViejo = e?.response?.status === 404
      && String(e?.config?.url || '').includes('/api/subidas');
    if (!esBackendViejo) throw e;
    return _subirEnUnPost(fileObj, modo, opts);
  }
};

/**
 * Aplica una carga YA previsualizada REUSANDO el archivo que el servidor
 * guardó, sin volver a subir los 34 MB.
 *
 * Subir el archivo desde una máquina real toma unos 80 segundos, así que
 * hacerlo dos veces (previsualizar y aplicar) es minuto y medio de espera
 * evitable. El camino normal es un POST vacío a `/aplicar`.
 *
 * El servidor responde `ARCHIVO_VENCIDO` (410) cuando el archivo de esa
 * previsualización ya venció o no se puede leer —el caso FRECUENTE: el TTL son
 * 4 horas y revisar una carga real (90+ jornadas) toma tiempo—. Ahí SÍ conviene
 * reenviar solo: el navegador todavía tiene el archivo en memoria, así que en
 * vez de dejar a quien aplica sin salida se reenvía automáticamente (avisando
 * por `onReenvio`), atado a la previsualización (`previsualizacion_id`) y con
 * la misma confirmación de la reconciliación; el servidor vuelve a exigir el
 * SHA256 antes de escribir nada, con lo cual la garantía de «se aplica lo que
 * se previsualizó» se mantiene igual de estricta.
 *
 * SOLO con ese código (ver `exigeReenvioDelArchivo`): un 410 sin código, o un
 * 409 `PREVISUALIZACION_YA_APLICADA`, NO reenvía. El 27-nov el riesgo real era
 * aplicar dos veces la misma previsualización.
 *
 * `opts.confirmoReconciliacion`: quien aplica marcó la casilla de los hallazgos
 * que se retiran y los datos de personas que cambian.
 *
 * 404 ("esa carga no existe") es un caso genuinamente distinto —la fila se
 * borró o el id es viejo— y NO se reintenta solo: mezclarlo con el 410 fue
 * justamente el bug (reenviaba sobre CUALQUIER 404, incluida una ruta
 * verdaderamente inexistente, saltándose la verificación del archivo). Ahí
 * se muestra el error del servidor tal cual y el usuario empieza de nuevo.
 *
 * @returns {Promise<{id:number, estado:string, mensaje?:string, reenviado:boolean}>}
 */
export const apiAplicarCarga = async (cargaId, fileObj, opts = {}) => {
  const cuerpo = opts.confirmoReconciliacion === true ? { confirmo_reconciliacion: true } : null;
  try {
    const r = await api.post(`/api/cargas/${cargaId}/aplicar`, cuerpo, {
      timeout: SUBIDA_TIMEOUT_MS,
      signal: opts.signal,
    });
    return { ...(r.data || {}), reenviado: false };
  } catch (e) {
    if (!fileObj || !exigeReenvioDelArchivo(e)) throw e;
    opts.onReenvio?.();
    const d = await apiCrearCarga(fileObj, 'APLICAR', { ...opts, previsualizacionId: cargaId });
    return { ...d, reenviado: true };
  }
};

// El contrato devuelve `resumen`/`conflictos`/`bloqueos` ya interpretados. Se
// aceptan además las columnas crudas (`*_json`, texto) para que la pantalla no
// quede en blanco si el servidor entrega la fila tal como está en la tabla.
function _campo(carga, nombre) {
  const v = carga[nombre] !== undefined ? carga[nombre] : carga[`${nombre}_json`];
  if (typeof v !== 'string') return v ?? null;
  if (!v.trim()) return null;
  try { return JSON.parse(v); } catch { return v; }
}

function _normalizarCarga(carga) {
  if (!carga || typeof carga !== 'object') return carga;
  return {
    ...carga,
    resumen: _campo(carga, 'resumen'),
    conflictos: _campo(carga, 'conflictos'),
    bloqueos: _campo(carga, 'bloqueos'),
  };
}

// `cfg.sinRedirigir401`: el sondeo corre solo, en segundo plano; con la sesión
// vencida avisa en vez de recargar la página (ver api/client.js).
export const apiGetCarga = (cargaId, cfg = {}) =>
  api.get(`/api/cargas/${cargaId}`, cfg).then((r) => _normalizarCarga(r.data));

/**
 * ¿Hay una carga ocupando el servidor AHORA MISMO?
 *
 * El servidor procesa una carga por vez (SQLite tiene un solo escritor), así
 * que mientras dura una, la siguiente subida termina rechazada. Este endpoint
 * —barato, en memoria, y lo puede consultar cualquier usuario— existe para
 * preguntarlo ANTES de empezar a mandar 35 MB. Ver `utils/carrilCarga`.
 *
 * Desde nov-2026 además alimenta la franja global (`context/CargaEstadoContext`)
 * y trae tipo, inicio, estimación, si bloquea escrituras y la última carga
 * terminada; todo opcional (ver `utils/estadoCarga.normalizarEstado`).
 *
 * @returns {Promise<{activa:boolean, carga_id:?number, modo:?string,
 *                    etapa:?string, progreso:number, mensaje:?string}>}
 */
export const apiEstadoCarga = (cfg = {}) =>
  api.get('/api/cargas/estado', { timeout: 10000, ...cfg }).then((r) => r.data);

export const apiListCargas = (limit = 20, cfg = {}) =>
  api.get('/api/cargas', { params: { limit }, ...cfg })
    .then((r) => (Array.isArray(r.data) ? r.data : (r.data?.data || [])));

/**
 * El Excel ORIGINAL de una carga, tal como se subió (solo administradores).
 *
 * El servidor lo guarda cifrado para siempre desde nov-2026 y lo descifra al
 * pedirlo; cada descarga queda en la auditoría. El nombre sale de
 * `Content-Disposition` (con sus tildes); si el navegador no deja leer la
 * cabecera, se usa el nombre que figura en la carga.
 *
 * El error también llega como Blob (por `responseType`): se convierte a JSON
 * antes de devolverlo, para que se lea su código (`ARCHIVO_NO_DISPONIBLE`…).
 *
 * @returns {Promise<{blob: Blob, nombre: string}>}
 */
export const apiDescargarArchivoOriginal = async (cargaId, nombreRespaldo) => {
  try {
    const r = await api.get(`/api/cargas/${cargaId}/archivo`, {
      responseType: 'blob',
      // 120 MB por la red institucional: los 15 s de siempre no alcanzan.
      timeout: 15 * 60 * 1000,
    });
    const nombre = nombreDeDisposicion(r.headers?.['content-disposition'],
      nombreRespaldo || `carga ${cargaId}.xlsx`);
    return { blob: r.data, nombre };
  } catch (e) {
    throw await errorConCuerpoLegible(e);
  }
};

// ── Catálogo de patologías (alta desde el portal, sin redespliegue) ──
export const apiListPatologias = () =>
  api.get('/api/admin/patologias').then((r) => r.data);

export const apiCreatePatologia = (body) =>
  api.post('/api/admin/patologias', body).then((r) => r.data);

export const apiUpdatePatologia = (id, body) =>
  api.put(`/api/admin/patologias/${id}`, body).then((r) => r.data);

// ── Cierre de jornada: análisis de datos ─────────────────────────────
// Estado del análisis cargado de UNA jornada (para la ficha): última carga
// aplicada tipo CIERRE + mini-KPIs del resumen.
// `cfg.sinRedirigir401`: el refresco que se dispara solo al terminar una carga.
export const apiGetCierreJornada = (jornadaId, cfg = {}) =>
  api.get(`/api/jornadas/${jornadaId}/cierre`, cfg).then((r) => r.data);

// Listado de colaboradores con hallazgos para REFERIR (nombres descifrados;
// mismo permiso que subir el cierre, acceso auditado en el servidor).
export const apiGetReferidos = (jornadaId) =>
  api.get(`/api/jornadas/${jornadaId}/referidos`).then((r) => r.data);

/**
 * «Sí, es la misma empresa»: repite una carga de cierre que quedó BLOQUEADA
 * porque el nombre de la empresa del archivo no cuadraba con el de la jornada.
 *
 * NO vuelve a subir el archivo: el servidor conservó el .xlsm de esa carga
 * (con su caducidad de siempre, porque trae datos personales) y lo comprueba
 * antes de reusarlo. Devuelve la carga NUEVA que hay que seguir sondeando.
 *
 * El servidor responde 410 si el archivo ya venció; ahí toca volver a subirlo
 * con `apiCrearCarga(..., {confirmarEmpresa: true})` — y ese camino solo lo
 * acepta si existe una previsualización DEL MISMO archivo (por SHA-256) que
 * haya quedado detenida por este motivo.
 *
 * Siempre previsualiza: el modo no es parámetro. Confirmar la empresa no puede
 * convertirse en escribir sin revisar; para escribir hay que pasar después por
 * «aplicar».
 *
 * @returns {Promise<{id:number, estado:string, mensaje?:string}>}
 */
export const apiConfirmarEmpresaCierre = (jornadaId, cargaId) =>
  api.post(
    `/api/jornadas/${jornadaId}/carga-cierre/${cargaId}/confirmar-empresa`,
  ).then((r) => r.data);

// ── Tamizajes sin jornada y unificación de empresas ──────────────────────

// `cfg.sinRedirigir401`: se vuelve a pedir solo cuando termina una carga.
export const apiTamizajesPendientes = (cfg = {}) =>
  api.get('/api/admin/tamizajes-pendientes', cfg).then((r) => r.data?.pendientes || []);

export const apiEnlazarTamizaje = (codigo, body) =>
  api.post(`/api/admin/tamizajes/${encodeURIComponent(codigo)}/enlazar`, body)
    .then((r) => r.data);

export const apiSugerenciasUnificacion = () =>
  api.get('/api/empresas/unificacion/sugerencias').then((r) => r.data?.pares || []);

export const apiPlanUnificacion = (conservarId, absorberId) =>
  api.get(`/api/empresas/${conservarId}/unificacion`, { params: { absorber: absorberId } })
    .then((r) => r.data);

export const apiUnificarEmpresa = (conservarId, body) =>
  api.post(`/api/empresas/${conservarId}/unificar`, body).then((r) => r.data);

export const apiNoSonLaMisma = (empresaA, empresaB) =>
  api.post('/api/empresas/unificacion/no-son-la-misma', { empresa_a: empresaA, empresa_b: empresaB })
    .then((r) => r.data);
