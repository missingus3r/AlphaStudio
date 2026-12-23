/** Lo que está abierto: el proyecto, qué se está mirando, deshacer y el guardado automático. */
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { createSignal, createStore, flush, reconcile, snapshot } from "solid-js";
import type { Corte } from "./nucleo/corte";
import { Historial } from "./nucleo/historial";
import { archivoPrincipal, episodios, leerProyecto, type Archivo, type Clase, type Elemento, type Proyecto } from "./nucleo/modelo";
import { conInstrucciones, contexto, instrucciones } from "./nucleo/pedido";

export type Vista = "biblioteca" | "dialogos" | "mapa" | "editor";
export interface Derivados {
  miniatura: string | null;
  tira: string | null;
  cuadros: number;
  onda: string | null;
  liviano: string | null;
}

const [estado, setEstado] = createStore<{ proyecto: Proyecto | null; derivados: Record<string, Derivados | "mal"> }>({ proyecto: null, derivados: {} });
export const abierto = () => estado.proyecto !== null;
/** El proyecto abierto. Solo adentro de lo que se muestra con un proyecto abierto. */
export const proyecto = () => estado.proyecto!;
export const derivadosDe = (id: string | undefined): Derivados | undefined => {
  const d = id ? estado.derivados[id] : undefined;
  return d === "mal" ? undefined : d;
};
/** Una copia plana, para las funciones de `nucleo` y para mandar a Rust. */
export const plano = (): Proyecto => snapshot(estado.proyecto!) as Proyecto;

export const [carpeta, setCarpeta] = createSignal("");
export const [vista, setVista] = createSignal<Vista>("biblioteca");
const [epElegido, setEpisodio] = createSignal("");
export { setEpisodio };
/** El episodio que se está mirando (si se borró, el primero). */
export const episodio = (): string => {
  const l = episodios(proyecto());
  return l.some((e) => e.id === epElegido()) ? epElegido() : l[0].id;
};
/** Qué clase muestra la biblioteca; null = todo. */
export const [clase, setClase] = createSignal<Clase | null>(null);
export const [elegido, setElegido] = createSignal<string | null>(null);
export const [terminalAbierta, setTerminalAbierta] = createSignal(localStorage.getItem("alphastudio.terminal") === "1");
export const mostrarTerminal = (si: boolean) => {
  setTerminalAbierta(si);
  localStorage.setItem("alphastudio.terminal", si ? "1" : "0");
};

// ---------- Avisos ----------

export interface Aviso {
  id: number;
  texto: string;
  tipo: "bien" | "mal";
  accion?: { texto: string; hacer: () => void };
}
export const [avisos, setAvisos] = createSignal<Aviso[]>([]);
let nAviso = 0;
export const cerrarAviso = (id: number) => setAvisos((l) => l.filter((a) => a.id !== id));
export function avisar(texto: string, tipo: Aviso["tipo"] = "bien", accion?: Aviso["accion"]): void {
  const id = ++nAviso;
  // Deshacer varias veces seguidas deja un solo aviso, el último.
  const deshace = /^(Deshecho|Rehecho):/;
  setAvisos((l) => [...l.filter((a) => !(deshace.test(texto) && deshace.test(a.texto))).slice(-3), { id, texto, tipo, accion }]);
  setTimeout(() => cerrarAviso(id), tipo === "mal" ? 9000 : accion ? 7000 : 3500);
}
export const queFallo = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------- Cambios y deshacer ----------

const historial = new Historial<Proyecto>();
/** Sube con cada cambio: para que los botones de deshacer se enteren. */
const [cambios, setCambios] = createSignal(0);
export const puedeDeshacer = () => (cambios(), historial.puedeDeshacer);
export const puedeRehacer = () => (cambios(), historial.puedeRehacer);

/**
 * Cambia el proyecto. `fn` recibe una copia plana y la modifica como quiera. Los cambios seguidos con la misma `clave`
 * (escribir un nombre, arrastrar un volumen) se deshacen juntos.
 */
export function cambiar<T>(que: string, fn: (p: Proyecto) => T, clave = ""): T {
  const antes = plano();
  const copia = structuredClone(antes);
  const r = fn(copia);
  historial.anotar(antes, que, clave);
  poner(copia);
  return r;
}

/** Igual, solo para el corte de un episodio: es lo que se usa al arrastrar, muchas veces por segundo. */
export function cambiarCorte(que: string, nuevo: Corte, clave = "", ep = episodio()): void {
  historial.anotar(plano(), que, clave);
  // La copia no es de más: `reconcile` con un objeto que el estado ya conoce no nota los cambios que se le hicieron después.
  const copia = structuredClone(nuevo);
  setEstado((s) => {
    reconcile(copia, "id")(s.proyecto!.cortes[ep]);
  });
  tocado();
}
export const corte = () => proyecto().cortes[episodio()];
export const cortePlano = () => snapshot(corte()) as Corte;

function poner(p: Proyecto): void {
  setEstado((s) => {
    reconcile(p, "id")(s.proyecto!);
  });
  tocado();
}
function tocado() {
  setCambios((n) => n + 1);
  // Sin esto lo escrito recién se vería al final del turno: dos cambios seguidos saldrían de la misma foto y el segundo
  // borraría al primero.
  flush();
  guardarPronto();
  contarPronto();
}

function volver(paso: { que: string; antes: Proyecto } | null, verbo: string): void {
  if (!paso) return;
  poner(structuredClone(paso.antes));
  avisar(`${verbo}: ${paso.que.charAt(0).toLowerCase()}${paso.que.slice(1)}`);
}
export const deshacer = () => abierto() && volver(historial.deshacer(plano()), "Deshecho");
export const rehacer = () => abierto() && volver(historial.rehacer(plano()), "Rehecho");

// ---------- Guardar ----------

export const [guardado, setGuardado] = createSignal<"si" | "pendiente" | "mal">("si");
let reloj: ReturnType<typeof setTimeout> | undefined;
let enCurso: Promise<void> = Promise.resolve();
let pendiente = false;

function guardarPronto() {
  pendiente = true;
  setGuardado("pendiente");
  clearTimeout(reloj);
  reloj = setTimeout(() => void guardarYa(), 900);
}

/** Guarda si hay algo sin guardar. Uno por vez y en orden. */
export function guardarYa(): Promise<void> {
  clearTimeout(reloj);
  enCurso = enCurso.then(async () => {
    if (!pendiente || !estado.proyecto) return;
    pendiente = false;
    try {
      await invoke("proyecto_guardar", { datos: JSON.stringify({ ...plano(), modificado: Date.now() }, null, 1) });
      if (!pendiente) setGuardado("si");
    } catch (e) {
      pendiente = true;
      setGuardado("mal");
      avisar(queFallo(e), "mal", { texto: "Reintentar", hacer: () => void guardarYa() });
      clearTimeout(reloj);
      reloj = setTimeout(() => void guardarYa(), 15_000);
    }
  });
  return enCurso;
}
/** ¿Quedó algo sin poder guardar? */
export const sinGuardar = () => pendiente;

// ---------- Lo que lee Claude ----------

let relojContexto: ReturnType<typeof setTimeout> | undefined;
export function contarPronto() {
  clearTimeout(relojContexto);
  relojContexto = setTimeout(() => {
    if (!estado.proyecto) return;
    void invoke("texto_escribir", { cual: "contexto", texto: JSON.stringify(contexto(plano(), episodio(), elegido()), null, 2) }).catch((e) => console.warn("contexto:", e));
  }, 700);
}
export async function escribirInstrucciones(): Promise<void> {
  const actual = await invoke<string>("texto_leer", { cual: "instrucciones" });
  const nuevo = conInstrucciones(actual, instrucciones(plano()));
  if (nuevo !== actual) await invoke("texto_escribir", { cual: "instrucciones", texto: nuevo });
}

// ---------- Abrir y cerrar ----------

export async function abrirProyecto(ruta: string): Promise<void> {
  const r = await invoke<{ ruta: string; datos: unknown; aviso: string | null }>("proyecto_abrir", { ruta });
  let p: Proyecto;
  try {
    p = leerProyecto(r.datos);
  } catch (e) {
    await invoke("proyecto_cerrar");
    throw e;
  }
  historial.vaciar();
  pendiente = false;
  setCarpeta(r.ruta);
  setElegido(null);
  setClase(null);
  setVista("biblioteca");
  setEpisodio(localStorage.getItem(`alphastudio.episodio.${p.id}`) ?? "");
  setGuardado("si");
  setEstado((s) => {
    s.derivados = {};
    s.proyecto = p;
  });
  setCambios((n) => n + 1);
  if (r.aviso) avisar(r.aviso, "mal");
  queueMicrotask(() => {
    void escribirInstrucciones().catch((e) => console.warn("instrucciones:", e));
    contarPronto();
    preparar(p.elementos.flatMap((e) => e.archivos));
  });
}

export async function cerrarProyecto(): Promise<void> {
  if (!estado.proyecto) return;
  localStorage.setItem(`alphastudio.episodio.${proyecto().id}`, episodio());
  await guardarYa();
  if (sinGuardar()) return;
  clearTimeout(relojContexto);
  cola.length = agiles.length = 0;
  setEstado((s) => {
    s.proyecto = null;
    s.derivados = {};
  });
  await invoke("proyecto_cerrar");
}

// ---------- Medios ----------

/** Dirección para mostrar un archivo de un proyecto. */
export const urlDe = (proyectoId: string, ruta: string) => convertFileSrc(`${proyectoId}/${ruta}`, "medio");
export const url = (ruta: string | null | undefined) => (ruta && estado.proyecto ? urlDe(estado.proyecto.id, ruta) : undefined);
export const miniatura = (a: Archivo | undefined) => url(derivadosDe(a?.id)?.miniatura);
export const miniaturaDe = (e: Elemento | undefined) => miniatura(archivoPrincipal(e));
/** Lo que se puede reproducir: el archivo, o su copia si WebView2 no lo entiende (undefined mientras se prepara). */
export const reproducible = (a: Archivo) => (a.liviano ? url(derivadosDe(a.id)?.liviano) : url(a.ruta));
/** Para el visor del editor, la copia ágil si ya está: tiene un cuadro clave cada medio segundo y el cabezal salta al toque. */
export const paraVisor = (a: Archivo) => url(derivadosDe(a.id)?.liviano) ?? reproducible(a);

const cola: Archivo[] = [];
/** Videos que ya se pueden ver y a los que les falta la copia ágil: van después de todo lo demás, de a uno. */
const agiles: Archivo[] = [];
export const [preparando, setPreparando] = createSignal(0);
let trabajando = 0;
let haciendoAgil = false;

/** Pide miniaturas, ondas y copias livianas de lo que todavía no tenga. */
export function preparar(archivos: Archivo[]): void {
  const nuevos = archivos.filter((a) => !estado.derivados[a.id] && !cola.some((c) => c.id === a.id)).map((a) => ({ ...a }));
  cola.push(...nuevos);
  agiles.push(...nuevos.filter((a) => a.tipo === "video" && !a.liviano).map((a) => ({ ...a, liviano: true })));
  while (trabajando < 4 && cola.length) void trabajar();
}
async function trabajar() {
  trabajando++;
  for (;;) {
    setPreparando(cola.length + agiles.length + trabajando);
    const a = cola.shift();
    if (a) {
      await derivarUno(a, "mal");
      continue;
    }
    const g = haciendoAgil ? undefined : agiles.shift();
    if (!g) break;
    haciendoAgil = true;
    await derivarUno(g, null);
    haciendoAgil = false;
  }
  trabajando--;
  setPreparando(cola.length + agiles.length + trabajando);
}
async function derivarUno(a: Archivo, siFalla: "mal" | null) {
  const { id, ruta, tipo, duracion, ancho, alto, audio, liviano } = a;
  const de = estado.proyecto?.id;
  if (!de) return;
  const d = await invoke<Derivados>("derivar", { archivo: { id, ruta, tipo, duracion, ancho, alto, audio, liviano } }).catch((e) => {
    console.warn(`${ruta}: ${queFallo(e)}`);
    return siFalla;
  });
  if (d && estado.proyecto?.id === de)
    setEstado((s) => {
      const antes = s.derivados[id];
      if (antes && antes !== "mal" && d !== "mal") Object.assign(antes, d);
      else s.derivados[id] = d;
    });
}
/** El archivo no se pudo leer (lo borraron de la carpeta, por ejemplo). */
export const roto = (a: Archivo | undefined) => !!a && estado.derivados[a.id] === "mal";

if (import.meta.env.DEV) Object.assign(window, { __as: { estado, plano, cambiar, setVista, setElegido, setClase, abrirProyecto, cerrarProyecto, setEpisodio } });
