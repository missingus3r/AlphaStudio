/** Las cuentas de la línea de tiempo: dónde se dibuja cada cosa y qué hay debajo del puntero. */
import { clipsDe, fin, type Clip, type Corte, type Pista } from "../nucleo/corte";

export const REGLA = 28;
export const ALTO_VIDEO = 68;
export const ALTO_AUDIO = 56;
export const ENTRE = 3;
/** La cinta de arriba del clip, con el nombre. Ahí están las perillas de fade. */
export const CINTA = 17;
const BORDE = 7;

export interface Camara {
  /** Píxeles por cuadro. */
  zoom: number;
  x: number;
  y: number;
}
export interface Fila {
  pista: Pista;
  y: number;
  alto: number;
}

export function filas(c: Corte): Fila[] {
  let y = REGLA + ENTRE;
  return c.pistas.map((pista) => {
    const alto = pista.tipo === "video" ? ALTO_VIDEO : ALTO_AUDIO;
    const f = { pista, y, alto };
    y += alto + ENTRE;
    return f;
  });
}
export const altoTotal = (c: Corte) => {
  const u = filas(c).at(-1);
  return u ? u.y + u.alto + ENTRE : REGLA;
};

export const aCuadro = (px: number, v: Camara) => (px + v.x) / v.zoom;
export const aPx = (cuadro: number, v: Camara) => cuadro * v.zoom - v.x;

/** Dónde va la perilla de cada fade, sin tapar los bordes para recortar. */
export const perillas = (x: Clip, v: Camara) => {
  const [a, b] = [aPx(x.inicio, v), aPx(fin(x), v)];
  return { entra: Math.min(b - 11, Math.max(a + 11, a + x.fadeIn * v.zoom)), sale: Math.max(a + 11, Math.min(b - 11, b - x.fadeOut * v.zoom)) };
};
/** Altura de la línea de volumen adentro de una fila de audio (0 a 200 %). */
export const alturaVolumen = (vol: number, f: Fila) => f.y + CINTA + 4 + (1 - Math.min(2, vol) / 2) * (f.alto - CINTA - 8);
export const volumenEn = (y: number, f: Fila) => Math.min(2, Math.max(0, (1 - (y - f.y - CINTA - 4) / (f.alto - CINTA - 8)) * 2));

export type Zona = "regla" | "vacio" | "clip" | "inicio" | "fin" | "fadeIn" | "fadeOut" | "volumen";
export interface Toque {
  zona: Zona;
  cuadro: number;
  fila?: Fila;
  clip?: Clip;
}

/** Qué hay en un punto del lienzo. */
export function tocar(c: Corte, v: Camara, px: number, py: number): Toque {
  const cuadro = aCuadro(px, v);
  if (py < REGLA) return { zona: "regla", cuadro };
  const y = py + v.y;
  const fila = filas(c).find((f) => y >= f.y - ENTRE / 2 && y < f.y + f.alto + ENTRE / 2);
  if (!fila) return { zona: "vacio", cuadro };
  const lista = clipsDe(c, fila.pista.id);
  const ancho = (x: Clip) => x.duracion * v.zoom;
  const enCinta = y < fila.y + CINTA;
  if (enCinta)
    for (const x of [...lista].reverse()) {
      if (ancho(x) < 44) continue;
      const p = perillas(x, v);
      if (Math.abs(px - p.entra) <= 6) return { zona: "fadeIn", cuadro, fila, clip: x };
      if (Math.abs(px - p.sale) <= 6) return { zona: "fadeOut", cuadro, fila, clip: x };
    }
  // Los bordes: el más cercano; con dos clips pegados, el lado del puntero decide cuál.
  let mejor: { d: number; t: Toque } | null = null;
  for (const x of lista) {
    const b = Math.min(BORDE, ancho(x) / 3);
    const [a, z] = [aPx(x.inicio, v), aPx(fin(x), v)];
    if (px >= a && px <= a + b && (!mejor || px - a < mejor.d)) mejor = { d: px - a, t: { zona: "inicio", cuadro, fila, clip: x } };
    if (px <= z && px >= z - b && (!mejor || z - px < mejor.d)) mejor = { d: z - px, t: { zona: "fin", cuadro, fila, clip: x } };
  }
  if (mejor) return mejor.t;
  const clip = [...lista].reverse().find((x) => cuadro >= x.inicio && cuadro < fin(x));
  if (!clip) return { zona: "vacio", cuadro, fila };
  if (fila.pista.tipo === "audio" && Math.abs(y - alturaVolumen(clip.volumen, fila)) <= 4) return { zona: "volumen", cuadro, fila, clip };
  return { zona: "clip", cuadro, fila, clip };
}

/** Cada cuántos cuadros va una marca de la regla para que los números no se encimen. */
export function pasoRegla(zoom: number, fps: number): number {
  const pasos = [1, 2, 5, 10, fps, fps * 2, fps * 5, fps * 10, fps * 15, fps * 30, fps * 60, fps * 120, fps * 300, fps * 600, fps * 1800];
  return pasos.find((p) => p * zoom >= (p < fps ? 84 : 58)) ?? fps * 3600;
}

/** Los clips que toca un rectángulo (en píxeles del lienzo). */
export function enRectangulo(c: Corte, v: Camara, x0: number, y0: number, x1: number, y1: number): string[] {
  const [a, b] = [aCuadro(Math.min(x0, x1), v), aCuadro(Math.max(x0, x1), v)];
  const [t, u] = [Math.min(y0, y1) + v.y, Math.max(y0, y1) + v.y];
  const fs = filas(c).filter((f) => f.y < u && f.y + f.alto > t).map((f) => f.pista.id);
  return c.clips.filter((x) => fs.includes(x.pista) && x.inicio < b && fin(x) > a).map((x) => x.id);
}
