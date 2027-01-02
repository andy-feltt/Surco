# Servidor de Surco para Windows

## Emparejar el teléfono

1. Conecta el teléfono y la PC a la misma red doméstica. La PC puede usar Ethernet.
2. En Surco para Windows, activa **Sincronizar biblioteca** en Ajustes. También puedes abrir el servidor independiente mediante **Iniciar servidor.cmd** en la carpeta principal. Conserva la carpeta **Servidor** completa junto a ese archivo. Si el Firewall de Windows pide permiso, habilita únicamente la red privada de confianza.
3. En **Ajustes** de Surco, introduce la dirección que muestra la ventana y copia su código de 12 caracteres en **Clave de conexión**. El formato de la dirección es `http://192.168.1.25:8787`. Usa el valor que indique tu PC.
4. Comprueba el estado y reintenta la conexión si hace falta. Una vez conectado, pulsa **Ir a descargas**, pega el enlace de una canción o lista y deja la consola abierta mientras se prepara y transfiere el audio.
5. Para cerrar el servidor pulsa **Ctrl+C** en la consola. Las canciones ya guardadas en el teléfono siguen disponibles sin conexión.

La conexión HTTP local transmite el código y los archivos sin cifrar. Úsala solo en una red privada de confianza. Evita reenviar el puerto en el router o publicarlo en Internet.

## Escuchar en un televisor LG con webOS

Actualiza tanto el servidor como la aplicación de LG a la versión **1.7.0** o posterior para que el televisor reciba las carátulas integradas en tus pistas. Cierra el servidor anterior antes de abrir la versión nueva. Conecta la TV a la misma red privada e introduce en Surco para webOS la dirección de la PC y la clave de conexión. Mantén encendidos la PC y el servidor mientras escuchas tu biblioteca. Para que una canción aparezca en el televisor, primero deja que termine de sincronizarse desde Windows o Android.

Para ver la onda de cada pista en LG, actualiza el servidor, la TV y la aplicación que comparte la canción a **1.9.0**. Al sincronizar, Windows o Android envían las alturas de las barras junto con la información de la pista. La TV recibe esos datos al consultar la biblioteca, sin descargar de nuevo la canción.

El servidor usa FFmpeg con **libmp3lame** para preparar cada pista en memoria como MP3 estéreo a 192 kb/s. El archivo Opus original se conserva. Una vez preparada la pista, la TV abre una dirección HTTP temporal y solicita los fragmentos que necesita. Puede avanzar o retroceder sin volver a convertir la canción. Se admiten dos conversiones simultáneas, con un máximo de 90 segundos de procesamiento y 64 MiB por MP3 (unos 46 minutos de música).

Si aparece la biblioteca pero falla el audio, verifica que esté abierto el servidor actualizado y que `ffmpeg -encoders` incluya `libmp3lame`. Si reiniciaste la PC, cambió la IP de la TV o dejaste mucho tiempo la reproducción en pausa, vuelve a seleccionar la canción para obtener un permiso nuevo.

## Cómo se procesan los enlaces

- **YouTube y YouTube Music.** En enlaces de vídeo que incluyen `list=` se procesa la lista completa que entregue el sitio. Para descargar solo ese vídeo, comparte el enlace sin el parámetro de lista. Se aceptan también enlaces `youtu.be`. Los vídeos privados, bloqueados, eliminados o en directo pueden omitirse o dar error.
- **Spotify.** El servidor toma los títulos, artistas y duraciones visibles en la vista pública. Busca coincidencias públicas en YouTube y descarta candidatos con metadatos distintos. El audio procede de YouTube y la versión puede variar. El widget de Spotify puede devolver una lista parcial o no estar disponible. En ese caso se muestra un aviso. Si falla un enlace corto, copia la dirección larga de `open.spotify.com`.
- **Listas extensas.** Cada solicitud procesa hasta 10 000 entradas y conserva el orden de las primeras apariciones. Las canciones repetidas de la misma fuente se omiten. Las pistas terminadas se pueden transferir mientras continúa el trabajo. El servidor publica los fallos por canción.
- **Opus.** Se conserva el flujo Opus si ya tiene uno o dos canales compatibles. Las demás fuentes se convierten a Opus estéreo de 48 kHz y 160 kb/s VBR. Cada archivo Ogg Opus incluye título y artista. La portada JPEG se incorpora si el vídeo ofrece una miniatura que pueda procesarse. Se admiten archivos de hasta 512 MiB por canción.

Descarga solo contenido que tengas permiso para guardar. Surco no extrae audio protegido de Spotify, ni usa cookies de navegador, cuentas de YouTube o mecanismos de desbloqueo.

## Sincronizar la biblioteca

Mantén abierto Surco para Windows con la sincronización activada o usa **Iniciar servidor.cmd**. Vincula los dispositivos al mismo servidor. La dirección de bucle local `http://127.0.0.1:8787` también funciona en la propia PC cuando el puerto está libre. El servicio privado que inicia el reproductor para sus descargas se mantiene separado del servidor compartido.

Cada dispositivo comparte las pistas Opus, las favoritas, las letras guardadas y su ajuste de tiempo. Cualquier dispositivo vinculado puede solicitar las canciones y las letras disponibles. Las tres demos ya vienen con la aplicación y se sincronizan sus favoritas y sus letras. Quitar una canción de un dispositivo conserva las copias del servidor y de los demás dispositivos. Surco recuerda qué canciones quitaste en ese dispositivo para evitar descargarlas otra vez por sincronización. Los archivos antiguos que solo estén en la caché se incorporarán al catálogo cuando una biblioteca los comparta.

El servidor guarda las versiones de favoritas en `catalogo.json` y reutiliza los archivos de `Audio`. La acción más reciente prevalece según el reloj del dispositivo. Ante la misma marca de tiempo se conserva la favorita. Si los cambios de un equipo parecen perderse, revisa que tenga la fecha y la hora automáticas activadas.

La sincronización de letras requiere **1.3** o posterior. El servidor guarda cada letra en `Letras` junto con sus marcas de tiempo y el ajuste de sincronía. Solo se transfiere el texto cuando cambia. Si ambos equipos editan la misma canción sin conexión, al reconectar prevalece la edición completa más reciente. El fundido cruzado se configura en cada dispositivo.

### Acceso opcional a listas de Spotify

Si ya tienes un token de usuario autorizado de la [Web API de Spotify](https://developer.spotify.com/documentation/web-api/reference/get-playlists-items), define la variable de entorno `SPOTIFY_ACCESS_TOKEN` en la sesión donde abras el servidor. El servicio consultará páginas de 50 pistas hasta agotar los resultados permitidos. El acceso depende de la cuenta, los permisos, la visibilidad de la lista y las restricciones de la aplicación. Consulta la [documentación de autorización](https://developer.spotify.com/documentation/web-api/concepts/authorization). Para listas privadas el usuario del token debe disponer de acceso y del permiso `playlist-read-private`.

Usa una sesión de PowerShell dentro de la carpeta principal si prefieres introducir el token sin dejarlo en el historial de instrucciones.

```powershell
$valor = Read-Host "Token de usuario de Spotify" -AsSecureString
try {
    $env:SPOTIFY_ACCESS_TOKEN = [System.Net.NetworkCredential]::new("", $valor).Password
    & ".\Iniciar servidor.cmd"
} finally {
    Remove-Item Env:SPOTIFY_ACCESS_TOKEN -ErrorAction SilentlyContinue
    $valor.Dispose()
}
```

El token se envía a `api.spotify.com` por HTTPS. No se copia al teléfono ni se almacena en la carpeta del programa. Si caduca o falla la autorización, se intenta la vista pública. Ese acceso permite leer metadatos. Los nombres y artistas se usan en búsquedas de YouTube.

## Si no conecta o no se descarga una canción

- Comprueba que la IP de la consola sigue coincidiendo con la de Ajustes y que la consola siga abierta. Algunas redes de invitados aíslan los dispositivos. Con una VPN o varias interfaces, selecciona la IPv4 de la tarjeta correcta mediante `SURCO_IP`.
- El puerto predeterminado es `8787`. Puedes elegir otro con `SURCO_PORT`. El servidor escucha en la IPv4 privada y, si está disponible, en `127.0.0.1`. Si solo aparece el modo local, conecta la PC a la red doméstica antes de abrirlo. Para un emulador Android puedes usar `http://10.0.2.2:8787`.
- Al reiniciar la PC, vuelve a abrir el archivo de inicio. Al reiniciar el servidor se pierde la cola, pero se conserva la caché. Vuelve a enviar el enlace para continuar. Las canciones que ya están en la PC se reutilizan.
- Si una canción falla, comprueba primero que exista una versión pública. Un cambio de YouTube puede requerir actualizar [yt-dlp](https://github.com/yt-dlp/yt-dlp) y su [componente EJS](https://github.com/yt-dlp/yt-dlp/wiki/EJS) a versiones compatibles.

## Dependencias y datos

En Windows x64, instala `yt-dlp`, [FFmpeg](https://ffmpeg.org/download.html) con libopus y libmp3lame, y `curl`. Comprueba que estén disponibles en el PATH de Windows. La compilación prepara [QuickJS-NG 0.19.0](https://github.com/quickjs-ng/quickjs/releases/tag/v0.19.0) y el paquete [yt-dlp-ejs 0.9.0](https://pypi.org/project/yt-dlp-ejs/0.9.0/). Los avisos y fuentes figuran en **Servidor/LICENCIAS.txt**.

El directorio de datos predeterminado es `%LOCALAPPDATA%\Surco`. Se puede cambiar con `SURCO_DATA`. Con el servidor cerrado puedes mover o borrar los archivos de caché de **Audio** si necesitas espacio. Para cambiar el código de vinculación, mueve **clave.txt** a un lugar privado y vuelve a abrir el servidor. Se generará un código aleatorio nuevo. Nadie con acceso al directorio de datos necesita conocer la clave para leer los archivos locales.

## Recompilar y comprobar

En Windows x64, ejecuta `.\compilar.ps1` desde esta carpeta con Rust estable, Python 3 y las herramientas de ejecución ya instaladas. El script usa el Rust local de `..\.tools` cuando existe. En el destino GNU prepara las herramientas de [MSYS2](https://repo.msys2.org/mingw/mingw64/) bajo `target/tools` y comprueba sus hashes. Para reconstruir solo los componentes JavaScript locales, ejecuta `.\preparar.ps1`. Los scripts no registran servicios ni modifican el PATH del sistema.

- `cargo test --release` ejecuta las pruebas sin red.
- `cargo test --release -- --include-ignored --nocapture` incluye la conversión con FFmpeg y consultas de metadatos públicos en Spotify y YouTube.
- `python verificar.py` inicia un servidor temporal solo en la interfaz de bucle local. Prueba autenticación, validación y sincronización entre dos clientes con el audio de `../demo`. Añade `--live` para probar una descarga temporal autorizada de [Discovery de Scott Buckley](https://www.youtube.com/watch?v=V1S1IfoX8Yg), publicada bajo CC BY, además del formato, la portada y la caché. El script cierra el servidor y elimina los archivos de prueba al terminar.

## Descubrimiento y estadísticas en 1.8.0

En una red privada, el servidor contesta a las búsquedas de Android en UDP 38787. El teléfono envía un valor aleatorio y verifica la respuesta con la clave que ya guarda. La consulta HTTP utiliza el mismo formato. Si Windows obtiene otra IP, la aplicación actualiza la dirección. El servidor independiente también sigue los cambios si arranca en la red privada y no defines SURCO_IP. Las instancias limitadas al equipo local no abren el puerto de búsqueda.

Cada equipo envía su propio resumen acumulado al sincronizar la biblioteca. El servidor conserva la última versión recibida de cada uno en estadisticas.json y devuelve los demás resúmenes. Admite hasta 24 equipos, 24 meses con actividad por instalación y 4 MiB en total. Para las letras de pistas con distintos identificadores, el servidor coteja los audios de igual tamaño mediante SHA-256 y propaga la edición más reciente entre copias idénticas.

## Interfaz local

Usa la cabecera `X-Surco-Key` con el código de la consola para las operaciones de la API. Las solicitudes de reproducción a `/tv/stream/` usan un permiso temporal en su lugar. Las consultas previas CORS con `OPTIONS` se autorizan para los orígenes locales de la app de TV y las rutas de estado, catálogo, letras y audio para TV. Las respuestas de error de la API incluyen el campo JSON `error`.

| Método | Ruta | Respuesta |
| --- | --- | --- |
| GET | `/health` | Estado, dirección, identidad y capacidades de sincronización, letras, TV, carátulas y estadísticas |
| GET | `/discover` | Identidad pública de la PC en la red local, sin clave. El parámetro opcional `nonce` acepta 32 dígitos hexadecimales en minúscula para solicitar una prueba de identidad |
| POST | `/sync/stats` | Recibe un resumen por dispositivo y devuelve los demás en `devices`. Requiere clave |
| POST | `/jobs` | Envía `{"url":"https://…"}` y recibe `{"id":"…"}` |
| GET | `/jobs/{id}` | `status`, `message`, `total` e `items` con título, artista, ID, estado y mensaje |
| GET | `/audio/{id_de_pista}` | Archivo completo Ogg Opus una vez que la pista indique `ready` |
| POST | `/sync` | Envía `{"tracks":{"id":{"favorite":true,"version":1,"name":"Canción","artist":"Artista"}}}` y recibe `{"tracks":{…},"upload":[…],"lyrics":{"id":{"version":123,"revision":1}}}` |
| POST | `/tv/play/{id}` | Prepara un MP3 y devuelve `{"path":"/tv/stream/….mp3"}` |
| GET, HEAD | `/tv/stream/{permiso}.mp3` | MP3 completo (200), intervalo de bytes (206) o intervalo inválido (416) |
| GET | `/tv/cover/{id}` | Carátula JPEG o PNG integrada en la pista. Requiere la clave de conexión y devuelve 404 si falta. |
| GET | `/tv/audio/{id}` | MP3 completo con tipo `audio/mpeg` para la aplicación 1.6.0 |
| PUT | `/sync/audio/{id}` | Envía Ogg Opus binario. Devuelve `{"ok":true,"stored":true}`, con `stored:false` si ya existía |
| GET | `/sync/audio/{id}` | Audio binario con `Content-Length` |
| PUT | `/sync/lyrics/{id}` | Guarda una letra JSON más reciente. Devuelve `{"ok":true}` también al recibir una edición anterior o repetida |
| GET | `/sync/lyrics/{id}` | Letra completa en JSON o estado 404 si falta |

Cada permiso de reproducción contiene 128 bits aleatorios y se limita a una pista y a la IP que lo solicitó. Caduca a las dos horas o al reiniciar el servidor. Se conservan las cuatro preparaciones más recientes. La dirección temporal permite solicitudes `HEAD`, `GET` y un solo intervalo `Range` por petición. El permiso inválido o vencido devuelve 401. Evita publicar estas direcciones o incluirlas en registros de diagnóstico.

En `/sync`, cada pista admite el campo opcional `wave` con 34 enteros entre 10 y 100. Para recibir las ondas disponibles, envía `{"tracks":{},"waves":true}`. Se omiten si el catálogo o la respuesta superarían el límite de 8 MiB. Cambiar una favorita desde una versión anterior conserva la onda.

La sincronización acepta hasta 8 MiB de JSON de catálogo y 512 MiB por archivo Ogg Opus mono o estéreo. Se usa como identificador el prefijo `yt`, `sp` o `pc` seguido de 22, 44 o 16 dígitos hexadecimales respectivamente, o un UUID de Android. Los identificadores `demo1` a `demo3` se aceptan en el catálogo y en las rutas de letras. El nombre admite 280 caracteres y sirve para mostrar información. La versión representa milisegundos desde el origen de Unix. En favoritas, cero indica una pista nunca marcada y uno una favorita heredada. El cliente sube por PUT los archivos pedidos en `upload`, actualiza el catálogo y descarga las pistas disponibles que aún no posee.

El cliente compara las versiones de `lyrics` con las de su biblioteca y transfiere los documentos que faltan o cambiaron. La pareja de números `(version, revision)` determina la edición más reciente, con la revisión como desempate. El documento se envía como `application/json`.

```json
{
  "source": "Archivo",
  "lines": [{"ms": 5450, "text": "Las luces del último bar"}],
  "offset": 500,
  "version": 1798480000000,
  "revision": 23,
  "instrumental": false
}
```

Se aceptan `Archivo`, `LRCLIB` y `Opus` como origen. El ajuste en milisegundos va de −30 000 a 30 000 y un valor positivo retrasa la letra. Los versos temporizados van en orden ascendente. El texto sin tiempos usa `ms = -1` en todas las líneas. La lista vacía indica una pista instrumental. El límite por documento es de 2 MiB de JSON, 1500 líneas y 256 KiB de texto UTF-8 en total.

Los trabajos pasan de `queued` a `running` y terminan en `done` o `error`. Una solicitud con algunas pistas disponibles puede terminar en `done` y contener pistas con estado `error`. Consulta siempre el estado individual. Se conservan los últimos 24 trabajos en memoria.
