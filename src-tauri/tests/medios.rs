//! Importar y preparar medios con FFmpeg de verdad.
use alphastudio_lib::{importar, medios, proyecto};
use std::path::Path;

fn generar(args: &[&str], salida: &Path) {
    let f = medios::ffmpeg().expect("hace falta FFmpeg para esta prueba");
    medios::correr(medios::comando(&f.ffmpeg).args(["-v", "error", "-y"]).args(args).arg(salida)).unwrap();
}

#[test]
fn importa_copia_y_prepara() {
    let t = tempfile::tempdir().unwrap();
    let p = proyecto::crear(t.path(), "Prueba ñ", "{}").unwrap();
    let origen = t.path().join("Capítulo 1 – l'été.mp4");
    generar(&["-f", "lavfi", "-i", "testsrc2=s=320x180:r=24:d=2", "-f", "lavfi", "-i", "sine=440:d=2", "-pix_fmt", "yuv420p", "-c:a", "aac"], &origen);
    let antes = std::fs::read(&origen).unwrap();

    let i = importar::copiar(&p, &origen, "escenas").unwrap();
    assert_eq!(i.ruta, "escenas/Capítulo 1 – l'été.mp4");
    assert_eq!((i.datos.tipo, i.datos.ancho, i.datos.alto, i.datos.audio, i.datos.liviano), ("video", 320, 180, true, false));
    assert!((i.datos.duracion - 2.0).abs() < 0.05);
    assert_eq!(std::fs::read(&origen).unwrap(), antes, "el original no se toca");
    assert_eq!(importar::copiar(&p, &origen, "escenas").unwrap().ruta, "escenas/Capítulo 1 – l'été 2.mp4");

    let d = medios::derivar(&p, "abc123", &i.ruta, &i.datos).unwrap();
    assert_eq!(d.cuadros, 2);
    for x in [d.miniatura.unwrap(), d.tira.unwrap()] {
        assert!(p.join(&x).metadata().unwrap().len() > 300, "{x}");
    }
    let onda = std::fs::read(p.join(d.onda.unwrap())).unwrap();
    assert!((195..=206).contains(&onda.len()), "{} puntos", onda.len());
    // `sine` sale a 1/8 de la escala: 4095 >> 7 = 31.
    assert!(onda[50..150].iter().all(|x| (28..=36).contains(x)), "{:?}", &onda[50..60]);
    assert!(d.liviano.is_none());
}

#[test]
fn copia_liviana_y_basura() {
    let t = tempfile::tempdir().unwrap();
    let p = proyecto::crear(t.path(), "X", "{}").unwrap();
    let mkv = t.path().join("a.mkv");
    generar(&["-f", "lavfi", "-i", "testsrc2=s=200x300:r=10:d=1", "-c:v", "mpeg4"], &mkv);
    let i = importar::copiar(&p, &mkv, "escenas").unwrap();
    assert!(i.datos.liviano && !i.datos.audio);
    let d = medios::derivar(&p, "x1", &i.ruta, &i.datos).unwrap();
    let l = medios::mirar(&p.join(d.liviano.unwrap())).unwrap();
    assert_eq!((l.ancho, l.alto, l.liviano), (200, 300, false), "no se agranda");
    assert!(d.onda.is_none());

    let txt = t.path().join("notas.txt");
    std::fs::write(&txt, "hola").unwrap();
    assert!(importar::copiar(&p, &txt, "escenas").unwrap_err().contains("notas.txt"));
    assert!(importar::copiar(&p, &mkv, "../afuera").is_err());
    assert!(medios::derivar(&p, "../x", &i.ruta, &i.datos).is_err());

    std::fs::copy(&mkv, p.join("entrada/b.mkv")).unwrap();
    assert_eq!(importar::tomar(&p, "b.mkv", "escenas").unwrap().ruta, "escenas/b.mkv");
    assert!(!p.join("entrada/b.mkv").exists());
    assert!(importar::tomar(&p, "../proyecto.json", "escenas").is_err());
}
