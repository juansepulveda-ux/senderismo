// El modo práctica: una copia con otra fecha que nunca toca lo real.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import admin from '../api/admin.js';
import archivo from '../api/archivo.js';
import equipo from '../api/equipo.js';
import familia from '../api/familia.js';
import { leer } from '../lib/almacen.js';
import { dentroDePractica } from '../lib/contexto.js';
import { k, redis } from '../lib/redis.js';
import { ahora } from '../lib/reloj.js';
import { ponerClave } from '../lib/personas.js';
import { suscripciones } from '../lib/webpush.js';
import { CLAVE_ADMIN, entrar, pedir, prepararPrueba } from './ayuda.js';
import { ADMIN, escenario, op } from './dominio-ayuda.test.js';

const ENSAYO = { fecha: '2027-02-01', hora: '08:00' };
const CLAVE = 'cumbre alta 27';
let p, e, cookie;
beforeEach(async () => {
  p = prepararPrueba({ hora: '2027-01-13T11:00:00Z' });
  e = await escenario();
  cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
});
afterEach(() => p.terminar());

const real = () =>
  JSON.stringify(
    [...p.memoria.datos].filter(
      ([c]) => c.startsWith('senderismo:v1:') && !/:(limite|sesion|practica|auditoria)/.test(c)
    )
  );
const copias = () => [...p.memoria.datos.keys()].filter(c => c.includes('-practica:'));
const enReal = (accion, mas) => pedir(admin, { cuerpo: { accion, op: op(), ...mas }, cookie });

// Empieza una práctica. → cómo pedir desde adentro, con la sesión de administración ya abierta.
async function practicar(cuando = ENSAYO) {
  const r = await enReal('practica-iniciar', cuando);
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  const token = /^\/practica\/([a-f0-9]{32})$/.exec(r.cuerpo.enlace)[1];
  const sesion = r.cookies.cc_admin_practica;
  const dentro = (api, { cookie: otra = sesion, cabeceras, ...mas }) =>
    pedir(api, {
      ...mas,
      cookie: [`cc_practica=${token}`, otra].filter(Boolean).join('; '),
      cabeceras: { 'x-practica': token, ...cabeceras }
    });
  return { token, dentro };
}

test('adentro es otro día, con los mismos datos, y afuera no cambia nada', async () => {
  const antes = real();
  const { dentro } = await practicar();
  assert.equal(real(), antes);

  const r = await dentro(admin, { query: { ver: 'inicio' } });
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.hoy, '2027-02-01');
  assert.equal(r.cuerpo.semana.id, e.sid);
  assert.equal(
    Number(r.cabeceras['x-practica-desfase']),
    Date.parse('2027-02-01T11:00:00Z') - Date.parse('2027-01-13T11:00:00Z')
  );
  const m = await dentro(admin, { cuerpo: { accion: 'mensaje', op: op(), texto: 'Ensayo' } });
  assert.equal(m.estado, 200, JSON.stringify(m.cuerpo));
  assert.equal(real(), antes, 'un mensaje de la práctica no llega a lo real');
  const afuera = await pedir(admin, { query: { ver: 'inicio' }, cookie });
  assert.equal(afuera.cuerpo.hoy, '2027-01-13');
  assert.ok(!JSON.stringify(afuera.cuerpo).includes('Ensayo'));
});

test('el equipo y las familias entran a la práctica con lo mismo de siempre', async () => {
  await ponerClave(e.tids.camila, CLAVE, ADMIN);
  const { dentro } = await practicar({ fecha: '2027-01-13', hora: '12:00' });
  const persona = await leer(k('equipo'));
  const suRut = persona.personas[e.tids.camila].rut;
  const r = await dentro(equipo, {
    cookie: '',
    cuerpo: { accion: 'entrar', rut: suRut, clave: CLAVE }
  });
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.ok(r.cookies.cc_equipo_practica);
  assert.equal(r.cookies.cc_equipo, undefined, 'la sesión de verdad no se toca');

  const pagina = await dentro(familia, { cookie: '', query: { ver: 'practica' } });
  assert.equal(pagina.estado, 200);
  assert.match(pagina.cuerpo.semana.enlace, /^\/s\/.+/);
});

test('una página abierta en el otro lado no lee ni escribe', async () => {
  const { token, dentro } = await practicar();
  // La app real que quedó abierta manda su cola con la cookie de la práctica puesta.
  const vieja = await dentro(admin, {
    cuerpo: { accion: 'mensaje', op: op(), texto: 'Real' },
    cabeceras: { 'x-practica': '' }
  });
  assert.deepEqual([vieja.estado, vieja.cuerpo.codigo], [425, 'practica-cambio']);
  // Y una de la práctica, con el navegador ya de vuelta en lo real.
  const r = await pedir(admin, {
    cuerpo: { accion: 'mensaje', op: op(), texto: 'Ensayo' },
    cookie,
    cabeceras: { 'x-practica': token }
  });
  assert.deepEqual([r.estado, r.cuerpo.codigo], [425, 'practica-cambio']);
  assert.equal((await redis('LLEN', k('chat', e.sid))) ?? 0, 0);
});

test('la hora solo avanza; al terminar se borra la copia y no se vuelve a lo real sin avisar', async () => {
  const { dentro } = await practicar();
  const mover = (fecha, hora) =>
    dentro(admin, { cuerpo: { accion: 'practica-hora', op: op(), fecha, hora } });
  assert.equal((await mover('2027-02-03', '14:30')).estado, 200);
  const r = await dentro(admin, { query: { ver: 'practica' } });
  assert.deepEqual(
    [r.cuerpo.fecha, r.cuerpo.hora, r.cuerpo.dentro],
    ['2027-02-03', '14:30', true],
    'la sesión sigue aunque adentro hayan pasado días'
  );
  assert.equal((await mover('2027-02-02', '08:00')).cuerpo.codigo, 'atras');
  assert.equal((await mover('2030-02-02', '08:00')).cuerpo.codigo, 'fecha');
  assert.ok(copias().length > 5);

  assert.equal((await dentro(admin, { cuerpo: { accion: 'practica-terminar' } })).estado, 200);
  assert.deepEqual(copias(), []);
  for (const api of [admin, equipo, familia]) {
    const tarde = await dentro(api, { query: { ver: 'estado' } });
    assert.deepEqual([tarde.estado, tarde.cuerpo.codigo], [410, 'practica-terminada']);
  }
  const pdf = await dentro(archivo, { query: { tipo: 'pdf' }, cabeceras: { 'x-practica': '' } });
  assert.equal(pdf.estado, 410);
});

test('empezar otra borra la anterior, y solo la abre administración', async () => {
  const uno = await practicar();
  const dos = await practicar({ fecha: '2027-02-08', hora: '09:00' });
  assert.equal((await uno.dentro(admin, { query: { ver: 'inicio' } })).estado, 410);
  assert.equal((await dos.dentro(admin, { query: { ver: 'inicio' } })).cuerpo.hoy, '2027-02-08');
  assert.equal(new Set(copias().map(c => c.split(':').slice(0, 3).join(':'))).size, 1);
  assert.equal(
    (await pedir(admin, { cuerpo: { accion: 'practica-iniciar', ...ENSAYO } })).estado,
    401
  );
  assert.equal(
    (await dos.dentro(admin, { cuerpo: { accion: 'practica-iniciar', ...ENSAYO } })).estado,
    409
  );
  assert.equal(
    (await enReal('practica-iniciar', { fecha: 'x', hora: '08:00' })).cuerpo.codigo,
    'fecha'
  );
});

test('nada que suene en un teléfono se copia, y la última barrera separa los dos espacios', async () => {
  await redis('HSET', k('avisos', e.sid), 'x', '{"endpoint":"https://fcm.googleapis.com/x"}');
  await practicar();
  assert.ok(!copias().some(c => /:(avisos|gps|vivo|practica)(:|$)/.test(c)));
  const id = (await leer(k('practica'))).id;
  await dentroDePractica({ id, desfase: 1000 }, async () => {
    assert.equal(ahora().toISOString(), '2027-01-13T11:00:01.000Z');
    assert.deepEqual(await suscripciones(e.sid), []);
    await assert.rejects(redis('SET', 'senderismo:v1:semanas', '{}'), /otro espacio/);
    await assert.rejects(redis('DEL', k('semanas')), /No se borran/);
  });
  await assert.rejects(redis('SET', `senderismo:v1-practica:${id}:semanas`, '{}'), /otro espacio/);
  await assert.rejects(redis('DEL', `senderismo:v1-practica:${id}:semanas`), /otro espacio/);
});
