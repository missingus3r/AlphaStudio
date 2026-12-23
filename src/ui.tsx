/** Piezas chicas que usan todas las pantallas: íconos, diálogos, preguntas y campos. */
import type { JSX } from "@solidjs/web";
import { createSignal, For, onSettled, Show } from "solid-js";
import { avisos, cerrarAviso } from "./estado";

const TRAZOS = {
  mas: "M8 3v10M3 8h10",
  cerrar: "M4 4l8 8M12 4l-8 8",
  atras: "M10 3L5 8l5 5",
  abajo: "M4 6l4 4 4-4",
  carpeta: "M2 4.5h4l1.5 1.5H14v7H2z",
  buscar: "M7 3a4 4 0 100 8 4 4 0 000-8zM10 10l3.5 3.5",
  basura: "M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5",
  tijera: "M4.5 9.5a2 2 0 100 4 2 2 0 000-4zM11.5 9.5a2 2 0 100 4 2 2 0 000-4zM5.6 9.8L11 2.5M10.4 9.8L5 2.5",
  deshacer: "M3 6.5h6.5a3.5 3.5 0 010 7H6M3 6.5L6 3.5M3 6.5l3 3",
  rehacer: "M13 6.5H6.5a3.5 3.5 0 000 7H10M13 6.5l-3-3M13 6.5l-3 3",
  terminal: "M2.5 3h11v10h-11zM5 6.5L7 8.2 5 10M8.5 10.2h2.5",
  flecha: "M2.5 8h11M10 4.5L13.5 8 10 11.5",
  parlante: "M2.5 6h2.7L8.5 3v10L5.2 10H2.5zM11 5.8c1.2 1.3 1.2 3.1 0 4.4",
  mudo: "M2.5 6h2.7L8.5 3v10L5.2 10H2.5zM11 6l3 4M14 6l-3 4",
  ojo: "M1.5 8C3.5 4.5 12.5 4.5 14.5 8 12.5 11.5 3.5 11.5 1.5 8zM8 6.3a1.7 1.7 0 100 3.4 1.7 1.7 0 000-3.4z",
  ojoNo: "M1.5 8C3.5 4.5 12.5 4.5 14.5 8 12.5 11.5 3.5 11.5 1.5 8zM3 13L13 3",
  ajustes: "M3 5h6M12 5h1M10.5 3.5v3M3 11h1M7 11h6M5.5 9.5v3",
  subir: "M8 13V3M4 7l4-4 4 4",
  bajar: "M8 3v10M4 9l4 4 4-4",
  tocar: "M5 3l8 5-8 5z",
  parar: "M4.5 4.5h7v7h-7z",
  microfono: "M8 2.5a2 2 0 00-2 2v3a2 2 0 004 0v-3a2 2 0 00-2-2zM4 7.5a4 4 0 008 0M8 11.5v2.3",
  separar: "M2 5h5M9 5h5M2 11h12M8 2v6",
} as const;
export type NombreIcono = keyof typeof TRAZOS;
export function Icono(props: { de: NombreIcono; t?: number }) {
  return (
    <svg class="icono" viewBox="0 0 16 16" width={props.t ?? 16} height={props.t ?? 16} aria-hidden="true">
      <path d={TRAZOS[props.de]} />
    </svg>
  );
}

/** Botón de solo ícono: siempre con nombre, para el que pasa el mouse y para el lector de pantalla. */
export function BotonIcono(props: { de: NombreIcono; nombre: string; onClick: (e: MouseEvent) => void; activo?: boolean; apagado?: boolean; class?: string }) {
  return (
    <button type="button" class={["bi", props.class, { activo: !!props.activo }]} title={props.nombre} aria-label={props.nombre} disabled={props.apagado} onClick={(e) => props.onClick(e)}>
      <Icono de={props.de} />
    </button>
  );
}

// ---------- Diálogos ----------

type Contenido = () => JSX.Element;
const [pila, setPila] = createSignal<{ id: number; que: Contenido; alCerrar?: () => void }[]>([]);
let nDialogo = 0;
export const hayDialogo = () => pila().length > 0;
export function abrirDialogo(que: Contenido, alCerrar?: () => void): number {
  const id = ++nDialogo;
  setPila((l) => [...l, { id, que, alCerrar }]);
  return id;
}
export function cerrarDialogo(): void {
  const u = pila().at(-1);
  setPila((l) => l.slice(0, -1));
  u?.alCerrar?.();
}

export function Dialogos() {
  onSettled(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && pila().length) {
        e.stopPropagation();
        cerrarDialogo();
      }
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  });
  return (
    <For each={pila()} keyed={(d) => d.id}>
      {(d) => (
        <div class="fondo-dialogo" onPointerDown={(e) => e.target === e.currentTarget && cerrarDialogo()}>
          {d().que()}
        </div>
      )}
    </For>
  );
}

/** Marco de un diálogo. `pie` son los botones. */
export function Dialogo(props: { titulo: string; children: JSX.Element; pie?: JSX.Element; ancho?: number; onSubmit?: () => void }) {
  let marco!: HTMLFormElement;
  onSettled(() => {
    const primero = marco.querySelector<HTMLElement>("[data-foco], .cuerpo input, .cuerpo textarea, .cuerpo select, footer button");
    primero?.focus();
    if (primero instanceof HTMLInputElement) primero.select();
  });
  return (
    <form
      ref={(el) => (marco = el)}
      class="dialogo"
      role="dialog"
      aria-label={props.titulo}
      style={{ width: `${props.ancho ?? 460}px` }}
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmit?.();
      }}
    >
      <header>
        <h2>{props.titulo}</h2>
        <BotonIcono de="cerrar" nombre="Cerrar" onClick={cerrarDialogo} />
      </header>
      <div class="cuerpo">{props.children}</div>
      <Show when={props.pie}>
        <footer>{props.pie}</footer>
      </Show>
    </form>
  );
}

/** Pregunta de sí o no. Cerrar el diálogo es que no. */
export function preguntar(o: { titulo: string; texto: string; si: string; no?: string }): Promise<boolean> {
  return new Promise((listo) => {
    let r = false;
    abrirDialogo(
      () => (
        <Dialogo
          titulo={o.titulo}
          ancho={420}
          onSubmit={() => {
            r = true;
            cerrarDialogo();
          }}
          pie={
            <>
              <button type="button" class="b" onClick={cerrarDialogo}>
                {o.no ?? "Cancelar"}
              </button>
              <button type="submit" class="b principal" data-foco>
                {o.si}
              </button>
            </>
          }
        >
          <p>{o.texto}</p>
        </Dialogo>
      ),
      () => listo(r),
    );
  });
}

export function Campo(props: { nombre: string; children: JSX.Element; ayuda?: string }) {
  return (
    <label class="campo">
      <span>{props.nombre}</span>
      {props.children}
      <Show when={props.ayuda}>
        <small>{props.ayuda}</small>
      </Show>
    </label>
  );
}

/** Texto que crece con lo que se escribe. */
export function AreaTexto(props: { valor: string; alEscribir: (v: string) => void; placeholder?: string; class?: string; minimo?: number; nombre?: string }) {
  return (
    <textarea
      class={["area", props.class]}
      rows={props.minimo ?? 1}
      placeholder={props.placeholder}
      aria-label={props.nombre ?? props.placeholder}
      value={props.valor}
      spellcheck="true"
      onInput={(e) => props.alEscribir(e.currentTarget.value)}
    />
  );
}

export function Avisos() {
  return (
    <div class="avisos" aria-live="polite">
      <For each={avisos()} keyed={(a) => a.id}>
        {(a) => (
          <div class={["aviso", a().tipo]}>
            <span>{a().texto}</span>
            <Show when={a().accion}>
              {(x) => (
                <button
                  type="button"
                  onClick={() => {
                    x().hacer();
                    cerrarAviso(a().id);
                  }}
                >
                  {x().texto}
                </button>
              )}
            </Show>
            <Show when={a().tipo === "mal"}>
              <BotonIcono de="cerrar" nombre="Cerrar el aviso" onClick={() => cerrarAviso(a().id)} />
            </Show>
          </div>
        )}
      </For>
    </div>
  );
}

/** Menú chico pegado a un botón. Se cierra al elegir, con Escape o al tocar afuera. */
export function Menu(props: { boton: (abierto: () => boolean) => JSX.Element; nombre: string; children: JSX.Element; class?: string; derecha?: boolean }) {
  const [abierto, setAbierto] = createSignal(false);
  let caja!: HTMLDivElement;
  onSettled(() => {
    const afuera = (e: PointerEvent) => {
      if (abierto() && !caja.contains(e.target as Node)) setAbierto(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAbierto(false);
    };
    window.addEventListener("pointerdown", afuera, true);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", afuera, true);
      window.removeEventListener("keydown", esc);
    };
  });
  return (
    <div class={["menu", props.class]} ref={(el) => (caja = el)}>
      <button type="button" class="menu-boton" title={props.nombre} aria-label={props.nombre} aria-expanded={abierto() ? "true" : "false"} onClick={() => setAbierto(!abierto())}>
        {props.boton(abierto)}
      </button>
      <Show when={abierto()}>
        <div class={["menu-lista", { derecha: !!props.derecha }]} role="menu" onClick={() => setAbierto(false)}>
          {props.children}
        </div>
      </Show>
    </div>
  );
}

/** Arrastre con el puntero: llama a `mover` con lo que se movió y a `soltar` al final. Escape o perder el puntero cancela. */
export function arrastrar(e: PointerEvent, o: { mover: (dx: number, dy: number, e: PointerEvent) => void; soltar?: (movio: boolean, e: PointerEvent | null) => void; umbral?: number }): void {
  const el = e.currentTarget as HTMLElement;
  const { clientX, clientY, pointerId } = e;
  let movio = false;
  const mueve = (m: PointerEvent) => {
    if (m.pointerId !== pointerId) return;
    const [dx, dy] = [m.clientX - clientX, m.clientY - clientY];
    if (!movio && Math.hypot(dx, dy) < (o.umbral ?? 3)) return;
    if (!movio) el.setPointerCapture(pointerId);
    movio = true;
    o.mover(dx, dy, m);
  };
  const fin = (m: PointerEvent | null) => {
    window.removeEventListener("pointermove", mueve);
    window.removeEventListener("pointerup", suelta);
    window.removeEventListener("pointercancel", cancela);
    if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
    o.soltar?.(movio, m);
  };
  const suelta = (m: PointerEvent) => m.pointerId === pointerId && fin(m);
  const cancela = (m: PointerEvent) => m.pointerId === pointerId && fin(null);
  window.addEventListener("pointermove", mueve);
  window.addEventListener("pointerup", suelta);
  window.addEventListener("pointercancel", cancela);
}
