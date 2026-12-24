// La app del equipo en terreno: Entrar, Hoy, Modo ruta, Conteo y Emergencia. Cada una vive en su
// archivo terreno-*.js; acá se arma la tabla que usa app.js.
import { pantallaConteo, pantallaGrupos } from './terreno-conteo.js';
import { pantallaEmergencia, pantallaProtocolo } from './terreno-emergencia.js';
import { pantallaEntrar } from './terreno-entrar.js';
import { pantallaHoy } from './terreno-hoy.js';
import { pantallaRuta } from './terreno-ruta.js';

export { locales } from './terreno-locales.js';

export const pantallas = {
  '/entrar': pantallaEntrar,
  '/hoy': pantallaHoy,
  '/ruta': pantallaRuta,
  '/ruta/conteo': pantallaConteo,
  '/ruta/grupos': pantallaGrupos,
  '/emergencia': pantallaEmergencia,
  '/emergencia/falta': pantallaProtocolo,
  '/emergencia/:clave': pantallaProtocolo
};
