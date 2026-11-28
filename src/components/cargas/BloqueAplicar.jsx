/**
 * «Aplicar la carga»: el botón, las confirmaciones que exige y lo que va a
 * pasar mientras se aplica.
 *
 * Se muestra mientras se ofrece aplicar, TAMBIÉN durante el envío: antes el
 * bloque entero desaparecía apenas se tocaba el botón, y el «Aplicando…» que
 * tenía escrito no se llegaba a ver nunca. Ese envío no es instantáneo (el
 * servidor valida, calcula el SHA de unos 60 MB y comprueba la copia
 * cifrada), y sin ninguna señal la persona no sabía si había tocado o no.
 * Ahora el botón queda deshabilitado y dice «Aplicando…» hasta que vuelve la
 * respuesta.
 */
export default function BloqueAplicar({
  enviando = false,
  exigeConfirmacionCompleta = false,
  entiendeCompleta = false,
  onEntiendeCompleta,
  textoCompleta = '',
  onTextoCompleta,
  faltaConfirmarReconciliacion = false,
  textoDuracion = '',
  onAplicar,
  onDescartar,
}) {
  const confirmacionCompletaOk = entiendeCompleta && textoCompleta.trim() === 'CARGA COMPLETA';
  return (
    <div className="space-y-2 border-t border-line-subtle pt-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={onAplicar}
          disabled={enviando || (exigeConfirmacionCompleta && !confirmacionCompletaOk)
            || faltaConfirmarReconciliacion}>
          {enviando ? 'Aplicando…' : 'Aplicar la carga'}
        </button>
        <button type="button" className="btn-secondary" onClick={onDescartar} disabled={enviando}>
          Descartar
        </button>
      </div>
      {exigeConfirmacionCompleta && (
        <div className="rounded-lg border border-warning/50 bg-warning-soft/40 p-3 space-y-2 max-w-3xl">
          <p className="text-sm font-semibold text-warning">
            Carga completa: reescribe lo que el equipo actualizó a mano
          </p>
          <label className="flex items-start gap-2 text-sm text-fg">
            <input type="checkbox" className="mt-1" checked={entiendeCompleta}
              disabled={enviando}
              onChange={(e) => onEntiendeCompleta?.(e.target.checked)} />
            <span>Entiendo que esta carga reemplaza datos que el equipo actualizó a mano</span>
          </label>
          <div>
            <label className="label" htmlFor="texto-carga-completa">
              Para continuar, escribí <b>CARGA COMPLETA</b>
            </label>
            <input id="texto-carga-completa" className="input max-w-xs" autoComplete="off"
              value={textoCompleta} disabled={enviando}
              onChange={(e) => onTextoCompleta?.(e.target.value)} />
          </div>
        </div>
      )}
      {faltaConfirmarReconciliacion && (
        <p className="text-xs text-warning max-w-3xl">
          Para aplicar, marcá antes la casilla de confirmación de los datos que cambian
          (arriba).
        </p>
      )}
      <p className="text-xs text-fg-muted max-w-3xl">
        Se aplica con el archivo que ya se subió: no hay que volver a subirlo.{' '}
        {textoDuracion} Mientras se aplica, el portal queda{' '}
        <b>en solo lectura</b> —las demás personas pueden consultar, pero no guardar—.
        Antes de escribir, el sistema saca un respaldo de la base.
      </p>
    </div>
  );
}
