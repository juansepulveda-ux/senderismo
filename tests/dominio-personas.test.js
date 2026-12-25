// Equipo: altas, invitación de un solo uso, ingreso con clave propia o de Monitores y sesiones.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, scryptSync } from 'node:crypto';
import { prepararPrueba } from './ayuda.js';
import { ADMIN, falla, rut } from './dominio-ayuda.test.js';
import { leerAuditoria } from '../lib/auditoria.js';
import {
  cambiarClave,
  certificadosDe,
  exigirPersona,
  guardarCertificado,
  guardarPersona,
  ingresar,
  invitar,
  ponerClave,
  leerPersonas,
  nombresCortos,
  personaDeSesion,
  personaParaAdmin,
  restablecerClave,
  textoInvitacion
} from '../lib/personas.js';
import { prefijoModulos } from '../lib/redis.js';

const RUT = rut(15000001);
const CLAVE = 'escalada segura 27';
const DESDE = { ip: '10.0.0.1' };
let p, tid;
beforeEach(async () => {
  p = prepararPrueba({ hora: '2027-01-08T12:00:00Z' });
  tid = (await guardarPersona({ nombre: 'Camila Rivas', rut: RUT, cargo: 'Guía' }, ADMIN)).tid;
});
afterEach(() => p.terminar());

const huella = r => createHash('sha256').update(r).digest('hex');
// Clave de Monitores, tal como la guarda modulosmuro.
function enMonitores(r, clave, { id = 'mon-1', digest = huella(r), version = 'v1' } = {}) {
  const salt = 'ab'.repeat(16);
  p.memoria.comando('SET', `${prefijoModulos()}:monitor-rut:${huella(r)}`, id);
  p.memoria.comando(
    'SET',
    `${prefijoModulos()}:monitor-pass:${id}`,
    JSON.stringify({ salt, hash: scryptSync(clave, salt, 64).toString('hex'), digest, version })
  );
}
const activar = async (clave = CLAVE) => {
  const { codigo } = await invitar(tid, ADMIN);
  return ingresar({ rut: RUT, codigo, clave }, DESDE);
};

test('primer ingreso con código y clave propia; después, RUT y clave', async () => {
  assert.equal((await ingresar({ rut: RUT }, DESDE)).paso, 'clave');
  const { codigo, vence } = await invitar(tid, ADMIN);
  assert.deepEqual(await ingresar({ rut: RUT }, DESDE), { paso: 'codigo', nombre: null });
  assert.match(codigo, /^[A-HJKMNP-Z2-9]{8}$/);
  assert.equal(vence, '2027-01-15T12:00:00.000Z');
  // El código no queda escrito en ninguna parte de la base.
  const [, claves] = p.memoria.comando('SCAN', '0', 'COUNT', 1000);
  assert.ok(claves.length > 1);
  const todo = claves.map(c =>
    /:auditoria$/.test(c)
      ? p.memoria.comando('LRANGE', c, 0, -1)
      : /:secretos$/.test(c)
        ? p.memoria.comando('HGETALL', c)
        : p.memoria.texto(c)
  );
  assert.ok(!JSON.stringify(todo).includes(codigo));

  const escrito = ` ${codigo.slice(0, 4).toLowerCase()}-${codigo.slice(4)} `;
  assert.deepEqual(await ingresar({ rut: '15.000.001-' + RUT.at(-1), codigo: escrito }, DESDE), {
    paso: 'crear',
    nombre: 'Camila Rivas'
  });
  for (const facil of ['corta', '12345678', 'aaaaaaaaaa', `x${RUT.split('-')[0]}`])
    await falla(
      ingresar({ rut: RUT, codigo, clave: facil }, DESDE),
      facil === 'corta' ? 'clave-corta' : 'clave-facil',
      400
    );
  const { sesion, persona } = await ingresar({ rut: RUT, codigo, clave: CLAVE }, DESDE);
  assert.equal(persona.id, tid);
  assert.equal((await personaDeSesion(sesion)).id, tid);

  assert.deepEqual(await ingresar({ rut: RUT }, DESDE), { paso: 'clave', nombre: null });
  assert.ok((await ingresar({ rut: RUT, clave: CLAVE }, DESDE)).sesion);
  // El código ya no sirve, ni solo ni con otra clave.
  await falla(ingresar({ rut: RUT, codigo }, DESDE), 'codigo', 401);
  await falla(ingresar({ rut: RUT, codigo, clave: 'otra clave 99' }, DESDE), 'codigo', 401);
  await falla(invitar(tid, ADMIN), 'ya-activa', 409);
});

test('quien no está en el equipo se ve igual que una clave mala', async () => {
  await activar();
  const nadie = rut(16000000);
  assert.deepEqual(await ingresar({ rut: nadie }, DESDE), await ingresar({ rut: RUT }, DESDE));
  const mensaje = r =>
    ingresar({ rut: r, clave: 'no es esta' }, DESDE).then(
      () => assert.fail('entró'),
      x => [x.estado, x.codigo, x.message]
    );
  assert.deepEqual(await mensaje(nadie), await mensaje(RUT));
  await falla(ingresar({ rut: '15.000.001-0', clave: CLAVE }, DESDE), 'rut-invalido', 400);
  await falla(ingresar({ rut: { $ne: 1 }, clave: CLAVE }, DESDE), 'rut-invalido', 400);
});

test('el código vence, es de una sola persona y el nuevo anula al anterior', async () => {
  const otro = (await guardarPersona({ nombre: 'Pedro Salas', rut: rut(15000002) }, ADMIN)).tid;
  const { codigo } = await invitar(tid, ADMIN);
  await falla(ingresar({ rut: rut(15000002), codigo }, DESDE), 'codigo', 401);
  const { codigo: nuevo } = await invitar(tid, ADMIN);
  await falla(ingresar({ rut: RUT, codigo }, DESDE), 'codigo', 401);
  p.reloj('2027-01-15T12:00:01Z');
  await falla(ingresar({ rut: RUT, codigo: nuevo }, DESDE), 'codigo', 401);
  assert.equal(personaParaAdmin(await exigirPersona(tid)).acceso, 'invitacion-vencida');
  await guardarPersona({ tid: otro, activo: false }, ADMIN);
  await falla(invitar(otro, ADMIN), 'inactiva', 409);
});

test('dos teléfonos usan el mismo código a la vez: entra uno', async () => {
  const { codigo } = await invitar(tid, ADMIN);
  const r = await Promise.allSettled(
    ['clave del primero', 'clave del segundo'].map(clave =>
      ingresar({ rut: RUT, codigo, clave }, DESDE)
    )
  );
  assert.deepEqual(r.map(x => x.status).sort(), ['fulfilled', 'rejected']);
});

test('con clave de Monitores: se usa esa y no se escribe nada allá', async () => {
  enMonitores(RUT, 'mi clave monitores');
  const foto = () =>
    ['monitor-rut:' + huella(RUT), 'monitor-pass:mon-1'].map(c =>
      p.memoria.comando('GET', `${prefijoModulos()}:${c}`)
    );
  const antes = foto();
  await falla(ingresar({ rut: RUT, clave: 'mi clave monitores' }, DESDE), 'sin-clave', 403);
  const { codigo } = await invitar(tid, ADMIN);
  assert.equal((await ingresar({ rut: RUT, codigo }, DESDE)).paso, 'clave');
  await falla(ingresar({ rut: RUT, codigo, clave: 'cualquier otra' }, DESDE), 'credenciales', 401);
  const { sesion } = await ingresar({ rut: RUT, codigo, clave: 'mi clave monitores' }, DESDE);
  assert.ok(await personaDeSesion(sesion));
  assert.ok((await ingresar({ rut: RUT, clave: 'mi clave monitores' }, DESDE)).sesion);
  await falla(cambiarClave({ actual: 'x', nueva: CLAVE }, sesion), 'de-monitores', 409);
  assert.deepEqual(foto(), antes);

  // Si cambia su clave allá, se cierra acá y hay que darle acceso de nuevo.
  enMonitores(RUT, 'clave cambiada', { version: 'v2' });
  assert.equal(await personaDeSesion(sesion), null);
  await falla(ingresar({ rut: RUT, clave: 'mi clave monitores' }, DESDE), 'credenciales', 401);
  await falla(ingresar({ rut: RUT, clave: 'clave cambiada' }, DESDE), 'sin-clave', 403);
});

test('crear una clave en Monitores con el RUT de otro no abre esta plataforma', async () => {
  const { sesion } = await activar();
  // En Monitores basta el RUT para crear la clave de quien no tiene.
  enMonitores(RUT, 'clave del intruso');
  await falla(ingresar({ rut: RUT, clave: 'clave del intruso' }, DESDE), 'credenciales', 401);
  assert.ok((await ingresar({ rut: RUT, clave: CLAVE }, DESDE)).sesion);
  assert.ok(await personaDeSesion(sesion));
});

test('una clave de Monitores creada con otro RUT no vale', async () => {
  enMonitores(RUT, 'mi clave monitores', { digest: huella(rut(15000002)) });
  const { codigo } = await invitar(tid, ADMIN);
  assert.equal((await ingresar({ rut: RUT, codigo }, DESDE)).paso, 'crear');
});

test('la clave que elige administración sirve de inmediato, sin invitación', async () => {
  const entrar = clave => ingresar({ rut: RUT, clave }, DESDE);
  await falla(entrar('cumbre alta 27'), 'sin-clave', 403);
  for (const [mala, codigo] of [
    ['corta', 'clave-corta'],
    [RUT, 'clave-facil'],
    ['12345678', 'clave-facil'],
    [undefined, 'clave-corta']
  ])
    await falla(ponerClave(tid, mala, ADMIN), codigo, 400);
  await falla(
    ponerClave(tid, 'cumbre alta 27', { tipo: 'equipo', id: tid, nombre: 'x' }),
    'permiso'
  );

  // Un código que ya se había mandado deja de servir.
  const { codigo } = await invitar(tid, ADMIN);
  await ponerClave(tid, 'cumbre alta 27', ADMIN);
  await falla(ingresar({ rut: RUT, codigo, clave: CLAVE }, DESDE), 'codigo', 401);
  assert.equal(personaParaAdmin(await exigirPersona(tid)).acceso, 'activo');
  assert.deepEqual(await ingresar({ rut: RUT }, DESDE), { paso: 'clave', nombre: null });
  const { sesion } = await entrar('cumbre alta 27');
  assert.ok(await personaDeSesion(sesion));

  // Otra clave: la anterior no sirve y se cierran las sesiones abiertas.
  await ponerClave(tid, 'cumbre baja 28', ADMIN);
  assert.equal(await personaDeSesion(sesion), null);
  await falla(entrar('cumbre alta 27'), 'credenciales', 401);
  // La persona la puede cambiar después por una suya.
  const { sesion: nueva } = await entrar('cumbre baja 28');
  await cambiarClave({ actual: 'cumbre baja 28', nueva: CLAVE }, nueva);
  assert.ok((await entrar(CLAVE)).sesion);

  for (const [clave, { valor }] of p.memoria.datos)
    assert.doesNotMatch(JSON.stringify(valor), /cumbre (alta|baja)/, clave);
  await guardarPersona({ tid, activo: false }, ADMIN);
  await falla(ponerClave(tid, 'cumbre alta 27', ADMIN), 'inactiva', 409);
});

test('al agregar a alguien se le puede dejar la clave puesta', async () => {
  const otro = rut(15000002);
  await falla(
    guardarPersona({ nombre: 'Pedro Salas', rut: otro, clave: 'corta' }, ADMIN),
    'clave-corta',
    400
  );
  await guardarPersona({ nombre: 'Pedro Salas', rut: otro, clave: 'cumbre alta 27' }, ADMIN);
  const { sesion } = await ingresar({ rut: otro, clave: 'cumbre alta 27' }, DESDE);
  assert.ok(await personaDeSesion(sesion));
  // Al corregir sus datos la clave no se toca.
  await guardarPersona({ tid: sesion.tid, cargo: 'Guía', clave: 'otra clave 2027' }, ADMIN);
  assert.ok(await personaDeSesion(sesion));
});

test('la sesión muere si la persona queda inactiva, le cambian el RUT o se restablece', async () => {
  const { sesion } = await activar();
  await guardarPersona({ tid, telefono: '9 5555 5555' }, ADMIN);
  assert.ok(await personaDeSesion(sesion));
  for (const falsa of [
    null,
    {},
    { ...sesion, acceso: 9 },
    { ...sesion, version: 'x' },
    { ...sesion, con: 'monitores' },
    { ...sesion, tid: '__proto__' }
  ])
    assert.equal(await personaDeSesion(falsa), null);

  const { codigo } = await restablecerClave(tid, ADMIN);
  assert.equal(await personaDeSesion(sesion), null);
  await falla(ingresar({ rut: RUT, clave: CLAVE }, DESDE), 'falta-codigo', 403);
  const nueva = await ingresar({ rut: RUT, codigo, clave: 'otra clave 2027' }, DESDE);
  await falla(ingresar({ rut: RUT, clave: CLAVE }, DESDE), 'credenciales', 401);

  await guardarPersona({ tid, activo: false }, ADMIN);
  assert.equal(await personaDeSesion(nueva.sesion), null);
  await falla(ingresar({ rut: RUT, clave: 'otra clave 2027' }, DESDE), 'credenciales', 401);
  // Reactivar no devuelve la sesión: hay que invitar de nuevo.
  await guardarPersona({ tid, activo: true }, ADMIN);
  assert.equal(await personaDeSesion(nueva.sesion), null);
  assert.equal(personaParaAdmin(await exigirPersona(tid)).acceso, 'sin-invitar');
});

test('cambiar la clave propia cierra las otras sesiones y deja abierta esta', async () => {
  const { sesion } = await activar();
  const { sesion: otra } = await ingresar({ rut: RUT, clave: CLAVE }, DESDE);
  await falla(
    cambiarClave({ actual: 'no es', nueva: 'clave nueva 27' }, sesion),
    'clave-actual',
    400
  );
  const r = await cambiarClave({ actual: CLAVE, nueva: 'clave nueva 27' }, sesion);
  assert.ok(await personaDeSesion(r.sesion));
  assert.equal(await personaDeSesion(otra), null);
  assert.ok((await ingresar({ rut: RUT, clave: 'clave nueva 27' }, DESDE)).sesion);
});

test('ocho fallas seguidas detienen a quien prueba claves, sin dejar afuera a la persona', async () => {
  await activar();
  const codigos = [];
  for (let i = 0; i < 9; i++)
    await ingresar({ rut: RUT, clave: `prueba ${i}` }, { ip: '6.6.6.6' }).catch(x =>
      codigos.push(x.codigo)
    );
  assert.deepEqual(
    [codigos[0], codigos[7], codigos[8]],
    ['credenciales', 'credenciales', 'demasiados']
  );
  // Desde su propio teléfono, la persona entra igual.
  assert.ok((await ingresar({ rut: RUT, clave: CLAVE }, DESDE)).sesion);
  // Entrar bien no gasta intentos.
  for (let i = 0; i < 10; i++) await ingresar({ rut: RUT, clave: CLAVE }, DESDE);
});

test('altas: sin RUT repetidos, y las vistas no llevan huellas', async () => {
  await falla(guardarPersona({ nombre: 'Otra Camila', rut: RUT }, ADMIN), 'rut-repetido', 409);
  await falla(guardarPersona({ nombre: 'X', rut: rut(1000000) }, ADMIN), 'nombre', 400);
  await falla(guardarPersona({ nombre: 'Sin Rut' }, ADMIN), 'rut', 400);
  await falla(
    guardarPersona(
      { nombre: 'Pedro Salas', rut: rut(15000002) },
      { tipo: 'equipo', id: tid, nombre: 'C' }
    ),
    'permiso',
    403
  );
  await invitar(tid, ADMIN);
  const vista = JSON.stringify(personaParaAdmin(await exigirPersona(tid)));
  assert.ok(!vista.includes('huella') && !vista.includes(huella(RUT)));
  await guardarPersona({ nombre: 'Camila Lagos', rut: rut(15000003) }, ADMIN);
  await guardarPersona({ nombre: 'Pedro Salas', rut: rut(15000004) }, ADMIN);
  assert.deepEqual(Object.values(nombresCortos(await leerPersonas())), [
    'Camila Lagos',
    'Camila Rivas',
    'Pedro'
  ]);
  assert.ok(
    !textoInvitacion({ nombre: 'Camila Rivas', rut: RUT }, 'ABCD2345', 'https://x').includes('15')
  );
  assert.ok(!JSON.stringify(await leerAuditoria()).includes(RUT));
});

test('certificados: el más nuevo de cada tipo, con los días que le quedan', async () => {
  const { id } = await guardarCertificado(
    tid,
    { tipo: 'Primeros auxilios', vence: '2027-01-31' },
    ADMIN
  );
  await guardarCertificado(tid, { tipo: 'primeros  auxilios', vence: '2026-01-31' }, ADMIN);
  await guardarCertificado(tid, { tipo: 'Escalada', vence: '2026-12-31' }, ADMIN);
  const ver = async () => certificadosDe(await exigirPersona(tid));
  assert.deepEqual(
    (await ver()).map(c => [c.tipo, c.dias, c.estado]),
    [
      ['Escalada', -8, 'vencido'],
      ['Primeros auxilios', 23, 'por-vencer']
    ]
  );
  await guardarCertificado(tid, { id, vence: '2029-01-31' }, ADMIN);
  assert.equal((await ver()).find(c => /auxilios/.test(c.tipo)).estado, 'vigente');
  // Corregir no borra: el anterior queda guardado.
  assert.equal((await exigirPersona(tid)).certificados.length, 4);
  await falla(guardarCertificado(tid, { tipo: 'WFR', vence: '31-01-2029' }, ADMIN), 'vence', 400);
});
