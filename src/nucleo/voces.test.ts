import { describe, expect, it } from "vitest";
import { crearElemento, episodios, leerProyecto, nuevoProyecto, referenciasDe, type Archivo, type Dialogo } from "./modelo";
import { creditosDe, estadoVoz, lineasDe, MODELO_VOZ, nombreDeLinea, sumarVoz, textoDeMuestra, textoParaVoz } from "./voces";

const audio = (id: string, prompt = "", modelo = `${MODELO_VOZ}, voz Caro`): Archivo => ({ id, ruta: `sonidos/${id}.mp3`, tipo: "audio", nombre: id, duracion: 2, ancho: 0, alto: 0, audio: true, liviano: false, prompt, modelo, creado: 0 });
function base() {
  const p = nuevoProyecto("P", "pelicula", { ancho: 1920, alto: 1080, fps: 24 });
  const ana = crearElemento(p, "personaje", "Ana", null);
  p.elementos.push(ana);
  const ep = episodios(p)[0].id;
  const linea = (id: string, texto: string, acotacion = ""): Dialogo => ({ id, episodio: ep, escena: null, personaje: ana.id, texto, acotacion, audio: null, orden: p.dialogos.length + 1 });
  p.dialogos.push(linea("a", "Ya llegó.", "en voz baja"));
  p.dialogos.push(linea("b", "¿Quién?"), linea("c", "  "));
  return { p, ana, ep };
}

describe("voces", () => {
  it("la acotación va entre corchetes y cuenta como letras", () => {
    expect(textoParaVoz({ texto: " Ya llegó. ", acotacion: "(en voz baja)" })).toBe("[en voz baja] Ya llegó.");
    expect(textoParaVoz({ texto: "Hola", acotacion: "medio-dormida [casi]" })).toBe("[medio dormida casi] Hola");
    expect(textoParaVoz({ texto: "Hola", acotacion: "" })).toBe("Hola");
    expect(creditosDe([{ texto: "Hola", acotacion: "" }, { texto: "¡Sí!", acotacion: "ríe" }])).toBe(4 + 10);
  });
  it("suma el audio a la línea, y rehacer suma una versión", () => {
    const { p, ana, ep } = base();
    expect(lineasDe(p, ep).map((d) => [d.id, estadoVoz(p, d)])).toEqual([["a", "falta"], ["b", "falta"]]);
    const e = sumarVoz(p, "a", audio("1", "[en voz baja] Ya llegó."))!;
    expect([e.clase, e.nombre, p.dialogos[0].audio]).toEqual(["sonido", "Ana: Ya llegó.", e.id]);
    expect(referenciasDe(p, e.id)).toEqual([ana]);
    expect(estadoVoz(p, p.dialogos[0])).toBe("lista");
    p.dialogos[0].texto = "Ya llegaron.";
    expect(estadoVoz(p, p.dialogos[0])).toBe("cambio");
    sumarVoz(p, "a", audio("2", "[en voz baja] Ya llegaron."));
    expect([e.archivos.length, e.principal, estadoVoz(p, p.dialogos[0])]).toEqual([2, "2", "lista"]);
  });
  it("no pisa un audio que comparten dos líneas ni marca los de afuera", () => {
    const { p } = base();
    const todo = crearElemento(p, "sonido", "Toma entera", null, [audio("x", "", "")]);
    p.elementos.push(todo);
    p.dialogos[0].audio = p.dialogos[1].audio = todo.id;
    expect(estadoVoz(p, p.dialogos[0])).toBe("lista");
    sumarVoz(p, "a", audio("1"));
    expect([todo.archivos.length, p.dialogos[1].audio, p.dialogos[0].audio === todo.id]).toEqual([1, todo.id, false]);
    expect(sumarVoz(p, "no está", audio("2"))).toBeUndefined();
  });
  it("nombres cortos, muestra y la voz sobrevive a guardar", () => {
    const { p, ana } = base();
    p.dialogos[1].texto = "Una línea bastante larga que no entra entera en el nombre";
    expect(nombreDeLinea(p, p.dialogos[1])).toBe("Ana: Una línea bastante larga que no entra…");
    expect(textoDeMuestra(p, ana.id)).toBeNull();
    p.dialogos[0].texto = "x".repeat(120);
    expect(textoDeMuestra(p, ana.id)?.length).toBeGreaterThan(100);
    ana.voz = { id: "v1", nombre: "Caro" };
    expect(leerProyecto(JSON.parse(JSON.stringify(p))).elementos[0].voz).toEqual({ id: "v1", nombre: "Caro" });
  });
});
