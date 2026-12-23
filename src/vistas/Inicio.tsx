/** La primera pantalla: cada proyecto es una fila con su tira de cuadros. */
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { createSignal, For, onSettled, Show } from "solid-js";
import { abrirProyecto, avisar, queFallo, urlDe } from "../estado";
import { nuevoProyecto, type Proyecto } from "../nucleo/modelo";
import { FPS_POSIBLES } from "../nucleo/tiempo";
import { abrirDialogo, BotonIcono, Campo, cerrarDialogo, Dialogo, Icono } from "../ui";

interface Resumen {
  ruta: string;
  abierto: number;
  esta: boolean;
  id: string;
  nombre: string;
  tipo: Proyecto["tipo"];
  episodios: number;
  elementos: number;
  cuadros: string[];
}

export const TAMANOS = [
  { id: "1920x1080", nombre: "Horizontal 16:9", ancho: 1920, alto: 1080 },
  { id: "3840x2160", nombre: "Horizontal 16:9 en 4K", ancho: 3840, alto: 2160 },
  { id: "1920x804", nombre: "Cine 2,39:1", ancho: 1920, alto: 804 },
  { id: "1080x1920", nombre: "Vertical 9:16", ancho: 1080, alto: 1920 },
  { id: "1080x1080", nombre: "Cuadrado", ancho: 1080, alto: 1080 },
];

function cuando(ms: number): string {
  const dias = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86_400_000);
  if (dias <= 0) return "Abierto hoy";
  if (dias === 1) return "Abierto ayer";
  if (dias < 30) return `Abierto hace ${dias} días`;
  return `Abierto el ${new Date(ms).toLocaleDateString("es-UY")}`;
}
const queEs = (r: Resumen) => (r.tipo === "serie" ? `Serie, ${r.episodios} ${r.episodios === 1 ? "episodio" : "episodios"}` : "Película");

export function Inicio() {
  const [lista, setLista] = createSignal<Resumen[] | null>(null);
  const [ffmpeg, setFfmpeg] = createSignal("");
  const [abriendo, setAbriendo] = createSignal("");
  const cargar = () => invoke<Resumen[]>("proyectos").then(setLista, (e) => { setLista([]); avisar(queFallo(e), "mal"); });
  onSettled(() => {
    void cargar();
    invoke("ffmpeg_info").catch((e) => setFfmpeg(queFallo(e)));
  });
  const abrir = async (ruta: string) => {
    if (abriendo()) return;
    setAbriendo(ruta);
    await abrirProyecto(ruta).catch((e) => avisar(queFallo(e), "mal"));
    setAbriendo("");
  };
  const elegir = async () => {
    const r = await open({ directory: true, title: "Abrir la carpeta de un proyecto" });
    if (r) await abrir(r);
  };
  const olvidar = async (r: Resumen) => {
    await invoke("proyecto_olvidar", { ruta: r.ruta }).catch((e) => avisar(queFallo(e), "mal"));
    avisar(`${r.nombre} ya no está en la lista. Su carpeta sigue en ${r.ruta}.`);
    void cargar();
  };
  return (
    <div class="inicio">
      <header class="inicio-cabeza">
        <h1>Proyectos</h1>
        <button type="button" class="b" onClick={elegir}>
          <Icono de="carpeta" /> Abrir carpeta
        </button>
        <button type="button" class="b principal" onClick={() => abrirDialogo(() => <Nuevo />)}>
          <Icono de="mas" /> Proyecto nuevo
        </button>
      </header>
      <Show when={ffmpeg()}>
        <p class="franja-aviso">{ffmpeg()}</p>
      </Show>
      <Show when={lista()}>
        {(l) => (
          <Show
            when={l().length}
            fallback={
              <div class="vacio-inicio">
                <p>Acá van a estar tus películas y series.</p>
                <p>Un proyecto guarda todo junto en una carpeta: las fotos de los personajes, los sets, los storyboards, los diálogos, los videos y el corte.</p>
              </div>
            }
          >
            <ul class="obras">
              <For each={l()} keyed={(r) => r.ruta}>
                {(r) => (
                  <li class={["obra", { ausente: !r().esta, abriendo: abriendo() === r().ruta }]}>
                    <button type="button" class="obra-abrir" disabled={!r().esta} onClick={() => abrir(r().ruta)} title={r().ruta}>
                      <span class="obra-datos">
                        <strong>{r().nombre}</strong>
                        <span>{r().esta ? queEs(r()) : "No encuentro la carpeta"}</span>
                        <span>{r().esta ? cuando(r().abierto) : r().ruta}</span>
                      </span>
                      <span class="tira" aria-hidden="true">
                        <For each={r().cuadros}>{(c) => <img src={urlDe(r().id, c)} alt="" loading="lazy" draggable="false" />}</For>
                      </span>
                    </button>
                    <BotonIcono class="obra-olvidar" de="cerrar" nombre="Sacar de la lista (la carpeta no se borra)" onClick={() => olvidar(r())} />
                  </li>
                )}
              </For>
            </ul>
          </Show>
        )}
      </Show>
    </div>
  );
}

function Nuevo() {
  const [nombre, setNombre] = createSignal("");
  const [tipo, setTipo] = createSignal<Proyecto["tipo"]>("pelicula");
  const [tamano, setTamano] = createSignal(TAMANOS[0].id);
  const [fps, setFps] = createSignal(24);
  const [donde, setDonde] = createSignal("");
  const [ocupado, setOcupado] = createSignal(false);
  onSettled(() => {
    void invoke<string>("carpeta_comun").then(setDonde);
  });
  const crear = async () => {
    const n = nombre().trim();
    if (!n || ocupado()) return;
    setOcupado(true);
    const t = TAMANOS.find((x) => x.id === tamano())!;
    try {
      const datos = JSON.stringify(nuevoProyecto(n, tipo(), { ancho: t.ancho, alto: t.alto, fps: fps() }));
      const ruta = await invoke<string>("proyecto_crear", { donde: donde(), nombre: n, datos });
      await abrirProyecto(ruta);
      cerrarDialogo();
    } catch (e) {
      avisar(queFallo(e), "mal");
    }
    setOcupado(false);
  };
  return (
    <Dialogo
      titulo="Proyecto nuevo"
      onSubmit={crear}
      pie={
        <>
          <button type="button" class="b" onClick={cerrarDialogo}>
            Cancelar
          </button>
          <button type="submit" class="b principal" disabled={!nombre().trim() || ocupado()}>
            Crear
          </button>
        </>
      }
    >
      <Campo nombre="Nombre">
        <input value={nombre()} onInput={(e) => setNombre(e.currentTarget.value)} maxlength="80" />
      </Campo>
      <div class="opciones" role="radiogroup" aria-label="Qué es">
        <button type="button" role="radio" aria-checked={tipo() === "pelicula" ? "true" : "false"} onClick={() => setTipo("pelicula")}>
          <strong>Película</strong>
          <span>Un solo corte</span>
        </button>
        <button type="button" role="radio" aria-checked={tipo() === "serie" ? "true" : "false"} onClick={() => setTipo("serie")}>
          <strong>Serie</strong>
          <span>Temporadas y episodios que comparten personajes y sets</span>
        </button>
      </div>
      <div class="par">
        <Campo nombre="Imagen">
          <select value={tamano()} onChange={(e) => setTamano(e.currentTarget.value)}>
            <For each={TAMANOS}>{(t) => <option value={t.id}>{t.nombre}</option>}</For>
          </select>
        </Campo>
        <Campo nombre="Cuadros por segundo">
          <select value={fps()} onChange={(e) => setFps(Number(e.currentTarget.value))}>
            <For each={FPS_POSIBLES}>{(f) => <option value={f}>{f}</option>}</For>
          </select>
        </Campo>
      </div>
      <Campo nombre="Se guarda en">
        <span class="con-boton">
          <input readonly value={donde()} tabindex="-1" />
          <button
            type="button"
            class="b"
            onClick={async () => {
              const r = await open({ directory: true, defaultPath: donde(), title: "Dónde guardar el proyecto" });
              if (r) setDonde(r);
            }}
          >
            Cambiar
          </button>
        </span>
      </Campo>
    </Dialogo>
  );
}
