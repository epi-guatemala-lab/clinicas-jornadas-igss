import { useState } from 'react';
import { fmtN } from '../../utils/format';
import { fmtFechaMes } from '../../utils/fechasCarga';
import {
  reconciliacionDe, textoCasillaReconciliacion, textoProporcionAusentes, textoYaCargado,
} from '../../utils/carga';

const FILAS_VISIBLES = 10;

/**
 * Reconciliación de la carga epidemiológica: lo que la base tiene y el Excel
 * ya no trae, y los datos de personas que el Excel corrige.
 *
 * Es lo único de una carga epidemiológica que toca datos que YA estaban, así
 * que va antes del comprobante y, al previsualizar, exige una casilla: el
 * servidor no aplica sin esa confirmación (`confirmo_reconciliacion`) y además
 * comprueba que se confirma exactamente lo que se revisó.
 *
 * Todo lo que no se retira (hallazgos de cierres de jornada, jornadas donde el
 * archivo trajo filas ilegibles) también se dice: callarlo haría creer que se
 * limpió todo lo ausente.
 *
 * También se cuentan los hallazgos que vuelven a entrar porque una carga
 * anterior los había retirado (`ausentes.reinsertados`, al reaplicar un
 * archivo superado): entran en la misma casilla de confirmación.
 *
 * Dos avisos fuertes que no bloquean: el archivo ya se había cargado y otras
 * cargas lo superaron (reaplicarlo puede deshacer correcciones), y se quitaría
 * una proporción inusual de hallazgos (un BASE_HALLAZGOS cortado se ve así).
 */
export default function ReconciliacionCarga({
  resumen, aplicado = false, confirmado = false, onConfirmar, deshabilitado = false,
  mostrarCasilla = true,
}) {
  const r = reconciliacionDe(resumen);
  if (!r) return null;
  const casilla = textoCasillaReconciliacion(r);
  const hayAlgo = r.requiereConfirmacion || r.hallazgosDeCierre || r.personas || r.jornadasSinArchivo
    || r.jornadasSuspendidas || r.personasSuspendidas || r.archivoMasViejo || r.sinPersonaDescartados
    || r.yaCargado;
  if (!hayAlgo) return null;
  // Solo el aviso de archivo ya cargado (típico de un NOOP): no hay datos que
  // cambien, así que ni el título ni la explicación de la reconciliación aplican.
  const soloYaCargado = r.yaCargado && !r.requiereConfirmacion && !r.hallazgosDeCierre
    && !r.personas && !r.jornadasSinArchivo && !r.jornadasSuspendidas && !r.personasSuspendidas
    && !r.archivoMasViejo && !r.sinPersonaDescartados;
  // El título dice lo que pasó de verdad. Antes, una carga ya aplicada que solo
  // agregaba personas se titulaba «Lo que esta carga retiró y corrigió», y la
  // que volvía a poner hallazgos, también (verificación de nov-2026).
  const hechos = [r.hallazgos && 'retiró', r.cambios && 'corrigió', r.reinsertados && 'volvió a poner']
    .filter(Boolean);
  const titulo = soloYaCargado
    ? 'Este archivo ya se había cargado'
    : !hechos.length
      ? `Datos que ya estaban: esta carga no los ${aplicado ? 'cambió' : 'cambia'}`
      : aplicado
        ? `Lo que esta carga ${hechos.length === 1 ? hechos[0] : `${hechos.slice(0, -1).join(', ')} y ${hechos[hechos.length - 1]}`}`
        : 'Datos que ya estaban y que esta carga cambia';

  return (
    <section className={`rounded-lg border p-3 space-y-3 ${
      r.requiereConfirmacion && !aplicado && mostrarCasilla ? 'border-warning/50 bg-warning-soft/30' : 'border-line bg-surface-elev/60'}`}>
      <div>
        <h3 className={`text-sm font-semibold ${r.requiereConfirmacion && !aplicado && mostrarCasilla ? 'text-warning' : 'text-fg'}`}>
          {titulo}
        </h3>
        {!soloYaCargado && (
          <p className="text-xs text-fg-muted mt-0.5 max-w-3xl">
            El Excel de SIPRESALUD manda: lo que ya no reporta se retira de la base y los datos de
            personas que corrige se actualizan. Nada se borra para siempre: todo queda archivado y
            se puede recuperar.
          </p>
        )}
      </div>

      {r.yaCargado && (
        <div role={aplicado ? undefined : 'alert'}
          className={`rounded-md border p-2 text-sm ${aplicado
            ? 'border-line bg-surface' : 'border-danger/40 bg-danger-soft/40'}`}>
          <b className={aplicado ? 'text-fg' : 'text-danger'}>
            {textoYaCargado(r.yaCargado, { aplicado })}
          </b>
          {!aplicado && (
            <span className="text-fg-muted">
              {' '}Si alguna de esas cargas corrigió hallazgos o datos de estas personas, se
              vuelve a lo que decía este archivo. Aplicalo solo si sabés que es el más reciente.
            </span>
          )}
        </div>
      )}

      {r.desproporcionado && (
        <div role={aplicado ? undefined : 'alert'}
          className={`rounded-md border p-2 text-sm ${aplicado
            ? 'border-line bg-surface' : 'border-danger/40 bg-danger-soft/40'}`}>
          {aplicado ? (
            <>
              <b className="text-fg">Se retiró una proporción inusual:</b>{' '}
              <span className="text-fg-muted">
                {textoProporcionAusentes(r, { aplicado: true })}. Si el BASE_HALLAZGOS venía
                incompleto, todo quedó archivado y se puede recuperar: avisá al equipo técnico.
              </span>
            </>
          ) : (
            <>
              <b className="text-danger">Se quitaría una proporción inusual:</b>{' '}
              <span className="text-fg-muted">
                {textoProporcionAusentes(r)}. Puede ser un BASE_HALLAZGOS incompleto: revisá el
                archivo antes de aplicar.
              </span>
            </>
          )}
        </div>
      )}

      {/* Ya aplicada, «no lo apliques» llega tarde: se dice en pasado, como
          los demás avisos. */}
      {r.archivoMasViejo && (aplicado ? (
        <div className="rounded-md border border-line bg-surface p-2 text-sm">
          <b className="text-fg">Este archivo parecía más viejo que lo que ya estaba cargado.</b>{' '}
          <span className="text-fg-muted">
            Su jornada más reciente es del {fmtFechaMes(r.archivoMasViejo.archivo) || '—'} y la base ya
            tenía datos hasta el {fmtFechaMes(r.archivoMasViejo.base) || '—'}.
            {r.hallazgos > 0 && ' Si no era el Excel más reciente, lo que retiró quedó archivado y se '
              + 'puede recuperar: avisá al equipo técnico.'}
          </span>
        </div>
      ) : (
        <div className="rounded-md border border-danger/40 bg-danger-soft/40 p-2 text-sm">
          <b className="text-danger">Este archivo parece más viejo que lo que ya está cargado.</b>{' '}
          <span className="text-fg-muted">
            Su jornada más reciente es del {fmtFechaMes(r.archivoMasViejo.archivo) || '—'} y la base ya
            tiene datos hasta el {fmtFechaMes(r.archivoMasViejo.base) || '—'}. Si no es el Excel más
            reciente, no lo apliques: retiraría lo que se cargó después.
          </span>
        </div>
      ))}

      <ul className="grid gap-2 sm:grid-cols-2 text-sm">
        <Cifra
          n={r.hallazgos}
          texto={aplicado
            ? `${r.hallazgos === 1 ? 'hallazgo retirado' : 'hallazgos retirados'} porque SIPRESALUD ya no ${r.hallazgos === 1 ? 'lo' : 'los'} reporta`
            : `${r.hallazgos === 1 ? 'hallazgo se quita' : 'hallazgos se quitan'} porque SIPRESALUD ya no ${r.hallazgos === 1 ? 'lo' : 'los'} reporta`}
          fuerte
        />
        <Cifra
          n={r.cambios}
          texto={aplicado
            ? `${r.cambios === 1 ? 'dato de persona actualizado' : 'datos de personas actualizados'} con lo que trae el Excel`
            : `${r.cambios === 1 ? 'dato de persona cambia' : 'datos de personas cambian'} con lo que trae el Excel`}
          fuerte
        />
        {/* Reaplicar un archivo superado devuelve hallazgos que una carga
            anterior había retirado: también es tocar datos que ya estaban. */}
        <Cifra
          n={r.reinsertados}
          texto={aplicado
            ? `${r.reinsertados === 1 ? 'hallazgo volvió' : 'hallazgos volvieron'} a entrar: una carga anterior ${r.reinsertados === 1 ? 'lo' : 'los'} había quitado`
            : `${r.reinsertados === 1 ? 'hallazgo vuelve' : 'hallazgos vuelven'} a entrar: una carga anterior ${r.reinsertados === 1 ? 'lo' : 'los'} había quitado`}
          fuerte
        />
      </ul>

      {(r.hallazgosDeCierre > 0 || r.jornadasSuspendidas > 0 || r.personasSuspendidas > 0
        || r.personas > 0 || r.jornadasSinArchivo > 0 || r.sinPersonaDescartados > 0) && (
        <ul className="space-y-1 text-xs text-fg-muted list-disc pl-5">
          {r.hallazgosDeCierre > 0 && (
            <li>
              <b className="text-fg">{fmtN(r.hallazgosDeCierre)}</b>{' '}
              {r.hallazgosDeCierre === 1 ? 'hallazgo entró' : 'hallazgos entraron'} con el análisis de
              cierre de una jornada y no {r.hallazgosDeCierre === 1 ? 'viene' : 'vienen'} en este archivo:{' '}
              <b>no se {r.hallazgosDeCierre === 1 ? 'quita' : 'quitan'}</b>.
            </li>
          )}
          {(r.jornadasSuspendidas > 0 || r.personasSuspendidas > 0) && (
            <li>
              {r.jornadasSuspendidas > 0 && (
                <>En <b className="text-fg">{fmtN(r.jornadasSuspendidas)}</b>{' '}
                  {r.jornadasSuspendidas === 1 ? 'jornada' : 'jornadas'} el archivo trae filas con DPI
                  ilegible o sin su persona{r.personasSuspendidas > 0 ? ', y ' : ''}</>
              )}
              {r.personasSuspendidas > 0 && (
                <><b className="text-fg">{fmtN(r.personasSuspendidas)}</b>{' '}
                  {r.personasSuspendidas === 1 ? 'persona tiene' : 'personas tienen'} filas descartadas
                  por patología vacía o desconocida</>
              )}
              : ahí no se quita nada, para no borrar por un error del archivo.
            </li>
          )}
          {r.personas > 0 && (
            <li>
              <b className="text-fg">{fmtN(r.personas)}</b>{' '}
              {r.personas === 1 ? 'persona de la base ya no viene' : 'personas de la base ya no vienen'} en
              el archivo: solo se informa, no se {r.personas === 1 ? 'quita' : 'quitan'}.
            </li>
          )}
          {r.jornadasSinArchivo > 0 && (
            <li>
              <b className="text-fg">{fmtN(r.jornadasSinArchivo)}</b>{' '}
              {r.jornadasSinArchivo === 1 ? 'jornada de la base no aparece' : 'jornadas de la base no aparecen'} en
              este archivo: no se toca{r.jornadasSinArchivo === 1 ? '' : 'n'}.
            </li>
          )}
          {r.sinPersonaDescartados > 0 && (
            <li>
              <b className="text-fg">{fmtN(r.sinPersonaDescartados)}</b>{' '}
              {r.sinPersonaDescartados === 1 ? 'fila de hallazgo no tiene' : 'filas de hallazgos no tienen'} su
              persona en BASE_PERSONAS y {r.sinPersonaDescartados === 1 ? 'se descartó' : 'se descartaron'}.
            </li>
          )}
        </ul>
      )}

      {r.porJornada.length > 0 && (
        <TablaPlegable
          titulo={aplicado ? 'Hallazgos retirados, por jornada' : 'Hallazgos que se quitan, por jornada'}
          filas={r.porJornada}
          encabezados={['Jornada', 'Fecha', 'Empresa', 'Hallazgos', 'Personas']}
          numericas={[3, 4]}
          celdas={(f) => [f.jornada, fmtFechaMes(f.fecha) || '—', f.empresa, fmtN(f.hallazgos), fmtN(f.personas)]}
          nota={r.porJornada.length >= 200
            ? 'Se muestran las 200 jornadas con más hallazgos; el total de arriba las cuenta todas.' : ''}
        />
      )}

      {r.porCampo.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-xs font-semibold text-fg">
            {aplicado ? 'Datos de personas actualizados, por dato' : 'Datos de personas que cambian, por dato'}
          </h4>
          <div className="flex flex-wrap gap-2">
            {r.porCampo.map((c) => (
              <span key={c.campo} className="badge-neutral">
                {c.etiqueta}: <b className="ml-1 tabular-nums">{fmtN(c.n)}</b>
              </span>
            ))}
          </div>
        </div>
      )}

      {r.ejemplos.length > 0 && (
        <TablaPlegable
          titulo="Ejemplos de cambios"
          filas={r.ejemplos}
          encabezados={['Jornada', 'Dato', 'Antes', 'Después']}
          celdas={(f) => [f.jornada, f.etiqueta, f.antes ?? '(vacío)', f.despues ?? '(vacío)']}
          plegadaAlInicio
        />
      )}

      {!aplicado && r.requiereConfirmacion && mostrarCasilla && (
        <label className="flex items-start gap-2 text-sm text-fg rounded-md border border-warning/50 bg-surface p-2">
          <input type="checkbox" className="mt-1" checked={confirmado} disabled={deshabilitado}
            onChange={(e) => onConfirmar?.(e.target.checked)} />
          <span>{casilla}</span>
        </label>
      )}
    </section>
  );
}

function Cifra({ n, texto, fuerte = false }) {
  if (!n) return null;
  return (
    <li className="rounded-md bg-surface px-3 py-2">
      <b className={`tabular-nums ${fuerte ? 'text-lg' : ''}`}>{fmtN(n)}</b>{' '}
      <span className="text-fg-muted">{texto}</span>
    </li>
  );
}

function TablaPlegable({
  titulo, filas, encabezados, celdas, numericas = [], nota = '', plegadaAlInicio = false,
}) {
  const [abierta, setAbierta] = useState(!plegadaAlInicio);
  const [todas, setTodas] = useState(false);
  const visibles = todas ? filas : filas.slice(0, FILAS_VISIBLES);
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-xs font-semibold text-fg">{titulo} ({fmtN(filas.length)})</h4>
        <button type="button" className="text-xs text-accent hover:underline"
          onClick={() => setAbierta((v) => !v)} aria-expanded={abierta}>
          {abierta ? 'Ocultar' : 'Mostrar'}
        </button>
      </div>
      {abierta && (
        <>
          {/* Teléfono: una línea por fila. Cinco columnas en 390 px partían
              cada código y cada empresa en tres renglones y escondían la última. */}
          <ul className="sm:hidden max-h-80 overflow-y-auto rounded-md border border-line-subtle divide-y divide-line-subtle text-xs">
            {visibles.map((f, i) => {
              const v = celdas(f);
              return (
                <li key={i} className="px-2 py-1.5">
                  <b className="text-fg">{v[0]}</b>
                  <span className="text-fg-muted">
                    {v.slice(1).map((x, j) => ` · ${encabezados[j + 1]}: ${x}`).join('')}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="hidden sm:block overflow-x-auto max-h-80 overflow-y-auto rounded-md border border-line-subtle">
            <table className="w-full text-xs">
              <thead className="bg-surface-elev text-fg-muted text-left">
                <tr>
                  {encabezados.map((h, i) => (
                    <th key={h} className={`px-2 py-1 ${numericas.includes(i) ? 'text-right' : ''}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibles.map((f, i) => (
                  <tr key={i} className="border-t border-line-subtle">
                    {celdas(f).map((v, j) => (
                          <td key={j} className={`px-2 py-1 ${numericas.includes(j) ? 'text-right tabular-nums' : ''}`}>
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filas.length > FILAS_VISIBLES && (
            <button type="button" className="text-xs text-accent hover:underline" onClick={() => setTodas((v) => !v)}>
              {todas ? `Ver solo las primeras ${FILAS_VISIBLES}` : `Ver las ${fmtN(filas.length)}`}
            </button>
          )}
          {nota && <p className="text-[11px] text-fg-subtle">{nota}</p>}
        </>
      )}
    </div>
  );
}
