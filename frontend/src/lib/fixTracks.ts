// 骨格の①②の入れ替わり・別人への乗り移りを、前後のコマのつながりで直す。
//
// サーバーの追跡は、①が見つからないコマで、写っている別の人（相手など）の骨格を①として出すことがある。
// 前のコマとつながっているかを見て、
//  - 2人とも写っているコマ: 入れ替えたほうが前のコマに近ければ入れ替える
//  - 片方だけのコマ: その骨格がもう一方の人の続きに見えれば、そちらへ移す
//  - 1コマで飛びすぎた骨格は別人として捨てる
// 補間された点（interpolated）は信用せず、直したあとで、正しい骨格どうしの短い抜けだけ補間し直す。
// 考え方は、外部で試してもらった案（47秒の動画で5か所の入れ替わりが無くなった）をもとにした。
import type { Frame } from './types';

type P = { x: number; y: number };
const center = (p: any): P | null => (p?.left_hip && p?.right_hip
  ? { x: (p.left_hip.x + p.right_hip.x) / 2, y: (p.left_hip.y + p.right_hip.y) / 2 } : null);
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);

export function fixTracks(frames: Frame[], { maxJump = 0.15, memory = 24, maxGap = 12, doSwap = true, doDrop = true, keepInterp = false } = {}): Frame[] {
  if (!Array.isArray(frames) || !frames.length) return frames;
  const out: any[] = frames.map((f: any) => {
    const ps = Array.isArray(f?.poses) ? f.poses : [];
    const hasStatus = Array.isArray(f?.status);
    const real = (k: number) => (!hasStatus || f.status[k] === 'tracked' || (keepInterp && ps[k]) ? ps[k] ?? null : null);
    const st = (k: number) => (real(k) ? 'tracked' : (hasStatus && f.status[k] === 'clinch' ? 'clinch' : 'undetected'));
    return { ...f, poses: [real(0), real(1)], status: [st(0), st(1)] };
  });
  const last: (P | null)[] = [null, null];
  const age = [0, 0];
  const lim = (k: number) => maxJump * (1 + age[k] * 0.25);
  for (const f of out) {
    const c = [center(f.poses[0]), center(f.poses[1])];
    const swap = () => { f.poses.reverse(); f.status.reverse(); c.reverse(); };
    if (!doSwap) { /* 入れ替えはしない */ } else if (c[0] && c[1] && last[0] && last[1]) {
      if (dist(c[1], last[0]) + dist(c[0], last[1]) + 0.02 < dist(c[0], last[0]) + dist(c[1], last[1])) swap();
    } else {
      for (const k of [0, 1]) {
        const o = 1 - k;
        const ck = c[k], lo = last[o], lk = last[k];
        if (ck && !c[o] && lo && dist(ck, lo) < lim(o) && (!lk || dist(ck, lo) < 0.5 * dist(ck, lk))) { swap(); break; }
      }
    }
    for (const k of [0, 1]) {
      const ck = c[k], lk = last[k];
      if (doDrop && ck && lk && dist(ck, lk) > lim(k)) { f.poses[k] = null; f.status[k] = 'undetected'; c[k] = null; }
    }
    for (const k of [0, 1]) {
      const ck = c[k];
      if (ck) { last[k] = ck; age[k] = 0; } else if (++age[k] > memory) last[k] = null;
    }
  }
  for (const k of [0, 1]) {
    let prev = -1;
    out.forEach((f, i) => {
      if (!f.poses[k]) return;
      if (prev >= 0 && i - prev > 1 && i - prev <= maxGap) {
        const A = out[prev].poses[k], B = f.poses[k];
        for (let j = prev + 1; j < i; j++) {
          const a = (j - prev) / (i - prev), Q: any = {};
          for (const key of Object.keys(A)) {
            const qa = A[key], qb = B[key];
            if (qa && typeof qa === 'object' && qb?.x != null && qa.x != null) {
              Q[key] = { x: qa.x + (qb.x - qa.x) * a, y: qa.y + (qb.y - qa.y) * a, visibility: Math.min(qa.visibility ?? 1, qb.visibility ?? 1) };
            } else if (key === 'position_only') Q[key] = A[key];
          }
          out[j].poses[k] = Q; out[j].status[k] = 'interpolated';
        }
      }
      prev = i;
    });
  }
  for (const f of out) {
    const first = f.poses[0] || f.poses[1];
    if (first) Object.assign(f, first);
  }
  for (const key of ['reid', 'reidConfirmed', 'selfRole', 'opponentPositionOnly', 'pose_fps']) {
    if ((frames as any)[key] !== undefined) (out as any)[key] = (frames as any)[key];
  }
  return out as Frame[];
}
