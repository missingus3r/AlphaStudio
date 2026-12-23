/** Para que cualquier pantalla pueda dejar un texto escrito en la terminal, aunque todavía no esté abierta. */
import { mostrarTerminal } from "../estado";

let pegar: ((texto: string) => void) | null = null;
let espera: string | null = null;

/** La terminal avisa que ya se le puede escribir (o, con null, que se cerró). */
export function terminalLista(f: ((texto: string) => void) | null): void {
  pegar = f;
  if (f && espera !== null) {
    const t = espera;
    espera = null;
    f(t);
  }
}
/** Lo deja escrito, sin mandarlo. */
export function escribirEnTerminal(texto: string): void {
  mostrarTerminal(true);
  if (pegar) pegar(texto);
  else espera = texto;
}
