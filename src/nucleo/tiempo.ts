/** Tiempos: el corte se guarda en cuadros enteros; acá se pasa a segundos y a texto. */

export const FPS_POSIBLES = [24, 25, 30, 50, 60] as const;

export const aCuadros = (segundos: number, fps: number) => Math.round(segundos * fps);
export const aSegundos = (cuadros: number, fps: number) => cuadros / fps;

const dos = (n: number) => String(n).padStart(2, "0");

/** Código de tiempo del cabezal: "00:01:07:12" (horas, minutos, segundos, cuadros). */
export function codigo(cuadros: number, fps: number): string {
  const c = Math.max(0, Math.round(cuadros));
  const s = Math.floor(c / fps);
  return `${dos(Math.floor(s / 3600))}:${dos(Math.floor(s / 60) % 60)}:${dos(s % 60)}:${dos(c % fps)}`;
}

/** Duración para leer: "0:07", "12:30", "1:02:03". */
export function duracion(segundos: number): string {
  const s = Math.max(0, Math.round(segundos));
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return h ? `${h}:${dos(m)}:${dos(s % 60)}` : `${m}:${dos(s % 60)}`;
}

/** Lo que falta de algo que está corriendo: "menos de un minuto", "unos 3 minutos". */
export function falta(segundos: number): string {
  if (!Number.isFinite(segundos)) return "";
  if (segundos < 50) return "menos de un minuto";
  const m = Math.round(segundos / 60);
  return m <= 1 ? "un minuto" : `unos ${m} minutos`;
}
