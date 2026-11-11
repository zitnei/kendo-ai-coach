@echo off
rem 試し用（本番には入れない）: 動画をこのファイルにドラッグすると、
rem   1. 選手①②をクリックで選ぶ（pick_players.py）
rem   2. 選んだ2人だけを追って骨格を作り直す（analyze_videos.py --targets --size）
rem   3. 骨格を重ねた確認用の動画を作って開く（render_video.py）
rem まで続けて行う。結果は %KENDO_WORK%\frames と %KENDO_WORK%\render に残る。
chcp 65001 >nul
cd /d "%~dp0"
if "%KENDO_WORK%"=="" set KENDO_WORK=C:\kendo-temp
if "%~1"=="" (
  echo 動画ファイルを、この「選手を選んで分析.bat」の上にドラッグしてください。
  pause
  exit /b
)
echo.
echo == 1/3 選手を選ぶ: 選手① → 選手② の順に、体の中心あたりをクリックして Enter
py -3 pick_players.py "%~1"
if errorlevel 1 goto :end
if not exist "%KENDO_WORK%\targets\%~n1.json" (
  echo 選手が保存されなかったので終わります。
  goto :end
)
echo.
echo == 2/3 選んだ2人だけを追って骨格を作り直す（1分の動画で数分）
py -3 analyze_videos.py --targets --size "%~1"
if errorlevel 1 goto :end
echo.
echo == 3/3 骨格を重ねた確認用の動画を作る
py -3 render_video.py "%KENDO_WORK%\frames\%~n1.json" "%~1" "%KENDO_WORK%\render\%~n1_選手指定.mp4"
if errorlevel 1 goto :end
echo.
echo できました: %KENDO_WORK%\render\%~n1_選手指定.mp4
start "" "%KENDO_WORK%\render\%~n1_選手指定.mp4"
:end
pause
