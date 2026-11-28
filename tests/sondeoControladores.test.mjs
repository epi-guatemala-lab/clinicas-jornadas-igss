// Controladores del sondeo: el historial de cargas y el detalle de una carga.
// Con un reloj de mentira (los temporizadores se disparan a mano) y promesas
// que se resuelven cuando la prueba quiere, para reproducir respuestas que
// llegan tarde.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_HISTORIAL_SESION, REFRESCO_EN_CURSO_MS, crearHistorialVivo } from '../src/utils/historialVivo.js';
import { crearSeguimientoCarga } from '../src/utils/seguimientoCarga.js';

function reloj() {
  const pendientes = new Map();
  let n = 0;
  return {
    pendientes,
    programar: (fn, ms) => { n += 1; pendientes.set(n, { fn, ms }); return n; },
    cancelar: (id) => { pendientes.delete(id); },
    /** Dispara el único temporizador pendiente (falla si hay cero o más de uno). */
    disparar() {
      assert.equal(pendientes.size, 1, `debería haber un solo temporizador y hay ${pendientes.size}`);
      const [[id, t]] = [...pendientes];
      pendientes.delete(id);
      t.fn();
      return t.ms;
    },
  };
}
function diferida() {
  let resolver;
  let rechazar;
  const promesa = new Promise((res, rej) => { resolver = res; rechazar = rej; });
  return { promesa, resolver, rechazar };
}
const tic = () => new Promise((r) => setImmediate(r));
const err = (status) => (status == null ? { code: 'ERR_NETWORK' } : { response: { status } });

// ── Historial ──────────────────────────────────────────────────────────
function historial(respuestas) {
  const r = reloj();
  const llamadas = [];
  const cambios = [];
  let vencida = 0;
  const ctl = crearHistorialVivo({
    listar: (cfg) => { llamadas.push(cfg); return respuestas.shift()(); },
    alCambiar: (p) => cambios.push(p),
    alSesionVencida: () => { vencida += 1; },
    describir: () => ({ titulo: 'Sin conexión', sugerencia: '' }),
    programar: r.programar,
    cancelar: r.cancelar,
  });
  return { ctl, r, llamadas, cambios, vencidas: () => vencida };
}
const enCurso = [{ id: 17, estado: 'EN_PROCESO' }, { id: 16, estado: 'OK' }];

test('historial: la consulta va marcada para que un 401 no recargue la página', async () => {
  const h = historial([async () => enCurso]);
  h.ctl.recargar();
  await tic();
  assert.deepEqual(h.llamadas, [{ sinRedirigir401: true }]);
  // Con una fila en curso, vuelve a preguntar en 5 s.
  assert.equal([...h.r.pendientes.values()][0].ms, REFRESCO_EN_CURSO_MS);
});

test('historial: ante un 401 se detiene y avisa la sesión vencida, aunque haya cargas en curso', async () => {
  const h = historial([async () => enCurso, async () => { throw err(401); }]);
  h.ctl.recargar();
  await tic();
  h.r.disparar();               // el refresco de los 5 s
  await tic();
  assert.equal(h.vencidas(), 1);
  assert.equal(h.r.pendientes.size, 0, 'no debe quedar ningún refresco programado');
  assert.deepEqual(h.cambios.at(-1), { error: ERROR_HISTORIAL_SESION, reintentando: false, cargando: false });
  assert.equal(h.llamadas.length, 2);
});

test('historial: un corte de red con una carga en curso se reintenta con espera creciente', async () => {
  const h = historial([async () => enCurso, async () => { throw err(null); }, async () => { throw err(503); }]);
  h.ctl.recargar();
  await tic();
  h.r.disparar();
  await tic();
  assert.equal([...h.r.pendientes.values()][0].ms, 2000);
  h.r.disparar();
  await tic();
  assert.equal([...h.r.pendientes.values()][0].ms, 4000);
  assert.equal(h.vencidas(), 0);
});

test('historial: una respuesta vieja no pisa a la nueva ni deja un segundo temporizador', async () => {
  const vieja = diferida();
  const h = historial([() => vieja.promesa, async () => [{ id: 18, estado: 'EN_COLA' }]]);
  h.ctl.recargar();             // en vuelo
  h.ctl.recargar();             // la pantalla avisa que creó una carga
  await tic();
  vieja.resolver(enCurso);      // llega tarde
  await tic();
  const filas = h.cambios.filter((c) => c.filas).map((c) => c.filas.map((f) => f.id));
  assert.deepEqual(filas, [[18]]);
  assert.equal(h.r.pendientes.size, 1);
});

test('historial: al desmontar, lo que estaba en vuelo ya no programa nada', async () => {
  const vuelo = diferida();
  const h = historial([() => vuelo.promesa]);
  h.ctl.recargar();
  h.ctl.detener();
  vuelo.resolver(enCurso);
  await tic();
  assert.equal(h.r.pendientes.size, 0);
  assert.equal(h.cambios.some((c) => c.filas), false);
});

// ── Detalle de una carga ───────────────────────────────────────────────
function seguimiento(respuestas) {
  const r = reloj();
  const llamadas = [];
  const cambios = [];
  let vencida = 0;
  const ctl = crearSeguimientoCarga({
    obtener: (id, cfg) => { llamadas.push({ id, cfg }); return respuestas.shift()(); },
    alCambiar: (p) => cambios.push(p),
    alSesionVencida: () => { vencida += 1; },
    programar: r.programar,
    cancelar: r.cancelar,
  });
  return { ctl, r, llamadas, cambios, vencidas: () => vencida };
}
const proceso = (id, progreso) => ({ id, estado: 'EN_PROCESO', progreso });

test('detalle: con StrictMode (montar, desmontar, montar) queda UNA sola cadena de sondeo', async () => {
  const a = diferida();
  const b = diferida();
  const s = seguimiento([() => a.promesa, () => b.promesa, async () => proceso(17, 30)]);
  s.ctl.seguir(17);             // primera corrida del efecto
  s.ctl.detener();              // limpieza de StrictMode
  s.ctl.seguir(17);             // segunda corrida
  a.resolver(proceso(17, 10));  // la respuesta de la primera corrida llega tarde
  await tic();
  assert.equal(s.r.pendientes.size, 0, 'la respuesta vieja no puede programar nada');
  b.resolver(proceso(17, 20));
  await tic();
  assert.equal(s.r.pendientes.size, 1);
  s.r.disparar();
  await tic();
  assert.equal(s.r.pendientes.size, 1);
  assert.equal(s.llamadas.length, 3);
  // Solo se mostraron las respuestas vigentes.
  assert.deepEqual(s.cambios.filter((c) => c.carga).map((c) => c.carga.progreso), [20, 30]);
});

test('detalle: «Reintentar» con una consulta en vuelo no deja dos cadenas', async () => {
  const a = diferida();
  const b = diferida();
  const s = seguimiento([() => a.promesa, () => b.promesa]);
  s.ctl.seguir(17);
  s.ctl.refrescar();
  b.resolver(proceso(17, 50));
  await tic();
  a.resolver(proceso(17, 40));  // la anterior llega después
  await tic();
  assert.equal(s.r.pendientes.size, 1);
  assert.deepEqual(s.cambios.filter((c) => c.carga).map((c) => c.carga.progreso), [50]);
});

test('detalle: «Reintentar» con un temporizador pendiente lo cancela (no queda huérfano)', async () => {
  const s = seguimiento([async () => proceso(17, 10), async () => proceso(17, 20)]);
  s.ctl.seguir(17);
  await tic();
  assert.equal(s.r.pendientes.size, 1);
  s.ctl.refrescar();
  assert.equal(s.r.pendientes.size, 0);
  await tic();
  assert.equal(s.r.pendientes.size, 1);
});

test('detalle: se detiene al llegar a un estado final', async () => {
  const s = seguimiento([async () => ({ id: 17, estado: 'OK' })]);
  s.ctl.seguir(17);
  await tic();
  assert.equal(s.r.pendientes.size, 0);
  assert.equal(s.cambios.at(-1).sondeando, false);
});

test('detalle: un 401 se detiene, avisa la sesión vencida y la consulta iba marcada', async () => {
  const s = seguimiento([async () => { throw err(401); }]);
  s.ctl.seguir(17);
  await tic();
  assert.deepEqual(s.llamadas, [{ id: 17, cfg: { sinRedirigir401: true } }]);
  assert.equal(s.vencidas(), 1);
  assert.equal(s.r.pendientes.size, 0);
  assert.equal(s.cambios.at(-1).sesionVencida, true);
});

test('detalle: un corte de red nunca lo detiene; espera 2, 4… segundos y avisa «reconectando»', async () => {
  const s = seguimiento([async () => { throw err(null); }, async () => { throw err(502); }, async () => proceso(17, 5)]);
  s.ctl.seguir(17);
  await tic();
  assert.equal(s.cambios.at(-1).reconectando, true);
  assert.equal(s.r.disparar(), 2000);
  await tic();
  assert.equal(s.r.disparar(), 4000);
  await tic();
  assert.equal(s.cambios.at(-1).reconectando, false);
  assert.equal(s.r.pendientes.size, 1);
});

test('detalle: cambiar de carga suelta la anterior', async () => {
  const a = diferida();
  const s = seguimiento([() => a.promesa, async () => proceso(18, 1)]);
  s.ctl.seguir(17);
  s.ctl.seguir(18);
  a.resolver(proceso(17, 90));
  await tic();
  assert.deepEqual(s.cambios.filter((c) => c.carga).map((c) => c.carga.id), [18]);
  assert.equal(s.r.pendientes.size, 1);
});
