// La hora del sistema pasa siempre por acá, para que las pruebas puedan fijarla.
import { fechaDe, horaDe } from '../assets/js/comun/fechas.js';

let reloj = null;

export const ahora = () => new Date(reloj ? reloj() : Date.now());

// fijarReloj(() => '2027-01-13T11:00:00Z') fija la hora; fijarReloj(null) vuelve a la real.
export function fijarReloj(fn) {
  reloj = fn || null;
}

export const hoyChile = () => fechaDe(ahora());
export const horaChile = (iso = ahora()) => horaDe(iso);
