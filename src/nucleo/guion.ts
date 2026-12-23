/** Diálogos: leer un guion pegado y volver a escribirlo como texto. */
import { elemento, nombreEpisodio, type Dialogo, type Proyecto } from "./modelo";

export interface Linea {
  escena: string;
  personaje: string;
  acotacion: string;
  texto: string;
}

/** El mismo nombre, sin mirar mayúsculas ni tildes: «TOMAS» es Tomás. */
const pelado = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
export const igual = (a: string, b: string) => pelado(a) === pelado(b);

const ENCABEZADO = /^(?:#+\s*)?((?:INT|EXT|ESCENA|SECUENCIA)\b[.\s:/-].*|(?:INT|EXT)\.?\/(?:INT|EXT)\b.*)$/i;
const EN_LINEA = /^([\p{Lu}\p{Lt}][\p{L}\p{N} .'’-]{0,38}?)\s*(?:\(([^)]*)\))?\s*:\s+(\S.*)$/u;
const SOLO_NOMBRE = /^([\p{Lu}][\p{Lu}\p{N} .'’-]{1,38}?)\s*(?:\(([^)]*)\))?$/u;

/**
 * Entiende dos formas: «NOMBRE (acotación): texto» en un renglón, y la de guion, con el nombre en mayúsculas solo en su
 * renglón y el texto debajo hasta un renglón vacío. INT., EXT., ESCENA y SECUENCIA abren una escena.
 */
export function parsearGuion(crudo: string): Linea[] {
  const r: Linea[] = [];
  let escena = "";
  let abierta: Linea | null = null;
  const cerrar = () => {
    if (abierta?.texto) r.push(abierta);
    abierta = null;
  };
  for (const cruda of crudo.split(/\r?\n/)) {
    const l = cruda.trim();
    if (!l) {
      cerrar();
      continue;
    }
    const enc = ENCABEZADO.exec(l);
    if (enc) {
      cerrar();
      // «Escena: Toma 2» nombra una escena que ya está; «INT. FARO - NOCHE» o «Escena 4» son el nombre entero.
      escena = enc[1].replace(/^(?:escena|secuencia)\s*:\s*/i, "").trim();
      if (igual(escena, "sin escena")) escena = "";
      continue;
    }
    const una = EN_LINEA.exec(l);
    if (una) {
      cerrar();
      abierta = { escena, personaje: una[1].trim(), acotacion: (una[2] ?? "").trim(), texto: una[3].trim() };
      continue;
    }
    if (abierta) {
      const nota = /^\(([^)]*)\)$/.exec(l);
      if (nota && !abierta.texto) abierta.acotacion = nota[1].trim();
      else abierta.texto = abierta.texto ? `${abierta.texto} ${l}` : l;
      continue;
    }
    const nombre = SOLO_NOMBRE.exec(l);
    if (nombre) abierta = { escena, personaje: nombre[1].trim(), acotacion: (nombre[2] ?? "").trim(), texto: "" };
    // Lo demás es descripción de la acción: no es diálogo.
  }
  cerrar();
  return r;
}

/** Los de un episodio, agrupados por escena en el orden en que aparecen. */
export function porEscena(p: Proyecto, episodio: string): { escena: string | null; lineas: Dialogo[] }[] {
  const r: { escena: string | null; lineas: Dialogo[] }[] = [];
  for (const d of p.dialogos.filter((x) => x.episodio === episodio).sort((a, b) => a.orden - b.orden)) {
    const g = r.find((x) => x.escena === d.escena);
    if (g) g.lineas.push(d);
    else r.push({ escena: d.escena, lineas: [d] });
  }
  return r;
}

export function guionATexto(p: Proyecto, episodio: string): string {
  const partes = [`${p.nombre}${p.tipo === "serie" ? `\n${nombreEpisodio(p, episodio)}` : ""}`];
  for (const g of porEscena(p, episodio)) {
    partes.push(`ESCENA: ${elemento(p, g.escena)?.nombre ?? "sin escena"}`);
    for (const d of g.lineas) partes.push(`${(elemento(p, d.personaje)?.nombre ?? "SIN NOMBRE").toUpperCase()}\n${d.acotacion ? `(${d.acotacion})\n` : ""}${d.texto}`);
  }
  return partes.join("\n\n") + "\n";
}
