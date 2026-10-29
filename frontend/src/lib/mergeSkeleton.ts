// 正解データを全部まとめて（合体して）、①②の骨格を作り直す。
// 使う骨格: 「骨格を直す」で直した骨格（あれば）と、アプリの骨格。
// 1) 選手の位置（①②の四角）がある所: 選手ごとに、その選手の四角に入っている線を
//    直した骨格 → アプリの骨格 の順に探して使う（P1/P2 の番号がちがっていてもよい）。
//    どれも入っていなければ、元の線をそのまま残す（消すと、どこが外れたか見えなくなるため）。
// 2) 四角が無い所: 元の骨格に、「骨格の判定」で「入れ替わっている」と答えたコマの前後だけ入れ替える。
import { boxesAt } from '@/components/labeling/PoseVideo';
import { hip, inside } from '@/lib/gtScore';
import type { Pose, PositionLabels, Skeleton, TrackLabels } from '@/lib/labeling';

export type MergeReport = {
  frames: number; fromFixed: number; fromApp: number; swappedByJudge: number; offBox: number; base: 'fixed' | 'app';
};

const posesOf = (s: Skeleton | null | undefined, i: number): (Pose | null)[] => {
  const f = s?.frames[i];
  return [f?.poses?.[0] ?? null, f?.poses?.[1] ?? null];
};

export function mergeSkeleton(app: Skeleton, positions: PositionLabels, tracking?: TrackLabels | null, fixed?: Skeleton | null): { skel: Skeleton; report: MergeReport } {
  const base = fixed || app;
  const fps = base.pose_fps || 10;
  const appScale = (app.pose_fps || 10) / fps;
  const judged = Object.values(tracking?.items || {}).filter((x) => x.verdict === 'swapped').map((x) => x.t);
  const report: MergeReport = { frames: base.frames.length, fromFixed: 0, fromApp: 0, swappedByJudge: 0, offBox: 0, base: fixed ? 'fixed' : 'app' };

  const frames = base.frames.map((frame, i) => {
    const t = i / fps;
    const own = posesOf(base, i);
    const boxes = boxesAt(positions, t);
    if (boxes && (boxes.p1 || boxes.p2)) {
      // 候補: 直した骨格の2本 → アプリの骨格の2本（同じ時刻のコマ）
      const pool: { pose: Pose; from: 'fixed' | 'app' }[] = [];
      if (fixed) posesOf(fixed, i).forEach((p) => p && pool.push({ pose: p, from: 'fixed' }));
      posesOf(app, Math.round(i * appScale)).forEach((p) => p && pool.push({ pose: p, from: 'app' }));
      const used = new Set<Pose>();
      const out: (Pose | null)[] = [null, null];
      const status: string[] = ['undetected', 'undetected'];
      (['p1', 'p2'] as const).forEach((who, k) => {
        const box = boxes[who];
        const found = box ? pool.find((c) => !used.has(c.pose) && hip(c.pose) && inside(hip(c.pose)!, box)) : undefined;
        if (found) {
          used.add(found.pose); out[k] = found.pose; status[k] = 'tracked';
          if (found.from === 'fixed') report.fromFixed++; else report.fromApp++;
        }
      });
      // 四角に入る線が無かった選手は、元の線を残す（四角が無い選手も同じ）
      (['p1', 'p2'] as const).forEach((who, k) => {
        if (out[k]) return;
        const keep = own[k] && !used.has(own[k]!) ? own[k] : null;
        out[k] = keep; status[k] = keep ? 'tracked' : 'undetected';
        if (boxes[who] && keep) report.offBox++;
      });
      return { ...frame, poses: out, status };
    }
    const swap = judged.some((jt) => Math.abs(jt - t) <= 0.5);
    if (swap) report.swappedByJudge++;
    const st = [frame?.status?.[0] ?? (own[0] ? 'tracked' : 'undetected'), frame?.status?.[1] ?? (own[1] ? 'tracked' : 'undetected')];
    return { ...frame, poses: swap ? [own[1], own[0]] : own, status: swap ? [st[1], st[0]] : st };
  });
  return { skel: { ...base, frames }, report };
}
