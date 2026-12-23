#!/usr/bin/env node
// Installs the freshly built AlphaStudio into a per-version folder.
// Windows:
// - Copies alphastudio.exe to %LOCALAPPDATA%\AlphaStudio\versiones\<version>\ (if that version is open, to a folder
//   next to it with a time stamp).
// - Creates or updates the "AlphaStudio <version>" desktop shortcut, and any AlphaStudio shortcut pinned to the taskbar.
// Deletes nothing: earlier versions stay in their folders. Your projects live in their own folders, and the
// list of projects in %LOCALAPPDATA%\io.github.missingus3r.alphastudio, so every version opens them.
//
// Linux: copies the AppImage (from <build folder>/bundle/appimage) to ~/.local/share/AlphaStudio/versiones/<version>/,
// writes its menu entry (~/.local/share/applications/alphastudio.desktop) and the desktop launcher ("AlphaStudio <version>.desktop").
// Both: records where this code lives for app-versions (registerHere), so the app updates itself from then on.
//
// Usage: node scripts/install.mjs [--desde <build folder>]   (default src-tauri/target/release)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerHere } from "./app-versions.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const from = path.resolve(arg("--desde") ?? path.join(repo, "src-tauri", "target", "release"));
const version = JSON.parse(fs.readFileSync(path.join(repo, "src-tauri", "tauri.conf.json"), "utf8")).version;
const EXE = "alphastudio.exe";

if (process.platform !== "win32") {
  installLinux();
  registerHere(repo);
  process.exit(0);
}

function installLinux() {
  const dir = path.join(from, "bundle", "appimage");
  const appimage = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => f.endsWith(".AppImage")) : undefined;
  if (!appimage) {
    console.error(`Falta el AppImage en ${dir}. ¿Se compiló? (npx tauri build --bundles appimage,deb)`);
    process.exit(1);
  }
  const share = process.env.XDG_DATA_HOME && path.isAbsolute(process.env.XDG_DATA_HOME)
    ? process.env.XDG_DATA_HOME
    : path.join(os.homedir(), ".local", "share");
  const dest = path.join(share, "AlphaStudio", "versiones", version);
  fs.mkdirSync(dest, { recursive: true });
  const target = path.join(dest, "AlphaStudio.AppImage");
  // Copy next to it and rename: an AppImage that is running can't be overwritten in place.
  fs.copyFileSync(path.join(dir, appimage), `${target}.tmp`);
  fs.chmodSync(`${target}.tmp`, 0o755);
  fs.renameSync(`${target}.tmp`, target);

  const icon = path.join(dest, "alphastudio.png");
  fs.copyFileSync(path.join(repo, "src-tauri", "icons", "128x128@2x.png"), icon);
  const icons = path.join(share, "icons", "hicolor", "128x128", "apps");
  const apps = path.join(share, "applications");
  fs.mkdirSync(icons, { recursive: true });
  fs.mkdirSync(apps, { recursive: true });
  fs.copyFileSync(path.join(repo, "src-tauri", "icons", "128x128.png"), path.join(icons, "alphastudio.png"));

  const execQ = `"${target.replace(/(["`$\\])/g, "\\$1").replace(/%/g, "%%")}"`;
  const entry = (name) =>
    [
      "[Desktop Entry]",
      "Type=Application",
      `Name=${name}`,
      "GenericName=Editor de video",
      "Comment=Películas y series con IA, de la referencia al corte final",
      `Exec=${execQ}`,
      `Icon=${icon}`,
      "Categories=AudioVideo;Video;AudioVideoEditing;",
      "Keywords=video;edicion;montaje;storyboard;ia;",
      "StartupWMClass=Alphastudio",
      "StartupNotify=true",
      "Terminal=false",
      `X-AlphaStudio-Version=${version}`,
      "",
    ].join("\n");

  const menu = path.join(apps, "alphastudio.desktop");
  fs.writeFileSync(menu, entry("AlphaStudio"));
  try {
    execFileSync("update-desktop-database", [apps], { stdio: "ignore" });
  } catch {
    /* optional */
  }

  // Desktop: an "AlphaStudio <version>" launcher (replaces older ones, like AlphaDisk/AlphaTerm).
  let desktop = "";
  try {
    desktop = execFileSync("xdg-user-dir", ["DESKTOP"], { encoding: "utf8" }).trim();
  } catch {
    desktop = path.join(os.homedir(), "Desktop");
  }
  if (desktop && desktop !== os.homedir() && fs.existsSync(desktop)) {
    const name = `AlphaStudio ${version}.desktop`;
    const ours = fs
      .readdirSync(desktop)
      .filter((f) => /^AlphaStudio.*\.desktop$/i.test(f) && /X-AlphaStudio-Version=/.test(fs.readFileSync(path.join(desktop, f), "utf8")));
    const replaced = ours.filter((f) => f !== name);
    for (const f of replaced) fs.rmSync(path.join(desktop, f));
    const file = path.join(desktop, name);
    fs.writeFileSync(file, entry(`AlphaStudio ${version}`), { mode: 0o755 });
    fs.chmodSync(file, 0o755);
    // GNOME's desktop only launches the ones marked as trusted.
    try {
      execFileSync("gio", ["set", file, "metadata::trusted", "true"], { stdio: "ignore" });
    } catch {
      /* other desktops don't need it */
    }
    console.log(`Escritorio: ${name}${replaced.length ? ` (reemplaza a ${replaced.join(", ")})` : ""}`);
  }
  console.log(`\nAlphaStudio ${version} instalada en ${dest}.`);
}
if (!fs.existsSync(path.join(from, EXE))) {
  console.error(`Falta ${EXE} en ${from}. ¿Se compiló? (npx tauri build --no-bundle)`);
  process.exit(1);
}

const base = path.join(process.env.LOCALAPPDATA ?? path.join(process.env.USERPROFILE, "AppData", "Local"), "AlphaStudio", "versiones");
function install() {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  for (const dir of [path.join(base, version), path.join(base, `${version}-${stamp}`)]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(path.join(from, EXE), path.join(dir, EXE));
      return dir;
    } catch (e) {
      if (e.code !== "EBUSY" && e.code !== "EPERM") throw e;
      console.log(`${dir} está en uso (esa versión está abierta): se instala al lado.`);
    }
  }
  throw new Error("No se pudo copiar la versión nueva.");
}
const dir = install();
const exe = path.join(dir, EXE);

// Shortcuts through inline PowerShell (WScript.Shell): works even where .ps1 files are blocked.
const ps = (script) => execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" }).trim();
const q = (s) => `'${s.replace(/'/g, "''")}'`;
const point = (file) =>
  ps(
    [
      `$sh = New-Object -ComObject WScript.Shell`,
      `$l = $sh.CreateShortcut(${q(file)})`,
      `$antes = $l.TargetPath`,
      `$l.TargetPath = ${q(exe)}`,
      `$l.IconLocation = ${q(`${exe},0`)}`,
      `$l.Description = ${q(`AlphaStudio ${version}`)}`,
      `if (-not $l.WorkingDirectory) { $l.WorkingDirectory = $env:USERPROFILE }`,
      `$l.Save()`,
      `$antes`,
    ].join("; "),
  );
const targetOf = (file) => ps(`(New-Object -ComObject WScript.Shell).CreateShortcut(${q(file)}).TargetPath`);

const desktop = ps("[Environment]::GetFolderPath('Desktop')");
const name = `AlphaStudio ${version}.lnk`;
const ours = fs
  .readdirSync(desktop)
  .filter((f) => /^AlphaStudio.*\.lnk$/i.test(f))
  .filter((f) => /alphastudio\.exe$/i.test(targetOf(path.join(desktop, f))));
const main = ours.find((f) => f.toLowerCase() === name.toLowerCase()) ?? ours[0] ?? name;
const before = point(path.join(desktop, main));
if (main !== name) fs.renameSync(path.join(desktop, main), path.join(desktop, name));
console.log(`Escritorio: ${name}${main !== name ? ` (antes "${main}")` : ""}\n  antes: ${before || "(nuevo)"}\n  ahora: ${exe}`);

const taskbar = path.join(process.env.APPDATA ?? "", "Microsoft", "Internet Explorer", "Quick Launch", "User Pinned", "TaskBar");
if (fs.existsSync(taskbar)) {
  for (const f of fs.readdirSync(taskbar).filter((f) => /^AlphaStudio.*\.lnk$/i.test(f))) {
    if (!/alphastudio\.exe$/i.test(targetOf(path.join(taskbar, f)))) continue;
    point(path.join(taskbar, f));
    console.log(`Barra de tareas: ${f} → ${exe}`);
  }
}
registerHere(repo);
console.log(`\nAlphaStudio ${version} instalada en ${dir}.`);
