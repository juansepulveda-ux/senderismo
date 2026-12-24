// Una semana inventada, completa, para las pruebas de familias y archivos. No trae pruebas propias.
//
//   const s = await semanaCompleta(p);        // los niños y sus familias, lunes y martes ya cerrados
//   for (const paso of PASOS) await paso(p, s) // el miércoles, momento por momento
//
// La familia A es la de Martina y Vicente Soto. Todo lo demás es de otros, y secretosDe(s) junta las
// palabras que ella nunca debe recibir.
import assert from 'node:assert/strict';
import { inflateRawSync, inflateSync } from 'node:zlib';
import apiFamilia from '../api/familia.js';
import { cambiar } from '../lib/almacen.js';
import { agregarMensaje, agregarPrivado, autoMensaje } from '../lib/chat.js';
import { compartirIncidente, sellar } from '../lib/documentos.js';
import { nuevoId } from '../lib/ids.js';
import { cambiarDia, registrarConteo, registrarEvento, registrarHito } from '../lib/jornada.js';
import { guardarFoto } from '../lib/media.js';
import { agregarNino, retirarNino } from '../lib/ninos.js';
import { k } from '../lib/redis.js';
import { guardarDia, terminarSemana } from '../lib/semanas.js';
import { resumenRut } from '../lib/resumen-rut.js';
import { crc32 } from '../lib/zip.js';
import { formatearRut } from '../assets/js/comun/rut.js';
import { textoAsistencia, textoEntrega } from '../assets/js/comun/jornada.js';
import { PUNTOS_CHECKLIST } from '../assets/js/comun/checklist.js';
import { pedir } from './ayuda.js';
import { ADMIN, MIERCOLES, escenario, firma, llenarFicha, op, rut } from './dominio-ayuda.test.js';

export const RUT = {
  martina: rut(24123456),
  vicente: rut(24123457),
  paula: rut(12000001),
  emilia: rut(24123458),
  andrea: rut(12000002),
  joaquin: rut(24123459),
  elisa: rut(12000003),
  amparo: rut(24123460),
  rodrigo: rut(12000004),
  tomas: rut(24123461),
  helga: rut(12000005)
};

// ---- Pedidos -------------------------------------------------------------------------------------

export const ver = (s, query, cookie, mas) =>
  pedir(apiFamilia, { query: { s, ...query }, cookie, ...mas });
export const hacer = (s, accion, datos, cookie, mas) =>
  pedir(apiFamilia, { cuerpo: { accion, s, ...datos }, cookie, ...mas });

let direcciones = 0;
export const otraIp = () => `10.1.${Math.floor(++direcciones / 250)}.${(direcciones % 250) + 1}`;

export async function entrarFamilia(enlace, conRut, mas) {
  const r = await hacer(enlace, 'entrar', { rut: conRut }, '', { ip: otraIp(), ...mas });
  if (r.estado !== 200) throw Error(`No entró: ${r.estado} ${JSON.stringify(r.cuerpo)}`);
  return r.cookies.cc_familia;
}

// ---- Archivos de prueba --------------------------------------------------------------------------

const segmento = (marca, cuerpo) => {
  const largo = Buffer.alloc(2);
  largo.writeUInt16BE(cuerpo.length + 2);
  return Buffer.concat([Buffer.from([0xff, marca]), largo, cuerpo]);
};
// Un JPEG con la forma correcta (no se puede dibujar, pero pasa todas las revisiones).
export function jpeg({ ancho = 640, alto = 480, datos = 400 } = {}) {
  const medidas = Buffer.from([8, 0, 0, 0, 0, 1, 1, 0x11, 0]);
  medidas.writeUInt16BE(alto, 1);
  medidas.writeUInt16BE(ancho, 3);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segmento(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    segmento(0xdb, Buffer.alloc(65, 1)),
    segmento(0xc0, medidas),
    segmento(0xc4, Buffer.alloc(30, 2)),
    segmento(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    Buffer.alloc(datos, 0x55),
    Buffer.from([0xff, 0xd9])
  ]);
}

const WINANSI = new TextDecoder('windows-1252');
// Todo el texto de un PDF hecho por lib/pdf.js, en una línea, más sus datos (título, autor).
export function textoPdf(bytes) {
  const s = bytes.toString('latin1');
  const paginas = [...s.matchAll(/\/FlateDecode \/Length (\d+) >>\nstream\n/g)].map(m => {
    const desde = m.index + m[0].length;
    const crudo = inflateSync(bytes.subarray(desde, desde + Number(m[1]))).toString('latin1');
    return [...crudo.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)]
      .map(t =>
        t[1].replace(/\\(\d{3}|.)/g, (_, x) =>
          x.length === 3 ? String.fromCharCode(parseInt(x, 8)) : x
        )
      )
      .map(t => WINANSI.decode(Buffer.from(t, 'latin1')))
      .join(' ');
  });
  // Los datos del archivo (título, asunto) van en UTF-16 o tal cual.
  const datos = [...s.matchAll(/<FEFF([0-9A-F]+)>/gi)].map(m =>
    Buffer.from(m[1], 'hex').swap16().toString('utf16le')
  );
  return [...paginas, ...datos, s.replace(/stream\n[^]*?endstream/g, '')].join('\n');
}

// Lee un ZIP por su índice central, revisando medidas y suma de cada archivo.
export function abrirZip(zip) {
  const fin = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  assert.ok(fin > 0, 'el ZIP está completo');
  let i = zip.readUInt32LE(fin + 16);
  const archivos = new Map();
  for (let n = zip.readUInt16LE(fin + 10); n > 0; n--) {
    const [metodo, suma, comprimido, peso, largo, extra, nota, donde] = [
      zip.readUInt16LE(i + 10),
      zip.readUInt32LE(i + 16),
      zip.readUInt32LE(i + 20),
      zip.readUInt32LE(i + 24),
      zip.readUInt16LE(i + 28),
      zip.readUInt16LE(i + 30),
      zip.readUInt16LE(i + 32),
      zip.readUInt32LE(i + 42)
    ];
    const nombre = zip.toString('utf8', i + 46, i + 46 + largo);
    const desde = donde + 30 + zip.readUInt16LE(donde + 26) + zip.readUInt16LE(donde + 28);
    const crudo = zip.subarray(desde, desde + comprimido);
    const datos = metodo ? inflateRawSync(crudo) : crudo;
    assert.equal(datos.length, peso, nombre);
    assert.equal(crc32(datos) >>> 0, suma, nombre);
    assert.ok(!archivos.has(nombre), `${nombre} está repetido`);
    archivos.set(nombre, datos);
    i += 46 + largo + extra + nota;
  }
  return archivos;
}

// ---- La semana -----------------------------------------------------------------------------------

const SALUD_AJENA = {
  condicion: { si: true, texto: 'Asma bronquial severa' },
  medicamento: { si: true, texto: 'Salbutamol en el bolsillo' },
  alergia: { si: true, texto: 'Alergia grave al maní' }
};
const MOTIVO_EXCEPCION = 'La abuela Elisa confirmó por teléfono que Joaquín no tiene alergias';
const EMERGENCIA = 'emergencia-de-prueba';
const FIEBRE = 'Amaneció con fiebre';
// El camino del miércoles. Antes de salir y después de llegar el teléfono anduvo por otros lados.
export const GPS = {
  antes: [-33.39991, -70.59991],
  ruta: [
    [-33.37101, -70.50601],
    [-33.37502, -70.49702],
    [-33.38103, -70.48203]
  ],
  despues: [-33.41117, -70.61117]
};

const firmante = (e, cual = 'jefa') => ({
  id: e[cual].id,
  nombre: e[cual].nombre,
  rut: e[cual].rut,
  cargo: 'Jefa de salida'
});
const llega = (s, nid, minuto) => dia => {
  dia.asistencia[nid] = {
    estado: 'presente',
    en: `${dia.fecha}T11:${String(minuto).padStart(2, '0')}:00.000Z`,
    por: s.jefa.id,
    motivo: ''
  };
};

// El cierre de un día, con un registro que nombra a todos.
async function cerrar(s, fecha, lugar, en, fotos = []) {
  const { nids } = s;
  await cambiarDia(
    s.sid,
    fecha,
    s.jefa,
    async (dia, ctx) => {
      const presentes = Object.keys(dia.asistencia).filter(
        n => dia.asistencia[n].estado === 'presente'
      );
      for (const nid of presentes)
        if (!dia.entregas[nid])
          dia.entregas[nid] = {
            en,
            por: s.jefa.id,
            a: { nombre: s.nombres[nid].retira, relacion: 'Mamá', rut: s.nombres[nid].rutRetira },
            otra: null
          };
      dia.entregas[nids.joaquin] = {
        en,
        por: s.asistente.id,
        a: { nombre: 'Ximena Ulloa', relacion: 'Vecina', rut: rut(9000001) },
        otra: { llamadoA: 'Elisa Ñancupil (abuela)', autorizadoPor: 'Elisa Ñancupil', en }
      };
      const datos = {
        fecha,
        tipo: dia.tipoReal,
        programa: 'Senderismo',
        bloque: 'Semana 2',
        lugar,
        jefe: 'Camila Rivas',
        participantes: presentes.length,
        ausentes: 1,
        ratio: '1 guía cada 2 niños',
        equipo: [{ nombre: 'Camila Rivas', rol: 'jefe', funciones: [], contacto: '+56944444444' }],
        reunion: '08:00',
        salida: dia.ruta.salida,
        retorno: dia.ruta.llegada,
        conteos: [
          { en, n: 3, total: 4, completo: false, texto: 'Falta Joaquín, estaba en el baño' }
        ],
        aguas: [{ en }],
        incidentes: [
          { id: s.iid, titulo: 'Caída en el mirador', gravedad: 'leve', estado: 'abierto' }
        ],
        entregas: Object.entries(dia.entregas).map(([nid, x]) => ({
          nid,
          nombre: s.nombres[nid].nombre,
          ...x
        })),
        notas: 'Emilia Fuentes usó su inhalador dos veces.',
        material: 'Falta el arnés de Joaquín.',
        fotos
      };
      const { docId } = sellar(ctx, {
        tipo: 'registro',
        titulo: 'Registro de jornada',
        sid: s.sid,
        fecha,
        lugar,
        datos,
        firma: firma(),
        firmadoPor: firmante(s),
        en
      });
      dia.cierre = {
        en,
        por: s.jefa.id,
        porNombre: 'Camila Rivas',
        notas: datos.notas,
        material: datos.material,
        fotos,
        firma: firma(),
        docId
      };
    },
    { cuando: en }
  );
}

export async function semanaCompleta(p) {
  p.reloj('2027-01-11T10:00:00Z');
  const e = await escenario();
  const familia = async (nombre, suRut, apoderado) =>
    (await agregarNino(e.sid, { nombre, rut: suRut, apoderados: [apoderado] }, ADMIN)).nid;
  const joaquin = await familia('Joaquín Herrera Ñancupil', RUT.joaquin, {
    nombre: 'Elisa Ñancupil',
    relacion: 'Abuela',
    telefono: '933333333',
    rut: RUT.elisa
  });
  const amparo = await familia('Amparo Lagos Mena', RUT.amparo, {
    nombre: 'Rodrigo Lagos',
    relacion: 'Papá',
    telefono: '955555555',
    rut: RUT.rodrigo
  });
  const tomas = await familia('Tomás Becerra Olate', RUT.tomas, {
    nombre: 'Helga Olate',
    relacion: 'Mamá',
    telefono: '966666666',
    rut: RUT.helga
  });
  const s = {
    ...e,
    iid: nuevoId('i'),
    nids: { ...e.nids, joaquin, amparo, tomas },
    nombres: {
      [e.nids.martina]: {
        nombre: 'Martina Soto Pérez',
        retira: 'Paula Soto',
        rutRetira: RUT.paula
      },
      [e.nids.vicente]: {
        nombre: 'Vicente Soto Pérez',
        retira: 'Paula Soto',
        rutRetira: RUT.paula
      },
      [e.nids.emilia]: {
        nombre: 'Emilia Fuentes Lagos',
        retira: 'Andrea Fuentes',
        rutRetira: RUT.andrea
      },
      [joaquin]: { nombre: 'Joaquín Herrera Ñancupil', retira: '', rutRetira: '' },
      [amparo]: { nombre: 'Amparo Lagos Mena', retira: 'Rodrigo Lagos', rutRetira: RUT.rodrigo }
    }
  };
  const { martina, vicente, emilia } = s.nids;

  // Martina y Emilia tienen su ficha; a Vicente y Joaquín les falta.
  s.docs = { fichaMartina: (await llenarFicha(s.sid, martina, s.soto)).docId };
  s.docs.fichaEmilia = (
    await llenarFicha(s.sid, emilia, s.fuentes, {
      datos: {
        nombre: 'Emilia Fuentes Lagos',
        rut: RUT.emilia,
        telefono: '9 2222 2222',
        correo: 'andrea.fuentes@example.com',
        direccion: 'Pasaje Reservado 77, Vitacura',
        emergencia: { nombre: 'Andrea Fuentes', relacion: 'Mamá', telefono: '922222222' }
      },
      salud: SALUD_AJENA,
      riesgos: { apoderado: 'Andrea Fuentes', apoderadoRut: RUT.andrea }
    })
  ).docId;
  await retirarNino(s.sid, tomas, ADMIN, { motivo: 'Se cambió de semana por una operación' });

  // Lunes y martes en el muro, ya cerrados.
  for (const [fecha, hora] of [
    ['2027-01-11', '19:20'],
    ['2027-01-12', '19:25']
  ]) {
    await guardarDia(
      s.sid,
      fecha,
      { equipo: [{ id: s.tids.camila, rol: 'jefe', funciones: [] }] },
      ADMIN
    );
    p.reloj(`${fecha}T19:30:00Z`);
    await cambiarDia(s.sid, fecha, s.jefa, dia => {
      [martina, vicente, emilia, joaquin].forEach((nid, i) => llega(s, nid, 3 + i)(dia));
      if (fecha === '2027-01-12')
        dia.asistencia[vicente] = { estado: 'ausente', en: `${fecha}T11:30:00.000Z`, motivo: '' };
      dia.asistencia[amparo] = {
        estado: 'ausente',
        en: `${fecha}T11:30:00.000Z`,
        por: s.jefa.id,
        motivo: FIEBRE
      };
      dia.asistenciaCerrada = {
        en: `${fecha}T11:31:00.000Z`,
        por: s.jefa.id,
        presentes: 4,
        ausentes: 1
      };
    });
    await cerrar(s, fecha, 'Muro Mall Sport', `${fecha}T${hora}:00.000Z`);
  }

  // Conversaciones de las dos familias.
  await agregarPrivado(s.sid, martina, '¿Martina llevó agua?', s.soto);
  await agregarPrivado(s.sid, martina, 'Sí, dos botellas.', s.jefa);
  await agregarPrivado(s.sid, emilia, '¿Le dieron el inhalador a la niña?', s.fuentes);
  await agregarPrivado(s.sid, emilia, 'Sí, a las 11 con la espaciadora.', s.jefa);
  s.fotos = {
    publicada: (await guardarFoto(s.sid, jpeg().toString('base64'), s.jefa)).fid,
    interna: (await guardarFoto(s.sid, jpeg({ ancho: 641 }).toString('base64'), s.jefa)).fid
  };
  p.reloj(`${MIERCOLES}T10:50:00Z`);
  return s;
}

const punto = (hora, [lat, lon], tid, precision = 8) =>
  JSON.stringify([`${MIERCOLES}T${hora}Z`, lat, lon, precision, 900, 80, tid]);
export const mandarPuntos = (p, s, puntos) =>
  p.memoria.comando('RPUSH', k('gps', s.sid, MIERCOLES), ...puntos);

// El miércoles en el cerro, un momento por función: [nombre, fn].
export const PASOS = [
  ['antes de llegar', async () => {}],
  [
    'pasando lista',
    async (p, s) => {
      p.reloj(`${MIERCOLES}T11:20:00Z`);
      await cambiarDia(s.sid, MIERCOLES, s.jefa, dia => {
        llega(s, s.nids.martina, 6)(dia);
        llega(s, s.nids.emilia, 8)(dia);
      });
      await mandarPuntos(p, s, [punto('11:21:00', GPS.antes, s.tids.camila)]);
    }
  ],
  [
    'asistencia cerrada',
    async (p, s) => {
      p.reloj(`${MIERCOLES}T11:31:00Z`);
      await cambiarDia(s.sid, MIERCOLES, s.jefa, async (dia, ctx, { en }) => {
        llega(s, s.nids.vicente, 12)(dia);
        llega(s, s.nids.joaquin, 14)(dia);
        dia.asistencia[s.nids.amparo] = {
          estado: 'ausente',
          en,
          por: s.jefa.id,
          motivo: FIEBRE
        };
        dia.asistenciaCerrada = { en, por: s.jefa.id, presentes: 4, ausentes: 1 };
        await autoMensaje(ctx, {
          sid: s.sid,
          texto: textoAsistencia(4),
          icono: 'group',
          en,
          actor: s.jefa,
          aviso: 'asistencia'
        });
      });
    }
  ],
  [
    'sale con una excepción de ficha',
    async (p, s) => {
      p.reloj(`${MIERCOLES}T11:52:00Z`);
      await cambiarDia(s.sid, MIERCOLES, s.jefa, async (dia, ctx, { en }) => {
        const ninos = [{ id: s.nids.joaquin, nombre: 'Joaquín Herrera Ñancupil' }];
        const excepcionFichas = { motivo: MOTIVO_EXCEPCION, ninos };
        const texto = 'Checklist de salida firmado, todo en regla.';
        const { docId } = sellar(ctx, {
          tipo: 'checklist',
          titulo: 'Checklist de salida',
          sid: s.sid,
          fecha: MIERCOLES,
          lugar: 'Cerro Las Varas',
          datos: {
            bloque: 'Semana 2',
            programa: 'Senderismo',
            lugar: 'Cerro Las Varas',
            encuentro: 'Muro Mall Sport',
            jefe: 'Camila Rivas',
            participantes: 4,
            ausentes: 1,
            equipo: [
              { nombre: 'Camila Rivas', rol: 'jefe', funciones: [], contacto: '+56944444444' }
            ],
            horarios: { reunion: '08:00', salida: '09:00', retiro: '16:00' },
            puntos: PUNTOS_CHECKLIST.map(x => ({
              clave: x.clave,
              grupo: x.grupo,
              titulo: x.titulo,
              detalle: x.clave === 'fichas' ? 'Falta Joaquín Herrera' : x.detalle,
              ok: true,
              nota: x.clave === 'fichas' ? 'Emilia va con inhalador' : '',
              en,
              porNombre: 'Pedro Salas'
            })),
            condiciones: [],
            decision: { sale: true, en, motivo: '', texto },
            excepcionFichas,
            notas: 'Amparo faltó por fiebre'
          },
          firma: firma(),
          firmadoPor: firmante(s),
          en
        });
        dia.decision = {
          sale: true,
          en,
          por: s.jefa.id,
          porNombre: 'Camila Rivas',
          motivo: '',
          texto,
          condiciones: {},
          excepcionFichas,
          firma: firma(),
          docId
        };
        await autoMensaje(ctx, {
          sid: s.sid,
          texto,
          icono: 'assignment_turned_in',
          en,
          actor: s.jefa
        });
        s.docs.checklist = docId;
      });
    }
  ],
  [
    'en ruta, subiendo',
    async (p, s) => {
      p.reloj(`${MIERCOLES}T12:02:00Z`);
      await registrarHito(s.sid, MIERCOLES, 'salida', s.jefa, { op: op() });
      await cambiarDia(s.sid, MIERCOLES, s.jefa, dia => void (dia.ruta.transmite = s.jefa.id));
      await mandarPuntos(p, s, [
        punto('12:03:00', GPS.ruta[0], s.tids.camila),
        punto('12:40:00', GPS.ruta[1], s.tids.camila)
      ]);
      p.reloj(`${MIERCOLES}T12:40:20Z`);
    }
  ],
  [
    'le falta un niño en un conteo y hay un incidente',
    async (p, s) => {
      p.reloj(`${MIERCOLES}T12:42:00Z`);
      await registrarConteo(s.sid, MIERCOLES, { n: 4, total: 4 }, s.jefa, { op: op() });
      p.reloj(`${MIERCOLES}T13:10:00Z`);
      await registrarConteo(s.sid, MIERCOLES, { n: 3, total: 4 }, s.jefa, { op: op() });
      await registrarEvento(
        s.sid,
        MIERCOLES,
        { tipo: 'nota', texto: 'Falta Joaquín, lo buscan en el segundo mirador' },
        s.jefa
      );
      const { sid, iid, nids } = s;
      await cambiarDia(sid, MIERCOLES, s.jefa, (dia, _, { en }) => {
        dia.emergencias = [
          {
            id: EMERGENCIA,
            tipo: 'falta',
            nid: nids.joaquin,
            en,
            por: s.jefa.id,
            porNombre: 'Camila Rivas',
            lat: -33.38888,
            lon: -70.48888,
            fin: null
          }
        ];
      });
      const datos = {
        ocurrio: `${MIERCOLES}T13:05:00.000Z`,
        lugar: 'Segundo mirador',
        guia: 'Camila Rivas',
        guiaContacto: '+56944444444',
        punto: { lat: -33.38888, lon: -70.48888 },
        personas: [
          { id: nids.martina, nombre: 'Martina Soto Pérez', rol: 'nino', edad: 9 },
          { id: nids.emilia, nombre: 'Emilia Fuentes Lagos', rol: 'nino', edad: 10 }
        ],
        testigos: ['Pedro Salas'],
        descripcion: 'Resbalón en una piedra suelta.',
        accion: 'Suero y parche.',
        gravedad: 'leve',
        causas: 'Piedra suelta',
        familiasAvisadas: []
      };
      await cambiar(
        k('incidente', iid),
        (inc, ctx) => {
          const { docId } = sellar(ctx, {
            tipo: 'incidente',
            titulo: 'Caída de Emilia Fuentes en el mirador',
            sid,
            fecha: MIERCOLES,
            lugar: 'Cerro Las Varas',
            datos,
            firma: firma(),
            firmadoPor: firmante(s),
            en: `${MIERCOLES}T13:09:00.000Z`
          });
          Object.assign(inc, { id: iid, sid, fecha: MIERCOLES, titulo: 'Caída', datos, docId });
          ctx.agregar(k('incidentes', sid), { id: iid });
          s.docs.incidente = docId;
        },
        { crear: {}, rev: sid }
      );
    }
  ],
  [
    'sin señal',
    async (p, s) => {
      p.reloj(`${MIERCOLES}T13:20:00Z`);
    }
  ],
  [
    'en la cumbre, con una foto',
    async (p, s) => {
      p.reloj(`${MIERCOLES}T14:05:00Z`);
      await registrarHito(s.sid, MIERCOLES, 'cumbre', s.jefa, { op: op() });
      await registrarConteo(s.sid, MIERCOLES, { n: 4, total: 4 }, s.jefa, { op: op() });
      await agregarMensaje(
        s.sid,
        { texto: 'Llegamos a la cumbre. Todos muy bien.', foto: s.fotos.publicada },
        s.jefa,
        { op: op() }
      );
      await mandarPuntos(p, s, [punto('14:04:00', GPS.ruta[2], s.tids.camila)]);
    }
  ],
  [
    'bajando',
    async (p, s) => {
      p.reloj(`${MIERCOLES}T15:01:00Z`);
      await registrarHito(s.sid, MIERCOLES, 'bajada', s.jefa, { op: op() });
    }
  ],
  [
    'de vuelta',
    async (p, s) => {
      p.reloj(`${MIERCOLES}T16:04:00Z`);
      await registrarHito(s.sid, MIERCOLES, 'llegada', s.jefa, { op: op() });
      await mandarPuntos(p, s, [punto('17:30:00', GPS.despues, s.tids.camila)]);
      p.reloj(`${MIERCOLES}T17:31:00Z`);
    }
  ],
  [
    'entregando',
    async (p, s) => {
      p.reloj(`${MIERCOLES}T19:12:00Z`);
      await cambiarDia(s.sid, MIERCOLES, s.jefa, async (dia, ctx, { en }) => {
        for (const [nid, a] of [
          [s.nids.martina, { nombre: 'Paula Soto', relacion: 'Mamá', rut: RUT.paula }],
          [s.nids.emilia, { nombre: 'Andrea Fuentes', relacion: 'Mamá', rut: RUT.andrea }]
        ]) {
          dia.entregas[nid] = { en, por: s.jefa.id, a, otra: null };
          await autoMensaje(ctx, {
            sid: s.sid,
            nid,
            texto: textoEntrega(s.nombres[nid].nombre, a, en),
            en,
            actor: s.jefa
          });
        }
      });
    }
  ],
  [
    'jornada cerrada',
    async (p, s) => {
      p.reloj(`${MIERCOLES}T19:30:00Z`);
      await cerrar(s, MIERCOLES, 'Cerro Las Varas', `${MIERCOLES}T19:25:00.000Z`, [
        s.fotos.publicada,
        s.fotos.interna
      ]);
    }
  ],
  [
    'el incidente se comparte con la familia de Martina',
    async (p, s) => {
      p.reloj(`${MIERCOLES}T21:00:00Z`);
      await cambiar(
        k('incidente', s.iid),
        async (inc, ctx) => {
          inc.compartido = true;
          await compartirIncidente(ctx, { did: s.docs.incidente, nid: s.nids.martina }, ADMIN);
        },
        { rev: s.sid }
      );
    }
  ],
  [
    'semana terminada',
    async (p, s) => {
      p.reloj('2027-01-15T20:00:00Z');
      await terminarSemana(s.sid, ADMIN);
      p.reloj('2027-01-20T15:00:00Z');
    }
  ]
];

export const hastaElPaso = async (p, s, nombre) => {
  for (const [n, fn] of PASOS) {
    await fn(p, s);
    if (n === nombre) return;
  }
  throw Error(`No existe el paso ${nombre}`);
};

// Lo que la familia A nunca debe recibir, en ninguna respuesta. [qué es, texto o expresión]
export function secretosDe(s) {
  const ajenos = ['emilia', 'joaquin', 'amparo', 'tomas', 'andrea', 'elisa', 'rodrigo', 'helga'];
  return [
    ...[
      'Emilia',
      'Fuentes',
      'Andrea',
      'Joaquín',
      'Herrera',
      'Ñancupil',
      'Elisa',
      'Amparo',
      'Lagos',
      'Mena',
      'Rodrigo',
      'Tomás',
      'Becerra',
      'Olate',
      'Helga',
      'Ximena',
      'Ulloa'
    ].map(t => ['nombre de otra familia', t]),
    ...ajenos.flatMap(q => [
      ['RUT ajeno', RUT[q].slice(0, -2)],
      ['RUT ajeno', formatearRut(RUT[q]).slice(0, -2)],
      ['huella de RUT', resumenRut(RUT[q])]
    ]),
    ['huella de su propio RUT', resumenRut(RUT.paula)],
    ['huella de su propio RUT', resumenRut(RUT.martina)],
    ...['22222222', '33333333', '55555555', '66666666', '44444444'].map(t => ['teléfono', t]),
    ...['emilia', 'joaquin', 'amparo', 'tomas'].map(q => ['id de otro niño', s.nids[q]]),
    ...['camila', 'pedro', 'nicolas'].map(q => ['id del equipo', s.tids[q]]),
    ...[
      /asma bronquial/i,
      /maní/i,
      /salbutamol/i,
      /inhalador/i,
      /fiebre/i,
      /cambió de semana/i
    ].map(t => ['salud ajena', t]),
    ...[
      /pasaje reservado/i,
      /andrea\.fuentes/i,
      /espaciadora/i,
      /excepcionFichas/,
      /confirmó por teléfono/i
    ].map(t => ['dato ajeno', t]),
    ...[/"n":3,"total":4/, /en el baño/, /lo buscan/, /arnés de/].map(t => ['conteo o nota', t]),
    ['id interno del incidente', s.iid],
    ['emergencia', EMERGENCIA],
    ['clave de sesión', /accesoVersion|"resumen"|"huella":"[^"]+","estado"/],
    ['lugar fuera de la ruta', /33\.3999|70\.5999|33\.4111|70\.6111|33\.38888|70\.48888/]
  ];
}
// Solo mientras no se comparte: ni que hubo un incidente.
export const INCIDENTE = [
  /incidente/i,
  /caída (de|en)/i,
  /resbalón/i,
  /segundo mirador/i,
  /suero/i,
  /"gravedad"/i
];

export function buscarSecretos(texto, lista) {
  return lista
    .filter(([, t]) => (t instanceof RegExp ? t.test(texto) : texto.includes(t)))
    .map(([que, t]) => `${que}: ${t}`);
}
