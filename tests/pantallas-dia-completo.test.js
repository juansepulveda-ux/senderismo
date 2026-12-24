// Un día de cerro completo con cuatro teléfonos abiertos a la vez: la jefa de salida, un asistente,
// administración y una mamá. Cada paso se hace tocando la pantalla de una persona y se comprueba en la
// pantalla de las otras, sin recargar. Se salta si no hay Playwright.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { crearServidor } from '../scripts/dev-server.js';
import { sembrar } from './demo.js';

let chromium = null;
for (const desde of [import.meta.url, '/opt/node-tools/x.js'])
  try {
    chromium ??= createRequire(desde)('playwright').chromium;
  } catch {}
const navegador = await chromium?.launch().catch(() => null);
after(() => navegador?.close());

// Las apps consultan cada 10 o 45 segundos. Volver a la app consulta al tiro: es lo que se simula.
const mirar = pagina => pagina.evaluate(() => window.dispatchEvent(new Event('pageshow')));
async function veran(pagina, texto) {
  const donde = pagina.getByText(texto).first();
  for (let i = 0; i < 20; i++) {
    await mirar(pagina);
    if (await donde.isVisible()) return;
    await pagina.waitForTimeout(250);
  }
  assert.fail(`No apareció ${texto} en ${pagina.url()}`);
}
async function firmar(pagina) {
  const lienzo = pagina.locator('[data-firma] canvas');
  await lienzo.scrollIntoViewIfNeeded();
  const { x, y } = await lienzo.boundingBox();
  await pagina.mouse.move(x + 40, y + 80);
  await pagina.mouse.down();
  for (const [dx, dy] of [
    [80, 40],
    [130, 110],
    [200, 50],
    [250, 90]
  ])
    await pagina.mouse.move(x + dx, y + dy, { steps: 3 });
  await pagina.mouse.up();
  await pagina.locator('[data-accion=firmar]').click();
}

describe('un día completo', { skip: !navegador && 'No hay navegador para probar' }, () => {
  it('de la lista de la mañana al registro firmado, con todos mirando', async t => {
    const servidor = await crearServidor({
      puerto: 0,
      sembrar: o => sembrar({ ...o, momento: 'antes' })
    });
    const { demo, url } = servidor;
    const errores = [];
    const contextos = [];
    t.after(async () => {
      for (const c of contextos) await c.close();
      await servidor.cerrar();
      assert.deepEqual(errores, []);
    });
    async function telefono(quien, direccion) {
      const contexto = await navegador.newContext({
        viewport: quien === 'admin' ? { width: 1280, height: 800 } : { width: 390, height: 844 },
        serviceWorkers: 'block',
        permissions: ['geolocation'],
        geolocation: { latitude: -33.3841, longitude: -70.4902, accuracy: 9 }
      });
      contextos.push(contexto);
      if (demo.cookies[quien]) {
        const [name, ...valor] = demo.cookies[quien].split('=');
        await contexto.addCookies([{ name, value: valor.join('='), url }]);
      }
      const pagina = await contexto.newPage();
      pagina.setDefaultTimeout(8000);
      pagina.on('pageerror', e => errores.push(`${quien}: ${e.message}`));
      pagina.on('console', m => {
        if (m.type() === 'error' && !/Failed to load|fetching the script/.test(m.text()))
          errores.push(`${quien}: ${m.text()}`);
      });
      await pagina.goto(url + direccion);
      return pagina;
    }
    const [camila, pedro, admin, mama] = await Promise.all([
      telefono('camila', '/equipo#/ninos'),
      telefono('pedro', '/equipo#/ninos'),
      telefono('admin', '/admin#/inicio'),
      telefono('mama', `/s/${demo.semanas[2].enlace}`)
    ]);
    const ver = async () =>
      (
        await fetch(`${url}/api/equipo?ver=estado`, { headers: { cookie: demo.cookies.admin } })
      ).json();
    const boton = (p, name) => p.getByRole('button', { name });
    const hoja = p => p.locator('dialog[open]');

    await mama.getByLabel(/RUT del niño/).fill(demo.ninos.martina.rut);
    await mama.locator('form[data-accion=entrar] button[type=submit]').click();
    await mama.waitForFunction(() => location.hash === '#/ahora');

    // La lista entre dos personas, cada una por su lado y al mismo tiempo.
    const marcas = await camila
      .locator('[aria-label^="Marcar presente a"]')
      .evaluateAll(todos => todos.map(b => b.getAttribute('aria-label')));
    assert.equal(marcas.length, 14);
    const pasar = async (p, suyas) => {
      for (const m of suyas) await p.locator(`[aria-label="${m}"]`).press('Enter');
    };
    await Promise.all([pasar(camila, marcas.slice(0, 7)), pasar(pedro, marcas.slice(7))]);
    await veran(camila, '14 de 14 presentes');
    await veran(pedro, '14 de 14 presentes');
    await boton(camila, 'Cerrar asistencia y avisar').click();
    await boton(camila, 'Cerrar y avisar').click();
    await veran(mama, 'Martina está con el equipo');

    // Checklist y decisión. Joaquín no tiene ficha: sale con una excepción escrita.
    await camila.evaluate(() => (location.hash = '#/checklist'));
    const puntos = camila.locator('button[role=checkbox][aria-checked=false]');
    await puntos.first().waitFor();
    const claves = await puntos.evaluateAll(x => x.map(b => b.dataset.clavePunto));
    for (const c of claves)
      await camila.locator(`button[role=checkbox][data-clave-punto="${c}"]`).press('Enter');
    await camila.locator('[data-accion=consultar-tiempo]').click();
    await camila.getByRole('link', { name: 'Decidir si salimos' }).click();
    await camila.getByRole('radio', { name: /^Salimos/ }).click();
    await camila.locator('label', { hasText: /^\s*Abierto\s*$/ }).click();
    await camila.fill('[name=excepcion]', 'Su mamá la firmó en papel esta mañana');
    await firmar(camila);
    await camila.getByRole('heading', { level: 1, name: /^Salimos$/ }).waitFor();
    await veran(mama, 'Checklist de salida firmado');

    // Salen: el teléfono de la jefa es el que ubica al grupo.
    await camila.evaluate(() => (location.hash = '#/ruta'));
    await boton(camila, 'Marcar la salida').click();
    await hoja(camila).locator('button[type=submit]').click();
    await hoja(camila).getByRole('button', { name: 'Compartir mi ubicación' }).click();
    await camila.getByRole('heading', { name: 'Ubicación en vivo' }).waitFor();
    await veran(mama, 'Van subiendo al cerro');
    await veran(mama, 'Ubicación del grupo');
    await veran(admin, 'Subiendo al cerro');

    // La mamá pregunta en privado y responde el asistente. Nada de eso llega al chat general.
    await mama.evaluate(() => (location.hash = '#/chat'));
    await mama.locator('#escribir-chat').fill('¿Martina llevó su gorro?');
    await boton(mama, 'Enviar').click();
    await pedro.evaluate(n => (location.hash = `#/chat/preguntas/${n}`), demo.ninos.martina.nid);
    await veran(pedro, '¿Martina llevó su gorro?');
    await pedro.getByLabel('Responder a la familia de Martina').fill('Sí, lo tiene puesto.');
    await boton(pedro, 'Enviar').click();
    await veran(mama, 'Sí, lo tiene puesto.');
    assert.ok(
      !(await ver()).chat.mensajes.some(m => /llevó su gorro|lo tiene puesto/.test(m.texto))
    );

    // Una falsa alarma en la cumbre: administración la ve, la mamá no.
    await pedro.evaluate(() => (location.hash = '#/emergencia/falta'));
    await boton(pedro, 'Activar y avisar ahora').click();
    await hoja(pedro).locator('select').selectOption(demo.ninos.lucas.nid);
    await hoja(pedro).locator('button[type=submit]').click();
    await veran(admin, /Emergencia: falta un niño/);
    await mirar(mama);
    await mama.waitForTimeout(400);
    assert.doesNotMatch(await mama.evaluate(() => document.body.innerText), /falta|Lucas/i);
    await boton(pedro, 'Apareció, está bien').click();
    await boton(pedro, 'Sí, está bien').click();

    for (const nombre of ['Llegamos a la cumbre', 'Empezamos a bajar', /^Llegamos a Mall Sport/]) {
      await boton(camila, nombre).click();
      await hoja(camila).locator('button[type=submit]').click();
      await hoja(camila).waitFor({ state: 'detached' });
    }
    await mama.evaluate(() => (location.hash = '#/ahora'));
    await veran(mama, 'Ya están en Mall Sport');
    assert.equal((await ver()).vivo.transmite, null);

    // Entrega: 14 veces, y la mamá se entera de la suya.
    await camila.evaluate(() => (location.hash = '#/entrega'));
    for (let quedan = 14; quedan > 0; quedan--) {
      await camila
        .locator('[data-accion=autorizado], [data-accion=otra-persona]')
        .first()
        .waitFor();
      const autorizado = camila.locator('[data-accion=autorizado]').first();
      if (await autorizado.count()) {
        await autorizado.click();
        await boton(camila, /^Entregar a/).click();
      } else {
        await boton(camila, 'Otra persona').click();
        for (const [campo, valor] of Object.entries({
          llamadoA: 'Su mamá',
          autorizadoPor: 'Su mamá',
          nombre: 'Lidia Prueba',
          rut: '12.345.678-5'
        }))
          await camila.fill(`dialog [name=${campo}]`, valor);
        await boton(camila, /^Entregar a/).click();
      }
      await hoja(camila).waitFor({ state: 'detached' });
    }
    await veran(mama, 'Con Paula Soto (mamá)');
    await camila.getByRole('link', { name: 'Seguir con el registro de jornada' }).click();
    await firmar(camila);
    await camila.getByRole('heading', { level: 1, name: 'Jornada cerrada' }).waitFor();

    const fin = await ver();
    assert.equal(fin.dia.fase, 'cerrada');
    assert.equal(Object.keys(fin.dia.entregas).length, 14);
    assert.ok(fin.dia.cierre.docId && fin.dia.decision.docId);
    await mama.evaluate(() => (location.hash = '#/documentos'));
    await veran(mama, 'Registro de jornada');
    const pdf = await fetch(`${url}/api/archivo?tipo=pdf&id=${fin.dia.cierre.docId}`, {
      headers: { cookie: demo.cookies.admin }
    });
    assert.match(Buffer.from(await pdf.arrayBuffer()).toString('latin1', 0, 8), /^%PDF-1/);
  });
});
