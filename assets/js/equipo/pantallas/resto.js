// Pantallas pendientes: reemplaza este archivo completo.
import { html } from '../../base/vista.js';
const pendiente = titulo => ({ titulo, vista: () => ({ contenido: html`<h1>${titulo}</h1>` }) });
export const pantallas = { '/chat': { ...pendiente('Chat'), pestana: 'chat' } };
export const locales = {};
