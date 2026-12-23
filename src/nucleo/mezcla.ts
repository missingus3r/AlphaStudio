/**
 * Qué se ve y qué se oye en cada cuadro. El visor usa esto; la exportación (src-tauri/src/exportar) hace las mismas cuentas:
 * si cambia una curva acá, cambiarla allá.
 */
import { clipsDe, fin, type Clip, type Corte, type Pista, type Transicion } from "./corte";

/** Curva de los fundidos de sonido: seno de un cuarto de vuelta (la suma de los dos lados no pierde fuerza). */
const curva = (x: number) => Math.sin((Math.min(1, Math.max(0, x)) * Math.PI) / 2);

/** Volumen de un clip en un cuadro (puede ser fraccionario), sin contar el de la pista. */
export function gananciaClip(c: Corte, x: Clip, cuadro: number): number {
  const t = cuadro - x.inicio;
  if (t < 0 || t >= x.duracion || x.mudo) return 0;
  let g = x.volumen;
  if (x.fadeIn) g *= curva(t / x.fadeIn);
  if (x.fadeOut) g *= curva((x.duracion - t) / x.fadeOut);
  for (const o of c.clips) {
    if (o.pista !== x.pista || o.id === x.id) continue;
    if (o.inicio < x.inicio && fin(o) > x.inicio) {
      const n = fin(o) - x.inicio;
      if (t < n) g *= curva(t / n);
    } else if (o.inicio > x.inicio && o.inicio < fin(x)) {
      const n = fin(x) - o.inicio;
      const r = x.duracion - t;
      if (r < n) g *= curva(r / n);
    }
  }
  return g;
}

/** Una pista suena si no está muda y, si hay alguna en «solo», es una de esas. */
export function gananciaPista(c: Corte, p: Pista): number {
  if (p.mudo) return 0;
  if (c.pistas.some((o) => o.solo) && !p.solo) return 0;
  return p.volumen;
}

/** Opacidad por los fades (en video, el fade va de y hacia lo que hay debajo). */
export function opacidadClip(x: Clip, cuadro: number): number {
  const t = cuadro - x.inicio;
  let o = 1;
  if (x.fadeIn && t < x.fadeIn) o = Math.min(o, t / x.fadeIn);
  const queda = x.duracion - t;
  if (x.fadeOut && queda <= x.fadeOut) o = Math.min(o, (queda - 1) / x.fadeOut);
  return Math.max(0, o);
}

export interface Capa {
  clip: Clip;
  opacidad: number;
  /** El que entra, si hay una transición en este cuadro. `avance` va de 0 a 1. */
  entra?: { clip: Clip; opacidad: number; tipo: Transicion; avance: number };
}

/** Lo que se dibuja en un cuadro, de abajo hacia arriba. */
export function capasEn(c: Corte, cuadro: number): Capa[] {
  const r: Capa[] = [];
  for (const p of c.pistas.filter((x) => x.tipo === "video" && !x.oculta).reverse()) {
    const aca = clipsDe(c, p.id).filter((x) => x.inicio <= cuadro && cuadro < fin(x));
    const [a, b] = aca;
    if (!a) continue;
    if (!b) r.push({ clip: a, opacidad: opacidadClip(a, cuadro) });
    else r.push({ clip: a, opacidad: opacidadClip(a, cuadro), entra: { clip: b, opacidad: opacidadClip(b, cuadro), tipo: b.transicion, avance: (cuadro - b.inicio) / (fin(a) - b.inicio) } });
  }
  return r;
}
