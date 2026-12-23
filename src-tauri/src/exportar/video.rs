//! Leer los cuadros de cada clip. Un FFmpeg por clip, abierto un ratito antes de que haga falta y cerrado cuando termina: la
//! memoria no depende de lo largo que sea el corte.

use super::corte::{Clip, Encaje};
use super::lienzo::{encajar, Lienzo, Lugar};
use super::{Archivo, Proceso};
use crate::medios::{comando, correr};
use crate::proyecto::R;
use std::io::Read;
use std::path::Path;
use std::process::Stdio;
use std::sync::mpsc::{sync_channel, Receiver};

pub enum Fuente {
    /// Una imagen: el mismo cuadro siempre.
    Fija { img: Vec<u8>, alfa: Option<Vec<u8>>, lugar: Lugar },
    Corre { rx: Receiver<Vec<u8>>, proceso: Proceso, ultimo: Vec<u8>, leidos: i64, lugar: Lugar, nombre: String },
}

impl Fuente {
    /// `matriz`: con qué norma de color leer un video que no la dice.
    #[allow(clippy::too_many_arguments)]
    pub fn abrir(ffmpeg: &Path, ruta: &Path, a: &Archivo, x: &Clip, fps: u32, w: usize, h: usize, matriz: Option<&str>) -> R<Fuente> {
        let (lugar, (ew, eh)) = encajar(a.ancho, a.alto, w, h, x.encaje == Encaje::Llenar);
        let mut filtro = format!("scale={ew}:{eh}:flags=bicubic:out_color_matrix=bt709:out_range=tv");
        if let Some(m) = matriz {
            filtro += &format!(":in_color_matrix={m}");
        }
        if (ew, eh) != (lugar.w, lugar.h) {
            filtro += &format!(",crop={}:{}", lugar.w, lugar.h);
        }
        let mut c = comando(ffmpeg);
        c.args(["-v", "error", "-nostdin", "-threads", "4"]);
        if a.tipo == "imagen" {
            c.arg("-i").arg(ruta).args(["-frames:v", "1", "-vf", &format!("{filtro},format=yuva420p"), "-f", "rawvideo", "-"]);
            let mut img = correr(&mut c).map_err(|e| format!("No se pudo leer «{}»: {e}", a.nombre))?;
            if img.len() != lugar.bytes() + lugar.w * lugar.h {
                return Err(format!("No se pudo leer «{}».", a.nombre));
            }
            let alfa = img.split_off(lugar.bytes());
            let alfa = alfa.iter().any(|x| *x < 255).then_some(alfa);
            return Ok(Fuente::Fija { img, alfa, lugar });
        }
        // Un cuarto de cuadro antes: si el tiempo del cuadro pedido está redondeado para abajo, no se lo saltea.
        let en = (x.desde as f64 - 0.25) / fps as f64;
        if en > 0.0 {
            c.args(["-ss", &format!("{en:.6}")]);
        }
        c.arg("-i").arg(ruta).args(["-map", "0:v:0", "-frames:v", &x.duracion.to_string(), "-vf", &format!("fps={fps}:start_time=0:round=near,{filtro},format=yuv420p"), "-f", "rawvideo", "-"]);
        let mut hijo = c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
        let mut salida = hijo.stdout.take().ok_or("sin salida")?;
        let proceso = Proceso::nuevo(hijo);
        let (tx, rx) = sync_channel::<Vec<u8>>(3);
        let n = lugar.bytes();
        std::thread::spawn(move || loop {
            let mut b = vec![0u8; n];
            if salida.read_exact(&mut b).is_err() || tx.send(b).is_err() {
                break;
            }
        });
        Ok(Fuente::Corre { rx, proceso, ultimo: Vec::new(), leidos: 0, lugar, nombre: a.nombre.clone() })
    }

    /// Dibuja el cuadro `n` del clip. Se piden en orden; si el archivo se queda corto, se repite el último.
    pub fn dibujar(&mut self, l: &mut Lienzo, n: i64, opacidad: f64) -> R<()> {
        match self {
            Fuente::Fija { img, alfa, lugar } => l.poner(img, *lugar, alfa.as_deref(), opacidad),
            Fuente::Corre { rx, proceso, ultimo, leidos, lugar, nombre } => {
                while *leidos <= n {
                    match rx.recv() {
                        Ok(b) => *ultimo = b,
                        Err(_) if ultimo.is_empty() => return Err(format!("No se pudo leer «{nombre}»: {}", proceso.error())),
                        Err(_) => {
                            *leidos = i64::MAX;
                            break;
                        }
                    }
                    *leidos += 1;
                }
                l.poner(ultimo, *lugar, None, opacidad);
            }
        }
        Ok(())
    }
}
