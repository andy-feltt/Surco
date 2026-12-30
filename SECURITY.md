# Privacidad y conexión local

## Datos de la biblioteca

Windows y Android almacenan las pistas localmente. Al activar la sincronización, el servidor de la PC recibe copias de audio y metadatos, favoritas y letras. El televisor recuerda la dirección y la clave de conexión. Usa **PC conectada → Desvincular** antes de ceder el dispositivo.

La aplicación envía el título y el artista a [LRCLIB](https://lrclib.net/docs) al buscar una letra. Las descargas se comunican con los proveedores correspondientes al enlace. Puedes probar las pistas incluidas sin vincular equipos.

## Red doméstica

- Usa una red privada de confianza. La comunicación de la biblioteca usa HTTP local sin cifrar. Evita el reenvío de puertos en el router y limita los permisos del cortafuegos al perfil privado.
- Trata como privados tanto la clave de conexión como las direcciones temporales de reproducción. Estos enlaces autorizan una pista para una dirección IP y caducan en un máximo de dos horas.
- Para dejar de compartir, desactiva la sincronización en Windows. Si arrancaste el servidor independiente, ciérralo también.
- Conserva las claves de firma de Android fuera de Git. Los scripts las generan en `.tools/signing/`. Una firma distinta impide actualizar la aplicación sobre la instalación existente.

## Informar de un problema

Para fallos de reproducción, incluye la plataforma, la versión y un ejemplo reproducible con una pista de muestra. Omite direcciones IP, cabeceras, rutas de usuario, permisos de reproducción y claves. Si el fallo permite acceder a datos privados, avisa directamente al responsable del repositorio por un canal privado antes de publicar los detalles.