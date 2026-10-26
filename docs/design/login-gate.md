# 設計: ログインしないとアプリに入れないようにする（ログインの門）

## 目的（ユーザーの要望）
- 今は https://ai-coach.saishikan.com/home などを直接開くと、ログインしていない人も入れてしまう。
- ログインしていない人は、ログイン画面（と登録・パスワード再設定）しか見られないようにする。
- ログインしたら、今まで通り全部使える。

## 今のしくみ（調べた事実）
- `frontend/src/App.tsx` の `<Routes>`:
  - `/` は `GuideRedirect`（ログイン中→`/home`、未ログイン→`/login`）。
  - `/login` `/register` `/forgot-password` `/reset-password` は誰でも。
  - `<Route element={<AppLayout />}>` の中（/home ほか全ページ）は **ログイン不要**。
  - `/karte`、`/label/*`（7ルート）、`*`（PageNotFound）もログイン不要。
- `ProtectedRoute.tsx` は import されているがルートに繋がっていない。未認証時は `unauthenticatedElement` を返すだけ（既定なし）。
- `AuthContext.tsx`: 起動時に `auth.me()`。失敗（オフライン含む）で `user=null`。
- `api.ts` の `api()`: 401 で token を消すだけ（画面の `user` は残る）。
- `Login.tsx`: 成功で `navigate('/home')`。Google の新規利用者は `/register?google=1&...` へ。
- `Register.tsx`: 成功で `/family?welcome=1`。
- 静的 HTML `public/kokoro.html` `public/kokoro-check.html` `public/karada.html`（空の入力用紙。アプリから別タブで開く。結果は localStorage）は SPA の門を通らない。

## 決めたこと（Codex レビュー 2026-10-26 を反映。ユーザー判断: /label はログインなしのまま）
ルートを3つに分ける:
- **公開（認証用）**: `/login` `/register` `/forgot-password` `/reset-password`
- **公開（例外・ユーザー承認済み）**: `/label` と `/label/*` の7ルート
- **要ログイン**: それ以外すべて（`AppLayout` 配下、`/karte`、`*` 未知パス）。`/` は今と同じ GuideRedirect。

1. **門（ProtectedRoute を直して使う）**
   - `AppLayout` の **外側** に置く（ヘッダー・利用者名・ChatWidget・各ページの取得処理が未ログイン時に動かない）。`/karte` と `*` も門の中へ。
   - 認証確認中は全画面くるくるだけ。
   - 未ログイン → `<Navigate replace to="/login" state={{ from: pathname + search + hash }} />`。
   - **通信エラー**: token はあるのに `auth.me()` がネットワークエラー（サーバーに届かない）で失敗したときは、ログアウト扱いにしない。token を残し「通信を確認して、もう一度」画面（再試行ボタン → `refreshUser`）を出す。401 のときだけ未ログイン扱い。
   - 使わない `unauthenticatedElement` などの余計な口は整理する。
2. **戻り先（共通関数 `safeFrom(v)`）**
   - string で、`/` 1つで始まり `//` や `/\` ではない、`new URL(v, location.origin).origin === location.origin`。
   - 認証ページ（/login /register /forgot-password /reset-password）と `/label*` は拒否。
   - だめなら `/home`。
3. **Login.tsx**: メール/ID・Google どちらも成功で `navigate(safeFrom(state.from), { replace: true })`。Google 新規登録へ行くときと「新規登録」リンクは `state.from` を引き継ぐ。
4. **Register.tsx**: 「ログイン」リンクは `from` を引き継ぐ。**新規登録の完了は今まで通り `/family?welcome=1`**（初回案内を優先する仕様）。
5. **ログイン済みで `/login` `/register` を開いたら** `safeFrom(state.from)`（なければ /home）へ `replace`。`/forgot-password` `/reset-password` はそのまま。
6. **401 でログイン画面へ**: `api()` が 401 で token を消したとき `window` に `kendo:auth-expired` イベントを出す。ただし **`/auth/*` への要求は除外**（パスワード違いなど）。`AuthContext` は受けたら `user=null`, `authChecked=true`, 認証エラー=要ログイン にそろえる。listener は unmount で解除。同時に何回来ても1回分の動作で済むこと。
7. **静的 HTML 3つ**: `<head>` の先頭に小さな script: localStorage の token（AuthContext/api.ts と同じキー）が無ければ `location.replace('/login')`。中身は空の用紙でサーバーのデータは無いので、これで十分とする。
8. `App.tsx` の「ログインは任意…」のコメントを今の決まりに書きかえる。
9. **範囲外**（別に報告）: サーバー側 API の守り（チャット API は端末IDだけで使える、`/intake-players` が公開 など）。

## 完成の条件
- C1 未ログインで /home /tutorial /upload /players /analyses /analysis/abc /chat /admin /family /kengo /by-age /karte?name=x /nanika(未知) を直接開く → /login。中身（ヘッダー・選手名・チャットボタン）が一瞬も出ない。
- C2 未ログインで /players?x=1 → ログイン → /players?x=1。from が無い・不正（`//example.com`、`/login`、`https://example.com`）なら /home。
- C3 `/` は未ログイン→/login、ログイン中→/home。
- C4 ログイン中に /login /register → /home（from があればそこ）。
- C5 /label と /label の7ルートはログインなしで開ける。
- C6 ログイン中に（/auth 以外の）API が 401 → ログイン画面へ。パスワード違いはログイン画面のままエラー。
- C7 token あり＋サーバーに届かない → ログイン画面に飛ばさず「通信を確認」画面、token は消えない。
- C8 未ログインで /kokoro.html /kokoro-check.html /karada.html → /login。ログイン中は今まで通り開ける。
- C9 `npx tsc --noEmit` と `npm run build` が通る。

## 触るファイル
- frontend/src/App.tsx, frontend/src/components/ProtectedRoute.tsx
- frontend/src/pages/Login.tsx, frontend/src/pages/Register.tsx
- frontend/src/lib/api.ts, frontend/src/lib/AuthContext.tsx（必要なら新しい小さな lib/safeFrom.ts）
- frontend/public/kokoro.html, kokoro-check.html, karada.html
