import { getCurrentWindow } from "@tauri-apps/api/window";
import { render } from "@solidjs/web";
import { createEffect, Match, onSettled, Show, Switch, untrack } from "solid-js";
import { escucharEntrada, revisarEntrada } from "./acciones";
import { Barra } from "./Barra";
import { Editor } from "./editor/Editor";
import { exportando } from "./editor/Exportar";
import { generando } from "./eleven";
import { abierto, contarPronto, deshacer, elegido, episodio, guardarYa, mostrarTerminal, proyecto, rehacer, setVista, sinGuardar, terminalAbierta, vista, type Vista } from "./estado";
import { Footer } from "./Footer";
import { Soltar } from "./Soltar";
import { Terminal } from "./terminal/Terminal";
import { Avisos, Dialogos as Pila, hayDialogo, preguntar } from "./ui";
import { UpdateNotice } from "./UpdateNotice";
import { Biblioteca } from "./vistas/Biblioteca";
import { Dialogos } from "./vistas/Dialogos";
import { Inicio } from "./vistas/Inicio";
import { Mapa } from "./vistas/Mapa";
import "./estilos/base.css";
import "./estilos/vistas.css";
import "./estilos/editor.css";
import "./estilos/suite.css";

function App() {
  // Abrir un proyecto (o sumar algo mientras estaba cerrado) también revisa lo que haya quedado en entrada/.
  createEffect(
    () => abierto() && proyecto().id,
    (id) => void (id && setTimeout(() => void revisarEntrada(), 300)),
  );
  // Claude tiene que saber qué se está mirando.
  createEffect(
    () => (abierto() ? [episodio(), elegido()] : null),
    (x) => void (x && contarPronto()),
  );
  onSettled(() => {
    const tecla = (e: KeyboardEvent) =>
      untrack(() => {
        if (!abierto() || !e.ctrlKey || e.altKey) return;
        const t = e.key.toLowerCase();
        if (t === "ñ" || e.code === "Backquote" || e.code === "Semicolon") {
          e.preventDefault();
          return mostrarTerminal(!terminalAbierta());
        }
        if ((e.target as HTMLElement).closest(".terminal")) return;
        const n = ["1", "2", "3", "4"].indexOf(t);
        if (n >= 0) {
          e.preventDefault();
          return void setVista((["biblioteca", "dialogos", "mapa", "editor"] as Vista[])[n]);
        }
        if (t === "s") {
          e.preventDefault();
          return void guardarYa();
        }
        // En los campos también: lo que se escribe ya quedó en el historial del proyecto.
        if (hayDialogo() && !(e.target as HTMLElement).closest("input, textarea")) return;
        if (t === "z" && !e.shiftKey) {
          e.preventDefault();
          deshacer();
        } else if (t === "y" || (t === "z" && e.shiftKey)) {
          e.preventDefault();
          rehacer();
        }
      });
    window.addEventListener("keydown", tecla);
    const menu = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest("input, textarea, pre")) e.preventDefault();
    };
    window.addEventListener("contextmenu", menu);
    const entrada = escucharEntrada();
    const cierre = getCurrentWindow().onCloseRequested(async (e) => {
      if (exportando() && !(await preguntar({ titulo: "Se está exportando", texto: "Si cerrás ahora, la exportación se corta y no queda ningún archivo.", si: "Cerrar igual", no: "Seguir exportando" }))) return e.preventDefault();
      if (generando() && !(await preguntar({ titulo: "Se está generando un audio", texto: "Si cerrás ahora se pierde, y los créditos se gastan igual.", si: "Cerrar igual", no: "Esperar" }))) return e.preventDefault();
      await guardarYa();
      if (sinGuardar() && !(await preguntar({ titulo: "Hay cambios sin guardar", texto: "No se pudo escribir en la carpeta del proyecto. Si cerrás ahora se pierden los últimos cambios.", si: "Cerrar igual", no: "Volver" }))) e.preventDefault();
    });
    return () => {
      window.removeEventListener("keydown", tecla);
      window.removeEventListener("contextmenu", menu);
      void entrada.then((f) => f());
      void cierre.then((f) => f());
    };
  });
  return (
    <>
      <Barra />
      <main class="cuerpo-app">
        <Show when={abierto()} fallback={<Inicio />}>
          <div class="pantalla">
            <Switch>
              <Match when={vista() === "biblioteca"}>
                <Biblioteca />
              </Match>
              <Match when={vista() === "dialogos"}>
                <Dialogos />
              </Match>
              <Match when={vista() === "mapa"}>
                <Mapa />
              </Match>
              <Match when={vista() === "editor"}>
                <Editor />
              </Match>
            </Switch>
          </div>
          <PanelTerminal />
        </Show>
      </main>
      <Footer />
      <Soltar />
      <Pila />
      <UpdateNotice />
      <Avisos />
    </>
  );
}

/** La terminal arranca la primera vez que se muestra y después sigue viva aunque se esconda. */
function PanelTerminal() {
  let abrio = false;
  const montar = () => (abrio ||= terminalAbierta());
  return (
    <Show when={montar()}>
      <Terminal visible={terminalAbierta()} />
    </Show>
  );
}

render(() => <App />, document.getElementById("root")!);
