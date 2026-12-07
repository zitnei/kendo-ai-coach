// 骨格を人が細かく直すときの計算（試合ビューアの「細かく直す」）。画面に依らない部分だけをここに置く。
//  ・関節1つ／体ぜんぶを少しずつ動かす、体の大きさを変える、関節を隠す・置く
//  ・近いコマの形を写す、2つのコマの間をなめらかにつなぐ、立った形を置く
//  ・拡大したときに動画が映る四角を求める
import type { Frame, Pose } from '@/lib/types';

export const EDIT_JOINTS = ['nose', 'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist',
  'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'];

/** 関節の名前（左右は選手本人から見た向き） */
export const JOINT_JP: Record<string, string> = {
  nose: '頭', left_shoulder: '左肩', right_shoulder: '右肩', left_elbow: '左ひじ', right_elbow: '右ひじ',
  left_wrist: '左手首', right_wrist: '右手首', left_hip: '左腰', right_hip: '右腰',
  left_knee: '左ひざ', right_knee: '右ひざ', left_ankle: '左足首', right_ankle: '右足首',
};

export type Rect = { x: number; y: number; w: number; h: number };
type Before = { pose: Pose | null; status: any; edited: boolean; hadStatus: boolean };
/** 「1つ戻す」用の記録（試合ビューアの「線を消す」と同じ形） */
export type RangeEdit = {
  type: 'erase'; from: number; to: number; k: number; before: Before[];
  /** このコマを「人が直したコマ」にした（戻すときに印も戻す） */
  keyAt?: number; keyWas?: boolean;
  /** まとめて消したとき、消す前に「人が直したコマ」だったか（from からの順。戻すときに印も戻す） */
  keysWere?: boolean[];
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const isJoint = (j: any): j is { x: number; y: number; visibility?: number } => !!j && typeof j.x === 'number' && typeof j.y === 'number';
const jointsOf = (p: Pose) => EDIT_JOINTS.filter((n) => isJoint(p[n]));

/** 骨格を写す（「推定」「位置だけ」の印は写さない） */
export function clonePose(p: Pose): Pose {
  const { interpolated: _i, position_only: _p, ...rest } = structuredClone(p) as any;
  return rest as Pose;
}

/** 関節1つを動かす（画面の外へは出さない）。動かした関節は「見えている」にする */
export function shiftJoint(p: Pose, joint: string, dx: number, dy: number): Pose {
  const out = structuredClone(p), q: any = out[joint];
  if (!isJoint(q)) return out;
  q.x = clamp01(q.x + dx); q.y = clamp01(q.y + dy); q.visibility = 1;
  return out;
}

/** 体ぜんぶを同じだけ動かす。形がつぶれないよう、どれかの関節が端に着いたらそこで止める */
export function shiftPose(p: Pose, dx: number, dy: number): Pose {
  const out = structuredClone(p), names = jointsOf(out);
  if (!names.length) return out;
  const xs = names.map((n) => (out[n] as any).x), ys = names.map((n) => (out[n] as any).y);
  const mx = Math.max(-Math.min(...xs), Math.min(1 - Math.max(...xs), dx));
  const my = Math.max(-Math.min(...ys), Math.min(1 - Math.max(...ys), dy));
  for (const n of names) { (out[n] as any).x = clamp01((out[n] as any).x + mx); (out[n] as any).y = clamp01((out[n] as any).y + my); }
  return out;
}

/** 体の大きさを変える（関節の真ん中を中心に）。factor 1.03 で3%大きく */
export function scalePose(p: Pose, factor: number): Pose {
  const out = structuredClone(p), names = jointsOf(out);
  if (!names.length) return out;
  const cx = names.reduce((s, n) => s + (out[n] as any).x, 0) / names.length;
  const cy = names.reduce((s, n) => s + (out[n] as any).y, 0) / names.length;
  for (const n of names) {
    const q: any = out[n];
    q.x = clamp01(cx + (q.x - cx) * factor); q.y = clamp01(cy + (q.y - cy) * factor);
  }
  return out;
}

/** 関節を隠す（防具や相手に隠れて見えない）／出す */
export function setJointVisible(p: Pose, joint: string, visible: boolean): Pose {
  const out = structuredClone(p), q: any = out[joint];
  if (isJoint(q)) q.visibility = visible ? 1 : 0;
  return out;
}

/** 無かった関節を、押した所に置く（あれば動かす） */
export function placeJoint(p: Pose, joint: string, x: number, y: number): Pose {
  const out = structuredClone(p);
  (out as any)[joint] = { ...(out[joint] as any), x: clamp01(x), y: clamp01(y), visibility: 1 };
  return out;
}

const poseAt = (f: Frame | undefined, k: number): Pose | null => {
  const p = Array.isArray(f?.poses) ? (f!.poses as any[])[k] : null;
  return p && !p.position_only && jointsOf(p).length ? p : null;
};

/** i から dir の向き（-1 前 / 1 次）へ、選手 k の骨格があるいちばん近いコマを探す（i は入れない） */
export function nearestPose(frames: Frame[], i: number, k: number, dir: -1 | 1): { index: number; pose: Pose } | null {
  for (let n = i + dir; n >= 0 && n < frames.length; n += dir) {
    const p = poseAt(frames[n], k);
    if (p) return { index: n, pose: p };
  }
  return null;
}

/** 2つの骨格の間（t=0 で a、1 で b）。片方にしか無い関節は、近いほうをそのまま使う */
export function tweenPoses(a: Pose, b: Pose, t: number): Pose {
  const out: any = {};
  for (const n of EDIT_JOINTS) {
    const p: any = a[n], q: any = b[n];
    if (isJoint(p) && isJoint(q)) out[n] = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, visibility: Math.min(p.visibility ?? 1, q.visibility ?? 1) };
    else if (isJoint(p) || isJoint(q)) out[n] = { ...(t < 0.5 ? (isJoint(p) ? p : q) : (isJoint(q) ? q : p)) };
  }
  return out as Pose;
}

// 立った形（腰の真ん中が 0,0・体の高さが 1・下が +）
const STAND: Record<string, [number, number]> = {
  nose: [0, -0.5], left_shoulder: [0.11, -0.36], right_shoulder: [-0.11, -0.36],
  left_elbow: [0.14, -0.2], right_elbow: [-0.14, -0.2], left_wrist: [0.08, -0.1], right_wrist: [-0.08, -0.1],
  left_hip: [0.07, 0], right_hip: [-0.07, 0], left_knee: [0.08, 0.22], right_knee: [-0.08, 0.22],
  left_ankle: [0.09, 0.42], right_ankle: [-0.09, 0.42],
};

/** 立った形の骨格を置く。cx,cy は腰の位置、height は頭から足首まで（どれも画面に対する比）、aspect は動画の 横÷縦 */
export function standingPose(cx: number, cy: number, height: number, aspect: number): Pose {
  const out: any = {};
  for (const n of EDIT_JOINTS) {
    const [x, y] = STAND[n];
    out[n] = { x: clamp01(cx + (x * height) / 0.92 / (aspect || 1)), y: clamp01(cy + (y * height) / 0.92), visibility: 1 };
  }
  return out as Pose;
}

/** 頭から足首までの高さ（画面に対する比）。取れなければ null */
export function poseHeight(p: Pose | null | undefined): number | null {
  if (!p) return null;
  const ys = jointsOf(p).map((n) => (p[n] as any).y);
  return ys.length >= 4 ? Math.max(...ys) - Math.min(...ys) : null;
}

/**
 * 選手 k の from〜to のコマを書き換え、「1つ戻す」用の記録を返す。
 * fn が undefined を返したコマはそのまま。status を返さなければ、骨格があるコマは今の状態を残す。
 */
export function editRange(
  frames: Frame[], k: number, from: number, to: number,
  fn: (pose: Pose | null, i: number, status: string | undefined) => { pose: Pose | null; status?: string } | undefined,
): RangeEdit {
  const before: Before[] = [];
  for (let i = from; i <= to; i++) {
    const f: any = frames[i];
    if (!Array.isArray(f.poses)) f.poses = [null, null];
    const cur: Pose | null = f.poses[k] ?? null;
    before.push({ pose: cur, status: Array.isArray(f.status) ? f.status[k] : undefined, edited: !!f.edited, hadStatus: Array.isArray(f.status) });
    const next = fn(cur, i, Array.isArray(f.status) ? f.status[k] : undefined);
    if (!next) continue;
    f.poses[k] = next.pose;
    // 人が直した骨格は「骨格あり」にする（つないだコマだけ「推定」）
    const st = next.status ?? (next.pose ? 'tracked' : 'undetected');
    if (!Array.isArray(f.status)) f.status = ['tracked', 'tracked'];
    f.status[k] = st;
    f.edited = true;
  }
  return { type: 'erase', from, to, k, before };
}

/** 人が直接直したコマか（前後のコマへ広げるとき、ここで止める） */
export const isKeyed = (f: Frame | undefined, k: number): boolean => !!(f as any)?.keyed?.[k];
function setKeyed(f: Frame, k: number, v: boolean) {
  const a: boolean[] = Array.isArray((f as any).keyed) ? [...(f as any).keyed] : [false, false];
  a[k] = v;
  if (a[0] || a[1]) (f as any).keyed = a; else delete (f as any).keyed;
}
/** 「1つ戻す」のあとで、人が直したコマの印も戻す */
export function undoKey(frames: Frame[], e: RangeEdit) {
  if (e.keyAt != null && frames[e.keyAt]) setKeyed(frames[e.keyAt], e.k, !!e.keyWas);
  e.keysWere?.forEach((v, n) => { if (frames[e.from + n]) setKeyed(frames[e.from + n], e.k, v); });
}

/**
 * まちがった骨格を消す: 選手 k の from〜to のコマの骨格を無くす（「骨格なし」にする）。
 * 「人が直したコマ」の印も外す（印が残ると、あとでAIが追ってもそのコマに骨格を入れられない）。
 * 消す骨格が1つも無ければ null。
 */
export function eraseRange(frames: Frame[], k: number, from: number, to: number): (RangeEdit & { count: number }) | null {
  const a = Math.max(0, Math.min(from, to)), b = Math.min(frames.length - 1, Math.max(from, to));
  let count = 0;
  for (let i = a; i <= b; i++) if ((frames[i]?.poses as any)?.[k]) count++;
  if (!count) return null;
  const keysWere: boolean[] = [];
  for (let i = a; i <= b; i++) keysWere.push(isKeyed(frames[i], k));
  const e = editRange(frames, k, a, b, (p, i) => (p || isKeyed(frames[i], k) ? { pose: null, status: 'undetected' } : undefined));
  for (let i = a; i <= b; i++) if (keysWere[i - a]) setKeyed(frames[i], k, false);
  return { ...e, keysWere, count };
}

// ---- 自分で作った骨格から、その選手だけを追う ----

/** 追っている選手の今の様子。pos は体の真ん中、h は体の高さ、refH は本来の高さ（ゆっくりとしか変えない） */
export type FollowState = { pos: { x: number; y: number }; h: number; refH: number; misses: number; /** 本来の胴の長さ（肩〜腰） */ refS?: number; /** 粗い候補だけで続けて追ったコマ数 */ softRun?: number };
/**
 * s は胴の長さ、sim は服の色の近さ（0〜1。分からなければ null）。
 * soft は粗い候補（ブラウザのAIがその場で取った人。遠くの小さい選手を取りこぼし、後ろに立つ別の人を拾うことがある）
 */
export type FollowCand = { c: { x: number; y: number }; h: number; s?: number; sim?: number | null; soft?: boolean };

const FOLLOW_STEP = 0.35;                 // 1コマで動いてよい距離（体の高さに対する比）
const FOLLOW_MAX = 0.6;                   // 見失っている間に広げてよい上限
const FOLLOW_SIZE = [0.7, 1.45];          // 前のコマの大きさから
const FOLLOW_REF_SIZE = [0.75, 1.33];     // 本来の大きさから
const FOLLOW_REF_TORSO = [0.7, 1.4];      // 本来の胴の長さから（脚が隠れて高さが小さく出た、手前の大きい人を外す）
const FOLLOW_MIN_SIM = 0.35;              // 服の色がこれより違えば別の人
const FOLLOW_SOFT_STEP = 0.25;            // 粗い候補は、すぐ近く（体の高さの0.25倍まで）だけ
const FOLLOW_SOFT_MISS = 2;               // 粗い候補では、2コマより長く見失った選手を拾い直さない
export const FOLLOW_SOFT_MAX = 10;        // 粗い候補だけで続けて追うのは10コマ（約1秒）まで
export const FOLLOW_LOST_MAX = 15;        // これだけ続けて見つからなければ、追うのをやめる（別の人を拾わない）

/**
 * 次のコマで、追っている選手にあたる人を選ぶ（無ければ -1）。骨格の指し直し（lib/retrack.ts）と同じ決まり:
 *  ・前のコマの位置から、体の高さの0.35倍まで（見失っている間は少しずつ広げ、0.6倍まで）
 *  ・大きさが前のコマの0.7〜1.45倍、本来の大きさの0.75〜1.33倍（手前を横切る審判などへ少しずつ乗り移らない）
 *  ・相手の選手の骨格（avoid）のほうに近い人は選ばない
 *  ・胴の長さが本来の0.7〜1.4倍から外れる人、服の色がはっきり違う人は選ばない（分かるときだけ）
 *  ・粗い候補（soft）は、見失っていない選手のすぐ近くだけ・続けて約1秒まで。
 *    実際の試合動画で、選手が審判に隠れた所から後ろに立つ別の人へ乗り移ったため（大きさも服の色も似ていて見分けられない）
 */
export function pickFollow(list: FollowCand[], st: FollowState, avoid?: { x: number; y: number } | null): number {
  const r = Math.min(FOLLOW_MAX, FOLLOW_STEP * (1 + 0.1 * st.misses)) * st.h;
  let best = -1, bestCost = Infinity;
  list.forEach((p, i) => {
    const d = Math.hypot(p.c.x - st.pos.x, p.c.y - st.pos.y);
    if (d > r) return;
    if (p.soft && (st.misses > FOLLOW_SOFT_MISS || d > FOLLOW_SOFT_STEP * st.h || (st.softRun ?? 0) >= FOLLOW_SOFT_MAX)) return;
    const ratio = p.h / (st.h || 1e-4), ref = p.h / (st.refH || 1e-4);
    if (ratio < FOLLOW_SIZE[0] || ratio > FOLLOW_SIZE[1] || ref < FOLLOW_REF_SIZE[0] || ref > FOLLOW_REF_SIZE[1]) return;
    if (avoid && Math.hypot(p.c.x - avoid.x, p.c.y - avoid.y) < d) return;
    if (st.refS && p.s) { const t = p.s / st.refS; if (t < FOLLOW_REF_TORSO[0] || t > FOLLOW_REF_TORSO[1]) return; }
    if (p.sim != null && p.sim < FOLLOW_MIN_SIM) return;
    const cost = d / (st.h || 1e-4) + Math.abs(Math.log(ratio)) + (p.sim == null ? 0.3 : 1 - p.sim) + (p.soft ? 0.15 : 0);
    if (cost < bestCost) { bestCost = cost; best = i; }
  });
  return best;
}

/** 選んだ人で、追っている選手の様子を進める（本来の大きさは5%ずつだけ寄せる） */
export function followStep(st: FollowState, got: FollowCand | null): FollowState {
  if (!got) return { ...st, misses: st.misses + 1 };
  return { pos: got.c, h: got.h, refH: 0.95 * st.refH + 0.05 * got.h, misses: 0, refS: st.refS && got.s ? 0.95 * st.refS + 0.05 * got.s : st.refS ?? got.s, softRun: got.soft ? (st.softRun ?? 0) + 1 : 0 };
}

const centerOf = (p: Pose): { x: number; y: number } | null => {
  const names = jointsOf(p);
  if (!names.length) return null;
  return { x: names.reduce((s, n) => s + (p[n] as any).x, 0) / names.length, y: names.reduce((s, n) => s + (p[n] as any).y, 0) / names.length };
};
// となりのコマとこれより離れていたら別の人に移ったとみなし、そこから先へは広げない（画面に対する比）
const JUMP = 0.12;
const MAX_GAP = 3;

/**
 * 1コマ直したら、前後のコマも同じ向きに少しずつ直す（いちばん大事な機能）。
 * i のコマを next に置き換え、動かした分（関節ごとの差）を、前後 radius コマまで、離れるほど弱くして足す。
 *  ・人が直接直したコマ（keyed）に着いたら、そこで 0 になるように弱める（直したコマ同士の間は、なめらかにつながる）
 *  ・骨格が4コマ以上続けて無い所・別の人に飛んだコマから先へは広げない
 * 直したコマ i には「人が直したコマ」の印を付ける。radius 0 なら、そのコマだけ。
 */
export function editWithSpread(frames: Frame[], k: number, i: number, next: Pose, radius: number): RangeEdit {
  const cur = poseAt(frames[i], k);
  const delta: Record<string, { x: number; y: number }> = {};
  if (cur) for (const n of EDIT_JOINTS) {
    const p: any = cur[n], q: any = next[n];
    if (isJoint(p) && isJoint(q) && (p.x !== q.x || p.y !== q.y)) delta[n] = { x: q.x - p.x, y: q.y - p.y };
  }
  // 片側ずつ、どこまで広げるか（reach）と、どこで 0 にするか（zero）を決める
  const side = (dir: -1 | 1) => {
    let reach = 0, zero = radius + 1, prev = cur ? centerOf(cur) : null, gap = 0;
    if (!Object.keys(delta).length) return { reach, zero };
    for (let d = 1; d <= radius; d++) {
      const j = i + dir * d;
      if (j < 0 || j >= frames.length) break;
      if (isKeyed(frames[j], k)) { zero = d; break; }
      const p = poseAt(frames[j], k), c = p && centerOf(p);
      // 骨格が一瞬（3コマまで）抜けているだけなら、とばして先へ広げる
      if (!c) { if (++gap > MAX_GAP) break; continue; }
      if (prev && Math.hypot(c.x - prev.x, c.y - prev.y) > JUMP * (gap + 1)) break;
      prev = c; reach = d; gap = 0;
    }
    return { reach, zero };
  };
  const L = side(-1), R = side(1);
  const wasKeyed = isKeyed(frames[i], k);
  const e = editRange(frames, k, i - L.reach, i + R.reach, (p, j, st) => {
    if (j === i) return { pose: next };
    if (!p) return undefined;
    const d = Math.abs(j - i), zero = j < i ? L.zero : R.zero;
    const w = 0.5 * (1 + Math.cos((Math.PI * d) / zero));     // 1 → 0 へなめらかに
    const out = structuredClone(p);
    for (const n of Object.keys(delta)) {
      const q: any = out[n];
      if (isJoint(q)) { q.x = clamp01(q.x + delta[n].x * w); q.y = clamp01(q.y + delta[n].y * w); }
    }
    return { pose: out, status: st ?? 'tracked' };
  });
  setKeyed(frames[i], k, true);
  return { ...e, keyAt: i, keyWas: wasKeyed };
}

const SIDE_JOINTS = { arms: ['shoulder', 'elbow', 'wrist'], legs: ['hip', 'knee', 'ankle'], all: ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'] } as const;
export type SidePart = keyof typeof SIDE_JOINTS;

/** 左右の取り違えを直す: 腕（肩・ひじ・手首）／脚（腰・ひざ・足首）／両方 の左と右を入れ替える */
export function swapSides(p: Pose, part: SidePart): Pose {
  const out: any = structuredClone(p);
  for (const n of SIDE_JOINTS[part]) {
    const l = out[`left_${n}`], r = out[`right_${n}`];
    if (r === undefined) delete out[`left_${n}`]; else out[`left_${n}`] = r;
    if (l === undefined) delete out[`right_${n}`]; else out[`right_${n}`] = l;
  }
  return out as Pose;
}

// ---- AIで直す（AIが取り直した骨格を、人が直したコマに合わせて入れる） ----

const SIDE_PAIRS = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'];

/**
 * AIが取った骨格 cand の左右を、前のコマ prev にそろえる。
 * 左右を入れ替えたほうが前のコマにはっきり近いときだけ入れ替える（横向きで左右が重なるときは変えない）。
 */
export function matchSides(prev: Pose | null | undefined, cand: Pose): Pose {
  if (!prev) return cand;
  let same = 0, flip = 0, n = 0;
  for (const s of SIDE_PAIRS) {
    const pl: any = prev[`left_${s}`], pr: any = prev[`right_${s}`], cl: any = cand[`left_${s}`], cr: any = cand[`right_${s}`];
    if (!isJoint(pl) || !isJoint(pr) || !isJoint(cl) || !isJoint(cr)) continue;
    same += Math.hypot(pl.x - cl.x, pl.y - cl.y) + Math.hypot(pr.x - cr.x, pr.y - cr.y);
    flip += Math.hypot(pl.x - cr.x, pl.y - cr.y) + Math.hypot(pr.x - cl.x, pr.y - cl.y);
    n += 2;
  }
  if (!n) return cand;
  return flip < same * 0.6 && (same - flip) / n > 0.008 ? swapSides(cand, 'all') : cand;
}

/**
 * 人が直したコマ i0 の形（seed）と、同じコマでAIが取った形（det）の差を、AIが取った前後のコマにも足す。
 * 離れるほど弱くし、radius コマ先で 0 にする。stop のコマ（人が直した別のコマ）から先へは足さない。
 * 人が隠した関節（見えていない）は、足す間は同じように隠す。got を書き換えて返す。
 */
export function carryFix(got: Map<number, Pose>, i0: number, seed: Pose, det: Pose, radius: number, stop?: (i: number) => boolean): Map<number, Pose> {
  const delta: Record<string, { x: number; y: number }> = {}, hide: string[] = [];
  for (const n of EDIT_JOINTS) {
    const s: any = seed[n], d: any = det[n];
    if (!isJoint(s) || !isJoint(d)) continue;
    if ((s.visibility ?? 1) <= 0.3) { hide.push(n); continue; }
    const dx = s.x - d.x, dy = s.y - d.y;
    // 大きすぎる差（AIが別の所を見ている）は広げない
    if (Math.hypot(dx, dy) < 0.2) delta[n] = { x: dx, y: dy };
  }
  for (const dir of [-1, 1]) for (let d = 1; d <= radius; d++) {
    const i = i0 + dir * d;
    if (stop?.(i)) break;
    const p = got.get(i);
    if (!p) continue;
    const w = 0.5 * (1 + Math.cos((Math.PI * d) / (radius + 1)));
    const out: any = structuredClone(p);
    for (const n of Object.keys(delta)) if (isJoint(out[n])) { out[n].x = clamp01(out[n].x + delta[n].x * w); out[n].y = clamp01(out[n].y + delta[n].y * w); }
    for (const n of hide) if (isJoint(out[n]) && w > 0.5) out[n].visibility = 0;
    got.set(i, out);
  }
  return got;
}

/**
 * AIが取り直した骨格（コマ番号 → 骨格）を選手 k に入れる。人が直したコマ（keyed）は変えない。
 * keyAt を渡すと、そのコマを「人が直したコマ」にする（その形からAIに続きを作らせたとき）。
 * 入れたコマが無ければ null。
 */
export function applyTracked(frames: Frame[], k: number, got: Map<number, any>, keyAt?: number): (RangeEdit & { count: number }) | null {
  const idx = [...got.keys()].filter((i) => i >= 0 && i < frames.length && i !== keyAt && !isKeyed(frames[i], k));
  if (!idx.length) return null;
  const from = Math.min(...idx, keyAt ?? Infinity), to = Math.max(...idx, keyAt ?? -Infinity);
  const use = new Set(idx);
  const e = editRange(frames, k, from, to, (_p, i) => {
    if (!use.has(i)) return undefined;
    const { interpolated, position_only: _po, ...pose } = got.get(i);
    return { pose: pose as Pose, status: interpolated ? 'interpolated' : 'tracked' };
  });
  if (keyAt == null) return { ...e, count: idx.length };
  const keyWas = isKeyed(frames[keyAt], k);
  setKeyed(frames[keyAt], k, true);
  return { ...e, keyAt, keyWas, count: idx.length };
}

/** 色の分け方（赤・緑・青を4つずつ＝64通り）の割合どうしの近さ。同じなら1、まったく違えば0 */
export function colorSim(a: number[] | null | undefined, b: number[] | null | undefined): number | null {
  if (!a || !b || !a.length || a.length !== b.length) return null;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.sqrt(a[i] * b[i]);
  return s;
}

/** 画素（RGBA の並び）を、色の分け方ごとの割合にする */
export function colorHist(data: ArrayLike<number>): number[] | null {
  const h = new Array(64).fill(0), n = Math.floor(data.length / 4);
  if (!n) return null;
  for (let i = 0; i < n; i++) h[(data[i * 4] >> 6) * 16 + (data[i * 4 + 1] >> 6) * 4 + (data[i * 4 + 2] >> 6)] += 1 / n;
  return h;
}

/** 選手 k の、人が直したコマ（コマ番号 → 骨格）。AIが追うときの目印にする */
export function keyedPoses(frames: Frame[], k: number): Map<number, Pose> {
  const out = new Map<number, Pose>();
  frames.forEach((f, i) => { const p = isKeyed(f, k) ? poseAt(f, k) : null; if (p) out.set(i, p); });
  return out;
}

/** 選手 k の、元の骨格と違うコマの数（直す前・後の比較に出す） */
export function countChanged(orig: Frame[] | null | undefined, now: Frame[] | null | undefined, k: number): number {
  if (!orig || !now) return 0;
  let n = 0;
  for (let i = 0; i < Math.min(orig.length, now.length); i++) {
    const a = (orig[i]?.poses as any)?.[k] ?? null, b = (now[i]?.poses as any)?.[k] ?? null;
    if (a !== b && JSON.stringify(a) !== JSON.stringify(b)) n++;
  }
  return n;
}

/** a と b のコマ（どちらも選手 k の骨格がある）の間を、なめらかにつなぐ。つなげなければ null */
export function tweenRange(frames: Frame[], k: number, a: number, b: number): RangeEdit | null {
  const from = Math.min(a, b), to = Math.max(a, b);
  const pa = poseAt(frames[from], k), pb = poseAt(frames[to], k);
  if (!pa || !pb || to - from < 2) return null;
  return editRange(frames, k, from + 1, to - 1, (_p, i) => ({ pose: tweenPoses(pa, pb, (i - from) / (to - from)), status: 'interpolated' }));
}

/**
 * 拡大したときに動画が映る四角。base は拡大しないときの四角、W,H は箱の大きさ、cx,cy は真ん中に見たい所（動画に対する比）。
 * 動画の外（黒い所）が見えないように端で止め、実際に真ん中になった所も返す。
 */
export function zoomRect(base: Rect, W: number, H: number, z: number, cx: number, cy: number): { rect: Rect; cx: number; cy: number } {
  if (!(z > 1)) return { rect: base, cx: 0.5, cy: 0.5 };
  const w = base.w * z, h = base.h * z;
  const fit = (size: number, box: number, c: number) => (size <= box ? (box - size) / 2 : Math.max(box - size, Math.min(0, box / 2 - c * size)));
  const x = fit(w, W, cx), y = fit(h, H, cy);
  return { rect: { x, y, w, h }, cx: (W / 2 - x) / w, cy: (H / 2 - y) / h };
}

const LINKS: [string, string][] = [
  ['nose', 'left_shoulder'], ['nose', 'right_shoulder'], ['left_shoulder', 'right_shoulder'],
  ['left_shoulder', 'left_hip'], ['right_shoulder', 'right_hip'], ['left_hip', 'right_hip'],
  ['left_shoulder', 'left_elbow'], ['left_elbow', 'left_wrist'], ['right_shoulder', 'right_elbow'], ['right_elbow', 'right_wrist'],
  ['left_hip', 'left_knee'], ['right_hip', 'right_knee'], ['left_knee', 'left_ankle'], ['right_knee', 'right_ankle'],
];

/**
 * 細かく直すときの骨格の描き方: 動画が見えるように線は細く・丸は小さく。隠した関節は中抜きの丸。
 * sel は選んでいる関節（黄色の輪と十字）、sel='*' は体ぜんぶ。ghost は前のコマをうすく出すとき。
 */
export function drawPoseFine(ctx: CanvasRenderingContext2D, pose: Pose, r: Rect, color: string, sel: string | null, ghost = false) {
  const P = (j: any) => [r.x + j.x * r.w, r.y + j.y * r.h];
  const seen = (j: any) => (j.visibility ?? 1) > 0.3;
  ctx.save();
  ctx.globalAlpha = ghost ? 0.7 : 0.9;
  ctx.strokeStyle = ghost ? '#ffffff' : color; ctx.lineWidth = ghost ? 1.5 : sel === '*' ? 2.5 : 1.5;
  if (ghost) ctx.setLineDash([4, 3]);
  for (const [a, b] of LINKS) {
    const s: any = pose[a], e: any = pose[b];
    if (!isJoint(s) || !isJoint(e) || !seen(s) || !seen(e)) continue;
    const [x1, y1] = P(s), [x2, y2] = P(e);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  ctx.setLineDash([]);
  if (!ghost) {
    ctx.globalAlpha = 1;
    for (const n of EDIT_JOINTS) {
      const j: any = pose[n];
      if (!isJoint(j)) continue;
      const [x, y] = P(j);
      ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.lineWidth = 1.5;
      if (seen(j)) { ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = '#000'; ctx.stroke(); }
      else { ctx.strokeStyle = color; ctx.stroke(); }
      if (sel === n) {
        ctx.strokeStyle = '#fde047'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 1; ctx.beginPath();
        ctx.moveTo(x - 18, y); ctx.lineTo(x - 5, y); ctx.moveTo(x + 5, y); ctx.lineTo(x + 18, y);
        ctx.moveTo(x, y - 18); ctx.lineTo(x, y - 5); ctx.moveTo(x, y + 5); ctx.lineTo(x, y + 18); ctx.stroke();
      }
    }
  }
  ctx.restore();
}
