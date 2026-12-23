//! Entorno limpio para la terminal (viene de AlphaTerm).
//!
//! Si AlphaStudio se abre desde otro programa (Claude Code, VS Code…) hereda su entorno: variables que apagan los colores,
//! marcas de «sesión hija» y hasta tokens. Eso se le saca a la terminal, salvo que la persona lo tenga puesto en su entorno
//! de siempre (el registro en Windows; `/etc/environment` y `environment.d` en Linux): ahí es una preferencia y se respeta.

use std::collections::HashSet;

const EXACT: &[&str] = &["NO_COLOR", "FORCE_COLOR", "CLICOLOR", "CLICOLOR_FORCE", "CLAUDECODE", "CLAUDE_PID", "CI"];
const PREFIXES: &[&str] = &["CLAUDE_CODE_", "CLAUDE_AGENT_", "CLAUDE_PREVIEW_", "CODEX_SANDBOX", "VSCODE_GIT_", "TERM_SESSION_"];

/// ¿Es algo heredado del programa que abrió AlphaStudio, que no tiene que llegar a la terminal?
pub fn is_inherited_noise(name: &str) -> bool {
    let up = name.to_ascii_uppercase();
    EXACT.contains(&up.as_str()) || PREFIXES.iter().any(|p| up.starts_with(p))
}

#[cfg(not(windows))]
fn casa() -> std::path::PathBuf {
    std::env::var_os("HOME").map(Into::into).unwrap_or_else(|| "/".into())
}

/// Nombres de las variables puestas en el entorno de siempre, del usuario y del sistema.
pub fn persistent_names() -> HashSet<String> {
    let mut out = HashSet::new();
    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        use winreg::RegKey;
        for (root, key) in [
            (HKEY_CURRENT_USER, "Environment"),
            (HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
        ] {
            if let Ok(k) = RegKey::predef(root).open_subkey(key) {
                for (name, _) in k.enum_values().flatten() {
                    out.insert(name.to_ascii_uppercase());
                }
            }
        }
    }
    #[cfg(not(windows))]
    {
        let mut files = vec![std::path::PathBuf::from("/etc/environment"), casa().join(".pam_environment")];
        let mut dirs = vec![std::path::PathBuf::from("/etc/environment.d")];
        dirs.push(casa().join(".config/environment.d"));
        for d in dirs {
            if let Ok(rd) = std::fs::read_dir(d) {
                files.extend(rd.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e == "conf")));
            }
        }
        for f in files {
            if let Ok(text) = std::fs::read_to_string(f) {
                out.extend(env_file_names(&text));
            }
        }
    }
    out
}

/// Nombres definidos en un archivo de entorno (`NOMBRE=valor`, `export NOMBRE=valor` o `NOMBRE DEFAULT=…` de pam).
#[cfg_attr(windows, allow(dead_code))]
fn env_file_names(text: &str) -> Vec<String> {
    text.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .filter_map(|l| {
            let l = l.strip_prefix("export ").unwrap_or(l).trim_start();
            let name: String = l.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
            let rest = l[name.len()..].trim_start();
            (!name.is_empty() && (rest.starts_with('=') || rest.starts_with("DEFAULT") || rest.starts_with("OVERRIDE"))).then(|| name.to_ascii_uppercase())
        })
        .collect()
}

/// Las variables de este proceso que hay que sacarle a una terminal nueva.
pub fn to_remove(current: impl Iterator<Item = String>, persistent: &HashSet<String>) -> Vec<String> {
    current.filter(|n| is_inherited_noise(n) && !persistent.contains(&n.to_ascii_uppercase())).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saca_lo_heredado_y_respeta_lo_del_usuario() {
        let current = ["NO_COLOR", "CLAUDE_CODE_CHILD_SESSION", "CLAUDECODE", "PATH", "TERM", "CLAUDE_CODE_MESSAGING_TOKEN", "FORCE_COLOR", "Path", "CI"]
            .iter()
            .map(|s| s.to_string());
        let persistent: HashSet<String> = ["FORCE_COLOR".to_string(), "PATH".to_string()].into_iter().collect();
        let r = to_remove(current, &persistent);
        assert_eq!(r, vec!["NO_COLOR", "CLAUDE_CODE_CHILD_SESSION", "CLAUDECODE", "CLAUDE_CODE_MESSAGING_TOKEN", "CI"]);
        assert!(!is_inherited_noise("CLAUDE_CONFIG_DIR"), "una configuración del usuario, no del proceso padre");
        assert!(!is_inherited_noise("ANTHROPIC_API_KEY"));
    }

    #[test]
    fn lee_los_nombres_de_un_archivo_de_entorno() {
        let text = "# comentario\nPATH=\"/usr/bin\"\nexport NO_COLOR=1\n  FORCE_COLOR DEFAULT=1\nraro\n=x\n";
        assert_eq!(env_file_names(text), ["PATH", "NO_COLOR", "FORCE_COLOR"]);
    }
}
