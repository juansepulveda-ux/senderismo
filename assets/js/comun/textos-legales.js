// Textos que acepta y firma la familia. Cada documento firmado debe guardar el texto completo y la
// versión, para saber siempre qué se firmó. Si cambia una palabra, cambia la versión.
//   RIESGOS, PRIMEROS_AUXILIOS → palabra por palabra de la ficha oficial de chileclimbers.cl.
//   RESUMEN_RIESGOS, CASILLAS, PRIVACIDAD → propuestas para la app (ver docs/CONTENIDO.md).

export const VERSION_TEXTOS = '2027-1';

export const RIESGOS = {
  titulo: 'Aceptación informada de riesgos y condiciones',
  fuente: 'Ficha de Inscripción y Aceptación de Riesgos, sección Declaración',
  inicio:
    'Declaro que he recibido información suficiente sobre la actividad seleccionada, sus condiciones y requisitos, y que comprendo que se trata de una actividad con riesgos inherentes aun cuando existan medidas de seguridad.',
  puntos: [
    {
      clave: 'riesgos',
      titulo: 'Riesgos posibles (ejemplos)',
      texto:
        'resbalones, caídas, golpes, torceduras, cortes, fatiga, deshidratación, exposición a frío/calor, viento/lluvia y terreno irregular.'
    },
    {
      clave: 'condiciones',
      titulo: 'Condiciones mínimas',
      texto:
        'cumplir restricciones informadas (edad, condición física, salud), usar el equipamiento indicado y mantener conducta segura durante toda la actividad.'
    },
    {
      clave: 'instrucciones',
      titulo: 'Instrucciones del guía',
      texto:
        'seguir instrucciones, protocolos y señalética; entiendo que el prestador puede suspender o desvincular mi participación si mi conducta/condición pone en riesgo la seguridad.'
    },
    {
      clave: 'veracidad',
      titulo: 'Información veraz',
      texto:
        'declaro que los datos entregados (salud y contacto de emergencia) son completos y correctos.'
    },
    {
      clave: 'emergencias',
      titulo: 'Emergencias',
      texto:
        'autorizo primeros auxilios y coordinación de traslado a un centro de salud si es necesario. En lo no cubierto por seguros, asumo los costos que correspondan.'
    },
    {
      clave: 'menores',
      titulo: 'Menores de edad',
      texto:
        'si el participante es menor de 18 años, esta ficha debe ser firmada por su tutor legal.'
    }
  ],
  cierre:
    'Esta ficha incluye elementos clave de inscripción y aceptación del riesgo para turismo aventura: identificación, actividad y horario, lugar/trayecto, contacto de urgencia, experiencia, salud, guía responsable, seguro y firma.',
  aceptacion: 'Declaro que conozco y acepto los riesgos y que participaré voluntariamente.'
};

export const PRIMEROS_AUXILIOS = {
  titulo: 'Primeros auxilios y traslado',
  texto: RIESGOS.puntos.find(p => p.clave === 'emergencias').texto,
  fuente: RIESGOS.fuente
};

// Lo que se lee primero en la pantalla de firma, siempre con el texto completo a un toque.
export const RESUMEN_RIESGOS = [
  'Es una actividad con riesgos propios, aunque existan medidas de seguridad: resbalones, caídas, golpes, torceduras, cortes, fatiga, deshidratación, frío o calor, viento, lluvia y terreno irregular.',
  'Tu hijo o hija debe seguir las instrucciones de los guías. El equipo puede suspender la salida o su participación si hay riesgo.',
  'Autorizas primeros auxilios y su traslado a un centro de salud si hace falta. Lo que no cubra el seguro lo pagas tú.'
];

// `clave` es el campo de `riesgos` en la ficha (5.3 de la arquitectura).
export const CASILLAS_FIRMA = [
  {
    clave: 'acepta',
    texto: 'Conozco y acepto los riesgos, y los datos que entregué son correctos.',
    obligatoria: true
  },
  {
    clave: 'ubicacion',
    texto:
      'Entiendo que en los días de cerro las familias de la semana ven por dónde va el grupo, según el teléfono del jefe de salida. No se ubica a ningún niño.',
    obligatoria: true
  },
  {
    clave: 'fotos',
    texto: 'Autorizo fotos de mi hijo o hija en el chat de la semana.',
    obligatoria: false
  }
];

export const PRIVACIDAD = {
  titulo: 'Qué hacemos con tus datos',
  contacto: 'muromallsport@chileclimbers.cl',
  secciones: [
    {
      titulo: 'Qué datos guardamos',
      parrafos: [
        'De tu hijo o hija: nombre, RUT, fecha de nacimiento, nacionalidad, experiencia y los datos de salud que tú escribes en la ficha.',
        'De la familia: nombre, RUT, teléfono y correo de los apoderados, dirección, contacto de emergencia, personas autorizadas a retirar y tu firma.',
        'Si reservaste en la página web: lo que escribiste ahí y el documento que firmaste.',
        'Del campamento: asistencia, a qué hora y a quién se entregó, mensajes, fotos si las autorizas, y los documentos firmados del día.'
      ]
    },
    {
      titulo: 'La ubicación es de un instructor, no de los niños',
      parrafos: [
        'En los días de cerro transmite un solo teléfono: el del jefe de salida. Lo activa al partir, lo puede apagar y se corta solo al llegar. El grupo camina con el jefe, por eso el mapa muestra un solo punto.',
        'La app no ubica a ningún niño ni usa la ubicación de tu teléfono.'
      ]
    },
    {
      titulo: 'Para qué los usamos',
      parrafos: [
        'Para cuidar a los niños durante la semana, avisarte, actuar en una emergencia, entregar a cada niño a la persona correcta y cumplir con los registros de seguridad del programa. No los usamos para publicidad.'
      ]
    },
    {
      titulo: 'Quién los ve',
      parrafos: [
        'La salud y los contactos de tu hijo o hija los ven solo los instructores de su semana y administración.',
        'Las otras familias no ven su nombre, su salud, su asistencia ni sus documentos. Sí ven lo que se publica para todos en el chat, incluidas las fotos que autorices, y el recorrido del grupo.',
        'Si hay una emergencia, entregamos los datos necesarios a los servicios de salud o de rescate.',
        'Los datos se guardan en servicios externos en la nube, que pueden estar fuera de Chile.'
      ]
    },
    {
      titulo: 'Cuánto tiempo',
      parrafos: [
        'Puedes entrar hasta que venza el enlace de tu semana. Después, los datos y los documentos firmados quedan guardados como respaldo de seguridad, y solo los ve administración. No se borran solos.'
      ]
    },
    {
      titulo: 'Cómo corregir o pedir algo',
      parrafos: [
        'Puedes corregir la ficha en la app y firmarla de nuevo: la versión anterior se conserva. Para pedir una copia de tus datos, corregir otra cosa o pedir que los eliminemos, escribe a muromallsport@chileclimbers.cl.'
      ]
    }
  ]
};

// Texto plano de lo que se acepta, para guardarlo dentro del documento firmado.
export function textoRiesgosCompleto() {
  return [
    RIESGOS.inicio,
    ...RIESGOS.puntos.map(p => `${p.titulo}: ${p.texto}`),
    RIESGOS.cierre,
    RIESGOS.aceptacion
  ].join('\n\n');
}
