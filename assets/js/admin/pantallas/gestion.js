// Pantallas pendientes: reemplaza este archivo completo.
import { html } from '../../base/vista.js';
const pendiente = titulo => ({ titulo, vista: () => html`<h1>${titulo}</h1>` });
export const pantallas = { '/semanas': { ...pendiente('Semanas'), seccion: 'semanas' } };
export const locales = {};
