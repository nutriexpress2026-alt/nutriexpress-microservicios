@echo off
rem Sube los cambios a GitHub y los instala en la PC, en la VM y en el VPS:
rem
rem   .\publicar "HU-28: que cambio"
rem
rem Guia: herramientas\PUBLICAR.md
chcp 65001 > nul
where /q pwsh
if %errorlevel%==0 (
  pwsh -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0herramientas\publicar.ps1" %*
) else (
  powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0herramientas\publicar.ps1" %*
)
exit /b %errorlevel%
