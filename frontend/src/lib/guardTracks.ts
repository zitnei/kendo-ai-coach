// 試合ビューアで、骨格が別の選手へ移って見えるのを防ぐ（表示だけ。骨格データ・採点・打突の判定は変えない）。
//
// サーバーの追跡は、①が見つからないコマで、写っている別の人（相手など）の骨格を①として出すことがある。
// 二人とも取った分析では、①と②がまるごと入れ替わったり、補間（interpolated）の骨格が誰もいない床の上を
// 流れていったりもする（47秒の動画の 7.8〜10.1秒: ①のデータが右の選手、②の補間が右から左へ流れる）。
//
// fixTracks のように骨格データを入れ替えて「直す」と、すれ違いで本当に左右が入れ替わる場面まで崩れる
// （正解のある6本で①②の向きが 84.9%→70.4%）。ここでは表示だけを決める:
// 人ごとに「最後に信用できた腰の位置（基準）」を持ち、各コマで、どのデータを①②として描くかを選ぶ。
//  - 自分の基準から、経過時間に見合う距離にいる骨格はそのまま描く（ゆっくりしたすれ違いはこれで続く）
//  - 相手の基準のほうがはっきり近い骨格は、一瞬（trustGapSec 秒まで）だけ描かない。それより長く続くなら、
//    選手が本当に左右を入れ替わった（打って抜けた・つば競りのあと）とみて、サーバーの骨格をそのまま描く。
//    サーバーは見た目で選手を見分けているので、時間がたったあとは位置よりサーバーのほうが当たる。
//    ただし、相手のデータと同じ人に重なっている骨格と、補間の骨格は描かない
//  - 位置だけを見て①②を入れ替えて描くことは、ふだんはしない（swap: true のときだけ）
//
// 2026-12-07 正解のある6本（選手の枠582件）で測った。前の作り（基準が古くなっても相手側の骨格を隠し続け、
// 位置で入れ替えて描く）は、選手が左右を入れ替わるたびに骨格を隠したまま戻らなくなっていた
// （1本で②を130秒間 隠し続けた例）:
//   サーバーの骨格そのまま      正しい選手に 71.5%・相手に 16.5%・別の人に 2.2%・出ていない  9.8%
//   前の作り                    正しい選手に 41.4%・相手に 21.1%・別の人に 1.5%・出ていない 35.9%
//   今の作り                    正しい選手に 71.5%・相手に 12.9%・別の人に 1.9%・出ていない 13.7%
// 測り方: node scripts/apply_guard_display.mjs → py backend/tools/score_display_stages.py
//  - 遠くへ飛んだ骨格でも、同じ所で holdSec 秒続き、相手の基準にも近くなければ受け入れ直す（カメラの切り替え）
//  - 補間の骨格は、基準の近く（1コマで動ける距離）にあるときだけ描き、基準は動かさない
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
  /** 入れ替えて描いてよいのは、その人の基準がこの秒数以内に見えているときだけ */
  swapMaxAgeSec?: number;
  /** 2つのデータが同じ人に乗っているとみなす腰の距離 */
  dupDist?: number;
  /** 自分の基準がこの秒数より古いときは、相手の基準に近くてもサーバーの骨格をそのまま信じる（0=ずっと隠す） */
  trustGapSec?: number;
  /** true で、1コマで相手の基準へ飛んだ骨格を相手の骨格として描く（正解6本では直した14件・壊した56件なので、ふだんは使わない） */
  swap?: boolean;
}

/** 各コマで ①・② として描くデータの番号（0=poses[0], 1=poses[1], null=描かない） */
export type Assign = [0 | 1 | null, 0 | 1 | null];

export function assignTracks(frames: Frame[] | null | undefined, opt: GuardOptions = {}): Assign[] {
  const { stepPerFrame = 0.12, speed = 0.8, holdSec = 0.6, margin = 0.02, swapMaxAgeSec = 1.5, dupDist = 0.06, trustGapSec = 0.25, swap = false } = opt;
  if (!Array.isArray(frames)) return [];
  const n = frames.length;
  // 「自分だけ」の分析（②が腰の位置だけ）かどうか
  const selfOnly = frames.some((f: any) => Array.isArray(f?.poses) && f.poses.some((p: any) => p?.position_only));
  const out: Assign[] = [];
  const anchor: ({ c: P; t: number } | null)[] = [null, null];
  const cand: ({ c: P; t0: number; t: number } | null)[] = [null, null];
  for (let i = 0; i < n; i++) {
    const f: any = frames[i];
    const t = typeof f?.source_time_sec === 'number' ? f.source_time_sec : i / 10;
    const poses: any[] = Array.isArray(f?.poses) ? f.poses : [];
    const c = [center(poses[0]), center(poses[1])];
    const interp = [0, 1].map((j) => f?.status?.[j] === 'interpolated');
    const lim = (k: number) => stepPerFrame + speed * Math.max(0, t - (anchor[k]?.t ?? t) - 0.1);

    // 飛んだ先で続いている候補（自分のデータだけ。受け入れ直しに使う）
    const held = [false, false];
    for (const k of [0, 1]) {
      const ck = c[k], a = anchor[k]?.c, oa = anchor[1 - k]?.c;
      if (!ck || !a || interp[k]) continue;
      if (dist(ck, a) <= lim(k) || (oa && dist(ck, oa) + margin < dist(ck, a))) { cand[k] = null; continue; }
      const cd = cand[k];
      if (cd && dist(ck, cd.c) <= stepPerFrame + speed * (t - cd.t)) {
        cand[k] = { c: ck, t0: cd.t0, t };
        held[k] = t - cd.t0 >= holdSec;
      } else cand[k] = { c: ck, t0: t, t };
    }

    // データ j を人 k として描いてよいか（よければ距離、だめなら null）
    const fit = (j: number, k: number): number | null => {
      const cj = c[j];
      if (!cj) return null;
      const a = anchor[k]?.c, oa = anchor[1 - k]?.c;
      if (j !== k) {
        // 入れ替え（swap: true のときだけ）: 二人とも取った分析で、その人の基準が新しく、補間でない骨格だけ
        // （もう一人が長く見えていなくても、その人の続きとして描ける）
        if (!swap || selfOnly || interp[j] || !a) return null;
        if (t - anchor[k]!.t > swapMaxAgeSec) return null;
        const d = dist(cj, a);
        return d <= lim(k) && (!oa || d + margin < dist(cj, oa)) ? d : null;
      }
      if (!a) return !interp[j] && !(oa && dist(cj, oa) < 0.06) ? 0 : null;
      const d = dist(cj, a);
      if (oa && dist(cj, oa) + margin < d) {                       // 相手の基準のほうが近い
        const co = c[1 - k];
        const dup = !!co && dist(cj, co) < dupDist;                 // 相手のデータと同じ人に乗っている
        const stale = trustGapSec > 0 && t - anchor[k]!.t > trustGapSec;
        return stale && !interp[j] && !dup ? d : null;
      }
      if (interp[j]) return d <= stepPerFrame ? d : null;          // 補間は基準の近くだけ
      if (d <= lim(k)) return d;
      return held[k] ? d : null;                                   // カメラの切り替えなど
    };

    // ①②それぞれに、どのデータを描くか（描ける人の数が多い組み合わせ、同じなら距離の合計が小さいもの。
    // 入れ替えには少し不利な点を足して、迷ったら入れ替えない）
    let best: Assign = [null, null], bestN = -1, bestCost = Infinity;
    for (const s0 of [0, 1, null] as const) {
      for (const s1 of [0, 1, null] as const) {
        if (s0 != null && s0 === s1) continue;
        const f0 = s0 == null ? 0 : fit(s0, 0), f1 = s1 == null ? 0 : fit(s1, 1);
        if (f0 == null || f1 == null) continue;
        const cnt = (s0 != null ? 1 : 0) + (s1 != null ? 1 : 0);
        const cost = f0 + f1 + (s0 === 1 ? 0.03 : 0) + (s1 === 0 ? 0.03 : 0);
        if (cnt > bestN || (cnt === bestN && cost < bestCost)) { best = [s0, s1]; bestN = cnt; bestCost = cost; }
      }
    }
    out.push(best);
    for (const k of [0, 1]) {
      const s = best[k];
      if (s != null && !interp[s]) { anchor[k] = { c: c[s] as P, t }; cand[k] = null; }
    }
  }
  return out;
}

/** 各コマの [①を隠す, ②を隠す]（そのコマの①②のデータを、そのまま描かないとき true） */
export function guardTracks(frames: Frame[] | null | undefined, opt: GuardOptions = {}): [boolean, boolean][] {
  if (!Array.isArray(frames)) return [];
  return assignTracks(frames, opt).map((a, i) => {
    const ps: any[] = Array.isArray((frames[i] as any)?.poses) ? (frames[i] as any).poses : [];
    return [!!ps[0] && a[0] !== 0, !!ps[1] && a[1] !== 1];
  });
}

/**
 * 画面に描く①②の骨格。assignTracks で選んだデータを描き、描けないコマのうち短い抜け（maxGapSec 秒まで）で、
 * 前後の描けるコマが同じ人として続いている（間の時間に見合う距離しか離れていない）ときだけ、
 * 前後の骨格を時間でつないで出す。サーバーが一瞬だけ相手を①として出したコマで、骨格が消えないようにするため。
 * 長い抜けは、その人の骨格がデータに無いので出さない。つないだ骨格には estimated: true を付ける（実測ではない）。
 */
export function displayPoses(
  frames: Frame[] | null | undefined,
  assign: Assign[],
  { maxGapSec = 0.5, stepPerFrame = 0.12, speed = 0.8 }: { maxGapSec?: number; stepPerFrame?: number; speed?: number } = {},
): [any, any][] {
  if (!Array.isArray(frames)) return [];
  const n = frames.length;
  const tAt = (i: number) => { const f: any = frames[i]; return typeof f?.source_time_sec === 'number' ? f.source_time_sec : i / 10; };
  const poseAt = (i: number, j: number | null) => { const f: any = frames[i]; return j != null && Array.isArray(f?.poses) ? f.poses[j] ?? null : null; };
  const out: [any, any][] = frames.map((_, i) => [poseAt(i, assign[i]?.[0] ?? null), poseAt(i, assign[i]?.[1] ?? null)]);
  for (const k of [0, 1]) {
    let i = 0;
    while (i < n) {
      if (out[i][k]) { i++; continue; }
      let j = i; while (j < n && !out[j][k]) j++;   // i..j-1 が描けないコマ
      const a = i - 1, b = j;
      const A = a >= 0 ? out[a][k] : null, B = b < n ? out[b][k] : null;
      const ca = center(A), cb = center(B);
      const gap = b < n && a >= 0 ? tAt(b) - tAt(a) : Infinity;
      if (A && B && ca && cb && !A.position_only === !B.position_only && gap <= maxGapSec
        && dist(ca, cb) <= stepPerFrame + speed * gap) {
        for (let m = i; m < j; m++) {
          const w = (tAt(m) - tAt(a)) / gap, Q: any = {};
          for (const key of Object.keys(A)) {
            const pa = A[key], pb = B[key];
            if (pa && pb && typeof pa.x === 'number' && typeof pb.x === 'number') {
              Q[key] = { ...pa, x: pa.x + (pb.x - pa.x) * w, y: pa.y + (pb.y - pa.y) * w, visibility: Math.min(pa.visibility ?? 1, pb.visibility ?? 1) };
            } else if (typeof pa === 'boolean') Q[key] = pa;
          }
          Q.estimated = true;   // 画面で実測の骨格と見分ける（点線で描く）
          out[m][k] = Q;
        }
      }
      i = j;
    }
  }
  return out;
}
