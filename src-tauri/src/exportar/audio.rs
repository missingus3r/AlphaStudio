//! La mezcla de sonido, muestra por muestra, con las mismas curvas que el visor. Queda en un archivo crudo (coma flotante,
//! estéreo, 48 kHz) que después se comprime junto con la imagen.

use super::corte::Corte;
use super::{Archivo, Proceso};
use crate::medios::{comando, correr};
use crate::proyecto::R;
use std::collections::HashMap;
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;
use std::process::{ChildStdout, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};

pub const HZ: i64 = 48_000;
const BLOQUE: usize = 4800;
/// Cada cuántas muestras se recalcula el volumen (en el medio va derecho de un valor al otro).
const PASO: usize = 48;

struct Voz {
    clip: usize,
    desde: i64,
    hasta: i64,
    salida: BufReader<ChildStdout>,
    _proceso: Proceso,
    termino: bool,
}

fn muestras(cuadros: i64, fps: u32) -> i64 {
    cuadros * HZ / fps as i64
}

/// Un solo canal va igual a los dos lados: FFmpeg solo lo bajaría 3 dB, y el visor no.
fn es_mono(ffprobe: &Path, ruta: &Path) -> bool {
    correr(comando(ffprobe).args(["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=channels", "-of", "csv=p=0"]).arg(ruta)).is_ok_and(|s| String::from_utf8_lossy(&s).trim().trim_end_matches(',') == "1")
}

/// Mezcla todo y devuelve cuántas muestras escribió.
pub fn mezclar(corte: &Corte, archivos: &HashMap<String, Archivo>, carpeta: &Path, fps: u32, destino: &Path, cancelar: &AtomicBool, avance: &mut dyn FnMut(f64)) -> R<i64> {
    let f = crate::medios::ffmpeg()?;
    let total = muestras(corte.duracion(), fps);
    let mut suenan: Vec<usize> = (0..corte.clips.len())
        .filter(|&i| {
            let x = &corte.clips[i];
            !x.mudo && x.volumen > 0.0 && corte.ganancia_pista(&x.pista) > 0.0 && archivos.get(&x.archivo).is_some_and(|a| a.audio)
        })
        .collect();
    suenan.sort_by_key(|&i| std::cmp::Reverse(corte.clips[i].inicio));
    let mut monos: HashMap<&str, bool> = HashMap::new();
    let mut voces: Vec<Voz> = Vec::new();
    let mut salida = BufWriter::with_capacity(1 << 20, std::fs::File::create(destino).map_err(|e| e.to_string())?);
    let mut mezcla = vec![0f32; BLOQUE * 2];
    let mut crudo = vec![0u8; BLOQUE * 8];
    let mut en = 0i64;
    while en < total {
        if cancelar.load(Ordering::Relaxed) {
            return Err(super::CANCELADA.into());
        }
        let n = BLOQUE.min((total - en) as usize);
        while let Some(&i) = suenan.last() {
            let x = &corte.clips[i];
            let desde = muestras(x.inicio, fps);
            if desde >= en + n as i64 {
                break;
            }
            suenan.pop();
            let ruta = crate::proyecto::adentro(carpeta, &archivos[&x.archivo].ruta)?;
            let mono = *monos.entry(&x.archivo).or_insert_with(|| es_mono(&f.ffprobe, &ruta));
            let mut c = comando(&f.ffmpeg);
            c.args(["-v", "error", "-nostdin"]);
            if x.desde > 0 {
                c.args(["-ss", &format!("{:.6}", x.desde as f64 / fps as f64)]);
            }
            c.arg("-i").arg(&ruta).args(["-map", "0:a:0", "-t", &format!("{:.6}", x.duracion as f64 / fps as f64)]);
            // Con "first_pts=0" un sonido que arranca tarde en su archivo queda en su lugar.
            let arreglo = "aresample=48000:async=1:first_pts=0";
            c.args(["-af", &if mono { format!("{arreglo},pan=stereo|c0=c0|c1=c0") } else { arreglo.to_string() }]);
            c.args(["-ac", "2", "-ar", "48000", "-f", "f32le", "-"]);
            let mut hijo = c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
            let tubo = hijo.stdout.take().ok_or("sin salida")?;
            voces.push(Voz { clip: i, desde, hasta: muestras(x.fin(), fps), salida: BufReader::with_capacity(1 << 16, tubo), _proceso: Proceso::nuevo(hijo), termino: false });
        }
        mezcla[..n * 2].fill(0.0);
        for v in &mut voces {
            let a = (v.desde.max(en) - en) as usize;
            let b = (v.hasta.min(en + n as i64) - en).max(0) as usize;
            if v.termino || b <= a {
                continue;
            }
            let bytes = (b - a) * 8;
            let mut leido = 0;
            while leido < bytes {
                match v.salida.read(&mut crudo[leido..bytes]) {
                    Ok(0) | Err(_) => {
                        v.termino = true;
                        break;
                    }
                    Ok(k) => leido += k,
                }
            }
            let pista = corte.ganancia_pista(&corte.clips[v.clip].pista);
            let g = |m: usize| (corte.ganancia_clip(v.clip, (en + (a + m) as i64) as f64 * fps as f64 / HZ as f64) * pista) as f32;
            let hay = leido / 8;
            let mut m = 0;
            while m < hay {
                let largo = PASO.min(hay - m);
                let (g0, g1) = (g(m), g(m + largo - 1));
                for k in 0..largo {
                    let vol = if largo > 1 { g0 + (g1 - g0) * k as f32 / (largo - 1) as f32 } else { g0 };
                    let o = (m + k) * 8;
                    let izq = f32::from_le_bytes(crudo[o..o + 4].try_into().unwrap());
                    let der = f32::from_le_bytes(crudo[o + 4..o + 8].try_into().unwrap());
                    let d = (a + m + k) * 2;
                    mezcla[d] += izq * vol;
                    mezcla[d + 1] += der * vol;
                }
                m += largo;
            }
        }
        for s in &mezcla[..n * 2] {
            salida.write_all(&s.to_le_bytes()).map_err(|e| format!("No se pudo escribir la mezcla: {e}"))?;
        }
        en += n as i64;
        voces.retain(|v| v.hasta > en);
        avance(en as f64 / total as f64);
    }
    salida.flush().map_err(|e| format!("No se pudo escribir la mezcla: {e}"))?;
    Ok(total)
}
