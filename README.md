<div align="center">

# Surco

**Tu biblioteca Opus en Windows, Android y LG webOS.**

Escucha música local, sigue la letra verso a verso y comparte tus favoritas entre equipos en casa.

[**Descargar 1.6.1**](https://github.com/andy-feltt/Surco/releases/tag/v1.6.1) · [Primeros pasos](#primeros-pasos) · [Vincular equipos](Vincular.md) · [Compilar](docs/Compilar.md)

<img src="Capturas-TV/TV-Inicio.png" alt="Surco en la TV, con el tocadiscos y las tres canciones incluidas" width="960">

</div>

## Descargas

| Equipo | Instalación | Guía |
| --- | --- | --- |
| **Los tres equipos** | [Paquete completo](https://github.com/andy-feltt/Surco/releases/download/v1.6.1/Surco-1.6.1-Windows-Android-LG.zip) | [Vincular la biblioteca](Vincular.md) |
| Windows x64 | [Surco para Windows y servidor](https://github.com/andy-feltt/Surco/releases/download/v1.6.1/Surco-PC.zip) | [Reproductor de escritorio](pc/LEEME.md) |
| Android 8.0 o posterior | [APK firmado](https://github.com/andy-feltt/Surco/releases/download/v1.6.1/Surco.apk) | [Reproductor móvil](LEEME.md) |
| LG webOS TV 6 o posterior | [IPK con instalador para Windows](https://github.com/andy-feltt/Surco/releases/download/v1.6.1/Surco-LG-webOS.zip) | [Instalar desde Developer Mode](tv/Instalar.md) |

> **¿Usabas Surco 1.6.0 en tu LG?** Actualiza Windows y el televisor a **1.6.1**. El APK de Android continúa en 1.6.0. Esta entrega mejora la compatibilidad del audio en webOS. [Qué cambió](CHANGELOG.md)

## Primeros pasos

1. **Prueba el reproductor.** Extrae el paquete completo y abre `SurcoPC/Surco.exe`. En Android instala `Surco.apk`. Las tres pistas de muestra funcionan sin vincular equipos. Reproduce **Marea baja** y pulsa el icono de diálogo para seguir la letra.
2. **Añade música.** Importa archivos Opus desde el teléfono o arrástralos a la biblioteca de Windows. Filtra por favoritas, busca un artista o cambia el orden de las canciones.
3. **Comparte tu biblioteca.** En Windows, abre **Ajustes → Sincronización con Android y TV** y activa **Sincronizar biblioteca**. En el teléfono, introduce la dirección y la clave en Ajustes. Activa la sincronización.
4. **Escucha en la TV.** Habilita [Developer Mode de LG](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app), activa **Key Server** y ejecuta `tv/Instalar en LG.cmd`. En Surco para TV, elige **Vincular PC** e introduce los datos que muestra Surco en Windows.

Para la interfaz de Windows necesitas WebView2. La sincronización y las descargas usan el servidor incluido, que requiere [FFmpeg](https://ffmpeg.org/download.html), [yt-dlp](https://github.com/yt-dlp/yt-dlp) y `curl.exe` en el PATH. La [guía del servidor](server/README.md) explica cómo comprobarlos.

## Escucha y letras

<table>
<tr>
<td width="25%"><img src="Capturas/Android-1.5-Reproductor.png" alt="Tocadiscos en Android"></td>
<td width="25%"><img src="Capturas/Android-1.6-Letra.png" alt="Letra sincronizada en Android"></td>
<td width="50%"><img src="Capturas-PC/Windows-1.6-Letra.png" alt="Letra y biblioteca en Windows"></td>
</tr>
</table>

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

Usa esta función solo en una red privada de confianza. La conexión local utiliza HTTP sin cifrar. Evita exponer el puerto del servidor a Internet. [Privacidad y datos de conexión](SECURITY.md)

Si falla una pista en la TV, prueba **Marea baja** y después una canción compartida. La [guía de diagnóstico](tv/Instalar.md#comprobar-el-audio) explica qué revisar en cada caso.

## Desarrollo

| Código | Función |
| --- | --- |
| [src/](src) · [tests/](tests) | Motor compartido de Rust para Opus, biblioteca, letras y sincronización |
| [android/](android) | Interfaz Android y servicio de reproducción con JNI |
| [pc/](pc) | Aplicación Windows con Rust y WebView2 |
| [server/](server) | Servidor Rust para transferencias, descargas y reproducción en red |
| [tv/](tv) | Aplicación webOS, controles del mando, pruebas e instalador |
| [web/](web) · [demo/](demo) | Recursos de interfaz, fuentes y canciones de muestra |

Consulta [cómo compilar y ejecutar las pruebas](docs/Compilar.md). Para informar de un fallo, incluye la plataforma, la versión y los pasos para reproducirlo en [Issues](https://github.com/andy-feltt/Surco/issues/new/choose). Omite claves, direcciones privadas y archivos personales.

Los paquetes incluyen avisos de las dependencias de terceros. Las fuentes tipográficas conservan sus licencias en [web/fonts](web/fonts).