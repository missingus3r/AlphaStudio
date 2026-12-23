#!/usr/bin/env node
// Genera src/generated/changelog.json desde git: cada versión (tag vX.Y.Z) con sus commits, para el botón
// «Novedades» del pie. Lo corren `npm run dev`, `build`, `typecheck` y `test` (así la app siempre lo lleva).
// El archivo está en .gitignore. Como release.mjs hace el tag antes de compilar, la versión nueva ya sale con
// su nombre; lo que esté arriba del último tag aparece como «Sin publicar».
//
// Uso: node scripts/changelog.mjs [--next <versión>]
//      --next: nombre para los commits que todavía no tienen tag (la versión que se está compilando).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { groupByVersion, LOG_FORMAT, parseLog, parseTags } from "./changelog-lib.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(repo, "src", "generated", "changelog.json");
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const git = (args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });

let data;
try {
  const commits = parseLog(git(["log", `--format=${LOG_FORMAT}`]));
  const tags = parseTags(git(["tag", "-l", "v*", "--format=%(refname:short)%1f%(objectname)%1f%(*objectname)"]));
  data = { generatedAt: new Date().toISOString(), versions: groupByVersion(commits, tags, arg("--next")) };
} catch {
  // Sin git (por ejemplo, una copia sin .git): changelog vacío en vez de romper la compilación.
  data = { generatedAt: new Date().toISOString(), versions: [] };
}
fs.mkdirSync(path.dirname(out), { recursive: true });
const text = JSON.stringify(data, null, 1) + "\n";
// No reescribir si no cambió nada (evita recargas de más en `npm run dev`).
const strip = (s) => s.replace(/"generatedAt": "[^"]*"/, "");
const before = fs.existsSync(out) ? fs.readFileSync(out, "utf8") : "";
if (strip(before) !== strip(text)) fs.writeFileSync(out, text);
const n = data.versions.reduce((s, v) => s + v.commits.length, 0);
console.log(`changelog: ${data.versions.length} versiones, ${n} commits`);
