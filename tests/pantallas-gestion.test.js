// Administración, configuración: los recorridos que no pueden fallar, en un navegador de verdad. Se
// salta si no hay Playwright instalado (no es dependencia del proyecto).
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { leerInventario } from '../assets/js/admin/pantallas/gestion-inventario.js';
import { COLUMNAS_INVENTARIO } from '../assets/js/comun/equipamiento-base.js';
import { sumarDias } from '../assets/js/comun/fechas.js';
import { crearServidor } from '../scripts/dev-server.js';
import { CLAVE_ADMIN } from './ayuda.js';
import { ERP, rut } from './demo-datos.js';
import { sembrar } from './demo.js';

let chromium = null;
for (const desde of [import.meta.url, '/opt/node-tools/x.js'])
  try {
    chromium ??= createRequire(desde)('playwright').chromium;
  } catch {}
const navegador = await chromium?.launch().catch(() => null);
const saltar = navegador ? false : 'Playwright no está instalado o no abre';
after(() => navegador?.close());

const COMPUTADOR = { width: 1280, height: 800 };
const TELEFONO = { width: 390, height: 844 };

/** Página limpia. Al terminar falla si hubo un error de la app, aunque la prueba haya pasado. */
async function abrir(t, servidor, { cookie, viewport = COMPUTADOR } = {}) {
  const contexto = await navegador.newContext({ viewport, serviceWorkers: 'block' });
  if (cookie) {
    const [name, ...valor] = cookie.split(';')[0].split('=');
    await contexto.addCookies([{ name, value: valor.join('='), url: servidor.url }]);
  }
  const p = await contexto.newPage();
  p.setDefaultTimeout(8000);
  const errores = [];
  p.on('pageerror', e => errores.push(e.message));
  p.on('console', m => /Content Security Policy/.test(m.text()) && errores.push(m.text()));
  t.after(async () => {
    await contexto.close();
    assert.deepEqual(errores, []);
  });
  return Object.assign(p, {
    ir: async (ruta, titulo) => {
      await p.goto(`${servidor.url}/admin#${ruta}`);
      await p.getByRole('heading', { level: 1, name: titulo }).waitFor();
    },
    boton: (name, opciones) => p.getByRole('button', { name, ...opciones }),
    hoja: p.locator('dialog[open]').last(),
    ver: datos =>
      p.evaluate(
        async q => (await fetch(`/api/admin?${q}`)).json(),
        `${new URLSearchParams(datos)}`
      ),
    sinDesborde: async () =>
      assert.ok(
        await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        `se desborda ${p.url()}`
      )
  });
}
const guardarDia = p => p.boton('Guardar', { exact: true }).click();

describe('administración, configuración', { skip: saltar }, () => {
  it('desde cero: equipo, semana, niños, activar y una familia entra con el enlace', async t => {
    const servidor = await crearServidor({ puerto: 0 });
    t.after(() => servidor.cerrar());
    const p = await abrir(t, servidor);
    await p.goto(`${servidor.url}/admin`);
    await p.locator('input[name=nombre]').fill('Rocío Prueba');
    await p.locator('input[name=clave]').fill(CLAVE_ADMIN);
    await p.boton('Entrar').click();
    await p.waitForURL(/inicio/);

    await p.ir('/equipo', 'Equipo');
    await p.boton('Agregar a mano').click();
    await p.hoja.locator('[name=nombre]').fill('Ana Prueba Uno');
    await p.hoja.locator('[name=rut]').fill('15.000.001-1');
    await p.hoja.getByRole('button', { name: 'Agregar', exact: true }).click();
    await p.hoja.getByText('incluido su dígito verificador').waitFor();
    await p.hoja.locator('[name=rut]').fill(rut(15000001));
    await p.hoja.locator('[name=clave]').fill('corta');
    await p.hoja.getByRole('button', { name: 'Agregar', exact: true }).click();
    await p.hoja.getByText('al menos 8 caracteres').waitFor();
    await p.hoja.locator('[name=clave]').fill('cumbre alta 27');
    await p.hoja.getByRole('button', { name: 'Agregar', exact: true }).click();
    await p.hoja.getByRole('heading', { name: 'Ana ya puede entrar' }).waitFor();
    const mensaje = decodeURIComponent(
      await p.hoja.getByRole('link', { name: 'Mandar por WhatsApp' }).getAttribute('href')
    );
    assert.ok(mensaje.includes(`${servidor.url}/equipo`) && mensaje.includes('cumbre alta 27'));
    // La clave se ve una vez: al cerrar no queda en la página.
    await p.keyboard.press('Escape');
    await p.hoja.waitFor({ state: 'detached' });
    assert.ok(!(await p.content()).includes('cumbre alta'));

    await p
      .getByRole('link', { name: /Ana Prueba Uno/ })
      .first()
      .click();
    await p.boton('Cambiar la clave').click();
    await p.hoja.locator('[name=clave]').fill('cumbre baja 28');
    await p.hoja.getByRole('button', { name: 'Guardar la clave' }).click();
    await p.hoja.getByRole('heading', { name: 'Ana ya puede entrar' }).waitFor();
    await p.keyboard.press('Escape');
    const ana = await abrir(t, servidor, { viewport: TELEFONO });
    await ana.goto(`${servidor.url}/equipo`);
    await ana.locator('input[name=rut]').fill(rut(15000001));
    await ana.boton('Seguir').click();
    await ana.locator('input[name=clave]').fill('cumbre baja 28');
    await ana.boton('Entrar').click();
    await ana.waitForURL(u => !u.hash.includes('entrar'));
    await ana.locator('input[name=clave]').waitFor({ state: 'detached' });

    await p.ir('/semanas', 'Semanas');
    await p.boton('Crear semana').first().click();
    await p.hoja.getByRole('button', { name: 'Crear semana' }).click();
    await p.waitForURL(/semanas\/s\w+$/);
    const id = p.url().split('/').pop();
    const { semana } = await p.ver({ ver: 'semana', id });
    await p.ir(`/semanas/${id}/dias/${semana.desde}`, /^Lunes/);
    await p.getByRole('radio', { name: 'Jefe' }).click();
    await guardarDia(p);
    await p.waitForURL(/semanas\/s\w+$/);
    const [lunes] = (await p.ver({ ver: 'semana', id })).semana.dias;
    assert.equal(lunes.jefeNombre, 'Ana Prueba Uno');

    await p.ir(`/semanas/${id}/ninos/lista`, 'Pegar una lista');
    await p
      .locator('textarea')
      .fill(
        `Nombre\tRUT\tApoderado\tTeléfono\nNiña Prueba Uno\t${rut(24000001)}\tEva Prueba (mamá)\t9 0000 0011\nNiño Malo Dos\t24000002-0\t\t`
      );
    await p.boton('Revisar la lista').click();
    await p.getByText('Se agrega 1 niño. 1 fila tiene algo que corregir').waitFor();
    assert.equal((await p.ver({ ver: 'ninos', id })).resumen.total, 0);
    await p.boton('Agregar 1 niño').click();
    await p.waitForURL(/ninos$/);

    await p.ir(`/semanas/${id}`, /^Semana 1/);
    await p.boton('Activar la semana 1').click();
    await p.hoja.getByText('Puedes activarla igual, pero todavía falta').waitFor();
    await p.hoja.getByRole('button', { name: /^Activar/ }).click();
    await p.getByText('La semana 1 quedó activa').waitFor();
    const { enlace } = await p.ver({ ver: 'semana', id });
    const whatsapp = await p.getByRole('link', { name: /WhatsApp/ }).getAttribute('href');
    assert.ok(decodeURIComponent(whatsapp).includes(enlace.url));
    assert.match(decodeURIComponent(whatsapp), /RUT/);

    const familia = await abrir(t, servidor, { viewport: TELEFONO });
    await familia.goto(enlace.url);
    await familia.locator('input[name=rut]').fill(rut(24000001));
    await familia.boton('Ver la semana').click();
    await familia.getByText('Falta firmar la ficha de Niña').waitFor();
  });

  it('no se pierde lo escrito, no se pisa a otra persona y SACRA se maneja con calma', async t => {
    const servidor = await crearServidor({
      puerto: 0,
      sembrar: o => sembrar({ ...o, momento: 'cerrada' })
    });
    t.after(() => servidor.cerrar());
    const { semanas, cookies } = servidor.demo;
    const { id, desde } = semanas[3];
    const a = await abrir(t, servidor, { cookie: cookies.admin });
    const b = await abrir(t, servidor, { cookie: cookies.admin, viewport: TELEFONO });
    const dia = `/semanas/${id}/dias/${sumarDias(desde, 2)}`;

    // Dos administradoras en el mismo día: la segunda en guardar se entera.
    await a.ir(dia, /^Miércoles/);
    await b.ir(dia, /^Miércoles/);
    await b.sinDesborde();
    await a.locator('[name=titulo]').fill('Caminata de A');
    await b.locator('[name=titulo]').fill('Caminata de B');
    await guardarDia(b);
    await b.waitForURL(/semanas\/s\w+$/);
    // Lo escrito sigue ahí al salir y volver, y también sin señal.
    await a.ir(`/semanas/${id}`, /^Semana 3/);
    await a.locator('table').getByText('Cambios sin guardar').waitFor({ state: 'attached' });
    await a.ir(dia, /^Miércoles/);
    assert.equal(await a.locator('[name=titulo]').inputValue(), 'Caminata de A');
    await a.context().setOffline(true);
    await guardarDia(a);
    await a.locator('form [role=alert]').waitFor();
    assert.equal(await a.locator('[name=titulo]').inputValue(), 'Caminata de A');
    await a.context().setOffline(false);
    await guardarDia(a);
    await a.hoja.getByText('Otra persona cambió esto recién').waitFor();
    await a.hoja.getByText('Caminata de B').waitFor();
    await a.hoja.getByRole('button', { name: 'Guardar lo mío' }).click();
    await a.waitForURL(/semanas\/s\w+$/);
    assert.equal((await a.ver({ ver: 'semana', id })).semana.dias[2].titulo, 'Caminata de A');

    // SACRA: trae, explica cuando falta conectar y nunca muestra la clave.
    await a.ir(`/semanas/${id}/ninos`, /^Niños/);
    await a.boton('Traer desde SACRA').click();
    await a.hoja.getByRole('button', { name: 'Traer a los niños' }).click();
    await a.hoja.getByRole('link', { name: 'Ver la lista de niños' }).waitFor();
    await b.ir('/equipo', 'Equipo');
    const antes = (await b.ver({ ver: 'equipo' })).personas.length;
    await b.boton('Elegir de SACRA').click();
    await b.hoja.getByRole('checkbox', { name: /Beatriz Prueba Leiva/ }).check();
    // Lo marcado se conserva al buscar a otra persona, con o sin tildes.
    await b.hoja.locator('[name=busca]').fill('tomas');
    await b.hoja.getByRole('checkbox', { name: /Beatriz/ }).waitFor({ state: 'detached' });
    await b.hoja.getByRole('checkbox', { name: /Tomás Prueba Ibáñez/ }).check();
    await b.hoja.getByText('Elegiste a Beatriz Prueba Leiva y Tomás Prueba Ibáñez').waitFor();
    await b.sinDesborde();
    await b.hoja.getByRole('button', { name: 'Agregar 2 personas' }).click();
    await b.getByText('2 personas agregadas').waitFor();
    const { personas } = await b.ver({ ver: 'equipo' });
    assert.equal(personas.length, antes + 2);
    assert.ok(personas.find(x => x.nombre === 'Beatriz Prueba Leiva').telefono);
    await b.boton('Elegir de SACRA').click();
    await b.hoja.getByText('Ya está').first().waitFor();
    assert.equal(await b.hoja.getByRole('checkbox').count(), 1);
    await b.keyboard.press('Escape');

    // Un certificado con su archivo: se mira antes de elegirlo y después se puede volver a ver.
    const guia = personas.find(x => x.activo && !x.certificados.length);
    await b.ir(`/equipo/${guia.id}`, guia.nombre);
    await b.boton('Agregar', { exact: true }).click();
    await b.hoja.getByRole('button', { name: 'Elegir de SACRA' }).click();
    await b.hoja.getByText('Curriculum.docx').waitFor();
    await b.hoja.getByRole('button', { name: /primeros_auxilios_foto/ }).click();
    await b.hoja.locator('img[src^="blob:"]').waitFor();
    await b.hoja.getByRole('button', { name: 'Volver a la lista' }).click();
    await b.hoja.getByRole('button', { name: /Certificado WFR 2026/ }).click();
    await b.hoja.locator('iframe[src^="blob:"], [data-accion=abrir-pdf]').first().waitFor();
    await b.sinDesborde();
    await b.hoja.getByRole('button', { name: 'Usar este archivo' }).click();
    await b.hoja.getByText('Elegido').waitFor();
    await b.hoja.locator('[name=tipo]').fill('WFR');
    await b.hoja.locator('[name=vence]').fill('2030-01-10');
    await b.hoja.getByRole('button', { name: 'Agregar', exact: true }).click();
    await b.getByText('Certificado guardado').waitFor();
    await b.getByText(/con su archivo/).click();
    await b.hoja.getByRole('button', { name: 'Ver el archivo' }).click();
    await b.hoja.locator('iframe[src^="blob:"], [data-accion=abrir-pdf]').first().waitFor();
    await b.keyboard.press('Escape');
    // Un título no vence: la fecha desaparece y se guarda sin ella.
    const noVence = b.hoja.getByRole('checkbox', { name: /No vence/ });
    await noVence.check();
    await b.hoja.locator('[name=vence]').waitFor({ state: 'detached' });
    await noVence.uncheck();
    assert.equal(await b.hoja.locator('[name=vence]').inputValue(), '2030-01-10');
    await noVence.check();
    await b.hoja.getByRole('button', { name: 'Guardar' }).click();
    await b.getByText('No vence, con su archivo').click();
    assert.ok(await noVence.isChecked());
    await b.keyboard.press('Escape');

    await a.ir('/ajustes/sacra', 'Conexión con SACRA');
    assert.ok(!(await a.locator('[name=clave]').inputValue()).includes(ERP.clave.slice(0, 8)));
    await a.boton('Desconectar').click();
    await a.hoja.getByRole('button', { name: 'Desconectar' }).click();
    await a.getByText('SACRA quedó desconectado').waitFor();
    await a.ir(`/semanas/${id}/ninos`, /^Niños/);
    await a.boton('Traer desde SACRA').click();
    await a.hoja.getByText('Todavía no está conectado').waitFor();
    await a.keyboard.press('Escape');

    // El equipo también se elige de SACRA. Sin conexión se puede agregar a mano.
    await a.ir('/equipo', 'Equipo');
    await a.boton('Elegir de SACRA').click();
    await a.hoja.getByText('Todavía no está conectado').waitFor();
    await a.hoja.getByRole('button', { name: 'Agregar a mano' }).click();
    await a.hoja.locator('[name=rut]').waitFor();
    await a.keyboard.press('Escape');

    // Activar otra semana exige decidir qué pasa con la de ahora, y todas se conservan.
    await a.ir('/semanas', 'Semanas');
    await a.boton('Activar semana 3').click();
    await a.hoja.getByRole('button', { name: /^Activar/ }).click();
    await a.hoja.getByText('Elige una de las dos').waitFor();
    await a.hoja.getByRole('radio', { name: /Terminar la semana 2/ }).click();
    await a.hoja.getByRole('button', { name: /^Activar/ }).click();
    await a.getByText('La semana 3 quedó activa').waitFor();
    assert.deepEqual(
      (await a.ver({ ver: 'semanas' })).semanas.map(s => s.estado),
      ['terminada', 'terminada', 'activa', 'proxima']
    );

    // Un lugar nuevo y las demás pantallas, en el teléfono y sin desborde.
    await b.ir('/ajustes', 'Ajustes');
    await b.sinDesborde();
    await b.locator('[data-accion=lugar]').first().click();
    await b.hoja.locator('[name=nombre]').fill('Cerro Prueba');
    await b.hoja.locator('[name=punto]').fill('-33.40123, -70.51234');
    await b.hoja.getByRole('button', { name: 'Agregar', exact: true }).click();
    await b.getByText('Lugar agregado').waitFor();
    const { ajustes } = await b.ver({ ver: 'ajustes' });
    assert.equal(ajustes.lugares.at(-1).lon, -70.51234);
    for (const [ruta, titulo] of [
      ['/semanas', 'Semanas'],
      [`/semanas/${id}`, /^Semana 3/],
      [`/semanas/${id}/ninos`, /^Niños/],
      ['/equipo', 'Equipo'],
      ['/equipamiento', 'Equipamiento']
    ]) {
      await b.ir(ruta, titulo);
      await b.sinDesborde();
    }
  });
});

describe('planilla de inventario', () => {
  const hoy = '2027-01-13';
  it('lee la planilla oficial, con comillas, bajas y repetidos', () => {
    const fila = datos => COLUMNAS_INVENTARIO.map(c => datos[c] ?? '').join(';');
    const filas = leerInventario(
      [
        COLUMNAS_INVENTARIO.join(';'),
        fila({
          nuc: '14',
          tipo: 'Arnés',
          ubicacion: '"Bodega; repisa ""2"""',
          anio_fabricacion: '2024',
          fecha_ingreso_dia: '3',
          fecha_ingreso_mes: '11',
          fecha_ingreso_anio: '2025'
        }),
        fila({ nuc: '1', tipo: 'Casco' }),
        fila({ nuc: '3', tipo: 'Cuerda', fecha_salida_anio: '2026' }),
        fila({ nuc: '4', tipo: 'Trampolín' }),
        fila({ nuc: '14', tipo: 'Casco', anio_fabricacion: '1970' })
      ].join('\r\n'),
      { usados: new Set(['NUC-0001']), hoy }
    );
    assert.deepEqual(
      filas.map(f => f.estado),
      ['nuevo', 'repetido', 'baja', 'error', 'error']
    );
    assert.equal(filas[4].errores.length, 2);
    const { nuc, tipo, ubicacion, ingreso } = filas[0].item;
    assert.deepEqual(
      [nuc, tipo, ubicacion, ingreso],
      ['NUC-0014', 'arnes', 'Bodega; repisa "2"', '2025-11-03']
    );
  });

  it('una lista pegada sin títulos va en el orden que dice la pantalla', () => {
    const [f] = leerInventario('\tCascos\tPetzl\tBoreo\t\t2024\tBodega', { hoy });
    assert.equal(f.estado, 'nuevo');
    assert.deepEqual([f.item.nuc, f.item.tipo, f.item.ubicacion], [undefined, 'casco', 'Bodega']);
  });
});
