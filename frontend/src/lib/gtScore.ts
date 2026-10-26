import { inSpans, poseIndex, STRIKE_TOL, type Pose, type PositionLabels, type Skeleton, type StrikeLabels } from './labeling';

export type TrackingClass = 'correct' | 'wrong_person' | 'missing';
export type PlayerTrackingScore = {
  denominator: number; correct: number; wrong_person: number; missing: number; swaps: number;
  by_status: Record<string, { total: number; correct: number; wrong_person: number; missing: number }>;
};
export type TrackingScore = { p1: PlayerTrackingScore; p2: PlayerTrackingScore };
const hip = (p?: Pose | null): [number, number] | null => {
  const a = p?.left_hip, b = p?.right_hip;
  if (a && b) return [(a.x + b.x) / 2, (a.y + b.y) / 2];
  return a ? [a.x, a.y] : b ? [b.x, b.y] : null;
};
const blank = (): PlayerTrackingScore => ({ denominator: 0, correct: 0, wrong_person: 0, missing: 0, swaps: 0, by_status: {} });
const inside = (p: [number, number], b: { x: number; y: number; w: number; h: number }) => {
  const pad = b.h * .15;
  return p[0] >= b.x - pad && p[0] <= b.x + b.w + pad && p[1] >= b.y - pad && p[1] <= b.y + b.h + pad;
};
export function scoreTracking(positions: PositionLabels, skeleton: Skeleton): TrackingScore {
  const out = { p1: blank(), p2: blank() };
  const previous: Record<'p1' | 'p2', TrackingClass | null> = { p1: null, p2: null };
  for (const [ts, item] of Object.entries(positions.items).sort((a, b) => Number(a[0]) - Number(b[0]))) {
    const frame = skeleton.frames[poseIndex(skeleton, Number(ts))];
    for (const [who, pi] of [['p1', 0], ['p2', 1]] as const) {
      const gt = item[who];
      if (gt.status !== 'visible' && gt.status !== 'offscreen' && gt.status !== 'not_yet_visible') continue;
      const score = out[who]; score.denominator++;
      const status = frame?.status?.[pi] || (frame?.poses?.[pi] ? 'tracked' : 'undetected');
      const bucket = score.by_status[status] ||= { total: 0, correct: 0, wrong_person: 0, missing: 0 }; bucket.total++;
      const me = hip(frame?.poses?.[pi]), other = hip(frame?.poses?.[1 - pi]);
      let cls: TrackingClass;
      if (gt.status !== 'visible' || !gt.box || !me) cls = 'missing';
      else if (inside(me, gt.box)) cls = 'correct';
      else if (other && inside(other, gt.box)) cls = 'wrong_person';
      else cls = 'wrong_person';
      score[cls]++; bucket[cls]++;
      if (previous[who] !== 'wrong_person' && cls === 'wrong_person') score.swaps++;
      previous[who] = cls;
    }
  }
  return out;
}

export type DetectedStrike = { t: number; side?: 'L' | 'R'; player?: number; frame?: number };
export type StrikeScore = { truth: number; detected: number; hits: number; missed: number; extra: number; precision: number; recall: number; f1: number };
export function scoreStrikes(labels: StrikeLabels, detected: DetectedStrike[], skeleton: Skeleton, tol = STRIKE_TOL): StrikeScore {
  const sideAt = (d: DetectedStrike): 'L' | 'R' | undefined => {
    if (d.side) return d.side;
    if (d.player == null) return undefined;
    const f = skeleton.frames[d.frame ?? poseIndex(skeleton, d.t)], a = hip(f?.poses?.[d.player]), b = hip(f?.poses?.[1 - d.player]);
    return a && b ? (a[0] < b[0] ? 'L' : 'R') : undefined;
  };
  const truth = labels.marks.filter((m) => inSpans(labels.reviewed, m.t, .01));
  const det = detected.filter((d) => inSpans(labels.reviewed, d.t)).map((d) => ({ ...d, side: sideAt(d) }));
  const candidates = truth.flatMap((g) => det.map((d) => ({ g, d, dt: Math.abs(g.t - d.t) })))
    .filter((x) => x.dt <= tol && (!x.d.side || x.d.side === x.g.side)).sort((a, b) => a.dt - b.dt);
  const gs = new Set<object>(), ds = new Set<object>(); let hits = 0;
  for (const x of candidates) if (!gs.has(x.g) && !ds.has(x.d)) { gs.add(x.g); ds.add(x.d); hits++; }
  const precision = det.length ? hits / det.length : (truth.length ? 0 : 1), recall = truth.length ? hits / truth.length : 1;
  return { truth: truth.length, detected: det.length, hits, missed: truth.length - hits, extra: det.length - hits,
    precision, recall, f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0 };
}
