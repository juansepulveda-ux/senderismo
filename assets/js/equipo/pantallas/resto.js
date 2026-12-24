// Chat y sección Más de la app del equipo. Cada tema vive en su propio archivo resto-*.js.
import { locales as localesChat, pantallas as chat } from './resto-chat.js';
import { locales as localesEquipamiento, pantallas as equipamiento } from './resto-equipamiento.js';
import { pantallas as evaluacion } from './resto-evaluacion.js';
import { pantallas as jornadas } from './resto-jornadas.js';
import { pantallas as mas } from './resto-mas.js';
import { pantallas as protocolos } from './resto-protocolos.js';

export const pantallas = {
  ...chat,
  ...mas,
  ...evaluacion,
  ...equipamiento,
  ...protocolos,
  ...jornadas
};
export const locales = { ...localesChat, ...localesEquipamiento };
