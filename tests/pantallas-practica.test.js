// El modo práctica en un navegador: abrirla, adelantar la hora, verla en las tres apps y volver a lo
// real. Se salta si no hay Playwright instalado.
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

describe('el modo práctica', { skip: !navegador && 'Playwright no está instalado' }, () => {
  it('es otro día en las tres apps, y al terminar todo vuelve a lo real', async () => {
    const s = await crearServidor({ puerto: 0, sembrar: o => sembrar({ ...o, momento: 'antes' }) });
    const contexto = await navegador.newContext({
      viewport: { width: 390, height: 844 },
      serviceWorkers: 'block',
      locale: 'es-CL',
      // El teléfono puede estar en otra zona: la franja muestra siempre la hora de Chile.
      timezoneId: 'Europe/Madrid'
    });
    contexto.setDefaultTimeout(8_000);
    const [nombre, valor] = s.demo.cookies.admin.split(';')[0].split(/=(.*)/s);
    await contexto.addCookies([{ name: nombre, value: valor, url: s.url }]);
    const real = await contexto.newPage();
    const pagina = await contexto.newPage();
    const errores = [];
    for (const p of [real, pagina]) p.on('pageerror', e => errores.push(e.message));
    const franja = pagina.locator('#practica');
    const boton = texto => pagina.getByRole('button', { name: texto, exact: true });
    try {
      await real.goto(`${s.url}/admin`);
      await real.getByRole('heading', { level: 1 }).waitFor();
      assert.equal(await real.locator('#practica').count(), 0);

      await pagina.goto(`${s.url}/admin#/practica`);
      await boton('Empezar una práctica').click();
      await pagina.locator('dialog [name=fecha]').fill('2027-01-04');
      await pagina.locator('dialog [name=hora]').fill('08:12');
      await boton('Empezar').click();
      await pagina.getByRole('link', { name: 'Administración' }).waitFor();
      assert.match(await franja.innerText(), /PRÁCTICA · lun.*4.*ene.*08:1[23]/);

      // La que estaba abierta en lo real se da cuenta sola y pasa a mostrar la franja.
      await real.evaluate(() => window.dispatchEvent(new Event('online')));
      await real.locator('#practica').waitFor();

      await pagina.goto(`${s.url}/admin#/practica`);
      await boton('Día siguiente, 08:00').click();
      await pagina.getByRole('heading', { name: 'Martes 5 de enero, 08:00' }).waitFor();
      assert.match(await franja.innerText(), /mar.*5.*ene/);
      await pagina.goto(`${s.url}/equipo`);
      await pagina.getByText('Martes 5 de enero').first().waitFor();
      assert.match(await pagina.evaluate(() => new Date().toISOString()), /^2027-01-05T11:/);
      await franja.click();
      await pagina.getByRole('link', { name: /^Familias/ }).click();
      await pagina.getByLabel('RUT del niño, de la niña o tuyo').waitFor();
      assert.match(await franja.innerText(), /PRÁCTICA/);

      await pagina.goto(`${s.url}/admin#/practica`);
      await boton('Terminar y borrar la práctica').click();
      await boton('Terminar').click();
      await pagina.getByText('Esta práctica ya terminó').waitFor();
      await pagina.goto(`${s.url}/admin`);
      await pagina.getByRole('heading', { level: 1, name: 'Antes de salir' }).waitFor();
      assert.equal(await franja.count(), 0);
      assert.deepEqual(errores, []);
    } finally {
      await contexto.close();
      await s.cerrar();
    }
  });
});
