/** Pantallas de ElevenLabs: elegir la voz de un personaje, generar las voces de los diálogos y crear sonidos. */
import { invoke } from "@tauri-apps/api/core";
import { createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import { callar, crearSonido, cuenta, escuchar, generando, generarVoces, loQueQueda, suena, verCuenta, type Voz } from "../eleven";
import { avisar, cambiar, episodio, plano, proyecto, queFallo } from "../estado";
import { elemento, elementosDe } from "../nucleo/modelo";
import { numero } from "../nucleo/modelos";
import { creditosDe, estadoVoz, lineasDe, textoDeMuestra } from "../nucleo/voces";
import { abrirDialogo, AreaTexto, BotonIcono, Campo, cerrarDialogo, Dialogo } from "../ui";

const ES: Record<string, string> = {
  female: "mujer", male: "hombre", neutral: "neutra", young: "joven", "middle aged": "mediana edad", old: "mayor", argentine: "argentino", "latin american": "latino", mexican: "mexicano", colombian: "colombiano", chilean: "chileno", peruvian: "peruano", venezuelan: "venezolano", peninsular: "de España", castilian: "de España", american: "estadounidense", british: "británico", uruguayan: "uruguayo", standard: "neutro",
};
const enCastellano = (x: string) => { const k = x.toLowerCase().replace(/^es-/, ""); return ES[k] ?? k; };
const rasgos = (v: Voz) => [v.genero, v.edad].filter(Boolean).map(enCastellano).concat(v.acento ? `acento ${enCastellano(v.acento)}` : []).join(", ");

type De = "mias" | "catalogo" | "nueva";
/** `alElegir` corre después de guardar la voz en el personaje. */
export function ElegirVoz(props: { id: string; alElegir?: () => void }) {
  const e = untrack(() => plano().elementos.find((x) => x.id === props.id)!);
  const [de, setDe] = createSignal<De>("mias");
  const usar = (id: string, nombre: string) => {
    cambiar(`Elegir la voz de ${e.nombre}`, (p) => { elemento(p, e.id)!.voz = { id, nombre }; });
    cerrarDialogo();
    props.alElegir?.();
  };
  onSettled(() => {
    void verCuenta();
    return callar;
  });
  return (
    <Dialogo titulo={`La voz de ${e.nombre}`} ancho={640}>
      <div class="pestanas" role="tablist">
        <For each={[["mias", "Mis voces"], ["catalogo", "Catálogo"], ["nueva", "Inventar una"]] as [De, string][]}>
          {([id, nombre]) => (
            <button type="button" role="tab" aria-selected={de() === id ? "true" : "false"} onClick={() => { callar(); setDe(id); }}>
              {nombre}
            </button>
          )}
        </For>
      </div>
      <Show when={de() === "mias"}>
        <Mias usar={usar} elegida={e.voz?.id} />
      </Show>
      <Show when={de() === "catalogo"}>
        <Catalogo usar={usar} elegida={e.voz?.id} />
      </Show>
      <Show when={de() === "nueva"}>
        <Inventar id={e.id} usar={usar} />
      </Show>
    </Dialogo>
  );
}

function ListaVoces(props: { voces: Voz[]; elegida?: string; usar: (id: string, nombre: string) => void }) {
  return (
    <ul class="voces">
      <For each={props.voces} keyed={(v) => v.id}>
        {(v) => (
          <li class={{ activo: v().id === props.elegida }}>
            <BotonIcono de={suena() === v().id ? "parar" : "tocar"} nombre={suena() === v().id ? "Parar" : `Escuchar a ${v().nombre}`} apagado={!v().muestra} onClick={() => escuchar(v().id, v().muestra!)} />
            <span>
              <strong>{v().nombre}</strong>
              <small>{rasgos(v()) || v().descripcion}</small>
            </span>
            <button type="button" class="b" onClick={() => props.usar(v().id, v().nombre)}>
              {v().id === props.elegida ? "Es la suya" : "Usar"}
            </button>
          </li>
        )}
      </For>
    </ul>
  );
}

function Mias(props: { usar: (id: string, nombre: string) => void; elegida?: string }) {
  const [voces, setVoces] = createSignal<Voz[] | string | null>(null);
  onSettled(() => void invoke<{ voces: Voz[] }>("eleven_voces", { catalogo: null }).then((r) => setVoces(r.voces), (e) => setVoces(queFallo(e))));
  return (
    <Show when={voces()} fallback={<p class="muted">Buscando tus voces.</p>}>
      {(v) => (
        <Show when={typeof v() !== "string"} fallback={<p class="error">{v() as string}</p>}>
          <Show when={v().length} fallback={<p class="vacio">Todavía no tenés voces guardadas. Buscá una en el catálogo o inventala.</p>}>
            <ListaVoces voces={v() as Voz[]} elegida={props.elegida} usar={props.usar} />
          </Show>
        </Show>
      )}
    </Show>
  );
}

function Catalogo(props: { usar: (id: string, nombre: string) => void; elegida?: string }) {
  const [texto, setTexto] = createSignal("");
  const [genero, setGenero] = createSignal("");
  const [idioma, setIdioma] = createSignal("es");
  const [voces, setVoces] = createSignal<Voz[]>([]);
  const [mas, setMas] = createSignal(false);
  const [estado, setEstado] = createSignal("Buscando voces.");
  let pagina = 0;
  let turno = 0;
  const buscar = async (sigue: boolean) => {
    const yo = ++turno;
    pagina = sigue ? pagina + 1 : 0;
    if (!sigue) setEstado("Buscando voces.");
    try {
      const r = await invoke<{ voces: Voz[]; mas: boolean }>("eleven_voces", { catalogo: { texto: texto(), genero: genero(), idioma: idioma(), pagina } });
      if (yo !== turno) return;
      setVoces((l) => (sigue ? [...l, ...r.voces.filter((v) => !l.some((x) => x.id === v.id))] : r.voces));
      setMas(r.mas);
      setEstado(sigue || r.voces.length ? "" : "Ninguna voz coincide. Probá con menos palabras.");
    } catch (e) {
      if (yo === turno) setEstado(queFallo(e));
    }
  };
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const pronto = () => {
    clearTimeout(reloj);
    reloj = setTimeout(() => void buscar(false), 350);
  };
  onSettled(() => {
    void buscar(false);
    return () => {
      clearTimeout(reloj);
      turno++;
    };
  });
  return (
    <>
      <div class="filtros">
        <input placeholder="Buscar: grave, narrador, abuela" aria-label="Buscar voces" value={texto()} onInput={(e) => { setTexto(e.currentTarget.value); pronto(); }} />
        <select aria-label="Género" value={genero()} onChange={(e) => { setGenero(e.currentTarget.value); pronto(); }}>
          <option value="">Todas</option>
          <option value="female">Mujer</option>
          <option value="male">Hombre</option>
          <option value="neutral">Neutra</option>
        </select>
        <select aria-label="Idioma" value={idioma()} onChange={(e) => { setIdioma(e.currentTarget.value); pronto(); }}>
          <option value="es">En español</option>
          <option value="en">En inglés</option>
          <option value="pt">En portugués</option>
          <option value="">Cualquier idioma</option>
        </select>
      </div>
      <Show when={!estado()} fallback={<p class="muted">{estado()}</p>}>
        <ListaVoces voces={voces()} elegida={props.elegida} usar={props.usar} />
        <Show when={mas()}>
          <button type="button" class="b solo" onClick={() => void buscar(true)}>
            Ver más voces
          </button>
        </Show>
      </Show>
    </>
  );
}

/** Una voz nueva a partir de una descripción: tres pruebas para escuchar, y se guarda la que guste. */
function Inventar(props: { id: string; usar: (id: string, nombre: string) => void }) {
  const e = untrack(() => plano().elementos.find((x) => x.id === props.id)!);
  const [desc, setDesc] = createSignal(e.descripcion.slice(0, 1000));
  const [pruebas, setPruebas] = createSignal<{ id: string; url: string }[]>([]);
  const [ocupado, setOcupado] = createSignal("");
  const soltar = () => untrack(pruebas).forEach((p) => URL.revokeObjectURL(p.url));
  onSettled(() => soltar);
  const lugares = () => {
    const c = cuenta();
    return c && typeof c !== "string" ? c : null;
  };
  const lleno = () => !!lugares() && lugares()!.voces >= lugares()!.topeVoces;
  const probar = async () => {
    setOcupado("Preparando tres pruebas");
    callar();
    try {
      const l = await invoke<{ id: string; audio: string; tipo: string }[]>("eleven_disenar", { descripcion: desc().trim(), texto: textoDeMuestra(plano(), e.id) });
      soltar();
      setPruebas(l.map((x) => ({ id: x.id, url: URL.createObjectURL(new Blob([Uint8Array.from(atob(x.audio), (c) => c.charCodeAt(0))], { type: x.tipo || "audio/mpeg" })) })));
    } catch (x) {
      avisar(queFallo(x), "mal");
    }
    setOcupado("");
    void verCuenta();
  };
  const guardar = async (id: string) => {
    setOcupado("Guardando la voz");
    try {
      const v = await invoke<Voz>("eleven_guardar_voz", { nombre: e.nombre, descripcion: desc().trim(), id });
      props.usar(v.id, v.nombre || e.nombre);
    } catch (x) {
      avisar(queFallo(x), "mal");
    }
    setOcupado("");
  };
  return (
    <>
      <Campo nombre="Cómo es la voz" ayuda="Edad, género, acento, tono, ritmo y ánimo. Cuanto más concreta, mejor.">
        <AreaTexto minimo={3} nombre="Cómo es la voz" placeholder="Mujer de 60 años, rioplatense, voz ronca y pausada, habla bajo, con humor seco" valor={desc()} alEscribir={setDesc} />
      </Campo>
      <div class="ficha-botones">
        <button type="button" class="b principal" disabled={!!ocupado() || desc().trim().length < 20 || desc().trim().length > 1000} onClick={probar}>
          {ocupado() || (pruebas().length ? "Probar otras tres" : "Escuchar tres pruebas")}
        </button>
      </div>
      <Show when={pruebas().length}>
        <ul class="voces">
          <For each={pruebas()} keyed={(p) => p.id}>
            {(p, i) => (
              <li>
                <BotonIcono de={suena() === p().id ? "parar" : "tocar"} nombre={suena() === p().id ? "Parar" : `Escuchar la prueba ${i() + 1}`} onClick={() => escuchar(p().id, p().url)} />
                <span>
                  <strong>Prueba {i() + 1}</strong>
                </span>
                <button type="button" class="b" disabled={!!ocupado() || lleno()} onClick={() => void guardar(p().id)}>
                  Guardar y usar
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <p class="muted">
        Cada tanda de tres gasta unos 300 créditos. {loQueQueda()} {lugares() ? `Tenés ${lugares()!.voces} de ${lugares()!.topeVoces} lugares para voces ocupados; guardar una usa otro.` : ""}
        {lleno() ? " No queda ninguno: borrá una voz en elevenlabs.io o elegí una del catálogo, que no ocupa lugar." : ""}
      </p>
    </>
  );
}

/** Todas las voces del episodio de una vez. */
export function GenerarVoces(props: { aClaude: () => void }) {
  type Cual = "falta" | "cambio" | "todas";
  const lineas = createMemo(() => lineasDe(proyecto(), episodio()).map((d) => ({ d, estado: estadoVoz(proyecto(), d) })));
  const de = (c: Cual) => lineas().filter((x) => c === "todas" || x.estado === "falta" || (c === "cambio" && x.estado === "cambio")).map((x) => x.d);
  const [cual, setCual] = createSignal<Cual>(untrack(() => (!de("cambio").length ? "todas" : de("cambio").length > de("falta").length ? "cambio" : "falta")));
  const elegidas = () => de(cual());
  const listas = () => elegidas().filter((d) => elemento(proyecto(), d.personaje)?.voz);
  const personajes = () => elementosDe(proyecto(), "personaje", null).filter((e) => elegidas().some((d) => d.personaje === e.id));
  const sinDuenio = () => elegidas().filter((d) => !elemento(proyecto(), d.personaje)).length;
  const cuantas = (n: number) => `${n} ${n === 1 ? "línea" : "líneas"}`;
  onSettled(() => void verCuenta());
  return (
    <Dialogo
      titulo="Generar las voces"
      ancho={600}
      onSubmit={() => {
        const ids = listas().map((d) => d.id);
        if (!ids.length || generando()) return;
        cerrarDialogo();
        void generarVoces(ids);
      }}
      pie={
        <>
          <button type="button" class="enlace nota-pie" onClick={() => { cerrarDialogo(); props.aClaude(); }}>
            Pedírselas a Claude
          </button>
          <button type="submit" class="b principal" disabled={!listas().length || !!generando()}>
            {listas().length === 1 ? "Generar una voz" : listas().length ? `Generar ${listas().length} voces` : "Generar"}
          </button>
        </>
      }
    >
      <Campo nombre="Cuáles">
        <select value={cual()} onChange={(x) => setCual(x.currentTarget.value as Cual)}>
          <option value="falta">Las que no tienen audio ({de("falta").length})</option>
          <Show when={de("cambio").length > de("falta").length}>
            <option value="cambio">Esas y las que cambiaron de texto ({de("cambio").length})</option>
          </Show>
          <option value="todas">Todas ({de("todas").length})</option>
        </select>
      </Campo>
      <ul class="voces">
        <For each={personajes()} keyed={(e) => e.id}>
          {(e) => (
            <li>
              <span>
                <strong>{e().nombre}</strong>
                <small>{cuantas(elegidas().filter((d) => d.personaje === e().id).length)}{e().voz ? `, voz ${e().voz!.nombre}` : ", todavía sin voz"}</small>
              </span>
              <button type="button" class={["b", { principal: !e().voz }]} onClick={() => { const id = e().id; abrirDialogo(() => <ElegirVoz id={id} />); }}>
                {e().voz ? "Cambiar" : "Elegir voz"}
              </button>
            </li>
          )}
        </For>
      </ul>
      <Show when={sinDuenio()}>
        <p class="muted">{cuantas(sinDuenio())} sin personaje: quedan afuera hasta que digas quién habla.</p>
      </Show>
      <p class="modelo-costo">
        <strong>{listas().length ? `Unos ${numero(creditosDe(listas()))} créditos: uno por letra` : "Elegí la voz de quien habla para poder generar"}</strong>
        <span>{loQueQueda()} Lo que ya tiene audio suma una versión, no se pisa.</span>
      </p>
    </Dialogo>
  );
}

const DURA_EFECTO = [1, 2, 3, 5, 8, 10, 15, 20, 30];
const DURA_MUSICA = [10, 15, 30, 45, 60, 90, 120, 180, 240];
/** Créditos por segundo, medidos el 23/12/2026. Un efecto sin duración sale lo mismo que uno de cinco segundos. */
const CUESTA = { efecto: 10, musica: 30 };
const enTiempo = (s: number) => (s < 60 ? `${s} ${s === 1 ? "segundo" : "segundos"}` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}`);

/** Un efecto, un ambiente o una música. Con `id`, suma una versión a ese sonido. */
export function CrearSonido(props: { id?: string }) {
  const e = untrack(() => (props.id ? plano().elementos.find((x) => x.id === props.id) : undefined));
  const previo = e?.archivos.at(-1);
  const [que, setQue] = createSignal<"efecto" | "musica">(previo?.modelo.includes("Music") ? "musica" : "efecto");
  const [texto, setTexto] = createSignal(previo?.prompt || e?.descripcion || "");
  const [dura, setDura] = createSignal<number | null>(null);
  const [bucle, setBucle] = createSignal(false);
  const [sinCanto, setSinCanto] = createSignal(true);
  const [ocupado, setOcupado] = createSignal(false);
  let vivo = true;
  onSettled(() => {
    void verCuenta();
    return () => (vivo = false);
  });
  const tope = () => (que() === "efecto" ? 450 : 4000);
  const crear = async () => {
    const t = texto().trim();
    if (!t || t.length > tope() || ocupado()) return;
    setOcupado(true);
    const bien = await crearSonido(que() === "efecto" ? { que: "efecto", texto: t, segundos: dura(), bucle: bucle() } : { que: "musica", texto: t, segundos: dura() ?? 30, instrumental: sinCanto() }, e?.id ?? null);
    if (!vivo) return;
    setOcupado(false);
    if (bien) cerrarDialogo();
  };
  return (
    <Dialogo
      titulo={e ? `Generar ${e.nombre}` : "Crear un sonido"}
      ancho={560}
      onSubmit={crear}
      pie={
        <>
          <span class="nota-pie">{ocupado() ? "Podés cerrar esto y seguir: se suma solo." : ""}</span>
          <button type="submit" class="b principal" disabled={!texto().trim() || texto().trim().length > tope() || ocupado() || !!generando()}>
            {ocupado() ? "Generando" : "Generar"}
          </button>
        </>
      }
    >
      <div class="pestanas" role="radiogroup" aria-label="Qué crear">
        <button type="button" role="radio" aria-checked={que() === "efecto" ? "true" : "false"} onClick={() => { setQue("efecto"); setDura(null); }}>
          Efecto o ambiente
        </button>
        <button type="button" role="radio" aria-checked={que() === "musica" ? "true" : "false"} onClick={() => { setQue("musica"); setDura(30); }}>
          Música
        </button>
      </div>
      <Campo nombre="Qué se escucha" ayuda={texto().trim().length > tope() ? `Es muy largo: entran ${tope()} letras y hay ${texto().trim().length}.` : undefined}>
        <AreaTexto minimo={3} nombre="Qué se escucha" placeholder={que() === "efecto" ? "Olas suaves contra un muelle de madera, de noche" : "Piano solo, lento y triste, con mucho silencio entre notas"} valor={texto()} alEscribir={setTexto} />
      </Campo>
      <div class="par">
        <Campo nombre="Duración">
          <select value={dura() ?? ""} onChange={(x) => setDura(x.currentTarget.value ? Number(x.currentTarget.value) : null)}>
            <Show when={que() === "efecto"}>
              <option value="">La que haga falta</option>
            </Show>
            <For each={que() === "efecto" ? DURA_EFECTO : DURA_MUSICA}>{(s) => <option value={s} selected={s === dura()}>{enTiempo(s)}</option>}</For>
          </select>
        </Campo>
        <Show
          when={que() === "efecto"}
          fallback={
            <label class="tilde">
              <input type="checkbox" checked={sinCanto()} onChange={(x) => setSinCanto(x.currentTarget.checked)} /> Sin nadie cantando
            </label>
          }
        >
          <label class="tilde">
            <input type="checkbox" checked={bucle()} onChange={(x) => setBucle(x.currentTarget.checked)} /> Que se pueda repetir sin corte
          </label>
        </Show>
      </div>
      <p class="modelo-costo">
        <strong>Unos {numero(CUESTA[que()] * (dura() ?? 5))} créditos</strong>
        <span>{loQueQueda()}</span>
      </p>
    </Dialogo>
  );
}
