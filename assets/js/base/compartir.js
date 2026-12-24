// Compartir enlaces y abrir documentos PDF, con lo que permite cada teléfono.
import { html } from './vista.js';
import { plataforma } from './instalar.js';
import { abrirHoja, boton } from './ui.js';
import { ErrorApi, TEXTO_SIN_SENAL, anotarConexion } from './api.js';

/** Enlace de WhatsApp. Con `telefono` abre esa conversación; sin él, la persona elige a quién. */
export function enlaceWhatsApp(texto, telefono = '') {
  const numero = String(telefono).replace(/\D/g, '');
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}

export async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    // Navegadores antiguos o sin permiso de portapapeles.
    const area = document.createElement('textarea');
    area.value = texto;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.append(area);
    area.select();
    const listo = document.execCommand('copy');
    area.remove();
    return listo;
  }
}

/**
 * Comparte un enlace con el menú del teléfono; en computador lo copia.
 * Devuelve 'compartido', 'copiado', 'cancelado' o 'fallo'.
 */
export async function compartirEnlace({ titulo, texto, url }) {
  if (navigator.share && plataforma().telefono) {
    try {
      await navigator.share({ title: titulo, text: texto, url });
      return 'compartido';
    } catch (error) {
      if (error.name === 'AbortError') return 'cancelado';
    }
  }
  return (await copiar(texto ? `${texto}\n${url}` : url)) ? 'copiado' : 'fallo';
}

const nombreLimpio = nombre =>
  (nombre || 'documento')
    .replace(/\.pdf$/i, '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() + '.pdf';

/** Baja un PDF y lo devuelve como archivo, para compartirlo. */
export async function bajar(url, nombre) {
  let respuesta;
  try {
    respuesta = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
  } catch {
    anotarConexion(false);
    throw new ErrorApi(TEXTO_SIN_SENAL, { codigo: 'sin-senal' });
  }
  if (!respuesta.ok || !/pdf/.test(respuesta.headers.get('content-type') ?? '')) {
    const datos = await respuesta.json().catch(() => null);
    throw new ErrorApi(datos?.error ?? 'No pudimos abrir el documento. Intenta de nuevo.', {
      estado: respuesta.status,
      codigo: datos?.codigo
    });
  }
  return new File([await respuesta.blob()], nombreLimpio(nombre), { type: 'application/pdf' });
}

/**
 * Abre un PDF: abrirPdf({ url: '/api/archivo?tipo=pdf&id=…', nombre: 'Checklist 13 de enero' }).
 * Llámala directo desde un toque.
 * - App instalada en iPhone: una pestaña nueva abre otra ventana sin la sesión, así que el archivo se
 *   baja y se abre con el menú del teléfono (ver, imprimir, guardar, WhatsApp). Si la bajada demoró
 *   y el iPhone ya olvidó el toque, aparece un botón «Abrir PDF» para tocar de nuevo.
 * - Todo lo demás: pestaña nueva.
 */
export async function abrirPdf({ url, nombre }) {
  const p = plataforma();
  if (!(p.ios && p.instalada)) {
    if (navigator.onLine === false) throw new ErrorApi(TEXTO_SIN_SENAL, { codigo: 'sin-senal' });
    const ancla = document.createElement('a');
    ancla.href = url;
    ancla.target = '_blank';
    ancla.rel = 'noopener';
    document.body.append(ancla);
    ancla.click();
    ancla.remove();
    return 'abierto';
  }
  const archivo = await bajar(url, nombre);
  const envio = { files: [archivo], title: archivo.name };
  if (!navigator.canShare?.(envio))
    throw Error('Este teléfono no puede abrir el PDF desde la app. Ábrela en Safari.');
  try {
    await navigator.share(envio);
    return 'abierto';
  } catch (error) {
    if (error.name === 'AbortError') return 'cancelado';
    if (error.name !== 'NotAllowedError') throw Error('No pudimos abrir el PDF.');
  }
  const hoja = abrirHoja({
    titulo: 'El documento está listo',
    contenido: html`<p class="font-body text-body-md text-light-on-surface-variant">
        ${archivo.name}
      </p>
      ${boton({ texto: 'Abrir PDF', icono: 'description', accion: 'abrir' })}`,
    acciones: {
      // share() tiene que ser lo primero que pasa en el toque: nada de esperas antes.
      abrir: () =>
        navigator.share(envio).then(
          () => hoja.cerrar('abierto'),
          error => error.name === 'AbortError' && hoja.cerrar()
        )
    }
  });
  return (await hoja.cerrada) ?? 'cancelado';
}
