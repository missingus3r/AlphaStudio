import { createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import { between, CHANGELOG, fmtDate } from "./changelog";

/** Novedades: cada versión con sus commits; se puede filtrar «desde una versión hasta otra». */
export function ChangelogModal(props: { current?: string; onClose: () => void }) {
  const versions = CHANGELOG.filter((v) => v.version).map((v) => v.version!);
  const [from, setFrom] = createSignal<string>("");
  const [to, setTo] = createSignal<string>("");
  const shown = createMemo(() => between(CHANGELOG, from() || undefined, to() || undefined));
  // Abierta por defecto: la versión en uso (o la primera de la lista).
  const initialKey = untrack(() => {
    const cur = props.current;
    if (cur && CHANGELOG.some((v) => v.version === cur)) return cur;
    return CHANGELOG[0]?.version ?? "sin publicar";
  });
  const [open, setOpen] = createSignal<Set<string>>(new Set([initialKey]));
  const keyOf = (v: string | null) => v ?? "sin publicar";
  const toggle = (k: string) => {
    const s = new Set(open());
    if (s.has(k)) s.delete(k);
    else s.add(k);
    setOpen(s);
  };
  const [body, setBody] = createSignal<string | null>(null);
  const total = () => shown().reduce((n, v) => n + v.commits.length, 0);
  const summary = () => {
    const n = total();
    const v = shown().length;
    if (v !== 1) return `${n} commits en ${v} versiones`;
    return n === 1 ? "1 commit en 1 versión" : `${n} commits en 1 versión`;
  };
  const commits = (n: number) => (n === 1 ? "1 commit" : `${n} commits`);

  onSettled(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  });

  return (
    <div class="cl-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div class="changelog" role="dialog" aria-label="Novedades de AlphaStudio">
        <header class="cl-head">
          <b>Novedades</b>
          <span class="muted">{summary()}</span>
          <button type="button" class="winbtn cl-close" title="Cerrar (Esc)" aria-label="Cerrar" onClick={() => props.onClose()}>
            ×
          </button>
        </header>
        <div class="cl-range">
          <label>
            Después de
            <select value={from()} onChange={(e) => setFrom(e.currentTarget.value)}>
              <option value="">el principio</option>
              <For each={versions}>{(v) => <option value={v}>{v}</option>}</For>
            </select>
          </label>
          <label>
            hasta
            <select value={to()} onChange={(e) => setTo(e.currentTarget.value)}>
              <option value="">lo último</option>
              <For each={versions}>{(v) => <option value={v}>{v}</option>}</For>
            </select>
          </label>
          <button type="button" class="cl-link" onClick={() => setOpen(new Set(shown().map((v) => keyOf(v.version))))}>
            abrir todas
          </button>
          <button type="button" class="cl-link" onClick={() => setOpen(new Set<string>())}>
            cerrar todas
          </button>
        </div>
        <div class="cl-list">
          <For each={shown()} fallback={<p class="muted cl-empty">No hay versiones en ese rango.</p>}>
            {(v) => {
              const k = keyOf(v.version);
              return (
                <section class={["cl-version", { current: v.version === props.current }]}>
                  <button type="button" class="cl-vhead" onClick={() => toggle(k)}>
                    <span class="cl-caret">{open().has(k) ? "▾" : "▸"}</span>
                    <b>{v.version ? `v${v.version}` : "Sin publicar"}</b>
                    <Show when={v.version === props.current}>
                      <span class="cl-badge">la que usás</span>
                    </Show>
                    <span class="muted">
                      {fmtDate(v.date)}
                      {v.date ? " · " : ""}
                      {commits(v.commits.length)}
                    </span>
                  </button>
                  <Show when={open().has(k)}>
                    <ul class="cl-commits">
                      <For each={v.commits}>
                        {(c) => (
                          <li>
                            <div class={["cl-commit", { expandable: !!c.body }]} onClick={() => c.body && setBody(body() === c.hash ? null : c.hash)}>
                              <code
                                class="cl-hash"
                                title={`${c.hash}\nClic: copiar`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void navigator.clipboard?.writeText(c.hash).catch(() => {});
                                }}
                              >
                                {c.short}
                              </code>
                              <span class="cl-subject">{c.subject}</span>
                              <span class="muted cl-date">{fmtDate(c.date)}</span>
                              <Show when={c.body}>
                                <span class="muted cl-more">{body() === c.hash ? "▾" : "…"}</span>
                              </Show>
                            </div>
                            <Show when={body() === c.hash}>
                              <pre class="cl-body">{c.body}</pre>
                            </Show>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                </section>
              );
            }}
          </For>
        </div>
      </div>
    </div>
  );
}
