// Rótulos del historial, reconciliación y duraciones de referencia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MODO_CARGA, duracionDeFila, etiquetaEstadoCarga, extrasResumen, reconciliacionDe,
  textoCasillaReconciliacion, textoDuracionEsperada, ultimaAplicacionParecida,
} from '../src/utils/carga.js';

const filas = [
  { id: 17, modo: 'APLICAR', estado: 'EN_PROCESO', tipo: 'EPIDEMIOLOGIA' },
  { id: 16, modo: 'PREVIEW', estado: 'OK', tipo: 'EPIDEMIOLOGIA', aplicada_en: 17 },
  { id: 15, modo: 'PREVIEW', estado: 'OK', tipo: 'EPIDEMIOLOGIA' },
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
