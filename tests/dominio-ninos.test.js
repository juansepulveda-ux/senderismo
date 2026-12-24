// Lista de niños: a mano, pegada y desde SACRA. Y quién puede entrar con qué RUT.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prepararPrueba } from './ayuda.js';
import { ADMIN, MIERCOLES, escenario, falla, op, rut } from './dominio-ayuda.test.js';
import { cambiar } from '../lib/almacen.js';
import {
  accesosVigentes,
  agregarNino,
  alertasDeFicha,
  contarFamilias,
  edadNino,
  editarNino,
  errorSacra,
  importarLista,
  leerLista,
  leerNinos,
  accesosDe,
  posiblesRepetidos,
  previaLista,
  reponerNino,
  retirarNino,
  unirSacra
} from '../lib/ninos.js';
import { k } from '../lib/redis.js';
import { resumenRut } from '../lib/resumen-rut.js';
import { crearSemana, exigirSemana, guardarSemana } from '../lib/semanas.js';
import { leer } from '../lib/almacen.js';

let p, e;
beforeEach(async () => {
  p = prepararPrueba({ hora: '2027-01-13T12:00:00Z' });
  e = await escenario();
});
afterEach(() => p.terminar());

const docNinos = () => leer(k('ninos', e.sid));
const uno = async nid => (await docNinos()).ninos[nid];
const accesos = async resumen => accesosDe(await docNinos(), resumen);
const entra = async numero => (await accesos(resumenRut(rut(numero)))).map(a => a.nid);

test('con el RUT de un niño se ve solo a ese niño; con el de un apoderado, a todos los suyos', async () => {
  const { martina, vicente, emilia } = e.nids;
  assert.deepEqual(await entra(24123456), [martina]);
  assert.deepEqual((await entra(12000001)).sort(), [martina, vicente].sort());
  assert.deepEqual(await entra(12000002), [emilia]);
  assert.deepEqual(await entra(19999999), []);
  const [a] = await accesos(resumenRut(rut(12000002)));
  assert.deepEqual(a.apoderado, { id: 'p1', nombre: 'Andrea Fuentes', relacion: 'Mamá' });

  // Nada que no sea una huella completa calza, ni siquiera con quienes no tienen RUT.
  await agregarNino(e.sid, { nombre: 'Sin Documento' }, ADMIN);
  for (const malo of [null, undefined, '', 'null', '0'.repeat(64), {}])
    assert.deepEqual(await accesos(malo), []);
  assert.deepEqual(accesosDe(null, resumenRut(rut(24123456))), []);
});

test('la sesión de una familia pierde al niño que se retira o cambia de RUT', async () => {
  const suyos = await accesos(resumenRut(rut(12000001)));
  const vigentes = async () => accesosVigentes(await docNinos(), suyos);
  assert.equal((await vigentes()).length, 2);
  await retirarNino(e.sid, e.nids.vicente, ADMIN, { motivo: 'Avisó la mamá' });
  assert.deepEqual(await vigentes(), [e.nids.martina]);
  // La fila sigue: nada se borra.
  assert.ok((await uno(e.nids.vicente)).retiradoEn);
  await reponerNino(e.sid, e.nids.vicente, ADMIN);
  assert.equal((await vigentes()).length, 2);

  // El RUT estaba mal y era de otra persona: quien entró con él queda afuera.
  const { apoderados } = await uno(e.nids.martina);
  await editarNino(
    e.sid,
    e.nids.martina,
    { apoderados: apoderados.map(a => ({ ...a, rut: rut(12000009) })) },
    ADMIN
  );
  assert.deepEqual(await vigentes(), [e.nids.vicente]);
  // Con el RUT del niño: cambia, y se cae.
  const propio = await accesos(resumenRut(rut(24123458)));
  await editarNino(e.sid, e.nids.emilia, { rut: rut(24123459) }, ADMIN);
  assert.deepEqual(accesosVigentes(await docNinos(), propio), []);
});

test('un RUT no puede quedar en dos niños ni ser el del apoderado', async () => {
  await falla(
    agregarNino(e.sid, { nombre: 'Otra Niña', rut: rut(24123456) }, ADMIN),
    'rut-repetido',
    409
  );
  await falla(editarNino(e.sid, e.nids.emilia, { rut: rut(24123456) }, ADMIN), 'rut-repetido', 409);
  await falla(editarNino(e.sid, e.nids.emilia, { rut: rut(12000002) }, ADMIN), 'rut', 400);
  await falla(editarNino(e.sid, e.nids.emilia, { rut: '24.123.456-0' }, ADMIN), 'rut', 400);
  // Dos personas a la vez con el mismo RUT: entra uno.
  const r = await Promise.allSettled(
    ['Uno Prueba', 'Dos Prueba'].map(nombre =>
      agregarNino(e.sid, { nombre, rut: rut(24555555) }, ADMIN)
    )
  );
  assert.deepEqual(r.map(x => x.status).sort(), ['fulfilled', 'rejected']);
});

test('el equipo agrega a un niño solo en la semana activa y con un teléfono', async () => {
  const nuevo = {
    nombre: 'Lucas Paredes',
    apoderados: [{ nombre: 'Hernán Paredes', relacion: 'Papá', telefono: '9 4444 4444' }]
  };
  const { nid } = await agregarNino(e.sid, nuevo, e.jefa);
  assert.deepEqual([(await uno(nid)).origen, (await uno(nid)).agregadoPor], ['manual', e.jefa.id]);
  await falla(agregarNino(e.sid, { nombre: 'Lucas Paredes' }, e.jefa), 'apoderado', 400);
  await falla(
    agregarNino(e.sid, { ...nuevo, apoderados: [{ nombre: 'Hernán Paredes' }] }, e.jefa),
    'apoderado-telefono',
    400
  );
  await falla(agregarNino(e.sid, nuevo, e.soto), 'permiso', 403);
  const otra = (await crearSemana({ desde: '2027-01-18' }, ADMIN)).id;
  await falla(agregarNino(otra, nuevo, e.jefa), 'solo-lectura', 403);
  await agregarNino(otra, nuevo, ADMIN);
});

test('un niño que está con el equipo no se puede retirar de la lista', async () => {
  const asistencia = { [e.nids.martina]: { estado: 'presente' } };
  await cambiar(
    k('dia', e.sid, MIERCOLES),
    d => void Object.assign(d, { asistencia, entregas: {} }),
    {
      crear: {}
    }
  );
  await falla(retirarNino(e.sid, e.nids.martina, ADMIN), 'presente', 409);
  await cambiar(k('dia', e.sid, MIERCOLES), d => void (d.entregas[e.nids.martina] = { en: 'x' }));
  await retirarNino(e.sid, e.nids.martina, ADMIN);
});

test('lista pegada: separadores, fechas, títulos y comillas', () => {
  const filas = texto => leerLista(texto).filas;
  const [a] = filas(`Martina Soto\t${rut(24000001)}\t02-05-2017\tPaula Soto (mamá)\t9 1111 1111`);
  assert.equal(a.estado, 'nuevo');
  assert.equal(a.nino.nacimiento, '2017-05-02');
  assert.deepEqual(
    [a.nino.apoderados[0].nombre, a.nino.apoderados[0].relacion, a.nino.apoderados[0].telefono],
    ['Paula Soto', 'mamá', '+56911111111']
  );
  assert.equal(filas('Martina Soto;;2017-05-02;;')[0].nino.nacimiento, '2017-05-02');
  assert.equal(filas('Martina Soto;;2/5/17;;')[0].nino.nacimiento, '2017-05-02');
  assert.equal(filas('"Soto Pérez, Martina",,,,')[0].nino.nombre, 'Soto Pérez, Martina');
  assert.equal(filas('Martina Soto\r\n\r\nEmilia Fuentes\r\n').length, 2);

  // Con títulos, el orden de las columnas da lo mismo.
  const [t] = filas(
    `Teléfono;RUT apoderado;Nombre;Apoderado;RUT\n911111111;${rut(12000001)};Martina Soto;Paula Soto;${rut(24000001)}`
  );
  assert.deepEqual(
    [t.nino.nombre, t.nino.rut, t.nino.apoderados[0].rut, t.errores],
    ['Martina Soto', rut(24000001), rut(12000001), []]
  );
});

test('lista pegada: cada fila dice qué está mal, y lo malo no entra', async () => {
  const texto = [
    'Josefa Molina;24.000.001-1;31-02-2017;Rosa Molina;123',
    `Amanda Silva;${rut(24000002)};01-01-2016;Carla Silva;922223333`,
    `Amanda Silva;${rut(24000002)};01-01-2016;Carla Silva;922223333`,
    'martina  soto perez;;;;',
    ';;;Alguien;9 1111 1111',
    'Tomás Araya;;;;955556666'
  ].join('\n');
  const v = await previaLista(e.sid, texto);
  assert.deepEqual(
    v.filas.map(f => f.estado),
    ['error', 'nuevo', 'repetido', 'repetido', 'error', 'error']
  );
  assert.equal(v.filas[0].errores.length, 3);
  assert.match(v.filas[5].errores[0], /apoderado/);
  assert.deepEqual([v.nuevos, v.repetidos, v.errores], [1, 2, 3]);
  assert.ok(!JSON.stringify(v).includes('resumen'));

  const mismo = op();
  const r = await importarLista(e.sid, texto, ADMIN, { op: mismo });
  await importarLista(e.sid, texto, ADMIN, { op: mismo });
  assert.deepEqual([r.agregados, r.repetidos, r.errores], [1, 2, 3]);
  assert.equal((await leerNinos(e.sid)).length, 4);
  assert.equal((await entra(24000002)).length, 1);
  await falla(importarLista(e.sid, texto, ADMIN), 'sin-nuevos', 400);
  await falla(importarLista(e.sid, texto, e.jefa), 'permiso', 403);
  assert.throws(() => leerLista('x'.repeat(20_001)), { codigo: 'lista' });
  assert.throws(() => leerLista('Nombre;RUT\n'), { codigo: 'lista' });
});

const deSacra = (sacraId, nombre, cambios = {}) => ({
  sacraId,
  nombre,
  rut: null,
  nacimiento: null,
  telefono: null,
  correo: null,
  apoderados: [],
  clases: ['1'],
  ...cambios
});
const traer = (ninos, cambios) => ({ completo: true, aviso: null, clases: [], ninos, ...cambios });

test('SACRA: une por RUT y por nombre, completa y no pisa lo escrito a mano', async () => {
  await editarNino(e.sid, e.nids.emilia, { nombre: 'Emilia Fuentes L.' }, ADMIN);
  const { nid: tomas } = await agregarNino(e.sid, { nombre: 'Tomás Araya Díaz' }, ADMIN);
  const lista = traer([
    deSacra('10', 'Martina Soto', { rut: rut(24123456), nacimiento: '2017-05-02' }),
    deSacra('11', 'Emilia Fuentes Lagos', { rut: rut(24123458) }),
    deSacra('12', 'TOMAS ARAYA DIAZ', {
      rut: rut(24000009),
      apoderados: [
        {
          nombre: 'Inés Díaz',
          relacion: 'Mamá',
          telefono: '+56955555555',
          correo: null,
          rut: rut(12000005)
        }
      ]
    }),
    deSacra('13', 'Josefa Molina')
  ]);
  const mismo = op();
  const r = await unirSacra(e.sid, lista, ADMIN, { op: mismo });
  assert.deepEqual([r.nuevos, r.actualizados, r.faltan], [1, 3, 0]);
  assert.equal((await unirSacra(e.sid, lista, ADMIN, { op: mismo })).repetida, true);
  assert.equal((await leerNinos(e.sid)).length, 5);

  const m = await uno(e.nids.martina);
  assert.deepEqual([m.nombre, m.nacimiento, m.sacraId], ['Martina Soto Pérez', '2017-05-02', '10']);
  assert.equal((await uno(e.nids.emilia)).nombre, 'Emilia Fuentes L.');
  const t = await uno(tomas);
  assert.deepEqual(
    [t.nombre, t.rut, t.apoderados[0].nombre],
    ['Tomás Araya Díaz', rut(24000009), 'Inés Díaz']
  );
  assert.deepEqual(await entra(12000005), [tomas]);

  // Volver a traer lo mismo no cambia nada; un dato nuevo de SACRA en un campo suyo sí entra.
  const otra = await unirSacra(e.sid, lista, ADMIN);
  assert.deepEqual([otra.nuevos, otra.actualizados], [0, 0]);
  lista.ninos[3] = deSacra('13', 'Josefa Molina Reyes');
  await unirSacra(e.sid, lista, ADMIN);
  assert.ok((await leerNinos(e.sid)).some(n => n.nombre === 'Josefa Molina Reyes'));
  assert.ok((await exigirSemana(e.sid)).sacra.actualizadaEn);
});

test('SACRA: quien ya no viene se marca, no se quita; quien fue retirado no vuelve solo', async () => {
  const lista = [deSacra('10', 'Josefa Molina'), deSacra('11', 'Amanda Silva')];
  await unirSacra(e.sid, traer(lista), ADMIN);
  const ids = Object.fromEntries((await leerNinos(e.sid)).map(n => [n.sacraId, n.id]));
  // Con una lista incompleta no se puede decir que alguien falta.
  await unirSacra(e.sid, traer([], { completo: false }), ADMIN);
  assert.equal((await uno(ids[10])).faltaEnSacra, null);

  const r = await unirSacra(e.sid, traer([lista[1]]), ADMIN);
  assert.equal(r.faltan, 1);
  assert.deepEqual(
    [(await uno(ids[10])).activo, Boolean((await uno(ids[10])).faltaEnSacra)],
    [true, true]
  );
  // Los agregados a mano no están en SACRA y no se marcan.
  assert.equal((await uno(e.nids.martina)).faltaEnSacra, null);
  assert.equal((await unirSacra(e.sid, traer(lista), ADMIN)).reaparecen, 1);
  assert.equal((await uno(ids[10])).faltaEnSacra, null);

  await retirarNino(e.sid, ids[11], ADMIN);
  await unirSacra(e.sid, traer(lista), ADMIN);
  assert.equal((await uno(ids[11])).activo, false);
  assert.equal((await leerNinos(e.sid)).length, 5);
});

test('SACRA: un RUT que es de otra persona no abre la ficha equivocada', async () => {
  const r = await unirSacra(
    e.sid,
    traer([
      deSacra('10', 'Josefa Molina', { rut: rut(24000001) }),
      // El mismo RUT en otra niña, y otra con el RUT de su mamá.
      deSacra('11', 'Amanda Silva', { rut: rut(24000001) }),
      deSacra('12', 'Lucas Paredes', {
        rut: rut(12000007),
        apoderados: [
          {
            nombre: 'Hernán Paredes',
            relacion: 'Papá',
            telefono: null,
            correo: null,
            rut: rut(12000007)
          }
        ]
      }),
      // Mismo nombre que Martina, pero con otro RUT: es otra niña.
      deSacra('13', 'Martina Soto Pérez', { rut: rut(24000004) })
    ]),
    ADMIN
  );
  assert.equal(r.nuevos, 4);
  assert.equal(r.avisos.filter(a => /Revísalo/.test(a)).length, 2);
  assert.equal((await entra(24000001)).length, 1);
  assert.notDeepEqual(await entra(24000004), [e.nids.martina]);
  assert.equal(posiblesRepetidos(await leerNinos(e.sid)).length, 1);
});

test('SACRA: usa solo las clases elegidas y anota los errores', async () => {
  await guardarSemana(e.sid, { clases: ['1', '2'] }, ADMIN);
  await unirSacra(
    e.sid,
    traer([deSacra('10', 'Josefa Molina'), deSacra('11', 'Clase Ajena', { clases: ['99'] })]),
    ADMIN
  );
  assert.ok(!(await leerNinos(e.sid)).some(n => n.nombre === 'Clase Ajena'));
  await errorSacra(e.sid, 'El ERP no respondió.', ADMIN);
  assert.equal((await exigirSemana(e.sid)).sacra.error, 'El ERP no respondió.');
  assert.equal((await leerNinos(e.sid)).length, 4);
});

test('familias, edad y alertas de salud', async () => {
  const ninos = await leerNinos(e.sid);
  assert.equal(contarFamilias(ninos), 2);
  assert.equal(edadNino({ nacimiento: '2017-01-14' }, '2027-01-13'), 9);
  assert.equal(edadNino({ nacimiento: null }), null);

  const si = texto => ({ si: true, texto });
  const firmada = { docId: 'd1', salud: { alergia: si('Maní'), otros: 'Se marea en auto' } };
  assert.deepEqual(alertasDeFicha(firmada), [
    { tipo: 'alergia', texto: 'Maní', sinFirmar: false },
    { tipo: 'condicion', texto: 'Se marea en auto', sinFirmar: false }
  ]);
  // Una corrección sin firmar suma lo nuevo y no apaga lo firmado.
  const corrige = {
    ...firmada,
    correccion: { salud: { alergia: { si: false }, lesion: si('Esguince') } }
  };
  assert.deepEqual(
    alertasDeFicha(corrige).map(a => [a.tipo, a.sinFirmar]),
    [
      ['alergia', false],
      ['condicion', false],
      ['lesion', true]
    ]
  );
  assert.deepEqual(alertasDeFicha(null), []);
});
