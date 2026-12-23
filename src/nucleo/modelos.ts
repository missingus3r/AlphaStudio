/**
 * Los modelos de video y de imagen que se le pueden pedir a Claude, con lo que cada uno acepta y lo que cuesta.
 * Los usa Claude con los conectores de la persona (Magnific y ElevenLabs): la app no los llama.
 * Precios y límites sacados de los propios conectores el 23/12/2026; Claude confirma el costo exacto antes de generar.
 */
import { archivoPrincipal, referenciasDe, type Archivo, type Elemento, type Proyecto } from "./modelo";

export type Conector = "Magnific" | "ElevenLabs";
export interface Calidad {
  id: string;
  /** Créditos por segundo en los videos, por imagen en las imágenes. */
  cuesta: number;
}
export interface ModeloIA {
  /** Como lo llama el conector. */
  id: string;
  nombre: string;
  de: string;
  conector: Conector;
  hace: "video" | "imagen";
  uso: "borrador" | "final";
  para: string;
  /** Lo que lo distingue del resto, si hay algo. */
  marca?: string;
  calidades: Calidad[];
  /** La calidad con la que arranca. */
  comun: string;
  segundos: number[];
  formatos: string[];
  /** Cuántas imágenes de referencia acepta (0: ninguna). */
  referencias: number;
  inicio: boolean;
  /** Imagen final; siempre junto con la de inicio. `sinFinal`: calidades en las que no anda. */
  final: boolean;
  sinFinal?: string[];
  sonido: "siempre" | "opcional" | "no";
  /** Lo que suele tardar, en segundos. */
  tarda: number;
  consejo?: string;
}

const hasta = (a: number, b: number, paso = 1) => Array.from({ length: Math.floor((b - a) / paso) + 1 }, (_, i) => a + i * paso);
const SEIS = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"];
const base = { segundos: [] as number[], formatos: SEIS, referencias: 0, inicio: false, final: false, sonido: "no" as const };

export const MODELOS: ModeloIA[] = [
  { ...base, id: "ltx-v2-fast", nombre: "LTX 2 Fast", de: "Lightricks", conector: "ElevenLabs", hace: "video", uso: "borrador", para: "Probar una idea rápido: un plano, una acción.", marca: "El más rápido", calidades: [{ id: "1080p", cuesta: 243 }, { id: "2K", cuesta: 486 }, { id: "4K", cuesta: 972 }], comun: "1080p", segundos: hasta(6, 20, 2), formatos: ["16:9"], inicio: true, sonido: "opcional", tarda: 120, consejo: "Escribí el prompt en tres frases como mucho." },
  { ...base, id: "minimax-video-3_0-max-turbo", nombre: "MiniMax H3 Max Turbo", de: "MiniMax", conector: "Magnific", hace: "video", uso: "borrador", para: "Muchas pruebas gastando poco.", marca: "El más barato", calidades: [{ id: "480p", cuesta: 24 }, { id: "768p", cuesta: 40 }], comun: "768p", segundos: hasta(5, 15), inicio: true, final: true, sonido: "siempre", tarda: 600 },
  { ...base, id: "kling-25", nombre: "Kling 2.5", de: "Kling", conector: "Magnific", hace: "video", uso: "borrador", para: "Movimiento realista entre dos imágenes, sin sonido.", marca: "Buena calidad por lo que cuesta", calidades: [{ id: "720p", cuesta: 28 }, { id: "1080p", cuesta: 65 }], comun: "720p", segundos: [5, 10], formatos: ["16:9", "9:16", "1:1"], inicio: true, final: true, sinFinal: ["720p"], tarda: 600 },
  { ...base, id: "minimax-video-3_0-max", nombre: "MiniMax H3 Max", de: "MiniMax", conector: "Magnific", hace: "video", uso: "borrador", para: "Probar movimiento y puesta con tus personajes.", calidades: [{ id: "480p", cuesta: 50 }, { id: "768p", cuesta: 80 }], comun: "768p", segundos: hasta(5, 15), referencias: 9, inicio: true, final: true, sonido: "siempre", tarda: 600 },
  { ...base, id: "muse-video-2", nombre: "Muse Video 2", de: "Meta", conector: "Magnific", hace: "video", uso: "final", para: "La toma definitiva, con personajes y set iguales a tus fotos.", calidades: [{ id: "720p", cuesta: 75 }], comun: "720p", segundos: hasta(4, 30), referencias: 20, inicio: true, sonido: "siempre", tarda: 180 },
  { ...base, id: "bytedance-seedance-mini-2.0", nombre: "Seedance 2.0 Mini", de: "ByteDance", conector: "Magnific", hace: "video", uso: "final", para: "Acción y cámara con referencias, sin gastar tanto.", marca: "Buena calidad por lo que cuesta", calidades: [{ id: "480p", cuesta: 70 }, { id: "720p", cuesta: 140 }], comun: "720p", segundos: hasta(4, 15), referencias: 9, inicio: true, final: true, sonido: "opcional", tarda: 300 },
  { ...base, id: "kling-40", nombre: "Kling 4.0", de: "Kling", conector: "Magnific", hace: "video", uso: "final", para: "Tomas largas en 4K a partir de una imagen, sin sonido.", calidades: [{ id: "720p", cuesta: 190 }, { id: "1080p", cuesta: 280 }, { id: "4K", cuesta: 730 }], comun: "1080p", segundos: hasta(3, 30), formatos: ["16:9", "9:16", "1:1", "21:9"], inicio: true, final: true, tarda: 600 },
  { ...base, id: "bytedance-seedance-pro-2.0", nombre: "Seedance 2.0", de: "ByteDance", conector: "Magnific", hace: "video", uso: "final", para: "4K con sonido y referencias.", calidades: [{ id: "480p", cuesta: 145 }, { id: "720p", cuesta: 280 }, { id: "1080p", cuesta: 700 }, { id: "4K", cuesta: 1400 }], comun: "720p", segundos: hasta(4, 15), referencias: 9, inicio: true, final: true, sonido: "opcional", tarda: 300 },
  { ...base, id: "bytedance-seedance-pro-2.5", nombre: "Seedance 2.5", de: "ByteDance", conector: "Magnific", hace: "video", uso: "final", para: "Lo más parejo: realismo, labios, movimiento y cámara.", marca: "El mejor, según Magnific", calidades: [{ id: "480p", cuesta: 200 }, { id: "720p", cuesta: 440 }, { id: "1080p", cuesta: 790 }, { id: "4K", cuesta: 1760 }], comun: "720p", segundos: hasta(4, 30), referencias: 30, inicio: true, final: true, sonido: "opcional", tarda: 300 },

  { ...base, id: "imagen-nano-banana-3", nombre: "Nano Banana 3", de: "Google", conector: "Magnific", hace: "imagen", uso: "final", para: "Mantener la cara y la ropa de un personaje entre imágenes.", marca: "El mejor, según Magnific", calidades: [{ id: "1k", cuesta: 50 }, { id: "2k", cuesta: 65 }, { id: "4k", cuesta: 145 }, { id: "8k", cuesta: 435 }], comun: "2k", referencias: 12, tarda: 45 },
  { ...base, id: "gpt-2-6", nombre: "GPT 2.6", de: "OpenAI", conector: "Magnific", hace: "imagen", uso: "final", para: "Imágenes con texto y retoques de fotos.", calidades: [{ id: "1k", cuesta: 80 }, { id: "2k", cuesta: 135 }, { id: "4k", cuesta: 205 }], comun: "2k", referencias: 12, tarda: 40 },
  { ...base, id: "mai-image-2-7", nombre: "MAI Image 2.7", de: "Microsoft", conector: "Magnific", hace: "imagen", uso: "final", para: "Otra mirada, juntando hasta cinco fotos.", calidades: [{ id: "1k", cuesta: 60 }, { id: "2k", cuesta: 230 }], comun: "1k", formatos: SEIS.filter((f) => f !== "21:9"), referencias: 5, tarda: 55 },
];

/** Lo elegido para un pedido. `usa`: qué hacer con las imágenes cuando el modelo acepta las dos cosas. */
export interface Eleccion {
  modelo: string;
  calidad: string;
  segundos: number;
  usa: "referencias" | "inicio";
  /** Ids de archivos. */
  referencias: string[];
  inicio: string | null;
  final: string | null;
  sonido: boolean;
}

export const modeloIA = (id: string | null) => MODELOS.find((m) => m.id === id);
const cercano = (l: number[], n: number) => l.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a), l[0] ?? 0);

/** Las imágenes de donde sale un elemento, y las suyas propias: primero las viñetas, que son el cuadro ya pensado. */
export function imagenesPara(p: Proyecto, e: Elemento): { archivo: Archivo; de: Elemento }[] {
  const refs = referenciasDe(p, e.id).sort((a, b) => Number(b.clase === "storyboard") - Number(a.clase === "storyboard"));
  const l = refs.map((de) => ({ archivo: archivoPrincipal(de), de }));
  const propia = e.archivos.findLast((a) => a.tipo === "imagen");
  return [...l, { archivo: propia, de: e }].filter((x): x is { archivo: Archivo; de: Elemento } => x.archivo?.tipo === "imagen");
}

/** El modelo con el que arranca un pedido: borrador si la escena no tiene ningún video, versión final si ya lo tiene. */
export function modeloInicial(e: Elemento, hace: ModeloIA["hace"]): ModeloIA {
  const id = hace === "imagen" ? "imagen-nano-banana-3" : e.archivos.some((a) => a.tipo === "video") ? "muse-video-2" : "ltx-v2-fast";
  return modeloIA(id)!;
}

/** Lo que conviene para este modelo, conservando lo que ya se había elegido si le sirve. */
export function elegir(m: ModeloIA, p: Proyecto, e: Elemento, antes?: Eleccion): Eleccion {
  const imgs = imagenesPara(p, e);
  const hay = (id: string | null | undefined) => (id && imgs.some((x) => x.archivo.id === id) ? id : null);
  // Lo que venía de un modelo que no daba a elegir no cuenta como elegido.
  const de = modeloIA(antes?.modelo ?? null);
  const usa = !m.referencias ? "inicio" : !m.inicio ? "referencias" : antes && de?.referencias && de.inicio ? antes.usa : "referencias";
  const vineta = imgs.find((x) => x.de.clase === "storyboard")?.archivo.id ?? null;
  const calidad = m.calidades.some((c) => c.id === antes?.calidad) ? antes!.calidad : m.comun;
  const inicio = m.inicio ? (antes ? hay(antes.inicio) : vineta) : null;
  return {
    modelo: m.id,
    calidad,
    segundos: cercano(m.segundos, antes?.segundos || (e.archivos.findLast((a) => a.tipo === "video")?.duracion ?? 6)),
    usa,
    // Sin elegir nada todavía van todas; un modelo con menos lugar se queda con las primeras.
    referencias: (antes?.referencias ?? imgs.filter((x) => x.de.id !== e.id).map((x) => x.archivo.id)).filter(hay),
    inicio,
    final: conFinal(m, calidad) && inicio && antes?.final !== inicio ? hay(antes?.final) : null,
    sonido: m.sonido === "opcional" ? (antes?.sonido ?? true) : m.sonido === "siempre",
  };
}

export const conFinal = (m: ModeloIA, calidad: string) => m.final && !m.sinFinal?.includes(calidad);

export function costo(m: ModeloIA, e: Eleccion): number {
  const c = m.calidades.find((x) => x.id === e.calidad)?.cuesta ?? 0;
  return m.hace === "video" ? c * e.segundos : c;
}

/** El formato del modelo que más se parece al del proyecto. */
export function formatoPara(m: ModeloIA, ancho: number, alto: number): { formato: string; exacto: boolean } {
  const razon = (f: string) => { const [a, b] = f.split(":").map(Number); return Math.log(a / b); };
  const n = Math.log(ancho / alto);
  const formato = m.formatos.reduce((a, b) => (Math.abs(razon(b) - n) < Math.abs(razon(a) - n) ? b : a));
  return { formato, exacto: Math.abs(razon(formato) - n) < 0.03 };
}

export const numero = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const rango = (l: (string | number)[]) => (l.length > 1 ? `${l[0]} a ${l.at(-1)}` : String(l[0]));

/** "720p, 4 a 30 s, 20 referencias o imagen de inicio" */
export function resumen(m: ModeloIA): string {
  const im = [m.referencias ? `${m.referencias} referencias` : "", m.final ? "imagen de inicio y final" : m.inicio ? "imagen de inicio" : ""].filter(Boolean).join(" o ");
  return [rango(m.calidades.map((c) => c.id)), m.segundos.length === 2 ? `${m.segundos.join(" o ")} s` : m.segundos.length ? `${rango(m.segundos)} s` : "", m.hace === "video" && m.sonido === "no" ? "sin sonido" : "", im].filter(Boolean).join(", ");
}
export const precio = (m: ModeloIA) => {
  const c = m.calidades.map((x) => x.cuesta);
  return c.length > 1 ? `${numero(Math.min(...c))} a ${numero(Math.max(...c))}` : numero(c[0]);
};

/** Las líneas del pedido que dicen con qué y cómo generar. */
export function lineasDeModelo(p: Proyecto, e: Elemento, el: Eleccion): string[] {
  const m = modeloIA(el.modelo)!;
  const { formato, exacto } = formatoPara(m, p.ajustes.ancho, p.ajustes.alto);
  const deArchivo = (id: string | null) => imagenesPara(p, e).find((x) => x.archivo.id === id);
  const datos = m.hace === "video" ? [`${el.segundos} segundos`, el.calidad, formato, m.sonido === "no" ? "" : el.sonido ? "con sonido" : "sin sonido"] : [el.calidad];
  const l = [`Modelo: ${m.nombre}, con el conector de ${m.conector} (${m.id}). ${datos.filter(Boolean).join(", ")}.`];
  if (m.hace === "video" && !exacto) l.push(`Este modelo no tiene el formato del proyecto (${p.ajustes.ancho}x${p.ajustes.alto}): dejá lo importante lejos de los bordes.`);
  const refs = el.usa === "referencias" ? el.referencias.slice(0, m.referencias).map(deArchivo).filter((x) => !!x) : [];
  if (refs.length) l.push(`Pasale como referencia: ${refs.map((x) => x.archivo.ruta).join(", ")}.`);
  const [a, b] = el.usa === "inicio" ? [deArchivo(el.inicio), deArchivo(el.final)] : [];
  if (a) l.push(`Imagen de inicio: ${a.archivo.ruta}.${b ? ` Imagen final: ${b.archivo.ruta}.` : ""}`);
  if (m.hace === "video" && !refs.length && imagenesPara(p, e).some((x) => x.archivo.id !== a?.archivo.id && x.archivo.id !== b?.archivo.id && x.de.id !== e.id)) l.push("El resto de las imágenes no se le pueden pasar: miralas y contá en el prompt cómo son los personajes y el lugar.");
  if (m.consejo) l.push(m.consejo);
  l.push(`Calculo unos ${numero(costo(m, el))} créditos de ${m.conector}. Antes de generar, decime el costo exacto y esperá mi sí.`);
  return l;
}
