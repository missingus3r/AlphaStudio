import { describe, expect, it } from "vitest";
import { guionATexto, igual, parsearGuion } from "./guion";
import { Historial } from "./historial";
import { agregarEpisodio, agregarTemporada, crearElemento, elementosDe, enlazar, episodios, leerProyecto, nombreEpisodio, nuevoProyecto, quitarElemento, quitarEpisodio } from "./modelo";
import { sumarAlCorte } from "./montar";
import { codigo, duracion } from "./tiempo";

const serie = () => nuevoProyecto("Serie", "serie", { ancho: 1920, alto: 1080, fps: 25 });

describe("proyecto", () => {
  it("episodios y temporadas", () => {
    const p = serie();
    agregarEpisodio(p, p.temporadas[0].id)!.nombre = "La casa";
    expect(nombreEpisodio(p, episodios(p)[1].id)).toBe("E2 La casa");
    agregarTemporada(p);
    expect(nombreEpisodio(p, episodios(p)[2].id)).toBe("T2 E1");
    expect(Object.keys(p.cortes)).toHaveLength(3);
    expect(quitarEpisodio(p, episodios(p)[2].id)).toBe(true);
    expect(p.temporadas).toHaveLength(1);
  });
  it("quitar un episodio no pierde sus escenas, y el último no se quita", () => {
    const p = serie();
    const b = agregarEpisodio(p, p.temporadas[0].id)!;
    p.elementos.push(crearElemento(p, "escena", "X", b.id));
    quitarEpisodio(p, b.id);
    expect(p.elementos[0].episodio).toBeNull();
    expect(quitarEpisodio(p, episodios(p)[0].id)).toBe(false);
  });
  it("quitar un elemento limpia todo lo que lo nombra", () => {
    const p = serie();
    const ep = episodios(p)[0].id;
    const a = crearElemento(p, "personaje", "Ana", null);
    const v = crearElemento(p, "escena", "Toma", ep, [{ id: "f", ruta: "escenas/f.mp4", tipo: "video", nombre: "f", duracion: 2, ancho: 1, alto: 1, audio: false, liviano: false, prompt: "", modelo: "", creado: 0 }]);
    p.elementos.push(a, v);
    expect(enlazar(p, a.id, v.id)).toBe(true);
    expect(enlazar(p, v.id, a.id)).toBe(false);
    expect(enlazar(p, a.id, a.id)).toBe(false);
    expect(sumarAlCorte(p, ep, [v.id])).toBe(1);
    quitarElemento(p, v.id);
    expect([p.enlaces.length, p.cortes[ep].clips.length]).toEqual([0, 0]);
    expect(elementosDe(p, null, ep).map((e) => e.nombre)).toEqual(["Ana"]);
  });
  it("lee proyectos incompletos y rechaza basura o versiones más nuevas", () => {
    const p = serie();
    const { mapa: _m, cortes: _c, ...parte } = p;
    expect(Object.keys(leerProyecto(parte).cortes)).toEqual([episodios(p)[0].id]);
    expect(() => leerProyecto({ hola: 1 })).toThrow("no se entiende");
    expect(() => leerProyecto({ ...p, formato: 99 })).toThrow("más nueva");
  });
});

describe("guion", () => {
  it("«Escena: nombre» es el nombre solo, y los nombres no miran mayúsculas ni tildes", () => {
    expect(parsearGuion("Escena: Toma 2 - Subida\nAna: Hola.\nESCENA 4\nAna: Chau.").map((l) => l.escena)).toEqual(["Toma 2 - Subida", "ESCENA 4"]);
    expect([igual("TOMAS", "Tomás"), igual("Ana", "Ana B")]).toEqual([true, false]);
  });
  it("lee las dos formas", () => {
    const l = parsearGuion(`INT. COCINA - NOCHE\nAna entra despacio.\n\nANA\n(en voz baja)\n¿Hay alguien?\nContestame.\n\nUno (off): Acá estoy.\nEXT. PATIO\nTOMÁS: Vamos.`);
    expect(l).toEqual([
      { escena: "INT. COCINA - NOCHE", personaje: "ANA", acotacion: "en voz baja", texto: "¿Hay alguien? Contestame." },
      { escena: "INT. COCINA - NOCHE", personaje: "Uno", acotacion: "off", texto: "Acá estoy." },
      { escena: "EXT. PATIO", personaje: "TOMÁS", acotacion: "", texto: "Vamos." },
    ]);
    expect(parsearGuion("")).toEqual([]);
  });
  it("lo que escribe se vuelve a leer", () => {
    const p = serie();
    const ana = crearElemento(p, "personaje", "Ana", null);
    p.elementos.push(ana);
    p.dialogos.push({ id: "d", episodio: episodios(p)[0].id, escena: null, personaje: ana.id, texto: "Hola.", acotacion: "seria", audio: null, orden: 1 });
    expect(parsearGuion(guionATexto(p, episodios(p)[0].id))).toEqual([{ escena: "", personaje: "ANA", acotacion: "seria", texto: "Hola." }]);
  });
});

describe("historial y tiempo", () => {
  it("deshace, rehace y junta los cambios seguidos", () => {
    const h = new Historial<number>();
    h.anotar(0, "a", "", 0);
    h.anotar(1, "vol", "v", 10);
    h.anotar(2, "vol", "v", 20);
    expect(h.deshacer(3)).toEqual({ que: "vol", antes: 1 });
    expect(h.deshacer(1)).toEqual({ que: "a", antes: 0 });
    expect(h.deshacer(0)).toBeNull();
    expect(h.rehacer(0)!.antes).toBe(1);
    expect(h.rehacer(1)!.antes).toBe(3);
  });
  it("escribe tiempos", () => {
    expect(codigo(25 * 3661 + 7, 25)).toBe("01:01:01:07");
    expect([duracion(7), duracion(3723)]).toEqual(["0:07", "1:02:03"]);
  });
});
