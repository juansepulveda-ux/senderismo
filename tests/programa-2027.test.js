// Las semanas creadas con el programa anterior se ponen al día solas, sin pisar lo hecho a mano.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../api/admin.js';
import { PLANTILLA_SEMANA } from '../assets/js/comun/programa.js';
import { cambiar, leer } from '../lib/almacen.js';
import { olvidarPuestaAlDia } from '../lib/programa-2027.js';
import { k } from '../lib/redis.js';
import { CLAVE_ADMIN, entrar, pedir, prepararPrueba } from './ayuda.js';
import { HORAS_CERRO } from './ejemplos-documentos.js';
import { MIERCOLES, escenario } from './dominio-ayuda.test.js';

const VIERNES = '2027-01-15';
const VIEJO = {
  ...HORAS_CERRO,
  titulo: 'Senderismo',
  lugarId: 'las-varas',
  lugar: 'Cerro Las Varas',
  planB: [
    { hora: '09:00', titulo: 'Boulder en equipos' },
    { hora: '11:30', titulo: 'Escalada en ruta' },
    { hora: '13:00', titulo: 'Almuerzo grupal' },
    { hora: '15:00', titulo: 'Actividad extra' },
    { hora: '16:00', titulo: 'Retiro en Muro Mall Sport' }
  ]
};
let p, e, cookie;
beforeEach(async () => {
  p = prepararPrueba({ hora: '2027-01-10T14:00:00Z' });
  olvidarPuestaAlDia();
  e = await escenario();
  cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
});
afterEach(() => p.terminar());

const comoAntes = (cambios = {}) =>
  cambiar(k('semana', e.sid), s => {
    Object.assign(s.dias[MIERCOLES], structuredClone(VIEJO), cambios);
  });
const abrir = async () => {
  const r = await pedir(api, { query: { ver: 'semana', id: e.sid }, cookie });
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return (await leer(k('semana', e.sid))).dias;
};

test('cambia lugar, horas y programa, y deja al equipo asignado', async () => {
  await comoAntes();
  const antes = (await leer(k('semana', e.sid))).dias[MIERCOLES];
  await cambiar(
    k('ajustes'),
    a => {
      a.lugares = [{ id: 'las-varas', nombre: 'Cerro Las Varas', tipo: 'cerro' }];
    },
    { crear: {} }
  );
  const dia = (await abrir())[MIERCOLES];
  const { dia: _, ...nuevo } = PLANTILLA_SEMANA[2];
  assert.deepEqual(dia, { ...antes, ...nuevo });
  assert.equal(dia.equipo.length, 2);
  const { lugares } = await leer(k('ajustes'));
  assert.deepEqual(
    lugares.map(l => l.id),
    ['morro-las-papas']
  );
});

test('lo que alguien corrigió se queda, y se hace una sola vez', async () => {
  const mio = [{ hora: '08:10', titulo: 'Llegada', clave: 'recepcion' }];
  await comoAntes({ inicio: '08:10', titulo: 'Caminata larga', programa: mio });
  let dia = (await abrir())[MIERCOLES];
  assert.deepEqual(
    [dia.inicio, dia.titulo, dia.programa, dia.lugarId],
    ['08:10', 'Caminata larga', mio, 'morro-las-papas']
  );
  await comoAntes();
  olvidarPuestaAlDia();
  dia = (await abrir())[MIERCOLES];
  assert.equal(dia.lugarId, 'las-varas', 'la segunda vez no toca nada');
});

test('no toca un día que ya pasó ni uno que ya partió', async () => {
  await comoAntes();
  await cambiar(k('semana', e.sid), s => {
    Object.assign(s.dias[VIERNES], { inicio: '08:00', termino: '16:30', retiro: '16:00' });
  });
  p.reloj('2027-01-14T14:00:00Z');
  cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
  const dias = await abrir();
  assert.equal(dias[MIERCOLES].lugar, 'Cerro Las Varas');
  assert.equal(dias[VIERNES].inicio, '08:30');
});
