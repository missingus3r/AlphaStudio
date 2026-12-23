/** La biblioteca: todo el material por clase, y la ficha de lo que está elegido. */
import { createSignal, For, Show } from "solid-js";
import { crearVacio, elegirEImportar, sueltos, tomarSueltos } from "../acciones";
import { clase, elegido, episodio, miniaturaDe, proyecto, roto, setClase, setElegido } from "../estado";
import { archivoPrincipal, CLASES, elemento, elementosDe, infoClase, type Clase, type Elemento } from "../nucleo/modelo";
import { duracion } from "../nucleo/tiempo";
import { abrirDialogo, Icono, Menu } from "../ui";
import { CrearSonido } from "./Eleven";
import { Ficha } from "./Ficha";

export function Biblioteca() {
  const [busca, setBusca] = createSignal("");
  const deClase = (c: Clase) => elementosDe(proyecto(), c, episodio());
  const coincide = (e: Elemento) => {
    const b = busca().trim().toLowerCase();
    return !b || e.nombre.toLowerCase().includes(b) || e.descripcion.toLowerCase().includes(b) || e.archivos.some((a) => a.prompt.toLowerCase().includes(b));
  };
  const visibles = () => (clase() ? [infoClase(clase()!)] : CLASES);
  return (
    <div class="biblioteca">
      <nav class="clases" aria-label="Material">
        <button type="button" class={{ activo: clase() === null }} onClick={() => setClase(null)}>
          <span>Todo</span>
        </button>
        <For each={CLASES}>
          {(c) => (
            <button type="button" class={{ activo: clase() === c.clase }} data-clase={c.clase} onClick={() => setClase(c.clase)}>
              <i class="cinta" />
              <span>{c.varios}</span>
              <small>{deClase(c.clase).length || ""}</small>
            </button>
          )}
        </For>
      </nav>
      <section class="material">
        <div class="material-barra">
          <label class="buscador">
            <Icono de="buscar" />
            <input placeholder="Buscar por nombre, descripción o prompt" value={busca()} onInput={(e) => setBusca(e.currentTarget.value)} />
          </label>
          <span class="hueco" />
          <Show
            when={clase()}
            fallback={
              <Menu nombre="Crear sin archivo" boton={() => <span class="b">Crear vacío</span>} derecha>
                <For each={CLASES}>
                  {(c) => (
                    <button type="button" role="menuitem" data-clase={c.clase} onClick={() => crearVacio(c.clase)}>
                      <i class="cinta" /> {c.uno}
                    </button>
                  )}
                </For>
              </Menu>
            }
          >
            {(c) => (
              <button type="button" class="b" onClick={() => crearVacio(c())}>
                Crear vacío
              </button>
            )}
          </Show>
          <Show when={clase() === "sonido"}>
            <button type="button" class="b" onClick={() => abrirDialogo(() => <CrearSonido />)}>
              Crear con ElevenLabs
            </button>
          </Show>
          <button type="button" class="b principal" onClick={() => elegirEImportar(clase())}>
            <Icono de="mas" /> Sumar archivos
          </button>
        </div>
        <Show when={sueltos().length}>
          <p class="franja-aviso">
            {sueltos().length === 1 ? `Hay un archivo sin sumar en entrada/: ${sueltos()[0]}` : `Hay ${sueltos().length} archivos sin sumar en entrada/`}
            <button type="button" class="b" onClick={() => tomarSueltos(clase())}>
              Sumar{clase() ? ` a ${infoClase(clase()!).varios.toLowerCase()}` : ""}
            </button>
          </p>
        </Show>
        <div class="material-lista">
          <For each={visibles()} keyed={(c) => c.clase}>
            {(c) => {
              const lista = () => deClase(c().clase).filter(coincide);
              return (
                <Show when={clase() || lista().length || (!busca() && !proyecto().elementos.length)}>
                  <div class="grupo" data-clase={c().clase}>
                    <Show when={!clase()}>
                      <h2>
                        <i class="cinta" />
                        {c().varios}
                      </h2>
                    </Show>
                    <Show when={lista().length} fallback={<p class="vacio">{busca() ? "Nada coincide con la búsqueda." : c().vacio}</p>}>
                      <ul class={["fichas", { sonidos: c().clase === "sonido" }]}>
                        <For each={lista()} keyed={(e) => e.id}>
                          {(e) => <Tarjeta e={e()} />}
                        </For>
                      </ul>
                    </Show>
                  </div>
                </Show>
              );
            }}
          </For>
        </div>
      </section>
      <Show when={elemento(proyecto(), elegido())} keyed>
        {(e) => <Ficha id={e.id} />}
      </Show>
    </div>
  );
}

function Tarjeta(props: { e: Elemento }) {
  const a = () => archivoPrincipal(props.e);
  return (
    <li>
      <button type="button" class={["ficha-chica", { activo: elegido() === props.e.id }]} data-clase={props.e.clase} onClick={() => setElegido(props.e.id)} title={props.e.nombre}>
        <span class="cuadro">
          <Show when={a()?.tipo !== "audio"} fallback={<Icono de="parlante" t={20} />}>
            <Show when={miniaturaDe(props.e)} fallback={<span class="sin-imagen">{!a() ? "Sin archivo" : roto(a()) ? "No se puede leer" : ""}</span>}>
              {(m) => <img src={m()} alt="" draggable="false" />}
            </Show>
          </Show>
          <Show when={a()?.duracion}>
            <span class="dura">{duracion(a()!.duracion)}</span>
          </Show>
        </span>
        <span class="pie-ficha">
          <i class="cinta" />
          <span class="nombre">{props.e.nombre}</span>
          <Show when={props.e.archivos.length > 1}>
            <small title={`${props.e.archivos.length} versiones`}>{props.e.archivos.length}</small>
          </Show>
        </span>
      </button>
    </li>
  );
}
