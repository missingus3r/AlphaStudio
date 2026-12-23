/** Las propiedades de lo que está elegido en la línea de tiempo. */
import { For, Show } from "solid-js";
import { verElemento } from "../acciones";
import { corte } from "../estado";
import { anterior, solape, TRANSICIONES, type Clip, type Transicion } from "../nucleo/corte";
import { codigo } from "../nucleo/tiempo";
import { Campo } from "../ui";
import { borrar, editarClips, fps, seleccion, transicion, type Duenio } from "./mesa";

export function Inspector(props: { indice: Map<string, Duenio> }) {
  const elegidos = () => corte().clips.filter((x) => seleccion().includes(x.id));
  const uno = () => (elegidos().length === 1 ? elegidos()[0] : undefined);
  return (
    <aside class="inspector" aria-label="Propiedades">
      <Show when={elegidos().length} fallback={<Atajos />}>
        <Show
          when={uno()}
          fallback={
            <>
              <h2>{elegidos().length} clips elegidos</h2>
              <Volumen lista={elegidos()} />
              <Fades lista={elegidos()} />
              <button type="button" class="b" onClick={() => borrar(false)}>
                Borrar los {elegidos().length}
              </button>
            </>
          }
        >
          {(x) => <DeUno x={x()} d={props.indice.get(x().archivo)} />}
        </Show>
      </Show>
    </aside>
  );
}

function DeUno(props: { x: Clip; d: Duenio | undefined }) {
  const tipo = () => corte().pistas.find((p) => p.id === props.x.pista)?.tipo;
  const unido = () => solape(corte(), props.x);
  const cuadros = () => unido()?.cuadros ?? 0;
  return (
    <>
      <h2 data-clase={props.d?.elemento.clase}>
        <i class="cinta" />
        {props.d?.elemento.nombre ?? "Falta el archivo"}
      </h2>
      <dl>
        <dt>Empieza</dt>
        <dd>{codigo(props.x.inicio, fps())}</dd>
        <dt>Dura</dt>
        <dd>{codigo(props.x.duracion, fps())}</dd>
        <Show when={props.d?.archivo.tipo !== "imagen"}>
          <dt>Desde</dt>
          <dd>{codigo(props.x.desde, fps())}</dd>
        </Show>
      </dl>
      <Show when={props.d?.archivo.audio}>
        <Show when={!props.x.mudo} fallback={<p class="nota">Su sonido está en una pista de audio. <button type="button" class="enlace" onClick={() => editarClips("Volver a escuchar un clip", { mudo: false })}>Volver a escucharlo acá</button></p>}>
          <Volumen lista={[props.x]} />
        </Show>
      </Show>
      <Fades lista={[props.x]} />
      <Show when={anterior(corte(), props.x)} fallback={<p class="nota">Pegalo a otro clip de su pista para unirlos con una transición.</p>}>
        <Campo nombre="Cómo entra">
          <select
            value={cuadros() ? props.x.transicion : ""}
            onChange={(e) => {
              const v = e.currentTarget.value as Transicion | "";
              if (v) transicion(v, cuadros() || Math.round(fps() / 2), props.x.id);
              else transicion(props.x.transicion, 0, props.x.id);
            }}
          >
            <option value="">Corte directo</option>
            <Show when={tipo() === "video"} fallback={<option value="fundido">Fundido</option>}>
              <For each={TRANSICIONES}>{(t) => <option value={t.tipo}>{t.nombre}</option>}</For>
            </Show>
          </select>
        </Campo>
        <Show when={cuadros() > 0}>
          <Deslizador nombre="Dura la transición" valor={cuadros() / fps()} max={3} paso={1 / fps()} texto={segundos(cuadros() / fps())} alCambiar={(v) => transicion(props.x.transicion, Math.max(1, Math.round(v * fps())), props.x.id, `transicion:${props.x.id}`)} />
        </Show>
      </Show>
      <Show when={tipo() === "video"}>
        <Campo nombre="Si no tiene la forma del cuadro">
          <select value={props.x.encaje} onChange={(e) => editarClips("Cambiar el encaje", { encaje: e.currentTarget.value as Clip["encaje"] })}>
            <option value="entero">Se ve entero, con bandas</option>
            <option value="llenar">Llena el cuadro y se recorta</option>
          </select>
        </Campo>
      </Show>
      <Show when={props.x.vinculo}>
        <p class="nota">
          Se mueve junto con su otra parte.{" "}
          <button type="button" class="enlace" onClick={() => editarClips("Desvincular", { vinculo: null })}>
            Soltarlo
          </button>
        </p>
      </Show>
      <Show when={props.d}>
        {(d) => (
          <button type="button" class="enlace" onClick={() => verElemento(d().elemento.id)}>
            Ver su ficha
          </button>
        )}
      </Show>
    </>
  );
}

const segundos = (s: number) => `${s.toFixed(1).replace(".", ",")} s`;
const clave = (que: string, l: Clip[]) => `${que}:${l.map((x) => x.id).join()}`;

function Volumen(props: { lista: Clip[] }) {
  return (
    <Deslizador
      nombre="Volumen"
      valor={props.lista[0].volumen}
      max={2}
      paso={0.01}
      texto={`${Math.round(props.lista[0].volumen * 100)} %`}
      alCambiar={(v) => editarClips("Cambiar el volumen", { volumen: Math.abs(v - 1) < 0.03 ? 1 : v }, clave("volumen", props.lista))}
      alVolver={() => editarClips("Cambiar el volumen", { volumen: 1 })}
    />
  );
}
function Fades(props: { lista: Clip[] }) {
  const max = () => Math.min(5, Math.max(...props.lista.map((x) => x.duracion)) / fps());
  return (
    <>
      <Deslizador nombre="Aparece en" valor={props.lista[0].fadeIn / fps()} max={max()} paso={1 / fps()} texto={segundos(props.lista[0].fadeIn / fps())} alCambiar={(v) => editarClips("Cambiar la entrada", { fadeIn: Math.round(v * fps()) }, clave("entra", props.lista))} alVolver={() => editarClips("Cambiar la entrada", { fadeIn: 0 })} />
      <Deslizador nombre="Se va en" valor={props.lista[0].fadeOut / fps()} max={max()} paso={1 / fps()} texto={segundos(props.lista[0].fadeOut / fps())} alCambiar={(v) => editarClips("Cambiar la salida", (x) => ({ fadeOut: Math.min(Math.round(v * fps()), x.duracion - x.fadeIn) }), clave("sale", props.lista))} alVolver={() => editarClips("Cambiar la salida", { fadeOut: 0 })} />
    </>
  );
}

function Deslizador(props: { nombre: string; valor: number; max: number; paso: number; texto: string; alCambiar: (v: number) => void; alVolver?: () => void }) {
  return (
    <label class="deslizador">
      <span>{props.nombre}</span>
      <output>{props.texto}</output>
      <input type="range" min="0" max={props.max} step={props.paso} value={props.valor} onInput={(e) => props.alCambiar(e.currentTarget.valueAsNumber)} onDblClick={() => props.alVolver?.()} />
    </label>
  );
}

const ATAJOS: [string, string][] = [
  ["Espacio", "Reproducir o parar"],
  ["S", "Cortar en el cabezal"],
  ["T", "Transición"],
  ["Supr", "Borrar"],
  ["Mayús Supr", "Borrar y cerrar el hueco"],
  ["← →", "Un cuadro; con Mayús, un segundo"],
  ["↑ ↓", "Corte anterior o siguiente"],
  ["Alt ← →", "Correr lo elegido"],
  ["Ctrl rueda", "Acercar o alejar"],
];
function Atajos() {
  return (
    <div class="atajos">
      <h2>Nada elegido</h2>
      <p>Tocá un clip para cambiarle el volumen, los fundidos o la transición.</p>
      <dl>
        <For each={ATAJOS}>
          {([k, q]) => (
            <>
              <dt>{k}</dt>
              <dd>{q}</dd>
            </>
          )}
        </For>
      </dl>
    </div>
  );
}
