# Surco 1.8.1 · Música, favoritas y letras en Windows, Android y LG

## Actualizar

Elige un solo paquete según los equipos que vayas a usar.

- **Surco-1.8.1-Windows-Android.zip** incluye el reproductor y el servidor de Windows y la aplicación para Android.
- **Surco-1.8.1-Windows-Android-LG.zip** incluye todo lo anterior y añade la aplicación para LG con webOS TV 6 o posterior. Sigue la guía incluida en la carpeta `tv/Instalar.md` de ese paquete.

Extrae el ZIP completo en una carpeta nueva. Cierra las versiones anteriores de Surco y su servidor. Abre **SurcoPC/Surco.exe** en Windows. Para actualizar la TV, vuelve a ejecutar **tv/Instalar en LG.cmd** desde esta nueva carpeta.

Las aplicaciones **1.8.1** para Windows, Android y LG incluyen los nuevos colores de portada y son compatibles con el servidor **1.8.0**. En el teléfono, instala **Surco.apk** sobre la versión anterior para mantener tus canciones. Desinstalarla borraría los datos locales.

## Vincular Android por QR

1. Conecta los dos equipos a la misma red privada. Abre **Ajustes → Sincronización con Android y TV** en Windows y activa **Sincronizar biblioteca**.
2. Pulsa **Vincular Android con QR**. En Android, abre **Ajustes → Vincular por QR**. Apunta la cámara al código de la PC o pulsa **Abrir imagen** para leerlo desde una captura.
3. Confirma **Vincular y sincronizar** para compartir la biblioteca, las letras y las estadísticas. Puedes elegir **Solo descargas** si prefieres mantenerlos en el teléfono.

El QR contiene la clave de acceso. Evita compartirlo o dejar capturas accesibles. Si usas el servidor de consola, pulsa **Buscar PC** en el teléfono e introduce la clave que aparece en Windows.

Si cambia la IP, Android busca la PC en la red y verifica su identidad con la clave guardada. La búsqueda usa UDP 38787. Si la red bloquea las solicitudes de difusión, vuelve a escanear el QR o introduce la dirección nueva. La biblioteca utiliza HTTP local, normalmente en el puerto TCP 8787.

En LG, la primera vinculación se hace con dirección y clave. Si la dirección cambia, Surco intenta encontrar el nombre local de la PC. Cuando el televisor o el router no admite esta comprobación, vuelve a indicar la dirección en **Vincular PC**.

## Cómo leer las estadísticas

Abre el icono de barras en Windows, **Ajustes → Estadísticas de escucha** en Android o **Estadísticas** en LG.

El historial comienza en esta versión. Puedes ver el total de horas y minutos, los artistas que más escuchas, los géneros predominantes, las canciones más reproducidas y las que más saltas. El gráfico de 24 horas usa la hora local de cada equipo. La evolución mensual resume los últimos 24 meses con actividad. Elige un dispositivo para consultar sus cifras por separado.

- El tiempo avanza con el audio. Una pausa o un salto en la barra de progreso no añade minutos.
- Una reproducción cuenta al escuchar 30 segundos o la mitad de la pista, lo que ocurra antes. Cambiar manualmente de pista antes del 90 % cuenta como salto si ya se escuchó parte de la canción.
- Los artistas y los géneros se ordenan por tiempo de escucha. Las canciones sin etiqueta de género sí cuentan en el tiempo total.
- Cada equipo conserva su historial mientras esté sin conexión. Con la sincronización activa comparte sus totales con los equipos vinculados. Reintentar una sincronización conserva el recuento correcto.

## Comprobar una letra importada

Las letras de archivo se intercambian antes de copiar los audios pendientes. Surco comparte el texto, las marcas de tiempo y el ajuste manual en la misma edición. Al importar el mismo archivo de audio en dos equipos, pueden existir dos entradas en la biblioteca. El servidor comprueba si los archivos son idénticos antes de compartir la letra entre ambas entradas. Si son grabaciones o codificaciones diferentes, importa la letra en la pista que utilizas.

Para comprobar el intercambio, importa un LRC, ajusta medio segundo, pulsa **Sincronizar ahora** y abre la misma pista en el otro dispositivo. Un TXT sin marcas de tiempo se comparte como texto y no sigue automáticamente la voz.

## Reproductor y biblioteca

En **Windows**, usa la barra inferior para repetir, cambiar de pista, pausar, activar el modo aleatorio y mostrar la letra. Pulsa el icono de diálogo junto al volumen o la tecla **L** para alternar entre la letra y el vinilo. Los controles se mantienen en su lugar mientras cambia la vista.

El botón de panel junto a Ajustes o la tecla **B** ocultan y muestran la biblioteca. Surco recuerda tu elección. Al buscar una canción se abre la lista. Para ampliar la letra, oculta la lista y activa la pantalla completa con **F11** o el botón de las cuatro esquinas. Pulsa **Esc** para volver a la ventana.

En **Android**, desliza hacia abajo sobre el vinilo, el título o el encabezado de la letra para volver a **Canciones**. La música sigue sonando. Toca el minirreproductor para regresar. Arrastra la onda en la vista del vinilo para avanzar o retroceder en la canción.

El icono de diálogo a la izquierda del botón de pista anterior alterna entre la letra y el vinilo con un toque. Para importar archivos o abrir Descargas, usa los botones junto al título **Canciones**.

## Gestos y minirreproductor

Desliza la imagen del reproductor hacia la **izquierda** para avanzar o hacia la **derecha** para volver a la canción anterior. En Windows arrastra con el ratón. En LG usa el puntero del mando o los botones de reproducción de la barra inferior.

Para trabajar con Surco siempre visible en **Windows**, pulsa **Minirreproductor flotante** en la barra superior o **Ctrl + Mayús + M**. Arrastra por el título o la portada para moverlo. Pulsa **Esc** o **Volver al reproductor** para recuperar la ventana anterior sin interrumpir la música. La **×** cierra Surco.

## Editar la cola

| Equipo | Abrir | Reordenar |
| --- | --- | --- |
| Android | Toca el contador de pistas junto al artista o mantén pulsado el título de la barra inferior. | Arrastra el asa derecha o tócala y elige **Subir** o **Bajar**. |
| Windows | Usa el contador de pistas o el icono de cola de la barra inferior. | Arrastra el asa, pulsa en ella para ver las opciones o enfócala con **Tab** y usa **↑ ↓**. |
| LG | Abre **Cola**. | Pulsa **OK** en las tres rayas de la fila y usa **↑ ↓**. Confirma con **OK** o cancela con **Atrás**. También puedes arrastrar con el puntero. |

Desliza una fila hacia un lado para quitarla. También puedes usar la **×** en Windows y LG o **Quitar de la cola** en el menú del asa de Android. La canción permanece en tu biblioteca. Puedes mover la pista actual y quitarla cuando empiece a sonar otra.

Cada equipo conserva su propia cola. En Windows y Android, elige una pista desde la cola para mantener el orden editado o desde la biblioteca para crear una cola nueva. En LG, usa **Restablecer** en la cola para recuperar el orden y los filtros de la biblioteca.

## Crossfade en Windows y Android

En **Ajustes → Reproducción → Crossfade**, mueve el control de 0 a 12 segundos. Prueba 5 segundos para empezar. Al acercarse el final, baja el volumen de la canción actual y sube el de la siguiente. El título y la letra cambian al empezar la nueva pista. El valor 0 desactiva el fundido. Cada equipo guarda su preferencia y empieza con el fundido desactivado.

El fundido se aplica al avance automático de la cola, también en modo aleatorio. Se acorta en canciones breves y se omite al saltar manualmente, repetir la misma canción o llegar al final de la cola sin repetición.

## Letra sincronizada en Windows y Android

Al abrir la letra, Surco oculta el origen, **Cambiar** y la barra **Sincronía** para dejar más espacio a los versos.

- En [Android](Capturas/Android-1.6-Letra.png), también se ocultan el artista y la onda. Se mantienen el título, el corazón y los controles de reproducción. Toca los tres puntos de arriba a la derecha para [abrir las opciones de letra](Capturas/Android-1.6-Letra-Ajustes.png). Toca la **×** para ocultarlas.
- En [Windows](Capturas-PC/Windows-1.6-Letra.png), pulsa el icono de los tres deslizadores de arriba a la derecha para [ver los ajustes de letra](Capturas-PC/Windows-1.6-Letra-Ajustes.png). Vuelve a pulsarlo para ocultarlos.

Si el archivo Opus contiene una letra compatible, Surco la lee directamente. Para escoger otra versión, abre las opciones y pulsa **Cambiar**. Si aún no hay letra, puedes buscarla o abrir un archivo directamente.

- **Buscar en LRCLIB** consulta [LRCLIB](https://lrclib.net/docs) por HTTPS. Solo al pulsarlo se envían el título y el artista disponibles. La app compara las versiones con la duración del audio y da preferencia a letras sincronizadas. Algunas canciones carecen de letra o solo tienen texto sin tiempos.
- **Abrir archivo** permite elegir un LRC o TXT en UTF-8 de hasta 256 KiB y 1500 versos. Un archivo con marcas como `[00:05.45]` activa el seguimiento. El texto sin marcas se lee con desplazamiento manual.
- Toca un verso sincronizado para saltar a ese momento. Al desplazarte por la letra, el seguimiento se suspende unos segundos. Pulsa **Seguir** para reanudarlo antes.
- En letras con marcas de tiempo, abre las opciones para ver **Sincronía**. Si el texto llega tarde, pulsa **−** para adelantarlo. Si llega pronto, pulsa **+** para retrasarlo. Cada toque cambia medio segundo y el intervalo máximo es de 30 segundos en cada dirección. Pulsa el valor central para volver a cero.

Con **Sincronizar biblioteca** activo en ambos equipos, Surco comparte la letra y su ajuste de tiempo por canción. Incluye los archivos importados, las letras encontradas en LRCLIB y las guardadas con la versión 1.2. Las letras integradas en Opus viajan con el audio. Si el panel está abierto se actualiza sin interrumpir la reproducción.

Si haces cambios sin conexión, se envían al volver a conectar. Si editas la misma canción en los dos equipos, se conserva la versión completa más reciente según el reloj de cada dispositivo. Es recomendable usar la hora automática. Las copias locales se pueden usar sin conexión. Al quitar una pista se quita también su letra de ese dispositivo. Las demás copias permanecen en el otro equipo y en el servidor.

Para probar el seguimiento sin Internet, elige **Marea baja** de **Isla Norte**, pulsa el icono de diálogo y abre `demo/Marea-baja.lrc` del paquete. Es un texto de ejemplo escrito al compás de la pista instrumental.

## Vincular Android con la PC

1. Conecta la PC y el teléfono a la misma red privada de confianza.
2. En Windows, abre **Ajustes → Sincronización con Android y TV** y activa **Sincronizar biblioteca**. Anota la dirección que muestra Surco. Pulsa el ojo para ver la clave.
3. En Android, abre **Ajustes → Conectar con la PC**. Copia la dirección completa y la clave. Pulsa **Conectar** y activa **Sincronizar biblioteca** debajo del botón de descargas. Confirma que quieres compartir tus archivos.
4. Deja ambas apps abiertas durante la primera copia. Puedes pulsar **Sincronizar ahora** para comprobar los cambios inmediatamente.

Se comparten las canciones descargadas e importadas, las favoritas, las letras y sus ajustes de tiempo. Las copias permiten escuchar sin conexión. Mientras Surco esté abierto en Windows y visible en Android, la aplicación revisará si hay cambios cada pocos segundos. Si cierras una app, al volver a abrirla se aplican los cambios pendientes. La primera sincronización puede tardar unos minutos.

Quitar una pista solo elimina la copia del dispositivo en el que la quitaste. Si importas manualmente el mismo archivo en los dos equipos, puede aparecer dos veces. Basta con importarlo en uno de ellos.

## Vincular un televisor LG con la PC

1. Conecta la TV y la PC a la misma red privada de confianza. Puedes hacerlo sin teléfono. En Surco 1.8.1 para Windows, activa **Ajustes → Sincronización con Android y TV → Sincronizar biblioteca**. Si ya vinculaste Android, usa la misma dirección y clave.
2. Abre Surco en la TV y elige **Vincular PC**. Escribe la dirección completa que muestra Windows, con el puerto, y la clave de 12 caracteres. Pulsa **Conectar**.
3. En **Biblioteca**, elige una canción con las flechas del mando y pulsa **OK** para escucharla. El corazón comparte tus favoritas. El icono de diálogo muestra la letra. En **Ajustes de letra** puedes ajustar los tiempos o pulsar **Cambiar · LRCLIB** para buscar otra letra. Confirma con **OK** la versión que quieras compartir.

Mantén encendida la PC y abierto Surco mientras escuchas la biblioteca compartida. Al elegir cada pista, el servidor 1.8.0 usa FFmpeg para generar un MP3 en memoria a partir del Opus original. El archivo original se conserva en la PC. La TV recibe una dirección temporal para leer el audio directamente por HTTP. El MP3 puede ocupar hasta 64 MiB.

## Personalizar el reproductor

En **Windows** y **Android**, abre **Ajustes → Personalizar reproductor**. También puedes mantener pulsada la imagen del reproductor. En Android, elige **Personalizar reproductor** en el menú que aparece. En **LG**, abre **Estilo** o mantén pulsado **OK** con el puntero sobre el reproductor. Usa **↑ ↓** para recorrer las opciones y **← →** u **OK** para cambiar el valor.

Elige **Tocadiscos**, **Casete**, **CD** o **Portada**. En el tocadiscos, combina seis tipos de vinilo con cinco bases y usa la carátula como etiqueta central. **Colores de la portada** adapta la interfaz a cada canción. Para ver carátulas de pistas compartidas en LG, usa el servidor 1.8.0 y archivos con imágenes JPEG o PNG integradas.

Para un fondo negro, selecciona **Ajustes → Tema → OLED** en Android, **Negro OLED** en el panel de personalización de Windows o **Modo OLED** en **Estilo** en LG. Cada equipo guarda sus propias preferencias de apariencia.

## Si no conecta

Comprueba que Surco esté abierto en la PC y que la dirección siga coincidiendo. Si cambiaste la clave, vuelve a escanear el QR. Si Windows pide permisos de red, limita el acceso a tu red privada. No expongas el puerto 8787 a Internet. El servidor utiliza HTTP sin cifrar. Quien tenga acceso a la red y conozca la clave podrá acceder a los archivos compartidos.

En la TV, abre **Vincular PC** y comprueba la dirección y la clave. Si la TV muestra la biblioteca pero falla el audio, prueba **Marea baja**. Es una muestra guardada en el televisor. Si funciona, prueba una pista importada desde Windows. Comprueba que la PC y la TV ejecuten la versión 1.8.1 y que Windows tenga FFmpeg con `libmp3lame`.

Encontrarás más información en la guía de Windows. Está en `SurcoPC/LEEME.md` dentro del ZIP y en `pc/LEEME.md` en el repositorio.
