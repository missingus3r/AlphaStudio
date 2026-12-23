/** Al arrastrar archivos desde Windows, la ventana se parte en franjas: una por clase de material. */
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { createSignal, For, onSettled, Show, untrack } from "solid-js";
import { alCorte, importar, sumarVersiones } from "./acciones";
import { abierto, avisar, clase, elegido, proyecto, queFallo, setClase, setElegido, setVista, vista } from "./estado";
import { CLASES, elemento, type Clase } from "./nucleo/modelo";
import { hayDialogo } from "./ui";

export function Soltar() {
  const [hay, setHay] = createSignal(false);
  const [sobre, setSobre] = createSignal("");
  const donde = (p: { x: number; y: number }) => document.elementFromPoint(p.x / devicePixelRatio, p.y / devicePixelRatio)?.closest<HTMLElement>("[data-soltar]")?.dataset.soltar ?? "";
  const sumar = async (z: string, rutas: string[]) => {
    if (z === "version") return sumarVersiones(elegido()!, rutas);
    const ids = await importar(rutas, z === "corte" || !z ? null : (z as Clase));
    if (!ids.length) return;
    if (z === "corte") return alCorte(ids);
    if (vista() !== "mapa" && vista() !== "editor") {
      setVista("biblioteca");
      if (clase() !== null) setClase(z as Clase);
      if (ids.length === 1) setElegido(ids[0]);
    }
  };
  onSettled(() => {
    const escucha = getCurrentWebview().onDragDropEvent((e) =>
      untrack(() => {
        const p = e.payload;
        if (!abierto() || hayDialogo()) return;
        if (p.type === "enter") setHay(p.paths.length > 0);
        else if (p.type === "over") setSobre(donde(p.position));
        else if (p.type === "leave") setHay(false);
        else {
          const z = donde(p.position);
          setHay(false);
          setSobre("");
          if (z) void sumar(z, p.paths).catch((x) => avisar(queFallo(x), "mal"));
        }
      }),
    );
    return () => void escucha.then((f) => f());
  });
  return (
    <Show when={hay()}>
      <div class="soltar">
        <For each={CLASES}>
          {(c) => (
            <div class={["franja", { sobre: sobre() === c.clase }]} data-soltar={c.clase} data-clase={c.clase}>
              <strong>{c.varios}</strong>
            </div>
          )}
        </For>
        <Show when={vista() === "biblioteca" && elemento(proyecto(), elegido())}>
          {(e) => (
            <div class={["franja", { sobre: sobre() === "version" }]} data-soltar="version" data-clase={e().clase}>
              <strong>Versión nueva de {e().nombre}</strong>
            </div>
          )}
        </Show>
        <Show when={vista() === "editor"}>
          <div class={["franja", { sobre: sobre() === "corte" }]} data-soltar="corte">
            <strong>Directo al corte</strong>
          </div>
        </Show>
      </div>
    </Show>
  );
}
