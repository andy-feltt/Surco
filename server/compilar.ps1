# Compila el servidor de Windows x64. No modifica el PATH permanente ni instala servicios.
$ErrorActionPreference = "Stop"
$original = @{ PATH=$env:PATH; CARGO_HOME=$env:CARGO_HOME; RUSTUP_HOME=$env:RUSTUP_HOME; CARGO_ENCODED_RUSTFLAGS=$env:CARGO_ENCODED_RUSTFLAGS }
Push-Location -LiteralPath $PSScriptRoot
try {
    $env:CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$env:USERPROFILE=~"
    if (Test-Path -LiteralPath "..\.tools\cargo\bin\cargo.exe") {
        $env:CARGO_HOME = (Resolve-Path -LiteralPath "..\.tools\cargo").Path
        $env:RUSTUP_HOME = (Resolve-Path -LiteralPath "..\.tools\rustup").Path
        $env:PATH = "$env:CARGO_HOME\bin;$env:PATH"
    }
    $hostInfo = & rustc -vV
    if ($LASTEXITCODE -ne 0) { throw "Instala Rust estable para Windows x64." }
    if ($hostInfo -match "host: x86_64-pc-windows-gnu") {
        $tools = Join-Path $PSScriptRoot 'target\tools'
        $bin = Join-Path $tools 'mingw64\bin'
        if (!(Test-Path -LiteralPath "$bin\as.exe") -or !(Test-Path -LiteralPath "$bin\libzstd.dll")) {
            New-Item -ItemType Directory -Path $tools -Force | Out-Null
            $packages = [ordered]@{
                "binutils-2.47-5" = "A5E6DE675BCD9D47BDB94F555AB6AF9589A4C7DC813AB053C1C9C71F4AA03406"
                "gettext-runtime-1.0-1" = "BE68D7F260633284B910C588C6D82EE304A81C8817A686D2CD9DF83F872C27AF"
                "libiconv-1.19.1-1" = "50E915AA36FDBE6C84ACC8954E939275609BA051CDB4EEEFF3884453C28EFDE0"
                "zlib-1.4-3" = "5B9D8501886814D21A621635C28855737218C21DAC97701A71B66E4AE8CD5E7E"
                "zstd-1.6.0-1" = "A923BC374CAFD840CC05D7A35CAFE84B3A8623469AFE47C847EBC77509F82D7D"
            }
            foreach ($name in $packages.Keys) {
                $url = "https://repo.msys2.org/mingw/mingw64/mingw-w64-x86_64-$name-any.pkg.tar.zst"
                $out = Join-Path $tools "$name.pkg"
                Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $out
                if ((Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash -ne $packages[$name]) {
                    throw "Hash inesperado en $name."
                }
                & tar.exe -xf $out -C $tools mingw64/bin
                if ($LASTEXITCODE -ne 0) { throw "No se pudo extraer $name con tar.exe." }
            }
        }
        $env:PATH = "$bin;$env:PATH"
    }
    & cargo test --locked --release
    if ($LASTEXITCODE -ne 0) { throw "Las pruebas de Rust fallaron." }
    & cargo build --locked --release
    if ($LASTEXITCODE -ne 0) { throw "Fallo al compilar." }
    if (!(Test-Path -LiteralPath "..\Servidor\runtime\qjs.exe")) {
        & .\preparar.ps1
    }
    & python .\licencias.py
    if ($LASTEXITCODE -ne 0) { throw "Fallo al generar los avisos de licencia." }
    Copy-Item -LiteralPath ".\target\release\surco-server.exe" -Destination "..\Servidor\SurcoServidor.exe" -Force
    & python .\verificar.py
    if ($LASTEXITCODE -ne 0) { throw "Fallo en la prueba HTTP." }
} finally {
    $env:PATH = $original.PATH
    $env:CARGO_HOME = $original.CARGO_HOME
    $env:RUSTUP_HOME = $original.RUSTUP_HOME
    $env:CARGO_ENCODED_RUSTFLAGS = $original.CARGO_ENCODED_RUSTFLAGS
    Pop-Location
}
