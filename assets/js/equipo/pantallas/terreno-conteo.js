// I09 Conteo rápido y reparto de los niños por guía.
import {
  abrirHoja,
  avisar,
  boton,
  botonIcono,
  campo,
  encabezado,
  insignia,
  nota,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { horaDe } from '../../comun/fechas.js';
import { esCerro, presentesDe } from '../../comun/jornada.js';
import { contexto, cuantosNinos, hacer, vacioOscuro } from './terreno-comun.js';

const LUGARES = {
  puntero: 'Adelante en la ruta',
  centro: 'Al centro del grupo',
  cola: 'Cierra la fila'
};
const conElGrupo = dia => presentesDe(dia).filter(nid => !dia.entregas?.[nid]);
const nombreGrupo = (g, plan) =>
  g.nombre || `Grupo ${plan.equipo.find(p => p.id === g.guia)?.corto ?? ''}`.trim();

// ---- Conteo --------------------------------------------------------------------------------------

/** Los grupos con quienes siguen en la salida: a quien ya se fue no hay que contarlo. */
function gruposDe({ plan, dia }) {
  const estan = new Set(conElGrupo(dia));
  return dia.grupos
    .map(g => ({
      id: g.id,
      nombre: nombreGrupo(g, plan),
      lugar: LUGARES[g.lugar],
      total: g.ninos.filter(n => estan.has(n)).length
    }))
    .filter(g => g.total);
}

// Parte en el total: lo normal es que estén todos y basta un toque. Lo que se resta queda hasta guardar.
function cuentaDe(app, c) {
  const total = c.dia.enGrupo;
  const cuenta = app.memoria.conteo;
  if (cuenta?.total === total) return cuenta;
  return (app.memoria.conteo = { total, n: total, grupos: {} });
}

function vistaConteo(app) {
  const c = contexto(app);
  const { dia, abierta } = c;
  const volver = { href: '#/ruta', texto: 'Ruta' };
  if (!dia || dia.cierre || !dia.enGrupo)
    return {
      encabezado: encabezado({ oscuro: true, volver, titulo: 'Cuenta a los niños' }),
      pie: null,
      contenido: vacioOscuro({
        icono: 'groups',
        titulo: dia?.cierre ? 'La jornada está cerrada' : 'No hay niños que contar',
        texto: dia?.cierre
          ? 'Ya no se pueden agregar conteos.'
          : dia && Object.keys(dia.entregas).length
            ? 'Ya se fueron todos con sus familias.'
            : 'Primero pasa lista: acá aparecen los que llegaron.',
        accion: boton({
          texto: dia && !dia.cierre ? 'Ir a la lista' : 'Ir a Hoy',
          href: dia && !dia.cierre ? '#/ninos' : '#/hoy',
          medida: 'ruta',
          ancho: true,
          oscuro: true
        })
      })
    };
  const { n, total, grupos: porGrupo } = cuentaDe(app, c);
  const grupos = gruposDe(c);
  const completo = n === total;
  const faltan = total - n;
  const paso = (icono, etiqueta, accion, desactivado) =>
    botonIcono({ icono, etiqueta, accion, desactivado, grande: true, oscuro: true });
  return {
    encabezado: encabezado({
      oscuro: true,
      volver,
      titulo: 'Cuenta a los niños',
      bajada: `Deben ser ${total} en total${
        dia.ultimoConteo ? `. Último conteo a las ${horaDe(dia.ultimoConteo.en)}` : ''
      }`
    }),
    pie: null,
    contenido: html`<section
        aria-label="Conteo"
        class="bg-dark-surface-container border border-dark-outline-variant rounded-lg px-gutter-xl py-gutter-xl flex items-center justify-between gap-gutter-md"
      >
        ${paso('remove', 'Uno menos', 'menos', n === 0)}
        <div role="status" class="flex flex-col items-center text-center gap-gutter-xs">
          <span
            class="font-display font-extrabold text-[64px] leading-none tabular-nums"
            id="contados"
            >${n}</span
          >
          <span
            class="font-label text-label-md tabular-nums ${
              completo ? 'text-dark-secondary' : 'text-attention-container'
            }"
            >${completo ? `Completo (${n} de ${total})` : `Falta${faltan > 1 ? 'n' : ''} ${faltan} de ${total}`}</span
          >
        </div>
        ${paso('add', 'Uno más', 'mas', completo)}
      </section>
      <section class="flex flex-col gap-gutter-sm">
        <div class="flex items-center justify-between gap-gutter-md">
          <h2 class="font-label text-label-md text-dark-on-surface-variant">Por grupo</h2>
          ${boton({
            texto: grupos.length ? 'Cambiar grupos' : 'Repartir en grupos',
            tipo: 'texto',
            medida: 'corto',
            oscuro: true,
            href: '#/ruta/grupos'
          })}
        </div>
        ${
          grupos.length
            ? html`<ul
                class="bg-dark-surface-container border border-dark-outline-variant rounded-lg divide-y divide-dark-outline-variant"
              >
                ${grupos.map(g => filaGrupo(g, porGrupo[g.id] ?? g.total))}
              </ul>`
            : html`<p class="font-body text-body-md text-dark-on-surface-variant text-pretty">
                Si cada guía cuenta a los suyos, el conteo sale más rápido.
              </p>`
        }
      </section>
      <div class="flex-1"></div>
      <div class="flex flex-col gap-gutter-md pb-gutter-xl">
        ${boton({
          texto: completo
            ? total === 1
              ? 'Está el niño'
              : `Están los ${total}`
            : `Guardar ${n} de ${total}`,
          icono: completo ? 'check_circle' : 'groups',
          medida: 'ruta',
          ancho: true,
          oscuro: true,
          tipo: completo ? 'primario' : 'secundario',
          accion: 'guardar'
        })}
        ${boton({
          texto: 'Falta alguien',
          icono: 'warning',
          tipo: 'destructivo',
          medida: 'ruta',
          ancho: true,
          accion: 'falta'
        })}
        ${
          !abierta &&
          esCerro(c.plan, dia) &&
          !dia.ruta.llegada &&
          html`<p class="font-body text-body-sm text-dark-on-surface-variant text-center">
            Este conteo es de antes de salir.
          </p>`
        }
      </div>`
  };
}

const filaGrupo = (g, n) =>
  html`<li data-clave="grupo-${g.id}" class="p-gutter-md flex items-center gap-gutter-sm">
    <div class="flex-1 min-w-0 flex flex-col">
      <span class="font-title text-title-lg text-dark-on-surface">${g.nombre}</span>
      <span class="font-body text-body-sm text-dark-on-surface-variant">${g.lugar}</span>
    </div>
    ${botonIcono({
      icono: 'remove',
      etiqueta: `Uno menos en ${g.nombre}`,
      oscuro: true,
      accion: 'grupo-menos',
      datos: { grupo: g.id },
      desactivado: n === 0
    })}
    <span
      class="font-headline text-headline-sm tabular-nums min-w-[64px] text-center ${
        n === g.total ? 'text-dark-on-surface' : 'text-attention-container'
      }"
      >${n} de ${g.total}</span
    >
    ${botonIcono({
      icono: 'add',
      etiqueta: `Uno más en ${g.nombre}`,
      oscuro: true,
      accion: 'grupo-mas',
      datos: { grupo: g.id },
      desactivado: n === g.total
    })}
  </li>`;

function cambiar(app, delta, idGrupo) {
  const c = contexto(app);
  const cuenta = cuentaDe(app, c);
  if (idGrupo) {
    const g = gruposDe(c).find(x => x.id === idGrupo);
    const antes = cuenta.grupos[idGrupo] ?? g.total;
    const ahora = Math.min(g.total, Math.max(0, antes + delta));
    cuenta.grupos[idGrupo] = ahora;
    delta = ahora - antes;
  }
  cuenta.n = Math.min(cuenta.total, Math.max(0, cuenta.n + delta));
  app.dibujar();
}

async function guardar(app) {
  const c = contexto(app);
  const { n, total, grupos: porGrupo } = cuentaDe(app, c);
  const grupos = gruposDe(c).map(({ id, total: t }) => ({ id, n: porGrupo[id] ?? t, total: t }));
  // Si lo de cada grupo no calza con el número grande, vale el número grande y nada más.
  const sinGrupo = total - grupos.reduce((s, g) => s + g.total, 0);
  const suma = grupos.reduce((s, g) => s + g.n, 0);
  const calza = grupos.length > 0 && suma <= n && n <= suma + sinGrupo;
  await hacer(
    app,
    'conteo',
    { n, total, ...(calza && { grupos }) },
    { rotulo: `Conteo: ${n} de ${total}` }
  );
  app.memoria.conteo = null;
  if (n === total) {
    avisar(`Conteo guardado: ${n} de ${total}.`, { icono: 'check_circle' });
    return app.rutas.volver('#/ruta');
  }
  const faltan = total - n;
  const hoja = abrirHoja({
    titulo: faltan === 1 ? 'Falta 1 niño' : `Faltan ${faltan} niños`,
    contenido: html`<p class="font-body text-body-lg text-light-on-surface text-pretty">
        Deténganse y cuenta otra vez, con el grupo junto. Si sigue faltando alguien, activa el
        protocolo.
      </p>
      <div class="flex flex-col gap-gutter-md">
        ${boton({
          texto: 'Falta un niño',
          icono: 'warning',
          tipo: 'destructivo',
          medida: 'ruta',
          ancho: true,
          href: '#/emergencia/falta'
        })}
        ${boton({
          texto: 'Contar de nuevo',
          tipo: 'secundario',
          medida: 'ruta',
          ancho: true,
          extra: { 'data-cerrar': 'otra' }
        })}
      </div>`
  });
  await hoja.cerrada;
}

export const pantallaConteo = {
  titulo: 'Contar niños',
  oscuro: true,
  vista: vistaConteo,
  acciones: app => ({
    menos: () => cambiar(app, -1),
    mas: () => cambiar(app, 1),
    'grupo-menos': ({ datos }) => cambiar(app, -1, datos.grupo),
    'grupo-mas': ({ datos }) => cambiar(app, 1, datos.grupo),
    guardar: () => void guardar(app),
    // Sin guardar un número que nadie contó: el protocolo parte por contar de nuevo.
    falta: () => app.rutas.ir('#/emergencia/falta')
  }),
  alSalir(app) {
    app.memoria.conteo = null;
  }
};

// ---- Grupos --------------------------------------------------------------------------------------

/** El borrador: { grupos: [{ id, guia, nombre, lugar }], de: { nid: idGrupo } } */
function borradorDe(app, { plan, dia }) {
  if (app.memoria.grupos) return app.memoria.grupos;
  const lugares = Object.keys(LUGARES);
  const de = {};
  // Un grupo por guía. Los que ya estaban conservan su lugar y sus niños.
  const grupos = plan.equipo.map((p, i) => {
    const previo = dia.grupos.find(g => g.guia === p.id);
    const id = previo?.id ?? p.id.slice(0, 12);
    for (const nid of previo?.ninos ?? []) de[nid] = id;
    return {
      id,
      guia: p.id,
      nombre: previo?.nombre ?? `Grupo ${p.corto}`,
      lugar:
        previo?.lugar ?? (i === plan.equipo.length - 1 && i > 0 ? 'cola' : lugares[Math.min(i, 1)])
    };
  });
  return (app.memoria.grupos = { grupos, de, tocado: false });
}

function vistaGrupos(app) {
  const c = contexto(app);
  const { dia, plan, estado } = c;
  const cabeza = encabezado({
    volver: { href: '#/ruta/conteo', texto: 'Volver' },
    titulo: 'Grupos por guía',
    bajada: 'Quién va con quién, para contar más rápido.'
  });
  const presentes = dia ? conElGrupo(dia) : [];
  if (!presentes.length || dia.cierre || !plan.equipo.length)
    return {
      encabezado: cabeza,
      contenido: vacio({
        icono: 'groups',
        titulo: dia?.cierre ? 'La jornada está cerrada' : 'Todavía no hay a quién repartir',
        texto: dia?.cierre ? 'Ya no se pueden cambiar.' : 'Primero pasa lista y asigna al equipo.'
      })
    };
  const { grupos, de } = borradorDe(app, c);
  const ninos = estado.ninos
    .filter(n => presentes.includes(n.id))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const cuantos = id => ninos.filter(n => de[n.id] === id).length;
  const sueltos = ninos.filter(n => !grupos.some(g => g.id === de[n.id])).length;
  return {
    encabezado: cabeza,
    contenido: html`${boton({
        texto: 'Repartir parejo',
        icono: 'swap_horiz',
        tipo: 'secundario',
        accion: 'parejo'
      })}
      ${grupos.map(g =>
        tarjeta({
          id: `grupo-${g.id}`,
          titulo: g.nombre,
          medida: 'title-lg',
          derecha: insignia({ texto: cuantosNinos(cuantos(g.id)) }),
          contenido: campo({
            nombre: `lugar-${g.id}`,
            etiqueta: 'Dónde va',
            tipo: 'lista',
            enTarjeta: true,
            valor: g.lugar,
            opciones: Object.entries(LUGARES).map(([valor, texto]) => ({ valor, texto })),
            accion: 'lugar',
            extra: { 'data-grupo': g.id }
          })
        })
      )}
      ${tarjeta({
        titulo: 'Niños',
        derecha: sueltos
          ? insignia({ texto: `${sueltos} sin grupo`, tono: 'atencion' })
          : insignia({ texto: 'Todos con grupo', tono: 'bien' }),
        contenido: html`<div class="flex flex-col gap-gutter-md">
          ${ninos.map(n =>
            campo({
              nombre: `nino-${n.id}`,
              etiqueta: n.nombre,
              tipo: 'lista',
              enTarjeta: true,
              valor: grupos.some(g => g.id === de[n.id]) ? de[n.id] : '',
              opciones: [
                { valor: '', texto: 'Sin grupo' },
                ...grupos.map(g => ({ valor: g.id, texto: g.nombre }))
              ],
              accion: 'mover',
              extra: { 'data-nino': n.id }
            })
          )}
        </div>`
      })}
      ${sueltos > 0 && nota({ texto: 'Quien quede sin grupo igual cuenta en el total.' })}
      <div class="pb-gutter-xl">
        ${boton({ texto: 'Guardar grupos', accion: 'guardar-grupos', medida: 'ruta', ancho: true })}
      </div>`
  };
}

export const pantallaGrupos = {
  titulo: 'Grupos por guía',
  vista: vistaGrupos,
  acciones: app => ({
    lugar({ datos, valor }) {
      const b = borradorDe(app, contexto(app));
      b.grupos.find(g => g.id === datos.grupo).lugar = valor;
      app.dibujar();
    },
    mover({ datos, valor }) {
      borradorDe(app, contexto(app)).de[datos.nino] = valor;
      app.dibujar();
    },
    parejo() {
      const c = contexto(app);
      const b = borradorDe(app, c);
      const orden = c.estado.ninos
        .filter(n => conElGrupo(c.dia).includes(n.id))
        .sort((x, y) => (x.edad ?? 0) - (y.edad ?? 0));
      b.de = Object.fromEntries(orden.map((n, i) => [n.id, b.grupos[i % b.grupos.length].id]));
      app.dibujar();
    },
    async 'guardar-grupos'() {
      const c = contexto(app);
      const { grupos, de } = borradorDe(app, c);
      const presentes = conElGrupo(c.dia);
      const listos = grupos
        .map(g => ({ ...g, ninos: presentes.filter(n => de[n] === g.id) }))
        .filter(g => g.ninos.length)
        .slice(0, 12);
      await hacer(app, 'grupos', { grupos: listos }, { rotulo: 'Grupos por guía' });
      avisar('Grupos guardados.', { icono: 'check_circle' });
      app.rutas.volver('#/ruta/conteo');
    }
  }),
  alSalir(app) {
    app.memoria.grupos = null;
  }
};
