@echo off
rem Saca una version nueva de AlphaStudio (por defecto sube el parche), la compila, la instala y la publica en app-versions.
rem   build-release.bat            0.5.0 a 0.5.1
rem   build-release.bat --minor    0.5.0 a 0.6.0
rem   build-release.bat --misma    recompila la misma version sin publicar
cd /d "%~dp0"
node scripts\release.mjs %*
pause
