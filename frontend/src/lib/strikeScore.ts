/**
 * 打突らしさの点数（学習したもの）。
 *
 * 以前は「拳が下がる速さ・振りかぶり量・相手との距離」のしきい値だけで打突を決めていた
 * （正解の打突186本で、見つけた 30%・出した打突の 90% が誤検出）。
 * ここでは、拳が下がる山をゆるい基準で全部拾い（候補）、前後の骨格から作った特徴に
 * 学習した重み（ロジスティック回帰）をかけて「打突らしさ」を出す。
 *
 * 学習: 試合6本の正解の打突（打突の印）＋ CG の「打突ではない」場面（攻め合い・間合い・
 * つばぜり合い・審判の旗）。特徴はこのファイルの strikeCandidates がそのまま作り、
 * scripts/dump_strike_candidates.mjs で書き出して学習する（学習と本番で同じ計算になるように）。
 * 重みは strikeModel.json。
 */
import type { Frame } from './types';
import MODEL from './strikeModel.json';

const vis = (p: any) => !!p && typeof p.x === 'number' && (p.visibility == null || p.visibility > 0.3);
function mid2(p: any, a: string, b: string): { x: number; y: number } | null {
  const A = p?.[a], B = p?.[b];
  if (vis(A) && vis(B)) return { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  if (vis(A)) return { x: A.x, y: A.y };
  if (vis(B)) return { x: B.x, y: B.y };
  return null;
}
function poseAt(fr: Frame, idx: number): any {
  const f = fr as any;
  return f && Array.isArray(f.poses) ? f.poses[idx] ?? null : null;
}

export const STRIKE_FEATURE_NAMES_V2 = [
  'dv', 'dv3', 'raise', 'upPre', 'upAt', 'advance', 'dist', 'oppSeen', 'meSeen', 'jump', 'scale',
  'reachX', 'oppDv', 'dvSum', 'rise', 'after', 'hipDrop', 'oppAdv',
] as const;

/** 候補を拾う基準（拳が1コマで胴体長の何倍下がったか）。アプリの以前の基準 0.12 よりゆるい */
export const CANDIDATE_DV = 0.04;

interface Sig { wy: number[]; wx: number[]; hx: number[]; hy: number[]; sy: number[]; sc: number[]; seen: number[]; jump: number[] }

function signals(frames: Frame[], idx: number): Sig {
  const s: Sig = { wy: [], wx: [], hx: [], hy: [], sy: [], sc: [], seen: [], jump: [] };
  let cW = 0.5, cWx = 0.5, cHx = 0.5, cHy = 0.6, cSh = 0.4, cSc = 0.15;
  let prev: { x: number; y: number } | null = null, prevI = -2;
  frames.forEach((fr, i) => {
    const p = poseAt(fr, idx);
    let jump = 0, seen = 0;
    if (p) {
      seen = 1;
      const w = mid2(p, 'left_wrist', 'right_wrist');
      if (w) { cWx = w.x; cW = w.y; }
      const h = mid2(p, 'left_hip', 'right_hip');
      if (h) {
        if (prev && prevI === i - 1 && Math.hypot(h.x - prev.x, h.y - prev.y) / (cSc > 0.01 ? cSc : 0.15) > 1.5) jump = 1;
        prev = h; prevI = i; cHx = h.x; cHy = h.y;
      }
      const sh = mid2(p, 'left_shoulder', 'right_shoulder');
      if (sh) cSh = sh.y;
      if (sh && h && Math.abs(h.y - sh.y) > 0.01) cSc = Math.abs(h.y - sh.y);
    }
    s.wy.push(cW); s.wx.push(cWx); s.hx.push(cHx); s.hy.push(cHy); s.sy.push(cSh); s.sc.push(cSc);
    s.seen.push(seen); s.jump.push(jump);
  });
  return s;
}

const range = (a: number, b: number) => { const r: number[] = []; for (let i = a; i < b; i++) r.push(i); return r; };
const maxOf = (xs: number[]) => xs.reduce((m, v) => Math.max(m, v), -Infinity);
const minOf = (xs: number[]) => xs.reduce((m, v) => Math.min(m, v), Infinity);
const meanOf = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/**
 * 1人ぶんの打突の候補（拳が下がる速さの山）と、その特徴。
 * 時間の幅は 1秒10コマのときのコマ数で書いてある（アプリの骨格は1秒10コマ）。
 */
export function strikeCandidates(frames: Frame[], idx: number): { frame: number; x: number[] }[] {
  const n = frames.length;
  if (n < 5) return [];
  const s = signals(frames, idx), o = signals(frames, 1 - idx);
  const sc = s.sc.map((v) => (v > 0.01 ? v : 0.15));
  const osc = o.sc.map((v) => (v > 0.01 ? v : 0.15));
  const dv = s.wy.map((v, i) => (i ? (v - s.wy[i - 1]) / sc[i] : 0));
  const odv = o.wy.map((v, i) => (i ? (v - o.wy[i - 1]) / osc[i] : 0));
  const up = s.sy.map((v, i) => (v - s.wy[i]) / sc[i]);         // 拳が肩より上なら正
  const out: { frame: number; x: number[] }[] = [];
  for (let i = 2; i < n - 2; i++) {
    if (dv[i] < CANDIDATE_DV || dv[i] < maxOf(dv.slice(i - 2, i + 3))) continue;
    if (!s.seen[i]) continue;
    const fac = Math.sign(o.hx[i] - s.hx[i]) || 1;
    const w3 = range(Math.max(0, i - 3), Math.min(n, i + 4));
    const a = Math.max(0, i - 8);
    const x = [
      dv[i],
      dv[i - 1] + dv[i] + dv[i + 1],
      (s.wy[i] - minOf(s.wy.slice(a, i + 1))) / sc[i],
      maxOf(up.slice(a, i + 1)),
      up[i],
      (s.hx[Math.min(n - 1, i + 3)] - s.hx[Math.max(0, i - 3)]) * fac / sc[i],
      o.seen[i] ? Math.hypot(o.hx[i] - s.hx[i], o.hy[i] - s.hy[i]) / sc[i] : 12,
      meanOf(w3.map((j) => o.seen[j])),
      meanOf(range(Math.max(0, i - 10), Math.min(n, i + 11)).map((j) => s.seen[j])),
      maxOf(w3.map((j) => s.jump[j])),
      sc[i],
      (s.wx[i] - s.hx[i]) * fac / sc[i],
      maxOf(w3.map((j) => odv[j])),
      dv.slice(Math.max(0, i - 3), i + 1).reduce((p, v) => p + v, 0),
      -minOf(dv.slice(a, i)),
      dv.slice(i + 1, Math.min(n, i + 4)).reduce((p, v) => p + v, 0),
      (s.hy[Math.min(n - 1, i + 2)] - s.hy[Math.max(0, i - 2)]) / sc[i],
      (o.hx[Math.min(n - 1, i + 3)] - o.hx[Math.max(0, i - 3)]) * -fac / osc[i],
    ];
    out.push({ frame: i, x });
  }
  return out;
}

interface StrikeModel { names: string[]; mean: number[]; std: number[]; coef: number[]; intercept: number; threshold: number; version: string }
export const STRIKE_MODEL = MODEL as StrikeModel;

/** 打突らしさ（0〜1） */
export function strikeProb(x: number[], m: StrikeModel = STRIKE_MODEL): number {
  let z = m.intercept;
  for (let k = 0; k < m.coef.length; k++) z += m.coef[k] * ((x[k] - m.mean[k]) / (m.std[k] || 1));
  return 1 / (1 + Math.exp(-z));
}

/** 学習した点数で選んだ打突のコマ（近いものは0.45秒の間を空けて、点の高い方を残す） */
export function scoredStrikePeaks(frames: Frame[], idx: number, fps: number, minSepSec = 0.45): number[] {
  const sep = Math.max(3, Math.round(fps * minSepSec));
  const picks = strikeCandidates(frames, idx)
    .map((c) => ({ f: c.frame, p: strikeProb(c.x) }))
    .filter((c) => c.p >= STRIKE_MODEL.threshold);
  const kept: { f: number; p: number }[] = [];
  for (const c of picks) {
    const last = kept[kept.length - 1];
    if (last && c.f - last.f < sep) { if (c.p > last.p) kept[kept.length - 1] = c; continue; }
    kept.push(c);
  }
  return kept.map((c) => c.f);
}

/**
 * 音と骨格で見つけた打突（バックエンドの strike_sound.py がコマに付ける snd = [選手0, 選手1] の打突らしさ）。
 * 音で見ていない分析（古い分析・音の無い動画・ブラウザだけの骨格）では null → 骨格だけの方法を使う。
 * 正解の打突186本（動画を1本ずつ外した採点）: 骨格だけ 見つけた37%・正しさ28% → 音＋骨格 55%・52%。
 */
export function soundStrikePeaks(frames: Frame[], idx: number, fps: number, minSepSec = 0.45, thr?: number): number[] | null {
  const head = frames[0] as any;
  if (!head || head.snd_model == null) return null;
  const th = thr ?? (typeof head.snd_thr === 'number' ? head.snd_thr : 0.43);
  const sep = Math.max(3, Math.round(fps * minSepSec));
  const picks: { f: number; p: number }[] = [];
  frames.forEach((fr, f) => { const p = (fr as any).snd?.[idx]; if (typeof p === 'number' && p >= th) picks.push({ f, p }); });
  const kept: { f: number; p: number }[] = [];
  for (const c of picks) {
    const last = kept[kept.length - 1];
    if (last && c.f - last.f < sep) { if (c.p > last.p) kept[kept.length - 1] = c; continue; }
    kept.push(c);
  }
  return kept.map((c) => c.f);
}

/** 音で見た打突らしさ（0〜1）。そのコマの前後 half コマで一番高いもの。音で見ていなければ null */
export function soundStrikeProb(frames: Frame[], idx: number, frame: number, half = 2): number | null {
  if ((frames[0] as any)?.snd_model == null) return null;
  let best = 0;
  for (let j = Math.max(0, frame - half); j <= Math.min(frames.length - 1, frame + half); j++) {
    const p = (frames[j] as any).snd?.[idx];
    if (typeof p === 'number' && p > best) best = p;
  }
  return best;
}

/**
 * 音と骨格で見つけた「打突があった瞬間」（左右を問わない。strike_sound.py の snd_ev）。
 * 「どちらが打ったか」は骨格からは五分五分でしか当たらない（打つ瞬間は2人が重なって骨格が消える。
 * 片方だけが打った179本で 55〜57%）ので、guess は見当にすぎない。画面で人が押して決める。
 * 左右なしの印が無い分析（古い分析・音の無い動画）では null。
 */
export interface SoundEvent { f: number; p: number; guess: 0 | 1 }
export function soundEvents(frames: Frame[], fps: number, thr?: number, minSepSec = 0.45): SoundEvent[] | null {
  const head = frames[0] as any;
  if (!head || typeof head.snd_ev_thr !== 'number') return null;
  const th = thr ?? head.snd_ev_thr;
  const sep = Math.max(3, Math.round(fps * minSepSec));
  const kept: SoundEvent[] = [];
  frames.forEach((fr, f) => {
    const p = (fr as any).snd_ev;
    if (typeof p !== 'number' || p < th) return;
    const s = (fr as any).snd;
    const c: SoundEvent = { f, p, guess: Array.isArray(s) && s[1] > s[0] ? 1 : 0 };
    const last = kept[kept.length - 1];
    if (last && f - last.f < sep) { if (p > last.p) kept[kept.length - 1] = c; return; }
    kept.push(c);
  });
  return kept;
}
/** 左右なしの打突のしきい値（ふつう／候補を増やすとき）。印が無ければ null */
export function soundEventThresholds(frames: Frame[] | null | undefined): { normal: number; more: number } | null {
  const t = (frames?.[0] as any)?.snd_ev_thr;
  return typeof t === 'number' ? { normal: t, more: t * 0.5 } : null;
}
