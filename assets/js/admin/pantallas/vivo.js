// Ingreso, base en vivo, documentos y auditoría. Cada pantalla está en su propio archivo vivo-*.js.
import { pantallas as auditoria } from './vivo-auditoria.js';
import { pantallas as documento } from './vivo-documento.js';
import { pantallas as documentos } from './vivo-documentos.js';
import { pantallas as entrar } from './vivo-entrar.js';
import { pantallas as incidente } from './vivo-incidente.js';
import { pantallas as inicio } from './vivo-inicio.js';

export const pantallas = {
  ...entrar,
  ...inicio,
  ...documentos,
  ...documento,
  ...incidente,
  ...auditoria
};
