// Las pantallas de administración «en vivo» en un navegador de verdad, con los datos de la
// demostración: ingreso, preguntas, avisos, emergencia, documentos, incidentes y auditoría. Se salta si
// no hay Playwright instalado (no es dependencia del proyecto).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { nombresEnRelato } from '../assets/js/admin/pantallas/vivo-incidente.js';
import { crearServidor } from '../scripts/dev-server.js';
import { sembrar } from './demo.js';

let chromium = null;
for (const desde of [import.meta.url, '/opt/node-tools/x.js'])
  try {
    chromium ??= createRequire(desde)('playwright').chromium;
  } catch {}

let navegador = null;
let motivo = chromium ? false : 'Playwright no está instalado';
if (chromium) {
  // Con otro idioma del sistema, el navegador no sabe escribir «fiscalización» en el nombre del archivo.
  const env = { ...process.env, LC_ALL: 'C.UTF-8' };
  navegador = await chromium.launch({ env }).catch(() => null);
  if (!navegador) motivo = 'No se pudo abrir el navegador';
}
after(() => navegador?.close());

const COMPUTADOR = { viewport: { width: 1280, height: 800 } };
const TELEFONO = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
// La demostración no sirve sw.js a propósito, y el navegador lo dice en la consola.
const ESPERADO = /service ?worker|fetching the script/i;

describe('administración en vivo', { skip: motivo }, () => {
  let servidor = null;
  const usar = momento => {
    before(async () => {
      servidor = await crearServidor({ puerto: 0, sembrar: o => sembrar({ ...o, momento }) });
    });
    after(() => servidor.cerrar());
  };

  /** Abre una pantalla con la sesión de alguien. Falla si hay errores o si algo se sale del ancho. */
  async function abrir(t, hash, { quien = 'admin', permitir = ESPERADO, ...opciones } = {}) {
    const contexto = await navegador.newContext({
      ...COMPUTADOR,
      serviceWorkers: 'block',
      timezoneId: 'America/Santiago',
      ...opciones
    });
    if (quien) {
      const [name, ...valor] = servidor.demo.cookies[quien].split('=');
      await contexto.addCookies([{ name, value: valor.join('='), url: servidor.url }]);
    }
    const pagina = await contexto.newPage();
    pagina.setDefaultTimeout(8000);
    const errores = [];
    pagina.on('pageerror', e => errores.push(e.message));
    pagina.on('console', m => {
      if (m.type() === 'error' && !ESPERADO.test(m.text()) && !permitir.test(m.text()))
        errores.push(m.text());
    });
    t.after(async () => {
      const sobra = await pagina.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      const titulos = await pagina.locator('h1').count();
      await contexto.close();
      assert.deepEqual(errores, []);
      assert.ok(sobra <= 0, `la pantalla se sale ${sobra} px`);
      assert.equal(titulos, 1, 'un solo h1');
    });
    await pagina.goto(`${servidor.url}/admin${hash}`);
    return pagina;
  }

  const pedir = async (camino, { quien = 'admin', cuerpo } = {}) => {
    const r = await fetch(servidor.url + camino, {
      method: cuerpo ? 'POST' : 'GET',
      headers: {
        cookie: servidor.demo.cookies[quien],
        origin: servidor.url,
        'content-type': 'application/json'
      },
      body: cuerpo && JSON.stringify(cuerpo)
    });
    return { estado: r.status, datos: await r.json() };
  };
  const inicio = async () => (await pedir('/api/admin?ver=inicio')).datos;

  describe('con el grupo bajando del cerro', () => {
    usar('bajada');

    it('entra con nombre y clave, y explica lo que falta en Vercel', async t => {
      const pagina = await abrir(t, '#/documentos', {
        quien: null,
        permitir: /401|503/,
        ...TELEFONO
      });
      const entrar = pagina.getByRole('button', { name: 'Entrar', exact: true });
      await entrar.click();
      await pagina.getByText('Escribe tu nombre.').waitFor();
      await pagina.getByLabel('Tu nombre').fill('Rocío Vera');
      await pagina.getByLabel('Clave de administración').fill('no-es-la-clave');
      await entrar.click();
      await pagina.locator('[data-campo=clave] [data-error]:not([hidden])').waitFor();
      assert.equal(await pagina.getByLabel('Tu nombre').inputValue(), 'Rocío Vera');

      const clave = process.env.ADMIN_PASSWORD;
      t.after(() => (process.env.ADMIN_PASSWORD = clave));
      process.env.ADMIN_PASSWORD = 'corta';
      await entrar.click();
      await pagina.getByText(/es muy corta/).waitFor();
      delete process.env.ADMIN_PASSWORD;
      await entrar.click();
      await pagina.getByText(/Falta la clave de administración/).waitFor();
      process.env.ADMIN_PASSWORD = clave;

      await pagina.getByLabel('Clave de administración').fill(servidor.demo.claveAdmin);
      await entrar.click();
      // Vuelve a la pantalla que había pedido.
      await pagina.getByRole('heading', { level: 1, name: 'Documentos' }).waitFor();
    });

    it('responde una pregunta privada: la ve solo esa familia', async t => {
      const pagina = await abrir(t, '#/inicio');
      await pagina.locator('canvas').first().waitFor();
      await pagina.getByText('Es la del teléfono del jefe de salida.').waitFor();
      const { hilos } = (await inicio()).preguntas;
      const hilo = hilos.find(h => h.pendiente);
      await pagina.getByRole('button', { name: `Responder desde Base a ${hilo.familia}` }).click();
      const hoja = pagina.getByRole('dialog');
      await hoja.getByRole('button', { name: 'Responder desde Base' }).click();
      await hoja.getByText('Escribe la respuesta.').waitFor();
      await hoja.getByLabel('Tu respuesta').fill('Sí, está anotada para hoy.');
      await hoja.getByRole('button', { name: 'Responder desde Base' }).click();
      await pagina.getByText(`Le respondiste a ${hilo.familia}`).waitFor();
      const ahora = (await inicio()).preguntas.hilos.find(h => h.nid === hilo.nid);
      assert.equal(ahora.pendiente, false);
      assert.equal(ahora.mensajes.at(-1).texto, 'Sí, está anotada para hoy.');
      const chat = (await inicio()).chat.mensajes.map(m => m.texto);
      assert.ok(!chat.includes('Sí, está anotada para hoy.'));
    });

    it('avisa a las familias después de confirmar cuántas lo reciben', async t => {
      const pagina = await abrir(t, '#/inicio', TELEFONO);
      await pagina.getByRole('button', { name: 'Avisar a las familias' }).click();
      const texto = 'Van a llegar 15 minutos más tarde.';
      await pagina.getByLabel('Mensaje').fill(texto);
      await pagina.getByRole('button', { name: 'Revisar y enviar' }).click();
      await pagina.getByRole('heading', { name: '¿Enviar a 14 familias?' }).waitFor();
      assert.ok(!(await inicio()).chat.mensajes.some(m => m.texto === texto));
      await pagina.getByRole('button', { name: 'Enviar a 14 familias' }).click();
      await pagina.locator('#chat article', { hasText: texto }).waitFor();
      const enviados = (await inicio()).chat.mensajes.filter(m => m.texto === texto);
      assert.equal(enviados.length, 1);
    });

    it('una emergencia del equipo aparece sola en cualquier pantalla y se cierra', async t => {
      const enInicio = await abrir(t, '#/inicio');
      await enInicio.getByRole('heading', { name: 'Ubicación del grupo' }).waitFor();
      const nid = servidor.demo.ninos.martina.nid;
      const activar = await pedir('/api/equipo', {
        quien: 'camila',
        cuerpo: {
          accion: 'emergencia',
          op: 'prueba-emergencia-1',
          tipo: 'falta',
          nid,
          nota: 'Polera azul'
        }
      });
      assert.equal(activar.estado, 200);
      // Sin tocar nada: llega con la consulta periódica.
      const panel = enInicio.locator('[data-clave^=emergencia-]');
      await panel.waitFor({ timeout: 15_000 });
      await panel.getByText('Emergencia: falta un niño').waitFor();
      await panel.getByText('Polera azul').waitFor();
      await panel.getByText('Martina Soto,').waitFor();
      assert.match(
        await panel.getByRole('link', { name: 'Llamar a Camila, a cargo' }).getAttribute('href'),
        /^tel:\+569/
      );

      const otra = await abrir(t, '#/documentos', TELEFONO);
      await otra
        .getByRole('alert')
        .getByText(/Emergencia activa: falta un niño/)
        .click();
      await otra.locator('[data-clave^=emergencia-]').waitFor();

      const { enlace } = servidor.demo.semanas[2];
      const suya = await pedir(`/api/familia?ver=estado&s=${enlace}`, { quien: 'martina-2' });
      assert.equal(suya.estado, 200);
      const familia = JSON.stringify(suya.datos);
      assert.ok(!/Polera azul|emergencia activa|falta un niño/i.test(familia));

      await panel.getByRole('button', { name: 'Cerrar la emergencia' }).click();
      await enInicio.getByRole('button', { name: 'Sí, todos están a salvo' }).click();
      await panel.waitFor({ state: 'detached' });
      assert.deepEqual((await inicio()).emergencias, []);
    });

    it('anota la llamada a la familia de un incidente', async t => {
      const [incidente] = (await inicio()).incidentes;
      const pagina = await abrir(t, '#/inicio');
      await pagina.getByRole('link', { name: /^Ver a quién llamar/ }).click();
      await pagina.getByText('72 horas, el máximo:').waitFor();
      // Sin firmar no se puede compartir.
      assert.equal(await pagina.getByRole('button', { name: /^Compartir/ }).count(), 0);
      await pagina.getByRole('button', { name: 'Anotar la llamada' }).click();
      await pagina.getByLabel('Con quién hablaste').fill('');
      await pagina.getByRole('button', { name: 'Guardar la llamada' }).click();
      await pagina.getByText('Escribe con quién hablaste.').waitFor();
      await pagina.getByLabel('Con quién hablaste').fill('Sergio Lagos');
      await pagina.getByRole('button', { name: 'Guardar la llamada' }).click();
      await pagina.getByText('Avisada por teléfono: Sergio Lagos').waitFor();
      const { datos } = await pedir(`/api/admin?ver=incidente&id=${incidente.id}`);
      assert.equal(datos.incidente.ninos[0].avisada.a, 'Sergio Lagos');
    });

    it('sin señal lo dice, no pierde lo escrito y se pone al día al volver', async t => {
      const pagina = await abrir(t, '#/inicio', {
        permitir: /ERR_INTERNET_DISCONNECTED/,
        ...TELEFONO
      });
      await pagina.getByRole('button', { name: 'Avisar a las familias' }).click();
      await pagina.context().setOffline(true);
      await pagina.getByLabel('Mensaje').fill('Mensaje sin señal');
      await pagina.getByRole('button', { name: 'Revisar y enviar' }).click();
      await pagina.getByRole('button', { name: 'Enviar a 14 familias' }).click();
      await pagina.locator('.aviso-flotante').waitFor();
      assert.equal(await pagina.getByLabel('Mensaje').inputValue(), 'Mensaje sin señal');
      await pagina.context().setOffline(false);
      await pagina.getByRole('button', { name: 'Revisar y enviar' }).click();
      await pagina.getByRole('button', { name: 'Enviar a 14 familias' }).click();
      await pagina.locator('#chat article', { hasText: 'Mensaje sin señal' }).waitFor();
    });

    it('la auditoría filtra y trae lo más antiguo', async t => {
      const pagina = await abrir(t, '#/auditoria', TELEFONO);
      await pagina.getByText('Últimos 100 cambios').waitFor();
      await pagina.getByRole('button', { name: 'Familias' }).click();
      await pagina.getByText(/coincidencias? entre los últimos 100/).waitFor();
      assert.equal(await pagina.locator('main li', { hasText: 'Equipo' }).count(), 0);
      await pagina.getByRole('button', { name: 'Ver más antiguos' }).click();
      await pagina.getByText(/entre los últimos [12]\d\d cambios/).waitFor();
      await pagina.getByLabel('Buscar por nombre o por acción').fill('no existe eso');
      await pagina.getByText('Nada coincide').waitFor();
    });
  });

  describe('con la semana terminada', () => {
    usar('terminada');

    it('lee un documento firmado y baja su PDF, la carpeta y el respaldo', async t => {
      const pagina = await abrir(t, '#/documentos/todas');
      await pagina.getByRole('link', { name: 'Checklist de salida' }).first().click();
      await pagina.getByRole('heading', { level: 1, name: 'Checklist de salida' }).waitFor();
      await pagina.getByRole('img', { name: /^Firma de/ }).waitFor();
      await pagina.getByText('Huella del documento').waitFor();
      const bajar = async nombre => {
        const [archivo] = await Promise.all([
          pagina.waitForEvent('download'),
          pagina.getByRole('link', { name: nombre }).click()
        ]);
        assert.equal(await archivo.failure(), null);
        return archivo.suggestedFilename();
      };
      assert.match(await bajar('Bajar PDF'), /Checklist.*\.pdf$/);
      await pagina.getByRole('link', { name: 'Documentos', exact: true }).last().click();
      assert.match(await bajar('Descargar carpeta de fiscalización'), /\.zip$/);
      await pagina.getByRole('button', { name: 'Bajar un respaldo' }).click();
      assert.match(await bajar('Bajar sin fotos, pesa menos'), /\.json$/);
      await pagina.keyboard.press('Escape');
    });

    it('comparte un incidente solo con esa familia, después de leer el relato', async t => {
      const { id, enlace } = servidor.demo.semanas[2];
      const { datos } = await pedir(`/api/admin?ver=documentos&id=${id}`);
      const [{ id: iid, descripcion, docId }] = datos.incidentes;
      const documento = quien =>
        pedir(`/api/familia?ver=documento&s=${enlace}&did=${docId}`, { quien }).then(r => r.estado);
      assert.equal(await documento('vicente-2'), 404);

      const pagina = await abrir(t, `#/incidente/${iid}`, TELEFONO);
      await pagina.getByRole('button', { name: 'Compartir con esta familia' }).click();
      const hoja = pagina.getByRole('dialog');
      await hoja.locator('[data-relato]').getByText(descripcion).waitFor();
      await hoja.getByText(/puede nombrar a otro niño/).waitFor();
      const compartir = hoja.getByRole('button', { name: /^Compartir solo con la familia/ });
      await compartir.click();
      await hoja.getByText('Léelo y marca esta casilla.').waitFor();
      assert.equal(await documento('vicente-2'), 404);
      await hoja.getByText('Lo leí completo y no nombra a otro niño').click();
      await compartir.click();
      await pagina.getByText('Esta familia ya puede leer el registro en su app.').waitFor();
      assert.equal(await documento('vicente-2'), 200);
      assert.equal(await documento('martina-2'), 404);
    });

    it('activa la semana que toca desde el inicio', async t => {
      const pagina = await abrir(t, '#/inicio', { permitir: /409/ });
      await pagina.getByText('No hay ninguna semana activa').waitFor();
      await pagina.getByRole('button', { name: 'Activar la semana' }).click();
      const hoja = pagina.getByRole('dialog');
      await hoja.getByText(/El equipo pasa a ver la semana 3/).waitFor();
      assert.equal((await inicio()).semana, null);
      await hoja.getByRole('button', { name: 'Activar la semana 3' }).click();
      await pagina.getByRole('heading', { level: 1, name: 'Hoy no hay jornada' }).waitFor();
      assert.equal((await inicio()).semana.nombre, 'Semana 3');
    });
  });
});

it('avisa si el relato de un incidente nombra a otro niño', () => {
  const datos = {
    descripcion: 'Vicente chocó con Sofía al bajar.',
    accion: 'Los dos descansaron.'
  };
  assert.deepEqual(
    nombresEnRelato(datos, 'Vicente Lagos', ['Sofía Reyes', 'Vicente Lagos', 'Ana Díaz']),
    ['Sofía']
  );
  assert.deepEqual(
    nombresEnRelato({ descripcion: 'Se cayó.' }, 'Vicente Lagos', ['Sofía Reyes']),
    []
  );
});
