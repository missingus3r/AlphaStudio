/** De los diálogos a las voces: qué se le manda a ElevenLabs, cuánto cuesta y dónde queda cada audio. */
import { archivoPrincipal, crearElemento, elemento, enlazar, type Archivo, type Dialogo, type Elemento, type Proyecto } from "./modelo";

export const MODELO_VOZ = "ElevenLabs v4";

/** La acotación va adelante entre corchetes: así el modelo la actúa en vez de leerla. */
export function textoParaVoz(d: Pick<Dialogo, "texto" | "acotacion">): string {
  const a = d.acotacion.replace(/[[\]()]/g, " ").replace(/[-–—]/g, " ").replace(/\s+/g, " ").trim();
  return `${a ? `[${a}] ` : ""}${d.texto.trim()}`;
}
/** Un crédito por letra. */
export const creditosDe = (l: Pick<Dialogo, "texto" | "acotacion">[]) => l.reduce((n, d) => n + [...textoParaVoz(d)].length, 0);

/** `cambio`: el audio lo hizo la app con un texto que ya no es el de la línea. */
export type EstadoVoz = "falta" | "cambio" | "lista";
export function estadoVoz(p: Proyecto, d: Dialogo): EstadoVoz {
  const a = archivoPrincipal(elemento(p, d.audio));
  if (!a) return "falta";
  return a.modelo.startsWith(MODELO_VOZ) && a.prompt !== textoParaVoz(d) ? "cambio" : "lista";
}
export const lineasDe = (p: Proyecto, episodio: string) => p.dialogos.filter((d) => d.episodio === episodio && d.texto.trim()).sort((a, b) => a.orden - b.orden);
export const vozDe = (p: Proyecto, d: Dialogo) => elemento(p, d.personaje)?.voz;

/** "Ana: ya llegó el barco", corto. */
export function nombreDeLinea(p: Proyecto, d: Dialogo): string {
  const t = d.texto.trim().replace(/\s+/g, " ");
  const corto = t.length > 38 ? `${t.slice(0, 38).replace(/\s+\S*$/, "")}…` : t;
  return `${elemento(p, d.personaje)?.nombre ?? "Voz"}: ${corto}`;
}

/** Suma el audio a su línea: una versión más si ya tenía uno propio, o un sonido nuevo unido al personaje. */
export function sumarVoz(p: Proyecto, linea: string, archivo: Archivo): Elemento | undefined {
  const d = p.dialogos.find((x) => x.id === linea);
  if (!d) return undefined;
  const ya = elemento(p, d.audio);
  // Un audio que comparten varias líneas no se toca: cambiaría lo que dicen las otras.
  if (ya && !p.dialogos.some((x) => x.id !== d.id && x.audio === ya.id)) {
    ya.archivos.push(archivo);
    ya.principal = archivo.id;
    return ya;
  }
  const e = crearElemento(p, "sonido", nombreDeLinea(p, d), d.episodio, [archivo]);
  p.elementos.push(e);
  if (d.personaje) enlazar(p, d.personaje, e.id);
  d.audio = e.id;
  return e;
}

/** Lo que dice el personaje, para probar una voz nueva con su propio texto (ElevenLabs pide entre 100 y 1000 letras). */
export function textoDeMuestra(p: Proyecto, personaje: string): string | null {
  let t = "";
  for (const d of p.dialogos.filter((x) => x.personaje === personaje).sort((a, b) => a.orden - b.orden)) {
    if (t.length + d.texto.length > 400) break;
    t = `${t} ${d.texto.trim()}`.trim();
  }
  return t.length >= 100 ? t : null;
}
