// 試合ビューアで、骨格が別の選手へ移って見えるのを防ぐ（表示だけ。骨格データ・採点・打突の判定は変えない）。
//
// サーバーの追跡は、①が見つからないコマで、写っている別の人（相手など）の骨格を①として出すことがある。
// fixTracks のように①②を入れ替えて「直す」と、すれ違いで本当に左右が入れ替わる場面まで崩れる
// （正解のある6本で①②の向きが 84.9%→70.4%）。ここでは入れ替えず、怪しいコマはその人の骨格を描かないだけにする。
//
// 人ごとに「最後に信用できた腰の位置（基準）」を持ち、各コマで
//  - もう一人の基準のほうが近い骨格（相手に乗っている）→ 描かない
//  - 基準から、経過時間に見合わないほど飛んだ骨格 → 描かない
//    ただし同じ所で holdSec 秒以上続き、相手の基準にも近くなければ、その人として受け入れ直す（カメラの切り替えなど）
//  - 補間（interpolated）の点は基準を動かさない（補間は間違った位置どうしをつなぐことがあり、少しずつ相手へ流れていく）
// 47秒の動画で、①が相手に乗っていた5か所（7.0・10.5・14.6〜17.3・21.2秒）はすべて描かれなくなり、
// それ以外のコマは今までどおり描かれることを確かめた。
import type { Frame } from './types';

type P = { x: number; y: number };
const center = (p: any): P | null => (p?.left_hip && p?.right_hip
  ? { x: (p.left_hip.x + p.right_hip.x) / 2, y: (p.left_hip.y + p.right_hip.y) / 2 } : null);
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);

export interface GuardOptions {
  /** 1コマ（約0.1秒）で動いてよい腰の距離（画面の幅=1） */
  stepPerFrame?: number;
  /** 見えなかった時間1秒あたりに足す、動いてよい距離 */
  speed?: number;
  /** 飛んだ先で同じ人として受け入れ直すまでに、続いていなければいけない秒数 */
  holdSec?: number;
  /** 相手の基準のほうが「はっきり」近いとみなす差 */
  margin?: number;
}

/** 各コマの [①を隠す, ②を隠す] */
export function guardTracks(frames: Frame[] | null | undefined, opt: GuardOptions = {}): [boolean, boolean][] {
  const { stepPerFrame = 0.12, speed = 0.8, holdSec = 0.6, margin = 0.02 } = opt;
  if (!Array.isArray(frames)) return [];
  const n = frames.length;
  const hide: [boolean, boolean][] = Array.from({ length: n }, () => [false, false]);
  const anchor: ({ c: P; t: number } | null)[] = [null, null];
  const cand: ({ c: P; t0: number; t: number } | null)[] = [null, null];
  for (let i = 0; i < n; i++) {
    const f: any = frames[i];
    const t = typeof f?.source_time_sec === 'number' ? f.source_time_sec : i / 10;
    const poses: any[] = Array.isArray(f?.poses) ? f.poses : [];
    const c = [center(poses[0]), center(poses[1])];
    const interp = [0, 1].map((k) => f?.status?.[k] === 'interpolated');
    const ok = [false, false];
    for (const k of [0, 1]) {
      const o = 1 - k, ck = c[k];
      if (!ck) continue;
      const a = anchor[k]?.c, oa = anchor[o]?.c;
      if (!a) { ok[k] = !interp[k] && !(oa && dist(ck, oa) < 0.06); continue; }
      // 自分の基準よりはっきり相手の基準に近い（すれ違いで重なった瞬間は同じくらいなので隠さない）
      const nearOther = !!oa && dist(ck, oa) + margin < dist(ck, a);
      if (nearOther) { cand[k] = null; continue; }
      const lim = stepPerFrame + speed * Math.max(0, t - anchor[k]!.t - 0.1);
      if (dist(ck, a) <= lim) { ok[k] = true; continue; }
      if (interp[k]) continue;
      const cd = cand[k];
      if (cd && dist(ck, cd.c) <= stepPerFrame + speed * (t - cd.t)) {
        cand[k] = { c: ck, t0: cd.t0, t };
        if (t - cd.t0 >= holdSec) ok[k] = true;
      } else cand[k] = { c: ck, t0: t, t };
    }
    for (const k of [0, 1]) {
      if (ok[k]) { if (!interp[k]) { anchor[k] = { c: c[k] as P, t }; cand[k] = null; } }
      else if (poses[k]) hide[i][k] = true;
    }
  }
  return hide;
}

/**
 * 画面に描く①②の骨格。guardTracks で隠したコマのうち、短い抜け（maxGapSec 秒まで）で、
 * 前後の描けるコマが同じ人として続いている（間の時間に見合う距離しか離れていない）ときだけ、
 * 前後の骨格を時間でつないで出す。サーバーが一瞬だけ相手を①として出したコマで、骨格が消えないようにするため。
 * 長い抜けは、その人の骨格がデータに無いので出さない。
 */
export function displayPoses(
  frames: Frame[] | null | undefined,
  hide: [boolean, boolean][],
  { maxGapSec = 0.5, stepPerFrame = 0.12, speed = 0.8 }: { maxGapSec?: number; stepPerFrame?: number; speed?: number } = {},
): [any, any][] {
  if (!Array.isArray(frames)) return [];
  const n = frames.length;
  const tAt = (i: number) => { const f: any = frames[i]; return typeof f?.source_time_sec === 'number' ? f.source_time_sec : i / 10; };
  const poseAt = (i: number, k: number) => { const f: any = frames[i]; return Array.isArray(f?.poses) ? f.poses[k] ?? null : null; };
  const out: [any, any][] = frames.map((_, i) => [hide[i]?.[0] ? null : poseAt(i, 0), hide[i]?.[1] ? null : poseAt(i, 1)]);
  for (const k of [0, 1]) {
    let i = 0;
    while (i < n) {
      if (!hide[i]?.[k]) { i++; continue; }
      let j = i; while (j < n && hide[j]?.[k]) j++;   // i..j-1 が隠したコマ
      const a = i - 1, b = j;
      const A = a >= 0 ? out[a][k] : null, B = b < n ? out[b][k] : null;
      const ca = center(A), cb = center(B);
      const gap = b < n && a >= 0 ? tAt(b) - tAt(a) : Infinity;
      if (A && B && ca && cb && !A.position_only === !B.position_only && gap <= maxGapSec
        && dist(ca, cb) <= stepPerFrame + speed * gap) {
        for (let m = i; m < j; m++) {
          const w = (tAt(m) - tAt(a)) / gap, P: any = {};
          for (const key of Object.keys(A)) {
            const pa = A[key], pb = B[key];
            if (pa && pb && typeof pa.x === 'number' && typeof pb.x === 'number') {
              P[key] = { ...pa, x: pa.x + (pb.x - pa.x) * w, y: pa.y + (pb.y - pa.y) * w, visibility: Math.min(pa.visibility ?? 1, pb.visibility ?? 1) };
            } else if (typeof pa === 'boolean') P[key] = pa;
          }
          out[m][k] = P;
        }
      }
      i = j;
    }
  }
  return out;
}
