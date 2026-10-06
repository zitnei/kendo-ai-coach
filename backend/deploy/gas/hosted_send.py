# -*- coding: utf-8 -*-
"""アプリと同じ場所（Vercel）に置く版の「送る」部分。make_gas_mind52.py / make_gas_fitness.py から使う。

GAS のページは、ブラウザで Google アカウントに2つ以上ログインしていると
「現在、ファイルを開くことができません」になって開けない（Google 側の仕組み）。
そこで同じページをアプリの場所にも置き、送り先を直接 n8n（kendo-intake）にする。

  画面 → n8n（AIコメント → 本体に保存 → 受検コード）  … GAS 版と同じ流れ・同じ検査
       → GAS の doPost に受検コードだけ知らせる       … スプレッドシートに1行記録（任意）

GAS 版の画面の部品（google.script.run ... .submit(rec, facts)）はそのまま使い、
google.script.run と同じ形の小さな代わりを置くだけにする（画面の中身を二重に持たないため）。
"""
import json

INTAKE_URL = "https://133-18-141-81.sslip.io/webhook/kendo-intake"

SHIM = '''
/* ---------- アプリに置く版: google.script.run の代わり（n8n に直接送る） ---------- */
(function(){
  var INTAKE = __INTAKE__;
  var SHEET = __SHEET__;   // GAS の URL（doPost があれば、スプレッドシートに記録される）
  var KIND = __KIND__;
  function runner(ok, ng){
    return {
      withSuccessHandler: function(f){ return runner(f, ng); },
      withFailureHandler: function(f){ return runner(ok, f); },
      submit: function(rec, facts){
        fetch(INTAKE, {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({kind: KIND, data: rec, facts: facts})
        }).then(function(r){
          if(r.status === 429) return {ok:false, error:"混み合っています。1分ほどおいてから、もう一度送ってください。"};
          if(!r.ok) return {ok:false, error:"送れませんでした（通信エラー " + r.status + "）。"};
          return r.json();
        }).then(function(b){
          var res = (b && b.ok && b.code)
            ? {ok:true, code:b.code, comments:b.comments || {}}
            : {ok:false, error:(b && b.error) || "本体に保存できませんでした。"};
          if(res.ok && SHEET){
            // 記録用スプレッドシートへは受検コードだけ知らせる（GAS がサーバーから本物の結果を取り出して書く）
            try{
              fetch(SHEET, {method:"POST", mode:"no-cors", headers:{"Content-Type":"text/plain"},
                            body: JSON.stringify({code: res.code, kind: KIND})}).catch(function(){});
            }catch(e){}
          }
          if(ok) ok(res);
        }).catch(function(e){
          if(ng) ng((e && e.message) || e);
        });
      }
    };
  }
  window.google = {script: {run: runner(null, null)}};
})();
'''


def shim(kind: str, sheet_url: str) -> str:
    return (SHIM.replace("__INTAKE__", json.dumps(INTAKE_URL))
                .replace("__SHEET__", json.dumps(sheet_url))
                .replace("__KIND__", json.dumps(kind)))
