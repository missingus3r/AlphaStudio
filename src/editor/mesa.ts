/** Lo que comparten las partes del editor: el cabezal, la selección, la cámara de la línea de tiempo y las acciones. */
import { createMemo, createSignal, deep } from "solid-js";
import { avisar, cambiar, cambiarCorte, corte, cortePlano, episodio, plano, proyecto } from "../estado";
import { borrarClips, cambiarClips, conVinculos, duracionCorte, fin, partir, pistasDe, ponerTransicion, separarAudio, TRANSICIONES, anterior, type Clip, type Corte, type Transicion } from "../nucleo/corte";
import { archivoPrincipal, elemento, type Archivo, type Elemento } from "../nucleo/modelo";
import { largoArchivo, sumarAlCorte } from "../nucleo/montar";
import type { Camara } from "./linea";
import type { Motor } from "./motor";

export const [cabezal, setCabezal] = createSignal(0);
export const [seleccion, setSeleccion] = createSignal<string[]>([]);
export const [tocando, setTocando] = createSignal(false);
export const [camara, setCamara] = createSignal<Camara>({ zoom: 0, x: 0, y: 0 });
export const [iman, setIman] = createSignal(true);
/** Lo que se está trayendo del panel de archivos. */
export const [trayendo, setTrayendo] = createSignal<{ ids: string[]; x: number; y: number } | null>(null);

/** Lo que la línea de tiempo ofrece a los demás mientras está en pantalla. */
interface Linea {
  soltar: (ids: string[], x: number, y: number) => void;
  verTodo: () => void;
  acercar: (k: number) => void;
}
export const laLinea: { actual: Linea | null } = { actual: null };

let motor: Motor | null = null;
export const conMotor = (m: Motor | null) => (motor = m);
export const elMotor = () => motor;
export const irA = (cuadro: number) => motor?.irA(Math.min(Math.max(0, cuadro), duracionCorte(cortePlano())));
export const tocarOParar = () => (motor?.tocando ? motor.parar() : void motor?.tocar());

export const fps = () => proyecto().ajustes.fps;
export interface Duenio {
  elemento: Elemento;
  archivo: Archivo;
}
/** Cada archivo del proyecto con su elemento, para no buscarlo clip por clip. */
export const hacerIndice = () =>
  createMemo(() => {
    // `deep` es lo que se entera de los cambios; la foto sola no avisa.
    deep(proyecto().elementos);
    return new Map<string, Duenio>(plano().elementos.flatMap((e) => e.archivos.map((a) => [a.id, { elemento: e, archivo: a }] as const)));
  });

const archivoDe = (id: string): Archivo | undefined => {
  for (const e of plano().elementos) for (const a of e.archivos) if (a.id === id) return a;
};
export const largo = (x: Clip) => largoArchivo(archivoDe(x.archivo), plano().ajustes.fps);

const elegidos = () => {
  const c = cortePlano();
  return seleccion().filter((id) => c.clips.some((x) => x.id === id));
};

export function cortar(): void {
  const c = cortePlano();
  const en = cabezal();
  const ids = elegidos().filter((id) => {
    const x = c.clips.find((y) => y.id === id)!;
    return en > x.inicio && en < fin(x);
  });
  const r = partir(c, en, ids.length ? ids : undefined);
  if (r === c) return avisar("El cabezal no está arriba de ningún clip.", "mal");
  cambiarCorte("Cortar", r);
}
export function borrar(cerrar = false): void {
  const ids = elegidos();
  if (!ids.length) return;
  cambiarCorte(ids.length === 1 ? "Borrar un clip" : `Borrar ${ids.length} clips`, borrarClips(cortePlano(), ids, cerrar));
  setSeleccion([]);
}
export function separarSonido(): void {
  let c: Corte = cortePlano();
  let n = 0;
  for (const id of elegidos()) {
    const x = c.clips.find((y) => y.id === id)!;
    if (!archivoDe(x.archivo)?.audio) continue;
    const r = separarAudio(c, id);
    if (r) {
      c = r;
      n++;
    }
  }
  if (!n) return avisar("Elegí un clip de video con sonido, y que haya lugar en alguna pista de audio.", "mal");
  cambiarCorte("Separar el sonido", c);
}

/** El clip al que se le pone la transición: el elegido, o el que empieza en el corte más cercano al cabezal. */
function paraTransicion(c: Corte): Clip | null {
  const pegado = (x: Clip | undefined) => (x && anterior(c, x) ? x : null);
  for (const id of elegidos()) {
    const x = c.clips.find((y) => y.id === id)!;
    const sigue = c.clips.find((y) => anterior(c, y)?.id === id);
    const r = pegado(x) ?? sigue;
    if (r) return r;
  }
  const visual = new Set(pistasDe(c, "video").map((p) => p.id));
  return c.clips.filter((x) => visual.has(x.pista) && anterior(c, x)).sort((a, b) => Math.abs(a.inicio - cabezal()) - Math.abs(b.inicio - cabezal()))[0] ?? null;
}
/** Pone una transición de medio segundo, o la que se diga. */
export function transicion(tipo: Transicion = "fundido", cuadros?: number, clip?: string, clave = ""): void {
  const c = cortePlano();
  const x = clip ? c.clips.find((y) => y.id === clip) : paraTransicion(c);
  if (!x) return avisar("Para una transición tiene que haber dos clips pegados en la misma pista.", "mal");
  const r = ponerTransicion(c, x.id, tipo, cuadros ?? Math.round(fps() / 2), largo);
  if (!r) return avisar("Ahí no entra una transición: se pisaría con la del otro lado.", "mal");
  cambiarCorte(cuadros === 0 ? "Sacar la transición" : "Poner una transición", r.corte, clave);
  setSeleccion([x.id]);
  if (r.corridos && !clave) avisar(`A los clips no les sobraba material, así que lo que sigue se corrió ${r.corridos} cuadros.`);
}
export const nombreTransicion = (t: Transicion) => TRANSICIONES.find((x) => x.tipo === t)!.nombre;

export function editarClips(que: string, cambio: Partial<Clip> | ((x: Clip) => Partial<Clip>), clave = ""): void {
  cambiarCorte(que, cambiarClips(cortePlano(), elegidos(), cambio), clave);
}
export function elegirTodo(): void {
  setSeleccion(corte().clips.map((x) => x.id));
}
/** Las flechas mueven el cabezal; con clips elegidos y Alt, los clips. */
export const vinculadosDe = (ids: string[]) => [...conVinculos(cortePlano(), ids)];

/** Pone elementos en el corte, en una pista y un cuadro, o al final. */
export function ponerEn(ids: string[], pista?: string, cuadro?: number): void {
  const con = ids.filter((id) => archivoPrincipal(elemento(plano(), id)));
  if (!con.length) return avisar("Todavía no tiene ningún archivo para poner en el corte.", "mal");
  const antes = new Set(cortePlano().clips.map((x) => x.id));
  cambiar(con.length === 1 ? "Poner en el corte" : `Poner ${con.length} clips en el corte`, (p) => sumarAlCorte(p, episodio(), con, pista, cuadro));
  queueMicrotask(() => setSeleccion(cortePlano().clips.filter((x) => !antes.has(x.id)).map((x) => x.id)));
}
