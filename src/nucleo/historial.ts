/** Deshacer y rehacer: fotos del proyecto entero. Los cambios seguidos con la misma clave (arrastrar un volumen) son uno. */
export interface Paso<T> {
  que: string;
  antes: T;
}

const JUNTAR_MS = 1200;

export class Historial<T> {
  private atras: Paso<T>[] = [];
  private adelante: Paso<T>[] = [];
  private ultima = { clave: "", hora: 0 };

  constructor(private readonly tope = 80) {}

  /** Anota cómo estaba todo antes de un cambio. */
  anotar(antes: T, que: string, clave = "", ahora = Date.now()): void {
    const seguido = clave !== "" && clave === this.ultima.clave && ahora - this.ultima.hora < JUNTAR_MS;
    this.ultima = { clave, hora: ahora };
    this.adelante = [];
    if (seguido) return;
    this.atras.push({ que, antes });
    if (this.atras.length > this.tope) this.atras.shift();
  }

  deshacer(actual: T): Paso<T> | null {
    return this.pasar(this.atras, this.adelante, actual);
  }
  rehacer(actual: T): Paso<T> | null {
    return this.pasar(this.adelante, this.atras, actual);
  }

  private pasar(de: Paso<T>[], a: Paso<T>[], actual: T): Paso<T> | null {
    const p = de.pop();
    if (!p) return null;
    a.push({ que: p.que, antes: actual });
    this.ultima = { clave: "", hora: 0 };
    return p;
  }

  get puedeDeshacer() {
    return this.atras.length > 0;
  }
  get puedeRehacer() {
    return this.adelante.length > 0;
  }
  vaciar(): void {
    this.atras = [];
    this.adelante = [];
  }
}
