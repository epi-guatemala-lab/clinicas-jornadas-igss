// Nombre del archivo original de una carga (Content-Disposition) y errores que
// llegan como Blob por `responseType: 'blob'`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorConCuerpoLegible, nombreDeDisposicion } from '../src/utils/descarga.js';
import { codigoDeError, describirError } from '../src/utils/apiError.js';

const NOMBRE = 'Análisis de Datos — Jornada Petén, año 2026 (ñandú).xlsm';

test('el nombre real sale de filename* (UTF-8) con sus tildes', () => {
  const cab = 'attachment; filename="Analisis de Datos Jornada Peten_ ano 2026 (nandu).xlsm"; '
    + `filename*=UTF-8''${encodeURIComponent(NOMBRE)}`;
  assert.equal(nombreDeDisposicion(cab, 'respaldo.xlsx'), NOMBRE);
});

test('sin filename* se usa el respaldo ASCII, y sin cabecera el nombre de la carga', () => {
  assert.equal(nombreDeDisposicion('attachment; filename="Base 2026.xlsx"', 'x.xlsx'),
    'Base 2026.xlsx');
  assert.equal(nombreDeDisposicion('attachment; filename=Base.xlsx', 'x.xlsx'), 'Base.xlsx');
  assert.equal(nombreDeDisposicion(undefined, 'Base de la carga.xlsx'), 'Base de la carga.xlsx');
  assert.equal(nombreDeDisposicion('attachment', 'Base de la carga.xlsx'), 'Base de la carga.xlsx');
});

test('una codificación rota no tumba la descarga: cae al respaldo ASCII', () => {
  const cab = 'attachment; filename="Base.xlsx"; filename*=UTF-8\'\'%E0%A4%A';
  assert.equal(nombreDeDisposicion(cab, 'x.xlsx'), 'Base.xlsx');
});

test('un nombre con carpetas no elige dónde se guarda', () => {
  const cab = `attachment; filename*=UTF-8''${encodeURIComponent('../../etc/Base.xlsx')}`;
  assert.equal(nombreDeDisposicion(cab, 'x.xlsx'), 'Base.xlsx');
});

test('el error que llega como Blob se lee y conserva su código', async () => {
  const cuerpo = { detail: { codigo: 'ARCHIVO_NO_DISPONIBLE',
    mensaje: 'La carga #3 es anterior al archivo permanente de los Excel.' } };
  const e = { response: { status: 404,
    data: new Blob([JSON.stringify(cuerpo)], { type: 'application/json' }) } };
  await errorConCuerpoLegible(e);
  assert.equal(codigoDeError(e), 'ARCHIVO_NO_DISPONIBLE');
  const d = describirError(e, 'descargar el archivo original');
  assert.equal(d.titulo, 'Esta carga no tiene el archivo original guardado');
  assert.match(d.detalle, /anterior al archivo permanente/);
});

test('ARCHIVO_NO_ARCHIVADO se explica sin repetir lo que dice el servidor', () => {
  const e = { response: { status: 503, data: { detail: {
    codigo: 'ARCHIVO_NO_ARCHIVADO',
    mensaje: 'No pudimos guardar la copia permanente (cifrada) del archivo: el servidor no tiene espacio suficiente.' } } } };
  const d = describirError(e, 'subir el archivo');
  assert.equal(d.titulo, 'No se pudo guardar la copia permanente del archivo');
  assert.match(d.detalle, /espacio suficiente/);
});
