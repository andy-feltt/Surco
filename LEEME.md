# Surco 1.9.0 para Android

Reproductor de música para Android 8.0 o posterior. El APK incluye tres canciones originales para probarlo sin configurar nada. El servidor de Windows permite añadir música desde enlaces y compartir canciones, favoritas y letras con Surco para PC.

Liquid Glass muestra la portada en el centro de un disco transparente. Para actualizar, instala **Surco.apk** sobre la versión anterior. Desinstalar la app borra la biblioteca local. Si ya habías elegido otro reproductor, puedes cambiarlo desde **Ajustes → Reproductor → Personalizar reproductor**.

| Qué quieres instalar | Paquete |
| --- | --- |
| Android y el servidor independiente de Windows | `Surco-Android-PC.zip` |
| Windows y Android | `Surco-1.9.0-Windows-Android.zip` |
| Windows, Android y LG webOS TV 6 o posterior | `Surco-1.9.0-Windows-Android-LG.zip` |

Para reproducir archivos locales basta con el teléfono. Para descargar desde enlaces o compartir la biblioteca, vincula la PC con el servidor 1.9.0.

## Primeros pasos

1. Pasa **Surco.apk** al teléfono. Ábrelo desde Archivos y sigue las indicaciones de Android para instalarlo. Si recibiste un ZIP, extráelo primero. No hace falta conectar el teléfono por USB para usar Surco.
2. En **Sonando ahora**, toca el disco o el botón de reproducción. Toca o arrastra la onda de sonido para avanzar o retroceder. Las barras iluminadas indican la parte reproducida. El corazón guarda una favorita. Toca el título para ver los datos del archivo.
3. Desliza hacia abajo sobre el disco o toca la flecha superior izquierda para abrir **Biblioteca**. Usa la carpeta para importar archivos Ogg Opus (`.opus` o `.ogg`) en mono o estéreo de hasta 512 MiB cada uno. Se guarda una copia y el original permanece donde estaba.
4. Busca una canción, artista o álbum con o sin tildes. Pulsa **Filtrar y ordenar** junto al corazón para ver favoritas, descargas o importaciones y ordenar por título, artista, fecha o duración. Al elegir una pista, Surco crea una cola con ese orden. Las búsquedas posteriores conservan la cola hasta que elijas otra pista.
5. La barra inferior reúne **Biblioteca**, **Estadísticas**, **Descargas** y **Ajustes**. Toca la canción del minirreproductor para volver a la vista grande. En **Ajustes**, donde se oculta el minirreproductor, toca el logotipo de Surco para volver.

## Vincular con Windows

1. Conecta los dos equipos a la misma red privada. Abre **Ajustes → Sincronización con Android y TV** en Windows y activa **Sincronizar biblioteca**.
2. Pulsa **Vincular Android con QR**. En Android, abre **Ajustes → Conectar con la PC → Vincular por QR**. Apunta la cámara al código de la PC o pulsa **Abrir imagen** para leerlo desde una captura.
3. Confirma **Vincular y sincronizar** para compartir la biblioteca, las letras y las estadísticas. Puedes elegir **Solo descargas** si prefieres mantener estos datos en el teléfono.

El QR contiene la clave de acceso. Evita compartirlo o dejar capturas accesibles. Si usas el servidor de consola, pulsa **Buscar PC** en el teléfono e introduce la clave que aparece en Windows.

Si cambia la IP, Android busca la PC en la red y verifica su identidad con la clave guardada. La búsqueda usa UDP 38787. Si la red bloquea las solicitudes de difusión, vuelve a escanear el QR o introduce la dirección nueva. La biblioteca utiliza HTTP local, normalmente en el puerto TCP 8787.

## Estadísticas

Puedes ver el total de horas y minutos, los artistas que más escuchas, los géneros predominantes, las canciones más reproducidas y las que más saltas. El gráfico de 24 horas usa la hora local de cada equipo. La evolución mensual resume los últimos 24 meses con actividad. Elige un dispositivo para consultar sus cifras por separado.

- El tiempo avanza con el audio. Una pausa o un salto en la onda de sonido no añade minutos.
- Una reproducción cuenta al escuchar 30 segundos o la mitad de la pista, lo que ocurra antes. Cambiar manualmente de pista antes del 90 % cuenta como salto si ya se escuchó parte de la canción.
- Los artistas y los géneros se ordenan por tiempo de escucha. Las canciones sin etiqueta de género sí cuentan en el tiempo total.
- Cada equipo conserva su historial mientras esté sin conexión. Con la sincronización activa comparte sus totales con los equipos vinculados. Reintentar una sincronización conserva el recuento correcto.

## Letras importadas

Las letras de archivo se intercambian antes de copiar los audios pendientes. Surco comparte el texto, las marcas de tiempo y el ajuste manual en la misma edición. Al importar el mismo archivo de audio en dos equipos, pueden existir dos entradas en la biblioteca. El servidor comprueba si los archivos son idénticos antes de compartir la letra entre ambas entradas. Si son grabaciones o codificaciones diferentes, importa la letra en la pista que utilizas.

Para comprobar el intercambio, importa un LRC, ajusta medio segundo, pulsa **Sincronizar ahora** y abre la misma pista en el otro dispositivo. Un TXT sin marcas de tiempo se comparte como texto y no sigue automáticamente la voz.

## Gestos y cola

En la imagen del reproductor, desliza a la **izquierda** para pasar a la siguiente canción o a la **derecha** para volver a la anterior. Mantén pulsado para acceder a **Personalizar reproductor**, **Cola de reproducción**, **Mostrar letra** y **Opciones de canción**.

1. Toca el icono de cola a la derecha de **A continuación**. También puedes mantener pulsado el título del minirreproductor. La tarjeta central de **A continuación** permite pasar a la pista siguiente.
2. Arrastra el asa de la derecha hacia arriba o abajo. Para mover una canción una posición, toca el asa y elige **Subir** o **Bajar**.
3. Desliza una fila hacia un lado o toca el asa y elige **Quitar de la cola**. La canción permanece en la biblioteca. Puedes mover la pista que suena, pero primero cambia de canción si quieres quitarla.

Para saltar a otra canción sin perder el orden que preparaste, tócala desde la cola. Elegir una pista desde **Biblioteca** crea una cola nueva.

## Crossfade

En **Ajustes → Reproductor → Crossfade**, mueve el control de 0 a 12 segundos. Prueba 5 segundos para empezar. Al acercarse el final, baja el volumen de la canción actual y sube el de la siguiente. El título y la letra cambian al empezar la nueva pista. El valor 0 desactiva el fundido. Cada equipo guarda su preferencia y empieza con el fundido desactivado.

El fundido se aplica al avance automático de la cola, también en modo aleatorio. Se acorta en canciones breves y se omite al saltar manualmente, repetir la misma canción o llegar al final de la cola sin repetición.

## Letra sincronizada

Toca el icono de diálogo a la izquierda de **A continuación** para abrir la letra. Se ocultan el artista, la onda de sonido y la fila de accesos inferiores. El título, el corazón y los controles de reproducción siguen a mano. Para volver al reproductor, pulsa la flecha superior izquierda.

Toca los tres puntos de **Opciones de letra** para ver el origen y los ajustes. Pulsa **Cambiar** para escoger otra versión. Si la letra tiene marcas de tiempo, también aparecerá **Sincronía**. Toca la **×** para ocultar las opciones y seguir leyendo.

Surco lee las letras compatibles incluidas en el archivo Opus. Si aún no hay letra, puedes buscarla o abrir un archivo directamente.

- **Buscar en LRCLIB** consulta [LRCLIB](https://lrclib.net/docs) por HTTPS. Solo al pulsarlo se envían el título y el artista disponibles. La app compara las versiones con la duración del audio y da preferencia a letras sincronizadas. Algunas canciones carecen de letra o solo tienen texto sin tiempos.
- **Abrir archivo .lrc o .txt** permite elegir un LRC o TXT en UTF-8 de hasta 256 KiB y 1500 versos. Un archivo con marcas como `[00:05.45]` activa el seguimiento. El texto sin marcas se lee con desplazamiento manual.
- Toca un verso sincronizado para saltar a ese momento. Al desplazarte por la letra, el seguimiento se suspende unos segundos. Pulsa **Seguir** para reanudarlo antes.
- Si el texto llega tarde, pulsa **−** para adelantarlo. Si llega pronto, pulsa **+** para retrasarlo. Cada toque cambia medio segundo y el intervalo máximo es de 30 segundos en cada dirección. Pulsa el valor central para volver a cero.

Con **Sincronizar biblioteca** activo en ambos equipos, Surco comparte la letra y su ajuste de tiempo por canción. Incluye los archivos importados, las letras encontradas en LRCLIB y las guardadas con la versión 1.2. Las letras integradas en Opus viajan con el audio. Si el panel está abierto se actualiza sin interrumpir la reproducción.

Si haces cambios sin conexión, se envían al volver a conectar. Si editas la misma canción en los dos equipos, se conserva la versión completa más reciente según el reloj de cada dispositivo. Es recomendable usar la hora automática. Las copias locales se pueden usar sin conexión. Al quitar una pista se quita también su letra de ese dispositivo. Las demás copias permanecen en el otro equipo y en el servidor.

Para probar el seguimiento sin Internet, elige **Marea baja** de **Isla Norte**, pulsa el icono de diálogo y abre `demo/Marea-baja.lrc` del paquete. Es un texto de ejemplo escrito al compás de la pista instrumental.

## Vincular Windows y Android manualmente

1. Instala **Surco.apk** sobre la instalación anterior de Android para conservar la biblioteca. Descarga y extrae la nueva versión de Windows en una carpeta completa. Cierra la versión anterior del reproductor y del servidor antes de abrir la nueva.
2. Conecta ambos equipos a la misma red privada de confianza. En **Surco para Windows → Ajustes**, activa **Sincronizar biblioteca**. Espera a que aparezca la dirección y pulsa el ojo para ver la clave. Si Windows pide permiso, limita el acceso a la red privada.
3. En **Surco para Android → Ajustes**, copia la dirección y la clave de la PC. Pulsa **Conectar**, activa **Sincronizar biblioteca** y confirma el intercambio. Si cambias la dirección o la clave, vuelve a activar la opción en Android.
4. Mantén Surco abierto en Windows y la app visible en Android durante el primer intercambio. **Sincronizar ahora** permite adelantar la próxima comprobación. Al volver a abrir las apps, se retoman los cambios pendientes.

Surco comparte las descargas, los archivos Opus importados, las favoritas, las letras y sus ajustes de tiempo. El intercambio va en ambas direcciones. Se transfieren los archivos completos para escuchar sin conexión. Se conservan la cola, el orden, el tema y la posición de escucha propios de cada equipo. Cada comprobación consulta los cambios del servidor. El mensaje de conexión en la PC indica que el servidor está listo, y el teléfono muestra cuándo terminó su último intercambio.

- Windows revisa la biblioteca cada 12 segundos y Android cada 15 segundos mientras está visible. Las descargas e importaciones pueden tardar más, según su tamaño y la red. Si pierdes la conexión, los cambios de favoritas se conservan y vuelven a enviarse al reconectar.
- Al vincular bibliotecas anteriores se reúnen las favoritas de ambas. Si cambias la misma favorita en ambos equipos sin conexión, prevalece la edición más reciente según el reloj de cada dispositivo. Conviene mantener la fecha y hora automáticas.
- Las descargas se identifican por su fuente. Un mismo archivo importado manualmente por separado en ambos dispositivos puede aparecer dos veces. Para evitarlo, impórtalo en uno y deja que Surco lo copie al otro. El límite por canción es de 512 MiB.
- Al quitar una canción se elimina la copia local y se recuerda esa decisión en ese dispositivo. Se conservan las copias de los demás equipos y del servidor. Para recuperarla puedes volver a descargarla o importarla.
- La sincronización usa HTTP local sin cifrar y un código de acceso. No publiques el puerto 8787 en Internet. Los equipos que tengan la clave y acceso a la red podrán consultar la biblioteca compartida. La carpeta de intercambio de Windows es `%LOCALAPPDATA%\Surco`. Al desactivar la opción, las copias ya transferidas se conservan.

## Escuchar en un televisor LG

1. Sigue `tv/Instalar.md` del paquete **Surco-1.9.0-Windows-Android-LG.zip** para instalar o actualizar Surco en un LG con webOS TV 6 o posterior.
2. Conecta el televisor a la misma red privada de confianza que la PC. Mantén abierto Surco 1.9.0 en Windows con **Sincronizar biblioteca** activado. Si acabas de importar música en Android, pulsa **Sincronizar ahora** y espera a que termine la copia.
3. En la TV elige **Vincular PC**, introduce la dirección y la clave que muestra Windows y pulsa **Conectar**.

La TV solicita cada canción a la PC. FFmpeg genera un MP3 en memoria a partir del Opus y conserva el archivo original. Mantén encendida la PC para escuchar la biblioteca compartida. En la TV puedes marcar favoritas, leer las letras compartidas y ajustar sus tiempos con **Ajustes de letra**. Desde ahí, pulsa **Cambiar · LRCLIB** para buscar y guardar otra versión. Para importar un archivo, usa Android o Windows.

## Apariencia

Abre **Ajustes → Reproductor → Personalizar reproductor** o mantén pulsada la imagen del reproductor y elige esa opción. Prueba **Liquid Glass**, **Tocadiscos**, **Casete**, **CD** o **Portada** en la vista previa. Toca **Listo** para cerrar.

- En **Tocadiscos**, elige un vinilo negro, transparente, rojo, blanco, multicolor o ilustrado. Combínalo con una base clásica, moderna, de madera, metálica o minimalista.
- Activa **Carátula en el vinilo** para usar la imagen de la canción en la etiqueta central. **Colores de la portada** adapta los tonos de la interfaz a esa imagen.
- En **Ajustes → Reproductor → Tema**, elige **Oscuro**, **Claro**, **Sistema** u **OLED**. El modo OLED mantiene el fondo negro incluso con los colores de la portada activados. Estos ajustes se guardan en el teléfono.

## Descargar desde un enlace

1. Conecta la PC y el teléfono a la misma red doméstica de confianza. La PC puede usar Ethernet.
2. En el paquete conjunto, abre **SurcoPC/Surco.exe** y activa la sincronización en Ajustes. Si usas el paquete con el servidor independiente, abre **Iniciar servidor.cmd** y mantén a su lado la carpeta **Servidor**. Si Windows pide permiso de red, elige solo tu red privada.
3. En el teléfono pulsa el engranaje. Introduce la dirección y la clave que muestra la PC. Pulsa **Conectar**. La app recuerda ambos datos. La conexión usa HTTP sin cifrar. Evita las redes públicas y no abras el puerto a Internet.
4. Abre **Descargas** en la barra inferior. Pega el enlace de YouTube, YouTube Music o Spotify y toca la flecha de descarga junto al enlace. Mantén abierta la ventana de la PC y deja la app visible mientras se copian los archivos.
5. Si se pierde la conexión, revisa la dirección de la consola y pulsa **Reintentar conexión**. Si reiniciaste el servidor, vuelve a enviar el enlace. Se reutilizan los archivos que ya están en la PC o en el teléfono. Detener las transferencias al teléfono permite que la PC termine de preparar su copia.
6. En el resumen de una playlist puedes reproducir las canciones que llegaron en el orden de la lista. Los errores aparecen por pista. Cuando acabe la transferencia puedes cerrar el servidor con **Ctrl+C**. Las canciones quedan en el teléfono.

Si un enlace de YouTube contiene el parámetro `list=`, se procesa la lista aunque el enlace también apunte a un vídeo. Para una canción individual comparte un enlace sin ese parámetro.

En Spotify, Surco consulta títulos y artistas y busca una versión pública en YouTube. La vista pública de Spotify puede ser parcial y la versión encontrada puede ser distinta. Los contenidos privados, restringidos, retirados o sin coincidencia pueden quedar fuera. Descarga únicamente contenido que tengas autorización para guardar. Consulta la [guía del servidor](server/README.md) para listas largas, acceso autorizado con token, configuración de red y solución de problemas.

## Datos y compatibilidad

- Para quitar una copia local, mantén pulsada su fila en **Biblioteca** y elige **Quitar de la biblioteca**. Desinstalar la app borra la biblioteca local. Conserva tus originales.
- En Windows el servidor guarda la música en `%LOCALAPPDATA%\Surco\Audio`. La clave está en `%LOCALAPPDATA%\Surco\clave.txt`. Con la sincronización activa, la app de Windows lo gestiona automáticamente. Si lo iniciaste desde la consola, deberás cerrarlo allí.
- El APK incluye ARM de 64 y 32 bits y x86 de 64 bits. La interfaz funciona con los controles nativos de Android y Canvas, sin navegador ni WebView.
- Para iniciar el servidor, Windows debe encontrar `ffmpeg`, `yt-dlp` y `curl.exe` en el `PATH`. Para usar el APK basta con instalarlo en el teléfono.

## Desarrollo

En el repositorio, `src/` contiene el núcleo de Android en Rust. Gestiona el formato Ogg Opus, la lectura de etiquetas y portadas, la biblioteca, las colas y las preferencias de reproducción. En `android/` están las pantallas nativas, el puente JNI en Java, el selector de archivos, el cliente de red y el servicio MediaPlayer con sesión multimedia. El [servidor para Windows](server/README.md) también está escrito en Rust.

Para generar el APK en Windows x64, abre PowerShell en la raíz del repositorio o de `Surco-Codigo.zip` extraído. Ejecuta estos comandos.

```powershell
.\PrepararAndroid.ps1
.\Compilar.ps1
```

La primera orden descarga las herramientas que falten en `.tools`. La segunda construye y verifica **Surco.apk**. Conserva **.tools/signing** en privado para firmar actualizaciones. El ZIP excluye esa carpeta. Si generas otra clave en otra PC, Android no aceptará ese APK como actualización de la instalación anterior.

Para ejecutar las pruebas del reproductor en esta PC puedes usar estos comandos.

```powershell
$env:CARGO_HOME = "$PWD\.tools\cargo"
$env:RUSTUP_HOME = "$PWD\.tools\rustup"
$env:Path = "$env:CARGO_HOME\bin;$env:Path"
cargo test --locked --release
cargo build --locked --release
```

La carpeta `web/` conserva el prototipo y los dibujos vectoriales. El APK incluye de esa carpeta únicamente los recursos gráficos y las tipografías. Para regenerar las capas del tocadiscos y los iconos de Android a partir de los dibujos, ejecuta `node extras/dibujar.cjs` con Playwright y Edge instalados. Los recursos ya están incluidos.

Las pruebas de `extras/` usan Node.js, Playwright y Microsoft Edge con el prototipo de interfaz y el motor Rust de escritorio. **probar-ui.cjs** comprueba la navegación y los filtros. **probar-descarga.cjs** usa un servidor temporal local, simula una interrupción de red y descarga un tema de prueba con licencia abierta. Para revisar la aplicación nativa instala el APK en Android. **componer.py** genera las tres canciones de muestra. El proyecto incluye las portadas en `web/covers/` y las instrucciones para generarlas en `extras/Portadas.md`. Los avisos de terceros están en [LICENCIAS-ANDROID.txt](extras/LICENCIAS-ANDROID.txt), `web/fonts/` y, después de compilar el servidor, en `Servidor/LICENCIAS.txt`.
