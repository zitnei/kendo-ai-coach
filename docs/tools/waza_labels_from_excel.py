import json, hashlib, os, subprocess, sys
sys.stdout.reconfigure(encoding="utf-8")
src = r"C:\Users\DX16B\Desktop\剣道技\剣道技正解データ覚えさせる"
out = r"C:\kendo-temp\waza_gt\labels"
# 本人と確かめた技（Excel の列B）。part=打った部位, type=打ち方
L = {
 "28E7F1D4": ("面抜き胴", "do", "nuki"),
 "2D34B331": ("打突なし", "none", "none"),
 "3577369B": ("面返し胴", "do", "kaeshi"),
 "3BBBEE14": ("胴（正胴）", "do", "ippon"),
 "46D9B38F": ("小手抜き面", "men", "nuki"),
 "5C62C157": ("引き小手", "kote", "hiki"),
 "68FED43E": ("正面打ち", "men", "ippon"),
 "7D5196D0": ("基本技稽古法", "mixed", "mixed"),
 "9E278DBE": ("引き面", "men", "hiki"),
 "A0108610": ("引き面", "men", "hiki"),
 "A94A640C": ("小手返し面", "men", "kaeshi"),
 "B64650EC": ("相面", "men", "aimen"),
 "CFC3EF1D": ("小手すり上げ面", "men", "suriage"),
 "D681FB0A": ("引き胴", "do", "hiki"),
}
rows = []
for fn in sorted(os.listdir(src)):
    k = fn[:8]
    if k not in L: continue
    p = os.path.join(src, fn)
    b = open(p, "rb").read()
    pr = json.loads(subprocess.run(["ffprobe","-v","error","-select_streams","v:0","-show_entries","stream=width,height:format=duration","-of","json",p],capture_output=True,text=True).stdout)
    w, h = pr["streams"][0]["width"], pr["streams"][0]["height"]; dur = float(pr["format"]["duration"])
    waza, part, typ = L[k]
    lab = {"kind": "waza", "version": 1, "video_name": fn, "labeler": "本人に確認（2026-11-19）",
           "waza": waza, "part": part, "type": typ, "train": typ not in ("mixed",) and part != "mixed",
           "note": "本人と確かめて Excel（技の判定一覧_確認用.xlsx）に記入したもの",
           "manifest": {"sha256": hashlib.sha256(b).hexdigest(), "bytes": len(b), "duration": round(dur,3), "width": w, "height": h,
                        "time_base": "browser_currentTime_sec", "fps_source": "unknown", "avg_fps": None}}
    json.dump(lab, open(os.path.join(out, fn.rsplit(".",1)[0] + "_技.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    rows.append((fn, waza, part, typ, lab["train"]))
for r in rows: print(*r)
print("件数", len(rows))