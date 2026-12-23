//! Con qué se comprime cada formato. Sin codificadores de la placa de video: son más rápidos pero dependen del controlador, y
//! estos andan igual en cualquier PC.

use crate::proyecto::R;

pub struct Salida {
    pub extension: &'static str,
    /// Vacío = solo sonido.
    pub video: Vec<&'static str>,
    pub pix: &'static str,
    pub audio: Vec<&'static str>,
    pub extra: Vec<&'static str>,
}

pub fn salida(formato: &str, calidad: &str) -> R<Salida> {
    let q = ["alta", "buena", "liviana"].iter().position(|c| *c == calidad).ok_or_else(|| format!("Calidad desconocida: {calidad}"))?;
    let aac = vec!["-c:a", "aac", "-b:a", ["320k", "192k", "128k"][q]];
    Ok(match formato {
        "mp4" => Salida { extension: "mp4", video: vec!["-c:v", "libx264", "-preset", "medium", "-crf", ["17", "20", "26"][q]], pix: "yuv420p", audio: aac, extra: vec!["-movflags", "+faststart"] },
        "mp4-h265" => Salida { extension: "mp4", video: vec!["-c:v", "libx265", "-preset", "medium", "-crf", ["19", "23", "28"][q], "-tag:v", "hvc1", "-x265-params", "log-level=error"], pix: "yuv420p", audio: aac, extra: vec!["-movflags", "+faststart"] },
        "webm" => Salida {
            extension: "webm",
            video: vec!["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", ["22", "30", "37"][q], "-row-mt", "1", "-deadline", "good", "-cpu-used", "4"],
            pix: "yuv420p",
            audio: vec!["-c:a", "libopus", "-b:a", ["256k", "160k", "96k"][q]],
            extra: vec![],
        },
        "mov" => Salida { extension: "mov", video: vec!["-c:v", "prores_ks", "-vendor", "apl0", "-profile:v", ["3", "2", "1"][q]], pix: "yuv422p10le", audio: vec!["-c:a", "pcm_s24le"], extra: vec![] },
        "wav" => Salida { extension: "wav", video: vec![], pix: "", audio: vec!["-c:a", ["pcm_s24le", "pcm_s16le", "pcm_s16le"][q]], extra: vec!["-rf64", "auto"] },
        "mp3" => Salida { extension: "mp3", video: vec![], pix: "", audio: vec!["-c:a", "libmp3lame", "-b:a", ["320k", "192k", "128k"][q]], extra: vec![] },
        _ => return Err(format!("Formato desconocido: {formato}")),
    })
}
