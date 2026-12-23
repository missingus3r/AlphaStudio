//! ElevenLabs: voces, efectos y música. La clave se lee en el momento y no sale de acá: ni a la interfaz, ni al proyecto,
//! ni a un mensaje de error. Lo que gasta créditos se pide una sola vez: nunca se reintenta solo.

use crate::importar::{self, Importado};
use crate::medios;
use crate::proyecto::{nombre_limpio, R};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;
use std::time::Duration;

const BASE: &str = "https://api.elevenlabs.io";
const MODELO_VOZ: &str = "eleven_v4";
const MODELO_EFECTO: &str = "eleven_text_to_sound_v3";
const MODELO_MUSICA: &str = "music_v2_5";
const MODELO_DISENO: &str = "eleven_ttv_v4";

pub struct Eleven {
    base: String,
    clave: String,
    agente: ureq::Agent,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Cuenta {
    pub plan: String,
    pub usados: u64,
    pub tope: u64,
    /// Segundos desde 1970: cuándo vuelve a cero lo usado.
    pub renueva: Option<u64>,
    pub voces: u64,
    pub tope_voces: u64,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Voz {
    pub id: String,
    pub nombre: String,
    pub descripcion: String,
    pub genero: String,
    pub edad: String,
    pub acento: String,
    pub idioma: String,
    /// Un audio de ejemplo.
    pub muestra: Option<String>,
}

#[derive(Serialize, Debug)]
pub struct Voces {
    pub voces: Vec<Voz>,
    pub mas: bool,
}

#[derive(Deserialize, Default)]
pub struct Busca {
    #[serde(default)]
    pub texto: String,
    #[serde(default)]
    pub genero: String,
    #[serde(default)]
    pub idioma: String,
    #[serde(default)]
    pub pagina: u32,
}

/// Una voz recién diseñada, para escucharla antes de guardarla.
#[derive(Serialize, Debug)]
pub struct Ensayo {
    pub id: String,
    /// En base64.
    pub audio: String,
    pub tipo: String,
}

#[derive(Deserialize, Debug)]
#[serde(tag = "que", rename_all = "camelCase")]
pub enum Generar {
    Voz { voz: String, texto: String },
    Efecto { texto: String, segundos: Option<f64>, bucle: bool },
    Musica { texto: String, segundos: f64, instrumental: bool },
}

#[derive(Serialize, Debug)]
pub struct Hecho {
    #[serde(flatten)]
    pub archivo: Importado,
    pub creditos: Option<u64>,
}

/// `ELEVENLABS_API_KEY`, o la que guarda el Control Center en el escritorio.
pub fn clave(escritorio: Option<&Path>) -> R<String> {
    if let Some(k) = std::env::var("ELEVENLABS_API_KEY").ok().map(|k| k.trim().to_string()).filter(|k| !k.is_empty()) {
        return Ok(k);
    }
    escritorio
        .and_then(|d| std::fs::read_to_string(d.join("system_dashboard_widget").join("config.json")).ok())
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|v| clave_en(&v))
        .ok_or_else(|| "No encuentro la clave de ElevenLabs. Ponela en el Control Center o en la variable ELEVENLABS_API_KEY.".into())
}

/// La misma búsqueda del Control Center: primero su lista de claves, por nombre; después el campo viejo.
fn clave_en(v: &Value) -> Option<String> {
    let limpio = |s: &str| s.to_lowercase().chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>();
    let de_lista = v["apiKeys"].as_array().and_then(|l| {
        l.iter().find_map(|k| {
            let n = limpio(k["name"].as_str()?);
            (n == "eleven" || n == "11labs" || n.contains("elevenlabs")).then(|| k["key"].as_str())?
        })
    });
    de_lista.or_else(|| v["elevenLabsApiKey"].as_str()).map(|k| k.trim().to_string()).filter(|k| !k.is_empty())
}

fn texto(v: &Value) -> String {
    v.as_str().unwrap_or_default().to_string()
}

impl Eleven {
    pub fn nuevo(escritorio: Option<&Path>) -> R<Self> {
        // ALPHASTUDIO_ELEVEN: un servidor de mentira para pruebas. Nunca recibe la clave de verdad.
        match std::env::var("ALPHASTUDIO_ELEVEN") {
            Ok(base) => Ok(Self::con(&base, "prueba")),
            Err(_) => Ok(Self::con(BASE, &clave(escritorio)?)),
        }
    }

    pub fn con(base: &str, clave: &str) -> Self {
        // Sin seguir redirecciones: la clave no puede terminar en otro servidor.
        let agente = ureq::Agent::config_builder().http_status_as_error(false).max_redirects(0).timeout_connect(Some(Duration::from_secs(15))).timeout_global(Some(Duration::from_secs(600))).build().into();
        Self { base: base.into(), clave: clave.into(), agente }
    }

    fn leer(&self, ruta: &str, consulta: &[(&str, &str)]) -> R<Value> {
        let mut p = self.agente.get(format!("{}{ruta}", self.base)).header("xi-api-key", &self.clave).config().timeout_global(Some(Duration::from_secs(30))).build();
        for (k, v) in consulta.iter().filter(|(_, v)| !v.is_empty()) {
            p = p.query(k, v);
        }
        let (cuerpo, _) = self.cerrar(p.call(), false)?;
        serde_json::from_slice(&cuerpo).map_err(|_| "ElevenLabs respondió algo que no se entiende.".into())
    }

    fn mandar(&self, ruta: &str, cuerpo: &Value) -> R<(Vec<u8>, Option<u64>)> {
        self.cerrar(self.agente.post(format!("{}{ruta}", self.base)).header("xi-api-key", &self.clave).send_json(cuerpo), true)
    }

    fn cerrar(&self, r: Result<ureq::http::Response<ureq::Body>, ureq::Error>, gasta: bool) -> R<(Vec<u8>, Option<u64>)> {
        let red = |e: ureq::Error| match e {
            ureq::Error::Timeout(_) if gasta => "ElevenLabs tardó demasiado en responder. Puede que haya gastado los créditos igual: mirá tu historial en ElevenLabs antes de repetir.".to_string(),
            _ if gasta => "Se cortó la conexión con ElevenLabs. Si pasó a mitad de camino, puede que haya gastado los créditos: mirá tu historial en ElevenLabs antes de repetir.".to_string(),
            _ => "No se pudo hablar con ElevenLabs. ¿Hay internet?".to_string(),
        };
        let mut r = match r {
            Ok(r) => r,
            // Ni siquiera se llegó: no se gastó nada.
            Err(ureq::Error::HostNotFound | ureq::Error::ConnectionFailed) => return Err("No se pudo hablar con ElevenLabs. ¿Hay internet?".into()),
            Err(ureq::Error::Timeout(ureq::Timeout::Connect | ureq::Timeout::Resolve)) => return Err("No se pudo hablar con ElevenLabs. ¿Hay internet?".into()),
            Err(e) => return Err(red(e)),
        };
        let costo = r.headers().get("character-cost").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok());
        let estado = r.status().as_u16();
        let cuerpo = r.body_mut().with_config().limit(300 * 1024 * 1024).read_to_vec().map_err(red)?;
        if (200..300).contains(&estado) {
            Ok((cuerpo, costo))
        } else {
            Err(self.explicar(estado, &cuerpo))
        }
    }

    /// El error de ElevenLabs en palabras simples.
    fn explicar(&self, estado: u16, cuerpo: &[u8]) -> String {
        let v: Value = serde_json::from_slice(cuerpo).unwrap_or_default();
        let d = &v["detail"];
        let codigos = [texto(&d["status"]), texto(&d["code"])];
        let es = |c: &str| codigos.iter().any(|x| x == c);
        if es("quota_exceeded") {
            return "No te alcanzan los créditos de ElevenLabs para esto.".into();
        }
        if es("missing_permissions") {
            return "La clave de ElevenLabs no tiene permiso para esto. Se lo podés dar en elevenlabs.io, en la parte de claves.".into();
        }
        if es("voice_not_found") {
            return "Esa voz ya no está en ElevenLabs. Elegí otra.".into();
        }
        if es("voice_limit_reached") {
            return "No te quedan lugares para voces nuevas en tu plan de ElevenLabs.".into();
        }
        match estado {
            401 => "ElevenLabs no aceptó la clave. Fijate que sea la correcta.".into(),
            402 => "Tu plan de ElevenLabs no incluye esto.".into(),
            429 => "ElevenLabs está ocupado con otros pedidos tuyos. Probá en un momento.".into(),
            500.. => "ElevenLabs tiene un problema de su lado. Probá más tarde.".into(),
            _ => {
                let m = d["message"].as_str().or_else(|| d[0]["msg"].as_str()).or_else(|| d.as_str()).unwrap_or("no dijo por qué");
                format!("ElevenLabs no lo aceptó: {}", m.replace(&self.clave, "…").chars().take(300).collect::<String>())
            }
        }
    }

    pub fn cuenta(&self) -> R<Cuenta> {
        let v = self.leer("/v1/user/subscription", &[])?;
        let n = |k: &str| v[k].as_u64().unwrap_or(0);
        Ok(Cuenta { plan: texto(&v["tier"]), usados: n("character_count"), tope: n("character_limit"), renueva: v["next_character_count_reset_unix"].as_u64(), voces: n("voice_slots_used"), tope_voces: n("voice_limit") })
    }

    /// Las que ya tiene la cuenta.
    pub fn mias(&self) -> R<Voces> {
        let mut voces = Vec::new();
        let mut sigue = String::new();
        for _ in 0..10 {
            let v = self.leer("/v2/voices", &[("page_size", "100"), ("next_page_token", &sigue)])?;
            voces.extend(v["voices"].as_array().into_iter().flatten().map(|x| voz(x, &x["labels"])));
            sigue = texto(&v["next_page_token"]);
            if v["has_more"] != true || sigue.is_empty() {
                break;
            }
        }
        Ok(Voces { voces, mas: false })
    }

    /// El catálogo público. Se pueden usar sin sumarlas a la cuenta.
    pub fn catalogo(&self, b: &Busca) -> R<Voces> {
        let v = self.leer("/v1/shared-voices", &[("page_size", "30"), ("page", &b.pagina.to_string()), ("search", b.texto.trim()), ("gender", &b.genero), ("language", &b.idioma)])?;
        Ok(Voces { voces: v["voices"].as_array().into_iter().flatten().map(|x| voz(x, x)).collect(), mas: v["has_more"] == true })
    }

    /// `texto`: lo que dicen las muestras; sin él lo inventa ElevenLabs.
    pub fn disenar(&self, descripcion: &str, texto_muestra: Option<&str>) -> R<Vec<Ensayo>> {
        let mut c = json!({ "voice_description": descripcion, "model_id": MODELO_DISENO });
        match texto_muestra {
            Some(t) => c["text"] = t.into(),
            None => c["auto_generate_text"] = true.into(),
        }
        let (c, _) = self.mandar("/v1/text-to-voice/design", &c)?;
        let v: Value = serde_json::from_slice(&c).map_err(|_| "ElevenLabs respondió algo que no se entiende.")?;
        Ok(v["previews"].as_array().into_iter().flatten().map(|p| Ensayo { id: texto(&p["generated_voice_id"]), audio: texto(&p["audio_base_64"]), tipo: texto(&p["media_type"]) }).collect())
    }

    /// Guarda en la cuenta una voz diseñada: ocupa un lugar del plan.
    pub fn guardar_voz(&self, nombre: &str, descripcion: &str, id: &str) -> R<Voz> {
        let (c, _) = self.mandar("/v1/text-to-voice", &json!({ "voice_name": nombre, "voice_description": descripcion, "generated_voice_id": id }))?;
        let v: Value = serde_json::from_slice(&c).map_err(|_| "ElevenLabs respondió algo que no se entiende.")?;
        Some(voz(&v, &v["labels"])).filter(|x| !x.id.is_empty()).ok_or_else(|| "ElevenLabs no devolvió la voz guardada.".into())
    }

    fn audio(&self, g: &Generar) -> R<(Vec<u8>, Option<u64>)> {
        match g {
            Generar::Voz { voz, texto } => {
                if voz.is_empty() || !voz.chars().all(|c| c.is_ascii_alphanumeric()) {
                    return Err("Esa voz no es válida. Elegí otra.".into());
                }
                self.mandar(&format!("/v1/text-to-speech/{voz}?output_format=mp3_44100_128"), &json!({ "text": texto, "model_id": MODELO_VOZ }))
            }
            Generar::Efecto { texto, segundos, bucle } => self.mandar(
                "/v1/sound-generation?output_format=mp3_44100_128",
                &json!({ "text": texto, "model_id": MODELO_EFECTO, "duration_seconds": segundos.map(|s| s.clamp(0.5, 30.0)), "loop": bucle }),
            ),
            Generar::Musica { texto, segundos, instrumental } => self.mandar(
                "/v1/music?output_format=mp3_44100_128",
                &json!({ "prompt": texto, "model_id": MODELO_MUSICA, "music_length_ms": (segundos.clamp(3.0, 600.0) * 1000.0).round() as u64, "force_instrumental": instrumental }),
            ),
        }
    }

    /// Genera y guarda en `sonidos/`. Lo que puede fallar de este lado se mira antes de gastar.
    pub fn generar(&self, proyecto: &Path, nombre: &str, g: &Generar) -> R<Hecho> {
        medios::ffmpeg()?;
        importar::hay_lugar(proyecto, 50 * 1024 * 1024)?;
        let (bytes, creditos) = self.audio(g)?;
        let corto = nombre_limpio(&nombre.chars().take(60).collect::<String>());
        Ok(Hecho { archivo: importar::guardar(proyecto, "sonidos", &format!("{corto}.mp3"), &bytes)?, creditos })
    }
}

fn voz(v: &Value, etiquetas: &Value) -> Voz {
    let e = |k: &str| texto(&etiquetas[k]).replace('_', " ");
    Voz {
        id: texto(&v["voice_id"]),
        nombre: texto(&v["name"]).trim().to_string(),
        descripcion: texto(&v["description"]),
        genero: e("gender"),
        edad: e("age"),
        acento: e("accent"),
        idioma: e("language"),
        muestra: v["preview_url"].as_str().filter(|u| u.starts_with("https://")).map(String::from),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encuentra_la_clave_como_el_control_center() {
        let c = |v: Value| clave_en(&v);
        assert_eq!(c(json!({ "apiKeys": [{ "name": "OpenAI", "key": "no" }, { "name": "ElevenLabs Api", "key": " si " }], "elevenLabsApiKey": "vieja" })).as_deref(), Some("si"));
        assert_eq!(c(json!({ "apiKeys": [{ "name": "OpenAI", "key": "no" }], "elevenLabsApiKey": "vieja" })).as_deref(), Some("vieja"));
        assert_eq!(c(json!({ "apiKeys": [], "elevenLabsApiKey": "" })), None);
        assert_eq!(c(json!({})), None);
    }

    #[test]
    fn los_errores_se_entienden_y_no_muestran_la_clave() {
        let e = Eleven::con("http://x", "sk_secreta");
        let d = |estado: u16, v: Value| e.explicar(estado, v.to_string().as_bytes());
        assert!(d(401, json!({ "detail": { "status": "quota_exceeded", "message": "…" } })).contains("créditos"));
        assert!(d(401, json!({ "detail": { "status": "missing_permissions" } })).contains("permiso"));
        assert!(d(401, json!({ "detail": { "status": "invalid_api_key" } })).contains("no aceptó la clave"));
        assert!(d(402, json!({ "detail": { "code": "paid_plan_required" } })).contains("plan"));
        assert_eq!(d(422, json!({ "detail": [{ "msg": "muy corto" }] })), "ElevenLabs no lo aceptó: muy corto");
        assert!(!d(400, json!({ "detail": { "message": "la clave sk_secreta no va" } })).contains("sk_secreta"));
        assert!(e.explicar(502, b"<html>").contains("de su lado"));
    }
}
