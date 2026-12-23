//! Exportar el corte. Primero se mezcla el sonido a un archivo temporal; después se arma cada cuadro acá (con las mismas
//! cuentas que el visor) y se le va pasando a FFmpeg, que comprime todo junto.

pub mod audio;
pub mod corte;
pub mod formatos;
pub mod lienzo;
pub mod video;

use crate::medios::{cola, comando, matriz_supuesta, Ffmpeg};
use crate::proyecto::{adentro, oculta, R};
use corte::Corte;
use lienzo::Lienzo;
use serde::Deserialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;

pub const CANCELADA: &str = "Exportación cancelada";
/// Con cuántos cuadros de adelanto se abre un clip.
const ADELANTO: i64 = 12;

#[derive(Deserialize, Clone, Debug)]
pub struct Archivo {
    pub ruta: String,
    pub nombre: String,
    pub tipo: String,
    pub ancho: u32,
    pub alto: u32,
    pub audio: bool,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Pedido {
    pub corte: Corte,
    pub archivos: HashMap<String, Archivo>,
    pub fps: u32,
    pub ancho: usize,
    pub alto: usize,
    pub formato: String,
    pub calidad: String,
    pub destino: String,
}

/// Un FFmpeg nuestro: junta lo que escribe de errores y, si se suelta antes de tiempo, lo cierra.
pub struct Proceso {
    hijo: Child,
    texto: Arc<Mutex<String>>,
    lector: Option<JoinHandle<()>>,
}

impl Proceso {
    pub fn nuevo(mut hijo: Child) -> Proceso {
        let texto = Arc::new(Mutex::new(String::new()));
        let lector = hijo.stderr.take().map(|mut e| {
            let t = texto.clone();
            std::thread::spawn(move || {
                let mut b = [0u8; 4096];
                while let Ok(n) = e.read(&mut b) {
                    if n == 0 {
                        break;
                    }
                    let mut t = t.lock().unwrap();
                    t.push_str(&String::from_utf8_lossy(&b[..n]));
                    if t.len() > 16_000 {
                        let mut i = t.len() - 8000;
                        while !t.is_char_boundary(i) {
                            i += 1;
                        }
                        t.drain(..i);
                    }
                }
            })
        });
        Proceso { hijo, texto, lector }
    }

    /// Espera a que termine; el texto de error, si falló.
    fn terminar(&mut self) -> R<()> {
        let s = self.hijo.wait().map_err(|e| e.to_string())?;
        if s.success() {
            Ok(())
        } else {
            Err(self.error())
        }
    }

    pub fn error(&mut self) -> String {
        let _ = self.hijo.wait();
        if let Some(l) = self.lector.take() {
            let _ = l.join();
        }
        cola(&self.texto.lock().unwrap())
    }
}

impl Drop for Proceso {
    fn drop(&mut self) {
        let _ = self.hijo.kill();
        let _ = self.hijo.wait();
    }
}

/// Borra lo que quedó a medias, pase lo que pase.
struct Temporal(PathBuf);
impl Drop for Temporal {
    fn drop(&mut self) {
        // Si FFmpeg se abrió por un lanzador, tarda un momento en soltar el archivo.
        for _ in 0..50 {
            match std::fs::remove_file(&self.0) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => std::thread::sleep(std::time::Duration::from_millis(100)),
                _ => break,
            }
        }
    }
}

fn revisar(carpeta: &Path, p: &Pedido) -> R<()> {
    if p.corte.duracion() <= 0 {
        return Err("El corte está vacío: poné algún clip en la línea de tiempo.".into());
    }
    if !(1..=120).contains(&p.fps) || p.ancho < 16 || p.alto < 16 || p.ancho > 8192 || p.alto > 8192 || p.ancho % 2 == 1 || p.alto % 2 == 1 {
        return Err("Las medidas de la exportación no son válidas.".into());
    }
    let mut faltan: Vec<&str> = Vec::new();
    let destino = Path::new(&p.destino).canonicalize().ok();
    for x in &p.corte.clips {
        let Some(a) = p.archivos.get(&x.archivo) else {
            faltan.push("un archivo que ya no está en el proyecto");
            continue;
        };
        let ruta = adentro(carpeta, &a.ruta)?;
        if !ruta.is_file() {
            faltan.push(&a.ruta);
        } else if destino.is_some() && ruta.canonicalize().ok() == destino {
            return Err(format!("Elegí otro nombre: {} es parte del proyecto.", a.ruta));
        }
    }
    faltan.sort_unstable();
    faltan.dedup();
    if !faltan.is_empty() {
        return Err(format!("Falta: {}", faltan.join(", ")));
    }
    Ok(())
}

/// Exporta. `avance` recibe de 0 a 1. Si falla o se cancela, no queda ningún archivo a medias.
pub fn exportar(carpeta: &Path, p: &Pedido, cancelar: &AtomicBool, avance: &mut dyn FnMut(f64)) -> R<()> {
    revisar(carpeta, p)?;
    let s = formatos::salida(&p.formato, &p.calidad)?;
    let f = crate::medios::ffmpeg()?;
    let destino = PathBuf::from(&p.destino);
    let dir = destino.parent().filter(|d| d.is_dir()).ok_or("No está la carpeta donde guardar.")?;
    let base = destino.file_stem().ok_or("Falta el nombre del archivo.")?.to_string_lossy().into_owned();
    let parcial = Temporal(dir.join(format!("{base}.a-medias-{}.{}", std::process::id(), s.extension)));
    let mezcla = Temporal(oculta(carpeta, &format!("mezcla-{}.raw", std::process::id())));
    let con_video = !s.video.is_empty();
    let parte = if con_video { 0.05 } else { 0.7 };

    audio::mezclar(&p.corte, &p.archivos, carpeta, p.fps, &mezcla.0, cancelar, &mut |x| avance(x * parte))?;

    let mut c = comando(&f.ffmpeg);
    c.args(["-v", "error", "-y"]);
    if con_video {
        c.args(["-f", "rawvideo", "-pix_fmt", "yuv420p", "-video_size", &format!("{}x{}", p.ancho, p.alto), "-framerate", &p.fps.to_string(), "-i", "-"]);
    }
    c.args(["-f", "f32le", "-ar", "48000", "-ac", "2", "-i"]).arg(&mezcla.0);
    // Los picos que se pasan se frenan apenas antes del máximo, en vez de romper.
    c.args(["-af", "alimiter=limit=0.97:level=0:latency=1"]);
    if con_video {
        c.args(["-map", "0:v", "-map", "1:a", "-vf", &format!("setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709,format={}", s.pix)]);
        c.args(["-color_range", "tv", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"]);
        c.args(&s.video);
    }
    c.args(&s.audio).args(&s.extra).arg(&parcial.0);
    let mut hijo = c.stdin(if con_video { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    let entrada = hijo.stdin.take();
    let mut proceso = Proceso::nuevo(hijo);
    if let Some(mut entrada) = entrada {
        let r = cuadros(carpeta, p, &f, cancelar, &mut |l| entrada.write_all(&l.datos).is_ok(), &mut |x| avance(parte + x * (1.0 - parte)));
        drop(entrada);
        match r {
            Ok(true) => {}
            // FFmpeg dejó de aceptar cuadros: el motivo está en lo que escribió.
            Ok(false) => return Err(format!("FFmpeg no pudo seguir: {}", proceso.error())),
            Err(e) => return Err(e),
        }
    } else {
        // Solo sonido: comprimir es rápido, pero se tiene que poder cancelar.
        while proceso.hijo.try_wait().map_err(|e| e.to_string())?.is_none() {
            if cancelar.load(Ordering::Relaxed) {
                return Err(CANCELADA.into());
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
    }
    proceso.terminar().map_err(|e| format!("FFmpeg no pudo terminar: {e}"))?;
    if cancelar.load(Ordering::Relaxed) {
        return Err(CANCELADA.into());
    }
    std::fs::rename(&parcial.0, &destino).map_err(|e| format!("No se pudo guardar {}: {e}", destino.display()))?;
    avance(1.0);
    Ok(())
}

/// Arma todos los cuadros en orden. `usar` devuelve false si no quiere más.
fn cuadros(carpeta: &Path, p: &Pedido, f: &Ffmpeg, cancelar: &AtomicBool, usar: &mut dyn FnMut(&Lienzo) -> bool, avance: &mut dyn FnMut(f64)) -> R<bool> {
    let c = &p.corte;
    let total = c.duracion();
    let mut espera: Vec<usize> = (0..c.clips.len()).filter(|&i| c.se_ve(i)).collect();
    espera.sort_by_key(|&i| std::cmp::Reverse(c.clips[i].inicio));
    let mut abiertas: HashMap<usize, video::Fuente> = HashMap::new();
    let mut matrices: HashMap<&str, Option<&'static str>> = HashMap::new();
    for n in 0..total {
        if cancelar.load(Ordering::Relaxed) {
            return Err(CANCELADA.into());
        }
        while let Some(&i) = espera.last() {
            let x = &c.clips[i];
            if x.inicio > n + ADELANTO {
                break;
            }
            espera.pop();
            let a = &p.archivos[&x.archivo];
            let ruta = adentro(carpeta, &a.ruta)?;
            let matriz = if a.tipo == "video" { *matrices.entry(&x.archivo).or_insert_with(|| matriz_supuesta(&f.ffprobe, &ruta)) } else { None };
            abiertas.insert(i, video::Fuente::abrir(&f.ffmpeg, &ruta, a, x, p.fps, p.ancho, p.alto, matriz)?);
        }
        let mut l = Lienzo::negro(p.ancho, p.alto);
        let mut dibujar = |i: usize, l: &mut Lienzo, op: f64| match abiertas.get_mut(&i) {
            Some(f) => f.dibujar(l, n - c.clips[i].inicio, op),
            None => Ok(()),
        };
        for capa in c.capas(n) {
            match capa.entra {
                None => dibujar(capa.clip, &mut l, capa.opacidad)?,
                Some(e) => {
                    let mut b = l.clone();
                    dibujar(capa.clip, &mut l, capa.opacidad)?;
                    dibujar(e.clip, &mut b, e.opacidad)?;
                    l.pasar(&b, e.tipo, e.avance);
                }
            }
        }
        if !usar(&l) {
            return Ok(false);
        }
        abiertas.retain(|&i, _| c.clips[i].fin() > n + 1);
        avance((n + 1) as f64 / total as f64);
    }
    Ok(true)
}
