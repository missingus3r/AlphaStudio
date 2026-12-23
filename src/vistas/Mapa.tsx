/** El mapa: cada elemento es una tarjeta y las flechas dicen de dónde salió cada cosa. */
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { separar, unir, verElemento } from "../acciones";
import { abierto, avisar, cambiar, elegido, episodio, miniaturaDe, proyecto, setElegido } from "../estado";
import { ALTO, ANCHO, cadena, curva, encuadrar, llegadas, ordenar, puestos } from "../nucleo/mapa";
import { archivoPrincipal, CLASES, elemento, elementosDe, type Elemento, type Enlace } from "../nucleo/modelo";
import { arrastrar, BotonIcono, hayDialogo, Icono } from "../ui";

export function Mapa() {
  let lienzo!: HTMLDivElement;
  const [cam, setCam] = createSignal({ x: 40, y: 40, z: 1 });
  const [linea, setLinea] = createSignal<{ de: string; x: number; y: number } | null>(null);
  const [flecha, setFlecha] = createSignal<string | null>(null);
  const [moviendo, setMoviendo] = createSignal<{ id: string; dx: number; dy: number } | null>(null);
  const lista = createMemo(() => elementosDe(proyecto(), null, episodio()));
  const base = createMemo(() => puestos(proyecto(), lista()));
  const pos = (id: string) => {
    const p = base().get(id) ?? { x: 0, y: 0 };
    const m = moviendo();
    return m?.id === id ? { x: p.x + m.dx, y: p.y + m.dy } : p;
  };
  const enlaces = createMemo(() => {
    const ids = new Set(lista().map((e) => e.id));
    return proyecto().enlaces.filter((l) => ids.has(l.de) && ids.has(l.a));
  });
  /** Con algo elegido, su cadena entera queda encendida y lo demás se apaga. */
  const encendidos = createMemo(() => (elegido() && lista().some((e) => e.id === elegido()) ? cadena(proyecto().enlaces, elegido()!) : null));

  const aMundo = (x: number, y: number) => {
    const r = lienzo.getBoundingClientRect();
    const c = cam();
    return { x: (x - r.left - c.x) / c.z, y: (y - r.top - c.y) / c.z };
  };
  const verTodo = () => {
    const r = lienzo.getBoundingClientRect();
    setCam(encuadrar([...base().values()], r.width, r.height));
  };
  const zoom = (k: number, x?: number, y?: number) => {
    const r = lienzo.getBoundingClientRect();
    const [cx, cy] = [(x ?? r.left + r.width / 2) - r.left, (y ?? r.top + r.height / 2) - r.top];
    setCam((c) => {
      const z = Math.min(2, Math.max(0.15, c.z * k));
      return { z, x: cx - ((cx - c.x) * z) / c.z, y: cy - ((cy - c.y) * z) / c.z };
    });
  };

  onSettled(() => {
    verTodo();
    const rueda = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || !e.shiftKey) zoom(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
      else setCam((c) => ({ ...c, x: c.x - e.deltaY }));
    };
    lienzo.addEventListener("wheel", rueda, { passive: false });
    const tecla = (e: KeyboardEvent) => {
      if (hayDialogo() || !abierto() || (e.target as HTMLElement).closest("input, textarea, select, .terminal")) return;
      if ((e.key === "Delete" || e.key === "Backspace") && flecha()) {
        const l = proyecto().enlaces.find((x) => x.id === flecha());
        if (l) separar(l.de, l.a);
        setFlecha(null);
      }
      if (e.key === "Escape") {
        setFlecha(null);
        setElegido(null);
      }
    };
    window.addEventListener("keydown", tecla);
    return () => {
      lienzo.removeEventListener("wheel", rueda);
      window.removeEventListener("keydown", tecla);
    };
  });

  const mover = (e: PointerEvent, id: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const z = cam().z;
    arrastrar(e, {
      mover: (dx, dy) => setMoviendo({ id, dx: dx / z, dy: dy / z }),
      soltar: (movio) => {
        if (!movio) {
          setFlecha(null);
          setElegido(elegido() === id ? null : id);
          return;
        }
        const p = pos(id);
        const todos = [...base()];
        cambiar("Mover en el mapa", (q) => {
          // Los que nunca se movieron quedan fijos donde se ven: si no, se correrían al sumar algo.
          for (const [k, v] of todos) q.mapa[k] ??= { ...v };
          q.mapa[id] = { x: Math.round(p.x), y: Math.round(p.y) };
        });
        setMoviendo(null);
      },
    });
  };
  const tender = (e: PointerEvent, de: string) => {
    e.stopPropagation();
    arrastrar(e, {
      umbral: 0,
      mover: (_dx, _dy, m) => setLinea({ de, ...aMundo(m.clientX, m.clientY) }),
      soltar: (_m, x) => {
        setLinea(null);
        const a = x && document.elementsFromPoint(x.clientX, x.clientY).map((k) => k.closest<HTMLElement>("[data-tarjeta]")?.dataset.tarjeta).find(Boolean);
        if (a && a !== de && !unir(de, a)) avisar("Ya están unidos.", "mal");
      },
    });
  };
  const salida = (id: string) => ({ x: pos(id).x + ANCHO, y: pos(id).y + ALTO / 2 });
  const alturas = createMemo(() => llegadas(enlaces(), (id) => pos(id).y));
  const llegada = (l: Enlace) => ({ x: pos(l.a).x, y: pos(l.a).y + (alturas().get(l.id) ?? ALTO / 2) });

  return (
    <div class="mapa">
      <div
        class="mapa-lienzo"
        ref={(el) => (lienzo = el)}
        onPointerDown={(e) => {
          if (e.button > 1) return;
          const c = cam();
          arrastrar(e, {
            mover: (dx, dy) => setCam({ ...c, x: c.x + dx, y: c.y + dy }),
            soltar: (movio) => {
              if (movio) return;
              setElegido(null);
              setFlecha(null);
            },
          });
        }}
      >
        <div class="mapa-mundo" style={{ transform: `translate(${cam().x}px, ${cam().y}px) scale(${cam().z})` }}>
          <svg class="flechas" width="1" height="1">
            <For each={enlaces()} keyed={(l) => l.id}>
              {(l) => {
                const d = () => curva(salida(l().de), llegada(l()));
                return (
                  <g
                    class={["flecha", { elegida: flecha() === l().id, apagada: !!encendidos() && !(encendidos()!.has(l().de) && encendidos()!.has(l().a)) }]}
                    data-clase={elemento(proyecto(), l().de)?.clase}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setFlecha(l().id);
                    }}
                  >
                    <path class="toque" d={d()} />
                    <path class="trazo" d={d()} />
                    <circle cx={llegada(l()).x} cy={llegada(l()).y} r="4" />
                  </g>
                );
              }}
            </For>
            <Show when={linea()}>{(l) => <path class="tendiendo" d={curva(salida(l().de), l())} />}</Show>
          </svg>
          <For each={lista()} keyed={(e) => e.id}>
            {(e) => <Nodo e={e()} x={pos(e().id).x} y={pos(e().id).y} apagado={!!encendidos() && !encendidos()!.has(e().id)} mover={(x) => mover(x, e().id)} tender={(x) => tender(x, e().id)} />}
          </For>
        </div>
      </div>
      <Show when={!lista().length}>
        <p class="mapa-vacio">Cuando sumes material va a aparecer acá, para unir cada video con las fotos, los sets y las viñetas de donde salió.</p>
      </Show>
      <div class="mapa-barra">
        <button type="button" class="b" onClick={() => { cambiar("Ordenar el mapa", (p) => { Object.assign(p.mapa, ordenar(p, elementosDe(p, null, episodio()))); }); setTimeout(verTodo, 0); }}>
          Ordenar
        </button>
        <button type="button" class="b" onClick={verTodo}>
          Ver todo
        </button>
        <BotonIcono de="mas" nombre="Acercar" onClick={() => zoom(1.25)} />
        <span class="zoom">{Math.round(cam().z * 100)} %</span>
        <button type="button" class="bi" title="Alejar" aria-label="Alejar" onClick={() => zoom(0.8)}>
          <svg class="icono" viewBox="0 0 16 16" width="16" height="16"><path d="M3 8h10" /></svg>
        </button>
      </div>
      <div class="mapa-leyenda">
        <For each={CLASES}>{(c) => <span data-clase={c.clase}><i class="cinta" />{c.varios}</span>}</For>
        <span class="ayuda">Para unir, arrastrá desde el punto de la derecha de una tarjeta hasta otra.</span>
      </div>
      <Show when={proyecto().enlaces.find((l) => l.id === flecha())}>
        {(l) => (
          <div class="mapa-accion">
            <span>
              {elemento(proyecto(), l().de)?.nombre} → {elemento(proyecto(), l().a)?.nombre}
            </span>
            <button type="button" class="b" onClick={() => { separar(l().de, l().a); setFlecha(null); }}>
              Quitar la flecha
            </button>
          </div>
        )}
      </Show>
    </div>
  );
}

function Nodo(props: { e: Elemento; x: number; y: number; apagado: boolean; mover: (e: PointerEvent) => void; tender: (e: PointerEvent) => void }) {
  return (
    <div
      class={["nodo", { elegido: elegido() === props.e.id, apagado: props.apagado }]}
      data-tarjeta={props.e.id}
      data-clase={props.e.clase}
      style={{ transform: `translate(${props.x}px, ${props.y}px)`, width: `${ANCHO}px`, height: `${ALTO}px` }}
      onPointerDown={(e) => props.mover(e)}
      onDblClick={() => verElemento(props.e.id)}
      title={`${props.e.nombre}\nDoble clic: abrir la ficha`}
    >
      <span class="cuadro">
        <Show when={miniaturaDe(props.e)} fallback={archivoPrincipal(props.e)?.tipo === "audio" ? <Icono de="parlante" t={20} /> : <span class="sin-imagen">Sin archivo</span>}>
          {(m) => <img src={m()} alt="" draggable="false" />}
        </Show>
      </span>
      <span class="pie-ficha">
        <i class="cinta" />
        <span class="nombre">{props.e.nombre}</span>
      </span>
      <span class="boca" onPointerDown={(e) => props.tender(e)} title="Arrastrá hasta otra tarjeta para unirlas" />
    </div>
  );
}
