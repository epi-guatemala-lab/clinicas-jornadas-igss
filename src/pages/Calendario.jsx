import { useEffect, useMemo, useState } from 'react';
import { addMonths, format, startOfMonth, endOfMonth, startOfWeek, endOfWeek } from 'date-fns';
import { es } from 'date-fns/locale';
import { apiCalendario } from '../api/endpoints';
import { useAuth } from '../hooks/useAuth';
import { useDataVersion } from '../context/CargaEstadoContext';
import CalendarMonth from '../components/CalendarMonth';
import JornadaModal from '../components/JornadaModal';
import FilterChip from '../components/filters/FilterChip';
import SearchInput from '../components/filters/SearchInput';
import { normIncludes } from '../utils/norm';
import { SERVICIOS_CHIP } from '../utils/derived';
import TipoIcon from '../components/TipoIcon';
import DescargarProgramacion from '../components/DescargarProgramacion';

// date-fns sin locale rotula los meses en inglés ("July 2026"). Todo el texto visible
// va en español: un solo helper para no volver a olvidarlo en algún format() suelto.
const mesAnio = (d) =>
  format(d, 'MMMM yyyy', { locale: es }).replace(/^\w/, (c) => c.toUpperCase());

export default function Calendario() {
  const { user } = useAuth();
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [seccion, setSeccion] = useState('TODAS');
  const [eventos, setEventos] = useState([]);
  const [selected, setSelected] = useState(null);
  const [soloAlertas, setSoloAlertas] = useState(false);
  const [q, setQ] = useState('');
  const [ultimoMes, setUltimoMes] = useState(null);  // último mes con jornadas (lookback)

  // La consulta pide la REJILLA completa (los mismos días que dibuja
  // CalendarMonth), no el mes pelado: la primera y la última semana muestran
  // días de los meses vecinos y con la ventana recortada al mes salían siempre
  // en blanco. weekStartsOn: 0 (domingo) tiene que coincidir con el del grid.
  const desde = useMemo(
    () => format(startOfWeek(startOfMonth(month), { weekStartsOn: 0 }), 'yyyy-MM-dd'), [month]);
  const hasta = useMemo(
    () => format(endOfWeek(endOfMonth(month), { weekStartsOn: 0 }), 'yyyy-MM-dd'), [month]);

  // «Actualizar datos» (franja de cargas): una carga completa reescribe jornadas.
  const dataVersion = useDataVersion();
  useEffect(() => {
    let cancelled = false;
    apiCalendario(desde, hasta, seccion).then((d) => {
      if (cancelled) return;
      const evs = d.eventos || [];
      setEventos(evs);
      // Si el mes está vacío, buscar el último mes (12 meses atrás) con jornadas
      // para dar un hint accionable. Si hay eventos, no hace falta.
      if (evs.length === 0) {
        const lookbackDesde = format(addMonths(startOfMonth(month), -12), 'yyyy-MM-dd');
        const lookbackHasta = format(endOfMonth(addMonths(startOfMonth(month), -1)), 'yyyy-MM-dd');
        apiCalendario(lookbackDesde, lookbackHasta, seccion)
          .then((p) => {
            if (cancelled) return;
            const prev = (p.eventos || []).filter((e) => e.fecha_inicio);
            if (prev.length === 0) { setUltimoMes(null); return; }
            // fecha más reciente entre los eventos del lookback
            const maxFecha = prev.reduce((mx, e) => (e.fecha_inicio > mx ? e.fecha_inicio : mx), prev[0].fecha_inicio);
            const [y, m] = maxFecha.split('-').map(Number);
            setUltimoMes({ date: startOfMonth(new Date(y, m - 1, 1)) });
          })
          .catch(() => { if (!cancelled) setUltimoMes(null); });
      } else {
        setUltimoMes(null);
      }
    });
    return () => { cancelled = true; };
  }, [desde, hasta, seccion, month, dataVersion]);

  const filteredEventos = useMemo(() => {
    let out = eventos;
    if (soloAlertas) out = out.filter((e) => e.sin_jornada_asociada || e.estado === 'CANCELADA');
    if (q) out = out.filter((e) => normIncludes(
      `${e.empresa || ''} ${e.tema || ''} ${e.codigo || ''} ${e.departamento || ''} ${e.tipo || ''}`, q));
    return out;
  }, [eventos, soloAlertas, q]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-fg">
            {mesAnio(month)}
          </h1>
          {/* «que tocan el mes» y no «en el mes»: una actividad de varios días
              cuenta una sola vez aunque se pinte en tres casillas, y la rejilla
              incluye los días de relleno de los meses vecinos. */}
          <p className="text-xs text-fg-muted">
            {eventos.length === 1
              ? '1 evento que toca el mes'
              : `${eventos.length} eventos que tocan el mes`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setMonth(addMonths(month, -1))}
                  className="btn-secondary">← Mes anterior</button>
          <button onClick={() => setMonth(startOfMonth(new Date()))}
                  className="btn-secondary">Hoy</button>
          <button onClick={() => setMonth(addMonths(month, 1))}
                  className="btn-secondary">Mes siguiente →</button>
          {/* La programación es de SIPRESALUD: Clínicas de Empresa no la tiene. */}
          {user?.rol !== 'ce' && <DescargarProgramacion month={month} />}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        {/* Sin switch de sección: todas las jornadas son SIPRESALUD (no se hacen CE). */}
        <FilterChip
          active={soloAlertas}
          onClick={() => setSoloAlertas(!soloAlertas)}
        >
          ⚠️ Solo alertas
        </FilterChip>
        <SearchInput value={q} onChange={setQ}
          placeholder="Buscar en el mes por empresa, tema, código…"
          className="ml-auto max-w-sm" />
      </div>

      <CalendarMonth
        month={month}
        eventos={filteredEventos}
        /* Guarda POSITIVA: solo las jornadas reales tienen id numérico y ficha.
           Los eventos que salen de una empresa (inauguración 'emp-7', convenio
           'conv-7') no son jornadas; con la guarda anterior —negar una sola de
           esas formas— cada stub nuevo pegaba a /api/jornadas/conv-7, el backend
           respondía 422 y el modal quedaba colgado sin decir por qué. */
        onEventClick={(e) => {
          const jornadaId = typeof e.id === 'number'
            ? e.id
            : (e.origen === 'traslado_jornada' ? e.jornada_id : null);
          if (jornadaId) setSelected(jornadaId);
        }} />

      {/* Mes sin eventos: hint accionable hacia el último mes con jornadas */}
      {!soloAlertas && eventos.length === 0 && (
        <div className="rounded-2xl border border-line bg-surface-elev px-4 py-3 text-sm text-fg-muted flex flex-wrap items-center gap-2">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 flex-shrink-0">
            <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="3" y1="10" x2="21" y2="10" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="16" y1="2" x2="16" y2="6" />
          </svg>
          <span>
            Sin eventos en <span className="font-semibold text-fg">{mesAnio(month)}</span>.
          </span>
          {ultimoMes ? (
            <button
              onClick={() => setMonth(ultimoMes.date)}
              className="font-semibold text-igss-primary hover:underline"
            >
              Ir al último mes con jornadas: {mesAnio(ultimoMes.date)} →
            </button>
          ) : (
            <span className="text-fg-subtle">No hay jornadas en los 12 meses previos.</span>
          )}
        </div>
      )}

      {soloAlertas && filteredEventos.length === 0 && (
        <div className="rounded-2xl border border-success/40 bg-success-soft/40 px-4 py-2.5 text-sm text-success font-medium">
          ✓ Sin alertas en {mesAnio(month)}.
        </div>
      )}

      {/* Búsqueda sin coincidencias en el mes (distinto de "mes vacío") */}
      {q && !soloAlertas && filteredEventos.length === 0 && eventos.length > 0 && (
        <div className="rounded-2xl border border-line bg-surface-elev px-4 py-3 text-sm text-fg-muted">
          Sin coincidencias para «<span className="font-semibold text-fg">{q}</span>» en {mesAnio(month)}.
          Probá con otro término o <button onClick={() => setQ('')} className="font-semibold text-igss-primary hover:underline">limpiá la búsqueda</button>.
        </div>
      )}

      {/* Leyenda — color de fondo = ESTADO/asistencia · ícono = TIPO · CE/SP+borde = SECCIÓN */}
      <div className="rounded-xl border border-line bg-surface-elev p-3 space-y-2 text-[11px] text-fg-muted">
        <div className="flex flex-wrap gap-x-3 gap-y-1.5 items-center">
          <span className="font-semibold text-fg">Estado / asistencia (color):</span>
          {[
            ['--estado-programada-chip', 'Programada'],
            ['--estado-encurso-chip', 'En curso ●'],
            ['--estado-ejecutada-chip', 'Realizada ⧖'],
            ['--estado-cerrada-ok-chip', 'Cerrada ✓ 95% (asist. OK ≥90%)'],
            ['--estado-cerrada-baja-chip', 'Cerrada ! 65% (asist. baja <90%)'],
            ['--estado-cancelada-chip', 'Cancelada ✕'],
          ].map(([v, l]) => (
            <span key={v} className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-3 rounded" style={{ backgroundColor: `rgb(var(${v}))` }} />{l}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1.5 items-center">
          <span className="font-semibold text-fg">Actividad (ícono):</span>
          {[
            ['SIPRESALUD_JORNADA', 'Jornada SIPRE'], ['INAUGURACION', 'Inauguración'],
            ['TALLER', 'Conferencia'], ['WEBINAR', 'Webinar'],
            // El convenio no es una actividad que se programe: es la fecha de firma
            // con la empresa, informativa (azul, sin alerta) y sin ficha que abrir.
            ['CONVENIO', 'Convenio (firma con la empresa — informativo)'],
            ['TRASLADO', 'Traslado previo (todo el equipo)'],
          ].map(([t, l]) => (
            <span key={t} className="flex items-center gap-1 text-fg"><TipoIcon tipo={t} /> {l}</span>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1.5 items-center">
          {/* La misma lista que pinta el chip (utils/derived): una sola fuente para
              que la leyenda no quede describiendo emojis que ya cambiaron. */}
          <span className="font-semibold text-fg">Servicios de la actividad:</span>
          {SERVICIOS_CHIP.map((s) => (
            <span key={s.key} className="flex items-center gap-1 text-fg">
              <span role="img" aria-label={s.nombre}>{s.emoji}</span> {s.nombre}
            </span>
          ))}
          <span className="flex items-center gap-1">
            <span className="font-semibold text-fg">día 2/3</span> = actividad de varios días (se repite en cada día)
          </span>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1.5 items-center">
          <span className="font-semibold text-fg">Sección:</span>
          <span className="flex items-center gap-1">
            <span className="inline-block w-4 h-3 rounded-r bg-neutral/40 border-l-4 border-dashed" style={{ borderColor: 'rgb(var(--seccion-sip))' }} /> SIPRESALUD (borde a guiones)
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block w-4 h-3 rounded bg-neutral/40 border-r-4" style={{ borderColor: 'rgb(var(--clinica-amarrada))' }} /> Borde derecho naranja = empresa con clínica amarrada
          </span>
          <span className="flex items-center gap-1">
            <span style={{ color: 'rgb(var(--alert-inaug-chip))' }}>✂</span> Inauguración (tijera) → fondo café
          </span>
          <span className="flex items-center gap-1">
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></svg>
            Jornada departamental (interior)
          </span>
          <span className="flex items-center gap-1.5 font-semibold" style={{ color: 'rgb(var(--alert-inaug-chip))' }}>
            <span className="inline-block w-3.5 h-3.5 rounded jornada-alerta-pulse-inaug" style={{ backgroundColor: 'rgb(var(--alert-inaug-chip))' }} />
            ⚠️ Inauguración SIN jornada (crítico — coordinar con SIPRESALUD)
          </span>
        </div>
      </div>

      {selected && (
        <JornadaModal jornadaId={selected}
          onClose={() => setSelected(null)}
          onChanged={() => apiCalendario(desde, hasta, seccion).then((d) => setEventos(d.eventos || []))} />
      )}
    </div>
  );
}
