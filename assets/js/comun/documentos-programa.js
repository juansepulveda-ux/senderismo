// Documentos oficiales del programa. Los PDF son los publicados en chileclimbers.cl/senderismo, sin
// cambios; las páginas en imagen son para leerlos en el teléfono, también sin señal.
// `familias`: la familia lo ve en Documentos. `falta`: todavía no tenemos el archivo.

const paginas = (nombre, total) =>
  Array.from({ length: total }, (_, i) => `/assets/docs/${nombre}-${i + 1}.webp`);

export const DOCUMENTOS_PROGRAMA = [
  {
    id: 'prevencion-y-riesgos',
    sigla: 'PPMR',
    titulo: 'Plan de prevención y manejo de riesgos',
    version: 'PPMR-SEN2026.VerA',
    archivo: '/assets/docs/prevencion-y-riesgos.pdf',
    paginas: paginas('prevencion-y-riesgos', 3),
    familias: true,
    falta: false
  },
  {
    id: 'respuesta-emergencias',
    sigla: 'PRE',
    titulo: 'Plan de respuesta ante emergencias',
    version: 'PRE-SC2026.VerA',
    archivo: '/assets/docs/respuesta-emergencias.pdf',
    paginas: paginas('respuesta-emergencias', 2),
    familias: true,
    falta: false
  },
  {
    id: 'ficha-tecnica',
    sigla: 'FTA',
    titulo: 'Ficha técnica de la actividad',
    version: 'FTA-SC2026.VerA',
    archivo: '/assets/docs/ficha-tecnica.pdf',
    paginas: paginas('ficha-tecnica', 1),
    familias: true,
    falta: false
  },
  {
    id: 'requerimientos-personal',
    sigla: 'RTP',
    titulo: 'Requerimientos técnicos del personal',
    version: 'RTP-SC2026.VerA',
    archivo: '/assets/docs/requerimientos-personal.pdf',
    paginas: paginas('requerimientos-personal', 1),
    familias: true,
    falta: false
  },
  {
    id: 'procedimiento-diario',
    sigla: 'PDO',
    titulo: 'Procedimiento diario de operación',
    version: 'PDO-SC2026.VerA',
    archivo: '/assets/docs/procedimiento-diario.pdf',
    paginas: paginas('procedimiento-diario', 1),
    familias: true,
    falta: false
  },
  {
    id: 'mantencion-equipamiento',
    sigla: 'PME',
    titulo: 'Plan de mantención de equipamiento',
    version: 'PME-SC2026.VerA',
    archivo: null,
    paginas: [],
    familias: true,
    falta: true
  }
];

export function documentoPrograma(id) {
  return DOCUMENTOS_PROGRAMA.find(d => d.id === id) || null;
}

// Todo lo que hay que guardar en el teléfono para abrir los documentos sin señal.
export const ARCHIVOS_SIN_CONEXION = DOCUMENTOS_PROGRAMA.flatMap(d => d.paginas);
