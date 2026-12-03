# Documentación de VoxPix Engine

El editor de vóxeles y su documentación (el editor, la API para agentes, cómo se hizo con agentes) están en
[VoxPix](https://github.com/andyeswong/voxpix).

| Documento | Para qué |
|---|---|
| [API de mundos](api-mundos.md) | Un mundo entero de vóxeles desde una receta en JSON, sin escribir código. |
| [El render](render.md) | Cámara, paleta por rampas, sombreado, contorno, luz por cara y el formato `.voxpix.json`. |
| [El motor del mundo](motor.md) | Usar VoxPix como motor de un juego: mundo, entidades, luces, agua, horneado, compositor y runtime; mundos de bloques que se pican en partida, terreno por semilla, caminos (también por niveles), cielo, corte de vista, ciclo del día y guardar en bytes; la ventana viva (un mundo que se genera al andar), la capa de sección, el clima y la interfaz para agentes. |
| [El horno en un worker](horno-worker.md) | `BakeWorker`: pintar el rehorneado de la ventana viva (recuadros y cielo) en un worker, qué se queda en el hilo principal y cómo migrar un worker propio. |
| [Línea de comandos](linea-de-comandos.md) | Renderizar, exportar e importar pxl y sacar GIFs desde la terminal. |
| [Pruebas](pruebas.md) | Las pruebas, los oráculos de CPU contra GPU y las medidas de rendimiento. |
| [Cambios](cambios.md) | Lo que ha entrado, por bloques: lo último, el oleaje de las plantas de agua y la vista del agente en color; antes, la ventana viva, el horno en un worker, la capa de sección, la interfaz para agentes y el clima; antes, mundos de bloques, picar en partida, caminos por niveles, cielo, corte de vista. Con costes y tolerancias. |
