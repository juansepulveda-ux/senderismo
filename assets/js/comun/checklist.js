// Checklist Diario de Operación. Los 12 puntos de la pantalla de salida son los bloques A y B del
// formulario oficial; los bloques C (durante) y D (cierre) los completa la app con lo que se va
// registrando en el día. Así el documento cubre el formulario oficial entero.
// `oficial` y `tituloOficial` son el código y el texto del formulario de chileclimbers.cl.

export const CORREO_RESGUARDO = 'muromallsport@chileclimbers.cl';

export const GRUPOS_CHECKLIST = [
  {
    clave: 'base',
    titulo: 'Preparación en la base',
    oficial: 'A',
    tituloOficial: 'A. Antes de iniciar (Base / preparación)'
  },
  {
    clave: 'ninos',
    titulo: 'Chequeo de los niños',
    oficial: 'B',
    tituloOficial: 'B. Chequeo participantes (inicio de actividad)'
  }
];

// automatico: true → lo calcula el servidor con los datos del día; la persona no lo marca.
export const PUNTOS_CHECKLIST = [
  {
    clave: 'ratio',
    grupo: 'base',
    titulo: 'Cantidad de guías y lista del día',
    detalle: 'Al menos 1 guía cada 6 niños y la lista cerrada',
    automatico: true,
    oficial: 'A1',
    tituloOficial: 'Ratio y lista diaria confirmados'
  },
  {
    clave: 'fichas',
    grupo: 'base',
    titulo: 'Fichas médicas y contactos a mano',
    detalle: 'Las fichas de todos los niños presentes, firmadas',
    automatico: true,
    oficial: 'A2',
    tituloOficial: 'Fichas médicas + contactos de emergencia disponibles'
  },
  {
    clave: 'roles',
    grupo: 'base',
    titulo: 'Roles asignados',
    detalle: 'Líder, primeros auxilios, comunicaciones, equipos',
    automatico: true,
    oficial: 'A3',
    tituloOficial: 'Roles asignados (líder / PA / comunicaciones / equipos)'
  },
  {
    clave: 'botiquin',
    grupo: 'base',
    titulo: 'Botiquín, manta térmica y guantes',
    detalle: 'Solo insumos, sin medicamentos',
    automatico: false,
    oficial: 'A4',
    tituloOficial: 'Botiquín operativo + manta térmica + guantes'
  },
  {
    clave: 'comunicaciones',
    grupo: 'base',
    titulo: 'Comunicaciones probadas',
    detalle: 'Batería, señal y radios',
    automatico: false,
    oficial: 'A5',
    tituloOficial: 'Comunicaciones verificadas'
  },
  {
    clave: 'tiempo',
    grupo: 'base',
    titulo: 'Tiempo revisado',
    detalle: 'Temperatura, lluvia, viento y tormenta. Si cambia, se vuelve a revisar',
    automatico: true,
    oficial: 'A6',
    tituloOficial: 'Meteo revisada + decisión preliminar Go/No-Go'
  },
  {
    clave: 'ruta',
    grupo: 'base',
    titulo: 'Ruta y vías de evacuación revisadas',
    detalle: 'Puntos críticos, por dónde se vuelve y dónde se juntan',
    automatico: false,
    oficial: 'A7',
    tituloOficial: 'Ruta/sector y vías de evacuación revisadas'
  },
  {
    clave: 'agua',
    grupo: 'ninos',
    titulo: 'Agua',
    detalle: 'Al menos 1 litro cada uno',
    automatico: false,
    oficial: 'B1',
    tituloOficial: 'Agua verificada'
  },
  {
    clave: 'sol',
    grupo: 'ninos',
    titulo: 'Protección solar',
    detalle: 'Bloqueador SPF 50+, jockey y lentes',
    automatico: false,
    oficial: 'B2',
    tituloOficial: 'Protección solar completa'
  },
  {
    clave: 'ropa',
    grupo: 'ninos',
    titulo: 'Calzado y ropa',
    detalle: 'Zapatillas con agarre, una capa extra',
    automatico: false,
    oficial: 'B3',
    tituloOficial: 'Calzado y vestimenta adecuados'
  },
  {
    clave: 'charla',
    grupo: 'ninos',
    titulo: 'Charla de seguridad',
    detalle: 'Normas, ritmo, puntos de control, siempre en grupo',
    automatico: false,
    oficial: 'B4',
    tituloOficial: 'Briefing de seguridad realizado'
  },
  {
    clave: 'conteo',
    grupo: 'ninos',
    titulo: 'Conteo inicial, guía puntero y guía cola',
    detalle: 'Se hace justo antes de partir',
    automatico: false,
    oficial: 'B5',
    tituloOficial: 'Conteo inicial y guía puntero/cola (si aplica)'
  }
];

export const CLAVES_CHECKLIST = PUNTOS_CHECKLIST.map(p => p.clave);
export const CLAVES_AUTOMATICAS = PUNTOS_CHECKLIST.filter(p => p.automatico).map(p => p.clave);
export const CLAVES_MANUALES = PUNTOS_CHECKLIST.filter(p => !p.automatico).map(p => p.clave);

export const GRUPOS_SEGUIMIENTO = [
  {
    clave: 'durante',
    titulo: 'Durante la actividad',
    oficial: 'C',
    tituloOficial: 'C. Durante la actividad (control y seguimiento)'
  },
  {
    clave: 'cierre',
    titulo: 'Cierre de la jornada',
    oficial: 'D',
    tituloOficial: 'D. Cierre de jornada (obligatorio)'
  }
];

// `origen` dice de qué dato del día sale cada punto. Los calcula `seguimientoOficial`.
export const PUNTOS_SEGUIMIENTO = [
  {
    clave: 'conteos',
    grupo: 'durante',
    titulo: 'Conteos y grupo junto',
    detalle: 'Ningún niño fuera de supervisión',
    origen: 'conteos',
    oficial: 'C1',
    tituloOficial: 'Conteos periódicos y control de separación del grupo'
  },
  {
    clave: 'hidratacion',
    grupo: 'durante',
    titulo: 'Pausas de agua y cansancio',
    detalle: 'Ritmo según el grupo y pausas programadas',
    origen: 'agua',
    oficial: 'C2',
    tituloOficial: 'Pausas de hidratación y control de fatiga'
  },
  {
    clave: 'clima',
    grupo: 'durante',
    titulo: 'Seguimiento del tiempo',
    detalle: 'Viento, temperatura y lluvia',
    origen: 'tiempo',
    oficial: 'C3',
    tituloOficial: 'Monitoreo meteorológico continuo'
  },
  {
    clave: 'avisos-base',
    grupo: 'durante',
    titulo: 'Avisos a Base',
    detalle: 'Al inicio, a la mitad y al final',
    origen: 'base',
    oficial: 'C4',
    tituloOficial: 'Check-in con Base según hitos'
  },
  {
    clave: 'conducta',
    grupo: 'durante',
    titulo: 'Conducta y convivencia',
    detalle: 'Prevenir conductas peligrosas y bullying',
    origen: 'conducta',
    oficial: 'C5',
    tituloOficial: 'Gestión de conducta y contención'
  },
  {
    clave: 'conteo-final',
    grupo: 'cierre',
    titulo: 'Conteo final y entrega de los niños',
    detalle: 'Cada niño se entrega a una persona autorizada',
    origen: 'entregas',
    oficial: 'D1',
    tituloOficial: 'Conteo final y cierre formal del grupo'
  },
  {
    clave: 'material',
    grupo: 'cierre',
    titulo: 'Material revisado al volver',
    detalle: 'Daños, pérdidas y reposición',
    origen: 'material',
    oficial: 'D2',
    tituloOficial: 'Revisión post de material (daños/pérdidas/reposición)'
  },
  {
    clave: 'incidentes',
    grupo: 'cierre',
    titulo: 'Registro de incidentes',
    detalle: 'Si hubo uno, se completa entre 48 y 72 horas',
    origen: 'incidentes',
    oficial: 'D3',
    tituloOficial: 'Registro de incidentes si corresponde (48–72h)'
  },
  {
    clave: 'pdf-checklist',
    grupo: 'cierre',
    titulo: 'Checklist guardado en PDF',
    detalle: 'Se crea al firmar la decisión de salida',
    origen: 'documentos',
    oficial: 'D4',
    tituloOficial: 'Generar PDF del Checklist'
  },
  {
    clave: 'pdf-registro',
    grupo: 'cierre',
    titulo: 'Registro de jornada guardado en PDF',
    detalle: 'Se crea al firmar el cierre',
    origen: 'documentos',
    oficial: 'D5',
    tituloOficial: 'Completar Registro de Jornada y generar PDF'
  },
  {
    clave: 'resguardo',
    grupo: 'cierre',
    titulo: 'Los dos PDF en resguardo',
    detalle: `Correo oficial de resguardo: ${CORREO_RESGUARDO}`,
    origen: 'resguardo',
    oficial: 'D6',
    tituloOficial: 'Enviar ambos PDFs a resguardo'
  }
];

export const ESTADOS_SEGUIMIENTO = { si: 'Sí', pendiente: 'Pendiente', 'no-aplica': 'No aplica' };

export function puntoChecklist(clave) {
  return PUNTOS_CHECKLIST.find(p => p.clave === clave) || null;
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Completa los bloques C y D con lo que hay registrado en el día (forma 5.4 de la arquitectura).
// Nunca da por hecho algo que no está registrado: si falta el dato, queda «pendiente».
//   incidentes: los de ese día, [{ estado: 'abierto'|'completo' }].
// El envío al correo de resguardo solo vale si alguien lo confirmó (dia.resguardo).
export function seguimientoOficial(dia, { incidentes = [] } = {}) {
  const d = dia || {};
  const eventos = Array.isArray(d.eventos) ? d.eventos : [];
  const de = tipo => eventos.filter(e => e.tipo === tipo);
  const ruta = d.ruta || {};
  const cerro = d.tipoReal !== 'muro';
  const cerrado = Boolean(d.cierre && d.cierre.docId);
  const checklistFirmado = Boolean(d.decision && d.decision.docId);

  const presentes = Object.entries(d.asistencia || {})
    .filter(([, a]) => a && a.estado === 'presente')
    .map(([nid]) => nid);
  const entregados = presentes.filter(nid => (d.entregas || {})[nid]).length;

  const conteos = de('conteo');
  const incompletos = conteos.filter(c => c.completo === false).length;
  const aguas = de('agua').length;
  const avisos = [ruta.salida, ruta.cumbre || ruta.bajada, ruta.llegada].filter(Boolean).length;
  const abiertos = incidentes.filter(i => i.estado !== 'completo').length;
  const material =
    d.cierre && typeof d.cierre.material === 'string' ? d.cierre.material.trim() : '';

  const resultado = {
    conteos: [
      conteos.length ? 'si' : 'pendiente',
      conteos.length
        ? `${plural(conteos.length, 'conteo', 'conteos')}, ` +
          (incompletos
            ? plural(incompletos, 'incompleto', 'incompletos')
            : conteos.length === 1
              ? 'completo'
              : 'todos completos')
        : 'Sin conteos registrados'
    ],
    hidratacion: [
      aguas ? 'si' : 'pendiente',
      aguas ? plural(aguas, 'pausa de agua', 'pausas de agua') : 'Sin pausas de agua registradas'
    ],
    clima: [
      d.tiempo ? 'si' : 'pendiente',
      d.tiempo ? 'Tiempo consultado y guardado' : 'Sin datos del tiempo'
    ],
    // En el muro no hay ruta ni avisos por hitos: el plan los pide para las salidas.
    'avisos-base': cerro
      ? [
          avisos === 3 ? 'si' : 'pendiente',
          `${avisos} de 3 avisos` +
            (de('base').length
              ? ` y ${plural(de('base').length, 'aviso extra', 'avisos extra')}`
              : '')
        ]
      : ['no-aplica', 'Jornada en el muro'],
    // Nadie puede saber esto por los datos: lo respalda la firma del cierre.
    conducta: cerrado
      ? ['si', 'Confirmado al firmar el registro de jornada']
      : ['pendiente', 'Se confirma al firmar el cierre'],
    'conteo-final': [
      presentes.length && entregados === presentes.length ? 'si' : 'pendiente',
      `${entregados} de ${presentes.length} niños entregados`
    ],
    material: [material ? 'si' : 'pendiente', material || 'Falta anotar cómo volvió el material'],
    incidentes: incidentes.length
      ? [
          abiertos ? 'pendiente' : 'si',
          `${plural(incidentes.length, 'incidente', 'incidentes')}, ` +
            (abiertos ? `${abiertos} por completar` : 'con registro completo')
        ]
      : ['no-aplica', 'Sin incidentes registrados'],
    // Un día de muro no lleva checklist de salida. Si iban al cerro y se suspendió, sí está firmado.
    'pdf-checklist': checklistFirmado
      ? ['si', 'Firmado y guardado']
      : cerro
        ? ['pendiente', 'Falta firmar la decisión de salida']
        : ['no-aplica', 'Jornada en el muro'],
    'pdf-registro': [
      cerrado ? 'si' : 'pendiente',
      cerrado ? 'Firmado y guardado' : 'Falta firmar el cierre'
    ],
    resguardo: d.resguardo
      ? ['si', `Enviados a ${CORREO_RESGUARDO}`]
      : [
          'pendiente',
          cerrado && (checklistFirmado || !cerro)
            ? `Guardados en la plataforma. Falta enviarlos a ${CORREO_RESGUARDO}`
            : 'Falta firmar los documentos del día'
        ]
  };

  return PUNTOS_SEGUIMIENTO.map(p => ({
    clave: p.clave,
    grupo: p.grupo,
    titulo: p.titulo,
    oficial: p.oficial,
    tituloOficial: p.tituloOficial,
    estado: resultado[p.clave][0],
    detalle: resultado[p.clave][1]
  }));
}
