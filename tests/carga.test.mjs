// Rótulos del historial, reconciliación y duraciones de referencia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MODO_CARGA, duracionDeFila, estadoDeAplicacion, etiquetaDeClave, etiquetaEstadoCarga, extrasResumen,
  listasResumen, ofreceAplicarCarga, puedeDescargarOriginal, reconciliacionDe,
  textoCasillaReconciliacion, textoDuracionEsperada, textoProporcionAusentes, textoYaCargado,
  ultimaAplicacionParecida,
} from '../src/utils/carga.js';

const filas = [
  { id: 17, modo: 'APLICAR', estado: 'EN_PROCESO', tipo: 'EPIDEMIOLOGIA' },
  { id: 16, modo: 'PREVIEW', estado: 'OK', tipo: 'EPIDEMIOLOGIA', aplicada_en: 17 },
  { id: 15, modo: 'PREVIEW', estado: 'OK', tipo: 'EPIDEMIOLOGIA', aplicada_en: null },
  { id: 14, modo: 'APLICAR', estado: 'FALLIDA', tipo: 'EPIDEMIOLOGIA' },
  { id: 13, modo: 'PREVIEW', estado: 'OK', tipo: 'EPIDEMIOLOGIA', aplicada_en: 14 },
  { id: 12, modo: 'APLICAR', estado: 'OK', tipo: 'EPIDEMIOLOGIA',
    creado_at: '2026-11-20 20:00:00', finalizado_at: '2026-11-20 20:29:30' },
  { id: 11, modo: 'PREVIEW', estado: 'OK', tipo: 'EPIDEMIOLOGIA', aplicada_en: 12 },
  { id: 10, modo: 'PREVIEW', estado: 'OK', tipo: 'MAESTRO', aplicada_en: 3 },
  { id: 9, modo: 'APLICAR', estado: 'OK', tipo: 'MAESTRO', duracion_s: 2400 },
];
const buscar = (id) => filas.find((f) => f.id === id) || null;

test('el modo se nombra como pedido, no como resultado', () => {
  assert.equal(MODO_CARGA.PREVIEW, 'Previsualización');
  assert.equal(MODO_CARGA.APLICAR, 'Aplicación');
});

test('previsualización revisada: gris, nunca «Correcta» en verde', () => {
  const e = etiquetaEstadoCarga(buscar(15), buscar);
  assert.equal(e.texto, 'Revisada, sin aplicar');
  assert.equal(e.clase, 'badge-neutral');
});

test('previsualización vinculada: dice en qué quedó su aplicación', () => {
  assert.deepEqual(etiquetaEstadoCarga(buscar(16), buscar),
    { texto: 'Aplicándose en #17', clase: 'badge-info', aplicadaEn: 17 });
  assert.equal(etiquetaEstadoCarga(buscar(13), buscar).texto, 'Falló al aplicar en #14');
  assert.equal(etiquetaEstadoCarga(buscar(11), buscar).texto, 'Aplicada en #12');
  // La #3 no está en lo cargado: no se adivina el desenlace.
  assert.equal(etiquetaEstadoCarga(buscar(10), buscar).texto, 'Usada en la carga #3');
});

test('servidor anterior (sin la clave aplicada_en): «Revisada», sin afirmar que no se aplicó', () => {
  const e = etiquetaEstadoCarga({ id: 15, modo: 'PREVIEW', estado: 'OK' }, buscar);
  assert.equal(e.texto, 'Revisada');
  assert.equal(e.clase, 'badge-neutral');
});

test('el estado de la aplicación lo dice el servidor, sin buscarla entre las 20 filas', () => {
  // La pantalla de una jornada no tiene historial: antes decía siempre «Usada en la carga #N».
  const sinHistorial = () => null;
  const base = { modo: 'PREVIEW', estado: 'OK', aplicada_en: 3 };
  assert.equal(etiquetaEstadoCarga({ ...base, aplicada_en_estado: 'OK' }, sinHistorial).texto, 'Aplicada en #3');
  assert.equal(etiquetaEstadoCarga({ ...base, aplicada_en_estado: 'FALLIDA' }).texto, 'Falló al aplicar en #3');
  assert.equal(etiquetaEstadoCarga({ ...base, aplicada_en_estado: 'EN_PROCESO' }).texto, 'Aplicándose en #3');
  assert.equal(etiquetaEstadoCarga({ ...base, aplicada_en_estado: 'BLOQUEADA' }).texto, 'Bloqueada al aplicar en #3');
  assert.equal(etiquetaEstadoCarga({ ...base, aplicada_en_estado: null }, sinHistorial).texto, 'Usada en la carga #3');
});

test('un detalle que se quedó en «aplicándose» cede ante el historial que ya la ve terminada', () => {
  const detalle = { id: 16, modo: 'PREVIEW', estado: 'OK', aplicada_en: 17, aplicada_en_estado: 'EN_PROCESO' };
  const terminada = (id) => (id === 17 ? { id: 17, estado: 'OK' } : null);
  assert.equal(estadoDeAplicacion(detalle, terminada), 'OK');
  assert.equal(etiquetaEstadoCarga(detalle, terminada).texto, 'Aplicada en #17');
  // Lo contrario no: un estado final del servidor no vuelve a «en curso».
  const enCursoViejo = (id) => (id === 17 ? { id: 17, estado: 'EN_PROCESO' } : null);
  assert.equal(estadoDeAplicacion({ ...detalle, aplicada_en_estado: 'FALLIDA' }, enCursoViejo), 'FALLIDA');
});

// ── ¿Se ofrece aplicar? ¿Se ofrece descargar el original? ───────────────
const preview = (extra = {}) => ({ id: 16, modo: 'PREVIEW', estado: 'OK', aplicada_en: null, ...extra });

test('aplicar desde el historial o tras recargar: si el servidor dice puede_aplicar', () => {
  const opts = { puedeEditar: true, soloLectura: true, archivoLocal: false };
  assert.equal(ofreceAplicarCarga(preview({ puede_aplicar: true }), opts), true);
  assert.equal(ofreceAplicarCarga(preview({ puede_aplicar: false }), opts), false);
  // Si dice que no, no se ofrece ni en la sesión que previsualizó con el archivo a mano.
  assert.equal(ofreceAplicarCarga(preview({ puede_aplicar: false, archivo_disponible: true }),
    { puedeEditar: true, soloLectura: false, archivoLocal: true }), false);
  // Una aplicación que falló: el servidor permite volver a intentarla.
  assert.equal(ofreceAplicarCarga(preview({ puede_aplicar: true, aplicada_en: 17, aplicada_en_estado: 'FALLIDA' }), opts), true);
  // Nunca a quien no puede editar, ni a una aplicación o una carga que no terminó bien.
  assert.equal(ofreceAplicarCarga(preview({ puede_aplicar: true }), { ...opts, puedeEditar: false }), false);
  assert.equal(ofreceAplicarCarga({ ...preview({ puede_aplicar: true }), modo: 'APLICAR' }, opts), false);
  assert.equal(ofreceAplicarCarga(preview({ puede_aplicar: true, estado: 'BLOQUEADA' }), opts), false);
});

test('servidor anterior (sin puede_aplicar): la regla de siempre', () => {
  const sesion = { puedeEditar: true, soloLectura: false, archivoLocal: false };
  assert.equal(ofreceAplicarCarga(preview({ archivo_disponible: true }), sesion), true);
  assert.equal(ofreceAplicarCarga(preview({ archivo_disponible: false }), { ...sesion, archivoLocal: true }), true);
  assert.equal(ofreceAplicarCarga(preview({ archivo_disponible: false }), sesion), false);
  assert.equal(ofreceAplicarCarga(preview({ archivo_disponible: true }), { ...sesion, soloLectura: true }), false);
  assert.equal(ofreceAplicarCarga(preview({ archivo_disponible: true, aplicada_en: 17 }), sesion), false);
});

test('descargar el original: lo decide el servidor; con el anterior, solo admin con permiso de edición', () => {
  const c = { id: 9, archivo_disponible_original: true };
  assert.equal(puedeDescargarOriginal({ ...c, puede_descargar_original: true }, {}), true);
  assert.equal(puedeDescargarOriginal({ ...c, puede_descargar_original: false }, { esAdmin: true, puedeEditar: true }), false);
  assert.equal(puedeDescargarOriginal(c, { esAdmin: true, puedeEditar: true }), true);
  // El administrador de solo lectura ya no lo ve (el servidor anterior se lo entregaba).
  assert.equal(puedeDescargarOriginal(c, { esAdmin: true, puedeEditar: false }), false);
  assert.equal(puedeDescargarOriginal(c, { esAdmin: false, puedeEditar: true }), false);
  // Sin archivo guardado no hay nada que descargar.
  assert.equal(puedeDescargarOriginal({ id: 9, archivo_disponible_original: false, puede_descargar_original: true }, {}), false);
});

test('aplicación terminada bien: «Aplicada» en verde', () => {
  assert.deepEqual(etiquetaEstadoCarga(buscar(12), buscar), { texto: 'Aplicada', clase: 'badge-success' });
  assert.equal(etiquetaEstadoCarga(buscar(14), buscar).texto, 'Fallida');
  assert.equal(etiquetaEstadoCarga(buscar(17), buscar).texto, 'En proceso');
});

test('duración: la del servidor o la de los sellos; la última aplicación parecida', () => {
  assert.equal(duracionDeFila(buscar(12)), 1770);
  assert.equal(duracionDeFila(buscar(9)), 2400);
  assert.equal(duracionDeFila({ creado_at: '2026-11-20 20:00:00' }), null);
  assert.deepEqual(ultimaAplicacionParecida(filas, 'EPIDEMIOLOGIA'), { carga_id: 12, duracion_s: 1770 });
  assert.deepEqual(ultimaAplicacionParecida(filas, 'MAESTRO'), { carga_id: 9, duracion_s: 2400 });
  assert.equal(ultimaAplicacionParecida(filas, 'CIERRE_JORNADA'), null);
  assert.equal(textoDuracionEsperada({ carga_id: 12, duracion_s: 1770 }),
    'La última aplicación parecida (carga #12) tardó 30 minutos.');
  assert.equal(textoDuracionEsperada(null), 'Puede tardar varios minutos.');
});

const resumenEpi = {
  tipo: 'EPIDEMIOLOGIA',
  epi: {
    hallazgos_insertados: 0,
    ausentes: {
      hallazgos: 754, hallazgos_de_cierre: 12, personas: 3, jornadas_sin_archivo: 2,
      jornadas_suspendidas: 1, personas_suspendidas: 4,
      por_jornada: [{ jornada: 'EPI-001', fecha: '2026-07-14', empresa: 'Empresa A', hallazgos: 700, personas: 90 },
        { jornada: 'EPI-002', fecha: null, empresa: null, hallazgos: 54, personas: 10 }],
    },
    cambios_personas: {
      total: 1908, por_campo: { sexo: 0, grupo_etario: 8, departamento: 0, gremio: 1900, fecha_jornada: 0 },
      ejemplos: [{ jornada: 'EPI-003', campo: 'gremio', antes: 'Fines sin Lucro', despues: 'Organizaciones sin Fines de Lucro' }],
    },
    reconciliacion_digest: 'a'.repeat(64),
    archivo_mas_viejo: null,
    coherencia: { hallazgos_sin_persona_descartados: 0 },
  },
};

test('reconciliación: cifras, tablas y casilla obligatoria', () => {
  const r = reconciliacionDe(resumenEpi);
  assert.equal(r.hallazgos, 754);
  assert.equal(r.hallazgosDeCierre, 12);
  assert.equal(r.cambios, 1908);
  assert.equal(r.requiereConfirmacion, true);
  assert.equal(r.porJornada.length, 2);
  assert.equal(r.porJornada[1].empresa, '—');
  assert.deepEqual(r.porCampo.map((c) => [c.etiqueta, c.n]), [['Gremio', 1900], ['Grupo de edad', 8]]);
  assert.equal(r.ejemplos[0].etiqueta, 'Gremio');
  assert.equal(textoCasillaReconciliacion(r),
    'Entiendo que se quitarán 754 hallazgos que SIPRESALUD ya no reporta y se actualizarán 1,908 datos de personas (todo queda archivado)');
});

test('reconciliación con un solo hallazgo y sin cambios: singular y sin la segunda parte', () => {
  const r = reconciliacionDe({ epi: { ausentes: { hallazgos: 1 }, cambios_personas: { total: 0 } } });
  assert.equal(textoCasillaReconciliacion(r),
    'Entiendo que se quitarán 1 hallazgo que SIPRESALUD ya no reporta (todo queda archivado)');
});

test('hallazgos que vuelven a entrar: se cuentan, exigen la casilla y la casilla lo dice', () => {
  const r = reconciliacionDe({ epi: { ausentes: { hallazgos: 0, reinsertados: 12 }, cambios_personas: { total: 0 } } });
  assert.equal(r.reinsertados, 12);
  assert.equal(r.requiereConfirmacion, true);
  assert.equal(textoCasillaReconciliacion(r),
    'Entiendo que volverán a entrar 12 hallazgos que una carga anterior había quitado (todo queda archivado)');
  const r3 = reconciliacionDe({ epi: { ausentes: { hallazgos: 4, reinsertados: 1 }, cambios_personas: { total: 2 } } });
  assert.equal(textoCasillaReconciliacion(r3),
    'Entiendo que se quitarán 4 hallazgos que SIPRESALUD ya no reporta, se actualizarán 2 datos de personas '
    + 'y volverá a entrar 1 hallazgo que una carga anterior había quitado (todo queda archivado)');
  // Servidor sin el campo: cero, como antes.
  assert.equal(reconciliacionDe(resumenEpi).reinsertados, 0);
});

test('sin nada que reconciliar no se exige la casilla', () => {
  const r = reconciliacionDe({ epi: { ausentes: { hallazgos: 0, hallazgos_de_cierre: 5 }, cambios_personas: { total: 0 } } });
  assert.equal(r.requiereConfirmacion, false);
  assert.equal(textoCasillaReconciliacion(r), '');
});

test('servidor anterior o carga sin epidemiología: no hay reconciliación', () => {
  assert.equal(reconciliacionDe(null), null);
  assert.equal(reconciliacionDe({ epi: { hallazgos_insertados: 10 } }), null);
  assert.equal(reconciliacionDe({ cierre: { totales: { personas: 3 } } }), null);
});

test('el resumen de una carga completa (capas epi + operativo) también se lee', () => {
  const r = reconciliacionDe({ epi: resumenEpi.epi, operativo: { jornadas_nuevas: 2 } });
  assert.equal(r.hallazgos, 754);
});

test('la huella del servidor no aparece en el detalle técnico', () => {
  const extras = extrasResumen(resumenEpi).map((x) => x.clave);
  assert.ok(!extras.includes('reconciliacion_digest'));
});

// ── Archivo ya cargado y superado, ausentes desproporcionados, departamentos ──
// Un sello de este año, a mediodía de Guatemala (18:00 UTC): sale «15/06».
const ANIO = new Date().getUTCFullYear();
const selloJunio = `${ANIO}-06-15 18:00:00`;

test('archivo ya cargado y superado: aviso fuerte y la casilla lo incluye', () => {
  const r = reconciliacionDe({ epi: {
    ausentes: { hallazgos: 3, hallazgos_en_base: 900 },
    cambios_personas: { total: 2 },
    reconciliacion_digest: 'b'.repeat(64),
    ya_cargado: { lote: 4, fecha: selloJunio, lotes_posteriores: 3 },
  } });
  assert.deepEqual(r.yaCargado, { lote: 4, fecha: selloJunio, lotesPosteriores: 3 });
  assert.equal(textoYaCargado(r.yaCargado),
    'Este archivo ya se cargó el 15/06 y después entraron 3 cargas: aplicarlo de nuevo puede deshacer correcciones posteriores.');
  assert.equal(textoYaCargado({ ...r.yaCargado, lotesPosteriores: 1 }),
    'Este archivo ya se cargó el 15/06 y después entró 1 carga: aplicarlo de nuevo puede deshacer correcciones posteriores.');
  assert.match(textoYaCargado(r.yaCargado, { aplicado: true }), /^Este archivo ya se había cargado el 15\/06 y después habían entrado 3 cargas/);
  assert.equal(textoCasillaReconciliacion(r),
    'Entiendo que este archivo ya se cargó el 15/06 y después entraron 3 cargas, que aplicarlo de '
    + 'nuevo puede deshacer correcciones posteriores, y que se quitarán 3 hallazgos que SIPRESALUD '
    + 'ya no reporta y se actualizarán 2 datos de personas (todo queda archivado)');
  assert.equal(r.desproporcionado, false);
});

test('archivo ya cargado sin nada que reconciliar: hay aviso pero no casilla', () => {
  const r = reconciliacionDe({ epi: { status: 'NOOP', ya_cargado: { lote: 4, fecha: selloJunio, lotes_posteriores: 2 } } });
  assert.ok(r && r.yaCargado);
  assert.equal(r.requiereConfirmacion, false);
  assert.equal(textoCasillaReconciliacion(r), '');
});

test('servidor anterior sin ya_cargado ni desproporcionado: nada cambia', () => {
  const r = reconciliacionDe({ epi: { ausentes: { hallazgos: 1 }, cambios_personas: { total: 0 } } });
  assert.equal(r.yaCargado, null);
  assert.equal(r.desproporcionado, false);
  assert.equal(r.hallazgosEnBase, null);
  assert.equal(textoYaCargado(null), '');
  assert.equal(reconciliacionDe({ epi: { ya_cargado: { lote: 4, lotes_posteriores: 0 } } }), null);
});

test('ausentes desproporcionados: se marcan con la proporción a la vista', () => {
  const r = reconciliacionDe({ epi: {
    ausentes: { hallazgos: 4, hallazgos_en_base: 27, desproporcionado: true },
    cambios_personas: { total: 0 },
  } });
  assert.equal(r.desproporcionado, true);
  assert.equal(textoProporcionAusentes(r),
    '4 de los 27 hallazgos que esas personas tienen en la base (14.8%)');
  assert.equal(textoProporcionAusentes({ ...r, hallazgosEnBase: null }), '4 hallazgos');
});

test('departamento fuera de los 22: etiqueta y lista en español', () => {
  assert.equal(etiquetaDeClave('departamento_no_reconocido'),
    'Personas con un departamento que no es de los 22 del país (quedó vacío)');
  const listas = listasResumen({ epi: { departamentos_no_reconocidos: [{ nombre: 'Ciudad de Guatemala', filas: 2 }] } });
  assert.equal(listas.length, 1);
  assert.equal(listas[0].etiqueta, 'Departamentos que no son de los 22 del país');
  assert.deepEqual(listas[0].elementos, ['Ciudad de Guatemala (2 filas)']);
});
