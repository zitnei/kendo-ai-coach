@echo off
rem 試し用（本番には入れない）: 動画をこのファイルにドラッグすると、
rem   1. 自分（と、相手の同意があれば相手）をクリックで選ぶ（pick_players.py）
rem   2. 本番のサーバーと同じ処理で骨格を作る（pick_self_analyze.py）
rem   3. 骨格を重ねた確認用の動画を作って開く（render_video.py）
chcp 65001 >nul
cd /d "%~dp0"
if "%KENDO_WORK%"=="" set KENDO_WORK=C:\kendo-temp
if "%~1"=="" (
  echo 動画ファイルを、この「自分を選んで骨格.bat」の上にドラッグしてください。
  pause
  exit /b
)
echo.
echo == 1/3 自分を選ぶ: 2人が立って構えている場面で止めて、自分をクリックして Enter
echo          （相手の同意があるときだけ、続けて相手もクリックして Enter）
py -3 pick_players.py "%~1"
if errorlevel 1 goto :end
if not exist "%KENDO_WORK%\targets\%~n1.json" (
  echo 選手が保存されなかったので終わります。
  goto :end
)
echo.
echo == 2/3 本番と同じ処理で骨格を作る（1分の動画で数分）
py -3 pick_self_analyze.py "%~1"
if errorlevel 1 goto :end
echo.
echo == 3/3 骨格を重ねた確認用の動画を作る（緑=自分）
py -3 render_video.py "%KENDO_WORK%\frames\%~n1_選択.json" "%~1" "%KENDO_WORK%\render\%~n1_自分.mp4"
if errorlevel 1 goto :end
echo.
echo できました: %KENDO_WORK%\render\%~n1_自分.mp4
start "" "%KENDO_WORK%\render\%~n1_自分.mp4"
:end
pause
