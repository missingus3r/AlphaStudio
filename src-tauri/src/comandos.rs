//! Lo que la interfaz le puede pedir a Rust. Lo que toca disco o espera a FFmpeg corre en otro hilo.

use crate::eleven::{self, Eleven};
use crate::exportar::{self, Pedido};
use crate::importar::{self, Importado};
use crate::medios::{self, Datos, Derivados};
use crate::protocolo::Carpetas;
use crate::proyecto::{self, Abierto, Respaldo, Resumen, R};
use crate::terminal::Terminal;
use crate::{entrada, updates};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, Manager, State};

/// El proyecto abierto en esta ventana: su traba (para que otra ventana no lo pise) y la vigilancia de `entrada/`.
struct EnUso {
    carpeta: PathBuf,
    _traba: File,
    _vigia: Option<entrada::Vigia>,
}

#[derive(Default)]
pub struct Estado {
    en_uso: Mutex<Option<EnUso>>,
    exportando: AtomicBool,
    cancelar: Arc<AtomicBool>,
}

async fn aparte<T: Send + 'static>(f: impl FnOnce() -> R<T> + Send + 'static) -> R<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

fn lista(app: &AppHandle) -> R<PathBuf> {
    // ALPHASTUDIO_DATOS: otra carpeta de datos, para pruebas.
    let dir = match std::env::var_os("ALPHASTUDIO_DATOS") {
        Some(d) => PathBuf::from(d),
        None => app.path().app_local_data_dir().map_err(|e| e.to_string())?,
    };
    Ok(dir.join("proyectos.json"))
}

#[derive(Serialize)]
pub struct AppInfo {
    version: &'static str,
    commit: &'static str,
    built: u64,
    exe: String,
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        commit: env!("ALPHASTUDIO_COMMIT"),
        built: env!("ALPHASTUDIO_BUILT").parse().unwrap_or(0),
        exe: std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default(),
    }
}

/// Versión de FFmpeg, o por qué no hay.
#[tauri::command]
pub async fn ffmpeg_info() -> R<String> {
    aparte(|| medios::ffmpeg().map(|f| f.version.clone())).await
}

// ---------- Proyectos ----------

#[tauri::command]
pub async fn proyectos(app: AppHandle) -> R<Vec<Resumen>> {
    let archivo = lista(&app)?;
    let r = aparte(move || Ok(proyecto::leer_lista(&archivo).iter().map(proyecto::resumir).collect::<Vec<_>>())).await?;
    let carpetas = app.state::<Carpetas>();
    for x in r.iter().filter(|x| x.esta) {
        carpetas.anotar(&x.id, PathBuf::from(&x.ruta));
    }
    Ok(r)
}

/// Dónde se crean los proyectos si no se elige otra cosa: Videos\AlphaStudio.
#[tauri::command]
pub fn carpeta_comun(app: AppHandle) -> String {
    let base = app.path().video_dir().or_else(|_| app.path().home_dir()).unwrap_or_default();
    base.join("AlphaStudio").display().to_string()
}

#[tauri::command]
pub async fn proyecto_crear(donde: String, nombre: String, datos: String) -> R<String> {
    aparte(move || proyecto::crear(Path::new(&donde), &nombre, &datos).map(|p| p.display().to_string())).await
}

#[tauri::command]
pub async fn proyecto_abrir(app: AppHandle, ruta: String) -> R<Abierto> {
    let archivo = lista(&app)?;
    // Se puede elegir la carpeta o el proyecto.json de adentro.
    let mut carpeta = PathBuf::from(&ruta);
    if carpeta.file_name().is_some_and(|n| n == proyecto::ARCHIVO) {
        carpeta.pop();
    }
    app.state::<Estado>().en_uso.lock().unwrap().take();
    let c = carpeta.clone();
    let (abierto, traba) = aparte(move || {
        let a = proyecto::abrir(&c)?;
        let traba = File::options().create(true).truncate(false).write(true).open(proyecto::oculta(&c, "abierto.lock")).map_err(|e| format!("No se puede escribir en la carpeta del proyecto: {e}"))?;
        traba.try_lock().map_err(|_| "Este proyecto ya está abierto en otra ventana de AlphaStudio.".to_string())?;
        proyecto::anotar(&archivo, &c)?;
        Ok((a, traba))
    })
    .await?;
    app.state::<Carpetas>().anotar(abierto.datos["id"].as_str().unwrap_or_default(), carpeta.clone());
    let h = app.clone();
    let vigia = entrada::vigilar(&carpeta, move || {
        let _ = h.emit("entrada:cambio", ());
    })
    .map_err(|e| eprintln!("No se puede vigilar entrada/: {e}"))
    .ok();
    *app.state::<Estado>().en_uso.lock().unwrap() = Some(EnUso { carpeta, _traba: traba, _vigia: vigia });
    Ok(abierto)
}

#[tauri::command]
pub fn proyecto_cerrar(estado: State<Estado>, terminal: State<Arc<Terminal>>) {
    estado.en_uso.lock().unwrap().take();
    terminal.cerrar();
}

/// La carpeta del proyecto abierto. Todo lo que escribe pasa por acá: solo se toca ese proyecto.
fn abierta(app: &AppHandle) -> R<PathBuf> {
    app.state::<Estado>().en_uso.lock().unwrap().as_ref().map(|e| e.carpeta.clone()).ok_or_else(|| "No hay un proyecto abierto.".into())
}

#[tauri::command]
pub async fn proyecto_guardar(app: AppHandle, datos: String) -> R<()> {
    let c = abierta(&app)?;
    aparte(move || proyecto::guardar(&c, &datos)).await
}

#[tauri::command]
pub async fn proyecto_olvidar(app: AppHandle, ruta: String) -> R<()> {
    let archivo = lista(&app)?;
    aparte(move || proyecto::olvidar(&archivo, &ruta)).await
}

#[tauri::command]
pub async fn respaldos(app: AppHandle) -> R<Vec<Respaldo>> {
    let c = abierta(&app)?;
    aparte(move || Ok(proyecto::respaldos(&c))).await
}

#[tauri::command]
pub async fn respaldo_leer(app: AppHandle, nombre: String) -> R<Value> {
    let c = abierta(&app)?;
    aparte(move || proyecto::leer_respaldo(&c, &nombre)).await
}

#[derive(Serialize)]
pub struct SinUso {
    ruta: String,
    bytes: u64,
}

#[tauri::command]
pub async fn sin_uso(app: AppHandle, usadas: Vec<String>) -> R<Vec<SinUso>> {
    let c = abierta(&app)?;
    aparte(move || Ok(proyecto::sin_uso(&c, &usadas).into_iter().map(|(r, bytes)| SinUso { ruta: r.strip_prefix(&c).unwrap_or(&r).display().to_string().replace('\\', "/"), bytes }).collect())).await
}

/// Manda a la papelera los archivos que el proyecto no usa. Se vuelven a revisar acá: lo que se usa no se toca.
#[tauri::command]
pub async fn limpiar_sin_uso(app: AppHandle, usadas: Vec<String>) -> R<usize> {
    let c = abierta(&app)?;
    aparte(move || {
        let v: Vec<PathBuf> = proyecto::sin_uso(&c, &usadas).into_iter().map(|x| x.0).collect();
        trash::delete_all(&v).map_err(|e| format!("No se pudo mandar a la papelera: {e}"))?;
        Ok(v.len())
    })
    .await
}

// ---------- Archivos ----------

#[derive(Serialize)]
pub struct Suelto {
    ruta: String,
    nombre: String,
    /// "imagen", "video", "audio" u "otro", por la extensión.
    tipo: &'static str,
}

/// Lo que se soltó sobre la ventana, con las carpetas ya abiertas (un nivel).
#[tauri::command]
pub async fn desplegar(rutas: Vec<String>) -> R<Vec<Suelto>> {
    aparte(move || {
        let mut v = Vec::new();
        for r in rutas {
            let p = PathBuf::from(&r);
            if p.is_dir() {
                let mut hijos: Vec<PathBuf> = std::fs::read_dir(&p).map_err(|e| e.to_string())?.flatten().map(|e| e.path()).filter(|p| p.is_file() && medios::tipo_por_nombre(p) != "otro").collect();
                hijos.sort();
                v.extend(hijos);
            } else {
                v.push(p);
            }
        }
        Ok(v.into_iter().map(|p| Suelto { nombre: p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), tipo: medios::tipo_por_nombre(&p), ruta: p.display().to_string() }).collect())
    })
    .await
}

#[tauri::command]
pub async fn importar(app: AppHandle, origen: String, carpeta: String) -> R<Importado> {
    let c = abierta(&app)?;
    aparte(move || importar::copiar(&c, Path::new(&origen), &carpeta)).await
}

#[derive(Deserialize)]
pub struct ParaDerivar {
    id: String,
    ruta: String,
    tipo: String,
    duracion: f64,
    ancho: u32,
    alto: u32,
    audio: bool,
    liviano: bool,
}

#[tauri::command]
pub async fn derivar(app: AppHandle, archivo: ParaDerivar) -> R<Derivados> {
    let c = abierta(&app)?;
    aparte(move || {
        let a = archivo;
        let tipo = match a.tipo.as_str() {
            "imagen" => "imagen",
            "audio" => "audio",
            _ => "video",
        };
        medios::derivar(&c, &a.id, &a.ruta, &Datos { tipo, duracion: a.duracion, ancho: a.ancho, alto: a.alto, audio: a.audio, liviano: a.liviano })
    })
    .await
}

/// Lo que se le escribe a Claude: sus instrucciones y dónde está parada la persona.
#[tauri::command]
pub async fn texto_leer(app: AppHandle, cual: String) -> R<String> {
    let r = permitida(&abierta(&app)?, &cual)?;
    aparte(move || Ok(std::fs::read_to_string(r).unwrap_or_default())).await
}
#[tauri::command]
pub async fn texto_escribir(app: AppHandle, cual: String, texto: String) -> R<()> {
    let r = permitida(&abierta(&app)?, &cual)?;
    aparte(move || proyecto::escribir(&r, &texto)).await
}
fn permitida(c: &Path, cual: &str) -> R<PathBuf> {
    match cual {
        "instrucciones" => Ok(c.join("CLAUDE.md")),
        "contexto" => Ok(proyecto::oculta(c, "contexto.json")),
        _ => Err("Archivo no permitido".into()),
    }
}

/// Un texto (el guion) en el lugar que se eligió en «Guardar como».
#[tauri::command]
pub async fn guardar_como(destino: String, texto: String) -> R<()> {
    aparte(move || proyecto::escribir(Path::new(&destino), &texto)).await
}

#[tauri::command]
pub fn mostrar(ruta: String) -> R<()> {
    tauri_plugin_opener::reveal_item_in_dir(&ruta).map_err(|e| e.to_string())
}

/// Abre un archivo del proyecto (o lo exportado) con el programa de siempre. Solo medios: nada que se ejecute.
#[tauri::command]
pub fn abrir_afuera(ruta: String) -> R<()> {
    if medios::tipo_por_nombre(Path::new(&ruta)) == "otro" {
        return Err("Solo se pueden abrir imágenes, videos y audios.".into());
    }
    tauri_plugin_opener::open_path(&ruta, None::<&str>).map_err(|e| e.to_string())
}

// ---------- entrada/ ----------

#[tauri::command]
pub async fn entrada_lista(app: AppHandle) -> R<Vec<entrada::Entrante>> {
    let c = abierta(&app)?;
    aparte(move || Ok(entrada::lista(&c))).await
}
#[tauri::command]
pub async fn entrada_tomar(app: AppHandle, cuales: Vec<entrada::Tomar>) -> R<Vec<Importado>> {
    let c = abierta(&app)?;
    aparte(move || entrada::tomar(&c, &cuales)).await
}
#[tauri::command]
pub async fn entrada_cerrar(app: AppHandle, nombre: String, resultado: String) -> R<()> {
    let c = abierta(&app)?;
    aparte(move || entrada::cerrar(&c, &nombre, &resultado)).await
}

// ---------- ElevenLabs ----------

async fn con_eleven<T: Send + 'static>(app: &AppHandle, f: impl FnOnce(Eleven) -> R<T> + Send + 'static) -> R<T> {
    let escritorio = app.path().desktop_dir().ok();
    aparte(move || f(Eleven::nuevo(escritorio.as_deref())?)).await
}
#[tauri::command]
pub async fn eleven_cuenta(app: AppHandle) -> R<eleven::Cuenta> {
    con_eleven(&app, |e| e.cuenta()).await
}
/// Las voces de la cuenta o, con `catalogo`, las públicas que cumplan la búsqueda.
#[tauri::command]
pub async fn eleven_voces(app: AppHandle, catalogo: Option<eleven::Busca>) -> R<eleven::Voces> {
    con_eleven(&app, move |e| match catalogo {
        Some(b) => e.catalogo(&b),
        None => e.mias(),
    })
    .await
}
#[tauri::command]
pub async fn eleven_disenar(app: AppHandle, descripcion: String, texto: Option<String>) -> R<Vec<eleven::Ensayo>> {
    con_eleven(&app, move |e| e.disenar(&descripcion, texto.as_deref())).await
}
#[tauri::command]
pub async fn eleven_guardar_voz(app: AppHandle, nombre: String, descripcion: String, id: String) -> R<eleven::Voz> {
    con_eleven(&app, move |e| e.guardar_voz(&nombre, &descripcion, &id)).await
}
#[tauri::command]
pub async fn eleven_generar(app: AppHandle, nombre: String, pedido: eleven::Generar) -> R<eleven::Hecho> {
    let c = abierta(&app)?;
    con_eleven(&app, move |e| e.generar(&c, &nombre, &pedido)).await
}

// ---------- Exportar ----------

#[tauri::command]
pub async fn exportar(app: AppHandle, pedido: Pedido) -> R<()> {
    let c = abierta(&app)?;
    let e = app.state::<Estado>();
    if e.exportando.swap(true, Ordering::SeqCst) {
        return Err("Ya se está exportando.".into());
    }
    e.cancelar.store(false, Ordering::SeqCst);
    let cancelar = e.cancelar.clone();
    let h = app.clone();
    let r = aparte(move || {
        let mut ultimo = Instant::now() - Duration::from_secs(1);
        exportar::exportar(&c, &pedido, &cancelar, &mut |x| {
            if ultimo.elapsed() > Duration::from_millis(150) || x >= 1.0 {
                ultimo = Instant::now();
                let _ = h.emit("exportar:avance", x);
            }
        })
    })
    .await;
    e.exportando.store(false, Ordering::SeqCst);
    r
}

#[tauri::command]
pub fn exportar_cancelar(estado: State<Estado>) {
    estado.cancelar.store(true, Ordering::SeqCst);
}

// ---------- Terminal ----------

#[tauri::command]
pub fn terminal_abrir(app: AppHandle, claude: bool, cols: u16, filas: u16, datos: Channel<InvokeResponseBody>, fin: Channel<()>) -> R<u32> {
    let c = abierta(&app)?;
    // La ruta de verdad, con sus mayúsculas: Claude Code guarda sus permisos por carpeta y las distingue.
    let c = c.canonicalize().map(|p| PathBuf::from(p.to_string_lossy().trim_start_matches(r"\\?\"))).unwrap_or(c);
    app.state::<Arc<Terminal>>().inner().abrir(
        &c,
        claude,
        cols,
        filas,
        move |b| datos.send(InvokeResponseBody::Raw(b)).is_ok(),
        move || {
            let _ = fin.send(());
        },
    )
}
#[tauri::command]
pub fn terminal_escribir(terminal: State<Arc<Terminal>>, id: u32, texto: String) -> R<()> {
    terminal.escribir(id, &texto)
}
#[tauri::command]
pub fn terminal_medir(terminal: State<Arc<Terminal>>, id: u32, cols: u16, filas: u16) {
    terminal.medir(id, cols, filas);
}
#[tauri::command]
pub fn terminal_recibido(terminal: State<Arc<Terminal>>, id: u32, bytes: u64) {
    terminal.recibido(id, bytes);
}
#[tauri::command]
pub fn terminal_cerrar(terminal: State<Arc<Terminal>>) {
    terminal.cerrar();
}
/// Número de compilación de Windows: xterm.js lo usa para llevarse bien con ConPTY.
#[tauri::command]
pub fn windows_build() -> u32 {
    if cfg!(windows) {
        sysinfo::System::kernel_version().ok().and_then(|v| v.parse().ok()).unwrap_or(0)
    } else {
        0
    }
}

pub fn iniciar(app: &AppHandle) {
    updates::start(app.clone());
}
