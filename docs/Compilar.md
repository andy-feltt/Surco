# Compilar Surco 1.8.1 desde el repositorio

Los scripts de distribución se ejecutan en **Windows x64**. Abre PowerShell en la raíz del proyecto, donde están `Cargo.toml`, `Compilar.ps1`, `pc/`, `server/` y `tv/`. Usa una ruta corta y conserva los archivos de bloqueo de Cargo. La primera compilación descarga dependencias.

Para instalar las aplicaciones ya compiladas, consulta las guías de [Windows](../pc/LEEME.md), [Android](../LEEME.md), [LG](../tv/Instalar.md) y [vinculación](../Vincular.md).

## Elegir qué compilar

| Componente | Requisitos | Resultado |
| --- | --- | --- |
| Android | PowerShell, `curl.exe` y `tar.exe`. El script prepara JDK, SDK, NDK y Rust. | `Surco.apk` |
| Servidor | Rust estable para Windows x64, Python 3, `yt-dlp`, FFmpeg y `curl.exe` en el `PATH` | `Servidor/SurcoServidor.exe` y `Servidor/runtime/` |
| Windows | Requisitos del servidor y Microsoft Edge WebView2 Runtime para abrir la app | `Surco-1.8.1/SurcoPC/Surco.exe` y `Surco-PC.zip` |
| LG webOS TV 6 o posterior | Node.js 20 o posterior, npm, FFmpeg y la CLI oficial de LG | `tv/app.surco.tv_1.8.1_all.ipk` |

Para generar el paquete de las tres aplicaciones, compila en este orden **Android → LG → Windows**. El script de Windows compila también el servidor. Si solo necesitas una aplicación, puedes ir directamente a su sección.

## Android

```powershell
.\PrepararAndroid.ps1
.\PrepararAndroid.ps1 -Comprobar
.\Compilar.ps1
```

El primer script descarga y verifica los componentes en `.tools/`. Incluye JDK 17, plataforma Android 35, NDK r27c y Rust GNU con los destinos de Android. La opción `-Comprobar` revisa si están instalados. El segundo script construye las bibliotecas Rust, compila la interfaz Java y genera un APK para `arm64-v8a`, `armeabi-v7a` y `x86_64`. También comprueba la alineación y la firma.

**Conserva una copia privada de `.tools/signing/`.** En una copia limpia del proyecto se genera una firma nueva. Para actualizar una instalación existente se necesita la misma firma que se usó al instalarla. Si estás probando una compilación propia, un emulador evita poner en riesgo la biblioteca de tu teléfono.

## LG webOS

Comprueba que FFmpeg incluya `libmp3lame`. Instala la [CLI de LG](https://webostv.developer.lge.com/develop/tools/cli-installation) en una carpeta local del proyecto.

```powershell
ffmpeg -hide_banner -encoders | Select-String 'libmp3lame'
npm.cmd install --prefix .\.tools\webos-cli @webos-tools/cli@3.2.6
.\tv\compilar.ps1
.\tv\Instalar-en-LG.ps1 -Comprobar
```

La compilación genera `tv/target/app/` a partir de los archivos de `tv/app/`, el tocadiscos de Windows, los recursos de `web/` y la música de `demo/`. La CLI comprueba la app, crea el IPK y muestra sus datos. El último comando revisa las herramientas de instalación sin contactar con el televisor. Para instalar el IPK sigue la [guía de webOS](../tv/Instalar.md).

Si solo quieres probar la interfaz en el navegador, ejecuta `.\tv\compilar.ps1 -SoloWeb`. Esta variante necesita Node.js y FFmpeg, y omite el empaquetado con la CLI.

## Windows y servidor

Los scripts detectan el Rust GNU de `.tools/` si ejecutaste la preparación de Android. También aceptan una instalación de Rust en el `PATH`. Con el destino GNU, la compilación del servidor descarga las herramientas de MinGW que necesita y las extrae con `tar.exe`. Con MSVC, usa una consola de desarrollo que tenga disponibles las herramientas de C++ y el compilador de recursos de Windows `rc.exe`.

Comprueba las herramientas externas antes de compilar. FFmpeg debe incluir `libmp3lame` para el audio de TV y `libopus` para las descargas. El servidor comprueba la presencia de las herramientas de descarga al arrancar, incluso durante las pruebas locales.

```powershell
Get-Command python, yt-dlp, ffmpeg, curl.exe, tar.exe
ffmpeg -hide_banner -encoders | Select-String 'libmp3lame|libopus'
.\pc\compilar.ps1 -ReconstruirServidor
```

El script compila el [servidor](../server/README.md), prepara sus dependencias de ejecución, ejecuta las pruebas de Rust y HTTP y empaqueta la aplicación. Para compilar únicamente el servidor, ejecuta `.\server\compilar.ps1`. Cierra cualquier copia abierta que use los ejecutables de destino antes de recompilar.

## Pruebas adicionales

La aplicación de Windows incorpora una prueba con datos temporales. Después de compilar, ejecútala desde la raíz.

```powershell
$proceso = Start-Process -FilePath .\Surco-1.8.1\SurcoPC\Surco.exe -ArgumentList '--prueba' -WindowStyle Hidden -Wait -PassThru
Get-Content -Encoding UTF8 "$env:TEMP\Surco-Prueba-$($proceso.Id)\resultado.txt"
```

Para las pruebas de interfaz instala Microsoft Edge y Playwright. Ejecuta estos comandos después de compilar Windows y la app de LG. En el caso de la TV basta con la salida de `-SoloWeb`.

```powershell
npm.cmd install --prefix .\.tools\pruebas playwright
$env:NODE_PATH = (Resolve-Path .\.tools\pruebas\node_modules).Path
if (Test-Path .\.tools\cargo\bin\cargo.exe) {
    $env:CARGO_HOME = "$PWD\.tools\cargo"
    $env:RUSTUP_HOME = "$PWD\.tools\rustup"
    $env:PATH = "$env:CARGO_HOME\bin;$env:PATH"
}
cargo build --locked --release
node pc/interfaz.cjs
node tv/prueba.cjs
```

La prueba de Windows usa el ejecutable de consola del núcleo Rust. La prueba de TV inicia una copia temporal del servidor y abre la interfaz en Edge. Para verificar el decodificador de un televisor concreto, reproduce **Marea baja** y una pista compartida en la [LG real](../tv/Instalar.md#comprobar-el-audio).

### Comprobación manual de la versión 1.8.1

Activa **Colores de la portada**, pasa de **Marea baja** a **Órbita** y comprueba el cambio de coral a violeta. En modo OLED, el fondo debe seguir negro y los controles deben adoptar el color de la portada.

- El script de preparación de Android obtiene ZXing Core 3.5.3 y verifica su SHA-256 antes de compilar el lector QR. El generador de Windows utiliza el módulo Rust qrcode de forma local.
- Vincula Windows y Android por QR. Comprueba que el teléfono vuelva a conectarse cuando la PC cambie de IP en la red privada.
- Importa un archivo de letra y cambia su desfase. Verifica ambos cambios desde el otro dispositivo y repite la prueba con un archivo de texto sin tiempos.
- Escucha más de 30 segundos y cambia de pista antes del 90 %. Prueba el filtro de dispositivo y revisa que repetir la sincronización no duplique los totales.


1. En Android y Windows, desliza el reproductor a izquierda y derecha. Mantén pulsado para abrir la personalización o el menú de opciones. En LG prueba **Estilo** con el mando. Alterna entre tocadiscos, casete, CD y portada. Comprueba el modo OLED y los colores dinámicos con una pista que tenga carátula.
2. Abre la cola en cada equipo. Mueve una canción, quita otra y comprueba que siga en la biblioteca. En LG prueba también las tres rayas con **OK**, las flechas y **Atrás** para cancelar.
3. En Windows, inicia una canción, pulsa **Ctrl + Mayús + M** y arrastra el minirreproductor por el título sobre otra ventana. Cambia de pista, ajusta la posición de reproducción y pulsa **Esc**. Comprueba que la música continúe y que se recuperen el tamaño y la posición de la ventana.

## Paquetes

Con el APK, el IPK y los ejecutables actualizados, puedes volver a generar los ZIP sin recompilar.

```powershell
.\pc\empaquetar.ps1
.\Empaquetar.ps1
```

El primer script escribe `Surco-PC.zip` y `Surco-1.8.1-Windows-Android.zip` en la raíz. En `Surco-1.8.1/` deja `Surco-LG-webOS.zip` y `Surco-1.8.1-Windows-Android-LG.zip`. El segundo prepara `Surco-Android-PC.zip` con el APK y el servidor independiente. Los paquetes de código se generan por separado.

Antes de distribuir `Surco-1.8.1/Surco-1.8.1-Windows-Android-LG.zip`, comprueba que Windows, Android y LG indiquen la versión **1.8.1** y que el servidor sea **1.8.0**.
