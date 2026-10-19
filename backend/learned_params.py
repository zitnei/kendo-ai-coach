"""人が直した骨格から覚えた「選手の選び方・追いかけ方」の数値を、tracking.py / stabilize.py に当てる。

tools/learn_tracking.py が backend/tracking_params.json を作る。
ファイルが無ければ何もしない（今までどおりの数値で動く）。
新しくアップロードされた動画の骨格分析も、このファイルの数値で動く。
"""
import json
import os

PARAMS_PATH = os.environ.get("KENDO_TRACKING_PARAMS") or os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "tracking_params.json")


def load():
    try:
        with open(PARAMS_PATH, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def apply(module_globals, section):
    """section（"tracking" / "stabilize"）の数値で、モジュールの定数を上書きする。
    すでにある定数で、型が合うものだけ（打ち間違いで別の名前を作らないように）。"""
    vals = (load() or {}).get(section) or {}
    used = {}
    for k, v in vals.items():
        old = module_globals.get(k)
        if old is None or isinstance(old, str) or not k.isupper():
            continue
        if isinstance(old, tuple):
            if not isinstance(v, (list, tuple)) or len(v) != len(old):
                continue
            v = tuple(float(x) for x in v)
        elif isinstance(old, bool) or not isinstance(v, (int, float)):
            continue
        elif isinstance(old, int):
            v = int(round(v))
        else:
            v = float(v)
        module_globals[k] = v
        used[k] = v
    return used
