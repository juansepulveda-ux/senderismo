// Personas, lugares y servicios inventados de la demostración (tests/demo.js). No trae pruebas.
//
// Los RUT están fuera de los que se han entregado y los teléfonos no existen. Nada de esto sale a
// internet: el pronóstico y el ERP de la demostración se responden acá mismo.
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { decodificarLinea, desproyectar } from '../assets/js/base/mapa.js';
import { fechaDe, instanteDe, sumarDias } from '../assets/js/comun/fechas.js';
import { validarRut } from '../assets/js/comun/rut.js';
import { SETS } from '../lib/evaluacion-preguntas.js';
import { ahora } from '../lib/reloj.js';

export const rut = numero => [...'0123456789K'].map(dv => `${numero}-${dv}`).find(validarRut);
export const fono = n => `+5690000${String(n).padStart(4, '0')}`;

// ---- Personas ------------------------------------------------------------------------------------

export const ADMINISTRA = 'Rocío Vera';
// La clave de Sofía falta a propósito: todavía no usa su invitación.
export const EQUIPO = Object.fromEntries(
  Object.entries({
    camila: { nombre: 'Camila Rivas', cargo: 'Guía de montaña', clave: 'cumbre lenga 47' },
    pedro: { nombre: 'Pedro Salas', cargo: 'Instructor', clave: 'cumbre peumo 58' },
    nicolas: { nombre: 'Nicolás Ortiz', cargo: 'Instructor', clave: 'cumbre quillay 69' },
    sofia: { nombre: 'Sofía Muñoz', cargo: 'Instructora' }
  }).map(([clave, p], i) => [clave, { ...p, rut: rut(40000001 + i), telefono: fono(i + 1) }])
);

// Niño: [nombre, edad, quién lo trae, relación, otros datos de su ficha]
const SEGUNDA = {
  amanda: ['Amanda Silva', 8, 'Carla Silva', 'Mamá', { otra: ['Teresa Silva', 'Abuela'] }],
  antonia: ['Antonia Vera', 11, 'Lorena Vera', 'Mamá'],
  benjamin: ['Benjamín Rojas', 8, 'Marcela Rojas', 'Mamá', { alergia: 'Maní' }],
  emilia: [
    'Emilia Fuentes',
    10,
    'Andrea Fuentes',
    'Mamá',
    {
      otra: ['Rodrigo Fuentes', 'Papá'],
      condicion: 'Asma leve',
      medicamento: 'Inhalador, va en su mochila',
      experiencia: 'ninguna'
    }
  ],
  florencia: ['Florencia Díaz', 9, 'Javier Díaz', 'Papá'],
  isidora: ['Isidora Peña', 7, 'Carolina Peña', 'Mamá'],
  joaquin: ['Joaquín Herrera', 10, 'Mario Herrera', 'Papá'],
  josefa: ['Josefa Molina', 8, 'Ignacio Molina', 'Papá', { otra: ['Rosa Molina', 'Abuela'] }],
  lucas: ['Lucas Paredes', 7, 'Hernán Paredes', 'Papá'],
  martina: [
    'Martina Soto',
    9,
    'Paula Soto',
    'Mamá',
    {
      otra: ['Jorge Soto', 'Abuelo'],
      alergia: 'Picaduras de insecto',
      medicamento: 'Antihistamínico, va en su mochila'
    }
  ],
  maximiliano: ['Maximiliano Reyes', 11, 'Daniela Reyes', 'Mamá'],
  tomas: [
    'Tomás Araya',
    9,
    'Verónica Araya',
    'Mamá',
    { alimentacion: 'Celíaco, trae su colación' }
  ],
  vicente: ['Vicente Lagos', 10, 'Sergio Lagos', 'Papá'],
  agustin: ['Agustín Bravo', 12, 'Patricia Bravo', 'Mamá', { fotos: false }]
};
const PRIMERA = {
  martina: SEGUNDA.martina, // Martina y Vicente vienen las dos semanas.
  vicente: SEGUNDA.vicente,
  amparo: ['Amparo Leiva', 9, 'Gloria Leiva', 'Mamá'],
  bastian: ['Bastián Mora', 10, 'Felipe Mora', 'Papá'],
  catalina: ['Catalina Núñez', 8, 'Marta Núñez', 'Mamá', { alergia: 'Polen' }],
  diego: ['Diego Farías', 11, 'Raúl Farías', 'Papá'],
  elisa: ['Elisa Cortés', 7, 'Pamela Cortés', 'Mamá'],
  gaspar: ['Gaspar Medina', 9, 'Luis Medina', 'Papá'],
  ignacia: ['Ignacia Bustos', 12, 'Rebeca Bustos', 'Mamá'],
  julieta: ['Julieta Orellana', 8, 'Nadia Orellana', 'Mamá'],
  leon: ['León Carrasco', 10, 'Hugo Carrasco', 'Papá'],
  manuela: ['Manuela Tapia', 9, 'Irene Tapia', 'Mamá'],
  renato: ['Renato Godoy', 11, 'Óscar Godoy', 'Papá'],
  trinidad: ['Trinidad Salinas', 8, 'Julia Salinas', 'Mamá']
};
// Los de la semana 3 llegan desde SACRA y los de la 4, pegados desde una planilla.
const TERCERA = [
  ['Alonso Pinto', 'Rosa Pinto'],
  ['Blanca Urrutia', 'Marco Urrutia'],
  ['Clemente Sáez', 'Elena Sáez'],
  ['Dominga Arce', 'Pablo Arce'],
  ['Esteban Vidal', 'Sonia Vidal'],
  ['Fernanda Ponce', 'Jaime Ponce'],
  ['Gabriel Toro', 'Laura Toro'],
  ['Helena Rubio', 'Tomás Rubio'],
  ['Iván Cárdenas', 'Mónica Cárdenas'],
  ['Javiera Luna', 'Andrés Luna'],
  ['Matilde Osorio', 'Berta Osorio'],
  ['Simón Bravo', 'Patricia Bravo']
];
const CUARTA = [
  ['Ágata Ríos', 'Nora Ríos', 'mamá'],
  ['Bruno Lazo', 'Iván Lazo', 'papá'],
  ['Celeste Mena', 'Diana Mena', 'mamá'],
  ['Damián Oyarzún', 'Rita Oyarzún', 'mamá'],
  ['Eloísa Prado', 'Omar Prado', 'papá'],
  ['Facundo Rey', 'Sara Rey', 'mamá'],
  ['Greta Solar', 'Kurt Solar', 'papá'],
  ['Hernán Tello', 'Lidia Tello', 'mamá'],
  ['Inés Valle', 'Raúl Valle', 'papá']
];

// Tiene «anios» cumplidos el día en que parte su semana. i reparte los cumpleaños en el año.
function nacimiento(anios, fecha, i) {
  const f = sumarDias(fecha, -20 - ((i * 47) % 300));
  return `${Number(f.slice(0, 4)) - anios}${f.slice(4).replace('02-29', '02-28')}`;
}

// De la fila corta a una familia completa. n: para que cada RUT sea distinto.
function familia(clave, [nombre, anios, adulto, relacion, mas = {}], n, fecha) {
  const quien = (cual, parentesco, i) => ({
    nombre: cual,
    relacion: parentesco,
    rut: rut(40100000 + n * 10 + i),
    telefono: fono(1000 + n * 10 + i)
  });
  return {
    clave,
    nombre,
    rut: rut(41000000 + n),
    nacimiento: nacimiento(anios, fecha, n),
    adultos: [quien(adulto, relacion, 1), ...(mas.otra ? [quien(...mas.otra, 2)] : [])],
    ...mas
  };
}

// Las familias de las semanas 1 y 2: { martina: { nombre, rut, nacimiento, adultos, alergia… } }
export function familias(lunes) {
  const de = (filas, n, desde) =>
    Object.fromEntries(
      Object.entries(filas).map(([clave, fila], i) => [
        clave,
        familia(clave, fila, desde + i, lunes[n])
      ])
    );
  const primera = de(PRIMERA, 1, 1);
  const { martina, vicente } = primera;
  return { 1: primera, 2: { ...de(SEGUNDA, 2, 21), martina, vicente } };
}

export const planilla = lunes =>
  [
    'Nombre;RUT;Nacimiento;Apoderado;Teléfono;Correo',
    ...CUARTA.map(([nombre, adulto, relacion], i) =>
      [
        nombre,
        rut(41000060 + i),
        nacimiento(7 + (i % 6), lunes, i),
        `${adulto} (${relacion})`,
        fono(3000 + i),
        `familia${i + 1}@example.com`
      ].join(';')
    )
  ].join('\n');

// ---- Inventario ----------------------------------------------------------------------------------

// 38 equipos, con código correlativo desde NUC-0001 salvo donde se indica.
export const INVENTARIO = [
  { tipo: 'arnes', marca: 'Petzl', modelo: 'Macchu infantil', fabricado: 2022, cantidad: 14 },
  { tipo: 'casco', marca: 'Petzl', modelo: 'Picchu', fabricado: 2023, cantidad: 7 },
  { tipo: 'casco', marca: 'Petzl', modelo: 'Picchu', fabricado: 2019 },
  { tipo: 'casco', marca: 'Petzl', modelo: 'Picchu', fabricado: 2023, cantidad: 7 },
  { tipo: 'mosqueton', marca: 'Petzl', modelo: 'Am’D', fabricado: 2024, nuc: 'NUC-0031' },
  { tipo: 'mosqueton', marca: 'Petzl', modelo: 'Am’D', fabricado: 2024, cantidad: 6 },
  { tipo: 'cuerda', marca: 'Petzl', modelo: 'Mambo 60 m', fabricado: 2024, nuc: 'NUC-0040' },
  { tipo: 'cuerda', marca: 'Petzl', modelo: 'Mambo 60 m', fabricado: 2024 }
];
export const TRIZADO = 22; // NUC-0022, el casco de 2019

// Respuestas de una evaluación, con las últimas «malas» equivocadas.
export function respuestasDe(set, { malas = 0 } = {}) {
  const preguntas = SETS[set];
  return Object.fromEntries(
    preguntas.map((p, i) => {
      const otra = p.opciones.find(o => !p.correctas.includes(o.v));
      return [p.id, i >= preguntas.length - malas ? [otra.v] : p.correctas];
    })
  );
}

// ---- El camino -----------------------------------------------------------------------------------

// Avance de la salida: hora → parte del camino (0 es el Mall Sport, 1 es la cumbre).
const AVANCE = [
  ['09:02', 0],
  ['09:29', 0.21],
  ['09:33', 0.21],
  ['09:58', 0.42],
  ['10:06', 0.43],
  ['10:33', 0.7],
  ['10:38', 0.7],
  ['11:05', 1],
  ['12:04', 1],
  ['12:31', 0.52],
  ['12:36', 0.52],
  ['13:04', 0]
];
const ALTURA = { inicio: 806, cumbre: 1260 };

// La ruta trazada en el mapa de verdad → función que da el punto [lat, lon] a una parte del camino.
function lugarEn(mapa) {
  const url = new URL(`../assets/mapas/${mapa}.json`, import.meta.url);
  const { origen, ruta } = JSON.parse(readFileSync(url, 'utf8'));
  const puntos = decodificarLinea(ruta);
  const largos = [0];
  for (let i = 1; i < puntos.length; i++)
    largos.push(
      largos[i - 1] + Math.hypot(puntos[i][0] - puntos[i - 1][0], puntos[i][1] - puntos[i - 1][1])
    );
  return (parte, desvio) => {
    const meta = parte * largos.at(-1);
    const i = Math.max(1, Math.min(largos.findIndex(l => l >= meta) || 1, puntos.length - 1));
    const t = (meta - largos[i - 1]) / (largos[i] - largos[i - 1] || 1);
    const [x, y] = [0, 1].map(
      eje => puntos[i - 1][eje] + (puntos[i][eje] - puntos[i - 1][eje]) * t + desvio[eje]
    );
    return desproyectar(origen, x, y);
  };
}

// Lo que manda el teléfono de la jefa de salida: función que da el punto [t, lat, lon, precisión,
// altura, batería] de un instante. Un par de metros de desvío, como cualquier GPS.
export function caminata(fecha) {
  const lugar = lugarEn('morro-las-papas');
  const hitos = AVANCE.map(([hora, parte]) => [Date.parse(instanteDe(fecha, hora)), parte]);
  const [[inicio], [fin]] = [hitos[0], hitos.at(-1)];
  const punto = t => {
    const i = Math.max(1, hitos.findIndex(([h]) => h >= t) + 1 || hitos.length) - 1;
    const [[t0, p0], [t1, p1]] = [hitos[Math.max(0, i - 1)], hitos[i]];
    const parte = t1 > t0 ? p0 + ((p1 - p0) * (Math.min(t, t1) - t0)) / (t1 - t0) : p1;
    const minutos = (t - inicio) / 60_000;
    const [lat, lon] = lugar(parte, [2 * Math.sin(minutos), 2 * Math.cos(minutos * 1.7)]);
    return [
      t,
      Number(lat.toFixed(6)),
      Number(lon.toFixed(6)),
      5 + (Math.round(minutos) % 5),
      Math.round(ALTURA.inicio + (ALTURA.cumbre - ALTURA.inicio) * parte),
      Math.max(20, Math.round(96 - minutos / 7))
    ];
  };
  return { inicio, fin, punto };
}

// ---- Servicios de afuera -------------------------------------------------------------------------

// Un día de verano despejado: 19 °C en la mañana, 29 °C en la tarde y poco viento.
function pronosticoInventado() {
  const desde = Date.parse(instanteDe(fechaDe(ahora()), '00:00'));
  const TEMPERATURAS = [
    15, 14, 14, 13, 13, 13, 14, 16, 19, 21, 23, 25, 26, 27, 28, 29, 29, 28, 26, 23, 21, 19, 17, 16
  ];
  return {
    properties: {
      meta: { updated_at: new Date(desde).toISOString() },
      timeseries: Array.from({ length: 72 }, (_, i) => {
        const h = i % 24;
        const dia = h > 6 && h < 21;
        return {
          time: new Date(desde + i * 3600_000).toISOString(),
          data: {
            instant: {
              details: {
                air_temperature: TEMPERATURAS[h],
                wind_speed: h > 13 && h < 19 ? 5 : 3.3,
                ultraviolet_index_clear_sky: dia ? Math.max(0, 11 - Math.abs(14 - h) * 1.8) : 0
              }
            },
            next_1_hours: {
              summary: { symbol_code: `clearsky_${dia ? 'day' : 'night'}` },
              details: { precipitation_amount: 0 }
            }
          }
        };
      })
    }
  };
}

const NUMEROS_SACRA = { 2: '20', 3: '30', 4: '40', 5: '50' };
export const clasesDe = n => [1, 2, 3, 4, 5].map(i => `${NUMEROS_SACRA[n]}${i}`);

// El equipo de SACRA de la demostración: personas que todavía no están en la app.
const EQUIPO_SACRA = [
  ['BEATRIZ PRUEBA LEIVA', 15000201, 1],
  ['Tomás Prueba Ibáñez', 15000202, 2],
  ['Ximena Prueba Ortiz', 15000203, null]
];
const equipoInventado = () => ({
  people: EQUIPO_SACRA.map(([name, n, f], i) => ({
    name,
    rut: rut(n),
    phone: f && fono(3000 + f),
    email: f && `equipo${i + 1}@example.com`
  })),
  withoutRut: 1,
  missing: []
});

// Los archivos que cada persona tiene en SACRA: los mismos para todas.
const DEPOSITO = 'https://chileclimbers.storage.googleapis.com';
const ARCHIVOS_SACRA = [
  ['2501', 'Certificado WFR 2026.pdf', 'application/pdf', '2026-11-20T15:00:00.000Z'],
  ['2490', 'primeros_auxilios_foto.jpg', 'image/jpeg', '2026-10-02T12:30:00.000Z'],
  ['2300', 'Curriculum.docx', 'application/msword', '2025-03-01T10:00:00.000Z']
].map(([id, name, type, uploadedAt]) => ({
  id,
  name,
  type,
  uploadedAt,
  url: `${DEPOSITO}/team_member_attachments/attachments/000/00${id[0]}/${id.slice(1)}/original/${encodeURIComponent(name)}`
}));
const archivoInventado = async ruta =>
  new Response(
    await readFile(
      new URL(
        ruta.endsWith('.pdf') ? '../assets/docs/ficha-tecnica.pdf' : './foto-demo.jpg',
        import.meta.url
      )
    )
  );

// Lo que contestaría el ERP con las clases de SACRA. La semana 5 todavía no se crea en la app.
function erpInventado({ action, from, to }, lunes) {
  if (action === 'modulos-equipo') return equipoInventado();
  if (action === 'modulos-archivos') return { files: ARCHIVOS_SACRA };
  const classes = Object.keys(NUMEROS_SACRA)
    .flatMap(n =>
      clasesDe(n).map((id, i) => ({
        id,
        date: sumarDias(lunes[n], i),
        start: '08:00',
        end: '16:30',
        title: 'CLIMBING CAMP',
        capacity: 15,
        enrolled: { 2: 14, 3: 12, 4: 9, 5: 4 }[n]
      }))
    )
    .filter(c => c.date >= from && c.date <= to);
  const students = TERCERA.map(([nombre, adulto], i) => ({
    id: String(900 + i),
    name: nombre.toUpperCase(),
    rut: rut(41000040 + i),
    birthdate: nacimiento(7 + (i % 6), lunes[3], i),
    email: null,
    phone: null,
    guardian: {
      name: adulto,
      rut: rut(40100900 + i),
      phone: fono(2000 + i),
      email: `apoderado${i + 1}@example.com`,
      relation: 'Apoderado'
    },
    classIds: clasesDe(3)
  }));
  return {
    branch: { id: '1', name: '1 - Muro Mall Sport' },
    types: ['CAMP'],
    classes,
    students: classes.some(c => c.id === clasesDe(3)[0]) ? students : [],
    columns: {},
    missing: []
  };
}

export const ERP = {
  url: 'https://erp.example.com',
  clave: 'clave-inventada-para-la-demostracion'
};

// Contesta acá el pronóstico y el ERP, para que la demostración ande sin internet y no consulte a
// nadie. Se pone encima de la base en memoria y se va con ella (memoria.restaurar).
export function fingirServicios({ lunes }) {
  const anterior = globalThis.fetch;
  globalThis.fetch = async (url, opciones = {}) => {
    const { hostname } = new URL(String(url));
    if (hostname === 'api.met.no')
      return Response.json(pronosticoInventado(), {
        headers: { expires: new Date(ahora().getTime() + 3600_000).toUTCString() }
      });
    if (hostname === new URL(ERP.url).hostname)
      return Response.json(erpInventado(JSON.parse(opciones.body), lunes));
    if (hostname === new URL(DEPOSITO).hostname)
      return archivoInventado(new URL(String(url)).pathname);
    return anterior(url, opciones);
  };
}
