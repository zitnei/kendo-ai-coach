"""試合動画1本を解析し、追跡ロジック検証用の検出結果（det_match.pkl）を書き出す。

try_track.py はこのファイルを読んで、追跡ロジックだけを高速に試す。
"""
import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.dirname(HERE)
sys.path.insert(0, BACKEND)
sys.stdout.reconfigure(encoding='utf-8')

OUT = os.environ.get("KENDO_WORK", r"C:\kendo-temp")
os.makedirs(OUT, exist_ok=True)
os.environ["KENDO_DUMP_DETECTIONS"] = os.path.join(OUT, "det_match.pkl")

import main as M

video = sys.argv[1] if len(sys.argv) > 1 else None
if not video:
    sys.path.insert(0, os.path.join(BACKEND, "shinai"))
    import paths
    vids = paths.videos()
    if not vids:
        print("動画が見つかりません（KENDO_VIDEOS を確認）")
        sys.exit(1)
    video = vids[0]

print("使う動画:", video)
result = M._process_video(video, fps=10, max_seconds=300, tgts=[], tier=M.resolve_tier(""), want_debug=False)
print("解析済みフレーム数:", result.get("sampled_frames"))
print("書き出し先:", os.environ["KENDO_DUMP_DETECTIONS"])
