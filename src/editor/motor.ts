/**
 * El visor: reproduce el corte en vivo. El reloj es el del sonido; cada clip tiene su propio <video> o <audio>, abierto un
 * par de segundos antes de que haga falta, y se lo corrige si se va de tiempo. El volumen pasa por clip → pista → salida.
 */
import { duracionCorte, fin, type Clip, type Corte } from "../nucleo/corte";
import { capasEn, gananciaClip, gananciaPista } from "../nucleo/mezcla";
import type { Archivo } from "../nucleo/modelo";
import { componer, type Imagen } from "./dibujo";

interface Nodo {
  clip: Clip;
  url: string;
  el: HTMLMediaElement;
  gan: GainNode | null;
  /** Lugar pedido mientras todavía estaba buscando otro. */
  pendiente: number | null;
  mal: boolean;
}
export interface Dependencias {
  archivo: (id: string) => Archivo | undefined;
  url: (a: Archivo) => string | undefined;
  alMover: (cuadro: number) => void;
  alCambiar: (tocando: boolean) => void;
  /** Pico de cada pista (0 a 1 o más) y de la salida. */
  niveles: (pistas: Map<string, number>, salida: number) => void;
}

const ANTES = 2; // segundos
const espera = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class Motor {
  cuadro = 0;
  tocando = false;
  private corte: Corte = { pistas: [], clips: [] };
  private fps = 24;
  private audio: AudioContext | null = null;
  private salida!: GainNode;
  private medidor!: AnalyserNode;
  private pistas = new Map<string, { gan: GainNode; medidor: AnalyserNode }>();
  private nodos = new Map<string, Nodo>();
  private imagenes = new Map<string, HTMLImageElement>();
  private t0 = 0;
  private c0 = 0;
  private turno = 0;
  private paso: number | ReturnType<typeof setTimeout> = 0;
  private porDibujar = false;
  private atrasado = 0;
  private muestras = new Float32Array(512);
  private vivo = true;

  constructor(private readonly lienzo: CanvasRenderingContext2D, private readonly d: Dependencias) {}

  private contexto(): AudioContext {
    if (!this.audio) {
      this.audio = new AudioContext({ latencyHint: "interactive", sampleRate: 48000 });
      this.salida = this.audio.createGain();
      this.medidor = this.audio.createAnalyser();
      this.medidor.fftSize = 512;
      this.salida.connect(this.medidor);
      this.medidor.connect(this.audio.destination);
    }
    return this.audio;
  }
  private pista(id: string) {
    let p = this.pistas.get(id);
    if (!p) {
      const c = this.contexto();
      p = { gan: c.createGain(), medidor: c.createAnalyser() };
      p.medidor.fftSize = 512;
      p.gan.connect(p.medidor);
      p.medidor.connect(this.salida);
      this.pistas.set(id, p);
    }
    return p;
  }

  /** Cambió el corte (o llegó una copia liviana): se acomoda sin cortar la reproducción. */
  poner(corte: Corte, fps: number): void {
    this.corte = corte;
    this.fps = fps;
    for (const [id, n] of this.nodos) {
      const x = corte.clips.find((k) => k.id === id);
      const a = x && this.d.archivo(x.archivo);
      // Si justo se está reproduciendo, la copia ágil que recién llegó espera a que se pare: cambiarla ahora haría un salto.
      const otra = a && this.d.url(a) !== n.url && !this.tocando;
      if (!x || !a || otra || (n.gan === null) !== this.callado(x, a)) this.soltar(id);
      else n.clip = x;
    }
    for (const p of corte.pistas) {
      const g = gananciaPista(corte, p);
      const x = this.pistas.get(p.id);
      if (x && this.audio) x.gan.gain.setTargetAtTime(g, this.audio.currentTime, 0.015);
    }
    this.abrirCerca();
    if (!this.tocando) this.ubicar();
    this.pedirDibujo();
  }

  private callado = (x: Clip, a: Archivo) => x.mudo || !a.audio;

  /** Abre lo que se ve o se oye ahora y en los próximos segundos; cierra lo demás. */
  private abrirCerca(): void {
    const [a, b] = [this.cuadro - this.fps * 0.3, this.cuadro + this.fps * ANTES];
    const cerca = new Set<string>();
    for (const x of this.corte.clips) {
      if (x.inicio > b || fin(x) < a) continue;
      const arch = this.d.archivo(x.archivo);
      const url = arch && this.d.url(arch);
      if (!arch || !url) continue;
      if (arch.tipo === "imagen") {
        this.imagen(url);
        continue;
      }
      cerca.add(x.id);
      if (!this.nodos.has(x.id)) this.abrir(x, arch, url);
    }
    for (const id of this.nodos.keys()) if (!cerca.has(id)) this.soltar(id);
  }

  private abrir(x: Clip, a: Archivo, url: string): void {
    const el = document.createElement(a.tipo === "video" ? "video" : "audio");
    el.crossOrigin = "anonymous";
    el.preload = "auto";
    if (el instanceof HTMLVideoElement) el.playsInline = true;
    const n: Nodo = { clip: x, url, el, gan: null, pendiente: null, mal: false };
    if (this.callado(x, a)) el.muted = true;
    else {
      const c = this.contexto();
      n.gan = c.createGain();
      n.gan.gain.value = 0;
      c.createMediaElementSource(el).connect(n.gan);
      const p = this.pista(x.pista);
      const info = this.corte.pistas.find((k) => k.id === x.pista);
      if (info) p.gan.gain.value = gananciaPista(this.corte, info);
      n.gan.connect(p.gan);
    }
    el.addEventListener("seeked", () => {
      if (n.pendiente !== null) {
        const t = n.pendiente;
        n.pendiente = null;
        el.currentTime = t;
      } else this.pedirDibujo();
    });
    el.addEventListener("loadeddata", () => this.pedirDibujo());
    el.addEventListener("error", () => {
      n.mal = true;
      console.warn(`No se pudo reproducir ${a.ruta}: ${el.error?.message ?? ""}`);
      this.pedirDibujo();
    });
    el.src = url;
    this.nodos.set(x.id, n);
    this.buscar(n, this.lugar(n.clip, Math.max(this.cuadro, x.inicio)));
  }

  private soltar(id: string): void {
    const n = this.nodos.get(id);
    if (!n) return;
    this.nodos.delete(id);
    n.el.pause();
    n.gan?.disconnect();
    n.el.removeAttribute("src");
    n.el.load();
  }

  private imagen(url: string): HTMLImageElement {
    let i = this.imagenes.get(url);
    if (!i) {
      i = new Image();
      i.onload = () => this.pedirDibujo();
      i.src = url;
      this.imagenes.set(url, i);
    }
    return i;
  }

  /** Segundo del archivo que corresponde a un cuadro del corte (al medio del cuadro: así no cae en el de al lado). */
  private lugar = (x: Clip, cuadro: number) => (x.desde + cuadro - x.inicio + 0.5) / this.fps;

  private buscar(n: Nodo, t: number): void {
    const max = Number.isFinite(n.el.duration) ? n.el.duration - 0.002 : Infinity;
    const a = Math.max(0, Math.min(t, max));
    if (n.el.seeking) n.pendiente = a;
    else if (Math.abs(n.el.currentTime - a) > 0.0005) n.el.currentTime = a;
  }
  private ubicar(): void {
    for (const n of this.nodos.values()) this.buscar(n, this.lugar(n.clip, Math.min(Math.max(this.cuadro, n.clip.inicio), fin(n.clip) - 1)));
  }

  irA(cuadro: number): void {
    const c = Math.max(0, Math.round(cuadro));
    const seguia = this.tocando;
    if (seguia) this.frenar();
    if (c !== this.cuadro) {
      this.cuadro = c;
      this.d.alMover(c);
    }
    this.abrirCerca();
    this.ubicar();
    this.pedirDibujo();
    if (seguia) void this.tocar();
  }

  async tocar(): Promise<void> {
    const total = duracionCorte(this.corte);
    if (!total) return;
    const turno = ++this.turno;
    this.tocando = true;
    this.d.alCambiar(true);
    if (this.cuadro >= total) {
      this.cuadro = 0;
      this.d.alMover(0);
    }
    const c = this.contexto();
    await c.resume();
    this.abrirCerca();
    this.ubicar();
    // Arrancan juntos: se espera (con tope) a que estén todos en su lugar.
    const ahora = [...this.nodos.values()].filter((n) => this.activo(n.clip, this.cuadro));
    const hasta = performance.now() + 1500;
    while (ahora.some((n) => !n.mal && (n.el.seeking || n.el.readyState < 3)) && performance.now() < hasta && turno === this.turno) await espera(15);
    if (turno !== this.turno || !this.vivo) return;
    await Promise.race([Promise.all(ahora.map((n) => n.el.play().catch(() => undefined))), espera(300)]);
    if (turno !== this.turno || !this.vivo) return;
    this.t0 = c.currentTime;
    this.c0 = this.cuadro;
    this.atrasado = 0;
    this.tic();
  }

  private frenar(): void {
    this.turno++;
    cancelAnimationFrame(this.paso as number);
    clearTimeout(this.paso as ReturnType<typeof setTimeout>);
    for (const n of this.nodos.values()) n.el.pause();
  }
  parar(): void {
    if (!this.tocando) return;
    this.frenar();
    this.tocando = false;
    this.d.alCambiar(false);
    this.d.niveles(new Map(), 0);
    this.poner(this.corte, this.fps);
  }

  private activo = (x: Clip, c: number) => c >= x.inicio && c < fin(x);

  private tic = (): void => {
    if (!this.tocando || !this.audio) return;
    const ahora = this.audio.currentTime;
    const t = this.c0 + (ahora - this.t0) * this.fps;
    const total = duracionCorte(this.corte);
    if (t >= total) {
      this.cuadro = total;
      this.d.alMover(total);
      this.parar();
      return;
    }
    const c = Math.floor(t);
    if (c !== this.cuadro) {
      this.cuadro = c;
      this.d.alMover(c);
      if (c % 6 === 0) this.abrirCerca();
    }
    for (const n of this.nodos.values()) {
      const x = n.clip;
      if (!this.activo(x, t)) {
        if (!n.el.paused) n.el.pause();
        n.gan?.gain.setTargetAtTime(0, ahora, 0.004);
        continue;
      }
      const debe = (x.desde + t - x.inicio) / this.fps;
      const va = n.el.currentTime - debe;
      if (n.el.paused && !n.el.ended) {
        if (Math.abs(va) > 0.06) this.buscar(n, debe);
        void n.el.play().catch(() => undefined);
      } else if (!n.el.seeking && !n.el.ended) {
        // Un poco corrido se empareja apurando o frenando; muy corrido, de un salto.
        if (Math.abs(va) > 0.25) this.buscar(n, debe + 0.03);
        else n.el.playbackRate = Math.abs(va) > 0.035 ? 1 - Math.sign(va) * 0.04 : 1;
      }
      // Va derecho hasta el volumen del próximo tic: así un fade no suena a escalones.
      n.gan?.gain.setTargetAtTime(gananciaClip(this.corte, x, t), ahora, 0.008);
    }
    this.dibujar(c);
    this.medir();
    this.paso = document.hidden ? setTimeout(this.tic, 60) : requestAnimationFrame(this.tic);
  };

  private medir(): void {
    const pico = (a: AnalyserNode) => {
      a.getFloatTimeDomainData(this.muestras);
      let m = 0;
      for (const s of this.muestras) m = Math.max(m, Math.abs(s));
      return m;
    };
    this.d.niveles(new Map([...this.pistas].map(([id, p]) => [id, pico(p.medidor)])), pico(this.medidor));
  }

  pedirDibujo(): void {
    if (this.porDibujar || this.tocando) return;
    this.porDibujar = true;
    requestAnimationFrame(() => {
      this.porDibujar = false;
      if (this.vivo && !this.tocando) this.dibujar(this.cuadro);
    });
  }

  private fuente = (x: Clip): Imagen | null => {
    const a = this.d.archivo(x.archivo);
    const url = a && this.d.url(a);
    if (!a || !url) return null;
    if (a.tipo === "imagen") {
      const i = this.imagen(url);
      return i.complete && i.naturalWidth ? { img: i, w: i.naturalWidth, h: i.naturalHeight } : null;
    }
    const el = this.nodos.get(x.id)?.el;
    return el instanceof HTMLVideoElement && el.readyState >= 2 ? { img: el, w: el.videoWidth, h: el.videoHeight } : null;
  };

  private dibujar(cuadro: number): void {
    // Si un video todavía no llegó, se deja el cuadro anterior un momento en vez de mostrar negro.
    const faltan = capasEn(this.corte, cuadro).some((k) => [k.clip, ...(k.entra ? [k.entra.clip] : [])].some((x) => !this.nodos.get(x.id)?.mal && this.d.archivo(x.archivo) && !this.fuente(x)));
    if (faltan && this.atrasado++ < (this.tocando ? 20 : 1e9) && this.esperable(cuadro)) return;
    this.atrasado = 0;
    componer(this.lienzo, this.corte, cuadro, this.fuente);
  }
  /** Solo se espera a lo que puede llegar: un archivo sin copia lista no va a avisar. */
  private esperable = (cuadro: number) => capasEn(this.corte, cuadro).every((k) => [k.clip, ...(k.entra ? [k.entra.clip] : [])].every((x) => { const a = this.d.archivo(x.archivo); return !!a && !!this.d.url(a); }));

  /** Ya está dibujado el cuadro pedido (para las pruebas). */
  get quieto(): boolean {
    return !this.tocando && !this.porDibujar && [...this.nodos.values()].every((n) => n.mal || (!n.el.seeking && n.pendiente === null && n.el.readyState >= 2));
  }

  cerrar(): void {
    this.vivo = false;
    this.frenar();
    this.tocando = false;
    for (const id of [...this.nodos.keys()]) this.soltar(id);
    void this.audio?.close();
  }
}
