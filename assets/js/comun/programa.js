// Plantilla de la semana. Los horarios y actividades son los del cronograma de la página oficial
// del programa; los días de semana se cruzaron con la ficha de inscripción. Administración puede
// cambiar cada día al configurar la semana.
// La forma de cada día es la de 5.1 en docs/ARQUITECTURA.md, sin fecha, jefe ni equipo.

export const LUGARES = [
  {
    id: 'mall-sport',
    nombre: 'Muro Mall Sport',
    tipo: 'muro',
    comuna: 'Las Condes',
    direccion: 'Av. Las Condes 13451, local AC01',
    encuentro: 'Muro Mall Sport',
    mapa: null
  },
  {
    id: 'las-varas',
    nombre: 'Cerro Las Varas',
    tipo: 'cerro',
    comuna: 'Las Condes',
    direccion: 'San Carlos de Apoquindo, acceso por Av. La Plaza 500',
    encuentro: 'Muro Mall Sport',
    mapa: null
  },
  {
    id: 'jurassic',
    nombre: 'Jurassic',
    tipo: 'cerro',
    comuna: 'Lo Barnechea',
    direccion: 'Sector Huinganal, final de Av. Juan Pablo II',
    encuentro: 'Camino Juan Pablo II',
    mapa: 'https://maps.app.goo.gl/8gHzPPA21xdf1APy8'
  }
];

export function lugar(id) {
  return LUGARES.find(l => l.id === id) || null;
}

// Cómo se llama cada hito según el lugar. En Jurassic no hay cumbre: ese hito es la llegada al
// sector de escalada, y así hay que nombrarlo en la pantalla y en los avisos.
export const NOMBRES_HITOS = {
  'las-varas': {
    salida: 'Salida al cerro',
    cumbre: 'Cumbre',
    bajada: 'Bajada',
    llegada: 'Llegada a Mall Sport'
  },
  jurassic: {
    salida: 'Salida al sector',
    cumbre: 'Llegada al sector de escalada',
    bajada: 'Regreso',
    llegada: 'Llegada a Mall Sport'
  }
};

export const PLANTILLA_SEMANA = [
  {
    dia: 'lunes',
    tipo: 'muro',
    titulo: 'Escalada en ruta',
    lugarId: 'mall-sport',
    lugar: 'Muro Mall Sport',
    encuentro: 'Muro Mall Sport',
    inicio: '09:00',
    termino: '16:30',
    retiro: '16:00',
    programa: [
      { hora: '09:00', titulo: 'Recepción, bienvenida y kits', clave: 'recepcion' },
      { hora: '09:30', titulo: 'Introducción a la escalada deportiva', clave: null },
      { hora: '11:30', titulo: 'Tirolesa', clave: null },
      { hora: '12:00', titulo: 'Nociones básicas de senderismo', clave: null },
      { hora: '12:30', titulo: 'Dinámica de ruta por equipos', clave: null },
      { hora: '13:30', titulo: 'Almuerzo grupal', clave: null },
      { hora: '14:30', titulo: 'Actividad extra', clave: null },
      { hora: '16:00', titulo: 'Cierre grupal y retiro', clave: 'retiro' }
    ],
    planB: []
  },
  {
    dia: 'martes',
    tipo: 'muro',
    titulo: 'Boulder y Airtrail',
    lugarId: 'mall-sport',
    lugar: 'Muro Mall Sport',
    encuentro: 'Muro Mall Sport',
    inicio: '09:00',
    termino: '16:30',
    retiro: '16:00',
    programa: [
      { hora: '09:00', titulo: 'Recepción y bienvenida', clave: 'recepcion' },
      { hora: '09:30', titulo: 'Fundamentos de boulder', clave: null },
      { hora: '10:30', titulo: 'Formación de equipos', clave: null },
      { hora: '11:00', titulo: 'Airtrail', clave: null },
      { hora: '12:00', titulo: 'Dinámica de boulder por equipos', clave: null },
      { hora: '13:00', titulo: 'Almuerzo grupal', clave: null },
      { hora: '14:00', titulo: 'Actividad extra', clave: null },
      { hora: '16:00', titulo: 'Cierre grupal y retiro', clave: 'retiro' }
    ],
    planB: []
  },
  {
    dia: 'miercoles',
    tipo: 'cerro',
    titulo: 'Senderismo',
    lugarId: 'las-varas',
    lugar: 'Cerro Las Varas',
    encuentro: 'Muro Mall Sport',
    inicio: '08:00',
    termino: '16:30',
    retiro: '16:00',
    programa: [
      { hora: '08:00', titulo: 'Recepción en Muro Mall Sport', clave: 'recepcion' },
      { hora: '08:30', titulo: 'Preparación y calentamiento', clave: null },
      { hora: '09:00', titulo: 'Caminata guiada y orientación', clave: 'salida' },
      { hora: '11:00', titulo: 'Descanso y colación en la cumbre', clave: 'cumbre' },
      { hora: '12:00', titulo: 'Retorno a Mall Sport', clave: 'bajada' },
      { hora: '13:00', titulo: 'Llegada y almuerzo grupal', clave: 'llegada' },
      { hora: '15:00', titulo: 'Actividad extra', clave: null },
      { hora: '16:00', titulo: 'Cierre grupal y retiro', clave: 'retiro' }
    ],
    // Los documentos no traen un plan B. Es una propuesta con actividades oficiales de otros días.
    planB: [
      { hora: '09:00', titulo: 'Boulder en equipos' },
      { hora: '11:30', titulo: 'Escalada en ruta' },
      { hora: '13:00', titulo: 'Almuerzo grupal' },
      { hora: '15:00', titulo: 'Actividad extra' },
      { hora: '16:00', titulo: 'Retiro en Muro Mall Sport' }
    ]
  },
  {
    dia: 'jueves',
    tipo: 'muro',
    titulo: 'Boulder, Airtrail y Tirolesa',
    lugarId: 'mall-sport',
    lugar: 'Muro Mall Sport',
    encuentro: 'Muro Mall Sport',
    inicio: '09:00',
    termino: '16:30',
    retiro: '16:00',
    programa: [
      { hora: '09:00', titulo: 'Recepción', clave: 'recepcion' },
      { hora: '09:30', titulo: 'Boulder colaborativo', clave: null },
      { hora: '10:30', titulo: 'Airtrail y Tirolesa', clave: null },
      { hora: '11:30', titulo: 'Reto en ruta', clave: null },
      { hora: '12:30', titulo: 'Premiación', clave: null },
      { hora: '13:00', titulo: 'Preparación para el boulder en roca', clave: null },
      { hora: '14:00', titulo: 'Almuerzo grupal', clave: null },
      { hora: '15:00', titulo: 'Actividad extra', clave: null },
      { hora: '16:00', titulo: 'Cierre grupal y retiro', clave: 'retiro' }
    ],
    planB: []
  },
  {
    dia: 'viernes',
    tipo: 'cerro',
    titulo: 'Boulder en roca',
    lugarId: 'jurassic',
    lugar: 'Jurassic',
    encuentro: 'Camino Juan Pablo II',
    inicio: '08:00',
    termino: '16:30',
    retiro: '16:00',
    programa: [
      { hora: '08:00', titulo: 'Reunión en el punto de encuentro', clave: 'recepcion' },
      { hora: '08:30', titulo: 'Traslado al sector', clave: 'salida' },
      { hora: '09:30', titulo: 'Escalada en roca natural', clave: 'cumbre' },
      { hora: '13:30', titulo: 'Regreso a Mall Sport', clave: 'bajada' },
      { hora: '14:30', titulo: 'Cierre final, certificados y foto grupal', clave: 'llegada' },
      { hora: '16:00', titulo: 'Despedida y retiro', clave: 'retiro' }
    ],
    // Propuesta, igual que la del miércoles. Ojo: ese día el encuentro es en Juan Pablo II, así que
    // al suspender hay que avisar a las familias que lleguen directo al muro.
    planB: [
      { hora: '09:00', titulo: 'Recepción en Muro Mall Sport' },
      { hora: '09:30', titulo: 'Boulder en equipos' },
      { hora: '11:30', titulo: 'Escalada en ruta' },
      { hora: '13:00', titulo: 'Almuerzo grupal' },
      { hora: '14:30', titulo: 'Cierre final, certificados y foto grupal' },
      { hora: '16:00', titulo: 'Retiro en Muro Mall Sport' }
    ]
  }
];

// Equipo personal de la ficha técnica, con el agua que recomienda la página para días de cerro.
export const QUE_LLEVAR_CERRO = [
  'Agua: 2 litros o más',
  'Bloqueador SPF 50+, jockey y lentes de sol con filtro UV',
  'Zapatillas de trekking o deportivas con buen agarre',
  'Ropa deportiva cómoda y una capa de abrigo ligera',
  'Mochila chica, de unos 15 litros',
  'Colación y almuerzo'
];

// Los documentos dan una sola lista para todo el programa. Esta versión corta es una propuesta.
export const QUE_LLEVAR_MURO = [
  'Agua: 1 litro o más',
  'Ropa deportiva cómoda',
  'Zapatillas deportivas',
  'Colación y almuerzo'
];

const copiar = v => JSON.parse(JSON.stringify(v));

// Copia de la plantilla de un día (0 = lunes … 4 = viernes), lista para guardarla en la semana.
export function plantillaDia(indice) {
  const base = PLANTILLA_SEMANA[indice];
  if (!base) return null;
  const { dia: _dia, ...resto } = copiar(base);
  return { ...resto, jefe: null, equipo: [] };
}
