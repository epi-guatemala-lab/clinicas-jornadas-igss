// Máquina de estados del sondeo: cuándo se reintenta, cuánto se espera y
// cuándo se deja de preguntar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clasificarErrorSondeo, esFinal, esperaReconexion, estaEnCurso,
} from '../src/utils/sondeo.js';

const err = (status) => (status == null ? { code: 'ERR_NETWORK' } : { response: { status } });

test('la espera crece de 2 a 30 s y no pasa del tope', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 20].map(esperaReconexion),
    [2000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
});

test('un corte de red o un 5xx nunca es definitivo', () => {
  assert.equal(clasificarErrorSondeo(err(null)), 'transitorio');
  assert.equal(clasificarErrorSondeo(err(500)), 'transitorio');
  assert.equal(clasificarErrorSondeo(err(502)), 'transitorio');
  assert.equal(clasificarErrorSondeo(err(503)), 'transitorio');
  assert.equal(clasificarErrorSondeo(err(408)), 'transitorio');
  assert.equal(clasificarErrorSondeo(err(429)), 'transitorio');
});

test('401 es sesión vencida; 403 y 404 son definitivos', () => {
  assert.equal(clasificarErrorSondeo(err(401)), 'sesion');
  assert.equal(clasificarErrorSondeo(err(403)), 'definitivo');
  assert.equal(clasificarErrorSondeo(err(404)), 'definitivo');
});

test('estados finales y en curso', () => {
  assert.ok(esFinal('OK') && esFinal('BLOQUEADA') && esFinal('FALLIDA'));
  assert.ok(!esFinal('EN_PROCESO') && !esFinal('EN_COLA'));
  assert.ok(estaEnCurso('EN_COLA') && estaEnCurso('EN_PROCESO'));
  assert.ok(!estaEnCurso('OK'));
});

test('veinte fallos seguidos no detienen el sondeo: siguen siendo transitorios', () => {
  // Simula el bucle de useCargaJob: el único modo de salir es una respuesta
  // definitiva, nunca la cantidad de fallos.
  let fallos = 0;
  let detenido = false;
  for (let i = 0; i < 20; i += 1) {
    const clase = clasificarErrorSondeo(err(null));
    if (clase !== 'transitorio') { detenido = true; break; }
    fallos += 1;
  }
  assert.equal(detenido, false);
  assert.equal(esperaReconexion(fallos), 30000);
});
