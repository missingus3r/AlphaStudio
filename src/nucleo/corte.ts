/**
 * El corte: pistas y clips de un episodio. Todo en cuadros enteros. Las funciones no cambian lo que reciben: devuelven un
 * corte nuevo que comparte los clips que no se tocaron, o null si el cambio no se puede hacer.
 *
 * En una pista dos clips se pueden superponer por las puntas (eso es la transición), pero no puede haber tres en el mismo
 * cuadro ni uno encerrado en otro.
 */

export type TipoPista = "video" | "audio";
export type Transicion = "fundido" | "negro" | "blanco" | "barridoIzq" | "barridoDer" | "empuje" | "circulo";

export const TRANSICIONES: { tipo: Transicion; nombre: string }[] = [
  { tipo: "fundido", nombre: "Fundido" },
  { tipo: "negro", nombre: "Pasar por negro" },
  { tipo: "blanco", nombre: "Pasar por blanco" },
  { tipo: "barridoIzq", nombre: "Barrido a la izquierda" },
  { tipo: "barridoDer", nombre: "Barrido a la derecha" },
  { tipo: "empuje", nombre: "Empuje" },
  { tipo: "circulo", nombre: "Círculo" },
];

export interface Pista {
  id: string;
  tipo: TipoPista;
  nombre: string;
  /** 0 a 2 (1 = como viene). */
  volumen: number;
  mudo: boolean;
  solo: boolean;
  /** Solo video: no se ve. */
  oculta: boolean;
}

export interface Clip {
  id: string;
  pista: string;
  archivo: string;
  /** Dónde empieza en el corte. */
  inicio: number;
  /** Desde qué cuadro del archivo. */
  desde: number;
  duracion: number;
  volumen: number;
  fadeIn: number;
  fadeOut: number;
  /** Cómo entra, si está superpuesto con el clip anterior. */
  transicion: Transicion;
  /** Sin el sonido propio (al separar el audio). */
  mudo: boolean;
  encaje: "entero" | "llenar";
  /** Los que comparten vínculo se mueven, cortan y borran juntos. */
  vinculo: string | null;
}

/** De arriba hacia abajo como se ven: la primera pista de video tapa a las siguientes. */
export interface Corte {
  pistas: Pista[];
  clips: Clip[];
}

const id = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);
export const fin = (c: Clip) => c.inicio + c.duracion;

export function nuevaPista(tipo: TipoPista, nombre: string): Pista {
  return { id: id(), tipo, nombre, volumen: 1, mudo: false, solo: false, oculta: false };
}

export function nuevoCorte(): Corte {
  return { pistas: [nuevaPista("video", "Video 2"), nuevaPista("video", "Video 1"), nuevaPista("audio", "Diálogos"), nuevaPista("audio", "Efectos"), nuevaPista("audio", "Música")], clips: [] };
}

export function nuevoClip(datos: Pick<Clip, "pista" | "archivo" | "inicio" | "duracion"> & Partial<Clip>): Clip {
  return { id: id(), desde: 0, volumen: 1, fadeIn: 0, fadeOut: 0, transicion: "fundido", mudo: false, encaje: "entero", vinculo: null, ...datos };
}

export const duracionCorte = (c: Corte) => c.clips.reduce((m, x) => Math.max(m, fin(x)), 0);
export const clipsDe = (c: Corte, pista: string) => c.clips.filter((x) => x.pista === pista).sort((a, b) => a.inicio - b.inicio || fin(a) - fin(b));
export const pistasDe = (c: Corte, tipo: TipoPista) => c.pistas.filter((p) => p.tipo === tipo);

/** ¿Están bien puestos los clips de una pista? `lista` ordenada. */
function ordenados(lista: Clip[]): boolean {
  for (let i = 0; i < lista.length; i++) {
    const a = lista[i];
    if (a.inicio < 0 || a.duracion < 1) return false;
    const b = lista[i + 1];
    if (b && b.inicio < fin(a) && (b.inicio <= a.inicio || fin(b) <= fin(a))) return false;
    const c = lista[i + 2];
    if (c && c.inicio < fin(a)) return false;
  }
  return true;
}

export const esValido = (c: Corte, pistas?: Iterable<string>) => [...(pistas ?? c.pistas.map((p) => p.id))].every((p) => ordenados(clipsDe(c, p)));

/** El clip anterior con el que se superpone, y cuántos cuadros. */
export function solape(c: Corte, x: Clip): { con: Clip; cuadros: number } | null {
  let mejor: Clip | null = null;
  for (const o of c.clips) if (o.pista === x.pista && o.id !== x.id && o.inicio < x.inicio && fin(o) > x.inicio) mejor = o;
  return mejor && { con: mejor, cuadros: fin(mejor) - x.inicio };
}
/** Cuántos cuadros pisa el clip siguiente. */
export function solapeSiguiente(c: Corte, x: Clip): number {
  for (const o of c.clips) if (o.pista === x.pista && o.id !== x.id && o.inicio > x.inicio && o.inicio < fin(x)) return fin(x) - o.inicio;
  return 0;
}

/** Los fades no pueden sumar más que el clip. */
function fadesQueEntran(x: Clip): Clip {
  const fadeIn = Math.min(x.fadeIn, x.duracion);
  const fadeOut = Math.min(x.fadeOut, x.duracion - fadeIn);
  return fadeIn === x.fadeIn && fadeOut === x.fadeOut ? x : { ...x, fadeIn, fadeOut };
}

const reemplazar = (c: Corte, nuevos: Map<string, Clip>): Corte => ({ ...c, clips: c.clips.map((x) => nuevos.get(x.id) ?? x) });

/** Primer lugar libre de la pista, desde `inicio` hacia adelante, donde entra `duracion` sin superponerse. */
export function lugarLibre(c: Corte, pista: string, inicio: number, duracion: number): number {
  let en = Math.max(0, inicio);
  for (const x of clipsDe(c, pista)) if (x.inicio < en + duracion && fin(x) > en) en = fin(x);
  return en;
}

/** Pone un clip; si donde cae no entra bien, va al primer lugar libre. */
export function agregarClip(c: Corte, x: Clip): Corte {
  const puesto = { ...c, clips: [...c.clips, x] };
  if (esValido(puesto, [x.pista])) return puesto;
  return { ...c, clips: [...c.clips, { ...x, inicio: lugarLibre(c, x.pista, x.inicio, x.duracion) }] };
}

/** Los ids y los de sus vínculos. */
export function conVinculos(c: Corte, ids: Iterable<string>): Set<string> {
  const r = new Set(ids);
  const v = new Set(c.clips.filter((x) => r.has(x.id) && x.vinculo).map((x) => x.vinculo));
  for (const x of c.clips) if (x.vinculo && v.has(x.vinculo)) r.add(x.id);
  return r;
}

/** Mueve clips en el tiempo y, los que se pueda, de pista. `saltos`: cuántas pistas del mismo tipo hacia abajo. */
export function moverClips(c: Corte, ids: Iterable<string>, delta: number, saltos = 0, guia?: string): Corte | null {
  const elegidos = conVinculos(c, ids);
  const tipoGuia = c.pistas.find((p) => p.id === c.clips.find((x) => x.id === guia)?.pista)?.tipo;
  const minimo = Math.min(...c.clips.filter((x) => elegidos.has(x.id)).map((x) => x.inicio));
  const d = Math.max(delta, -minimo);
  const nuevos = new Map<string, Clip>();
  const tocadas = new Set<string>();
  for (const x of c.clips) {
    if (!elegidos.has(x.id)) continue;
    let pista = x.pista;
    const tipo = c.pistas.find((p) => p.id === x.pista)!.tipo;
    if (saltos && (!tipoGuia || tipo === tipoGuia)) {
      const mias = pistasDe(c, tipo);
      const destino = mias[mias.findIndex((p) => p.id === x.pista) + saltos];
      if (!destino) return null;
      pista = destino.id;
    }
    tocadas.add(pista);
    nuevos.set(x.id, { ...x, inicio: x.inicio + d, pista });
  }
  const r = reemplazar(c, nuevos);
  return esValido(r, tocadas) ? r : null;
}

/**
 * Lleva una punta de un clip a un cuadro. `largo` = cuadros que tiene el archivo (Infinity en las imágenes). Frena en el
 * largo del archivo y en los vecinos. Los vinculados que compartían esa punta acompañan.
 */
export function recortar(c: Corte, clip: string, borde: "inicio" | "fin", cuadro: number, largo: (x: Clip) => number): Corte {
  const base = c.clips.find((x) => x.id === clip);
  if (!base) return c;
  const punta = borde === "inicio" ? base.inicio : fin(base);
  const juntos = [...conVinculos(c, [clip])].map((i) => c.clips.find((x) => x.id === i)!).filter((x) => (borde === "inicio" ? x.inicio : fin(x)) === punta);
  const a = (destino: number): Corte | null => {
    const nuevos = new Map<string, Clip>();
    for (const x of juntos) {
      const n = borde === "inicio" ? { ...x, inicio: destino, desde: x.desde + (destino - x.inicio), duracion: fin(x) - destino } : { ...x, duracion: destino - x.inicio };
      if (n.duracion < 1 || n.inicio < 0) return null;
      if (n.desde < 0) {
        if (largo(x) !== Infinity) return null;
        n.desde = 0;
      }
      if (n.desde + n.duracion > largo(x)) return null;
      nuevos.set(x.id, fadesQueEntran(n));
    }
    const r = reemplazar(c, nuevos);
    return esValido(r, juntos.map((x) => x.pista)) ? r : null;
  };
  const directo = a(cuadro);
  if (directo) return directo;
  // No llega: el cuadro más cercano que sí se puede, buscando a la mitad (de la punta actual hacia el pedido).
  let bien = punta;
  let mal = cuadro;
  while (Math.abs(mal - bien) > 1) {
    const medio = Math.trunc((bien + mal) / 2);
    if (a(medio)) bien = medio;
    else mal = medio;
  }
  return a(bien) ?? c;
}

/** Corta en un cuadro los clips pedidos (o todos los que pasan por ahí). */
export function partir(c: Corte, cuadro: number, ids?: Iterable<string>): Corte {
  const pedidos = ids && conVinculos(c, ids);
  const vinculos = new Map<string, string>();
  let r = c;
  for (const x of c.clips) {
    if (pedidos && !pedidos.has(x.id)) continue;
    if (cuadro <= x.inicio || cuadro >= fin(x)) continue;
    const n = cuadro - x.inicio;
    if (x.vinculo && !vinculos.has(x.vinculo)) vinculos.set(x.vinculo, id());
    const izq = fadesQueEntran({ ...x, duracion: n, fadeOut: 0 });
    const der = fadesQueEntran({ ...x, id: id(), inicio: cuadro, desde: x.desde + n, duracion: x.duracion - n, fadeIn: 0, transicion: "fundido", vinculo: x.vinculo && vinculos.get(x.vinculo)! });
    const prueba = { ...r, clips: r.clips.flatMap((y) => (y.id === x.id ? [izq, der] : [y])) };
    if (esValido(prueba, [x.pista])) r = prueba;
  }
  return r;
}

/** Borra clips. Con `cerrar`, lo que sigue en cada pista se corre a tapar el hueco (si se puede). */
export function borrarClips(c: Corte, ids: Iterable<string>, cerrar = false): Corte {
  const fuera = conVinculos(c, ids);
  const idos = c.clips.filter((x) => fuera.has(x.id));
  let r: Corte = { ...c, clips: c.clips.filter((x) => !fuera.has(x.id)) };
  if (!cerrar) return r;
  for (const x of idos.sort((a, b) => b.inicio - a.inicio)) {
    const libres = clipsDe(r, x.pista);
    // El hueco que queda es lo que ningún otro clip de la pista ocupa.
    const desde = Math.max(x.inicio, ...libres.filter((y) => y.inicio < x.inicio).map(fin));
    const hasta = Math.min(fin(x), ...libres.filter((y) => y.inicio >= x.inicio).map((y) => y.inicio));
    if (hasta <= desde) continue;
    const mover = libres.filter((y) => y.inicio >= hasta).map((y) => y.id);
    if (mover.length) r = moverClips(r, mover, desde - hasta) ?? r;
  }
  return r;
}

/** El clip que está pegado o superpuesto antes de este. */
export function anterior(c: Corte, x: Clip): Clip | null {
  return solape(c, x)?.con ?? c.clips.find((o) => o.pista === x.pista && o.id !== x.id && fin(o) === x.inicio) ?? null;
}

/**
 * Pone (o cambia de largo) la transición con el clip anterior. Usa primero el material que le sobra al anterior, después el
 * que le sobra a este, y si no alcanza corre este clip y los que siguen en la pista. `corridos` = cuántos cuadros.
 */
export function ponerTransicion(c: Corte, clip: string, tipo: Transicion, cuadros: number, largo: (x: Clip) => number): { corte: Corte; corridos: number } | null {
  const x = c.clips.find((y) => y.id === clip);
  const a = x && anterior(c, x);
  if (!x || !a) return null;
  const actual = fin(a) - x.inicio;
  // Que no pise la transición que ya tienen del otro lado, y que a cada clip le quede al menos un cuadro propio.
  const tope = Math.min(a.duracion - (solape(c, a)?.cuadros ?? 0), x.duracion - solapeSiguiente(c, x)) - 1;
  const quiero = Math.max(0, Math.min(Math.round(cuadros), tope));
  let faltan = quiero - actual;
  let nuevoA = a;
  let nuevoX: Clip = { ...x, transicion: tipo };
  let corridos = 0;
  if (faltan > 0) {
    const cola = Math.min(faltan, Math.max(0, largo(a) - (a.desde + a.duracion)));
    nuevoA = { ...a, duracion: a.duracion + cola };
    faltan -= cola;
    const cabeza = largo(x) === Infinity ? Math.min(faltan, x.inicio) : Math.min(faltan, x.desde);
    nuevoX = { ...nuevoX, inicio: x.inicio - cabeza, desde: largo(x) === Infinity ? 0 : x.desde - cabeza, duracion: x.duracion + cabeza };
    faltan -= cabeza;
    corridos = faltan;
  } else if (faltan < 0) {
    // Más corta: se le saca al anterior lo que sobra.
    nuevoA = { ...a, duracion: a.duracion + faltan };
  }
  let r = reemplazar(c, new Map([[a.id, fadesQueEntran(nuevoA)], [x.id, nuevoX]]));
  if (corridos) {
    const m = moverClips(r, r.clips.filter((y) => y.pista === x.pista && y.inicio >= nuevoX.inicio && y.id !== a.id).map((y) => y.id), -corridos);
    if (!m) return null;
    r = m;
  }
  return esValido(r, [x.pista]) ? { corte: r, corridos } : null;
}

/** Copia el sonido de un clip de video a una pista de audio, vinculado, y deja mudo el video. */
export function separarAudio(c: Corte, clip: string): Corte | null {
  const x = c.clips.find((y) => y.id === clip);
  if (!x || x.mudo || c.pistas.find((p) => p.id === x.pista)?.tipo !== "video") return null;
  const vinculo = x.vinculo ?? id();
  for (const p of pistasDe(c, "audio")) {
    const audio: Clip = { ...x, id: id(), pista: p.id, vinculo };
    const r = { ...c, clips: [...c.clips.map((y) => (y.id === clip ? { ...y, mudo: true, vinculo } : y)), audio] };
    if (esValido(r, [p.id])) return r;
  }
  return null;
}

export const cambiarClips = (c: Corte, ids: Iterable<string>, cambio: Partial<Clip> | ((x: Clip) => Partial<Clip>)): Corte => {
  const s = new Set(ids);
  return { ...c, clips: c.clips.map((x) => (s.has(x.id) ? fadesQueEntran({ ...x, ...(typeof cambio === "function" ? cambio(x) : cambio) }) : x)) };
};
export const cambiarPista = (c: Corte, pista: string, cambio: Partial<Pista>): Corte => ({ ...c, pistas: c.pistas.map((p) => (p.id === pista ? { ...p, ...cambio } : p)) });

/** Las de video nuevas van arriba de todo; las de audio, al final. */
export function agregarPista(c: Corte, tipo: TipoPista): Corte {
  const n = pistasDe(c, tipo).length + 1;
  const p = nuevaPista(tipo, `${tipo === "video" ? "Video" : "Audio"} ${n}`);
  return { ...c, pistas: tipo === "video" ? [p, ...c.pistas] : [...c.pistas, p] };
}
export function quitarPista(c: Corte, pista: string): Corte | null {
  const p = c.pistas.find((x) => x.id === pista);
  if (!p || pistasDe(c, p.tipo).length <= 1) return null;
  return { pistas: c.pistas.filter((x) => x.id !== pista), clips: c.clips.filter((x) => x.pista !== pista) };
}

/** Puntas donde conviene pegarse: el inicio, los bordes de los otros clips y el cabezal. */
export function imanes(c: Corte, sin: Set<string>, cabezal: number): number[] {
  const s = new Set([0, cabezal]);
  for (const x of c.clips) if (!sin.has(x.id)) s.add(x.inicio).add(fin(x));
  return [...s];
}

/** Corrige `delta` para que alguna de las `puntas` caiga justo en un imán, si hay uno a menos de `cerca` cuadros. */
export function pegar(delta: number, puntas: number[], iman: number[], cerca: number): { delta: number; en: number | null } {
  let mejor = cerca + 1;
  let r = { delta, en: null as number | null };
  for (const p of puntas)
    for (const i of iman) {
      const d = i - (p + delta);
      if (Math.abs(d) < mejor) {
        mejor = Math.abs(d);
        r = { delta: delta + d, en: i };
      }
    }
  return r;
}

/** El corte (inicio o fin de un clip) más cercano antes o después de un cuadro. */
export function corteVecino(c: Corte, cuadro: number, hacia: 1 | -1): number {
  const puntas = imanes(c, new Set(), 0).sort((a, b) => a - b);
  return hacia > 0 ? (puntas.find((p) => p > cuadro) ?? cuadro) : (puntas.findLast((p) => p < cuadro) ?? 0);
}
