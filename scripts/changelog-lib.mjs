// Lógica pura del changelog (sin git ni archivos: se prueba en changelog.test.mjs). Copia de la de AlphaTerm,
// sin las traducciones (AlphaStudio es solo en español).

const US = "\x1f";
const RS = "\x1e";
/** Formato de `git log` que entiende parseLog. */
export const LOG_FORMAT = `%H${US}%h${US}%aI${US}%s${US}%b${RS}`;

/** Líneas de firma que no le suman nada al changelog. */
const NOISE = /^(Co-Authored-By|Claude-Session|Signed-off-by):/i;

/** Commits del log (del más nuevo al más viejo): { hash, short, date, subject, body } sin las firmas. */
export function parseLog(raw) {
  return raw
    .split(RS)
    .map((r) => r.replace(/^\s+/, ""))
    .filter(Boolean)
    .map((r) => {
      const [hash, short, date, subject = "", body = ""] = r.split(US);
      const clean = body
        .split(/\r?\n/)
        .filter((l) => !NOISE.test(l.trim()))
        .join("\n")
        .trim();
      return { hash, short, date, subject: subject.trim(), body: clean };
    })
    .filter((c) => c.hash && c.subject);
}

/**
 * Tags de versión: líneas "nombre<US>objeto<US>objeto apuntado" (los tags anotados apuntan a un objeto tag; el
 * commit de verdad es el tercer campo). Solo vX.Y.Z. Devuelve commit → versión.
 */
export function parseTags(raw) {
  const out = new Map();
  for (const line of raw.split(/\r?\n/)) {
    const [name, obj, deref] = line.split(US);
    const m = /^v(\d+\.\d+\.\d+)$/.exec((name ?? "").trim());
    if (!m || !obj) continue;
    out.set((deref || obj).trim(), m[1]);
  }
  return out;
}

/**
 * Agrupa los commits (del más nuevo al más viejo) por versión: cada tag abre su versión y los commits más viejos,
 * hasta el tag anterior, son de esa versión. Así lo de antes del primer tag queda en la versión más vieja. Lo que
 * está arriba del último tag es `next` (la versión que se está compilando) o «sin publicar» (version null).
 */
export function groupByVersion(commits, tags, next, now = new Date().toISOString()) {
  const versions = [];
  let current = { version: next ?? null, date: next ? now : null, released: !!next, commits: [] };
  for (const c of commits) {
    const tagged = tags.get(c.hash);
    if (tagged) {
      if (current.commits.length) versions.push(current);
      current = { version: tagged, date: c.date, released: true, commits: [] };
    }
    current.commits.push(c);
  }
  if (current.commits.length) versions.push(current);
  return versions;
}
