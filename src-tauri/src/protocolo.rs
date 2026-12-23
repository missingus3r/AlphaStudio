//! `medio://localhost/<id del proyecto>/<ruta>`: le da a la interfaz los archivos de los proyectos conocidos, y nada más.
//! Contesta por partes (Range): así un video de varios GB se puede ver y recorrer sin cargarlo entero.

use crate::proyecto::adentro;
use percent_encoding::percent_decode_str;
use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::RwLock;
use tauri::http::{Request, Response, StatusCode};

/// Lo más que se manda por vez.
const TROZO: u64 = 2 * 1024 * 1024;

#[derive(Default)]
pub struct Carpetas(RwLock<HashMap<String, PathBuf>>);

impl Carpetas {
    pub fn anotar(&self, id: &str, carpeta: PathBuf) {
        if !id.is_empty() {
            self.0.write().unwrap().insert(id.to_string(), carpeta);
        }
    }
    fn de(&self, id: &str) -> Option<PathBuf> {
        self.0.read().unwrap().get(id).cloned()
    }
}

fn tipo(ext: &str) -> &'static str {
    match ext {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        "mp4" | "m4v" | "mov" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "wav" => "audio/wav",
        "ogg" | "opus" => "audio/ogg",
        "flac" => "audio/flac",
        _ => "application/octet-stream",
    }
}

/// "bytes=10-", "bytes=10-20" o "bytes=-5" → (primero, último), sin pasarse del archivo ni del trozo.
fn rango(h: &str, largo: u64) -> Option<(u64, u64)> {
    let r = h.strip_prefix("bytes=")?.split(',').next()?.trim();
    let (a, b) = r.split_once('-')?;
    let (desde, hasta) = if a.is_empty() {
        let n: u64 = b.parse().ok()?;
        (largo.saturating_sub(n), largo.checked_sub(1)?)
    } else {
        (a.parse().ok()?, if b.is_empty() { largo.checked_sub(1)? } else { b.parse::<u64>().ok()?.min(largo.checked_sub(1)?) })
    };
    (desde <= hasta && desde < largo).then_some((desde, hasta.min(desde + TROZO - 1)))
}

pub fn responder(carpetas: &Carpetas, pedido: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let vacia = |s: StatusCode| Response::builder().status(s).header("Access-Control-Allow-Origin", "*").body(Vec::new()).unwrap();
    let ruta = percent_decode_str(pedido.uri().path().trim_start_matches('/')).decode_utf8_lossy().into_owned();
    let Some((id, relativa)) = ruta.split_once('/') else { return vacia(StatusCode::NOT_FOUND) };
    let Some(carpeta) = carpetas.de(id) else { return vacia(StatusCode::NOT_FOUND) };
    let Ok(archivo) = adentro(&carpeta, relativa) else { return vacia(StatusCode::FORBIDDEN) };
    let (Ok(mut f), Ok(largo)) = (File::open(&archivo), std::fs::metadata(&archivo).map(|m| m.len())) else { return vacia(StatusCode::NOT_FOUND) };
    let base = Response::builder()
        .header("Access-Control-Allow-Origin", "*")
        .header("Access-Control-Expose-Headers", "content-range, content-length")
        .header("Accept-Ranges", "bytes")
        // Lo preparado lleva el id del archivo en el nombre y no cambia nunca.
        .header("Cache-Control", if relativa.starts_with(".alphastudio/derivados/") { "max-age=31536000, immutable" } else { "no-cache" })
        .header("Content-Type", tipo(&crate::medios::extension(&archivo)));
    let mut leer = |desde: u64, n: u64| -> std::io::Result<Vec<u8>> {
        let mut b = Vec::with_capacity(n as usize);
        f.seek(SeekFrom::Start(desde))?;
        f.by_ref().take(n).read_to_end(&mut b)?;
        Ok(b)
    };
    let r = match pedido.headers().get("range").and_then(|h| h.to_str().ok()) {
        Some(h) => match rango(h, largo) {
            Some((a, b)) => leer(a, b - a + 1).map(|c| base.status(StatusCode::PARTIAL_CONTENT).header("Content-Range", format!("bytes {a}-{b}/{largo}")).header("Content-Length", c.len()).body(c)),
            None => return Response::builder().status(StatusCode::RANGE_NOT_SATISFIABLE).header("Access-Control-Allow-Origin", "*").header("Content-Range", format!("bytes */{largo}")).body(Vec::new()).unwrap(),
        },
        None => leer(0, largo).map(|c| base.header("Content-Length", c.len()).body(c)),
    };
    match r {
        Ok(Ok(r)) => r,
        _ => vacia(StatusCode::INTERNAL_SERVER_ERROR),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rangos() {
        assert_eq!(rango("bytes=0-", 10), Some((0, 9)));
        assert_eq!(rango("bytes=3-3", 10), Some((3, 3)));
        assert_eq!(rango("bytes=-4", 10), Some((6, 9)));
        assert_eq!(rango("bytes=5-99", 10), Some((5, 9)));
        assert_eq!(rango("bytes=0-", TROZO * 3), Some((0, TROZO - 1)));
        for mal in ["bytes=10-", "bytes=9-3", "hola", "bytes=a-b", "bytes=-"] {
            assert_eq!(rango(mal, 10), None, "{mal}");
        }
        assert_eq!(rango("bytes=0-", 0), None);
    }

    #[test]
    fn sirve_solo_lo_del_proyecto() {
        let t = tempfile::tempdir().unwrap();
        let dir = t.path().join("p");
        std::fs::create_dir_all(dir.join("escenas")).unwrap();
        std::fs::write(dir.join("escenas/toma ñ.mp4"), b"0123456789").unwrap();
        std::fs::write(t.path().join("afuera.txt"), b"x").unwrap();
        let c = Carpetas::default();
        c.anotar("abc", dir);
        let pedir = |url: &str, r: Option<&str>| {
            let mut q = Request::builder().uri(url);
            if let Some(r) = r {
                q = q.header("range", r);
            }
            responder(&c, &q.body(Vec::new()).unwrap())
        };
        let r = pedir("http://medio.localhost/abc%2Fescenas%2Ftoma%20%C3%B1.mp4", Some("bytes=8-"));
        assert_eq!((r.status().as_u16(), r.body().as_slice(), r.headers()["content-range"].to_str().unwrap()), (206, b"89".as_slice(), "bytes 8-9/10"));
        assert_eq!(pedir("http://medio.localhost/abc/escenas/toma%20%C3%B1.mp4", None).body().len(), 10);
        assert_eq!(pedir("http://medio.localhost/abc%2F..%2Fafuera.txt", None).status().as_u16(), 403);
        assert_eq!(pedir("http://medio.localhost/otro/x", None).status().as_u16(), 404);
        assert_eq!(pedir("http://medio.localhost/abc/escenas/no.mp4", None).status().as_u16(), 404);
        assert_eq!(pedir("http://medio.localhost/abc/escenas/toma%20%C3%B1.mp4", Some("bytes=50-")).status().as_u16(), 416);
    }
}
