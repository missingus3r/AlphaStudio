/** Lo que la app le dice a Claude: las instrucciones de la carpeta (CLAUDE.md), el contexto y los pedidos ya armados. */
import { archivoPrincipal, CLASES, elemento, episodios, infoClase, nombreEpisodio, referenciasDe, type Elemento, type Proyecto } from "./modelo";
import { lineasDeModelo, type Eleccion } from "./modelos";

export type QueGenerar = "imagen" | "video" | "voz" | "sonido";

/** Qué se le puede pedir para cada clase; el primero es el de siempre. */
export function opcionesPara(e: Elemento): QueGenerar[] {
  if (e.clase === "escena") return ["video", "imagen"];
  if (e.clase === "sonido") return ["sonido", "voz"];
  return ["imagen"];
}

const VERBO: Record<QueGenerar, string> = { imagen: "Generá la imagen", video: "Generá el video", voz: "Generá la voz", sonido: "Generá el sonido" };

/** Pedido listo para pegar en la terminal. La persona lo lee, lo cambia si quiere y aprieta Enter. */
export function armarPedido(p: Proyecto, e: Elemento, que: QueGenerar, notas: string, eleccion?: Eleccion): string {
  const l: string[] = [`${VERBO[que]} de «${e.nombre}» (${infoClase(e.clase).uno.toLowerCase()}, id ${e.id}).`];
  if (e.descripcion) l.push(`Descripción: ${e.descripcion}`);
  const refs = referenciasDe(p, e.id);
  if (refs.length) {
    l.push("Referencias, para mantener la continuidad:");
    for (const r of refs) l.push(`- ${infoClase(r.clase).uno} ${r.nombre}${archivoPrincipal(r) ? `: ${archivoPrincipal(r)!.ruta}` : ""}${r.descripcion ? ` (${r.descripcion})` : ""}`);
  }
  const dialogos = p.dialogos.filter((d) => d.escena === e.id).sort((a, b) => a.orden - b.orden);
  if (dialogos.length) {
    l.push("Diálogo:");
    for (const d of dialogos) l.push(`- ${elemento(p, d.personaje)?.nombre ?? "Sin nombre"}${d.acotacion ? ` (${d.acotacion})` : ""}: ${d.texto}`);
  }
  const previo = archivoPrincipal(e);
  if (previo) l.push(`Ya hay ${e.archivos.length === 1 ? "una versión" : `${e.archivos.length} versiones`}; la elegida es ${previo.ruta}${previo.prompt ? `, hecha con: ${previo.prompt}` : ""}.`);
  if (que === "imagen" || que === "video") l.push(`Formato: ${p.ajustes.ancho}x${p.ajustes.alto}${que === "video" ? `, ${p.ajustes.fps} cuadros por segundo` : ""}.`);
  if (eleccion) l.push(...lineasDeModelo(p, e, eleccion));
  if (notas.trim()) l.push(notas.trim());
  l.push(`Dejá el resultado en entrada/ con un pedido de tipo "version" para el elemento ${e.id}, como dice CLAUDE.md.`);
  return l.join("\n");
}

/** Lo que Claude puede leer para ubicarse, sin abrir proyecto.json. */
export function contexto(p: Proyecto, episodio: string, elegido: string | null) {
  return {
    proyecto: p.nombre,
    tipo: p.tipo,
    ajustes: p.ajustes,
    episodioAbierto: { id: episodio, nombre: nombreEpisodio(p, episodio) },
    elegido,
    episodios: episodios(p).map((e) => ({ id: e.id, nombre: nombreEpisodio(p, e.id), sinopsis: e.sinopsis })),
    elementos: p.elementos.map((e) => ({
      id: e.id,
      clase: e.clase,
      nombre: e.nombre,
      descripcion: e.descripcion,
      episodio: e.episodio,
      archivo: archivoPrincipal(e)?.ruta ?? null,
      versiones: e.archivos.length,
      referencias: referenciasDe(p, e.id).map((r) => r.id),
      voz: e.voz,
    })),
    dialogos: p.dialogos.map((d) => ({ episodio: d.episodio, escena: d.escena, personaje: elemento(p, d.personaje)?.nombre ?? null, texto: d.texto, acotacion: d.acotacion })),
  };
}

export const MARCA_INICIO = "<!-- AlphaStudio: inicio (este bloque lo escribe la app) -->";
export const MARCA_FIN = "<!-- AlphaStudio: fin -->";

export function instrucciones(p: Proyecto): string {
  return `${MARCA_INICIO}
# ${p.nombre}

Esta carpeta es un proyecto de AlphaStudio (${p.tipo === "serie" ? "una serie" : "una película"}). La persona lo tiene abierto en la app y vos corrés en la terminal de al lado: tu trabajo es generar y ordenar material (imágenes, videos, voces, música), escribir diálogos y armar primeros cortes.

## Para ubicarte
- \`.alphastudio/contexto.json\`: qué episodio está abierto, qué está mirando la persona (\`elegido\`), todos los elementos con su id y su archivo, y los diálogos. Leelo antes de empezar y de nuevo después de cada pedido.
- ${CLASES.map((c) => `\`${c.carpeta}/\``).join(", ")}: los archivos. Usalos como referencia; no los muevas ni los pises.
- **No edites \`proyecto.json\`**: la app lo tiene abierto y tu cambio se perdería.

## Para sumar algo
1. Guardá los archivos en \`entrada/\` (imágenes png, jpg o webp; videos mp4, mov o webm; audio wav, mp3 o m4a).
2. Recién cuando estén completos, escribí un pedido en \`entrada/<nombre>.json\`:

\`\`\`json
{ "acciones": [
  { "tipo": "elemento", "clase": "personaje", "nombre": "Ana", "archivo": "ana.png", "descripcion": "…", "prompt": "…", "modelo": "…", "alias": "ana" },
  { "tipo": "elemento", "clase": "escena", "nombre": "Ana llega", "archivo": "toma1.mp4", "referencias": ["@ana", "Cocina"], "prompt": "…", "modelo": "…" },
  { "tipo": "version", "elemento": "<id>", "archivo": "toma2.mp4", "prompt": "…", "modelo": "…" },
  { "tipo": "dialogo", "escena": "Ana llega", "personaje": "Ana", "texto": "…", "acotacion": "en voz baja" },
  { "tipo": "enlace", "de": "<referencia>", "a": "<lo que salió de ella>" },
  { "tipo": "corte", "elementos": ["Ana llega"], "pista": "Video 1" }
] }
\`\`\`

3. Leé \`entrada/resultado.json\`: dice si se sumó y con qué ids, o qué estaba mal. Si algo estaba mal no se sumó nada: corregí el pedido y escribilo de nuevo.

- \`clase\`: personaje, set, objeto, storyboard, escena o sonido. Los elementos se nombran por id, por nombre o por el \`@alias\` de una acción anterior del mismo pedido.
- \`episodio\`: id del episodio, o null si es de toda la serie. Sin ponerlo, escenas y viñetas van al que está abierto y lo demás es de todos.
- Poné siempre \`referencias\`, \`prompt\` y \`modelo\`: así queda dicho de dónde salió cada toma.
- \`corte\` suma clips al final de una pista; con \`inicio\` (en segundos) arranca ahí.

## Con qué generar
El pedido suele decir el modelo, la duración y qué imágenes usar. Son los conectores de la persona: si falta uno, decíselo y no cambies de modelo por tu cuenta.
- **Magnific**: \`magnific_start\`; por cada imagen \`creations_request_upload\`, subirla con PUT y \`creations_finalize_upload\`; \`simulate_cost\`; con el sí, \`video_generate\` o \`images_generate\`; \`creations_wait\`, y \`creations_get\` para la dirección del archivo. Las referencias van en \`references\`; la imagen de inicio y la final, en \`keyframes\`. Las dos cosas juntas no se puede.
- **ElevenLabs** (el conector puede llamarse ElevenCreative): \`creative_create_flow\`; la imagen de inicio con \`creative_create_asset_upload\`, PUT y \`creative_finalize_asset_upload\`, que da el nodo para \`connect_from\`; \`creative_generate_video\` con \`estimate_only\`; con el sí, lo mismo sin \`estimate_only\`; \`creative_get_flow_run_status\` hasta que termine, y de ahí la dirección.
- Bajá el resultado a \`entrada/\` y sumalo como versión: el borrador y la toma final quedan juntos en la misma escena.
- Pedí cada generación una sola vez. Repetirla cobra de nuevo: si algo falla, contalo y esperá.
- Las voces de los personajes las genera la app, en Diálogos. Si te piden una igual, usá el \`voz.id\` del personaje que está en contexto.json.

## Cuidados
- Generar gasta créditos de la persona: antes de un video, o de varias imágenes, decile cuánto cuesta y esperá el sí.
- Para mantener la continuidad usá las imágenes de referencia de cada personaje y set, no solo la descripción.
${MARCA_FIN}
`;
}

/** Pone el bloque de la app en un CLAUDE.md sin tocar lo que la persona haya escrito alrededor. */
export function conInstrucciones(actual: string, bloque: string): string {
  const i = actual.indexOf(MARCA_INICIO);
  const f = actual.indexOf(MARCA_FIN);
  if (i >= 0 && f > i) return actual.slice(0, i) + bloque.trimEnd() + actual.slice(f + MARCA_FIN.length);
  return actual.trim() ? `${bloque}\n${actual}` : bloque;
}
