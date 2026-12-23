/** La línea de tiempo: a la izquierda las pistas (volumen, mudo, solo); a la derecha un lienzo con la regla y los clips. */
import { createEffect, createMemo, createSignal, deep, For, onSettled, Show, untrack } from "solid-js";
import { abierto, avisar, cambiarCorte, corte, cortePlano, derivadosDe, proyecto, url } from "../estado";
import { agregarPista, cambiarClips, cambiarPista, conVinculos, duracionCorte, fin, imanes, moverClips, pegar, pistasDe, quitarPista, recortar, solape, type Clip, type Corte, type Pista } from "../nucleo/corte";
import { gananciaPista } from "../nucleo/mezcla";
import { archivoPrincipal, elemento, type Clase } from "../nucleo/modelo";
import { dondeCae } from "../nucleo/montar";
import { codigo } from "../nucleo/tiempo";
import { arrastrar, BotonIcono, Icono, Menu } from "../ui";
import { alturaVolumen, aCuadro, altoTotal, aPx, CINTA, enRectangulo, ENTRE, filas, pasoRegla, perillas, REGLA, tocar, volumenEn, type Camara, type Fila } from "./linea";
import { cabezal, camara, fps, iman, irA, laLinea, largo, nombreTransicion, ponerEn, seleccion, setCamara, setSeleccion, tocando, trayendo, type Duenio } from "./mesa";

const COLOR: Record<Clase, string> = { personaje: "#F0876A", set: "#6FBF8B", objeto: "#63C2C6", storyboard: "#F0C95A", escena: "#6AA9F0", sonido: "#C79BF2" };
const ZOOM_MAXIMO = 60;
const CERCA = 9;

// ---------- Tiras y ondas ----------

const tiras = new Map<string, HTMLImageElement>();
const ondas = new Map<string, Uint8Array | null>();
function tira(u: string, listo: () => void): HTMLImageElement | null {
  let i = tiras.get(u);
  if (!i) {
    i = new Image();
    i.onload = listo;
    i.src = u;
    tiras.set(u, i);
  }
  return i.complete && i.naturalWidth ? i : null;
}
function onda(u: string, listo: () => void): Uint8Array | null {
  const o = ondas.get(u);
  if (o === undefined) {
    ondas.set(u, null);
    fetch(u)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => (ondas.set(u, new Uint8Array(b)), listo()))
      .catch((e) => console.warn("onda:", e));
  }
  return o ?? null;
}

export function LineaTiempo(props: { indice: Map<string, Duenio>; medidores: Map<string, HTMLElement> }) {
  let lienzo!: HTMLCanvasElement;
  let marco!: HTMLDivElement;
  const [medida, setMedida] = createSignal({ w: 0, h: 0 });
  const [guia, setGuia] = createSignal<number | null>(null);
  const [rect, setRect] = createSignal<[number, number, number, number] | null>(null);
  const [etiqueta, setEtiqueta] = createSignal<{ x: number; y: number; texto: string } | null>(null);
  const [llegadas, setLlegadas] = createSignal(0);
  let pedido = 0;

  const minimo = () => Math.min(2, (medida().w - 40) / Math.max(fps() * 10, duracionCorte(corte()) * 1.05));
  const limitar = (v: Camara): Camara => {
    const total = duracionCorte(cortePlano()) * v.zoom;
    return { zoom: v.zoom, x: Math.max(0, Math.min(v.x, Math.max(0, total - medida().w * 0.4))), y: Math.max(0, Math.min(v.y, altoTotal(cortePlano()) - medida().h)) };
  };
  const verTodo = () => {
    const d = Math.max(duracionCorte(cortePlano()), fps() * 10);
    setCamara({ zoom: Math.min(ZOOM_MAXIMO, (medida().w - 40) / d), x: 0, y: 0 });
  };
  const acercar = (k: number, px?: number) => {
    setCamara((v) => {
      const zoom = Math.min(ZOOM_MAXIMO, Math.max(untrack(minimo), v.zoom * k));
      const en = px ?? Math.min(Math.max(0, aPx(untrack(cabezal), v)), untrack(medida).w);
      return untrack(() => limitar({ ...v, zoom, x: ((en + v.x) / v.zoom) * zoom - en }));
    });
  };

  // ---------- Dibujar ----------

  function pintar() {
    const { w, h } = medida();
    const c = lienzo.getContext("2d")!;
    const dpr = devicePixelRatio || 1;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = "#1c1c1c";
    c.fillRect(0, 0, w, h);
    const v = camara();
    if (!v.zoom) return;
    const k = cortePlano();
    const sel = new Set(seleccion());
    const total = duracionCorte(k);
    c.save();
    c.beginPath();
    c.rect(0, REGLA, w, h - REGLA);
    c.clip();
    for (const f of filas(k)) {
      const y = f.y - v.y;
      if (y > h || y + f.alto < REGLA) continue;
      c.fillStyle = "#262626";
      c.fillRect(0, y, w, f.alto);
      const apagada = f.pista.tipo === "video" ? f.pista.oculta : gananciaPista(k, f.pista) === 0;
      const suyos = k.clips.filter((x) => x.pista === f.pista.id).sort((a, b) => a.inicio - b.inicio);
      for (const x of suyos) if (aPx(fin(x), v) > -2 && aPx(x.inicio, v) < w + 2) clip(c, x, f, y, v, w, sel.has(x.id), apagada);
      for (const x of suyos) union(c, k, x, f, y, v, w);
    }
    // Después del final no hay película.
    const xf = aPx(total, v);
    if (total && xf < w) {
      c.fillStyle = "rgba(0,0,0,.28)";
      c.fillRect(xf, REGLA, w - xf, h);
    }
    c.restore();
    regla(c, v, w);
  }

  function regla(c: CanvasRenderingContext2D, v: Camara, w: number) {
    c.fillStyle = "#303030";
    c.fillRect(0, 0, w, REGLA);
    const paso = pasoRegla(v.zoom, fps());
    const menor = paso >= fps() ? paso / (paso === fps() ? 4 : 5) : 1;
    c.font = "600 11px Bahnschrift, 'Segoe UI', sans-serif";
    c.textBaseline = "top";
    for (let q = Math.floor(aCuadro(0, v) / paso) * paso; aPx(q, v) < w; q += paso) {
      const x = Math.round(aPx(q, v)) + 0.5;
      c.fillStyle = "#6e6e6e";
      c.fillRect(x - 0.5, 14, 1, REGLA - 14);
      if (menor * v.zoom > 5) for (let m = 1; m * menor < paso; m++) c.fillRect(Math.round(aPx(q + m * menor, v)), REGLA - 6, 1, 6);
      c.fillStyle = "#bdbdbd";
      const t = codigo(q, fps());
      // Sin las horas mientras sean cero; los cuadros, solo si la marca los necesita.
      const corto = (t.startsWith("00:") ? t.slice(3) : t).slice(0, paso < fps() ? undefined : -3);
      c.fillText(corto, x + 4, 3);
    }
  }

  function clip(c: CanvasRenderingContext2D, x: Clip, f: Fila, y: number, v: Camara, w: number, elegido: boolean, apagada: boolean) {
    const d = props.indice.get(x.archivo);
    const color = d ? COLOR[d.elemento.clase] : "#8a8a8a";
    const [a, b] = [aPx(x.inicio, v), aPx(fin(x), v)];
    const ancho = Math.max(2, b - a - 1);
    const dv = derivadosDe(x.archivo);
    c.save();
    if (apagada) c.globalAlpha = 0.4;
    c.beginPath();
    c.roundRect(a, y, ancho, f.alto, 3);
    c.clip();
    c.fillStyle = "#3a3a3a";
    c.fillRect(a, y, ancho, f.alto);
    const [cy, ch] = [y + CINTA, f.alto - CINTA];
    if (f.pista.tipo === "video") {
      const u = d?.archivo.tipo === "imagen" ? url(dv?.miniatura) : url(dv?.tira);
      const img = u ? tira(u, () => setLlegadas((n) => n + 1)) : null;
      if (img && d) {
        const n = d.archivo.tipo === "imagen" ? 1 : dv!.cuadros;
        const [fw, fh] = [img.naturalWidth / n, img.naturalHeight];
        const paso = Math.max(12, (fw / fh) * ch);
        const cuadros = Math.max(1, d.archivo.duracion * fps());
        for (let i = Math.max(0, Math.floor(-a / paso)); a + i * paso < Math.min(b, w); i++) {
          const medio = x.desde + ((i + 0.5) * paso) / v.zoom;
          const q = Math.min(n - 1, Math.max(0, Math.floor((medio / cuadros) * n)));
          c.drawImage(img, q * fw, 0, fw, fh, a + i * paso, cy, paso, ch);
        }
      }
    }
    const uo = d?.archivo.audio && !x.mudo ? url(dv?.onda) : undefined;
    const o = uo ? onda(uo, () => setLlegadas((n) => n + 1)) : null;
    if (o) {
      const alto = f.pista.tipo === "audio" ? ch - 4 : 15;
      const base = y + f.alto - 2;
      if (f.pista.tipo === "video") {
        c.fillStyle = "rgba(0,0,0,.5)";
        c.fillRect(a, base - alto - 1, ancho, alto + 3);
      }
      c.fillStyle = f.pista.tipo === "audio" ? color : "rgba(255,255,255,.72)";
      const porPx = 100 / fps() / v.zoom;
      const x0 = Math.round(a); // columnas enteras: si no, se ven más claras o más oscuras según dónde caen
      const desde = (x.desde / fps()) * 100;
      for (let px = Math.max(0, -x0); px < ancho && x0 + px < w; px++) {
        const [i, j] = [Math.floor(desde + px * porPx), Math.floor(desde + (px + 1) * porPx)];
        let m = 0;
        for (let q = i; q <= j && q < o.length; q++) if (o[q] > m) m = o[q];
        const hh = Math.max(1, Math.min(1, (m / 255) * x.volumen) * alto);
        c.fillRect(x0 + px, base - hh, 1, hh);
      }
    }
    // Lo que se va con el fade queda en sombra.
    c.fillStyle = "rgba(0,0,0,.55)";
    c.strokeStyle = "rgba(255,255,255,.85)";
    c.lineWidth = 1;
    for (const [n, x0, dir] of [[x.fadeIn, a, 1], [x.fadeOut, b - 1, -1]] as const) {
      if (!n) continue;
      const x1 = x0 + dir * n * v.zoom;
      c.beginPath();
      c.moveTo(x0, y + f.alto);
      c.lineTo(x1, cy);
      c.lineTo(x0, cy);
      c.fill();
      c.beginPath();
      c.moveTo(x0, y + f.alto);
      c.lineTo(x1, cy);
      c.stroke();
    }
    if (f.pista.tipo === "audio" && ancho > 20) {
      const yv = alturaVolumen(x.volumen, f) - f.y + y;
      c.fillStyle = "rgba(255,255,255,.7)";
      c.fillRect(a, Math.round(yv), ancho, 1);
    }
    // La cinta con el nombre.
    c.fillStyle = color;
    c.fillRect(a, y, ancho, CINTA);
    if (ancho > 26) {
      c.fillStyle = "#1c1c1c";
      c.font = "600 11.5px 'Segoe UI Variable Text', 'Segoe UI', sans-serif";
      c.textBaseline = "middle";
      // Con el clip elegido, el nombre deja lugar para la perilla del fundido.
      const tx = Math.max(a, 0) + (elegido && ancho >= 44 && a > -20 && x.fadeIn * v.zoom < 40 ? 20 : 6);
      c.save();
      c.beginPath();
      c.rect(tx, y, Math.max(0, a + ancho - tx - 4), CINTA);
      c.clip();
      c.fillText(d?.elemento.nombre ?? "Falta el archivo", tx, y + CINTA / 2 + 0.5);
      c.restore();
    }
    if (elegido && ancho >= 44) {
      const p = perillas(x, v);
      c.fillStyle = "#fff";
      c.strokeStyle = "#1c1c1c";
      for (const px of [p.entra, p.sale]) {
        c.beginPath();
        c.arc(px, y + CINTA / 2, 4.5, 0, 7);
        c.fill();
        c.stroke();
      }
    }
    c.restore();
    if (elegido) {
      c.strokeStyle = "#fff";
      c.lineWidth = 2;
      c.beginPath();
      c.roundRect(a + 1, y + 1, ancho - 2, f.alto - 2, 3);
      c.stroke();
    }
  }

  /** La transición: el pedazo compartido por dos clips. */
  function union(c: CanvasRenderingContext2D, k: Corte, x: Clip, f: Fila, y: number, v: Camara, w: number) {
    const s = solape(k, x);
    if (!s) return;
    const [a, b] = [aPx(x.inicio, v), aPx(x.inicio + s.cuadros, v)];
    if (b < 0 || a > w) return;
    c.fillStyle = "rgba(28,28,28,.72)";
    c.fillRect(a, y + CINTA, b - a, f.alto - CINTA);
    c.strokeStyle = "#ededed";
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(a, y + f.alto);
    c.lineTo(b, y + CINTA);
    c.moveTo(a, y + CINTA);
    c.lineTo(b, y + f.alto);
    c.stroke();
    if (f.pista.tipo === "video" && b - a > 74) {
      c.font = "11px 'Segoe UI', sans-serif";
      const t = nombreTransicion(x.transicion);
      const tw = c.measureText(t).width;
      if (tw + 12 < b - a) {
        c.fillStyle = "#1c1c1c";
        c.fillRect((a + b - tw) / 2 - 5, y + f.alto / 2 - 1, tw + 10, 17);
        c.fillStyle = "#ededed";
        c.textBaseline = "middle";
        c.fillText(t, (a + b - tw) / 2, y + f.alto / 2 + 8);
      }
    }
  }

  createEffect(
    () => {
      deep(corte());
      for (const x of corte().clips) derivadosDe(x.archivo);
      return [props.indice, camara(), seleccion(), medida(), llegadas()];
    },
    () => {
      cancelAnimationFrame(pedido);
      pedido = requestAnimationFrame(() => abierto() && untrack(pintar));
    },
  );
  // Al reproducir, la ventana va dando vuelta de página para no perder el cabezal.
  createEffect(cabezal, (q) => {
    if (!untrack(tocando)) return;
    const v = untrack(camara);
    const px = aPx(q, v);
    if (px > untrack(medida).w - 30 || px < 0) setCamara({ ...v, x: Math.max(0, q * v.zoom - 60) });
  });

  // ---------- Tocar ----------

  const local = (e: { clientX: number; clientY: number }) => {
    const r = lienzo.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const cursor = (e: PointerEvent) => {
    if (e.buttons) return;
    const p = local(e);
    const t = tocar(cortePlano(), camara(), p.x, p.y);
    lienzo.style.cursor = { regla: "col-resize", vacio: "default", clip: "grab", inicio: "ew-resize", fin: "ew-resize", fadeIn: "pointer", fadeOut: "pointer", volumen: "ns-resize" }[t.zona];
  };

  function bajar(e: PointerEvent) {
    if (e.button === 1) {
      const v = camara();
      return arrastrar(e, { mover: (dx, dy) => setCamara(limitar({ ...v, x: v.x - dx, y: v.y - dy })) });
    }
    if (e.button !== 0) return;
    (document.activeElement as HTMLElement | null)?.blur();
    const p = local(e);
    const base = cortePlano();
    const v = camara();
    const t = tocar(base, v, p.x, p.y);
    const clave = `arrastre:${crypto.randomUUID()}`;
    const cerca = Math.max(1, Math.round(CERCA / v.zoom));
    if (t.zona === "regla") {
      irA(Math.round(t.cuadro));
      return arrastrar(e, { umbral: 0, mover: (_x, _y, m) => irA(Math.round(aCuadro(local(m).x, camara()))) });
    }
    if (!t.clip) {
      const antes = e.ctrlKey || e.shiftKey ? seleccion() : [];
      return arrastrar(e, {
        mover: (_x, _y, m) => {
          const q = local(m);
          setRect([p.x, p.y, q.x, q.y]);
          setSeleccion([...new Set([...antes, ...enRectangulo(base, v, p.x, p.y, q.x, q.y)])]);
        },
        soltar: (movio) => {
          setRect(null);
          if (movio) return;
          setSeleccion(antes);
          irA(Math.round(t.cuadro));
        },
      });
    }
    const x = t.clip;
    const estaba = seleccion().includes(x.id);
    const sumando = e.ctrlKey || e.shiftKey;
    const ids = sumando ? (estaba ? seleccion() : [...seleccion(), x.id]) : estaba ? seleccion() : [x.id];
    setSeleccion(ids);
    const alSoltar = (movio: boolean) => {
      setGuia(null);
      setEtiqueta(null);
      if (movio) return;
      if (sumando && estaba) setSeleccion(ids.filter((i) => i !== x.id));
      else if (!sumando && t.zona === "clip") setSeleccion([x.id]);
    };

    if (t.zona === "clip") {
      const todos = conVinculos(base, ids);
      const mios = base.clips.filter((y) => todos.has(y.id));
      const puntas = mios.flatMap((y) => [y.inicio, fin(y)]);
      const pega = imanes(base, todos, cabezal());
      const mias = pistasDe(base, t.fila!.pista.tipo);
      const deFila = mias.findIndex((q) => q.id === x.pista);
      return arrastrar(e, {
        mover: (dx, _dy, m) => {
          let delta = Math.round(dx / v.zoom);
          let en: number | null = null;
          if (iman() !== m.altKey) ({ delta, en } = pegar(delta, puntas, pega, cerca));
          const y = local(m).y + v.y;
          const destino = filas(base).find((q) => q.pista.tipo === t.fila!.pista.tipo && y >= q.y - ENTRE && y < q.y + q.alto);
          const saltos = destino ? mias.findIndex((q) => q.id === destino.pista.id) - deFila : 0;
          const r = moverClips(base, ids, delta, saltos, x.id) ?? (saltos ? moverClips(base, ids, delta, 0, x.id) : null);
          setGuia(r ? en : null);
          lienzo.style.cursor = r ? "grabbing" : "not-allowed";
          if (r) cambiarCorte(ids.length > 1 ? "Mover clips" : "Mover un clip", r, clave);
        },
        soltar: alSoltar,
      });
    }
    if (t.zona === "inicio" || t.zona === "fin") {
      const borde = t.zona;
      const punta = borde === "inicio" ? x.inicio : fin(x);
      const pega = imanes(base, conVinculos(base, [x.id]), cabezal());
      return arrastrar(e, {
        umbral: 1,
        mover: (dx, _dy, m) => {
          let q = punta + Math.round(dx / v.zoom);
          if (iman() !== m.altKey) q = punta + pegar(q - punta, [punta], pega, cerca).delta;
          const r = recortar(base, x.id, borde, q, largo);
          cambiarCorte("Recortar un clip", r, clave);
          const n = r.clips.find((y) => y.id === x.id)!;
          const llego = borde === "inicio" ? n.inicio : fin(n);
          setGuia(pega.includes(llego) && llego !== punta ? llego : null);
          setEtiqueta({ x: local(m).x, y: t.fila!.y - v.y, texto: codigo(n.duracion, fps()).slice(3) });
        },
        soltar: alSoltar,
      });
    }
    if (t.zona === "fadeIn" || t.zona === "fadeOut") {
      const zona = t.zona;
      const antes = x[zona];
      return arrastrar(e, {
        umbral: 1,
        mover: (dx, _dy, m) => {
          const otro = zona === "fadeIn" ? x.fadeOut : x.fadeIn;
          const n = Math.max(0, Math.min(x.duracion - otro, antes + Math.round(((zona === "fadeIn" ? 1 : -1) * dx) / v.zoom)));
          cambiarCorte(zona === "fadeIn" ? "Cambiar la entrada" : "Cambiar la salida", cambiarClips(base, [x.id], { [zona]: n }), clave);
          setEtiqueta({ x: local(m).x, y: t.fila!.y - v.y, texto: `${(n / fps()).toFixed(1).replace(".", ",")} s` });
        },
        soltar: alSoltar,
      });
    }
    arrastrar(e, {
      umbral: 1,
      mover: (_dx, _dy, m) => {
        let n = Math.round(volumenEn(local(m).y + v.y, t.fila!) * 100) / 100;
        if (Math.abs(n - 1) < 0.05) n = 1;
        cambiarCorte("Cambiar el volumen", cambiarClips(base, [x.id], { volumen: n }), clave);
        setEtiqueta({ x: local(m).x, y: t.fila!.y - v.y, texto: `${Math.round(n * 100)} %` });
      },
      soltar: alSoltar,
    });
  }

  // ---------- Traer del panel de archivos ----------

  /** Dónde caería lo que se está trayendo. */
  const caida = (ids: string[], x: number, y: number) => {
    const r = lienzo.getBoundingClientRect();
    const a = archivoPrincipal(elemento(proyecto(), ids[0]));
    if (!a || x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
    const c = cortePlano();
    const v = camara();
    const fila = filas(c).find((f) => y - r.top + v.y < f.y + f.alto + ENTRE);
    let cuadro = Math.max(0, Math.round(aCuadro(x - r.left, v)));
    if (iman()) cuadro += pegar(0, [cuadro], imanes(c, new Set(), cabezal()), Math.max(1, Math.round(CERCA / v.zoom))).delta;
    return dondeCae(c, a, fila?.pista.id, cuadro, fps());
  };
  const sombra = createMemo(() => {
    const t = trayendo();
    const d = t && caida(t.ids, t.x, t.y);
    const f = d && filas(corte()).find((q) => q.pista.id === d.pista);
    return f && { x: aPx(d.inicio, camara()), y: f.y - camara().y, w: d.duracion * camara().zoom, h: f.alto };
  });
  laLinea.actual = {
    verTodo,
    acercar,
    soltar: (ids, x, y) => {
      const d = caida(ids, x, y);
      if (d) ponerEn(ids, d.pista, d.inicio);
    },
  };

  onSettled(() => {
    const mide = new ResizeObserver(() => {
      const [w, h] = [marco.clientWidth, marco.clientHeight];
      const dpr = devicePixelRatio || 1;
      lienzo.width = Math.round(w * dpr);
      lienzo.height = Math.round(h * dpr);
      setMedida({ w, h });
      if (!untrack(camara).zoom && w > 50) queueMicrotask(verTodo);
    });
    mide.observe(marco);
    const rueda = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey) acercar(Math.exp(-e.deltaY * 0.0022), local(e).x);
      else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) setCamara((v) => untrack(() => limitar({ ...v, x: v.x + (e.deltaX || e.deltaY) })));
      else if (altoTotal(cortePlano()) > untrack(medida).h) setCamara((v) => untrack(() => limitar({ ...v, y: v.y + e.deltaY })));
      else setCamara((v) => untrack(() => limitar({ ...v, x: v.x + e.deltaY })));
    };
    lienzo.addEventListener("wheel", rueda, { passive: false });
    return () => {
      laLinea.actual = null;
      mide.disconnect();
      lienzo.removeEventListener("wheel", rueda);
      cancelAnimationFrame(pedido);
    };
  });

  const enVista = (q: number) => {
    const x = aPx(q, camara());
    return x >= -1 && x <= medida().w;
  };
  return (
    <div class="linea-tiempo">
      <div class="pistas">
        <div class="pistas-cabeza">
          <Menu nombre="Sumar una pista" boton={() => <><Icono de="mas" t={14} /> Pista</>}>
            <button type="button" role="menuitem" onClick={() => cambiarCorte("Sumar una pista", agregarPista(cortePlano(), "video"))}>
              De video
            </button>
            <button type="button" role="menuitem" onClick={() => cambiarCorte("Sumar una pista", agregarPista(cortePlano(), "audio"))}>
              De audio
            </button>
          </Menu>
        </div>
        <div class="pistas-lista">
          <div style={{ transform: `translateY(${ENTRE - camara().y}px)` }}>
            <For each={corte().pistas} keyed={(p) => p.id}>
              {(p) => <CabezaPista p={p()} medidores={props.medidores} />}
            </For>
          </div>
        </div>
      </div>
      <div class="lienzo-linea" ref={(el) => (marco = el)}>
        <canvas ref={(el) => (lienzo = el)} onPointerDown={bajar} onPointerMove={cursor} aria-label="Línea de tiempo" />
        <Show when={guia() !== null && enVista(guia()!)}>
          <i class="guia" style={{ transform: `translateX(${aPx(guia()!, camara())}px)` }} />
        </Show>
        <Show when={enVista(cabezal())}>
          <i class="cabezal" style={{ transform: `translateX(${Math.round(aPx(cabezal(), camara()))}px)` }} />
        </Show>
        <Show when={sombra()}>{(q) => <i class="sombra" style={{ left: `${q().x}px`, top: `${q().y}px`, width: `${q().w}px`, height: `${q().h}px` }} />}</Show>
        <Show when={rect()}>
          {(r) => <i class="marco-elegir" style={{ left: `${Math.min(r()[0], r()[2])}px`, top: `${Math.min(r()[1], r()[3])}px`, width: `${Math.abs(r()[2] - r()[0])}px`, height: `${Math.abs(r()[3] - r()[1])}px` }} />}
        </Show>
        <Show when={etiqueta()}>{(t) => <span class="etiqueta" style={{ left: `${t().x + 12}px`, top: `${t().y + 22}px` }}>{t().texto}</span>}</Show>
        <Show when={!corte().clips.length}>
          <p class="linea-vacia">Arrastrá acá los videos, las imágenes y los sonidos del panel de la izquierda.</p>
        </Show>
      </div>
    </div>
  );
}

function CabezaPista(props: { p: Pista; medidores: Map<string, HTMLElement> }) {
  const editar = (que: string, c: Partial<Pista>, clave = "") => cambiarCorte(que, cambiarPista(cortePlano(), props.p.id, c), clave && `${clave}:${props.p.id}`);
  const quitar = () => {
    const n = cortePlano().clips.filter((x) => x.pista === props.p.id).length;
    const nombre = props.p.nombre;
    const r = quitarPista(cortePlano(), props.p.id);
    if (!r) return avisar(`Tiene que quedar al menos una pista de ${props.p.tipo}.`, "mal");
    cambiarCorte(`Quitar la pista ${nombre}`, r);
    if (n) avisar(`Quitaste ${nombre} con ${n === 1 ? "su clip" : `sus ${n} clips`}. Se deshace con Ctrl+Z.`);
  };
  const id = untrack(() => props.p.id);
  return (
    <div class={["pista", props.p.tipo]}>
      <div class="pista-fila">
        <input aria-label="Nombre de la pista" value={props.p.nombre} onInput={(e) => editar("Cambiar el nombre de una pista", { nombre: e.currentTarget.value }, "pista")} />
        <Show when={props.p.tipo === "video"}>
          <BotonIcono de={props.p.oculta ? "ojoNo" : "ojo"} nombre={props.p.oculta ? "Mostrar la pista" : "Esconder la pista"} activo={props.p.oculta} onClick={() => editar(props.p.oculta ? "Mostrar una pista" : "Esconder una pista", { oculta: !props.p.oculta })} />
        </Show>
        <BotonIcono de={props.p.mudo ? "mudo" : "parlante"} nombre={props.p.mudo ? "Volver a escuchar" : "Silenciar la pista"} activo={props.p.mudo} onClick={() => editar(props.p.mudo ? "Volver a escuchar una pista" : "Silenciar una pista", { mudo: !props.p.mudo })} />
        <button type="button" class={["bi", "letra", { activo: props.p.solo }]} title="Escuchar solo esta pista" aria-label="Escuchar solo esta pista" aria-pressed={props.p.solo ? "true" : "false"} onClick={() => editar("Escuchar una sola pista", { solo: !props.p.solo })}>
          Solo
        </button>
        <BotonIcono class="pista-quitar" de="cerrar" nombre="Quitar la pista" onClick={quitar} />
      </div>
      <label class="volumen" title="Volumen de la pista. Doble clic: vuelve a 100 %">
        <input
          type="range"
          min="0"
          max="2"
          step="0.01"
          aria-label={`Volumen de ${props.p.nombre}`}
          value={props.p.volumen}
          onInput={(e) => editar("Cambiar el volumen de una pista", { volumen: Math.abs(e.currentTarget.valueAsNumber - 1) < 0.03 ? 1 : e.currentTarget.valueAsNumber }, "volumen-pista")}
          onDblClick={() => editar("Cambiar el volumen de una pista", { volumen: 1 })}
        />
        <span>{Math.round(props.p.volumen * 100)} %</span>
      </label>
      <span
        class="medidor"
        aria-hidden="true"
        ref={(el) => props.medidores.set(id, el)}
      />
    </div>
  );
}
