# Historial de cambios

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