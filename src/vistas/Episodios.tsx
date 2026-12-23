/** Temporadas y episodios de una serie: nombres, sinopsis, sumar y borrar. */
import { For, Show } from "solid-js";
import { cambiar, episodio, plano, proyecto, setEpisodio } from "../estado";
import { agregarEpisodio, agregarTemporada, episodios, nombreEpisodio, quitarEpisodio } from "../nucleo/modelo";
import { AreaTexto, BotonIcono, cerrarDialogo, Dialogo, preguntar } from "../ui";

export function Episodios() {
  const borrar = async (id: string) => {
    const p = plano();
    const clips = p.cortes[id]?.clips.length ?? 0;
    const lineas = p.dialogos.filter((d) => d.episodio === id).length;
    if (clips || lineas) {
      const que = [clips ? `su corte (${clips} ${clips === 1 ? "clip" : "clips"})` : "", lineas ? `${lineas} ${lineas === 1 ? "línea" : "líneas"} de diálogo` : ""].filter(Boolean).join(" y ");
      if (!(await preguntar({ titulo: `¿Borrar ${nombreEpisodio(p, id)}?`, texto: `Se borra ${que}. Sus escenas y viñetas pasan a ser de toda la serie. Lo podés deshacer con Ctrl+Z.`, si: "Borrar" }))) return;
    }
    cambiar("Borrar un episodio", (q) => quitarEpisodio(q, id));
  };
  return (
    <Dialogo titulo="Temporadas y episodios" ancho={620} pie={<button type="button" class="b principal" onClick={cerrarDialogo}>Listo</button>}>
      <For each={proyecto().temporadas} keyed={(t) => t.id}>
        {(t) => (
          <section class="temporada">
            <input class="titulo" aria-label="Nombre de la temporada" value={t().nombre} onInput={(e) => { const [id, v] = [t().id, e.currentTarget.value]; cambiar("Cambiar una temporada", (p) => { p.temporadas.find((x) => x.id === id)!.nombre = v; }, `temporada:${id}`); }} />
            <For each={t().episodios} keyed={(e) => e.id}>
              {(e, i) => {
                const poner = (campo: "nombre" | "sinopsis", v: string) => {
                  const id = e().id;
                  cambiar("Cambiar un episodio", (p) => { episodios(p).find((x) => x.id === id)![campo] = v; }, `episodio:${campo}:${id}`);
                };
                return (
                  <div class="episodio">
                    <span class="numero">{i() + 1}</span>
                    <input aria-label="Nombre del episodio" value={e().nombre} onInput={(x) => poner("nombre", x.currentTarget.value)} />
                    <BotonIcono de="basura" nombre="Borrar el episodio" apagado={episodios(proyecto()).length < 2} onClick={() => borrar(e().id)} />
                    <AreaTexto minimo={2} nombre="Sinopsis" placeholder="De qué se trata" valor={e().sinopsis} alEscribir={(v) => poner("sinopsis", v)} />
                  </div>
                );
              }}
            </For>
            <button type="button" class="b" onClick={() => { const id = t().id; const ep = cambiar("Sumar un episodio", (p) => agregarEpisodio(p, id)); if (ep) setEpisodio(ep.id); }}>
              Sumar episodio
            </button>
          </section>
        )}
      </For>
      <Show when={episodio()}>
        <button type="button" class="enlace" onClick={() => { const t = cambiar("Sumar una temporada", agregarTemporada); setEpisodio(t.episodios[0].id); }}>
          Sumar temporada
        </button>
      </Show>
    </Dialogo>
  );
}
