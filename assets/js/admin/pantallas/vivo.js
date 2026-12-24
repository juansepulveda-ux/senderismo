// Pantallas pendientes: reemplaza este archivo completo.
import { html } from '../../base/vista.js';
const pendiente = titulo => ({ titulo, vista: () => html`<h1>${titulo}</h1>` });
export const pantallas = {
  '/entrar': pendiente('Entrar'),
  '/inicio': { ...pendiente('Hoy'), seccion: 'inicio' }
};
export const locales = {};
