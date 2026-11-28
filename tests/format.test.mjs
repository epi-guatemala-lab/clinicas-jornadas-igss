// Horas en Guatemala y duraciones honestas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtDiaMes, fmtDuracion, fmtHora, fmtMomento, msDeSello } from '../src/utils/format.js';

test('los sellos de SQLite son UTC aunque no lo digan', () => {
  assert.equal(msDeSello('2026-11-27 21:36:08'), Date.UTC(2026, 10, 27, 21, 36, 8));
  assert.equal(msDeSello('2026-11-27T21:36:08Z'), Date.UTC(2026, 10, 27, 21, 36, 8));
  assert.equal(msDeSello('2026-11-27T15:36:08-06:00'), Date.UTC(2026, 10, 27, 21, 36, 8));
  assert.equal(msDeSello(''), null);
  assert.equal(msDeSello('no es fecha'), null);
});

test('hora de Guatemala', () => {
  assert.equal(fmtHora('2026-11-27 21:36:08'), '15:36');
  assert.equal(fmtHora('2026-11-28 05:10:00'), '23:10');
  assert.equal(fmtHora(null), '—');
});

test('«a las» si es hoy; con fecha si no', () => {
  const ahora = Date.UTC(2026, 10, 27, 23, 0, 0);   // 17:00 GT del 27
  assert.equal(fmtMomento('2026-11-27 22:05:41', ahora), 'a las 16:05');
  assert.equal(fmtMomento('2026-11-26 22:05:41', ahora), 'el 26/11/2026 a las 16:05');
});

test('duraciones sin «segundos»', () => {
  assert.equal(fmtDuracion(12), 'menos de un minuto');
  assert.equal(fmtDuracion(65), '1 minuto');
  assert.equal(fmtDuracion(1770), '30 minutos');
  assert.equal(fmtDuracion(3600), '1 hora');
  assert.equal(fmtDuracion(4300), '1 hora y 12 min');
  assert.equal(fmtDuracion(-1), '');
  for (const s of [0, 5, 59, 60, 600, 7200]) assert.doesNotMatch(fmtDuracion(s), /segundo/);
});

test('día y mes en hora de Guatemala; con año si no es de este año', () => {
  const ahora = Date.UTC(2026, 10, 28, 18, 0);
  assert.equal(fmtDiaMes('2026-11-12 15:00:00', ahora), '12/11');
  // 02:00 UTC del 28 es todavía el 27 en Guatemala.
  assert.equal(fmtDiaMes('2026-11-28 02:00:00', ahora), '27/11');
  assert.equal(fmtDiaMes('2025-11-12 15:00:00', ahora), '12/11/2025');
  assert.equal(fmtDiaMes(null, ahora), '');
  assert.equal(fmtDiaMes('no es fecha', ahora), '');
});
