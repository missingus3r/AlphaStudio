/** De un archivo del proyecto a un clip del corte. */
import { agregarClip, clipsDe, fin, lugarLibre, nuevoClip, pistasDe, type Clip, type Corte, type TipoPista } from "./corte";
import { archivoPrincipal, elemento, type Archivo, type Proyecto } from "./modelo";
import { aCuadros } from "./tiempo";

/** Lo que dura una imagen puesta en el corte. */
export const SEGUNDOS_IMAGEN = 4;

/** Cuadros que tiene un archivo (las imágenes se estiran sin límite). */
export const largoArchivo = (a: Archivo | undefined, fps: number): number => (!a || a.tipo === "imagen" ? Infinity : Math.max(1, Math.floor(a.duracion * fps + 0.001)));
export const pistaPara = (a: Archivo): TipoPista => (a.tipo === "audio" ? "audio" : "video");

export function clipDe(a: Archivo, pista: string, inicio: number, fps: number): Clip {
  const largo = largoArchivo(a, fps);
  return nuevoClip({ pista, archivo: a.id, inicio, duracion: largo === Infinity ? aCuadros(SEGUNDOS_IMAGEN, fps) : largo });
}

/** La pista donde va algo si no se dice cuál: la de video de más abajo, o la primera de audio. */
export const pistaComun = (c: Corte, tipo: TipoPista) => (tipo === "video" ? pistasDe(c, tipo).at(-1) : pistasDe(c, tipo)[0]);

/** Dónde cae un archivo soltado en un cuadro: ahí mismo o en el primer lugar libre que sigue (nunca encima de otro clip). */
export function dondeCae(c: Corte, a: Archivo, pista: string | undefined, cuadro: number, fps: number): { pista: string; inicio: number; duracion: number } | null {
  const tipo = pistaPara(a);
  const destino = c.pistas.find((p) => p.id === pista && p.tipo === tipo) ?? pistaComun(c, tipo);
  if (!destino) return null;
  const { duracion } = clipDe(a, destino.id, 0, fps);
  return { pista: destino.id, inicio: lugarLibre(c, destino.id, cuadro, duracion), duracion };
}

/**
 * Suma, uno atrás del otro, la versión elegida de cada elemento: al final de la pista, o desde un cuadro (en el primer lugar
 * libre). Devuelve cuántos sumó.
 */
export function sumarAlCorte(p: Proyecto, episodio: string, ids: string[], pista?: string, inicio?: number): number {
  let c = p.cortes[episodio];
  if (!c) return 0;
  let n = 0;
  let en = inicio;
  for (const id of ids) {
    const a = archivoPrincipal(elemento(p, id));
    if (!a) continue;
    const tipo = pistaPara(a);
    const pedida = c.pistas.find((x) => x.tipo === tipo && (x.id === pista || x.nombre.toLowerCase() === pista?.toLowerCase()));
    const destino = pedida ?? pistaComun(c, tipo);
    if (!destino) continue;
    const inicio = en === undefined ? Math.max(0, ...clipsDe(c, destino.id).map(fin)) : dondeCae(c, a, destino.id, en, p.ajustes.fps)!.inicio;
    const clip = clipDe(a, destino.id, inicio, p.ajustes.fps);
    c = agregarClip(c, clip);
    if (en !== undefined) en = fin(c.clips.at(-1)!);
    n++;
  }
  p.cortes[episodio] = c;
  return n;
}
