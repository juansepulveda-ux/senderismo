// Protocolos de emergencia, para leer de pie y sin señal. Cada paso sale del Plan de Respuesta ante
// Emergencias (PRE) o del Plan de Prevención y Manejo de Riesgos (PPMR):
//   texto    lo que se hace, corto · detalle: una línea más, opcional
//   accion   'contar' | 'base' | 'ubicacion' | 'llamar:<número>', opcional
//            'ubicacion' es la del teléfono del jefe de salida, como referencia: nunca la de un niño
//   fuente   documento y numeral · citas: el texto original en que se apoya
// Cuando una emergencia junta dos secciones, el orden es el de los principios del PRE 3.1:
// seguridad, control del grupo, comunicación y registro.
// `emergencia` es el tipo que recibe la acción «emergencia» de la API; null = no tiene aviso propio.
// No agregues pasos de memoria: si falta algo, se corrige primero el documento oficial.

export const PRINCIPIOS_EMERGENCIA = [
  { titulo: 'Seguridad primero', texto: 'Detén la actividad si hay un riesgo activo.' },
  { titulo: 'Control del grupo', texto: 'Cuenta todo el tiempo y quédense en zona segura.' },
  { titulo: 'Avisa temprano', texto: 'A Base, a las familias y a emergencias, según la gravedad.' },
  { titulo: 'Registra', texto: 'Anota lo que pasó y lo que hicieron.' }
];

export const PROTOCOLOS = [
  {
    clave: 'falta',
    emergencia: 'falta',
    titulo: 'Falta un niño',
    icono: 'person_search',
    telefonos: ['133', '132'],
    registraIncidente: true,
    // Cuenta regresiva de la pantalla. Es un máximo, no una espera.
    limite: {
      minutos: 30,
      texto: 'Búsqueda inicial del equipo: 30 minutos como máximo',
      aviso: 'Si hay peligro, llama antes.',
      fuente: 'Evaluación de guías, set 1, pregunta 11'
    },
    pasos: [
      {
        texto: 'Cuenta a los niños ahora',
        detalle: 'El resto del grupo se queda junto, en una zona segura.',
        accion: 'contar',
        fuente: 'PRE 3.7, paso 1',
        citas: ['Recuento inmediato y asegurar al resto del grupo en zona segura.']
      },
      {
        texto: 'Define dónde lo vieron por última vez',
        detalle: 'Desde ahí, delimita un área de búsqueda que sea segura.',
        accion: 'ubicacion',
        fuente: 'PRE 3.7, paso 2',
        citas: ['Definir último punto visto y delimitar área de búsqueda (segura).']
      },
      {
        texto: 'Avisa a Base',
        detalle: 'Coordinen la búsqueda con los otros grupos.',
        accion: 'base',
        fuente: 'PRE 3.7, paso 3',
        citas: ['Comunicación con Jefe de Guías/Base y coordinación con otros grupos.']
      },
      {
        texto: 'Busquen en el área que delimitaste',
        detalle: 'La búsqueda del equipo dura 30 minutos como máximo.',
        fuente: 'PRE 3.7, paso 2',
        citas: ['delimitar área de búsqueda (segura)']
      },
      {
        texto: 'Si no aparece, llama a Carabineros, 133',
        detalle: 'También a Bomberos, 132. Si hay peligro, no esperes los 30 minutos.',
        accion: 'llamar:133',
        fuente: 'PRE 3.7, paso 4',
        citas: [
          'Solicitar apoyo externo (Carabineros/Bomberos) si la búsqueda requiere escalamiento.'
        ]
      },
      {
        texto: 'Avisen a su familia por teléfono',
        detalle: 'Con calma y con datos claros. Nunca por el chat.',
        fuente: 'PRE 3.1 y 3.9',
        citas: [
          'Comunicación temprana: activar redes (Base, apoderados, emergencias) según gravedad.',
          'Comunicación clara y calmada con participantes y apoderados.'
        ]
      }
    ],
    despues: [
      {
        texto: 'Registra lo que pasó y lo que decidieron',
        fuente: 'PRE 3.9',
        citas: ['Registro detallado del evento y decisiones tomadas.']
      }
    ],
    notas: [],
    mensajeFamilias: null
  },
  {
    clave: 'lesion',
    emergencia: 'lesion',
    titulo: 'Accidente o lesión',
    icono: 'healing',
    telefonos: ['131', '132'],
    registraIncidente: true,
    limite: null,
    pasos: [
      {
        texto: 'Detén la actividad y asegura el área',
        detalle: 'El resto del grupo se queda en zona segura, sin dejar de contarlo.',
        accion: 'contar',
        fuente: 'PPMR 2.12, paso 1; PRE 3.1 y 3.8',
        citas: [
          'Asegurar el área y detener la actividad si existe riesgo activo.',
          'Asegurar el área antes de cualquier intervención.',
          'conteo permanente y permanencia en zonas seguras'
        ]
      },
      {
        texto: 'Evalúa a la persona y estabilízala',
        detalle: 'Primero comprueba que el lugar sea seguro.',
        fuente: 'PRE 3.4, paso 1',
        citas: [
          'Evaluación inicial del afectado y estabilización (priorizar seguridad del entorno).'
        ]
      },
      {
        texto: 'Usa el botiquín del grupo',
        detalle: 'Solo insumos, sin medicamentos.',
        fuente: 'PRE 3.4, paso 2',
        citas: ['Uso del botiquín del grupo (insumos no farmacológicos).']
      },
      {
        texto: 'Si es grave, llama al SAMU, 131',
        detalle: 'Si no, decide: volver con cuidado o llevarla a un centro de salud.',
        accion: 'llamar:131',
        fuente: 'PRE 3.4, paso 3',
        citas: [
          'Decisión de derivación: retorno controlado, traslado a centro de salud o activación de SAMU según gravedad.'
        ]
      },
      {
        texto: 'Avisa a Base',
        accion: 'base',
        fuente: 'PRE 3.4, paso 4',
        citas: ['Comunicación: informar a Base/coordinación y apoderados según corresponda.']
      },
      {
        texto: 'Avisen a su familia por teléfono',
        detalle: 'Con calma y con datos claros. Nunca por el chat.',
        fuente: 'PRE 3.4, paso 4, y 3.9',
        citas: [
          'informar a Base/coordinación y apoderados según corresponda',
          'Comunicación clara y calmada con participantes y apoderados.'
        ]
      }
    ],
    despues: [
      {
        texto: 'Completa el registro de incidente',
        detalle: 'Con hechos, sin opiniones. El plazo es de 48 a 72 horas.',
        fuente: 'PPMR 2.12, paso 4',
        citas: [
          'Registro formal: completar el formulario con datos objetivos (sin juicios de valor).',
          'Plazo recomendado: 48–72 horas.'
        ]
      }
    ],
    // No están en el PRE vigente, pero el programa las exige en la evaluación de guías.
    notas: [
      {
        texto: 'Si sospechas una lesión grave, no muevas a la persona.',
        fuente: 'Evaluación de guías, set 5, pregunta 1'
      },
      {
        texto: 'Alergia con dificultad para respirar: traslado inmediato y llama a emergencias.',
        fuente: 'Evaluación de guías, set 4, pregunta 8'
      },
      {
        texto: 'En Mall Sport, pide apoyo a los paramédicos del recinto.',
        fuente: 'Evaluación de guías, set 1, pregunta 8'
      }
    ],
    mensajeFamilias: null
  },
  {
    clave: 'incendio',
    emergencia: 'incendio',
    titulo: 'Incendio',
    icono: 'local_fire_department',
    telefonos: ['132', '130'],
    registraIncidente: true,
    limite: null,
    pasos: [
      {
        texto: 'Evacúa ya por la ruta definida, a un punto seguro',
        detalle: 'Mejor temprano que tarde. Revisa abajo las vías de evacuación.',
        fuente: 'PRE 3.10.1',
        citas: ['preparar evacuación temprana', 'evacuar por rutas definidas a punto seguro']
      },
      {
        texto: 'Cuenta a los niños',
        detalle: 'Sigue contando mientras avanzan.',
        accion: 'contar',
        fuente: 'PRE 3.1',
        citas: ['conteo permanente y permanencia en zonas seguras']
      },
      {
        texto: 'Llama a Bomberos, 132',
        detalle: 'CONAF, 130, atiende incendios forestales.',
        accion: 'llamar:132',
        fuente: 'PRE 3.10.1 y 3.6',
        citas: ['contactar Bomberos', 'Incendios forestales y prevención.']
      },
      {
        texto: 'Avisa a Base',
        accion: 'base',
        fuente: 'PRE 3.10.1',
        citas: ['notificar a coordinación']
      },
      {
        texto: 'Extintor: solo si es seguro y el fuego recién empieza',
        fuente: 'PRE 3.10.1',
        citas: ['uso de extintor solo si es seguro y fuego incipiente']
      }
    ],
    despues: [
      {
        texto: 'Registra lo que pasó y revisa los daños',
        fuente: 'PRE 3.10.1',
        citas: ['registrar evento y acciones; revisar daños']
      }
    ],
    notas: [],
    mensajeFamilias: null
  },
  {
    clave: 'sismo',
    emergencia: 'sismo',
    titulo: 'Sismo',
    icono: 'earthquake',
    telefonos: ['131', '132'],
    registraIncidente: true,
    limite: null,
    pasos: [
      {
        texto: 'Mientras tiembla: agacharse, cubrirse y sujetarse',
        detalle: 'Dilo fuerte, para que todo el grupo lo haga.',
        fuente: 'PRE 3.10.2',
        citas: ['comunicar pautas al grupo', 'durante el sismo: agacharse, cubrirse y sujetarse']
      },
      {
        texto: 'Cuando pare, evacúa a una zona segura',
        detalle: 'Revisa abajo las vías de evacuación.',
        fuente: 'PRE 3.10.2',
        citas: ['luego evacuar a zona segura y realizar conteo']
      },
      {
        texto: 'Cuenta a los niños',
        accion: 'contar',
        fuente: 'PRE 3.10.2',
        citas: ['luego evacuar a zona segura y realizar conteo']
      },
      {
        texto: 'Confirma cómo está cada uno y revisa los daños',
        fuente: 'PRE 3.10.2',
        citas: ['confirmar estado del grupo; revisar daños']
      },
      {
        texto: 'Avisa a Base',
        accion: 'base',
        fuente: 'PRE 3.10.2',
        citas: ['comunicar y registrar para mejora']
      }
    ],
    despues: [
      {
        texto: 'Registra lo que pasó',
        fuente: 'PRE 3.10.2',
        citas: ['comunicar y registrar para mejora']
      }
    ],
    notas: [],
    mensajeFamilias: null
  },
  {
    clave: 'tormenta',
    emergencia: 'tormenta',
    titulo: 'Tormenta o viento fuerte',
    icono: 'thunderstorm',
    telefonos: ['131', '132'],
    registraIncidente: false,
    limite: null,
    pasos: [
      {
        texto: 'Detén la actividad',
        detalle: 'Con tormenta eléctrica no se sigue subiendo.',
        fuente: 'PPMR 2.6, tabla 4; PRE 3.1',
        citas: [
          'Suspender; evitar cumbres/árboles altos',
          'detener la actividad si existe riesgo activo'
        ]
      },
      {
        texto: 'Aléjense de cumbres, árboles altos y zonas de caída',
        fuente: 'PPMR 2.6, tabla 4; PRE 3.10.4',
        citas: ['evitar cumbres/árboles altos', 'evitar exposición a árboles/zonas de caída']
      },
      {
        texto: 'Resguarda al grupo en un área segura',
        fuente: 'PRE 3.10.4; PPMR 2.6, tabla 4',
        citas: ['resguardar en área segura o evacuar según condición', 'refugio seguro']
      },
      {
        texto: 'Cuenta a los niños',
        accion: 'contar',
        fuente: 'PPMR 2.6, tabla 4; PRE 3.1',
        citas: ['recuento', 'conteo permanente y permanencia en zonas seguras']
      },
      {
        texto: 'Avisa a Base',
        accion: 'base',
        fuente: 'PRE 3.10.4 y 3.1',
        citas: [
          'activar canales internos',
          'Comunicación temprana: activar redes (Base, apoderados, emergencias) según gravedad.'
        ]
      },
      {
        texto: 'Vuelvan o evacúen, según la condición',
        detalle: 'Ajusta la ruta para no exponerse y sigue contando en el camino.',
        fuente: 'PPMR 2.6, tabla 4; PRE 3.10.4',
        citas: ['retorno inmediato', 'Ajustar ruta; evitar exposición', 'evacuar según condición']
      }
    ],
    despues: [
      {
        texto: 'Confirma que el grupo está bien y registra lo que pasó',
        fuente: 'PRE 3.10.4',
        citas: ['verificar seguridad del grupo; evaluar daños; documentar']
      }
    ],
    notas: [],
    // Único caso en que se propone un mensaje para el chat: una detención por el tiempo, sin
    // lesionados ni niños que falten. La persona lo revisa y lo publica; nunca sale solo.
    mensajeFamilias: {
      texto:
        'Nos detuvimos en un lugar seguro por el tiempo. El grupo está completo y con sus guías. Les avisamos apenas sigamos.',
      condicion: 'Publícalo solo si ya contaste, están todos y nadie está lesionado.'
    }
  },
  {
    clave: 'inundacion',
    emergencia: 'inundacion',
    titulo: 'Inundación',
    icono: 'rainy_heavy',
    telefonos: ['132', '133'],
    registraIncidente: true,
    limite: null,
    pasos: [
      {
        texto: 'Evacúa a una zona alta',
        fuente: 'PRE 3.10.3',
        citas: ['evacuar a zonas altas']
      },
      {
        texto: 'No crucen corrientes ni zonas inundadas',
        fuente: 'PRE 3.10.3',
        citas: ['no cruzar corrientes ni áreas inundadas']
      },
      {
        texto: 'Cuenta a los niños',
        detalle: 'Sigue contando mientras avanzan.',
        accion: 'contar',
        fuente: 'PRE 3.10.3',
        citas: ['conteo permanente']
      },
      {
        texto: 'Avisa a Base',
        accion: 'base',
        fuente: 'PRE 3.1',
        citas: [
          'Comunicación temprana: activar redes (Base, apoderados, emergencias) según gravedad.'
        ]
      }
    ],
    despues: [
      {
        texto: 'Confirma que el lugar es seguro y registra lo que pasó',
        fuente: 'PRE 3.10.3',
        citas: ['verificar seguridad; limpiar/desinfectar si aplica; documentar y actualizar plan']
      }
    ],
    notas: [],
    mensajeFamilias: null
  }
];

// Vías de evacuación por lugar (PRE 3.11 y 3.12). `encuentro` es el enlace del código QR del plan:
// necesita señal, por eso los puntos van escritos. El plan no trae vías para el Muro Mall Sport. `falta`
// dice que no están y qué hacer.
export const VIAS_EVACUACION = {
  // El plan vigente (PRE 3.11) describe solo las del cerro Las Varas. No se inventan: hasta que
  // el plan se actualice, la app lo dice.
  'morro-las-papas': {
    titulo: 'Morro las Papas',
    comuna: 'Las Condes',
    falta:
      'El plan de emergencias vigente no trae las vías de evacuación de este cerro. Acuérdenlas con el jefe de salida antes de partir.',
    puntos: [],
    encuentro: null,
    fuente: null
  },
  'cerro-las-varas': {
    titulo: 'Cerro Las Varas',
    comuna: 'Las Condes',
    puntos: [
      {
        titulo: 'Salida',
        texto: 'Por el mismo sendero principal, que baja hacia la zona urbana.'
      },
      {
        titulo: 'Acceso',
        texto: 'Av. La Plaza 500, esquina San Carlos de Apoquindo.'
      },
      {
        titulo: 'Zona segura',
        texto:
          'Áreas despejadas hacia Av. La Plaza o Camino Las Flores, lejos de la ladera, según indique la autoridad.'
      }
    ],
    encuentro: 'https://maps.app.goo.gl/rrixz9zeBRFDxifA8',
    fuente: 'PRE 3.11'
  },
  jurassic: {
    titulo: 'Jurassic',
    comuna: 'Lo Barnechea',
    puntos: [
      {
        titulo: 'Salida',
        texto:
          'Por el sendero de acceso hasta el final de Av. Juan Pablo II, y luego la vía principal.'
      },
      {
        titulo: 'Punto de encuentro',
        texto: 'Estacionamiento de Av. Juan Pablo II con Av. Piedra Roja.'
      },
      {
        titulo: 'Si hay que ir más lejos',
        texto: 'A una zona urbana, según indiquen Bomberos, Carabineros o Senapred.'
      }
    ],
    encuentro: 'https://maps.app.goo.gl/zDwRah53s2fuDUyt8',
    fuente: 'PRE 3.12'
  }
};

export function protocolo(clave) {
  return PROTOCOLOS.find(p => p.clave === clave) || null;
}

export function viasEvacuacion(lugarId) {
  return Object.hasOwn(VIAS_EVACUACION, lugarId) ? VIAS_EVACUACION[lugarId] : null;
}

// 'llamar:131' → '131'; cualquier otra acción → null.
export function numeroDeAccion(accion) {
  const m = /^llamar:(\d{3,4})$/.exec(accion || '');
  return m ? m[1] : null;
}
