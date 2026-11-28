// Escala del mapa de Epidemiología (cuantiles por departamento).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choroScale } from '../src/utils/geo.js';

const T = { status: { neutral: '#64748B' } };
const RAMP = ['#FFEDA0', '#FEB24C', '#FD8D3C', '#F03B20', '#BD0026'];
const rangos = (s) => s.legend.filter((l) => l.label !== 'Sin dato');

test('un mes con pocos departamentos: la leyenda no repite tramos ni deja tramos vacíos', () => {
  // Julio de 2026 en la base real: 5 departamentos con dato. Antes salía
  // «90–90%» dos veces (y React avisaba de dos hijos con la misma clave).
  const jul = [77.8, 88.1, 89.5, 90.1, 94.6];
  const s = choroScale(jul, T);
  const etiquetas = s.legend.map((l) => l.label);
  assert.equal(new Set(etiquetas).size, etiquetas.length, etiquetas.join(' | '));
  // Cada color de la leyenda lo usa al menos un departamento.
  const usados = new Set(jul.map((v) => s.colorFor(v)));
  for (const l of rangos(s)) assert.ok(usados.has(l.color), `${l.label} sin departamento`);
  // Junio: 3 departamentos.
  const jun = [65, 86.1, 87.1];
  const s2 = choroScale(jun, T);
  const usados2 = new Set(jun.map((v) => s2.colorFor(v)));
  assert.equal(rangos(s2).length, usados2.size);
  assert.equal(new Set(s2.legend.map((l) => l.label)).size, s2.legend.length);
  // El tramo que solo tiene el valor más bajo se lee «65%», no «65.0–65.0%».
  assert.ok(s2.legend.some((l) => l.label === '65%'), s2.legend.map((l) => l.label).join(' | '));
  assert.ok(s.legend.some((l) => l.label === '89.5–90.1%'), etiquetas.join(' | '));
});

test('con muchos departamentos distintos siguen los cinco tramos de siempre', () => {
  const vals = Array.from({ length: 22 }, (_, i) => 50 + i * 2);
  const s = choroScale(vals, T);
  assert.deepEqual(rangos(s).map((l) => l.color), [...RAMP].reverse());
  assert.equal(s.colorFor(vals[0]), RAMP[0]);
  assert.equal(s.colorFor(vals[21]), RAMP[4]);
  assert.equal(s.colorFor(null), '#64748B');
});

test('todos iguales o uno solo: un tramo y «Sin dato»', () => {
  const s = choroScale([80, 80, 80], T);
  assert.equal(rangos(s).length, 1);
  assert.equal(s.colorFor(80), RAMP[4]);
  assert.equal(choroScale([71], T).legend.length, 2);
});
