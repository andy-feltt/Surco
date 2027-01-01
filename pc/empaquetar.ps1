# Reempaqueta la compilacion release sin tocar la distribucion de Android.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3
Add-Type -AssemblyName System.IO.Compression
$root = [IO.Directory]::GetParent($PSScriptRoot).FullName + '\'
# Se puede compilar la actualización mientras se escucha música en la versión anterior.
$outRoot = Join-Path $root 'Surco-1.8.1\'
Write-Host "Se prepara la actualización en $outRoot"

function Assert-SurcoDirectory([string] $Folder) {
    if (Test-Path -LiteralPath $Folder) {
        $item = Get-Item -LiteralPath $Folder -Force
        if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Carpeta no permitida: $Folder"
        }
    }
}
Assert-SurcoDirectory $outRoot

function Get-SurcoPcSourceFiles([string] $Folder, [string[]] $Extensions) {
    foreach ($file in Get-ChildItem -LiteralPath (Join-Path $root $Folder) -File -Recurse) {
        if ($file.Extension -in $Extensions) {
            $file.FullName.Substring($root.Length).Replace('\','/')
        }
    }
}

function Write-SurcoPcArchive([string] $Name, [string[]] $Files, [string] $OutputDir = $root) {
    $buffer = [IO.MemoryStream]::new()
    try {
        $zip = [IO.Compression.ZipArchive]::new($buffer, [IO.Compression.ZipArchiveMode]::Create, $true)
        $hashes = @{}
        try {
            foreach ($entry in $Files | Sort-Object -Unique) {
                if ($entry -match '(^|/)(\.{1,2}|\.tools|target|\.env|signing|__pycache__|Audio)(/|$)|[\\:]|(^|/)(clave|password)\.txt$|\.(pem|p12|key|keystore|jks|pyc|part)$') {
                    throw "Nombre de archivo no permitido en el paquete: $entry"
                }
                $base = if ($entry.StartsWith('SurcoPC/')) { $outRoot } else { $root }
                $source = Get-Item -LiteralPath (Join-Path $base $entry) -Force
                if ($source.PSIsContainer -or ($source.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
                    !$source.FullName.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) {
                    throw "Archivo no permitido: $entry"
                }
                $bytes = [IO.File]::ReadAllBytes($source.FullName)
                if ($env:USERPROFILE) {
                    $text = [Text.Encoding]::UTF8.GetString($bytes).Replace('\','/')
                    if ($text.Contains($env:USERPROFILE.Replace('\','/'))) {
                        throw "Ruta personal en $entry. Vuelve a compilar con --remap-path-prefix."
                    }
                }
                $hashes[$entry] = (Get-FileHash -LiteralPath $source.FullName -Algorithm SHA256).Hash
                $stream = $zip.CreateEntry($entry).Open()
                try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
            }
        } finally { $zip.Dispose() }
        $buffer.Position = 0
        $reader = [IO.Compression.ZipArchive]::new($buffer, [IO.Compression.ZipArchiveMode]::Read, $true)
        try {
            if ($reader.Entries.Count -ne $hashes.Count) { throw "Faltan archivos en $Name" }
            foreach ($file in $reader.Entries) {
                $stream = $file.Open()
                try { $hash = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash }
                finally { $stream.Dispose() }
                if ($hashes[$file.FullName] -ne $hash) { throw "Entrada incorrecta en $Name." }
            }
        } finally { $reader.Dispose() }
        $output = Join-Path $OutputDir $Name
        if ((Test-Path -LiteralPath $output) -and ((Get-Item -LiteralPath $output -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "El destino es un enlace: $output"
        }
        [IO.File]::WriteAllBytes($output, $buffer.ToArray())
        Write-Host "$Name verificado ($($hashes.Count) archivos, $($buffer.Length) bytes)"
    } finally { $buffer.Dispose() }
}

$original = @{ PATH=$env:PATH; CARGO_HOME=$env:CARGO_HOME; RUSTUP_HOME=$env:RUSTUP_HOME }
try {
    if (Test-Path -LiteralPath "$root.tools\cargo\bin\cargo.exe") {
        $env:CARGO_HOME = "$root.tools\cargo"
        $env:RUSTUP_HOME = "$root.tools\rustup"
        $env:PATH = "$env:CARGO_HOME\bin;$env:PATH"
    }
    & python "$PSScriptRoot\licencias.py"
    if ($LASTEXITCODE -ne 0) { throw 'Fallo al generar licencias de PC.' }
} finally {
    $env:PATH = $original.PATH
    $env:CARGO_HOME = $original.CARGO_HOME
    $env:RUSTUP_HOME = $original.RUSTUP_HOME
}

# El SDK contiene tambien copias para ARM64 y x86. Solo se incluye la DLL x64
# del paquete Microsoft.Web.WebView2 1.0.3800.47 usado por webview2-com-sys.
$dllHash = '86545B66CDB0603BC26B626FB9AD610CB6E71F28D468F5EA66DF23B03DDA96D5'
$loader = Get-ChildItem -LiteralPath "$PSScriptRoot\target\release\build" -Filter WebView2Loader.dll -File -Recurse |
    Where-Object { $_.Directory.Name -eq 'x64' -and (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash -eq $dllHash } |
    Select-Object -First 1
if (!$loader) { throw 'Falta la DLL x64 esperada de WebView2. Comprueba la compilacion y la version del SDK.' }
$release = [ordered]@{
    'Surco.exe' = "$PSScriptRoot\target\release\surco-pc.exe"
    'WebView2Loader.dll' = $loader.FullName
    'LEEME.md' = "$PSScriptRoot\LEEME.md"
    'LICENCIAS.txt' = "$PSScriptRoot\target\LICENCIAS.txt"
    'Servidor/SurcoServidor.exe' = "$root\Servidor\SurcoServidor.exe"
    'Servidor/LICENCIAS.txt' = "$root\Servidor\LICENCIAS.txt"
}
$runtime = @(
    'qjs.exe', 'LICENSE-QuickJS.txt', 'yt_dlp_ejs/__init__.py', 'yt_dlp_ejs/_version.py',
    'yt_dlp_ejs/yt/__init__.py', 'yt_dlp_ejs/yt/solver/__init__.py',
    'yt_dlp_ejs/yt/solver/core.min.js', 'yt_dlp_ejs/yt/solver/lib.min.js',
    'yt_dlp_ejs-0.9.0.dist-info/METADATA', 'yt_dlp_ejs-0.9.0.dist-info/RECORD',
    'yt_dlp_ejs-0.9.0.dist-info/WHEEL', 'yt_dlp_ejs-0.9.0.dist-info/licenses/LICENSE'
)
foreach ($file in $runtime) {
    $entry = "Servidor/runtime/$file"
    $release[$entry] = Join-Path $root $entry
}
$files = foreach ($entry in $release.Keys) {
    $destination = Join-Path $outRoot "SurcoPC/$entry"
    New-Item -ItemType Directory -Path (Split-Path -Parent $destination) -Force | Out-Null
    if ((Test-Path -LiteralPath $destination) -and ((Get-Item -LiteralPath $destination -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "El destino es un enlace: $destination"
    }
    Copy-Item -LiteralPath $release[$entry] -Destination $destination -Force
    "SurcoPC/$entry"
}

$sources = @(
    '.gitignore', 'Cargo.toml', 'Cargo.lock',
    'pc/Cargo.toml', 'pc/Cargo.lock', 'pc/LEEME.md', 'pc/build.rs', 'pc/icon.cjs', 'pc/prueba.js', 'pc/interfaz.cjs', 'pc/surco.ico',
    'pc/compilar.ps1', 'pc/empaquetar.ps1', 'pc/licencias.py',
    'pc/avisos/WebView2-LICENSE.txt', 'pc/avisos/WebView2-NOTICE.txt', 'pc/avisos/webview2-rs-LICENSE.txt',
    'server/.gitignore', 'server/Cargo.toml', 'server/Cargo.lock', 'server/README.md',
    'server/compilar.ps1', 'server/preparar.ps1', 'server/licencias.py', 'server/verificar.py',
    'demo/demo1.opus', 'demo/demo2.opus', 'demo/demo3.opus', 'demo/Marea-baja.lrc'
)
foreach ($folder in 'src', 'tests', 'server/src', 'pc/src') {
    $sources += @(Get-SurcoPcSourceFiles $folder @('.rs'))
}
foreach ($folder in 'pc/ui', 'web') {
    $sources += @(Get-SurcoPcSourceFiles $folder @('.css','.js','.html','.svg','.jpg','.png','.ttf','.txt'))
}
$files = @($files) + @('demo/Marea-baja.lrc')
$pcPhotos = @('Capturas-PC/Windows-1.6-Letra.png', 'Capturas-PC/Windows-1.6-Letra-Ajustes.png',
    'Capturas-PC/Windows-1.7-Flotante.png', 'Capturas-PC/Windows-1.7-Personalizar.png',
    'Capturas-PC/Windows-1.7-Cola.png', 'Capturas-PC/Windows-1.7-Vinilo.png', 'Capturas-PC/Windows-1.8-Estadisticas.png')
foreach ($photo in $pcPhotos) {
    if (Test-Path -LiteralPath (Join-Path $root $photo)) {
        $files += $photo
        $sources += $photo
    }
}
Write-SurcoPcArchive 'Surco-PC.zip' $files
Write-SurcoPcArchive 'Surco-PC-Codigo.zip' $sources
function Copy-SurcoReleaseFile([string] $entry) {
    $source = Join-Path $root $entry
    $destination = Join-Path $outRoot $entry
    if (Test-Path -LiteralPath $destination) {
        $item = Get-Item -LiteralPath $destination -Force
        if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Destino no permitido: $destination"
        }
    }
    Copy-Item -LiteralPath $source -Destination $destination -Force
    if ((Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash -ne
        (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash) {
        throw "Copia incorrecta: $entry"
    }
}

$both = $null
if ((Test-Path -LiteralPath "$root\Surco.apk") -and (Test-Path -LiteralPath "$root\Vincular.md")) {
    $both = @($files) + @(
        'Surco.apk', 'Vincular.md', 'extras/LICENCIAS-ANDROID.txt',
        'Capturas/Android-1.6-Letra.png', 'Capturas/Android-1.6-Letra-Ajustes.png',
        'Capturas/Android-1.7-Reproductor.png', 'Capturas/Android-1.7-Cola.png',
        'Capturas/Android-1.5-Biblioteca.png', 'Capturas/Android-1.5-Descargas.png',
        'LEEME.md', 'server/README.md'
    )
    Write-SurcoPcArchive 'Surco-1.8.1-Windows-Android.zip' $both
    Copy-SurcoReleaseFile 'Surco.apk'
}

$ipk = 'tv/app.surco.tv_1.8.1_all.ipk'
if (Test-Path -LiteralPath (Join-Path $root $ipk) -PathType Leaf) {
    Assert-SurcoDirectory (Join-Path $root 'tv')
    Assert-SurcoDirectory (Join-Path $root 'tv/app')
    $tvOutput = Join-Path $outRoot 'tv'
    Assert-SurcoDirectory $tvOutput
    $tvFiles = @($ipk, 'tv/Instalar-en-LG.ps1', 'tv/Instalar en LG.cmd', 'tv/Instalar.md')
    $tvSources = $tvFiles + @(
        'tv/app/index.html', 'tv/app/tv.css', 'tv/app/tv.js', 'tv/app/playback.js', 'tv/app/stats.js', 'tv/app/appinfo.json',
        'tv/compilar.ps1', 'tv/build.cjs', 'tv/prueba.cjs',
        'pc/ui/index.html', 'pc/surco.ico', 'web/icons.js', 'web/disc.svg', 'web/personalizar.js', 'web/personalizar.css', 'src/cover.rs', 'src/listening.rs',
        'web/covers/demo1.jpg', 'web/covers/demo2.jpg', 'web/covers/demo3.jpg'
    )
    # La prueba inicia una copia del servidor compilado a partir de server/.
    # Solo se incluyen los recursos compartidos y las fuentes de ese servidor.
    $tvSources += @($sources | Where-Object { $_ -match '^(server/|web/fonts/|demo/)' })

    foreach ($photo in 'Capturas-TV/TV-Inicio.png','Capturas-TV/TV-Letra.png',
        'Capturas-TV/TV-1.7-Casete.png','Capturas-TV/TV-1.7-Madera.png','Capturas-TV/TV-1.8-Estadisticas.png') {
        if (Test-Path -LiteralPath (Join-Path $root $photo)) { $tvFiles += $photo }
    }
    Write-SurcoPcArchive 'Surco-LG-webOS.zip' $tvFiles $outRoot
    Write-SurcoPcArchive 'Surco-LG-Fuentes.zip' $tvSources $outRoot
    if ($both) {
        Write-SurcoPcArchive 'Surco-1.8.1-Windows-Android-LG.zip' ($both + $tvFiles) $outRoot
    }

    # Las entradas ya pasaron las comprobaciones de ruta y contenido del ZIP.
    New-Item -ItemType Directory -Path $tvOutput -Force | Out-Null
    foreach ($entry in $tvFiles) {
        if ($entry.StartsWith('tv/')) { Copy-SurcoReleaseFile $entry }
    }
}
