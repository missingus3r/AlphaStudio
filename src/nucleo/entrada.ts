/**
 * Lo que deja Claude en `entrada/`: archivos sueltos y un pedido (`*.json`) que dice qué hacer con ellos. Se revisa todo
 * antes de tocar nada: si algo está mal, no se suma nada y `entrada/resultado.json` dice por qué.
 */
import { crearElemento, elemento, enlazar, episodios, esClase, nuevoId, type Archivo, type Clase, type Elemento, type Proyecto } from "./modelo";
import { sumarAlCorte } from "./montar";

export interface Accion {
  tipo: "elemento" | "version" | "dialogo" | "enlace" | "corte";
  [k: string]: unknown;
}
export interface Revision {
  errores: string[];
  acciones: Accion[];
  /** Archivos de `entrada/` que hay que pasar a su carpeta. */
  archivos: { nombre: string; clase: Clase }[];
}

const TIPOS = ["elemento", "version", "dialogo", "enlace", "corte"];
const texto = (x: unknown): string => (typeof x === "string" ? x.trim() : "");
const lista = (x: unknown): string[] => (Array.isArray(x) ? x.map(texto).filter(Boolean) : texto(x) ? [texto(x)] : []);

/** Un nombre de archivo de `entrada/`, sin carpetas ni forma de salir de ahí. */
export const nombreSeguro = (n: string) => n !== "" && n !== "." && n !== ".." && !/[\\/:]/.test(n);

/** Busca por id, por `@alias` de este mismo pedido o por nombre (sin mirar mayúsculas). */
function buscar(p: Proyecto, alias: Map<string, string>, clave: string): Elemento | undefined {
  return elemento(p, alias.get(clave.replace(/^@/, ""))) ?? elemento(p, clave) ?? p.elementos.find((e) => e.nombre.toLowerCase() === clave.toLowerCase());
}

export function revisarPedido(p: Proyecto, crudo: unknown, disponibles: string[]): Revision {
  const errores: string[] = [];
  const archivos: Revision["archivos"] = [];
  const cuerpo = crudo as { acciones?: unknown } | unknown[] | null;
  const acciones = (Array.isArray(cuerpo) ? cuerpo : cuerpo && typeof cuerpo === "object" ? (cuerpo as { acciones?: unknown }).acciones : null) as Accion[] | null;
  if (!Array.isArray(acciones)) return { errores: ['Falta la lista "acciones".'], acciones: [], archivos };
  const alias = new Set<string>();
  const nuevos = new Set<string>();
  const existe = (clave: string) => alias.has(clave.replace(/^@/, "")) || nuevos.has(clave.toLowerCase()) || !!buscar(p, new Map(), clave);

  acciones.forEach((a, i) => {
    const mal = (que: string) => errores.push(`Acción ${i + 1}: ${que}`);
    if (!a || typeof a !== "object" || !TIPOS.includes(a.tipo)) return mal(`"tipo" tiene que ser uno de: ${TIPOS.join(", ")}.`);
    const pideArchivo = (clase: Clase) => {
      const n = texto(a.archivo);
      if (!nombreSeguro(n)) return mal(`"archivo" tiene que ser el nombre de un archivo de entrada/, sin carpetas ("${n}").`);
      if (!disponibles.includes(n)) return mal(`no está entrada/${n}.`);
      if (archivos.some((x) => x.nombre === n)) return mal(`entrada/${n} ya se usa en otra acción de este pedido.`);
      archivos.push({ nombre: n, clase });
    };
    const pideElemento = (campo: string, obligatorio: boolean) => {
      const v = texto(a[campo]);
      if (!v) return obligatorio ? mal(`falta "${campo}".`) : undefined;
      if (!existe(v)) mal(`no hay ningún elemento "${v}" ("${campo}").`);
    };
    if (a.episodio !== undefined && a.episodio !== null && !episodios(p).some((e) => e.id === a.episodio)) mal(`no existe el episodio "${String(a.episodio)}".`);
    if (a.tipo === "elemento") {
      if (!esClase(a.clase)) return mal(`"clase" tiene que ser personaje, set, objeto, storyboard, escena o sonido.`);
      if (!texto(a.nombre)) return mal('falta "nombre".');
      if (a.archivo !== undefined) pideArchivo(a.clase);
      for (const r of lista(a.referencias)) if (!existe(r)) mal(`no hay ningún elemento "${r}" ("referencias").`);
      if (texto(a.alias)) alias.add(texto(a.alias).replace(/^@/, ""));
      nuevos.add(texto(a.nombre).toLowerCase());
    } else if (a.tipo === "version") {
      pideElemento("elemento", true);
      pideArchivo(buscar(p, new Map(), texto(a.elemento))?.clase ?? "escena");
    } else if (a.tipo === "dialogo") {
      if (!texto(a.texto)) mal('falta "texto".');
      for (const c of ["personaje", "escena", "audio"]) pideElemento(c, false);
    } else if (a.tipo === "enlace") {
      pideElemento("de", true);
      pideElemento("a", true);
    } else {
      const l = lista(a.elementos);
      if (!l.length) mal('falta "elementos".');
      for (const e of l) if (!existe(e)) mal(`no hay ningún elemento "${e}" ("elementos").`);
    }
  });
  return { errores, acciones, archivos };
}

/**
 * Aplica un pedido ya revisado sobre `p` (lo cambia). `traidos`: nombre en `entrada/` → archivo ya en el proyecto.
 * Devuelve qué se hizo, con los ids nuevos, para que Claude los pueda usar.
 */
export function aplicarPedido(p: Proyecto, acciones: Accion[], traidos: Map<string, Archivo>, episodioAbierto: string): { hecho: string[]; ids: Record<string, string> } {
  const alias = new Map<string, string>();
  const hecho: string[] = [];
  const ids: Record<string, string> = {};
  const archivoDe = (a: Accion): Archivo[] => {
    const x = traidos.get(texto(a.archivo));
    return x ? [{ ...x, prompt: texto(a.prompt), modelo: texto(a.modelo) }] : [];
  };
  for (const a of acciones) {
    if (a.tipo === "elemento") {
      const clase = a.clase as Clase;
      const propio = clase === "escena" || clase === "storyboard" ? episodioAbierto : null;
      const e = crearElemento(p, clase, texto(a.nombre), a.episodio === undefined ? propio : (a.episodio as string | null), archivoDe(a));
      e.descripcion = texto(a.descripcion);
      p.elementos.push(e);
      if (texto(a.alias)) alias.set(texto(a.alias).replace(/^@/, ""), e.id);
      for (const r of lista(a.referencias)) {
        const de = buscar(p, alias, r);
        if (de) enlazar(p, de.id, e.id);
      }
      ids[e.nombre] = e.id;
      hecho.push(`Sumó ${e.nombre}`);
    } else if (a.tipo === "version") {
      const e = buscar(p, alias, texto(a.elemento));
      const [x] = archivoDe(a);
      if (!e || !x) continue;
      e.archivos.push(x);
      e.principal = x.id;
      hecho.push(`Versión ${e.archivos.length} de ${e.nombre}`);
    } else if (a.tipo === "dialogo") {
      const id = (c: string) => buscar(p, alias, texto(a[c]))?.id ?? null;
      const orden = p.dialogos.reduce((m, d) => Math.max(m, d.orden), 0) + 1;
      p.dialogos.push({ id: nuevoId(), episodio: (a.episodio as string | undefined) ?? episodioAbierto, escena: id("escena"), personaje: id("personaje"), audio: id("audio"), texto: texto(a.texto), acotacion: texto(a.acotacion), orden });
      hecho.push("Sumó una línea de diálogo");
    } else if (a.tipo === "enlace") {
      const de = buscar(p, alias, texto(a.de));
      const hacia = buscar(p, alias, texto(a.a));
      if (de && hacia && enlazar(p, de.id, hacia.id)) hecho.push(`Unió ${de.nombre} con ${hacia.nombre}`);
    } else {
      const l = lista(a.elementos).map((x) => buscar(p, alias, x)?.id).filter((x): x is string => !!x);
      const n = sumarAlCorte(p, (a.episodio as string | undefined) ?? episodioAbierto, l, texto(a.pista) || undefined, typeof a.inicio === "number" ? Math.max(0, Math.round(a.inicio * p.ajustes.fps)) : undefined);
      hecho.push(`Puso ${n} ${n === 1 ? "clip" : "clips"} en el corte`);
    }
  }
  return { hecho, ids };
}
