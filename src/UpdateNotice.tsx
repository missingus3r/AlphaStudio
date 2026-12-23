/**
 * Aviso de actualización entre PCs (app-versions): actualizando / instalada / bloqueada / falló, flotando abajo a la
 * derecha. Lee status/alphastudio.json con `update_status` cada 3 s durante el primer minuto (el chequeo corre unos
 * segundos después de abrir) y mientras dure una actualización. La × lo esconde hasta la próxima vez que se abra.
 */
import { invoke } from "@tauri-apps/api/core";
import { createSignal, For, onSettled, Show } from "solid-js";
import { version } from "../package.json";
import { IN_PROGRESS, noticeFor, type UpdateStatus } from "./updateStatus";

const POLL_MS = 3000;
const FIRST_MINUTE_MS = 60_000;

export function UpdateNotice() {
  const [status, setStatus] = createSignal<UpdateStatus | null>(null);
  const [closed, setClosed] = createSignal(false);
  const [showChanges, setShowChanges] = createSignal(false);
  let since = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const poll = async () => {
    const s = await invoke<UpdateStatus | null>("update_status").catch(() => null);
    setStatus(s);
    if ((s && IN_PROGRESS.has(s.state)) || Date.now() - since < FIRST_MINUTE_MS) timer = setTimeout(poll, POLL_MS);
  };
  onSettled(() => {
    poll();
    return () => clearTimeout(timer);
  });

  const retry = async () => {
    await invoke("update_retry").catch(() => undefined);
    clearTimeout(timer);
    since = Date.now();
    poll();
  };
  const notice = () => noticeFor(status(), version);
  const changes = () => status()?.changes ?? [];

  return (
    <Show when={!closed() && notice()}>
      {(n) => (
        <div class={`update-notice ${n().kind}`} role="status">
          <span class="un-dot" />
          <span class="un-text" title={n().text}>
            {n().text}
            <Show when={n().step}>
              <span class="un-step"> · {n().step}</span>
            </Show>
          </span>
          <Show when={n().kind !== "failed" && changes().length > 0}>
            <button class="un-btn" onClick={() => setShowChanges(!showChanges())}>Ver cambios</button>
          </Show>
          <Show when={n().kind === "failed"}>
            <button class="un-btn" onClick={() => invoke("update_open_log").catch(() => undefined)}>Ver registro</button>
            <button class="un-btn" onClick={retry}>Reintentar</button>
          </Show>
          <button class="un-close" title="Cerrar" aria-label="Cerrar" onClick={() => setClosed(true)}>×</button>
          <Show when={showChanges()}>
            <div class="un-changes">
              <div class="un-changes-title">Qué trae {status()?.version}</div>
              <ul>
                <For each={changes()}>{(c) => <li>{c.es}</li>}</For>
              </ul>
            </div>
          </Show>
        </div>
      )}
    </Show>
  );
}
