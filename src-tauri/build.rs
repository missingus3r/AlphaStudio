use std::path::Path;

/// Commit y fecha de compilación, para la versión del pie. El "+" marca que había cambios sin commitear al compilar.
/// Sin git (una copia sin .git), el commit queda vacío.
fn datos_de_compilacion() {
    let manifest = std::env::var("CARGO_MANIFEST_DIR").unwrap();
    let repo = Path::new(&manifest).parent().unwrap().to_path_buf();
    let git = |args: &[&str]| {
        std::process::Command::new("git")
            .current_dir(&repo)
            .args(args)
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
    };
    // `--exclude=*`: solo el hash, sin el nombre del tag adelante.
    let commit = git(&["describe", "--always", "--dirty=+", "--exclude=*"]).unwrap_or_default();
    let built = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    println!("cargo:rustc-env=ALPHASTUDIO_COMMIT={commit}");
    println!("cargo:rustc-env=ALPHASTUDIO_BUILT={built}");
    for f in [".git/HEAD", ".git/index"] {
        println!("cargo:rerun-if-changed={}", repo.join(f).display());
    }
}

fn main() {
    datos_de_compilacion();
    // El manifiesto de Windows (common controls v6) lo pone el enlazador y no el recurso de tauri-build: así también
    // lo tienen los ejecutables de los tests, que sin él no arrancan (STATUS_ENTRYPOINT_NOT_FOUND).
    let manifest = Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("windows-app-manifest.xml");
    println!("cargo:rerun-if-changed=windows-app-manifest.xml");
    let mut attrs = tauri_build::Attributes::new();
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        attrs = attrs.windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest());
        println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg=/MANIFESTINPUT:{}", manifest.display());
    }
    tauri_build::try_build(attrs).expect("tauri-build");
}
