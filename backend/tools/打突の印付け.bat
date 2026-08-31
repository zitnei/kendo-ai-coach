@echo off
chcp 65001 >nul
cd /d "%~dp0"
if "%KENDO_WORK%"=="" set KENDO_WORK=C:\kendo-temp
rem 動画フォルダ: 指定が無ければ Desktop\kendo-videos があればそれ、無ければ paths.py の既定（Desktop\剣道動画）
if "%KENDO_VIDEOS%"=="" if exist "%USERPROFILE%\Desktop\kendo-videos" set KENDO_VIDEOS=%USERPROFILE%\Desktop\kendo-videos
py -3 label_strikes.py %*
pause
