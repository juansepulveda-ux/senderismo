// Teléfonos de emergencia y contactos del plan. Salen de la tabla 1 del Plan de Respuesta ante
// Emergencias (PRE 3.6) y del directorio de la página oficial del programa.
// Son teléfonos de instituciones. Los de personas (Base, administración) van en Ajustes, nunca acá.
// `numero` es como se lee; `marcar` es lo que marca el teléfono.

export const EMERGENCIA = [
  {
    clave: 'samu',
    nombre: 'SAMU',
    numero: '131',
    marcar: '131',
    para: 'Emergencias médicas graves',
    comuna: 'Las Condes',
    fuente: 'PRE 3.6'
  },
  {
    clave: 'bomberos',
    nombre: 'Bomberos',
    numero: '132',
    marcar: '132',
    para: 'Incendios, rescates y emergencias',
    comuna: 'Las Condes',
    fuente: 'PRE 3.6'
  },
  {
    clave: 'carabineros',
    nombre: 'Carabineros',
    numero: '133',
    marcar: '133',
    para: 'Seguridad pública y apoyo operativo',
    comuna: 'Las Condes',
    fuente: 'PRE 3.6'
  },
  {
    clave: 'pdi',
    nombre: 'PDI',
    numero: '134',
    marcar: '134',
    para: 'Investigaciones y apoyo según el caso',
    comuna: 'Las Condes',
    fuente: 'PRE 3.6'
  },
  {
    clave: 'conaf',
    nombre: 'CONAF',
    numero: '130',
    marcar: '130',
    para: 'Incendios forestales',
    comuna: 'Región Metropolitana',
    fuente: 'PRE 3.6'
  },
  {
    clave: 'seguridad-las-condes',
    nombre: 'Seguridad Las Condes',
    numero: '1402',
    marcar: '1402',
    para: 'Seguridad municipal, Morro las Papas',
    comuna: 'Las Condes',
    fuente: 'Página del programa, directorio de emergencia'
  },
  {
    clave: 'seguridad-lo-barnechea',
    nombre: 'Seguridad Lo Barnechea',
    numero: '1405',
    marcar: '1405',
    para: 'Seguridad municipal, Jurassic',
    comuna: 'Lo Barnechea',
    fuente: 'Página del programa, directorio de emergencia'
  }
];

export const CONTACTOS_PLAN = [
  {
    clave: 'mall-sport',
    nombre: 'Control Mall Sport',
    numero: '2 2429 3015',
    marcar: '+56224293015',
    para: 'Control del recinto',
    comuna: 'Las Condes',
    fuente: 'Página del programa, directorio de emergencia'
  },
  {
    clave: 'clinica-alemana',
    nombre: 'Clínica Alemana',
    numero: '2 2210 1111',
    marcar: '+56222101111',
    para: 'Urgencias generales, pediátricas y trauma',
    comuna: 'Vitacura y Lo Barnechea',
    fuente: 'PRE 3.6'
  },
  {
    clave: 'clinica-las-condes',
    nombre: 'Clínica Las Condes',
    numero: '2 2210 4000',
    marcar: '+56222104000',
    para: 'Urgencias y atención especializada',
    comuna: 'Las Condes',
    fuente: 'PRE 3.6'
  },
  {
    clave: 'clinica-uandes',
    nombre: 'Clínica U. Andes',
    // El PRE de 2026 decía 2 2610 8000; el de la Superintendencia de Salud es este.
    numero: '2 2618 3000',
    marcar: '+56226183000',
    para: 'Urgencias, pediatría y traumatología',
    comuna: 'Las Condes',
    fuente: 'PRE 3.6'
  },
  {
    clave: 'clinica-cordillera',
    nombre: 'Clínica Cordillera',
    numero: '2 2953 6000',
    marcar: '+56229536000',
    para: 'Atención médica general y urgencias',
    comuna: 'Las Condes',
    fuente: 'PRE 3.6'
  },
  {
    clave: 'samu-lo-barnechea',
    nombre: 'SAMU Lo Barnechea',
    numero: '2 2757 3443',
    marcar: '+56227573443',
    para: 'Atención médica general y urgencias',
    comuna: 'Lo Barnechea',
    fuente: 'PRE 3.6'
  },
  // El plan trae este número con 13 dígitos: no existe así en Chile. Se muestra igual que en el
  // documento, pero sin botón de llamada, para que nadie pierda tiempo en una urgencia.
  {
    clave: 'sapu-lo-barnechea',
    nombre: 'SAPU Lo Barnechea',
    numero: '2 2755 3443 8000',
    marcar: null,
    revisar: 'El número del plan tiene dígitos de más. Hay que confirmarlo.',
    para: 'Atención médica general y urgencias',
    comuna: 'Lo Barnechea',
    fuente: 'PRE 3.6'
  },
  {
    clave: 'enel',
    nombre: 'Enel',
    numero: '600 696 0000',
    marcar: '6006960000',
    para: 'Cables caídos y cortes de luz',
    comuna: 'Región Metropolitana',
    fuente: 'PRE 3.6'
  }
];

export const TELEFONOS = [...EMERGENCIA, ...CONTACTOS_PLAN];

export function telefono(claveONumero) {
  const v = String(claveONumero);
  return TELEFONOS.find(t => t.clave === v || t.marcar === v) || null;
}

// Dirección para un enlace de llamada, o null si ese número no se puede marcar.
export function enlaceLlamada(t) {
  return t && t.marcar ? `tel:${t.marcar}` : null;
}
