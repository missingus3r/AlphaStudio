import { describe, expect, it } from "vitest";
import { agregarClip, agregarPista, anterior, borrarClips, corteVecino, duracionCorte, esValido, fin, moverClips, nuevoClip, nuevoCorte, partir, pegar, pistasDe, ponerTransicion, quitarPista, recortar, separarAudio, solape, type Clip, type Corte } from "./corte";

const LARGO = 100;
const largo = () => LARGO;
/** Un corte con clips en Video 1: [inicio, duracion, desde]. */
function con(...v: [number, number, number?][]): { c: Corte; ids: string[]; pista: string } {
  const c = nuevoCorte();
  const pista = pistasDe(c, "video")[1].id;
  c.clips = v.map(([inicio, duracion, desde]) => nuevoClip({ pista, archivo: "a", inicio, duracion, desde: desde ?? 0 }));
  return { c, ids: c.clips.map((x) => x.id), pista };
}
const de = (c: Corte, id: string): Clip => c.clips.find((x) => x.id === id)!;

describe("qué se puede superponer", () => {
  it("dos por las puntas sí; encerrado o tres a la vez, no", () => {
    expect(esValido(con([0, 50], [40, 50]).c)).toBe(true);
    expect(esValido(con([0, 50], [10, 20]).c)).toBe(false);
    expect(esValido(con([0, 50], [0, 60]).c)).toBe(false);
    expect(esValido(con([0, 50], [20, 50], [45, 50]).c)).toBe(false);
  });
  it("un clip que no entra va al primer lugar libre", () => {
    const { c, pista } = con([0, 50], [50, 50]);
    const r = agregarClip(c, nuevoClip({ pista, archivo: "b", inicio: 10, duracion: 20 }));
    expect(r.clips.at(-1)!.inicio).toBe(100);
    expect(c.clips).toHaveLength(2);
  });
});

describe("mover", () => {
  it("no pasa de cero ni deja mover encima de otro", () => {
    const { c, ids } = con([10, 20], [40, 20]);
    expect(de(moverClips(c, [ids[0]], -50)!, ids[0]).inicio).toBe(0);
    expect(moverClips(c, [ids[0]], 30)).toBeNull();
    expect(moverClips(c, ids, 5)!.clips.map((x) => x.inicio)).toEqual([15, 45]);
  });
  it("cambia de pista, y sin pista a donde ir no se mueve", () => {
    const { c, ids } = con([0, 20]);
    expect(de(moverClips(c, ids, 0, -1)!, ids[0]).pista).toBe(pistasDe(c, "video")[0].id);
    expect(moverClips(c, ids, 0, 1)).toBeNull();
  });
  it("el audio separado acompaña, y no cambia de pista con el video", () => {
    const { c, ids } = con([0, 20]);
    const s = separarAudio(c, ids[0])!;
    const m = moverClips(s, ids, 30, -1, ids[0])!;
    expect(m.clips.map((x) => x.inicio)).toEqual([30, 30]);
    expect(m.clips[1].pista).toBe(s.clips[1].pista);
    expect(s.clips[0].mudo).toBe(true);
    expect(separarAudio(s, ids[0])).toBeNull();
  });
});

describe("recortar", () => {
  it("respeta el largo del archivo", () => {
    const { c, ids } = con([10, 50, 20]);
    expect(fin(de(recortar(c, ids[0], "fin", 500, largo), ids[0]))).toBe(90); // 100 − 20 de entrada = 80 cuadros
    const i = de(recortar(c, ids[0], "inicio", -5, largo), ids[0]);
    expect([i.inicio, i.desde, i.duracion]).toEqual([0, 10, 60]);
    expect(de(recortar(c, ids[0], "inicio", 30, largo), ids[0])).toMatchObject({ inicio: 30, desde: 40, duracion: 30 });
  });
  it("una imagen se estira lo que haga falta hacia los dos lados", () => {
    const { c, ids } = con([50, 50]);
    expect(de(recortar(c, ids[0], "fin", 900, () => Infinity), ids[0]).duracion).toBe(850);
    expect(de(recortar(c, ids[0], "inicio", 0, () => Infinity), ids[0])).toMatchObject({ inicio: 0, desde: 0, duracion: 100 });
  });
  it("nunca queda en nada ni se come al vecino", () => {
    const { c, ids } = con([0, 50], [50, 20]);
    expect(de(recortar(c, ids[0], "fin", -10, largo), ids[0]).duracion).toBe(1);
    const r = recortar(c, ids[0], "fin", 90, largo);
    expect(fin(de(r, ids[0]))).toBe(69);
    expect(esValido(r)).toBe(true);
  });
  it("achica los fades que ya no entran", () => {
    const { c, ids } = con([0, 50]);
    c.clips[0] = { ...c.clips[0], fadeIn: 20, fadeOut: 20 };
    expect(de(recortar(c, ids[0], "fin", 30, largo), ids[0])).toMatchObject({ fadeIn: 20, fadeOut: 10 });
  });
});

describe("partir y borrar", () => {
  it("partir no cambia lo que se ve", () => {
    const { c, ids } = con([10, 50, 5]);
    const r = partir(c, 30);
    expect(r.clips.map((x) => [x.inicio, x.desde, x.duracion])).toEqual([[10, 5, 20], [30, 25, 30]]);
    expect(r.clips[0].id).toBe(ids[0]);
    expect(partir(c, 10).clips).toHaveLength(1);
    expect(partir(c, 60).clips).toHaveLength(1);
  });
  it("partir un clip con audio separado deja dos pares", () => {
    const { c, ids } = con([0, 40]);
    const r = partir(separarAudio(c, ids[0])!, 10, ids);
    expect(r.clips).toHaveLength(4);
    expect(new Set(r.clips.map((x) => x.vinculo)).size).toBe(2);
  });
  it("borrar y cerrar el hueco", () => {
    const { c, ids } = con([0, 20], [20, 30], [50, 10]);
    expect(borrarClips(c, [ids[1]]).clips.map((x) => x.inicio)).toEqual([0, 50]);
    expect(borrarClips(c, [ids[1]], true).clips.map((x) => x.inicio)).toEqual([0, 20]);
    expect(borrarClips(c, [ids[0], ids[1]], true).clips.map((x) => x.inicio)).toEqual([0]);
  });
});

describe("transición", () => {
  it("usa el material que sobra y no corre nada", () => {
    const { c, ids } = con([0, 50], [50, 50], [100, 20]);
    const r = ponerTransicion(c, ids[1], "negro", 12, largo)!;
    expect(r.corridos).toBe(0);
    expect(solape(r.corte, de(r.corte, ids[1]))!.cuadros).toBe(12);
    expect(de(r.corte, ids[1])).toMatchObject({ inicio: 50, transicion: "negro" });
    expect(duracionCorte(r.corte)).toBe(120);
  });
  it("sin material de sobra corre lo que sigue", () => {
    const { c, ids } = con([0, 100], [100, 100], [200, 20]);
    const r = ponerTransicion(c, ids[1], "fundido", 12, largo)!;
    expect(r.corridos).toBe(12);
    expect(r.corte.clips.map((x) => x.inicio)).toEqual([0, 88, 188]);
    expect(esValido(r.corte)).toBe(true);
  });
  it("se acorta, se saca con 0 y no se pasa del clip", () => {
    const { c, ids } = con([0, 60], [40, 50]);
    expect(solape(ponerTransicion(c, ids[1], "fundido", 5, largo)!.corte, c.clips[1])!.cuadros).toBe(5);
    const sin = ponerTransicion(c, ids[1], "fundido", 0, largo)!.corte;
    expect(solape(sin, de(sin, ids[1]))).toBeNull();
    expect(anterior(sin, de(sin, ids[1]))!.id).toBe(ids[0]);
    expect(esValido(ponerTransicion(c, ids[1], "fundido", 999, largo)!.corte)).toBe(true);
  });
  it("sin un clip pegado antes no hay transición", () => {
    const { c, ids } = con([0, 10], [30, 10]);
    expect(ponerTransicion(c, ids[1], "fundido", 5, largo)).toBeNull();
  });
});

describe("pistas y puntas", () => {
  it("no se quita la última de su tipo", () => {
    let c: Corte = nuevoCorte();
    c = agregarPista(c, "video");
    expect(pistasDe(c, "video")[0].nombre).toBe("Video 3");
    for (const p of pistasDe(c, "video").slice(1)) c = quitarPista(c, p.id)!;
    expect(quitarPista(c, pistasDe(c, "video")[0].id)).toBeNull();
  });
  it("se pega a la punta más cercana solo si está cerca", () => {
    expect(pegar(7, [0, 50], [10, 100], 5)).toEqual({ delta: 10, en: 10 });
    expect(pegar(20, [0, 50], [10, 100], 5)).toEqual({ delta: 20, en: null });
  });
  it("salta de corte en corte", () => {
    const { c } = con([0, 20], [20, 30]);
    expect(corteVecino(c, 5, 1)).toBe(20);
    expect(corteVecino(c, 20, 1)).toBe(50);
    expect(corteVecino(c, 20, -1)).toBe(0);
  });
});
