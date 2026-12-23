//! FFmpeg: encontrarlo, leer los datos de un archivo y preparar lo que la interfaz muestra (miniatura, tira de cuadros, onda
//! y copia liviana). Lo preparado queda en `.alphastudio/derivados/` con el id del archivo.

use crate::proyecto::{adentro, oculta, R};
use serde::Serialize;
use serde_json::Value;
use std::ffi::OsStr;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Condvar, Mutex, OnceLock};

pub const FALTA: &str = "No encuentro FFmpeg en esta PC. Instalalo con «winget install Gyan.FFmpeg» y volvé a abrir AlphaStudio.";

#[derive(Clone, Debug, Serialize)]
pub struct Ffmpeg {
    pub ffmpeg: PathBuf,
    pub ffprobe: PathBuf,
    pub version: String,
}

/// Un proceso sin ventana de consola.
pub fn comando(exe: impl AsRef<OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(exe);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    c
}

/// El PATH de verdad: el de este proceso y, en Windows, el del registro (lo abierto con doble clic puede no traer el del usuario).
pub fn rutas_del_path() -> Vec<PathBuf> {
    #[allow(unused_mut)]
    let mut v: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        for (raiz, clave) in [(HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"), (HKEY_CURRENT_USER, "Environment")] {
            let texto: String = winreg::RegKey::predef(raiz).open_subkey(clave).and_then(|k| k.get_value("Path")).unwrap_or_default();
            v.extend(std::env::split_paths(&expandir(&texto)));
        }
    }
    let mut vistas = std::collections::HashSet::new();
    v.retain(|p| !p.as_os_str().is_empty() && vistas.insert(p.to_string_lossy().trim_end_matches(['\\', '/']).to_lowercase()));
    v
}

/// `%USERPROFILE%\bin` → la ruta de verdad.
#[cfg_attr(not(windows), allow(dead_code))]
fn expandir(t: &str) -> String {
    let mut r = String::new();
    let mut resto = t;
    while let Some(i) = resto.find('%') {
        let (antes, desde) = resto.split_at(i);
        r.push_str(antes);
        match desde[1..].find('%') {
            Some(j) => {
                let nombre = &desde[1..=j];
                match std::env::var(nombre) {
                    Ok(v) if !nombre.is_empty() => r.push_str(&v),
                    _ => r.push_str(&desde[..j + 2]),
                }
                resto = &desde[j + 2..];
            }
            None => {
                r.push_str(desde);
                resto = "";
            }
        }
    }
    r + resto
}

/// Versión de libavutil ("60. 29.100" → [60, 29, 100]): sirve para comparar versiones de FFmpeg y compilaciones sueltas.
fn version_libavutil(salida: &str) -> Option<Vec<u32>> {
    let l = salida.lines().find(|l| l.trim_start().starts_with("libavutil"))?;
    let v = l.trim_start().trim_start_matches("libavutil").split('/').next()?;
    v.split('.').map(|n| n.trim().parse().ok()).collect()
}

/// Chocolatey y Scoop ponen en el PATH un lanzador que abre el programa real en otro proceso: cerrar el lanzador no lo
/// cierra. Si la carpeta es de esas, la del programa real.
fn de_verdad(dir: &Path) -> Option<PathBuf> {
    let t = dir.to_string_lossy().to_lowercase().replace('/', "\\");
    let t = t.trim_end_matches('\\');
    if t.ends_with("chocolatey\\bin") {
        return Some(dir.parent()?.join(r"lib\ffmpeg\tools\ffmpeg\bin"));
    }
    t.ends_with("scoop\\shims").then(|| dir.parent().map(|p| p.join(r"apps\ffmpeg\current\bin")))?
}

fn buscar() -> Option<Ffmpeg> {
    let (a, b) = if cfg!(windows) { ("ffmpeg.exe", "ffprobe.exe") } else { ("ffmpeg", "ffprobe") };
    let mut dirs: Vec<PathBuf> = std::env::var_os("ALPHASTUDIO_FFMPEG").map(PathBuf::from).into_iter().collect();
    let fijo = !dirs.is_empty();
    if !fijo {
        dirs = rutas_del_path().into_iter().flat_map(|d| de_verdad(&d).into_iter().chain([d])).collect();
    }
    dirs.into_iter()
        .filter(|d| d.join(a).is_file() && d.join(b).is_file())
        .filter_map(|d| {
            let o = comando(d.join(a)).arg("-version").stdin(Stdio::null()).output().ok()?;
            let t = String::from_utf8_lossy(&o.stdout).into_owned();
            let v = version_libavutil(&t)?;
            let version = t.lines().next().unwrap_or("").split_whitespace().nth(2).unwrap_or("").to_string();
            Some((v, Ffmpeg { ffmpeg: d.join(a), ffprobe: d.join(b), version }))
        })
        // A igual versión, el primero: el real va antes que su lanzador.
        .reduce(|x, y| if y.0 > x.0 { y } else { x })
        .map(|(_, f)| f)
}

/// El FFmpeg más nuevo instalado. Se busca una vez; si no estaba, se vuelve a buscar la próxima.
pub fn ffmpeg() -> R<&'static Ffmpeg> {
    static F: OnceLock<Ffmpeg> = OnceLock::new();
    if let Some(f) = F.get() {
        return Ok(f);
    }
    let f = buscar().ok_or(FALTA)?;
    Ok(F.get_or_init(|| f))
}

/// Corre y espera. Si falla, el error son las últimas líneas que escribió FFmpeg.
pub fn correr(c: &mut Command) -> R<Vec<u8>> {
    let o = c.stdin(Stdio::null()).output().map_err(|e| e.to_string())?;
    if o.status.success() {
        return Ok(o.stdout);
    }
    Err(cola(&String::from_utf8_lossy(&o.stderr)))
}

pub fn cola(t: &str) -> String {
    let l: Vec<&str> = t.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    l[l.len().saturating_sub(4)..].join("\n")
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Datos {
    pub tipo: &'static str,
    pub duracion: f64,
    pub ancho: u32,
    pub alto: u32,
    pub audio: bool,
    /// El visor necesita una copia liviana.
    pub liviano: bool,
}

const IMAGENES: &[&str] = &["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif", "tif", "tiff"];
const IMAGENES_WEB: &[&str] = &["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"];
const VIDEO_WEB: &[&str] = &["mp4", "m4v", "mov", "webm"];
const AUDIO_WEB: &[&str] = &["mp3", "m4a", "aac", "wav", "ogg", "opus", "flac"];

pub fn extension(p: &Path) -> String {
    p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

const VIDEOS: &[&str] = &["mp4", "m4v", "mov", "webm", "mkv", "avi", "mpg", "mpeg", "ts", "mts", "wmv", "flv", "ogv", "3gp", "mxf"];
const AUDIOS: &[&str] = &["mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac", "wma", "aif", "aiff"];

/// Qué parece ser, por la extensión.
pub fn tipo_por_nombre(p: &Path) -> &'static str {
    let e = extension(p);
    let e = e.as_str();
    if IMAGENES.contains(&e) {
        "imagen"
    } else if VIDEOS.contains(&e) {
        "video"
    } else if AUDIOS.contains(&e) {
        "audio"
    } else {
        "otro"
    }
}

/// Lee un archivo con ffprobe. Error si no es imagen, video ni audio.
pub fn mirar(ruta: &Path) -> R<Datos> {
    let f = ffmpeg()?;
    let nombre = ruta.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let salida = correr(comando(&f.ffprobe).args(["-v", "error", "-of", "json", "-show_format", "-show_streams"]).arg(ruta)).map_err(|_| format!("«{nombre}» no es una imagen, un video ni un audio que se pueda leer."))?;
    let v: Value = serde_json::from_slice(&salida).map_err(|e| e.to_string())?;
    interpretar(&v, &extension(ruta)).ok_or_else(|| format!("«{nombre}» no tiene imagen ni sonido."))
}

fn interpretar(v: &Value, ext: &str) -> Option<Datos> {
    let pistas = v["streams"].as_array()?;
    // La tapa de un disco viene como un "video" pegado al audio: no cuenta.
    let video = pistas.iter().find(|s| s["codec_type"] == "video" && s["disposition"]["attached_pic"] != 1);
    let audio = pistas.iter().find(|s| s["codec_type"] == "audio");
    let num = |x: &Value| x.as_str().and_then(|t| t.parse::<f64>().ok()).filter(|n| n.is_finite() && *n > 0.0);
    let duracion = video.and_then(|s| num(&s["duration"])).or_else(|| num(&v["format"]["duration"])).or_else(|| audio.and_then(|s| num(&s["duration"]))).unwrap_or(0.0);
    let Some(s) = video else {
        let a = audio?;
        let codec = a["codec_name"].as_str().unwrap_or("");
        let suena = AUDIO_WEB.contains(&ext) && (["mp3", "aac", "opus", "vorbis", "flac"].contains(&codec) || codec.starts_with("pcm_"));
        return Some(Datos { tipo: "audio", duracion, ancho: 0, alto: 0, audio: true, liviano: !suena });
    };
    let (mut ancho, mut alto) = (s["width"].as_u64()? as u32, s["height"].as_u64()? as u32);
    // Un archivo roto con extensión de imagen "abre" con medidas 0 × 0.
    if ancho == 0 || alto == 0 {
        return None;
    }
    // Los del celular vienen acostados y con una marca de giro.
    let giro = s["side_data_list"].as_array().and_then(|l| l.iter().find_map(|d| d["rotation"].as_f64())).unwrap_or(0.0);
    if (giro.abs() as i64) % 180 == 90 {
        std::mem::swap(&mut ancho, &mut alto);
    }
    if IMAGENES.contains(&ext) {
        return Some(Datos { tipo: "imagen", duracion: 0.0, ancho, alto, audio: false, liviano: !IMAGENES_WEB.contains(&ext) });
    }
    let codec = s["codec_name"].as_str().unwrap_or("");
    let pix = s["pix_fmt"].as_str().unwrap_or("");
    let imagen_ok = matches!(codec, "vp8" | "vp9" | "av1") || (codec == "h264" && matches!(pix, "yuv420p" | "yuvj420p"));
    let sonido_ok = audio.is_none_or(|a| matches!(a["codec_name"].as_str(), Some("aac" | "mp3" | "opus" | "vorbis" | "flac")));
    let liviano = !(VIDEO_WEB.contains(&ext) && imagen_ok && sonido_ok && ancho.min(alto) <= 1080);
    Some(Datos { tipo: "video", duracion, ancho, alto, audio: audio.is_some(), liviano })
}

/// La norma de color con la que hay que leer un video que no la dice. Es la regla de Chromium: así lo exportado sale con los
/// mismos colores que el visor (FFmpeg, solo, los leería siempre con la de definición estándar). None: el video la dice.
pub fn matriz_supuesta(ffprobe: &Path, ruta: &Path) -> Option<&'static str> {
    let salida = correr(comando(ffprobe).args(["-v", "error", "-of", "json", "-select_streams", "v:0", "-show_entries", "stream=color_space,height"]).arg(ruta)).ok()?;
    let v: Value = serde_json::from_slice(&salida).ok()?;
    let s = &v["streams"][0];
    match s["color_space"].as_str() {
        None | Some("unknown" | "reserved" | "unspecified") => Some(if s["height"].as_u64()? < 720 { "bt601" } else { "bt709" }),
        Some(_) => None,
    }
}

// ---------- Lo que se prepara para mostrar ----------

/// Cuántos FFmpeg chicos corren a la vez.
const A_LA_VEZ: usize = 3;
static TURNOS: (Mutex<usize>, Condvar) = (Mutex::new(0), Condvar::new());
struct Turno;
impl Turno {
    fn pedir() -> Turno {
        let mut n = TURNOS.0.lock().unwrap();
        while *n >= A_LA_VEZ {
            n = TURNOS.1.wait(n).unwrap();
        }
        *n += 1;
        Turno
    }
}
impl Drop for Turno {
    fn drop(&mut self) {
        *TURNOS.0.lock().unwrap() -= 1;
        TURNOS.1.notify_one();
    }
}

#[derive(Serialize, Default, Clone, Debug)]
pub struct Derivados {
    pub miniatura: Option<String>,
    /// Cuadros uno al lado del otro, para la línea de tiempo.
    pub tira: Option<String>,
    pub cuadros: u32,
    pub onda: Option<String>,
    pub liviano: Option<String>,
}

/// Puntos de onda por segundo.
pub const ONDA_POR_SEGUNDO: usize = 100;
const TIRA_MAXIMO: u32 = 60;

/// Prepara lo que falte y devuelve las rutas (relativas al proyecto). Cada cosa se escribe con otro nombre y se renombra al
/// final: si se cierra la app a la mitad, no queda una miniatura rota.
pub fn derivar(carpeta: &Path, id: &str, relativa: &str, d: &Datos) -> R<Derivados> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("Id inválido".into());
    }
    let fuente = adentro(carpeta, relativa)?;
    if !fuente.is_file() {
        return Err(format!("No está {relativa}"));
    }
    let dir = oculta(carpeta, "derivados");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let f = ffmpeg()?;
    let base = |a: &str| format!("{}/derivados/{a}", crate::proyecto::OCULTA);
    let hacer = |nombre: String, armar: &dyn Fn(&mut Command)| -> Option<String> {
        let destino = dir.join(&nombre);
        if destino.is_file() {
            return Some(base(&nombre));
        }
        let _t = Turno::pedir();
        if destino.is_file() {
            return Some(base(&nombre));
        }
        let tmp = dir.join(format!("tmp-{}-{nombre}", std::process::id()));
        let mut c = comando(&f.ffmpeg);
        c.args(["-v", "error", "-y"]);
        armar(&mut c);
        c.arg(&tmp);
        let r = correr(&mut c).and_then(|_| fs::rename(&tmp, &destino).map_err(|e| e.to_string()));
        if let Err(e) = r {
            eprintln!("{nombre}: {e}");
            let _ = fs::remove_file(&tmp);
            return None;
        }
        Some(base(&nombre))
    };

    let mut r = Derivados::default();
    if d.tipo != "audio" {
        // Un poco adentro: muchos videos arrancan en negro.
        let en = format!("{:.3}", (d.duracion * 0.2).min(2.0));
        r.miniatura = hacer(format!("{id}.jpg"), &|c| {
            if d.tipo == "video" {
                c.args(["-ss", &en]);
            }
            c.arg("-i").arg(&fuente).args(["-frames:v", "1", "-vf", "scale=640:640:force_original_aspect_ratio=decrease:force_divisible_by=2", "-q:v", "4"]);
        });
    }
    if d.tipo == "video" && d.duracion > 0.0 {
        r.cuadros = (d.duracion.ceil() as u32).clamp(1, TIRA_MAXIMO);
        r.tira = hacer(format!("{id}-tira.jpg"), &|c| {
            c.arg("-i").arg(&fuente).args(["-an", "-frames:v", "1", "-vf"]).arg(format!("fps={}/{:.4},scale=-2:72,tile={}x1", r.cuadros, d.duracion, r.cuadros)).args(["-q:v", "5"]);
        });
    }
    if d.liviano {
        r.liviano = match d.tipo {
            "video" => hacer(format!("{id}-liviano.mp4"), &|c| {
                c.arg("-i").arg(&fuente).args(["-vf", "scale='if(gt(iw,ih),-2,trunc(min(720,iw)/2)*2)':'if(gt(iw,ih),trunc(min(720,ih)/2)*2,-2)',format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-g", "12", "-bf", "0", "-c:a", "aac", "-b:a", "160k", "-ac", "2", "-movflags", "+faststart"]);
            }),
            "audio" => hacer(format!("{id}-liviano.m4a"), &|c| {
                c.arg("-i").arg(&fuente).args(["-vn", "-c:a", "aac", "-b:a", "192k", "-ac", "2"]);
            }),
            _ => hacer(format!("{id}-liviano.png"), &|c| {
                c.arg("-i").arg(&fuente).args(["-frames:v", "1"]);
            }),
        };
    }
    if d.audio {
        r.onda = onda(&f.ffmpeg, &fuente, &dir, id).map(|n| base(&n));
    }
    Ok(r)
}

/// El pico de cada centésima de segundo, un byte por punto.
fn onda(exe: &Path, fuente: &Path, dir: &Path, id: &str) -> Option<String> {
    let nombre = format!("{id}.onda");
    let destino = dir.join(&nombre);
    if destino.is_file() {
        return Some(nombre);
    }
    let _t = Turno::pedir();
    const HZ: usize = 8000;
    let mut hijo = comando(exe).args(["-v", "error", "-i"]).arg(fuente).args(["-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
    let mut salida = std::io::BufReader::with_capacity(1 << 16, hijo.stdout.take()?);
    let mut picos = Vec::new();
    let mut buf = [0u8; HZ / ONDA_POR_SEGUNDO * 2];
    loop {
        let mut n = 0;
        while n < buf.len() {
            match salida.read(&mut buf[n..]) {
                Ok(0) | Err(_) => break,
                Ok(k) => n += k,
            }
        }
        if n < 2 {
            break;
        }
        let pico = buf[..n - n % 2].chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]).unsigned_abs()).max().unwrap_or(0);
        picos.push((pico.min(32767) >> 7) as u8);
        if n < buf.len() {
            break;
        }
    }
    if !hijo.wait().ok()?.success() || picos.is_empty() {
        return None;
    }
    let tmp = dir.join(format!("tmp-{}-{nombre}", std::process::id()));
    fs::write(&tmp, &picos).and_then(|_| fs::rename(&tmp, &destino)).ok()?;
    Some(nombre)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn video(codec: &str, pix: &str, w: u32, h: u32) -> Value {
        json!({"streams":[{"codec_type":"video","codec_name":codec,"pix_fmt":pix,"width":w,"height":h,"duration":"5.0"},{"codec_type":"audio","codec_name":"aac"}],"format":{"duration":"5.1"}})
    }

    #[test]
    fn decide_cuando_hace_falta_la_copia_liviana() {
        let l = |v: &Value, e: &str| interpretar(v, e).unwrap().liviano;
        assert!(!l(&video("h264", "yuv420p", 1920, 1080), "mp4"));
        assert!(!l(&video("h264", "yuv420p", 1080, 1920), "mp4"), "vertical de celular");
        assert!(l(&video("h264", "yuv420p", 3840, 2160), "mp4"));
        assert!(l(&video("hevc", "yuv420p", 1280, 720), "mp4"));
        assert!(l(&video("h264", "yuv422p10le", 1280, 720), "mov"));
        assert!(l(&video("h264", "yuv420p", 1280, 720), "mkv"));
        assert!(!l(&video("vp9", "yuv420p", 1280, 720), "webm"));
    }

    #[test]
    fn el_giro_del_celular_y_la_tapa_del_disco() {
        let mut v = video("h264", "yuv420p", 1920, 1080);
        v["streams"][0]["side_data_list"] = json!([{"rotation": -90}]);
        let d = interpretar(&v, "mp4").unwrap();
        assert_eq!((d.ancho, d.alto, d.duracion), (1080, 1920, 5.0));
        let v = json!({"streams":[{"codec_type":"audio","codec_name":"mp3"},{"codec_type":"video","codec_name":"mjpeg","width":500,"height":500,"disposition":{"attached_pic":1}}],"format":{"duration":"180"}});
        assert_eq!(interpretar(&v, "mp3").unwrap(), Datos { tipo: "audio", duracion: 180.0, ancho: 0, alto: 0, audio: true, liviano: false });
        assert!(interpretar(&json!({"streams":[]}), "txt").is_none());
        assert!(interpretar(&json!({"streams":[{"codec_type":"video","codec_name":"png","width":0,"height":0}]}), "png").is_none());
    }

    #[test]
    fn versiones_y_variables() {
        assert_eq!(version_libavutil("ffmpeg version N\nlibavutil      60. 29.100 / 60. 29.100"), Some(vec![60, 29, 100]));
        assert!(version_libavutil("nada").is_none());
        std::env::set_var("AS_PRUEBA", "/x");
        assert!(de_verdad(Path::new(r"C:\ProgramData\chocolatey\bin")).unwrap().ends_with(r"lib\ffmpeg\tools\ffmpeg\bin"));
        assert!(de_verdad(Path::new(r"C:\otra\bin")).is_none());
        assert_eq!(expandir("%AS_PRUEBA%/bin;%NO_ESTA_AS%/y;100%"), "/x/bin;%NO_ESTA_AS%/y;100%");
    }
}
