// Pantallas de la jornada: niños y asistencia, checklist, decisión de salida, entrega, registro,
// jornada cerrada, incidentes y documentos. Cada grupo está en su archivo jornada-*.js.
import { pantallasCierre } from './jornada-cierre.js';
import { pantallasDocumento } from './jornada-documento.js';
import { pantallasIncidente } from './jornada-incidente.js';
import { pantallasNinos } from './jornada-ninos.js';
import { pantallasSalida } from './jornada-salida.js';

export { locales } from './jornada-locales.js';

export const pantallas = {
  ...pantallasNinos,
  ...pantallasSalida,
  ...pantallasCierre,
  ...pantallasIncidente,
  ...pantallasDocumento
};
