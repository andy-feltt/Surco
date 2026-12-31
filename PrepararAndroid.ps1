# Windows x64. Solo escribe en .tools del proyecto. -Comprobar no instala nada.
param([switch] $Comprobar)
$ErrorActionPreference = 'Stop'
$tools = Join-Path $PSScriptRoot '.tools'
$google = 'https://dl.google.com/android/repository'
if (![Environment]::Is64BitOperatingSystem) { throw 'Se necesita Windows x64.' }
if (!$Comprobar) { New-Item -ItemType Directory -Path $tools -Force | Out-Null }

function Get-SurcoPackage([string] $File, [string] $Url, [string] $Sha256) {
    $path = Join-Path $tools $File
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) {
        Write-Host "Descargando $File"
        & curl.exe --fail --location --proto '=https' --proto-redir '=https' --retry 3 --output "$path.part" $Url
        if ($LASTEXITCODE -ne 0) { throw "No se pudo descargar $File." }
        if ((Get-FileHash -Algorithm SHA256 -LiteralPath "$path.part").Hash -ne $Sha256) {
            throw "No coincide el SHA-256 de $File."
        }
        Rename-Item -LiteralPath "$path.part" -NewName $File
    } elseif ((Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash -ne $Sha256) {
        throw "El archivo local $path no coincide con la version esperada."
    }
    return $path
}

function Install-SurcoZip([string] $Marker, [string] $File, [string] $Sha256, [string] $Url) {
    if (!(Test-Path -LiteralPath "$tools\$Marker" -PathType Leaf)) {
        if ($Comprobar) { throw "Falta $Marker." }
        if (!$Url) { $Url = "$google/$File" }
        $archive = Get-SurcoPackage $File $Url $Sha256
        & tar.exe -xf $archive -C $tools
        if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath "$tools\$Marker" -PathType Leaf)) {
            throw "No se pudo extraer $File. Prueba desde una ruta corta en Windows."
        }
    }
    Write-Host "OK  $File"
}

$jdk = 'https://corretto.aws/downloads/resources/17.0.21.1.2/amazon-corretto-17.0.21.1.2-windows-x64-jdk.zip'
Install-SurcoZip 'jdk17.0.21_1\bin\javac.exe' 'jdk.zip' '2C8F079D861A42574718085186DCCD0A15376DD6922F6ABD395B4BE436D780C2' $jdk
Install-SurcoZip 'android-35\android.jar' 'platform-35_r02.zip' '0988CACAD01B38A18A47BAC14A0695F246BC76C1B06C0EEB8EB0DC825AB0C8E0'
Install-SurcoZip 'android-15\aapt2.exe' 'build-tools_r35_windows.zip' '5753C679A1B90BCF6FBC9945A2CE39DFB9E74F1DF0831A1E1866AE5B594326F0'
Install-SurcoZip 'android-ndk-r27c\toolchains\llvm\prebuilt\windows-x86_64\bin\clang.exe' 'android-ndk-r27c-windows.zip' '27E49F11E0CEE5800983D8AF8F4ACD5BF09987AA6F790D4439DDA9F3643D2494'
$zxing = 'zxing-3.5.3.jar'
if ($Comprobar -and !(Test-Path -LiteralPath "$tools\$zxing")) { throw "Falta $zxing." }
$null = Get-SurcoPackage $zxing 'https://repo.maven.apache.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar' '8D8064C1636FDAEF7189DD9055C7D59950A8940A12F2293956446EC3C109FD82'
Write-Host "OK  $zxing"

$hostToolchain = 'stable-x86_64-pc-windows-gnu'
$targets = @('aarch64-linux-android', 'armv7-linux-androideabi', 'x86_64-linux-android')
$bin = "$tools\cargo\bin"
$rust = "$tools\rustup\toolchains\$hostToolchain"
$required = @("$bin\rustup.exe", "$bin\cargo.exe", "$bin\rustc.exe", "$rust\bin\rustc.exe")
foreach ($target in $targets) { $required += "$rust\lib\rustlib\$target\lib" }
if ($required | Where-Object { !(Test-Path -LiteralPath $_) }) {
    if ($Comprobar) { throw 'Falta Rust GNU o algun destino de Android.' }
    $url = 'https://static.rust-lang.org/rustup/archive/1.29.4/x86_64-pc-windows-msvc/rustup-init.exe'
    $init = Get-SurcoPackage 'rustup-init.exe' $url '0DC87B5146CAE6CC2F7DD73BA0C44D5937CDBB50B3937D6A5BB3B9A8F303876B'
    # El mismo binario de rustup selecciona la herramienta por el nombre del ejecutable.
    # Estas copias locales evitan registrar un instalador o cambiar el PATH de Windows.
    New-Item -ItemType Directory -Path $bin -Force | Out-Null
    foreach ($proxy in 'rustup', 'cargo', 'rustc', 'rustdoc') {
        if (!(Test-Path -LiteralPath "$bin\$proxy.exe")) {
            Copy-Item -LiteralPath $init -Destination "$bin\$proxy.exe"
        }
    }
    $cargoHome = $env:CARGO_HOME
    $rustupHome = $env:RUSTUP_HOME
    try {
        $env:CARGO_HOME = "$tools\cargo"
        $env:RUSTUP_HOME = "$tools\rustup"
        & "$bin\rustup.exe" set default-host x86_64-pc-windows-gnu
        if ($LASTEXITCODE -ne 0) { throw 'Error al configurar la arquitectura de Rust.' }
        & "$bin\rustup.exe" toolchain install $hostToolchain --default --profile minimal --no-self-update --target ($targets -join ',')
        if ($LASTEXITCODE -ne 0) { throw 'Error al preparar Rust con los destinos de Android.' }
    } finally {
        $env:CARGO_HOME = $cargoHome
        $env:RUSTUP_HOME = $rustupHome
    }
}
Write-Host 'OK  Rust GNU y tres destinos de Android. Ya puedes ejecutar .\Compilar.ps1'
