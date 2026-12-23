import { createSignal, onSettled, Show } from "solid-js";
import { trabajo } from "./acciones";
import { appInfo, versionTooltip, type AppInfo } from "./appInfo";
import { ChangelogModal } from "./ChangelogModal";
import { Exportar, exportando } from "./editor/Exportar";
import { abierto, guardado, preparando } from "./estado";
import { abrirDialogo, hayDialogo } from "./ui";

/** Pie discreto de la ventana: a la izquierda qué está pasando; a la derecha, la versión y «Novedades», como en la suite. */
export function Footer() {
  const [info, setInfo] = createSignal<AppInfo | null>(null);
  const [showNews, setShowNews] = createSignal(false);

  onSettled(() => {
    let alive = true;
    void appInfo().then((i) => {
      if (alive) setInfo(i);
    });
    return () => {
      alive = false;
    };
  });

  return (
    <footer class="app-footer">
      <Show when={abierto()}>
        <span class={["pie-estado", { mal: guardado() === "mal" }]}>{guardado() === "si" ? "Guardado" : guardado() === "pendiente" ? "Guardando" : "Sin guardar: se reintenta solo"}</span>
        <Show when={exportando()}>
          {(x) => (
            <button type="button" class="pie-estado" onClick={() => !hayDialogo() && abrirDialogo(() => <Exportar />)}>
              Exportando {Math.floor(x().avance * 100)} %
            </button>
          )}
        </Show>
        <Show when={trabajo()}>
          <span class="pie-estado">{trabajo()}</span>
        </Show>
        <Show when={preparando() > 0}>
          <span class="pie-estado">Preparando vistas previas ({preparando()})</span>
        </Show>
      </Show>
      <div class="app-footer-right">
        <Show when={info()}>
          {(i) => (
            <button type="button" class="app-version" title={versionTooltip(i())} onClick={() => setShowNews(true)}>
              v{i().version}
              <Show when={i().commit.endsWith("+")}>
                <span class="dirty">+</span>
              </Show>
            </button>
          )}
        </Show>
        <button type="button" class="app-version news" title="Novedades: qué trae cada versión" onClick={() => setShowNews(true)}>
          ✦ Novedades
        </button>
      </div>
      <Show when={showNews()}>
        <ChangelogModal current={info()?.version} onClose={() => setShowNews(false)} />
      </Show>
    </footer>
  );
}
