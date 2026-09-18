@echo off
chcp 65001 > nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0set_ai_key.ps1" %*
echo.
pause
