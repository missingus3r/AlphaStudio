/** La barra de la ventana: volver a los proyectos, el episodio, las pantallas y la terminal. */
import { getCurrentWindow } from "@tauri-apps/api/window";
import { For, Show } from "solid-js";
import { Episodios } from "./vistas/Episodios";
import { Ajustes } from "./vistas/Ajustes";
import { abierto, avisar, cerrarProyecto, deshacer, episodio, mostrarTerminal, proyecto, puedeDeshacer, puedeRehacer, queFallo, rehacer, setEpisodio, setVista, terminalAbierta, vista, type Vista } from "./estado";
import { nombreEpisodio } from "./nucleo/modelo";
import { abrirDialogo, BotonIcono, Icono, Menu } from "./ui";

/** Tres tiras de material y el cabezal: lo mismo que el ícono de la app. */
export function Logo() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <rect x="2" y="4" width="12" height="4.2" rx="1" fill="#F0876A" />
      <rect x="6" y="9.9" width="16" height="4.2" rx="1" fill="#6AA9F0" />
      <rect x="4" y="15.8" width="11" height="4.2" rx="1" fill="#F0C95A" />
      <rect x="16.2" y="2" width="1.8" height="20" rx=".9" fill="#FF4D3D" />
    </svg>
  );
}

const VISTAS: { v: Vista; nombre: string }[] = [
  { v: "biblioteca", nombre: "Biblioteca" },
  { v: "dialogos", nombre: "Diálogos" },
  { v: "mapa", nombre: "Mapa" },
  { v: "editor", nombre: "Editor" },
];

export function Barra() {
  const win = getCurrentWindow();
  return (
    <header class="titlebar" data-tauri-drag-region>
      <Show
        when={abierto()}
        fallback={
          <span class="brand" data-tauri-drag-region>
            <Logo />
            AlphaStudio
          </span>
        }
      >
        <button type="button" class="volver" title="Volver a los proyectos" onClick={() => void cerrarProyecto().catch((e) => avisar(queFallo(e), "mal"))}>
          <Logo />
          <Icono de="atras" t={14} />
        </button>
        <span class="obra-nombre" data-tauri-drag-region>
          {proyecto().nombre}
        </span>
        <Show when={proyecto().tipo === "serie"}>
          <Menu
            nombre="Cambiar de episodio"
            class="episodios"
            boton={() => (
              <>
                {nombreEpisodio(proyecto(), episodio())}
                <Icono de="abajo" t={14} />
              </>
            )}
          >
            <For each={proyecto().temporadas} keyed={(t) => t.id}>
              {(t) => (
                <>
                  <Show when={proyecto().temporadas.length > 1}>
                    <p>{t().nombre}</p>
                  </Show>
                  <For each={t().episodios} keyed={(e) => e.id}>
                    {(e) => (
                      <button type="button" role="menuitem" class={{ activo: e().id === episodio() }} onClick={() => setEpisodio(e().id)}>
                        {nombreEpisodio(proyecto(), e().id)}
                      </button>
                    )}
                  </For>
                </>
              )}
            </For>
            <hr />
            <button type="button" role="menuitem" onClick={() => abrirDialogo(() => <Episodios />)}>
              Temporadas y episodios
            </button>
          </Menu>
        </Show>
        <nav class="vistas" aria-label="Pantallas">
          <For each={VISTAS}>
            {(x) => (
              <button type="button" class={{ activo: vista() === x.v }} aria-current={vista() === x.v ? "page" : undefined} onClick={() => setVista(x.v)}>
                {x.nombre}
              </button>
            )}
          </For>
        </nav>
      </Show>
      <span class="hueco" data-tauri-drag-region />
      <Show when={abierto()}>
        <BotonIcono de="deshacer" nombre="Deshacer (Ctrl+Z)" apagado={!puedeDeshacer()} onClick={deshacer} />
        <BotonIcono de="rehacer" nombre="Rehacer (Ctrl+Y)" apagado={!puedeRehacer()} onClick={rehacer} />
        <BotonIcono de="ajustes" nombre="Ajustes del proyecto" onClick={() => abrirDialogo(() => <Ajustes />)} />
        <button type="button" class={["b", "boton-terminal", { activo: terminalAbierta() }]} title="Mostrar o esconder la terminal (Ctrl+Ñ)" onClick={() => mostrarTerminal(!terminalAbierta())}>
          <Icono de="terminal" /> Claude
        </button>
      </Show>
      <span class="winbtns">
        <button type="button" class="winbtn" title="Minimizar" aria-label="Minimizar" onClick={() => void win.minimize()}>
          <svg viewBox="0 0 10 10" width="10" height="10"><path d="M0 5h10" /></svg>
        </button>
        <button type="button" class="winbtn" title="Maximizar" aria-label="Maximizar" onClick={() => void win.toggleMaximize()}>
          <svg viewBox="0 0 10 10" width="10" height="10"><path d="M.5.5h9v9h-9z" /></svg>
        </button>
        <button type="button" class="winbtn close" title="Cerrar" aria-label="Cerrar" onClick={() => void win.close()}>
          <svg viewBox="0 0 10 10" width="10" height="10"><path d="M0 0l10 10M10 0L0 10" /></svg>
        </button>
      </span>
    </header>
  );
}
