# Compila Surco para Windows x64 y prepara los paquetes de PC.
param([switch] $ReconstruirServidor)
$ErrorActionPreference = 'Stop'
$original = @{ PATH=$env:PATH; CARGO_HOME=$env:CARGO_HOME; RUSTUP_HOME=$env:RUSTUP_HOME; CARGO_ENCODED_RUSTFLAGS=$env:CARGO_ENCODED_RUSTFLAGS }
Push-Location -LiteralPath $PSScriptRoot
try {
    if (Test-Path -LiteralPath '..\.tools\cargo\bin\cargo.exe') {
        $env:CARGO_HOME = (Resolve-Path -LiteralPath '..\.tools\cargo').Path
        $env:RUSTUP_HOME = (Resolve-Path -LiteralPath '..\.tools\rustup').Path
        $env:PATH = "$env:CARGO_HOME\bin;$env:PATH"
    }
    $env:CARGO_ENCODED_RUSTFLAGS = "--remap-path-prefix=$env:USERPROFILE=~"
    $hostInfo = & rustc -vV
    if ($LASTEXITCODE -ne 0 -or !($hostInfo -match '^host: x86_64-pc-windows-(gnu|msvc)$')) {
        throw 'Se requiere Rust para Windows x64.'
    }
    $gnu = [bool]($hostInfo -match '^host: x86_64-pc-windows-gnu$')
    $tools = Join-Path $PSScriptRoot '..\server\target\tools\mingw64\bin'
    $helper = '..\Servidor\SurcoServidor.exe'
    if ($ReconstruirServidor -or !(Test-Path -LiteralPath $helper) -or
        !(Test-Path -LiteralPath '..\Servidor\runtime\qjs.exe') -or
        !(Test-Path -LiteralPath '..\Servidor\LICENCIAS.txt') -or
        ($gnu -and !(Test-Path -LiteralPath "$tools\windres.exe"))) {
        & ..\server\compilar.ps1


    }
    if ($gnu) { $env:PATH = "$tools;$env:PATH" }

    & cargo test --locked --release --manifest-path ..\Cargo.toml
    if ($LASTEXITCODE -ne 0) { throw 'Fallo en las pruebas de la biblioteca.' }
    & cargo test --locked --release
    if ($LASTEXITCODE -ne 0) { throw 'Fallo en las pruebas de la app de PC.' }
    & cargo build --locked --release
    if ($LASTEXITCODE -ne 0) { throw 'Fallo al compilar la app de PC.' }
    & .\empaquetar.ps1
} finally {
    $env:PATH = $original.PATH
    $env:CARGO_HOME = $original.CARGO_HOME
    $env:RUSTUP_HOME = $original.RUSTUP_HOME
    $env:CARGO_ENCODED_RUSTFLAGS = $original.CARGO_ENCODED_RUSTFLAGS
    Pop-Location
}
