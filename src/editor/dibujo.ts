/** Armar un cuadro en el visor: las mismas reglas que src-tauri/src/exportar/lienzo.rs. Si cambia una transición, va en los dos. */
import type { Clip, Corte, Transicion } from "../nucleo/corte";
import { capasEn } from "../nucleo/mezcla";

type C2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export interface Imagen {
  img: CanvasImageSource;
  w: number;
  h: number;
}

function poner(c: C2D, f: Imagen | null, x: Clip, opacidad: number, W: number, H: number): void {
  if (!f || !f.w || !f.h || opacidad <= 0) return;
  const k = x.encaje === "llenar" ? Math.max(W / f.w, H / f.h) : Math.min(W / f.w, H / f.h);
  const [w, h] = [f.w * k, f.h * k];
  c.globalAlpha = opacidad;
  c.drawImage(f.img, (W - w) / 2, (H - h) / 2, w, h);
  c.globalAlpha = 1;
}

function pasar(c: C2D, a: CanvasImageSource, b: CanvasImageSource, tipo: Transicion, t: number, W: number, H: number): void {
  const recorte = (dibujar: () => void) => {
    c.save();
    c.beginPath();
    dibujar();
    c.clip();
    c.drawImage(b, 0, 0);
    c.restore();
  };
  if (tipo === "negro" || tipo === "blanco") {
    c.drawImage(t < 0.5 ? a : b, 0, 0);
    c.globalAlpha = t < 0.5 ? t * 2 : (1 - t) * 2;
    c.fillStyle = tipo === "negro" ? "#000" : "#fff";
    c.fillRect(0, 0, W, H);
    c.globalAlpha = 1;
    return;
  }
  if (tipo === "empuje") {
    c.drawImage(a, -W * t, 0);
    c.drawImage(b, W * (1 - t), 0);
    return;
  }
  c.drawImage(a, 0, 0);
  if (tipo === "fundido") {
    c.globalAlpha = t;
    c.drawImage(b, 0, 0);
    c.globalAlpha = 1;
  } else if (tipo === "barridoIzq") recorte(() => c.rect(W * (1 - t), 0, W, H));
  else if (tipo === "barridoDer") recorte(() => c.rect(0, 0, W * t, H));
  else recorte(() => c.arc(W / 2, H / 2, (t * Math.hypot(W, H)) / 2, 0, Math.PI * 2));
}

const auxiliares: OffscreenCanvas[] = [];
function auxiliar(i: number, W: number, H: number): OffscreenCanvasRenderingContext2D {
  const l = (auxiliares[i] ??= new OffscreenCanvas(W, H));
  if (l.width !== W || l.height !== H) Object.assign(l, { width: W, height: H });
  return l.getContext("2d")!;
}

/** Dibuja un cuadro entero. `fuente` da la imagen de cada clip en este momento, o null si no hay. */
export function componer(c: CanvasRenderingContext2D, corte: Corte, cuadro: number, fuente: (x: Clip) => Imagen | null): void {
  const { width: W, height: H } = c.canvas;
  c.globalAlpha = 1;
  c.fillStyle = "#000";
  c.fillRect(0, 0, W, H);
  for (const capa of capasEn(corte, cuadro)) {
    if (!capa.entra) {
      poner(c, fuente(capa.clip), capa.clip, capa.opacidad, W, H);
      continue;
    }
    const [a, b] = [auxiliar(0, W, H), auxiliar(1, W, H)];
    a.drawImage(c.canvas, 0, 0);
    b.drawImage(c.canvas, 0, 0);
    poner(a, fuente(capa.clip), capa.clip, capa.opacidad, W, H);
    poner(b, fuente(capa.entra.clip), capa.entra.clip, capa.entra.opacidad, W, H);
    pasar(c, a.canvas, b.canvas, capa.entra.tipo, capa.entra.avance, W, H);
  }
}
