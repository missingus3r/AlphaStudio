/** La ficha de un elemento: verlo, describirlo, sus versiones y de dónde sale. */
import { createSignal, For, Match, Show, Switch, untrack } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { alCorte, elegirVersion, quitar, separar, unir, verElemento } from "../acciones";
import { avisar, cambiar, carpeta, episodio, miniatura, miniaturaDe, plano, proyecto, queFallo, reproducible, roto, setElegido } from "../estado";
import { archivoPrincipal, CLASES, elemento, elementosDe, episodios, infoClase, nombreEpisodio, referenciasDe, usadoEn, type Archivo, type Clase, type Elemento } from "../nucleo/modelo";
import { armarPedido, opcionesPara, type QueGenerar } from "../nucleo/pedido";
import { duracion } from "../nucleo/tiempo";
import { escribirEnTerminal } from "../terminal/puente";
import { abrirDialogo, AreaTexto, BotonIcono, Campo, cerrarDialogo, Dialogo, Icono } from "../ui";

export function Ficha(props: { id: string }) {
  const e = () => elemento(proyecto(), props.id);
  return (
    <Show when={e()}>
      {(e) => {
        const a = () => archivoPrincipal(e());
        const editar = (campo: "nombre" | "descripcion", v: string) =>
          cambiar(campo === "nombre" ? "Cambiar un nombre" : "Cambiar una descripción", (p) => { elemento(p, props.id)![campo] = v; }, `${campo}:${props.id}`);
        const enVersion = (id: string, campo: "prompt" | "modelo", v: string) =>
          cambiar(`Cambiar ${campo === "prompt" ? "un prompt" : "un modelo"}`, (p) => { elemento(p, props.id)!.archivos.find((x) => x.id === id)![campo] = v; }, `${campo}:${id}`);
        return (
          <aside class="ficha" data-clase={e().clase} data-zona="version" data-elemento={props.id}>
            <header>
              <i class="cinta" />
              <input class="titulo" aria-label="Nombre" value={e().nombre} onInput={(x) => editar("nombre", x.currentTarget.value)} onBlur={(x) => { if (!x.currentTarget.value.trim()) editar("nombre", infoClase(e().clase).uno); }} />
              <BotonIcono de="cerrar" nombre="Cerrar la ficha" onClick={() => setElegido(null)} />
            </header>
            <div class="ficha-cuerpo">
              <Muestra a={a()} />
              <div class="ficha-botones">
                <button type="button" class="b principal" onClick={() => abrirDialogo(() => <Pedir id={props.id} />)}>
                  Pedirle a Claude
                </button>
                <button type="button" class="b" disabled={!a()} onClick={() => alCorte([props.id])}>
                  Poner en el corte
                </button>
              </div>
              <Campo nombre="Descripción">
                <AreaTexto minimo={3} nombre="Descripción" placeholder={ayudaDe(e().clase)} valor={e().descripcion} alEscribir={(v) => editar("descripcion", v)} />
              </Campo>
              <Show when={proyecto().tipo === "serie"}>
                <Campo nombre="Es de">
                  <select value={e().episodio ?? ""} onChange={(x) => { const v = x.currentTarget.value || null; cambiar("Cambiar de episodio", (p) => { elemento(p, props.id)!.episodio = v; }); }}>
                    <option value="">Toda la serie</option>
                    <For each={episodios(proyecto())}>{(ep) => <option value={ep.id}>{nombreEpisodio(proyecto(), ep.id)}</option>}</For>
                  </select>
                </Campo>
              </Show>

              <section>
                <h3>Versiones</h3>
                <ul class="versiones">
                  <For each={e().archivos} keyed={(x) => x.id}>
                    {(x, i) => (
                      <li class={{ activo: a()?.id === x().id }}>
                        <button type="button" onClick={() => { const id = x().id; cambiar("Elegir otra versión", (p) => { elemento(p, props.id)!.principal = id; }); }} title={`${x().ruta}\nTocá para elegirla`}>
                          <Show when={miniatura(x())} fallback={<Icono de={x().tipo === "audio" ? "parlante" : "ojoNo"} />}>
                            {(m) => <img src={m()} alt="" draggable="false" />}
                          </Show>
                          <span>{i() + 1}</span>
                        </button>
                      </li>
                    )}
                  </For>
                  <li>
                    <button type="button" class="sumar" title="Sumar una versión" aria-label="Sumar una versión" onClick={() => elegirVersion(props.id)}>
                      <Icono de="mas" />
                    </button>
                  </li>
                </ul>
                <Show when={a()}>
                  {(a) => (
                    <>
                      <Campo nombre="Prompt de esta versión">
                        <AreaTexto minimo={2} nombre="Prompt de esta versión" placeholder="Con qué se generó" valor={a().prompt} alEscribir={(v) => enVersion(a().id, "prompt", v)} />
                      </Campo>
                      <Campo nombre="Modelo">
                        <input value={a().modelo} placeholder="Con qué modelo" onInput={(x) => enVersion(a().id, "modelo", x.currentTarget.value)} />
                      </Campo>
                      <p class="datos-archivo">
                        <span>{a().ruta}</span>
                        <span>{[a().ancho ? `${a().ancho} × ${a().alto}` : "", a().duracion ? duracion(a().duracion) : "", a().tipo === "video" && !a().audio ? "sin sonido" : ""].filter(Boolean).join(", ")}</span>
                        <button type="button" class="enlace" onClick={() => invoke("mostrar", { ruta: `${carpeta()}\\${a().ruta.replace(/\//g, "\\")}` }).catch((x) => avisar(queFallo(x), "mal"))}>
                          Mostrar en la carpeta
                        </button>
                        <Show when={e().archivos.length > 1}>
                          <button
                            type="button"
                            class="enlace"
                            onClick={() => {
                              const id = a().id;
                              if (Object.values(plano().cortes).some((c) => c.clips.some((k) => k.archivo === id))) return avisar("Esta versión está puesta en el corte. Sacala de ahí primero.", "mal");
                              cambiar("Quitar una versión", (p) => {
                                const x = elemento(p, props.id)!;
                                x.archivos = x.archivos.filter((k) => k.id !== id);
                                x.principal = x.archivos.at(-1)?.id ?? null;
                              });
                            }}
                          >
                            Quitar esta versión
                          </button>
                        </Show>
                      </p>
                    </>
                  )}
                </Show>
              </section>

              <Relaciones titulo="Sale de" vacio="Las fotos, sets y viñetas que se usaron para hacerlo." lista={referenciasDe(proyecto(), props.id)} quitar={(o) => separar(o, props.id)} sumar={() => abrirDialogo(() => <Elegir titulo={`¿De dónde sale ${e().nombre}?`} id={props.id} alElegir={(o) => unir(o, props.id)} />)} />
              <Relaciones titulo="Se usa en" lista={usadoEn(proyecto(), props.id)} quitar={(o) => separar(props.id, o)} />

              <button type="button" class="enlace peligro" onClick={() => quitar(e())}>
                Quitar del proyecto
              </button>
            </div>
          </aside>
        );
      }}
    </Show>
  );
}

const ayudaDe = (c: Clase) =>
  ({
    personaje: "Edad, rasgos, ropa, forma de moverse",
    set: "Cómo es el lugar, la luz, la hora",
    objeto: "Qué es y cómo se ve",
    storyboard: "Qué se ve en el cuadro, plano y cámara",
    escena: "Qué pasa, plano, cámara, ritmo",
    sonido: "Qué suena y dónde va",
  })[c];

function Muestra(props: { a: Archivo | undefined }) {
  return (
    <div class="muestra">
      <Show when={props.a} fallback={<span>Todavía no tiene archivo. Arrastrá uno acá o pedíselo a Claude.</span>}>
        {(a) => (
          <Show when={!roto(a())} fallback={<span>No se puede leer {a().ruta}. ¿Se borró de la carpeta?</span>}>
            <Show when={reproducible(a())} fallback={<span>Preparando una copia para verlo acá.</span>}>
              {(u) => (
                <Switch>
                  <Match when={a().tipo === "imagen"}>
                    <img src={u()} alt="" draggable="false" />
                  </Match>
                  <Match when={a().tipo === "video"}>
                    <video src={u()} controls preload="metadata" poster={miniatura(a())} />
                  </Match>
                  <Match when={a().tipo === "audio"}>
                    <audio src={u()} controls preload="metadata" />
                  </Match>
                </Switch>
              )}
            </Show>
          </Show>
        )}
      </Show>
    </div>
  );
}

function Relaciones(props: { titulo: string; vacio?: string; lista: Elemento[]; quitar: (id: string) => void; sumar?: () => void }) {
  return (
    <Show when={props.lista.length || props.sumar}>
      <section>
        <h3>
          {props.titulo}
          <Show when={props.sumar}>
            <BotonIcono de="mas" nombre="Sumar una referencia" onClick={() => props.sumar!()} />
          </Show>
        </h3>
        <Show when={props.lista.length} fallback={<p class="vacio">{props.vacio}</p>}>
          <ul class="relaciones">
            <For each={props.lista} keyed={(o) => o.id}>
              {(o) => (
                <li data-clase={o().clase}>
                  <button type="button" onClick={() => verElemento(o().id)} title={`Ver ${o().nombre}`}>
                    <i class="cinta" />
                    <Show when={miniaturaDe(o())}>{(m) => <img src={m()} alt="" draggable="false" />}</Show>
                    <span>{o().nombre}</span>
                  </button>
                  <BotonIcono de="cerrar" nombre={`Separar ${o().nombre}`} onClick={() => props.quitar(o().id)} />
                </li>
              )}
            </For>
          </ul>
        </Show>
      </section>
    </Show>
  );
}

/** Elegir elementos para unir. Queda abierto para sumar varios. */
function Elegir(props: { titulo: string; id: string; alElegir: (id: string) => void }) {
  const [busca, setBusca] = createSignal("");
  const ya = () => new Set([props.id, ...referenciasDe(proyecto(), props.id).map((e) => e.id), ...usadoEn(proyecto(), props.id).map((e) => e.id)]);
  const lista = () => elementosDe(proyecto(), null, episodio()).filter((e) => !ya().has(e.id) && e.nombre.toLowerCase().includes(busca().toLowerCase()));
  return (
    <Dialogo titulo={props.titulo} ancho={560} pie={<button type="button" class="b principal" onClick={cerrarDialogo}>Listo</button>}>
      <input placeholder="Buscar" aria-label="Buscar" value={busca()} onInput={(e) => setBusca(e.currentTarget.value)} />
      <div class="elegir">
        <For each={CLASES}>
          {(c) => (
            <For each={lista().filter((e) => e.clase === c.clase)} keyed={(e) => e.id}>
              {(e) => (
                <button type="button" data-clase={c.clase} onClick={() => props.alElegir(e().id)}>
                  <i class="cinta" />
                  <span class="mini">
                    <Show when={miniaturaDe(e())}>{(m) => <img src={m()} alt="" draggable="false" />}</Show>
                  </span>
                  <span>{e().nombre}</span>
                  <small>{c.uno}</small>
                </button>
              )}
            </For>
          )}
        </For>
        <Show when={!lista().length}>
          <p class="vacio">{busca() ? "Nada coincide." : "Ya está todo unido."}</p>
        </Show>
      </div>
    </Dialogo>
  );
}

const NOMBRE_QUE: Record<QueGenerar, string> = { imagen: "Una imagen", video: "Un video", voz: "Una voz", sonido: "Un sonido" };

/** Arma el pedido y lo deja escrito en la terminal, sin mandarlo. */
export function Pedir(props: { id: string }) {
  const e = untrack(() => plano().elementos.find((x) => x.id === props.id)!);
  const opciones = opcionesPara(e);
  const [que, setQue] = createSignal(opciones[0]);
  const [notas, setNotas] = createSignal("");
  const texto = () => armarPedido(plano(), e, que(), notas());
  return (
    <Dialogo
      titulo={`Pedirle a Claude: ${e.nombre}`}
      ancho={620}
      onSubmit={() => {
        cerrarDialogo();
        void escribirEnTerminal(texto());
      }}
      pie={
        <>
          <span class="nota-pie">Queda escrito en la terminal. Lo mandás vos con Enter.</span>
          <button type="submit" class="b principal">
            Llevar a la terminal
          </button>
        </>
      }
    >
      <Show when={opciones.length > 1}>
        <Campo nombre="Qué">
          <select value={que()} onChange={(x) => setQue(x.currentTarget.value as QueGenerar)}>
            <For each={opciones}>{(o) => <option value={o}>{NOMBRE_QUE[o]}</option>}</For>
          </select>
        </Campo>
      </Show>
      <Campo nombre="Algo más que tenga que saber">
        <AreaTexto minimo={3} nombre="Notas" placeholder="Cámara, duración, ánimo, qué evitar" valor={notas()} alEscribir={setNotas} />
      </Campo>
      <details class="previo">
        <summary>Ver el pedido completo</summary>
        <pre>{texto()}</pre>
      </details>
    </Dialogo>
  );
}
