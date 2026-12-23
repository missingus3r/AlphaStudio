# AlphaStudio

Editor de video para historias hechas con IA. Las fotos de los personajes, los sets, los storyboards, los diálogos, los sonidos y las tomas viven en el mismo proyecto que el corte, y se ve de qué salió cada cosa. Al lado hay una terminal con Claude Code que genera material y lo deja ordenado. App de escritorio de la AlphaSuite (Tauri 2 + Rust + SolidJS), en español.

![Editor: el visor con una transición en círculo, el inspector y la línea de tiempo con video, diálogos, efectos y música](docs/editor.png)

<sub>Las capturas usan un proyecto inventado.</sub>

## Qué hace

- **Proyectos**: película (un corte) o serie (temporadas y episodios que comparten personajes, sets y sonidos). Cada proyecto es una carpeta común, con los archivos adentro, que se puede copiar o mover entera.
- **Biblioteca**: personajes, sets, objetos, storyboards, escenas y sonidos. Cada elemento tiene descripción, **versiones** (con el prompt y el modelo de cada una) y sus relaciones.
- **Mapa**: de qué salió cada toma. Las referencias a la izquierda, los storyboards en el medio y las escenas a la derecha; se une arrastrando de una tarjeta a otra. Al tocar una queda iluminada toda su cadena.
- **Diálogos**: una hoja de guion por episodio. Cada línea tiene personaje, acotación, escena y su audio. Se puede pegar un guion entero y separa solo los personajes y las escenas.
- **Voces, efectos y música con ElevenLabs**: cada personaje tiene su voz (una tuya, una del catálogo o una inventada a partir de una descripción) y con un botón se generan las líneas que faltan. La acotación guía la actuación. Si cambia el texto, la línea queda marcada y rehacerla suma una versión. Los efectos, los ambientes y la música salen de describirlos. Siempre dice cuántos créditos va a usar y cuántos quedan.
- **Editor**:
  - línea de tiempo con las pistas de video y de audio que hagan falta, imán, cortar, recortar, mover, separar el sonido y deshacer (80 pasos);
  - transiciones: fundido, a negro, a blanco, barrido, círculo y empuje;
  - volumen por pista y por clip, silenciar, escuchar una sola, **fundidos de entrada y de salida** arrastrando la punta del clip, y medidores en vivo;
  - lo que se ve y se oye en el visor es lo que sale exportado.
- **Exportar** a MP4 (H.264 o H.265), WebM (VP9), MOV (ProRes), WAV o MP3, en tres calidades y de 480p a 4K. Mientras sale se puede seguir trabajando.
- **Terminal con Claude** (<kbd>Ctrl</kbd>+<kbd>Ñ</kbd>): se abre en la carpeta del proyecto y sabe qué está abierto. «Pedirle a Claude» arma el pedido con la descripción, las referencias y los diálogos, y lo deja escrito para que lo mandes vos.
- **Elegir el modelo**: para un video o una imagen, el pedido trae la lista de modelos, separados en borradores y versión final, con lo que cuesta cada uno, sus calidades y duraciones. Los campos cambian con el modelo: imágenes de referencia, imagen de inicio o imagen final.
- **Se guarda solo**, con un respaldo cada diez minutos de trabajo (quedan los últimos treinta).

| Mapa | Biblioteca |
| --- | --- |
| ![Mapa: la cadena de una escena, desde el personaje y el set hasta el storyboard y la toma](docs/mapa.png) | ![Biblioteca con la ficha de una escena abierta](docs/biblioteca.png) |

![Pedirle a Claude: la lista de modelos de video con su precio, y los ajustes del que está elegido](docs/pedir.png)

![Diálogos: la hoja de guion con sus escenas y personajes](docs/dialogos.png)

## Cómo trabaja con Claude

Los videos y las imágenes los genera quien esté en la terminal, con los conectores que tenga (los modelos de la lista son de los de Magnific y ElevenLabs); antes de gastar dice el costo y espera el sí. La carpeta del proyecto trae un `CLAUDE.md` que se lo explica. El intercambio es por archivos:

1. Claude deja las imágenes, los videos o los audios en `entrada/`.
2. Escribe un pedido, `entrada/<nombre>.json`, que dice qué es cada uno.
3. La app revisa el pedido entero antes de tocar nada, mueve los archivos a su lugar, los relaciona y contesta en `entrada/resultado.json`. Si algo está mal no suma nada y dice qué. Todo el pedido se deshace con un solo <kbd>Ctrl</kbd>+<kbd>Z</kbd>.

```json
{ "acciones": [
  { "tipo": "elemento", "clase": "personaje", "nombre": "Ana", "archivo": "ana.png", "prompt": "…", "modelo": "…" },
  { "tipo": "elemento", "clase": "escena", "nombre": "Ana llega", "archivo": "toma1.mp4", "referencias": ["Ana"] },
  { "tipo": "dialogo", "escena": "Ana llega", "personaje": "Ana", "texto": "¿Hay alguien?" },
  { "tipo": "corte", "elementos": ["Ana llega"] }
] }
```

Los mismos archivos se pueden sumar a mano, arrastrándolos desde el Explorador.

## Voces y sonidos

La app habla con ElevenLabs solo para esto, y solo cuando se toca un botón. La clave se lee en el momento y no se copia al proyecto ni a los ajustes. La busca en la variable `ELEVENLABS_API_KEY` y después en el `config.json` del Control Center (`system_dashboard_widget`, en el Escritorio). Sin clave, todo lo demás funciona igual.

## Atajos del editor

| | |
| --- | --- |
| <kbd>Espacio</kbd> | reproducir o parar |
| <kbd>S</kbd> / <kbd>T</kbd> | cortar en el cabezal / transición con el clip de al lado |
| <kbd>Supr</kbd> / <kbd>Mayús</kbd>+<kbd>Supr</kbd> | borrar / borrar y cerrar el hueco |
| <kbd>←</kbd> <kbd>→</kbd> | un cuadro; con <kbd>Mayús</kbd>, un segundo; con <kbd>Alt</kbd>, corre lo elegido |
| <kbd>↑</kbd> <kbd>↓</kbd> | corte anterior o siguiente |
| <kbd>Ctrl</kbd>+rueda | acercar o alejar |
| <kbd>Ctrl</kbd>+<kbd>1</kbd> a <kbd>4</kbd> | Biblioteca, Diálogos, Mapa, Editor |

## Instalar y compilar

Hace falta [FFmpeg](https://ffmpeg.org) (con `ffprobe`), Node 22 o más nuevo y Rust. En Windows: `winget install Gyan.FFmpeg`. Para la terminal, [Claude Code](https://code.claude.com).

```sh
npm install
npx tauri dev                          # desarrollo
npm test && npm run typecheck          # interfaz
cd src-tauri && cargo test             # importar y exportar, con FFmpeg de verdad
node scripts/release.mjs --misma       # compila e instala esta versión, con su acceso directo
```

Está probada en Windows 11. El código contempla Linux (WebKitGTK 4.1), pero ahí todavía no se probó.

## Licencia

[MIT](LICENSE)
