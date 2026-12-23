//! Traer archivos al proyecto. Siempre se copian: el original queda donde estaba.

use crate::medios::{self, Datos};
use crate::proyecto::{adentro, nombre_limpio, CARPETAS, R};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Importado {
    /// Relativa al proyecto, con "/".
    pub ruta: String,
    pub nombre: String,
    #[serde(flatten)]
    pub datos: Datos,
}

fn carpeta_valida(c: &str) -> R<()> {
    if CARPETAS.contains(&c) && !["entrada", "exportados"].contains(&c) {
        Ok(())
    } else {
        Err(format!("Carpeta desconocida: {c}"))
    }
}

/// Reserva un nombre que no esté usado (crea el archivo vacío, para que dos copias a la vez no elijan el mismo).
pub fn nombre_libre(dir: &Path, nombre: &str) -> R<PathBuf> {
    let limpio = nombre_limpio(nombre);
    let p = Path::new(&limpio);
    let base = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "archivo".into());
    let ext = p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    for n in 1..10_000 {
        let ruta = dir.join(if n == 1 { format!("{base}{ext}") } else { format!("{base} {n}{ext}") });
        match fs::OpenOptions::new().write(true).create_new(true).open(&ruta) {
            Ok(_) => return Ok(ruta),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("No se pudo escribir en {}: {e}", dir.display())),
        }
    }
    Err("No hay un nombre libre".into())
}

/// Deja un margen: un disco lleno rompe todo lo demás.
const MARGEN: u64 = 500 * 1024 * 1024;

pub fn espacio_libre(ruta: &Path) -> Option<u64> {
    let real = ruta.canonicalize().ok()?;
    let real = PathBuf::from(real.to_string_lossy().trim_start_matches(r"\\?\"));
    let discos = sysinfo::Disks::new_with_refreshed_list().ok()?;
    discos.iter().filter(|d| real.starts_with(d.mount_point())).max_by_key(|d| d.mount_point().as_os_str().len()).map(|d| d.available_space())
}

pub fn hay_lugar(proyecto: &Path, bytes: u64) -> R<()> {
    if espacio_libre(proyecto).is_some_and(|l| l < bytes + MARGEN) {
        return Err("No hay lugar en el disco.".into());
    }
    Ok(())
}

/// Un archivo que llegó de internet. Si no se puede leer se deja igual en la carpeta: pudo costar créditos.
pub fn guardar(proyecto: &Path, carpeta: &str, nombre: &str, bytes: &[u8]) -> R<Importado> {
    carpeta_valida(carpeta)?;
    let destino = nombre_libre(&proyecto.join(carpeta), nombre)?;
    if let Err(e) = fs::write(&destino, bytes) {
        let _ = fs::remove_file(&destino);
        return Err(format!("No se pudo guardar «{nombre}»: {e}"));
    }
    Ok(armar(carpeta, &destino, medios::mirar(&destino)?))
}

/// Copia un archivo de afuera a una carpeta del proyecto.
pub fn copiar(proyecto: &Path, origen: &Path, carpeta: &str) -> R<Importado> {
    carpeta_valida(carpeta)?;
    let datos = medios::mirar(origen)?;
    let nombre = origen.file_name().ok_or("Archivo sin nombre")?.to_string_lossy().into_owned();
    let pesa = fs::metadata(origen).map_err(|e| e.to_string())?.len();
    if espacio_libre(proyecto).is_some_and(|l| l < pesa + MARGEN) {
        return Err(format!("No hay lugar en el disco para copiar «{nombre}»."));
    }
    let destino = nombre_libre(&proyecto.join(carpeta), &nombre)?;
    if let Err(e) = fs::copy(origen, &destino) {
        let _ = fs::remove_file(&destino);
        return Err(format!("No se pudo copiar «{nombre}»: {e}"));
    }
    Ok(armar(carpeta, &destino, datos))
}

/// Pasa un archivo de `entrada/` a su carpeta (ya está adentro del proyecto: se mueve, no se duplica).
pub fn tomar(proyecto: &Path, nombre: &str, carpeta: &str) -> R<Importado> {
    carpeta_valida(carpeta)?;
    let origen = adentro(&proyecto.join("entrada"), nombre)?;
    let datos = medios::mirar(&origen)?;
    let destino = nombre_libre(&proyecto.join(carpeta), nombre)?;
    if let Err(e) = fs::rename(&origen, &destino) {
        let _ = fs::remove_file(&destino);
        return Err(format!("No se pudo mover «{nombre}»: {e}"));
    }
    Ok(armar(carpeta, &destino, datos))
}

fn armar(carpeta: &str, destino: &Path, datos: Datos) -> Importado {
    let archivo = destino.file_name().unwrap().to_string_lossy().into_owned();
    Importado { ruta: format!("{carpeta}/{archivo}"), nombre: destino.file_stem().unwrap().to_string_lossy().into_owned(), datos }
}
