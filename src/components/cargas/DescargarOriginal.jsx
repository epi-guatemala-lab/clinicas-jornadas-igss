import { useState } from 'react';
import { apiDescargarArchivoOriginal } from '../../api/endpoints';
import { mensajeDeError } from '../../utils/apiError';
import { guardarBlob } from '../../utils/descarga';

/**
 * «Descargar archivo original»: el Excel tal como se subió en esa carga.
 *
 * Desde nov-2026 el servidor guarda cifrado, para siempre, cada archivo que
 * entra por una carga (el del 27-nov se perdió porque se borraba al terminar).
 * Solo lo ven los administradores y solo cuando la carga lo tiene
 * (`archivo_disponible_original`): las cargas anteriores no lo guardaron. No
 * confundir con `archivo_disponible`, que es la copia de trabajo de una
 * previsualización y vence a las pocas horas.
 *
 * Trae DPI en claro: el servidor deja constancia de cada descarga.
 *
 * @param {{carga: object, esAdmin: boolean, compacto?: boolean}} props
 *        `compacto`: enlace de texto (fila del historial) en vez de botón.
 */
export default function DescargarOriginal({ carga, esAdmin, compacto = false }) {
  const [bajando, setBajando] = useState(false);
  const [error, setError] = useState('');
  if (!esAdmin || !carga?.archivo_disponible_original) return null;

  async function descargar() {
    setError('');
    setBajando(true);
    try {
      const { blob, nombre } = await apiDescargarArchivoOriginal(carga.id, carga.archivo_nombre);
      guardarBlob(blob, nombre);
    } catch (e) {
      setError(mensajeDeError(e, 'descargar el archivo original'));
    } finally {
      setBajando(false);
    }
  }

  const titulo = 'El Excel tal como se subió. Trae datos personales: guardalo solo donde '
    + 'corresponda y borralo cuando ya no haga falta. La descarga queda registrada.';
  return (
    <span className={compacto ? 'inline' : 'inline-flex flex-col gap-1'}>
      <button type="button" onClick={descargar} disabled={bajando} title={titulo}
        className={compacto ? 'text-accent hover:underline disabled:opacity-60'
          : 'btn-secondary text-xs'}>
        {bajando ? 'Descargando…' : 'Descargar archivo original'}
      </button>
      {error && (
        <span className="block text-xs text-danger max-w-md" role="alert">{error}</span>
      )}
    </span>
  );
}
