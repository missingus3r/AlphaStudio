//! Actualizaciones entre PCs (app-versions, github.com/missingus3r/app-versions), igual que AlphaDisk y AlphaTerm.
//!
//! Al abrir (una vez por proceso, unos segundos después de mostrar la ventana) AlphaStudio corre
//! `node <app-versions>/bin/check.mjs alphastudio --current <versión>` sin ventana. Ese script decide si hay una
//! versión publicada más nueva y si el código de esta PC se puede llevar a ella, y arranca la actualización solo.
//! Lo único que AlphaStudio lee de vuelta es `status/alphastudio.json` en la carpeta de cada PC (misma regla que
//! lib/home.mjs de app-versions):
//!   Windows: %LOCALAPPDATA%\app-versions · Linux: $XDG_DATA_HOME/app-versions (si es absoluta) o
//!   ~/.local/share/app-versions · APP_VERSIONS_HOME reemplaza a las dos.
//! Sin app-versions en la PC (o sin node) no pasa nada ni se muestra nada.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::AppHandle;

const APP_ID: &str = "alphastudio";
/// El chequeo espera un momento para no competir con la ventana que abre ni con la primera sync.
const START_DELAY: Duration = Duration::from_secs(5);

/// La carpeta de app-versions de esta PC; `get` lee una variable de entorno.
pub fn home_dir_from(get: impl Fn(&str) -> Option<OsString>, windows: bool) -> Option<PathBuf> {
    if let Some(h) = get("APP_VERSIONS_HOME").filter(|v| !v.is_empty()) {
        return Some(PathBuf::from(h));
    }
    if windows {
        let base = get("LOCALAPPDATA")
            .map(PathBuf::from)
            .or_else(|| get("USERPROFILE").map(|p| PathBuf::from(p).join("AppData").join("Local")))?;
        return Some(base.join("app-versions"));
    }
    // Solo cuenta un XDG_DATA_HOME absoluto (la especificación); se mira como texto para que la regla sea igual en todo SO.
    let xdg = get("XDG_DATA_HOME").filter(|v| v.to_string_lossy().starts_with('/')).map(PathBuf::from);
    let base = xdg.or_else(|| get("HOME").map(|h| PathBuf::from(h).join(".local").join("share")))?;
    Some(base.join("app-versions"))
}

/// Las compilaciones de desarrollo (`tauri dev`, casi siempre una versión más vieja que la publicada) moverían y
/// recompilarían el clon de verdad en segundo plano: solo chequean si APP_VERSIONS_HOME apunta a una carpeta de prueba.
pub fn should_check(debug_build: bool, has_override: bool) -> bool {
    !debug_build || has_override
}

fn home_dir() -> Option<PathBuf> {
    home_dir_from(|k| std::env::var_os(k), cfg!(windows))
}

/// El clon de app-versions registrado en esta PC (config.json), si hay.
pub fn versions_repo(home: &Path) -> Option<PathBuf> {
    let text = std::fs::read_to_string(home.join("config.json")).ok()?;
    let cfg: serde_json::Value = serde_json::from_str(&text).ok()?;
    cfg["versionsRepo"].as_str().map(PathBuf::from)
}

/// status/alphastudio.json, o None si falta o no se entiende (los scripts igual lo escriben de una vez).
pub fn read_status(home: &Path) -> Option<serde_json::Value> {
    let text = std::fs::read_to_string(home.join("status").join(format!("{APP_ID}.json"))).ok()?;
    serde_json::from_str(&text).ok()
}

/// La ruta completa de node según el PATH.
fn node_exe() -> PathBuf {
    let name = if cfg!(windows) { "node.exe" } else { "node" };
    std::env::var_os("PATH")
        .and_then(|p| std::env::split_paths(&p).map(|d| d.join(name)).find(|f| f.is_file()))
        .unwrap_or_else(|| PathBuf::from(name))
}

/// Corre `node <app-versions>/bin/<script> <args>` sin ventana. Un hilo espera al hijo (sin zombis en Linux).
fn run_script(repo: &Path, script: &str, args: Vec<String>) -> Result<(), String> {
    let path = repo.join("bin").join(script);
    if !path.is_file() {
        return Err(format!("No está el script: {}", path.display()));
    }
    let mut cmd = std::process::Command::new(node_exe());
    cmd.arg(&path)
        .args(&args)
        .current_dir(repo)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.spawn().map_err(|e| format!("node: {e}"))?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

/// Una vez por proceso, desde `setup`: unos segundos después, le pregunta a app-versions si hay que actualizar.
pub fn start(app: AppHandle) {
    if !should_check(cfg!(debug_assertions), std::env::var_os("APP_VERSIONS_HOME").is_some()) {
        return;
    }
    let version = app.package_info().version.to_string();
    std::thread::spawn(move || {
        std::thread::sleep(START_DELAY);
        let Some(repo) = home_dir().and_then(|h| versions_repo(&h)) else { return };
        if let Err(e) = run_script(&repo, "check.mjs", vec![APP_ID.into(), "--current".into(), version]) {
            eprintln!("app-versions: {e}");
        }
    });
}

#[tauri::command]
pub fn update_status() -> Option<serde_json::Value> {
    home_dir().and_then(|h| read_status(&h))
}

/// «Reintentar»: vuelve a correr update.mjs para la versión del estado.
#[tauri::command]
pub async fn update_retry() -> Result<(), String> {
    let home = home_dir().ok_or("No hay carpeta de app-versions")?;
    let repo = versions_repo(&home).ok_or("app-versions no está configurado en esta PC")?;
    let version = read_status(&home).and_then(|s| s["version"].as_str().map(str::to_string)).ok_or("No hay una versión para reintentar")?;
    tauri::async_runtime::spawn_blocking(move || run_script(&repo, "update.mjs", vec![APP_ID.into(), "--version".into(), version]))
        .await
        .map_err(|e| e.to_string())?
}

/// «Ver registro»: abre el registro de la última actualización con el programa de siempre.
#[tauri::command]
pub fn update_open_log() -> Result<(), String> {
    let log = update_status().and_then(|s| s["log"].as_str().map(str::to_string)).ok_or("No hay registro")?;
    if !Path::new(&log).is_file() {
        return Err("No está el registro".into());
    }
    let opener = if cfg!(windows) { "explorer.exe" } else { "xdg-open" };
    std::process::Command::new(opener).arg(&log).spawn().map(|_| ()).map_err(|e| format!("{opener}: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<OsString> {
        let pairs: Vec<(String, String)> = pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        move |k: &str| pairs.iter().find(|(key, _)| key == k).map(|(_, v)| OsString::from(v))
    }

    #[test]
    fn home_override_wins() {
        assert_eq!(home_dir_from(env(&[("APP_VERSIONS_HOME", "/x")]), false), Some(PathBuf::from("/x")));
    }

    #[test]
    fn home_on_windows_uses_localappdata() {
        let local = r"C:\Users\usuario\AppData\Local";
        assert_eq!(home_dir_from(env(&[("LOCALAPPDATA", local)]), true), Some(PathBuf::from(local).join("app-versions")));
    }

    #[test]
    fn home_on_linux_ignores_a_relative_xdg_data_home() {
        let expected = PathBuf::from("/h").join(".local").join("share").join("app-versions");
        assert_eq!(home_dir_from(env(&[("HOME", "/h"), ("XDG_DATA_HOME", "rel")]), false), Some(expected));
        assert_eq!(home_dir_from(env(&[("HOME", "/h"), ("XDG_DATA_HOME", "/d")]), false), Some(PathBuf::from("/d").join("app-versions")));
    }

    #[test]
    fn status_reads_whole_files_only() {
        let home = tempfile::tempdir().unwrap();
        assert!(read_status(home.path()).is_none());
        std::fs::create_dir_all(home.path().join("status")).unwrap();
        std::fs::write(home.path().join("status").join("alphastudio.json"), "{\"id\":").unwrap();
        assert!(read_status(home.path()).is_none(), "archivo a medio escribir");
        std::fs::write(home.path().join("status").join("alphastudio.json"), "{\"state\":\"building\",\"version\":\"0.5.1\"}").unwrap();
        assert_eq!(read_status(home.path()).unwrap()["version"], "0.5.1");
    }

    #[test]
    fn dev_builds_only_check_against_a_test_folder() {
        assert!(should_check(false, false), "las de release siempre chequean");
        assert!(!should_check(true, false), "tauri dev de una versión vieja no debe recompilar el clon de verdad");
        assert!(should_check(true, true), "con APP_VERSIONS_HOME (carpeta de prueba) también chequea en dev");
    }

    #[test]
    fn versions_repo_comes_from_the_config() {
        let home = tempfile::tempdir().unwrap();
        assert!(versions_repo(home.path()).is_none());
        std::fs::write(home.path().join("config.json"), "{\"versionsRepo\":\"/v\",\"apps\":{}}").unwrap();
        assert_eq!(versions_repo(home.path()), Some(PathBuf::from("/v")));
    }
}
