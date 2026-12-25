// Plantilla de la semana, según la página del programa 2027
// (entretenciones-mallsport.vercel.app/climbing-camp): cinco días de 08:30 a 16:00. La página no publica
// un detalle hora por hora, así que acá solo van la llegada y el retiro; administración lo completa si
// quiere. La forma de cada día es la de 5.1 en docs/ARQUITECTURA.md, sin fecha, jefe ni equipo.

export const LUGARES = [
  {
    id: 'mall-sport',
    nombre: 'Muro Mall Sport',
    tipo: 'muro',
    comuna: 'Las Condes',
    direccion: 'Av. Las Condes 13451, local AC01',
    encuentro: 'Muro Mall Sport',
    mapa: 'https://maps.google.com/maps?q=Mall+Sport,+Av.+Las+Condes+13451,+Las+Condes'
  },
  {
    id: 'morro-las-papas',
    nombre: 'Morro las Papas',
    tipo: 'cerro',
    comuna: 'Las Condes',
    direccion: 'Parque Natural La Plaza Sur',
    encuentro: 'Muro Mall Sport',
    mapa: 'https://maps.google.com/maps?q=Parque+Natural+La+Plaza+Sur'
  },
  // El miércoles se va a uno de los dos cerros. Las Varas es el de los planes de 2026: su acceso y el
  // enlace de encuentro son los del PRE 3.11.
  {
    id: 'cerro-las-varas',
    nombre: 'Cerro Las Varas',
    tipo: 'cerro',
    comuna: 'Las Condes',
    direccion: 'Av. La Plaza 500, San Carlos de Apoquindo',
    encuentro: 'Muro Mall Sport',
    mapa: 'https://maps.app.goo.gl/rrixz9zeBRFDxifA8'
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
  'morro-las-papas': {
    salida: 'Salida al cerro',
    cumbre: 'Cumbre',
    bajada: 'Bajada',
    llegada: 'Llegada a Mall Sport'
  },
  'cerro-las-varas': {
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

const HORARIO = { inicio: '08:30', termino: '16:00', retiro: '16:00' };
const llegadaYRetiro = llegada => [
  { hora: '08:30', titulo: llegada, clave: 'recepcion' },
  { hora: '16:00', titulo: 'Retiro', clave: 'retiro' }
];
// La página dice que los días de cerro se pueden cambiar por el tiempo, sin decir por qué. Es una
// propuesta con actividades de los otros días. Ojo: el viernes el encuentro es en Juan Pablo II, así
// que al suspender hay que avisar a las familias que lleguen directo al muro.
const PLAN_B = [
  { hora: '08:30', titulo: 'Recepción en Muro Mall Sport' },
  { hora: '09:00', titulo: 'Boulder en equipos' },
  { hora: '11:30', titulo: 'Escalada en ruta' },
  { hora: '13:00', titulo: 'Almuerzo' },
  { hora: '16:00', titulo: 'Retiro en Muro Mall Sport' }
];

export const PLANTILLA_SEMANA = [
  {
    dia: 'lunes',
    tipo: 'muro',
    titulo: 'Escalada en ruta',
    lugarId: 'mall-sport',
    lugar: 'Muro Mall Sport',
    encuentro: 'Muro Mall Sport',
    ...HORARIO,
    programa: llegadaYRetiro('Recepción en Muro Mall Sport'),
    planB: []
  },
  {
    dia: 'martes',
    tipo: 'muro',
    titulo: 'Boulder',
    lugarId: 'mall-sport',
    lugar: 'Muro Mall Sport',
    encuentro: 'Muro Mall Sport',
    ...HORARIO,
    programa: llegadaYRetiro('Recepción en Muro Mall Sport'),
    planB: []
  },
  {
    dia: 'miercoles',
    tipo: 'cerro',
    titulo: 'Senderismo',
    lugarId: 'morro-las-papas',
    lugar: 'Morro las Papas',
    encuentro: 'Muro Mall Sport',
    ...HORARIO,
    programa: llegadaYRetiro('Encuentro en Muro Mall Sport'),
    planB: PLAN_B
  },
  {
    dia: 'jueves',
    tipo: 'muro',
    titulo: 'Dinámicas de escalada y almuerzo en Taringüita',
    lugarId: 'mall-sport',
    lugar: 'Muro Mall Sport',
    encuentro: 'Muro Mall Sport',
    ...HORARIO,
    programa: llegadaYRetiro('Recepción en Muro Mall Sport'),
    planB: []
  },
  {
    dia: 'viernes',
    tipo: 'cerro',
    titulo: 'Boulder en roca',
    lugarId: 'jurassic',
    lugar: 'Jurassic',
    encuentro: 'Camino Juan Pablo II',
    ...HORARIO,
    programa: llegadaYRetiro('Encuentro en Camino Juan Pablo II'),
    planB: PLAN_B
  }
];

// «Sugerencias de ropa y equipo» y «Alimentación e hidratación» de la página del programa.
export const QUE_LLEVAR_CERRO = [
  'Agua: 2 a 2,5 litros',
  'Bloqueador SPF 50+, jockey o sombrero y lentes con filtro UV',
  'Zapatillas de trekking con suela adherente y calcetines delgados',
  'Polera manga corta, pantalón de trekking o short deportivo y una capa ligera extra',
  'Mochila de 15 litros',
  'Bastones de trekking',
  'Colación y almuerzo: frutos secos, fruta, sándwich o barritas'
];

// La página da una sola lista para todo el programa. Esta versión corta es una propuesta.
export const QUE_LLEVAR_MURO = [
  'Agua: 1 litro',
  'Ropa deportiva cómoda',
  'Zapatillas deportivas',
  'Colación y almuerzo. El jueves el almuerzo está incluido'
];

const copiar = v => JSON.parse(JSON.stringify(v));

// Copia de la plantilla de un día (0 = lunes … 4 = viernes), lista para guardarla en la semana.
export function plantillaDia(indice) {
  const base = PLANTILLA_SEMANA[indice];
  if (!base) return null;
  const { dia: _dia, ...resto } = copiar(base);
  return { ...resto, jefe: null, equipo: [] };
}
