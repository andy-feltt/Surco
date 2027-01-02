# Requiere el JDK, SDK 35, NDK r27c y Rust instalados en .tools.
# No compartas .tools\signing. Su contenido permite firmar futuras actualizaciones.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3

function Invoke-SurcoTool([string] $Program, [string[]] $Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Fallo al ejecutar $Program (codigo $LASTEXITCODE)." }
}

function Set-SurcoSigningKey([string] $Jdk, [string] $Keys) {
    $p12 = Join-Path $Keys 'surco.p12'
    $secret = Join-Path $Keys 'password.txt'
    if ((Test-Path -LiteralPath $p12) -ne (Test-Path -LiteralPath $secret)) {
        throw "Faltan datos de firma. Restaura la copia privada de $Keys."
    }
    if (Test-Path -LiteralPath $p12) { return }
    New-Item -ItemType Directory -Path $Keys -Force | Out-Null
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    $bytes = New-Object byte[] 32
    try {
        $random.GetBytes($bytes)
        [IO.File]::WriteAllText($secret, [Convert]::ToBase64String($bytes), [Text.Encoding]::ASCII)
    } finally {
        [Array]::Clear($bytes, 0, $bytes.Length)
        $random.Dispose()
    }
    Invoke-SurcoTool "$Jdk\bin\keytool.exe" @(
        '-genkeypair', '-storetype', 'PKCS12', '-keystore', $p12, '-alias', 'surco',
        '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000', '-dname', 'CN=Surco',
        '-storepass:file', $secret, '-noprompt'
    )
}

Push-Location -LiteralPath $PSScriptRoot
$old = @{}
try {
    $tools = Join-Path $PSScriptRoot '.tools'
    $jdk = (Get-ChildItem -LiteralPath $tools -Directory -Filter 'jdk17*' | Select-Object -First 1).FullName
    $android = "$tools\android-15"
    $jar = "$tools\android-35\android.jar"
    $zxing = "$tools\zxing-3.5.3.jar"
    if (!(Test-Path -LiteralPath $zxing) -or
        (Get-FileHash -Algorithm SHA256 -LiteralPath $zxing).Hash -ne '8D8064C1636FDAEF7189DD9055C7D59950A8940A12F2293956446EC3C109FD82') {
        throw 'Falta ZXing Core o su firma no coincide. Ejecuta .\PrepararAndroid.ps1.'
    }
    $ndk = "$tools\android-ndk-r27c\toolchains\llvm\prebuilt\windows-x86_64\bin"
    $keys = "$tools\signing"
    $target = Join-Path $PSScriptRoot 'target'
    $build = "$target\apk"
    $output = Join-Path $PSScriptRoot 'Surco.apk'
    $variables = @{
        JAVA_HOME = $jdk
        CARGO_HOME = "$tools\cargo"
        CARGO_TARGET_DIR = $target
        RUSTUP_HOME = "$tools\rustup"
        PATH = "$tools\cargo\bin;$jdk\bin;$env:PATH"
        CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER = "$ndk\aarch64-linux-android26-clang.cmd"
        CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER = "$ndk\x86_64-linux-android26-clang.cmd"
        CARGO_TARGET_ARMV7_LINUX_ANDROIDEABI_LINKER = "$ndk\armv7a-linux-androideabi26-clang.cmd"
        CARGO_ENCODED_RUSTFLAGS = (@("--remap-path-prefix=$env:USERPROFILE=~", '-Clink-arg=-Wl,-z,max-page-size=16384', '-Clink-arg=-Wl,-z,common-page-size=16384') -join [char]31)
    }
    foreach ($name in $variables.Keys) {
        $old[$name] = [Environment]::GetEnvironmentVariable($name)
        [Environment]::SetEnvironmentVariable($name, $variables[$name])
    }

    Write-Host '1/4  Motor Rust para Android'
    Invoke-SurcoTool "$tools\cargo\bin\cargo.exe" @(
        'build', '--locked', '--release', '--lib', '--target', 'aarch64-linux-android',
        '--target', 'x86_64-linux-android', '--target', 'armv7-linux-androideabi'
    )
    $abis = [ordered]@{
        'arm64-v8a' = 'aarch64-linux-android'
        'x86_64' = 'x86_64-linux-android'
        'armeabi-v7a' = 'armv7-linux-androideabi'
    }
    $entries = @()
    foreach ($abi in $abis.Keys) {
        $so = "$target\$($abis[$abi])\release\libsurco.so"
        $segments = @(Invoke-SurcoTool "$ndk\llvm-readelf.exe" @('-l', $so) |
            Where-Object { $_ -match '^\s*LOAD\s' })
        if (!$segments.Count -or ($segments | Where-Object { $_ -notmatch '\s0x4000\s*$' })) {
            throw "Segmentos ELF sin alinear a 16 KiB para $abi."
        }
        New-Item -ItemType Directory -Path "$build\lib\$abi" -Force | Out-Null
        Copy-Item -LiteralPath $so -Destination "$build\lib\$abi\libsurco.so" -Force
        $entries += @('-C', $build, "lib/$abi/libsurco.so")
    }

    Write-Host '2/4  Servicio nativo, interfaz y archivos Opus'
    New-Item -ItemType Directory -Path "$build\classes", "$build\dex", "$build\assets\demo" -Force | Out-Null
    Get-ChildItem -LiteralPath "$build\classes" -Recurse -File -Filter '*.class' | Remove-Item
    Get-ChildItem -LiteralPath "$build\dex" -File -Filter 'classes*.dex' | Remove-Item
    $sources = @(Get-ChildItem -LiteralPath 'android\src' -File -Recurse -Filter '*.java')
    Invoke-SurcoTool "$jdk\bin\javac.exe" (@(
        '--release', '8', '-encoding', 'UTF-8', '-classpath', "$jar;$zxing", '-d', "$build\classes"
    ) + $sources.FullName)
    $classes = @(Get-ChildItem -LiteralPath "$build\classes" -Recurse -File -Filter '*.class')
    Invoke-SurcoTool "$jdk\bin\java.exe" (@(
        '-cp', "$android\lib\d8.jar", 'com.android.tools.r8.D8', '--release',
        '--min-api', '26', '--lib', $jar, '--output', "$build\dex", $zxing
    ) + $classes.FullName)
    foreach ($dex in Get-ChildItem -LiteralPath "$build\dex" -File -Filter 'classes*.dex') {
        $entries += @('-C', "$build\dex", $dex.Name)
    }
    # AAPT2 en Windows puede escribir barras invertidas dentro de los nombres ZIP.
    # Jar permite conservar los separadores que Android AssetManager espera.
    $web = (Resolve-Path -LiteralPath 'web').Path
    $webFiles = @()
    foreach ($item in Get-ChildItem -LiteralPath $web -Recurse -File) {
        $entry = 'assets/' + $item.FullName.Substring($web.Length + 1).Replace('\', '/')
        if ($entry -notmatch '^assets/(ui|fonts|covers)/') { continue }
        New-Item -ItemType Directory -Path (Split-Path -Parent "$build\$entry") -Force | Out-Null
        Copy-Item -LiteralPath $item.FullName -Destination "$build\$entry" -Force
        $entries += @('-C', $build, $entry)
        $webFiles += $entry
    }
    foreach ($demo in Get-ChildItem -LiteralPath 'demo' -File -Filter '*.opus') {
        Copy-Item -LiteralPath $demo.FullName -Destination "$build\assets\demo" -Force
        $entries += @('-C', $build, "assets/demo/$($demo.Name)")
    }
    Copy-Item -LiteralPath 'extras\LICENCIAS-ANDROID.txt' -Destination "$build\assets\LICENCIAS-ANDROID.txt" -Force
    $entries += @('-C', $build, 'assets/LICENCIAS-ANDROID.txt')
    Invoke-SurcoTool "$android\aapt2.exe" @('compile', '--dir', 'android\res', '-o', "$build\res.zip")
    Invoke-SurcoTool "$android\aapt2.exe" @(
        'link', '-I', $jar, '--manifest', 'android\AndroidManifest.xml',
        '-o', "$build\raw.apk", "$build\res.zip"
    )
    Invoke-SurcoTool "$jdk\bin\jar.exe" (@(
        '--update', '--file', "$build\raw.apk", '--no-compress', '--no-manifest'
    ) + $entries)

    Write-Host '3/4  Alineacion y firma local'
    Invoke-SurcoTool "$android\zipalign.exe" @('-f', '-P', '16', '4', "$build\raw.apk", "$build\aligned.apk")
    Set-SurcoSigningKey $jdk $keys
    Invoke-SurcoTool "$jdk\bin\java.exe" @(
        '-jar', "$android\lib\apksigner.jar", 'sign', '--ks', "$keys\surco.p12",
        '--ks-key-alias', 'surco', '--ks-pass', "file:$keys\password.txt", '--v4-signing-enabled', 'false',
        '--out', "$build\signed.apk", "$build\aligned.apk"
    )

    Write-Host '4/4  Verificacion del APK'
    Invoke-SurcoTool "$android\zipalign.exe" @('-c', '-P', '16', '4', "$build\signed.apk")
    Invoke-SurcoTool "$jdk\bin\java.exe" @(
        '-jar', "$android\lib\apksigner.jar", 'verify', '--verbose', "$build\signed.apk"
    )
    $contents = @(Invoke-SurcoTool "$jdk\bin\jar.exe" @('--list', '--file', "$build\signed.apk"))
    $required = @('classes.dex', 'resources.arsc', 'AndroidManifest.xml', 'assets/ui/base.png','assets/ui/platter.png',
                  'assets/fonts/dm-sans.ttf', 'assets/fonts/DM-Sans-OFL.txt',
                  'assets/demo/demo1.opus', 'assets/demo/demo2.opus', 'assets/demo/demo3.opus')
    foreach ($abi in $abis.Keys) { $required += "lib/$abi/libsurco.so" }
    foreach ($file in ($required + $webFiles)) {
        if ($contents -cnotcontains $file) { throw "Falta $file en el APK." }
    }
    Copy-Item -LiteralPath "$build\signed.apk" -Destination $output -Force
    Write-Host "APK firmado y verificado en $output"
} finally {
    foreach ($name in $old.Keys) { [Environment]::SetEnvironmentVariable($name, $old[$name]) }
    Pop-Location
}
