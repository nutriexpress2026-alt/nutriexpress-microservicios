@echo off
rem Enciende las VMs del laboratorio usando los procesadores rapidos de la PC:
rem
rem   .\encender-vms
rem
rem Por que: herramientas\vm\encender.ps1
chcp 65001 > nul
where /q pwsh
if %errorlevel%==0 (
  pwsh -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0herramientas\vm\encender.ps1" %*
) else (
  powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0herramientas\vm\encender.ps1" %*
)
exit /b %errorlevel%
