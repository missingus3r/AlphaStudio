/** Las cuentas del mapa: dónde va cada tarjeta, cómo se dibuja una flecha y qué está conectado con qué. */
import type { Clase, Elemento, Enlace, Proyecto } from "./modelo";

export const ANCHO = 176;
export const ALTO = 128;
const PASO_X = ANCHO + 110;
const PASO_Y = ALTO + 26;
type P = { x: number; y: number };

/** De izquierda a derecha, como se produce: referencias; viñetas y sonidos; escenas. */
const COLUMNA: Record<Clase, number> = { personaje: 0, set: 0, objeto: 0, storyboard: 1, sonido: 1, escena: 2 };
const FILAS = 7;

/** Todas las tarjetas en columnas, cada una lo más cerca que se pueda de aquello con lo que está unida. */
export function ordenar(p: Proyecto, lista: Elemento[]): Record<string, P> {
  const r: Record<string, P> = {};
  let x = 0;
  for (const col of [0, 1, 2]) {
    const mios = lista.filter((e) => COLUMNA[e.clase] === col);
    if (!mios.length) continue;
    const altura = (e: Elemento) => {
      const ys = p.enlaces.filter((l) => l.a === e.id && r[l.de]).map((l) => r[l.de].y);
      return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : null;
    };
    const claseN = (e: Elemento) => ["personaje", "set", "objeto", "storyboard", "sonido", "escena"].indexOf(e.clase);
    // Las que cuentan la historia van en su orden; no se reacomodan por las flechas salvo empate.
    const orden = mios.map((e) => ({ e, h: altura(e) })).sort((a, b) => claseN(a.e) - claseN(b.e) || a.e.orden - b.e.orden || (a.h ?? 0) - (b.h ?? 0));
    const tandas = Math.ceil(orden.length / FILAS);
    // Lo que no entra en la columna del medio va abajo: son sonidos, y arriba taparían las flechas de las viñetas.
    const baja = col === 1 && tandas > 1 ? tandas * FILAS - orden.length : 0;
    orden.forEach(({ e }, i) => {
      const t = Math.floor(i / FILAS);
      r[e.id] = { x: x + t * (ANCHO + 24), y: ((i % FILAS) + (t === tandas - 1 ? baja : 0)) * PASO_Y };
    });
    x += (Math.ceil(mios.length / FILAS) - 1) * (ANCHO + 24) + PASO_X;
  }
  return r;
}

/** Posición de cada tarjeta: la guardada, o un lugar libre para las que nunca se pusieron. */
export function puestos(p: Proyecto, lista: Elemento[]): Map<string, P> {
  const r = new Map<string, P>();
  const nuevas = lista.filter((e) => !p.mapa[e.id]);
  if (nuevas.length === lista.length) return new Map(Object.entries(ordenar(p, lista)));
  for (const e of lista) if (p.mapa[e.id]) r.set(e.id, p.mapa[e.id]);
  const choca = (a: P) => [...r.values()].some((b) => Math.abs(a.x - b.x) < ANCHO + 10 && Math.abs(a.y - b.y) < ALTO + 10);
  for (const e of nuevas) {
    const misma = lista.filter((o) => o.clase === e.clase && r.has(o.id)).map((o) => r.get(o.id)!);
    const lugar = misma.length ? { x: misma[0].x, y: Math.max(...misma.map((m) => m.y)) + PASO_Y } : { x: COLUMNA[e.clase] * PASO_X, y: 0 };
    while (choca(lugar)) lugar.y += PASO_Y;
    r.set(e.id, lugar);
  }
  return r;
}

/** A qué altura de la tarjeta llega cada flecha: repartidas, en el orden en que vienen, para que no se tapen. */
export function llegadas(enlaces: Enlace[], alto: (id: string) => number): Map<string, number> {
  const r = new Map<string, number>();
  for (const a of new Set(enlaces.map((l) => l.a))) {
    const suyas = enlaces.filter((l) => l.a === a).sort((x, y) => alto(x.de) - alto(y.de));
    suyas.forEach((l, i) => r.set(l.id, (ALTO * (i + 1)) / (suyas.length + 1)));
  }
  return r;
}

export function curva(a: P, b: P): string {
  const k = Math.max(40, Math.min(160, Math.abs(b.x - a.x) / 2));
  return `M${a.x} ${a.y}C${a.x + k} ${a.y} ${b.x - k} ${b.y} ${b.x} ${b.y}`;
}

/** Todo lo que lleva a un elemento (hacia atrás) y todo lo que sale de él (hacia adelante), con él incluido. */
export function cadena(enlaces: Enlace[], id: string): Set<string> {
  const r = new Set([id]);
  for (const [desde, hasta] of [["a", "de"], ["de", "a"]] as const) {
    const cola = [id];
    const vistos = new Set([id]);
    for (let x = cola.pop(); x; x = cola.pop())
      for (const l of enlaces)
        if (l[desde] === x && !vistos.has(l[hasta])) {
          vistos.add(l[hasta]);
          cola.push(l[hasta]);
          r.add(l[hasta]);
        }
  }
  return r;
}

/** Cámara para que entren todas las tarjetas. */
export function encuadrar(ps: P[], w: number, h: number): { x: number; y: number; z: number } {
  if (!ps.length || w < 10 || h < 10) return { x: 40, y: 40, z: 1 };
  const [x0, y0] = [Math.min(...ps.map((p) => p.x)), Math.min(...ps.map((p) => p.y))];
  const [x1, y1] = [Math.max(...ps.map((p) => p.x)) + ANCHO, Math.max(...ps.map((p) => p.y)) + ALTO];
  const z = Math.min(1.1, Math.max(0.15, Math.min((w - 80) / (x1 - x0), (h - 130) / (y1 - y0))));
  return { z, x: (w - (x1 - x0) * z) / 2 - x0 * z, y: (h - 40 - (y1 - y0) * z) / 2 - y0 * z };
}
