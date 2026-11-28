// Lectura de /api/cargas/estado y redacción de la franja global.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SONDEO_ACTIVO_MS, SONDEO_REPOSO_MS, agregarCerrada, anuncioDeFase, avisoCarrilOcupado,
  claveFranja, franjaActiva, franjaFinal, hayVersionNueva, intervaloSondeo, mismoEstado,
  normalizarEstado, notaEpidemiologia, piezasDeAvance, textoEscrituras,
} from '../src/utils/estadoCarga.js';

// 27-nov-2026, 15:40 hora de Guatemala (21:40 UTC).
const AHORA = Date.UTC(2026, 10, 27, 21, 40, 0);

const activa = (extra = {}) => normalizarEstado({
  activa: true, carga_id: 17, modo: 'APLICAR', tipo: 'EPIDEMIOLOGIA', etapa: 'Escribiendo en la base',
  progreso: 45, iniciado_at: '2026-11-27 21:36:08', transcurrido_s: 240, estimado_s: 1800,
  sin_avance_s: 5, estancada: false, bloquea_escrituras: true, api_version: 2, ultima: null, ...extra,
});

// Todo texto que ve la persona: ni «segundos» ni nombres internos.
function textos(f) {
  if (!f) return '';
  return [f.titulo, f.detalle, f.escrituras, ...(f.piezas || [])].filter(Boolean).join(' | ');
}

test('servidor anterior: activa sin bloquea_escrituras se toma como que SÍ bloquea', () => {
  const e = normalizarEstado({ activa: true, carga_id: 16, modo: 'PREVIEW', etapa: 'Leyendo', progreso: 10, mensaje: 'x' });
  assert.equal(e.bloquea_escrituras, true);
  assert.equal(e.conoce_bloqueo, false);
  assert.equal(e.tipo, null);
  assert.equal(e.trae_ultima, false);
  assert.equal(e.estancada, false);
});

test('respuesta vacía o rota: no hay carga activa', () => {
  for (const raw of [null, undefined, 'hola', 3, {}]) {
    const e = normalizarEstado(raw);
    assert.equal(e.activa, false);
    assert.equal(e.bloquea_escrituras, false);
  }
});

test('progreso fuera de rango se acota y un tipo desconocido se ignora', () => {
  const e = normalizarEstado({ activa: true, carga_id: 1, progreso: 250, tipo: 'OTRA_COSA' });
  assert.equal(e.progreso, 100);
  assert.equal(e.tipo, null);
});

test('intervalos: 20 s en reposo, 5 s con aplicación o cierre, pausa con la pestaña oculta', () => {
  assert.equal(intervaloSondeo(normalizarEstado({ activa: false })), SONDEO_REPOSO_MS);
  assert.equal(intervaloSondeo(activa()), SONDEO_ACTIVO_MS);
  assert.equal(intervaloSondeo(activa({ modo: 'PREVIEW', tipo: 'CIERRE_JORNADA' })), SONDEO_ACTIVO_MS);
  assert.equal(intervaloSondeo(activa({ modo: 'PREVIEW' })), SONDEO_REPOSO_MS);
  assert.equal(intervaloSondeo(activa({ modo: 'PREVIEW' }), { rapido: true }), SONDEO_ACTIVO_MS);
  assert.equal(intervaloSondeo(activa(), { visible: false }), null);
});

test('versión nueva del portal solo si el servidor anuncia una MAYOR', () => {
  assert.equal(hayVersionNueva(null), false);
  assert.equal(hayVersionNueva(undefined), false);
  assert.equal(hayVersionNueva(2), false);
  assert.equal(hayVersionNueva('2'), false);
  assert.equal(hayVersionNueva(1), false);
  assert.equal(hayVersionNueva(3), true);
  assert.equal(hayVersionNueva('2026.12'), true);
});

test('franja activa para admin: tipo, número, etapa, %, inicio y fin estimado', () => {
  const f = franjaActiva(activa(), { esAdmin: true, ahoraMs: AHORA });
  assert.equal(f.titulo, 'Se está aplicando la carga #17 (datos epidemiológicos)');
  assert.deepEqual(f.piezas, [
    'Escribiendo en la base · 45%',
    'empezó a las 15:36',
    'termina cerca de las 16:06',
  ]);
  assert.match(f.escrituras, /no acepta cambios/);
  assert.equal(f.tono, 'warning');
  assert.doesNotMatch(textos(f), /segundo/i);
});

test('pasada la estimación dice que está tardando más de lo habitual', () => {
  const f = franjaActiva(activa({ transcurrido_s: 2400 }), { esAdmin: true, ahoraMs: AHORA });
  assert.ok(f.piezas.includes('está tardando más de lo habitual'));
});

test('carga trabada: dice desde cuándo y que se avise al equipo técnico', () => {
  const f = franjaActiva(activa({ estancada: true, sin_avance_s: 600 }), { esAdmin: false, ahoraMs: AHORA });
  assert.ok(f.piezas.some((p) => p === 'no avanza desde hace 10 minutos: avisá al equipo técnico'));
  assert.equal(f.tono, 'danger');
});

test('sin estimación no se inventa un fin', () => {
  const f = franjaActiva(activa({ estimado_s: null }), { esAdmin: true, ahoraMs: AHORA });
  assert.equal(f.piezas.length, 2);
});

test('previsualización que no bloquea: no se le anuncia a quien no es admin', () => {
  const e = activa({ modo: 'PREVIEW', bloquea_escrituras: false });
  assert.equal(franjaActiva(e, { esAdmin: false, ahoraMs: AHORA }), null);
  const a = franjaActiva(e, { esAdmin: true, ahoraMs: AHORA });
  assert.match(a.titulo, /^Se está previsualizando la carga #17/);
  assert.match(a.escrituras, /copia/);
});

test('previsualización que SÍ bloquea (servidor anterior): se avisa sin hablar de previsualización', () => {
  const e = normalizarEstado({ activa: true, carga_id: 16, modo: 'PREVIEW', etapa: 'Leyendo', progreso: 10 });
  const f = franjaActiva(e, { esAdmin: false, ahoraMs: AHORA });
  assert.ok(f);
  assert.doesNotMatch(textos(f), /previsualiz/i);
  assert.match(f.escrituras, /no acepta cambios/);
  // Sin etapas internas para quien no es admin.
  assert.ok(!f.piezas.some((p) => p.includes('Leyendo')));
});

test('quien no es admin ve la aplicación en curso, sin mencionar la pantalla de carga', () => {
  const f = franjaActiva(activa(), { esAdmin: false, ahoraMs: AHORA });
  assert.match(f.titulo, /Se están actualizando los datos del portal \(carga #17\)/);
  assert.equal(f.ofreceIrACargas, false);
  assert.doesNotMatch(textos(f), /Carga de datos/);
});

test('final: aplicada con cambios ofrece «Actualizar datos»', () => {
  const u = normalizarEstado({ activa: false, ultima: {
    carga_id: 17, tipo: 'EPIDEMIOLOGIA', modo: 'APLICAR', estado: 'OK', aplicado: true,
    cambio_datos: true, finalizado_at: '2026-11-27 22:05:41' } }).ultima;
  const f = franjaFinal(u, { carga_id: 17 }, { esAdmin: false, ahoraMs: AHORA + 3600e3 });
  assert.equal(f.titulo, 'La carga #17 (datos epidemiológicos) terminó a las 16:05');
  assert.equal(f.ofreceActualizar, true);
});

test('final: interrumpida dice que no se guardó nada (solo admin)', () => {
  const u = { carga_id: 18, tipo: 'MAESTRO', modo: 'APLICAR', estado: 'FALLIDA', aplicado: false,
    cambio_datos: false, finalizado_at: '2026-11-27 22:05:41' };
  const f = franjaFinal(u, null, { esAdmin: true, ahoraMs: AHORA + 3600e3 });
  assert.match(f.titulo, /se interrumpió a las 16:05: no se guardó nada$/);
  assert.equal(f.ofreceActualizar, false);
  assert.equal(franjaFinal(u, null, { esAdmin: false }), null);
});

test('final: aplicada sin cambios no ofrece actualizar', () => {
  const u = { carga_id: 19, tipo: 'EPIDEMIOLOGIA', modo: 'APLICAR', estado: 'OK', aplicado: true, cambio_datos: false };
  const f = franjaFinal(u, null, { esAdmin: true });
  assert.match(f.titulo, /se aplicó/);
  assert.equal(f.ofreceActualizar, false);
});

test('final de una previsualización: solo admin, y dice que todavía no se aplicó', () => {
  const u = { carga_id: 16, tipo: 'EPIDEMIOLOGIA', modo: 'PREVIEW', estado: 'OK', aplicado: null };
  assert.equal(franjaFinal(u, null, { esAdmin: false }), null);
  const f = franjaFinal(u, null, { esAdmin: true });
  assert.match(f.titulo, /La previsualización #16 terminó/);
  assert.match(f.detalle, /Todavía no se aplicó/);
});

test('servidor anterior (sin «ultima»): solo se dice que terminó, sin inventar el desenlace', () => {
  const f = franjaFinal(null, { carga_id: 17, modo: 'APLICAR', tipo: null }, { esAdmin: true });
  assert.equal(f.titulo, 'La carga #17 terminó');
  assert.doesNotMatch(textos(f), /se aplicó|interrumpió/);
  assert.equal(f.ofreceActualizar, true);
});

test('nota de Epidemiología solo con una APLICACIÓN en curso', () => {
  assert.match(notaEpidemiologia(activa()), /no incluyen todavía la carga en curso \(#17\)/);
  assert.equal(notaEpidemiologia(activa({ modo: 'PREVIEW' })), null);
  assert.equal(notaEpidemiologia(normalizarEstado({ activa: false })), null);
});

test('aviso de carril ocupado: mismo redactor, sin «segundos»', () => {
  const a = avisoCarrilOcupado(activa(), { esAdmin: true, ahoraMs: AHORA });
  assert.equal(a.titulo, 'Hay una carga en proceso');
  assert.match(a.detalle, /^La carga #17 \(datos epidemiológicos\) está en curso/);
  assert.match(a.sugerencia, /termina cerca de las 16:06/);
  assert.doesNotMatch(`${a.detalle} ${a.sugerencia}`, /segundo/i);
  assert.equal(avisoCarrilOcupado(normalizarEstado({ activa: false })), null);
});

test('textoEscrituras distingue bloqueo de copia', () => {
  assert.equal(textoEscrituras(normalizarEstado({ activa: false })), '');
  const preview = { modo: 'PREVIEW', bloquea_escrituras: false };
  assert.match(textoEscrituras(activa(preview), { esAdmin: false }), /sigue aceptando/);
  assert.match(textoEscrituras(activa(preview), { esAdmin: true }), /trabaja sobre una copia/);
  assert.match(textoEscrituras(activa()), /no acepta cambios/);
});

test('mientras bloquea, no da a entender que lo guardado queda en cola', () => {
  // El servidor rechaza lo que se intenta guardar: hay que volver a guardarlo.
  const t = textoEscrituras(activa());
  assert.doesNotMatch(t, /va a entrar hasta que termine/);
  assert.match(t, /lo que intentes guardar no entra/);
  assert.match(t, /volvé a guardarlo/);
});

test('la región viva cambia solo con la fase, no con cada porcentaje', () => {
  const a1 = anuncioDeFase({ franja: franjaActiva(activa({ progreso: 10 }), { esAdmin: true, ahoraMs: AHORA }) });
  const a2 = anuncioDeFase({ franja: franjaActiva(activa({ progreso: 55, etapa: 'Guardando en la base',
    transcurrido_s: 900 }), { esAdmin: true, ahoraMs: AHORA + 60000 }) });
  assert.ok(a1);
  assert.equal(a1, a2);
  assert.doesNotMatch(a1, /%/);
  // Se trabó: cambia una vez.
  const trabada = anuncioDeFase({ franja: franjaActiva(activa({ estancada: true, sin_avance_s: 720 }),
    { esAdmin: true, ahoraMs: AHORA }) });
  assert.notEqual(trabada, a1);
  assert.match(trabada, /no avanza/i);
  // Terminó: cambia otra vez.
  const u = normalizarEstado({ activa: false, ultima: { carga_id: 17, tipo: 'EPIDEMIOLOGIA', modo: 'APLICAR',
    estado: 'OK', aplicado: true, cambio_datos: true, finalizado_at: '2026-11-27 22:05:41' } }).ultima;
  const fin = anuncioDeFase({ franja: franjaFinal(u, { carga_id: 17 }, { esAdmin: true, ahoraMs: AHORA }) });
  assert.match(fin, /terminó/);
  // La sesión vencida manda sobre todo lo demás.
  assert.match(anuncioDeFase({ franja: null, sesionVencida: true }), /^Tu sesión venció: copiá aparte/);
  assert.equal(anuncioDeFase({ franja: null }), '');
});

test('dos respuestas iguales del sondeo son el mismo estado (no se vuelve a pintar)', () => {
  const crudo = { activa: true, carga_id: 17, modo: 'APLICAR', progreso: 45, bloquea_escrituras: true,
    ultima: { carga_id: 16, estado: 'OK' }, api_version: 2 };
  assert.equal(mismoEstado(normalizarEstado(crudo), normalizarEstado({ ...crudo })), true);
  assert.equal(mismoEstado(normalizarEstado(crudo), normalizarEstado({ ...crudo, progreso: 46 })), false);
  assert.equal(mismoEstado(normalizarEstado(crudo),
    normalizarEstado({ ...crudo, ultima: { carga_id: 17, estado: 'OK' } })), false);
  assert.equal(mismoEstado(normalizarEstado(null), normalizarEstado({})), true);
});

test('una aplicación que todavía no tomó la base no promete que se puede guardar', () => {
  // Lo primero que se lee al tocar «Aplicar»: «Preparando · 1 %», sin candado
  // todavía. Dos segundos después empieza el respaldo y todo rebota con 503.
  for (const modo of ['APLICAR', 'CIERRE']) {
    const t = textoEscrituras(activa({ modo, etapa: 'Preparando', progreso: 1, bloquea_escrituras: false }));
    assert.doesNotMatch(t, /sigue aceptando/);
    assert.match(t, /no va a aceptar cambios/);
  }
  // Ya guardó (COMMIT hecho) y anota el desenlace: no se dice nada.
  assert.equal(textoEscrituras(activa({ progreso: 99, bloquea_escrituras: false })), '');
  const f = franjaActiva(activa({ etapa: 'Preparando', progreso: 1, bloquea_escrituras: false }), { ahoraMs: AHORA });
  assert.doesNotMatch(textos(f), /sigue aceptando/);
});

test('piezas sin inicio pero con transcurrido: «faltan …» con concordancia', () => {
  const p1 = piezasDeAvance(activa({ iniciado_at: null, transcurrido_s: 600, estimado_s: 1800 }), AHORA);
  assert.ok(p1.includes('faltan 20 minutos aproximadamente'));
  const p2 = piezasDeAvance(activa({ iniciado_at: null, transcurrido_s: 1790, estimado_s: 1800 }), AHORA);
  assert.ok(p2.includes('falta menos de un minuto aproximadamente'));
});

test('franjas cerradas: sin repetir y con tope', () => {
  let l = [];
  for (let i = 0; i < 40; i += 1) l = agregarCerrada(l, claveFranja(i, 'final'));
  l = agregarCerrada(l, claveFranja(39, 'final'));
  assert.equal(l.length, 30);
  assert.equal(l[l.length - 1], '39:final');
  assert.equal(new Set(l).size, l.length);
});
