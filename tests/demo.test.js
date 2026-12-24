// La demostración se arma con las mismas acciones que usan las pantallas: si una deja de funcionar o
// de calzar con las demás, acá se nota.
import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import apiAdmin from '../api/admin.js';
import apiEquipo from '../api/equipo.js';
import apiFamilia from '../api/familia.js';
import { validarRut } from '../assets/js/comun/rut.js';
import { pedir, prepararPrueba } from './ayuda.js';
import { MOMENTOS, sembrar } from './demo.js';

const MIERCOLES = '2027-01-13';
let p;
beforeEach(() => (p = prepararPrueba()));
afterEach(() => p.terminar());

async function mirar(momento) {
  const d = await sembrar({ momento, memoria: p.memoria, miercoles: MIERCOLES });
  const ver = async (api, query, cookie) => {
    const r = await pedir(api, { query, cookie });
    assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
    return r.cuerpo;
  };
  return {
    d,
    equipo: await ver(apiEquipo, { ver: 'estado' }, d.cookies.camila),
    admin: await ver(apiAdmin, { ver: 'inicio' }, d.cookies.admin),
    familia: await ver(
      apiFamilia,
      { ver: 'estado', s: d.semanas[2].enlace },
      d.cookies['martina-2']
    ),
    semanas: (await ver(apiAdmin, { ver: 'semanas' }, d.cookies.admin)).semanas
  };
}

test('en ruta: el cerro es hoy, el grupo va subiendo y cada app ve lo suyo', async () => {
  const { d, equipo, admin, familia, semanas } = await mirar('ruta');
  assert.deepEqual([d.fecha, equipo.hoy], [MIERCOLES, MIERCOLES]);
  assert.deepEqual(
    semanas.map(s => s.estado),
    ['terminada', 'activa', 'proxima', 'proxima']
  );
  assert.equal(equipo.ninos.length, 14);
  assert.equal(equipo.yo.esJefe, true);
  assert.deepEqual([equipo.dia.fase, equipo.dia.presentes], ['ruta', 13]);

  // La ubicación es del teléfono de Camila, y sigue el camino de verdad.
  assert.equal(equipo.vivo.ultimo.tid, d.personas.camila.tid);
  assert.ok(equipo.vivo.puntos.length > 50);
  for (const [lat, lon] of equipo.vivo.puntos) {
    assert.ok(lat < -33.36 && lat > -33.4, String(lat));
    assert.ok(lon < -70.47 && lon > -70.52, String(lon));
  }
  assert.equal(admin.vivo.ultimo.t, equipo.vivo.ultimo.t);
  assert.equal(familia.dia.vivo.activo, true);

  assert.deepEqual(
    familia.hijos.map(h => h.corto),
    ['Martina']
  );
  const todo = JSON.stringify(familia);
  for (const n of Object.values(d.ninos).filter(n => n.clave !== 'martina'))
    assert.ok(!todo.includes(n.nombre), n.nombre);

  // El teléfono sigue caminando mientras alguien mira la demostración.
  p.reloj(Date.parse(equipo.ahora) + 90_000);
  await d.seguir();
  const despues = (await pedir(apiEquipo, { query: { ver: 'estado' }, cookie: d.cookies.pedro }))
    .cuerpo;
  assert.ok(despues.vivo.ultimo.t > equipo.vivo.ultimo.t);
});

test('sin señal y suspendida: lo que pasa cuando el día no sale como se esperaba', async () => {
  const corte = await mirar('sin-senal');
  assert.ok(corte.familia.dia.sinSenal.minutos >= 20);
  assert.ok(corte.admin.alertas.some(a => a.tipo === 'sin-senal'));
  p.terminar();
  p = prepararPrueba();
  const { equipo, familia, admin } = await mirar('suspendida');
  assert.deepEqual([equipo.dia.decision.sale, equipo.dia.tipoReal], [false, 'muro']);
  assert.equal(familia.dia.vivo, null);
  assert.match(familia.dia.decision.motivo, /Tormenta/);
  assert.equal(admin.vivo.ultimo, null);
});

test('cerrada y terminada: queda todo firmado y la semana pasa a solo lectura', async () => {
  const { equipo, admin, familia } = await mirar('cerrada');
  assert.equal(equipo.dia.fase, 'cerrada');
  assert.equal(familia.hijos[0].hoy.estado, 'entregado');
  assert.deepEqual(familia.documentos.dias[0].docs.map(x => x.tipo).sort(), [
    'checklist',
    'registro'
  ]);
  // El incidente de Vicente queda a la vista de administración y de nadie más.
  assert.ok(admin.alertas.some(a => a.tipo === 'incidente'));
  assert.ok(!admin.alertas.some(a => a.tipo === 'avisar-familia'));
  assert.ok(!/rasmill|incidente/i.test(JSON.stringify([familia.chat, familia.privados])));
  p.terminar();
  p = prepararPrueba();
  const fin = await mirar('terminada');
  assert.deepEqual(
    fin.semanas.map(s => s.estado),
    ['terminada', 'terminada', 'proxima', 'proxima']
  );
  assert.equal(fin.equipo.semana, null);
  assert.equal(fin.familia.documentos.dias.length, 5);
});

test('los datos son inventados, y un momento que no existe se dice', async () => {
  assert.equal(Object.keys(MOMENTOS).length, 11);
  await assert.rejects(sembrar({ momento: 'nada' }), /Elige uno: antes, checklist, ruta/);
  const { d } = await mirar('antes');
  for (const persona of [...Object.values(d.personas), ...Object.values(d.ninos)]) {
    assert.ok(validarRut(persona.rut), persona.nombre);
    // Teléfonos de relleno, que no son de nadie.
    for (const { telefono } of [persona, ...(persona.adultos || [])].filter(x => x.telefono))
      assert.match(telefono, /^\+5690000\d{4}$/);
  }
});
