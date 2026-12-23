//! Proyectos en disco: la lista de esta PC, crear, abrir, guardar y los respaldos. El contenido de proyecto.json lo entiende
//! la interfaz (src/nucleo/modelo.ts); acá solo se cuida que se escriba entero y que siempre haya una copia para volver.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const ARCHIVO: &str = "proyecto.json";
pub const OCULTA: &str = ".alphastudio";
pub const CARPETAS: &[&str] = &["personajes", "sets", "objetos", "storyboards", "escenas", "sonidos", "entrada", "exportados"];
/// Como mucho un respaldo cada tanto tiempo, y cuántos se guardan.
const CADA: Duration = Duration::from_secs(10 * 60);
const TOPE: usize = 30;

pub type R<T> = Result<T, String>;

pub fn ahora_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Escribe al lado y renombra: si se corta la luz queda el archivo de antes o el nuevo, nunca la mitad.
pub fn escribir(ruta: &Path, texto: &str) -> R<()> {
    let tmp = ruta.with_extension("tmp");
    let r = (|| {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(texto.as_bytes())?;
        f.sync_all()?;
        fs::rename(&tmp, ruta)
    })();
    r.map_err(|e| format!("No se pudo guardar {}: {e}", ruta.display()))
}

/// Un nombre que sirva de carpeta o de archivo en Windows.
pub fn nombre_limpio(nombre: &str) -> String {
    let s: String = nombre.chars().map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { ' ' } else { c }).collect();
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    let s: String = s.chars().take(80).collect();
    let s = s.trim_matches(|c| c == '.' || c == ' ').to_string();
    let base = s.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reservado = ["CON", "PRN", "AUX", "NUL"].contains(&base.as_str())
        || (base.len() == 4 && (base.starts_with("COM") || base.starts_with("LPT")) && base.as_bytes()[3].is_ascii_digit());
    if s.is_empty() {
        "Sin nombre".into()
    } else if reservado {
        format!("_{s}")
    } else {
        s
    }
}

/// Una ruta de adentro del proyecto. Rechaza las absolutas, las que tienen `..` y las que salen por un enlace.
pub fn adentro(carpeta: &Path, relativa: &str) -> R<PathBuf> {
    let r = Path::new(relativa);
    if relativa.is_empty() || !r.components().all(|c| matches!(c, Component::Normal(_))) || relativa.contains(':') {
        return Err(format!("Ruta fuera del proyecto: {relativa}"));
    }
    let completa = carpeta.join(r);
    if let (Ok(real), Ok(base)) = (completa.canonicalize(), carpeta.canonicalize()) {
        if !real.starts_with(&base) {
            return Err(format!("Ruta fuera del proyecto: {relativa}"));
        }
    }
    Ok(completa)
}

pub fn oculta(carpeta: &Path, sub: &str) -> PathBuf {
    carpeta.join(OCULTA).join(sub)
}

fn armar_carpetas(carpeta: &Path) -> R<()> {
    for d in CARPETAS.iter().map(|c| carpeta.join(c)).chain(["derivados", "respaldos"].iter().map(|c| oculta(carpeta, c))) {
        fs::create_dir_all(&d).map_err(|e| format!("No se pudo crear {}: {e}", d.display()))?;
    }
    Ok(())
}

/// Crea la carpeta del proyecto adentro de `donde`. Si ya hay una con ese nombre, le suma un número.
pub fn crear(donde: &Path, nombre: &str, datos: &str) -> R<PathBuf> {
    serde_json::from_str::<Value>(datos).map_err(|e| format!("Proyecto inválido: {e}"))?;
    fs::create_dir_all(donde).map_err(|e| format!("No se pudo crear {}: {e}", donde.display()))?;
    let limpio = nombre_limpio(nombre);
    let mut carpeta = donde.join(&limpio);
    let mut n = 2;
    while carpeta.exists() {
        carpeta = donde.join(format!("{limpio} {n}"));
        n += 1;
    }
    armar_carpetas(&carpeta)?;
    escribir(&carpeta.join(ARCHIVO), datos)?;
    Ok(carpeta)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Abierto {
    pub ruta: String,
    pub datos: Value,
    /// Algo que la persona tiene que saber (por ejemplo, que se abrió un respaldo).
    pub aviso: Option<String>,
}

pub fn abrir(carpeta: &Path) -> R<Abierto> {
    let archivo = carpeta.join(ARCHIVO);
    if !archivo.is_file() {
        return Err(format!("En {} no hay un proyecto de AlphaStudio (falta {ARCHIVO}).", carpeta.display()));
    }
    let ruta = carpeta.display().to_string();
    let leido = fs::read_to_string(&archivo).map_err(|e| e.to_string()).and_then(|t| serde_json::from_str::<Value>(&t).map_err(|e| e.to_string()));
    match leido {
        Ok(datos) => {
            armar_carpetas(carpeta)?;
            Ok(Abierto { ruta, datos, aviso: None })
        }
        Err(e) => {
            // El principal está roto: se deja a un costado (no se borra) y se abre el respaldo más nuevo que se entienda.
            for r in respaldos(carpeta) {
                let Ok(datos) = leer_respaldo(carpeta, &r.nombre) else { continue };
                let roto = carpeta.join(format!("proyecto-roto-{}.json", ahora_ms()));
                fs::copy(&archivo, &roto).map_err(|e| e.to_string())?;
                let texto = serde_json::to_string_pretty(&datos).map_err(|e| e.to_string())?;
                escribir(&archivo, &texto)?;
                return Ok(Abierto { ruta, datos, aviso: Some(format!("El archivo del proyecto estaba dañado. Se abrió el respaldo {}.", r.cuando)) });
            }
            Err(format!("El archivo del proyecto está dañado y no hay respaldos: {e}"))
        }
    }
}

/// Guarda, y cada 10 minutos deja antes una copia de lo que había.
pub fn guardar(carpeta: &Path, datos: &str) -> R<()> {
    serde_json::from_str::<serde::de::IgnoredAny>(datos).map_err(|e| format!("Proyecto inválido: {e}"))?;
    let archivo = carpeta.join(ARCHIVO);
    if !carpeta.is_dir() {
        return Err(format!("No está la carpeta del proyecto: {}", carpeta.display()));
    }
    let dir = oculta(carpeta, "respaldos");
    let toca = respaldos(carpeta).first().is_none_or(|r| ahora_ms().saturating_sub(r.ms) > CADA.as_millis() as u64);
    // Solo se respalda algo que se entiende: un archivo roto no tiene que empujar afuera a los buenos.
    if toca && fs::read_to_string(&archivo).is_ok_and(|t| serde_json::from_str::<serde::de::IgnoredAny>(&t).is_ok()) {
        let _ = fs::create_dir_all(&dir);
        let _ = fs::copy(&archivo, dir.join(format!("{}.json", ahora_ms())));
        for viejo in respaldos(carpeta).into_iter().skip(TOPE) {
            let _ = fs::remove_file(dir.join(viejo.nombre));
        }
    }
    escribir(&archivo, datos)
}

#[derive(Serialize)]
pub struct Respaldo {
    pub nombre: String,
    pub ms: u64,
    pub cuando: String,
}

/// Del más nuevo al más viejo.
pub fn respaldos(carpeta: &Path) -> Vec<Respaldo> {
    let mut v: Vec<Respaldo> = fs::read_dir(oculta(carpeta, "respaldos"))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let nombre = e.file_name().into_string().ok()?;
            let ms: u64 = nombre.strip_suffix(".json")?.parse().ok()?;
            let min = ahora_ms().saturating_sub(ms) / 60_000;
            let cuando = match min {
                0..=1 => "de recién".to_string(),
                2..=59 => format!("de hace {min} minutos"),
                60..=119 => "de hace una hora".to_string(),
                120..=2879 => format!("de hace {} horas", min / 60),
                _ => format!("de hace {} días", min / 1440),
            };
            Some(Respaldo { nombre, ms, cuando })
        })
        .collect();
    v.sort_by_key(|r| std::cmp::Reverse(r.ms));
    v
}

pub fn leer_respaldo(carpeta: &Path, nombre: &str) -> R<Value> {
    let ruta = adentro(&oculta(carpeta, "respaldos"), nombre)?;
    let texto = fs::read_to_string(&ruta).map_err(|e| format!("No se pudo leer el respaldo: {e}"))?;
    serde_json::from_str(&texto).map_err(|e| format!("El respaldo está dañado: {e}"))
}

// ---------- La lista de proyectos de esta PC ----------

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Conocido {
    pub ruta: String,
    pub abierto: u64,
}

pub fn leer_lista(archivo: &Path) -> Vec<Conocido> {
    fs::read_to_string(archivo).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

pub fn anotar(archivo: &Path, carpeta: &Path) -> R<()> {
    let ruta = carpeta.display().to_string();
    let mut l = leer_lista(archivo);
    l.retain(|c| !c.ruta.eq_ignore_ascii_case(&ruta));
    l.insert(0, Conocido { ruta, abierto: ahora_ms() });
    guardar_lista(archivo, &l)
}

/// Saca un proyecto de la lista. La carpeta no se toca.
pub fn olvidar(archivo: &Path, ruta: &str) -> R<()> {
    let mut l = leer_lista(archivo);
    l.retain(|c| c.ruta != ruta);
    guardar_lista(archivo, &l)
}

fn guardar_lista(archivo: &Path, l: &[Conocido]) -> R<()> {
    if let Some(d) = archivo.parent() {
        fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    escribir(archivo, &serde_json::to_string_pretty(l).map_err(|e| e.to_string())?)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Resumen {
    pub ruta: String,
    pub abierto: u64,
    /// false si la carpeta no está (un disco desconectado, por ejemplo).
    pub esta: bool,
    pub id: String,
    pub nombre: String,
    pub tipo: String,
    pub episodios: usize,
    pub elementos: usize,
    /// Miniaturas para la fila del inicio, relativas a la carpeta.
    pub cuadros: Vec<String>,
}

/// Lo justo de cada proyecto para la pantalla de inicio.
pub fn resumir(c: &Conocido) -> Resumen {
    let carpeta = Path::new(&c.ruta);
    let v: Value = fs::read_to_string(carpeta.join(ARCHIVO)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
    let elementos = v["elementos"].as_array().cloned().unwrap_or_default();
    // Primero lo que cuenta la historia: escenas, después viñetas, sets y personajes.
    let mut cuadros = Vec::new();
    for clase in ["escena", "storyboard", "set", "personaje", "objeto"] {
        for e in elementos.iter().filter(|e| e["clase"] == clase) {
            let Some(id) = e["principal"].as_str().filter(|i| i.chars().all(|c| c.is_ascii_alphanumeric())) else { continue };
            let rel = format!("{OCULTA}/derivados/{id}.jpg");
            if cuadros.len() < 12 && carpeta.join(&rel).is_file() {
                cuadros.push(rel);
            }
        }
    }
    Resumen {
        ruta: c.ruta.clone(),
        abierto: c.abierto,
        esta: carpeta.join(ARCHIVO).is_file(),
        id: v["id"].as_str().unwrap_or_default().to_string(),
        nombre: v["nombre"].as_str().map(str::to_string).unwrap_or_else(|| carpeta.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()),
        tipo: v["tipo"].as_str().unwrap_or("pelicula").to_string(),
        episodios: v["temporadas"].as_array().map(|t| t.iter().filter_map(|x| x["episodios"].as_array()).map(Vec::len).sum()).unwrap_or(0),
        elementos: elementos.len(),
        cuadros,
    }
}

/// Archivos de las carpetas de material que el proyecto ya no nombra.
pub fn sin_uso(carpeta: &Path, usadas: &[String]) -> Vec<(PathBuf, u64)> {
    let usadas: std::collections::HashSet<String> = usadas.iter().map(|u| u.replace('\\', "/").to_lowercase()).collect();
    CARPETAS
        .iter()
        .filter(|c| !["entrada", "exportados"].contains(c))
        .flat_map(|c| fs::read_dir(carpeta.join(c)).into_iter().flatten().flatten().map(move |e| (*c, e)))
        .filter(|(c, e)| e.path().is_file() && !usadas.contains(&format!("{c}/{}", e.file_name().to_string_lossy()).to_lowercase()))
        .map(|(_, e)| (e.path(), e.metadata().map(|m| m.len()).unwrap_or(0)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nuevo() -> (tempfile::TempDir, PathBuf) {
        let t = tempfile::tempdir().unwrap();
        let c = crear(t.path(), "Capítulo 1: l'été?", r#"{"id":"abc","nombre":"X","n":1}"#).unwrap();
        (t, c)
    }

    #[test]
    fn crear_limpia_el_nombre_y_no_pisa() {
        let (t, c) = nuevo();
        assert_eq!(c.file_name().unwrap(), "Capítulo 1 l'été");
        let otra = crear(t.path(), "Capítulo 1: l'été?", "{}").unwrap();
        assert_eq!(otra.file_name().unwrap(), "Capítulo 1 l'été 2");
        assert!(c.join("escenas").is_dir() && oculta(&c, "derivados").is_dir());
        assert_eq!(nombre_limpio("..."), "Sin nombre");
        assert_eq!(nombre_limpio("con"), "_con");
        assert_eq!(nombre_limpio("Lpt1.txt"), "_Lpt1.txt");
    }

    #[test]
    fn guardar_deja_respaldo_y_no_acepta_basura() {
        let (_t, c) = nuevo();
        guardar(&c, r#"{"n":2}"#).unwrap();
        assert!(guardar(&c, r#"{"n":"#).is_err());
        assert_eq!(abrir(&c).unwrap().datos["n"], 2);
        let r = respaldos(&c);
        assert_eq!(r.len(), 1);
        assert_eq!(leer_respaldo(&c, &r[0].nombre).unwrap()["n"], 1);
        guardar(&c, r#"{"n":3}"#).unwrap();
        assert_eq!(respaldos(&c).len(), 1, "otro respaldo recién a los 10 minutos");
    }

    #[test]
    fn se_guardan_los_30_respaldos_mas_nuevos() {
        let (_t, c) = nuevo();
        for i in 1..=35u64 {
            fs::write(oculta(&c, "respaldos").join(format!("{i}.json")), "{}").unwrap();
        }
        guardar(&c, r#"{"n":2}"#).unwrap();
        let r = respaldos(&c);
        assert_eq!(r.len(), TOPE);
        assert_eq!(r.last().unwrap().ms, 7);
    }

    #[test]
    fn un_proyecto_cortado_abre_el_respaldo() {
        let (_t, c) = nuevo();
        guardar(&c, r#"{"n":2}"#).unwrap();
        fs::write(c.join(ARCHIVO), r#"{"n":3,"eleme"#).unwrap();
        let a = abrir(&c).unwrap();
        assert_eq!(a.datos["n"], 1);
        assert!(a.aviso.unwrap().contains("dañado"));
        assert_eq!(abrir(&c).unwrap().datos["n"], 1, "queda arreglado");
        assert!(fs::read_dir(&c).unwrap().flatten().any(|e| e.file_name().to_string_lossy().starts_with("proyecto-roto-")));
    }

    #[test]
    fn nada_sale_de_la_carpeta() {
        let (t, c) = nuevo();
        fs::write(t.path().join("secreto.txt"), "x").unwrap();
        for mala in ["../secreto.txt", "escenas/../../secreto.txt", "C:/Windows/win.ini", "/etc/passwd", "", r"..\secreto.txt", "proyecto.json:x"] {
            assert!(adentro(&c, mala).is_err(), "{mala}");
        }
        assert!(adentro(&c, "escenas/toma 1.mp4").is_ok());
    }

    #[test]
    fn la_lista_no_repite_y_olvidar_no_borra() {
        let (t, c) = nuevo();
        let l = t.path().join("datos").join("proyectos.json");
        anotar(&l, &c).unwrap();
        anotar(&l, &c).unwrap();
        assert_eq!(leer_lista(&l).len(), 1);
        let r = resumir(&leer_lista(&l)[0]);
        assert!(r.esta && r.nombre == "X" && r.id == "abc");
        olvidar(&l, &c.display().to_string()).unwrap();
        assert!(leer_lista(&l).is_empty() && c.join(ARCHIVO).is_file());
    }

    #[test]
    fn encuentra_los_archivos_que_sobran() {
        let (_t, c) = nuevo();
        fs::write(c.join("escenas/a.mp4"), "12").unwrap();
        fs::write(c.join("escenas/B.mp4"), "123").unwrap();
        fs::write(c.join("exportados/final.mp4"), "1").unwrap();
        let s = sin_uso(&c, &["escenas/a.mp4".into()]);
        assert_eq!(s.len(), 1);
        assert!(s[0].0.ends_with("B.mp4") && s[0].1 == 3);
    }
}
