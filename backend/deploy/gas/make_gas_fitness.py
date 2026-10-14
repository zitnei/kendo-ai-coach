# -*- coding: utf-8 -*-
"""体（新体力テスト）の記録シートを作る。

  py make_gas_fitness.py
    → frontend/public/fitness-check.html   … アプリから開く用（この端末に保存）
    → karada/index.html                    … GAS用（送るとAIコメントと受検コードが返る）

採点表・総合評価基準表・全国平均の数字は、アプリ本体（frontend/src/lib/fitnessTest.ts と
fitnessAverage.ts）だけに置いてある。ここでは esbuild で読み出して写すだけなので、
表を直すときは本体を直して、このファイルを実行しなおす。

見た目（CSS）も、心のシート（frontend/public/mental-check.html）のものをそのまま使う。
"""
import io
import json
import os
import re

from hosted_send import shim
import subprocess
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
TEMPLATE = os.path.join(HERE, "fitness", "template.html")
DUMP_TS = os.path.join(HERE, "fitness", "dump_tables.ts")
STYLE = os.path.join(HERE, "shared", "style.css")
OUT_WEB = os.path.join(ROOT, "frontend", "public", "fitness-check.html")
# アプリと同じ場所に置く版（Googleに複数ログインしていても開ける）。送り先は n8n、記録は GAS の doPost
OUT_HOSTED = os.path.join(ROOT, "frontend", "public", "karada.html")
GAS_URL = "https://script.google.com/macros/s/AKfycbxlWQI11ix7f-RrPbLP0GsF2arTxUzBR9eoYjSFRz5oOmB2-NSrwfJoWcCue2mXSMAi/exec"
OUT_GAS = os.path.join(HERE, "karada", "index.html")
ESBUILD = os.path.join(ROOT, "frontend", "node_modules", ".bin", "esbuild.cmd" if os.name == "nt" else "esbuild")

# ---- GAS版で差し替えるところ -------------------------------------------------
GAS_SEND = '''  // ここから GAS 版。結果を送り、受検コードとAIコメントを受け取って表示する
  var btn = document.getElementById("btnSend");
  btn.disabled = true;
  say("送っています…（AIのコメントを作るので10〜20秒かかります）", true);

  google.script.run
    .withSuccessHandler(function(res){
      btn.disabled = false;
      if(!res || !res.ok){
        say((res && res.error) ? res.error : "送れませんでした。もう一度お試しください。", false);
        return;
      }
      say("送りました（" + name + "・合計 " + r.total + " 点／" + (r.grade||"—") + "）。", true);
      showResult(res, name);
    })
    .withFailureHandler(function(err){
      btn.disabled = false;
      say("送れませんでした（" + err + "）。通信の状態をご確認ください。", false);
    })
    .submit(rec, buildFacts(r));
'''

GAS_RESULTBOX = '''<div id="gasResult" style="display:none;margin-top:12px">
        <p style="margin:0 0 6px">受検コード：<b id="gasCode" style="font-size:1.4em;letter-spacing:.08em"></b></p>
        <p style="margin:0 0 10px;font-size:.9em;color:#555">
          この結果は、剣道AIコーチの「選手管理」に名前で自動的に出ます（コードは控えです）。
        </p>
        <div id="gasComments"></div>
      </div>'''

GAS_FOOTNOTE = ("送信すると、記録と結果は記録用のスプレッドシートと剣道AIコーチのサーバーに保存されます"
                "（AIには名前を渡しません）。")
WEB_FOOTNOTE = "記録はこの端末のブラウザにだけ保存され、サーバーには送られません。"

GAS_EXTRA = '''
/* ---------- 送ったあと: AIのコメントはここには出さず、「心技体の結果」ページに出す ---------- */
window.showResult = function(res, name){
  var box = document.getElementById("gasResult");
  document.getElementById("gasCode").textContent = res.code || "";
  // アプリと同じ場所に置いたページならその場所の結果ページへ。GAS で開いたときは本番のアプリへ
  var here = location.origin;
  var app = /saishikan\\.com$|vercel\\.app$|localhost|127\\.0\\.0\\.1/.test(location.hostname) ? here : "https://ai-coach.saishikan.com";
  var url = app + "/karte?name=" + encodeURIComponent(name || "");
  document.getElementById("gasComments").innerHTML =
      '<p style="margin:0 0 10px;line-height:1.7">AIコーチのコメントは、剣道AIコーチの「心技体の結果」に出ます。'
    + '心と体の両方を送ると、総合のコメントも出ます。</p>'
    + '<a href="' + url + '" target="_blank" rel="noopener" '
    + 'style="display:inline-block;background:#22406e;color:#fff;text-decoration:none;'
    + 'padding:12px 22px;border-radius:10px;font-weight:700">心技体の結果を見る</a>';
  box.style.display = "block";
  box.scrollIntoView({behavior:"smooth", block:"start"});
};
'''


def tables_json() -> str:
    """アプリ本体の採点表・全国平均を JSON で取り出す（esbuild + node）"""
    if not os.path.exists(ESBUILD):
        raise SystemExit("esbuild が見つかりません。frontend で npm install を先に実行してください。")
    with tempfile.TemporaryDirectory() as tmp:
        bundle = os.path.join(tmp, "dump.mjs")
        subprocess.run([ESBUILD, DUMP_TS, "--bundle", "--platform=node", "--format=esm",
                        "--outfile=" + bundle], check=True, capture_output=True)
        out = subprocess.run(["node", bundle], check=True, capture_output=True)
    data = json.loads(out.stdout.decode("utf-8"))
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def style_block() -> str:
    """記録シート共通のスタイル（shared/style.css）を埋め込む"""
    return "<style>\n" + io.open(STYLE, encoding="utf-8").read() + "</style>"


def build(template: str, *, gas: bool, hosted: bool = False) -> str:
    html = template.replace("<!--__STYLE__-->", style_block())
    html = html.replace("/*__DATA__*/{}", tables_json())
    if gas:
        html = re.sub(r"  /\*__SEND_START__\*/.*?  /\*__SEND_END__\*/\n", GAS_SEND, html, flags=re.S)
        html = html.replace("<!--__RESULTBOX__-->", GAS_RESULTBOX)
        html = html.replace("<!--__FOOTNOTE__-->", GAS_FOOTNOTE)
        html = html.replace("/*__EXTRA__*/", GAS_EXTRA + (shim('fitness', GAS_URL) if hosted else ""))
    else:
        html = html.replace("  /*__SEND_START__*/\n", "").replace("  /*__SEND_END__*/\n", "")
        html = html.replace("<!--__RESULTBOX__-->", "")
        html = html.replace("<!--__FOOTNOTE__-->", WEB_FOOTNOTE)
        html = html.replace("/*__EXTRA__*/", "")
    for left in ("__STYLE__", "__DATA__", "__SEND_START__", "__RESULTBOX__", "__FOOTNOTE__", "__EXTRA__"):
        if left in html:
            raise SystemExit("差し替えが残っています: " + left)
    return html


def main() -> None:
    template = io.open(TEMPLATE, encoding="utf-8").read()
    for path, gas, hosted in ((OUT_WEB, False, False), (OUT_GAS, True, False), (OUT_HOSTED, True, True)):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        html = build(template, gas=gas, hosted=hosted)
        io.open(path, "w", encoding="utf-8", newline="\n").write(html)
        print("作りました:", path, "({}行, {}KB)".format(len(html.splitlines()), round(len(html.encode()) / 1024)))


if __name__ == "__main__":
    main()
