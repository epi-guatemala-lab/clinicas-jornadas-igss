import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth, ROL_LABELS } from '../hooks/useAuth';
import ThemeToggle from '../theme/ThemeToggle.jsx';
import FranjaCarga from './FranjaCarga';

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  if (!user) return children;

  const navLinks = [
    { to: '/dashboard', label: 'Dashboard', roles: ['admin', 'gerencia', 'ce', 'sipresalud'] },
    { to: '/calendario', label: 'Calendario', roles: ['admin', 'gerencia', 'ce', 'sipresalud'] },
    { to: '/jornadas', label: 'Jornadas', roles: ['admin', 'gerencia', 'ce', 'sipresalud'] },
    // Epidemiología: hallazgos de tamizaje SIPRESALUD (no CE)
    { to: '/hallazgos', label: 'Epidemiología', roles: ['admin', 'gerencia', 'sipresalud'] },
    { to: '/empresas', label: 'Empresas', roles: ['admin', 'gerencia', 'ce', 'sipresalud'] },
    // Viáticos: todos pueden cargar y ver los SUYOS (backend filtra por personal_id)
    { to: '/viaticos', label: 'Viáticos', roles: ['admin', 'gerencia', 'ce', 'sipresalud'] },
    // Personal: visible para todas las secciones (roster del equipo); el salario
    // lo ve SOLO gerencia —el backend lo manda en None para el resto, incluido
    // admin—. ce/sipresalud ven su propia sección.
    { to: '/personal', label: 'Personal', roles: ['admin', 'gerencia', 'sipresalud', 'ce'] },
    // Metas: todas las secciones VEN sus metas (incl. la de afiliados); crear/editar
    // queda en gerencia/admin (las metas institucionales son estratégicas).
    { to: '/metas', label: 'Metas', roles: ['admin', 'gerencia', 'sipresalud', 'ce'] },
    // Carga de datos: el Excel maestro actualiza TODAS las capas del sistema,
    // no solo epidemiología, así que va como sección propia y no escondida en
    // un tablero. Solo admin (y el backend exige además permiso de edición).
    { to: '/cargas', label: 'Carga de datos', roles: ['admin'] },
    // Admin: gestión de usuarios + catálogo de patologías + auditoría (solo admin).
    { to: '/admin', label: 'Admin', roles: ['admin'] },
  ];
  const visibles = navLinks.filter((l) => l.roles.includes(user.rol));

  return (
    <div className="min-h-screen bg-canvas text-fg flex flex-col">
      {/* Header */}
      <header className="bg-igss-primary text-white shadow">
        <div className="max-w-[1800px] mx-auto px-4 py-2.5 flex items-center justify-between">
          <Link to="/dashboard" className="flex items-center gap-3">
            <img src={`${import.meta.env.BASE_URL}logo_igss.png`}
                  alt="IGSS" className="h-10 w-10 bg-white rounded-full p-0.5"
                  onError={(e)=>{e.target.style.display='none';}} />
            <div>
              <div className="font-bold text-lg leading-tight">Clínicas de Empresa & SIPRESALUD</div>
              <div className="text-xs opacity-90">
                Subgerencia de Prestaciones en Salud · Medicina Preventiva
              </div>
            </div>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <div className="text-right">
              <div className="font-medium">{user.nombre_completo}</div>
              <div className="opacity-80 text-xs">{ROL_LABELS[user.rol]}</div>
            </div>
            <ThemeToggle />
            <button onClick={() => { logout(); navigate('/login'); }}
              className="bg-igss-dark hover:bg-black/30 px-3 py-1.5 rounded text-xs font-medium">
              Salir
            </button>
          </div>
        </div>
        {/* Nav */}
        <nav className="bg-igss-dark">
          <div className="max-w-[1800px] mx-auto px-4 flex gap-1 overflow-x-auto">
            {visibles.map((l) => (
              <NavLink key={l.to} to={l.to}
                className={({ isActive }) =>
                  `px-4 py-2.5 text-sm font-medium transition border-b-2 whitespace-nowrap ${
                    isActive ? 'border-white text-white' : 'border-transparent text-white/80 hover:text-white'
                  }`}>
                {l.label}
              </NavLink>
            ))}
          </div>
        </nav>
      </header>

      {/* Avisos globales de cargas de datos y de sesión: los ve todo el que
          esté en el portal, en cualquier pantalla (ver FranjaCarga). */}
      <FranjaCarga />

      <main className="flex-1 mx-auto w-full p-3 lg:p-4 xl:p-5 max-w-[1800px]">
        {children}
      </main>

      <footer className="text-center text-xs text-fg-subtle py-4 border-t border-line-subtle">
        IGSS · Subgerencia de Prestaciones en Salud · Departamento de Medicina Preventiva
      </footer>
    </div>
  );
}
