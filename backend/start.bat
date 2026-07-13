@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Starting Kendo pose backend on http://127.0.0.1:8000 ...
echo (Close this window to stop the server)
py -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
pause
