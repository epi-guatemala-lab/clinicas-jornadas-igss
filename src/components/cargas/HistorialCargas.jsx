import {
  MODO_CARGA, duracionDeFila, etiquetaEstadoCarga, etiquetaTipoCarga, fmtBytes, fmtFechaHora,
} from '../../utils/carga';
import { fmtDuracion } from '../../utils/format';
import { estaEnCurso } from '../../utils/sondeo';
import DescargarOriginal from './DescargarOriginal';

/**
 * Bitácora de cargas: quién subió qué archivo, cuándo y con qué resultado.
 *
 * Los datos los trae `useHistorialCargas` desde la pantalla, que es quien sabe
 * cuándo acaba de crear o aplicar una carga y tiene que refrescar al instante.
 *
 * El rótulo de estado se lee junto con la carga que la aplicó: una
 * previsualización que terminó bien dice «Revisada, sin aplicar» (gris) o en
 * qué quedó su aplicación, nunca «Correcta» en verde (ver `etiquetaEstadoCarga`).
 *
 * En pantallas angostas va como lista de fichas: la tabla de siete columnas
 * dejaba el estado y el botón «Ver» fuera de la vista en un teléfono.
 *
 * `esAdmin` y `puedeEditar`: con un servidor anterior, «Descargar archivo
 * original» solo para un administrador con permiso de edición (el servidor
 * nuevo lo decide por fila, ver `DescargarOriginal`).
 *
 * La fila de la carga que ya está abierta arriba dice «Abierta arriba» como
 * texto, no como botón: tocarlo la volvía a abrir en solo lectura y con eso
 * desaparecían «Aplicar la carga» y la casilla de confirmación, sin forma de
 * recuperarlos más que previsualizando otra vez.
 */
export default function HistorialCargas({
  filas = [], error = null, cargando = false, reintentando = false,
  onRecargar, onVerCarga, buscar, seleccionada = null, esAdmin = false, puedeEditar = false,
}) {
  const buscarCarga = buscar || ((id) => filas.find((f) => f.id === id) || null);
  const vistas = filas.map((c) => {
    const est = etiquetaEstadoCarga(c, buscarCarga);
    const enCurso = estaEnCurso(c.estado);
    return {
      c,
      est,
      enCurso,
      duracion: !enCurso ? duracionDeFila(c) : null,
      elegida: seleccionada != null && seleccionada === c.id,
    };
  });

  return (
    <section className="card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-fg">Historial de cargas</h2>
          <p className="text-xs text-fg-muted">Últimas 20, de la más reciente a la más antigua.</p>
        </div>
        {onRecargar && (
          <button type="button" className="btn-secondary text-xs" onClick={onRecargar} disabled={cargando}>
            {cargando ? 'Actualizando…' : 'Actualizar'}
          </button>
        )}
      </div>

      {error && (
        <div className="text-sm text-danger" role="status">
          {reintentando
            ? <>No se pudo actualizar el historial ({error.titulo.toLowerCase()}). Se vuelve a intentar solo; mientras tanto, lo de abajo puede estar desactualizado.</>
            : <>{error.titulo}. {error.sugerencia}</>}
        </div>
      )}

      {/* Pantallas angostas: fichas */}
      <ul className="md:hidden space-y-2">
        {vistas.map(({ c, est, enCurso, duracion, elegida }) => (
          <li key={c.id}
            className={`rounded-lg border p-3 text-sm space-y-1 ${
              elegida ? 'border-accent/60 bg-accent-soft/30' : 'border-line-subtle'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs text-fg-muted">#{c.id} · {fmtFechaHora(c.creado_at)}</span>
              <span className={est.clase}>{est.texto}</span>
            </div>
            <div className="break-all">{c.archivo_nombre || '—'}
              <span className="text-[11px] text-fg-subtle"> · {fmtBytes(c.archivo_bytes)}</span>
            </div>
            <div className="text-xs text-fg-muted">
              <Modo c={c} /> · {c.creado_por || '—'}
            </div>
            <Detalle c={c} enCurso={enCurso} duracion={duracion} />
            <Acciones c={c} est={est} elegida={elegida} onVerCarga={onVerCarga}
              esAdmin={esAdmin} puedeEditar={puedeEditar} />
          </li>
        ))}
      </ul>

      {/* Pantallas anchas: tabla */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-surface-elev text-fg-muted uppercase text-xs">
            <tr>
              <th className="text-left p-2">#</th>
              <th className="text-left p-2">Fecha</th>
              <th className="text-left p-2">Archivo</th>
              <th className="text-left p-2">Modo</th>
              <th className="text-left p-2">Estado</th>
              <th className="text-left p-2">Quién</th>
              <th className="text-left p-2">Detalle</th>
            </tr>
          </thead>
          <tbody>
            {vistas.map(({ c, est, enCurso, duracion, elegida }) => (
              <tr key={c.id}
                className={`border-t border-line-subtle align-top ${
                  elegida ? 'bg-accent-soft/30' : 'hover:bg-surface-elev'}`}>
                <td className="p-2 font-mono text-xs">{c.id}</td>
                <td className="p-2 whitespace-nowrap text-xs">{fmtFechaHora(c.creado_at)}</td>
                <td className="p-2">
                  <div className="max-w-[18rem] truncate" title={c.archivo_nombre || ''}>
                    {c.archivo_nombre || '—'}
                  </div>
                  <div className="text-[11px] text-fg-subtle">{fmtBytes(c.archivo_bytes)}</div>
                </td>
                <td className="p-2 text-xs"><Modo c={c} bloque /></td>
                <td className="p-2"><span className={`${est.clase} whitespace-nowrap`}>{est.texto}</span></td>
                <td className="p-2 text-xs">{c.creado_por || '—'}</td>
                <td className="p-2 text-xs text-fg-muted">
                  <Detalle c={c} enCurso={enCurso} duracion={duracion} />
                  <Acciones c={c} est={est} elegida={elegida} onVerCarga={onVerCarga}
                    esAdmin={esAdmin} puedeEditar={puedeEditar} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!cargando && filas.length === 0 && (
        <p className="p-6 text-center text-sm text-fg-subtle">
          Todavía no se ha cargado ningún archivo desde el portal.
        </p>
      )}
    </section>
  );
}

function Modo({ c, bloque = false }) {
  const extra = c.tipo === 'CIERRE_JORNADA'
    ? `${etiquetaTipoCarga(c.tipo)}${c.jornada_id != null ? ` · jornada #${c.jornada_id}` : ''}`
    : (c.tipo === 'EPIDEMIOLOGIA' ? 'Datos epidemiológicos' : null);
  if (!bloque) return <>{MODO_CARGA[c.modo] || c.modo}{extra ? ` · ${extra}` : ''}</>;
  return (
    <>
      {MODO_CARGA[c.modo] || c.modo}
      {extra && (
        <div className={`text-[11px] ${c.tipo === 'CIERRE_JORNADA' ? 'text-igss-primary' : 'text-fg-subtle'}`}>
          {extra}
        </div>
      )}
    </>
  );
}

function Detalle({ c, enCurso, duracion }) {
  return (
    <div className="text-xs text-fg-muted">
      {c.error
        ? <span className="text-danger">{c.error}</span>
        : (enCurso
          ? <span className="text-info">{c.etapa || 'En cola'} · {c.progreso ?? 0}%</span>
          : (c.etapa || (c.estado === 'OK' ? 'Terminó sin problemas' : '—')))}
      {duracion != null && (
        <span className="block text-[11px] text-fg-subtle">Duró {fmtDuracion(duracion)}</span>
      )}
    </div>
  );
}

function Acciones({ c, est, elegida, onVerCarga, esAdmin, puedeEditar }) {
  if (!onVerCarga) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-x-3 text-xs">
      {elegida ? (
        <span className="text-fg-muted">Abierta arriba</span>
      ) : (
        <button type="button" onClick={() => onVerCarga(c.id)} className="text-accent hover:underline">
          Ver
        </button>
      )}
      {est.aplicadaEn != null && (
        <button type="button" onClick={() => onVerCarga(est.aplicadaEn)} className="text-accent hover:underline">
          Ver la #{est.aplicadaEn}
        </button>
      )}
      <DescargarOriginal carga={c} esAdmin={esAdmin} puedeEditar={puedeEditar} compacto />
    </span>
  );
}
