/** Lo que se hace con el proyecto: importar, sumar versiones, quitar, y atender lo que deja Claude en `entrada/`. */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { createSignal } from "solid-js";
import { abierto, avisar, cambiar, deshacer, elegido, episodio, plano, preparar, proyecto, queFallo, setClase, setElegido, setVista } from "./estado";
import { aplicarPedido, revisarPedido } from "./nucleo/entrada";
import { archivoPrincipal, clipsQueUsan, crearElemento, elemento, enlazar, infoClase, nuevoId, quitarElemento, type Archivo, type Clase, type Elemento, type TipoArchivo } from "./nucleo/modelo";
import { sumarAlCorte } from "./nucleo/montar";
import { preguntar } from "./ui";

export interface Importado {
  ruta: string;
  nombre: string;
  tipo: TipoArchivo;
  duracion: number;
  ancho: number;
  alto: number;
  audio: boolean;
  liviano: boolean;
}
export interface Suelto {
  ruta: string;
  nombre: string;
  tipo: TipoArchivo | "otro";
}

export const archivoDe = (i: Importado): Archivo => ({ id: nuevoId(), ...i, prompt: "", modelo: "", creado: Date.now() });

/** "Copiando 3 de 8", o vacío. */
export const [trabajo, setTrabajo] = createSignal("");

const EXTENSIONES = ["png", "jpg", "jpeg", "webp", "gif", "avif", "bmp", "tif", "tiff", "mp4", "mov", "m4v", "webm", "mkv", "avi", "mts", "mp3", "wav", "m4a", "aac", "ogg", "opus", "flac", "aif", "aiff"];

/** Qué clase le toca a un archivo si no se dijo ninguna. */
export const claseComun = (tipo: Suelto["tipo"]): Clase => (tipo === "video" ? "escena" : tipo === "audio" ? "sonido" : "storyboard");
export const propioDelEpisodio = (c: Clase) => (infoClase(c).compartido ? null : episodio());

/** Copia los archivos al proyecto, uno por uno; los que no sirven se avisan y no frenan al resto. */
async function copiar(sueltos: { ruta: string; carpeta: string }[]): Promise<Archivo[]> {
  const listos: Archivo[] = [];
  const mal: string[] = [];
  for (const [i, s] of sueltos.entries()) {
    setTrabajo(sueltos.length > 1 ? `Copiando ${i + 1} de ${sueltos.length}` : "Copiando");
    try {
      listos.push(archivoDe(await invoke<Importado>("importar", { origen: s.ruta, carpeta: s.carpeta })));
    } catch (e) {
      mal.push(queFallo(e));
    }
  }
  setTrabajo("");
  if (mal.length) avisar(mal.length === 1 ? mal[0] : `${mal.length} archivos no se pudieron sumar. ${mal[0]}`, "mal");
  return listos;
}

/** Suma archivos de afuera como elementos nuevos (uno por archivo). `c` null: según lo que sea cada uno. */
export async function importar(rutas: string[], c: Clase | null): Promise<string[]> {
  const sueltos = await invoke<Suelto[]>("desplegar", { rutas });
  if (!sueltos.length) {
    avisar("En esa carpeta no hay imágenes, videos ni audios.", "mal");
    return [];
  }
  const de = proyecto().id;
  const plan = sueltos.map((s) => ({ ruta: s.ruta, clase: c ?? claseComun(s.tipo) }));
  const ids: string[] = [];
  const archivos: { clase: Clase; archivo: Archivo }[] = [];
  for (const k of [...new Set(plan.map((x) => x.clase))])
    for (const a of await copiar(plan.filter((x) => x.clase === k).map((x) => ({ ruta: x.ruta, carpeta: infoClase(k).carpeta })))) archivos.push({ clase: k, archivo: a });
  if (!archivos.length || !abierto() || proyecto().id !== de) return [];
  cambiar(archivos.length === 1 ? `Sumar ${archivos[0].archivo.nombre}` : `Sumar ${archivos.length} archivos`, (p) => {
    for (const { clase, archivo } of archivos) {
      const e = crearElemento(p, clase, archivo.nombre, propioDelEpisodio(clase), [archivo]);
      p.elementos.push(e);
      ids.push(e.id);
    }
  });
  preparar(archivos.map((x) => x.archivo));
  return ids;
}

export async function elegirEImportar(c: Clase | null): Promise<void> {
  const r = await open({ multiple: true, title: "Sumar al proyecto", filters: [{ name: "Imágenes, videos y audios", extensions: EXTENSIONES }] });
  if (!r) return;
  const ids = await importar(r, c);
  if (ids.length === 1) setElegido(ids[0]);
}

/** Archivos nuevos como versiones de un elemento que ya está; la última queda elegida. */
export async function sumarVersiones(id: string, rutas: string[]): Promise<void> {
  const e = elemento(proyecto(), id);
  if (!e) return;
  const nombre = e.nombre;
  const nuevos = await copiar(rutas.map((ruta) => ({ ruta, carpeta: infoClase(e.clase).carpeta })));
  if (!nuevos.length || !elemento(proyecto(), id)) return;
  cambiar(`Versión nueva de ${nombre}`, (p) => {
    const x = elemento(p, id)!;
    x.archivos.push(...nuevos);
    x.principal = nuevos.at(-1)!.id;
  });
  preparar(nuevos);
}
export async function elegirVersion(id: string): Promise<void> {
  const r = await open({ multiple: true, title: "Sumar una versión", filters: [{ name: "Imágenes, videos y audios", extensions: EXTENSIONES }] });
  if (r) await sumarVersiones(id, r);
}

export function crearVacio(c: Clase): void {
  const n = proyecto().elementos.filter((e) => e.clase === c).length + 1;
  const id = cambiar(`Crear ${infoClase(c).uno.toLowerCase()}`, (p) => {
    const e = crearElemento(p, c, `${infoClase(c).uno} ${n}`, propioDelEpisodio(c));
    p.elementos.push(e);
    return e.id;
  });
  setElegido(id);
}

export async function quitar(e: Elemento): Promise<void> {
  const { id, nombre } = e;
  const n = clipsQueUsan(plano(), plano().elementos.find((x) => x.id === id)!);
  if (n > 0 && !(await preguntar({ titulo: `¿Quitar ${nombre}?`, texto: `Está puesto en ${n === 1 ? "un clip" : `${n} clips`} del corte, que también se van a sacar. El archivo queda en la carpeta del proyecto y lo podés deshacer.`, si: "Quitar" }))) return;
  if (elegido() === id) setElegido(null);
  cambiar(`Quitar ${nombre}`, (p) => quitarElemento(p, id));
  avisar(`Quitaste ${nombre}. El archivo sigue en la carpeta.`, "bien", { texto: "Deshacer", hacer: deshacer });
}

export function unir(de: string, a: string): boolean {
  let bien = false;
  const p = plano();
  // Se prueba en una copia: si no se puede unir, no queda un paso vacío para deshacer.
  if (!enlazar(structuredClone(p), de, a)) return false;
  cambiar(`Unir ${elemento(p, de)!.nombre} con ${elemento(p, a)!.nombre}`, (q) => {
    bien = enlazar(q, de, a);
  });
  return bien;
}
export function separar(de: string, a: string): void {
  cambiar("Quitar una flecha", (p) => {
    p.enlaces = p.enlaces.filter((l) => !(l.de === de && l.a === a));
  });
}

export function alCorte(ids: string[]): void {
  const conArchivo = ids.filter((id) => archivoPrincipal(elemento(proyecto(), id)));
  if (!conArchivo.length) return avisar("Todavía no tiene ningún archivo para poner en el corte.", "mal");
  const n = cambiar(conArchivo.length === 1 ? "Poner en el corte" : `Poner ${conArchivo.length} clips en el corte`, (p) => sumarAlCorte(p, episodio(), conArchivo));
  avisar(n === 1 ? "Puesto al final del corte." : `${n} clips puestos al final del corte.`, "bien", { texto: "Ir al editor", hacer: () => setVista("editor") });
}

// ---------- entrada/ ----------

interface Entrante {
  nombre: string;
  bytes: number;
  listo: boolean;
  pedido: string | null;
}
/** Archivos en `entrada/` que ningún pedido nombra. */
export const [sueltos, setSueltos] = createSignal<string[]>([]);

let revisando = false;
let otra = false;
let relojEntrada: ReturnType<typeof setTimeout> | undefined;

export async function revisarEntrada(): Promise<void> {
  if (!abierto()) return;
  if (revisando) {
    otra = true;
    return;
  }
  revisando = true;
  try {
    let l = await invoke<Entrante[]>("entrada_lista");
    const esPedido = (e: Entrante) => e.nombre.toLowerCase().endsWith(".json");
    let esperar = l.some((e) => !e.listo);
    for (const e of l.filter((x) => esPedido(x) && x.listo)) {
      if ((await atender(e, l)) === "esperar") esperar = true;
      l = await invoke<Entrante[]>("entrada_lista");
    }
    const hay = l.filter((e) => !esPedido(e) && e.listo).map((e) => e.nombre);
    setSueltos(l.some(esPedido) ? [] : hay);
    if (esperar || l.some(esPedido)) {
      clearTimeout(relojEntrada);
      relojEntrada = setTimeout(() => void revisarEntrada(), 900);
    }
  } catch (e) {
    console.warn("entrada:", queFallo(e));
  } finally {
    revisando = false;
    if (otra) {
      otra = false;
      void revisarEntrada();
    }
  }
}

async function atender(e: Entrante, l: Entrante[]): Promise<"listo" | "esperar"> {
  const de = proyecto().id;
  const cerrar = (r: object) => invoke("entrada_cerrar", { nombre: e.nombre, resultado: JSON.stringify({ pedido: e.nombre, ...r }, null, 2) });
  const mal = async (errores: string[]) => {
    await cerrar({ ok: false, errores });
    avisar(`Un pedido de Claude no se pudo sumar: ${errores[0]}`, "mal");
    return "listo" as const;
  };
  let crudo: unknown;
  try {
    crudo = JSON.parse(e.pedido ?? "");
  } catch (x) {
    return mal([`El pedido no es JSON válido: ${queFallo(x)}`]);
  }
  const { errores, acciones, archivos } = revisarPedido(plano(), crudo, l.map((x) => x.nombre));
  if (errores.length) return mal(errores);
  // Alguno todavía se está escribiendo: se espera a que termine.
  if (archivos.some((a) => !l.find((x) => x.nombre === a.nombre)?.listo)) return "esperar";
  let traidos: Importado[];
  try {
    traidos = await invoke<Importado[]>("entrada_tomar", { cuales: archivos.map((a) => ({ nombre: a.nombre, carpeta: infoClase(a.clase).carpeta })) });
  } catch (x) {
    return mal([queFallo(x)]);
  }
  if (!abierto() || proyecto().id !== de) return "listo";
  const mapa = new Map(archivos.map((a, i) => [a.nombre, archivoDe(traidos[i])]));
  const { hecho, ids } = cambiar("Lo que sumó Claude", (p) => aplicarPedido(p, acciones, mapa, episodio()));
  preparar([...mapa.values()]);
  await cerrar({ ok: true, hecho, ids });
  const primero = Object.values(ids)[0];
  avisar(hecho.length === 1 ? `Claude: ${hecho[0].charAt(0).toLowerCase()}${hecho[0].slice(1)}.` : `Claude hizo ${hecho.length} cambios.`, "bien", primero ? { texto: "Ver", hacer: () => verElemento(primero) } : { texto: "Deshacer", hacer: deshacer });
  return "listo";
}

/** Los archivos sueltos de `entrada/` pasan a ser elementos. */
export async function tomarSueltos(c: Clase | null): Promise<void> {
  const nombres = sueltos();
  const tipos = await invoke<Suelto[]>("desplegar", { rutas: nombres });
  const plan = tipos.filter((s) => s.tipo !== "otro").map((s) => ({ nombre: s.nombre, clase: c ?? claseComun(s.tipo) }));
  if (!plan.length) return avisar("Lo que hay en entrada/ no son imágenes, videos ni audios.", "mal");
  try {
    const r = await invoke<Importado[]>("entrada_tomar", { cuales: plan.map((x) => ({ nombre: x.nombre, carpeta: infoClase(x.clase).carpeta })) });
    const archivos = r.map(archivoDe);
    cambiar(`Sumar ${archivos.length === 1 ? archivos[0].nombre : `${archivos.length} archivos`}`, (p) => {
      for (const [i, a] of archivos.entries()) p.elementos.push(crearElemento(p, plan[i].clase, a.nombre, propioDelEpisodio(plan[i].clase), [a]));
    });
    preparar(archivos);
  } catch (e) {
    avisar(queFallo(e), "mal");
  }
  void revisarEntrada();
}

export function verElemento(id: string): void {
  const e = elemento(proyecto(), id);
  if (!e) return;
  setClase(e.clase);
  setElegido(id);
  setVista("biblioteca");
}

/** Escucha la carpeta `entrada/` mientras la app está abierta. */
export const escucharEntrada = () => listen("entrada:cambio", () => void revisarEntrada());
