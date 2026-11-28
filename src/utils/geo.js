// Helpers geográficos para el mapa coroplético de Guatemala (Epidemiología).
//
// El GeoJSON (public/geo/gt_departamentos.geojson) usa
// `properties.nombre_normalizado` en MAYÚSCULAS y sin tildes (22 deptos).
// La API (/api/epi/prevalencia-por/departamento) devuelve `grupo` con el
// nombre tal cual está en la BD ("Guatemala", "Petén", "Suchitepéquez"…),
// es decir mixed-case CON tildes. `normDepto()` lleva ambos al mismo espacio
// para poder hacer el join.

/** Normaliza un nombre de departamento: sin tildes, MAYÚSCULAS, trim. */
export function normDepto(s) {
  if (s == null) return '';
  return String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .trim();
}

// ── Escala por CUANTILES (adaptativa al rango real de los datos) ────────
//
// A10 (cleanup): se eliminaron CHORO_BUCKETS / choroColor / choroLegend
// (umbrales fijos 0–10–25 muertos). El mapa SIEMPRE usa choroScale, que
// reparte por cuantiles y es la única fuente de verdad de la coloración.
// Las tasas de "≥1 hallazgo" por depto caen en 52–86%, así que umbrales fijos
// (>25→rojo) pintan TODO rojo. choroScale reparte los deptos CON dato en 5
// tramos por cuantiles, con rampa secuencial YlOrRd, para que el mapa
// diferencie. Los deptos sin dato quedan en gris.
const RAMP = ['#FFEDA0', '#FEB24C', '#FD8D3C', '#F03B20', '#BD0026'];

export function choroScale(values, t) {
  const vals = (values || []).filter((v) => v != null && !Number.isNaN(v)).sort((a, b) => a - b);
  const grey = t.status.neutral;
  if (vals.length < 2) {
    const only = vals[0];
    return {
      colorFor: (v) => (v == null ? grey : RAMP[RAMP.length - 1]),
      legend: [
        ...(only != null ? [{ label: `${only}%`, color: RAMP[RAMP.length - 1] }] : []),
        { label: 'Sin dato', color: grey },
      ],
    };
  }
  // Hasta 4 cortes por cuantiles → hasta 5 tramos. Los cortes van SIN
  // repetir: con un mes elegido solo 3 a 5 departamentos tienen dato, dos
  // cuantiles caían en el mismo valor y quedaban tramos vacíos y repetidos en
  // la leyenda («90–90%» dos veces, sin ningún departamento de ese color).
  // Un corte igual al máximo tampoco abre tramo: no habría nada por encima.
  const lo = vals[0], hi = vals[vals.length - 1];
  const q = (p) => vals[Math.min(vals.length - 1, Math.max(0, Math.round(p * (vals.length - 1))))];
  const cuts = [...new Set([q(0.2), q(0.4), q(0.6), q(0.8)])].filter((c) => c < hi);
  const tramos = cuts.length + 1;
  // Colores repartidos a lo ancho de la rampa: con 5 tramos, los 5 de siempre.
  const colorTramo = (i) => RAMP[tramos === 1 ? RAMP.length - 1
    : Math.round((i * (RAMP.length - 1)) / (tramos - 1))];
  const bucket = (v) => {
    if (v == null || Number.isNaN(v)) return -1;
    let i = 0;
    while (i < cuts.length && v > cuts[i]) i += 1;
    return i; // 0..tramos-1
  };
  const colorFor = (v) => (bucket(v) < 0 ? grey : colorTramo(bucket(v)));
  // Leyenda con los rangos reales. Un tramo de un solo valor se escribe así
  // («65%»); si al redondear los dos extremos quedan iguales (89,5 y 90,1 →
  // «90–90%»), con un decimal.
  const edges = [lo, ...cuts, hi];
  const rango = (a, b) => {
    if (a === b) return `${+a.toFixed(1)}%`;
    return Math.round(a) === Math.round(b)
      ? `${a.toFixed(1)}–${b.toFixed(1)}%` : `${Math.round(a)}–${Math.round(b)}%`;
  };
  const legend = [];
  for (let i = tramos - 1; i >= 0; i -= 1) {
    legend.push({ label: rango(edges[i], edges[i + 1]), color: colorTramo(i) });
  }
  legend.push({ label: 'Sin dato', color: grey });
  return { colorFor, legend };
}

// ── Carga (con cache) del GeoJSON de departamentos ──────────────────────
// Respeta el subpath de GitHub Pages vía import.meta.env.BASE_URL.

let _geoCache = null;
let _geoPromise = null;

export function geoUrl() {
  const base = import.meta.env.BASE_URL || '/';
  return `${base}geo/gt_departamentos.geojson`;
}

/** Carga el GeoJSON una sola vez; resuelve con el FeatureCollection. */
export async function loadDeptosGeoJSON() {
  if (_geoCache) return _geoCache;
  if (_geoPromise) return _geoPromise;
  _geoPromise = fetch(geoUrl())
    .then((r) => {
      if (!r.ok) throw new Error(`geojson ${r.status}`);
      return r.json();
    })
    .then((gj) => {
      _geoCache = gj;
      _geoPromise = null;
      return gj;
    })
    .catch((e) => {
      _geoPromise = null;
      throw e;
    });
  return _geoPromise;
}
