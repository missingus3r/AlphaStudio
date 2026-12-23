/** Los diálogos del episodio, con forma de guion: cada línea sabe de qué escena es, quién la dice y con qué audio. */
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import { alCorte } from "../acciones";
import { generando, generarVoces, pararVoces } from "../eleven";
import { avisar, cambiar, episodio, miniaturaDe, plano, proyecto, queFallo, reproducible } from "../estado";
import { guionATexto, igual, parsearGuion, porEscena } from "../nucleo/guion";
import { archivoPrincipal, crearElemento, elemento, elementosDe, nombreEpisodio, nuevoId, type Dialogo as Linea, type Proyecto } from "../nucleo/modelo";
import { creditosDe, estadoVoz } from "../nucleo/voces";
import { escribirEnTerminal } from "../terminal/puente";
import { abrirDialogo, AreaTexto, BotonIcono, cerrarDialogo, Dialogo, Icono, Menu } from "../ui";
import { ElegirVoz, GenerarVoces } from "./Eleven";

export function Dialogos() {
  const grupos = createMemo(() => porEscena(proyecto(), episodio()));
  const escenas = () => elementosDe(proyecto(), "escena", episodio());
  const sinLineas = () => escenas().filter((e) => !grupos().some((g) => g.escena === e.id));

  const nueva = (escena: string | null, despues?: Linea) => {
    const id = nuevoId();
    const personaje = despues ? quienSigue(plano(), despues) : null;
    cambiar("Línea nueva", (p) => {
      const mios = p.dialogos.filter((d) => d.episodio === episodio()).sort((a, b) => a.orden - b.orden);
      const enEscena = mios.filter((d) => d.escena === escena);
      const tras = despues ? mios.findIndex((d) => d.id === despues.id) : mios.indexOf(enEscena.at(-1)!);
      mios.splice(tras < 0 ? mios.length : tras + 1, 0, { id, episodio: episodio(), escena, personaje, texto: "", acotacion: "", audio: null, orden: 0 });
      mios.forEach((d, i) => (d.orden = i + 1));
      p.dialogos = [...p.dialogos.filter((d) => d.episodio !== episodio()), ...mios];
    });
    setTimeout(() => document.querySelector<HTMLTextAreaElement>(`[data-linea="${id}"] textarea`)?.focus(), 30);
  };
  const exportar = async () => {
    const p = plano();
    const r = await save({ title: "Guardar el guion", defaultPath: `${p.nombre} - guion.txt`, filters: [{ name: "Texto", extensions: ["txt"] }] });
    if (!r) return;
    await invoke("guardar_como", { destino: r, texto: guionATexto(p, episodio()) }).then(() => avisar("Guion guardado."), (e) => avisar(queFallo(e), "mal"));
  };
  const voces = () => {
    const p = plano();
    const faltan = p.dialogos.filter((d) => d.episodio === episodio() && d.texto.trim() && !d.audio).sort((a, b) => a.orden - b.orden);
    if (!faltan.length) return avisar("Todas las líneas ya tienen su audio.");
    escribirEnTerminal(
      [
        `Generá las voces de ${faltan.length === 1 ? "esta línea" : `estas ${faltan.length} líneas`} de «${p.nombre}», una por archivo, con una voz distinta y siempre la misma para cada personaje:`,
        ...faltan.map((d, i) => `${i + 1}. ${elemento(p, d.personaje)?.nombre ?? "Sin nombre"}${d.acotacion ? ` (${d.acotacion})` : ""}: ${d.texto}`),
        'Sumalas como elementos de clase "sonido" con la referencia al personaje, como dice CLAUDE.md. Antes de generar, decime cuánto cuesta.',
      ].join("\n"),
    );
  };
  return (
    <div class="dialogos">
      <div class="material-barra">
        <h2 class="guion-titulo">{proyecto().tipo === "serie" ? nombreEpisodio(proyecto(), episodio()) : "Diálogos"}</h2>
        <span class="hueco" />
        <button type="button" class="b" onClick={() => abrirDialogo(() => <Pegar />)}>
          Pegar un guion
        </button>
        <button type="button" class="b" disabled={!grupos().length} onClick={exportar}>
          Guardar como texto
        </button>
        <Show
          when={generando()?.linea}
          fallback={
            <button type="button" class="b principal" disabled={!grupos().length || !!generando()} onClick={() => abrirDialogo(() => <GenerarVoces aClaude={voces} />)}>
              Generar las voces
            </button>
          }
        >
          <button type="button" class="b" onClick={pararVoces}>
            Parar de generar
          </button>
        </Show>
      </div>
      <div class="hoja-marco">
        <article class="hoja">
          <For each={grupos()} keyed={(g) => g.escena ?? "sin"}>
            {(g) => (
              <section>
                <header class="encabezado">
                  <Show when={miniaturaDe(elemento(proyecto(), g().escena))}>{(m) => <img src={m()} alt="" draggable="false" />}</Show>
                  <h3>{elemento(proyecto(), g().escena)?.nombre ?? "Sin escena"}</h3>
                  <button type="button" class="enlace" onClick={() => nueva(g().escena)}>
                    Sumar línea
                  </button>
                </header>
                <For each={g().lineas} keyed={(d) => d.id}>
                  {(d) => <LineaGuion d={d()} siguiente={() => nueva(d().escena, d())} />}
                </For>
              </section>
            )}
          </For>
          <Show when={!grupos().length}>
            <div class="vacio-guion">
              <p>Escribí la primera línea, o pegá un guion que ya tengas.</p>
              <button type="button" class="b principal" onClick={() => nueva(escenas()[0]?.id ?? null)}>
                Escribir una línea
              </button>
            </div>
          </Show>
          <Show when={sinLineas().length > 0 && grupos().length > 0}>
            <footer class="otras-escenas">
              <span>Escenas sin diálogo:</span>
              <For each={sinLineas()} keyed={(e) => e.id}>
                {(e) => (
                  <button type="button" class="b" onClick={() => nueva(e().id)}>
                    {e().nombre}
                  </button>
                )}
              </For>
            </footer>
          </Show>
        </article>
      </div>
    </div>
  );
}

/** En una charla de a dos, la línea que sigue es del otro: el último que habló antes, o si no el que habla después. */
function quienSigue(p: Proyecto, d: Linea): string | null {
  const otros = p.dialogos.filter((x) => x.episodio === d.episodio && x.escena === d.escena && x.personaje && x.personaje !== d.personaje).sort((a, b) => a.orden - b.orden);
  return (otros.findLast((x) => x.orden < d.orden) ?? otros[0])?.personaje ?? null;
}

function LineaGuion(props: { d: Linea; siguiente: () => void }) {
  const [suena, setSuena] = createSignal(false);
  let audio: HTMLAudioElement | undefined;
  const editar = (que: string, c: Partial<Linea>, junta = true) => {
    const id = props.d.id;
    cambiar(que, (p) => { Object.assign(p.dialogos.find((x) => x.id === id)!, c); }, junta ? `linea:${id}:${Object.keys(c)[0]}` : "");
  };
  const mover = (hacia: 1 | -1) => {
    const { id, episodio: ep, escena } = props.d;
    cambiar("Mover una línea", (p) => {
      const l = p.dialogos.filter((x) => x.episodio === ep && x.escena === escena).sort((a, b) => a.orden - b.orden);
      const i = l.findIndex((x) => x.id === id);
      const o = l[i + hacia];
      if (o) [l[i].orden, o.orden] = [o.orden, l[i].orden];
    });
  };
  const tocar = () => {
    if (suena()) return void audio?.pause();
    const a = archivoPrincipal(elemento(proyecto(), props.d.audio));
    const u = a && reproducible(a);
    if (!u) return avisar("Ese audio todavía no se puede escuchar.", "mal");
    audio = new Audio(u);
    audio.onended = audio.onpause = () => setSuena(false);
    void audio.play().then(() => setSuena(true), (e) => avisar(queFallo(e), "mal"));
  };
  onSettled(() => () => audio?.pause());
  const voz = () => estadoVoz(proyecto(), props.d);
  const generar = () => {
    const { id, personaje } = props.d;
    if (!personaje) return avisar("Primero decí quién habla en esta línea.", "mal");
    if (elemento(proyecto(), personaje)?.voz) return void generarVoces([id]);
    abrirDialogo(() => <ElegirVoz id={personaje} alElegir={() => void generarVoces([id])} />);
  };
  const enCurso = () => generando()?.linea === props.d.id;
  return (
    <div class={["linea", { generando: enCurso() }]} data-linea={props.d.id}>
      <div class="linea-quien">
        <select
          aria-label="Quién lo dice"
          class={{ falta: !props.d.personaje }}
          value={props.d.personaje ?? ""}
          onChange={(e) => {
            const v = e.currentTarget.value;
            if (v !== "+") return editar("Cambiar quién habla", { personaje: v || null }, false);
            e.currentTarget.value = props.d.personaje ?? "";
            const id = props.d.id;
            cambiar("Personaje nuevo", (p) => {
              const x = crearElemento(p, "personaje", `Personaje ${p.elementos.filter((k) => k.clase === "personaje").length + 1}`, null);
              p.elementos.push(x);
              p.dialogos.find((k) => k.id === id)!.personaje = x.id;
            });
          }}
        >
          <option value="">¿Quién habla?</option>
          <For each={elementosDe(proyecto(), "personaje", episodio())} keyed={(e) => e.id}>
            {(e) => <option value={e().id} selected={e().id === props.d.personaje}>{e().nombre}</option>}
          </For>
          <option value="+">Personaje nuevo</option>
        </select>
        <span class={["acotacion", { vacia: !props.d.acotacion }]}>
          <input aria-label="Acotación" placeholder="acotación" value={props.d.acotacion} onInput={(e) => editar("Cambiar una acotación", { acotacion: e.currentTarget.value })} />
        </span>
      </div>
      <AreaTexto
        nombre="Texto"
        class="linea-texto"
        placeholder="Lo que dice"
        valor={props.d.texto}
        alEscribir={(v) => (v.endsWith("\n\n") ? (editar("Cambiar una línea", { texto: v.trimEnd() }), props.siguiente()) : editar("Cambiar una línea", { texto: v }))}
      />
      <div class="linea-botones">
        <Show when={voz() !== "lista" && props.d.texto.trim()}>
          <BotonIcono de="microfono" class={voz()} nombre={enCurso() ? "Generando la voz" : `${voz() === "cambio" ? "El texto cambió. Rehacer" : "Generar"} la voz (${creditosDe([props.d])} créditos)`} apagado={!!generando()} onClick={generar} />
        </Show>
        <Show when={props.d.audio && elemento(proyecto(), props.d.audio)}>
          <BotonIcono de="parlante" nombre={suena() ? "Parar" : "Escuchar"} activo={suena()} onClick={tocar} />
        </Show>
        <Menu nombre="Más de esta línea" boton={() => <Icono de="abajo" />} derecha>
          <button type="button" role="menuitem" onClick={() => abrirDialogo(() => <Enlazar d={props.d} />)}>
            Escena y audio
          </button>
          <Show when={voz() === "lista" && props.d.texto.trim() && !generando()}>
            <button type="button" role="menuitem" onClick={generar}>
              Rehacer la voz ({creditosDe([props.d])} créditos)
            </button>
          </Show>
          <Show when={props.d.audio}>
            <button type="button" role="menuitem" onClick={() => alCorte([props.d.audio!])}>
              Poner el audio en el corte
            </button>
          </Show>
          <button type="button" role="menuitem" onClick={() => mover(-1)}>
            Subir
          </button>
          <button type="button" role="menuitem" onClick={() => mover(1)}>
            Bajar
          </button>
          <button type="button" role="menuitem" onClick={() => { const id = props.d.id; cambiar("Borrar una línea", (p) => { p.dialogos = p.dialogos.filter((x) => x.id !== id); }); }}>
            Borrar
          </button>
        </Menu>
      </div>
    </div>
  );
}

function Enlazar(props: { d: Linea }) {
  const d = untrack(() => plano().dialogos.find((x) => x.id === props.d.id)!);
  const [escena, setEscena] = createSignal(d.escena ?? "");
  const [audio, setAudio] = createSignal(d.audio ?? "");
  return (
    <Dialogo
      titulo="Escena y audio de la línea"
      onSubmit={() => {
        cambiar("Unir una línea", (p) => { Object.assign(p.dialogos.find((x) => x.id === d.id)!, { escena: escena() || null, audio: audio() || null }); });
        cerrarDialogo();
      }}
      pie={<button type="submit" class="b principal">Guardar</button>}
    >
      <blockquote>{d.texto || "Línea vacía"}</blockquote>
      <label class="campo">
        <span>Escena</span>
        <select value={escena()} onChange={(e) => setEscena(e.currentTarget.value)}>
          <option value="">Sin escena</option>
          <For each={elementosDe(plano(), "escena", episodio())}>{(e) => <option value={e.id}>{e.nombre}</option>}</For>
        </select>
      </label>
      <label class="campo">
        <span>Audio</span>
        <select value={audio()} onChange={(e) => setAudio(e.currentTarget.value)}>
          <option value="">Sin audio</option>
          <For each={elementosDe(plano(), "sonido", episodio())}>{(e) => <option value={e.id}>{e.nombre}</option>}</For>
        </select>
      </label>
    </Dialogo>
  );
}

/** Pegar un guion entero: crea los personajes y las escenas que falten. */
function Pegar() {
  const [texto, setTexto] = createSignal("");
  const lineas = createMemo(() => parsearGuion(texto()));
  const nuevos = () => {
    const vistos = plano().elementos.filter((e) => e.clase === "personaje").map((e) => e.nombre);
    const antes = vistos.length;
    for (const l of lineas()) if (!vistos.some((n) => igual(n, l.personaje))) vistos.push(l.personaje);
    return vistos.length - antes;
  };
  const lindo = (n: string) => (n === n.toUpperCase() ? n.toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()) : n);
  const sumar = () => {
    const ep = episodio();
    cambiar("Pegar un guion", (p) => {
      const deNombre = (c: "personaje" | "escena", n: string) => {
        if (!n) return null;
        let e = p.elementos.find((x) => x.clase === c && igual(x.nombre, n) && (x.episodio === null || x.episodio === ep));
        if (!e) p.elementos.push((e = crearElemento(p, c, c === "personaje" ? lindo(n) : n, c === "escena" ? ep : null)));
        return e.id;
      };
      let orden = p.dialogos.reduce((m, d) => Math.max(m, d.orden), 0);
      for (const l of lineas()) p.dialogos.push({ id: nuevoId(), episodio: ep, escena: deNombre("escena", l.escena), personaje: deNombre("personaje", l.personaje), texto: l.texto, acotacion: l.acotacion, audio: null, orden: ++orden });
    });
    cerrarDialogo();
  };
  return (
    <Dialogo
      titulo="Pegar un guion"
      ancho={680}
      onSubmit={() => lineas().length && sumar()}
      pie={
        <>
          <span class="nota-pie">
            {texto().trim() ? `${lineas().length} ${lineas().length === 1 ? "línea" : "líneas"}${nuevos() ? `, ${nuevos()} ${nuevos() === 1 ? "personaje nuevo" : "personajes nuevos"}` : ""}` : ""}
          </span>
          <button type="submit" class="b principal" disabled={!lineas().length}>
            Sumar al final
          </button>
        </>
      }
    >
      <p>
        Sirve «Nombre: texto» o el formato de guion, con el nombre en mayúsculas y el texto abajo. INT., EXT. o Escena abren una escena.
      </p>
      <textarea class="pegar" rows="14" aria-label="Guion" value={texto()} onInput={(e) => setTexto(e.currentTarget.value)} />
    </Dialogo>
  );
}
