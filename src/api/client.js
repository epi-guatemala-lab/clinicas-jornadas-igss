import axios from 'axios';
import { atender401 } from './sesion';

const baseURL = import.meta.env.VITE_API_URL || 'http://localhost:8513';

export const api = axios.create({ baseURL, timeout: 15000 });

// Inyecta el JWT en cada request
api.interceptors.request.use((cfg) => {
  const tok = localStorage.getItem('jornadas_token');
  if (tok) cfg.headers.Authorization = `Bearer ${tok}`;
  return cfg;
});

// Si 401, limpia sesión y redirige respetando base path (GitHub Pages /clinicas-jornadas/)
//
// Salvo en las peticiones marcadas `sinRedirigir401: true`: son las que el
// portal hace SOLO, en segundo plano (el aviso global de cargas, el sondeo de
// una carga, el historial de cargas). Con el token vencido (dura 24 h), una de
// esas recargaba la página hacia /login en medio de un formulario a medio
// llenar, sin que la persona hubiera tocado nada. Esas peticiones avisan «tu
// sesión venció» y dejan que cada quien ponga a salvo lo suyo.
//
// Y una vez avisado, tampoco recarga el 401 de una acción de la persona (el
// «Guardar» de quien obedeció el aviso): el error llega a la pantalla diciendo
// que no se guardó, y la recarga queda en «Volver a entrar». La decisión vive
// en api/sesion.js, que es donde se puede probar.
api.interceptors.response.use(
  (r) => r,
  (err) => {
    atender401(err, {
      ventana: window,
      base: (import.meta.env.BASE_URL || '/').replace(/\/$/, ''),
    });
    return Promise.reject(err);
  },
);
