// 打突の「候補」をゆるく広く出し、1つずつ「本物の打突か」を見分けるための数字（特徴）を作る。
//
// これまでの検出（matchAnalysis.detectStrikePeaks）は「両手首の高さが速く下がった瞬間」だけを見ていた。
// 2026-11-25 に正解の打突163本（動画5本）で測ると、出したもののうち本物は9%、正解のうち見つけたのは28%。
// 横から写した小手・突き・胴のように「前へ出す」打ちと、すぐ戻る打ちを取りこぼし、歩く・構え直すといった
// 手の上下を拾っていた。
//
// ここでは 1) 手が「下へ」または「相手の方へ」速く動いた瞬間をゆるく候補にし（正解の大半を拾う）、
// 2) 候補のまわりの動き（振りかぶり・踏み込み・相手との距離・相手の動き・追跡の乱れ…）を数字にする。
// 本物かどうかの判定は、正解の印で学んだ判定（strikeClassifier.ts）が行う。
//
// 【2026-11-25 に測った結果（まだアプリの検出には使っていない）】
//   ・候補: 正解163本のうち128本（79%）を拾う（今の検出は28%）。候補は1,776個で本物は7%
//   ・判定（backend/tools/train_strike_classifier.py、動画ごとに学びに使わず採点）:
//       木の判定 しきい値0.6で 正しさ21% / 見つけた12%、直線の判定で 15% / 26%（今の検出は 9% / 28%）
//   ・骨格の数字1つずつの見分けの力（AUC）は最大0.66。位置の正解で追跡を直すと最大0.69に上がる
//     （scripts/skeleton_from_positions.mjs）
//   ・コマ数: 基本技の演武（打突18本）で 30/15/10コマ/秒 を比べると、15と10が同じくらいで最良（F1 0.48）、
//     30は悪い（0.25、ならしても0.32）。コマ数を増やしても良くならない
//   → 骨格だけでは足りない。追跡を正しくすること・打った瞬間の音・竹刀の先を足す必要がある
//
// 長さはすべて「胴体の長さ（肩〜腰）」に対する比、時間はコマ数を fps で秒に直して持つ。
// 学習（backend/tools/train_strike_classifier.py）とアプリで同じ数字になるよう、ここだけで計算する。
import type { Frame, Pose } from './types';

const KP = ['nose', 'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist',
  'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'] as const;

function poseAt(frame: Frame | undefined, idx: number): Pose | null {
  const f = frame as any;
  if (f && Array.isArray(f.poses) && f.poses[idx]) return f.poses[idx];
  if (idx === 0 && f && typeof f === 'object' && !Array.isArray(f?.poses)) return f as Pose;
  return null;
}
const ok = (p: any, th = 0.3) => !!p && typeof p.x === 'number' && (p.visibility == null || p.visibility > th);

/** 1人分の、コマごとの信号（見えないコマは前後からつなぐ） */
export interface Track {
  present: boolean[];        // 骨格があるか
  hipX: number[]; hipY: number[];
  shY: number[];             // 肩の中点の高さ
  wrX: number[]; wrY: number[];   // 手首の中点
  elbow: number[];           // 肘の角度（度、左右の平均）
  noseY: number[];
  scale: number[];           // 胴体の長さ（画面の高さに対する比）
  wrVis: number[];           // 手首の見えやすさ（左右の小さい方）
  jumped: boolean[];         // 腰が人にあり得ない速さで動いた（追跡の乗り換え）
}

function fill(a: (number | null)[], dflt: number): number[] {
  const n = a.length;
  const out = new Array<number>(n);
  let last: number | null = null;
  const nextIdx = new Array<number>(n).fill(-1);
  let nx = -1;
  for (let i = n - 1; i >= 0; i--) { if (a[i] != null) nx = i; nextIdx[i] = nx; }
  for (let i = 0; i < n; i++) {
    if (a[i] != null) { out[i] = a[i] as number; last = out[i]; continue; }
    const j = nextIdx[i];
    if (last != null && j >= 0) {
      // 前後の見えているコマの間をまっすぐつなぐ
      let k = i - 1; while (k >= 0 && a[k] == null) k--;
      const t = (i - k) / (j - k);
      out[i] = last + ((a[j] as number) - last) * t;
    } else out[i] = last ?? (j >= 0 ? (a[j] as number) : dflt);
  }
  return out;
}

function angle(a: any, b: any, c: any): number | null {
  if (!ok(a) || !ok(b) || !ok(c)) return null;
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const m1 = Math.hypot(v1x, v1y), m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-6 || m2 < 1e-6) return null;
  return Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)))) * 180 / Math.PI;
}

export function buildTrack(frames: Frame[], idx: number, fps = 10): Track {
  const n = frames.length;
  const raw = { hipX: [] as (number | null)[], hipY: [] as (number | null)[], shY: [] as (number | null)[], wrX: [] as (number | null)[],
    wrY: [] as (number | null)[], elbow: [] as (number | null)[], noseY: [] as (number | null)[], scale: [] as (number | null)[] };
  const present: boolean[] = [], wrVis: number[] = [];
  for (let i = 0; i < n; i++) {
    const p: any = poseAt(frames[i], idx);
    const st = (frames[i] as any)?.status?.[idx];
    const here = !!p && (st == null || st === 'tracked');
    present.push(here);
    const g = (k: string) => (here && ok(p[k]) ? p[k] : null);
    const lh = g('left_hip'), rh = g('right_hip'), ls = g('left_shoulder'), rs = g('right_shoulder');
    const lw = g('left_wrist'), rw = g('right_wrist');
    const hip = lh && rh ? { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 } : (lh || rh);
    const sh = ls && rs ? { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 } : (ls || rs);
    const wr = lw && rw ? { x: (lw.x + rw.x) / 2, y: (lw.y + rw.y) / 2 } : (lw || rw);
    raw.hipX.push(hip ? hip.x : null); raw.hipY.push(hip ? hip.y : null); raw.shY.push(sh ? sh.y : null);
    raw.wrX.push(wr ? wr.x : null); raw.wrY.push(wr ? wr.y : null);
    raw.noseY.push(g('nose') ? p.nose.y : null);
    const el = [here ? angle(p.left_shoulder, p.left_elbow, p.left_wrist) : null, here ? angle(p.right_shoulder, p.right_elbow, p.right_wrist) : null].filter((v): v is number => v != null);
    raw.elbow.push(el.length ? el.reduce((a, b) => a + b, 0) / el.length : null);
    raw.scale.push(hip && sh && Math.abs(hip.y - sh.y) > 0.01 ? Math.abs(hip.y - sh.y) : null);
    wrVis.push(here ? Math.min(p.left_wrist?.visibility ?? 0, p.right_wrist?.visibility ?? 0) : 0);
  }
  const t: Track = {
    present, wrVis, jumped: [],
    hipX: fill(raw.hipX, 0.5), hipY: fill(raw.hipY, 0.6), shY: fill(raw.shY, 0.4), wrX: fill(raw.wrX, 0.5), wrY: fill(raw.wrY, 0.5),
    elbow: fill(raw.elbow, 120), noseY: fill(raw.noseY, 0.3), scale: fill(raw.scale, 0.15),
  };
  for (let i = 0; i < n; i++) {
    const moved = i > 0 && present[i] && present[i - 1] ? Math.hypot(t.hipX[i] - t.hipX[i - 1], t.hipY[i] - t.hipY[i - 1]) / t.scale[i] : 0;
    t.jumped.push(moved > 1.5 * 10 / fps);   // 0.1秒で胴体の1.5倍より動いた
  }
  return t;
}

export interface Candidate { frame: number; t: number; player: 0 | 1; side: 'L' | 'R' | null; score: number; f: number[] }

/** 候補を出すときの下限（ゆるい）。正解の大半を拾うことを優先する */
export const CANDIDATE_TUNING = { down: 0.05, fwd: 0.06, sepSec: 0.3 };

export const FEATURE_NAMES = [
  'down_v', 'down_vmax', 'fwd_v', 'fwd_vmax', 'speed', 'raise', 'above_sh', 'above_sh_max', 'reach', 'reach_gain',
  'hip_fwd', 'hip_fwd_vmax', 'hip_drop', 'elbow', 'elbow_gain', 'dist', 'dist_min', 'dist_close', 'opp_present',
  'opp_down_vmax', 'opp_fwd_vmax', 'opp_hip_back', 'jump_near', 'wr_vis', 'present_frac', 'scale', 'down_rank', 'fwd_rank',
  'since_prev', 'lean_gain', 'hit_delay',
] as const;

function rank(sorted: number[], v: number): number {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; }
  return sorted.length ? lo / sorted.length : 0.5;
}

/** 動画全体から、二人分の打突の候補と特徴を出す */
export function strikeCandidates(frames: Frame[], fps = 10): Candidate[] {
  const n = frames.length;
  const T = [buildTrack(frames, 0, fps), buildTrack(frames, 1, fps)];
  const sec = (s: number) => Math.max(1, Math.round(s * fps));
  const out: Candidate[] = [];
  for (const p of [0, 1] as const) {
    const me = T[p], op = T[1 - p];
    if (!me.present.some(Boolean)) continue;
    // 相手の方向（+1 右, -1 左）。相手がいないコマは、前の向きを使う
    const dir: number[] = [];
    let last = p === 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      if (me.present[i] && op.present[i] && Math.abs(op.hipX[i] - me.hipX[i]) > 0.01) last = Math.sign(op.hipX[i] - me.hipX[i]);
      dir.push(last);
    }
    // 速さは「0.1秒あたり」にそろえる（10コマ/秒なら1コマあたりと同じ）。コマ数が違う動画でも同じ物差しになる
    const per = fps / 10;
    const down: number[] = [0], fwd: number[] = [0];
    for (let i = 1; i < n; i++) {
      down.push(((me.wrY[i] - me.wrY[i - 1]) / me.scale[i]) * per);
      fwd.push((((me.wrX[i] - me.wrX[i - 1]) * dir[i]) / me.scale[i]) * per);
    }
    const opDown: number[] = [0], opFwd: number[] = [0];
    for (let i = 1; i < n; i++) {
      opDown.push(((op.wrY[i] - op.wrY[i - 1]) / op.scale[i]) * per);
      opFwd.push((((op.wrX[i] - op.wrX[i - 1]) * -dir[i]) / op.scale[i]) * per);
    }
    const h2 = sec(0.2), h3 = sec(0.3);
    const sDown = down.filter((_, i) => me.present[i]).sort((a, b) => a - b);
    const sFwd = fwd.filter((_, i) => me.present[i]).sort((a, b) => a - b);
    // 候補: 下向きか前向きの手の速さが、前後2コマでいちばん大きく、下限を超える
    const score = down.map((d, i) => Math.max(d / CANDIDATE_TUNING.down, fwd[i] / CANDIDATE_TUNING.fwd));
    const picks: number[] = [];
    for (let i = h2; i < n - h2; i++) {
      if (!me.present[i] || score[i] < 1) continue;
      let isMax = true;
      for (let j = i - h2; j <= i + h2; j++) if (score[j] > score[i]) { isMax = false; break; }
      if (!isMax) continue;
      if (picks.length && i - picks[picks.length - 1] < sec(CANDIDATE_TUNING.sepSec)) {
        if (score[i] > score[picks[picks.length - 1]]) picks[picks.length - 1] = i;
        continue;
      }
      picks.push(i);
    }
    let prev = -1e9;
    for (const i of picks) {
      const a = Math.max(0, i - sec(0.8)), b = Math.min(n - 1, i + sec(0.3));
      const sc = me.scale[i];
      const win = (arr: number[], lo: number, hi: number) => arr.slice(Math.max(0, lo), Math.min(n, hi + 1));
      const maxOf = (arr: number[]) => (arr.length ? Math.max(...arr) : 0);
      const minOf = (arr: number[]) => (arr.length ? Math.min(...arr) : 0);
      const above = (k: number) => (me.shY[k] - me.wrY[k]) / me.scale[k];          // 手が肩よりどれだけ上か
      const reach = (k: number) => ((me.wrX[k] - me.hipX[k]) * dir[k]) / me.scale[k];  // 手が腰より相手の方へどれだけ出ているか
      const dist = (k: number) => Math.hypot(op.hipX[k] - me.hipX[k], op.hipY[k] - me.hipY[k]) / me.scale[k];
      const aboveWin: number[] = []; for (let k = a; k <= i; k++) aboveWin.push(above(k));
      const distWin: number[] = []; for (let k = a; k <= b; k++) distWin.push(dist(k));
      const hipFwd = ((me.hipX[b] - me.hipX[a]) * dir[i]) / sc;
      const hipV: number[] = []; for (let k = a + 1; k <= b; k++) hipV.push((((me.hipX[k] - me.hipX[k - 1]) * dir[k]) / me.scale[k]) * per);
      const oppBack = ((op.hipX[b] - op.hipX[a]) * -dir[i]) / sc;
      let presentN = 0; for (let k = a; k <= b; k++) if (me.present[k]) presentN++;
      let jump = 0; for (let k = Math.max(0, i - h2); k <= Math.min(n - 1, i + h2); k++) if (me.jumped[k] || op.jumped[k]) jump = 1;
      // 頭の沈み（鼻と肩の高さの差の変わり方）。打つと前へ体を送り、頭が肩に近づく
      const torsoLean = (k: number) => (me.noseY[k] - me.shY[k]) / me.scale[k];
      const f = [
        down[i], maxOf(win(down, i - h2, i + h2)), fwd[i], maxOf(win(fwd, i - h2, i + h2)),
        Math.hypot(Math.max(down[i], 0), Math.max(fwd[i], 0)),
        (me.wrY[i] - minOf(win(me.wrY, a, i))) / sc,            // 振りかぶってからの下がり
        above(i), maxOf(aboveWin),
        reach(i), reach(i) - reach(a),
        hipFwd, maxOf(hipV), (me.hipY[b] - me.hipY[a]) / sc,
        me.elbow[i], me.elbow[i] - me.elbow[a],
        dist(i), minOf(distWin), distWin[0] - minOf(distWin),
        op.present[i] ? 1 : 0,
        maxOf(win(opDown, i - h3, i + h3)), maxOf(win(opFwd, i - h3, i + h3)), oppBack,
        jump, me.wrVis[i], presentN / (b - a + 1), sc,
        rank(sDown, down[i]), rank(sFwd, fwd[i]),
        Math.min(5, (i - prev) / fps),
        torsoLean(i) - torsoLean(a),
      ];
      prev = i;
      // 打った（当たった）瞬間: 手の速さのピークのあと、速さが 35% より落ちた最初のコマ（0.3秒まで）。
      // 正解の印は「当たった瞬間」に付けてあり、ゆっくり大きく打つと速さのピークから 0.3〜0.5秒遅れる（基本技の演武で 61%→78%。
      // 試合は打突が速いので、待つのを 0.3秒までにする。0.6秒まで待つと試合で 79%→75% に下がった）
      let hitAt = i;
      for (let k = i + 1; k <= Math.min(n - 1, i + sec(0.3)); k++) {
        const v = Math.hypot(Math.max(down[k], 0), Math.max(fwd[k], 0));
        hitAt = k;
        if (v < 0.35 * Math.max(1e-6, Math.hypot(Math.max(down[i], 0), Math.max(fwd[i], 0)))) break;
      }
      const side = op.present[hitAt] ? (me.hipX[hitAt] < op.hipX[hitAt] ? 'L' : 'R') : null;
      out.push({ frame: hitAt, t: hitAt / fps, player: p, side, score: score[i], f: [...f, (hitAt - i) / fps].map((v) => (Number.isFinite(v) ? +v.toFixed(4) : 0)) });
    }
  }
  return out.sort((x, y) => x.frame - y.frame);
}

// ---------------------------------------------------------------- 技（打った部位）の見分け
// 打った瞬間（frame）が分かっているとき、その打突が 面・小手・胴・突き のどれかを見分けるための数字。
// 自分の手首が「相手の頭・肩・腰・手首」のどの高さで止まったか、振りかぶりの高さ、手の出方（下へ振るか前へ突くか）、
// 打つ前後の手の通り道を見る。学習は CG（答えが正確に分かる）と本物の印で行う（backend/tools/cg_part_eval.py）。
export const PART_FEATURE_NAMES = [
  'wr_vs_opp_nose', 'wr_vs_opp_sh', 'wr_vs_opp_hip', 'wr_vs_opp_wr', 'wr_x_to_opp_wr', 'wr_vs_own_sh', 'raise_max',
  'reach', 'wr_to_opp_hip_x', 'dist', 'elbow', 'down_vmax', 'fwd_vmax', 'fwd_share', 'hip_fwd', 'hip_drop',
  'wy_m6', 'wy_m4', 'wy_m2', 'wy_p2', 'wx_m6', 'wx_m4', 'wx_m2', 'wx_p2', 'opp_present',
] as const;

/** player が frame に打った打突の、部位を見分けるための数字（PART_FEATURE_NAMES の順） */
export function partFeatures(frames: Frame[], fps: number, player: 0 | 1, frame: number, tracks?: Track[]): number[] {
  const T = tracks || [buildTrack(frames, 0, fps), buildTrack(frames, 1, fps)];
  const me = T[player], op = T[1 - player];
  const n = me.hipX.length;
  const h = Math.max(0, Math.min(n - 1, frame));
  const at = (k: number) => Math.max(0, Math.min(n - 1, k));
  const sec = (s: number) => Math.max(1, Math.round(s * fps));
  const sc = me.scale[h];
  const dir = Math.abs(op.hipX[h] - me.hipX[h]) > 0.01 ? Math.sign(op.hipX[h] - me.hipX[h]) : (player === 0 ? 1 : -1);
  const per = fps / 10;
  let downMax = 0, fwdMax = 0, raise = -9;
  for (let k = at(h - sec(0.4)); k <= h; k++) {
    if (k > 0) {
      downMax = Math.max(downMax, ((me.wrY[k] - me.wrY[k - 1]) / me.scale[k]) * per);
      fwdMax = Math.max(fwdMax, (((me.wrX[k] - me.wrX[k - 1]) * dir) / me.scale[k]) * per);
    }
  }
  for (let k = at(h - sec(0.8)); k <= h; k++) raise = Math.max(raise, (me.shY[k] - me.wrY[k]) / me.scale[k]);
  const wy = (s: number) => (me.wrY[at(h + sec(Math.abs(s)) * Math.sign(s))] - me.wrY[h]) / sc;
  const wx = (s: number) => ((me.wrX[at(h + sec(Math.abs(s)) * Math.sign(s))] - me.wrX[h]) * dir) / sc;
  const f = [
    (op.noseY[h] - me.wrY[h]) / sc, (op.shY[h] - me.wrY[h]) / sc, (op.hipY[h] - me.wrY[h]) / sc, (op.wrY[h] - me.wrY[h]) / sc,
    ((op.wrX[h] - me.wrX[h]) * dir) / sc, (me.shY[h] - me.wrY[h]) / sc, raise,
    ((me.wrX[h] - me.hipX[h]) * dir) / sc, ((op.hipX[h] - me.wrX[h]) * dir) / sc,
    Math.hypot(op.hipX[h] - me.hipX[h], op.hipY[h] - me.hipY[h]) / sc, me.elbow[h],
    downMax, fwdMax, fwdMax / Math.max(1e-6, Math.abs(downMax) + Math.abs(fwdMax)),
    ((me.hipX[at(h + sec(0.3))] - me.hipX[at(h - sec(0.6))]) * dir) / sc, (me.hipY[at(h + sec(0.3))] - me.hipY[at(h - sec(0.6))]) / sc,
    wy(-0.6), wy(-0.4), wy(-0.2), wy(0.2), wx(-0.6), wx(-0.4), wx(-0.2), wx(0.2),
    op.present[h] ? 1 : 0,
  ];
  return f.map((v) => (Number.isFinite(v) ? +v.toFixed(4) : 0));
}
