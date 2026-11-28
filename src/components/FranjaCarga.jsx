import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useCargaEstado } from '../context/CargaEstadoContext';
import { TEXTO_SESION_VENCIDA, anuncioDeFase } from '../utils/estadoCarga';

const TONOS = {
  info: { caja: 'border-info/40 bg-info-soft/60', titulo: 'text-info', barra: 'bg-info' },
  warning: { caja: 'border-warning/50 bg-warning-soft/60', titulo: 'text-warning', barra: 'bg-warning' },
  danger: { caja: 'border-danger/50 bg-danger-soft/60', titulo: 'text-danger', barra: 'bg-danger' },
  success: { caja: 'border-success/40 bg-success-soft/60', titulo: 'text-success', barra: 'bg-success' },
};

/**
 * Franja global, debajo del menú, en TODAS las pantallas.
 *
 * Dice si hay una carga trabajando (qué es, cuánto va, cuándo empezó y cuándo
 * termina, y si mientras tanto se puede guardar), cuándo terminó y cómo, y
 * ofrece «Actualizar datos» para ver lo nuevo sin recargar. También avisa si la
 * sesión venció o si hay un portal más nuevo. El texto lo decide
 * `utils/estadoCarga`; acá solo se pinta.
 *
 * Para un lector de pantalla hay UNA sola región viva, invisible, que cambia
 * solo con la fase (empezó, terminó, se trabó, venció la sesión). La franja
 * visible, con su barra que se mueve cada pocos segundos y sus botones, no es
 * región viva: antes se anunciaba entera en cada sondeo.
 */
export default function FranjaCarga() {
  const ctx = useCargaEstado();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // El aviso de sesión vencida se puede achicar: flota encima de todo y en un
  // teléfono no hay lugar donde no tape algo del formulario que hay que copiar.
  const [achicado, setAchicado] = useState(false);
  const vencida = Boolean(ctx?.sesionVencida);
  useEffect(() => { if (!vencida) setAchicado(false); }, [vencida]);
  if (!ctx) return null;
  const { franja, sesionVencida, versionNueva, actualizarDatos, cerrarFranja } = ctx;
  const anuncio = anuncioDeFase({ franja, sesionVencida });

  const volverAEntrar = () => {
    // Que al volver a entrar aparezca donde estaba (lo consume Login, igual
    // que con el 401 del interceptor).
    try {
      const destino = `${pathname}${window.location.search}${window.location.hash}`;
      if (destino !== '/login') sessionStorage.setItem('post_login', destino);
    } catch { /* sin almacenamiento: se vuelve al tablero */ }
    logout();
    navigate('/login');
  };

  return (
    <div className="print:hidden">
      {/* La única región viva del portal (ver arriba). */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{anuncio}</div>

      {/* Flotante y por encima de los formularios (los modales usan z-50): el
          caso típico es justamente alguien con una ficha a medio llenar, y una
          franja debajo del menú quedaba tapada por el propio formulario.
          «Copiá aparte», no «guardá»: guardar con la sesión vencida no entra,
          y antes además recargaba la página y se perdía el formulario. Va
          abajo, también en el teléfono (arriba tapaba el primer campo del
          formulario, justo lo que hay que copiar), y se achica a una pastilla
          para dejar ver lo que haya debajo. «Volver a entrar» queda siempre a
          mano. */}
      {sesionVencida && !achicado && (
        <div
          className="fixed z-[60] inset-x-3 bottom-3 sm:inset-x-auto sm:bottom-4 sm:left-4 sm:max-w-sm
                     rounded-xl border border-warning/60 bg-warning-soft shadow-lg p-3 space-y-2">
          <div className="text-sm font-semibold text-warning">{TEXTO_SESION_VENCIDA}</div>
          <p className="text-xs text-fg-muted">
            El servidor ya no acepta cambios con esta sesión: lo que intentes guardar ahora no
            entra. Copiá aparte lo que tengas a medio llenar, tocá «Volver a entrar» y guardalo
            otra vez. Nada se cerró solo.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-secondary text-xs" onClick={volverAEntrar}>
              Volver a entrar
            </button>
            <button type="button" className="text-xs text-fg-muted hover:text-fg underline"
              onClick={() => setAchicado(true)}>
              Achicar este aviso
            </button>
          </div>
        </div>
      )}
      {sesionVencida && achicado && (
        <div
          className="fixed z-[60] left-3 bottom-3 sm:left-4 sm:bottom-4 flex items-center gap-2
                     rounded-full border border-warning/60 bg-warning-soft shadow-lg py-1 pl-3 pr-1">
          <button type="button" className="text-xs font-semibold text-warning hover:underline"
            onClick={() => setAchicado(false)} title="Ver el aviso completo">
            Tu sesión venció
          </button>
          <button type="button" className="btn-secondary text-xs" onClick={volverAEntrar}>
            Volver a entrar
          </button>
        </div>
      )}

      {versionNueva && (
        <Tira tono="info" titulo="Hay una versión nueva del portal: recargá la página"
          detalle="Esta pestaña tiene guardada una versión anterior. Antes de recargar, guardá lo que estés escribiendo.">
          <button type="button" className="btn-secondary text-xs whitespace-nowrap"
            onClick={() => window.location.reload()}>
            Recargar
          </button>
        </Tira>
      )}

      {franja && (
        <Tira
          tono={franja.tono}
          titulo={franja.titulo}
          piezas={franja.piezas}
          detalle={franja.detalle || franja.escrituras}
          progreso={franja.progreso}
          activa={franja.fase === 'activa'}
          onCerrar={() => cerrarFranja(franja.carga_id, franja.fase)}
        >
          {franja.ofreceActualizar && (
            <button type="button" className="btn-primary text-xs whitespace-nowrap"
              onClick={() => actualizarDatos(franja.carga_id)}>
              Actualizar datos
            </button>
          )}
          {franja.ofreceIrACargas && pathname !== '/cargas' && (
            <Link to="/cargas" className="btn-secondary text-xs whitespace-nowrap">
              Ir a Carga de datos
            </Link>
          )}
        </Tira>
      )}
    </div>
  );
}

function Tira({ tono = 'info', titulo, piezas = [], detalle, progreso = null, activa = false, onCerrar, children }) {
  const t = TONOS[tono] || TONOS.info;
  const pct = progreso == null ? null : Math.max(0, Math.min(100, Number(progreso) || 0));
  return (
    <div className={`border-b ${t.caja}`}>
      <div className="max-w-[1800px] mx-auto px-4 py-2.5 flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="flex-1 min-w-[16rem] space-y-0.5">
          <div className={`flex items-start gap-2 text-sm font-semibold ${t.titulo}`}>
            {activa && (
              <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full animate-pulse ${t.barra}`} />
            )}
            <span>{titulo}</span>
          </div>
          {piezas.length > 0 && (
            <div className="text-xs text-fg-muted">{piezas.join(' · ')}</div>
          )}
          {detalle && <div className="text-xs text-fg-muted">{detalle}</div>}
          {pct != null && (
            <div className="h-1.5 w-full max-w-md rounded-full bg-sunken overflow-hidden mt-1"
              role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
              aria-label="Avance de la carga">
              <div className={`h-full ${t.barra} transition-[width] duration-500 ease-out`}
                style={{ width: `${pct}%` }} />
            </div>
          )}
        </div>
        {(children || onCerrar) && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {children}
            {onCerrar && (
              <button type="button" onClick={onCerrar}
                className="h-7 w-7 rounded-full text-fg-muted hover:text-fg hover:bg-black/5 dark:hover:bg-white/10"
                aria-label="Cerrar este aviso" title="Cerrar este aviso">
                ×
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
