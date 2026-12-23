//! Exportar con FFmpeg de verdad y mirar el resultado cuadro por cuadro y muestra por muestra.
use alphastudio_lib::exportar::{exportar, Pedido, CANCELADA};
use alphastudio_lib::{medios, proyecto};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

fn ff(args: &[&str], salida: &Path) {
    let f = medios::ffmpeg().expect("hace falta FFmpeg para esta prueba");
    medios::correr(medios::comando(&f.ffmpeg).args(["-v", "error", "-y"]).args(args).arg(salida)).unwrap();
}

struct Obra {
    _t: tempfile::TempDir,
    p: PathBuf,
}

fn obra() -> Obra {
    let t = tempfile::tempdir().unwrap();
    let p = proyecto::crear(t.path(), "Obra ñ 'x'", "{}").unwrap();
    let e = |n: &str| p.join("escenas").join(n);
    // El rojo tiene un tono mono a 1/8 de la escala; el azul no tiene sonido.
    ff(&["-f", "lavfi", "-i", "color=red:s=320x180:r=24:d=3", "-f", "lavfi", "-i", "sine=440:r=48000:d=3", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k"], &e("Capítulo 1 – l'été.mp4"));
    ff(&["-f", "lavfi", "-i", "color=blue:s=320x180:r=24:d=3", "-pix_fmt", "yuv420p"], &e("azul.mp4"));
    // Un cuadro distinto cada vez: el gris sube de a 8.
    ff(&["-f", "lavfi", "-i", "color=black:s=320x180:r=24:d=1,format=gray,geq=lum='16+N*8'", "-pix_fmt", "yuv420p", "-crf", "1", "-g", "12", "-bf", "2"], &e("cuenta.mp4"));
    ff(&["-f", "lavfi", "-i", "color=white@0.0:s=320x180,format=rgba,drawbox=x=0:y=0:w=160:h=180:color=white@1.0:replace=1:t=fill", "-frames:v", "1"], &p.join("sets/logo.png"));
    ff(&["-f", "lavfi", "-i", "sine=1000:r=44100:d=4", "-ac", "2"], &p.join("sonidos/tono.wav"));
    Obra { _t: t, p }
}

fn clip(archivo: &str, pista: &str, inicio: i64, duracion: i64, extra: Value) -> Value {
    let mut c = json!({"id":format!("{archivo}{inicio}"),"pista":pista,"archivo":archivo,"inicio":inicio,"desde":0,"duracion":duracion,"volumen":1,"fadeIn":0,"fadeOut":0,"transicion":"fundido","mudo":false,"encaje":"entero","vinculo":null});
    for (k, v) in extra.as_object().unwrap() {
        c[k] = v.clone();
    }
    c
}

fn pedido(o: &Obra, clips: Vec<Value>, formato: &str, nombre: &str) -> Pedido {
    let pista = |id: &str, tipo: &str| json!({"id":id,"tipo":tipo,"nombre":id,"volumen":1,"mudo":false,"solo":false,"oculta":false});
    let a = |ruta: &str, tipo: &str, audio: bool| json!({"ruta":ruta,"nombre":ruta,"tipo":tipo,"ancho":320,"alto":180,"audio":audio});
    serde_json::from_value(json!({
        "corte": {"pistas":[pista("v2","video"),pista("v1","video"),pista("a1","audio"),pista("a2","audio")],"clips":clips},
        "archivos": {
            "rojo": a("escenas/Capítulo 1 – l'été.mp4","video",true), "azul": a("escenas/azul.mp4","video",false), "cuenta": a("escenas/cuenta.mp4","video",false),
            "logo": a("sets/logo.png","imagen",false), "tono": a("sonidos/tono.wav","audio",true), "falta": a("escenas/no está.mp4","video",true)
        },
        "fps":24,"ancho":320,"alto":180,"formato":formato,"calidad":"alta","destino":o.p.join("exportados").join(nombre)
    }))
    .unwrap()
}

fn sacar(p: &Pedido, o: &Obra) {
    let mut ultimo = 0.0;
    exportar(&o.p, p, &AtomicBool::new(false), &mut |x| {
        assert!(x >= ultimo && x <= 1.0, "el avance no vuelve para atrás");
        ultimo = x;
    })
    .unwrap();
    assert_eq!(ultimo, 1.0);
}

/// El color (RGB) del medio de una mitad de cada cuadro.
fn colores(ruta: &Path, x: u32) -> Vec<[u8; 3]> {
    let f = medios::ffmpeg().unwrap();
    let b = medios::correr(medios::comando(&f.ffmpeg).args(["-v", "error", "-i"]).arg(ruta).args(["-vf", &format!("crop=8:8:{x}:86,scale=1:1:flags=area,format=rgb24"), "-f", "rawvideo", "-"])).unwrap();
    b.chunks_exact(3).map(|c| [c[0], c[1], c[2]]).collect()
}

/// Volumen (RMS) de cada tramo de 1/24 de segundo, canal izquierdo.
fn volumenes(ruta: &Path) -> Vec<f32> {
    let f = medios::ffmpeg().unwrap();
    let b = medios::correr(medios::comando(&f.ffmpeg).args(["-v", "error", "-i"]).arg(ruta).args(["-map", "0:a", "-ar", "48000", "-ac", "2", "-f", "f32le", "-"])).unwrap();
    let m: Vec<f32> = b.chunks_exact(8).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
    m.chunks(2000).map(|c| (c.iter().map(|x| x * x).sum::<f32>() / c.len() as f32).sqrt()).collect()
}

fn cerca(a: [u8; 3], b: [u8; 3]) -> bool {
    a.iter().zip(b).all(|(x, y)| x.abs_diff(y) <= 12)
}

/// El tono de `sine` tiene pico 1/8: RMS = 0,125 / √2.
const TONO: f32 = 0.0884;
/// `tono.wav` ya es estéreo: al armarlo, FFmpeg lo bajó 3 dB.
const ESTEREO: f32 = 0.0625;

#[test]
fn imagen_exacta_cuadro_por_cuadro() {
    let o = obra();
    let p = pedido(
        &o,
        vec![
            clip("rojo", "v1", 0, 48, json!({})),
            clip("azul", "v1", 36, 36, json!({})),
            // Hueco de 72 a 84.
            clip("cuenta", "v1", 84, 12, json!({"desde":6})),
            clip("logo", "v2", 84, 6, json!({})),
        ],
        "mp4",
        "Final – 1.mp4",
    );
    sacar(&p, &o);
    let r = PathBuf::from(&p.destino);
    let c = colores(&r, 240);
    assert_eq!(c.len(), 96, "cuadros justos");
    assert!(cerca(c[10], [254, 0, 0]), "{:?}", c[10]);
    assert!(cerca(c[42], [127, 0, 127]), "mitad del fundido {:?}", c[42]);
    assert!(cerca(c[60], [0, 0, 254]), "{:?}", c[60]);
    assert!(cerca(c[76], [0, 0, 0]) && cerca(c[83], [0, 0, 0]), "hueco negro");
    // Cuadro n de `cuenta`: gris 16 + n·8. Arranca en el 6 y no se saltea ninguno.
    for n in 0..12 {
        let g = 16 + (n + 6) * 8;
        assert!((c[84 + n as usize][1] as i32 - g).abs() <= 3, "cuadro {n}: {:?} esperaba {g}", c[84 + n as usize]);
    }
    let izq = colores(&r, 60);
    assert!(cerca(izq[86], [255, 255, 255]) && !cerca(izq[92], [255, 255, 255]), "el logo tapa su mitad y se va");
    assert!(std::fs::read_dir(o.p.join("exportados")).unwrap().count() == 1, "sin restos");
    assert!(!std::fs::read_dir(o.p.join(".alphastudio")).unwrap().flatten().any(|e| e.file_name().to_string_lossy().starts_with("mezcla")));
}

/// Un video que no dice su norma de color se lee como lo lee el visor (Chromium): desde 720 de alto, con la de alta definición.
#[test]
fn colores_como_en_el_visor() {
    let o = obra();
    ff(&["-f", "lavfi", "-i", "color=red:s=1280x720:r=24:d=1", "-pix_fmt", "yuv420p"], &o.p.join("escenas/hd.mp4"));
    let dice = |x: &str, hd: &str| ff(&["-i", &o.p.join("escenas/hd.mp4").to_string_lossy(), "-c", "copy", "-bsf:v", &format!("h264_metadata=matrix_coefficients={x}")], &o.p.join("escenas").join(hd));
    dice("6", "hd601.mp4");
    let mut p = pedido(&o, vec![clip("hd", "v1", 0, 6, json!({})), clip("hd601", "v1", 6, 6, json!({})), clip("rojo", "v1", 12, 6, json!({}))], "mp4", "c.mp4");
    for n in ["hd", "hd601"] {
        p.archivos.insert(n.into(), serde_json::from_value(json!({"ruta":format!("escenas/{n}.mp4"),"nombre":n,"tipo":"video","ancho":1280,"alto":720,"audio":false})).unwrap());
    }
    sacar(&p, &o);
    let c = colores(&PathBuf::from(&p.destino), 160);
    assert!(cerca(c[3], [255, 24, 0]) && c[3][1] > 12, "sin norma, HD: {:?}", c[3]);
    assert!(cerca(c[9], [254, 0, 0]) && c[9][1] < 8, "dice 601: {:?}", c[9]);
    assert!(cerca(c[15], [254, 0, 0]) && c[15][1] < 8, "sin norma, chico: {:?}", c[15]);
}

#[test]
fn sonido_exacto() {
    let o = obra();
    let mut p = pedido(
        &o,
        vec![
            clip("rojo", "v1", 0, 48, json!({"volumen":0.5})),
            clip("azul", "v1", 48, 24, json!({})),
            clip("tono", "a1", 72, 48, json!({"fadeIn":24,"fadeOut":12})),
            clip("tono", "a2", 72, 48, json!({})),
        ],
        "wav",
        "mezcla.wav",
    );
    p.corte.pistas[3].mudo = true;
    sacar(&p, &o);
    let v = volumenes(Path::new(&p.destino));
    assert_eq!(v.len(), 120);
    let es = |i: usize, x: f32| assert!((v[i] - x).abs() < 0.004, "tramo {i}: {} esperaba {x}", v[i]);
    es(20, TONO * 0.5); // mono a la mitad
    es(60, 0.0); // clip sin sonido
    es(71, 0.0); // el tono no arranca antes
    es(84, ESTEREO * (12.5f32 / 24.0 * std::f32::consts::FRAC_PI_2).sin());
    es(100, ESTEREO);
    es(113, ESTEREO * (6.5f32 / 12.0 * std::f32::consts::FRAC_PI_2).sin());
}

#[test]
fn cada_formato_abre() {
    let o = obra();
    std::thread::scope(|s| {
        for (formato, ext, codec) in [("mp4", "mp4", "h264"), ("mp4-h265", "mp4", "hevc"), ("webm", "webm", "vp9"), ("mov", "mov", "prores"), ("wav", "wav", "pcm_s24le"), ("mp3", "mp3", "mp3")] {
            let o = &o;
            s.spawn(move || {
                let p = pedido(o, vec![clip("rojo", "v1", 0, 24, json!({})), clip("tono", "a1", 0, 24, json!({"volumen":2}))], formato, &format!("{formato}.{ext}"));
                // Los temporales llevan el número de proceso: en la app nunca hay dos exportaciones a la vez.
                static TURNO: std::sync::Mutex<()> = std::sync::Mutex::new(());
                let _t = TURNO.lock().unwrap();
                sacar(&p, o);
                let d = medios::mirar(Path::new(&p.destino)).unwrap();
                assert!((d.duracion - 1.0).abs() < 0.08, "{formato}: {}", d.duracion);
                assert!(d.audio && (d.tipo == "audio") == ["wav", "mp3"].contains(&formato));
                let f = medios::ffmpeg().unwrap();
                let s = medios::correr(medios::comando(&f.ffprobe).args(["-v", "error", "-show_entries", "stream=codec_name,color_space", "-of", "csv=p=0"]).arg(&p.destino)).unwrap();
                let s = String::from_utf8_lossy(&s);
                assert!(s.contains(codec), "{formato}: {s}");
                assert!(d.tipo == "audio" || s.contains("bt709"), "{formato}: {s}");
            });
        }
    });
}

#[test]
fn errores_claros_y_sin_restos() {
    let o = obra();
    let exp = o.p.join("exportados");
    let correr = |p: &Pedido, c: &AtomicBool| exportar(&o.p, p, c, &mut |_| ());
    let no = AtomicBool::new(false);
    let e = correr(&pedido(&o, vec![clip("rojo", "v1", 0, 24, json!({})), clip("falta", "v1", 24, 24, json!({}))], "mp4", "a.mp4"), &no).unwrap_err();
    assert_eq!(e, "Falta: escenas/no está.mp4");
    assert!(correr(&pedido(&o, vec![], "mp4", "a.mp4"), &no).unwrap_err().contains("vacío"));
    let mut p = pedido(&o, vec![clip("rojo", "v1", 0, 24, json!({}))], "mp4", "a.mp4");
    p.destino = o.p.join("escenas/Capítulo 1 – l'été.mp4").display().to_string();
    assert!(correr(&p, &no).unwrap_err().contains("otro nombre"));

    // Cancelar a la mitad.
    let p = pedido(&o, vec![clip("rojo", "v1", 0, 72, json!({}))], "mp4", "a.mp4");
    let c = AtomicBool::new(false);
    let r = exportar(&o.p, &p, &c, &mut |x| if x > 0.4 { c.store(true, Ordering::Relaxed) });
    assert_eq!(r.unwrap_err(), CANCELADA);
    assert_eq!(std::fs::read_dir(&exp).unwrap().count(), 0, "no queda nada a medias");

    // Un archivo que dice ser video y no es.
    std::fs::write(o.p.join("escenas/azul.mp4"), "no soy un video").unwrap();
    let e = correr(&pedido(&o, vec![clip("azul", "v1", 0, 24, json!({}))], "mp4", "a.mp4"), &no).unwrap_err();
    assert!(e.contains("azul.mp4"), "{e}");
    assert_eq!(std::fs::read_dir(&exp).unwrap().count(), 0);
}
