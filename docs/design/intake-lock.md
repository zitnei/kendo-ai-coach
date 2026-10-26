# 設計: 心・体の結果の「裏口」を閉じる

## 目的（ユーザーの要望 2026-10-26）
サーバーに直接アクセスすると、ログインなしで選手の名前と心・体の結果が見える。これを見られないようにする。

## 今のしくみ（調べた事実）
- `backend/main.py`
  - `POST /intake`（:475）: 心の52問（kokoro.html）・体力テスト（karada.html）・GAS・デモ作成から結果を受け取り、`INTAKE_DIR/{code}.json` に保存。ログイン不要。IP ごとの回数制限あり。
    - kokoro.html / karada.html は `https://133-18-141-81.sslip.io/webhook/kendo-intake` に送る（nginx で /intake へ）。
  - `GET /intake-players`（:522）: 全員分を名前ごとにまとめて、心・体の data と comments 込みで返す。**ログイン不要（2026-10-06 の判断。今回やめる）**。
  - `GET /intake/{code}`（:567）: 受検コード1件の全部を返す。ログイン不要。
- `backend/accounts.py`: `current_user`（:277, Bearer トークン）、`_player_where(c, user)`（役割ごとの見える選手の条件。admin=全員、staff=担当、parent/child=家族）、`db()`。main.py は `import accounts` 済み（:69）。
- 画面側:
  - `frontend/src/lib/intakePlayers.ts` `fetchIntakePlayers()`: `fetch(BACKEND + '/intake-players')`（トークンなし）。Players.tsx・karteData.ts・SampleSection が使う。`registerMissingPlayers` は、まだ選手にいない名前を自動で選手に足す。
  - `frontend/src/lib/kokoro52.ts` `fetchByCode()`: `fetch(INTAKE_BACKEND + '/intake/' + code)`（トークンなし）。
  - `frontend/src/lib/api.ts` `getToken()` でトークンが取れる。

## 変えること
1. **`GET /intake-players` をログイン必須に**（`Depends(accounts.current_user)`）。返す人を役割で絞る:
   - admin: 全員（今まで通り。自動で選手に足す仕組みは管理者の画面で動く）
   - staff / parent / child: `_player_where` で見える選手の名前（`_name_key` でそろえる）と一致する人だけ。
2. **`GET /intake/{code}` をログイン必須に**（どの役割でも可。コードを知っている人が自分の結果を取り込むため）。回数制限はそのまま。
3. **`POST /intake` はログイン不要のまま**（GAS や kokoro.html は書き込むだけで、他人の結果は読めない。回数制限・大きさ制限あり）。返すのは code だけであることを確かめる。
4. **画面**: `fetchIntakePlayers` と `fetchByCode` が `Authorization: Bearer <getToken()>` を付ける。401 のときは api.ts と同じ扱い（トークンを消して `kendo:auth-expired`）にするか、少なくともエラー文を出す。トークンが無いときは送らない（呼ばない）。
5. main.py の「鍵はかけていない（2026-10-06 ユーザーの判断）」のコメントを今の決まりに書きかえる。
6. 範囲外（次の段階）: `/chat` `/comment` `/ai/section` `/extract` `/jobs*` のログイン必須化。

## Codex レビュー（2026-10-26）を受けて決めたこと
- **連携は止まらないことを確かめた**: VPS の backend ログ30日分で、`GET /intake/{code}` はユーザーのPC（217.178.…）からの6回だけ。n8n（127.0.0.1）は `POST /intake` だけ（19回）。nginx の `/webhook/kendo-intake` は n8n（:5678）に渡すだけ。GAS からの読み取りは見当たらない。
- `/intake-players` の絞り方を具体的に: `_player_where(c, user)` の条件で `players` を検索 → 各行の JSON `data.name` を `_name_key` でそろえた集合 → その名前の人だけ返す。admin は全員。
  - **名前一致は暫定**（同姓同名は分けられない）。恒久対応（intake に player_id を持たせる）は次の段階。
- `/intake/{code}`: 「ログイン必須。ログインしていればコードを知っている人は取り込める」（持ち主の記録は無いので、本人確認ではない）。
- `POST /intake` の **`DEMO…` コードはログイン必須（admin/staff）** にする（今は誰でもデモ記録を上書きできる）。`demoMaker.ts` はトークンを付けて送る。普通のコードはログイン不要のまま（n8n・GAS が送るため）。推測での上書きは、6けた（約10億通り）＋回数制限があるので今回は範囲外。
- main.py の import に `Depends` を足す。
- 画面のトークン付き送信は共通にする: `api.ts` に「Authorization ヘッダーを作る」「401 のときトークンを消して `kendo:auth-expired` を出す」小さな関数を出して、intakePlayers.ts・kokoro52.ts・demoMaker.ts で使う（同じ処理を3回書かない）。`fetchByCode` を使う MentalCheckCard.tsx・FitnessTestCard.tsx も動くことを確かめる。

## 完成の条件
- C1 トークンなしで `GET /intake-players` → 401。`GET /intake/{code}` → 401。
- C2 admin のトークンで `/intake-players` → 全員。parent のトークン → 家族の選手と同じ名前の人だけ。staff → 担当の選手だけ。
- C3 `POST /intake` はトークンなしでも今まで通り保存でき、code が返る。
- C4 画面: ログインした管理者で選手管理を開くと、今まで通り心・体の結果が出る／自動追加が動く。受検コードの取り込みも動く。
- C5 backend のテスト（あれば）と、新しいテストが通る。frontend の `npx tsc --noEmit` と `npm run build` が通る。

## 触るファイル
- backend/main.py（intake の2つの GET）
- backend のテスト（既存の tests/ に足す）
- frontend/src/lib/intakePlayers.ts, frontend/src/lib/kokoro52.ts
