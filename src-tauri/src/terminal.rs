//! La terminal integrada: una sesión de ConPTY por vez, con `claude` ya abierto en la carpeta del proyecto. Es la de
//! AlphaTerm en chico: un hilo lee, otro junta y manda (ver `batcher`) y otro espera a que termine el programa.

use crate::batcher::{self, BatchConfig, Flow};
use crate::entorno;
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::mpsc::sync_channel;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

struct Sesion {
    id: u32,
    escritor: Mutex<Box<dyn Write + Send>>,
    maestro: Mutex<Option<Box<dyn MasterPty + Send>>>,
    corta: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    flujo: Arc<Flow>,
}

#[derive(Default)]
pub struct Terminal {
    sesion: Mutex<Option<Arc<Sesion>>>,
    ultimo: std::sync::atomic::AtomicU32,
}

fn medida(cols: u16, filas: u16) -> PtySize {
    PtySize { cols: cols.max(2), rows: filas.max(1), pixel_width: 0, pixel_height: 0 }
}

/// Qué se abre. El PATH se rearma desde el registro: lo abierto con doble clic puede no traer el del usuario.
fn orden(claude: bool) -> CommandBuilder {
    if cfg!(windows) {
        let mut c = CommandBuilder::new("powershell.exe");
        let path = "$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')";
        let abrir = "if (Get-Command claude -ErrorAction SilentlyContinue) { claude } else { Write-Host 'No encuentro Claude Code en esta PC. Se instala con: npm install -g @anthropic-ai/claude-code' }";
        c.args(["-NoLogo", "-NoExit", "-ExecutionPolicy", "Bypass", "-Command", &if claude { format!("{path}; {abrir}") } else { path.to_string() }]);
        c
    } else {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".into());
        let mut c = CommandBuilder::new(&shell);
        if claude {
            c.args(["-l", "-i", "-c", &format!("claude; exec {shell} -l")]);
        } else {
            c.arg("-l");
        }
        c
    }
}

impl Terminal {
    /// Abre una sesión (cierra la que hubiera). `al_salir` se llama una vez, después de lo último que escribió.
    pub fn abrir(self: &Arc<Self>, carpeta: &Path, claude: bool, cols: u16, filas: u16, mut datos: impl FnMut(Vec<u8>) -> bool + Send + 'static, al_salir: impl FnOnce() + Send + 'static) -> Result<u32, String> {
        self.cerrar();
        let par = native_pty_system().openpty(medida(cols, filas)).map_err(|e| e.to_string())?;
        let mut c = orden(claude);
        for n in entorno::to_remove(std::env::vars_os().filter_map(|(k, _)| k.into_string().ok()), &entorno::persistent_names()) {
            c.env_remove(n);
        }
        c.cwd(carpeta);
        c.env("TERM", "xterm-256color");
        c.env("COLORTERM", "truecolor");
        c.env("TERM_PROGRAM", "AlphaStudio");
        let mut hijo = par.slave.spawn_command(c).map_err(|e| format!("No se pudo abrir la terminal: {e}"))?;
        drop(par.slave);
        let mut lector = par.master.try_clone_reader().map_err(|e| e.to_string())?;
        let escritor = par.master.take_writer().map_err(|e| e.to_string())?;
        let flujo = Arc::new(Flow::new(2 * 1024 * 1024, 512 * 1024));
        let id = self.ultimo.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
        let s = Arc::new(Sesion { id, escritor: Mutex::new(escritor), maestro: Mutex::new(Some(par.master)), corta: Mutex::new(hijo.clone_killer()), flujo: flujo.clone() });
        *self.sesion.lock().unwrap() = Some(s.clone());

        let (tx, rx) = sync_channel::<Vec<u8>>(32);
        thread::spawn(move || {
            let mut b = vec![0u8; 64 * 1024];
            while let Ok(n) = lector.read(&mut b) {
                if n == 0 || tx.send(b[..n].to_vec()).is_err() {
                    break;
                }
            }
        });
        thread::spawn(move || {
            let _ = hijo.wait();
            // Un margen para que ConPTY entregue lo último; sin soltar el maestro, el lector no se entera de que terminó.
            thread::sleep(Duration::from_millis(60));
            s.maestro.lock().unwrap().take();
        });
        let yo = self.clone();
        thread::spawn(move || {
            batcher::run(rx, BatchConfig::default(), &flujo, &mut datos);
            flujo.close();
            let mut a = yo.sesion.lock().unwrap();
            if a.as_ref().is_some_and(|s| s.id == id) {
                *a = None;
            }
            drop(a);
            al_salir();
        });
        Ok(id)
    }

    fn actual(&self, id: u32) -> Option<Arc<Sesion>> {
        self.sesion.lock().unwrap().clone().filter(|s| s.id == id)
    }

    pub fn escribir(&self, id: u32, texto: &str) -> Result<(), String> {
        let s = self.actual(id).ok_or("La terminal está cerrada")?;
        let mut w = s.escritor.lock().unwrap();
        w.write_all(texto.as_bytes()).and_then(|_| w.flush()).map_err(|e| e.to_string())
    }

    pub fn medir(&self, id: u32, cols: u16, filas: u16) {
        if let Some(s) = self.actual(id) {
            if let Some(m) = s.maestro.lock().unwrap().as_ref() {
                let _ = m.resize(medida(cols, filas));
            }
        }
    }

    /// La interfaz ya dibujó tantos bytes.
    pub fn recibido(&self, id: u32, bytes: u64) {
        if let Some(s) = self.actual(id) {
            s.flujo.ack(bytes);
        }
    }

    pub fn cerrar(&self) {
        if let Some(s) = self.sesion.lock().unwrap().take() {
            s.flujo.close();
            let _ = s.corta.lock().unwrap().kill();
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::sync::mpsc::channel;
    use std::time::Instant;

    #[test]
    fn abre_en_la_carpeta_contesta_y_se_cierra() {
        let t = tempfile::tempdir().unwrap();
        let dir = t.path().join("Obra ñ");
        std::fs::create_dir(&dir).unwrap();
        let term = Arc::new(Terminal::default());
        let (tx, rx) = channel::<Vec<u8>>();
        let (fin_tx, fin_rx) = channel();
        let id = term.abrir(&dir, false, 120, 30, move |b| tx.send(b).is_ok(), move || fin_tx.send(()).unwrap()).unwrap();
        let mut todo = String::new();
        let mut hasta = |term: &Terminal, que: &str| {
            let t0 = Instant::now();
            while !todo.contains(que) {
                assert!(t0.elapsed() < Duration::from_secs(20), "esperaba {que}: {todo}");
                if let Ok(b) = rx.recv_timeout(Duration::from_millis(200)) {
                    term.recibido(id, b.len() as u64);
                    todo.push_str(&String::from_utf8_lossy(&b));
                    // ConPTY pregunta dónde está el cursor y espera la respuesta.
                    if String::from_utf8_lossy(&b).contains("\x1b[6n") {
                        term.escribir(id, "\x1b[1;1R").unwrap();
                    }
                }
            }
        };
        hasta(&term, "Obra ñ>");
        term.medir(id, 100, 20);
        term.escribir(id, "echo ('ho' + 'la')\r").unwrap();
        hasta(&term, "hola");
        term.cerrar();
        fin_rx.recv_timeout(Duration::from_secs(10)).expect("avisa que terminó");
        assert!(term.escribir(id, "x").is_err());
    }
}
