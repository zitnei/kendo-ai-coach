import { inSpans, poseIndex, STRIKE_TOL, type Pose, type PositionLabels, type Skeleton, type StrikeLabels, type StrikeMark } from './labeling';

export type TrackingClass = 'correct' | 'wrong_person' | 'missing';
export type PlayerTrackingScore = {
  denominator: number; correct: number; wrong_person: number; missing: number; swaps: number;
  by_status: Record<string, { total: number; correct: number; wrong_person: number; missing: number }>;
};
export type TrackingScore = { p1: PlayerTrackingScore; p2: PlayerTrackingScore };
export const hip = (p?: Pose | null): [number, number] | null => {
  const a = p?.left_hip, b = p?.right_hip;
  if (a && b) return [(a.x + b.x) / 2, (a.y + b.y) / 2];
  return a ? [a.x, a.y] : b ? [b.x, b.y] : null;
};
const blank = (): PlayerTrackingScore => ({ denominator: 0, correct: 0, wrong_person: 0, missing: 0, swaps: 0, by_status: {} });
export const inside = (p: [number, number], b: { x: number; y: number; w: number; h: number }) => {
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
      if (gt.ai === 'suggested') continue;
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

/** 正解のコマごとに、アプリの①②が合っていたかを返す（scoreTracking と同じ決まり）。 */
export type TrackingScene = { t: number; who: 'p1' | 'p2'; cls: TrackingClass; frame: number; swapped: boolean };
export function trackingScenes(positions: PositionLabels, skeleton: Skeleton): TrackingScene[] {
  const out: TrackingScene[] = [];
  for (const [ts, item] of Object.entries(positions.items).sort((a, b) => Number(a[0]) - Number(b[0]))) {
    const fi = poseIndex(skeleton, Number(ts)), frame = skeleton.frames[fi];
    for (const [who, pi] of [['p1', 0], ['p2', 1]] as const) {
      const gt = item[who];
      if (gt.ai === 'suggested') continue;
      if (gt.status !== 'visible' && gt.status !== 'offscreen' && gt.status !== 'not_yet_visible') continue;
      const me = hip(frame?.poses?.[pi]);
      const cls: TrackingClass = gt.status !== 'visible' || !gt.box || !me ? 'missing' : inside(me, gt.box) ? 'correct' : 'wrong_person';
      // 別の人のうち、相手の四角に入っている＝①と②の番号が入れ替わっている
      const otherBox = item[who === 'p1' ? 'p2' : 'p1'];
      const swapped = cls === 'wrong_person' && !!me && otherBox?.status === 'visible' && otherBox.ai !== 'suggested' && !!otherBox.box && inside(me, otherBox.box);
      out.push({ t: Number(ts), who, cls, frame: fi, swapped });
    }
  }
  return out;
}

export type DetectedStrike = { t: number; side?: 'L' | 'R'; player?: number; frame?: number };
export type StrikeScore = { truth: number; detected: number; hits: number; missed: number; extra: number; precision: number; recall: number; f1: number };
/** 正解の打突とアプリが見つけた打突を、近い順に1対1で結ぶ（scoreStrikes と答え合わせ画面で共用）。 */
export function matchStrikes(labels: StrikeLabels, detected: DetectedStrike[], skeleton: Skeleton, tol = STRIKE_TOL) {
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
  const gs = new Set<object>(), ds = new Set<object>(), pairs: { g: StrikeMark; d: DetectedStrike & { side?: 'L' | 'R' } }[] = [];
  for (const x of candidates) if (!gs.has(x.g) && !ds.has(x.d)) { gs.add(x.g); ds.add(x.d); pairs.push({ g: x.g, d: x.d }); }
  return { truth, det, pairs, missed: truth.filter((g) => !gs.has(g)), extra: det.filter((d) => !ds.has(d)) };
}

export function scoreStrikes(labels: StrikeLabels, detected: DetectedStrike[], skeleton: Skeleton, tol = STRIKE_TOL): StrikeScore {
  const { truth, det, pairs } = matchStrikes(labels, detected, skeleton, tol);
  const hits = pairs.length;
  const precision = det.length ? hits / det.length : (truth.length ? 0 : 1), recall = truth.length ? hits / truth.length : 1;
  return { truth: truth.length, detected: det.length, hits, missed: truth.length - hits, extra: det.length - hits,
    precision, recall, f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0 };
}

export type AgreementMetric = { agreement: number | null; kappa: number | null; n: number };
export type HumanAgreement = { time_f1: number; fields: Record<string, AgreementMetric>; positions: Record<'maai' | 'center', AgreementMetric> };
const metric = (pairs: [string, string][]): AgreementMetric => {
  const n = pairs.length;
  if (!n) return { agreement: null, kappa: null, n: 0 };
  const agree = pairs.filter(([a, b]) => a === b).length / n;
  const av = new Map<string, number>(), bv = new Map<string, number>();
  pairs.forEach(([a, b]) => { av.set(a, (av.get(a) || 0) + 1); bv.set(b, (bv.get(b) || 0) + 1); });
  const pe = [...new Set([...av.keys(), ...bv.keys()])].reduce((s, k) => s + ((av.get(k) || 0) / n) * ((bv.get(k) || 0) / n), 0);
  return { agreement: agree, kappa: pe === 1 ? (agree === 1 ? 1 : null) : (agree - pe) / (1 - pe), n };
};
const matchMarks = (a: StrikeMark[], b: StrikeMark[], tol: number) => {
  const candidates = a.flatMap(x => b.map(y => ({ x, y, dt: Math.abs(x.t - y.t) }))).filter(z => z.dt <= tol).sort((x, y) => x.dt - y.dt);
  const aa = new Set<StrikeMark>(), bb = new Set<StrikeMark>(), pairs: [StrikeMark, StrikeMark][] = [];
  for (const c of candidates) if (!aa.has(c.x) && !bb.has(c.y)) { aa.add(c.x); bb.add(c.y); pairs.push([c.x, c.y]); }
  return pairs;
};
export function scoreHumanAgreement(a: StrikeLabels, b: StrikeLabels, pa?: PositionLabels, pb?: PositionLabels, tol = STRIKE_TOL): HumanAgreement {
  const ar = a.reviewed || [], br = b.reviewed || [];
  const spans = ar.length && br.length ? ar.filter(([x, y]) => br.some(([u, v]) => Math.max(x, u) < Math.min(y, v))) : [];
  const am = a.marks.filter(m => !spans.length || inSpans(spans, m.t)), bm = b.marks.filter(m => !spans.length || inSpans(spans, m.t));
  const pairs = matchMarks(am, bm, tol), p = pairs.length / (bm.length || 1), r = pairs.length / (am.length || 1);
  const fields: Record<string, AgreementMetric> = {};
  for (const f of ['tech','cat','chance','zanshin','attacker','target','contact','ippon','timing','defense'] as const) {
    fields[f] = metric(pairs.flatMap(([x, y]) => x[f] && y[f] && x[f] !== 'unsure' && y[f] !== 'unsure' ? [[String(x[f]), String(y[f])] as [string,string]] : []));
  }
  const pos = (field: 'maai' | 'center') => metric(pa && pb ? Object.keys(pa.items).flatMap(t => pa.items[t]?.[field] && pb.items[t]?.[field] && pa.items[t][field] !== 'unsure' && pb.items[t][field] !== 'unsure' ? [[String(pa.items[t][field]), String(pb.items[t][field])] as [string,string]] : []) : []);
  return { time_f1: p + r ? 2 * p * r / (p + r) : 0, fields, positions: { maai: pos('maai'), center: pos('center') } };
}

export const appMaaiClass = (distance: number | null | undefined) => distance == null ? null : distance > .35 ? 'toma' : distance > .2 ? 'issoku' : distance > .1 ? 'chikama' : 'tsubazeri';
export function scoreAppPositions(labels: PositionLabels, skeleton: Skeleton, centerScore?: number | null) {
  let maaiN=0, maaiHit=0, p1=0, decided=0;
  for (const [ts,item] of Object.entries(labels.items)) {
    if (item.maai && item.maai !== 'unsure') { const f=skeleton.frames[poseIndex(skeleton,Number(ts))], a=hip(f?.poses?.[0]), b=hip(f?.poses?.[1]); const got=a&&b?appMaaiClass(Math.abs(a[0]-b[0])):null; if(got){maaiN++;if(got===item.maai)maaiHit++;} }
    if (item.center && item.center !== 'unsure' && item.center !== 'even') { decided++; if(item.center==='p1')p1++; }
  }
  const ratio=decided?p1/decided:null;
  return { maai:{accuracy:maaiN?maaiHit/maaiN:null,n:maaiN}, center:{accuracy:ratio!=null&&centerScore!=null?Math.max(0,1-Math.abs(centerScore/100-ratio)):null,human_p1_ratio:ratio,n:decided} };
}
