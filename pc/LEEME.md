# Surco 1.9.0 para Windows x64

Liquid Glass usa la portada de la canción como fondo de las vistas y la coloca en el centro de un disco transparente. Si conservas otro reproductor de una instalación anterior, puedes probar el disco desde **Ajustes → Personalizar reproductor → Liquid Glass**. El servidor 1.9.0 comparte la forma de onda con la TV.

## Empezar

1. Extrae **Surco-PC.zip** o el paquete conjunto que elegiste. **Surco-1.9.0-Windows-Android.zip** incluye la aplicación de Android y **Surco-1.9.0-Windows-Android-LG.zip** añade también la de TV. Mantén juntos `SurcoPC/Surco.exe`, `WebView2Loader.dll` y la subcarpeta `Servidor`. Si estás actualizando, cierra el reproductor anterior. Si iniciaste el servidor desde una consola, ciérralo con **Ctrl+C**.
2. Abre **Surco.exe**. Una biblioteca nueva incluye tres canciones de muestra. Pulsa el botón de reproducción o el disco para escuchar.
3. Pulsa **Biblioteca → Importar** o arrastra uno o varios archivos Ogg Opus a la ventana. Surco acepta audio Opus de uno o dos canales en archivos `.opus`, `.ogg` o `.oga`. Una extensión Ogg también puede contener otros códecs, como Vorbis, que este reproductor no admite.
4. Busca por canción, artista o álbum. Puedes filtrar por favoritas, descargadas o locales y ordenar por fecha de incorporación, título, artista o duración. El botón de cola de la barra inferior muestra la secuencia actual.

El programa utiliza Rust para procesar el audio, gestionar la biblioteca y comunicarse con el servicio de descargas. La interfaz es local y se muestra mediante Microsoft Edge WebView2. El audio sale por el dispositivo de reproducción predeterminado de Windows. El volumen de Surco es independiente del volumen del sistema.

## Reproductor y biblioteca

En **Biblioteca**, la lista y el reproductor comparten la ventana. Pulsa **Ver reproductor**, el título de la barra inferior o **Sonando** para ampliar el disco. Los botones de reproducción pasan junto al título. Abajo quedan la letra, la tarjeta **A continuación**, la cola y el volumen. Pulsa la tarjeta para escuchar la siguiente pista.

La onda representa el volumen de la pista en 34 puntos. La parte iluminada indica lo que ya escuchaste. Haz clic o arrastra sobre ella para avanzar o retroceder, también en la ventana flotante.

Pulsa el icono de diálogo o **L** para mostrar la letra. El botón de panel junto a Ajustes o la tecla **B** ocultan y muestran la lista sin cerrar los versos. Surco recuerda tu elección y abre la biblioteca al buscar. Con la lista oculta, **F11** amplía la letra a pantalla completa. Pulsa **Esc** para volver a la ventana.

## Gestos y cola

En la imagen del reproductor, arrastra hacia la **izquierda** para pasar a la siguiente canción o hacia la **derecha** para volver a la anterior. Un clic reproduce o pausa. Mantén pulsado o haz clic derecho para personalizar el reproductor.

1. Pulsa el icono de cola en la barra inferior. En **Biblioteca** también puedes abrirla desde el contador junto al artista.
2. Arrastra el asa de una fila hacia arriba o abajo. También puedes hacer clic en el asa para elegir **Subir una posición** o **Bajar una posición**.
3. Para quitar una pista, desliza la fila hacia un lado o pulsa su **×**. El archivo se conserva en la biblioteca. Puedes mover la pista actual, pero debes cambiar de canción antes de quitarla.

Con el teclado, usa **Tab** para enfocar el asa, **↑** o **↓** para mover la canción y **Supr** para quitarla. Para escuchar otra pista conservando el orden editado, selecciónala desde la cola. Elegir una canción en la biblioteca genera otra cola con los filtros y el orden de esa vista.

## Minirreproductor flotante

Pulsa **Minirreproductor flotante** en la barra superior o **Ctrl + Mayús + M**. La música sigue sonando y la ventana queda sobre las demás. Arrástrala por la portada o el título para colocarla donde quieras. Puedes cambiar de pista, pausar, marcar favoritas, repetir, activar el modo aleatorio y saltar a otro punto de la canción con la onda de sonido.

Pulsa **Esc**, el botón **Volver al reproductor** o el mismo atajo para recuperar la ventana anterior con su tamaño y posición. La **×** cierra Surco. Si un juego en pantalla completa exclusiva oculta la ventana, prueba el modo de ventana sin bordes del juego.

## Crossfade

En **Ajustes → Reproducción → Crossfade**, mueve el control de 0 a 12 segundos. Prueba 5 segundos para empezar. Al acercarse el final, baja el volumen de la canción actual y sube el de la siguiente. El título y la letra cambian al empezar la nueva pista. El valor 0 desactiva el fundido. Cada equipo guarda su preferencia y empieza con el fundido desactivado.

El fundido se aplica al avance automático de la cola, también en modo aleatorio. Se acorta en canciones breves y se omite al saltar manualmente, repetir la misma canción o llegar al final de la cola sin repetición.

## Letra sincronizada

Al abrir la letra, Surco oculta su origen, el botón **Cambiar** y los controles de sincronía. Pulsa el icono de los tres deslizadores en la esquina superior derecha para ver **Ajustes de letra**. Vuelve a pulsarlo para seguir leyendo con los ajustes ocultos.

Surco lee las letras compatibles incluidas en el archivo Opus. Pulsa **Cambiar** para escoger otra versión. Si aún no hay letra, puedes buscarla o abrir un archivo directamente. Los controles de sincronía aparecen solo si la letra tiene marcas de tiempo.

- **Buscar en LRCLIB** consulta [LRCLIB](https://lrclib.net/docs) por HTTPS. Solo al pulsarlo se envían el título y el artista disponibles. La app compara las versiones con la duración del audio y da preferencia a letras sincronizadas. Algunas canciones carecen de letra o solo tienen texto sin tiempos.
- **Abrir .lrc o .txt** permite elegir un LRC o TXT en UTF-8 de hasta 256 KiB y 1500 versos. Un archivo con marcas como `[00:05.45]` activa el seguimiento. El texto sin marcas se lee con desplazamiento manual.
- Toca un verso sincronizado para saltar a ese momento. Al desplazarte por la letra, el seguimiento se suspende unos segundos. Pulsa **Seguir** para reanudarlo antes.
- Si el texto llega tarde, pulsa **−** para adelantarlo. Si llega pronto, pulsa **+** para retrasarlo. Cada toque cambia medio segundo y el intervalo máximo es de 30 segundos en cada dirección. Pulsa el valor central para volver a cero.

Con **Sincronizar biblioteca** activo en ambos equipos, Surco comparte la letra y su ajuste de tiempo por canción. Incluye los archivos importados, las letras encontradas en LRCLIB y las guardadas con la versión 1.2. Las letras integradas en Opus viajan con el audio. Si el panel está abierto se actualiza sin interrumpir la reproducción.

Si haces cambios sin conexión, se envían al volver a conectar. Si editas la misma canción en los dos equipos, se conserva la versión completa más reciente según el reloj de cada dispositivo. Es recomendable usar la hora automática. Las copias locales se pueden usar sin conexión. Al quitar una pista se quita también su letra de ese dispositivo. Las demás copias permanecen en el otro equipo y en el servidor.

Para probar el seguimiento sin Internet, elige **Marea baja** de **Isla Norte**, pulsa el icono de diálogo y abre `demo/Marea-baja.lrc` del paquete. Es un texto de ejemplo escrito al compás de la pista instrumental.

## Estadísticas

Abre **Estadísticas** en la barra superior. El selector **Todos los equipos** permite filtrar por dispositivo.

Puedes ver el total de horas y minutos, los artistas que más escuchas, los géneros predominantes, las canciones más reproducidas y las que más saltas. El gráfico de 24 horas usa la hora local de cada equipo. La evolución mensual resume los últimos 24 meses con actividad.

- El tiempo avanza con el audio. Una pausa o un salto en la onda de sonido no añade minutos.
- Una reproducción cuenta al escuchar 30 segundos o la mitad de la pista, lo que ocurra antes. Cambiar manualmente de pista antes del 90 % cuenta como salto si ya se escuchó parte de la canción.
- Los artistas y los géneros se ordenan por tiempo de escucha. Las canciones sin etiqueta de género sí cuentan en el tiempo total.
- Cada equipo conserva su historial mientras esté sin conexión. Con la sincronización activa comparte sus totales con los equipos vinculados. Reintentar una sincronización conserva el recuento correcto.

## Letras importadas

Las letras de archivo se intercambian antes de copiar los audios pendientes. Surco comparte el texto, las marcas de tiempo y el ajuste manual en la misma edición. Al importar el mismo archivo de audio en dos equipos, pueden existir dos entradas en la biblioteca. El servidor comprueba si los archivos son idénticos antes de compartir la letra entre ambas entradas. Si son grabaciones o codificaciones diferentes, importa la letra en la pista que utilizas.

Para comprobar el intercambio, importa un LRC, ajusta medio segundo, pulsa **Sincronizar ahora** y abre la misma pista en el otro dispositivo. Un TXT sin marcas de tiempo se comparte como texto y no sigue automáticamente la voz.

## Vincular por QR

1. Conecta los dos equipos a la misma red privada. Abre **Ajustes → Sincronización con Android y TV** en Windows y activa **Sincronizar biblioteca**.
2. Pulsa **Vincular Android con QR**. En Android, abre **Ajustes → Conectar con la PC → Vincular por QR**. Apunta la cámara al código de la PC o pulsa **Abrir imagen** para leerlo desde una captura.
3. Confirma **Vincular y sincronizar** para compartir la biblioteca, las letras y las estadísticas. Puedes elegir **Solo descargas** si prefieres mantener estos datos en el teléfono.

El QR contiene la clave de acceso. Evita compartirlo o dejar capturas accesibles. Si usas el servidor de consola, pulsa **Buscar PC** en el teléfono e introduce la clave que aparece en Windows.

Si cambia la IP, Android busca la PC en la red y verifica su identidad con la clave guardada. La búsqueda usa UDP 38787. Si la red bloquea las solicitudes de difusión, vuelve a escanear el QR o introduce la dirección nueva. La biblioteca utiliza HTTP local, normalmente en el puerto TCP 8787.

## Vincular Windows y Android manualmente

1. Instala **Surco.apk** sobre la instalación anterior de Android para conservar la biblioteca. Descarga y extrae la nueva versión de Windows en una carpeta completa. Cierra la versión anterior del reproductor y del servidor antes de abrir la nueva.
2. Conecta ambos equipos a la misma red privada de confianza. En **Surco para Windows → Ajustes**, activa **Sincronizar biblioteca**. Espera a que aparezca la dirección y pulsa el ojo para ver la clave. Si Windows pide permiso, limita el acceso a la red privada.
3. En **Surco para Android → Ajustes**, copia la dirección y la clave de la PC. Pulsa **Conectar**, activa **Sincronizar biblioteca** y confirma el intercambio. Si cambias la clave, vuelve a vincular la PC en Android.
4. Mantén Surco abierto en Windows y la app visible en Android durante el primer intercambio. **Sincronizar ahora** permite adelantar la próxima comprobación. Al volver a abrir las apps, se retoman los cambios pendientes.

Surco comparte las descargas, los archivos Opus importados, las favoritas, las letras y sus ajustes de tiempo. El intercambio va en ambas direcciones. Se transfieren los archivos completos para escuchar sin conexión. Se conservan la cola, el orden, el tema y la posición de escucha propios de cada equipo. Cada comprobación consulta los cambios del servidor. El mensaje de conexión en la PC indica que el servidor está listo, y el teléfono muestra cuándo terminó su último intercambio.

- Windows revisa la biblioteca cada 12 segundos y Android cada 15 segundos mientras está visible. Las descargas e importaciones pueden tardar más, según su tamaño y la red. Si pierdes la conexión, los cambios de favoritas se conservan y vuelven a enviarse al reconectar.
- Al vincular bibliotecas anteriores se reúnen las favoritas de ambas. Si cambias la misma favorita en ambos equipos sin conexión, prevalece la edición más reciente según el reloj de cada dispositivo. Conviene mantener la fecha y hora automáticas.
- Las descargas se identifican por su fuente. Un mismo archivo importado manualmente por separado en ambos dispositivos puede aparecer dos veces. Para evitarlo, impórtalo en uno y deja que Surco lo copie al otro. El límite por canción es de 512 MiB.
- Al quitar una canción se elimina la copia local y se recuerda esa decisión en ese dispositivo. Se conservan las copias de los demás equipos y del servidor. Para recuperarla puedes volver a descargarla o importarla.
- La sincronización usa HTTP local sin cifrar y un código de acceso. No publiques el puerto 8787 en Internet. Los equipos que tengan la clave y acceso a la red podrán consultar la biblioteca compartida. La carpeta de intercambio de Windows es `%LOCALAPPDATA%\Surco`. Al desactivar la opción, las copias ya transferidas se conservan.

## Vincular un televisor LG

1. En un LG con **webOS TV 6 o posterior**, instala Surco siguiendo la guía `tv/Instalar.md` de **Surco-1.9.0-Windows-Android-LG.zip**. Para actualizar la app de TV, vuelve a ejecutar **Instalar en LG.cmd** con el IPK de la versión 1.9.0. Puedes vincular el televisor directamente con Windows sin usar un teléfono.
2. Conecta ambos equipos a la misma red privada de confianza. Cierra las versiones anteriores del servidor. En Surco 1.9.0 para Windows, abre **Ajustes → Sincronización con Android y TV** y activa **Sincronizar biblioteca**. Pulsa el ojo para ver la clave.
3. En la TV abre **Vincular PC**, introduce la dirección y la clave de la PC y pulsa **Conectar**. Deja abierta la aplicación de Windows mientras escuchas la biblioteca compartida.

Al elegir una pista compartida en la TV, el servidor usa FFmpeg con `libmp3lame` para generar en memoria un MP3 estéreo a 192 kb/s. El original Opus permanece intacto. La conversión puede tardar unos segundos. El reproductor de webOS recibe una dirección temporal para esa canción que permite pedir segmentos del MP3 al avanzar o retroceder. El límite de 64 MiB por pista se aplica al MP3 generado para la TV.

El corazón de la TV comparte las favoritas con Windows y Android. Para leer los versos, pulsa el icono de diálogo. Usa **Ajustes de letra** para adelantar o retrasar los versos o **Cambiar · LRCLIB** para buscar otra versión. La letra y el ajuste se comparten por canción. Para importar un archivo, usa Windows o Android.

## Apariencia

En **Ajustes → Personalizar reproductor**, elige **Liquid Glass**, **Tocadiscos**, **Casete**, **CD** o **Portada**. Puedes ver los cambios antes de cerrar con **Listo** y recuperar el aspecto inicial con **Restablecer**.

- En **Tocadiscos**, combina un vinilo negro, transparente, rojo, blanco, multicolor o ilustrado con una base clásica, moderna, de madera, metálica o minimalista. Activa **Portada en el disco** para colocar la imagen de la canción en la etiqueta central.
- **Colores de la portada** adapta el fondo y los detalles a la imagen de la pista. Con **Negro OLED** se conservan los acentos de color sobre fondo negro.
- Elegir **Oscuro**, **Claro** o **Sistema** en **Ajustes → Tema** desactiva **Negro OLED**. Cada dispositivo conserva su propia configuración.

## Descargar

En **Descargas**, espera a que aparezca **Servicio conectado**. Pega el enlace y pulsa **Descargar en Opus**. Puedes seguir escuchando mientras se procesa la lista. En **Descargas recientes** aparecen las últimas canciones guardadas. Al terminar puedes ver el resumen, reintentar, filtrar las descargas o reproducir las canciones en el orden de la lista. Guarda solo material que tengas permiso para descargar.

- Se admiten enlaces a canciones y listas de YouTube, YouTube Music y Spotify. Un enlace de vídeo con `list=` se interpreta como una lista. Quita ese parámetro para seleccionar únicamente el vídeo.
- En Spotify se leen títulos, artistas y duraciones y se buscan coincidencias disponibles en YouTube. La lista pública puede ser parcial y la grabación encontrada puede ser diferente. Si tienes un token autorizado para tu lista, la variable de entorno opcional `SPOTIFY_ACCESS_TOKEN` permite consultar las páginas que Spotify conceda a tu cuenta.
- El servidor procesa hasta 10 000 entradas por solicitud. Omite duplicados de la misma fuente. Los vídeos privados, bloqueados o retirados pueden dar error. Cada archivo descargado debe ocupar como máximo 512 MiB.
- Las transferencias finalizadas se conservan al cerrar Surco. La app intentará retomar una solicitud pendiente al abrirla de nuevo. **Cancelar descarga** detiene el trabajo activo. Las canciones ya guardadas seguirán en la biblioteca.

El servicio auxiliar se inicia al entrar en Descargas o Ajustes, escucha solo en esta PC y se cierra con Surco. **Reintentar conexión** comprueba y restablece el servicio. El estado indica si responde el servicio local. La descarga de música de Internet también depende del sitio de origen.

Al activar la sincronización en Windows, Surco inicia automáticamente el servidor para Android y LG. El archivo **Iniciar servidor.cmd** del paquete Android sirve también para ejecutar el servidor de forma independiente. Si lo iniciaste a mano, seguirá activo hasta que cierres la consola. Actualiza las aplicaciones y el servidor a la vez.

## Teclado

| Teclas | Acción |
| --- | --- |
| Espacio | Reproducir o pausar |
| ← y → | Retroceder o avanzar 5 segundos |
| Ctrl + ← o → | Anterior o siguiente |
| ↑ y ↓ | Ajustar el volumen |
| M | Silenciar o recuperar el volumen |
| L | Mostrar la letra o volver al reproductor |
| B | Mostrar u ocultar la biblioteca |
| Ctrl + Mayús + M | Entrar o salir del minirreproductor flotante |
| ↑ y ↓ con el asa de la cola enfocada | Mover la canción |
| Supr en la cola | Quitar la canción seleccionada de la cola |
| F11 | Activar o desactivar la pantalla completa |
| Ctrl + F | Buscar |
| Ctrl + O | Importar archivos |
| Esc | Cerrar el diálogo, salir de pantalla completa o volver |

## Archivos y configuración

- En **Ajustes** puedes activar la animación, cambiar la repetición y abrir la carpeta de música. Tu biblioteca vive en `%LOCALAPPDATA%\SurcoPC\Biblioteca`. Se conservan la cola, la posición de escucha, el orden y las favoritas. Para respaldarla, cierra Surco y copia esa carpeta completa.
- Al importar se crea una copia en la biblioteca. El menú de tres puntos permite quitarla sin afectar al archivo de origen. Las canciones de ejemplo eliminadas no vuelven a aparecer al iniciar la app.
- El servicio usa `%LOCALAPPDATA%\SurcoPC\Servidor`. En NTFS aprovecha enlaces físicos para compartir el espacio de los archivos descargados con la biblioteca. Evita editar a mano la caché del servicio.
- Para mover el programa dentro de la misma PC, cierra Surco y mueve toda la carpeta de distribución. Los datos se mantienen en tu perfil de Windows.

## Requisitos y problemas habituales

Windows de 64 bits con Microsoft Edge WebView2 Runtime. Las descargas y el servidor compartido requieren que `yt-dlp`, `ffmpeg` y `curl.exe` estén disponibles en el `PATH`. Conviene tener también `ffprobe` junto con FFmpeg. El paquete incluye QuickJS y los componentes auxiliares en `Servidor/runtime`. La reproducción local no necesita estos programas de descarga.

Si el servicio no arranca, verifica la carpeta Servidor y las herramientas anteriores. Si YouTube cambia y los enlaces dejan de funcionar, actualiza yt-dlp, cierra el reproductor y vuelve a abrirlo. Si cambia la salida de sonido, pausa y reanuda la canción.

## Para compilar a partir de Surco-PC-Codigo.zip

Desde la raíz del código extraído, con Rust estable para Windows x64, Python 3 y PowerShell, ejecuta `.\pc\compilar.ps1 -ReconstruirServidor`. Las pruebas del servidor necesitan las herramientas de descarga anteriores y FFmpeg con `libmp3lame`. Con el destino GNU, el script del servidor prepara las herramientas de MinGW en el proyecto. Con MSVC, abre PowerShell desde un entorno con el compilador de C++ y el SDK de Windows, incluido `rc.exe`. La primera compilación requiere Internet.

El script ejecuta las pruebas del motor y la aplicación. También puedes ejecutar `.\Surco-1.9.0\SurcoPC\Surco.exe --prueba` para comprobar la interfaz integrada, WinMM a volumen cero, las importaciones y la conexión al servicio con datos temporales en `%TEMP%\Surco-Prueba-<PID>`. El resultado se escribe en `resultado.txt`. Para comprobar la transferencia completa sin depender de Internet, la prueba usa una canción de muestra en la caché temporal del servidor.

Las licencias de las dependencias, las fuentes tipográficas y los componentes del servidor se incluyen en la distribución.
