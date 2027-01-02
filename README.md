<div align="center">

<img src="web/surco.png" width="100" alt="Icono de Surco">

# Surco

**Tu música en Windows, Android y LG webOS**

Escucha tu biblioteca Opus con un reproductor hecho en Rust. Sincroniza canciones, favoritas, letras y estadísticas en tu red doméstica. Lleva tu música sin conexión en Windows y Android o reprodúcela desde la PC en una TV LG.

[**Descargar la versión estable 1.8.1**](#descargas) · [Novedades de 1.9.0](#liquid-glass-en-190) · [Vincular equipos](Vincular.md) · [Compilar](docs/Compilar.md)

<img src="Capturas-PC/Windows-1.9-Sonando.png" alt="Surco en Windows con el disco transparente y el fondo de Órbita" width="72%">
<img src="Capturas/Android-1.9-Biblioteca.png" alt="Biblioteca de Surco en Android con el minirreproductor de Órbita" width="25%">

</div>

## Liquid Glass en 1.9.0

La rama `main` contiene **Surco 1.9.0 en desarrollo**. Las capturas superiores muestran esta versión. Puedes [compilarla desde el código](docs/Compilar.md) o [instalar la última versión publicada](#descargas).

El icono de ondas identifica a Surco en el escritorio de Windows, el teléfono y el menú de LG. En Android se adapta a la forma y a los colores del lanzador cuando activas los iconos temáticos.

- **Sonando.** El disco transparente lleva la portada en el centro. Los colores del álbum tiñen el fondo y los controles. Pulsa **A continuación** para cambiar de pista o usa los botones laterales para ver la letra y la cola.
- **Onda de sonido.** Las 34 barras representan la intensidad de cada pista. La parte iluminada indica cuánto has escuchado. Toca o arrastra para saltar a otro momento, también desde la ventana flotante de Windows.
- **En la TV.** El servidor 1.9.0 envía la onda junto a la biblioteca. Selecciónala con el mando, pulsa **OK** y usa las flechas para avanzar o retroceder diez segundos.

[Ver la biblioteca en Windows](Capturas-PC/Windows-1.9-Biblioteca.png) · [Ver la biblioteca en Android](Capturas/Android-1.9-Biblioteca.png) · [Ver el reproductor en LG](Capturas-TV/TV-1.9-Sonando.png)

Las instalaciones nuevas usan Liquid Glass. Si ya usabas Surco, la actualización conserva tu elección. Para probar el diseño, selecciona **Liquid Glass** en **Ajustes → Personalizar reproductor** o en **Estilo** en LG.

## Descargas

| Equipo | Descarga de la versión 1.8.1 | Guía |
| --- | --- | --- |
| **Windows, Android y LG** | [Paquete completo](https://github.com/andy-feltt/Surco/releases/download/v1.8.1/Surco-1.8.1-Windows-Android-LG.zip) | [Vincular los tres equipos](https://github.com/andy-feltt/Surco/blob/v1.8.1/Vincular.md) |
| Windows y Android | [PC, servidor y APK](https://github.com/andy-feltt/Surco/releases/download/v1.8.1/Surco-1.8.1-Windows-Android.zip) | [Sincronizar por QR](https://github.com/andy-feltt/Surco/blob/v1.8.1/Vincular.md#vincular-android-por-qr) |
| Windows x64 | [Aplicación portátil y servidor](https://github.com/andy-feltt/Surco/releases/download/v1.8.1/Surco-PC.zip) | [Usar Surco en Windows](https://github.com/andy-feltt/Surco/blob/v1.8.1/pc/LEEME.md) |
| Android 8.0 o posterior | [APK firmado](https://github.com/andy-feltt/Surco/releases/download/v1.8.1/Surco.apk) | [Instalar en el teléfono](https://github.com/andy-feltt/Surco/blob/v1.8.1/LEEME.md) |
| LG webOS TV 6 o posterior | [IPK con instalador para Windows](https://github.com/andy-feltt/Surco/releases/download/v1.8.1/Surco-LG-webOS.zip) · [Solo IPK](https://github.com/andy-feltt/Surco/releases/download/v1.8.1/app.surco.tv_1.8.1_all.ipk) | [Instalar con Developer Mode](https://github.com/andy-feltt/Surco/blob/v1.8.1/tv/Instalar.md) |

[Sumas SHA-256 de las descargas](https://github.com/andy-feltt/Surco/releases/download/v1.8.1/SHA256SUMS.txt) · [Historial de versiones](CHANGELOG.md)

> **Si ya usas Surco**, cierra la aplicación de Windows y el servidor anterior. Extrae el ZIP en una carpeta nueva y conserva todo el contenido de `SurcoPC`. Instala el APK sobre la versión anterior para mantener la biblioteca del teléfono. Si tienes una LG, actualiza también el IPK.

## Estadísticas y sincronización

### Tu música en cifras

Abre **Estadísticas** en la barra superior de Windows o LG, o en la navegación inferior de Android. Elige un equipo para ver sus cifras o consulta el total de la biblioteca vinculada.

- **Tiempo y horarios.** Consulta minutos, horas y las franjas del día en las que más escuchas música.
- **Artistas, canciones y géneros.** Descubre tus artistas favoritos por tiempo de escucha, las pistas más reproducidas, las que más saltas y los géneros predominantes según las etiquetas disponibles.
- **Evolución mensual.** Compara los artistas y géneros que lideran cada mes. Surco conserva hasta 24 meses con actividad.
- **Por dispositivo.** Escucha sin conexión y reúne los datos cuando vuelvas a vincularte. Los reintentos de sincronización no duplican los recuentos.

<img src="Capturas-PC/Windows-1.9-Estadisticas.png" alt="Panel de estadísticas de Windows con cifras de ejemplo y filtro de dispositivo" width="900">

El historial se registra desde la versión 1.8.0. Las capturas muestran datos de ejemplo. Surco cuenta una reproducción al escuchar 30 segundos o la mitad de una pista corta. Cambiar manualmente de canción antes del 90 % cuenta como salto si ya escuchaste parte de ella. [Ver el panel en LG](Capturas-TV/TV-1.8-Estadisticas.png) · [Cómo se calcula el historial](Vincular.md#cómo-leer-las-estadísticas)

### Vinculación por QR y búsqueda de la PC

1. En Windows, activa **Ajustes → Sincronización con Android y TV → Sincronizar biblioteca** y pulsa **Vincular Android con QR**.
2. En Android, elige **Ajustes → Vincular por QR**. Escanea el código o selecciona **Abrir imagen**. Confirma **Vincular y sincronizar** o elige **Solo descargas**.
3. También puedes pulsar **Buscar PC** y escribir la clave. Android comprueba la identidad del servidor antes de adoptar una dirección nueva si cambia la IP.

La primera vinculación en LG se hace con la dirección y la clave. La reconexión automática en la TV depende de que la red resuelva el nombre `.local` de Windows y el televisor admita Web Crypto. Si la búsqueda no funciona, usa la dirección que muestra la PC.

### Letras importadas

Las letras LRC y TXT se intercambian antes de las transferencias de audio pendientes. El texto, las marcas de tiempo y el desfase manual viajan juntos. Si importaste un mismo archivo de audio por separado en dos equipos, Surco comprueba que las copias sean idénticas antes de compartir la edición más reciente. Un TXT sin tiempos se muestra como texto. [Comprobar una letra importada](Vincular.md#comprobar-una-letra-importada)

## Primeros pasos

1. **Prueba el reproductor.** Extrae el paquete completo y abre `SurcoPC/Surco.exe`. En Android instala `Surco.apk`. Las tres pistas de muestra funcionan sin vincular equipos. Para probar la letra sincronizada, reproduce **Marea baja** e importa el archivo de ejemplo `demo/Marea-baja.lrc` desde las opciones de letra.
2. **Añade música.** Importa archivos Opus desde el teléfono o arrástralos a la biblioteca de Windows. Filtra por favoritas, busca un artista o cambia el orden de las canciones.
3. **Comparte tu biblioteca.** En Windows, abre **Ajustes → Sincronización con Android y TV** y activa **Sincronizar biblioteca**. Vincula el teléfono por QR. También puedes introducir la dirección y la clave en Ajustes y activar la sincronización.
4. **Escucha en la TV.** Habilita [Developer Mode de LG](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app), activa **Key Server** y ejecuta `tv/Instalar en LG.cmd`. En Surco para TV, elige **Vincular PC** e introduce los datos que muestra Surco en Windows.

Para la interfaz de Windows necesitas WebView2. La sincronización y las descargas usan el servidor incluido, que requiere [FFmpeg](https://ffmpeg.org/download.html), [yt-dlp](https://github.com/yt-dlp/yt-dlp) y `curl.exe` en el PATH. La [guía del servidor](server/README.md) explica cómo comprobarlos.

## Reproductor, gestos y personalización

<img align="right" width="340" src="Capturas-PC/Windows-1.9-Flotante.png" alt="Minirreproductor flotante en Windows">

- **Gestos.** Desliza a la izquierda para avanzar o a la derecha para volver. Mantén pulsado el reproductor para abrir las opciones.
- **Cola editable.** Arrastra el asa de una canción para moverla. Desliza la fila para quitarla conservando el archivo en tu biblioteca. Cambia de pista antes de quitar la que está sonando.
- **Ventana flotante en Windows.** Pulsa **Ctrl + Mayús + M** para mantener el minirreproductor sobre otras ventanas. Arrástralo por la portada o el título. Pulsa **Esc** para volver.

En **Ajustes → Personalizar reproductor** o en **Estilo** en LG, elige Liquid Glass, tocadiscos, casete, CD o portada. Elige un vinilo negro, transparente, rojo, blanco, multicolor o ilustrado y combínalo con una base clásica, moderna, de madera, metálica o minimalista. Puedes mostrar la carátula en el centro del disco y adaptar los colores de la interfaz a cada portada. Para un fondo negro puro, activa **OLED**. Cada dispositivo recuerda su estilo.

<details>
<summary>Otros estilos de reproductor y cola en la versión 1.7</summary>

<table>
<tr>
<td width="22%"><img src="Capturas/Android-1.7-Reproductor.png" alt="Vinilo rojo y base de madera en Android"></td>
<td width="22%"><img src="Capturas/Android-1.7-Cola.png" alt="Cola editable en Android"></td>
<td width="56%"><img src="Capturas-PC/Windows-1.7-Personalizar.png" alt="Vista previa de estilos en Windows"><br><img src="Capturas-TV/TV-1.7-Casete.png" alt="Casete en LG webOS"></td>
</tr>
</table>

[Ver el tocadiscos en Windows](Capturas-PC/Windows-1.7-Vinilo.png) · [Editar la cola](Capturas-PC/Windows-1.7-Cola.png) · [Elegir el estilo en LG](Capturas-TV/TV-1.7-Madera.png)

</details>

## Escucha y letras

<p align="center">
<img src="Capturas-PC/Windows-1.9-Letra.png" alt="Letra de Marea baja en Windows" width="72%">
<img src="Capturas/Android-1.9-Letra.png" alt="Letra de Marea baja en Android" width="25%">
</p>

- **Letra sincronizada.** Toca un verso para saltar a ese momento. Los tres puntos en Android o los deslizadores en Windows y LG permiten cambiar la letra y ajustar los tiempos en pasos de medio segundo. Los equipos vinculados comparten cada ajuste.
- **Reproducción continua.** Windows y Android incluyen fundido cruzado de 0 a 12 segundos, reproducción en segundo plano y temas claro y oscuro.
- **En pantalla grande.** En Windows, pulsa **L** para la letra, **B** para ocultar la biblioteca y **F11** para pantalla completa. En la TV, usa las flechas, **OK** y **Atrás** o el puntero del Magic Remote.
- **Importación y descargas.** Admite enlaces de canciones y listas. Para Spotify, Surco busca coincidencias en YouTube a partir de los metadatos. La grabación puede variar. Descarga únicamente contenido que tengas permiso para guardar.

<details>
<summary><strong>Ver la letra en la TV</strong></summary>

![Vista de letra sincronizada en LG](Capturas-TV/TV-Letra.png)

</details>

## Cómo se comparte el audio

Windows y Android guardan los originales Opus. Para escuchar la biblioteca en la TV, deja la PC encendida con Surco abierto. El servidor prepara un MP3 en memoria, concede acceso temporal a esa pista y permite al reproductor pedir segmentos al avanzar o retroceder. La clave de la biblioteca queda fuera de la URL. El MP3 tiene un límite de 64 MiB.

La biblioteca, las favoritas, las letras y las estadísticas se comparten por HTTP local sin cifrar. La cola, la apariencia y el fundido cruzado se guardan en cada dispositivo. Usa una red privada de confianza y mantén el QR y la clave en privado. El servidor usa TCP 8787 por defecto y la búsqueda de Android usa UDP 38787. Evita exponer estos puertos a Internet. [Privacidad y datos de conexión](SECURITY.md)

Si falla una pista en la TV, prueba **Marea baja** y después una canción compartida. La [guía de diagnóstico](tv/Instalar.md#comprobar-el-audio) explica qué revisar en cada caso.

## Desarrollo

| Código | Función |
| --- | --- |
| [src/](src) · [tests/](tests) | Motor compartido de Rust para Opus, biblioteca, letras, estadísticas y sincronización |
| [android/](android) | Interfaz Android y servicio de reproducción con JNI |
| [pc/](pc) | Aplicación Windows con Rust y WebView2 |
| [server/](server) | Servidor Rust para transferencias, descargas y reproducción en red |
| [tv/](tv) | Aplicación webOS, controles del mando, pruebas e instalador |
| [web/](web) · [demo/](demo) | Recursos de interfaz, fuentes y canciones de muestra |

Consulta [cómo compilar y ejecutar las pruebas](docs/Compilar.md). Para informar de un fallo, incluye la plataforma, la versión y los pasos para reproducirlo en [Issues](https://github.com/andy-feltt/Surco/issues/new/choose). Omite claves, direcciones privadas y archivos personales.

Los paquetes incluyen avisos de las dependencias de terceros. Las fuentes tipográficas conservan sus licencias en [web/fonts](web/fonts).
