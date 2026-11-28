import { MODO_CARGA } from '../../utils/carga';
import { piezasDeAvance, textoEscrituras } from '../../utils/estadoCarga';

const TIPO = {
  EPIDEMIOLOGIA: { texto: 'Datos epidemiológicos', clase: 'badge-info' },
  MAESTRO: { texto: 'Carga completa', clase: 'badge-warning' },
  CIERRE_JORNADA: { texto: 'Cierre de jornada', clase: 'badge-info' },
};

/**
 * «Carga en curso» en la pantalla de Carga de datos.
 *
 * Se alimenta SOLO del estado global (`/api/cargas/estado`), no de la carga
 * que la pantalla tenga abierta: el 27-nov, tocar «Ver» en otra fila del
 * historial cambió la carga abierta y con eso desapareció el único lugar que
 * seguía la aplicación #17. Ahora ninguna acción de la pantalla —abrir otra
 * carga, empezar de nuevo, salir y volver, recargar— puede esconderlo: está
 * mientras el servidor diga que hay una carga trabajando.
 *
 * No es región viva: el avance cambia cada 5 s y el lector de pantalla lo
 * repetía (junto con la franja) durante toda la carga. Los cambios de fase los
 * anuncia la franja global, una sola vez.
 */
export default function PanelCargaEnCurso({ estado, cargaAbierta = null, onVer }) {
  if (!estado?.activa) return null;
  const tipo = TIPO[estado.tipo];
  const piezas = piezasDeAvance(estado);
  const abierta = cargaAbierta != null && cargaAbierta === estado.carga_id;
  const tono = estado.estancada ? 'border-danger/50' : 'border-accent/50';
  return (
    <section className={`card p-4 space-y-3 border-2 ${tono}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-fg flex items-center gap-2">
          <span aria-hidden className={`h-2.5 w-2.5 rounded-full animate-pulse ${
            estado.estancada ? 'bg-danger' : 'bg-accent'}`} />
          Carga en curso
        </h2>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {tipo && <span className={tipo.clase}>{tipo.texto}</span>}
          {estado.modo && <span className="badge-neutral">{MODO_CARGA[estado.modo] || estado.modo}</span>}
          {estado.carga_id != null && <span className="text-fg-subtle whitespace-nowrap">carga #{estado.carga_id}</span>}
        </div>
      </div>

      <div className="space-y-1">
        <div className="h-2 w-full rounded-full bg-sunken overflow-hidden"
          role="progressbar" aria-valuenow={estado.progreso} aria-valuemin={0} aria-valuemax={100}
          aria-label="Avance de la carga en curso">
          <div className={`h-full transition-[width] duration-500 ease-out ${
            estado.estancada ? 'bg-danger' : 'bg-accent'}`}
            style={{ width: `${estado.progreso}%` }} />
        </div>
        {piezas.length > 0 && (
          <p className={`text-xs ${estado.estancada ? 'text-danger' : 'text-fg-muted'}`}>
            {piezas.join(' · ')}
          </p>
        )}
      </div>

      <p className="text-xs text-fg-muted max-w-3xl">
        {textoEscrituras(estado, { esAdmin: true })}{' '}
        La carga corre en el servidor: podés abrir otras cargas, ir a otras pantallas o cerrar esta;
        el aviso de arriba te dice cuándo termina.
      </p>

      {onVer && estado.carga_id != null && (
        <div>
          <button type="button" className="btn-secondary text-xs" disabled={abierta}
            onClick={() => onVer(estado.carga_id)}>
            {abierta ? 'Es la que tenés abierta abajo' : 'Ver el detalle de esta carga'}
          </button>
        </div>
      )}
    </section>
  );
}
