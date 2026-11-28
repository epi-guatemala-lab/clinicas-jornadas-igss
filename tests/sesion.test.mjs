// Sesión vencida: qué hace el interceptor ante un 401, antes y después del
// aviso global. El caso que hay que impedir: el aviso dice «copiá aparte lo
// que estés escribiendo», la persona toca «Guardar», y el 401 de ese guardado
// recarga la página hacia /login y se pierde el formulario.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError } from 'axios';
import {
  alCambiarSesion, atender401, marcarSesionVencida, olvidarSesionVencida, sesionVencidaMarcada,
} from '../src/api/sesion.js';
import { describirError } from '../src/utils/apiError.js';

function almacen() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}
function ventanaFalsa(pathname = '/personal', search = '?q=ana', hash = '') {
  const ventana = {
    localStorage: almacen(),
    sessionStorage: almacen(),
    location: { pathname, search, hash, href: `http://portal${pathname}${search}${hash}` },
  };
  ventana.localStorage.setItem('jornadas_token', 'tok');
  ventana.localStorage.setItem('jornadas_user', '{}');
  return ventana;
}
const error401 = (cfg = {}) => ({
  config: { method: 'get', url: '/api/x', ...cfg },
  response: { status: 401, data: { detail: 'Token inválido o expirado' } },
});

beforeEach(() => { olvidarSesionVencida(); });

test('sin aviso previo, el 401 de una acción vuelve a /login recordando dónde estaba', () => {
  const ventana = ventanaFalsa();
  const r = atender401(error401({ method: 'post', url: '/api/personal' }), { ventana, base: '' });
  assert.equal(r, 'a-login');
  assert.equal(ventana.location.href, '/login');
  assert.equal(ventana.sessionStorage.getItem('post_login'), '/personal?q=ana');
  assert.equal(ventana.localStorage.getItem('jornadas_token'), null);
});

test('una consulta en segundo plano no recarga: anota que la sesión venció', () => {
  const ventana = ventanaFalsa();
  const err = error401({ sinRedirigir401: true });
  const r = atender401(err, { ventana, base: '' });
  assert.equal(r, 'segundo-plano');
  assert.equal(sesionVencidaMarcada(), true);
  assert.equal(err.sesionVencida, true);
  assert.equal(describirError(err, 'leer los tamizajes').detalle, 'No se pudo traer esta información.');
  assert.equal(ventana.location.href, 'http://portal/personal?q=ana');
  assert.equal(ventana.localStorage.getItem('jornadas_token'), 'tok');
});

test('con el aviso ya dado, el «Guardar» que rebota NO recarga y dice que no se guardó', () => {
  const ventana = ventanaFalsa();
  marcarSesionVencida();
  const err = error401({ method: 'post', url: '/api/personal' });
  const r = atender401(err, { ventana, base: '' });
  assert.equal(r, 'sin-recargar');
  // La página no se movió: el formulario sigue ahí.
  assert.equal(ventana.location.href, 'http://portal/personal?q=ana');
  assert.equal(ventana.sessionStorage.getItem('post_login'), null);
  assert.equal(err.sesionVencida, true);
  // Las pantallas que muestran `detail` tal cual también lo dicen bien.
  assert.match(err.response.data.detail, /sesión venció/);
  assert.match(err.response.data.detail, /no se guardó/);
  assert.match(err.response.data.detail, /Volver a entrar/);
  assert.doesNotMatch(err.response.data.detail, /Token|401/);
  // Y las que usan describirError.
  const d = describirError(err, 'guardar la ficha');
  assert.equal(d.titulo, 'Tu sesión venció');
  assert.equal(d.detalle, 'Este cambio no se guardó.');
  assert.match(d.sugerencia, /Copiá aparte/);
  assert.match(d.sugerencia, /Volver a entrar/);
});

test('con el aviso ya dado, una lectura que rebota dice que no se pudo traer (no «no se guardó»)', () => {
  const ventana = ventanaFalsa();
  marcarSesionVencida();
  const err = error401({ method: 'get', url: '/api/jornadas/5' });
  assert.equal(atender401(err, { ventana, base: '' }), 'sin-recargar');
  assert.match(err.response.data.detail, /no se pudo traer/);
  assert.equal(describirError(err, 'abrir la jornada').detalle, 'No se pudo traer esta información.');
});

test('el 401 del login (contraseña incorrecta) nunca se disfraza de sesión vencida', () => {
  const ventana = ventanaFalsa('/login', '');
  marcarSesionVencida();
  const err = error401({ method: 'post', url: '/api/auth/login' });
  atender401(err, { ventana, base: '' });
  assert.equal(err.sesionVencida, undefined);
  assert.equal(err.response.data.detail, 'Token inválido o expirado');
  assert.equal(ventana.location.href, 'http://portal/login');
});

test('al volver a entrar se olvida el aviso y el 401 vuelve a llevar a /login', () => {
  const vistos = [];
  const quitar = alCambiarSesion((v) => vistos.push(v));
  marcarSesionVencida();
  marcarSesionVencida();       // no se repite el aviso
  olvidarSesionVencida();
  quitar();
  assert.deepEqual(vistos, [true, false]);
  const ventana = ventanaFalsa('/clinicas/jornadas', '', '#x');
  assert.equal(atender401(error401({ method: 'put' }), { ventana, base: '/clinicas' }), 'a-login');
  assert.equal(ventana.location.href, '/clinicas/login');
  assert.equal(ventana.sessionStorage.getItem('post_login'), '/jornadas#x');
});

test('otro error que no es 401 no se toca', () => {
  const ventana = ventanaFalsa();
  marcarSesionVencida();
  const err = { config: {}, response: { status: 503, data: { detail: 'ocupado' } } };
  assert.equal(atender401(err, { ventana, base: '' }), null);
  assert.equal(err.response.data.detail, 'ocupado');
});

// El cableado real: el interceptor de api/client.js con una respuesta 401
// simulada (sin red). Es el escenario que encontró la revisión: el historial
// de cargas (sin marca) recargaba la página.
test('cliente real: tras un 401 de fondo, el 401 de una acción no navega', async () => {
  const ventana = ventanaFalsa('/cargas', '');
  // Se guardan los descriptores sin leer el valor: el `localStorage` de Node
  // avisa por consola con solo tocarlo.
  const anteriores = {
    window: Object.getOwnPropertyDescriptor(globalThis, 'window'),
    localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
  };
  Object.defineProperty(globalThis, 'window', { value: ventana, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: ventana.localStorage, configurable: true, writable: true });
  try {
    const { api } = await import('../src/api/client.js');
    // Un adaptador propio tiene que rechazar él mismo (axios no aplica
    // validateStatus por fuera de los suyos).
    const adapter = (config) => Promise.reject(new AxiosError(
      'Request failed with status code 401', 'ERR_BAD_REQUEST', config, {},
      { data: { detail: 'Token inválido o expirado' }, status: 401, statusText: 'Unauthorized', headers: {}, config },
    ));
    await assert.rejects(api.get('/api/cargas', { adapter, sinRedirigir401: true }));
    assert.equal(sesionVencidaMarcada(), true);
    assert.equal(ventana.location.href, 'http://portal/cargas');
    const e = await api.post('/api/personal', { nombre: 'x' }, { adapter }).catch((x) => x);
    assert.equal(e.sesionVencida, true);
    assert.equal(ventana.location.href, 'http://portal/cargas');
    assert.match(e.response.data.detail, /no se guardó/);
  } finally {
    for (const [k, d] of Object.entries(anteriores)) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  }
});
