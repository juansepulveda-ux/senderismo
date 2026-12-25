// La hora del sistema pasa siempre por acá, para que las pruebas puedan fijarla.
import { fechaDe, horaDe } from '../assets/js/comun/fechas.js';
import { practica } from './contexto.js';

let reloj = null;

// La hora de verdad: para lo que vence en el mundo real (sesiones, firmas de avisos).
export const ahoraReal = () => new Date(reloj ? reloj() : Date.now());
// La hora de la plataforma. En la práctica va corrida (lib/practica.js).
export const ahora = () => new Date(ahoraReal().getTime() + (practica()?.desfase || 0));

// fijarReloj(() => '2027-01-13T11:00:00Z') fija la hora; fijarReloj(null) vuelve a la real.
export function fijarReloj(fn) {
  reloj = fn || null;
}

export const hoyChile = () => fechaDe(ahora());
export const horaChile = (iso = ahora()) => horaDe(iso);
export const fechaHora = momento => ({ fecha: fechaDe(momento), hora: horaDe(momento) });
