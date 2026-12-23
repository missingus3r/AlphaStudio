import { createSignal, onSettled, Show } from "solid-js";
import { appInfo, versionTooltip, type AppInfo } from "./appInfo";
import { ChangelogModal } from "./ChangelogModal";
import { setPage } from "./store";

/** Pie discreto de la ventana: versión (tooltip con commit, fecha y ruta del exe) y botón «Novedades». */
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
      <div class="app-footer-right">
        <Show when={info()}>
          {(i) => (
            <button
              type="button"
              class="app-version"
              title={`${versionTooltip(i())}\n\nClic: ir a Ajustes`}
              onClick={() => setPage("settings")}
            >
              v{i().version}
              <Show when={i().commit.endsWith("+")}>
                <span class="dirty">+</span>
              </Show>
            </button>
          )}
        </Show>
        <button
          type="button"
          class="app-version news"
          title="Novedades: qué trae cada versión (sus commits)"
          onClick={() => setShowNews(true)}
        >
          ✦ Novedades
        </button>
      </div>
      <Show when={showNews()}>
        <ChangelogModal current={info()?.version} onClose={() => setShowNews(false)} />
      </Show>
    </footer>
  );
}
