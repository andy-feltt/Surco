param([switch]$SoloWeb)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    & node --check .\app\playback.js
    if ($LASTEXITCODE) { throw 'Error en playback.js' }
    & node --check .\app\stats.js
    if ($LASTEXITCODE) { throw 'Error en stats.js' }
    & node --check .\app\tv.js
    if ($LASTEXITCODE) { throw 'Error en tv.js' }
    & node .\build.cjs
    if ($LASTEXITCODE) { throw 'Error al generar la app. Comprueba Node.js y ffmpeg.' }
    if ($SoloWeb) { return }
    $cli = '..\.tools\webos-cli\node_modules\.bin\ares-package.cmd'
    if (-not (Test-Path -LiteralPath $cli)) {
        $tool = Get-Command ares-package.cmd -ErrorAction SilentlyContinue
        if (!$tool) { throw 'Instala la CLI de LG con npm install -g @webos-tools/cli@3.2.6' }
        $cli = $tool.Source
    }
    & $cli -c .\target\app
    if ($LASTEXITCODE) { throw 'appinfo.json o recursos incorrectos.' }
    & $cli -o . .\target\app
    if ($LASTEXITCODE) { throw 'Fallo al crear el IPK.' }
    $app = Get-Content -Raw -LiteralPath .\app\appinfo.json | ConvertFrom-Json
    & $cli -i "$($app.id)_$($app.version)_all.ipk"
    if ($LASTEXITCODE) { throw 'Fallo al verificar el IPK.' }
} finally { Pop-Location }