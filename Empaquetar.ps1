# Ejecutar despues de Compilar.ps1 y server/compilar.ps1 en Windows.
# Solo se incluyen archivos de distribucion y fuentes conocidos.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = [IO.Path]::GetFullPath($PSScriptRoot) + [IO.Path]::DirectorySeparatorChar

function Get-SurcoSources([string] $Directory, [string[]] $Extensions) {
    foreach ($file in Get-ChildItem -LiteralPath (Join-Path $root $Directory) -Recurse -File) {
        if (!$Extensions -or $file.Extension -in $Extensions) {
            $file.FullName.Substring($root.Length).Replace('\','/')
        }
    }
}

function Test-SurcoPrivacy([IO.Stream] $Stream, [string] $Name) {
    # Rust puede incluir la ruta de compilacion en mensajes de diagnostico.
    $buffer = [IO.MemoryStream]::new()
    try {
        $Stream.CopyTo($buffer)
        $text = [Text.Encoding]::UTF8.GetString($buffer.ToArray())
        if ($env:USERPROFILE -and $text.Replace('\','/').Contains($env:USERPROFILE.Replace('\','/'))) {
            throw "Ruta personal en $Name. Vuelve a compilar con --remap-path-prefix."
        }
    } finally { $buffer.Dispose() }
}

function Write-SurcoPackage([string] $Name, [string[]] $Files) {
    $names = @($Files | Sort-Object -Unique)
    $buffer = [IO.MemoryStream]::new()
    try {
        $zip = [IO.Compression.ZipArchive]::new($buffer,[IO.Compression.ZipArchiveMode]::Create,$true)
        try {
            foreach ($entry in $names) {
                if ($entry -match '(^|/)(\.\.|\.tools|\.synth|target|signing|__pycache__|\.env|datos-surco|Audio)(/|$)|[\\:]|(^|/)(clave|password)\.txt$|\.(p12|jks|pem|key|keystore|part|pyc)$') {
                    throw "Entrada de ZIP no permitida: $entry"
                }
                $source = Get-Item -LiteralPath (Join-Path $root $entry) -Force
                if ($source.PSIsContainer -or ($source.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
                    !$source.FullName.StartsWith($root,[StringComparison]::OrdinalIgnoreCase)) {
                    throw "Origen invalido: $entry"
                }
                [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                    $zip, $source.FullName, $entry, [IO.Compression.CompressionLevel]::Optimal)
            }
        } finally { $zip.Dispose() }

        # Comprobar contenido y nombres antes de sustituir una distribucion existente.
        $buffer.Position = 0
        $reader = [IO.Compression.ZipArchive]::new($buffer,[IO.Compression.ZipArchiveMode]::Read,$true)
        try {
            if ($reader.Entries.Count -ne $names.Count) { throw "Faltan entradas en $Name" }
            foreach ($entry in $names) {
                $item = $reader.GetEntry($entry)
                $srcHash = (Get-FileHash -LiteralPath (Join-Path $root $entry) -Algorithm SHA256).Hash
                $stream = $item.Open()
                try { $zipHash = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash }
                finally { $stream.Dispose() }
                if ($zipHash -ne $srcHash) { throw "Archivo modificado al empaquetar: $entry" }
                if ($entry -eq 'Surco.apk') {
                    $apk = [IO.Compression.ZipFile]::OpenRead((Join-Path $root $entry))
                    try {
                        foreach ($asset in $apk.Entries) {
                            $stream = $asset.Open()
                            try { Test-SurcoPrivacy $stream $asset.FullName }
                            finally { $stream.Dispose() }
                        }
                    } finally { $apk.Dispose() }
                } else {
                    $stream = $item.Open()
                    try { Test-SurcoPrivacy $stream $entry }
                    finally { $stream.Dispose() }
                }
            }
        } finally { $reader.Dispose() }

        $output = Join-Path $root $Name
        if ((Test-Path -LiteralPath $output) -and
            ((Get-Item -LiteralPath $output -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "El destino no puede ser un enlace: $output"
        }
        [IO.File]::WriteAllBytes($output, $buffer.ToArray())
        Write-Host "$Name verificado ($($names.Count) archivos, $($buffer.Length) bytes)"
    } finally { $buffer.Dispose() }
}

$common = @(
    'demo/Marea-baja.lrc',
    'Iniciar servidor.cmd', 'LEEME.md', 'server/README.md',
    'extras/LICENCIAS-ANDROID.txt', 'Servidor/LICENCIAS.txt',
    'web/fonts/jersey10-OFL.txt', 'web/fonts/pressstart2p-OFL.txt', 'web/fonts/spacemono-OFL.txt'
)
$common += @(
    'Capturas/Android-1.5-Biblioteca.png', 'Capturas/Android-1.5-Descargas.png',
    'Capturas/Android-1.6-Letra.png', 'Capturas/Android-1.6-Letra-Ajustes.png',
    'Capturas/Android-1.7-Reproductor.png', 'Capturas/Android-1.7-Cola.png'
)
$release = $common + @(
    'Surco.apk', 'Servidor/SurcoServidor.exe', 'Servidor/runtime/qjs.exe',
    'Servidor/runtime/LICENSE-QuickJS.txt', 'Servidor/runtime/yt_dlp_ejs/__init__.py',
    'Servidor/runtime/yt_dlp_ejs/_version.py', 'Servidor/runtime/yt_dlp_ejs/yt/__init__.py',
    'Servidor/runtime/yt_dlp_ejs/yt/solver/__init__.py',
    'Servidor/runtime/yt_dlp_ejs/yt/solver/core.min.js',
    'Servidor/runtime/yt_dlp_ejs/yt/solver/lib.min.js',
    'Servidor/runtime/yt_dlp_ejs-0.9.0.dist-info/METADATA',
    'Servidor/runtime/yt_dlp_ejs-0.9.0.dist-info/RECORD',
    'Servidor/runtime/yt_dlp_ejs-0.9.0.dist-info/WHEEL',
    'Servidor/runtime/yt_dlp_ejs-0.9.0.dist-info/licenses/LICENSE'
)
$sourceFiles = $common + @(
    '.gitignore', 'Cargo.toml', 'Cargo.lock', 'Compilar.ps1', 'PrepararAndroid.ps1', 'Empaquetar.ps1',
    'server/.gitignore', 'server/Cargo.toml', 'server/Cargo.lock', 'server/compilar.ps1',
    'server/preparar.ps1', 'server/licencias.py', 'server/verificar.py',
    'extras/componer.py', 'extras/dibujar.cjs', 'extras/Portadas.md', 'extras/probar-descarga.cjs', 'extras/probar-ui.cjs',
    'demo/demo1.opus', 'demo/demo2.opus', 'demo/demo3.opus'
)
$sourceFiles += @(Get-SurcoSources 'android' @('.xml','.java'))
$sourceFiles += @(Get-SurcoSources 'web')
foreach ($folder in 'src','tests','server/src') {
    $sourceFiles += @(Get-SurcoSources $folder @('.rs'))
}
Write-SurcoPackage 'Surco-Android-PC.zip' $release
Write-SurcoPackage 'Surco-Codigo.zip' $sourceFiles
