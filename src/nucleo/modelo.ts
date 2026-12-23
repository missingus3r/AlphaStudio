/** El proyecto: lo que se guarda en proyecto.json. Todo lo de acá es puro (sin interfaz ni archivos). */
import type { Corte } from "./corte";
import { nuevoCorte } from "./corte";

export const FORMATO = 1;

export type Clase = "personaje" | "set" | "objeto" | "storyboard" | "escena" | "sonido";
export type TipoArchivo = "imagen" | "video" | "audio";

export interface InfoClase {
  clase: Clase;
  uno: string;
  varios: string;
  carpeta: string;
  /** Lo nuevo de esta clase, ¿es de todos los episodios o del que está abierto? */
  compartido: boolean;
  vacio: string;
}

export const CLASES: InfoClase[] = [
  { clase: "personaje", uno: "Personaje", varios: "Personajes", carpeta: "personajes", compartido: true, vacio: "Arrastrá acá las fotos de referencia de cada personaje." },
  { clase: "set", uno: "Set", varios: "Sets", carpeta: "sets", compartido: true, vacio: "Los lugares donde pasa la historia: arrastrá sus imágenes." },
  { clase: "objeto", uno: "Objeto", varios: "Objetos", carpeta: "objetos", compartido: true, vacio: "Utilería, vestuario, vehículos, estilos: lo que se repite entre tomas." },
  { clase: "storyboard", uno: "Viñeta", varios: "Storyboards", carpeta: "storyboards", compartido: false, vacio: "Arrastrá las viñetas en orden. Después las podés mover." },
  { clase: "escena", uno: "Escena", varios: "Escenas", carpeta: "escenas", compartido: false, vacio: "Arrastrá los videos, o creá la escena vacía y pedísela a Claude." },
  { clase: "sonido", uno: "Sonido", varios: "Sonidos", carpeta: "sonidos", compartido: true, vacio: "Música, efectos, ambientes y voces." },
];
export const infoClase = (c: Clase) => CLASES.find((x) => x.clase === c)!;
export const esClase = (x: unknown): x is Clase => CLASES.some((c) => c.clase === x);

export interface Archivo {
  id: string;
  /** Relativa a la carpeta del proyecto, con "/". */
  ruta: string;
  tipo: TipoArchivo;
  nombre: string;
  /** Segundos (0 en las imágenes). */
  duracion: number;
  ancho: number;
  alto: number;
  audio: boolean;
  /** WebView2 no lo reproduce, o es muy grande: el visor usa la copia liviana. */
  liviano: boolean;
  prompt: string;
  modelo: string;
  creado: number;
}

export interface Elemento {
  id: string;
  clase: Clase;
  nombre: string;
  descripcion: string;
  /** null = de toda la serie. */
  episodio: string | null;
  orden: number;
  /** Versiones, de la más vieja a la más nueva. */
  archivos: Archivo[];
  /** Versión elegida. */
  principal: string | null;
  /** Solo personajes: su voz de ElevenLabs. */
  voz?: { id: string; nombre: string };
}

/** `de` es la referencia y `a` es lo que salió de ella. */
export interface Enlace {
  id: string;
  de: string;
  a: string;
}

export interface Dialogo {
  id: string;
  episodio: string;
  escena: string | null;
  personaje: string | null;
  texto: string;
  acotacion: string;
  audio: string | null;
  orden: number;
}

export interface Episodio {
  id: string;
  nombre: string;
  sinopsis: string;
}
export interface Temporada {
  id: string;
  nombre: string;
  episodios: Episodio[];
}

export interface Ajustes {
  ancho: number;
  alto: number;
  fps: number;
}

export interface Proyecto {
  formato: number;
  id: string;
  nombre: string;
  tipo: "pelicula" | "serie";
  creado: number;
  modificado: number;
  ajustes: Ajustes;
  temporadas: Temporada[];
  elementos: Elemento[];
  enlaces: Enlace[];
  dialogos: Dialogo[];
  mapa: Record<string, { x: number; y: number }>;
  cortes: Record<string, Corte>;
}

export const nuevoId = (): string => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

export function nuevoProyecto(nombre: string, tipo: Proyecto["tipo"], ajustes: Ajustes, ahora = Date.now()): Proyecto {
  const ep: Episodio = { id: nuevoId(), nombre: tipo === "serie" ? "Episodio 1" : nombre, sinopsis: "" };
  return {
    formato: FORMATO,
    id: nuevoId(),
    nombre,
    tipo,
    creado: ahora,
    modificado: ahora,
    ajustes,
    temporadas: [{ id: nuevoId(), nombre: tipo === "serie" ? "Temporada 1" : "", episodios: [ep] }],
    elementos: [],
    enlaces: [],
    dialogos: [],
    mapa: {},
    cortes: { [ep.id]: nuevoCorte() },
  };
}

export const episodios = (p: Proyecto): Episodio[] => p.temporadas.flatMap((t) => t.episodios);

/** "T1 E3 · Nombre" en una serie; el nombre solo en una película. */
export function nombreEpisodio(p: Proyecto, id: string | null): string {
  if (id === null) return p.tipo === "serie" ? "Toda la serie" : "";
  for (const [i, t] of p.temporadas.entries()) {
    const n = t.episodios.findIndex((e) => e.id === id);
    if (n < 0) continue;
    const e = t.episodios[n];
    if (p.tipo === "pelicula") return e.nombre;
    const generico = e.nombre === `Episodio ${n + 1}`;
    const cual = p.temporadas.length > 1 ? `T${i + 1} E${n + 1}` : `E${n + 1}`;
    return generico ? (p.temporadas.length > 1 ? cual : e.nombre) : `${cual} ${e.nombre}`;
  }
  return "";
}

export const elemento = (p: Proyecto, id: string | null | undefined) => (id ? p.elementos.find((e) => e.id === id) : undefined);
export const archivoPrincipal = (e: Elemento | undefined): Archivo | undefined => e && (e.archivos.find((a) => a.id === e.principal) ?? e.archivos.at(-1));

export function buscarArchivo(p: Proyecto, id: string): { elemento: Elemento; archivo: Archivo } | undefined {
  for (const e of p.elementos) {
    const a = e.archivos.find((x) => x.id === id);
    if (a) return { elemento: e, archivo: a };
  }
  return undefined;
}

/** Los de una clase que se ven en un episodio: los suyos y los de toda la serie, en orden. */
export function elementosDe(p: Proyecto, clase: Clase | null, episodio: string | null): Elemento[] {
  return p.elementos
    .filter((e) => (!clase || e.clase === clase) && (episodio === null || e.episodio === null || e.episodio === episodio))
    .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, "es"));
}

export const referenciasDe = (p: Proyecto, id: string) => p.enlaces.filter((l) => l.a === id).map((l) => elemento(p, l.de)).filter((e): e is Elemento => !!e);
export const usadoEn = (p: Proyecto, id: string) => p.enlaces.filter((l) => l.de === id).map((l) => elemento(p, l.a)).filter((e): e is Elemento => !!e);

export function crearElemento(p: Proyecto, clase: Clase, nombre: string, episodio: string | null, archivos: Archivo[] = []): Elemento {
  const orden = p.elementos.reduce((m, e) => Math.max(m, e.orden), 0) + 1;
  return { id: nuevoId(), clase, nombre, descripcion: "", episodio, orden, archivos, principal: archivos.at(-1)?.id ?? null };
}

/** Une dos elementos. No repite, no une algo consigo mismo ni arma un ida y vuelta. */
export function enlazar(p: Proyecto, de: string, a: string): boolean {
  if (de === a || !elemento(p, de) || !elemento(p, a)) return false;
  if (p.enlaces.some((l) => (l.de === de && l.a === a) || (l.de === a && l.a === de))) return false;
  p.enlaces.push({ id: nuevoId(), de, a });
  return true;
}

/** Saca un elemento y todo lo que lo nombra (enlaces, mapa, diálogos, clips). El archivo queda en la carpeta. */
export function quitarElemento(p: Proyecto, id: string): void {
  const e = elemento(p, id);
  if (!e) return;
  const ids = new Set(e.archivos.map((a) => a.id));
  p.elementos = p.elementos.filter((x) => x.id !== id);
  p.enlaces = p.enlaces.filter((l) => l.de !== id && l.a !== id);
  delete p.mapa[id];
  for (const d of p.dialogos) {
    if (d.escena === id) d.escena = null;
    if (d.personaje === id) d.personaje = null;
    if (d.audio === id) d.audio = null;
  }
  for (const c of Object.values(p.cortes)) c.clips = c.clips.filter((x) => !ids.has(x.archivo));
}

/** ¿Cuántos clips usan este elemento? (para avisar antes de quitarlo) */
export function clipsQueUsan(p: Proyecto, e: Elemento): number {
  const ids = new Set(e.archivos.map((a) => a.id));
  return Object.values(p.cortes).reduce((n, c) => n + c.clips.filter((x) => ids.has(x.archivo)).length, 0);
}

export function agregarEpisodio(p: Proyecto, temporada: string): Episodio | undefined {
  const t = p.temporadas.find((x) => x.id === temporada);
  if (!t) return undefined;
  const ep: Episodio = { id: nuevoId(), nombre: `Episodio ${t.episodios.length + 1}`, sinopsis: "" };
  t.episodios.push(ep);
  p.cortes[ep.id] = nuevoCorte();
  return ep;
}

export function agregarTemporada(p: Proyecto): Temporada {
  const t: Temporada = { id: nuevoId(), nombre: `Temporada ${p.temporadas.length + 1}`, episodios: [] };
  p.temporadas.push(t);
  agregarEpisodio(p, t.id);
  return t;
}

/** Saca un episodio con su corte y sus diálogos; sus escenas y viñetas pasan a ser de toda la serie, no se pierden. */
export function quitarEpisodio(p: Proyecto, id: string): boolean {
  if (episodios(p).length <= 1) return false;
  for (const t of p.temporadas) t.episodios = t.episodios.filter((e) => e.id !== id);
  p.temporadas = p.temporadas.filter((t) => t.episodios.length > 0);
  for (const e of p.elementos) if (e.episodio === id) e.episodio = null;
  p.dialogos = p.dialogos.filter((d) => d.episodio !== id);
  delete p.cortes[id];
  return true;
}

/** Rutas de los archivos que el proyecto nombra (para encontrar los que sobran). */
export const rutasUsadas = (p: Proyecto): string[] => p.elementos.flatMap((e) => e.archivos.map((a) => a.ruta));

/** Lee proyecto.json con cuidado: completa lo que falte y no acepta uno de una versión más nueva. */
export function leerProyecto(crudo: unknown): Proyecto {
  const p = crudo as Partial<Proyecto> | null;
  if (!p || typeof p !== "object" || typeof p.id !== "string" || !Array.isArray(p.temporadas)) throw new Error("El archivo del proyecto no se entiende.");
  if ((p.formato ?? 1) > FORMATO) throw new Error("Este proyecto se guardó con una versión más nueva de AlphaStudio. Actualizá la app para abrirlo.");
  const base = nuevoProyecto(p.nombre ?? "Sin nombre", p.tipo ?? "pelicula", { ancho: 1920, alto: 1080, fps: 24 });
  const r: Proyecto = { ...base, ...p, ajustes: { ...base.ajustes, ...p.ajustes }, cortes: { ...(p.cortes ?? {}) } } as Proyecto;
  if (!episodios(r).length) r.temporadas = base.temporadas;
  for (const e of episodios(r)) r.cortes[e.id] ??= nuevoCorte();
  return r;
}
