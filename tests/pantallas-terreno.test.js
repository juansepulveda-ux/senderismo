// Las pantallas del equipo en terreno, en un navegador de verdad contra el servidor de la
// demostración: entrar, salir a la ruta compartiendo la ubicación, quedarse sin señal, una emergencia,
// el relevo y la llegada. Se salta si no hay Playwright instalado (no es dependencia del proyecto).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { locales, recalcular } from '../assets/js/equipo/pantallas/terreno-locales.js';
import { desdeQueComparte, sirvePunto } from '../assets/js/equipo/ubicacion.js';
import { crearServidor } from '../scripts/dev-server.js';
import { sembrar } from './demo.js';
import { firmaEjemplo } from './ejemplos-documentos.js';

let chromium = null;
for (const desde of [import.meta.url, '/opt/node-tools/x.js'])
  try {
    chromium ??= createRequire(desde)('playwright').chromium;
  } catch {}

const navegador = await chromium?.launch().catch(() => null);
const motivo = !chromium
  ? 'Playwright no está instalado'
  : !navegador && 'No se pudo abrir el navegador';

let servidor;
let demo;
before(async () => {
  servidor = await crearServidor({
    puerto: 0,
    sembrar: o => sembrar({ ...o, momento: 'checklist' })
  });
  ({ demo } = servidor);
});
after(async () => {
  await navegador?.close();
  await servidor?.cerrar();
});

const cabeceras = quien => ({ cookie: demo.cookies[quien], origin: servidor.url });
const estado = async (quien = 'camila') =>
  (await fetch(`${servidor.url}/api/equipo?ver=estado`, { headers: cabeceras(quien) })).json();
async function mandar(quien, cuerpo) {
  const r = await fetch(`${servidor.url}/api/equipo`, {
    method: 'POST',
    headers: { ...cabeceras(quien), 'content-type': 'application/json' },
    body: JSON.stringify(cuerpo)
  });
  const datos = await r.json();
  assert.ok(r.ok, JSON.stringify(datos));
  return datos;
}
/** Espera a que el servidor tenga lo que el teléfono mandó. */
async function hasta(cumple, que, quien) {
  let e;
  for (let i = 0; i < 40; i++) {
    e = await estado(quien);
    if (cumple(e)) return e;
    await new Promise(listo => setTimeout(listo, 200));
  }
  return assert.fail(`El servidor no recibió: ${que}. ${JSON.stringify(e.dia.ruta)}`);
}

const LUGAR = { latitude: -33.3841, longitude: -70.4902, accuracy: 9 };
// Sin señal, o con una clave mala, el navegador anota el pedido que falló: no es un error de la app.
const DE_RED = /Failed to load resource|fetching the script/;

async function abrir(t, quien, hash = '') {
  const contexto = await navegador.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
    geolocation: LUGAR,
    permissions: ['geolocation']
  });
  const errores = [];
  if (quien) {
    const [name, ...valor] = demo.cookies[quien].split('=');
    await contexto.addCookies([{ name, value: valor.join('='), url: servidor.url }]);
  }
  const pagina = await contexto.newPage();
  pagina.setDefaultTimeout(8000);
  pagina.on('pageerror', e => errores.push(e.message));
  pagina.on('console', m => {
    if (m.type() === 'error' && !DE_RED.test(m.text())) errores.push(m.text());
  });
  t.after(async () => {
    await contexto.close();
    assert.deepEqual(errores, []);
  });
  await pagina.goto(`${servidor.url}/equipo${hash}`);
  await pagina.waitForSelector('h1');
  // Sin esto, una prueba podría cortar la señal antes de que llegue el primer estado.
  if (quien)
    await pagina.waitForFunction(async () => {
      const { abrirGuardado } = await import('/assets/js/base/guardado.js');
      const g = await abrirGuardado('equipo');
      const listo = await g.leer('estado');
      g.cerrar();
      return Boolean(listo);
    });
  return {
    pagina,
    contexto,
    boton: (name, exact = false) => pagina.getByRole('button', { name, exact }),
    dialogo: pagina.locator('dialog[open]'),
    titulo: name => pagina.getByRole('heading', { name }).waitFor()
  };
}

describe('lo que se adelanta en el teléfono', () => {
  it('recalcular() da lo mismo que el servidor', async () => {
    const e = await estado();
    const copia = structuredClone(e);
    recalcular(copia, new Date(e.ahora));
    assert.deepEqual(JSON.parse(JSON.stringify(copia)), e);
  });

  it('una emergencia se anota, se completa y se cierra', async () => {
    const e = await estado();
    const item = { op: 'op-de-prueba-0001', cuando: e.ahora };
    const nid = e.ninos[0].id;
    locales.emergencia(e, { tipo: 'falta' }, item);
    locales.emergencia(e, { tipo: 'falta', nid, nota: 'Polera azul' }, item);
    assert.equal(e.dia.emergencias[0].nid, nid);
    assert.equal(e.dia.emergencias[0].nota, 'Polera azul');
    assert.equal(e.dia.emergencias[0].fin, null);
    locales.emergencia(e, { tipo: 'fin' }, item);
    assert.equal(e.dia.emergencias[0].fin.en, e.ahora);
  });

  it('sirvePunto() cuida la batería y no deja pasar puntos malos', () => {
    const p = (segundos, metros = 0, precision = 10) => [
      segundos * 1000,
      -33.38 + metros / 111_195,
      -70.49,
      precision
    ];
    const ultimo = p(0);
    assert.equal(sirvePunto(p(0), null), true);
    assert.equal(sirvePunto(p(0, 0, 900), null), false, 'un círculo de 900 metros no sirve');
    assert.equal(sirvePunto(p(5, 40), ultimo), false, 'muy seguido');
    assert.equal(sirvePunto(p(12, 4), ultimo), false, 'detenidos');
    assert.equal(sirvePunto(p(12, 20), ultimo), true, 'caminando');
    assert.equal(sirvePunto(p(12, 20, 90), ultimo), false, 'poco exacto: se espera otro');
    assert.equal(sirvePunto(p(31), ultimo), true, 'cada tanto se avisa que sigue ahí');
  });

  it('desdeQueComparte() no pierde la primera lectura ni usa una vieja', () => {
    const desde = '2026-12-23T11:45:01.000Z';
    const t = Date.parse(desde);
    assert.deepEqual(desdeQueComparte([t + 5, 1, 2, 9], desde), [t + 5, 1, 2, 9]);
    assert.deepEqual(desdeQueComparte([t - 900, 1, 2, 9], desde), [t, 1, 2, 9]);
    assert.equal(desdeQueComparte([t - 60_000, 1, 2, 9], desde), null);
  });
});

describe('las pantallas de terreno', { skip: motivo }, () => {
  it('entra con RUT y clave, y dice qué está malo', async t => {
    const { pagina, boton, titulo } = await abrir(t, null);
    const { rut, clave } = demo.personas.camila;
    await boton('Seguir').click();
    await pagina.getByText('Escribe tu RUT.').waitFor();
    await pagina.fill('[name=rut]', rut);
    await boton('Seguir').click();
    await pagina.fill('[name=clave]', 'no-es-la-clave');
    await boton('Entrar', true).click();
    await pagina.getByText('RUT o clave incorrectos').waitFor();
    await pagina.fill('[name=clave]', clave);
    await boton('Entrar', true).click();
    await titulo('Te falta para poder salir');
    assert.ok(pagina.url().endsWith('#/hoy'));
  });

  it('salida, ubicación, sin señal, recargar y cumbre', async t => {
    for (const p of (await estado()).dia.puntos.filter(x => !x.automatico && !x.ok))
      await mandar('camila', { accion: 'punto', clave: p.clave, ok: true });
    await mandar('camila', {
      accion: 'decidir',
      sale: true,
      condiciones: { sendero: true },
      firma: firmaEjemplo(12),
      excepcionFichas: { motivo: 'La familia firma en la tarde, autorizó por teléfono' }
    });
    const { pagina, boton, dialogo, titulo } = await abrir(t, 'camila', '#/ruta');
    await boton('Marcar la salida').click();
    await dialogo.locator('input[type=time]').fill('11:10');
    await pagina.locator('#se-publica', { hasText: '11:10' }).waitFor();
    await dialogo.locator('button[type=submit]').click();
    await titulo('Comparte tu ubicación');
    await dialogo.getByRole('button', { name: 'Compartir mi ubicación' }).click();
    await titulo('Ubicación en vivo');
    const { camila } = demo.personas;
    const e = await hasta(x => x.dia.ruta.transmite === camila.tid, 'quién transmite');
    assert.equal(e.dia.ruta.etaCumbre, '11:10');

    // Sin señal: todo contesta igual, y sigue ahí al cerrar y abrir la app.
    await pagina.route('**/api/**', r => r.abort());
    await boton('Llegamos a la cumbre').click();
    await dialogo.locator('button[type=submit]').click();
    await titulo(/^Cumbre$/);
    await pagina.getByRole('link', { name: 'Contar niños' }).click();
    await boton(/^Están los/).click();
    await titulo(/^Cumbre$/);
    await pagina.reload();
    await titulo(/^Cumbre$/);
    await boton('Empezamos a bajar').waitFor();
    await pagina.getByText('de 13').first().waitFor();
    assert.equal((await estado()).dia.ruta.cumbre, null);
    await pagina.unroute('**/api/**');
    await pagina.reload();
    await hasta(x => x.dia.ruta.cumbre && x.dia.ultimoConteo?.completo, 'cumbre y conteo');
    // Este teléfono la había activado: al volver a abrir sigue solo.
    await titulo('Ubicación en vivo');
    await hasta(x => x.vivo.ultimo?.tid === camila.tid, 'el punto del teléfono');
  });

  it('falta un niño: avisa con quién y dónde, y no se publica nada', async t => {
    const { pagina, contexto, boton, dialogo, titulo } = await abrir(t, 'pedro', '#/ruta/conteo');
    const mensajes = (await estado()).chat.mensajes.length;
    await contexto.setOffline(true);
    await boton('Falta alguien').click();
    await boton('Activar y avisar ahora').click();
    const { nid } = demo.ninos.lucas;
    await dialogo.locator('select').selectOption(nid);
    await dialogo.locator('textarea').fill('Polera azul');
    await dialogo.locator('button[type=submit]').click();
    await titulo(/^Lucas/);
    assert.match(await pagina.textContent('#cuenta-regresiva'), /^(30:00|29:\d\d)$/);
    assert.ok((await pagina.locator('a[href="tel:133"]').count()) > 0);
    await contexto.setOffline(false);
    const e = await hasta(x => x.dia.emergencias?.[0]?.nid === nid, 'la emergencia');
    assert.equal(e.dia.emergencias[0].nota, 'Polera azul');
    assert.equal(e.chat.mensajes.length, mensajes);
    await boton('Apareció, está bien').click();
    await boton('Sí, está bien').click();
    await titulo('Quedó cerrada');
    await hasta(x => x.dia.emergencias[0].fin, 'el cierre de la emergencia');
  });

  it('con el servidor caído no dice que avisó; al volver, sí', async t => {
    const { pagina, boton } = await abrir(t, 'pedro', '#/emergencia/lesion');
    await pagina.route('**/api/**', r =>
      r.fulfill({
        status: 503,
        contentType: 'application/json',
        body: '{"error":"No disponible."}'
      })
    );
    await boton('Activar y avisar ahora').click();
    await pagina.getByText('El aviso todavía no sale').waitFor({ timeout: 12_000 });
    assert.equal(await pagina.getByText('ya recibieron el aviso').count(), 0);
    await pagina.unroute('**/api/**');
    await pagina.getByText('Base y el equipo ya recibieron el aviso.').waitFor({ timeout: 20_000 });
    assert.equal(await pagina.getByText('El aviso todavía no sale').count(), 0);
    await boton('Terminó la emergencia').click();
    await boton('Sí, terminó').click();
    await hasta(x => x.dia.emergencias.every(e => e.fin), 'el cierre de la lesión');
  });

  it('dos niños que faltan se buscan por separado', async t => {
    const { pagina, boton, dialogo } = await abrir(t, 'pedro', '#/emergencia/falta');
    const { lucas, martina } = demo.ninos;
    const elegir = async nid => {
      await dialogo.locator('select').selectOption(nid);
      await dialogo.locator('button[type=submit]').click();
      await dialogo.waitFor({ state: 'detached' });
    };
    await boton('Activar y avisar ahora').click();
    await elegir(lucas.nid);
    await boton('Falta otro niño más').click();
    await elegir(martina.nid);
    await hasta(x => x.dia.emergencias.filter(e => !e.fin).length === 2, 'las dos búsquedas');
    // Se está mirando la segunda; la franja lleva a la primera.
    await boton(/^Falta un niño: Lucas/).click();
    await boton('Apareció, está bien').click();
    await boton('Sí, está bien').click();
    const e = await hasta(x => x.dia.emergencias.filter(e => !e.fin).length === 1, 'un cierre');
    assert.equal(e.dia.emergencias.find(x => !x.fin).nid, martina.nid);
    await pagina.keyboard.press('Escape');
    await pagina.evaluate(() => (location.hash = '#/emergencia/falta'));
    await boton('Apareció, está bien').click();
    await boton('Sí, está bien').click();
    await hasta(x => x.dia.emergencias.every(e => e.fin), 'el segundo cierre');
  });

  it('lo que otra persona no alcanzó a enviar se ve al entrar', async t => {
    const { pagina, contexto, boton } = await abrir(t, 'pedro', '#/emergencia/lesion');
    await contexto.setOffline(true);
    await boton('Activar y avisar ahora').click();
    await pagina.getByText('El aviso todavía no sale').waitFor({ timeout: 12_000 });
    // Como si la hubiera tocado otra persona, que después cerró su sesión.
    await pagina.evaluate(async () => {
      const { abrirGuardado } = await import('/assets/js/base/guardado.js');
      const g = await abrirGuardado('equipo');
      for (const { id, valor } of await g.listar('cola'))
        await g.cambiarEn('cola', id, { ...valor, de: 'otra-persona' });
      await g.quitar('emergencias');
    });
    await contexto.setOffline(false);
    await pagina.goto('about:blank');
    await pagina.goto(`${servidor.url}/equipo#/hoy`);
    await pagina.getByText('Una emergencia que otra persona activó').waitFor();
    await pagina.getByRole('link', { name: 'Ver', exact: true }).click();
    await boton('Activar y avisar ahora').waitFor();
    assert.ok((await estado()).dia.emergencias.every(e => e.fin));
  });

  it('toma la jefatura, comparte la ubicación y termina la ruta', async t => {
    const { boton, dialogo, titulo, pagina } = await abrir(t, 'pedro', '#/hoy');
    const { tid } = demo.personas.pedro;
    await boton('Tomar la jefatura').click();
    await dialogo.getByRole('button', { name: 'Tomar la jefatura' }).click();
    await titulo('Comparte tu ubicación');
    await dialogo.getByRole('button', { name: 'Compartir mi ubicación' }).click();
    await hasta(x => x.yo.esJefe && x.dia.ruta.transmite === tid, 'la jefatura', 'pedro');
    await pagina.getByRole('link', { name: 'Ir a Modo ruta' }).click();
    await titulo('Ubicación en vivo');
    await boton('Empezamos a bajar').click();
    await dialogo.locator('button[type=submit]').click();
    await titulo(/^De vuelta$/);
    await boton(/^Llegamos a Mall Sport/).click();
    await dialogo.locator('button[type=submit]').click();
    await titulo('Ya están en Mall Sport');
    const e = await hasta(x => x.dia.ruta.llegada, 'la llegada');
    assert.equal(e.dia.ruta.transmite, null);
    assert.equal(e.dia.fase, 'cierre');
    // Al llegar, el teléfono olvida que compartía: abrirlo de nuevo no prende nada.
    const recordado = await pagina.evaluate(async () => {
      const { abrirGuardado } = await import('/assets/js/base/guardado.js');
      return (await (await abrirGuardado('equipo')).leer('transmision')) ?? null;
    });
    assert.equal(recordado, null);
  });
});
