# Surco 1.6.1 para LG webOS TV 6 o posterior

Surco se instala desde Windows mediante **Developer Mode** de LG. Elige `Surco-1.6.1-Windows-Android-LG.zip` para obtener el reproductor de Windows y el servidor junto con la app de TV. Si ya actualizaste Windows, puedes usar `Surco-LG-webOS.zip`. La sesión de desarrollador tiene una duración limitada. Para conservar Surco en el televisor, renuévala antes de que venza.

## Si ya usabas Surco 1.6.0

1. Cierra Surco en la TV y en Windows. Si iniciaste el servidor por separado, cierra también su consola con **Ctrl+C**.
2. Extrae el paquete completo 1.6.1 en una carpeta nueva y abre `SurcoPC/Surco.exe` desde ahí. Conserva toda la carpeta `SurcoPC`, incluido su servidor. La biblioteca de Windows queda en tu perfil.
3. En **Developer Mode** comprueba que la sesión esté activa y enciende **Key Server**. Repite el [paso 3](#3-instala-y-abre-surco) con el instalador nuevo. Usa el IPK 1.6.1 y vuelve a vincular la PC si la TV lo pide.
4. [Prueba el audio](#comprobar-el-audio) con una canción de muestra y otra compartida. El APK de Android sigue en la versión 1.6.0.

## 1. Prepara la PC

1. Extrae el ZIP. Deja juntos `Instalar en LG.cmd`, `Instalar-en-LG.ps1` y `app.surco.tv_1.6.1_all.ipk` dentro de `tv`. Si descargaste el código fuente, primero genera el IPK con `tv/compilar.ps1` siguiendo `docs/Compilar.md`.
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

Las tres canciones de muestra funcionan sin la PC. **Marea baja** incluye una letra de ejemplo. Para usar tu música, cierra las versiones anteriores de Surco y abre **SurcoPC/Surco.exe** de la versión 1.6.1. En **Ajustes → Sincronización con Android y TV** activa **Sincronizar biblioteca**. Espera a que termine la sincronización de las canciones.

En la TV, abre **Vincular PC**. Introduce la dirección de **la PC** con su puerto y la clave de **12 caracteres** que muestra Surco en Windows. Pulsa **Conectar**. La TV recuerda estos datos. Para borrarlos, selecciona **PC conectada → Desvincular**. Usa únicamente una red privada de confianza, ya que el servidor local utiliza HTTP sin cifrar. No abras el puerto en el router.

Mantén la PC encendida y Surco abierto para escuchar tu biblioteca. El servidor usa FFmpeg para generar un MP3 temporal de 192 kb/s a partir del Opus original, que conserva intacto. La preparación puede tardar unos segundos. El máximo por pista es de 64 MiB de MP3, unos 46 minutos. Se eligió este formato por la [compatibilidad de audio de LG](https://webostv.developer.lge.com/develop/specifications/video-audio-60).

Desde 1.6.1, el servidor entrega una dirección temporal, válida para una canción y para la IP de la TV. El permiso dura como máximo dos horas. El reproductor de webOS lee el audio por HTTP y puede pedir solo los segmentos que necesita. No compartas las direcciones temporales, la clave de Surco ni la contraseña de Developer Mode.

### Comprobar el audio

1. Selecciona **Marea baja** y pulsa **OK**. Comprueba que avanza el contador y suena la música. Esta prueba usa el audio incluido en la TV y funciona sin el servidor.
2. Elige una canción de tu biblioteca que hayas importado desde la PC o el teléfono. Espera a que se prepare el audio. Pausa, reanuda y adelanta diez segundos desde la onda.
3. Si algo falla, anota el mensaje completo de la pantalla y en cuál de las dos pruebas ocurrió. Usa la tabla de diagnóstico de esta guía para localizar el problema.

### Usar el mando

- Muévete con las flechas hasta el control resaltado y pulsa **OK**. También puedes usar el puntero del Magic Remote. **Atrás** cierra primero las opciones abiertas.
- En la onda, pulsa **OK**, usa **←** o **→** para saltar diez segundos y vuelve a pulsar **OK** para terminar.
- El corazón comparte las favoritas. El icono de diálogo alterna entre el tocadiscos y los versos. Con el foco en los versos usa **↑** o **↓** y pulsa **OK** para saltar a ese momento de la canción.
- En la letra, el botón de deslizadores abre los ajustes. En letras sincronizadas, **−** adelanta medio segundo, **+** retrasa medio segundo y el valor central restablece el ajuste.
- Con la PC vinculada, **Cambiar · LRCLIB** consulta [LRCLIB](https://lrclib.net/docs) por Internet usando el título y el artista. Pulsa **OK** en el resultado que quieras guardar en tus dispositivos. Para importar un archivo LRC o TXT usa Android o Windows.

## Renovar la sesión o quitar Surco

- **Renovar.** En **Developer Mode** revisa **Remain Session**. Con la TV conectada a Internet pulsa **EXTEND** antes de llegar a cero. Comprueba que el tiempo haya aumentado.
- **Si vence.** Una sesión vencida ya no se puede extender. Al reiniciar, webOS puede desactivar el modo desarrollador. Según [LG](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app), al desactivarse se eliminan **todas las aplicaciones instaladas con ese modo**. Vuelve a activarlo y repite la instalación.
- **Quitar solo Surco.** En **Inicio** selecciona Surco, mantén pulsado **OK** para editar la lista de aplicaciones y elige la papelera o la X. Confirma la eliminación. La [opción de edición varía según el modelo](https://www.lg.com/es/soporte/soporte-producto/resolucion-problemas/help-library/cs-CT20126076-20153409013590/).

## Si hay problemas

| Síntoma | Qué comprobar |
| --- | --- |
| El contador avanza pero no se oye la música | Comprueba el silencio, el volumen y la salida de sonido de la TV con otra app. |
| Surco pide autorizar el sonido | Selecciona el botón de reproducción y pulsa **OK** en el mando. |
| Tampoco arranca **Marea baja** | Cierra Surco y vuelve a abrirlo. Si persiste, verifica que instalaste el IPK 1.6.1. Anota el modelo de LG, la versión de webOS y el mensaje exacto. |
| Las muestras funcionan pero falla la biblioteca | Comprueba que el servidor anterior esté cerrado y que tanto Windows como la TV ejecuten Surco 1.6.1. Usa **Reconectar** y selecciona otra vez la canción. El servidor de Windows necesita `ffmpeg`, `yt-dlp` y `curl.exe` en el `PATH`. Ejecuta `ffmpeg -hide_banner -encoders` y comprueba que aparezca `libmp3lame`. |
| Solo falla una pista | Prueba a reproducirla en Windows y comprueba que terminó de sincronizarse. Prueba otra canción más corta por si el MP3 supera el límite de tamaño. |
| La pista deja de sonar tras cambiar la red o una pausa larga | Comprueba la dirección de la PC y vuelve a seleccionar la canción para obtener un permiso nuevo. |

Si el reproductor nativo no acepta la dirección temporal o sigue activo el servidor 1.6.0, Surco intenta leer el MP3 completo. Como último recurso puede decodificarlo con Web Audio en los modelos compatibles. Este último método admite archivos de hasta 12 MiB para limitar el uso de memoria del televisor. Para usar el acceso por segmentos, actualiza también Windows a 1.6.1.

- **No conecta.** Comprueba que **Key Server** siga activo, revisa la IP actual en la TV y vuelve a ejecutar el instalador. Se aceptan direcciones `10.x.x.x`, `172.16.x.x` a `172.31.x.x` y `192.168.x.x`. No hace falta abrir puertos en el router.
- **Falla la instalación.** Revisa que la sesión esté activa, que haya espacio en la TV y que uses la clave actual. Si descargaste el paquete de nuevo, extrae todo el ZIP.
- **La CLI usa otro perfil.** Para mantener tu configuración actual, abre la carpeta del instalador en el Explorador, escribe `cmd` en la barra de direcciones y pulsa Intro. Instala allí una copia independiente con `npm install --prefix ".\.tools\webos-cli" @webos-tools/cli@3.2.6`. El instalador buscará primero esa copia.

Para comprobar que Windows encuentra el paquete y las herramientas sin conectarse al televisor, ejecuta este comando en la carpeta del instalador.

```bat
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\Instalar-en-LG.ps1" -Comprobar
```
