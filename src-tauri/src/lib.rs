pub mod batcher;
pub mod comandos;
pub mod eleven;
pub mod entorno;
pub mod entrada;
pub mod exportar;
pub mod importar;
pub mod medios;
pub mod protocolo;
pub mod proyecto;
pub mod terminal;
pub mod updates;

use protocolo::Carpetas;
use std::sync::Arc;
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
use terminal::Terminal;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Carpetas::default())
        .manage(comandos::Estado::default())
        .manage(Arc::new(Terminal::default()))
        .register_asynchronous_uri_scheme_protocol("medio", |ctx, pedido, r| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || r.respond(protocolo::responder(&app.state::<Carpetas>(), &pedido)));
        })
        .invoke_handler(tauri::generate_handler![
            comandos::app_info,
            comandos::ffmpeg_info,
            comandos::proyectos,
            comandos::carpeta_comun,
            comandos::proyecto_crear,
            comandos::proyecto_abrir,
            comandos::proyecto_cerrar,
            comandos::proyecto_guardar,
            comandos::proyecto_olvidar,
            comandos::respaldos,
            comandos::respaldo_leer,
            comandos::sin_uso,
            comandos::limpiar_sin_uso,
            comandos::desplegar,
            comandos::importar,
            comandos::derivar,
            comandos::texto_leer,
            comandos::texto_escribir,
            comandos::guardar_como,
            comandos::mostrar,
            comandos::abrir_afuera,
            comandos::entrada_lista,
            comandos::entrada_tomar,
            comandos::entrada_cerrar,
            comandos::eleven_cuenta,
            comandos::eleven_voces,
            comandos::eleven_disenar,
            comandos::eleven_guardar_voz,
            comandos::eleven_generar,
            comandos::exportar,
            comandos::exportar_cancelar,
            comandos::terminal_abrir,
            comandos::terminal_escribir,
            comandos::terminal_medir,
            comandos::terminal_recibido,
            comandos::terminal_cerrar,
            comandos::windows_build,
            updates::update_status,
            updates::update_retry,
            updates::update_open_log
        ])
        .setup(|app| {
            let args: Vec<String> = std::env::args().collect();
            let mut v = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("AlphaStudio")
                .inner_size(1440.0, 900.0)
                .min_inner_size(960.0, 620.0)
                .center()
                .decorations(false)
                .background_color(tauri::window::Color(0x26, 0x26, 0x26, 0xFF));
            // `--cdp-port N`: depuración remota de WebView2, para capturas y pruebas.
            if let Some(puerto) = args.iter().position(|a| a == "--cdp-port").and_then(|i| args.get(i + 1)).and_then(|v| v.parse::<u16>().ok()) {
                v = v.additional_browser_args(&format!("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={puerto}"));
            }
            v.build()?;
            // app-versions: unos segundos después, ¿hay una versión nueva a la que actualizar?
            comandos::iniciar(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error al abrir AlphaStudio")
        .run(|app, e| {
            if let RunEvent::Exit = e {
                app.state::<Arc<Terminal>>().cerrar();
            }
        });
}
