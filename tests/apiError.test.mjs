// Errores por código y la decisión de reenviar el archivo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  codigoDeError, datosDeError, describirError, exigeReenvioDelArchivo, mensajeErrorTarjeta,
} from '../src/utils/apiError.js';

const conCodigo = (status, codigo, extra = {}) => ({
  response: { status, data: { detail: { codigo, mensaje: `Mensaje de ${codigo}.`, ...extra } } },
});
const sinCodigo = (status, detail) => ({ response: { status, data: { detail } } });

test('el código se lee de detail, del cuerpo o de la bandera del middleware', () => {
  assert.equal(codigoDeError(conCodigo(409, 'PREVISUALIZACION_VIEJA')), 'PREVISUALIZACION_VIEJA');
  assert.equal(codigoDeError({ response: { status: 409, data: { codigo: 'X' } } }), 'X');
  assert.equal(codigoDeError({ response: { status: 503, data: { detail: 'texto', carga_en_curso: true } } }), 'CARGA_EN_CURSO');
  assert.equal(codigoDeError(sinCodigo(409, 'Ya hay una carga en proceso.')), null);
  assert.equal(codigoDeError({ code: 'ERR_NETWORK' }), null);
});

test('reenvío del archivo SOLO con ARCHIVO_VENCIDO', () => {
  assert.equal(exigeReenvioDelArchivo(conCodigo(410, 'ARCHIVO_VENCIDO')), true);
  // 410 sin código (servidor anterior): no se reenvía a ciegas.
  assert.equal(exigeReenvioDelArchivo(sinCodigo(410, 'El archivo ya no está')), false);
  // Ya aplicada: reenviar sería aplicar dos veces.
  assert.equal(exigeReenvioDelArchivo(conCodigo(409, 'PREVISUALIZACION_YA_APLICADA', { aplicada_en: 17 })), false);
  assert.equal(exigeReenvioDelArchivo(conCodigo(409, 'PREVISUALIZACION_VIEJA')), false);
  assert.equal(exigeReenvioDelArchivo(conCodigo(409, 'CARGA_EN_CURSO')), false);
  assert.equal(exigeReenvioDelArchivo({ code: 'ERR_NETWORK' }), false);
});

test('cada código tiene su texto y el detalle del servidor', () => {
  const ya = describirError(conCodigo(409, 'PREVISUALIZACION_YA_APLICADA', { aplicada_en: 17 }), 'aplicar la carga');
  assert.equal(ya.codigo, 'PREVISUALIZACION_YA_APLICADA');
  assert.equal(ya.titulo, 'Esta previsualización ya se aplicó');
  assert.match(ya.sugerencia, /carga #17/);
  assert.equal(ya.detalle, 'Mensaje de PREVISUALIZACION_YA_APLICADA.');
  assert.deepEqual(datosDeError(conCodigo(409, 'PREVISUALIZACION_YA_APLICADA', { aplicada_en: 17 })).aplicada_en, 17);

  assert.equal(describirError(conCodigo(409, 'PREVISUALIZACION_VIEJA')).titulo, 'La previsualización quedó vieja');
  assert.equal(describirError(conCodigo(409, 'REQUIERE_CONFIRMAR_RECONCILIACION')).titulo,
    'Falta confirmar los cambios sobre datos que ya estaban');
  assert.equal(describirError(conCodigo(410, 'ARCHIVO_VENCIDO')).titulo, 'El archivo de la previsualización ya venció');
  assert.equal(describirError(conCodigo(409, 'CARGA_EN_CURSO')).titulo, 'Ya hay una carga en proceso');
});

test('el 503 de carga en curso nunca promete «segundos»', () => {
  const nuevo = describirError(conCodigo(503, 'CARGA_EN_CURSO'), 'guardar la jornada');
  const viejo = describirError({ response: { status: 503, data: { detail: 'Hay una carga…', carga_en_curso: true } } });
  for (const d of [nuevo, viejo]) {
    assert.match(d.titulo, /solo lectura/);
    assert.doesNotMatch(`${d.titulo} ${d.detalle} ${d.sugerencia}`, /segundo/i);
  }
});

test('un 409 sin código que no es de carril no se titula «hay una carga en proceso»', () => {
  const d = describirError(sinCodigo(409, 'Esa carga no es una previsualización, así que no hay nada que aplicar.'), 'aplicar la carga');
  assert.equal(d.titulo, 'No se pudo aplicar la carga');
  const carril = describirError(sinCodigo(409, 'Ya hay una carga en proceso. Esperá a que termine.'));
  assert.equal(carril.titulo, 'Ya hay una carga en proceso');
  const agenda = describirError(sinCodigo(409, 'Conflicto de agenda: Fulano ya está asignado.'));
  assert.equal(agenda.titulo, 'Hay personal ocupado en esas fechas');
});

test('aviso de jornada duplicada (código ajeno a cargas) muestra su mensaje', () => {
  const d = describirError(conCodigo(409, 'POSIBLE_DUPLICADA'), 'cerrar la jornada');
  assert.equal(d.codigo, 'POSIBLE_DUPLICADA');
  assert.equal(d.detalle, 'Mensaje de POSIBLE_DUPLICADA.');
});

test('mensaje de error por tarjeta: legible, nunca vacío', () => {
  assert.match(mensajeErrorTarjeta('500'), /problema/);
  assert.match(mensajeErrorTarjeta('404'), /no tiene esta vista/);
  assert.match(mensajeErrorTarjeta('Network Error'), /conexión/);
  // El mensaje de axios cuando se agota la espera (15 s): no es la red.
  const t = mensajeErrorTarjeta('timeout of 15000ms exceeded');
  assert.match(t, /tardó demasiado/);
  assert.doesNotMatch(t, /red/);
  assert.equal(mensajeErrorTarjeta(null), null);
});

test('la tarjeta no muestra números de estado a quien usa el portal', () => {
  // Las leen gerencia y SIPRESALUD: «(404)» o «(503)» es jerga técnica.
  for (const st of ['400', '401', '403', '404', '409', '422', '429', '500', '502', '503', '504']) {
    const t = mensajeErrorTarjeta(st);
    assert.ok(t && t.length > 10, st);
    assert.doesNotMatch(t, /\d{3}/, `${st}: ${t}`);
  }
});

test('un 400 fuera de una subida no habla del «Excel maestro»', () => {
  const form = describirError(sinCodigo(400, 'Fecha inválida'), 'guardar la jornada');
  assert.equal(form.titulo, 'No se pudo guardar la jornada');
  const subida = describirError(sinCodigo(400, 'Falta la hoja BASE_PERSONAS'), 'subir el archivo');
  assert.equal(subida.titulo, 'El archivo no es válido');
  for (const d of [form, subida]) assert.doesNotMatch(`${d.titulo} ${d.sugerencia}`, /Excel maestro/);
});
