@echo off
chcp 65001 >nul
cd /d "%~dp0"
if "%KENDO_WORK%"=="" set KENDO_WORK=C:\kendo-temp
py -3 learn_tracking.py %*
pause
