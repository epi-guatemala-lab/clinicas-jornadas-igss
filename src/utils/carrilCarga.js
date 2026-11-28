import { apiEstadoCarga } from '../api/endpoints';
import { avisoCarrilOcupado, normalizarEstado } from './estadoCarga';

/**
 * Comprobación previa a una subida: ¿el servidor está libre para recibirla?
 *
 * El servidor procesa UNA carga por vez. Si se le manda otra mientras trabaja,
 * la rechaza —y ese rechazo, llegando a mitad de una subida de 35 MB, es lo que
 * dejaba la barra de progreso congelada sin ningún mensaje (incidente
 * 2026-08-17): el navegador no le entrega al XHR una respuesta que llega
 * mientras todavía está subiendo, y el proxy corta la conexión 30 segundos
 * después. Preguntar antes de empezar elimina de raíz el caso frecuente.
 *
 * Dos cosas que esto NO es:
 *
 *  1. **No es una garantía.** El carril se puede ocupar entre esta consulta y
 *     el POST. Por eso el servidor sigue comprobándolo, y ahora lo hace después
 *     de recibir el archivo, para que ese rechazo sí llegue como error limpio.
 *  2. **No es un bloqueo.** Si la consulta falla (red, servidor viejo sin este
 *     endpoint, 500), se devuelve `null` y la subida sigue: el que decide es el
 *     servidor, y no vamos a impedir una carga legítima porque una consulta
 *     auxiliar no respondió.
 *
 * El texto lo arma el mismo redactor que la franja global
 * (`utils/estadoCarga`): los dos lugares dicen lo mismo, con la hora estimada
 * de fin si el servidor la da, y nunca «son segundos».
 *
 * @param {{esAdmin?:boolean}} opts a quien no es admin no se le detalla el tipo
 * @returns {Promise<{titulo:string, detalle:string, sugerencia:string}|null>}
 *          aviso listo para `BannerError`, o `null` si se puede subir.
 */
export async function avisoSiHayCargaEnCurso({ esAdmin = true } = {}) {
  let crudo;
  try {
    crudo = await apiEstadoCarga();
  } catch {
    return null;
  }
  return avisoCarrilOcupado(normalizarEstado(crudo), { esAdmin });
}
