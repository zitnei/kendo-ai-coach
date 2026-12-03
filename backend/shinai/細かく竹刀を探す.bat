@echo off
chcp 65001 > nul
cd /d "%~dp0"
echo 打った瞬間だけ細かく見て、竹刀の先を探す（印で採点）
py -3 fine_tip.py eval --images 16
pause
