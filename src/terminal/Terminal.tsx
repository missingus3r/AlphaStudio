/** El panel de la terminal, con Claude Code abierto en la carpeta del proyecto. Sigue corriendo aunque se esconda. */
import { Channel, invoke } from "@tauri-apps/api/core";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal as XTerm } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { createEffect, createSignal, onSettled, Show, untrack } from "solid-js";
import { avisar, mostrarTerminal, queFallo } from "../estado";
import { arrastrar, BotonIcono } from "../ui";
import { terminalLista } from "./puente";

const TEMA = {
  background: "#1c1c1c", foreground: "#e0e0e0", cursor: "#ededed", cursorAccent: "#1c1c1c", selectionBackground: "#5a5a5a",
  black: "#262626", red: "#f0776a", green: "#7fc999", yellow: "#f0c95a", blue: "#6aa9f0", magenta: "#c79bf2", cyan: "#63c2c6", white: "#dadada",
  brightBlack: "#8a8a8a", brightRed: "#ff9488", brightGreen: "#9adbb0", brightYellow: "#f7d984", brightBlue: "#92c1f7", brightMagenta: "#d9b8f8", brightCyan: "#8ad8db", brightWhite: "#ffffff",
};
/** Se le avisa a Rust cada tanto cuánto se dibujó: si se atrasa, frena al programa. */
const CADA_BYTES = 128 * 1024;

export function Terminal(props: { visible: boolean }) {
  let caja!: HTMLDivElement;
  const [corre, setCorre] = createSignal(false);
  const [ultimo, setUltimo] = createSignal("");
  const [ancho, setAncho] = createSignal(Math.max(320, Number(localStorage.getItem("alphastudio.anchoTerminal")) || 520));
  let acomodar = () => {};
  let abrir: (claude: boolean) => Promise<void> = async () => {};
  let pegar = (_t: string) => {};

  createEffect(
    () => [props.visible, ancho()] as const,
    ([v]) => void (v && requestAnimationFrame(() => acomodar())),
  );

  onSettled(() =>
    untrack(() => {
      const term = new XTerm({ fontFamily: '"Cascadia Mono", Consolas, monospace', fontSize: 13, lineHeight: 1.15, scrollback: 8000, theme: TEMA, cursorBlink: true, allowProposedApi: true });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(caja);
      let id = 0;
      let muerto = false;
      let sinAvisar = 0;
      acomodar = () => {
        if (caja.clientWidth < 40 || caja.clientHeight < 20) return;
        fit.fit();
      };
      term.onResize(({ cols, rows }) => id && void invoke("terminal_medir", { id, cols, filas: rows }));
      term.onData((texto) => id && void invoke("terminal_escribir", { id, texto }).catch(() => undefined));
      term.attachCustomKeyEventHandler((e) => {
        if (e.type !== "keydown") return true;
        const t = e.key.toLowerCase();
        if (e.ctrlKey && !e.altKey && t === "c" && term.hasSelection()) {
          void navigator.clipboard.writeText(term.getSelection());
          term.clearSelection();
          return false;
        }
        // Ctrl+V lo pega el navegador (evento paste); xterm no tiene que mandar el carácter de control.
        if (e.ctrlKey && !e.altKey && t === "v") return false;
        // Mayús+Enter: renglón nuevo en Claude Code.
        if (e.shiftKey && e.key === "Enter") {
          e.preventDefault();
          if (id) void invoke("terminal_escribir", { id, texto: "\x1b\r" });
          return false;
        }
        return true;
      });
      abrir = async (claude) => {
        term.reset();
        acomodar();
        const datos = new Channel<ArrayBuffer>();
        let mio = 0;
        datos.onmessage = (b) => {
          const u = new Uint8Array(b);
          term.write(u, () => {
            sinAvisar += u.length;
            if (sinAvisar > CADA_BYTES && mio) {
              void invoke("terminal_recibido", { id: mio, bytes: sinAvisar });
              sinAvisar = 0;
            }
          });
        };
        const fin = new Channel<null>();
        fin.onmessage = () => {
          if (muerto || mio !== id) return;
          id = 0;
          setCorre(false);
        };
        sinAvisar = 0;
        try {
          id = mio = await invoke<number>("terminal_abrir", { claude, cols: term.cols, filas: term.rows, datos, fin });
          setCorre(true);
          term.focus();
        } catch (e) {
          avisar(queFallo(e), "mal");
        }
      };
      /** Espera a que Claude esté para recibir texto: si se pega antes, los renglones se mandarían uno por uno. */
      pegar = (texto) => {
        setUltimo(texto);
        const t0 = Date.now();
        const probar = () => {
          if (muerto) return;
          if (id && term.modes.bracketedPasteMode) {
            term.paste(texto);
            term.focus();
          } else if (Date.now() - t0 < 15_000) setTimeout(probar, 250);
          else {
            if (id) term.paste(texto.replace(/\s*\n\s*/g, " "));
            term.focus();
          }
        };
        if (!id) void abrir(true).then(probar);
        else probar();
      };
      const mira = new ResizeObserver(() => acomodar());
      mira.observe(caja);
      void document.fonts.ready.then(() => abrir(true)).then(() => !muerto && terminalLista((t) => pegar(t)));
      if (import.meta.env.DEV) Object.assign(window, { __term: term });
      return () => {
        muerto = true;
        terminalLista(null);
        mira.disconnect();
        term.dispose();
        void invoke("terminal_cerrar");
      };
    }),
  );

  return (
    <aside class="terminal" style={{ width: `${ancho()}px`, display: props.visible ? "" : "none" }} aria-label="Terminal">
      <div
        class="tirador"
        onPointerDown={(e) => {
          const antes = ancho();
          arrastrar(e, {
            mover: (dx) => setAncho(Math.min(window.innerWidth * 0.7, Math.max(320, antes - dx))),
            soltar: () => localStorage.setItem("alphastudio.anchoTerminal", String(Math.round(ancho()))),
          });
        }}
      />
      <header>
        <h2>Claude</h2>
        <Show when={ultimo() && corre()}>
          <button type="button" class="enlace" title="Por si Claude todavía no estaba listo y se perdió" onClick={() => pegar(ultimo())}>
            Volver a pegar el pedido
          </button>
        </Show>
        <span class="hueco" />
        <BotonIcono de="cerrar" nombre="Esconder la terminal (Ctrl+Ñ)" onClick={() => mostrarTerminal(false)} />
      </header>
      <div class="terminal-caja" ref={(el) => (caja = el)} />
      <Show when={!corre()}>
        <footer>
          <span>La terminal está cerrada.</span>
          <button type="button" class="b" onClick={() => abrir(false)}>
            Abrir sin Claude
          </button>
          <button type="button" class="b principal" onClick={() => abrir(true)}>
            Abrir Claude
          </button>
        </footer>
      </Show>
    </aside>
  );
}
