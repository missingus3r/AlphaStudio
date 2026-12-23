import { describe, expect, it } from "vitest";
import { crearElemento, enlazar, nuevoProyecto, type Archivo, type Clase } from "./modelo";
import { costo, elegir, formatoPara, imagenesPara, lineasDeModelo, MODELOS, modeloIA, modeloInicial, precio, resumen } from "./modelos";
import { armarPedido } from "./pedido";

const archivo = (id: string, tipo: Archivo["tipo"], duracion = 0): Archivo => ({ id, ruta: `x/${id}.png`, tipo, nombre: id, duracion, ancho: 1920, alto: 1080, audio: false, liviano: false, prompt: "", modelo: "", creado: 0 });
function base() {
  const p = nuevoProyecto("P", "pelicula", { ancho: 1920, alto: 1080, fps: 24 });
  const sumar = (c: Clase, n: string, a: Archivo[] = []) => { const e = crearElemento(p, c, n, null, a); p.elementos.push(e); return e; };
  const [ana, muelle, vineta, escena] = [sumar("personaje", "Ana", [archivo("ana", "imagen")]), sumar("set", "Muelle", [archivo("muelle", "imagen")]), sumar("storyboard", "V1", [archivo("v1", "imagen")]), sumar("escena", "Ana llega")];
  for (const r of [ana, muelle, vineta]) enlazar(p, r.id, escena.id);
  return { p, escena };
}
const m = (id: string) => modeloIA(id)!;

describe("lista de modelos", () => {
  it("cada modelo se puede usar", () => {
    expect(new Set(MODELOS.map((x) => x.id)).size).toBe(MODELOS.length);
    for (const x of MODELOS) {
      expect(x.calidades.map((c) => c.id), x.nombre).toContain(x.comun);
      expect(x.calidades.every((c, i, l) => !i || c.cuesta > l[i - 1].cuesta), x.nombre).toBe(true);
      expect(x.hace === "imagen" || x.segundos.length > 0, x.nombre).toBe(true);
      expect(!x.final || x.inicio, x.nombre).toBe(true);
    }
  });
  it("«el más barato» lo es entre los de su cuenta", () => {
    const videos = MODELOS.filter((x) => x.hace === "video" && x.conector === "Magnific");
    const barato = videos.reduce((a, b) => (b.calidades[0].cuesta < a.calidades[0].cuesta ? b : a));
    expect(MODELOS.filter((x) => x.marca === "El más barato")).toEqual([barato]);
  });
  it("cuenta créditos, formato y resumen", () => {
    const { p, escena } = base();
    expect(costo(m("muse-video-2"), { ...elegir(m("muse-video-2"), p, escena), segundos: 4 })).toBe(300);
    expect(costo(m("imagen-nano-banana-3"), elegir(m("imagen-nano-banana-3"), p, escena))).toBe(65);
    expect(formatoPara(m("muse-video-2"), 1080, 1920)).toEqual({ formato: "9:16", exacto: true });
    expect(formatoPara(m("muse-video-2"), 2048, 858)).toEqual({ formato: "21:9", exacto: true });
    expect(formatoPara(m("ltx-v2-fast"), 1080, 1920).exacto).toBe(false);
    expect(resumen(m("muse-video-2"))).toBe("720p, 4 a 30 s, 20 referencias o imagen de inicio");
    expect(resumen(m("kling-25"))).toBe("720p a 1080p, 5 o 10 s, sin sonido, imagen de inicio y final");
    expect(precio(m("bytedance-seedance-pro-2.5"))).toBe("200 a 1.760");
  });
});

describe("elegir un modelo", () => {
  it("primero borrador con la viñeta de inicio, después la versión final con referencias", () => {
    const { p, escena } = base();
    expect(imagenesPara(p, escena).map((x) => x.archivo.id)).toEqual(["v1", "ana", "muelle"]);
    const borrador = modeloInicial(escena, "video");
    expect([borrador.id, elegir(borrador, p, escena)]).toMatchObject(["ltx-v2-fast", { usa: "inicio", inicio: "v1", segundos: 6, sonido: true }]);
    escena.archivos.push(archivo("t1", "video", 9.6));
    const final = modeloInicial(escena, "video");
    expect([final.id, elegir(final, p, escena)]).toMatchObject(["muse-video-2", { usa: "referencias", referencias: ["v1", "ana", "muelle"], segundos: 10 }]);
  });
  it("al cambiar de modelo se queda con lo que sirve", () => {
    const { p, escena } = base();
    const s = elegir(m("bytedance-seedance-pro-2.5"), p, escena);
    const antes = { ...s, calidad: "1080p", segundos: 23, usa: "inicio" as const, inicio: "ana", final: "muelle", sonido: false };
    expect(elegir(m("kling-25"), p, escena, antes)).toMatchObject({ calidad: "1080p", segundos: 10, inicio: "ana", final: "muelle", sonido: false });
    expect(elegir(m("kling-25"), p, escena, { ...antes, calidad: "480p" })).toMatchObject({ calidad: "720p", final: null });
    expect(elegir(m("muse-video-2"), p, escena, antes)).toMatchObject({ calidad: "720p", segundos: 23, usa: "inicio", final: null, sonido: true });
    // LTX solo sabe arrancar de una imagen: al volver a uno que da a elegir, van las referencias.
    expect(elegir(m("muse-video-2"), p, escena, elegir(m("ltx-v2-fast"), p, escena))).toMatchObject({ usa: "referencias", referencias: ["v1", "ana", "muelle"] });
    expect(elegir(m("kling-25"), p, escena, { ...antes, final: "ana" }).final).toBeNull();
  });
});

describe("el pedido con modelo", () => {
  it("dice modelo, imágenes y costo", () => {
    const { p, escena } = base();
    const muse = { ...elegir(m("muse-video-2"), p, escena), referencias: ["ana"], segundos: 8 };
    const t = armarPedido(p, escena, "video", "Que llueva", muse);
    expect(t).toContain("Modelo: Muse Video 2, con el conector de Magnific (muse-video-2). 8 segundos, 720p, 16:9, con sonido.");
    expect(t).toContain("Pasale como referencia: x/ana.png.");
    expect(t).toContain("unos 600 créditos de Magnific");
    expect(t).toContain("Que llueva");
    const ltx = lineasDeModelo(p, escena, elegir(m("ltx-v2-fast"), p, escena)).join("\n");
    expect(ltx).toContain("Imagen de inicio: x/v1.png.");
    expect(ltx).toContain("contá en el prompt cómo son");
    expect(ltx).not.toContain("Pasale como referencia");
    p.enlaces = p.enlaces.slice(-1);
    expect(lineasDeModelo(p, escena, elegir(m("ltx-v2-fast"), p, escena)).join()).not.toContain("El resto");
  });
  it("sin modelo elegido queda como antes", () => {
    const { p, escena } = base();
    expect(armarPedido(p, escena, "video", "")).not.toContain("Modelo:");
  });
});
