# -*- coding: utf-8 -*-
"""Gemini で本当にコメントが出せるか、その場で試す（テスト用・本番には影響しません）。

やること:
  1. APIキーを聞く（画面に入力する。どこにも保存しません）
  2. 本番と同じ指示文・同じ形の事実を Gemini に渡す
  3. 返ってきた文章を、本番と同じ検査にかける
  4. かかった時間・採用された文章・弾かれた文章を表示する

使い方: 「Geminiを試す.bat」をダブルクリック
"""
import io
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# 本番と同じ形の、見本の検査結果（中学2年男子の例）
FACTS = {
    "選手": "山田 太郎",
    "心": {
        "検査": "心理的競技能力診断検査（52問）", "満点": 100,
        "因子": [{"因子": "競技意欲", "点": 81}, {"因子": "精神の安定・集中", "点": 44},
                 {"因子": "自信", "点": 58}, {"因子": "作戦能力", "点": 63},
                 {"因子": "協調性", "点": 72}],
        "いちばん高い因子": {"因子": "競技意欲", "点": 81},
        "いちばん低い因子": {"因子": "精神の安定・集中", "点": 44},
        "いちばん低い項目": {"項目": "自己コントロール力", "点": 38},
    },
    "技": "未入力（骨格分析の点数なし）",
    "体": {
        "検査": "文部科学省 新体力テスト（12〜19歳）", "年齢": 14, "性別": "男子",
        "合計点": 48, "満点": 80, "総合評価": "B",
        "項目": [
            {"項目": "握力", "記録": "32kg", "得点": 6, "全国平均": "29.7kg", "平均と比べて": "平均より上"},
            {"項目": "上体起こし", "記録": "28回", "得点": 8, "全国平均": "26.3回", "平均と比べて": "平均より上"},
            {"項目": "長座体前屈", "記録": "41cm", "得点": 5, "全国平均": "46.1cm", "平均と比べて": "平均より下"},
            {"項目": "反復横とび", "記録": "55点", "得点": 7, "全国平均": "52.4点", "平均と比べて": "平均より上"},
            {"項目": "50m走", "記録": "7.6秒", "得点": 7, "全国平均": "7.7秒", "平均と比べて": "平均くらい"},
        ],
        "全国平均との比較": {"学年": "中学2年", "全国平均の合計点": 41.7, "比べて": "平均より上",
                            "およその上位パーセント": 27},
    },
    "総合": {"点": 62, "内訳": [{"分野": "心", "点": 63}, {"分野": "技", "点": None},
                                {"分野": "体", "点": 60}], "未入力の分野": ["技"]},
}

LABEL = {"mental": "心（メンタル）", "technique": "技（骨格）", "fitness": "体（体力）", "overall": "総合"}


def probe(key: str):
    """キーが使えるか確かめ、使えるモデル名を1つ返す。だめなら None（理由を表示する）。"""
    import urllib.error
    import urllib.request

    req = urllib.request.Request(
        "https://generativelanguage.googleapis.com/v1beta/models",
        headers={"x-goog-api-key": key},
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            data = json.loads(res.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")
        print(f"\nX キーが使えませんでした（HTTP {e.code}）")
        print("  Google からの返事:")
        try:
            msg = json.loads(detail).get("error", {})
            print(f"    {msg.get('status', '')}: {msg.get('message', '')}")
        except Exception:
            print("    " + detail[:600])
        if e.code in (401, 403):
            print("\n  → このキーでは Gemini API が使えません。考えられること:")
            print("     ・キーを作ったプロジェクトで Generative Language API が有効になっていない")
            print("     ・キーに制限（IPやアプリの限定）がかかっている")
            print("     ・そもそも Gemini API 用のキーではない")
            print("     AI Studio の https://aistudio.google.com/apikey で")
            print("     新しいキーを作り直すと直ることが多いです。")
        return None
    except Exception as e:
        print(f"\nX 通信できませんでした（{type(e).__name__}）")
        return None

    names = [m["name"].replace("models/", "") for m in data.get("models", [])
             if "generateContent" in m.get("supportedGenerationMethods", [])]
    print(f"OK  キーは使えます。使えるモデル {len(names)}種類")
    for pick in ("gemini-2.5-flash", "gemini-2.0-flash", "gemini-flash-latest"):
        if pick in names:
            return pick
    flash = [n for n in names if "flash" in n]
    if flash:
        return flash[0]
    if names:
        return names[0]
    print("X このキーでは文章を作れるモデルがありません")
    return None


def main() -> int:
    print("=" * 62)
    print(" Gemini でAIコメントが出せるか試します（本番には影響しません）")
    print("=" * 62)

    key = os.environ.get("KENDO_LLM_KEY", "").strip()
    if not key:
        print("\nAPIキーを取る場所:  https://aistudio.google.com/apikey")
        print("（無料・カード登録なし。AIza… で始まる文字列です）\n")
        key = input("APIキーを貼り付けて Enter: ").strip()
    if not key:
        print("\nキーが入力されませんでした。終わります。")
        return 1

    print(f"\n受け取ったキー: {key[:6]}…{key[-4:]}（{len(key)}文字）")

    # まずキーが通るかだけ確かめる。だめなら Google の返事をそのまま出す
    model = probe(key)
    if model is None:
        return 1

    # ここで初めて設定を読み込ませる（llm_comment は読み込み時に環境変数を見るため）
    os.environ["KENDO_LLM_PROVIDERS"] = "gemini"
    os.environ["KENDO_LLM_KEY"] = key
    os.environ["KENDO_LLM_MODEL_GEMINI"] = model
    import llm_comment as L

    print(f"\n使うAI: gemini / モデル: {L.model_for('gemini')}")
    print("Gemini に聞いています…（ふつう数秒）\n")

    result = L.generate(FACTS)

    print("-" * 62)
    for t in result["tried"]:
        if t.get("error"):
            print(f"   {t['provider']}: {t['error']}")
        elif not t.get("採用"):
            print(f"   {t['provider']}: 返事は来たが使える文章が0件 {t.get('不採用') or '（文章が途中で切れた可能性）'}")
    if result["error"]:
        print("X うまくいきませんでした:", result["error"])
        print("\n  よくある原因:")
        print("   ・キーの貼り間違い（前後に空白が入っている等）")
        print("   ・HTTP 400 / 401 → キーが正しくない（貼り直してください）")
        print("   ・HTTP 429 → 1日の上限に達している（時間をおく）")
        print("   ・HTTP 403 → そのキーで Gemini API が有効になっていない")
        return 1

    print(f"OK  {result['seconds']}秒で返ってきました（使ったAI: {result['provider']}）")
    print(f"    4項目のうち {len(result['comments'])}項目が検査を通りました")

    for key_name in L.SECTIONS:
        print("\n" + "-" * 62)
        if key_name in result["comments"]:
            print(f"【{LABEL[key_name]}】 採用")
            print(result["comments"][key_name])
        else:
            why = result["rejected"].get(key_name, "文章が返ってきませんでした")
            print(f"【{LABEL[key_name]}】 不採用 ← {why}")
            print("  （この場合、画面にはこれまでどおりの決まった文章が出ます）")

    print("\n" + "=" * 62)
    print("※ 入力したキーはどこにも保存していません。")
    print("  本番で使うときは、VPSの /etc/kendo-backend.env に書きます。")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\n中止しました。")
