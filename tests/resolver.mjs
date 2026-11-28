// Pruebas de las funciones puras de `src/utils` con el corredor de Node, sin
// instalar nada más. El código del portal importa sin extensión
// (`./format`), como lo resuelve Vite; Node no, así que este gancho prueba
// `.js` (y después `.jsx`) cuando la ruta relativa no la trae.
//
// Desde nov-2026 también se prueban componentes, pintándolos a texto con
// `react-dom/server` (sin navegador). Node no entiende JSX ni el
// `import.meta.env` de Vite, así que esos archivos se traducen al vuelo con el
// esbuild que ya viene con Vite (no es una dependencia nueva).
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

const ENTORNO_VITE = JSON.stringify({ BASE_URL: '/', MODE: 'test', DEV: false, PROD: false });

registerHooks({
  resolve(especificador, contexto, siguiente) {
    try {
      return siguiente(especificador, contexto);
    } catch (e) {
      const relativo = especificador.startsWith('./') || especificador.startsWith('../');
      if (relativo && !/\.[cm]?jsx?$/.test(especificador)) {
        try {
          return siguiente(`${especificador}.js`, contexto);
        } catch {
          return siguiente(`${especificador}.jsx`, contexto);
        }
      }
      throw e;
    }
  },
  load(url, contexto, siguiente) {
    const propio = url.startsWith('file:') && url.includes('/src/');
    if (propio && url.endsWith('.jsx')) {
      const fuente = readFileSync(fileURLToPath(url), 'utf8');
      const { code } = transformSync(fuente, {
        loader: 'jsx', format: 'esm', jsx: 'automatic', define: { 'import.meta.env': ENTORNO_VITE },
      });
      return { format: 'module', source: code, shortCircuit: true };
    }
    const r = siguiente(url, contexto);
    if (propio && url.endsWith('.js')) {
      const fuente = String(r.source);
      if (fuente.includes('import.meta.env')) {
        const { code } = transformSync(fuente, {
          loader: 'js', format: 'esm', define: { 'import.meta.env': ENTORNO_VITE },
        });
        return { ...r, source: code };
      }
    }
    return r;
  },
});
