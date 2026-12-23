# AlphaStudio

Editor de video pensado para flujos de IA, de la AlphaSuite: Tauri 2 + Rust + Solid 2 (`solid-js` + `@solidjs/web`, plugin `@solidjs/vite-plugin`) + Vite. Solo en español, sin i18n. Los videos y las imágenes los genera Claude en la terminal integrada, con los conectores (MCP) de la persona, y entrega por la carpeta `entrada/`. Lo único que la app genera sola son voces, efectos y música, con la API de ElevenLabs.

## Estructura

- `src/nucleo/`: lógica pura, con tests al lado. `modelo.ts` (proyecto, elementos, enlaces, temporadas, `migrar`), `corte.ts` (clips, capas, transiciones, imán, recortes), `mezcla.ts` (curvas de volumen), `montar.ts` (sumar al corte sin pisar), `mapa.ts`, `guion.ts`, `entrada.ts` (pedidos de Claude), `pedido.ts` (el `CLAUDE.md` y los pedidos que la app escribe en cada proyecto), `historial.ts`, `tiempo.ts`, `modelos.ts` (lista de modelos de video e imagen con precios), `voces.ts` (líneas, voz de cada personaje, créditos).
- `src/estado.ts`: estado y guardado. **Todo cambio del proyecto pasa por `cambiar(que, fn, clave)` o `cambiarCorte`**: copia, aplica, `reconcile`, historial y guardado. Los cambios con la misma `clave` se deshacen juntos. `src/acciones.ts`: importar, versiones, quitar, atender `entrada/`. `src/eleven.ts`: saldo, generar voces y sonidos, escuchar muestras.
- `src/vistas/`: Inicio, Biblioteca, Ficha, Dialogos, Mapa, Episodios, Ajustes, `Pedir.tsx` (pedido a Claude con el selector de modelos), `Eleven.tsx` (elegir voz, generar voces, crear un sonido). `src/editor/`: `LineaTiempo.tsx` (canvas; las cuentas en `linea.ts`), `motor.ts` (reproducción), `dibujo.ts` (cuadro del visor), `mesa.ts` (cabezal, selección, acciones), `Inspector.tsx`, `Exportar.tsx`. `src/terminal/`: xterm + `puente.ts` (dejar texto escrito sin mandarlo). `src/ui.tsx`: diálogos, menús, avisos, íconos. `src/Soltar.tsx`: arrastrar desde Windows.
- `src-tauri/src/`: `proyecto.rs` (carpeta, guardado atómico, respaldos, sin uso), `medios.rs` (FFmpeg, miniaturas, tiras, ondas, copias livianas), `importar.rs`, `eleven.rs` (API de ElevenLabs), `entrada.rs` (vigila `entrada/`), `protocolo.rs` (`medio://` con rangos, solo adentro del proyecto abierto), `exportar/`, `terminal.rs`, `entorno.rs` (PATH desde el registro), `comandos.rs`, `updates.rs`, `lib.rs`.
- `icon/alphastudio.svg`: fuente única del ícono (`npx tauri icon`, después borrar `icons/android` e `icons/ios`).
- `scripts/`: `changelog.mjs` (Novedades desde los tags), `release.mjs`, `install.mjs`, `app-versions.mjs`: los mismos de AlphaSavings y AlphaDisk.

## Un proyecto en disco

`proyecto.json` + `personajes/ sets/ objetos/ storyboards/ escenas/ sonidos/ entrada/ exportados/` + `CLAUDE.md` (la app reescribe solo su bloque, entre las dos marcas) + `.alphastudio/` (respaldos, derivados, `contexto.json`). Lo de `.alphastudio/derivados` se puede borrar: se rehace. El corte cuenta todo en **cuadros enteros**; por eso los fps no se cambian con clips puestos.

## Cómo se corre

Rust no está en el PATH: anteponer `PATH="$HOME/.cargo/bin:$PATH"` en Git Bash. RAM justa: `CARGO_BUILD_JOBS=4`.

- Desarrollo: `npx tauri dev` (Vite en el 1470). Con CDP: `npx tauri dev -- -- --cdp-port 9371`. **Para probar, siempre `ALPHASTUDIO_DATOS` y `WEBVIEW2_USER_DATA_FOLDER` a carpetas temporales**: así no toca los proyectos recientes de verdad. En dev, `window.__as`, `__mesa`, `__motor` y `__term`.
- Tests: `npm test`, `npm run typecheck`, `cd src-tauri && cargo test` (genera sus videos con FFmpeg y mira lo exportado cuadro por cuadro y muestra por muestra).
- `ALPHASTUDIO_FFMPEG`: carpeta con otro FFmpeg. Sin eso usa el más nuevo de los que encuentra (hay programas que ponen uno viejo en el PATH).
- Versiones: `node scripts/release.mjs` (`--patch` por defecto, `--minor`, `--major`; publica en app-versions) o `--misma` (recompila e instala sin subir el número ni publicar).

## ElevenLabs y los modelos

- La clave sale de `ELEVENLABS_API_KEY` o de `system_dashboard_widget/config.json` (Control Center) y se lee en cada llamada. **Nunca se guarda, se registra ni sale en un error** (`explicar` la saca).
- `ALPHASTUDIO_ELEVEN`: dirección de un servidor de mentira para los tests (`tests/eleven.rs`); la clave pasa a ser «prueba», así la de verdad no sale.
- Un pedido que genera **no se reintenta nunca**: cobraría dos veces. Si se corta, el aviso dice que puede haber gastado.
- Costos medidos el 23/12/2026: voz 1 crédito por letra (la acotación cuenta), efecto 10 por segundo (50 sin duración), música unos 30 por segundo (`CUESTA` en `Eleven.tsx`), una tanda de tres voces inventadas unos 300. ElevenLabs tarda minutos en contar lo gastado: por eso `verCuenta` no baja del gasto que ya se anotó acá.
- La acotación va entre corchetes delante del texto (`eleven_v4`) y no se lee en voz alta (comprobado pasando el audio a texto).
- El video por API pide un plan más caro: por eso LTX va por el conector.
- `MODELOS` (`nucleo/modelos.ts`) está escrito a mano, con precios de los conectores del 23/12/2026: si cambian, actualizarlos ahí. El precio exacto lo da siempre Claude con el conector antes de generar. LTX 2 Fast es el borrador por defecto y Muse Video 2 la versión final (si la escena ya tiene un video).
- Con imagen de inicio el video copia su dibujo: de una viñeta en gris sale un video en gris.

## Lo que tiene que coincidir

El visor y lo exportado salen de dos códigos: `dibujo.ts` ↔ `exportar/lienzo.rs` (encaje, transiciones, opacidad) y `mezcla.ts` ↔ `exportar/audio.rs` (fundidos, cruces, volumen). **Si cambia uno, cambiar el otro** y correr los tests de los dos lados.

- Color: Chromium lee los videos sin norma declarada como BT.709 si tienen 720 o más de alto y BT.601 si no; FFmpeg, siempre BT.601. `medios::matriz_supuesta` le pasa a FFmpeg la regla de Chromium.
- El visor usa la copia ágil (`paraVisor`: cuadro clave cada 12, sin B) si ya está hecha: con el original, saltar tardaba hasta 1,5 s. Se hace en segundo plano, después de las miniaturas. La exportación usa siempre el original.
- El reloj de la reproducción es el del audio; los videos se corrigen si se corren.

## Solid 2 (además de lo que ya dice AlphaSavings)

- Las escrituras se juntan hasta el final del turno. `tocado()` hace `flush()` para que dos `cambiar` seguidos no salgan de la misma foto (el segundo borraba al primero). Adentro de un efecto `flush()` no hace nada: **no llamar `cambiar` desde un efecto**.
- `plano()` es una copia y no sigue cambios: para seguir todo, `deep(...)`. En el cuerpo de un componente, `untrack(plano)`.
- Los módulos editados con el dev abierto se sirven con `?t=…`: un `import()` desde el CDP puede dar otra copia. Usar los `window.__*`.

## Gotchas

- Mirar siempre también la versión compilada: `cssMinify` está apagado porque Lightning CSS rompía `font` + `font-stretch` y en desarrollo no se notaba.
- Al soltar un clip encima de otro va al primer lugar libre (`dondeCae`); la transición se pide aparte (T).
- La terminal espera a que el programa acepte pegado (`bracketedPasteMode`) antes de escribir un pedido. La primera vez Claude pregunta si se confía en la carpeta y el pedido se pierde: para eso está «Volver a pegar el pedido».
- La ruta que llega por `medio://`, `entrada/` o un pedido se valida en Rust (`adentro`): nada de `..`, unidades ni enlaces que salgan del proyecto.
- El cuadro de guardar de Windows no se maneja por CDP: para probar Exportar de punta a punta, accesibilidad de Windows (UI Automation) sobre la ventana de la app de prueba.
- El repo es para mostrar: nada personal en código, docs ni capturas (las de `docs/` son de un proyecto inventado).
