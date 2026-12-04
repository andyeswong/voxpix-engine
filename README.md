# VoxPix Engine

**A 2.5D voxel-world engine that renders pixel art.** The world is one voxel model (static scenery, water, entities,
lights); it is baked once and composited every frame on the GPU (WebGL2) or the CPU, with the same pixels on both.
Dynamic lights and shadows, water, weather and seasons, block worlds you dig in while playing, a world that generates
as you walk, a loading veil, and a UI layer (images, 9-slice, bitmap fonts, buttons). Deterministic, TypeScript,
MIT licensed.

The voxel editor that makes the models lives apart: [VoxPix](https://github.com/andyeswong/voxpix). The engine loads
what the editor exports.

**AI-driven.** VoxPix Engine is built by a team of AI agents (Claude Code) directed by a human. To make it more than
plausible: every GPU shortcut is checked pixel by pixel against the CPU, everything is deterministic, and nothing is
optimized before it is measured.

VoxPix Engine es un motor de mundo 2.5D de vóxeles que pinta pixel art. El mundo es un solo modelo de vóxeles; se
hornea una vez y se compone en cada cuadro por GPU o por CPU, con los mismos píxeles en las dos. Luz dinámica y
sombras, agua, clima y estaciones, mundos de bloques que se pican en partida, un mundo que se genera al andar, un velo
de carga y una capa de interfaz.

![El mundo en el modo 2D](docs/img/mundo-2d.png)

![El mismo mundo en el modo vóxel](docs/img/mundo-voxel.png)

## Documentación

[docs/](docs/README.md):
- [el motor del mundo](docs/motor.md) (la guía, con un ejemplo) y [el horno en un worker](docs/horno-worker.md);
- [la API de mundos](docs/api-mundos.md): un mundo entero desde una receta en JSON;
- [el render](docs/render.md) y el formato `.voxpix.json`;
- [la línea de comandos](docs/linea-de-comandos.md);
- [las pruebas](docs/pruebas.md): las pruebas, los oráculos de CPU contra GPU y las medidas;
- [los cambios](docs/cambios.md);
- [los runbooks](docs/runbooks/README.md).

## Empezar

    bun install        # con el lockfile del repo (bun.lock)
    bun run dev        # las páginas en http://localhost:5190 (escena.html, multitud.html, interfaz.html, ...)
    bun run test       # las pruebas (Vitest; ojo: `bun test` es otro programa)
    bun run build      # las páginas en app/dist

Hace falta [bun](https://bun.sh) para instalar y Node 20 o posterior para correrlo. Las páginas funcionan en cualquier
navegador con WebGL2; sin WebGL2, todo pasa a la CPU, que da los mismos píxeles, solo que más despacio.

## Usarlo en un juego

No hay paquete en npm: se instala desde GitHub fijado a un commit, con el nombre `voxpix`, y se usa su TypeScript
directamente:

    bun add voxpix@github:andyeswong/voxpix-engine#<commit>

En Vite, Vitest y `tsconfig`, un alias `@voxpix` -> `node_modules/voxpix/src` (y `pxl-core` ->
`node_modules/voxpix/vendor/pxl/src/core/index.ts` si usas el puente con pxl). En Vite, además, sin descubrir
dependencias: el motor es TypeScript dentro de `node_modules`, el escaneo de dependencias lo lee como JavaScript y el
servidor de desarrollo se cae al arrancar. En `vite.config`, `optimizeDeps: { noDiscovery: true, include: [...] }`,
con la lista de las dependencias de tu juego que sí hay que preempaquetar (por ejemplo `['vue']`). Las piezas para un
juego:
- `world/state` (el mundo y sus entidades), `world/build` y `world/bake` (construir y hornear un escenario),
  `view/compositor` (el cuadro por GPU o CPU), `runtime/runtime` (el tick y el bucle fijo) y `worldgen` (mapas por
  semilla);
- un mundo de bloques que se pica en partida: `world/blocks`, `world/structure` (un modelo grande como piezas de
  bloque), `world/edit`, `world/terrain`, `world/paths`,
  `world/levelpaths`, `runtime/levels`, `world/save` y `lighting/daycycle`;
- un mundo que se genera al andar: `world/regiongen` y `world/live` (con `world/horno` para hornear en un worker) y
  `world/veil` (el velo de carga);
- `world/section` (el corte de frente), `world/weather` (el clima), `ui/ui` (la interfaz) y `agent/agent` (la
  interfaz para agentes).

La guía completa está en [docs/motor.md](docs/motor.md).

## Las páginas (`app/`)

| Página | Qué es |
|---|---|
| `escena.html` | La demo completa: un escenario por semilla con la muestra andando con su luz, modo 2D y modo vóxel, y `window.voxpixWorld` (la API de mundos) |
| `multitud.html` | La demo más corta, y la carga del compositor con muchas entidades |
| `interfaz.html` | La capa de interfaz (`src/samples/interfaz.ts`), en apaisado o en vertical |
| `viva.html` | El banco de andar de la ventana viva |
| `oraculo.html`, `oraculo-render.html` | Los oráculos: el cuadro y el render de la GPU contra la CPU |
| `agua.html`, `giro.html`, `niebla.html`, `seccion.html`, `ventana.html`, `freno.html` | Páginas de prueba y de medida |

## La línea de comandos

    bun run voxpix render <modelo.json|sample> salida.png [--yaw 0] [--elev 30] [--turn 8] [--scale 8] [--size WxH]
    bun run voxpix export-pxl <modelo.json|sample> salida.px.js [--turn 8]
    bun run voxpix import-pxl arte.px.js <sprite|-> modelo.json
    bun run voxpix import-pxl arte.px.js --stack <prefijo> modelo.json      # capas <prefijo>_zNN

Un GIF del modelo dando una vuelta (`--luz` lo ilumina con las fuentes del modelo):

    bunx tsx --tsconfig tsconfig.runtime.json scripts/gif-rotacion.ts <modelo.voxpix.json|sample> salida.gif [--cuadros 36] [--escala 3] [--luz]

Más en [docs/linea-de-comandos.md](docs/linea-de-comandos.md).

## Cómo está hecho

| Carpeta | Qué hay |
|---|---|
| `src/core/` | El núcleo, sin dependencias: paleta por rampas, modelo disperso, render por software determinista, luz 3D por cara y el formato de los modelos. |
| `src/view/` | El compositor del cuadro (GPU con WebGL2 y CPU de reserva) y el render de modelos en WebGL2. |
| `src/world/`, `src/lighting/`, `src/fluid/`, `src/anim/` | El mundo 2.5D: horneado, luces dinámicas y sombras, agua, entidades, animación; mundos de bloques, terreno por semilla, caminos, cielo, ciclo del día y guardar en bytes; la ventana viva (`live.ts`), el horneado en un worker (`horno.ts`), la capa de sección (`section.ts`), el clima (`weather.ts`), las estaciones y el velo de carga (`veil.ts`). |
| `src/ui/` | La interfaz: PNG, fuentes de mapa de bits, 9-slice, dibujo y controles, encima del cuadro. |
| `src/agent/` | La interfaz para agentes: leer el mundo de bloques como texto y dar órdenes que contestan qué pasó. |
| `src/runtime/` | El tick determinista (entrada, cuerpos con colisión, eventos, mundo) y el bucle de pasos fijos. |
| `src/worldgen/`, `src/terrain/`, `src/samples/` | El generador de escenarios por teselas, sus temas de muestra y los ejemplos. |
| `src/pxl/`, `src/cli/` | El puente con pxl (`.px.js`) y la línea de comandos. |
| `models/` | Modelos hechos con el editor, como fixtures: las pruebas y el oráculo comprueban que el motor carga lo que el editor exporta. |
| `scripts/` | Bancos, medidas de rendimiento y el oráculo de CPU contra GPU (en Edge sin ventana, desde PowerShell). |

### Integración con pxl

[pxl](https://github.com/crsolver/claude-pxl) va en `vendor/pxl`, fijado al commit `21fee41`, con su licencia. Se
carga con el alias `pxl-core` (Vite, Vitest y `tsconfig.runtime.json` para la CLI); para el chequeo de tipos se usa
`vendor/pxl-core.d.ts`. El puente está en `src/pxl/bridge.ts`: al importar, trae la paleta con sus rampas, un sprite
como plano de vóxeles o una pila de capas `<prefijo>_zNN`; al exportar, la paleta, las rampas, un sprite por ángulo y
una hoja.

## Agradecimientos

- **[SpriteStack](https://spritestack.io/)**: la idea de pasar vóxeles a pixel art apilando capas viene de ahí.
  VoxPix es una implementación propia, no un clon, y no usa su código.
- **[pxl](https://github.com/crsolver/claude-pxl)**, de crsolver (MIT): el formato `.px.js` y su compilador, que van
  dentro de este repo (`vendor/pxl`).
- [Vite](https://vite.dev/), [TypeScript](https://www.typescriptlang.org/) y [Vitest](https://vitest.dev/).

## Licencia

[MIT](LICENSE). `vendor/pxl` conserva su propia licencia MIT (`vendor/pxl/LICENSE`).
