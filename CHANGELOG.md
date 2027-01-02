# Historial de cambios

## 1.9.0 · Liquid Glass (en desarrollo)

- El nuevo icono de ondas sustituye al vinilo en Windows, Android y LG. Android también usa el símbolo en la notificación de reproducción y admite iconos temáticos en lanzadores compatibles.
- Windows, Android y LG usan paneles translúcidos, la tipografía DM Sans y fondos que siguen la portada. El disco transparente se puede elegir junto al tocadiscos, el casete, el CD y la portada. El modo OLED conserva el fondo negro.
- Vuelve la onda de sonido en Windows, Android y LG. Las barras iluminadas muestran el avance y permiten saltar a otro punto de la pista. En Windows también está disponible en el minirreproductor flotante.
- En **Sonando**, la tarjeta **A continuación** permite pasar a la siguiente pista. A sus lados están la letra y la cola.
- En Windows, **Biblioteca** y **Sonando** se alternan desde la cabecera. Los controles pasan de la barra inferior al lado del disco al ampliar el reproductor.
- En Android, desliza hacia abajo desde el disco para acceder a **Biblioteca**, **Estadísticas**, **Descargas** y **Ajustes**. La flecha superior izquierda cierra la letra.
- En LG, el mando recorre las filas de controles y **Atrás** permite volver a la biblioteca. El servidor 1.9.0 comparte la onda de cada pista con la TV.

## [1.8.1](https://github.com/andy-feltt/Surco/releases/tag/v1.8.1)

- **Colores de la portada** distingue mejor los tonos vivos de cada canción, incluso en ilustraciones oscuras. El fondo, el artista y los controles se adaptan al tema claro u oscuro. En OLED, el fondo sigue negro.
- La selección en la biblioteca de Windows y LG también toma el color de la portada. El mando de LG conserva su aro de enfoque.
- Esta actualización visual sigue usando el servidor 1.8.0.

## [1.8.0](https://github.com/andy-feltt/Surco/releases/tag/v1.8.0)

- El historial de escucha muestra horas, minutos, horarios, artistas y géneros, pistas más reproducidas y más saltadas, evolución por mes y resultados por dispositivo. Los totales de cada equipo se actualizan por versión para evitar duplicados.
- Windows genera el QR de vinculación localmente. Android lo lee con la cámara o desde una imagen. También permite buscar equipos en la red doméstica y comprobar la identidad del servidor tras un cambio de IP.
- El servidor independiente detecta los cambios de dirección privada cuando se inicia sin una IP fija en la red local. LG intenta recuperar la conexión usando el nombre local de la PC.
- Las letras LRC y TXT se sincronizan antes de las transferencias de audio. Las copias idénticas con identificadores diferentes reciben el texto y el desfase de la edición más reciente.
- Surco lee la etiqueta de género en bibliotecas existentes y conserva el género que facilite la fuente al descargar.

## 1.7.0

- Desliza el reproductor para cambiar de canción y mantén pulsado para abrir sus opciones.
- Reordena la cola arrastrando el asa de cada pista. Desliza para quitarla de la cola. Puedes mover la pista que suena y quitarla después de cambiar de canción.
- En Windows, **Ctrl + Mayús + M** abre el minirreproductor flotante. **Esc** recupera la ventana anterior.
- Elige tocadiscos, casete, CD o portada. Hay seis estilos de vinilo, cinco bases, carátula central, colores de la portada y fondo OLED.
- El servidor comparte las carátulas JPEG y PNG de las canciones con la TV vinculada. Actualiza el servidor y la aplicación de LG juntos para usar esta función.

El estilo y la cola se guardan en cada equipo. La biblioteca, las favoritas y las letras siguen compartiéndose entre los equipos vinculados.

## [1.6.1](https://github.com/andy-feltt/Surco/releases/tag/v1.6.1)

### Corrección de audio en LG webOS

- El reproductor del televisor recibe un MP3 mediante una dirección HTTP temporal. Puede pedir segmentos de la pista con `Range`, también después de pausar o avanzar.
- El servidor vincula el permiso a la IP del equipo que lo pidió. Conserva hasta cuatro pistas en memoria y limita la vigencia de cada permiso a dos horas.
- Si el reproductor nativo rechaza la fuente, Surco intenta recuperar la pista con otros métodos, incluido Web Audio. La letra y la barra de progreso siguen el reloj del reproductor activo.
- Las pistas de muestra tienen una ruta de respaldo local. Los errores distinguen problemas de red, clave, conversión y tamaño.

### Actualización

Cierra la versión anterior de Windows y su servidor, abre el reproductor nuevo y actualiza el IPK desde Developer Mode. Sigue la [guía para LG](tv/Instalar.md). Android mantiene el APK 1.6.0.

### Validación

Pruebas de Rust y del servidor HTTP, reproducción con FFmpeg, prueba integrada de Windows y simulación del mando en Edge a 720p y 1080p. Se comprobó la recuperación tras un error HTTP y el rechazo de fuentes locales y `blob:`. La prueba en un televisor LG físico queda pendiente.

## 1.6.0

- Primera versión para LG webOS TV con biblioteca compartida, favoritas, búsqueda y letras.
- Lectura de letras con controles de sincronización ocultos hasta abrir los ajustes.
- En Android, la vista de letras conserva el título, el favorito y los controles de reproducción.
