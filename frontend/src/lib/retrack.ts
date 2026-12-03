// 骨格の指し直し: 人が「このコマのこの人がP1（P2）」と指した所（アンカー）から、
// その人を前後のコマへ追いかけ直して、選手①②の骨格を作り直す。
//
// 材料は、各コマで見つかった「全員」の骨格（backend/tools/export_candidates.py の candidates）。
// 追いかけ方:
//   ・指した所から次に指した所の手前まで、前へ追う。最初に指した所より前は、後ろへ追う
//   ・次のコマで、位置が近く（体の高さに対して）、大きさが近く、服の色が近い人を選ぶ
//   ・見失ったら、少しずつ探す範囲を広げ、1.5秒見つからなければそこで止める（別人を拾わない）
//   ・2人が同じ人を選んだら、近い方だけ残す
//   ・最後に backend/stabilize.py と同じ仕上げ（重なったら出さない・短い抜けは前後からつなぐ）
import type { Pose, SkelFrame, Skeleton } from './labeling';

export type Cand = { cx: number; cy: number; h: number; pose: Pose; app: number[] };
export type Candidates = { video_name: string; pose_fps: number; frames: Cand[][] };
export type Anchor = { frame: number; role: 0 | 1; idx: number };

export function parseCandidates(text: string): Candidates {
  const d = JSON.parse(text);
  if (d?.kind !== 'candidates' || !Array.isArray(d.frames)) throw new Error('候補（candidates）のファイルではありません');
  const names: string[] = d.joints;
  const frames: Cand[][] = d.frames.map((f: any[]) => f.map(([cx, cy, h, js, app]: any) => {
    const pose: Pose = {};
    names.forEach((n, k) => {
      const x = js[k * 3], y = js[k * 3 + 1];
      if (typeof x === 'number' && typeof y === 'number') pose[n] = { x, y, visibility: js[k * 3 + 2] };
    });
    return { cx, cy, h, pose, app: app || [] };
  }));
  return { video_name: d.video_name, pose_fps: d.pose_fps || 10, frames };
}

const sim = (a: number[], b: number[]) =>
  (a.length && a.length === b.length ? a.reduce((s, x, i) => s + Math.sqrt(x * b[i]), 0) : null);

const LOST_MAX = 15;          // 1.5秒（10コマ/秒）見つからなければ追うのをやめる
const STEP_RADIUS = 0.35;     // 1コマで動いてよい距離（体の高さに対する比）
const SIZE_RANGE = [0.7, 1.45];
const REF_SIZE_RANGE = [0.75, 1.33];   // 本来の大きさから、ここまでしか外れない
const MIN_SIM = 0.35;         // 服の色がこれより違えば別人

type Pick = { idx: number; cost: number };

/** ある人（start のコマの idx）を、dir 方向に end まで追う。見失って止まったコマも返す。 */
function follow(c: Candidates, start: number, idx: number, end: number, dir: 1 | -1,
  exclude?: Map<number, Pick>): { picks: Map<number, Pick>; lostAt: number | null } {
  const out = new Map<number, Pick>();
  let cur = c.frames[start]?.[idx];
  if (!cur) return { picks: out, lostAt: null };
  out.set(start, { idx, cost: 0 });
  let app = cur.app;
  // その選手の本来の大きさ。ゆっくりとしか変えない（手前を横切る審判など、大きく写る人へ
  // 1コマずつ少しずつずれて乗り移るのを防ぐ）
  let refH = cur.h;
  let lost = 0;
  let lastSeen = start;
  for (let f = start + dir; dir > 0 ? f <= end : f >= end; f += dir) {
    // 見失っている間は探す範囲を少しずつ広げるが、体の高さの0.6倍までにとどめる（遠くの別人を拾わない）
    const r = Math.min(0.6, STEP_RADIUS * (1 + 0.1 * lost));
    let best: Pick | null = null;
    const other = exclude?.get(f)?.idx;
    (c.frames[f] || []).forEach((p, i) => {
      if (i === other) return;     // もう1人の選手が使っている人は選ばない
      const ratio = p.h / cur!.h;
      if (ratio < SIZE_RANGE[0] || ratio > SIZE_RANGE[1]) return;
      const refRatio = p.h / refH;
      if (refRatio < REF_SIZE_RANGE[0] || refRatio > REF_SIZE_RANGE[1]) return;
      const d = Math.hypot(p.cx - cur!.cx, p.cy - cur!.cy) / cur!.h;
      if (d > r) return;
      const s = sim(app, p.app);
      if (s != null && s < MIN_SIM) return;
      const cost = d + Math.abs(Math.log(ratio)) + (s == null ? 0.3 : 1 - s);
      if (!best || cost < best.cost) best = { idx: i, cost };
    });
    if (best) {
      out.set(f, best);
      cur = c.frames[f][(best as Pick).idx];
      // 服の色は少しずつだけ更新する（急に別人へ引っ張られないように）
      app = app.length === cur.app.length ? app.map((x, i) => 0.8 * x + 0.2 * cur!.app[i]) : cur.app;
      refH = 0.95 * refH + 0.05 * cur.h;
      lost = 0;
      lastSeen = f;
    } else if (++lost > LOST_MAX) return { picks: out, lostAt: lastSeen };
  }
  return { picks: out, lostAt: null };
}

/**
 * アンカーから選手①②の骨格を作る。
 * lost … その選手を見失って追うのをやめたコマ（ここから先は、人が指し直すまで骨格を出さない）
 */
export function retrack(c: Candidates, anchors: Anchor[], fills: number[] = []): {
  skel: Skeleton; info: { overlap: number; filled: number }; lost: number[][];
  /** コマごとに、P1・P2 に選んだ候補の番号（無ければ null）。要確認のコマ探しに使う */
  idx: (number | null)[][];
} {
  const n = c.frames.length;
  let picks: Map<number, Pick>[] = [new Map(), new Map()];
  let lost: number[][] = [[], []];
  const one = (role: 0 | 1, exclude?: Map<number, Pick>) => {
    const pk = new Map<number, Pick>();
    const ls: number[] = [];
    const as = anchors.filter((a) => a.role === role && c.frames[a.frame]?.[a.idx]).sort((a, b) => a.frame - b.frame);
    as.forEach((a, k) => {
      const end = k + 1 < as.length ? as[k + 1].frame - 1 : n - 1;
      const fw = follow(c, a.frame, a.idx, end, 1, exclude);
      fw.picks.forEach((v, f) => pk.set(f, v));
      if (fw.lostAt != null) ls.push(fw.lostAt);
      if (k === 0) {
        const bw = follow(c, a.frame, a.idx, 0, -1, exclude);
        bw.picks.forEach((v, f) => pk.set(f, v));
        if (bw.lostAt != null) ls.push(bw.lostAt);
      }
    });
    return { pk, ls };
  };
  // まずP1を追い、P1が使った人を外してP2を追う。最後にP2が使った人を外してP1を追い直す
  // （2人が同じ人を取り合って、片方が消えたり入れ替わったりしないように）
  const p1a = one(0);
  const p2 = one(1, p1a.pk);
  const p1 = one(0, p2.pk);
  picks = [p1.pk, p2.pk];
  lost = [p1.ls, p2.ls];
  // 指した所は必ずその人にする（追いかけた結果より優先）
  for (const a of anchors) if (c.frames[a.frame]?.[a.idx]) picks[a.role].set(a.frame, { idx: a.idx, cost: -1 });

  const frames: SkelFrame[] = [];
  const idx: (number | null)[][] = [[], []];
  for (let f = 0; f < n; f++) {
    const a = picks[0].get(f), b = picks[1].get(f);
    let pa = a ? c.frames[f][a.idx] : null;
    let pb = b ? c.frames[f][b.idx] : null;
    // 2人が同じ人を選んだら、近い方（指した方）だけ残す
    if (a && b && a.idx === b.idx) { if (a.cost <= b.cost) pb = null; else pa = null; }
    idx[0].push(pa ? a!.idx : null);
    idx[1].push(pb ? b!.idx : null);
    frames.push({ poses: [pa?.pose ?? null, pb?.pose ?? null], status: [pa ? 'tracked' : 'undetected', pb ? 'tracked' : 'undetected'] });
  }
  const info = stabilize(frames, c.pose_fps);
  // 人が「前後からつなぐ」と決めたコマ: 見つからない選手を、前後の骨格から推定で出す（5秒・速さの制限なし）
  for (const f of fills) {
    if (!frames[f] || frames[f].status?.[0] === 'clinch') continue;
    for (const k of [0, 1]) {
      if (frames[f].poses?.[k]) continue;
      let a = f - 1, b = f + 1;
      while (a >= 0 && !(frames[a].poses?.[k] && frames[a].status?.[k] !== 'interpolated')) a--;
      while (b < n && !(frames[b].poses?.[k] && frames[b].status?.[k] !== 'interpolated')) b++;
      const pa = a >= 0 ? frames[a].poses![k]! : null, pb = b < n ? frames[b].poses![k]! : null;
      const pose = pa && pb ? lerp(pa, pb, (f - a) / (b - a)) : (pa || pb);
      if (!pose) continue;
      frames[f].poses![k] = pose;
      frames[f].status![k] = 'interpolated';
    }
  }
  return { skel: { frames, pose_fps: c.pose_fps, video_name: c.video_name }, info, lost: lost.map((l) => l.sort((x, y) => x - y)), idx };
}

// ---- 仕上げ（backend/stabilize.py と同じ決まり） ----
const OVERLAP_IOU = 0.35, OVERLAP_CENTER = 0.25, FILL_MAX_SEC = 5, FILL_MAX_SPEED = 1.5;

function box(p: Pose | null | undefined) {
  if (!p) return null;
  const pts = Object.values(p).filter((j) => j && (j.visibility == null || j.visibility > 0.3));
  if (pts.length < 4) return null;
  const xs = pts.map((j) => j.x), ys = pts.map((j) => j.y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
function overlap(pa: Pose, pb: Pose) {
  const a = box(pa), b = box(pb);
  if (!a || !b) return false;
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = ix * iy;
  const u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
  if (u > 0 && inter / u >= OVERLAP_IOU) return true;
  const h = ((a[3] - a[1]) + (b[3] - b[1])) / 2;
  return Math.hypot((a[0] + a[2]) / 2 - (b[0] + b[2]) / 2, (a[1] + a[3]) / 2 - (b[1] + b[3]) / 2) < OVERLAP_CENTER * h;
}
function lerp(pa: Pose, pb: Pose, t: number): Pose {
  const out: Pose = {};
  for (const k of Object.keys(pa)) {
    const a = pa[k], b = pb[k];
    if (a && b) out[k] = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, visibility: Math.min(a.visibility ?? 1, b.visibility ?? 1) };
  }
  return out;
}
function stabilize(frames: SkelFrame[], fps: number) {
  let ov = 0, filled = 0;
  const isOv = frames.map((f) => {
    const [a, b] = f.poses || [];
    if (a && b && overlap(a, b)) { f.poses = [null, null]; f.status = ['clinch', 'clinch']; ov++; return true; }
    return false;
  });
  for (const k of [0, 1]) {
    const known = frames.map((f, i) => (f.poses?.[k] ? i : -1)).filter((i) => i >= 0);
    for (let j = 0; j + 1 < known.length; j++) {
      const a = known[j], b = known[j + 1];
      if (b - a <= 1 || b - a - 1 > FILL_MAX_SEC * fps) continue;
      const pa = frames[a].poses![k]!, pb = frames[b].poses![k]!;
      const ba = box(pa), bb = box(pb);
      if (!ba || !bb) continue;
      const h = ((ba[3] - ba[1]) + (bb[3] - bb[1])) / 2;
      const d = Math.hypot((ba[0] + ba[2] - bb[0] - bb[2]) / 2, (ba[1] + ba[3] - bb[1] - bb[3]) / 2);
      if (d > FILL_MAX_SPEED * h * ((b - a) / fps)) continue;
      for (let i = a + 1; i < b; i++) {
        if (isOv[i]) continue;
        frames[i].poses![k] = lerp(pa, pb, (i - a) / (b - a));
        frames[i].status![k] = 'interpolated';
        filled++;
      }
    }
  }
  return { overlap: ov, filled };
}

// ---- 人が見るべきコマ（要確認）を探す ----
// 「2人ともそろっている」だけでは飛ばさない。P1 が審判にすり替わっていても「そろって」見えるため。
// 飛ばすのは: 重なっているコマ（線を出さない）と、2人ともいて、まわりに紛らわしい人がいないコマ。
export type ReviewReason = 'missing' | 'interpolated' | 'after_clinch' | 'near_other' | 'close_pair' | 'jump' | 'spot';
export const REVIEW_TEXT: Record<ReviewReason, string> = {
  missing: '選手が見つからない（写っていないなら、このままでOK）',
  interpolated: '線を前後からつないだ所（推定）。選手に重なっているか確かめてください',
  after_clinch: '重なりが終わった直後。P1とP2が入れ替わっていないか確かめてください',
  near_other: '近くに別の人（審判など）がいる。線がその人に移っていないか確かめてください',
  close_pair: '2人が近い。P1とP2が入れ替わっていないか確かめてください',
  jump: '線が1コマで大きく動いた。別の人に移っていないか確かめてください',
  spot: '抜き取り確認。P1・P2が正しい選手に乗っているか確かめてください',
};
/** group … 1コマずつ見る場面のときの、その場面の始まりと終わり（まとめてOKにするため） */
export type ReviewStop = { start: number; end: number; reason: ReviewReason; group?: [number, number] };
// 骨格が消えた・飛んだ・重なりが終わった場面は、2人が正しく戻るまで1コマずつ止まる
const STEP_REASONS: ReviewReason[] = ['missing', 'interpolated', 'after_clinch', 'jump'];

const NEAR_OTHER = 0.45;   // 選手のまわり、体の高さのこの割合以内に別の人がいたら要確認
const CLOSE_PAIR = 0.5;    // 2人の中心がこれより近ければ要確認（重なり判定の手前）
const JUMP = 0.25;         // 1コマで体の高さのこの割合より動いたら要確認（踏み込みより速い）

/** 要確認のコマを、続いている所はひとまとめにして返す（ひとまとめごとに1回だけ止まる）。 */
/**
 * spotEvery … 自動で飛ばした所でも、このコマ数ごとに1回は止まる（抜き取り確認）。0 で止まらない、1 で毎コマ。
 */
export function reviewStops(c: Candidates, r: ReturnType<typeof retrack>, spotEvery = 0): ReviewStop[] {
  const fr = r.skel.frames;
  const reasonAt = (f: number): ReviewReason | null => {
    const st = fr[f].status || [];
    if (st[0] === 'clinch') return null;                       // 重なっている → 飛ばす
    if (f > 0 && fr[f - 1].status?.[0] === 'clinch') return 'after_clinch';
    if (!fr[f].poses?.[0] || !fr[f].poses?.[1]) return 'missing';
    if (st[0] === 'interpolated' || st[1] === 'interpolated') return 'interpolated';
    const a = r.idx[0][f], b = r.idx[1][f];
    const cs = c.frames[f] || [];
    if (a == null || b == null) return 'interpolated';
    const pa = cs[a], pb = cs[b];
    const h = (pa.h + pb.h) / 2;
    // 前のコマから急に動いた（別の人へ飛び移った疑い）
    for (const k of [0, 1] as const) {
      const pi = f > 0 ? r.idx[k][f - 1] : null;
      const prev = pi != null ? c.frames[f - 1]?.[pi] : null;
      const cur = k === 0 ? pa : pb;
      if (prev && Math.hypot(cur.cx - prev.cx, cur.cy - prev.cy) > JUMP * cur.h) return 'jump';
    }
    if (Math.hypot(pa.cx - pb.cx, pa.cy - pb.cy) < CLOSE_PAIR * h) return 'close_pair';
    for (let j = 0; j < cs.length; j++) {
      if (j === a || j === b) continue;
      const o = cs[j];
      if (o.h < 0.5 * h) continue;                              // 遠くの小さい人（観客）は紛れない
      for (const p of [pa, pb]) if (Math.hypot(o.cx - p.cx, o.cy - p.cy) < NEAR_OTHER * p.h) return 'near_other';
    }
    return null;
  };
  const out: ReviewStop[] = [];
  let since = 0;   // 最後に止まってから、自動で飛ばしたコマ数
  for (let f = 0; f < fr.length; f++) {
    let why = reasonAt(f);
    if (!why) {
      if (fr[f].status?.[0] === 'clinch' || spotEvery <= 0) continue;
      if (++since < spotEvery) continue;
      why = 'spot';
    }
    since = 0;
    if (why === 'spot') { out.push({ start: f, end: f, reason: why }); continue; }   // 抜き取りはまとめない
    const last = out[out.length - 1];
    if (last && last.end === f - 1 && last.reason !== 'spot') { last.end = f; (last as any).reasons.add(why); }
    else out.push({ start: f, end: f, reason: why, reasons: new Set([why]) } as ReviewStop);
  }
  // 続いている所はひとまとめ（最初の理由を見せる）。ただし、骨格が消えた・飛んだ・重なりが終わった場面は
  // 1コマずつに分ける（2人が正しく戻るまで、人が1コマずつ確かめる）
  const res: ReviewStop[] = [];
  for (const s of out) {
    const rs: Set<ReviewReason> | undefined = (s as any).reasons;
    delete (s as any).reasons;
    if (!rs || !STEP_REASONS.some((x) => rs.has(x)) || s.end === s.start) { res.push(s); continue; }
    for (let f = s.start; f <= s.end; f++) res.push({ start: f, end: f, reason: reasonAt(f) || s.reason, group: [s.start, s.end] });
  }
  return res;
}

/** 画面上の点（0〜1）に一番近い候補。体の枠の中か、すぐ近くだけ。 */
export function nearestCandidate(c: Candidates, frame: number, x: number, y: number): number | null {
  let best: number | null = null, bd = Infinity;
  (c.frames[frame] || []).forEach((p, i) => {
    const b = box(p.pose);
    if (!b) return;
    const inside = x >= b[0] - 0.02 && x <= b[2] + 0.02 && y >= b[1] - 0.04 && y <= b[3] + 0.02;
    const d = Math.hypot(x - p.cx, y - p.cy);
    if (inside && d < bd) { bd = d; best = i; }
  });
  return best;
}
