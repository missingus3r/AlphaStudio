import { describe, expect, it } from "vitest";
import { aplicarPedido, revisarPedido, type Accion } from "./entrada";
import { clipsDe, pistasDe } from "./corte";
import { crearElemento, episodios, nuevoProyecto, referenciasDe, type Archivo } from "./modelo";
import { armarPedido, conInstrucciones, contexto, instrucciones } from "./pedido";

const archivo = (id: string, tipo: Archivo["tipo"] = "video"): Archivo => ({ id, ruta: `escenas/${id}.mp4`, tipo, nombre: id, duracion: 5, ancho: 1920, alto: 1080, audio: true, liviano: false, prompt: "", modelo: "", creado: 0 });
function base() {
  const p = nuevoProyecto("Prueba", "serie", { ancho: 1920, alto: 1080, fps: 24 });
  p.elementos.push(crearElemento(p, "set", "Cocina", null));
  return { p, ep: episodios(p)[0].id };
}

describe("pedidos de Claude", () => {
  const bueno = {
    acciones: [
      { tipo: "elemento", clase: "personaje", nombre: "Ana", archivo: "ana.png", alias: "ana" },
      { tipo: "elemento", clase: "escena", nombre: "Ana llega", archivo: "toma1.mp4", referencias: ["@ana", "cocina"], prompt: "entra", modelo: "x1" },
      { tipo: "dialogo", escena: "Ana llega", personaje: "Ana", texto: "Hola" },
      { tipo: "corte", elementos: ["Ana llega", "Ana"] },
    ],
  };
  it("suma elementos, enlaces, diálogo y corte", () => {
    const { p, ep } = base();
    const r = revisarPedido(p, bueno, ["ana.png", "toma1.mp4"]);
    expect(r.errores).toEqual([]);
    expect(r.archivos).toEqual([{ nombre: "ana.png", clase: "personaje" }, { nombre: "toma1.mp4", clase: "escena" }]);
    const h = aplicarPedido(p, r.acciones, new Map([["ana.png", archivo("a1", "imagen")], ["toma1.mp4", archivo("v1")]]), ep);
    const escena = p.elementos.find((e) => e.nombre === "Ana llega")!;
    expect(referenciasDe(p, escena.id).map((e) => e.nombre)).toEqual(["Ana", "Cocina"]);
    expect(escena).toMatchObject({ episodio: ep, archivos: [{ prompt: "entra", modelo: "x1" }] });
    expect(p.dialogos[0]).toMatchObject({ texto: "Hola", escena: escena.id });
    const v = clipsDe(p.cortes[ep], pistasDe(p.cortes[ep], "video")[1].id);
    expect(v.map((x) => [x.inicio, x.duracion])).toEqual([[0, 120], [120, 96]]);
    expect(h.ids["Ana llega"]).toBe(escena.id);
  });
  it("un pedido con algo mal dice qué y no pide mover nada raro", () => {
    const { p } = base();
    const errores = (acciones: unknown[], hay: string[] = []) => revisarPedido(p, { acciones }, hay).errores.join(" ");
    expect(errores([{ tipo: "elemento", clase: "set", nombre: "X", archivo: "../proyecto.json" }], ["../proyecto.json"])).toContain("sin carpetas");
    expect(errores([{ tipo: "elemento", clase: "set", nombre: "X", archivo: "C:x.png" }], ["C:x.png"])).toContain("sin carpetas");
    expect(errores([{ tipo: "elemento", clase: "auto", nombre: "X" }])).toContain("clase");
    expect(errores([{ tipo: "version", elemento: "Nadie", archivo: "a.mp4" }], ["a.mp4"])).toContain("Nadie");
    expect(errores([{ tipo: "elemento", clase: "set", nombre: "X", archivo: "no.png" }])).toContain("no está entrada/no.png");
    expect(errores([{ tipo: "borrar" }])).toContain("tipo");
    expect(errores([null])).toContain("Acción 1");
    for (const x of [null, 3, "hola", {}, { acciones: 1 }]) expect(revisarPedido(p, x, []).errores).toHaveLength(1);
  });
  it("una versión nueva queda elegida", () => {
    const { p, ep } = base();
    const r = revisarPedido(p, [{ tipo: "version", elemento: p.elementos[0].id, archivo: "c.png" } as Accion], ["c.png"]);
    aplicarPedido(p, r.acciones, new Map([["c.png", archivo("c2", "imagen")]]), ep);
    expect(p.elementos[0].principal).toBe("c2");
  });
});

describe("lo que se le dice a Claude", () => {
  it("el pedido lleva referencias, diálogo y a dónde va", () => {
    const { p, ep } = base();
    const e = crearElemento(p, "escena", "Llegada", ep);
    p.elementos.push(e);
    p.enlaces.push({ id: "l", de: p.elementos[0].id, a: e.id });
    p.dialogos.push({ id: "d", episodio: ep, escena: e.id, personaje: null, texto: "¿Hay alguien?", acotacion: "", audio: null, orden: 1 });
    const t = armarPedido(p, e, "video", "De noche.");
    for (const x of ["Llegada", "Set Cocina", "¿Hay alguien?", "De noche.", e.id, "24 cuadros"]) expect(t).toContain(x);
    expect(contexto(p, ep, e.id).elementos[1].referencias).toEqual([p.elementos[0].id]);
  });
  it("CLAUDE.md respeta lo que escribió la persona", () => {
    const { p } = base();
    const una = conInstrucciones("# Mis notas\n", instrucciones(p));
    expect(una).toContain("# Mis notas");
    const dos = conInstrucciones(una, instrucciones({ ...p, nombre: "Otro nombre" }));
    expect(dos).toContain("# Otro nombre");
    expect(dos).toContain("# Mis notas");
    expect(dos.match(/AlphaStudio: inicio/g)).toHaveLength(1);
  });
});
