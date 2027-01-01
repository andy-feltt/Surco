[CmdletBinding()]
param([switch]$Ayuda, [switch]$Comprobar)

$ErrorActionPreference = 'Stop'
$package = 'app.surco.tv_1.8.1_all.ipk'
$appId = 'app.surco.tv'
$device = 'surco-lg'

function Test-PrivateTvAddress([string]$Address) {
    $ip = $null
    if (-not [System.Net.IPAddress]::TryParse($Address, [ref]$ip)) { return $false }
    if ($ip.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork -or
        $ip.ToString() -cne $Address) { return $false }
    $bytes = $ip.GetAddressBytes()
    return ($bytes[0] -eq 10 -or
        ($bytes[0] -eq 172 -and $bytes[1] -ge 16 -and $bytes[1] -le 31) -or
        ($bytes[0] -eq 192 -and $bytes[1] -eq 168))
}

function Get-SurcoToolFolders {
    Join-Path $PSScriptRoot '.tools\webos-cli'
    Join-Path $PSScriptRoot '..\.tools\webos-cli'
    if ((Split-Path (Split-Path $PSScriptRoot -Parent) -Leaf) -in 'Surco-1.8', 'Surco-1.8.1') {
        Join-Path $PSScriptRoot '..\..\.tools\webos-cli'
    }
}

function Find-WebOsCli {
    $globalTool = Get-Command ares-config.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    $folders = @(Get-SurcoToolFolders | ForEach-Object { Join-Path $_ 'node_modules\.bin' })
    if ($globalTool) { $folders += Split-Path -Parent $globalTool.Source }
    foreach ($folder in $folders) {
        $commands = @{}
        foreach ($name in 'config','setup-device','novacom','install','launch') {
            $file = Join-Path $folder "ares-$name.cmd"
            if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { break }
            $commands[$name] = $file
        }
        if ($commands.Count -eq 5) { return $commands }
    }
    throw "Falta la CLI de LG. En una ventana de cmd ejecuta npm install -g @webos-tools/cli@3.2.6 y vuelve a abrir el instalador."
}

Write-Host 'Surco 1.8.1 para LG webOS'
if ($Ayuda) {
    Write-Host 'Abre Instalar en LG.cmd para instalar y abrir Surco en tu TV.'
    Write-Host 'Usa -Comprobar para revisar el paquete y las herramientas sin conectar con la TV.'
    Write-Host 'Consulta Instalar.md para preparar Developer Mode y renovar la sesión.'
    return
}

$result = 0
$session = $null
$oldAppData = $env:APPDATA
$oldHome = $env:HOME
$oldPath = $env:PATH
Push-Location -LiteralPath $PSScriptRoot
try {
    if (-not (Test-Path -LiteralPath $package -PathType Leaf)) {
        throw "Falta $package. Extrae todos los archivos del ZIP en la misma carpeta."
    }
    foreach ($base in Get-SurcoToolFolders) {
        if (Test-Path -LiteralPath (Join-Path $base 'node\node.exe') -PathType Leaf) {
            $env:PATH = (Join-Path $base 'node') + ';' + $oldPath
            break
        }
    }
    $node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $node -or (& $node.Source --version) -notmatch '^v([0-9]+)\.' -or [int]$Matches[1] -lt 20) {
        throw 'Instala la versión LTS actual de Node.js desde https://nodejs.org/ y vuelve a abrir el instalador.'
    }
    $cli = Find-WebOsCli

    # La CLI de LG usa APPDATA para los dispositivos y HOME para las claves SSH.
    # Cada ejecución usa un directorio nuevo y no toca las conexiones del usuario.
    $tempRoot = [System.IO.Path]::GetTempPath()
    $sessionName = 'Surco-webOS-' + [guid]::NewGuid().ToString('N')
    $session = New-Item -ItemType Directory -Path (Join-Path $tempRoot $sessionName)
    $env:APPDATA = $env:HOME = $session.FullName
    $profileInfo = & $cli.config --profile-details
    if ($LASTEXITCODE -ne 0 -or "$profileInfo" -notmatch '\btv\s*$') {
        throw 'La CLI de LG necesita el perfil tv. Consulta Instalar.md para usar una copia independiente.'
    }
    if ($Comprobar) {
        foreach ($name in 'setup-device','novacom','install','launch') {
            & $cli[$name] --help | Out-Null
            if ($LASTEXITCODE -ne 0) { throw "No se pudo iniciar ares-$name. Revisa la instalación de la CLI de LG." }
        }
        Write-Host 'Se encontró el IPK y están disponibles Node.js y la CLI de LG con perfil tv.'
    } else {
        Write-Host '1. Conecta la PC y la TV a la misma red privada.'
        Write-Host '2. En Developer Mode activa Dev Mode Status. Tras el reinicio, activa Key Server.'
        Write-Host '3. Lee la IP de la TV en esa pantalla. Pulsa Intro sin escribir para cancelar.'
        do {
            $address = (Read-Host 'IPv4 de la TV').Trim()
            if (-not $address) { throw 'Instalación cancelada.' }
            $valid = Test-PrivateTvAddress $address
            if (-not $valid) { Write-Host 'Usa una IPv4 privada sin puerto, por ejemplo 192.168.1.25.' }
        } until ($valid)

        & $cli['setup-device'] --add $device -i "host=$address" -i 'port=9922' -i 'username=prisoner'
        if ($LASTEXITCODE -ne 0) { throw 'No se pudo registrar la TV en la sesión temporal.' }

        Write-Host 'En "input passphrase" escribe los 6 caracteres que muestra la TV y pulsa Intro.'
        Write-Host 'Respeta las mayúsculas. La clave puede verse mientras la escribes.'
        & $cli.novacom --device $device --getkey --level error
        if ($LASTEXITCODE -ne 0) { throw 'Comprueba la IP y que Key Server siga activo. Abre de nuevo el instalador.' }

        Write-Host 'Instalando Surco en la TV...'
        & $cli.install --device $device $package
        if ($LASTEXITCODE -ne 0) { throw 'Falló la instalación. Revisa la clave, la sesión y el espacio libre en la TV.' }
        Write-Host 'Surco se instaló. Abriendo la aplicación...'
        & $cli.launch --device $device $appId
        if ($LASTEXITCODE -ne 0) { throw 'Surco se instaló, pero no se abrió. Ábrelo desde Inicio en la TV.' }
        Write-Host 'Listo. Ya puedes desactivar Key Server. Mantén activo Dev Mode Status.'
    }
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Yellow
    $result = 1
} finally {
    $env:APPDATA = $oldAppData
    $env:HOME = $oldHome
    $env:PATH = $oldPath
    Pop-Location
    if ($session) {
        try {
            $target = Get-Item -LiteralPath $session.FullName -Force
            if ($target.Parent.FullName.TrimEnd('\') -ne $tempRoot.TrimEnd('\') -or
                $target.Name -ne $sessionName -or ($target.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                throw 'Directorio temporal inesperado.'
            }
            Remove-Item -LiteralPath $target.FullName -Recurse -Force
        } catch {
            Write-Warning "Revisa y elimina la carpeta temporal de la CLI. Puede contener claves de la TV en $($session.FullName)"
            $result = 1
        }
    }
}
exit $result
