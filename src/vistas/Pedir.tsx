/** Pedirle algo a Claude: qué, con qué modelo y con qué imágenes. Deja el pedido escrito en la terminal, sin mandarlo. */
import { createSignal, For, Show, untrack } from "solid-js";
import { miniatura, plano } from "../estado";
import type { Elemento } from "../nucleo/modelo";
import { conFinal, costo, elegir, imagenesPara, MODELOS, modeloIA, modeloInicial, numero, precio, resumen, type Eleccion, type ModeloIA } from "../nucleo/modelos";
import { armarPedido, opcionesPara, type QueGenerar } from "../nucleo/pedido";
import { escribirEnTerminal } from "../terminal/puente";
import { AreaTexto, Campo, cerrarDialogo, Dialogo } from "../ui";

const NOMBRE_QUE: Record<QueGenerar, string> = { imagen: "Una imagen", video: "Un video", voz: "Una voz", sonido: "Un sonido" };
const GRUPOS = [
  { uso: "borrador", titulo: "Para borradores" },
  { uso: "final", titulo: "Para la versión final" },
] as const;

export function Pedir(props: { id: string }) {
  const e = untrack(() => plano().elementos.find((x) => x.id === props.id)!);
  const opciones = opcionesPara(e);
  const arranca = (q: QueGenerar) => (q === "video" || q === "imagen" ? elegir(modeloInicial(e, q), untrack(plano), e) : null);
  const [que, setQue] = createSignal(opciones[0]);
  const [notas, setNotas] = createSignal("");
  const [el, setEl] = createSignal<Eleccion | null>(arranca(opciones[0]));
  // Pasar por «El que elija Claude» no pierde lo que ya estaba elegido.
  let ultima = untrack(el);
  const poner = (n: Eleccion | null) => {
    if (n) ultima = n;
    setEl(n);
  };
  const conModelo = () => que() === "video" || que() === "imagen";
  const lista = () => MODELOS.filter((m) => m.hace === que());
  const texto = () => armarPedido(plano(), e, que(), notas(), el() ?? undefined);
  return (
    <Dialogo
      titulo={`Pedirle a Claude: ${e.nombre}`}
      ancho={conModelo() ? 900 : 620}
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
          <select value={que()} onChange={(x) => { const q = x.currentTarget.value as QueGenerar; setQue(q); ultima = arranca(q); setEl(ultima); }}>
            <For each={opciones}>{(o) => <option value={o}>{NOMBRE_QUE[o]}</option>}</For>
          </select>
        </Campo>
      </Show>
      <Show when={conModelo()}>
        <div class="con-modelo">
          <div class="modelos" role="radiogroup" aria-label="Modelo">
            <For each={GRUPOS}>
              {(g) => (
                <Show when={lista().some((m) => m.uso === g.uso)}>
                  <Show when={que() === "video"}>
                    <h3>{g.titulo}</h3>
                  </Show>
                  <For each={lista().filter((m) => m.uso === g.uso)} keyed={(m) => m.id}>
                    {(m) => (
                      <label class="modelo">
                        <input type="radio" name="modelo" checked={el()?.modelo === m().id} onChange={() => poner(elegir(m(), plano(), e, el() ?? ultima ?? undefined))} />
                        <span class="modelo-nombre">
                          <strong>{m().nombre}</strong>
                          <Show when={m().marca}>
                            <em>{m().marca}</em>
                          </Show>
                        </span>
                        <span class="modelo-precio">
                          {precio(m())} <small>{m().hace === "video" ? "por segundo" : "por imagen"}</small>
                        </span>
                        <small>{resumen(m())}</small>
                        <small class="modelo-cuenta">{m().conector}</small>
                      </label>
                    )}
                  </For>
                </Show>
              )}
            </For>
            <label class="modelo">
              <input type="radio" name="modelo" checked={!el()} onChange={() => poner(null)} />
              <span class="modelo-nombre">
                <strong>El que elija Claude</strong>
              </span>
              <small class="modelo-datos">También puede usar otros que no están en esta lista.</small>
            </label>
          </div>
          <div class="modelo-ajustes">
            <Show when={el()} fallback={<p class="muted">Claude mira la escena, te propone un modelo y te dice cuánto cuesta antes de generar.</p>}>
              {(x) => <DelModelo e={e} el={x()} poner={poner} />}
            </Show>
          </div>
        </div>
      </Show>
      <Campo nombre="Algo más que tenga que saber">
        <AreaTexto minimo={2} nombre="Notas" placeholder="Cámara, ánimo, qué evitar" valor={notas()} alEscribir={setNotas} />
      </Campo>
      <details class="previo">
        <summary>Ver el pedido completo</summary>
        <pre>{texto()}</pre>
      </details>
    </Dialogo>
  );
}

/** Los campos cambian con el modelo: solo se ve lo que ese modelo acepta. */
function DelModelo(props: { e: Elemento; el: Eleccion; poner: (n: Eleccion) => void }) {
  const m = (): ModeloIA => modeloIA(props.el.modelo)!;
  const con = (c: Partial<Eleccion>) => props.poner(elegir(m(), plano(), props.e, { ...props.el, ...c }));
  const imagenes = () => imagenesPara(plano(), props.e);
  const otras = () => imagenes().filter((x) => x.archivo.id !== props.el.inicio);
  const esBoceto = () => imagenes().find((x) => x.archivo.id === props.el.inicio)?.de.clase === "storyboard";
  const elegida = (campo: "inicio" | "final", id: string) => con({ [campo]: props.el[campo] === id ? null : id });
  const alternar = (id: string) => con({ referencias: imagenes().map((x) => x.archivo.id).filter((k) => (k === id ? !props.el.referencias.includes(id) : props.el.referencias.includes(k))) });
  const minutos = () => Math.max(1, Math.round(m().tarda / 60));
  return (
    <>
      <div>
        <h3>
          {m().nombre} <small>de {m().de}, con tu cuenta de {m().conector}</small>
        </h3>
        <p class="modelo-para">{m().para}</p>
      </div>
      <div class="par">
        <Show when={m().segundos.length}>
          <Campo nombre="Duración">
            <select value={props.el.segundos} onChange={(x) => con({ segundos: Number(x.currentTarget.value) })}>
              <For each={m().segundos}>{(s) => <option value={s} selected={s === props.el.segundos}>{s} segundos</option>}</For>
            </select>
          </Campo>
        </Show>
        <Campo nombre="Calidad">
          <select value={props.el.calidad} onChange={(x) => con({ calidad: x.currentTarget.value })}>
            <For each={m().calidades}>{(c) => <option value={c.id} selected={c.id === props.el.calidad}>{c.id}, {numero(c.cuesta)} {m().hace === "video" ? "por segundo" : "créditos"}</option>}</For>
          </select>
        </Campo>
      </div>
      <Show when={m().sonido === "opcional"}>
        <label class="tilde">
          <input type="checkbox" checked={props.el.sonido} onChange={(x) => con({ sonido: x.currentTarget.checked })} /> Que genere también el sonido
        </label>
      </Show>
      <Show when={imagenes().length} fallback={<p class="muted">Para usar imágenes, unile fotos o viñetas en «Sale de».</p>}>
        <Show when={m().referencias > 0 && m().inicio}>
          <div class="pestanas" role="radiogroup" aria-label="Cómo usar las imágenes">
            <button type="button" role="radio" aria-checked={props.el.usa === "referencias" ? "true" : "false"} onClick={() => con({ usa: "referencias" })}>
              Imágenes de referencia
            </button>
            <button type="button" role="radio" aria-checked={props.el.usa === "inicio" ? "true" : "false"} onClick={() => con({ usa: "inicio" })}>
              Imagen de inicio
            </button>
          </div>
        </Show>
        <Show
          when={props.el.usa === "referencias"}
          fallback={
            <>
              <Tira titulo={m().referencias > 0 ? "El video arranca en este cuadro" : "Imagen de inicio"} imagenes={imagenes()} elegidas={[props.el.inicio]} tocar={(id) => elegida("inicio", id)} />
              <Show when={esBoceto()}>
                <p class="muted">El video sigue el dibujo de esta viñeta: si es un boceto, sale un boceto.</p>
              </Show>
              <Show when={m().final && props.el.inicio && otras().length}>
                <Show when={conFinal(m(), props.el.calidad)} fallback={<p class="muted">En {props.el.calidad} este modelo no acepta una imagen final.</p>}>
                  <Tira titulo="Imagen final, si querés que termine en otra" imagenes={otras()} elegidas={[props.el.final]} tocar={(id) => elegida("final", id)} />
                </Show>
              </Show>
            </>
          }
        >
          <Tira titulo={m().inicio ? "Para que salgan los mismos personajes y lugares" : "Imágenes de referencia"} imagenes={imagenes()} elegidas={props.el.referencias.slice(0, m().referencias)} tocar={alternar} />
          <Show when={props.el.referencias.length > m().referencias}>
            <p class="muted">Este modelo acepta {m().referencias}: van las primeras.</p>
          </Show>
        </Show>
      </Show>
      <p class="modelo-costo">
        <strong>Unos {numero(costo(m(), props.el))} créditos de {m().conector}</strong>
        <span>Suele tardar {minutos() === 1 ? "un minuto" : `${minutos()} minutos`}. Claude te dice el costo exacto y espera tu sí.</span>
      </p>
    </>
  );
}

function Tira(props: { titulo: string; imagenes: ReturnType<typeof imagenesPara>; elegidas: (string | null)[]; tocar: (id: string) => void }) {
  return (
    <div class="tira-imagenes">
      <span>{props.titulo}</span>
      <ul>
        <For each={props.imagenes} keyed={(x) => x.archivo.id}>
          {(x) => (
            <li>
              <button type="button" data-clase={x().de.clase} aria-pressed={props.elegidas.includes(x().archivo.id) ? "true" : "false"} title={x().de.nombre} aria-label={x().de.nombre} onClick={() => props.tocar(x().archivo.id)}>
                <Show when={miniatura(x().archivo)}>{(m) => <img src={m()} alt="" draggable="false" />}</Show>
                <i class="cinta" />
              </button>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}
