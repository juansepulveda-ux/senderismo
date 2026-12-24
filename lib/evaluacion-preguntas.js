// Evaluación del personal: 6 sets de 12 preguntas, tal como están en el formulario oficial.
// Va en lib/ y no en assets/ porque trae las respuestas correctas: el navegador solo recibe lo que
// entrega `setSinRespuestas` y el servidor corrige con `corregir`.
// Varias preguntas citan reglas que no están en los PDF vigentes: ver docs/CONTENIDO.md.

export const APROBACION = 80;
export const PREGUNTAS_POR_SET = 12;

// tipo 'una': una sola correcta. tipo 'varias': hay que marcar todas las correctas y ninguna más.
export const SETS = {
  1: [
    {
      id: 's1q1',
      tipo: 'una',
      texto: '¿Cuál es el ratio mínimo declarado para supervisión de menores?',
      pista: 'Busca el número exacto.',
      opciones: [
        { v: 'a', t: '1 monitor por cada 10 niños' },
        { v: 'b', t: '1 monitor por cada 8 niños' },
        { v: 'c', t: '1 monitor por cada 6 niños' },
        { v: 'd', t: '1 monitor por cada 4 niños' }
      ],
      correctas: ['c']
    },
    {
      id: 's1q2',
      tipo: 'una',
      texto: 'En protección solar, ¿cuál es la regla mínima de reaplicación?',
      pista: 'Ojo: hay una frecuencia explícita.',
      opciones: [
        { v: 'a', t: 'Solo una vez al inicio del día' },
        { v: 'b', t: 'Cada 4 horas como mínimo' },
        { v: 'c', t: 'Cada 2 horas como mínimo (y adicional si hay sudor/exposición prolongada)' },
        { v: 'd', t: 'Solo cuando el niño lo pida' }
      ],
      correctas: ['c']
    },
    {
      id: 's1q3',
      tipo: 'una',
      texto: '¿Cuál es la fórmula usada para el cálculo del riesgo en la matriz?',
      pista: null,
      opciones: [
        { v: 'a', t: 'R = C / P' },
        { v: 'b', t: 'R = P + C' },
        { v: 'c', t: 'R = P × C' },
        { v: 'd', t: 'R = (P × C) / 2' }
      ],
      correctas: ['c']
    },
    {
      id: 's1q4',
      tipo: 'una',
      texto: "¿Qué significa 'Riesgo residual (RR)'?",
      pista: 'No es el riesgo inicial.',
      opciones: [
        { v: 'a', t: 'El riesgo antes de aplicar controles' },
        { v: 'b', t: 'El riesgo después de aplicar controles/medidas' },
        { v: 'c', t: 'El riesgo máximo posible en una temporada' },
        { v: 'd', t: 'El riesgo que decide el apoderado' }
      ],
      correctas: ['b']
    },
    {
      id: 's1q5',
      tipo: 'una',
      texto: "Según el criterio operativo, un riesgo 'Crítico' implica:",
      pista: null,
      opciones: [
        { v: 'a', t: 'Continuar con controles reforzados' },
        { v: 'b', t: 'No-Go / suspensión de la actividad' },
        { v: 'c', t: 'Solo informar al apoderado' },
        { v: 'd', t: 'Reducir el grupo y seguir igual' }
      ],
      correctas: ['b']
    },
    {
      id: 's1q6',
      tipo: 'una',
      texto:
        'En el procedimiento diario, ¿qué se debe enviar al correo de resguardo al finalizar el día?',
      pista: 'No es solo 1 PDF.',
      opciones: [
        { v: 'a', t: 'Solo el Checklist Diario (PDF)' },
        { v: 'b', t: 'Solo el Registro de Jornada (PDF)' },
        { v: 'c', t: 'Checklist (PDF) + Registro de Jornada (PDF)' },
        { v: 'd', t: 'Nada, solo guardar en el teléfono' }
      ],
      correctas: ['c']
    },
    {
      id: 's1q7',
      tipo: 'una',
      texto: 'Plazo recomendado para registrar un incidente/accidente en el formulario:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Dentro de 24 horas' },
        { v: 'b', t: 'Dentro de 48–72 horas' },
        { v: 'c', t: 'Dentro de 7 días' },
        { v: 'd', t: 'Solo si fue grave' }
      ],
      correctas: ['b']
    },
    {
      id: 's1q8',
      tipo: 'una',
      texto: 'En actividades en Mall Sport, si se requiere, se solicita apoyo a:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Guardias del estacionamiento únicamente' },
        { v: 'b', t: 'Paramédicos del recinto (y recursos disponibles como DEA)' },
        { v: 'c', t: 'Solo al apoderado' },
        { v: 'd', t: 'Solo a bomberos, siempre' }
      ],
      correctas: ['b']
    },
    {
      id: 's1q9',
      tipo: 'una',
      texto: 'Respecto a medicamentos en el botiquín del prestador, ¿qué corresponde?',
      pista: 'Nota sanitaria/Seremi.',
      opciones: [
        { v: 'a', t: 'Se almacenan y administran según criterio del guía' },
        { v: 'b', t: 'Se almacenan, pero no se administran' },
        {
          v: 'c',
          t: 'No se almacenan ni administran; el participante porta los suyos con respaldo'
        },
        { v: 'd', t: 'Solo se permite paracetamol en dosis pediátrica' }
      ],
      correctas: ['c']
    },
    {
      id: 's1q10',
      tipo: 'una',
      texto: 'Si Base no recibe check-in dentro del tiempo tolerado, Base debe:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Esperar hasta el final del día' },
        { v: 'b', t: 'Activar protocolo de contacto y búsqueda' },
        { v: 'c', t: 'Enviar un correo al día siguiente' },
        { v: 'd', t: 'Publicar en redes sociales' }
      ],
      correctas: ['b']
    },
    {
      id: 's1q11',
      tipo: 'una',
      texto: 'En extravío de participante: la búsqueda inicial por staff dura máximo:',
      pista: 'Tiempo explícito.',
      opciones: [
        { v: 'a', t: '10 minutos' },
        { v: 'b', t: '20 minutos' },
        { v: 'c', t: '30 minutos' },
        { v: 'd', t: '60 minutos' }
      ],
      correctas: ['c']
    },
    {
      id: 's1q12',
      tipo: 'varias',
      texto:
        'Marca TODAS las situaciones que pueden gatillar suspensión (No-Go) según el documento:',
      pista: 'Hay criterios por meteo/seguridad/conducta.',
      opciones: [
        { v: 'a', t: 'Tormenta eléctrica' },
        { v: 'b', t: 'Lluvia ≥ 5 mm' },
        { v: 'c', t: 'Bullying / desobediencia grave / conducta temeraria' },
        { v: 'd', t: 'Falta de EPP crítico o monitores insuficientes' },
        { v: 'e', t: 'Cansancio leve al inicio (sin otros signos)' }
      ],
      correctas: ['a', 'b', 'c', 'd']
    }
  ],
  2: [
    {
      id: 's2q1',
      tipo: 'una',
      texto:
        '¿Qué check se exige antes de escalar/ruta/boulder para asegurar seguridad del sistema?',
      pista: 'Es el nombre del control.',
      opciones: [
        { v: 'a', t: 'Chequeo simple (solo arnés)' },
        { v: 'b', t: 'Doble Chequeo (arnés/nudo/sistema)' },
        { v: 'c', t: 'Solo revisar el casco' },
        { v: 'd', t: 'Nada, se asume correcto' }
      ],
      correctas: ['b']
    },
    {
      id: 's2q2',
      tipo: 'una',
      texto:
        'Si un participante trae equipo propio (p. ej. arnés) ¿quién aprueba o rechaza su uso antes de iniciar?',
      pista: null,
      opciones: [
        { v: 'a', t: 'El participante' },
        { v: 'b', t: 'El apoderado por WhatsApp' },
        { v: 'c', t: 'El guía a cargo (antes de iniciar)' },
        { v: 'd', t: 'Cualquier monitor disponible' }
      ],
      correctas: ['c']
    },
    {
      id: 's2q3',
      tipo: 'una',
      texto: '¿Qué define el documento sobre transporte del prestador?',
      pista: null,
      opciones: [
        { v: 'a', t: 'El prestador provee van con cinturones' },
        { v: 'b', t: 'El prestador no provee transporte; entrega/retiro formal con autorizado' },
        { v: 'c', t: 'Se comparte transporte entre apoderados sin registro' },
        { v: 'd', t: 'Se usa transporte público con el grupo' }
      ],
      correctas: ['b']
    },
    {
      id: 's2q4',
      tipo: 'una',
      texto: "En la matriz 4x4, un riesgo 'Alto' requiere:",
      pista: null,
      opciones: [
        { v: 'a', t: 'Suspensión inmediata siempre' },
        { v: 'b', t: 'Controles reforzados y decisión Go/No-Go' },
        { v: 'c', t: 'Ignorarlo si el guía es experto' },
        { v: 'd', t: 'Solo anotarlo en observaciones' }
      ],
      correctas: ['b']
    },
    {
      id: 's2q5',
      tipo: 'una',
      texto: 'Check-in con Base en outdoor: ¿cuántos hitos mínimos se declaran?',
      pista: null,
      opciones: [
        { v: 'a', t: '1 (solo al final)' },
        { v: 'b', t: '2 (inicio y fin)' },
        { v: 'c', t: '3 (inicio / mitad / fin)' },
        { v: 'd', t: 'Depende, no se define' }
      ],
      correctas: ['c']
    },
    {
      id: 's2q6',
      tipo: 'varias',
      texto: 'En caso de emergencia médica, marca acciones correctas:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Detener actividad y asegurar área' },
        { v: 'b', t: 'Evaluación primaria (ABC)' },
        { v: 'c', t: 'Mover al lesionado aunque haya sospecha de lesión grave' },
        { v: 'd', t: 'Primeros auxilios con insumos no farmacológicos' },
        { v: 'e', t: 'Activar apoyo paramédico del recinto si aplica (Mall Sport)' }
      ],
      correctas: ['a', 'b', 'd', 'e']
    },
    {
      id: 's2q7',
      tipo: 'una',
      texto: '¿Qué debe priorizarse antes de cualquier rescate/intervención?',
      pista: null,
      opciones: [
        { v: 'a', t: 'Sacar fotos de evidencia' },
        { v: 'b', t: 'Asegurar el área (seguridad del equipo y del afectado)' },
        { v: 'c', t: 'Llamar a prensa' },
        { v: 'd', t: 'Seguir el itinerario para no atrasarse' }
      ],
      correctas: ['b']
    },
    {
      id: 's2q8',
      tipo: 'una',
      texto: 'En el plan de mantención: la revisión mensual se define como:',
      pista: 'Incluye un día típico.',
      opciones: [
        { v: 'a', t: 'Mensual (Primer Lunes) + registro web' },
        { v: 'b', t: 'Semestral (primer viernes)' },
        { v: 'c', t: 'Solo cuando se rompa algo' },
        { v: 'd', t: 'Anual (enero) sin registro' }
      ],
      correctas: ['a']
    },
    {
      id: 's2q9',
      tipo: 'una',
      texto: '¿Qué se hace si durante la actividad hay golpe/daño/duda crítica sobre un equipo?',
      pista: null,
      opciones: [
        { v: 'a', t: 'Se sigue usando hasta terminar' },
        { v: 'b', t: 'Se retira de servicio inmediatamente' },
        { v: 'c', t: 'Se limpia y vuelve a usar' },
        { v: 'd', t: 'Se presta otro sin registrar' }
      ],
      correctas: ['b']
    },
    {
      id: 's2q10',
      tipo: 'una',
      texto: 'En extravío: antes de avisar a Carabineros, primero se debe:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Reunir grupo y confirmar último punto visto' },
        { v: 'b', t: 'Publicar en redes' },
        { v: 'c', t: 'Salir corriendo cada uno por su lado' },
        { v: 'd', t: 'Ignorar si faltan pocos minutos' }
      ],
      correctas: ['a']
    },
    {
      id: 's2q11',
      tipo: 'una',
      texto: '¿Qué dice el plan sobre idioma si hay participantes que no dominan español?',
      pista: null,
      opciones: [
        { v: 'a', t: 'No se aceptan participantes sin español' },
        { v: 'b', t: 'Se dispondrá de traducción en el briefing' },
        { v: 'c', t: 'Se traduce solo si el apoderado insiste' },
        { v: 'd', t: 'Se entrega un PDF y listo' }
      ],
      correctas: ['b']
    },
    {
      id: 's2q12',
      tipo: 'varias',
      texto: 'Marca controles típicos de trekking declarados:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Conteo constante' },
        { v: 'b', t: 'Guía puntero y guía cola' },
        { v: 'c', t: 'Paradas programadas de hidratación' },
        { v: 'd', t: 'Separar al grupo para avanzar más rápido' },
        { v: 'e', t: 'Monitoreo meteorológico' }
      ],
      correctas: ['a', 'b', 'c', 'e']
    }
  ],
  3: [
    {
      id: 's3q1',
      tipo: 'una',
      texto:
        'Si un participante no trae el mínimo de agua (1L) y no hay alternativa segura, la decisión es:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Igual participa, se comparte agua entre todos' },
        { v: 'b', t: 'No-Go / no inicia el bloque técnico (o ajuste seguro)' },
        { v: 'c', t: 'Se le compra agua y listo (sin registro)' },
        { v: 'd', t: 'Se le permite solo si es “buen alumno”' }
      ],
      correctas: ['b']
    },
    {
      id: 's3q2',
      tipo: 'una',
      texto: 'Criterio meteorológico explícito de suspensión por precipitación:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Lluvia ≥ 1 mm' },
        { v: 'b', t: 'Lluvia ≥ 5 mm' },
        { v: 'c', t: 'Solo si hay granizo' },
        { v: 'd', t: 'Nunca se suspende por lluvia' }
      ],
      correctas: ['b']
    },
    {
      id: 's3q3',
      tipo: 'una',
      texto: '¿Cuál es el número de Bomberos en Chile (según directorios del documento)?',
      pista: null,
      opciones: [
        { v: 'a', t: '131' },
        { v: 'b', t: '132' },
        { v: 'c', t: '133' },
        { v: 'd', t: '134' }
      ],
      correctas: ['b']
    },
    {
      id: 's3q4',
      tipo: 'una',
      texto: '¿Qué se hace con un equipo retirado por defecto/vida útil?',
      pista: null,
      opciones: [
        { v: 'a', t: 'Se guarda para emergencias' },
        { v: 'b', t: 'Se etiqueta NO USAR, se registra y se inutiliza/elimina' },
        { v: 'c', t: 'Se presta a un participante “grande”' },
        { v: 'd', t: 'Se repara con cinta y vuelve a servicio' }
      ],
      correctas: ['b']
    },
    {
      id: 's3q5',
      tipo: 'una',
      texto: 'En emergencia por incendio forestal, el uso de extintor se permite:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Siempre, aunque sea riesgoso' },
        { v: 'b', t: 'Solo si es seguro y fuego incipiente' },
        { v: 'c', t: 'Nunca, aunque sea un conato' },
        { v: 'd', t: 'Solo si hay niños mirando' }
      ],
      correctas: ['b']
    },
    {
      id: 's3q6',
      tipo: 'una',
      texto: 'En caso de sismo, la instrucción básica indicada es:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Correr al exterior inmediatamente' },
        { v: 'b', t: 'Agacharse, cubrirse y sujetarse' },
        { v: 'c', t: 'Subir a una banca' },
        { v: 'd', t: 'Gritar para ordenar' }
      ],
      correctas: ['b']
    },
    {
      id: 's3q7',
      tipo: 'una',
      texto: 'En búsqueda, ¿qué es lo primero que se hace con el resto del grupo?',
      pista: null,
      opciones: [
        { v: 'a', t: 'Seguir avanzando para no atrasarse' },
        { v: 'b', t: 'Asegurarlo en zona segura y hacer recuento' },
        { v: 'c', t: 'Mandarlos a casa' },
        { v: 'd', t: 'Dejar un monitor y el resto busca sin conteo' }
      ],
      correctas: ['b']
    },
    {
      id: 's3q8',
      tipo: 'varias',
      texto: 'Sobre comunicaciones, marca lo correcto:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Medio principal: celular (verificar cobertura)' },
        { v: 'b', t: 'Respaldo: radio walkie-talkie y SMS' },
        { v: 'c', t: 'No se requiere prueba previa' },
        { v: 'd', t: 'Chequeo previo: carga/batería y prueba de comunicación' }
      ],
      correctas: ['a', 'b', 'd']
    },
    {
      id: 's3q9',
      tipo: 'una',
      texto: 'En outdoor, una medida clave para evitar separación del grupo es:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Que cada niño elija su propio camino' },
        { v: 'b', t: 'Guía puntero/cola + conteos periódicos' },
        { v: 'c', t: 'Que el más rápido vaya adelante sin guía' },
        { v: 'd', t: 'No hablar de normas para no asustar' }
      ],
      correctas: ['b']
    },
    {
      id: 's3q10',
      tipo: 'una',
      texto: '“No movilizar” se enfatiza especialmente cuando:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Hay sospecha de lesión grave' },
        { v: 'b', t: 'La lesión es leve' },
        { v: 'c', t: 'Es final de jornada' },
        { v: 'd', t: 'Hay apuro por llegar' }
      ],
      correctas: ['a']
    },
    {
      id: 's3q11',
      tipo: 'una',
      texto: 'En el plan, el prestador declara que el botiquín contiene principalmente:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Analgésicos y antibióticos' },
        { v: 'b', t: 'Insumos no farmacológicos (vendas, gasas, manta térmica, etc.)' },
        { v: 'c', t: 'Medicamentos de rescate para todos' },
        { v: 'd', t: 'Solo alcohol gel' }
      ],
      correctas: ['b']
    },
    {
      id: 's3q12',
      tipo: 'una',
      texto: '¿Qué documento indica que el personal debe generar 2 PDFs y enviarlos a resguardo?',
      pista: null,
      opciones: [
        { v: 'a', t: 'Ficha Técnica' },
        { v: 'b', t: 'Procedimiento Diario de Operación (PDO)' },
        { v: 'c', t: 'Solo el Plan de Emergencias' },
        { v: 'd', t: 'Ninguno' }
      ],
      correctas: ['b']
    }
  ],
  4: [
    {
      id: 's4q1',
      tipo: 'una',
      texto: 'En trekking, una consecuencia que el plan resalta explícitamente es:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Aumento de fuerza' },
        { v: 'b', t: 'Deshidratación / insolación' },
        { v: 'c', t: 'Mejora de coordinación' },
        { v: 'd', t: 'Más motivación' }
      ],
      correctas: ['b']
    },
    {
      id: 's4q2',
      tipo: 'una',
      texto: 'En caso de inundación, una instrucción clave es:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Cruzar corrientes para ahorrar tiempo' },
        { v: 'b', t: 'Evacuar a zonas altas y NO cruzar corrientes/áreas inundadas' },
        { v: 'c', t: 'Quedarse en el punto más bajo' },
        { v: 'd', t: 'Esperar sin conteo' }
      ],
      correctas: ['b']
    },
    {
      id: 's4q3',
      tipo: 'una',
      texto: '¿Qué número corresponde a SAMU según el directorio del documento?',
      pista: null,
      opciones: [
        { v: 'a', t: '130' },
        { v: 'b', t: '131' },
        { v: 'c', t: '132' },
        { v: 'd', t: '133' }
      ],
      correctas: ['b']
    },
    {
      id: 's4q4',
      tipo: 'una',
      texto: '¿Cuál de estas NO es una etapa del esquema de respuesta (catástrofes) descrito?',
      pista: null,
      opciones: [
        { v: 'a', t: 'Preventivas' },
        { v: 'b', t: 'Alerta' },
        { v: 'c', t: 'Actuación' },
        { v: 'd', t: 'Marketing' }
      ],
      correctas: ['d']
    },
    {
      id: 's4q5',
      tipo: 'una',
      texto: 'En el plan, el sistema de comunicación principal se define como:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Radios únicamente' },
        { v: 'b', t: 'Celular (4G/5G)' },
        { v: 'c', t: 'Silbato únicamente' },
        { v: 'd', t: 'Correo electrónico' }
      ],
      correctas: ['b']
    },
    {
      id: 's4q6',
      tipo: 'varias',
      texto: 'Marca elementos del control de entrega/retiro de menores:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Punto y horario definidos' },
        { v: 'b', t: 'Listado diario' },
        { v: 'c', t: 'Retiro solo por apoderado/autorizado' },
        { v: 'd', t: 'Cualquier adulto puede retirar si dice el nombre' }
      ],
      correctas: ['a', 'b', 'c']
    },
    {
      id: 's4q7',
      tipo: 'una',
      texto: 'Si el riesgo residual queda Alto o Crítico, el criterio es:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Aceptar igual porque ya está controlado' },
        { v: 'b', t: 'Reforzar medidas o aplicar No-Go/Suspensión' },
        { v: 'c', t: 'Eliminar el registro' },
        { v: 'd', t: 'Cambiar la matriz para que baje' }
      ],
      correctas: ['b']
    },
    {
      id: 's4q8',
      tipo: 'una',
      texto: 'En caso de alergia con compromiso respiratorio, el plan indica:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Esperar a que se le pase' },
        { v: 'b', t: 'Traslado inmediato y activación de red de emergencia' },
        { v: 'c', t: 'Solo llamar al apoderado sin más acciones' },
        { v: 'd', t: 'Administrar cualquier medicamento del botiquín' }
      ],
      correctas: ['b']
    },
    {
      id: 's4q9',
      tipo: 'una',
      texto: 'En evacuación: la ruta y ritmo se definen considerando:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Solo velocidad del guía' },
        { v: 'b', t: 'Distancias, tiempo y condiciones del terreno' },
        { v: 'c', t: 'Solo que haya sombra' },
        { v: 'd', t: 'Que el bus esté cerca (aunque no haya)' }
      ],
      correctas: ['b']
    },
    {
      id: 's4q10',
      tipo: 'una',
      texto: 'Una obligación del guía a cargo respecto a equipamiento es:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Revisar solo al final del mes' },
        { v: 'b', t: 'Revisión antes–durante–después + autorizar equipo propio antes de iniciar' },
        { v: 'c', t: 'Delegar todo a los niños' },
        { v: 'd', t: 'No registrar hallazgos' }
      ],
      correctas: ['b']
    },
    {
      id: 's4q11',
      tipo: 'una',
      texto: '¿Cuál es el propósito del Registro de Incidentes según el PPMR?',
      pista: null,
      opciones: [
        { v: 'a', t: 'Cumplir por cumplir' },
        { v: 'b', t: 'Base para análisis, medidas correctivas y mejora continua' },
        { v: 'c', t: 'Solo para sancionar' },
        { v: 'd', t: 'Para marketing' }
      ],
      correctas: ['b']
    },
    {
      id: 's4q12',
      tipo: 'varias',
      texto: 'Marca controles de escalada indoor declarados:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Zonas delimitadas' },
        { v: 'b', t: 'Orden de circulación' },
        { v: 'c', t: 'Supervisión activa' },
        { v: 'd', t: 'Permitir correr bajo el muro' }
      ],
      correctas: ['a', 'b', 'c']
    }
  ],
  5: [
    {
      id: 's5q1',
      tipo: 'una',
      texto: 'Si hay sospecha de lesión grave, el plan dice explícitamente:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Movilizar para sacarlo rápido' },
        { v: 'b', t: 'No movilizar y evaluar (ABC)' },
        { v: 'c', t: 'Dar medicamento del botiquín' },
        { v: 'd', t: 'Ignorar si no llora' }
      ],
      correctas: ['b']
    },
    {
      id: 's5q2',
      tipo: 'una',
      texto: '¿Qué documento/acción exige briefing de seguridad antes de iniciar?',
      pista: null,
      opciones: [
        { v: 'a', t: 'Solo Ficha Técnica' },
        {
          v: 'b',
          t: 'PPMR: información previa mediante briefing (normas/riesgos/medidas/suspensión)'
        },
        { v: 'c', t: 'No se exige' },
        { v: 'd', t: 'Solo si hay apoderados presentes' }
      ],
      correctas: ['b']
    },
    {
      id: 's5q3',
      tipo: 'una',
      texto: 'En incendios forestales, ¿qué prioridad se repite en el plan?',
      pista: null,
      opciones: [
        { v: 'a', t: 'Mantener el itinerario' },
        { v: 'b', t: 'Evacuación temprana por rutas definidas a punto seguro' },
        { v: 'c', t: 'Esperar confirmación de redes sociales' },
        { v: 'd', t: 'Subir a zonas altas del cerro' }
      ],
      correctas: ['b']
    },
    {
      id: 's5q4',
      tipo: 'una',
      texto: 'Sobre el registro formal de incidentes, el plan pide:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Escribir opiniones personales y culpas' },
        { v: 'b', t: 'Datos objetivos (sin juicios de valor)' },
        { v: 'c', t: 'Solo un audio por WhatsApp' },
        { v: 'd', t: 'Nada si fue menor' }
      ],
      correctas: ['b']
    },
    {
      id: 's5q5',
      tipo: 'una',
      texto: '¿Cuál es el objetivo del Procedimiento Diario (PDO)?',
      pista: null,
      opciones: [
        { v: 'a', t: 'Hacer más papeleo' },
        { v: 'b', t: 'Control operativo y trazabilidad documental de cada jornada' },
        { v: 'c', t: 'Sustituir el plan de emergencias' },
        { v: 'd', t: 'Cambiar el ratio' }
      ],
      correctas: ['b']
    },
    {
      id: 's5q6',
      tipo: 'varias',
      texto: 'Marca acciones correctas ante conducta temeraria/bullying:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Detener conducta y aplicar norma' },
        { v: 'b', t: 'Permitir si es “solo juego”' },
        { v: 'c', t: 'Posible retiro/desvinculación según criterio' },
        { v: 'd', t: 'Registrar incidente si corresponde' }
      ],
      correctas: ['a', 'c', 'd']
    },
    {
      id: 's5q7',
      tipo: 'una',
      texto: 'En comunicaciones: el plan declara que todo staff porta:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Solo radio' },
        { v: 'b', t: 'Teléfono (sistema principal)' },
        { v: 'c', t: 'Nada, solo voz' },
        { v: 'd', t: 'Walkie talkie obligatorio siempre' }
      ],
      correctas: ['b']
    },
    {
      id: 's5q8',
      tipo: 'una',
      texto: '¿Qué sucede si el RR queda Alto/Crítico tras controles?',
      pista: null,
      opciones: [
        { v: 'a', t: 'Se baja el número a mano' },
        { v: 'b', t: 'Se refuerzan medidas o No-Go/Suspensión' },
        { v: 'c', t: 'Se ignora porque ya fue evaluado' },
        { v: 'd', t: 'Se cambia P por 1 automáticamente' }
      ],
      correctas: ['b']
    },
    {
      id: 's5q9',
      tipo: 'una',
      texto: "En outdoor, el 'conteo constante' se usa principalmente para:",
      pista: null,
      opciones: [
        { v: 'a', t: 'Acelerar la ruta' },
        { v: 'b', t: 'Evitar extravío/separación del grupo' },
        { v: 'c', t: 'Justificar el precio' },
        { v: 'd', t: 'No tiene propósito' }
      ],
      correctas: ['b']
    },
    {
      id: 's5q10',
      tipo: 'una',
      texto: 'En botiquines: ¿cuántos se declaran como mínimo?',
      pista: null,
      opciones: [
        { v: 'a', t: '1 principal + portátiles en salidas outdoor' },
        { v: 'b', t: 'Solo 1 principal' },
        { v: 'c', t: 'Solo portátiles' },
        { v: 'd', t: 'No se usan botiquines' }
      ],
      correctas: ['a']
    },
    {
      id: 's5q11',
      tipo: 'una',
      texto: 'Incendios: ¿a qué número se llama a Bomberos?',
      pista: null,
      opciones: [
        { v: 'a', t: '131' },
        { v: 'b', t: '132' },
        { v: 'c', t: '133' },
        { v: 'd', t: '1402' }
      ],
      correctas: ['b']
    },
    {
      id: 's5q12',
      tipo: 'una',
      texto: '¿Cuál es el medio de transporte del prestador para la salida?',
      pista: null,
      opciones: [
        { v: 'a', t: 'Van propia' },
        { v: 'b', t: 'No incluye traslado' },
        { v: 'c', t: 'Metro' },
        { v: 'd', t: 'Bus arrendado' }
      ],
      correctas: ['b']
    }
  ],
  6: [
    {
      id: 's6q1',
      tipo: 'una',
      texto: "En 'Accidentes físicos', el paso 1 del protocolo es:",
      pista: null,
      opciones: [
        { v: 'a', t: 'Llamar al apoderado' },
        { v: 'b', t: 'Detener actividad y asegurar el área' },
        { v: 'c', t: 'Tomar fotos' },
        { v: 'd', t: 'Seguir con el grupo y ver después' }
      ],
      correctas: ['b']
    },
    {
      id: 's6q2',
      tipo: 'una',
      texto: 'Si hay sospecha de lesión grave, el documento enfatiza:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Inmovilizar/no movilizar y evaluar' },
        { v: 'b', t: 'Mover para que no se enfríe' },
        { v: 'c', t: 'Dar medicamentos del botiquín' },
        { v: 'd', t: 'No registrar nada' }
      ],
      correctas: ['a']
    },
    {
      id: 's6q3',
      tipo: 'una',
      texto: 'Para activación de emergencias médicas graves en Chile, el número indicado es:',
      pista: null,
      opciones: [
        { v: 'a', t: '130' },
        { v: 'b', t: '131' },
        { v: 'c', t: '132' },
        { v: 'd', t: '133' }
      ],
      correctas: ['b']
    },
    {
      id: 's6q4',
      tipo: 'una',
      texto: "En PPMR, los rangos de riesgo declaran 'Bajo' como:",
      pista: null,
      opciones: [
        { v: 'a', t: '1–2' },
        { v: 'b', t: '1–3' },
        { v: 'c', t: '1–4' },
        { v: 'd', t: '2–6' }
      ],
      correctas: ['b']
    },
    {
      id: 's6q5',
      tipo: 'una',
      texto: 'En trekking, si se separa el grupo, el control correcto es:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Cada quien vuelve por su cuenta' },
        { v: 'b', t: 'Guía puntero y guía cola + conteos' },
        { v: 'c', t: 'El más lento queda solo' },
        { v: 'd', t: 'Se acelera para llegar antes' }
      ],
      correctas: ['b']
    },
    {
      id: 's6q6',
      tipo: 'varias',
      texto: 'Marca qué cosas son obligatorias antes/durante el bloque según los documentos:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Briefing de seguridad/normas' },
        { v: 'b', t: 'Chequeo de comunicaciones (batería/señal/prueba)' },
        { v: 'c', t: 'Conteos periódicos' },
        { v: 'd', t: 'Omitir fichas médicas para ahorrar tiempo' },
        { v: 'e', t: 'Pausas de hidratación' }
      ],
      correctas: ['a', 'b', 'c', 'e']
    },
    {
      id: 's6q7',
      tipo: 'una',
      texto: 'Si un niño requiere medicación de rescate (p. ej. inhalador), el plan indica que:',
      pista: null,
      opciones: [
        { v: 'a', t: 'El prestador se la provee' },
        {
          v: 'b',
          t: 'Debe portar su medicamento con receta/instrucción escrita del apoderado y declararlo en ficha'
        },
        { v: 'c', t: 'Se guarda en botiquín del prestador y se usa libremente' },
        { v: 'd', t: 'No puede participar en ninguna actividad' }
      ],
      correctas: ['b']
    },
    {
      id: 's6q8',
      tipo: 'una',
      texto: "¿Cuál es el propósito de 'registro' en incidentes?",
      pista: null,
      opciones: [
        { v: 'a', t: 'Castigar al staff' },
        { v: 'b', t: 'Mejora continua: analizar y prevenir repetición' },
        { v: 'c', t: 'Solo cumplir la norma' },
        { v: 'd', t: 'No tiene propósito real' }
      ],
      correctas: ['b']
    },
    {
      id: 's6q9',
      tipo: 'una',
      texto: 'En caso de incendio, el plan indica NO exponer personal. Eso significa:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Acercarse para ver mejor' },
        { v: 'b', t: 'Evacuar a zona segura y priorizar seguridad' },
        { v: 'c', t: 'Separar al grupo para correr' },
        { v: 'd', t: 'Esperar cerca del humo' }
      ],
      correctas: ['b']
    },
    {
      id: 's6q10',
      tipo: 'una',
      texto: 'En el procedimiento de búsqueda, una acción clave es:',
      pista: null,
      opciones: [
        { v: 'a', t: 'Definir último punto visto y delimitar área segura' },
        { v: 'b', t: 'Buscar solo de noche' },
        { v: 'c', t: 'Que los niños busquen' },
        { v: 'd', t: 'No comunicar a Base' }
      ],
      correctas: ['a']
    },
    {
      id: 's6q11',
      tipo: 'una',
      texto: '¿Qué se debe hacer si el equipo del participante es rechazado por seguridad?',
      pista: null,
      opciones: [
        { v: 'a', t: 'Se le deja usar igual' },
        { v: 'b', t: 'Usa equipo del prestador o no participa del bloque técnico' },
        { v: 'c', t: 'Se le presta equipo sin revisión' },
        { v: 'd', t: 'Se cambia la actividad a algo riesgoso' }
      ],
      correctas: ['b']
    },
    {
      id: 's6q12',
      tipo: 'una',
      texto: 'En el PDO, el resultado esperado al cierre es:',
      pista: null,
      opciones: [
        { v: 'a', t: '1 PDF' },
        { v: 'b', t: '2 PDFs (Checklist + Registro Jornada) enviados al correo de resguardo' },
        { v: 'c', t: 'Solo un mensaje por WhatsApp' },
        { v: 'd', t: 'Nada' }
      ],
      correctas: ['b']
    }
  ]
};

export const NUMEROS_DE_SET = Object.keys(SETS).map(Number);

const buscar = numero => (Object.hasOwn(SETS, String(numero)) ? SETS[String(numero)] : null);

// Lo único que puede salir hacia el navegador. Se copia campo por campo, para que un dato nuevo en
// la pregunta no se filtre sin querer.
export function setSinRespuestas(numero) {
  const preguntas = buscar(numero);
  if (!preguntas) return null;
  return {
    set: Number(numero),
    aprobacion: APROBACION,
    preguntas: preguntas.map(p => ({
      id: p.id,
      tipo: p.tipo,
      texto: p.texto,
      pista: p.pista,
      opciones: p.opciones.map(o => ({ v: o.v, t: o.t }))
    }))
  };
}

// Acepta 'c' o ['a', 'c']. Descarta lo que no es una opción de la pregunta.
function normalizar(pregunta, valor) {
  const lista = Array.isArray(valor) ? valor : [valor];
  const validas = pregunta.opciones.map(o => o.v);
  return [...new Set(lista)].filter(v => validas.includes(v)).sort();
}

// respuestas: { <id de pregunta>: 'c' | ['a', 'c'] }. Una pregunta sin responder cuenta como mala.
// Devuelve null si el set no existe. `detalle` trae las correctas: sirve para el documento y para
// mostrar el repaso después de enviar, nunca antes.
export function corregir(numero, respuestas) {
  const preguntas = buscar(numero);
  if (!preguntas) return null;
  const r = respuestas && typeof respuestas === 'object' ? respuestas : {};
  const detalle = preguntas.map(p => {
    const respuesta = normalizar(p, Object.hasOwn(r, p.id) ? r[p.id] : null);
    const correctas = [...p.correctas].sort();
    return { id: p.id, ok: respuesta.join() === correctas.join(), respuesta, correctas };
  });
  const buenas = detalle.filter(d => d.ok).length;
  const total = preguntas.length;
  return {
    set: Number(numero),
    buenas,
    total,
    porcentaje: Math.round((buenas / total) * 100),
    // Se compara sin redondear, para que el redondeo nunca apruebe a nadie.
    aprobada: buenas * 100 >= APROBACION * total,
    sinResponder: detalle.filter(d => d.respuesta.length === 0).map(d => d.id),
    detalle
  };
}
