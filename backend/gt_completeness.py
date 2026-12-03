"""Pure ground-truth completeness rules mirrored by frontend/src/lib/labeling.ts."""

COVER_GAP = 5.0  # 位置の印がこれより長く空いていたら「付いていない区間」


def _merge(spans):
    out = []
    for a, b in sorted((round(float(a), 2), round(float(b), 2)) for a, b in spans if float(b) > float(a)):
        if out and a <= out[-1][1] + .05:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def _time(value):
    seconds = max(0, int(float(value) + 0.5))  # JS の Math.round と同じ丸め
    return f"{seconds // 60}:{seconds % 60:02d}"


def check_complete(label):
    missing, notes = [], []
    if label.get("kind") == "positions":
        items = label.get("items") or {}
        targets = [f"{float(t):.3f}" for t in label.get("worklist", [])] or list(items)
        counts = {"p1": 0, "p2": 0, "maai": 0, "center": 0, "ai_suggested": 0}
        for key in targets:
            item = items.get(key, items.get(str(float(key)), {})) or {}
            for who in ("p1", "p2"):
                person = item.get(who) or {}
                if not person.get("status") or (person.get("status") == "visible" and not person.get("box")):
                    counts[who] += 1
            counts["maai"] += not bool(item.get("maai"))
            counts["center"] += not bool(item.get("center"))
            counts["ai_suggested"] += any((item.get(who) or {}).get("ai") == "suggested" for who in ("p1", "p2")) or item.get("maai_ai") == "suggested"
        if counts["p1"]: missing.append(f'{counts["p1"]}コマで①が未入力')
        if counts["p2"]: missing.append(f'{counts["p2"]}コマで②が未入力')
        if counts["ai_suggested"]: missing.append(f'AIの案が未確認 {counts["ai_suggested"]}場面')
        if not label.get("worklist"):
            # 古い道具のファイルはコマの一覧が無いので、動画の最初から最後まで付いているかを見る
            duration = float((label.get("manifest") or {}).get("duration") or 0)
            times = sorted(float(t) for t in items)
            if duration > 0 and times:
                edges = [0.0] + times + [duration]
                for a, b in zip(edges, edges[1:]):
                    if b - a > COVER_GAP: missing.append(f"付いていない区間 {_time(a)}〜{_time(b)}")
            elif not times:
                missing.append("選手の位置が1コマもありません")
        # 間合・中心・本人確認の基準は無くても追跡の正解には使える（あると良いもの）
        if counts["maai"]: notes.append(f'間合が未入力 {counts["maai"]}コマ')
        if counts["center"]: notes.append(f'中心が未入力 {counts["center"]}コマ')
        if not label.get("anchors"): notes.append("本人確認の基準が未設定")
    elif label.get("kind") == "strikes":
        duration = float((label.get("manifest") or {}).get("duration") or label.get("duration") or 0)
        spans = [[max(0, a), min(duration, b)] for a, b in _merge(label.get("reviewed") or [])]
        if duration > 0:
            cursor = 0
            for a, b in spans:
                if a - cursor > .5: missing.append(f"見ていない区間 {_time(cursor)}〜{_time(a)}")
                cursor = max(cursor, b)
            if duration - cursor > .5: missing.append(f"見ていない区間 {_time(cursor)}〜{_time(duration)}")
        elif not spans:
            missing.append("見た区間が未入力")
        count = sum(m.get("attacker") not in ("p1", "p2", "unsure") and m.get("side") not in ("L", "R") for m in label.get("marks", []))
        if count: missing.append(f"打った選手が未選択 {count}件")
        ai_detail = sum((m or {}).get("detail_ai") == "suggested" for m in label.get("marks", []))
        if ai_detail: missing.append(f"AIが入れた中身が未確認 {ai_detail}本")
        if label.get("partial"): missing.append("途中データの印が付いています")
    elif label.get("kind") == "shinai":
        # 竹刀の先: 選んだコマの選手ごとに、押したか「見えない」を選んだか（frontend の checkComplete と同じ）
        targets = label.get("targets") if isinstance(label.get("targets"), list) else []
        items = label.get("items") or {}
        left = sum(1 for tg in targets for p in ((tg or {}).get("players") or [])
                   if not items.get(f"{float(tg.get('t', 0)):.3f}_{p}"))
        if not targets: missing.append("印を付けるコマがありません")
        if left: missing.append(f"竹刀の先が未入力 {left}件")
        if label.get("partial"): missing.append("途中データの印が付いています")
    elif label.get("kind") == "people":
        # 審判・観客: 選んだコマを全部確かめたか（囲む人がいなくても「確かめた」になる。frontend の checkComplete と同じ）
        targets = label.get("targets") if isinstance(label.get("targets"), list) else []
        items = label.get("items") or {}
        left = sum(1 for t in targets if not items.get(f"{float(t):.3f}"))
        if not targets: missing.append("印を付けるコマがありません")
        if left: missing.append(f"審判・観客が未確認 {left}コマ")
        if label.get("partial"): missing.append("途中データの印が付いています")
    elif label.get("kind") == "men":
        # 面: 選んだコマを全部確かめたか（frontend の checkComplete と同じ）
        targets = label.get("targets") if isinstance(label.get("targets"), list) else []
        items = label.get("items") or {}
        left = sum(1 for t in targets if not items.get(f"{float(t):.3f}"))
        if not targets: missing.append("印を付けるコマがありません")
        if left: missing.append(f"面が未確認 {left}コマ")
        if label.get("partial"): missing.append("途中データの印が付いています")
    elif label.get("kind") == "waza":
        # 技（動画1本＝技1つ）: 技の名前が入っていれば完成
        if not str(label.get("waza") or "").strip(): missing.append("技の名前がありません")
    return {"complete": not missing, "missing": missing, "notes": notes}
