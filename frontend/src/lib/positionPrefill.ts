// 骨格の番号は途中で入れ替わるため、腰の動きが最小になる組み合わせで①②をたどる。
// 人が付けた枠は強い手掛かりにし、迷う所には案を出さない。
import {
  WEAK_CONF, poseConf, poseIndex,
  type Pose, type PositionBox, type PositionItem, type PositionLabels, type Skeleton,
} from './labeling';
import { hip } from './gtScore';

type Pt = [number, number];
type State = 0 | 1; // 0: 元の [0,1]、1: 元の [1,0]

export type TrackedPlayerFrame = {
  poses: [Pose | null, Pose | null];
  source: [0 | 1 | null, 0 | 1 | null];
  hips: [Pt | null, Pt | null];
  heights: [number, number];
  uncertain: boolean;
};

export type PositionPrefillReport = { review: number; manual: number; filled: number };

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const visibleJoints = (pose: Pose | null | undefined) => Object.values(pose || {}).filter((p) =>
  p && Number.isFinite(p.x) && Number.isFinite(p.y) && (p.visibility == null || p.visibility >= .3));
const poseHeight = (pose: Pose | null | undefined) => {
  const ys = visibleJoints(pose).map((p) => p.y);
  return ys.length >= 2 ? Math.max(...ys) - Math.min(...ys) : 0;
};
const center = (b: PositionBox): Pt => [b.x + b.w / 2, b.y + b.h * .55];
const boxOf = (pose: Pose | null | undefined): PositionBox | null => {
  const joints = visibleJoints(pose);
  if (joints.length < 4) return null;
  const xs = joints.map((p) => p.x), ys = joints.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const w = x1 - x0, h = y1 - y0;
  if (w <= 0 || h <= 0) return null;
  const left = Math.max(0, x0 - w * .15), top = Math.max(0, y0 - h * .2);
  const right = Math.min(1, x1 + w * .15), bottom = Math.min(1, y1 + h * .05);
  return { x: left, y: top, w: right - left, h: bottom - top };
};
const iou = (a: PositionBox, b: PositionBox) => {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const intersection = x * y;
  return intersection / (a.w * a.h + b.w * b.h - intersection || 1);
};
const stateSources = (state: State): [0 | 1, 0 | 1] => state ? [1, 0] : [0, 1];

/** 人が付けた枠と最初の明瞭なコマを制約にして、全コマの①②をまとめて対応付ける。 */
export function trackSkeletonPlayers(skel: Skeleton, existing: PositionLabels['items'] = {}): TrackedPlayerFrame[] {
  const fps = skel.pose_fps || 10;
  const raw = skel.frames.map((frame) => {
    const poses: [Pose | null, Pose | null] = [frame?.poses?.[0] || null, frame?.poses?.[1] || null];
    return { poses, hips: [hip(poses[0]), hip(poses[1])] as [Pt | null, Pt | null], heights: [poseHeight(poses[0]), poseHeight(poses[1])] as [number, number] };
  });
  const forced = new Map<number, State>();

  // suggested ではない枠だけを人のアンカーとして使う。
  for (const [ts, item] of Object.entries(existing)) {
    const i = poseIndex(skel, Number(ts)), frame = raw[i];
    if (!frame?.hips[0] || !frame.hips[1]) continue;
    const boxes = (['p1', 'p2'] as const).map((who) => {
      const person = item?.[who];
      return person?.status === 'visible' && person.box && person.ai !== 'suggested' ? person.box : null;
    });
    if (!boxes[0] && !boxes[1]) continue;
    const score = (state: State) => {
      const sources = stateSources(state);
      return boxes.reduce((sum, box, who) => sum + (box ? dist(frame.hips[sources[who]]!, center(box)) : 0), 0);
    };
    forced.set(i, score(0) <= score(1) ? 0 : 1);
  }

  const firstClear = raw.findIndex((frame, i) => {
    if (!frame.hips[0] || !frame.hips[1]) return false;
    const status = skel.frames[i]?.status || [];
    const height = (frame.heights[0] + frame.heights[1]) / 2;
    return status[0] === 'tracked' && status[1] === 'tracked'
      && poseConf(frame.poses[0]) >= WEAK_CONF && poseConf(frame.poses[1]) >= WEAK_CONF
      && height > 0 && dist(frame.hips[0], frame.hips[1]) >= height * .5;
  });
  if (firstClear >= 0 && !forced.has(firstClear)) forced.set(firstClear, raw[firstClear].hips[0]![0] <= raw[firstClear].hips[1]![0] ? 0 : 1);

  // 2状態の動的計画法。各遷移で①②の腰移動の合計が小さい方を残す。
  const costs: [number, number][] = raw.map(() => [Infinity, Infinity]);
  const previous: [State, State][] = raw.map(() => [0, 0]);
  for (let i = 0; i < raw.length; i++) {
    for (const state of [0, 1] as State[]) {
      if (forced.has(i) && forced.get(i) !== state) continue;
      if (i === 0) { costs[i][state] = 0; continue; }
      for (const before of [0, 1] as State[]) {
        if (!Number.isFinite(costs[i - 1][before])) continue;
        const a = stateSources(before), b = stateSources(state);
        const complete = raw[i - 1].hips[a[0]] && raw[i - 1].hips[a[1]] && raw[i].hips[b[0]] && raw[i].hips[b[1]];
        const move = complete
          ? dist(raw[i - 1].hips[a[0]]!, raw[i].hips[b[0]]!) + dist(raw[i - 1].hips[a[1]]!, raw[i].hips[b[1]]!)
          : (before === state ? 0 : .001);
        const next = costs[i - 1][before] + move;
        if (next < costs[i][state]) { costs[i][state] = next; previous[i][state] = before; }
      }
    }
  }
  const states: State[] = raw.map(() => 0);
  if (raw.length) {
    states[raw.length - 1] = costs[raw.length - 1][0] <= costs[raw.length - 1][1] ? 0 : 1;
    for (let i = raw.length - 1; i > 0; i--) states[i - 1] = previous[i][states[i]];
  }

  const uncertain = raw.map((frame, i) => {
    if (!frame.hips[0] || !frame.hips[1]) return true;
    const height = (frame.heights[0] + frame.heights[1]) / 2;
    if (!height || dist(frame.hips[0], frame.hips[1]) < height * .5) return true;
    if (forced.has(i)) return false;
    if (i === 0) return true;
    const before = stateSources(states[i - 1]);
    if (!raw[i - 1].hips[before[0]] || !raw[i - 1].hips[before[1]]) return true;
    const direct = dist(raw[i - 1].hips[before[0]]!, frame.hips[0]!) + dist(raw[i - 1].hips[before[1]]!, frame.hips[1]!);
    const swapped = dist(raw[i - 1].hips[before[0]]!, frame.hips[1]!) + dist(raw[i - 1].hips[before[1]]!, frame.hips[0]!);
    return Math.abs(direct - swapped) < height * .15;
  });
  const radius = Math.ceil(fps);
  const nearUncertain = uncertain.map((_, i) => {
    for (let j = Math.max(0, i - radius); j <= Math.min(uncertain.length - 1, i + radius); j++) if (uncertain[j]) return true;
    return false;
  });

  return raw.map((frame, i) => {
    const source = stateSources(states[i]);
    return {
      poses: [frame.poses[source[0]], frame.poses[source[1]]], source,
      hips: [frame.hips[source[0]], frame.hips[source[1]]], heights: [frame.heights[source[0]], frame.heights[source[1]]],
      uncertain: nearUncertain[i],
    };
  });
}

const validPerson = (p: any) => !!p?.status && (p.status !== 'visible' || !!p.box);

export function prefillPositions(
  skel: Skeleton, times: number[], existing: PositionLabels['items'],
): { items: PositionLabels['items']; report: PositionPrefillReport } {
  const tracked = trackSkeletonPlayers(skel, existing);
  const fps = skel.pose_fps || 10;
  const jumps = tracked.map((frame, i) => {
    if (!i || !frame.hips[0] || !frame.hips[1] || !tracked[i - 1].hips[0] || !tracked[i - 1].hips[1]) return false;
    return ([0, 1] as const).some((who) => {
      const height = (frame.heights[who] + tracked[i - 1].heights[who]) / 2;
      return height > 0 && dist(frame.hips[who]!, tracked[i - 1].hips[who]!) >= height * .5;
    });
  });
  const hasJumpNear = (i: number) => {
    const r = Math.ceil(fps * .5);
    for (let j = Math.max(0, i - r); j <= Math.min(jumps.length - 1, i + r); j++) if (jumps[j]) return true;
    return false;
  };
  const items = { ...existing };
  let filled = 0;
  for (const t of times) {
    const key = t.toFixed(3), old = existing[key] || existing[String(Number(key))] || ({} as PositionItem);
    const i = poseIndex(skel, t), frame = tracked[i], statuses = skel.frames[i]?.status || [];
    if (!frame || frame.uncertain || hasJumpNear(i)) continue;
    const boxes = frame.poses.map(boxOf) as [PositionBox | null, PositionBox | null];
    const overlap = boxes[0] && boxes[1] ? iou(boxes[0], boxes[1]) : 0;
    if (overlap >= .25) continue;
    let row: any = { ...old };
    let changed = false;
    for (const who of [0, 1] as const) {
      const name = who ? 'p2' : 'p1';
      const source = frame.source[who];
      const confident = source != null && statuses[source] === 'tracked' && poseConf(frame.poses[who]) >= WEAK_CONF
        && !!boxes[who] && boxes[who]!.h >= .15;
      if (!validPerson(old[name]) && confident) {
        row[name] = { status: 'visible', box: boxes[who]!, ai: 'suggested' };
        changed = true; filled++;
      }
    }
    const bothConfident = ([0, 1] as const).every((who) => {
      const source = frame.source[who];
      return source != null && statuses[source] === 'tracked' && poseConf(frame.poses[who]) >= WEAK_CONF && boxes[who] && boxes[who]!.h >= .15;
    });
    if (!old.maai && bothConfident && frame.hips[0] && frame.hips[1]) {
      const dx = Math.abs(frame.hips[0][0] - frame.hips[1][0]);
      row.maai = dx > .35 ? 'toma' : dx > .2 ? 'issoku' : 'chikama';
      row.maai_ai = 'suggested'; changed = true;
    }
    if (changed) items[key] = row as PositionItem;
  }
  let review = 0, manual = 0;
  for (const t of times) {
    const row = items[t.toFixed(3)] || items[String(Number(t))];
    const blank = !validPerson(row?.p1) || !validPerson(row?.p2);
    if (blank) manual++;
    else if (row?.p1?.ai === 'suggested' || row?.p2?.ai === 'suggested' || row?.maai_ai === 'suggested') review++;
  }
  return { items, report: { review, manual, filled } };
}
