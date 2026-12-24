// Equipamiento: tipos de equipo, resultado de la revisión y reglas del programa. Los tipos salen de
// la ficha técnica y de las guías del fabricante que enlaza la página oficial. El inventario real
// (número, serie, fecha) lo carga administración.
// El Plan de Mantención (PME) no está disponible: lo que no se pudo citar está en docs/CONTENIDO.md.

const petzl = id => `https://www.petzl.com/sfc/servlet.shepherd/version/download/${id}`;

// `guia`: ficha de inspección del fabricante, tal como la enlaza la página del programa (necesita internet).
export const TIPOS_EQUIPO = [
  {
    clave: 'arnes',
    titulo: 'Arnés',
    plural: 'Arneses',
    grupo: 'escalada',
    guia: petzl('068Tx00000IRs0LIAT'),
    fuente: 'FTA, Servicios incluidos'
  },
  {
    clave: 'casco',
    titulo: 'Casco',
    plural: 'Cascos',
    grupo: 'escalada',
    guia: petzl('068Tx00000PpRURIA3'),
    fuente: 'FTA, Servicios incluidos'
  },
  {
    clave: 'cuerda',
    titulo: 'Cuerda',
    plural: 'Cuerdas',
    grupo: 'escalada',
    guia: null,
    fuente: 'FTA, Equipo del guía'
  },
  {
    clave: 'cinta',
    titulo: 'Cinta',
    plural: 'Cintas',
    grupo: 'escalada',
    guia: null,
    fuente: 'FTA, Equipo del guía'
  },
  {
    clave: 'mosqueton',
    titulo: 'Mosquetón',
    plural: 'Mosquetones',
    grupo: 'escalada',
    guia: petzl('068Tx00000KfFe0IAF'),
    fuente: 'FTA, Equipo del guía'
  },
  {
    clave: 'asegurador',
    titulo: 'Asegurador',
    plural: 'Aseguradores',
    grupo: 'escalada',
    guia: petzl('068Tx00000IemuoIAB'),
    fuente: 'FTA, Equipo del guía'
  },
  {
    clave: 'polea',
    titulo: 'Polea',
    plural: 'Poleas',
    grupo: 'escalada',
    guia: petzl('068Tx00000LnOWXIA3'),
    fuente: 'Página del programa, guías del fabricante'
  },
  {
    clave: 'radio',
    titulo: 'Radio',
    plural: 'Radios',
    grupo: 'comunicaciones',
    guia: null,
    fuente: 'FTA, Equipo del guía; PPMR 2.11'
  },
  {
    clave: 'botiquin',
    titulo: 'Botiquín',
    plural: 'Botiquines',
    grupo: 'auxilios',
    guia: null,
    fuente: 'FTA, Equipo del guía; PPMR 2.10'
  },
  {
    clave: 'otro',
    titulo: 'Otro equipo',
    plural: 'Otros equipos',
    grupo: 'otros',
    guia: null,
    fuente: null
  }
];

// `boton` es lo que se toca en la pantalla; `titulo`, cómo queda en la lista y en el documento.
export const ESTADOS_REVISION = [
  {
    clave: 'aprobado',
    titulo: 'Aprobado',
    boton: 'Aprobado',
    detalle: 'En buen estado, compatible y seguro. Se puede usar.',
    pideNota: false,
    seUsa: true,
    fuente: 'RTP, competencia 2'
  },
  {
    clave: 'cuarentena',
    titulo: 'Cuarentena',
    boton: 'Cuarentena',
    detalle: 'Hay una duda por resolver. No se usa hasta que alguien lo revise y lo apruebe.',
    pideNota: true,
    seUsa: false,
    fuente: 'Página del programa, checklist semanal'
  },
  {
    clave: 'retirado',
    titulo: 'Retirado',
    boton: 'Retirar',
    detalle:
      'Golpe, daño, duda crítica o fin de su vida útil. Sale de servicio de inmediato: se etiqueta NO USAR, se registra y se inutiliza.',
    pideNota: true,
    seUsa: false,
    fuente: 'Evaluación de guías, set 2, pregunta 9, y set 3, pregunta 4'
  }
];

// Motivos de baja del formulario oficial de mantención. `oficial` es el código que usa su planilla.
export const MOTIVOS_BAJA = [
  { clave: 'fin-vida-util', titulo: 'Terminó su vida útil', oficial: 'fin_vida_util' },
  { clave: 'dano-detectado', titulo: 'Daño detectado', oficial: 'danio_detectado' },
  { clave: 'retiro-preventivo', titulo: 'Retiro preventivo', oficial: 'retiro_preventivo' }
];

export const REGLAS_EQUIPO = [
  {
    texto: 'Revisión de todo el equipo una vez a la semana, los lunes.',
    fuente: 'Página del programa, checklist semanal'
  },
  {
    texto: 'Revisa el equipo antes, durante y después de cada actividad.',
    fuente: 'Evaluación de guías, set 4, pregunta 10'
  },
  {
    texto:
      'Si un niño trae equipo propio, el guía a cargo lo aprueba o lo rechaza antes de empezar.',
    fuente: 'RTP, competencia 2; Evaluación de guías, set 2, pregunta 2'
  },
  {
    texto: 'Si se rechaza, usa equipo del programa o no hace esa actividad.',
    fuente: 'Evaluación de guías, set 6, pregunta 11'
  },
  {
    texto: 'El botiquín lleva solo insumos: vendas, gasas, manta térmica. Sin medicamentos.',
    fuente: 'PPMR 2.10; Evaluación de guías, set 3, pregunta 11'
  },
  {
    texto: 'Radios y teléfonos: batería, señal y prueba de contacto antes de salir.',
    fuente: 'PPMR 2.11'
  }
];

// Columnas de la planilla oficial de inventario (CSV), en su orden, para poder importarla.
export const COLUMNAS_INVENTARIO = [
  'nuc',
  'numero_serie',
  'marca',
  'tipo_codigo',
  'tipo',
  'modelo',
  'ubicacion',
  'anio_fabricacion',
  'fecha_ingreso_dia',
  'fecha_ingreso_mes',
  'fecha_ingreso_anio',
  'fecha_salida_dia',
  'fecha_salida_mes',
  'fecha_salida_anio',
  'comentario_salida',
  'dado_baja_por_nombre',
  'dado_baja_por_rut'
];

export function tipoEquipo(clave) {
  return TIPOS_EQUIPO.find(t => t.clave === clave) || null;
}

export function estadoRevision(clave) {
  return ESTADOS_REVISION.find(e => e.clave === clave) || null;
}
