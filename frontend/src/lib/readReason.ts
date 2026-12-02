// 「なぜ今、技を読めていないか」を、骨格のコマから人が読める言葉にする（試合ビューアで使う）。
// 画面から切り離した純関数。
import type { Frame, Pose } from '@/lib/types';
import { estimatePositions } from '@/lib/positionEstimate';

export type ReadCode =
  | 'ok' | 'ok_opp_estimated' | 'estimated' | 'clinch' | 'occluded' | 'out_of_view' | 'lost' | 'not_filmed'
  | 'position_only' | 'partial_body' | 'no_wrist' | 'no_opponent' | 'no_data';

export const READ_JP: Record<ReadCode, string> = {
  ok: '骨格が取れていて、技を読めます',
  ok_opp_estimated: '骨格が取れていて、技を読めます（相手の骨格は出ていませんが、前後の位置から打てる距離かどうかを見ています）',
  estimated: '見失った間を前後からつないだ推定の骨格です（技の判定には使いません）',
  clinch: '二人が重なっているので、取り違えを防ぐため骨格を出していません（鍔ぜり合い・すれ違いなど）',
  occluded: '審判など、ほかの人の陰に隠れています',
  out_of_view: '選手が画面の外に出ています',
  lost: '選手を見失っています（審判の陰・カメラの切り替え・人が多い場面・画面が粗いなど）',
  not_filmed: 'この区間は試合が写っていません',
  position_only: '相手の同意が無いので、骨格は作らず位置だけを残しています',
  partial_body: '体の一部（肩・腰）しか写っていないので、構えや打ちを読めません',
  no_wrist: '手首がはっきり見えないので、竹刀を振る動きを読みにくくなっています',
  no_opponent: '相手の位置が分からないので、打てる距離かどうかを判定できません（相手が前後12秒のあいだ写っていません）',
  no_data: 'この端末に骨格が保存されていません',
};

/** 画面の帯に塗る色（読めない理由の種類ごと） */
export const READ_COLOR: Record<ReadCode, string> = {
  ok: 'transparent', ok_opp_estimated: 'transparent', estimated: '#a8a29e', clinch: '#a855f7', occluded: '#f97316', out_of_view: '#f97316',
  lost: '#ef4444', not_filmed: '#57534e', position_only: 'transparent', partial_body: '#eab308',
  no_wrist: '#facc15', no_opponent: '#fb923c', no_data: '#57534e',
};

const vis = (p: Pose, k: string) => {
  const j = p[k] as any;
  return j && typeof j.x === 'number' ? (typeof j.visibility === 'number' ? j.visibility : 1) : 0;
};
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

function poseOf(f: Frame | undefined, k: 0 | 1): Pose | null {
  if (!f) return null;
  if (Array.isArray(f.poses)) return (f.poses[k] as Pose) ?? null;
  return k === 0 && ((f as any).nose || (f as any).left_hip) ? (f as unknown as Pose) : null;
}

/** 技を読めているか（相手の位置を前後からつないだ場合も読めている） */
export const isReadable = (c: ReadCode) => c === 'ok' || c === 'ok_opp_estimated';

/** 相手の骨格が無いコマで、相手の位置を前後からつなげるか（コマごと）。readCode の4つ目に渡す */
export function opponentEstimated(frames: Frame[] | null | undefined, k: 0 | 1, fps = 10): boolean[] {
  return estimatePositions(frames, (1 - k) as 0 | 1, fps).estimated;
}

/**
 * そのコマで、選手 k の技を読めるか・読めないならその理由。
 * oppEstimated: 相手の骨格が無くても、相手の位置を前後からつなげるコマか（opponentEstimated の値）
 */
export function readCode(f: Frame | undefined, k: 0 | 1, hasFrames = true, oppEstimated = false): ReadCode {
  if (!hasFrames) return 'no_data';
  const st = Array.isArray(f?.status) ? (f!.status as string[])[k] : undefined;
  const p = poseOf(f, k);
  if (p && (p as any).position_only) return 'position_only';
  if (!p) {
    if (st === 'clinch') return 'clinch';
    if (st === 'occluded') return 'occluded';
    if (st === 'out_of_view') return 'out_of_view';
    if (st === 'not_filmed') return 'not_filmed';
    return 'lost';
  }
  if (st === 'interpolated') return 'estimated';
  if (avg(['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'].map((j) => vis(p, j))) < 0.3) return 'partial_body';
  if (Math.max(vis(p, 'left_wrist'), vis(p, 'right_wrist')) < 0.3) return 'no_wrist';
  const o = poseOf(f, (1 - k) as 0 | 1);
  if (!o) return oppEstimated ? 'ok_opp_estimated' : 'no_opponent';
  return 'ok';
}

/** 動画全体で、選手 k の「読めた・読めない理由」ごとのコマ数（多い順） */
export function readSummary(frames: Frame[] | null | undefined, k: 0 | 1, fps = 10): { code: ReadCode; n: number; pct: number }[] {
  if (!frames?.length) return [{ code: 'no_data', n: 0, pct: 100 }];
  const cnt = new Map<ReadCode, number>();
  const est = opponentEstimated(frames, k, fps);
  frames.forEach((f, i) => { const c = readCode(f, k, true, est[i]); cnt.set(c, (cnt.get(c) ?? 0) + 1); });
  return [...cnt.entries()].map(([code, n]) => ({ code, n, pct: Math.round((100 * n) / frames.length) }))
    .sort((a, b) => b.n - a.n);
}

/**
 * 選手 k を見失っている場面（骨格が無く、重なり・画面の外などの理由も付いていないコマの続き）。
 * 人が押して付け直すときに、順に飛ぶために使う。minSec より短いものは出さない（一瞬の抜けは数に入れない）。
 */
export function lostRuns(frames: Frame[] | null | undefined, k: 0 | 1, fps = 10, minSec = 0.5): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  if (!frames?.length) return out;
  const min = Math.max(1, Math.round(minSec * (fps || 10)));
  let start = -1;
  for (let i = 0; i <= frames.length; i++) {
    const lost = i < frames.length && readCode(frames[i], k) === 'lost';
    if (lost && start < 0) start = i;
    if (!lost && start >= 0) { if (i - start >= min) out.push({ from: start, to: i - 1 }); start = -1; }
  }
  return out;
}

/** 今のコマ cur の次に直す見失いの場面（今その中に居るなら、その次。最後まで行ったら最初に戻る）。無ければ null */
export function nextLostRun(runs: { from: number; to: number }[], cur: number): { from: number; to: number } | null {
  if (!runs.length) return null;
  return runs.find((r) => r.from > cur) ?? runs[0];
}

/** 時間の帯に塗る区間（同じ理由が続く所をまとめる）。ok と位置だけは塗らない */
export function readBands(frames: Frame[] | null | undefined, k: 0 | 1, fps: number): { from: number; to: number; code: ReadCode }[] {
  const out: { from: number; to: number; code: ReadCode }[] = [];
  if (!frames?.length) return out;
  let cur: ReadCode | null = null, start = 0;
  const flush = (end: number) => {
    if (cur && READ_COLOR[cur] !== 'transparent') out.push({ from: start / fps, to: end / fps, code: cur });
  };
  const est = opponentEstimated(frames, k, fps);
  frames.forEach((f, i) => {
    const c = readCode(f, k, true, est[i]);
    if (c !== cur) { flush(i); cur = c; start = i; }
  });
  flush(frames.length);
  return out;
}
