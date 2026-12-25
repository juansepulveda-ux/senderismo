// Memoria del teléfono: un guardado pequeño sobre IndexedDB.
//
// «datos» es clave-valor; las listas («cola», «gps», «rechazadas») conservan el orden de llegada.
// Si el navegador no deja usar IndexedDB (modo privado, almacenamiento bloqueado), todo funciona en
// memoria y `permanente` es false: la app avisa que al cerrar se pierde lo que no se envió.

import { apartado } from './practica.js';

// Respuestas que usa una acción que sigue en la cola, y el lote de puntos a medio enviar: sin eso, lo
// que otra persona dejó pendiente se rechazaría al volver.
const DE_LA_COLA = /^(resultado|lote-gps):/;
const LISTAS = ['cola', 'gps', 'rechazadas'];
const VERSION = 1;

/** Guardado en memoria con las mismas funciones. Sirve de respaldo y para las pruebas. */
export function guardadoEnMemoria() {
  const datos = new Map();
  const listas = Object.fromEntries(LISTAS.map(nombre => [nombre, new Map()]));
  let ultimo = 0;
  const copia = valor => (valor === undefined ? undefined : structuredClone(valor));
  const lista = nombre => {
    if (!listas[nombre]) throw Error(`No existe la lista «${nombre}».`);
    return listas[nombre];
  };
  return {
    permanente: false,
    leer: async clave => copia(datos.get(clave)) ?? null,
    guardar: async (clave, valor) => void datos.set(clave, copia(valor)),
    quitar: async clave => void datos.delete(clave),
    claves: async (inicio = '') => [...datos.keys()].filter(c => c.startsWith(inicio)).sort(),
    async agregar(nombre, objeto) {
      lista(nombre).set(++ultimo, copia(objeto));
      return ultimo;
    },
    async listar(nombre, maximo = Infinity) {
      return [...lista(nombre)]
        .slice(0, maximo)
        .map(([id, objeto]) => ({ id, valor: copia(objeto) }));
    },
    async cambiarEn(nombre, id, objeto) {
      if (lista(nombre).has(id)) lista(nombre).set(id, copia(objeto));
    },
    async quitarDe(nombre, ids) {
      for (const id of [].concat(ids)) lista(nombre).delete(id);
    },
    async pasar(desde, id, hacia, objeto) {
      lista(desde).delete(id);
      lista(hacia).set(++ultimo, copia(objeto));
      return ultimo;
    },
    contar: async nombre => lista(nombre).size,
    async borrarDatos() {
      const quedan = lista('cola').size > 0;
      for (const clave of [...datos.keys()])
        if (!quedan || !DE_LA_COLA.test(clave)) datos.delete(clave);
    },
    async borrarTodo() {
      datos.clear();
      for (const nombre of LISTAS) listas[nombre].clear();
    },
    cerrar() {}
  };
}

const promesa = pedido =>
  new Promise((bien, mal) => {
    pedido.onsuccess = () => bien(pedido.result);
    pedido.onerror = () => mal(pedido.error);
  });

function abrirBase(nombre) {
  return new Promise((bien, mal) => {
    const pedido = indexedDB.open(nombre, VERSION);
    pedido.onupgradeneeded = () => {
      const base = pedido.result;
      if (!base.objectStoreNames.contains('datos')) base.createObjectStore('datos');
      for (const lista of LISTAS)
        if (!base.objectStoreNames.contains(lista))
          base.createObjectStore(lista, { autoIncrement: true });
    };
    pedido.onsuccess = () => bien(pedido.result);
    pedido.onerror = () => mal(pedido.error);
    pedido.onblocked = () => mal(Error('Otra pestaña tiene abierta una versión anterior.'));
  });
}

/**
 * Abre el guardado de una app: await abrirGuardado('equipo').
 * leer(clave) · guardar(clave, valor) · quitar(clave) · claves(inicio)
 * agregar(lista, objeto) → id · listar(lista, máximo) → [{ id, valor }] · cambiarEn · quitarDe
 * pasar(desde, id, hacia, objeto): mueve de una lista a otra sin que pueda perderse entremedio
 * borrarDatos(): lo de la semana, conservando la cola · borrarTodo(): además la cola y el GPS
 */
export async function abrirGuardado(app) {
  if (typeof indexedDB === 'undefined') return guardadoEnMemoria();
  const nombre = `climbing-camp-${apartado(app)}`;
  let base = null;
  try {
    base = await abrirBase(nombre);
  } catch (error) {
    console.warn('Sin memoria permanente en este teléfono:', error);
    return guardadoEnMemoria();
  }

  // iOS corta la conexión a la base cuando la app pasa mucho rato atrás: se abre de nuevo.
  const vigilar = () => {
    const esta = base;
    esta.onclose = () => {
      if (base === esta) base = null;
    };
    esta.onversionchange = () => {
      esta.close();
      if (base === esta) base = null;
    };
  };
  vigilar();

  async function operar(almacenes, modo, tarea, reintento = false) {
    if (!base) {
      base = await abrirBase(nombre);
      vigilar();
    }
    try {
      // «strict» pide que lo escrito llegue al disco antes de darlo por guardado.
      const t = base.transaction(almacenes, modo, { durability: 'strict' });
      const fin = new Promise((bien, mal) => {
        t.oncomplete = bien;
        t.onabort = () => mal(t.error ?? Error('No se pudo guardar en el teléfono.'));
        t.onerror = () => mal(t.error);
      });
      fin.catch(() => {});
      const resultado = await tarea(nombreAlmacen => t.objectStore(nombreAlmacen));
      await fin;
      return resultado;
    } catch (error) {
      const cortada = ['InvalidStateError', 'UnknownError'].includes(error?.name);
      if (!cortada || reintento) throw error;
      try {
        base?.close();
      } catch {}
      base = null;
      return operar(almacenes, modo, tarea, true);
    }
  }
  const leerDe = (almacen, tarea) => operar([almacen], 'readonly', a => tarea(a(almacen)));
  const escribirEn = (almacen, tarea) => operar([almacen], 'readwrite', a => tarea(a(almacen)));

  return {
    permanente: true,
    leer: async clave => (await leerDe('datos', a => promesa(a.get(clave)))) ?? null,
    guardar: (clave, valor) =>
      escribirEn('datos', a => promesa(a.put(valor, clave))).then(() => undefined),
    quitar: clave => escribirEn('datos', a => promesa(a.delete(clave))),
    claves: async (inicio = '') =>
      (await leerDe('datos', a => promesa(a.getAllKeys()))).filter(c => c.startsWith(inicio)),
    agregar: (lista, objeto) => escribirEn(lista, a => promesa(a.add(objeto))),
    listar: (lista, maximo) =>
      leerDe(lista, async a => {
        const cuantos = Number.isFinite(maximo) ? maximo : undefined;
        const [ids, valores] = await Promise.all([
          promesa(a.getAllKeys(null, cuantos)),
          promesa(a.getAll(null, cuantos))
        ]);
        return ids.map((id, i) => ({ id, valor: valores[i] }));
      }),
    cambiarEn: (lista, id, objeto) =>
      escribirEn(lista, async a => {
        if ((await promesa(a.getKey(id))) !== undefined) await promesa(a.put(objeto, id));
      }),
    quitarDe: (lista, ids) =>
      escribirEn(lista, a => Promise.all([].concat(ids).map(id => promesa(a.delete(id))))).then(
        () => undefined
      ),
    pasar: (desde, id, hacia, objeto) =>
      operar([desde, hacia], 'readwrite', async a => {
        await promesa(a(desde).delete(id));
        return promesa(a(hacia).add(objeto));
      }),
    contar: lista => leerDe(lista, a => promesa(a.count())),
    async borrarDatos() {
      const quedan = (await this.contar('cola')) > 0;
      await escribirEn('datos', async a => {
        const claves = await promesa(a.getAllKeys());
        const van = claves.filter(c => !quedan || !DE_LA_COLA.test(c));
        await Promise.all(van.map(c => promesa(a.delete(c))));
      });
    },
    borrarTodo: () =>
      operar(['datos', ...LISTAS], 'readwrite', a =>
        Promise.all(['datos', ...LISTAS].map(n => promesa(a(n).clear())))
      ).then(() => undefined),
    cerrar() {
      base?.close();
      base = null;
    }
  };
}

/** Borra del teléfono los guardados que empiezan así, menos el que se usa. */
export async function borrarOtros(inicio, menos) {
  try {
    for (const { name } of (await indexedDB.databases?.()) ?? [])
      if (name.startsWith(`climbing-camp-${inicio}`) && name !== `climbing-camp-${menos}`)
        indexedDB.deleteDatabase(name);
  } catch (error) {
    console.warn('No se pudo borrar lo de otras semanas:', error);
  }
}

/** Pide al navegador que no borre lo guardado cuando falte espacio. Devuelve si lo aceptó. */
export async function pedirPersistencia() {
  try {
    if (await navigator.storage?.persisted?.()) return true;
    return Boolean(await navigator.storage?.persist?.());
  } catch {
    return false;
  }
}
