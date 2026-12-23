// ゲストモード（ログインせずに見る・試す）。企業の方への紹介や、お試し用。
//
// ゲストで入れた分析・選手・動画は、この端末の中（ブラウザ）だけに置く（サーバーのアカウントには入れない）。
// ゲストを終えるとき・この端末でログインするときは、それを消す。消さないと、ログインしたときに
// 「この端末の古いデータをアカウントへ移す」しくみ（lib/migrate.ts）で、試した人のデータが
// ログインした人のアカウントに混ざってしまうため。
import { listGuestAnalyses, clearGuestAnalyses, clearGuestPlayers } from '@/lib/guestStore';
import { mediaKey } from '@/lib/store';
import { deleteLocalVideo } from '@/lib/localStore';

const KEY = 'kendo_guest_mode';

export function isGuestMode(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function startGuestMode(): void {
  try { localStorage.setItem(KEY, '1'); } catch { /* 覚えられない端末では、ページを開き直すとログイン画面に戻る */ }
}

/** ゲストを終える。ゲストで入れた分析・選手・動画をこの端末から消す */
export async function endGuestMode(): Promise<void> {
  try { localStorage.removeItem(KEY); } catch { /* 消せなくても続ける */ }
  try {
    for (const a of listGuestAnalyses()) await deleteLocalVideo(mediaKey(a));
  } catch { /* 動画が消せなくても、一覧は消す */ }
  clearGuestAnalyses();
  clearGuestPlayers();
}
