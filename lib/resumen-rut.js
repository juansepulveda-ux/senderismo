import { createHash } from 'node:crypto';
import { limpiarRut, validarRut } from '../assets/js/comun/rut.js';
import { fallar } from './http.js';

// Huella del RUT, igual a rutDigest() de modulosmuro: sha256 de «<cuerpo>-<DV>».
// Un RUT inválido es un error y nunca null: si devolviera null, calzaría con cualquier persona
// guardada sin RUT.
export function resumenRut(rut) {
  if (!validarRut(rut))
    fallar(400, 'Revisa el RUT, incluido su dígito verificador.', 'rut-invalido');
  return createHash('sha256').update(limpiarRut(rut)).digest('hex');
}
