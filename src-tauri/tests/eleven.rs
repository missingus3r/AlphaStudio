//! ElevenLabs contra un servidor de mentira: qué se le manda, qué se guarda y que nada se pida dos veces.
use alphastudio_lib::eleven::{Busca, Eleven, Generar};
use alphastudio_lib::{medios, proyecto};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

type Pedidos = Arc<Mutex<Vec<(String, String, String)>>>;

/// Responde siempre lo mismo y anota (pedido, clave, cuerpo).
fn servidor(estado: &'static str, tipo: &'static str, cuerpo: Vec<u8>) -> (String, Pedidos) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    let vistos = Pedidos::default();
    let v = vistos.clone();
    std::thread::spawn(move || {
        for s in l.incoming() {
            let mut s = s.unwrap();
            let mut r = BufReader::new(s.try_clone().unwrap());
            let (mut primera, mut clave, mut largo) = (String::new(), String::new(), 0);
            r.read_line(&mut primera).unwrap();
            loop {
                let mut x = String::new();
                r.read_line(&mut x).unwrap();
                let Some((k, val)) = x.trim().split_once(':') else { break };
                match k.to_ascii_lowercase().as_str() {
                    "xi-api-key" => clave = val.trim().into(),
                    "content-length" => largo = val.trim().parse().unwrap(),
                    _ => {}
                }
            }
            let mut c = vec![0; largo];
            r.read_exact(&mut c).unwrap();
            v.lock().unwrap().push((primera.trim().to_string(), clave, String::from_utf8(c).unwrap()));
            write!(s, "HTTP/1.1 {estado}\r\ncontent-type: {tipo}\r\ncharacter-cost: 22\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", cuerpo.len()).unwrap();
            s.write_all(&cuerpo).unwrap();
        }
    });
    (base, vistos)
}

fn mp3(t: &tempfile::TempDir) -> Vec<u8> {
    let f = medios::ffmpeg().unwrap();
    let s = t.path().join("tono.mp3");
    medios::correr(medios::comando(&f.ffmpeg).args(["-v", "error", "-y", "-f", "lavfi", "-i", "sine=440:d=1.5"]).arg(&s)).unwrap();
    std::fs::read(s).unwrap()
}

#[test]
fn genera_una_voz_y_la_guarda() {
    let t = tempfile::tempdir().unwrap();
    let p = proyecto::crear(t.path(), "X", "{}").unwrap();
    let audio = mp3(&t);
    let (base, vistos) = servidor("200 OK", "audio/mpeg", audio.clone());
    let e = Eleven::con(&base, "k");
    let h = e.generar(&p, "Ana: ¿ya llegó? ", &Generar::Voz { voz: "abc123".into(), texto: "[en voz baja] ¿Ya llegó?".into() }).unwrap();
    assert_eq!((h.archivo.ruta.as_str(), h.creditos, h.archivo.datos.tipo), ("sonidos/Ana ¿ya llegó.mp3", Some(22), "audio"));
    assert!((h.archivo.datos.duracion - 1.5).abs() < 0.1);
    assert_eq!(std::fs::read(p.join(&h.archivo.ruta)).unwrap(), audio);
    let v = vistos.lock().unwrap();
    assert_eq!(v.len(), 1);
    assert_eq!((v[0].0.as_str(), v[0].1.as_str()), ("POST /v1/text-to-speech/abc123?output_format=mp3_44100_128 HTTP/1.1", "k"));
    let c: serde_json::Value = serde_json::from_str(&v[0].2).unwrap();
    assert_eq!((c["text"].as_str(), c["model_id"].as_str()), (Some("[en voz baja] ¿Ya llegó?"), Some("eleven_v4")));
}

#[test]
fn efectos_y_musica_respetan_los_limites() {
    let t = tempfile::tempdir().unwrap();
    let p = proyecto::crear(t.path(), "X", "{}").unwrap();
    let (base, vistos) = servidor("200 OK", "audio/mpeg", mp3(&t));
    let e = Eleven::con(&base, "k");
    e.generar(&p, "Olas", &Generar::Efecto { texto: "olas".into(), segundos: Some(90.0), bucle: true }).unwrap();
    e.generar(&p, "Olas", &Generar::Efecto { texto: "olas".into(), segundos: None, bucle: false }).unwrap();
    let h = e.generar(&p, "Olas", &Generar::Musica { texto: "piano".into(), segundos: 12.5, instrumental: true }).unwrap();
    assert_eq!(h.archivo.ruta, "sonidos/Olas 3.mp3");
    let v = vistos.lock().unwrap();
    let c = |i: usize| serde_json::from_str::<serde_json::Value>(&v[i].2).unwrap();
    assert_eq!((c(0)["duration_seconds"].as_f64(), c(0)["loop"].as_bool()), (Some(30.0), Some(true)));
    assert!(c(1)["duration_seconds"].is_null());
    assert_eq!((c(2)["music_length_ms"].as_u64(), c(2)["force_instrumental"].as_bool()), (Some(12500), Some(true)));
}

#[test]
fn si_falla_no_reintenta_ni_deja_archivos() {
    let t = tempfile::tempdir().unwrap();
    let p = proyecto::crear(t.path(), "X", "{}").unwrap();
    let (base, vistos) = servidor("429 Too Many Requests", "application/json", br#"{"detail":{"status":"too_many_concurrent_requests"}}"#.to_vec());
    let e = Eleven::con(&base, "k");
    let g = Generar::Voz { voz: "abc".into(), texto: "Hola".into() };
    assert!(e.generar(&p, "x", &g).unwrap_err().contains("ocupado"));
    assert_eq!(vistos.lock().unwrap().len(), 1);
    assert_eq!(std::fs::read_dir(p.join("sonidos")).unwrap().count(), 0);
    // Una voz con algo raro no llega a la dirección.
    assert!(e.generar(&p, "x", &Generar::Voz { voz: "../voices".into(), texto: "Hola".into() }).is_err());
    assert_eq!(vistos.lock().unwrap().len(), 1);
    // Sin servidor: se dice que no hay conexión.
    assert!(Eleven::con("http://127.0.0.1:1", "k").cuenta().unwrap_err().contains("internet"));
}

#[test]
fn lee_voces_y_cuenta() {
    let voces = r#"{"voices":[{"voice_id":"v1","name":"Caro ","description":"d","preview_url":"https://a/b.mp3","labels":{"gender":"female","accent":"argentine","age":"middle_aged","language":"es"}}],"has_more":false}"#;
    let (base, vistos) = servidor("200 OK", "application/json", voces.into());
    let e = Eleven::con(&base, "k");
    let m = e.mias().unwrap();
    assert_eq!((m.voces[0].id.as_str(), m.voces[0].nombre.as_str(), m.voces[0].edad.as_str(), m.voces[0].acento.as_str()), ("v1", "Caro", "middle aged", "argentine"));
    e.catalogo(&Busca { texto: "voz ñ & más".into(), genero: "female".into(), ..Default::default() }).unwrap();
    let v = vistos.lock().unwrap();
    assert!(v[1].0.contains("gender=female") && !v[1].0.contains("language=") && !v[1].0.contains("& "), "{}", v[1].0);

    let (base, _) = servidor("200 OK", "application/json", r#"{"tier":"starter","character_count":10,"character_limit":100,"next_character_count_reset_unix":5,"voice_slots_used":8,"voice_limit":10}"#.into());
    let c = Eleven::con(&base, "k").cuenta().unwrap();
    assert_eq!((c.usados, c.tope, c.voces, c.tope_voces), (10, 100, 8, 10));
}
