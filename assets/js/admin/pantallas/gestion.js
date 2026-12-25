// Pantallas de configuración de administración: semanas, niños, equipo, equipamiento y ajustes. Lo que
// comparten está en gestion-comun.js.
import { pantallasAjustes } from './gestion-ajustes.js';
import { pantallasDia } from './gestion-dia.js';
import { pantallasEquipamiento } from './gestion-equipamiento.js';
import { pantallasEquipo } from './gestion-equipo.js';
import { pantallasNinos } from './gestion-ninos.js';
import { pantallasPractica } from './gestion-practica.js';
import { pantallasSemanas } from './gestion-semanas.js';

export const pantallas = {
  ...pantallasSemanas,
  ...pantallasDia,
  ...pantallasNinos,
  ...pantallasEquipo,
  ...pantallasEquipamiento,
  ...pantallasAjustes,
  ...pantallasPractica
};
