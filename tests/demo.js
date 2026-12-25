// Demostración: cuatro semanas inventadas, cargadas con las mismas acciones que usan las tres apps.
//
//   node scripts/dev-server.js --demo --momento=ruta
//   const demo = await sembrar({ momento: 'cumbre' });      // con la base en memoria ya instalada
//   demo.personas.camila.rut, demo.ninos.martina.rut, demo.semanas[2].enlace, demo.cookies.camila
//
// «Hoy» es el miércoles de cerro de la semana 2. Si hoy no es miércoles, el reloj del servidor queda en
// el último que pasó, a la hora del momento elegido, y desde ahí sigue corriendo (demo.desfase).
//
// Las personas, los RUT y los teléfonos son inventados (tests/demo-datos.js). La ubicación es la del
// teléfono de la jefa de salida: el grupo camina con ella.
import { readFileSync } from 'node:fs';
import apiAdmin from '../api/admin.js';
import apiEquipo from '../api/equipo.js';
import apiFamilia from '../api/familia.js';
import { diaSemana, fechaDe, horaDe, instanteDe, sumarDias } from '../assets/js/comun/fechas.js';
import { ahora, fijarReloj } from '../lib/reloj.js';
import { CLAVE_ADMIN, pedir } from './ayuda.js';
import {
  ADMINISTRA,
  EQUIPO,
  ERP,
  INVENTARIO,
  TRIZADO,
  caminata,
  clasesDe,
  familias,
  fingirServicios,
  fono,
  planilla,
  respuestasDe
} from './demo-datos.js';
import { HORAS_CERRO, firmaEjemplo } from './ejemplos-documentos.js';

// Momento → hora en que queda el reloj y qué se está mostrando. «dia»: cuántos días después del cerro.
export const MOMENTOS = {
  antes: { hora: '08:02', texto: 'Antes de partir: nadie ha llegado y el checklist está en cero' },
  checklist: { hora: '08:45', texto: 'Checklist a medias: 8 de 12, y falta firmar una ficha' },
  ruta: { hora: '10:18', texto: 'Subiendo al cerro, con ubicación en vivo' },
  'sin-senal': { hora: '10:54', texto: 'Subiendo, sin ubicación nueva hace 23 minutos' },
  cumbre: { hora: '11:26', texto: 'En la cumbre, con un incidente leve a medio registrar' },
  bajada: { hora: '12:20', texto: 'Bajando, con una pregunta por responder' },
  cierre: { hora: '16:20', texto: 'Entrega de los niños: faltan dos por retirar' },
  cerrada: { hora: '16:45', texto: 'Jornada cerrada y firmada' },
  suspendida: { hora: '09:45', texto: 'No salieron por tormenta eléctrica: jornada en el muro' },
  muro: { hora: '10:40', dia: 1, texto: 'Jueves en el muro; el cerro fue ayer' },
  terminada: { hora: '10:00', dia: 3, texto: 'Sábado: la semana 2 ya terminó' }
};

const FOTO = `data:image/jpeg;base64,${readFileSync(new URL('./foto-demo.jpg', import.meta.url), 'base64')}`;
const AUSENTE = { agustin: 'Avisó que no viene' };

const minutosDespues = (hora, minutos) => {
  const total = Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3)) + minutos;
  return [Math.floor(total / 60), total % 60].map(n => String(n).padStart(2, '0')).join(':');
};

// momento: uno de MOMENTOS. memoria: la base, para cargarla sin esperas. miercoles: otra fecha para el
// día de cerro, para pruebas que no dependan del calendario.
export async function sembrar({ momento = 'ruta', memoria, miercoles } = {}) {
  if (!Object.hasOwn(MOMENTOS, momento))
    throw Error(`Ese momento no existe. Elige uno: ${Object.keys(MOMENTOS).join(', ')}.`);
  const { hora, dia = 0, texto } = MOMENTOS[momento];
  // El calendario de Chile manda, también si el computador está en otro país.
  const hoy = fechaDe(new Date());
  const cerro = miercoles || sumarDias(hoy, -((diaSemana(hoy) + 4) % 7));
  if (diaSemana(cerro) !== 3) throw Error('El día de cerro tiene que ser un miércoles.');
  const lunes = Object.fromEntries([1, 2, 3, 4, 5].map(n => [n, sumarDias(cerro, n * 7 - 16)]));

  memoria?.apurar(true);
  const d = crearDemo({ cerro, lunes });
  await d.preparar();
  await d.semana1();
  await d.semana2({ momento, hasta: dia ? '24:00' : hora });

  // El reloj sigue corriendo desde el momento elegido.
  const fecha = sumarDias(cerro, dia);
  d.alas(fecha, hora);
  await d.entrarAdmin();
  memoria?.apurar(false);
  const desfase = Date.parse(instanteDe(fecha, hora)) - Date.now();
  fijarReloj(() => Date.now() + desfase);
  return {
    momento,
    texto,
    fecha,
    hora,
    desfase, // milisegundos entre el reloj de la demostración y el de verdad
    semanas: d.semanas, // { 1: { id, enlace, desde }, … 4 }
    personas: d.personas, // { camila: { tid, nombre, rut, clave, telefono }, … }
    ninos: d.ninos[2], // { martina: { nid, nombre, rut, adultos: [{ nombre, rut }] }, … }
    ninosAntes: d.ninos[1],
    cookies: d.cookies, // admin, camila, pedro, nicolas y las familias: 'martina-2'
    claveAdmin: CLAVE_ADMIN,
    seguir: ['ruta', 'cumbre', 'bajada'].includes(momento) ? d.seguir : null
  };
}

function crearDemo({ cerro, lunes }) {
  const cookies = {};
  const personas = {};
  const semanas = {};
  const ninos = { 1: {}, 2: {} };
  let instante = 0;
  const items = [];
  const fotos = {}; // las de cada día, para su registro
  let pedidos = 0;
  let caminar = null; // manda los puntos del teléfono de Camila hasta una hora

  const alas = (fecha, hora) => {
    instante = Date.parse(instanteDe(fecha, hora));
  };
  fijarReloj(() => instante);
  fingirServicios({ lunes });

  // ---- Pedidos ----

  async function hacer(api, quien, cuerpo) {
    pedidos++;
    const r = await pedir(api, {
      cuerpo: { op: `demo-${String(pedidos).padStart(12, '0')}`, ...cuerpo },
      cookie: cookies[quien],
      // Cada uno desde su propia conexión, como en la vida real.
      ip: `10.9.${(pedidos >> 7) % 250}.${(pedidos % 128) + 1}`
    });
    if (r.estado !== 200)
      throw Error(
        `Demostración, «${cuerpo.accion}» de ${quien} el ${fechaDe(ahora())} a las ` +
          `${horaDe(ahora())}: ${r.estado} ${JSON.stringify(r.cuerpo)}`
      );
    return { ...r.cuerpo, cookies: r.cookies };
  }
  // La sesión de administración dura 12 horas: cada día vuelve a entrar.
  let entro = -Infinity;
  async function entrarAdmin() {
    if (instante - entro < 10 * 3600_000) return;
    const cuerpo = { accion: 'entrar', nombre: ADMINISTRA, clave: CLAVE_ADMIN };
    cookies.admin = (await hacer(apiAdmin, 'admin', cuerpo)).cookies.cc_admin;
    entro = instante;
  }
  async function admin(accion, datos) {
    await entrarAdmin();
    return hacer(apiAdmin, 'admin', { accion, ...datos });
  }
  const guia = (quien, accion, datos) => hacer(apiEquipo, quien, { accion, ...datos });
  const casa = (f, accion, datos) =>
    hacer(apiFamilia, `${f.clave}-${f.semana}`, { accion, s: semanas[f.semana].enlace, ...datos });
  const incidentesDe = async n => {
    await entrarAdmin();
    const query = { ver: 'documentos', id: semanas[n].id };
    return (await pedir(apiAdmin, { query, cookie: cookies.admin })).cuerpo.incidentes;
  };
  const firma = nombre => firmaEjemplo(nombre.length);

  // ---- Lo que hace administración antes de partir ----

  async function preparar() {
    alas(sumarDias(lunes[1], -7), '09:00');
    await admin('guardar-ajustes', {
      seccion: 'contactos',
      datos: {
        base: { nombre: 'Base Muro Mall Sport', telefono: fono(100), radio: 'Canal 3' },
        whatsapp: fono(101),
        correoResguardo: 'documentos@example.com',
        telefonos: []
      }
    });
    await admin('guardar-ajustes', { seccion: 'erp', datos: ERP });

    for (const [clave, { clave: secreta, ...p }] of Object.entries(EQUIPO)) {
      const { tid } = await admin('guardar-persona', { ...p, correo: `${clave}@example.com` });
      const { codigo } = await admin('invitar-persona', { tid });
      personas[clave] = { tid, ...p, clave: secreta || null, codigo };
      if (!secreta) continue;
      const r = await guia(clave, 'entrar', { rut: p.rut, codigo, clave: secreta });
      cookies[clave] = r.cookies.cc_equipo;
    }
    for (const [clave, tipo, dias] of [
      ['camila', 'WFR', 23],
      ['camila', 'Primeros auxilios', 400],
      ['pedro', 'Primeros auxilios', 210],
      ['nicolas', 'Primeros auxilios', 320],
      ['sofia', 'Primeros auxilios', 90]
    ])
      await admin('guardar-certificado', {
        tid: personas[clave].tid,
        tipo,
        vence: sumarDias(cerro, dias)
      });

    for (const item of INVENTARIO) {
      const { ids } = await admin('guardar-item', {
        item: { ...item, ingreso: `${item.fabricado}-11-15`, ubicacion: 'Bodega' }
      });
      items.push(...ids);
    }

    for (const n of [1, 2, 3, 4]) {
      const r = await admin('crear-semana', {
        desde: lunes[n],
        numero: n,
        ...(n === 3 && { clases: clasesDe(3) })
      });
      semanas[n] = { id: r.id, enlace: r.enlace, desde: lunes[n] };
    }
    for (const n of [1, 2])
      for (let i = 0; i < 5; i++) await asignar(n, i, i === 3 ? 'pedro' : 'camila');
    // A la semana 3 le falta el equipo del miércoles, y a la 4 todo: así se ve qué hay que completar.
    for (const i of [0, 1, 3, 4]) await asignar(3, i, 'camila');

    const listas = familias(lunes);
    for (const n of [1, 2])
      for (const f of Object.values(listas[n])) {
        const { nid } = await admin('guardar-nino', {
          id: semanas[n].id,
          nino: {
            nombre: f.nombre,
            rut: f.rut,
            nacimiento: f.nacimiento,
            apoderados: f.adultos
          }
        });
        ninos[n][f.clave] = { ...f, nid, semana: n };
      }
    await admin('sacra-actualizar', { id: semanas[3].id });
    await admin('importar-lista', {
      id: semanas[4].id,
      texto: planilla(lunes[4]),
      confirmar: true
    });
  }

  const FUNCIONES = { camila: ['comunicaciones'], pedro: ['auxilios'], nicolas: ['equipos'] };
  const asignar = (n, i, jefe) =>
    admin('guardar-dia', {
      id: semanas[n].id,
      fecha: sumarDias(lunes[n], i),
      dia: {
        ...(i === 2 && HORAS_CERRO),
        equipo: Object.entries(FUNCIONES).map(([clave, funciones]) => ({
          id: personas[clave].tid,
          rol: clave === jefe ? 'jefe' : 'asistente',
          funciones
        }))
      }
    });

  // ---- Fichas ----

  // hasta: el último paso que alcanza a llenar; 4 es la firma.
  async function llenarFicha(f, hasta = 4) {
    const { cookies: c } = await casa(f, 'entrar', { rut: f.adultos[0].rut });
    cookies[`${f.clave}-${f.semana}`] = c.cc_familia;
    const [{ nombre, relacion, telefono }] = f.adultos;
    const respuesta = detalle => ({ si: Boolean(detalle), texto: detalle || '' });
    const pasos = [
      {
        nombre: f.nombre,
        rut: f.rut,
        nacionalidad: 'Chilena',
        nacimiento: f.nacimiento,
        telefono,
        correo: `${f.clave}@example.com`,
        direccion: 'Calle Inventada 123, Las Condes',
        experiencia: f.experiencia || 'intermedia',
        emergencia: { nombre, relacion, telefono }
      },
      {
        alergia: respuesta(f.alergia),
        condicion: respuesta(f.condicion),
        medicamento: respuesta(f.medicamento),
        lesion: respuesta(),
        alimentacion: f.alimentacion || '',
        otros: ''
      },
      { autorizados: f.adultos }
    ];
    for (const [i, datos] of pasos.slice(0, hasta).entries())
      await casa(f, 'ficha', { nid: f.nid, paso: i + 1, datos });
    if (hasta > 3) await firmarFicha(f);
  }
  async function firmarFicha(f) {
    await casa(f, 'firmar-ficha', {
      nid: f.nid,
      riesgos: {
        acepta: true,
        ubicacion: true,
        fotos: f.fotos !== false,
        apoderado: f.adultos[0].nombre,
        apoderadoRut: f.adultos[0].rut
      },
      firma: firma(f.adultos[0].nombre)
    });
    f.firmada = true;
  }

  // ---- Lo que se repite todos los días ----

  // Los que no tienen hora propia van uno por minuto desde «desde», en el orden de la lista.
  const enOrden = (n, desde, horas, fuera = []) =>
    Object.values(ninos[n])
      .filter(f => !fuera.includes(f.clave))
      .map((f, i) => ({ f, hora: horas[f.clave] || minutosDespues(desde, i) }))
      .sort((x, y) => x.hora.localeCompare(y.hora));

  async function recibir(
    n,
    fecha,
    { desde = '08:40', cierra = '09:04', horas = {}, ausentes = {} }
  ) {
    for (const { f, hora } of enOrden(n, desde, horas)) {
      alas(fecha, hora);
      const motivo = ausentes[f.clave];
      await guia('pedro', 'asistencia', {
        nid: f.nid,
        estado: motivo ? 'ausente' : 'presente',
        ...(motivo && { motivo })
      });
    }
    alas(fecha, cierra);
    await guia('pedro', 'cerrar-asistencia');
  }

  async function entregar(n, fecha, { horas = {}, fuera = [], con = {} } = {}) {
    for (const { f, hora } of enOrden(n, '16:10', horas, fuera)) {
      alas(fecha, hora);
      const [adulto] = f.adultos;
      await guia('pedro', 'entregar', {
        nid: f.nid,
        ...(f.firmada
          ? { a: con[f.clave] || 'a1' }
          : // Sin ficha firmada no hay nadie autorizado: se llama antes de entregarlo.
            { a: adulto, otra: { llamadoA: adulto.nombre, autorizadoPor: adulto.nombre } })
      });
    }
  }

  async function cerrar(fecha, notas, jefe = 'camila') {
    alas(fecha, '16:36');
    await guia(jefe, 'cerrar-dia', {
      notas,
      material: 'Volvió completo y quedó en bodega.',
      fotos: fotos[fecha] || [],
      firma: firma(personas[jefe].nombre)
    });
    // Los del miércoles de la semana 2 quedan por enviar, para que se vea el pendiente.
    if (fecha === cerro) return;
    alas(fecha, '16:42');
    await guia(jefe, 'resguardo');
  }

  async function mensaje(quien, dice, conFoto) {
    if (!conFoto) return guia(quien, 'mensaje', { texto: dice });
    const { fid } = await guia(quien, 'foto', { datos: FOTO });
    (fotos[fechaDe(ahora())] ??= []).push(fid);
    return guia(quien, 'mensaje', { texto: dice, foto: fid });
  }

  async function diaDeMuro(n, i, { jefe, ausentes = {}, dice, conFoto } = {}) {
    const fecha = sumarDias(lunes[n], i);
    await recibir(n, fecha, { ausentes });
    alas(fecha, '11:10');
    await mensaje('nicolas', dice, conFoto);
    await entregar(n, fecha, { fuera: Object.keys(ausentes) });
    await cerrar(fecha, 'Buen día en el muro. Todos escalaron.', jefe);
  }

  // ---- Checklist y salida ----

  const PUNTOS = ['botiquin', 'comunicaciones', 'agua', 'sol', 'ropa', 'ruta', 'charla', 'conteo'];
  async function checklist(fecha, desde, puntos = PUNTOS) {
    for (const [i, clave] of puntos.entries()) {
      alas(fecha, minutosDespues(desde, i));
      await guia(clave === 'botiquin' ? 'pedro' : 'camila', 'punto', {
        clave,
        ok: true,
        ...(clave === 'comunicaciones' && { nota: 'Radio 2 con batería a la mitad' })
      });
    }
  }

  function repartir(n, fuera = []) {
    const van = enOrden(n, '00:00', {}, fuera).map(({ f }) => f.nid);
    const grupo = (clave, lugar, desde, hasta) => ({
      guia: personas[clave].tid,
      nombre: `Grupo ${personas[clave].nombre.split(' ')[0]}`,
      lugar,
      ninos: van.slice(desde, hasta)
    });
    return guia('camila', 'grupos', {
      grupos: [
        grupo('camila', 'puntero', 0, 5),
        grupo('nicolas', 'centro', 5, 9),
        grupo('pedro', 'cola', 9)
      ]
    });
  }

  const decidir = (sale, motivo) =>
    guia('camila', 'decidir', {
      sale,
      condiciones: { sendero: true },
      motivo,
      firma: firma('Camila Rivas')
    });
  const hito = (cual, mas) => guia('camila', 'ruta', { hito: cual, ...mas });

  // La caminata de ida y vuelta, hasta la hora en que se detiene. senal: última hora con señal.
  // pasos: lo que pasa además, { '12:09': función }.
  async function caminarAlCerro(
    n,
    fecha,
    { hasta = '24:00', senal = '24:00', cada = 30, van, pasos }
  ) {
    const camino = caminata(fecha);
    let proximo = camino.inicio;
    caminar = async tope => {
      while (proximo <= tope) {
        const puntos = [];
        for (; proximo <= tope && puntos.length < 200; proximo += cada * 1000)
          puntos.push(camino.punto(proximo));
        await guia('camila', 'gps', { puntos });
      }
    };
    const conteo = () => guia('nicolas', 'conteo', { n: van });
    const agua = () => guia('camila', 'evento', { tipo: 'agua' });
    const todos = [
      ['09:02', () => hito('salida')],
      ['09:02', () => guia('camila', 'transmitir', { activo: true })],
      ['09:30', agua],
      ['09:32', conteo],
      ['10:00', agua],
      ['10:05', conteo],
      ['10:34', agua],
      ['10:36', conteo],
      ['11:05', () => hito('cumbre')],
      ['11:07', conteo],
      [
        '11:09',
        () => mensaje('camila', 'Llegamos a la cumbre. Todos muy bien, comiendo la colación.', true)
      ],
      ['12:04', () => hito('bajada', { eta: '13:00' })],
      ['12:05', conteo],
      ['12:33', agua],
      ['12:35', conteo],
      ['13:04', () => hito('llegada')],
      ['13:06', conteo],
      ...Object.entries(pasos)
    ].sort(([x], [y]) => x.localeCompare(y));
    for (const [hora, paso] of todos) {
      if (hora > hasta) break;
      alas(fecha, hora);
      if (hora > '09:02' && hora <= senal && hora <= '13:04') await caminar(instante);
      await paso();
    }
    if (hasta > '13:04') return;
    const ultima = hasta < senal ? hasta : senal;
    alas(fecha, ultima);
    await caminar(instante);
    alas(fecha, hasta);
  }

  const rasmillon = f => ({
    personas: [{ id: f.nid, nombre: f.nombre, rol: 'nino' }],
    descripcion: `${f.nombre.split(' ')[0]} resbaló en una piedra suelta cerca de la cumbre y se raspó la rodilla.`,
    accion: 'Se limpió la herida, se cubrió con un parche y siguió caminando.',
    gravedad: 'leve',
    danos: 'Rasmillón en la rodilla derecha',
    causas: 'Piedra suelta en el sendero'
  });
  const firmarIncidente = (f, mas) =>
    guia('camila', 'incidente', {
      titulo: 'Rasmillón en la rodilla',
      ...mas,
      datos: {
        ...rasmillon(f),
        correctivas: 'Recordar el paso corto antes del último tramo',
        correctivasResponsable: 'Camila Rivas',
        correctivasFecha: sumarDias(fechaDe(ahora()), 7)
      },
      firmar: true,
      firma: firma('Camila Rivas')
    });

  // El viernes es en el sector Jurassic: hay salida, pero no cumbre ni ubicación en vivo.
  async function jurassic(n) {
    const fecha = sumarDias(lunes[n], 4);
    await recibir(n, fecha, { desde: '07:58', cierra: '08:14' });
    await guia('camila', 'tiempo');
    await checklist(fecha, '08:15');
    alas(fecha, '08:26');
    await repartir(n);
    await decidir(true);
    for (const [hora, cual] of [
      ['08:35', 'salida'],
      ['09:34', 'cumbre'],
      ['13:31', 'bajada'],
      ['14:28', 'llegada']
    ]) {
      alas(fecha, hora);
      await hito(cual);
      await guia('nicolas', 'conteo', { n: Object.keys(ninos[n]).length });
    }
    await entregar(n, fecha);
    await cerrar(fecha, 'Escalada en roca con todos los grupos.');
  }

  // Primero el casco trizado, para que se vea en cuarentena. cuantos: los que alcanzan a revisar.
  async function revisarEquipamiento(cuantos = items.length) {
    const trizado = items[TRIZADO - 1];
    const orden = [trizado, ...items.filter(id => id !== trizado)];
    for (const item of orden.slice(0, cuantos)) {
      const malo = item === trizado;
      await guia('nicolas', 'equipo-item', {
        item,
        estado: malo ? 'cuarentena' : 'aprobado',
        ...(malo && { nota: 'Visera trizada, no usar' })
      });
    }
  }

  // ---- Semana 1: completa, con todo firmado ----

  async function semana1() {
    alas(sumarDias(lunes[1], -4), '20:15');
    for (const f of Object.values(ninos[1])) await llenarFicha(f);
    alas(lunes[1], '07:50');
    await admin('activar-semana', { id: semanas[1].id, confirmar: true });
    await revisarEquipamiento();
    await guia('nicolas', 'equipo-firmar', { firma: firma('Nicolás Ortiz') });

    await diaDeMuro(1, 0, { dice: 'Primer día: hoy aprendimos a amarrarnos y a asegurar.' });
    await diaDeMuro(1, 1, {
      ausentes: { gaspar: 'Está resfriado' },
      dice: 'Mañana es el cerro: agua, gorro y zapatos cómodos.'
    });

    const miercoles = sumarDias(lunes[1], 2);
    const { martina, vicente } = ninos[1];
    await recibir(1, miercoles, { desde: '08:06', cierra: '08:31' });
    await guia('camila', 'tiempo');
    await checklist(miercoles, '08:34');
    alas(miercoles, '08:50');
    await repartir(1);
    await decidir(true);
    await caminarAlCerro(1, miercoles, {
      cada: 120,
      van: 14,
      pasos: {
        '11:22': () => firmarIncidente(vicente),
        '11:40': () =>
          casa(martina, 'preguntar', {
            nid: martina.nid,
            texto: '¿Alcanzaron a comer antes de bajar?'
          }),
        '11:44': () =>
          guia('camila', 'responder', {
            nid: martina.nid,
            texto: 'Sí, comieron todos en la cumbre y queda agua de sobra.'
          })
      }
    });
    await entregar(1, miercoles);
    await cerrar(miercoles, 'Buen ritmo de subida. Un rasmillón leve, curado en el lugar.');
    // Administración llama a la familia y recién después le comparte el registro.
    alas(miercoles, '17:05');
    const [{ id: iid }] = await incidentesDe(1);
    const { nid } = vicente;
    await admin('familia-avisada', { iid, nid, a: 'Sergio Lagos', nota: 'Lo revisa en la casa.' });
    await admin('compartir-incidente', { iid, nid, confirmar: true });

    await diaDeMuro(1, 3, {
      jefe: 'pedro',
      dice: 'Hoy tocó juegos de equilibrio y rutas de colores.',
      conFoto: true
    });
    await jurassic(1);
    alas(sumarDias(lunes[1], 4), '18:30');
    const { intento, set } = await guia('camila', 'evaluacion-empezar', { set: 1 });
    await guia('camila', 'evaluacion-enviar', {
      intento,
      respuestas: respuestasDe(set, { malas: 1 }),
      firma: firma('Camila Rivas')
    });
  }

  // ---- Semana 2: la activa ----

  async function semana2({ momento, hasta }) {
    alas(sumarDias(lunes[1], 5), '11:00');
    await admin('activar-semana', {
      id: semanas[2].id,
      confirmar: true,
      terminarAnterior: true
    });
    alas(sumarDias(lunes[2], -1), '19:30');
    for (const f of Object.values(ninos[2])) await llenarFicha(f, f.clave === 'joaquin' ? 2 : 4);

    alas(lunes[2], '07:55');
    await revisarEquipamiento(21);
    await diaDeMuro(2, 0, {
      ausentes: AUSENTE,
      dice: 'Partimos la semana 2 con juegos en el muro bajo.'
    });
    await diaDeMuro(2, 1, {
      ausentes: AUSENTE,
      dice: 'Mañana es el cerro: agua, gorro y zapatos cómodos.',
      conFoto: true
    });

    await miercolesDeCerro(momento, hasta);
    if (momento === 'muro') await juevesEnElMuro();
    if (momento === 'terminada') {
      await diaDeMuro(2, 3, {
        jefe: 'pedro',
        ausentes: AUSENTE,
        dice: 'Mañana es la última salida: nos vemos a las 8:00.'
      });
      await jurassic(2); // Agustín alcanzó a ir a la roca.
      const { id: iid } = (await incidentesDe(2)).find(i => i.estado === 'abierto');
      alas(sumarDias(lunes[2], 4), '17:10');
      await firmarIncidente(ninos[2].vicente, { iid });
      alas(sumarDias(lunes[2], 5), '09:30');
      await admin('terminar-semana', { id: semanas[2].id });
    }
  }

  async function miercolesDeCerro(momento, hasta) {
    const { joaquin, martina, amanda, vicente } = ninos[2];
    if (momento === 'antes') return;
    await recibir(2, cerro, {
      desde: '08:07',
      cierra: '08:31',
      horas: { martina: '08:06', emilia: '08:11', agustin: '08:28' },
      ausentes: AUSENTE
    });
    if (momento === 'suspendida') return quedarseEnElMuro();
    await guia('camila', 'tiempo');
    await checklist(cerro, '08:34', PUNTOS.slice(0, 5));
    alas(cerro, '08:41');
    await repartir(2, ['agustin']);
    if (momento === 'checklist') return;

    alas(cerro, '08:47');
    const { nid, adultos } = joaquin;
    await casa(joaquin, 'ficha', { nid, paso: 3, datos: { autorizados: adultos } });
    await firmarFicha(joaquin);
    await checklist(cerro, '08:49', PUNTOS.slice(5));
    alas(cerro, '08:52');
    await decidir(true);
    await caminarAlCerro(2, cerro, {
      hasta,
      ...(momento === 'sin-senal' && { senal: '10:31' }),
      van: 13,
      pasos: {
        '11:22': () =>
          guia('camila', 'incidente', {
            titulo: 'Rasmillón en la rodilla',
            datos: rasmillon(vicente)
          }),
        '12:09': () =>
          casa(martina, 'preguntar', {
            nid: martina.nid,
            texto: '¿Martina tomó suficiente agua?'
          }),
        '12:14': () =>
          casa(amanda, 'preguntar', {
            nid: amanda.nid,
            texto: 'Hoy la retira su abuela, ¿la tienen anotada?'
          }),
        '12:18': () =>
          admin('responder', {
            nid: martina.nid,
            texto: 'Sí, han hecho 3 pausas y rellenaron botellas en la cumbre.'
          }),
        '12:40': () =>
          admin('responder', {
            nid: amanda.nid,
            texto: 'Sí, Teresa está entre las personas autorizadas.'
          }),
        '12:52': async () => {
          const [{ id: iid }] = await incidentesDe(2);
          await admin('familia-avisada', { iid, nid: vicente.nid, a: vicente.adultos[0].nombre });
        }
      }
    });
    if (hasta < '16:00') return;
    await entregar(2, cerro, {
      horas: { josefa: '16:07', amanda: '16:08', lucas: '16:10', emilia: '16:22', tomas: '16:24' },
      con: { josefa: 'a2', amanda: 'a2' },
      fuera: ['agustin', ...(momento === 'cierre' ? ['emilia', 'tomas'] : [])]
    });
    if (momento !== 'cierre') await cerrar(cerro, 'Buen ritmo de subida. Cuatro pausas de agua.');
  }

  async function quedarseEnElMuro() {
    alas(cerro, '08:36');
    const manual = { temp: 14, viento: 38, lluvia: 2, tormenta: true, max: 17 };
    await guia('camila', 'tiempo', { manual });
    alas(cerro, '08:40');
    await decidir(false, 'Tormenta eléctrica en la precordillera');
    alas(cerro, '09:10');
    await guia('nicolas', 'evento', { tipo: 'programa', texto: 'Boulder en equipos' });
    alas(cerro, '09:32');
    await mensaje('nicolas', 'Ya estamos escalando en el muro, bajo techo.');
  }

  async function juevesEnElMuro() {
    const jueves = sumarDias(cerro, 1);
    await recibir(2, jueves, { ausentes: AUSENTE });
    alas(jueves, '10:20');
    await guia('nicolas', 'evento', { tipo: 'programa', texto: 'Juegos de equilibrio' });
  }

  // Los puntos que faltan hasta ahora: el teléfono de Camila sigue caminando mientras se mira la app. Si
  // alguien entra como Camila y comparte su ubicación, se deja de fingir.
  let ultimoFingido = 0;
  async function seguir() {
    const { cuerpo } = await pedir(apiEquipo, { query: { ver: 'estado' }, cookie: cookies.pedro });
    const ultimo = Date.parse(cuerpo.vivo?.ultimo?.t);
    if (ultimoFingido && ultimo !== ultimoFingido) throw Error('Otro teléfono tomó la ubicación.');
    await caminar(ahora().getTime());
    ultimoFingido = Date.parse(
      (await pedir(apiEquipo, { query: { ver: 'estado' }, cookie: cookies.pedro })).cuerpo.vivo
        ?.ultimo?.t
    );
  }

  return {
    alas,
    cookies,
    personas,
    semanas,
    ninos,
    preparar,
    semana1,
    semana2,
    entrarAdmin,
    seguir
  };
}
