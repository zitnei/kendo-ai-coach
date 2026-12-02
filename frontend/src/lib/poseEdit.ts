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
export type RangeEdit = { type: 'erase'; from: number; to: number; k: number; before: Before[] };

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
  fn: (pose: Pose | null, i: number) => { pose: Pose | null; status?: string } | undefined,
): RangeEdit {
  const before: Before[] = [];
  for (let i = from; i <= to; i++) {
    const f: any = frames[i];
    if (!Array.isArray(f.poses)) f.poses = [null, null];
    const cur: Pose | null = f.poses[k] ?? null;
    before.push({ pose: cur, status: Array.isArray(f.status) ? f.status[k] : undefined, edited: !!f.edited, hadStatus: Array.isArray(f.status) });
    const next = fn(cur, i);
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
  ctx.globalAlpha = ghost ? 0.4 : 0.9;
  ctx.strokeStyle = ghost ? '#ffffff' : color; ctx.lineWidth = ghost ? 1 : sel === '*' ? 2.5 : 1.5;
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
