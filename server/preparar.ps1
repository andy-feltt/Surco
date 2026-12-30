$ErrorActionPreference = 'Stop'
$dest = Join-Path $PSScriptRoot '..\Servidor\runtime'
New-Item -ItemType Directory -Path $dest -Force | Out-Null

function Save-CheckedRuntime([string]$Url, [string]$Name, [string]$Sha256) {
    $out = Join-Path $dest $Name
    $temp = $out + '.part'
    Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $temp
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $temp).Hash -ne $Sha256) {
        throw "Hash inesperado para $Name."
    }
    Move-Item -LiteralPath $temp -Destination $out -Force
}

Save-CheckedRuntime 'https://github.com/quickjs-ng/quickjs/releases/download/v0.19.0/qjs-windows-x86_64.exe' 'qjs.exe' 'b1315b129faab4fd7fa466946289f33446917476e86cbb5ad523124318e6628c'
Invoke-WebRequest -UseBasicParsing 'https://raw.githubusercontent.com/quickjs-ng/quickjs/v0.19.0/LICENSE' -OutFile (Join-Path $dest 'LICENSE-QuickJS.txt')
Save-CheckedRuntime 'https://files.pythonhosted.org/packages/96/5b/283da7401a1450e3da44781dc95c6877ffb66769094e4cccf2a3f5443a66/yt_dlp_ejs-0.9.0-py3-none-any.whl' 'ejs.zip' '26645e3c6ef8cf9fe1ecd99fbbc56c4e2571ee00d0e405bf042b8ceeed55659b'
Expand-Archive -LiteralPath (Join-Path $dest 'ejs.zip') -DestinationPath $dest -Force
Remove-Item -LiteralPath (Join-Path $dest 'ejs.zip')
