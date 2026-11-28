// Pruebas de las funciones puras de `src/utils` con el corredor de Node, sin
// instalar nada más. El código del portal importa sin extensión
// (`./format`), como lo resuelve Vite; Node no, así que este gancho prueba
// `.js` cuando la ruta relativa no la trae.
import { registerHooks } from 'node:module';

registerHooks({
  resolve(especificador, contexto, siguiente) {
    try {
      return siguiente(especificador, contexto);
    } catch (e) {
      const relativo = especificador.startsWith('./') || especificador.startsWith('../');
      if (relativo && !/\.[cm]?jsx?$/.test(especificador)) {
        return siguiente(`${especificador}.js`, contexto);
      }
      throw e;
    }
  },
});
