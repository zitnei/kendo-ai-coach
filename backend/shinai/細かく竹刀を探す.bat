@echo off
chcp 65001 > nul
cd /d "%~dp0"
echo 打った瞬間だけ細かく見て、竹刀の先を探す（印で採点・失敗の理由も出す）
py -3 fine_tip.py eval --images 16
echo.
echo 続けて、失敗を減らす数字を自動で試します（数分〜十数分）
py -3 fine_tip.py tune
pause
