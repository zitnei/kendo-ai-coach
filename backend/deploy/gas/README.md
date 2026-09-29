# GASで作る「心」「体」の入力サイト

道場の先生や保護者が、アプリを入れなくても結果を出せるようにするためのページです。
送ると、サーバー（n8n）が AIコメント → 剣道AIコーチ本体に保存 → **受検コード**を返します。
その受検コードをアプリのアップロード画面に入れると、結果がそのまま入ります。

| フォルダ | 何のサイト | GASに貼るファイル |
|---|---|---|
| `kokoro/` | 心（心理的競技能力診断検査・52問） | `Code.gs` と `index.html` |
| `karada/` | 体（文部科学省 新体力テスト） | `Code.gs` と `index.html` |

## 作りなおし方（数字や質問を直したとき）

```
py make_gas.py           # 心   … frontend/public/mental-check.html から作る
py make_gas_fitness.py   # 体   … frontend/src/lib の採点表・全国平均から作る
```

- **点数の表はアプリ本体にしかありません。** `make_gas_fitness.py` は
  `frontend/src/lib/fitnessTest.ts` と `fitnessAverage.ts` を esbuild で読み出して写します。
  表を直すときは本体を直し、このスクリプトを実行しなおしてください（手で index.html を直さない）。
- 体は、アプリから開く用の `frontend/public/fitness-check.html` も同時に作られます。
  ちがいは「送る」ところだけで、採点・グラフはまったく同じです。
- 見た目（CSS）は `frontend/public/mental-check.html` のものを借りています。

## GAS への入れ方

1. [script.google.com](https://script.google.com/) で新しいプロジェクトを作る
2. `Code.gs` の中身を貼る
3. ファイル＋ →「HTML」→ 名前を **index** にして、`index.html` の中身を貼る
4. 歯車 → プロジェクトの設定 → スクリプト プロパティ
   - `N8N_URL` … `https://133-18-141-81.sslip.io/webhook/kendo-intake`
   - `SHEET_ID` … 記録用スプレッドシートのID（空なら記録しない）
5. デプロイ → 新しいデプロイ → 種類「ウェブアプリ」→ アクセスできるユーザーを選んでデプロイ
6. 直したときは デプロイを管理 → 鉛筆 → バージョン「新バージョン」→ デプロイ（URLは変わりません）

## 動作確認したこと

- 体：中学2年・男子の記録を入れ、採点・総合評価・全国平均との比較が
  アプリ本体の計算と1点もずれないことを確かめました（2026-09-29）。
- 体：サーバーに送って、AIコメントと受検コードが返ることを確かめました（19秒）。
