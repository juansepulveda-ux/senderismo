// Documentos firmados de ejemplo, uno por tipo, con la forma exacta que espera
// assets/js/comun/documento-vista.js. Todas las personas, RUT y teléfonos son inventados.
import { createHash } from 'node:crypto';
import { copiaParaFamilia } from '../assets/js/comun/documento-vista.js';
import { PUNTOS_CHECKLIST, seguimientoOficial } from '../assets/js/comun/checklist.js';
import { NOMBRES_HITOS } from '../assets/js/comun/programa.js';
import { CASILLAS_FIRMA, RIESGOS, VERSION_TEXTOS } from '../assets/js/comun/textos-legales.js';
import { SETS, corregir } from '../lib/evaluacion-preguntas.js';

// Firma inventada: dos trazos con curvas y un punto, en un cuadro del tamaño de un iPhone.
export function firmaEjemplo(semilla = 1) {
  const onda = (n, x0, paso, amplitud, desfase) =>
    Array.from({ length: n }, (_, i) => [
      Math.round(x0 + i * paso + Math.sin(i / 2 + desfase) * 9),
      Math.round(80 + Math.sin(i / 2.3 + semilla + desfase) * amplitud * (1 - i / (n * 1.6)))
    ]).flat();
  return {
    w: 326,
    h: 160,
    trazos: [onda(60, 40, 3.6, 46, 0), onda(24, 70, 7.5, 9, 2), [262, 48, 262, 49]]
  };
}

const EQUIPO = [
  { nombre: 'Camila Rivas', rol: 'jefe', funciones: [], contacto: '+56 9 0000 0001' },
  {
    nombre: 'Pedro Salas',
    rol: 'asistente',
    funciones: ['auxilios', 'equipos'],
    contacto: '+56 9 0000 0002'
  },
  {
    nombre: 'Nicolás Ortiz',
    rol: 'asistente',
    funciones: ['comunicaciones'],
    contacto: '+56 9 0000 0003'
  }
];

const tiempo = (temp, texto, en) => ({
  fuente: 'met',
  en,
  ahora: { temp, viento: 12, lluvia: 0, texto },
  max: 29,
  lluviaDia: 0,
  vientoMax: 21,
  tormenta: false,
  uv: 9.4
});

const DETALLES = {
  ratio: '3 guías para 13 niños',
  fichas: '13 de 13 firmadas',
  roles: 'Jefe de salida, primeros auxilios, comunicaciones y equipos',
  tiempo: '19 °C, despejado, viento 12 km/h'
};

const datosChecklist = {
  bloque: 'Semana 2',
  programa: 'Senderismo',
  lugar: 'Morro las Papas',
  encuentro: 'Muro Mall Sport',
  jefe: 'Camila Rivas',
  participantes: 13,
  ausentes: 1,
  equipo: EQUIPO,
  horarios: { reunion: '08:00', salida: '09:00', retiro: '16:00' },
  tiempo: tiempo(19, 'Despejado', '2027-01-13T11:31:00.000Z'),
  puntos: PUNTOS_CHECKLIST.map(({ clave, grupo, titulo, detalle, automatico }) => ({
    clave,
    grupo,
    titulo,
    detalle: DETALLES[clave] || detalle,
    ok: true,
    automatico,
    nota: clave === 'comunicaciones' ? 'Radio 2 con batería a la mitad' : '',
    en: '2027-01-13T11:40:00.000Z',
    porNombre: automatico ? '' : 'Pedro Salas'
  })),
  condiciones: [
    {
      clave: 'lluvia',
      titulo: 'Lluvia',
      limite: 'No se sale con 5 mm o más',
      valor: '0 mm',
      ok: true
    },
    {
      clave: 'temperatura',
      titulo: 'Temperatura máxima',
      limite: 'No se sale sobre 35 °C',
      valor: '29 °C',
      ok: true
    },
    {
      clave: 'tormenta',
      titulo: 'Tormenta o viento fuerte',
      limite: 'Con tormenta eléctrica, nunca',
      valor: 'No',
      ok: true
    },
    {
      clave: 'sendero',
      titulo: 'Sendero',
      limite: 'Sin derrumbes ni bloqueos',
      valor: 'Abierto',
      ok: true
    },
    {
      clave: 'material',
      titulo: 'Equipo y material',
      limite: '3 guías, botiquín y radios',
      valor: 'Completo',
      ok: true
    }
  ],
  decision: {
    sale: true,
    en: '2027-01-13T11:52:00.000Z',
    motivo: '',
    texto:
      'Checklist de salida firmado, todo en regla. Está despejado y con 19 °C. Partimos a las 09:00 hacia Morro las Papas.'
  },
  excepcionFichas: null,
  notas: ''
};

const NINOS = [
  ['Martina Soto Pérez', 'Paula Soto', 'Mamá', '16:12'],
  ['Emilia Fuentes Rojas', 'Andrea Rojas', 'Mamá', '16:14'],
  ['Vicente Lagos Mena', 'Rodrigo Lagos', 'Papá', '16:09'],
  ['Joaquín Herrera Ñancupil', 'Elisa Ñancupil', 'Abuela', '16:20']
];

const conteo = (en, n = 4) => ({ en, n, total: 4, completo: n === 4, texto: '' });
const CONTEOS = [
  conteo('2027-01-13T12:01:00.000Z'),
  conteo('2027-01-13T13:10:00.000Z'),
  conteo('2027-01-13T14:06:00.000Z'),
  conteo('2027-01-13T16:03:00.000Z')
];
const AGUAS = [{ en: '2027-01-13T12:45:00.000Z' }, { en: '2027-01-13T14:10:00.000Z' }];
const IDS = NINOS.map((_, i) => `n${i + 1}`);
// Lo justo de la jornada (contrato 5.4) para calcular los bloques C y D del formulario oficial.
const JORNADA = {
  tipoReal: 'cerro',
  asistencia: Object.fromEntries(IDS.map(nid => [nid, { estado: 'presente' }])),
  entregas: Object.fromEntries(IDS.map(nid => [nid, {}])),
  eventos: [
    ...CONTEOS.map(c => ({ tipo: 'conteo', ...c })),
    ...AGUAS.map(a => ({ tipo: 'agua', ...a }))
  ],
  ruta: {
    salida: '2027-01-13T12:02:00.000Z',
    cumbre: '2027-01-13T14:05:00.000Z',
    llegada: '2027-01-13T16:04:00.000Z'
  },
  tiempo: {},
  decision: { docId: 'd00checklist' },
  cierre: { docId: 'd000registro', material: 'Falta reponer 1 manta térmica' }
};

const datosRegistro = {
  fecha: '2027-01-13',
  tipo: 'cerro',
  programa: 'Senderismo',
  bloque: 'Semana 2',
  lugar: 'Morro las Papas',
  nombresHitos: NOMBRES_HITOS['morro-las-papas'],
  jefe: 'Camila Rivas',
  participantes: 4,
  ausentes: 1,
  ratio: '1 guía cada 2 niños',
  equipo: EQUIPO,
  reunion: '08:00',
  salida: '2027-01-13T12:02:00.000Z',
  inicioActividad: '09:02',
  cumbre: '2027-01-13T14:05:00.000Z',
  bajada: '2027-01-13T15:01:00.000Z',
  finActividad: '13:04',
  retorno: '2027-01-13T16:04:00.000Z',
  cierreEntrega: '16:24',
  tiempo: tiempo(27, 'Despejado', '2027-01-13T17:00:00.000Z'),
  ruta: 'Mall Sport, Morro las Papas, Mall Sport',
  avisosBase: [
    { en: '2027-01-13T12:02:00.000Z', texto: 'Salida' },
    { en: '2027-01-13T14:05:00.000Z', texto: 'Cumbre' },
    { en: '2027-01-13T16:04:00.000Z', texto: 'Llegada a Mall Sport' }
  ],
  controles: 'Conteos periódicos, pausas de agua, bloqueador en la cumbre y ritmo según el grupo.',
  conteos: CONTEOS,
  aguas: AGUAS,
  seguimiento: seguimientoOficial(JORNADA, {
    incidentes: [{ estado: 'abierto' }]
  }),
  incidentes: [
    { id: 'iabc', titulo: 'Rasmillón en la rodilla', gravedad: 'leve', estado: 'abierto' }
  ],
  entregas: NINOS.map(([nombre, persona, relacion, hora], i) => ({
    nid: `n${i + 1}`,
    nombre,
    en: `2027-01-13T19:${hora.slice(3)}:00.000Z`,
    a: { nombre: persona, relacion, rut: '11111111-1' },
    otra:
      relacion === 'Abuela'
        ? {
            llamadoA: 'Marcela Herrera (mamá)',
            autorizadoPor: 'Marcela Herrera',
            en: '2027-01-13T19:18:00.000Z'
          }
        : null
  })),
  notas:
    'Bajamos 10 minutos antes por el calor. La próxima vez conviene partir a las 08:45 y hacer una pausa más en la subida.',
  material: 'Falta reponer 1 manta térmica.',
  fotos: ['f1', 'f2']
};

// Texto oficial de la ficha del programa.
const fraseDe = clave => CASILLAS_FIRMA.find(c => c.clave === clave).texto;

const datosFicha = {
  datos: {
    nombre: 'Martina Soto Pérez',
    rut: '22222222-2',
    nacionalidad: 'Chilena',
    nacimiento: '2017-05-02',
    telefono: '+56 9 0000 0010',
    correo: 'paula.soto@ejemplo.cl',
    direccion: 'Pasaje Los Ñirres 123, depto. 45, Las Condes',
    experiencia: 'ninguna',
    emergencia: { nombre: 'Paula Soto', relacion: 'Mamá', telefono: '+56 9 0000 0010' }
  },
  salud: {
    alergia: { si: true, texto: 'Picaduras de insectos' },
    condicion: { si: false, texto: '' },
    medicamento: {
      si: true,
      texto: 'Antihistamínico, si la pica un insecto. Lo lleva en la mochila.'
    },
    lesion: { si: false, texto: '' },
    alimentacion: 'Vegetariana',
    otros: ''
  },
  retiro: {
    autorizados: [
      {
        id: 'r1',
        nombre: 'Rosa Pérez',
        relacion: 'Abuela',
        rut: '12345678-5',
        telefono: '+56 9 0000 0011'
      }
    ]
  },
  riesgos: {
    acepta: true,
    ubicacion: true,
    fotos: false,
    apoderado: 'Paula Soto',
    apoderadoRut: '11111111-1'
  },
  apoderados: [
    {
      nombre: 'Paula Soto',
      relacion: 'Mamá',
      telefono: '+56 9 0000 0010',
      correo: 'paula.soto@ejemplo.cl'
    }
  ],
  bloque: 'Semana 2',
  desde: '2027-01-11',
  hasta: '2027-01-15',
  actividad: 'Senderismo y escalada',
  horario: '09:00 a 16:30. Miércoles y viernes, desde las 08:00',
  lugares: [
    { nombre: 'Morro las Papas', encuentro: 'Muro Mall Sport' },
    { nombre: 'Camino Juan Pablo II, sector Jurassic', encuentro: 'Camino Juan Pablo II' }
  ],
  guia: { nombre: 'Camila Rivas', rut: '12345678-5' },
  seguro: 'Accidentes personales, 500 UF. Corredora de Ejemplo Ltda.',
  textos: {
    acepta: fraseDe('acepta'),
    ubicacion: fraseDe('ubicacion'),
    fotos: fraseDe('fotos'),
    version: VERSION_TEXTOS,
    inicio: RIESGOS.inicio,
    puntos: RIESGOS.puntos.map(({ titulo, texto }) => ({ titulo, texto })),
    aceptacion: RIESGOS.aceptacion
  }
};

const datosIncidente = {
  programa: 'Senderismo',
  bloque: 'Semana 2',
  guia: 'Camila Rivas',
  guiaContacto: '+56 9 0000 0001',
  ocurrio: '2027-01-13T14:22:00.000Z',
  lugar: 'Morro las Papas, bajada del sendero principal',
  comuna: 'Las Condes',
  region: 'Región Metropolitana',
  sector: 'Segundo mirador',
  punto: { lat: -33.39012, lon: -70.50123 },
  afectadosNinos: 1,
  afectadosGuias: 0,
  personas: [{ id: 'n3', nombre: 'Vicente Lagos Mena', rol: 'nino', edad: 8 }],
  testigos: ['Pedro Salas'],
  descripcion:
    'Vicente pisó una piedra suelta en la bajada, resbaló y se apoyó en la rodilla derecha. Se levantó solo.\nEl grupo se detuvo en el segundo mirador mientras lo revisábamos.',
  accion:
    'Pedro limpió la herida con suero y puso un parche. Descansó 10 minutos y siguió caminando sin dolor. Se avisó a Base a las 11:30.',
  gravedad: 'leve',
  causas: 'Piedra suelta en un tramo con pendiente.',
  danos: 'Rasmillón leve en la rodilla derecha. Sin daños materiales.',
  correctivas: 'Bajar ese tramo de a uno y con un guía en la parte de abajo.',
  correctivasResponsable: 'Nicolás Ortiz',
  correctivasFecha: '2027-01-20',
  familiasAvisadas: [
    {
      nid: 'n3',
      nino: 'Vicente Lagos',
      en: '2027-01-13T14:40:00.000Z',
      a: 'Rodrigo Lagos (papá)',
      por: 'Camila Rivas'
    }
  ],
  corrige: null,
  fotos: []
};

const TIPOS_EQUIPO = [
  ['arnes', 'Petzl', '8003-1', 2022],
  ['casco', 'Petzl', 'Boreo', 2023],
  ['mosqueton', 'Black Diamond', 'HotForge', 2024],
  ['cuerda', 'Beal', 'Karma 9.8 de 60 m', 2024]
];
const datosEquipamiento = {
  bloque: 'Semana 2',
  fecha: '2027-01-11',
  notas: 'Falta comprar 2 cascos talla S.',
  items: Array.from({ length: 38 }, (_, i) => {
    const [tipo, marca, modelo, fabricado] = TIPOS_EQUIPO[i % 4];
    return {
      id: `r${i + 1}`,
      nuc: `NUC-${String(i + 1).padStart(4, '0')}`,
      serie: `22D0${398482522 + i}`,
      marca,
      tipo,
      modelo,
      ubicacion: i % 3 ? 'Bodega del muro' : 'Airtrail y Tirolesa',
      fabricado: i === 21 ? 2014 : fabricado,
      ingreso: '2024-01-21',
      estado: i === 21 ? 'retirado' : i === 9 ? 'cuarentena' : 'aprobado',
      ...(i === 21 && { motivo: 'fin-vida-util' }),
      nota:
        i === 21
          ? 'Además tiene la visera trizada. Se corta la correa y se elimina.'
          : i === 9
            ? 'Costura del portamaterial suelta'
            : ''
    };
  })
};

const respuestas = Object.fromEntries(SETS[1].map(p => [p.id, p.correctas]));
respuestas.s1q3 = ['a'];
respuestas.s1q7 = [];
const { detalle, ...puntaje } = corregir(1, respuestas);
const datosEvaluacion = {
  ...puntaje,
  aprobacion: 80,
  rol: 'Primeros auxilios',
  correo: 'pedro.salas@ejemplo.cl',
  intento: 1,
  preguntas: detalle.map((d, i) => {
    const { tipo, texto, opciones } = SETS[1][i];
    return { ...d, tipo, texto, opciones };
  })
};

// Igual que la huella del contrato 5.6: sha256 del JSON con las claves ordenadas.
const ordenar = v =>
  Array.isArray(v)
    ? v.map(ordenar)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map(c => [c, ordenar(v[c])])
        )
      : v;

export function documentoEjemplo(tipo, cambios = {}, datos = {}) {
  const base = structuredClone(EJEMPLOS_DATOS[tipo]);
  const completos = { ...base.datos, ...datos };
  const doc = {
    id: base.id,
    tipo,
    titulo: base.titulo,
    sid: 's00000000001',
    fecha: base.fecha,
    lugar: base.lugar,
    nid: base.nid || null,
    creadoEn: base.creadoEn,
    firmadoPor: base.firmadoPor,
    firma: firmaEjemplo(base.titulo.length),
    datos: completos,
    familia: copiaParaFamilia(tipo, completos),
    ...cambios
  };
  const huella = createHash('sha256')
    .update(JSON.stringify(ordenar(doc)))
    .digest('hex');
  return { ...doc, huella };
}

const CAMILA = { id: 't1', nombre: 'Camila Rivas', rut: '12345678-5', cargo: 'Jefa de salida' };
const PEDRO = { id: 't2', nombre: 'Pedro Salas', rut: '11111111-1', cargo: 'Asistente' };

export const EJEMPLOS_DATOS = {
  checklist: {
    id: 'd00checklist',
    titulo: 'Checklist de salida',
    fecha: '2027-01-13',
    lugar: 'Morro las Papas',
    creadoEn: '2027-01-13T11:52:00.000Z',
    firmadoPor: CAMILA,
    datos: datosChecklist
  },
  registro: {
    id: 'd000registro',
    titulo: 'Registro de jornada',
    fecha: '2027-01-13',
    lugar: 'Morro las Papas',
    creadoEn: '2027-01-13T19:31:00.000Z',
    firmadoPor: CAMILA,
    datos: datosRegistro
  },
  ficha: {
    id: 'd000000ficha',
    titulo: 'Ficha de inscripción y aceptación de riesgos',
    fecha: '2027-01-08',
    lugar: 'Muro Mall Sport',
    nid: 'n1',
    creadoEn: '2027-01-08T23:15:00.000Z',
    firmadoPor: { id: 'p1', nombre: 'Paula Soto', rut: '11111111-1', cargo: 'Mamá' },
    datos: datosFicha
  },
  previo: {
    id: 'd000000previ',
    titulo: 'Documento firmado en la reserva',
    fecha: '2026-11-12',
    nid: 'n1',
    creadoEn: '2026-11-12T15:20:00.000Z',
    firmadoPor: { id: null, nombre: 'Paula Soto', rut: '11111111-1', cargo: 'Apoderado' },
    datos: {
      nino: { nombre: 'Martina Soto Pérez' },
      bloque: 'Semana 2',
      reserva: 'reserva-de-prueba',
      traidoEn: '2027-01-05T14:00:00.000Z',
      archivo: { aid: 'a00000000001', tipo: 'application/pdf', peso: 1000, sha256: 'a'.repeat(64) }
    }
  },
  incidente: {
    id: 'd00incidente',
    titulo: 'Registro de incidente',
    fecha: '2027-01-13',
    lugar: 'Morro las Papas',
    nid: 'n3',
    creadoEn: '2027-01-14T00:10:00.000Z',
    firmadoPor: CAMILA,
    datos: datosIncidente
  },
  equipamiento: {
    id: 'dequipamient',
    titulo: 'Revisión de equipamiento',
    fecha: '2027-01-11',
    lugar: 'Muro Mall Sport',
    creadoEn: '2027-01-11T12:20:00.000Z',
    firmadoPor: PEDRO,
    datos: datosEquipamiento
  },
  evaluacion: {
    id: 'd0evaluacion',
    titulo: 'Evaluación de guías',
    fecha: '2027-01-04',
    lugar: '',
    creadoEn: '2027-01-04T15:42:00.000Z',
    firmadoPor: PEDRO,
    datos: datosEvaluacion
  }
};

// El miércoles con todas sus horas, como lo deja administración: la plantilla trae solo la llegada y el
// retiro, y sin horas de cumbre y de llegada no hay estimaciones que probar.
export const HORAS_CERRO = {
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
  ]
};
