# Surco 1.9.0 para LG webOS TV 6 o posterior

Surco se instala desde Windows mediante **Developer Mode** de LG. Elige `Surco-1.9.0-Windows-Android-LG.zip` para obtener el reproductor de Windows y el servidor junto con la app de TV. Si ya actualizaste Windows, puedes usar `Surco-LG-webOS.zip`. La sesión de desarrollador tiene una duración limitada. Para conservar Surco en el televisor, renuévala antes de que venza.

## Si ya usabas una versión anterior

1. Cierra Surco en la TV y en Windows. Si iniciaste el servidor por separado, cierra también su consola con **Ctrl+C**.
2. Extrae el paquete completo 1.9.0 en una carpeta nueva y abre `SurcoPC/Surco.exe` desde ahí. Conserva toda la carpeta `SurcoPC`, incluido su servidor. La biblioteca de Windows queda en tu perfil.
3. En **Developer Mode** comprueba que la sesión esté activa y enciende **Key Server**. Repite el [paso 3](#3-instala-y-abre-surco) con el instalador nuevo. Usa el IPK 1.9.0 y vuelve a vincular la PC si la TV lo pide.
4. [Prueba el audio](#comprobar-el-audio) con una canción de muestra y otra compartida. Si también usas Android, instala el nuevo APK sobre el anterior para conservar la biblioteca.

## 1. Prepara la PC

1. Extrae el ZIP. Deja juntos `Instalar en LG.cmd`, `Instalar-en-LG.ps1` y `app.surco.tv_1.9.0_all.ipk` dentro de `tv`. Si descargaste el código fuente, primero genera el IPK con `tv/compilar.ps1` siguiendo `docs/Compilar.md`.
2. Si falta Node.js, instala la [versión LTS actual para Windows](https://nodejs.org/es/download). La [CLI 3.2.6 de LG](https://www.npmjs.com/package/@webos-tools/cli/v/3.2.6) requiere Node.js 20 o superior.
3. Si no tienes la CLI de LG, abre **Símbolo del sistema** desde Inicio y ejecuta el siguiente comando una sola vez.

   ```bat
   npm install -g @webos-tools/cli@3.2.6
   ```

El instalador también reconoce una copia local de las herramientas en `.tools/webos-cli`. Si ya están preparadas, no hace falta instalarlas de nuevo. Consulta la [guía de instalación de LG](https://webostv.developer.lge.com/develop/tools/cli-installation) si necesitas más ayuda.

## 2. Prepara el televisor

1. Conecta la PC y la TV a la misma red privada. Evita redes de invitados que aíslen los dispositivos.
2. En **Inicio** del televisor abre **Apps** o **LG Content Store**, busca **Developer Mode** de LG e instálala.
3. Abre **Developer Mode** e inicia sesión con tu [cuenta de desarrollador de LG](https://webostv.developer.lge.com/). Activa **Dev Mode Status** y espera a que la TV se reinicie.
4. Abre **Developer Mode** otra vez y activa **Key Server**. Deja esa pantalla abierta para leer la dirección IP y la clave **Passphrase**. La [guía de LG](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app) incluye capturas de estos pasos.

## 3. Instala y abre Surco

1. En la PC haz doble clic en **Instalar en LG.cmd**. Escribe la IPv4 de la **TV**, por ejemplo `192.168.1.25`, y pulsa Intro. Omite cualquier prefijo o puerto.
2. Cuando la herramienta de LG muestre `input passphrase`, escribe los **seis caracteres** que aparecen en la TV, respetando mayúsculas y minúsculas. Pulsa Intro. La clave puede verse al escribirla. Evita compartir o grabar esa ventana. La contraseña de tu cuenta LG solo se introduce en la TV.
3. Espera la confirmación. El instalador abrirá Surco. Si la instalación terminó y falló la apertura, busca **Surco** en **Inicio** del televisor. Puedes apagar **Key Server** después de instalar. Deja **Dev Mode Status** activo.

El asistente usa los [comandos oficiales de LG](https://webostv.developer.lge.com/develop/tools/cli-dev-guide). Registra `surco-lg` en una carpeta temporal separada de tus otros dispositivos. Al terminar borra esa carpeta y las claves que guardó la CLI. Si se interrumpe Windows, revisa en `%TEMP%` si quedó una carpeta `Surco-webOS-` seguida de un identificador. Elimina la de esa sesión cuando el instalador ya esté cerrado. Cada nueva instalación requiere la clave que muestre la TV en ese momento.

## 4. Escucha tu biblioteca

Las tres canciones de muestra funcionan sin la PC. **Marea baja** incluye una letra de ejemplo. Para usar tu música, cierra las versiones anteriores de Surco y abre **SurcoPC/Surco.exe** de la versión 1.9.0 con el servidor 1.9.0. En **Ajustes → Sincronización con Android y TV** activa **Sincronizar biblioteca**. Espera a que termine la sincronización de las canciones.

En la TV, abre **Vincular PC**. Introduce la dirección de **la PC** con su puerto y la clave de **12 caracteres** que muestra Surco en Windows. Pulsa **Conectar**. La TV recuerda estos datos. Para borrarlos, selecciona **PC conectada → Desvincular**. Usa únicamente una red privada de confianza, ya que el servidor local utiliza HTTP sin cifrar. No abras el puerto en el router.

El primer enlace en la TV se hace con el mando y la clave. El QR que muestra la PC sirve para vincular Android. Tras guardar el enlace con el servidor 1.9.0, Surco comprueba su identidad. Si cambia la IP, también prueba el nombre local de la PC y verifica la respuesta antes de guardar la dirección nueva. Esta recuperación requiere que la TV resuelva nombres `.local` en tu red y disponga de Web Crypto. Si no logra encontrarla, corrige el campo **Dirección de la PC** y pulsa **Reconectar**. Conserva la clave y la cola al hacerlo.

Mantén la PC encendida y Surco abierto para escuchar tu biblioteca. El servidor usa FFmpeg para generar un MP3 temporal de 192 kb/s a partir del Opus original, que conserva intacto. La preparación puede tardar unos segundos. El máximo por pista es de 64 MiB de MP3, unos 46 minutos. Se eligió este formato por la [compatibilidad de audio de LG](https://webostv.developer.lge.com/develop/specifications/video-audio-60).

Desde 1.6.1, el servidor entrega una dirección temporal, válida para una canción y para la IP de la TV. El permiso dura como máximo dos horas. El reproductor de webOS lee el audio por HTTP y puede pedir solo los segmentos que necesita. No compartas las direcciones temporales, la clave de Surco ni la contraseña de Developer Mode.

### Comprobar el audio

1. Selecciona **Marea baja** y pulsa **OK**. Comprueba que avanza el contador y suena la música. Esta prueba usa el audio incluido en la TV y funciona sin el servidor.
2. Elige una canción de tu biblioteca que hayas importado desde la PC o el teléfono. Espera a que se prepare el audio. Pausa, reanuda y adelanta diez segundos desde la onda de sonido.
3. Si algo falla, anota el mensaje completo de la pantalla y en cuál de las dos pruebas ocurrió. Usa la tabla de diagnóstico de esta guía para localizar el problema.

### Usar el mando

- Muévete con las flechas hasta el control resaltado y pulsa **OK**. También puedes usar el puntero del Magic Remote. **Atrás** cierra primero las opciones abiertas.
- Surco abre **Sonando** con el foco en reproducción. Pulsa **↑** para ir a la onda de sonido, **↑** de nuevo para llegar al corazón y una vez más para elegir una pestaña del menú. En la onda, pulsa **OK**, usa **←** o **→** para saltar diez segundos y vuelve a pulsar **OK** para terminar.
- La onda muestra el perfil de cada pista. Con servidores anteriores o pistas sin datos de amplitud, la TV conserva la onda clásica de Surco y marca el avance de la reproducción.
- Pulsa **↓** desde reproducción para ver la siguiente pista. **OK** la reproduce, **←** lleva a la letra y **→** al botón de la cola. Para volver a **Biblioteca** desde **Sonando**, pulsa **Atrás**. Elige **Ver reproductor** o la canción de la barra inferior para regresar a **Sonando**.
- El corazón comparte las favoritas. El icono de diálogo alterna entre el reproductor y los versos. Con el foco en los versos usa **↑** o **↓** y pulsa **OK** para saltar a ese momento de la canción.
- En la letra, el botón de deslizadores abre los ajustes. En letras sincronizadas, **−** adelanta medio segundo, **+** retrasa medio segundo y el valor central restablece el ajuste.
- Con la PC vinculada, **Cambiar · LRCLIB** consulta [LRCLIB](https://lrclib.net/docs) por Internet usando el título y el artista. Pulsa **OK** en el resultado que quieras guardar en tus dispositivos. Para importar un archivo LRC o TXT usa Android o Windows.

La TV revisa las letras compartidas al abrir la vista y después cada 15 segundos mientras mantiene la conexión. Si importas una letra en Windows o Android, espera a que ese dispositivo termine de sincronizar. Una letra TXT sin tiempos se muestra con desplazamiento manual. Un LRC con marcas válidas permite seguir los versos y ajustar la sincronía.

### Consultar las estadísticas

Abre **Estadísticas** y usa **← →** u **OK** en el selector superior para alternar entre el total de todos los equipos, esta TV y cada dispositivo vinculado. Pulsa **↓** para ir a los controles de reproducción o **Atrás** para regresar a la biblioteca.

- El contador registra el tiempo de escucha desde que instalas la actualización. Las pausas y los saltos de posición quedan fuera. Una reproducción cuenta al escuchar 30 segundos o la mitad de una pista corta. Un cambio manual de canción antes del 90 % se registra como salto si la pista ya sonó.
- Los artistas y géneros se ordenan por tiempo de escucha. Solo se clasifican los géneros que figuran en los metadatos de la pista. El gráfico agrupa el tiempo por hora local. La TV muestra el artista y el género predominantes de los tres meses más recientes con actividad.
- La TV guarda sus propias cifras y las comparte cuando se conecta al servidor 1.9.0. Si está sin conexión, muestra la última copia disponible. **Desvincular** retira de la TV los resúmenes de los demás equipos. Las escuchas históricas de esta TV se conservan en el televisor y las ya compartidas permanecen en el servidor.

### Personalizar el reproductor

Abre **Estilo** en la parte superior o mantén pulsado el botón **OK** con el puntero sobre el reproductor. Usa **↑ ↓** para recorrer las opciones y **← →** u **OK** para cambiar el valor. La vista de la izquierda se actualiza al instante. El televisor recuerda tus elecciones entre sesiones. **Restablecer** recupera el aspecto original.

- En una instalación nueva, **Liquid Glass** muestra un disco transparente con la portada en el centro. Si actualizas y conservas otro reproductor, selecciona **Estilo → Reproductor → Liquid Glass** para probarlo.
- También puedes elegir **Tocadiscos**, **Casete**, **CD** o **Portada**. En el tocadiscos puedes combinar seis discos con bases de estilo clásico, moderno, de madera, metálico o minimalista. **Carátula en el vinilo** sustituye la etiqueta central por la imagen de la canción.
- **Colores de la portada** usa la imagen como fondo en **Sonando** y resalta sus tonos en el resto de las vistas. Un contorno blanco indica dónde está el foco del mando. Con **Modo OLED** el fondo queda negro. Las canciones compartidas con una imagen JPEG o PNG integrada necesitan el servidor 1.7.0 o posterior para mostrarla.
- Con el puntero, arrastra el reproductor a la izquierda para avanzar y a la derecha para volver a la pista anterior. También puedes usar los botones de la barra inferior.

### Editar la cola

1. Abre **Cola**. Pulsa **OK** en una canción para escucharla o selecciona el botón de tres rayas a su derecha para moverla.
2. Con el mando, pulsa **OK** sobre las tres rayas y usa **↑ ↓** para cambiar la posición, incluso entre páginas. **OK** confirma el orden y **Atrás** cancela. Con el puntero, arrastra verticalmente la fila o las tres rayas. Mantén el arrastre en el borde superior o inferior para cambiar de página.
3. Desliza una fila hacia un lado o pulsa su **×** para quitarla de la cola. La canción sigue en la biblioteca. La pista actual se puede mover y se puede quitar después de cambiar de canción.

El orden editado se guarda en la TV. Las búsquedas, los filtros y los cambios de favoritas conservan la cola. Seleccionar desde la biblioteca una canción que quitaste vuelve a incluirla. **Restablecer** forma una nueva cola con el orden y los filtros de la biblioteca. Al desvincular la PC se elimina la cola personalizada.

## Renovar la sesión o quitar Surco

- **Renovar.** En **Developer Mode** revisa **Remain Session**. Con la TV conectada a Internet pulsa **EXTEND** antes de llegar a cero. Comprueba que el tiempo haya aumentado.
- **Si vence.** Una sesión vencida ya no se puede extender. Al reiniciar, webOS puede desactivar el modo desarrollador. Según [LG](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app), al desactivarse se eliminan **todas las aplicaciones instaladas con ese modo**. Vuelve a activarlo y repite la instalación.
- **Quitar solo Surco.** En **Inicio** selecciona Surco, mantén pulsado **OK** para editar la lista de aplicaciones y elige la papelera o la X. Confirma la eliminación. La [opción de edición varía según el modelo](https://www.lg.com/es/soporte/soporte-producto/resolucion-problemas/help-library/cs-CT20126076-20153409013590/).

## Si hay problemas

| Síntoma | Qué comprobar |
| --- | --- |
| El contador avanza pero no se oye la música | Comprueba el silencio, el volumen y la salida de sonido de la TV con otra app. |
| Surco pide autorizar el sonido | Selecciona el botón de reproducción y pulsa **OK** en el mando. |
| Tampoco arranca **Marea baja** | Cierra Surco y vuelve a abrirlo. Si persiste, verifica que instalaste el IPK 1.9.0. Anota el modelo de LG, la versión de webOS y el mensaje exacto. |
| Las muestras funcionan pero falla la biblioteca | Comprueba que el servidor anterior esté cerrado y que tanto Windows como la TV ejecuten Surco 1.9.0. Usa **Reconectar** y selecciona otra vez la canción. El servidor de Windows necesita `ffmpeg`, `yt-dlp` y `curl.exe` en el `PATH`. Ejecuta `ffmpeg -hide_banner -encoders` y comprueba que aparezca `libmp3lame`. |
| Solo falla una pista | Prueba a reproducirla en Windows y comprueba que terminó de sincronizarse. Prueba otra canción más corta por si el MP3 supera el límite de tamaño. |
| La pista deja de sonar tras cambiar la red o una pausa larga | Comprueba la dirección de la PC y vuelve a seleccionar la canción para obtener un permiso nuevo. |

Si el reproductor nativo no acepta la dirección temporal o sigue activo el servidor 1.6.0, Surco intenta leer el MP3 completo. Como último recurso puede decodificarlo con Web Audio en los modelos compatibles. Este último método admite archivos de hasta 12 MiB para limitar el uso de memoria del televisor. Para usar el acceso por segmentos, actualiza también Windows a 1.9.0.

- **No conecta.** Comprueba que **Key Server** siga activo, revisa la IP actual en la TV y vuelve a ejecutar el instalador. Se aceptan direcciones `10.x.x.x`, `172.16.x.x` a `172.31.x.x` y `192.168.x.x`. No hace falta abrir puertos en el router.
- **Falla la instalación.** Revisa que la sesión esté activa, que haya espacio en la TV y que uses la clave actual. Si descargaste el paquete de nuevo, extrae todo el ZIP.
- **La CLI usa otro perfil.** Para mantener tu configuración actual, abre la carpeta del instalador en el Explorador, escribe `cmd` en la barra de direcciones y pulsa Intro. Instala allí una copia independiente con `npm install --prefix ".\.tools\webos-cli" @webos-tools/cli@3.2.6`. El instalador buscará primero esa copia.

Para comprobar que Windows encuentra el paquete y las herramientas sin conectarse al televisor, ejecuta este comando en la carpeta del instalador.

```bat
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\Instalar-en-LG.ps1" -Comprobar
```
