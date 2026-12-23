/** Exportar el corte: formato, calidad y tamaño; mientras sale se puede cerrar el diálogo y seguir trabajando. */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { save } from "@tauri-apps/plugin-dialog";
import { createSignal, For, Show, untrack } from "solid-js";
import { avisar, carpeta, corte, episodio, plano, queFallo } from "../estado";
import { duracionCorte } from "../nucleo/corte";
import { buscarArchivo, nombreEpisodio, type Proyecto } from "../nucleo/modelo";
import { duracion, falta } from "../nucleo/tiempo";
import { Campo, cerrarDialogo, Dialogo } from "../ui";

const FORMATOS = [
  { id: "mp4", nombre: "MP4 (H.264)", extension: "mp4", video: true, para: "Se ve en todos lados: redes, celulares, teles." },
  { id: "mp4-h265", nombre: "MP4 (H.265)", extension: "mp4", video: true, para: "La mitad de peso con la misma calidad. Tarda más y algunos equipos viejos no lo abren." },
  { id: "webm", nombre: "WebM (VP9)", extension: "webm", video: true, para: "Para páginas web. Tarda más." },
  { id: "mov", nombre: "MOV (ProRes)", extension: "mov", video: true, para: "Para seguir en otro editor. Archivos muy grandes." },
  { id: "wav", nombre: "Solo sonido, WAV", extension: "wav", video: false, para: "El sonido entero, sin comprimir." },
  { id: "mp3", nombre: "Solo sonido, MP3", extension: "mp3", video: false, para: "Liviano, para mandar o escuchar." },
];
const CALIDADES = [
  { id: "alta", nombre: "Alta" },
  { id: "buena", nombre: "Buena" },
  { id: "liviana", nombre: "Liviana" },
];

/** Los tamaños se nombran por el lado corto; los dos lados tienen que ser pares. */
export function tamanos(p: Proyecto): { id: string; nombre: string; ancho: number; alto: number }[] {
  const { ancho, alto } = p.ajustes;
  const corto = Math.min(ancho, alto);
  const par = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const l = [corto, 2160, 1440, 1080, 720, 480].filter((n, i, t) => t.indexOf(n) === i);
  return l.map((n) => {
    const [w, h] = [par((ancho * n) / corto), par((alto * n) / corto)];
    return { id: String(n), nombre: `${w} × ${h}${n === corto ? " (el del proyecto)" : ""}`, ancho: w, alto: h };
  });
}

export const [exportando, setExportando] = createSignal<{ avance: number; destino: string; inicio: number } | null>(null);
const nombreDe = (ruta: string) => ruta.split(/[\\/]/).at(-1)!;
const [formato, setFormato] = createSignal(FORMATOS[0].id);
const [calidad, setCalidad] = createSignal("buena");

export function Exportar() {
  const p = untrack(plano);
  const lista = tamanos(p);
  const [tamano, setTamano] = createSignal(lista[0].id);
  const f = () => FORMATOS.find((x) => x.id === formato())!;
  const segundos = () => duracionCorte(corte()) / p.ajustes.fps;

  const exportar = async () => {
    const p = plano();
    const c = p.cortes[episodio()];
    const nombre = (p.tipo === "serie" ? `${p.nombre} - ${nombreEpisodio(p, episodio())}` : p.nombre).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
    const barra = carpeta().includes("\\") ? "\\" : "/";
    const destino = await save({ title: "Exportar", defaultPath: [carpeta(), "exportados", `${nombre}.${f().extension}`].join(barra), filters: [{ name: f().nombre, extensions: [f().extension] }] });
    if (!destino) return;
    const archivos: Record<string, object> = {};
    for (const x of c.clips) {
      const a = buscarArchivo(p, x.archivo)?.archivo;
      if (a) archivos[x.archivo] = { ruta: a.ruta, nombre: a.nombre, tipo: a.tipo, ancho: a.ancho, alto: a.alto, audio: a.audio };
    }
    const t = lista.find((x) => x.id === tamano())!;
    setExportando({ avance: 0, destino, inicio: Date.now() });
    const deja = await listen<number>("exportar:avance", (e) => setExportando((x) => x && { ...x, avance: e.payload }));
    try {
      await invoke("exportar", { pedido: { corte: c, archivos, fps: p.ajustes.fps, ancho: t.ancho, alto: t.alto, formato: formato(), calidad: calidad(), destino } });
      avisar(`Listo: ${nombreDe(destino)}`, "bien", { texto: "Mostrar en la carpeta", hacer: () => void invoke("mostrar", { ruta: destino }).catch((e) => avisar(queFallo(e), "mal")) });
    } catch (e) {
      avisar(queFallo(e), queFallo(e) === "Exportación cancelada" ? "bien" : "mal");
    }
    deja();
    setExportando(null);
  };
  return (
    <Dialogo
      titulo="Exportar"
      ancho={480}
      onSubmit={() => !exportando() && void exportar()}
      pie={
        <Show
          when={exportando()}
          fallback={
            <>
              <span class="nota-pie">Dura {duracion(segundos())}</span>
              <button type="submit" class="b principal">
                Elegir dónde y exportar
              </button>
            </>
          }
        >
          <button type="button" class="b" onClick={() => void invoke("exportar_cancelar")}>
            Cancelar la exportación
          </button>
          <button type="button" class="b principal" onClick={cerrarDialogo}>
            Seguir trabajando
          </button>
        </Show>
      }
    >
      <Show
        when={exportando()}
        fallback={
          <>
            <Campo nombre="Formato" ayuda={f().para}>
              <select value={formato()} onChange={(e) => setFormato(e.currentTarget.value)}>
                <For each={FORMATOS}>{(x) => <option value={x.id}>{x.nombre}</option>}</For>
              </select>
            </Campo>
            <div class="par">
              <Campo nombre="Calidad">
                <select value={calidad()} onChange={(e) => setCalidad(e.currentTarget.value)}>
                  <For each={CALIDADES}>{(x) => <option value={x.id}>{x.nombre}</option>}</For>
                </select>
              </Campo>
              <Show when={f().video}>
                <Campo nombre="Tamaño">
                  <select value={tamano()} onChange={(e) => setTamano(e.currentTarget.value)}>
                    <For each={lista}>{(x) => <option value={x.id}>{x.nombre}</option>}</For>
                  </select>
                </Campo>
              </Show>
            </div>
          </>
        }
      >
        {(x) => (
          <div class="avance">
            <p>{nombreDe(x().destino)}</p>
            <progress max="1" value={x().avance} />
            <p>
              {Math.floor(x().avance * 100)} %{x().avance > 0.03 ? `, falta ${falta(((Date.now() - x().inicio) / 1000 / x().avance) * (1 - x().avance))}` : ""}
            </p>
          </div>
        )}
      </Show>
    </Dialogo>
  );
}
