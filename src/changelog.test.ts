import { describe, expect, it } from "vitest";
import { versionTooltip } from "./appInfo";
import { between, cmpVersion, fmtDate, type ChangeVersion } from "./changelog";

const v = (version: string | null): ChangeVersion => ({
  version,
  date: version ? "2026-12-19T12:00:00-03:00" : null,
  released: !!version,
  commits: [{ hash: "h", short: "h", date: "2026-12-19T12:00:00-03:00", subject: "s", body: "" }],
});

describe("changelog (front)", () => {
  it("compara versiones por número y no como texto", () => {
    expect(cmpVersion("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(cmpVersion("0.5.4", "0.5.4")).toBe(0);
    expect(cmpVersion("0.5.1", "0.5.4")).toBeLessThan(0);
    expect(cmpVersion("1.0.0", "0.99.99")).toBeGreaterThan(0);
  });

  it("filtra entre versiones: desde (exclusiva) hasta (inclusiva)", () => {
    const list = [v(null), v("0.5.4"), v("0.5.3"), v("0.5.2"), v("0.5.1")];
    expect(between(list).map((x) => x.version)).toEqual([null, "0.5.4", "0.5.3", "0.5.2", "0.5.1"]);
    expect(between(list, "0.5.1", "0.5.3").map((x) => x.version)).toEqual(["0.5.3", "0.5.2"]);
    expect(between(list, "0.5.3").map((x) => x.version)).toEqual([null, "0.5.4"]);
    expect(between(list, undefined, "0.5.2").map((x) => x.version)).toEqual(["0.5.2", "0.5.1"]);
    expect(between(list, "0.5.4", "0.5.2")).toEqual([]);
  });

  it("formatea la fecha o devuelve vacío si no hay", () => {
    expect(fmtDate(null)).toBe("");
    expect(fmtDate("2026-12-19T12:00:00-03:00")).toContain("2026");
  });

  it("arma el tooltip de versión con commit limpio, sucio o sin git", () => {
    expect(versionTooltip({ version: "0.5.4", commit: "6c20fe7", built: 1_766_200_000, exe: "/bin/alphastudio" }))
      .toMatch(/^AlphaStudio 0\.5\.4\ncommit 6c20fe7\ncompilado .+\n\/bin\/alphastudio$/);
    expect(versionTooltip({ version: "0.5.4", commit: "6c20fe7+", built: 0, exe: "" }))
      .toBe("AlphaStudio 0.5.4\ncommit 6c20fe7 (con cambios sin commitear)\ncompilado ?");
    expect(versionTooltip({ version: "0.5.4", commit: "", built: 0, exe: "" }))
      .toBe("AlphaStudio 0.5.4\nsin datos de git\ncompilado ?");
  });
});
