# 回帰テスト: 奥で稽古している防具の人を選手にしていた動画（2026-12-07）

- `frame_00.jpg` ほか: 分析画面の動画（640x360, 4.2秒）の 0.0 / 1.4 / 2.8 / 4.1 秒のコマ
- `gt.json`: 正解（p1 = 手前の左の選手、p2 = 右の選手。正規化 xyxy）
- `detections.json`: `backend/tools/make_select_fixture.py` で作った検出結果（Ultralytics yolo11m-pose。本番の YOLOX＋RTMPose とは枠が少し違う）

テスト（`tests/test_player_select.py` の `RegressBackgroundKendoka`）は、4枚の検出結果を 10fps の列に直線でつなぎ、
奥の人は最初の1秒は検出されず、以降も3コマに1コマ見落とす（本番でも信頼度が低い人）として使う。
