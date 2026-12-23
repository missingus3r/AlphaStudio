/** Lo que se genera con ElevenLabs desde la app: voces de los diálogos, efectos y música. La clave la maneja Rust. */
import { invoke } from "@tauri-apps/api/core";
import { createSignal } from "solid-js";
import { archivoDe, setTrabajo, verElemento, type Importado } from "./acciones";
import { abierto, avisar, cambiar, plano, preparar, proyecto, queFallo } from "./estado";
import { crearElemento, elemento, type Archivo } from "./nucleo/modelo";
import { numero } from "./nucleo/modelos";
import { MODELO_VOZ, nombreDeLinea, sumarVoz, textoParaVoz, vozDe } from "./nucleo/voces";

export interface Cuenta {
  plan: string;
  usados: number;
  tope: number;
  renueva: number | null;
  voces: number;
  topeVoces: number;
}
export interface Voz {
  id: string;
  nombre: string;
  descripcion: string;
  genero: string;
  edad: string;
  acento: string;
  idioma: string;
  muestra: string | null;
}
type Hecho = Importado & { creditos: number | null };

export const [cuenta, setCuenta] = createSignal<Cuenta | string | null>(null);
/** Trae la cuenta, o por qué no se pudo ver. ElevenLabs tarda unos minutos en contar lo recién gastado: vale lo que ya se descontó acá. */
export async function verCuenta(): Promise<void> {
  try {
    const c = await invoke<Cuenta>("eleven_cuenta");
    setCuenta((antes) => (antes && typeof antes !== "string" && antes.renueva === c.renueva ? { ...c, usados: Math.max(c.usados, antes.usados) } : c));
  } catch (e) {
    setCuenta(queFallo(e));
  }
}
export function loQueQueda(): string {
  const c = cuenta();
  if (!c) return "";
  if (typeof c === "string") return c;
  const cuando = c.renueva ? new Date(c.renueva * 1000).toLocaleDateString("es-UY", { day: "numeric", month: "long" }) : "";
  return `Te quedan ${numero(Math.max(0, c.tope - c.usados))} créditos de ElevenLabs${cuando ? `, que se renuevan el ${cuando}` : ""}.`;
}

/** Lo que se está generando ahora. Cerrar la app a mitad de camino gasta los créditos y pierde el audio. */
export const [generando, setGenerando] = createSignal<{ que: string; linea?: string } | null>(null);
let parar = false;
export const pararVoces = () => {
  parar = true;
  avisar("Se termina la que está en curso y para.");
};

async function pedir(nombre: string, pedido: object, prompt: string, modelo: string): Promise<Archivo> {
  if (!cuenta() || typeof cuenta() === "string") await verCuenta();
  const { creditos, ...i } = await invoke<Hecho>("eleven_generar", { nombre, pedido });
  if (creditos) setCuenta((c) => (c && typeof c !== "string" ? { ...c, usados: c.usados + creditos } : c));
  return { ...archivoDe(i), prompt, modelo };
}
function empezar(que: string, linea?: string) {
  setGenerando({ que, linea });
  setTrabajo(que);
}
function terminar() {
  setGenerando(null);
  setTrabajo("");
}

/** Genera la voz de cada línea, una por vez. Cada una se suma apenas llega: si algo corta, lo hecho queda. */
export async function generarVoces(lineas: string[]): Promise<void> {
  if (generando()) return avisar("Ya se está generando algo. Esperá a que termine.", "mal");
  const de = proyecto().id;
  let hechas = 0;
  let ultima = "";
  parar = false;
  try {
    for (const [i, id] of lineas.entries()) {
      if (parar || !abierto() || proyecto().id !== de) break;
      const p = plano();
      const d = p.dialogos.find((x) => x.id === id);
      const voz = d && vozDe(p, d);
      if (!d?.texto.trim() || !voz) continue;
      empezar(lineas.length > 1 ? `Generando la voz ${i + 1} de ${lineas.length}` : "Generando la voz", id);
      const texto = textoParaVoz(d);
      const a = await pedir(nombreDeLinea(p, d), { que: "voz", voz: voz.id, texto }, texto, `${MODELO_VOZ}, voz ${voz.nombre}`);
      if (!abierto() || proyecto().id !== de) {
        avisar(`La última voz quedó en la carpeta sonidos de ${p.nombre}, sin sumar.`, "mal");
        break;
      }
      ultima = cambiar("Generar una voz", (q) => sumarVoz(q, id, a))?.id ?? ultima;
      preparar([a]);
      hechas++;
    }
  } catch (e) {
    avisar(`${hechas ? `Se generaron ${hechas} de ${lineas.length}. ` : ""}${queFallo(e)}`, "mal");
  } finally {
    terminar();
  }
  if (hechas === lineas.length) avisar(hechas === 1 ? "La voz está lista." : `Las ${hechas} voces están listas.`, "bien", hechas === 1 && ultima ? { texto: "Ver", hacer: () => verElemento(ultima) } : undefined);
}

export type PedidoSonido = { que: "efecto"; texto: string; segundos: number | null; bucle: boolean } | { que: "musica"; texto: string; segundos: number; instrumental: boolean };

/** Un efecto o una música: elemento nuevo, o una versión más de `id`. Devuelve si salió. */
export async function crearSonido(o: PedidoSonido, id: string | null): Promise<boolean> {
  if (generando()) {
    avisar("Ya se está generando algo. Esperá a que termine.", "mal");
    return false;
  }
  const p = plano();
  const frase = o.texto.split(/[,.;:\n]/)[0].trim() || o.texto;
  const corto = frase.length > 40 ? frase.slice(0, 40).replace(/\s+\S*$/, "") : frase;
  const nombre = elemento(p, id)?.nombre ?? corto.charAt(0).toUpperCase() + corto.slice(1);
  empezar(o.que === "musica" ? "Generando la música" : "Generando el sonido");
  try {
    const a = await pedir(nombre, o, o.texto, o.que === "musica" ? "ElevenLabs Music" : "ElevenLabs, efectos");
    if (!abierto() || proyecto().id !== p.id) {
      avisar(`El sonido quedó en la carpeta sonidos de ${p.nombre}, sin sumar.`, "mal");
      return true;
    }
    const e = cambiar(`Generar ${nombre}`, (q) => {
      const ya = elemento(q, id);
      if (ya) {
        ya.archivos.push(a);
        ya.principal = a.id;
        return ya.id;
      }
      const n = crearElemento(q, "sonido", nombre, null, [a]);
      n.descripcion = o.texto;
      q.elementos.push(n);
      return n.id;
    });
    preparar([a]);
    avisar(`${nombre}: listo.`, "bien", { texto: "Ver", hacer: () => verElemento(e) });
    return true;
  } catch (x) {
    avisar(queFallo(x), "mal");
    return false;
  } finally {
    terminar();
  }
}

// ---------- Escuchar muestras ----------

/** Qué muestra está sonando. */
export const [suena, setSuena] = createSignal<string | null>(null);
let audio: HTMLAudioElement | undefined;
export function callar(): void {
  audio?.pause();
  audio = undefined;
  setSuena(null);
}
export function escuchar(id: string, url: string): void {
  const era = suena();
  callar();
  if (era === id) return;
  const a = (audio = new Audio(url));
  a.onended = () => audio === a && callar();
  setSuena(id);
  void a.play().catch(() => {
    if (audio !== a) return;
    callar();
    avisar("Esa muestra no se puede escuchar.", "mal");
  });
}
