// Cableado de las pantallas que no se puede pintar sin navegador (sus datos
// llegan en un efecto). Se lee el código fuente para que no vuelva a
// romperse lo que la revisión de nov-2026 encontró; el comportamiento se
// comprueba además con Playwright contra el servidor simulado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fuente = (ruta) => readFileSync(new URL(`../src/${ruta}`, import.meta.url), 'utf8');

// «Actualizar datos» tiene que volver a pedir los datos de TODA pantalla que
// una carga reescribe; antes solo lo hacían useApi, Tablero, Empresas y Jornadas.
const PANTALLAS = [
  'pages/Viaticos.jsx', 'pages/Personal.jsx', 'pages/Calendario.jsx', 'pages/Metas.jsx',
  'pages/Admin.jsx', 'pages/Jornadas.jsx', 'pages/Dashboard.jsx', 'pages/Empresas.jsx',
];

test('«Actualizar datos» llega a Viáticos, Personal, Calendario, Metas, Admin y las de antes', () => {
  for (const p of PANTALLAS) {
    const s = fuente(p);
    assert.match(s, /const dataVersion = useDataVersion\(\);/, `${p}: no lee la versión de los datos`);
    assert.match(s, /\[[^\]]*\bdataVersion\]\)/, `${p}: ningún efecto depende de dataVersion`);
  }
});

test('la versión de los datos vive en su propio contexto (el sondeo no repinta las gráficas)', () => {
  assert.match(fuente('hooks/useApi.js'), /useContext\(DataVersionContext\)/);
  for (const p of [...PANTALLAS, 'hooks/useApi.js']) {
    assert.doesNotMatch(fuente(p), /useCargaEstado\(\)\?\.dataVersion|CargaEstadoContext\)\?\.dataVersion/, p);
  }
  // Epidemiología no lee el estado de cargas en la pantalla: lo lee la nota.
  const hallazgos = fuente('pages/Hallazgos.jsx');
  const pantalla = hallazgos.slice(hallazgos.indexOf('export default function'), hallazgos.indexOf('function NotaCargaEnCurso'));
  assert.doesNotMatch(pantalla, /useCargaEstado\(/);
});

test('Carga de datos: el bloque de aplicar no desaparece mientras se envía', () => {
  const s = fuente('pages/Cargas.jsx');
  assert.match(s, /\{ofreceAplicar && \(\s*<BloqueAplicar[\s\S]*?enviando=\{enviando\}/);
  assert.doesNotMatch(s, /ofreceAplicar && !enviando/);
});

test('Carga de datos: «Ver» sobre la carga ya abierta solo sube, no la pasa a solo lectura', () => {
  const s = fuente('pages/Cargas.jsx');
  const ver = s.slice(s.indexOf('function verCarga('), s.indexOf('function accionDeError('));
  const temprano = ver.indexOf('if (id === cargaId)');
  assert.ok(temprano > 0, 'verCarga no distingue la carga ya abierta');
  assert.ok(temprano < ver.indexOf('setSoloLectura('), 'tiene que volver antes de tocar soloLectura');
});

test('Carga de datos: el reenvío del archivo ya no culpa a un servidor que no reusa el archivo', () => {
  // Desde nov-2026 solo se reenvía ante ARCHIVO_VENCIDO: el texto viejo era falso.
  const s = fuente('pages/Cargas.jsx');
  assert.doesNotMatch(s, /todavía no reusa el archivo/);
  assert.match(s, /El archivo que quedó en el servidor ya venció/);
});

test('Carga de datos: «Tamizajes sin jornada» solo para quien puede enlazarlos', () => {
  // El servidor le niega la lista al administrador de solo lectura (403): la
  // sección le mostraba «No tenés permiso para esta acción» sin haber hecho nada.
  const s = fuente('pages/Cargas.jsx');
  assert.match(s, /\{esAdminEditor && \(\s*<TamizajesPendientes/);
  assert.doesNotMatch(s, /user\?\.rol === 'admin' && \(\s*<TamizajesPendientes/);
  assert.match(s, /<ResumenCarga[^>]*puedeEnlazar=\{esAdminEditor\}/);
});
