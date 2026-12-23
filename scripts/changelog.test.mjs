import { describe, expect, it } from "vitest";
import { groupByVersion, LOG_FORMAT, parseLog, parseTags } from "./changelog-lib.mjs";

const US = "\x1f";
const RS = "\x1e";

describe("changelog", () => {
  const log = [
    ["h4", "d4", "2026-11-20T12:00:00-03:00", "Versión 0.3.0", "Sube de 0.2.0 a 0.3.0."],
    ["h3", "d3", "2026-11-20T11:00:00-03:00", "Fundidos entre clips", "- detalle\n\nCo-Authored-By: Claude <x@y>\nClaude-Session: https://z"],
    ["h2", "d2", "2026-11-20T10:00:00-03:00", "Versión 0.2.0", "cuerpo"],
    ["h1", "d1", "2026-11-18T09:00:00-03:00", "Mapa de relaciones", ""],
    ["h0", "d0", "2026-11-17T09:00:00-03:00", "Primer commit", ""],
  ]
    .map((f) => f.join(US) + RS)
    .join("\n");

  it("lee el log y saca las firmas", () => {
    const c = parseLog(log);
    expect(c).toHaveLength(5);
    expect(c[1]).toMatchObject({ short: "d3", subject: "Fundidos entre clips", body: "- detalle" });
    expect(c[3].body).toBe("");
    expect(LOG_FORMAT).toContain("%H");
  });

  it("ignora registros vacíos o sin asunto", () => {
    expect(parseLog("")).toEqual([]);
    expect(parseLog(["h", "d", "2026-01-01", "", ""].join(US) + RS)).toEqual([]);
  });

  it("tags anotados y livianos, solo vX.Y.Z", () => {
    const t = parseTags(["v0.2.0" + US + "tagobj" + US + "h2", "v0.1.0" + US + "h1" + US, "otro" + US + "h0" + US, "v0.3" + US + "h3" + US, ""].join("\r\n"));
    expect([...t]).toEqual([["h2", "0.2.0"], ["h1", "0.1.0"]]);
  });

  it("agrupa por versión; lo de antes del primer tag queda en la más vieja", () => {
    const commits = parseLog(log);
    const tags = new Map([["h4", "0.3.0"], ["h2", "0.2.0"]]);
    const v = groupByVersion(commits, tags, undefined);
    expect(v.map((x) => [x.version, x.commits.map((c) => c.short)])).toEqual([
      ["0.3.0", ["d4", "d3"]],
      ["0.2.0", ["d2", "d1", "d0"]],
    ]);
    expect(v[1].date).toBe("2026-11-20T10:00:00-03:00");
    expect(v.every((x) => x.released)).toBe(true);
  });

  it("con versión nueva, lo de arriba del último tag va con ese nombre", () => {
    const commits = parseLog(log);
    const v = groupByVersion(commits, new Map([["h2", "0.2.0"]]), "0.3.0", "AHORA");
    expect(v[0]).toMatchObject({ version: "0.3.0", date: "AHORA", released: true });
    expect(v[0].commits).toHaveLength(2);
  });

  it("sin versión nueva, lo de arriba del último tag queda sin publicar", () => {
    const commits = parseLog(log);
    const v = groupByVersion(commits, new Map([["h2", "0.2.0"]]), undefined);
    expect(v[0]).toMatchObject({ version: null, date: null, released: false });
    expect(v[0].commits).toHaveLength(2);
    expect(groupByVersion([], new Map(), undefined)).toEqual([]);
  });
});
