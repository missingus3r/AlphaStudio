/**
 * Aviso de actualización (app-versions): qué mostrar según el estado que dejaron los scripts en
 * status/alphastudio.json. Lógica pura; el componente es UpdateNotice.tsx. Igual que AlphaDisk, sin i18n.
 */

/** Compara dos versiones `x.y.z` por número: negativo, 0 o positivo. */
export function cmpVersion(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

export interface UpdateChange {
  es: string;
}

export interface UpdateStatus {
  id: string;
  state: string;
  /** La versión publicada de la que habla el estado. */
  version?: string;
  current?: string;
  reason?: string;
  branch?: string;
  log?: string;
  changes?: UpdateChange[];
}

export interface Notice {
  kind: "updating" | "installed" | "blocked" | "failed";
  text: string;
  step?: string;
}

/** Estados mientras corre una actualización: check.mjs escribe "updating"; update.mjs, cada paso. */
export const IN_PROGRESS = new Set(["updating", "pulling", "deps", "building"]);

function stepText(state: string): string {
  if (state === "deps") return "dependencias";
  if (state === "building") return "compilando";
  return "bajando";
}

function blockedText(s: UpdateStatus, version: string): string {
  switch (s.reason) {
    case "dirty":
    case "unpushed":
      return `Hay ${version}, pero en esta PC tenés cambios sin subir`;
    case "branch":
      return `Hay ${version}, pero esta PC está en la rama ${s.branch ?? ""}`;
    case "ahead-of-version":
    case "diverged":
      return `Hay ${version}, pero el código de esta PC está más adelante`;
    default:
      return `Hay ${version}, pero esta PC no puede actualizarse sola`;
  }
}

/** El aviso para un estado, o null si no hay nada que decir (también para la versión que ya corre). */
export function noticeFor(s: UpdateStatus | null, running: string): Notice | null {
  if (!s?.version || cmpVersion(s.version, running) <= 0) return null;
  const version = s.version;
  if (IN_PROGRESS.has(s.state)) return { kind: "updating", text: `Actualizando a ${version}…`, step: stepText(s.state) };
  if (s.state === "installed") return { kind: "installed", text: `AlphaStudio ${version} instalada: se usa la próxima vez que la abras` };
  if (s.state === "blocked") return { kind: "blocked", text: blockedText(s, version) };
  if (s.state === "failed") return { kind: "failed", text: `No se pudo actualizar a ${version}` };
  return null;
}
