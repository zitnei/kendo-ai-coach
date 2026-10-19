@echo off
chcp 65001 >nul
cd /d "%~dp0"
if "%KENDO_WORK%"=="" set KENDO_WORK=C:\kendo-temp
if "%KENDO_VIDEOS%"=="" if exist "%USERPROFILE%\Desktop\kendo-videos" set KENDO_VIDEOS=%USERPROFILE%\Desktop\kendo-videos
py -3 prepare_fix.py %*
pause
