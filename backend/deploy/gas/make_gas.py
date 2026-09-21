# -*- coding: utf-8 -*-
"""GAS（心の入力サイト）の index.html を、アプリの mental-check.html から作る。

  py make_gas.py   →  kokoro/index.html ができる

元のHTML（frontend/public/mental-check.html）はそのまま使い、次の3か所だけ差し替える:
  1. 送信の中身 … この端末に保存 → GAS の submit() を呼び、受検コードとAIコメントを表示
  2. 結果の置き場所 … 送信メッセージの下に、受検コードとAIコメントの欄を足す
  3. ページ下の説明 … 「サーバーには送られません」は GAS 版では事実と違うので直す

質問文・採点・図1・図2は一切変えない（元のHTMLを直せば、ここを実行するだけで反映される）。
"""
import io
import os

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.normpath(os.path.join(HERE, "..", "..", "..", "frontend", "public", "mental-check.html"))
OUT = os.path.join(HERE, "kokoro", "index.html")

# ---- 1. 送信の中身 -------------------------------------------------------------
OLD_SEND = '''  try{
    localStorage.setItem("kendo_mental12", JSON.stringify(rec));
  }catch(e){
    say("この端末に保存できませんでした。ブラウザの設定で保存が禁止されている可能性があります。", false);
    return;
  }
  say("送りました（" + name + "・合計 " + total + " 点）。剣道AIコーチの画面に戻ってください。", true);
  // アプリのボタンから開いたときは、このタブを自動で閉じる
  if(window.opener){ setTimeout(function(){ window.close(); }, 1500); }'''

NEW_SEND = '''  // ここから GAS 版。結果を送り、受検コードとAIコメントを受け取って表示する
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
      say("送りました（" + name + "・合計 " + total + " 点）。", true);
      showResult(res);
    })
    .withFailureHandler(function(err){
      btn.disabled = false;
      say("送れませんでした（" + err + "）。通信の状態をご確認ください。", false);
    })
    .submit(rec);'''

# ---- 2. 結果の置き場所 ----------------------------------------------------------
OLD_MSG = '''      <p id="sendMsg" class="send-msg" role="status" aria-live="polite"></p>'''
NEW_MSG = '''      <p id="sendMsg" class="send-msg" role="status" aria-live="polite"></p>
      <div id="gasResult" style="display:none;margin-top:12px">
        <p style="margin:0 0 6px">受検コード：<b id="gasCode" style="font-size:1.4em;letter-spacing:.08em"></b></p>
        <p style="margin:0 0 10px;font-size:.9em;color:#555">
          このコードを剣道AIコーチのアップロード画面に入れると、この結果がそのまま入ります。
        </p>
        <div id="gasComments"></div>
      </div>'''

# ---- 3. ページ下の説明 ----------------------------------------------------------
OLD_FOOT = "回答はこの端末のブラウザにだけ保存され、サーバーには送られません。"
NEW_FOOT = ("送信すると、回答と結果は記録用のスプレッドシートと剣道AIコーチのサーバーに保存されます"
            "（AIには名前を渡しません）。")

# 画面に結果を出す小さな関数を足す（元のスクリプトの最後に入れる）
SHOW_RESULT = '''
/* ---------- GAS 版: 受検コードとAIコメントを出す ---------- */
function showResult(res){
  var box = document.getElementById("gasResult");
  document.getElementById("gasCode").textContent = res.code || "";
  var labels = {mental:"心（メンタル）", fitness:"体（体力）", technique:"技（骨格）", overall:"総合"};
  var order = ["mental", "fitness", "technique", "overall"];
  var html = "";
  for(var i=0;i<order.length;i++){
    var k = order[i], t = res.comments && res.comments[k];
    if(!t) continue;
    html += '<div style="background:#fbf7ef;border:1px solid #e6dcc8;border-radius:10px;padding:10px 12px;margin-bottom:8px">' +
            '<p style="margin:0 0 4px;font-weight:700;color:#8a5430">AIコーチ（' + labels[k] + '）</p>' +
            '<p style="margin:0;line-height:1.7">' + String(t).replace(/[&<>]/g, function(c){
              return {"&":"&amp;","<":"&lt;",">":"&gt;"}[c];
            }) + '</p></div>';
  }
  if(html){
    html += '<p style="margin:4px 0 0;font-size:.8em;color:#777">' +
            '※ この文章はAIが書いています。点数は上の採点表のとおりで、それ以外の数字や事実が入っていた場合は表示しない仕組みです。</p>';
  }else{
    html = '<p style="color:#777">AIのコメントは今回作れませんでした（時間をおくと出ることがあります）。採点表・図1・図2はそのままご覧いただけます。</p>';
  }
  document.getElementById("gasComments").innerHTML = html;
  box.style.display = "block";
  box.scrollIntoView({behavior:"smooth", block:"start"});
}
'''


def main() -> None:
    html = io.open(SRC, encoding="utf-8").read()
    for old, new, what in ((OLD_SEND, NEW_SEND, "送信の中身"),
                           (OLD_MSG, NEW_MSG, "結果の置き場所"),
                           (OLD_FOOT, NEW_FOOT, "ページ下の説明")):
        if old not in html:
            raise SystemExit(f"元のHTMLの「{what}」が見つかりません。mental-check.html が変わった可能性があります。")
        html = html.replace(old, new, 1)

    # 元のスクリプトの最後（即時関数の閉じ）の直前に showResult を入れる
    tail = "</script>"
    i = html.rindex(tail)
    html = html[:i] + SHOW_RESULT + html[i:]

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    io.open(OUT, "w", encoding="utf-8", newline="\n").write(html)
    print("作りました:", OUT, f"({len(html.splitlines())}行)")


if __name__ == "__main__":
    main()
