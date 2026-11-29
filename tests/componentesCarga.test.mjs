// Componentes de la carga de datos, pintados a texto (react-dom/server, sin
// navegador). Lo que se comprueba es lo que ve o lee la persona: qué es botón
// y qué no, qué texto aparece y qué es región viva para un lector de pantalla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
// El enrutador para pintar en el servidor (el de memoria avisa por consola).
import { StaticRouter } from 'react-router-dom/server.mjs';

// El `localStorage` de Node avisa por consola con solo tocarlo; AuthProvider
// lo lee al montar.
const memoria = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  writable: true,
  value: {
    getItem: (k) => (memoria.has(k) ? memoria.get(k) : null),
    setItem: (k, v) => memoria.set(k, String(v)),
    removeItem: (k) => memoria.delete(k),
  },
});

const { default: HistorialCargas } = await import('../src/components/cargas/HistorialCargas.jsx');
const { default: DescargarOriginal } = await import('../src/components/cargas/DescargarOriginal.jsx');
const { default: BloqueAplicar } = await import('../src/components/cargas/BloqueAplicar.jsx');
const { default: ReconciliacionCarga } = await import('../src/components/cargas/ReconciliacionCarga.jsx');
const { default: PanelCargaEnCurso } = await import('../src/components/cargas/PanelCargaEnCurso.jsx');
const { default: BloqueosCarga } = await import('../src/components/cargas/BloqueosCarga.jsx');
const { default: ResumenEpidemiologia } = await import('../src/components/cargas/ResumenEpidemiologia.jsx');
const { default: FranjaCarga } = await import('../src/components/FranjaCarga.jsx');
const { AuthProvider } = await import('../src/hooks/useAuth.jsx');
const { CargaEstadoContext } = await import('../src/context/CargaEstadoContext.jsx');
const { franjaActiva, normalizarEstado } = await import('../src/utils/estadoCarga.js');

const pintar = (el) => renderToStaticMarkup(el);
/** Los <button> del HTML, con su texto y si están deshabilitados. */
function botones(html) {
  return [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/gs)]
    .map(([, attrs, txt]) => ({ texto: txt.replace(/<[^>]+>/g, '').trim(), deshabilitado: /\sdisabled=""/.test(attrs) }));
}

// ── Historial: «Abierta arriba» no es un botón ──────────────────────────
test('historial: la carga abierta arriba dice «Abierta arriba» como texto, no como botón', () => {
  const filas = [
    { id: 16, modo: 'PREVIEW', estado: 'OK', aplicada_en: null, archivo_nombre: 'a.xlsx' },
    { id: 15, modo: 'PREVIEW', estado: 'OK', aplicada_en: null, archivo_nombre: 'b.xlsx' },
  ];
  const html = pintar(h(HistorialCargas, { filas, seleccionada: 16, onVerCarga: () => {} }));
  assert.match(html, /Abierta arriba/);
  const textos = botones(html).map((b) => b.texto);
  assert.ok(!textos.includes('Abierta arriba'), 'no puede haber un botón «Abierta arriba»');
  // La otra fila sí se puede abrir (una vez en la tabla y otra en las fichas).
  assert.equal(textos.filter((t) => t === 'Ver').length, 2);
});

// ── Descargar el original ──────────────────────────────────────────────
test('descargar original: solo con puede_descargar_original (servidor anterior: admin editor)', () => {
  const c = { id: 9, archivo_nombre: 'x.xlsx', archivo_disponible_original: true };
  const hay = (props) => /Descargar archivo original/.test(pintar(h(DescargarOriginal, props)));
  assert.equal(hay({ carga: { ...c, puede_descargar_original: true } }), true);
  assert.equal(hay({ carga: { ...c, puede_descargar_original: false }, esAdmin: true, puedeEditar: true }), false);
  assert.equal(hay({ carga: c, esAdmin: true, puedeEditar: true }), true);
  assert.equal(hay({ carga: c, esAdmin: true, puedeEditar: false }), false);
  // En el historial, igual.
  const html = pintar(h(HistorialCargas, {
    filas: [{ ...c, modo: 'APLICAR', estado: 'OK' }], onVerCarga: () => {}, esAdmin: true, puedeEditar: false,
  }));
  assert.doesNotMatch(html, /Descargar archivo original/);
});

// ── Aplicar: se ve «Aplicando…» mientras se envía ───────────────────────
test('aplicar: mientras se envía el bloque sigue ahí, con «Aplicando…» y el botón deshabilitado', () => {
  const quieto = botones(pintar(h(BloqueAplicar, { enviando: false })));
  assert.deepEqual(quieto.find((b) => b.texto === 'Aplicar la carga'), { texto: 'Aplicar la carga', deshabilitado: false });
  const enviando = botones(pintar(h(BloqueAplicar, { enviando: true })));
  assert.deepEqual(enviando.find((b) => /Aplicando/.test(b.texto)), { texto: 'Aplicando…', deshabilitado: true });
  assert.equal(enviando.find((b) => b.texto === 'Descartar').deshabilitado, true);
  // Falta la casilla de la reconciliación: deshabilitado y dice por qué.
  const sinCasilla = pintar(h(BloqueAplicar, { faltaConfirmarReconciliacion: true }));
  assert.equal(botones(sinCasilla).find((b) => b.texto === 'Aplicar la carga').deshabilitado, true);
  assert.match(sinCasilla, /marcá antes la casilla/);
});

// ── Reconciliación: hallazgos que vuelven a entrar ──────────────────────
test('reconciliación: muestra los hallazgos que vuelven a entrar y la casilla los nombra', () => {
  const resumen = { epi: { ausentes: { hallazgos: 3, reinsertados: 40 }, cambios_personas: { total: 0 },
    reconciliacion_digest: 'c'.repeat(64) } };
  const html = pintar(h(ReconciliacionCarga, { resumen, mostrarCasilla: true }));
  assert.match(html, /hallazgos vuelven a entrar: una carga anterior los había quitado/);
  assert.match(html, /volverán a entrar 40 hallazgos que una carga anterior había quitado/);
  const aplicado = pintar(h(ReconciliacionCarga, { resumen, aplicado: true }));
  assert.match(aplicado, /hallazgos volvieron a entrar/);
});

test('reconciliación aplicada: el archivo que parecía viejo no dice «no lo apliques» y sin retiros el título no los promete', () => {
  // Verificación de nov-2026: una carga ya aplicada que solo agregaba personas
  // se titulaba «Lo que esta carga retiró y corrigió» y le pedía «no lo apliques».
  const resumen = { epi: { ausentes: { hallazgos: 0, personas: 0, jornadas_sin_archivo: 10 },
    cambios_personas: { total: 0 }, archivo_mas_viejo: { max_fecha_archivo: '2026-11-22', max_fecha_base: '2026-11-27' } } };
  const aplicado = pintar(h(ReconciliacionCarga, { resumen, aplicado: true }));
  assert.doesNotMatch(aplicado, /no lo apliques/);
  assert.doesNotMatch(aplicado, /retiraría/);
  assert.doesNotMatch(aplicado, /retiró y corrigió/);
  assert.match(aplicado, /parecía más viejo/);
  // Antes de aplicar, el aviso sigue ahí.
  const previo = pintar(h(ReconciliacionCarga, { resumen, mostrarCasilla: true }));
  assert.match(previo, /no lo apliques/);
  // Con hallazgos retirados, el título aplicado sí lo dice.
  const conRetiro = { epi: { ausentes: { hallazgos: 5 }, cambios_personas: { total: 0 },
    reconciliacion_digest: 'd'.repeat(64) } };
  assert.match(pintar(h(ReconciliacionCarga, { resumen: conRetiro, aplicado: true })), /retiró/);
});

// ── Bloqueos: la reconciliación no se corrige en el archivo ─────────────
const MSG_RECONCILIAR = 'Este archivo corrige 100 datos de personas (sexo, grupo de edad, departamento, gremio o fecha) y '
  + 'vuelve a poner 150 hallazgos que una reconciliación anterior había quitado. Para quitar o corregir algo hace '
  + 'falta revisarlo antes: previsualizá primero el archivo y, en el resultado, confirmá la reconciliación. No se guardó nada.';

test('bloqueo por reconciliación: se resuelve previsualizando y confirmando, no corrigiendo el archivo', () => {
  const bloqueos = [{ origen: 'epi', tipo: 'RECONCILIACION_SIN_CONFIRMAR', codigo: 'RECONCILIACION_SIN_CONFIRMAR',
    mensaje: MSG_RECONCILIAR, previsualizacion_id: null, hallazgos: 0, cambios: 100, reinsertados: 150, ya_cargado: true }];
  const html = pintar(h(BloqueosCarga, { bloqueos, onReintentar: () => {} }));
  assert.ok(html.includes('previsualizá primero el archivo'), 'falta el mensaje del servidor');
  // Antes: «información que el sistema no sabe dónde guardar», «Otros motivos
  // del bloqueo» (el único) y «Estos hay que corregirlos en el archivo».
  assert.doesNotMatch(html, /no sabe dónde guardar/);
  assert.doesNotMatch(html, /Otros motivos/);
  assert.doesNotMatch(html, /corregirlos en el archivo/);
  assert.match(html, /cambia datos que ya estaban en la base/);
  assert.match(html, /revisar estos cambios en una\s+previsualización y confirmarlos/);
  assert.ok(botones(html).some((b) => b.texto === 'Previsualizar el archivo'));
});

test('bloqueo común: sigue pidiendo corregir el archivo y, si es el único motivo, no lo llama «otro»', () => {
  const bloqueos = [{ origen: 'epi', mensaje: 'Al Excel le faltan hojas obligatorias: BASE_PERSONAS, BASE_HALLAZGOS.' }];
  const html = pintar(h(BloqueosCarga, { bloqueos }));
  assert.match(html, /faltan hojas obligatorias/);
  assert.match(html, /corregirlos en el archivo/);
  assert.match(html, /Motivos del bloqueo/);
  assert.doesNotMatch(html, /Otros motivos/);
  assert.doesNotMatch(html, /no sabe dónde guardar/);
  // Junto a una patología fuera del catálogo, el resto sí es «otros motivos».
  const mixto = pintar(h(BloqueosCarga, { bloqueos: [...bloqueos,
    { tipo: 'patologias_desconocidas', valores: [{ nombre: 'Hiperlipidemia rara', filas: 3 }] }] }));
  assert.match(mixto, /Otros motivos del bloqueo/);
  assert.match(mixto, /no sabe dónde guardar/);
});

// ── Tamizajes sin jornada: solo quien puede enlazarlos ve la sección ────
test('resumen epidemiológico: a quien no puede enlazar no lo manda a una sección que no tiene', () => {
  const resumen = { tipo: 'EPIDEMIOLOGIA', epi: {}, enlace: { enlazadas: 0, enlaces: [],
    pendientes: [{ epi_jornada_codigo: '900-2026', fecha: '2026-11-21', empresa: 'Empresa Sintética', personas: 800, motivo: 'SIN_JORNADA' }] } };
  assert.match(pintar(h(ResumenEpidemiologia, { resumen, puedeEnlazar: true })), /«Tamizajes sin jornada», más abajo/);
  const lectura = pintar(h(ResumenEpidemiologia, { resumen, puedeEnlazar: false }));
  assert.doesNotMatch(lectura, /más abajo/);
  assert.match(lectura, /administrador con permiso de edición/);
});

// ── Franja global: aviso de sesión y una sola región viva ───────────────
function franjaHtml(valor) {
  return pintar(h(StaticRouter, { location: '/hallazgos' },
    h(AuthProvider, null,
      h(CargaEstadoContext.Provider, {
        value: { franja: null, sesionVencida: false, versionNueva: false, actualizarDatos: () => {}, cerrarFranja: () => {}, ...valor },
      }, h(FranjaCarga)))));
}
const regionesVivas = (html) => [...html.matchAll(/<[^>]*(aria-live|role="(status|alert)")[^>]*>/g)].map((m) => m[0]);

test('sesión vencida: el aviso pide copiar aparte, no «guardar», y ofrece volver a entrar', () => {
  const html = franjaHtml({ sesionVencida: true });
  assert.match(html, /Tu sesión venció: copiá aparte lo que estés escribiendo y volvé a entrar/);
  assert.doesNotMatch(html, /guardá lo que estés escribiendo/);
  assert.ok(botones(html).some((b) => b.texto === 'Volver a entrar'));
  // Flota encima de todo: se puede achicar para ver lo que tapa.
  assert.ok(botones(html).some((b) => b.texto === 'Achicar este aviso'));
});

test('franja: una sola región viva, invisible, sin barra ni botones adentro', () => {
  const e = normalizarEstado({ activa: true, carga_id: 17, modo: 'APLICAR', tipo: 'EPIDEMIOLOGIA', progreso: 40,
    etapa: 'Escribiendo', bloquea_escrituras: true, iniciado_at: '2026-11-27 21:36:08', api_version: 2 });
  const html = franjaHtml({ franja: franjaActiva(e, { esAdmin: true }), sesionVencida: true });
  const vivas = regionesVivas(html);
  assert.equal(vivas.length, 1, `regiones vivas: ${vivas.join(' | ')}`);
  assert.match(vivas[0], /class="sr-only"/);
  const region = html.match(/<div class="sr-only"[^>]*>(.*?)<\/div>/s)[1];
  assert.doesNotMatch(region, /<button|progressbar/);
  // Con la sesión vencida, eso es lo que se anuncia.
  assert.match(region, /Tu sesión venció/);
  // La franja visible sigue mostrando la carga, la barra y el botón de cerrar.
  assert.match(html, /role="progressbar"/);
  assert.match(html, /Cerrar este aviso/);
});

test('panel «Carga en curso»: ya no es región viva', () => {
  const e = normalizarEstado({ activa: true, carga_id: 17, modo: 'APLICAR', tipo: 'EPIDEMIOLOGIA', progreso: 40,
    bloquea_escrituras: true });
  const html = pintar(h(PanelCargaEnCurso, { estado: e, onVer: () => {} }));
  assert.match(html, /Carga en curso/);
  assert.equal(regionesVivas(html).length, 0);
});
