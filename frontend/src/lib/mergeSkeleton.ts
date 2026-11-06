// 正解データを全部まとめて（合体して）、①②の骨格を作り直す。
//
// 使う線: 「骨格を直す」で直した骨格（あれば）とアプリの骨格。1コマに最大4本の候補がある。
// 1) 人が四角を付けたコマ（約2.5秒ごと）: 選手ごとに、その四角に入っている線を選ぶ（＝確かな所）。
// 2) その間のコマ: 四角をまっすぐ動かして当てはめるのではなく（剣道は速く動くので四角が選手から外れる）、
//    前の確かなコマから「前のコマにいちばん近い線」をたどり、後ろの確かなコマからも同じようにたどって、
//    近い方の確かなコマからたどった結果を使う。
// 3) 確かなコマが前後どちらにも無い所は、元の線（直した骨格 → アプリ）と「骨格の判定」の入れ替えを使う。
import { hip, inside } from '@/lib/gtScore';
import type { Pose, PositionLabels, Skeleton, TrackLabels } from '@/lib/labeling';

export type MergeReport = {
  frames: number; anchored: number; followed: number; kept: number; lost: number; swappedByJudge: number; base: 'fixed' | 'app';
};

type Pt = [number, number];
const MAX_STEP = 0.09;   // 1コマ（0.1秒）で動ける距離（画面の幅を1として）。これより遠い線には乗り移らない
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** 体の大きさ（見えている関節の上下の幅）。座っている観客と、立っている選手を見分けるのに使う */
const sizeOf = (p: Pose): number => {
  const ys = Object.values(p).filter((j: any) => j && typeof j.y === 'number' && (j.visibility == null || j.visibility > 0.3)).map((j: any) => j.y as number);
  return ys.length >= 4 ? Math.max(...ys) - Math.min(...ys) : 0;
};
type Cand = { pose: Pose; at: Pt; size: number; id: string };
/** たどる目印（四角の中に線が無いときは、四角の位置そのものを目印にする） */
type Mark = { at: Pt; size: number; id: string };
const NULL_COST = 0.04;  // 線が見つからないコマは、遠くの人に飛び移るより「空ける」方を選ぶ

const posesOf = (s: Skeleton | null | undefined, i: number): (Pose | null)[] => {
  const f = s?.frames[Math.max(0, Math.min((s?.frames.length || 1) - 1, i))];
  return [f?.poses?.[0] ?? null, f?.poses?.[1] ?? null];
};

/** そのコマの候補（直した骨格 → アプリの骨格。ほぼ同じ所の線は1本にまとめる） */
function poolAt(app: Skeleton, fixed: Skeleton | null | undefined, i: number, appScale: number): Cand[] {
  const out: Cand[] = [];
  const all = [...(fixed ? posesOf(fixed, i).map((p, k) => [p, `f${k}`] as const) : []), ...posesOf(app, Math.round(i * appScale)).map((p, k) => [p, `a${k}`] as const)];
  for (const [p, id] of all) {
    const at = hip(p);
    if (p && at && !out.some((o) => dist(o.at, at) < 0.015)) out.push({ pose: p, at, size: sizeOf(p), id });
  }
  return out;
}

/** 人が四角を付けたコマ → { コマ番号: [①の線, ②の線] }（四角に入る線が無ければ null） */
function anchorsOf(positions: PositionLabels, fps: number, frames: number, pool: (i: number) => Cand[]) {
  const out = new Map<number, (Mark | null)[]>();
  for (const [ts, item] of Object.entries(positions.items)) {
    const i = Math.round(Number(ts) * fps);
    if (i < 0 || i >= frames) continue;
    const cands = pool(i), pick: (Mark | null)[] = [null, null];
    const boxes = (['p1', 'p2'] as const).map((who) => (
      item[who]?.status === 'visible' && item[who].ai !== 'suggested' ? item[who].box : undefined
    ));
    // 2人の組み合わせをまとめて決める。四角が重なる（つばぜり合い）ときも、2本とも自分の四角に入る組を選ぶ
    let best: [number, number] = [-1, -1], bs = -Infinity;
    for (let a = -1; a < cands.length; a++) for (let b = -1; b < cands.length; b++) {
      if (a >= 0 && a === b) continue;
      let sc = 0;
      for (const [k, j] of [[0, a], [1, b]] as const) {
        const box = boxes[k];
        if (j < 0 || !box) continue;
        if (!inside(cands[j].at, box)) { sc = -Infinity; break; }
        // 1本しか無く両方の四角に入るときは、これまでどおり①を先にする
        sc += 10 - dist(cands[j].at, [box.x + box.w / 2, box.y + box.h / 2]) + (k === 0 ? 0.5 : 0);
      }
      if (sc > bs) { bs = sc; best = [a, b]; }
    }
    boxes.forEach((box, k) => {
      if (!box) return;
      const j = best[k];
      if (j >= 0) { pick[k] = cands[j]; return; }
      // このコマだけ線が取れていない（しゃがんでいる・前の人に隠れた）ときは、前後0.2秒の四角の中の線を目印にする
      const other = j < 0 && best[1 - k] >= 0 ? cands[best[1 - k]] : null;
      for (const d of [1, -1, 2, -2]) {
        if (i + d < 0 || i + d >= frames) continue;
        const near = pool(i + d).find((c) => inside(c.at, box) && (!other || dist(c.at, other.at) > 0.03));
        if (near) { pick[k] = { at: near.at, size: near.size, id: '' }; return; }
      }
      pick[k] = { at: [box.x + box.w / 2, box.y + box.h * 0.55], size: box.h * 0.85, id: '' };
    });
    if (pick[0] || pick[1]) out.set(i, pick);
  }
  return out;
}

/** start から dir の向きに、前のコマにいちばん近い線をたどる（2人が同じ線を取らないようにする） */
function follow(start: number, end: number, dir: 1 | -1, seed: (Mark | null)[], pool: (i: number) => Cand[]) {
  const res = new Map<number, (Pose | null)[]>();
  const cur: (Mark | null)[] = [...seed];
  const miss = [0, 0];
  for (let i = start; dir > 0 ? i <= end : i >= end; i += dir) {
    const cands = pool(i), pick: (Pose | null)[] = [null, null];
    // 2人の組み合わせをまとめて決める（合計の距離がいちばん小さい組）
    let best: [number, number] = [-1, -1], bd = Infinity;
    for (let a = -1; a < cands.length; a++) for (let b = -1; b < cands.length; b++) {
      if (a >= 0 && a === b) continue;
      let d = 0;
      for (const [k, j] of [[0, a], [1, b]] as const) {
        if (!cur[k]) { d += j >= 0 ? 1 : 0; continue; }
        const lim = MAX_STEP * (1 + miss[k]);
        if (j < 0) { d += NULL_COST * (1 + 0.5 * miss[k]); continue; }
        const c = cands[j], raw = dist(c.at, cur[k]!.at);
        const dd = raw;
        // 大きさが急に変わる線（座っている観客・遠くの人）には乗り移らない
        const ratio = cur[k]!.size && c.size ? c.size / cur[k]!.size : 1;
        d += raw > lim || ratio < 0.65 || ratio > 1.55 ? Infinity : dd + 0.15 * Math.abs(Math.log(ratio));
      }
      if (d < bd) { bd = d; best = [a, b]; }
    }
    best.forEach((j, k) => {
      if (j >= 0 && cur[k]) { pick[k] = cands[j].pose; cur[k] = { ...cands[j], size: cands[j].size || cur[k]!.size }; miss[k] = 0; } else miss[k] = Math.min(miss[k] + 1, 5);
    });
    res.set(i, pick);
  }
  return res;
}

export function mergeSkeleton(app: Skeleton, positions: PositionLabels, tracking?: TrackLabels | null, fixed?: Skeleton | null): { skel: Skeleton; report: MergeReport } {
  const base = fixed || app;
  const fps = base.pose_fps || 10;
  const appScale = (app.pose_fps || 10) / fps;
  const n = base.frames.length;
  const cache = new Map<number, Cand[]>();
  const pool = (i: number) => { if (!cache.has(i)) cache.set(i, poolAt(app, fixed, i, appScale)); return cache.get(i)!; };
  const anchors = anchorsOf(positions, fps, n, pool);
  const keys = [...anchors.keys()].sort((a, b) => a - b);
  const judged = Object.values(tracking?.items || {}).filter((x) => x.verdict === 'swapped').map((x) => x.t);
  const report: MergeReport = { frames: n, anchored: keys.length, followed: 0, kept: 0, lost: 0, swappedByJudge: 0, base: fixed ? 'fixed' : 'app' };

  // 確かなコマの間を、前からも後ろからもたどる
  const fwd = new Map<number, (Pose | null)[]>(), bwd = new Map<number, (Pose | null)[]>();
  keys.forEach((k, idx) => {
    const next = keys[idx + 1] ?? n - 1, prev = keys[idx - 1] ?? 0;
    follow(k, next, 1, anchors.get(k)!, pool).forEach((v, i) => fwd.set(i, v));
    follow(k, prev, -1, anchors.get(k)!, pool).forEach((v, i) => bwd.set(i, v));
  });
  const nearest = (i: number) => {
    let prev = -Infinity, next = Infinity;
    for (const k of keys) { if (k <= i) prev = k; else { next = k; break; } }
    return { prev, next };
  };

  const frames = base.frames.map((frame, i) => {
    const own = posesOf(base, i);
    if (keys.length) {
      const { prev, next } = nearest(i);
      const useFwd = i - prev <= next - i;
      const a = (useFwd ? fwd : bwd).get(i), b = (useFwd ? bwd : fwd).get(i);
      if (a || b) {
        const out = [0, 1].map((k) => a?.[k] ?? b?.[k] ?? null);
        // 前と後ろを混ぜたせいで①②が同じ線になったら、遠い方からもらった線を捨てる（1本を2人に使わない）
        const h0 = hip(out[0]), h1 = hip(out[1]);
        if (out[0] && out[1] && (out[0] === out[1] || (h0 && h1 && dist(h0, h1) < 0.015))) {
          const fromFar = [0, 1].map((k) => !a?.[k] && !!b?.[k]);
          out[fromFar[0] && !fromFar[1] ? 0 : 1] = null;
        }
        // どちらからもたどれなかったコマは線を出さない（近くの別の人の線を出すより、空ける方が正しい）
        out.forEach((p) => { if (p) report.followed++; else report.lost++; });
        return { ...frame, poses: out, status: out.map((p) => (p ? 'tracked' : 'undetected')) };
      }
    }
    report.kept++;
    const swap = judged.some((jt) => Math.abs(jt - i / fps) <= 0.5);
    if (swap) report.swappedByJudge++;
    const st = [frame?.status?.[0] ?? (own[0] ? 'tracked' : 'undetected'), frame?.status?.[1] ?? (own[1] ? 'tracked' : 'undetected')];
    return { ...frame, poses: swap ? [own[1], own[0]] : own, status: swap ? [st[1], st[0]] : st };
  });
  return { skel: { ...base, frames }, report };
}
