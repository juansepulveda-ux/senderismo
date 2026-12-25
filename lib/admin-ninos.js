// Los niños de una semana para administración (ver=ninos): sus datos, cómo va su ficha, con qué RUT
// entra cada familia y si ya entró.
import {
  cuantos,
  diasDe,
  enLista,
  iniciales,
  jefeDe,
  nombreCorto,
  nombrePila
} from '../assets/js/comun/semana.js';
import { recordatorio } from './admin-semanas.js';
import { cambiar, leerVarios } from './almacen.js';
import { auditar, exigirActor } from './auditoria.js';
import { enlacesPersonales } from './enlace-personal.js';
import { fichaParaEquipo, leerFichas, resumenFicha } from './fichas.js';
import {
  CUPO_HABITUAL,
  alertasDeFicha,
  contarFamilias,
  edadNino,
  ninoEn,
  ninosDe,
  posiblesRepetidos,
  sinHuellas,
  tieneRut
} from './ninos.js';
import { k } from './redis.js';
import { ahora } from './reloj.js';
import { exigirSemana } from './semanas.js';

// Con qué RUT se puede entrar a ver a un niño. Sin ninguno, su familia registra el suyo con
// el enlace personal.
const accesosNino = nino => [
  ...(nino.rut ? [`RUT de ${nombrePila(nino.nombre)}`] : []),
  ...nino.apoderados
    .filter(a => a.rut)
    .map(
      a => `RUT de ${nombreCorto(a.nombre)}${a.relacion ? ` (${a.relacion.toLowerCase()})` : ''}`
    ),
  ...(nino.propio && !tieneRut(nino) ? ['RUT que registró su familia'] : [])
];

// Una familia que llenó algo de la ficha o escribió, entró aunque no haya quedado anotado.
const seNota = (ficha, hilo) =>
  resumenFicha(ficha).estado !== 'pendiente' || Boolean(hilo?.de) || hilo?.leidoFamilia > 0;

export async function verNinos(sid, origen) {
  const semana = await exigirSemana(sid);
  const [doc, hilos, entradas, envios] = await leerVarios([
    k('ninos', sid),
    k('hilos', sid),
    k('entradas', sid),
    k('envios', sid)
  ]);
  const enlace = await enlacesPersonales(semana, origen);
  const ninos = ninosDe(doc);
  const fichas = ninos.length
    ? await leerFichas(
        sid,
        ninos.map(n => n.id)
      )
    : {};
  const lista = ninos.map(n => {
    const ficha = fichas[n.id];
    const resumen = resumenFicha(ficha);
    const entrada = entradas?.[n.id] || null;
    const accesos = accesosNino(n);
    const { fotos, autorizados, porConfirmar } = fichaParaEquipo(ficha, n);
    const entro = Boolean(entrada) || seNota(ficha, hilos?.[n.id]);
    return {
      ...sinHuellas(n),
      corto: nombreCorto(n.nombre),
      iniciales: iniciales(n.nombre),
      edad: edadNino(n, semana.desde),
      ficha: resumen,
      alertas: alertasDeFicha(ficha),
      fotos,
      autorizados,
      porConfirmar: n.activo ? porConfirmar : null,
      acceso: {
        puede: n.activo && accesos.length > 0,
        con: accesos,
        entro,
        ultima: entrada?.ultima || null
      },
      recordatorio: n.activo
        ? recordatorio({
            nino: n,
            semana,
            enlace: enlace(n.id),
            entro,
            firmada: resumen.estado === 'firmada'
          })
        : null,
      enviado: envios?.[n.id] || null
    };
  });
  const activos = lista.filter(n => n.activo);
  const con = estado => activos.filter(n => n.ficha.estado === estado).length;
  return {
    semana: { id: semana.id, nombre: semana.nombre, desde: semana.desde, hasta: semana.hasta },
    ninos: lista,
    resumen: {
      total: activos.length,
      retirados: lista.length - activos.length,
      familias: contarFamilias(ninos),
      fichas: {
        firmadas: con('firmada'),
        borrador: con('borrador'),
        pendientes: con('pendiente')
      },
      sinEntrar: activos.filter(n => !n.acceso.entro).length,
      sinAcceso: activos.filter(n => !n.acceso.puede).length,
      faltanEnSacra: activos.filter(n => n.faltaEnSacra).length
    },
    // La ficha lleva al jefe del primer día de cerro como guía responsable.
    sinGuia: !diasDe(semana).some(d => d.tipo === 'cerro' && jefeDe(d)),
    avisos: avisosDe(activos, posiblesRepetidos(ninos)),
    repetidos: posiblesRepetidos(ninos)
  };
}

// Quién ya recibió su enlace para firmar. Lo marca administración al abrir WhatsApp o copiarlo.
export async function anotarEnvio(sid, nid, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  await exigirSemana(sid);
  return cambiar(
    k('envios', sid),
    async (envios, ctx) => {
      ninoEn(await ctx.leer(k('ninos', sid)), nid);
      envios[nid] = ahora().toISOString();
      auditar(ctx, actor, 'anotar-envio', { sid, nid });
    },
    { crear: {}, op }
  );
}

// Lo que conviene revisar de la lista, en frases listas para mostrar.
function avisosDe(activos, repetidos) {
  const avisos = [];
  const nombres = lista =>
    lista.length > 3
      ? `${lista
          .slice(0, 3)
          .map(n => n.corto)
          .join(', ')} y ${lista.length - 3} más`
      : enLista(lista.map(n => n.corto));
  const sin = activos.filter(n => !n.acceso.puede);
  if (sin.length)
    avisos.push(
      `${nombres(sin)}: no tenemos su RUT ni el de un apoderado. Su familia entra con el enlace personal y ahí registra el suyo.`
    );
  const ya = activos.filter(n => n.faltaEnSacra);
  if (ya.length)
    avisos.push(`${nombres(ya)}: ya no aparece en SACRA. Si no viene, retíralo de la semana.`);
  for (const [a] of repetidos)
    avisos.push(
      `Hay dos niños con el nombre ${activos.find(n => n.id === a)?.corto}. Revisa si es el mismo.`
    );
  if (activos.length > CUPO_HABITUAL)
    avisos.push(
      `Son ${cuantos(activos.length, 'niño', 'niños')}, más de los ${CUPO_HABITUAL} habituales.`
    );
  return avisos;
}
