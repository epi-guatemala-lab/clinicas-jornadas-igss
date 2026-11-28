/**
 * Traduce un error de axios a un mensaje ACCIONABLE en español.
 *
 * Existe porque el patrón `e.response?.data?.detail || 'Error'` deja al usuario
 * con un texto genérico que no dice qué hacer: quedaba igual una sesión vencida,
 * un archivo de 200 MB o el servidor caído. Cada situación tiene su causa y su
 * salida, y el que carga el Excel una vez al mes no es técnico.
 */

const LIMITE_MB = 120;   // config.CARGA_MAX_MB del backend

/** Detalle textual que mandó el backend (FastAPI usa `detail`). */
// Pydantic antepone «Value error, » (en inglés) a los mensajes de los
// validadores; el mensaje ya está en español y el prefijo solo confunde.
const sinPrefijo = (t) => String(t).replace(/^Value error,\s*/i, '').trim();

function detalle(e) {
  const d = e?.response?.data?.detail ?? e?.response?.data?.error;
  if (typeof d === 'string' && d.trim()) return sinPrefijo(d);
  // FastAPI/Pydantic devuelve `detail` como ARRAY de objetos {loc, msg} cuando
  // falla la validación (422). Se aplana UNA LÍNEA POR CAMPO, con el nombre del
  // campo delante: quedarse con el primer `msg` escondía los demás errores y
  // obligaba a reenviar el formulario tantas veces como campos malos tuviera,
  // sin decir nunca cuál era. Y pasar el arreglo tal cual al JSX tumbaba el
  // portal entero («Objects are not valid as a React child»).
  if (Array.isArray(d) && d.length) {
    const partes = d.map((x) => {
      const campo = (Array.isArray(x?.loc) ? x.loc : [])
        .filter((p) => p !== 'body')
        .map((p) => (typeof p === 'number' ? `#${p + 1}` : String(p)))
        .join(' › ');
      const msg = (typeof x?.msg === 'string' && x.msg.trim()) ? sinPrefijo(x.msg) : 'valor inválido';
      return campo ? `${campo}: ${msg}` : msg;
    }).filter(Boolean);
    if (partes.length) return partes.join(' · ');
  }
  // Los avisos con código (POSIBLE_DUPLICADA, EMPRESA_PARECIDA…) traen su
  // texto en `mensaje`: es lo que tiene que leer la persona.
  if (d && typeof d === 'object' && typeof d.mensaje === 'string' && d.mensaje.trim()) {
    return d.mensaje.trim();
  }
  // Un objeto suelto: preferible verlo serializado a un '[object Object]'.
  if (d && typeof d === 'object') {
    try { return JSON.stringify(d); } catch { return ''; }
  }
  return '';
}

/**
 * Código de máquina del error (`detail.codigo`, la convención del proyecto), o
 * null si el servidor no mandó ninguno.
 *
 * Las decisiones se toman por CÓDIGO y no por número de estado: un 409 puede
 * ser «hay otra carga en curso», «esa previsualización ya se aplicó» o «la
 * jornada parece duplicada», y cada uno pide una salida distinta. Decidir por
 * el 409 a secas es como un «ya estaba cerrada» terminó tapando un aviso de
 * jornada duplicada. El 503 del middleware de cargas trae además la bandera
 * `carga_en_curso` desde antes de que existieran los códigos.
 */
export function codigoDeError(e) {
  const data = e?.response?.data;
  const d = data?.detail;
  if (d && typeof d === 'object' && !Array.isArray(d) && typeof d.codigo === 'string' && d.codigo) {
    return d.codigo;
  }
  if (data && typeof data.codigo === 'string' && data.codigo) return data.codigo;
  if (data?.carga_en_curso === true) return 'CARGA_EN_CURSO';
  return null;
}

/** Los datos extra que acompañan a un error con código (`aplicada_en`, etc.). */
export function datosDeError(e) {
  const d = e?.response?.data?.detail;
  return d && typeof d === 'object' && !Array.isArray(d) ? d : {};
}

/**
 * ¿Hay que volver a mandar el archivo para aplicar? SOLO si el servidor dice
 * con su código que el de la previsualización venció.
 *
 * Antes bastaba un 410 a secas, y un 410 también salía cuando el archivo ya no
 * estaba porque OTRA aplicación se lo había llevado: reenviarlo ahí era aplicar
 * dos veces la misma previsualización. Un servidor anterior (410 sin código)
 * no dispara el reenvío: la persona vuelve a previsualizar, que es lo seguro.
 */
export function exigeReenvioDelArchivo(e) {
  return codigoDeError(e) === 'ARCHIVO_VENCIDO';
}

/** Textos de los errores con código de las cargas (contrato de nov-2026). */
function porCodigo(codigo, e, accion, backend) {
  const extra = datosDeError(e);
  switch (codigo) {
    case 'CARGA_EN_CURSO':
      if (e?.response?.status === 503) {
        return {
          titulo: 'El portal está en solo lectura mientras termina una carga de datos',
          detalle: backend,
          sugerencia: 'No se guardó tu cambio. El aviso de arriba dice cuánto le falta: cuando termine, volvé a guardar. Mientras tanto podés seguir consultando.',
        };
      }
      return {
        titulo: 'Ya hay una carga en proceso',
        detalle: backend,
        sugerencia: 'El servidor atiende una carga por vez. No se guardó nada: esperá a que termine y volvé a intentarlo.',
      };
    case 'PREVISUALIZACION_YA_APLICADA':
      return {
        titulo: 'Esta previsualización ya se aplicó',
        detalle: backend,
        sugerencia: extra.aplicada_en != null
          ? `Se aplicó en la carga #${extra.aplicada_en}: revisá su resultado en el historial. Para volver a cargar, elegí el archivo y previsualizá de nuevo.`
          : 'Revisá el resultado en el historial. Para volver a cargar, elegí el archivo y previsualizá de nuevo.',
      };
    case 'PREVISUALIZACION_VIEJA':
      return {
        titulo: 'La previsualización quedó vieja',
        detalle: backend,
        sugerencia: 'Desde que la hiciste se aplicó otra carga o se cerró una jornada, así que lo que muestra ya no es lo que pasaría. No se escribió nada: previsualizá de nuevo con el mismo archivo.',
      };
    case 'REQUIERE_CONFIRMAR_RECONCILIACION':
      return {
        titulo: 'Falta confirmar los cambios sobre datos que ya estaban',
        detalle: backend,
        sugerencia: 'No se escribió nada. Revisá la lista de hallazgos que se quitan y de datos de personas que cambian, marcá la casilla de confirmación y volvé a aplicar.',
      };
    case 'ARCHIVO_VENCIDO':
      return {
        titulo: 'El archivo de la previsualización ya venció',
        detalle: backend,
        sugerencia: 'Por seguridad (trae datos personales) el servidor lo guarda solo unas horas. No se escribió nada: elegí el archivo otra vez y previsualizá de nuevo.',
      };
    // Archivo permanente de los Excel (nov-2026). El texto del servidor ya dice
    // qué pasó con lo que se subió (si se descartó o sigue allá), así que la
    // sugerencia no lo repite.
    case 'ARCHIVO_NO_ARCHIVADO':
      return {
        titulo: 'No se pudo guardar la copia permanente del archivo',
        detalle: backend,
        sugerencia: 'Ninguna carga entra sin su archivo guardado, así que no se registró nada. Avisale al equipo técnico con la hora exacta.',
      };
    case 'ARCHIVO_NO_DISPONIBLE':
      return {
        titulo: 'Esta carga no tiene el archivo original guardado',
        detalle: backend,
        sugerencia: 'Es anterior a noviembre de 2026, cuando el portal todavía borraba el archivo al terminar la carga.',
      };
    case 'ARCHIVO_DANADO':
      return {
        titulo: 'El archivo guardado no pasó la comprobación',
        detalle: backend,
        sugerencia: 'No se entregó nada. Avisale al equipo técnico con el número de carga.',
      };
    default:
      return null;
  }
}

/**
 * @param {Error} e error de axios
 * @param {string} accion qué se estaba haciendo, en infinitivo ("subir el archivo")
 * @returns {{titulo:string, detalle:string, sugerencia:string, codigo:?string}}
 */
export function describirError(e, accion = 'completar la operación') {
  const codigo = codigoDeError(e);
  const d = describirSinCodigo(e, accion, codigo);
  return { ...d, codigo };
}

function describirSinCodigo(e, accion, codigo) {
  const status = e?.response?.status;
  const backend = detalle(e);

  const conocido = codigo ? porCodigo(codigo, e, accion, backend) : null;
  if (conocido) return conocido;

  // Cancelado a propósito por el usuario (AbortController)
  if (e?.code === 'ERR_CANCELED' || e?.name === 'CanceledError') {
    return {
      titulo: 'Se canceló la operación',
      detalle: '',
      sugerencia: 'Podés volver a intentarlo cuando quieras.',
    };
  }

  // Sin respuesta del servidor: red caída, VPN, servidor apagado o tiempo agotado
  if (!e?.response) {
    if (e?.code === 'ECONNABORTED') {
      // El texto anterior hablaba SIEMPRE de subir un archivo («El archivo tardó
      // demasiado en subir… no quedó nada a medias»), y este helper lo usan
      // también el sorteo, el cierre de jornada, el alta de patologías y el
      // guardado de empresas: a quien pedía una propuesta de equipo se le
      // contestaba por un archivo que no existía. La `accion` ya llega por
      // parámetro desde 2026 y no se estaba usando.
      //
      // Tampoco se puede prometer que no quedó nada: un timeout es justamente
      // el caso en el que NO se sabe. El cliente corta a los 15 s (client.js) y
      // el servidor puede haber terminado igual —una propuesta de sorteo tarda
      // milisegundos y queda registrada aunque la respuesta no llegue, y una
      // subida por trozos deja el avance guardado a propósito—. Por eso el
      // consejo es comprobar antes de reintentar, no reintentar a ciegas.
      return {
        titulo: `No se pudo ${accion}: se agotó el tiempo de espera`,
        detalle: 'El servidor pudo haberlo procesado igual.',
        sugerencia: 'Revisá tu conexión y, antes de volver a intentarlo, comprobá si el cambio quedó hecho.',
      };
    }
    return {
      titulo: 'No hay conexión con el servidor',
      detalle: e?.message || '',
      sugerencia: 'Verificá tu conexión a la red del IGSS. Nada se guardó; podés reintentar sin riesgo de duplicar.',
    };
  }

  switch (status) {
    case 400:
      // Este helper lo usan también los formularios y el cierre de una jornada:
      // hablar siempre de «el Excel maestro» mandaba a revisar un archivo que
      // no era el que se estaba subiendo (o que ni existía).
      if (!/archivo/i.test(accion)) {
        return { titulo: `No se pudo ${accion}`, detalle: backend, sugerencia: 'Revisá los datos y volvé a intentarlo.' };
      }
      return {
        titulo: 'El archivo no es válido',
        detalle: backend,
        sugerencia: 'Asegurate de subir el archivo correcto (.xlsx o .xlsm), completo y sin tenerlo abierto en otro programa mientras lo subís.',
      };
    case 401:
      // Con el aviso de sesión vencida ya en pantalla, el interceptor no
      // recarga la página (api/sesion.js): la persona sigue acá y lo que tiene
      // que leer es que no se guardó y cómo poner a salvo lo que escribió.
      if (e?.sesionVencida) {
        const lectura = !e?.config?.method || String(e.config.method).toLowerCase() === 'get';
        return {
          titulo: 'Tu sesión venció',
          detalle: lectura ? 'No se pudo traer esta información.' : 'Este cambio no se guardó.',
          sugerencia: 'Copiá aparte lo que estés escribiendo y tocá «Volver a entrar» en el aviso.',
        };
      }
      return {
        titulo: 'Tu sesión venció',
        detalle: backend,
        sugerencia: 'Volvé a iniciar sesión y repetí lo que estabas haciendo: no se guardó ningún cambio.',
      };
    case 403:
      return {
        titulo: 'No tenés permiso para esta acción',
        detalle: backend,
        sugerencia: 'Tu usuario puede consultar, pero no modificar. Si necesitás hacerlo, pedile a un administrador que te dé permiso de edición.',
      };
    case 404:
      return {
        titulo: 'No se encontró lo que se pidió',
        detalle: backend,
        sugerencia: 'Puede que la carga se haya borrado o que el servidor esté en una versión anterior.',
      };
    case 409:
      // Un choque de agenda (persona ya asignada a otra jornada o traslado) es
      // un 409 también, pero no tiene nada que ver con las cargas del Excel:
      // titularlo «Ya hay una carga en proceso» mandaba a buscar donde no era.
      if (/^Conflicto de agenda/i.test(backend)) {
        return {
          titulo: 'Hay personal ocupado en esas fechas',
          detalle: backend,
          sugerencia: 'Quitá a esa persona del equipo, cambiá el horario o elegí a otra y volvé a guardar.',
        };
      }
      // Servidor anterior, sin código: su único 409 de carril es este texto.
      // Con el portal preguntando antes de subir (`utils/carrilCarga`), llegar
      // acá significa que el servidor se ocupó ENTRE esa consulta y la subida:
      // el archivo viajó y se descartó, nada quedó a medias. La sugerencia no
      // puede mandar «al historial de abajo»: esta pantalla puede ser la de una
      // jornada, que no lo tiene.
      if (/carga en proceso/i.test(backend)) {
        return {
          titulo: 'Ya hay una carga en proceso',
          detalle: backend,
          sugerencia: 'El servidor atiende una carga por vez y otra se le adelantó. No se guardó nada: esperá a que termine y volvé a intentarlo.',
        };
      }
      // Cualquier otro 409 («esa carga no es una previsualización», «quedó con
      // bloqueos»…): titularlo «hay una carga en proceso» mandaba a esperar
      // algo que no estaba pasando. El texto del servidor ya dice qué hacer.
      return {
        titulo: `No se pudo ${accion}`,
        detalle: backend,
        sugerencia: '',
      };
    case 413:
      return {
        titulo: 'El archivo es demasiado grande',
        detalle: backend || `El límite del servidor es de ${LIMITE_MB} MB.`,
        sugerencia: 'Confirmá que estás subiendo el archivo correcto y no un respaldo con hojas de más.',
      };
    case 422:
      return {
        titulo: 'Faltan datos o están mal escritos',
        detalle: backend,
        sugerencia: 'Corregí lo señalado y volvé a enviar.',
      };
    case 429:
      // El backend del sorteo manda la hora exacta de liberación en `detail`
      // («Podés volver a intentarlo a las 14:35») y `Retry-After` en segundos.
      // Cuando viene esa frase, un «esperá un momento» genérico encima es más
      // vago que lo que ya se dijo: se calla y se deja hablar al servidor.
      return {
        titulo: 'Demasiados intentos seguidos',
        detalle: backend,
        sugerencia: backend ? '' : 'Esperá un momento antes de volver a intentar.',
      };
    case 503:
      // Dos 503 distintos llegan por acá y NO se pueden contestar igual:
      //
      //  1. `carga_en_curso: true` — el middleware `_escrituras_durante_carga`
      //     de `main.py` rebota las escrituras mientras se aplica una carga:
      //     puede durar minutos (el 27-nov fueron 30), se sabe por qué y hay
      //     que esperar. Nunca prometer «segundos».
      //  2. Sin esa bandera — un servicio del backend que no está disponible
      //     (por ejemplo el módulo de sorteo cuando su base no cargó). Mandar a
      //     «esperar a que termine la carga» que no existe deja al operador
      //     mirando un historial de cargas vacío mientras el problema es otro.
      // (El de `carga_en_curso: true` ya lo atendió `porCodigo`: el middleware
      // de cargas lo marca con esa bandera y, desde nov-2026, con su código.)
      return {
        titulo: `No se pudo ${accion}`,
        detalle: backend || 'El servidor no puede atender esto ahora mismo; probá en un momento.',
        sugerencia: 'No se guardó nada. Si sigue igual dentro de unos minutos, avisale al equipo técnico con la hora exacta.',
      };
    default:
      if (status >= 500) {
        return {
          titulo: 'El servidor tuvo un problema',
          detalle: backend || `Código ${status}.`,
          sugerencia: `No se pudo ${accion}. Si vuelve a pasar, avisale al equipo técnico con la hora exacta.`,
        };
      }
      return {
        titulo: `No se pudo ${accion}`,
        detalle: backend || `Código ${status}.`,
        sugerencia: '',
      };
  }
}

/**
 * Mensaje corto para el error de UNA tarjeta de gráficas (`useApi` devuelve el
 * número de estado como texto, o el mensaje de red). Antes las tarjetas de
 * Epidemiología tragaban cualquier error y quedaban vacías: un 500 se veía
 * igual que «no hay datos», que es justo lo que no puede pasar con cifras.
 *
 * Sin números de estado en el texto: estas tarjetas las leen gerencia y
 * SIPRESALUD, y «(404)» o «(503)» no les dice nada. Al equipo técnico le basta
 * la hora para encontrarlo en el registro del servidor.
 */
export function mensajeErrorTarjeta(err) {
  if (!err) return null;
  const st = String(err);
  if (st === '401') return 'Tu sesión venció: volvé a entrar para ver estos datos.';
  if (st === '404') return 'El servidor no tiene esta vista: puede estar en una versión anterior. Avisale al equipo técnico.';
  if (st === '422') return 'El servidor no aceptó los filtros elegidos. Probá con otros filtros.';
  if (st === '503') return 'El servidor está ocupado. Probá de nuevo en un momento.';
  if (/^5\d\d$/.test(st)) return 'El servidor tuvo un problema al calcular estos datos. Si sigue igual, avisale al equipo técnico con la hora.';
  if (/^4\d\d$/.test(st)) return 'El servidor no aceptó esta consulta. Si sigue igual, avisale al equipo técnico con la hora.';
  // Un tiempo de espera agotado no es falta de conexión: el servidor contestó
  // tarde (por ejemplo, mientras corre una carga de datos). «Revisá tu red»
  // mandaba a buscar el problema donde no estaba.
  if (/timeout|ECONNABORTED/i.test(st)) {
    return 'El servidor tardó demasiado en responder. Probá de nuevo en un momento.';
  }
  return 'No hay conexión con el servidor. Revisá tu red y probá de nuevo.';
}

/** Versión de una sola línea, para toasts y `alert()`. */
export function mensajeDeError(e, accion) {
  const d = describirError(e, accion);
  return [d.titulo, d.detalle].filter(Boolean).join(' — ');
}
