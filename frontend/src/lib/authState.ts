// ログイン済みかどうかを、React の外（store.ts など）からも見られるようにする。
//
// AuthContext は React の hook なので、モジュール関数からは使えない。
// 判定が要るのは「保存先をサーバーにするか端末内にするか」の1点だけなので、
// 状態が決まった時点でここに書き込み、必要な所から読む。
//
// 既定は false（未ログイン）。判定が付く前に保存が走っても、端末内に
// 保存されるだけで失われない。

let authed = false;
let resolved = false;

export function setAuthState(v: boolean): void {
  authed = v;
  resolved = true;
}

/** ログイン済みならサーバー、そうでなければ端末内に保存する。 */
export function isAuthed(): boolean {
  return authed;
}

/** 認証の確認が終わったか。読み込み中の表示を出すかの判断に使う。 */
export function isAuthResolved(): boolean {
  return resolved;
}
