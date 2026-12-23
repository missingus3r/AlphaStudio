import { describe, expect, it } from "vitest";
import { ALTO, ANCHO, cadena, encuadrar, llegadas, ordenar, puestos } from "./mapa";
import { crearElemento, enlazar, episodios, nuevoProyecto } from "./modelo";

function obra() {
  const p = nuevoProyecto("X", "pelicula", { ancho: 1920, alto: 1080, fps: 24 });
  const ep = episodios(p)[0].id;
  for (const [c, n] of [["personaje", "Ana"], ["set", "Cocina"], ["storyboard", "V1"], ["escena", "T1"], ["escena", "T2"]] as const) p.elementos.push(crearElemento(p, c, n, ep));
  const id = (n: string) => p.elementos.find((e) => e.nombre === n)!.id;
  enlazar(p, id("Ana"), id("V1"));
  enlazar(p, id("V1"), id("T1"));
  enlazar(p, id("Cocina"), id("T2"));
  return { p, id };
}

describe("mapa", () => {
  it("la cadena va para los dos lados sin arrastrar a los hermanos", () => {
    const { p, id } = obra();
    expect(cadena(p.enlaces, id("V1"))).toEqual(new Set([id("V1"), id("Ana"), id("T1")]));
    expect(cadena(p.enlaces, id("Cocina"))).toEqual(new Set([id("Cocina"), id("T2")]));
  });
  it("nada queda encima de nada, tampoco lo nuevo", () => {
    const { p } = obra();
    Object.assign(p.mapa, ordenar(p, p.elementos));
    for (let i = 0; i < 12; i++) p.elementos.push(crearElemento(p, i % 2 ? "escena" : "sonido", `N${i}`, null));
    const l = [...puestos(p, p.elementos).values()];
    expect(l).toHaveLength(17);
    l.forEach((a, i) => l.slice(i + 1).forEach((b) => expect(Math.abs(a.x - b.x) >= ANCHO || Math.abs(a.y - b.y) >= ALTO).toBe(true)));
  });
  it("los sonidos que no entran en su columna van abajo, sin tapar las flechas de las viñetas", () => {
    const { p } = obra();
    for (let i = 0; i < 7; i++) p.elementos.push(crearElemento(p, "sonido", `S${i}`, null));
    const r = ordenar(p, p.elementos);
    const [penultimo, ultimo] = p.elementos.slice(-2).map((e) => r[e.id]);
    expect(ultimo.x).toBeGreaterThan(penultimo.x);
    expect(ultimo.y).toBe(penultimo.y);
  });
  it("las flechas que llegan a una tarjeta se reparten en el orden en que vienen", () => {
    const { p, id } = obra();
    enlazar(p, id("Cocina"), id("V1"));
    const r = llegadas(p.enlaces, (x) => (x === id("Cocina") ? 0 : 100));
    const de = (n: string, a: string) => r.get(p.enlaces.find((l) => l.de === id(n) && l.a === id(a))!.id);
    expect([de("Cocina", "V1"), de("Ana", "V1"), de("V1", "T1")]).toEqual([ALTO / 3, (ALTO * 2) / 3, ALTO / 2]);
  });
  it("encuadra todo", () => {
    const { p } = obra();
    const ps = Object.values(ordenar(p, p.elementos));
    const c = encuadrar(ps, 900, 600);
    for (const q of ps) {
      expect(q.x * c.z + c.x).toBeGreaterThanOrEqual(0);
      expect((q.x + ANCHO) * c.z + c.x).toBeLessThanOrEqual(900);
      expect((q.y + ALTO) * c.z + c.y).toBeLessThanOrEqual(600);
    }
  });
});
