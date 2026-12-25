// La app de las familias en un navegador de verdad, contra el servidor de demostración: entrar, seguir
// el día, preguntar sin señal, firmar la ficha, y que nada de otra familia se pueda abrir. Se salta si
// no hay Playwright instalado (no es dependencia del proyecto).
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { leer } from '../lib/almacen.js';
import { enlacesPersonales } from '../lib/enlace-personal.js';
import { k } from '../lib/redis.js';
import { crearServidor } from '../scripts/dev-server.js';
import { rut } from './demo-datos.js';
import { sembrar } from './demo.js';

let chromium = null;
for (const desde of [import.meta.url, '/opt/node-tools/x.js'])
  try {
    chromium ??= createRequire(desde)('playwright').chromium;
  } catch {}

const navegador = await chromium?.launch().catch(() => null);
const motivo = navegador ? false : 'Playwright no está instalado o no se pudo abrir';
// De a uno: la base de la demostración es una sola por proceso.
let actual = null;
async function servidor(momento) {
  if (actual?.momento === momento) return actual;
  await actual?.cerrar();
  const s = await crearServidor({ puerto: 0, sembrar: o => sembrar({ ...o, momento }) });
  return (actual = { momento, url: s.url, demo: s.demo, cerrar: () => s.cerrar() });
}
after(async () => {
  await navegador?.close();
  await actual?.cerrar();
});

/** Abre el enlace de una semana. Falla si aparece en la consola un error que no se esperaba. */
async function abrir(t, s, { semana = 2, permitir = [] } = {}) {
  const contexto = await navegador.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
    locale: 'es-CL',
    timezoneId: 'America/Santiago'
  });
  contexto.setDefaultTimeout(8_000);
  const pagina = await contexto.newPage();
  const errores = [];
  pagina.on('pageerror', e => errores.push(e.message));
  pagina.on('console', m => {
    if (m.type() === 'error' && !permitir.some(r => r.test(m.text()))) errores.push(m.text());
  });
  t.after(async () => {
    await contexto.close();
    assert.deepEqual(errores, []);
  });
  await pagina.goto(`${s.url}/s/${s.demo.semanas[semana].enlace}`);
  return { pagina, contexto };
}

async function entrar(pagina, documento) {
  await pagina.getByLabel(/RUT del niño/).fill(documento);
  await pagina.locator('form[data-accion=entrar] button[type=submit]').click();
  await pagina.waitForFunction(() => !location.hash.includes('entrar'));
}
const ir = (pagina, hash) => pagina.evaluate(h => (location.hash = h), hash);
const titulo = (pagina, texto) =>
  pagina.locator('h1', { hasText: texto }).waitFor({ state: 'visible' });
const pedir = (pagina, consulta) =>
  pagina.evaluate(
    async q => (await fetch(`/api/familia?s=${location.pathname.split('/')[2]}&ver=${q}`)).json(),
    consulta
  );
/** Lo que queda en el teléfono: { 'base/almacén': [claves] }. */
const guardado = pagina =>
  pagina.evaluate(async () => {
    const esperar = q => new Promise(r => (q.onsuccess = () => r(q.result)));
    const todo = {};
    for (const { name } of await indexedDB.databases()) {
      const base = await esperar(indexedDB.open(name));
      for (const a of base.objectStoreNames)
        todo[a] = await esperar(base.transaction(a).objectStore(a).getAllKeys());
      base.close();
    }
    return todo;
  });
const SIN_RED = /ERR_INTERNET_DISCONNECTED/;

describe('la app de las familias', { skip: motivo }, () => {
  it('el mapa dice de quién es el punto y de dónde salen los datos', async t => {
    const s = await servidor('ruta');
    const { pagina } = await abrir(t, s);
    await entrar(pagina, s.demo.ninos.martina.rut);
    await ir(pagina, '#/mapa');
    await pagina.getByText('según el teléfono del jefe de salida').waitFor();
    await pagina.getByText('OpenStreetMap').first().waitFor();
  });

  it('con el enlace personal pone el RUT y queda en la ficha de su hijo; al volver, también', async t => {
    const s = await servidor('antes');
    const { martina } = s.demo.ninos;
    const semana = await leer(k('semana', s.demo.semanas[2].id));
    const enlace = (await enlacesPersonales(semana, s.url))(martina.nid);
    const { pagina } = await abrir(t, s, { permitir: [/401/] });
    await pagina.goto('about:blank');
    await pagina.goto(enlace);
    await titulo(pagina, 'Ficha de Martina');
    await pagina.getByLabel('RUT de Martina o tuyo').fill('22222222-2');
    await pagina.getByRole('button', { name: 'Llenar y firmar' }).click();
    await pagina.getByText('No encontramos ese RUT').waitFor();
    await pagina.getByLabel('RUT de Martina o tuyo').fill(martina.rut);
    await pagina.getByRole('button', { name: 'Intentar de nuevo' }).click();
    await pagina.waitForFunction(nid => location.hash.startsWith(`#/ficha/${nid}`), martina.nid);
    await pagina.goto('about:blank');
    await pagina.goto(enlace);
    await pagina.waitForFunction(nid => location.hash.startsWith(`#/ficha/${nid}`), martina.nid);
  });

  it('un RUT que no está no entra ni cuenta nada', async t => {
    const s = await servidor('ruta');
    const { pagina } = await abrir(t, s, { permitir: [/401/] });
    await pagina.getByLabel(/RUT del niño/).fill('22222222-2');
    await pagina.getByRole('button', { name: 'Ver la semana' }).click();
    await pagina.getByText('No encontramos ese RUT').waitFor();
    assert.deepEqual((await guardado(pagina)).datos, ['portada']);
  });

  it('la pregunta escrita sin señal se manda sola y solo la ve su familia', async t => {
    const s = await servidor('ruta');
    const { martina } = s.demo.ninos;
    const { pagina, contexto } = await abrir(t, s, { permitir: [SIN_RED] });
    await entrar(pagina, martina.rut);
    await ir(pagina, '#/chat');
    await pagina.locator('#escribir-chat').waitFor();
    await contexto.setOffline(true);
    await pagina.locator('#escribir-chat').fill('¿Tomó agua? <b>gracias</b>');
    await pagina.getByRole('button', { name: 'Enviar' }).click();
    await pagina.getByText('Se envía al volver la señal').waitFor();
    await contexto.setOffline(false);
    await pagina.getByText('Se envía al volver la señal').waitFor({ state: 'detached' });
    // El aviso desaparece al empezar a enviar: el servidor la tiene un momento después.
    let suyo;
    for (let i = 0; i < 40; i++) {
      suyo = await pedir(pagina, 'estado');
      if (suyo.privados[martina.nid].at(-1)?.texto.includes('agua')) break;
      await pagina.waitForTimeout(100);
    }
    assert.equal(suyo.privados[martina.nid].at(-1).texto, '¿Tomó agua? <b>gracias</b>');
    const otra = await fetch(`${s.url}/api/familia?s=${s.demo.semanas[2].enlace}&ver=estado`, {
      headers: { cookie: s.demo.cookies['vicente-2'] }
    });
    assert.doesNotMatch(await otra.text(), /Tomó agua/);
  });

  it('no abre el documento ni la ficha de otra familia, y al salir borra todo', async t => {
    const s = await servidor('ruta');
    const { martina, lucas } = s.demo.ninos;
    const otra = await fetch(`${s.url}/api/familia?s=${s.demo.semanas[2].enlace}&ver=estado`, {
      headers: { cookie: s.demo.cookies['lucas-2'] }
    });
    const ajeno = (await otra.json()).hijos[0].ficha.docId;
    const { pagina } = await abrir(t, s, { permitir: [/404/] });
    await entrar(pagina, martina.rut);
    await ir(pagina, `#/documento/${ajeno}`);
    await pagina.getByText('No encontramos ese documento').waitFor();
    await ir(pagina, `#/ficha/${lucas.nid}`);
    await titulo(pagina, 'Ficha no encontrada');
    await ir(pagina, `#/hijo/${martina.nid}`);
    await pagina.getByRole('button', { name: /Salir en este/ }).click();
    await pagina.getByRole('button', { name: 'Salir', exact: true }).click();
    await pagina.locator('form[data-accion=entrar]').waitFor();
    const queda = await guardado(pagina);
    assert.deepEqual(queda.datos, ['portada']);
    assert.deepEqual(queda.cola, []);
  });

  it('si la sesión se cierra, borra lo guardado y vuelve a donde estaba', async t => {
    const s = await servidor('ruta');
    const { pagina, contexto } = await abrir(t, s, { permitir: [/401/] });
    await entrar(pagina, s.demo.ninos.martina.rut);
    await ir(pagina, '#/documentos');
    await titulo(pagina, 'Documentos');
    await contexto.clearCookies();
    await pagina.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await pagina.getByText('Vuelve a entrar').waitFor();
    assert.deepEqual((await guardado(pagina)).datos, ['portada']);
    await entrar(pagina, s.demo.ninos.martina.rut);
    await titulo(pagina, 'Documentos');
  });

  it('la ficha se llena, sobrevive a recargar, se firma y se corrige', async t => {
    const s = await servidor('ruta');
    const { pagina, contexto } = await abrir(t, s, { semana: 3, permitir: [SIN_RED] });
    await entrar(pagina, rut(41000042));
    await pagina
      .getByRole('link', { name: /la ficha/ })
      .first()
      .click();
    await titulo(pagina, 'Datos de');
    const seguir = pagina.getByRole('button', { name: 'Seguir' });
    await pagina.getByLabel('Dirección').fill('');
    await seguir.click();
    await pagina.getByText('Escribe la dirección').waitFor();
    await pagina.getByLabel('Dirección').fill('Calle Inventada 123, Colina');
    await pagina.locator('input[name=experiencia][value=ninguna]').check({ force: true });
    await pagina.waitForTimeout(700); // el borrador llega al teléfono
    await pagina.reload();
    await titulo(pagina, 'Datos de');
    assert.equal(await pagina.getByLabel('Dirección').inputValue(), 'Calle Inventada 123, Colina');
    await seguir.click();

    await titulo(pagina, 'Salud de');
    for (const p of ['alergia', 'condicion', 'medicamento', 'lesion'])
      await pagina
        .locator(`input[name="${p}.si"][value=${p === 'alergia' ? 'si' : 'no'}]`)
        .check({ force: true });
    await seguir.click();
    await pagina.getByText('Cuéntanos cuál').waitFor();
    await pagina.locator('[name=alergia]').fill('Frutos secos');
    await seguir.click();
    await titulo(pagina, 'Quién retira');
    await seguir.click();

    // Los riesgos se leen completos, con las salidas, y se aceptan antes de llegar a la firma.
    await titulo(pagina, 'Salidas y riesgos');
    const lectura = await pagina.locator('main').innerText();
    for (const texto of [
      'Punto de encuentro: Camino Juan Pablo II',
      'Punto de encuentro: Muro Mall Sport',
      '500 UF',
      'riesgos inherentes',
      'autorizo primeros auxilios'
    ])
      assert.ok(lectura.includes(texto), texto);
    await seguir.click();
    await pagina.getByText('tienes que leer y aceptar').waitFor();
    await pagina.locator('[name=acepta]').check();
    await seguir.click();
    await titulo(pagina, 'Autorizaciones y firma');
    const firmar = pagina.getByRole('button', { name: 'Firmar y enviar' });
    await firmar.click();
    await pagina.getByText('Falta tu firma').waitFor();
    await pagina.locator('[name=ubicacion]').check();
    const cuadro = pagina.locator('canvas');
    await cuadro.scrollIntoViewIfNeeded();
    const { x, y } = await cuadro.boundingBox();
    await pagina.mouse.move(x + 30, y + 60);
    await pagina.mouse.down();
    for (let i = 1; i < 15; i++) await pagina.mouse.move(x + 30 + i * 12, y + 60 + (i % 4) * 12);
    await pagina.mouse.up();
    // Firmar necesita señal, y lo escrito no se pierde.
    await contexto.setOffline(true);
    await firmar.click();
    await pagina.getByText(/Para firmar necesitas señal\. Todo/).waitFor();
    await contexto.setOffline(false);
    await firmar.click();
    await titulo(pagina, 'Ficha firmada');
    const { hijos } = await pedir(pagina, 'estado');
    const consulta = `ficha&nid=${hijos[0].id}`;
    let ficha = await pedir(pagina, consulta);
    assert.equal(ficha.estado, 'firmada');
    assert.deepEqual(ficha.salud.alergia, { si: true, texto: 'Frutos secos' });

    await pagina.getByRole('link', { name: /^Salud/ }).click();
    await pagina.locator('[name=alergia]').fill('Frutos secos y maní');
    await pagina.getByRole('button', { name: 'Ir a firmar' }).click();
    await titulo(pagina, 'Salidas y riesgos');
    assert.equal(await pagina.locator('[name=acepta]').isChecked(), false);
    ficha = await pedir(pagina, consulta);
    assert.equal(ficha.corrigiendo, true);
    await ir(pagina, `#/ficha/${hijos[0].id}`);
    await pagina.getByRole('button', { name: 'Descartar los cambios' }).click();
    await pagina.getByRole('button', { name: 'Descartar', exact: true }).click();
    await pagina.getByText('Quedó la ficha que ya firmaste').waitFor();
    ficha = await pedir(pagina, consulta);
    assert.equal(ficha.corrigiendo, false);
    assert.equal(ficha.salud.alergia.texto, 'Frutos secos');
  });

  it('muestra cada momento del día con sus palabras', async t => {
    const esperado = {
      ruta: 'Van subiendo al cerro',
      suspendida: 'Hoy no salen al cerro',
      muro: 'Están escalando en el muro',
      terminada: 'La semana 2 terminó'
    };
    for (const [momento, texto] of Object.entries(esperado)) {
      const s = await servidor(momento);
      const { pagina } = await abrir(t, s);
      await entrar(pagina, s.demo.ninos.martina.rut);
      await titulo(pagina, texto);
      const cuerpo = await pagina.locator('body').innerText();
      assert.doesNotMatch(cuerpo, /undefined|NaN|Summer/);
      if (momento === 'muro') assert.doesNotMatch(cuerpo, /[Cc]hecklist/);
      const ancho = await pagina.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(ancho <= 390, `${momento} se pasa de ancho: ${ancho}`);
    }
  });
});
