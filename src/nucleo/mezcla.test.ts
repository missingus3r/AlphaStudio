import { describe, expect, it } from "vitest";
import { nuevoClip, nuevoCorte, pistasDe } from "./corte";
import { capasEn, gananciaClip, gananciaPista, opacidadClip } from "./mezcla";

function dos() {
  const c = nuevoCorte();
  const p = pistasDe(c, "video")[1].id;
  c.clips = [nuevoClip({ pista: p, archivo: "a", inicio: 0, duracion: 50 }), nuevoClip({ pista: p, archivo: "b", inicio: 40, duracion: 50, transicion: "negro" })];
  return c;
}

describe("sonido", () => {
  it("en el medio de la transición los dos suenan a 0,707: la potencia no baja", () => {
    const c = dos();
    const [a, b] = c.clips;
    expect(gananciaClip(c, a, 45)).toBeCloseTo(Math.SQRT1_2, 5);
    expect(gananciaClip(c, b, 45)).toBeCloseTo(Math.SQRT1_2, 5);
    expect(gananciaClip(c, a, 20)).toBe(1);
    expect(gananciaClip(c, b, 39)).toBe(0);
  });
  it("fades y volumen", () => {
    const c = dos();
    c.clips = [{ ...c.clips[0], volumen: 0.5, fadeIn: 10, fadeOut: 10 }];
    expect(gananciaClip(c, c.clips[0], 0)).toBe(0);
    expect(gananciaClip(c, c.clips[0], 25)).toBe(0.5);
    expect(gananciaClip(c, c.clips[0], 45)).toBeCloseTo(0.5 * Math.SQRT1_2, 5);
    expect(gananciaClip(c, { ...c.clips[0], mudo: true }, 25)).toBe(0);
  });
  it("mudo y solo", () => {
    const c = nuevoCorte();
    c.pistas[2] = { ...c.pistas[2], solo: true, volumen: 0.8 };
    c.pistas[3] = { ...c.pistas[3], solo: true, mudo: true };
    expect(c.pistas.map((p) => gananciaPista(c, p))).toEqual([0, 0, 0.8, 0, 0]);
  });
});

describe("imagen", () => {
  it("las capas van de abajo hacia arriba, con la transición", () => {
    const c = dos();
    c.clips.push(nuevoClip({ pista: pistasDe(c, "video")[0].id, archivo: "arriba", inicio: 45, duracion: 5 }));
    const capas = capasEn(c, 45);
    expect(capas.map((x) => x.clip.archivo)).toEqual(["a", "arriba"]);
    expect(capas[0].entra).toMatchObject({ tipo: "negro", avance: 0.5 });
    expect(capasEn(c, 200)).toEqual([]);
    c.pistas[0] = { ...c.pistas[0], oculta: true };
    expect(capasEn(c, 45)).toHaveLength(1);
  });
  it("el fade de imagen arranca en nada y termina en nada", () => {
    const x = nuevoClip({ pista: "p", archivo: "a", inicio: 10, duracion: 20, fadeIn: 5, fadeOut: 5 });
    expect(opacidadClip(x, 10)).toBe(0);
    expect(opacidadClip(x, 20)).toBe(1);
    expect(opacidadClip(x, 29)).toBe(0);
  });
});
