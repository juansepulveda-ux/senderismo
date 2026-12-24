// Pantallas pendientes: reemplaza este archivo completo.
import { html } from '../../base/vista.js';
const pendiente = titulo => ({ titulo, vista: () => ({ contenido: html`<h1>${titulo}</h1>` }) });
export const pantallas = {
  '/entrar': pendiente('Entrar'),
  '/hoy': { ...pendiente('Hoy'), pestana: 'hoy' }
};
export const locales = {};
