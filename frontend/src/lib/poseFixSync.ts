// 試合ビューアで人が直した骨格を、骨格のAIを学び直す材料として取り出す（サーバーへ送るのは、まだ止めてある）。
//
// 送るのは、直したコマだけの「直す前」と「直した後」の骨格の数字（関節13個の位置）と、そのコマの時刻。
// 動画・画像・名前は送らない。「自分だけ」の分析の相手（腰の位置だけ）も送らない。
// 元の骨格に戻したときは、空で送ってサーバーの分も消す。
import type { Frame } from './types';
import { poseFixes, type PoseFix } from './api';
import { isAuthed } from './authState';
import { EDIT_JOINTS, isKeyed } from './poseEdit';

// まだ送らない。今のプライバシーポリシーは「骨格データはサーバーに送りません」「分析・成長の記録・AIコメントのためだけに使う」
// と書いてあるので、ポリシーを直して同意を取り直すまでは false のままにする（サーバー側の受け口もまだ無い）。
// それまでも、直す前の骨格・直した骨格・人が直したコマの印（keyed）は端末に残るので、あとから集められる。
export const POSE_FIX_UPLOAD = false;
const MAX_FIXES = 4000;
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** 1人の骨格を [x, y, 見えている度合い] ×13 の数字の並びにする（無ければ null） */
function pack(p: any): number[] | null {
  if (!p || p.position_only) return null;
  const out: number[] = [];
  for (const j of EDIT_JOINTS) {
    const q = p[j];
    if (q && typeof q.x === 'number') out.push(r4(q.x), r4(q.y), Math.round((q.visibility ?? 1) * 100) / 100);
    else out.push(-1, -1, 0);
  }
  return out;
}

/** 直す前（orig）と違うコマだけを取り出す。hand は人が直接直したコマ（前後へ広げただけのコマは false） */
export function poseFixesFrom(orig: Frame[], edited: Frame[], fps: number): PoseFix[] {
  const out: PoseFix[] = [];
  const n = Math.min(orig.length, edited.length);
  for (let i = 0; i < n && out.length < MAX_FIXES; i++) {
    for (const k of [0, 1] as const) {
      const a: any = (orig[i]?.poses as any)?.[k] ?? null, b: any = (edited[i]?.poses as any)?.[k] ?? null;
      if (a?.position_only || b?.position_only) continue;
      const pa = pack(a), pb = pack(b);
      if (JSON.stringify(pa) === JSON.stringify(pb)) continue;
      const t = (edited[i] as any)?.source_time_sec;
      out.push({ i, t: Math.round((typeof t === 'number' ? t : i / fps) * 1000) / 1000, k, hand: isKeyed(edited[i], k), before: pa, after: pb });
    }
  }
  return out;
}

/** 骨格を保存した・元に戻したときに呼ぶ。ログインしていない・見本の分析は送らない。送れなくても端末の骨格はそのまま */
export function syncPoseFixes(analysisId: string, orig: Frame[], edited: Frame[], fps: number): void {
  if (!POSE_FIX_UPLOAD || !isAuthed() || !analysisId || analysisId.startsWith('demo')) return;
  try {
    poseFixes.put(analysisId, fps, poseFixesFrom(orig, edited, fps)).catch(() => { /* 次に保存したときにまた送る */ });
  } catch { /* 同上 */ }
}
