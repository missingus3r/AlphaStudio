/** Ajustes del proyecto: nombre, medidas, respaldos y los archivos que ya no se usan. */
import { invoke } from "@tauri-apps/api/core";
import { createSignal, For, onSettled, Show } from "solid-js";
import { avisar, cambiar, carpeta, escribirInstrucciones, guardarYa, plano, proyecto, queFallo } from "../estado";
import { leerProyecto, rutasUsadas } from "../nucleo/modelo";
import { FPS_POSIBLES } from "../nucleo/tiempo";
import { Campo, cerrarDialogo, Dialogo, preguntar } from "../ui";
import { TAMANOS } from "./Inicio";

const pesa = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1).replace(".", ",")} GB` : b > 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1000))} KB`);

export function Ajustes() {
  const [sobran, setSobran] = createSignal<{ ruta: string; bytes: number }[]>([]);
  const [respaldos, setRespaldos] = createSignal<{ nombre: string; cuando: string }[]>([]);
  const mirar = () => {
    void invoke<{ ruta: string; bytes: number }[]>("sin_uso", { usadas: rutasUsadas(plano()) }).then(setSobran);
    void invoke<{ nombre: string; cuando: string }[]>("respaldos").then(setRespaldos);
  };
  onSettled(() => mirar());
  const conClips = () => Object.values(proyecto().cortes).some((c) => c.clips.length > 0);
  const medida = () => `${proyecto().ajustes.ancho}x${proyecto().ajustes.alto}`;
  const limpiar = async () => {
    const l = sobran();
    const total = l.reduce((n, x) => n + x.bytes, 0);
    const si = await preguntar({
      titulo: "¿Mandar a la papelera lo que no se usa?",
      texto: `Son ${l.length} ${l.length === 1 ? "archivo" : "archivos"} (${pesa(total)}) que quitaste del proyecto y siguen en su carpeta. Van a la Papelera de Windows: de ahí los podés recuperar. Si después deshacés un cambio que los usaba, van a faltar.`,
      si: "Mandar a la papelera",
    });
    if (!si) return;
    await invoke<number>("limpiar_sin_uso", { usadas: rutasUsadas(plano()) }).then((n) => avisar(n === 1 ? "Un archivo a la papelera." : `${n} archivos a la papelera.`), (e) => avisar(queFallo(e), "mal"));
    mirar();
  };
  const recuperar = async (r: { nombre: string; cuando: string }) => {
    try {
      await guardarYa();
      const viejo = leerProyecto(await invoke("respaldo_leer", { nombre: r.nombre }));
      cambiar("Volver a un respaldo", (p) => {
        for (const k of Object.keys(p)) delete (p as unknown as Record<string, unknown>)[k];
        Object.assign(p, viejo);
      });
      cerrarDialogo();
      avisar(`Volviste al respaldo ${r.cuando}. Se puede deshacer.`);
    } catch (e) {
      avisar(queFallo(e), "mal");
    }
  };
  return (
    <Dialogo titulo="Ajustes del proyecto" ancho={540} pie={<button type="button" class="b principal" onClick={() => { void escribirInstrucciones().catch(() => undefined); cerrarDialogo(); }}>Listo</button>}>
      <Campo nombre="Nombre">
        <input value={proyecto().nombre} onInput={(e) => { const v = e.currentTarget.value; if (v.trim()) cambiar("Cambiar el nombre del proyecto", (p) => { p.nombre = v; }, "nombre-proyecto"); }} />
      </Campo>
      <div class="par">
        <Campo nombre="Imagen">
          <select value={medida()} onChange={(e) => { const [ancho, alto] = e.currentTarget.value.split("x").map(Number); cambiar("Cambiar las medidas", (p) => { Object.assign(p.ajustes, { ancho, alto }); }); }}>
            <For each={TAMANOS}>{(t) => <option value={t.id}>{t.nombre}</option>}</For>
            <Show when={!TAMANOS.some((t) => t.id === medida())}>
              <option value={medida()}>{medida()}</option>
            </Show>
          </select>
        </Campo>
        <Campo nombre="Cuadros por segundo" ayuda={conClips() ? "Con clips en el corte ya no se puede cambiar." : undefined}>
          <select disabled={conClips()} value={proyecto().ajustes.fps} onChange={(e) => { const fps = Number(e.currentTarget.value); cambiar("Cambiar los cuadros por segundo", (p) => { p.ajustes.fps = fps; }); }}>
            <For each={FPS_POSIBLES}>{(f) => <option value={f}>{f}</option>}</For>
          </select>
        </Campo>
      </div>
      <section class="ajuste">
        <h3>Carpeta</h3>
        <p>{carpeta()}</p>
        <button type="button" class="b" onClick={() => invoke("mostrar", { ruta: `${carpeta()}\\proyecto.json` }).catch((e) => avisar(queFallo(e), "mal"))}>
          Mostrar
        </button>
      </section>
      <section class="ajuste">
        <h3>Archivos sin uso</h3>
        <p>{sobran().length ? `${sobran().length} ${sobran().length === 1 ? "archivo" : "archivos"}, ${pesa(sobran().reduce((n, x) => n + x.bytes, 0))}` : "No hay: todo lo que está en la carpeta se usa."}</p>
        <Show when={sobran().length}>
          <button type="button" class="b" onClick={limpiar}>
            Mandar a la papelera
          </button>
        </Show>
      </section>
      <section class="ajuste">
        <h3>Respaldos</h3>
        <p>Se guarda uno cada diez minutos de trabajo; quedan los últimos treinta.</p>
        <Show when={respaldos().length}>
          <select aria-label="Volver a un respaldo" value="" onChange={(e) => { const r = respaldos().find((x) => x.nombre === e.currentTarget.value); e.currentTarget.value = ""; if (r) void recuperar(r); }}>
            <option value="">Volver a uno</option>
            <For each={respaldos()}>{(r) => <option value={r.nombre}>{r.cuando.replace(/^de /, "")}</option>}</For>
          </select>
        </Show>
      </section>
    </Dialogo>
  );
}
