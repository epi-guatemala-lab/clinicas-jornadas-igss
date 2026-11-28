import { fmtDuracion, fmtHora, fmtMomento, msDeSello } from './format';

/**
 * Lectura de `GET /api/cargas/estado` y redacción de la franja global.
 *
 * Origen (27-nov-2026): una carga de datos epidemiológicos tardó 30 minutos y
 * quien la hizo creyó a los cinco que ya había terminado. Nada en el portal le
 * decía lo contrario fuera de la pantalla de carga, y la gente de Epidemiología
 * miraba cifras a medias sin saberlo. Este módulo decide QUÉ se dice y CUÁNDO;
 * el contexto (`context/CargaEstadoContext`) solo pregunta y guarda.
 *
 * Todo campo que agregó el contrato de nov-2026 es opcional: el portal nuevo
 * tiene que poder convivir con el servidor anterior. Cuando falta un dato, se
 * supone lo prudente (por ejemplo: carga activa sin `bloquea_escrituras` = sí
 * bloquea, que es lo que hacía el servidor anterior incluso al previsualizar).
 */

// Versión del contrato de la API que entiende ESTE portal. Si el servidor
// anuncia una mayor, el navegador tiene un portal viejo en caché.
export const API_VERSION_ESPERADA = 2;

export const SONDEO_REPOSO_MS = 20000;
export const SONDEO_ACTIVO_MS = 5000;

const TIPOS = ['EPIDEMIOLOGIA', 'MAESTRO', 'CIERRE_JORNADA'];
const MODOS = ['PREVIEW', 'APLICAR'];

const numONull = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const textoONull = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const enLista = (v, lista) => (lista.includes(v) ? v : null);

function normalizarUltima(u) {
  if (!u || typeof u !== 'object') return null;
  const id = numONull(u.carga_id);
  if (id == null) return null;
  return {
    carga_id: id,
    tipo: enLista(u.tipo, TIPOS),
    modo: enLista(u.modo, MODOS),
    estado: textoONull(u.estado),
    // true / false / null (desconocido: por ejemplo una previsualización)
    aplicado: u.aplicado === true ? true : (u.aplicado === false ? false : null),
    cambio_datos: u.cambio_datos === true,
    finalizado_at: textoONull(u.finalizado_at),
  };
}

/**
 * Estado del carril con defaults prudentes. Nunca devuelve null: sin respuesta
 * todavía, «no hay carga activa».
 */
export function normalizarEstado(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const activa = r.activa === true;
  const conoceBloqueo = typeof r.bloquea_escrituras === 'boolean';
  return {
    activa,
    carga_id: activa ? numONull(r.carga_id) : null,
    modo: activa ? enLista(r.modo, MODOS) : null,
    tipo: activa ? enLista(r.tipo, TIPOS) : null,
    etapa: activa ? textoONull(r.etapa) : null,
    progreso: activa ? Math.max(0, Math.min(100, Math.round(numONull(r.progreso) ?? 0))) : 0,
    mensaje: textoONull(r.mensaje),
    iniciado_at: activa ? textoONull(r.iniciado_at) : null,
    transcurrido_s: activa ? numONull(r.transcurrido_s) : null,
    estimado_s: activa ? numONull(r.estimado_s) : null,
    sin_avance_s: activa ? numONull(r.sin_avance_s) : null,
    estancada: activa && r.estancada === true,
    // Servidor anterior: ni el campo existe, y sí bloqueaba (también al
    // previsualizar). Ante la duda, se avisa que no se puede guardar.
    bloquea_escrituras: activa && (conoceBloqueo ? r.bloquea_escrituras : true),
    conoce_bloqueo: conoceBloqueo,
    api_version: r.api_version ?? null,
    ultima: normalizarUltima(r.ultima),
    // El servidor nuevo SIEMPRE manda la clave (null si no hubo ninguna): así
    // se distingue «no terminó ninguna» de «este servidor no lo informa».
    trae_ultima: Object.prototype.hasOwnProperty.call(r, 'ultima'),
  };
}

/** ¿La carga activa escribe datos? (aplicación de cualquier tipo). */
export const esAplicacionActiva = (e) => Boolean(e?.activa && e.modo === 'APLICAR');

/** Aplicación o cierre de jornada: lo que toma la base y conviene seguir de cerca. */
const esActivaQueImporta = (e) => Boolean(e?.activa
  && (e.modo === 'APLICAR' || e.tipo === 'CIERRE_JORNADA'));

/**
 * Cada cuánto preguntar.
 * - Pestaña oculta → `null` (pausa: nadie mira, no se gasta red ni servidor).
 * - Aplicación o cierre en curso → 5 s.
 * - Cualquier carga en curso con alguien siguiéndola en la pantalla de carga
 *   (`rapido`) → 5 s: la previsualización también tarda minutos.
 * - Reposo → 20 s.
 */
export function intervaloSondeo(estado, { visible = true, rapido = false } = {}) {
  if (!visible) return null;
  if (esActivaQueImporta(estado)) return SONDEO_ACTIVO_MS;
  if (rapido && estado?.activa) return SONDEO_ACTIVO_MS;
  return SONDEO_REPOSO_MS;
}

/**
 * ¿Dos estados normalizados dicen lo mismo? El sondeo pregunta cada 5 o 20 s y
 * casi siempre la respuesta es idéntica a la anterior: guardarla igual
 * cambiaba el valor del contexto y volvía a pintar cada pantalla que lo lee
 * (las doce gráficas de Epidemiología, cada 5 s durante una aplicación).
 */
export function mismoEstado(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const claves = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of claves) {
    const x = a[k];
    const y = b[k];
    if (x === y) continue;
    if (x && y && typeof x === 'object' && typeof y === 'object') {
      if (JSON.stringify(x) !== JSON.stringify(y)) return false;
      continue;
    }
    return false;
  }
  return true;
}

/**
 * ¿El servidor habla una versión de contrato MAYOR que la de este portal? Ahí
 * el navegador está usando un portal viejo guardado: recargar lo arregla. Si el
 * servidor es más viejo (o no dice nada), recargar no cambiaría nada y no se
 * molesta a nadie.
 */
export function hayVersionNueva(apiVersion, esperada = API_VERSION_ESPERADA) {
  if (apiVersion === null || apiVersion === undefined || apiVersion === '') return false;
  const v = Number(apiVersion);
  const e = Number(esperada);
  if (Number.isFinite(v) && Number.isFinite(e)) return v > e;
  return String(apiVersion) !== String(esperada);
}

// ── Textos ────────────────────────────────────────────────────────────

const NOMBRE_TIPO = {
  EPIDEMIOLOGIA: 'datos epidemiológicos',
  MAESTRO: 'carga completa del Excel maestro',
  CIERRE_JORNADA: 'análisis de cierre de una jornada',
};

/** «la carga #17 (datos epidemiológicos)» o «la carga #17» si no se sabe el tipo. */
function cargaConTipo(id, tipo) {
  const base = id != null ? `la carga #${id}` : 'una carga';
  return NOMBRE_TIPO[tipo] ? `${base} (${NOMBRE_TIPO[tipo]})` : base;
}

const capitalizar = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * Detalle del avance de la carga activa, en piezas cortas (la franja las
 * separa con «·»): etapa y porcentaje, inicio, fin estimado o «está tardando
 * más de lo habitual», y el aviso de carga trabada.
 */
export function piezasDeAvance(e, ahoraMs = Date.now()) {
  if (!e?.activa) return [];
  const piezas = [];
  piezas.push(`${e.etapa || 'Preparando'} · ${e.progreso}%`);
  const inicioMs = msDeSello(e.iniciado_at);
  if (inicioMs != null) piezas.push(`empezó ${fmtMomento(inicioMs, ahoraMs)}`);
  if (e.estancada) {
    const min = Math.max(1, Math.round((e.sin_avance_s || 0) / 60));
    piezas.push(`no avanza desde hace ${min} ${min === 1 ? 'minuto' : 'minutos'}: avisá al equipo técnico`);
  } else if (e.estimado_s != null && e.estimado_s > 0) {
    const pasado = e.transcurrido_s != null && e.transcurrido_s > e.estimado_s;
    if (pasado) {
      piezas.push('está tardando más de lo habitual');
    } else if (inicioMs != null) {
      piezas.push(`termina cerca de las ${fmtHora(inicioMs + e.estimado_s * 1000)}`);
    } else if (e.transcurrido_s != null) {
      const d = fmtDuracion(e.estimado_s - e.transcurrido_s);
      piezas.push(`${/^(1 |menos)/.test(d) ? 'falta' : 'faltan'} ${d} aproximadamente`);
    }
  }
  return piezas;
}

/** Qué pueden hacer los demás mientras dura. */
export function textoEscrituras(e, { esAdmin = false } = {}) {
  if (!e?.activa) return '';
  if (e.bloquea_escrituras) {
    // Lo que se intenta guardar mientras tanto NO queda en cola: el servidor
    // lo rechaza y hay que volver a guardarlo al terminar (mismo consejo que
    // da el error CARGA_EN_CURSO en utils/apiError).
    return 'Mientras dure, el portal no acepta cambios: podés consultar, pero lo que intentes guardar no entra; cuando termine, volvé a guardarlo.';
  }
  if (e.modo === 'PREVIEW') {
    return esAdmin
      ? 'La previsualización trabaja sobre una copia: el portal sigue aceptando cambios.'
      : 'El portal sigue aceptando cambios mientras tanto.';
  }
  // Una aplicación (o un cierre) que todavía no tomó la base: el candado llega
  // en instantes, al empezar el respaldo. Es justo lo que se lee al tocar
  // «Aplicar» —el primer sondeo cae en «Preparando»— y la pantalla lo repetía
  // hasta el sondeo siguiente; prometer «sigue aceptando cambios» invitaba a
  // ponerse a guardar algo que iba a rebotar. Mismo criterio que el redactor
  // del servidor (`carga_worker.mensaje_carril`).
  if ((e.progreso ?? 0) >= 97) return '';   // ya guardó: está anotando el desenlace
  return 'Mientras se aplique, el portal no va a aceptar cambios: si estás por guardar algo, hacelo ahora.';
}

/**
 * Franja de una carga ACTIVA, o null si a esta persona no le corresponde verla.
 * Las previsualizaciones no se anuncian a quien no es admin: no cambian nada
 * de lo que ve. La excepción es que bloqueen el portal (servidor anterior, o
 * la previsualización de un cierre, que corre sobre la base viva): ahí sí hay
 * que decir que no se puede guardar, sin hablar de previsualizaciones.
 */
export function franjaActiva(e, { esAdmin = false, ahoraMs = Date.now() } = {}) {
  if (!e?.activa) return null;
  const esPreview = e.modo === 'PREVIEW';
  if (!esAdmin && esPreview && !e.bloquea_escrituras) return null;

  let titulo;
  if (!esAdmin && esPreview) {
    titulo = 'El portal está terminando un proceso de carga de datos';
  } else if (!esAdmin) {
    titulo = `Se están actualizando los datos del portal (carga #${e.carga_id ?? '—'})`;
  } else if (esPreview) {
    titulo = `Se está previsualizando ${cargaConTipo(e.carga_id, e.tipo)}`;
  } else if (e.modo === 'APLICAR') {
    titulo = `Se está aplicando ${cargaConTipo(e.carga_id, e.tipo)}`;
  } else {
    titulo = `Está en curso ${cargaConTipo(e.carga_id, e.tipo)}`;
  }

  return {
    fase: 'activa',
    carga_id: e.carga_id,
    tono: e.estancada ? 'danger' : (e.bloquea_escrituras ? 'warning' : 'info'),
    estancada: e.estancada === true,
    titulo,
    // A quien no es admin no se le dan etapas internas de un proceso que no
    // es suyo, pero sí cuándo empezó y cuándo termina.
    piezas: (!esAdmin && esPreview) ? piezasDeAvance(e, ahoraMs).slice(1) : piezasDeAvance(e, ahoraMs),
    progreso: e.progreso,
    escrituras: textoEscrituras(e, { esAdmin }),
    ofreceActualizar: false,
    ofreceIrACargas: esAdmin,
  };
}

/**
 * Franja de una carga que TERMINÓ mientras esta pestaña la tenía a la vista.
 *
 * @param {object|null} ultima  `estado.ultima` normalizada (servidor nuevo)
 * @param {object|null} vista   lo que esta pestaña vio en curso {carga_id, modo, tipo}
 *                              (sirve cuando el servidor anterior no manda `ultima`)
 */
export function franjaFinal(ultima, vista, { esAdmin = false, ahoraMs = Date.now() } = {}) {
  const u = ultima || null;
  const id = u?.carga_id ?? vista?.carga_id ?? null;
  if (id == null) return null;
  const modo = u?.modo ?? vista?.modo ?? null;
  const tipo = u?.tipo ?? vista?.tipo ?? null;
  const cuando = u?.finalizado_at ? fmtMomento(u.finalizado_at, ahoraMs) : '';
  const enCuando = cuando ? ` ${cuando}` : '';
  const base = { fase: 'final', carga_id: id, piezas: [], progreso: null, escrituras: '' };

  // Previsualización: solo le importa a quien carga.
  if (modo === 'PREVIEW') {
    if (!esAdmin) return null;
    const estado = u?.estado;
    if (estado === 'BLOQUEADA') {
      return { ...base, tono: 'warning', titulo: `La previsualización #${id} quedó detenida${enCuando}`,
        detalle: 'Revisá los motivos en «Carga de datos»: no se escribió nada.',
        ofreceActualizar: false, ofreceIrACargas: true };
    }
    if (estado === 'FALLIDA') {
      return { ...base, tono: 'danger', titulo: `La previsualización #${id} falló${enCuando}`,
        detalle: 'No se escribió nada. Revisá el detalle en «Carga de datos».',
        ofreceActualizar: false, ofreceIrACargas: true };
    }
    return { ...base, tono: 'info', titulo: `La previsualización #${id} terminó${enCuando}`,
      detalle: 'Todavía no se aplicó: revisala en «Carga de datos» y decidí si la aplicás.',
      ofreceActualizar: false, ofreceIrACargas: true };
  }

  const nombre = NOMBRE_TIPO[tipo] ? ` (${NOMBRE_TIPO[tipo]})` : '';
  if (u && u.aplicado === false) {
    // A quien no es admin el servidor no le manda cargas que no cambiaron
    // datos; si igual llegara una, no hay nada que actualizar ni que contarle.
    if (!esAdmin) return null;
    const verbo = u.estado === 'BLOQUEADA' ? 'quedó bloqueada' : 'se interrumpió';
    return { ...base, tono: 'danger', titulo: `La carga #${id}${nombre} ${verbo}${enCuando}: no se guardó nada`,
      detalle: 'Los datos siguen como estaban antes de la carga. El motivo está en «Carga de datos».',
      ofreceActualizar: false, ofreceIrACargas: true };
  }
  if (u && u.aplicado === true && !u.cambio_datos) {
    return { ...base, tono: 'success', titulo: `La carga #${id}${nombre} se aplicó${enCuando}`,
      detalle: 'No cambió ningún dato de los que se ven en el portal.',
      ofreceActualizar: false, ofreceIrACargas: esAdmin };
  }
  if (u && u.aplicado === true) {
    return { ...base, tono: 'success', titulo: `La carga #${id}${nombre} terminó${enCuando}`,
      detalle: 'Las pantallas abiertas todavía muestran los datos de antes: tocá «Actualizar datos» para verlos sin recargar la página.',
      ofreceActualizar: true, ofreceIrACargas: esAdmin };
  }
  // Sin desenlace conocido (servidor anterior): se dice solo lo que se sabe.
  return { ...base, tono: 'info', titulo: `La carga #${id}${nombre} terminó${enCuando}`,
    detalle: esAdmin
      ? 'El resultado está en «Carga de datos». Si cambió datos, tocá «Actualizar datos» para verlos sin recargar la página.'
      : 'Si cambió datos, tocá «Actualizar datos» para verlos sin recargar la página.',
    ofreceActualizar: true, ofreceIrACargas: esAdmin };
}

/**
 * Nota para Epidemiología: solo con una APLICACIÓN en curso (una
 * previsualización no cambia lo que se ve).
 */
export function notaEpidemiologia(e) {
  if (!esAplicacionActiva(e)) return null;
  return `Los datos de esta pantalla no incluyen todavía la carga en curso (#${e.carga_id ?? '—'}). `
    + 'Cuando termine, tocá «Actualizar datos» en el aviso de arriba.';
}

/**
 * Aviso previo a una subida cuando el servidor está ocupado (lo usa
 * `utils/carrilCarga`). Se arma con el mismo redactor que la franja para que
 * los dos lugares digan lo mismo.
 */
export function avisoCarrilOcupado(e, { esAdmin = true, ahoraMs = Date.now() } = {}) {
  if (!e?.activa) return null;
  const piezas = piezasDeAvance(e, ahoraMs);
  return {
    titulo: 'Hay una carga en proceso',
    detalle: capitalizar(`${cargaConTipo(e.carga_id, esAdmin ? e.tipo : null)} está en curso: el servidor atiende una carga por vez.`),
    sugerencia: [
      piezas.length ? `Va así: ${piezas.join(' · ')}.` : '',
      'No se subió nada todavía. Esperá a que termine y tocá «Reintentar»: tu archivo sigue elegido.',
    ].filter(Boolean).join(' '),
  };
}

// ── Lo que se anuncia al lector de pantalla ───────────────────────────
export const TEXTO_SESION_VENCIDA = 'Tu sesión venció: copiá aparte lo que estés escribiendo y volvé a entrar';

/**
 * El texto de la ÚNICA región viva del portal (la lee un lector de pantalla
 * cada vez que cambia). Cambia solo con la fase: empezó una carga, terminó,
 * se trabó, venció la sesión. El porcentaje, la etapa y la hora estimada
 * cambian cada pocos segundos y NO van acá: antes la franja entera (con su
 * barra y sus botones) y el panel «Carga en curso» eran regiones vivas, y
 * durante una carga de media hora se anunciaba dos veces el mismo avance cada
 * 5 s.
 *
 * @param {{franja: object|null, sesionVencida: boolean}} p
 */
export function anuncioDeFase({ franja = null, sesionVencida = false } = {}) {
  if (sesionVencida) return `${TEXTO_SESION_VENCIDA}.`;
  if (!franja) return '';
  if (franja.fase === 'activa') {
    const trabada = franja.estancada
      ? ' No avanza desde hace varios minutos: avisá al equipo técnico.' : '';
    return `${franja.titulo}.${trabada}`;
  }
  return `${franja.titulo}.${franja.detalle ? ` ${franja.detalle}` : ''}`;
}

// ── Franjas cerradas (recordadas por carga) ───────────────────────────
export const CLAVE_CERRADAS = 'jornadas_franjas_cerradas';
const MAX_CERRADAS = 30;

export const claveFranja = (cargaId, fase) => `${cargaId}:${fase}`;

/** Agrega una clave a la lista (sin repetir y con tope: no crece para siempre). */
export function agregarCerrada(lista, clave) {
  const base = Array.isArray(lista) ? lista.filter((x) => x !== clave) : [];
  base.push(clave);
  return base.slice(-MAX_CERRADAS);
}
