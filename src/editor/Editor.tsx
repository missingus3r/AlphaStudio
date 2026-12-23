/** El editor: archivos, visor, propiedades y la línea de tiempo. */
import { createEffect, createSignal, deep, For, onSettled, Show, untrack } from "solid-js";
import { elegirEImportar } from "../acciones";
import { abierto, cambiarCorte, corte, cortePlano, episodio, miniaturaDe, paraVisor, plano, proyecto } from "../estado";
import { corteVecino, duracionCorte, moverClips } from "../nucleo/corte";
import { archivoPrincipal, CLASES, elementosDe, type Clase, type Elemento } from "../nucleo/modelo";
import { codigo, duracion } from "../nucleo/tiempo";
import { abrirDialogo, arrastrar, BotonIcono, hayDialogo, Icono } from "../ui";
import { Exportar, exportando } from "./Exportar";
import { Inspector } from "./Inspector";
import { LineaTiempo } from "./LineaTiempo";
import { borrar, cabezal, camara, conMotor, cortar, elegirTodo, elMotor, fps, hacerIndice, iman, irA, laLinea, ponerEn, seleccion, separarSonido, setCabezal, setIman, setSeleccion, setTocando, setTrayendo, tocando, tocarOParar, transicion, trayendo, vinculadosDe } from "./mesa";
import { Motor } from "./motor";

/** El visor no necesita más que esto; la exportación sale siempre al tamaño entero. */
const LADO_VISOR = 1280;

export function Editor() {
  let lienzo!: HTMLCanvasElement;
  let salida: HTMLElement | undefined;
  const indice = hacerIndice();
  const medidores = new Map<string, HTMLElement>();
  const [alto, setAlto] = createSignal(Math.max(220, Number(localStorage.getItem("alphastudio.altoLinea")) || 404));
  const k = () => Math.min(1, LADO_VISOR / Math.max(proyecto().ajustes.ancho, proyecto().ajustes.alto));

  onSettled(() =>
    untrack(() => {
      const nivel = (el: HTMLElement | undefined, v: number) => {
        if (!el) return;
        // En decibeles: de -48 a 0. Pasado de 0 se ve en rojo.
        const x = v > 0.004 ? Math.min(1, 1 + (20 * Math.log10(v)) / 48) : 0;
        el.style.setProperty("--nivel", x.toFixed(3));
        el.classList.toggle("pasado", v > 1);
      };
      const m = new Motor(lienzo.getContext("2d", { alpha: false })!, {
        archivo: (id) => indice().get(id)?.archivo,
        url: paraVisor,
        alMover: setCabezal,
        alCambiar: setTocando,
        niveles: (p, s) => {
          for (const [id, el] of medidores) nivel(el, p.get(id) ?? 0);
          nivel(salida, s);
        },
      });
      conMotor(m);
      m.poner(cortePlano(), fps());
      m.irA(Math.min(cabezal(), duracionCorte(cortePlano())));
      if (import.meta.env.DEV) Object.assign(window, { __motor: m, __mesa: { camara, cabezal, irA, seleccion, setSeleccion } });
      return () => {
        conMotor(null);
        m.cerrar();
        setTocando(false);
      };
    }),
  );
  // Cambió el corte, llegó una copia liviana o se cambió de medidas: que el visor se entere.
  createEffect(
    () => {
      deep(corte());
      for (const x of corte().clips) {
        const a = indice().get(x.archivo)?.archivo;
        if (a) paraVisor(a);
      }
      return [k(), proyecto().ajustes.ancho, proyecto().ajustes.alto, fps()];
    },
    () => untrack(() => { if (abierto()) elMotor()?.poner(cortePlano(), fps()); }),
  );
  createEffect(episodio, () => {
    setSeleccion([]);
    elMotor()?.irA(0);
  }, { defer: true });

  onSettled(() => {
    const tecla = (e: KeyboardEvent) =>
      untrack(() => {
        const t = e.target as HTMLElement;
        if (hayDialogo() || !abierto() || t.closest(".terminal") || (t.closest("input:not([type=range]), textarea, select") && e.key !== "Escape")) return;
        const c = cortePlano();
        const hacer = ((): (() => void) | undefined => {
          if (e.ctrlKey) return e.key.toLowerCase() === "a" ? elegirTodo : undefined;
          const paso = e.shiftKey ? fps() : 1;
          switch (e.key) {
            case " ": return tocarOParar;
            case "ArrowLeft": return () => (e.altKey ? correr(-paso) : irA(cabezal() - paso));
            case "ArrowRight": return () => (e.altKey ? correr(paso) : irA(cabezal() + paso));
            case "ArrowUp": return () => irA(corteVecino(c, cabezal(), -1));
            case "ArrowDown": return () => irA(corteVecino(c, cabezal(), 1));
            case "Home": return () => irA(0);
            case "End": return () => irA(duracionCorte(c));
            case "Delete": case "Backspace": return () => borrar(e.shiftKey);
            case "Escape": return () => setSeleccion([]);
            case "s": case "S": return cortar;
            case "t": case "T": return () => transicion();
            case "i": case "I": return () => void setIman(!iman());
            case "Z": return () => laLinea.actual?.verTodo();
          }
        })();
        if (!hacer) return;
        e.preventDefault();
        // Con el foco en un botón, el espacio también lo apretaría.
        (document.activeElement as HTMLElement | null)?.blur();
        hacer();
      });
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  });
  const correr = (n: number) => {
    if (!seleccion().length) return;
    const r = moverClips(cortePlano(), vinculadosDe(seleccion()), n);
    if (r) cambiarCorte("Mover clips", r, "correr");
  };

  return (
    <div class="editor">
      <div class="editor-arriba">
        <Archivos />
        <section class="visor" aria-label="Visor">
          <div class="visor-marco">
            <canvas ref={(el) => (lienzo = el)} width={Math.round(proyecto().ajustes.ancho * k())} height={Math.round(proyecto().ajustes.alto * k())} onClick={tocarOParar} />
          </div>
          <div class="transporte">
            <span class="codigo">{codigo(cabezal(), fps())}</span>
            <span class="transporte-botones">
              <button type="button" class="bi" title="Corte anterior (flecha arriba)" aria-label="Corte anterior" onClick={() => irA(corteVecino(cortePlano(), cabezal(), -1))}>
                <svg class="icono lleno" viewBox="0 0 16 16" width="16" height="16"><path d="M4 3h1.6v10H4zM13 3v10L6.5 8z" /></svg>
              </button>
              <button type="button" class="bi tocar" title={tocando() ? "Parar (espacio)" : "Reproducir (espacio)"} aria-label={tocando() ? "Parar" : "Reproducir"} onClick={tocarOParar}>
                <svg class="icono lleno" viewBox="0 0 16 16" width="20" height="20"><path d={tocando() ? "M4 3h3v10H4zM9 3h3v10H9z" : "M4.5 2.5v11l9-5.5z"} /></svg>
              </button>
              <button type="button" class="bi" title="Corte siguiente (flecha abajo)" aria-label="Corte siguiente" onClick={() => irA(corteVecino(cortePlano(), cabezal(), 1))}>
                <svg class="icono lleno" viewBox="0 0 16 16" width="16" height="16"><path d="M10.4 3H12v10h-1.6zM3 3v10l6.5-5z" /></svg>
              </button>
            </span>
            <span class="codigo total">{codigo(duracionCorte(corte()), fps())}</span>
            <span class="medidor salida" aria-hidden="true" ref={(el) => (salida = el)} />
          </div>
        </section>
        <Inspector indice={indice()} />
      </div>
      <div
        class="tirador-alto"
        onPointerDown={(e) => {
          const antes = alto();
          arrastrar(e, {
            mover: (_dx, dy) => setAlto(Math.min(window.innerHeight * 0.7, Math.max(200, antes - dy))),
            soltar: () => localStorage.setItem("alphastudio.altoLinea", String(Math.round(alto()))),
          });
        }}
      />
      <div class="editor-abajo" style={{ height: `${alto()}px` }}>
        <div class="herramientas">
          <button type="button" class="b" title="Cortar en el cabezal (S)" onClick={cortar}>
            <Icono de="tijera" /> Cortar
          </button>
          <button type="button" class="b" title="Fundido con el clip de al lado (T)" onClick={() => transicion()}>
            Transición
          </button>
          <button type="button" class="b" title="Pasar el sonido de un video a una pista de audio" onClick={separarSonido}>
            <Icono de="separar" /> Separar sonido
          </button>
          <button type="button" class="b" disabled={!seleccion().length} title="Borrar (Supr). Con Mayús, además cierra el hueco" onClick={(e) => borrar(e.shiftKey)}>
            <Icono de="basura" /> Borrar
          </button>
          <button type="button" class={["b", { activo: iman() }]} aria-pressed={iman() ? "true" : "false"} title="Los clips se pegan a los cortes y al cabezal (I). Con Alt apretado, al revés" onClick={() => setIman(!iman())}>
            Imán
          </button>
          <span class="hueco" />
          <button type="button" class="b" title="Ver el corte entero (Mayús+Z)" onClick={() => laLinea.actual?.verTodo()}>
            Ver todo
          </button>
          <button type="button" class="bi" title="Alejar (Ctrl y rueda)" aria-label="Alejar" onClick={() => laLinea.actual?.acercar(1 / 1.4)}>
            <svg class="icono" viewBox="0 0 16 16" width="16" height="16"><path d="M3 8h10" /></svg>
          </button>
          <BotonIcono de="mas" nombre="Acercar (Ctrl y rueda)" onClick={() => laLinea.actual?.acercar(1.4)} />
          <span class="aire" />
          <button type="button" class="b principal" disabled={!corte().clips.length && !exportando()} onClick={() => abrirDialogo(() => <Exportar />)}>
            Exportar
          </button>
        </div>
        <LineaTiempo indice={indice()} medidores={medidores} />
      </div>
      <Show when={trayendo()}>
        {(t) => (
          <div class="fantasma" style={{ transform: `translate(${t().x + 10}px, ${t().y + 10}px)` }}>
            {plano().elementos.find((e) => e.id === t().ids[0])?.nombre}
          </div>
        )}
      </Show>
    </div>
  );
}

/** El material del proyecto, para arrastrar a la línea de tiempo. */
function Archivos() {
  const [filtro, setFiltro] = createSignal<Clase>("escena");
  const [busca, setBusca] = createSignal("");
  const lista = () => elementosDe(proyecto(), filtro(), episodio()).filter((e) => e.nombre.toLowerCase().includes(busca().trim().toLowerCase()));
  const usado = (e: Elemento) => corte().clips.some((x) => e.archivos.some((a) => a.id === x.archivo));
  return (
    <aside class="archivos" aria-label="Archivos">
      <div class="archivos-clases" role="tablist">
        <For each={CLASES}>
          {(c) => (
            <button type="button" role="tab" data-clase={c.clase} class={{ activo: filtro() === c.clase }} aria-selected={filtro() === c.clase ? "true" : "false"} onClick={() => setFiltro(c.clase)}>
              <i class="cinta" />
              {c.varios}
            </button>
          )}
        </For>
      </div>
      <div class="archivos-barra">
        <input placeholder="Buscar" aria-label="Buscar archivos" value={busca()} onInput={(e) => setBusca(e.currentTarget.value)} />
        <BotonIcono de="mas" nombre="Sumar archivos" onClick={() => elegirEImportar(filtro())} />
      </div>
      <ul>
        <For each={lista()} keyed={(e) => e.id}>
          {(e) => {
            const a = () => archivoPrincipal(e());
            return (
              <li>
                <button
                  type="button"
                  data-clase={e().clase}
                  class={{ usado: usado(e()), vacio: !a() }}
                  title={a() ? `${e().nombre}\nArrastralo a la línea de tiempo, o doble clic para ponerlo en el cabezal` : `${e().nombre} todavía no tiene archivo`}
                  onDblClick={() => ponerEn([e().id], undefined, cabezal())}
                  onPointerDown={(x) => {
                    if (x.button !== 0 || !a()) return;
                    const id = e().id;
                    arrastrar(x, {
                      umbral: 5,
                      mover: (_dx, _dy, m) => setTrayendo({ ids: [id], x: m.clientX, y: m.clientY }),
                      soltar: (movio, m) => {
                        setTrayendo(null);
                        if (movio && m) laLinea.actual?.soltar([id], m.clientX, m.clientY);
                      },
                    });
                  }}
                >
                  <span class="mini">
                    <Show when={miniaturaDe(e())} fallback={a()?.tipo === "audio" ? <Icono de="parlante" /> : null}>
                      {(m) => <img src={m()} alt="" draggable="false" />}
                    </Show>
                  </span>
                  <span class="nombre">{e().nombre}</span>
                  <small>{a()?.duracion ? duracion(a()!.duracion) : ""}</small>
                </button>
              </li>
            );
          }}
        </For>
      </ul>
      <Show when={!lista().length}>
        <p class="vacio">{busca() ? "Nada coincide con la búsqueda." : CLASES.find((c) => c.clase === filtro())!.vacio}</p>
      </Show>
    </aside>
  );
}
