// 音の立ち上がりから打突の候補を作る。
//
// 正解の打突186本（動画6本）で測ると、骨格の動きだけで探すより、音で探す方がずっと当たる:
//   骨格だけ           … 正確さ14%・拾えた42%
//   骨格と音の両方     … 正確さ42%・拾えた25%（今までの試合ビューア）
//   音（12dB）＋二人が打てる距離 … scripts/eval_sound_strikes.mjs で測る
// 音の形や二人の動きから「本当の打突か」を学習で見分ける案も試したが、これを超えなかった。
// どちらが打ったかは音では分からないので、その瞬間に手首が速く動いた方とする（目安）。
import type { Frame, Pose } from './types';

export const SOUND_STRIKE_RISE_DB = 12;

const mid = (p: Pose | null | undefined, a: string, b: string) => {
  const A = (p as any)?.[a], B = (p as any)?.[b];
  return A && B ? { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 } : null;
};
const poseOf = (f: Frame | undefined, r: number): Pose | null => ((f as any)?.poses?.[r]) || null;

/** その前後0.3秒で、手首がいちばん速く動いた量（胴体の長さに対する比）。骨格が無ければ null */
function wristSpeed(frames: Frame[], f: number, r: number): number | null {
  let best: number | null = null;
  for (let k = f - 3; k < f + 3; k++) {
    const p = poseOf(frames[k], r), q = poseOf(frames[k + 1], r);
    const a = mid(p, 'left_wrist', 'right_wrist'), b = mid(q, 'left_wrist', 'right_wrist');
    const sh = mid(p, 'left_shoulder', 'right_shoulder'), hp = mid(p, 'left_hip', 'right_hip');
    if (!a || !b || !sh || !hp) continue;
    const sc = Math.abs(hp.y - sh.y); if (sc < 0.01) continue;
    const v = Math.hypot(a.x - b.x, a.y - b.y) / sc;
    if (best == null || v > best) best = v;
  }
  return best;
}

/** 音の立ち上がり（秒）ごとに、打突の候補のコマと、打ったと思われる選手を返す */
export function soundStrikeFrames(frames: Frame[], fps: number, onsets: number[]): { frame: number; player: 0 | 1 }[] {
  const out: { frame: number; player: 0 | 1 }[] = [];
  for (const t of onsets) {
    const f = Math.round(t * (fps || 10));
    if (f < 0 || f >= frames.length) continue;
    const a = wristSpeed(frames, f, 0), b = wristSpeed(frames, f, 1);
    // 手首が取れないコマでも候補にする（二人が打てる距離かは analyzeMatch が確かめる）
    out.push({ frame: f, player: (b ?? -1) > (a ?? -1) ? 1 : 0 });
  }
  return out;
}
