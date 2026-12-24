// El equipo de instructores para administración (ver=equipo): quién puede entrar, qué días trabaja y
// cómo van sus certificados y su evaluación.
import { fechaCorta } from '../assets/js/comun/fechas.js';
import { cuantos, enLista, iniciales } from '../assets/js/comun/semana.js';
import { equipoAlDia } from './admin-documentos.js';
import { leerListas } from './almacen.js';
import { mejorEvaluacion } from './evaluaciones.js';
import { AppError } from './http.js';
import {
  diasAsignado,
  exigirPersona,
  guardarPersona,
  invitar,
  leerPersonas,
  nombresCortos,
  personaParaAdmin,
  restablecerClave,
  textoInvitacion
} from './personas.js';
import { k } from './redis.js';
import { hoyChile } from './reloj.js';
import { semanaActiva } from './semanas.js';

export async function verEquipo() {
  const [personas, semana] = await Promise.all([leerPersonas(), semanaActiva()]);
  const intentos = await leerListas(personas.map(p => [k('evaluaciones', p.id), -50]));
  const cortos = nombresCortos(personas);
  return {
    semana: semana && { id: semana.id, nombre: semana.nombre },
    personas: personas.map((p, i) => ({
      ...personaParaAdmin(p),
      corto: cortos[p.id],
      iniciales: iniciales(p.nombre),
      dias: semana ? diasAsignado(semana, p.id) : [],
      evaluacion: mejorEvaluacion(intentos[i].elementos)
    })),
    certificados: equipoAlDia(personas)
  };
}

// Guarda a una persona. Desactivar a alguien que tiene días asignados desde hoy pide confirmar: esos
// días quedan sin él o sin ella y hay que buscar reemplazo.
export async function guardar({ confirmar, ...datos }, actor, { op } = {}) {
  if (datos.tid && datos.activo === false && confirmar !== true) {
    const persona = await exigirPersona(datos.tid);
    const semana = await semanaActiva();
    const dias = diasAsignado(semana, datos.tid).filter(f => f >= hoyChile());
    if (persona.activo && dias.length)
      throw Object.assign(
        new AppError(
          409,
          `${persona.nombre} tiene ${cuantos(dias.length, 'día asignado', 'días asignados')} en la ${semana.nombre}: ${enLista(dias.map(f => fechaCorta(f).toLowerCase()))}. Si deja el equipo, no podrá entrar y tendrás que asignar a otra persona.`,
          'confirmar'
        ),
        { datos: { dias } }
      );
  }
  return guardarPersona(datos, actor, { op });
}

// Una invitación o una clave nueva, con el mensaje listo para mandar. El código se muestra una sola
// vez: en la base queda solo su huella. → { ok, codigo, vence, enlace, texto, telefono }
export async function darAcceso(tid, { nueva }, actor, origen) {
  const persona = await exigirPersona(tid);
  const { codigo, vence } = await (nueva ? invitar : restablecerClave)(tid, actor);
  // Después del # no viaja al servidor ni queda en los registros.
  const enlace = `${origen}/equipo#/entrar?codigo=${codigo}`;
  return {
    ok: true,
    codigo,
    vence,
    enlace,
    texto: textoInvitacion(persona, codigo, enlace),
    telefono: persona.telefono
  };
}
