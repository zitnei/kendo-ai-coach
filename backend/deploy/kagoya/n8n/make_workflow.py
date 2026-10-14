# -*- coding: utf-8 -*-
"""n8n のワークフロー（AIコメント: 体 → 技 → 心 → 総合）を作る。

  py make_workflow.py  →  kendo-comment.workflow.json ができる
  VPS に入れるのは「n8nに流れを入れる.bat」が行う。

作りの考え方:
  ・n8n の各箱は、骨格サーバーの /ai/section を呼ぶだけ。キーは n8n に置かない
  ・事実だけを使う決まり・作り話の検査・他のAIへの切り替えは、サーバー側で必ず通る
  ・n8n の画面で直すのは「指示文（ここを直す）」の箱だけでよい
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
WEBHOOK = "受付（アプリから）"
PROMPTS = "指示文（ここを直す）"
SECTION_API = "http://127.0.0.1:8000/ai/section"
INTAKE_API = "http://127.0.0.1:8000/intake"
ALLOWED_ORIGINS = "https://kendo-ai-coach.vercel.app,https://ai-coach.saishikan.com,https://ai-coack.saishikan.com,http://localhost:5173,http://127.0.0.1:5173"

# 最初の指示文（あとで n8n の画面から直せる）
DEFAULT_PROMPTS = {
    "体の指示": "新体力テストの結果について書く。全国平均と比べて上の項目をほめ、下の項目を1つ選んで伸ばし方を書く。"
                "剣道の動き（踏み込み・打突・足さばき・竹刀の操作）との関わりを1つ入れる。",
    "技の指示": "動画の骨格分析について、次の両方を読んで書く。"
                "(1) 八段のお手本との比較（一致度と差の大きいところ）と古文書の教え。"
                "(2) 試合分析（打突の回数・技の種類・仕掛け技/応じ技/引き技・打突の好機・五つの力・四つの争い）。"
                "高い項目や良かったところを1つほめ、八段のお手本との差か低い項目を1つ選んで、"
                "古文書の教えを今の稽古でどう生かすかと合わせて、次の稽古で意識することを1つ書く。"
                "試合分析は動画からの推定なので「推定では」「目安として」と書き、断定しない。"
                "事実に「なし」とある項目には触れない。",
    "心の指示": "心の自己チェック（52問・6領域）の結果について書く。いちばん高い領域をほめ、"
                "いちばん低い領域について、試合や稽古で使える工夫を1つ具体的に書く。"
                "「領域」という言葉を使い、市販の検査の名前は書かない。"
                "全国平均や合格の基準は無いので、他の人と比べる書き方をしない。",
    "総合の指示": "心・技・体をまとめて書く。まず、いちばん良いところをほめる。"
                  "次に、事実の「総合」の内訳で点がいちばん低い分野（未入力は除く）を伸ばすところとして選び、"
                  "次の稽古で何をするかを1つだけ具体的に書く。平均より上の分野を「伸ばすところ」にしない。",
}

# 各分野: (箱の名前, section, 指示文の名前, 事実のキー)
SECTIONS = [
    ("体のAIコメント", "fitness", "体の指示", "体"),
    ("技のAIコメント", "technique", "技の指示", "技"),
    ("心のAIコメント", "mental", "心の指示", "心"),
]


def facts_of(key: str) -> str:
    return f"$('{WEBHOOK}').first().json.body.facts['{key}']"


def client_ip() -> str:
    return f"($('{WEBHOOK}').first().json.headers['x-forwarded-for'] || '')"


def http_node(name: str, body_expr: str, x: int, y: int) -> dict:
    return {
        "parameters": {
            "method": "POST",
            "url": SECTION_API,
            "sendBody": True,
            "specifyBody": "json",
            "jsonBody": "={{ JSON.stringify(" + body_expr + ") }}",
            "options": {"timeout": 120000},
        },
        "name": name,
        "type": "n8n-nodes-base.httpRequest",
        "typeVersion": 4.2,
        "position": [x, y],
        # 1つの箱が失敗しても流れは止めない（その分野はアプリの決まった文章になる）
        "onError": "continueRegularOutput",
    }


def build() -> dict:
    nodes = []

    nodes.append({
        "parameters": {
            "httpMethod": "POST",
            "path": "kendo-comment",
            "responseMode": "responseNode",
            "options": {"allowedOrigins": ALLOWED_ORIGINS},
        },
        "name": WEBHOOK,
        "type": "n8n-nodes-base.webhook",
        "typeVersion": 2,
        "position": [0, 300],
        "webhookId": "b3b0c8f2-7c1e-4a51-9d4a-6f2f7c1a0e01",
    })

    nodes.append({
        "parameters": {
            "mode": "manual",
            "assignments": {"assignments": [
                {"id": f"p{i}", "name": k, "value": v, "type": "string"}
                for i, (k, v) in enumerate(DEFAULT_PROMPTS.items())
            ]},
            "options": {},
        },
        "name": PROMPTS,
        "type": "n8n-nodes-base.set",
        "typeVersion": 3.4,
        "position": [240, 300],
    })

    x = 480
    for name, section, prompt_key, fact_key in SECTIONS:
        body = ("{ section: '" + section + "', "
                "instruction: $('" + PROMPTS + "').first().json['" + prompt_key + "'], "
                "facts: { 選手: " + facts_of("選手") + ", " + fact_key + ": " + facts_of(fact_key) + " }, "
                "client: " + client_ip() + " }")
        nodes.append(http_node(name, body, x, 300))
        x += 240

    # 総合は、全部の事実と、ここまでに書けた3つのコメントを読んで書く
    done = ", ".join(
        f"{fk}: ($('{n}').first().json.ok ? $('{n}').first().json.text : null)"
        for n, _, _, fk in SECTIONS)
    overall_body = ("{ section: 'overall', "
                    "instruction: $('" + PROMPTS + "').first().json['総合の指示'], "
                    "facts: Object.assign({}, $('" + WEBHOOK + "').first().json.body.facts, "
                    "{ 各分野のコメント: { " + done + " } }), "
                    "client: " + client_ip() + " }")
    nodes.append(http_node("総合のAIコメント", overall_body, x, 300))
    x += 240

    pairs = [(n, s) for n, s, _, _ in SECTIONS] + [("総合のAIコメント", "overall")]
    comments = ", ".join(
        f"{s}: ($('{n}').first().json.ok ? $('{n}').first().json.text : null)" for n, s in pairs)
    by = ", ".join(f"{s}: ($('{n}').first().json.by || null)" for n, s in pairs)
    rejected = ", ".join(
        f"{s}: ($('{n}').first().json.rejected || $('{n}').first().json.error || null)" for n, s in pairs)
    nodes.append({
        "parameters": {
            "respondWith": "json",
            "responseBody": "={{ JSON.stringify({ ok: true, via: 'n8n', "
                            "comments: { " + comments + " }, by: { " + by + " }, rejected: { " + rejected + " } }) }}",
            "options": {},
        },
        "name": "アプリに返す",
        "type": "n8n-nodes-base.respondToWebhook",
        "typeVersion": 1.1,
        "position": [x, 300],
    })

    nodes.append({
        "parameters": {
            "content": "## 剣道AIコーチ AIコメントの流れ\n\n"
                       "アプリから検査結果（事実）が届く → 体 → 技 → 心 → 総合 の順にAIが書く → アプリに返す\n\n"
                       "### 直してよいのは「指示文（ここを直す）」だけ\n"
                       "・各分野で何を書いてほしいかを、日本語で書き換えられます\n"
                       "・「事実だけを使う」「作り話の検査」「AIの切り替え」はサーバー側で必ず通るので、"
                       "指示文をどう直しても、嘘の数字や順位は画面に出ません\n"
                       "・技が未入力のときは、AIを呼ばずに決まった1文になります（回数を使わない）\n\n"
                       "### 止まっても大丈夫\n"
                       "この流れが止まっても、アプリは別の仕組み（1回で4つ）→ 決まった文章 の順に自動で切り替わります。",
            "height": 380,
            "width": 520,
            "color": 4,
        },
        "name": "説明（読むだけ）",
        "type": "n8n-nodes-base.stickyNote",
        "typeVersion": 1,
        "position": [0, -140],
    })

    order = [WEBHOOK, PROMPTS] + [n for n, _, _, _ in SECTIONS] + ["総合のAIコメント", "アプリに返す"]
    connections = {
        a: {"main": [[{"node": b, "type": "main", "index": 0}]]}
        for a, b in zip(order, order[1:])
    }

    return {
        "id": "KendoAiComment01",
        "name": "剣道AIコーチ AIコメント（体→技→心→総合）",
        "active": True,
        "nodes": nodes,
        "connections": connections,
        "settings": {"executionOrder": "v1", "saveDataSuccessExecution": "none"},
        "pinData": {},
    }


# ---- 2つ目の流れ: GAS（心・体の入力サイト）からの受付 ------------------------------
# GAS は「受付（GASから）」を1回呼ぶだけでよい。n8n が AIコメント → 本体に保存 → 受検コードを返す。
# GAS から届くもの: { kind: "mental" | "fitness", data: {...}, facts: {...} }

GAS_WEBHOOK = "受付（GASから）"


def build_intake() -> dict:
    """GAS 用の流れ。AIコメントの作り方は1つ目の流れと同じ（指示文もここで直せる）。"""
    nodes = []

    nodes.append({
        "parameters": {
            "httpMethod": "POST",
            "path": "kendo-intake",
            "responseMode": "responseNode",
            "options": {},
        },
        "name": GAS_WEBHOOK,
        "type": "n8n-nodes-base.webhook",
        "typeVersion": 2,
        "position": [0, 300],
        "webhookId": "2f0c6a51-9d3e-4f7a-9b2c-1a5d8e3c7b02",
    })

    nodes.append({
        "parameters": {
            "mode": "manual",
            "assignments": {"assignments": [
                {"id": f"g{i}", "name": k, "value": v, "type": "string"}
                for i, (k, v) in enumerate(DEFAULT_PROMPTS.items())
            ]},
            "options": {},
        },
        "name": PROMPTS,
        "type": "n8n-nodes-base.set",
        "typeVersion": 3.4,
        "position": [240, 300],
    })

    def facts(key: str) -> str:
        return f"$('{GAS_WEBHOOK}').first().json.body.facts['{key}']"

    x = 480
    for name, section, prompt_key, fact_key in SECTIONS:
        body = ("{ section: '" + section + "', "
                "instruction: $('" + PROMPTS + "').first().json['" + prompt_key + "'], "
                "facts: { " + fact_key + ": " + facts(fact_key) + " }, "
                "client: 'gas' }")
        nodes.append(http_node(name, body, x, 300))
        x += 240

    done = ", ".join(
        f"{fk}: ($('{n}').first().json.ok ? $('{n}').first().json.text : null)"
        for n, _, _, fk in SECTIONS)
    overall_body = ("{ section: 'overall', "
                    "instruction: $('" + PROMPTS + "').first().json['総合の指示'], "
                    "facts: Object.assign({}, $('" + GAS_WEBHOOK + "').first().json.body.facts, "
                    "{ 各分野のコメント: { " + done + " } }), "
                    "client: 'gas' }")
    nodes.append(http_node("総合のAIコメント", overall_body, x, 300))
    x += 240

    pairs = [(n, s) for n, s, _, _ in SECTIONS] + [("総合のAIコメント", "overall")]
    comments = ", ".join(
        f"{s}: ($('{n}').first().json.ok ? $('{n}').first().json.text : null)" for n, s in pairs)

    # 本体に保存して、受検コードをもらう
    save_body = ("{ kind: $('" + GAS_WEBHOOK + "').first().json.body.kind, "
                 "code: ($('" + GAS_WEBHOOK + "').first().json.body.code || undefined), "
                 "data: $('" + GAS_WEBHOOK + "').first().json.body.data, "
                 "comments: { " + comments + " } }")
    nodes.append({
        "parameters": {
            "method": "POST",
            "url": INTAKE_API,
            "sendBody": True,
            "specifyBody": "json",
            "jsonBody": "={{ JSON.stringify(" + save_body + ") }}",
            "options": {"timeout": 30000},
        },
        "name": "本体に保存",
        "type": "n8n-nodes-base.httpRequest",
        "typeVersion": 4.2,
        "position": [x, 300],
        "onError": "continueRegularOutput",
    })
    x += 240

    nodes.append({
        "parameters": {
            "respondWith": "json",
            "responseBody": "={{ JSON.stringify({ ok: !!$('本体に保存').first().json.ok, "
                            "code: ($('本体に保存').first().json.code || null), "
                            "error: ($('本体に保存').first().json.error || null), "
                            "comments: { " + comments + " } }) }}",
            "options": {},
        },
        "name": "GASに返す",
        "type": "n8n-nodes-base.respondToWebhook",
        "typeVersion": 1.1,
        "position": [x, 300],
    })

    nodes.append({
        "parameters": {
            "content": "## GAS（心・体の入力サイト）からの受付\n\n"
                       "GAS が1回呼ぶだけで、ここが順に行います。\n"
                       "受付 → 体 → 技 → 心 → 総合 のAIコメント → 本体に保存 → 受検コードを返す\n\n"
                       "### 直してよいのは「指示文（ここを直す）」だけ\n"
                       "事実だけを使う決まり・作り話の検査・AIの切り替えは、サーバー側で必ず通ります。\n"
                       "入力の無い分野は、AIを呼ばずに決まった1文になります（回数を使わない）。\n\n"
                       "### 止まっても大丈夫\n"
                       "AIが止まっても、検査の結果と受検コードはそのまま返します。",
            "height": 340,
            "width": 520,
            "color": 5,
        },
        "name": "説明（読むだけ）",
        "type": "n8n-nodes-base.stickyNote",
        "typeVersion": 1,
        "position": [0, -120],
    })

    order = ([GAS_WEBHOOK, PROMPTS] + [n for n, _, _, _ in SECTIONS]
             + ["総合のAIコメント", "本体に保存", "GASに返す"])
    connections = {
        a: {"main": [[{"node": b, "type": "main", "index": 0}]]}
        for a, b in zip(order, order[1:])
    }

    return {
        "id": "KendoGasIntake01",
        "name": "剣道AIコーチ GAS受付（心・体 → AIコメント → 本体に保存）",
        "active": True,
        "nodes": nodes,
        "connections": connections,
        "settings": {"executionOrder": "v1", "saveDataSuccessExecution": "none"},
        "pinData": {},
    }


if __name__ == "__main__":
    for name, fn in (("kendo-comment.workflow.json", build), ("kendo-intake.workflow.json", build_intake)):
        out = os.path.join(HERE, name)
        with open(out, "w", encoding="utf-8", newline="\n") as f:
            json.dump(fn(), f, ensure_ascii=False, indent=2)
        print("作りました:", out)
