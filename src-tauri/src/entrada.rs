//! La carpeta `entrada/`: ahí deja Claude (o quien sea) lo que hay que sumar al proyecto. Acá se la vigila y se mueven
//! archivos; qué hacer con cada pedido lo decide la interfaz (src/nucleo/entrada.ts).

use crate::importar::{self, Importado};
use crate::medios;
use crate::proyecto::{adentro, ahora_ms, escribir, R};
use notify::{RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::time::{Duration, SystemTime};

pub const RESULTADO: &str = "resultado.json";
const HECHOS: &str = "hechos";

/// Mientras exista, se vigila la carpeta.
pub struct Vigia(#[allow(dead_code)] notify::RecommendedWatcher);

/// Llama a `avisar` cuando algo cambia, después de un rato de calma (un archivo que se está copiando avisa muchas veces).
pub fn vigilar(proyecto: &Path, avisar: impl Fn() + Send + 'static) -> R<Vigia> {
    let (tx, rx) = channel();
    let mut w = notify::recommended_watcher(move |e: notify::Result<notify::Event>| {
        if e.is_ok_and(|e| !e.kind.is_access()) {
            let _ = tx.send(());
        }
    })
    .map_err(|e| e.to_string())?;
    w.watch(&proyecto.join("entrada"), RecursiveMode::NonRecursive).map_err(|e| e.to_string())?;
    std::thread::spawn(move || {
        while rx.recv().is_ok() {
            loop {
                match rx.recv_timeout(Duration::from_millis(400)) {
                    Ok(()) => continue,
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => return,
                }
            }
            avisar();
        }
    });
    Ok(Vigia(w))
}

#[derive(Serialize, Debug)]
pub struct Entrante {
    pub nombre: String,
    pub bytes: u64,
    /// Ya se terminó de escribir.
    pub listo: bool,
    /// Es un pedido (`.json`): va el texto.
    pub pedido: Option<String>,
}

/// Quieto hace un momento y sin nadie escribiéndolo.
fn terminado(ruta: &Path, m: &fs::Metadata) -> bool {
    let quieto = m.modified().ok().and_then(|t| SystemTime::now().duration_since(t).ok()).is_none_or(|d| d > Duration::from_millis(700));
    #[cfg(windows)]
    let libre = {
        use std::os::windows::fs::OpenOptionsExt;
        fs::OpenOptions::new().read(true).share_mode(1).open(ruta).is_ok() // FILE_SHARE_READ: falla si alguien lo tiene para escribir
    };
    #[cfg(not(windows))]
    let libre = fs::File::open(ruta).is_ok();
    quieto && libre
}

pub fn lista(proyecto: &Path) -> Vec<Entrante> {
    let mut v: Vec<Entrante> = fs::read_dir(proyecto.join("entrada"))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let nombre = e.file_name().into_string().ok()?;
            let m = e.metadata().ok()?;
            if !m.is_file() || nombre == RESULTADO || nombre.starts_with('.') || nombre.ends_with(".tmp") || nombre.ends_with(".part") || nombre.ends_with(".crdownload") {
                return None;
            }
            let listo = terminado(&e.path(), &m);
            let es_pedido = nombre.to_lowercase().ends_with(".json");
            let pedido = (es_pedido && listo && m.len() < 5_000_000).then(|| fs::read(e.path()).ok()).flatten().map(|b| String::from_utf8_lossy(&b).trim_start_matches('\u{feff}').to_string());
            Some(Entrante { nombre, bytes: m.len(), listo, pedido })
        })
        .collect();
    v.sort_by(|a, b| a.nombre.cmp(&b.nombre));
    v
}

#[derive(Deserialize)]
pub struct Tomar {
    pub nombre: String,
    pub carpeta: String,
}

/// Pasa varios archivos a sus carpetas. Primero los revisa todos: si uno no sirve, no se mueve ninguno.
pub fn tomar(proyecto: &Path, cuales: &[Tomar]) -> R<Vec<Importado>> {
    for t in cuales {
        medios::mirar(&adentro(&proyecto.join("entrada"), &t.nombre)?)?;
    }
    cuales.iter().map(|t| importar::tomar(proyecto, &t.nombre, &t.carpeta)).collect()
}

/// Deja escrito cómo salió un pedido y lo guarda en `entrada/hechos/`.
pub fn cerrar(proyecto: &Path, nombre: &str, resultado: &str) -> R<()> {
    let dir = proyecto.join("entrada");
    let origen = adentro(&dir, nombre)?;
    fs::create_dir_all(dir.join(HECHOS)).map_err(|e| e.to_string())?;
    fs::rename(&origen, dir.join(HECHOS).join(format!("{}-{nombre}", ahora_ms()))).map_err(|e| format!("No se pudo archivar el pedido: {e}"))?;
    escribir(&dir.join(RESULTADO), resultado)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::proyecto::crear;

    #[test]
    fn avisa_lista_y_archiva() {
        let t = tempfile::tempdir().unwrap();
        let p = crear(t.path(), "X", "{}").unwrap();
        let (tx, rx) = channel();
        let _v = vigilar(&p, move || tx.send(()).unwrap()).unwrap();
        fs::write(p.join("entrada/a.json"), "\u{feff}{\"acciones\":[]}").unwrap();
        fs::write(p.join("entrada/foto.png"), "x").unwrap();
        rx.recv_timeout(Duration::from_secs(5)).expect("avisa");
        assert!(!lista(&p)[0].listo || lista(&p)[0].pedido.is_some());
        std::thread::sleep(Duration::from_millis(800));
        let l = lista(&p);
        assert_eq!(l.iter().map(|e| (e.nombre.as_str(), e.listo)).collect::<Vec<_>>(), [("a.json", true), ("foto.png", true)]);
        assert_eq!(l[0].pedido.as_deref(), Some("{\"acciones\":[]}"));
        let abierto = fs::OpenOptions::new().append(true).open(p.join("entrada/foto.png")).unwrap();
        assert!(!cfg!(windows) || !lista(&p)[1].listo, "alguien lo está escribiendo");
        drop(abierto);
        cerrar(&p, "a.json", "{\"ok\":true}").unwrap();
        assert_eq!(lista(&p).len(), 1);
        assert_eq!(fs::read_dir(p.join("entrada/hechos")).unwrap().count(), 1);
        assert!(cerrar(&p, "../proyecto.json", "{}").is_err());
        assert!(tomar(&p, &[Tomar { nombre: "foto.png".into(), carpeta: "sets".into() }]).is_err(), "no es una imagen de verdad");
        assert!(p.join("entrada/foto.png").is_file());
    }
}
