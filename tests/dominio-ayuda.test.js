// Datos inventados que comparten las pruebas dominio-*. No trae pruebas propias.
import assert from 'node:assert/strict';
import { guardarDia, activarSemana, crearSemana } from '../lib/semanas.js';
import { agregarNino } from '../lib/ninos.js';
import { guardarPersona, leerPersonas, actorDe } from '../lib/personas.js';
import { guardarPaso, firmarFicha } from '../lib/fichas.js';
import { HORAS_CERRO, firmaEjemplo } from './ejemplos-documentos.js';

export const ADMIN = { tipo: 'admin', id: 'admin', nombre: 'Base de prueba' };
export const MIERCOLES = '2027-01-13';
export const firma = firmaEjemplo;

// RUT inventado con su dígito verificador correcto.
export function rut(numero) {
  let suma = 0;
  [...String(numero)].reverse().forEach((d, i) => (suma += d * (2 + (i % 6))));
  const dv = 11 - (suma % 11);
  return `${numero}-${dv === 11 ? '0' : dv === 10 ? 'K' : dv}`;
}

let numero = 0;
export const op = () => `op-de-prueba-${String(++numero).padStart(6, '0')}`;

export const falla = (promesa, codigo, estado) =>
  assert.rejects(
    async () => promesa,
    e => {
      assert.equal(e.codigo, codigo, `${e.codigo}: ${e.message}`);
      if (estado) assert.equal(e.estado, estado);
      return true;
    }
  );

export const DATOS = {
  nombre: 'Martina Soto Pérez',
  rut: rut(24123456),
  nacionalidad: 'Chilena',
  nacimiento: '2017-05-02',
  telefono: '9 1111 1111',
  correo: 'paula@example.com',
  direccion: 'Calle Inventada 123, Las Condes',
  experiencia: 'ninguna',
  emergencia: { nombre: 'Paula Soto', relacion: 'Mamá', telefono: '+56911111111' }
};
export const no = { si: false, texto: '' };
export const SALUD = {
  alergia: { si: true, texto: 'Picaduras de insecto' },
  condicion: no,
  medicamento: { si: true, texto: 'Antihistamínico en su mochila' },
  lesion: no,
  alimentacion: '',
  otros: ''
};
export const RETIRO = {
  autorizados: [
    { nombre: 'Paula Soto', relacion: 'Mamá', rut: rut(12000001), telefono: '9 1111 1111' }
  ]
};
export const RIESGOS_OK = {
  acepta: true,
  ubicacion: true,
  fotos: false,
  apoderado: 'Paula Soto',
  apoderadoRut: rut(12000001)
};

export async function llenarFicha(
  sid,
  nid,
  actor,
  { datos = {}, salud = {}, retiro = RETIRO, riesgos = {} } = {}
) {
  await guardarPaso(sid, nid, 1, { ...DATOS, ...datos }, actor);
  await guardarPaso(sid, nid, 2, { ...SALUD, ...salud }, actor);
  await guardarPaso(sid, nid, 3, retiro, actor);
  return firmarFicha(sid, nid, { riesgos: { ...RIESGOS_OK, ...riesgos }, firma: firma() }, actor);
}

// Semana 2 activa, con el miércoles en el cerro, tres personas y tres niños de dos familias.
export async function escenario({ activar = true } = {}) {
  const tids = [];
  for (const [i, nombre] of ['Camila Rivas', 'Pedro Salas', 'Nicolás Ortiz'].entries())
    tids.push((await guardarPersona({ nombre, rut: rut(15000001 + i), cargo: 'Guía' }, ADMIN)).tid);
  const [camila, pedro, nicolas] = tids;
  const { id: sid, enlace } = await crearSemana({ desde: '2027-01-11', numero: 2 }, ADMIN);
  await guardarDia(
    sid,
    MIERCOLES,
    {
      ...HORAS_CERRO,
      equipo: [
        { id: camila, rol: 'jefe', funciones: ['comunicaciones'] },
        { id: pedro, rol: 'asistente', funciones: ['auxilios', 'equipos'] }
      ]
    },
    ADMIN
  );
  if (activar) await activarSemana(sid, ADMIN);

  const paula = {
    nombre: 'Paula Soto',
    relacion: 'Mamá',
    telefono: '911111111',
    rut: rut(12000001)
  };
  const andrea = {
    nombre: 'Andrea Fuentes',
    relacion: 'Mamá',
    telefono: '922222222',
    rut: rut(12000002)
  };
  const alta = async (nombre, n, apoderado) =>
    (await agregarNino(sid, { nombre, rut: rut(n), apoderados: [apoderado] }, ADMIN)).nid;
  const martina = await alta('Martina Soto Pérez', 24123456, paula);
  const vicente = await alta('Vicente Soto Pérez', 24123457, paula);
  const emilia = await alta('Emilia Fuentes Lagos', 24123458, andrea);

  const personas = Object.fromEntries((await leerPersonas()).map(p => [p.id, p]));
  const familia = (nombre, ...ninos) => ({ tipo: 'familia', id: 'familia', sid, ninos, nombre });
  return {
    sid,
    enlace,
    tids: { camila, pedro, nicolas },
    nids: { martina, vicente, emilia },
    jefa: actorDe(personas[camila]),
    asistente: actorDe(personas[pedro]),
    ajeno: actorDe(personas[nicolas]),
    soto: familia('Paula Soto', martina, vicente),
    fuentes: familia('Andrea Fuentes', emilia)
  };
}
