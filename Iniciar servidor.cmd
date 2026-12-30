@echo off
setlocal
chcp 65001 >nul
title Surco - Servidor de musica
pushd "%~dp0Servidor" || goto :missing
if not exist "SurcoServidor.exe" goto :missing
"SurcoServidor.exe"
if errorlevel 1 (
  echo.
  echo Consulta server\README.md para revisar los requisitos de la PC.
  pause
)
popd
exit /b
:missing
echo Falta Servidor\SurcoServidor.exe. Extrae la carpeta completa antes de ejecutar.
pause
exit /b 1
