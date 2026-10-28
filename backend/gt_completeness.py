"""Pure ground-truth completeness rules mirrored by frontend/src/lib/labeling.ts."""

def _merge(spans):
    out = []
    for a, b in sorted((round(float(a), 2), round(float(b), 2)) for a, b in spans if float(b) > float(a)):
        if out and a <= out[-1][1] + .05:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def _time(value):
    seconds = max(0, round(value))
    return f"{seconds // 60}:{seconds % 60:02d}"


def check_complete(label):
    missing = []
    if label.get("kind") == "positions":
        items = label.get("items") or {}
        targets = [f"{float(t):.3f}" for t in label.get("worklist", [])] or list(items)
        counts = {"p1": 0, "p2": 0, "maai": 0, "center": 0}
        for key in targets:
            item = items.get(key, items.get(str(float(key)), {})) or {}
            for who in ("p1", "p2"):
                person = item.get(who) or {}
                if not person.get("status") or (person.get("status") == "visible" and not person.get("box")):
                    counts[who] += 1
            counts["maai"] += not bool(item.get("maai"))
            counts["center"] += not bool(item.get("center"))
        if counts["p1"]: missing.append(f'{counts["p1"]}コマで①が未入力')
        if counts["p2"]: missing.append(f'{counts["p2"]}コマで②が未入力')
        if counts["maai"]: missing.append(f'間合が未入力 {counts["maai"]}コマ')
        if counts["center"]: missing.append(f'中心が未入力 {counts["center"]}コマ')
        if not label.get("anchors"): missing.append("本人確認の基準が未設定")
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
        if label.get("partial"): missing.append("途中データの印が付いています")
    return {"complete": not missing, "missing": missing}
