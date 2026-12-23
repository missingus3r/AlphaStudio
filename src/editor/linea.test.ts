import { describe, expect, it } from "vitest";
import { nuevoClip, nuevoCorte, pistasDe } from "../nucleo/corte";
import { alturaVolumen, CINTA, enRectangulo, filas, pasoRegla, tocar, volumenEn, type Camara } from "./linea";

function base() {
  const c = nuevoCorte();
  const v = pistasDe(c, "video")[1].id;
  const a = pistasDe(c, "audio")[0].id;
  c.clips = [nuevoClip({ pista: v, archivo: "a", inicio: 0, duracion: 50 }), nuevoClip({ pista: v, archivo: "b", inicio: 50, duracion: 50 }), nuevoClip({ pista: a, archivo: "s", inicio: 10, duracion: 50 })];
  const cam: Camara = { zoom: 4, x: 0, y: 0 };
  return { c, cam, fv: filas(c)[1], fa: filas(c)[2] };
}

describe("qué hay bajo el puntero", () => {
  it("bordes, cuerpo, perillas, regla y vacío", () => {
    const { c, cam, fv } = base();
    const y = fv.y + CINTA + 10;
    const en = (px: number, py = y) => {
      const t = tocar(c, cam, px, py);
      return [t.zona, t.clip?.archivo ?? ""];
    };
    expect(en(100)).toEqual(["clip", "a"]);
    expect(en(198)).toEqual(["fin", "a"]);
    expect(en(202)).toEqual(["inicio", "b"]);
    expect(en(500)).toEqual(["vacio", ""]);
    expect(en(100, 5)).toEqual(["regla", ""]);
    expect(en(11, fv.y + 5)).toEqual(["fadeIn", "a"]);
    expect(en(389, fv.y + 5)).toEqual(["fadeOut", "b"]);
    expect(en(100, 9999)).toEqual(["vacio", ""]);
  });
  it("con la cámara corrida", () => {
    const { c, fv } = base();
    expect(tocar(c, { zoom: 4, x: 200, y: 0 }, 100, fv.y + 40)).toMatchObject({ zona: "clip", cuadro: 75, clip: { archivo: "b" } });
  });
  it("la línea de volumen ida y vuelta", () => {
    const { c, cam, fa } = base();
    for (const v of [0, 0.5, 1, 2]) expect(volumenEn(alturaVolumen(v, fa), fa)).toBeCloseTo(v, 5);
    expect(tocar(c, cam, 100, alturaVolumen(1, fa)).zona).toBe("volumen");
  });
  it("elige con un rectángulo", () => {
    const { c, cam, fv, fa } = base();
    expect(enRectangulo(c, cam, 180, fv.y + 5, 220, fv.y + 10)).toHaveLength(2);
    expect(enRectangulo(c, cam, 220, fv.y + 5, 210, fa.y + 10)).toHaveLength(2);
    expect(enRectangulo(c, cam, 900, fv.y, 950, fa.y)).toEqual([]);
  });
  it("la regla deja lugar para los números", () => {
    for (const z of [0.01, 0.1, 1, 4, 20, 90]) expect(pasoRegla(z, 24) * z).toBeGreaterThanOrEqual(58);
  });
});
