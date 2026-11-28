import { useEffect, useRef, useState } from 'react';
import {
  apiListEmpresas, apiCreateEmpresa, apiUpdateEmpresa, apiSetInauguracion,
  apiSetConvenio, apiEmpresaGrupos, apiCatalogoSectores, apiCatalogoUnidadesAdscripcion,
} from '../api/endpoints';
import { useAuth } from '../hooks/useAuth';
import { useCargaEstado } from '../context/CargaEstadoContext';
import { fmtN, fmtFecha, isoLocalDate } from '../utils/format';
import { mensajeDeError } from '../utils/apiError';
import Modal from '../components/forms/Modal';
import UnificarEmpresasModal from '../components/empresas/UnificarEmpresasModal';
import Field from '../components/forms/Field';
import GeoSelects from '../components/forms/GeoSelects';
import MiniChartCard from '../components/cards/MiniChartCard';
import SearchInput from '../components/filters/SearchInput';
import { useDebounce } from '../hooks/useDebounce';

export default function Empresas() {
  const { canWrite, user } = useAuth();
  // Empresas + inauguración las gestionan CE, SIPRESALUD y admin (editores); gerencia read-only.
  const canEdit = canWrite && (user?.rol === 'ce' || user?.rol === 'admin' || user?.rol === 'sipresalud');
  const [tab, setTab] = useState('pendientes');      // 'pendientes' | 'historico'
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(null);
  const [creating, setCreating] = useState(false);
  const [inaugurando, setInaugurando] = useState(null);
  const [convenioDe, setConvenioDe] = useState(null);
  const [unificando, setUnificando] = useState(false);
  const [q, setQ] = useState('');
  const dq = useDebounce(q, 300);

  const reload = () => setReloadKey((k) => k + 1);
  // «Actualizar datos» (franja de cargas): una carga completa reescribe empresas.
  const dataVersion = useCargaEstado()?.dataVersion ?? 0;
  useEffect(() => {
    // race-guard: si el usuario alterna de tab rápido, descartar la respuesta vieja.
    let cancelled = false;
    setLoading(true); setLoadErr('');
    apiListEmpresas({ activa: true, tiene_clinica_amarrada: tab === 'historico', ...(dq ? { q: dq } : {}) })
      .then((d) => { if (!cancelled) { setList(d); setLoading(false); } })
      .catch(() => { if (!cancelled) { setLoadErr('No se pudieron cargar las empresas.'); setLoading(false); } });
    return () => { cancelled = true; };
  }, [tab, reloadKey, dq, dataVersion]);

  const esHistorico = tab === 'historico';

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center flex-wrap gap-2">
        <h1 className="text-xl font-bold text-fg">Empresas</h1>
        <div className="flex flex-wrap items-center gap-2">
          {user?.rol === 'admin' && canWrite && (
            <button className="btn-secondary" onClick={() => setUnificando(true)}>Unificar empresas</button>
          )}
          {canEdit && !esHistorico && (
            <button className="btn-primary" onClick={() => setCreating(true)}>+ Nueva empresa</button>
          )}
        </div>
      </div>

      {/* Tabs: pendientes de inauguración vs histórico (ya con clínica) */}
      <div className="flex flex-wrap items-center gap-1.5">
        <Pill active={tab === 'pendientes'} onClick={() => setTab('pendientes')}>Pendientes de inauguración</Pill>
        <Pill active={tab === 'historico'} onClick={() => setTab('historico')}>Histórico (con clínica)</Pill>
        <SearchInput value={q} onChange={setQ} placeholder="Buscar por nombre, NIT, patronal…"
          className="ml-auto min-w-[16rem]" />
      </div>

      <MiniChartCard title={`${list.length} empresas · ${esHistorico ? 'con clínica de empresa' : 'pendientes'}`} density="compact">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-elev text-fg-muted uppercase text-xs">
              <tr>
                <th className="text-left p-2">Razón Social</th>
                <th className="text-left p-2">Patronal</th>
                <th className="text-left p-2">Sector</th>
                <th className="text-left p-2">Planilla</th>
                <th className="text-left p-2">Unidad adscripción</th>
                <th className="text-left p-2">Grupo</th>
                <th className="text-left p-2">{esHistorico ? 'Clínica desde' : 'Inauguración'}</th>
                <th className="text-left p-2">Convenio</th>
                {canEdit && <th></th>}
              </tr>
            </thead>
            <tbody>
              {!loading && !loadErr && list.map((e) => (
                <tr key={e.id} className="border-t border-line-subtle hover:bg-surface-elev">
                  <td className="p-2 font-medium text-fg">
                    {e.nombre_legal}
                    {e.nombre_comercial && <span className="text-fg-muted block text-xs">{e.nombre_comercial}</span>}
                  </td>
                  <td className="p-2 tabular-nums text-xs">{e.numero_patronal || '—'}</td>
                  <td className="p-2 text-fg-muted text-xs">{e.sector || '—'}</td>
                  <td className="p-2 tabular-nums">{e.n_empleados_planilla != null ? fmtN(e.n_empleados_planilla) : '—'}</td>
                  <td className="p-2 text-fg-muted text-xs">{e.unidad_adscripcion || '—'}</td>
                  <td className="p-2 text-fg-muted text-xs">{e.grupo || '—'}</td>
                  <td className="p-2 text-xs">
                    {esHistorico
                      ? <span className="badge-success">✓ {fmtFecha(e.fecha_amarre)}</span>
                      : e.fecha_inauguracion
                        ? <span className="text-accent">🗓 {fmtFecha(e.fecha_inauguracion)}{e.inauguracion_hora_inicio ? ` ${e.inauguracion_hora_inicio}` : ''}</span>
                        : <span className="text-fg-subtle">sin agendar</span>}
                  </td>
                  <td className="p-2 text-xs">
                    {e.fecha_convenio
                      ? <span className="text-accent">🤝 {fmtFecha(e.fecha_convenio)}</span>
                      : <span className="text-fg-subtle">sin convenio</span>}
                  </td>
                  {canEdit && (
                    <td className="p-2 whitespace-nowrap">
                      <button className="text-accent text-sm hover:underline mr-3" onClick={() => setEditing(e)}>Editar</button>
                      {!esHistorico && (
                        <button className="text-igss-primary text-sm hover:underline mr-3" onClick={() => setInaugurando(e)}>
                          {e.fecha_inauguracion ? 'Editar inaug.' : 'Agendar inaug.'}
                        </button>
                      )}
                      <button className="text-igss-primary text-sm hover:underline" onClick={() => setConvenioDe(e)}>
                        {e.fecha_convenio ? 'Editar convenio' : 'Fecha de convenio'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {loadErr && (
                <tr><td colSpan={canEdit ? 9 : 8} className="text-center py-4 text-danger">
                  {loadErr} <button className="underline ml-2" onClick={reload}>Reintentar</button>
                </td></tr>
              )}
              {loading && !loadErr && (
                <tr><td colSpan={canEdit ? 9 : 8} className="text-center py-4 text-fg-muted">Cargando…</td></tr>
              )}
              {!loading && !loadErr && list.length === 0 && (
                <tr><td colSpan={canEdit ? 9 : 8} className="text-center py-4 text-fg-muted">
                  {esHistorico ? 'Sin empresas con clínica' : 'Sin empresas pendientes'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </MiniChartCard>

      {unificando && <UnificarEmpresasModal open onClose={() => setUnificando(false)} onUnificada={reload} />}
      {creating && <EmpresaForm onClose={() => setCreating(false)} onSave={() => { setCreating(false); reload(); }} />}
      {editing && <EmpresaForm initial={editing} onClose={() => setEditing(null)} onSave={() => { setEditing(null); reload(); }} />}
      {inaugurando && <InauguracionForm empresa={inaugurando} onClose={() => setInaugurando(null)} onSave={() => { setInaugurando(null); reload(); }} />}
      {convenioDe && <ConvenioForm empresa={convenioDe} onClose={() => setConvenioDe(null)} onSave={() => { setConvenioDe(null); reload(); }} />}
    </div>
  );
}

function Pill({ active, onClick, children }) {
  return (
    <button onClick={onClick}
      className={`px-3 py-1.5 rounded-full text-xs font-semibold transition border ${
        active ? 'bg-igss-primary text-white border-igss-primary' : 'bg-surface text-fg-muted border-line hover:text-fg'
      }`}>{children}</button>
  );
}

function EmpresaForm({ initial, onClose, onSave }) {
  const [form, setForm] = useState(initial || {
    nombre_legal: '', nit: '', numero_patronal: '', sector: '', unidad_adscripcion: '',
    n_empleados_planilla: '', grupo: '', departamento: 'GUATEMALA', municipio: '', zona: '',
    direccion: '', contacto_nombre: '', contacto_telefono: '', contacto_email: '',
    tiene_clinica_amarrada: false,
  });
  const [sectores, setSectores] = useState([]);
  const [unidades, setUnidades] = useState([]);
  const [grupos, setGrupos] = useState([]);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));

  useEffect(() => {
    apiCatalogoSectores().then((d) => setSectores(d.items || [])).catch(() => {});
    apiCatalogoUnidadesAdscripcion().then((d) => setUnidades(d.items || [])).catch(() => {});
    apiEmpresaGrupos().then((d) => setGrupos(d.items || [])).catch(() => {});
  }, []);

  // Una empresa nueva con un nombre casi igual a otra parte su historial en
  // dos: el servidor la frena y acá se muestra cuál se parece.
  const [parecida, setParecida] = useState(null);
  const avisoParecida = useRef(null);
  useEffect(() => {
    if (parecida) avisoParecida.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [parecida]);

  async function submit(e, confirmarParecida = false) {
    e?.preventDefault?.(); setErr('');
    const _planilla = form.n_empleados_planilla;
    const body = {
      ...form,
      // '' o null → null; cualquier número (incluido 0) se preserva (no usar truthiness: 0 es válido).
      n_empleados_planilla: _planilla === '' || _planilla == null ? null : Number(_planilla),
    };
    try {
      if (initial) await apiUpdateEmpresa(initial.id, body);
      else await apiCreateEmpresa(body, { confirmarParecida });
      onSave();
    } catch (e) {
      const d = e.response?.data?.detail;
      if (e.response?.status === 409 && d && d.codigo === 'EMPRESA_PARECIDA') {
        setParecida(d); return;
      }
      // mensajeDeError y no `detail` crudo: un 422 devuelve una LISTA de errores
      // y pintarla directo revienta el render («Objects are not valid as a React
      // child») y se lleva la pantalla entera por delante.
      setErr(mensajeDeError(e, 'guardar la empresa'));
    }
  }

  // Preservar el valor actual aunque no esté en el catálogo (empresas legacy con
  // sector 'privado' en minúscula, o catálogo placeholder) → no se blanquea/pierde.
  const sectorOptions = [['', '— Seleccione —'], ...sectores.map((s) => [s.codigo, s.titulo])];
  if (form.sector && !sectores.some((s) => s.codigo === form.sector)) sectorOptions.push([form.sector, `${form.sector} (actual)`]);
  const unidadOptions = [['', '— Seleccione —'], ...unidades.map((u) => [u.codigo, u.titulo])];
  if (form.unidad_adscripcion && !unidades.some((u) => u.codigo === form.unidad_adscripcion)) unidadOptions.push([form.unidad_adscripcion, `${form.unidad_adscripcion} (actual)`]);

  return (
    <Modal open onClose={onClose} title={initial ? 'Editar empresa' : 'Nueva empresa'} size="lg"
      footer={<>
        <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button type="submit" form="empresa-form" className="btn-primary">{initial ? 'Guardar' : 'Crear'}</button>
      </>}>
      <form id="empresa-form" onSubmit={submit} className="grid grid-cols-2 gap-3">
        {parecida && (
          <div ref={avisoParecida} className="col-span-2 rounded-md border border-warning/50 bg-warning-soft p-3 text-sm text-warning space-y-2">
            <div>{parecida.mensaje}</div>
            <ul className="list-disc pl-5 text-xs">
              {(parecida.parecidas || []).map((p) => (
                <li key={p.id}>{p.nombre_legal}{p.nit ? ` · NIT ${p.nit}` : ''} · {p.motivo}{p.activa ? '' : ' · inactiva'}</li>
              ))}
            </ul>
            <div className="flex gap-2">
              <button type="button" className="btn-secondary" onClick={() => setParecida(null)}>Revisar el nombre</button>
              <button type="button" className="btn-primary" onClick={() => { setParecida(null); submit(null, true); }}>
                Es otra empresa: crearla igual
              </button>
            </div>
          </div>
        )}
        <Field className="col-span-2" label="Razón Social" name="nombre_legal" required
               value={form.nombre_legal} onChange={set('nombre_legal')} />
        <Field label="Nombre comercial" value={form.nombre_comercial || ''} onChange={set('nombre_comercial')} />
        <Field label="NIT" value={form.nit || ''} onChange={set('nit')} />
        <Field label="Número patronal IGSS" value={form.numero_patronal || ''} onChange={set('numero_patronal')} />
        <Field label="Sector / Gremio" type="select" value={form.sector || ''} onChange={set('sector')}
               options={sectorOptions} />
        <Field label="Unidad médica de adscripción" type="select" value={form.unidad_adscripcion || ''} onChange={set('unidad_adscripcion')}
               options={unidadOptions} />
        <Field label="# Empleados en planilla" type="number" min="0"
               value={form.n_empleados_planilla ?? ''} onChange={set('n_empleados_planilla')} />
        <Field label="Grupo" type="combobox" placeholder="Escribí o elegí…" hint="Campo abierto: podés agregar nuevos."
               value={form.grupo || ''} onChange={set('grupo')} options={grupos} />
        <GeoSelects departamento={form.departamento} municipio={form.municipio}
                    onChange={(patch) => setForm((f) => ({ ...f, ...patch }))} />
        <Field label="Zona" value={form.zona || ''} onChange={set('zona')} />
        <Field className="col-span-2" label="Dirección" value={form.direccion || ''} onChange={set('direccion')} />
        <Field label="Contacto (nombre)" value={form.contacto_nombre || ''} onChange={set('contacto_nombre')} />
        <Field label="Teléfono" value={form.contacto_telefono || ''} onChange={set('contacto_telefono')} />
        <Field className="col-span-2" label="Email contacto" type="email"
               value={form.contacto_email || ''} onChange={set('contacto_email')} />
        <div className="col-span-2">
          <Field type="checkbox" placeholder="Ya tiene clínica de empresa (mover a Histórico)"
                 value={form.tiene_clinica_amarrada} onChange={(e) => set('tiene_clinica_amarrada')(e.target.checked)} />
        </div>
        {err && <div className="col-span-2 bg-danger-soft text-danger text-sm p-2 rounded">{err}</div>}
      </form>
    </Modal>
  );
}

// B1-B3: agenda de inauguración (solo CE/admin) → alimenta el calendario.
function InauguracionForm({ empresa, onClose, onSave }) {
  const [form, setForm] = useState({
    fecha_inauguracion: empresa.fecha_inauguracion || '',
    inauguracion_fecha_fin: empresa.inauguracion_fecha_fin || '',
    inauguracion_hora_inicio: empresa.inauguracion_hora_inicio || '',
    inauguracion_hora_fin: empresa.inauguracion_hora_fin || '',
    inauguracion_lugar: empresa.inauguracion_lugar || '',
  });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const hoy = isoLocalDate();

  async function submit(e) {
    e.preventDefault(); setErr('');
    try {
      // Normalizar opcionales vacíos a null (no guardar '' en la BD).
      await apiSetInauguracion(empresa.id, {
        fecha_inauguracion: form.fecha_inauguracion,
        inauguracion_fecha_fin: form.inauguracion_fecha_fin || null,
        inauguracion_hora_inicio: form.inauguracion_hora_inicio || null,
        inauguracion_hora_fin: form.inauguracion_hora_fin || null,
        inauguracion_lugar: form.inauguracion_lugar || null,
      });
      onSave();
    } catch (e) { setErr(mensajeDeError(e, 'guardar la inauguración')); }
  }

  return (
    <Modal open onClose={onClose} title={`Inauguración · ${empresa.nombre_legal}`} size="md"
      footer={<>
        <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button type="submit" form="inaug-form" className="btn-primary">Guardar inauguración</button>
      </>}>
      <form id="inaug-form" onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Field label="Fecha de inauguración" type="date" required min={hoy}
               value={form.fecha_inauguracion} onChange={set('fecha_inauguracion')} />
        <Field label="Fecha fin (opcional)" type="date" min={form.fecha_inauguracion || hoy}
               value={form.inauguracion_fecha_fin} onChange={set('inauguracion_fecha_fin')} />
        <Field label="Hora inicio" type="time" value={form.inauguracion_hora_inicio} onChange={set('inauguracion_hora_inicio')} />
        <Field label="Hora fin" type="time" value={form.inauguracion_hora_fin} onChange={set('inauguracion_hora_fin')} />
        <Field className="col-span-2" label="Lugar (dirección completa)" type="textarea" rows={2}
               value={form.inauguracion_lugar} onChange={set('inauguracion_lugar')} />
        <p className="col-span-2 text-[11px] text-fg-subtle">Aparece en el calendario para todos.</p>
        {err && <div className="col-span-2 bg-danger-soft text-danger text-sm p-2 rounded">{err}</div>}
      </form>
    </Modal>
  );
}

/**
 * Fecha de firma del convenio con la empresa. Igual que la inauguración,
 * alimenta el calendario (evento propio, no una jornada), pero SIN el tope de
 * «no puede ser en el pasado»: lo habitual es registrar un convenio que ya se
 * firmó, a veces meses antes de que alguien lo capture en el portal.
 */
function ConvenioForm({ empresa, onClose, onSave }) {
  const [fecha, setFecha] = useState(empresa.fecha_convenio || '');
  const [err, setErr] = useState('');
  const [guardando, setGuardando] = useState(false);

  async function submit(e) {
    e.preventDefault(); setErr('');
    if (!fecha) { setErr('Indicá la fecha en que se firmó el convenio.'); return; }
    setGuardando(true);
    try {
      await apiSetConvenio(empresa.id, { fecha_convenio: fecha });
      onSave();
    } catch (e2) {
      setErr(mensajeDeError(e2, 'guardar la fecha del convenio'));
    } finally { setGuardando(false); }
  }

  return (
    <Modal open onClose={onClose} title={`Convenio · ${empresa.nombre_legal}`} size="md"
      footer={<>
        <button type="button" className="btn-secondary" onClick={onClose} disabled={guardando}>Cancelar</button>
        <button type="submit" form="convenio-form" className="btn-primary" disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar convenio'}
        </button>
      </>}>
      <form id="convenio-form" onSubmit={submit} className="space-y-3">
        <Field label="Fecha de convenio" type="date" required
               hint="Puede ser una fecha ya pasada: es la fecha en que se firmó."
               value={fecha} onChange={(e) => setFecha(e.target.value)} />
        <p className="text-[11px] text-fg-subtle">Aparece en el calendario para todos.</p>
        {err && <div className="bg-danger-soft text-danger text-sm p-2 rounded">{err}</div>}
      </form>
    </Modal>
  );
}
