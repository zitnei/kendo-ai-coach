// 骨格のコマと動画の時刻を正しく対応させる。
//
// サーバーは動画のコマ数に合わせて「1秒におよそ10コマ」で骨格を取る（元の動画が 24コマ/秒なら
// 2コマおき＝12コマ/秒、25コマ/秒なら3コマおき＝約8.3コマ/秒）。以前は画面がいつも「10コマ/秒」と
// 決めつけて「今の秒数×10」で何コマ目かを出していたため、時間がたつほど骨格が動画から遅れた
// （47秒・564コマの動画で、最後に約8秒のずれ）。各コマに入っている source_time_sec（動画上の秒）を使う。
import type { Frame } from './types';

const t = (f: any): number | null => (f && typeof f.source_time_sec === 'number' ? f.source_time_sec : null);

/** 骨格の1秒あたりのコマ数。source_time_sec から求める。無ければ pose_fps、それも無ければ 10 */
export function skeletonFps(frames: Frame[] | null | undefined, fallback = 10): number {
  if (!frames || frames.length < 2) return (frames as any)?.pose_fps || fallback;
  const a = t(frames[0]), b = t(frames[frames.length - 1]);
  if (a != null && b != null && b > a) {
    const fps = (frames.length - 1) / (b - a);
    if (fps > 1 && fps < 120) return fps;
  }
  return (frames as any).pose_fps || fallback;
}

/** 動画の時刻 sec にいちばん近いコマの番号（source_time_sec が無ければ sec × fps） */
export function frameAtTime(frames: Frame[] | null | undefined, sec: number, fps: number): number {
  if (!frames || !frames.length) return 0;
  const n = frames.length;
  if (t(frames[0]) == null) return Math.max(0, Math.min(n - 1, Math.round(sec * fps)));
  let lo = 0, hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((t(frames[mid]) ?? 0) < sec) lo = mid + 1; else hi = mid;
  }
  if (lo > 0 && sec - (t(frames[lo - 1]) ?? 0) < (t(frames[lo]) ?? 0) - sec) lo--;
  return lo;
}
