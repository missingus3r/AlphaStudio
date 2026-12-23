/** Versión del ejecutable que corre (una sola consulta por ventana). */
import { invoke } from "@tauri-apps/api/core";
import { version as pkgVersion } from "../package.json";

export interface AppInfo {
  version: string;
  /** Commit corto; con "+" si había cambios sin commitear al compilar. */
  commit: string;
  /** Fecha de compilación (unix, segundos). */
  built: number;
  /** Ruta del ejecutable en uso. */
  exe: string;
}

const FALLBACK: AppInfo = { version: pkgVersion, commit: "", built: 0, exe: "" };

let cached: Promise<AppInfo> | null = null;
export const appInfo = () => (cached ??= invoke<AppInfo>("app_info").catch(() => FALLBACK));

/** "AlphaStudio 0.5.4\ncommit 6c20fe7 (con cambios sin commitear)\ncompilado 20/12/2026 17:15\n…". */
export function versionTooltip(i: AppInfo): string {
  const built = i.built ? new Date(i.built * 1000).toLocaleString("es-UY", { dateStyle: "short", timeStyle: "short" }) : "?";
  const dirty = i.commit.endsWith("+");
  const hash = i.commit.replace(/\+$/, "");
  const commit = i.commit ? (dirty ? `commit ${hash} (con cambios sin commitear)` : `commit ${hash}`) : "sin datos de git";
  return [`AlphaStudio ${i.version}`, commit, `compilado ${built}`, i.exe].filter(Boolean).join("\n");
}
