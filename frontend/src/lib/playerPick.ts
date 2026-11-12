// 分析する選手の選び方（アップロード画面）。
//
// - 自分だけ（基本）: 自分を1人タップする。相手は「打てる距離か（間合い）」を測るための
//   腰の位置だけを使い、相手の骨格・採点は作らない。相手の同意がいらない。
// - 二人とも: 「相手の同意をもらいました」を押したときだけ、2人目をタップできる。
//
// タップは、動画を止めて「2人が立って構えている場面」で行う。サーバーはその場面から
// 前後に選手を追う（動画の最初の蹲踞などから追うと審判を掴みやすいため）。

export type PickPoint = { x: number; y: number; t?: number };
export type PickMode = 'self' | 'both';

/** 2人目は、1人目と同じ場面（この秒数以内）でタップしてもらう */
export const SAME_SCENE_SEC = 0.5;
/** 既にある印の近く（画面の割合）をタップしたら、その印を外す */
const NEAR = 0.06;

export type PickResult = { next: PickPoint[]; message?: string };

/** タップ1回で、選んだ選手の並びがどう変わるか。 */
export function applyPick(cur: PickPoint[], point: PickPoint, mode: PickMode, consent: boolean): PickResult {
  const near = cur.findIndex((m) => Math.hypot(m.x - point.x, m.y - point.y) < NEAR);
  if (near >= 0) return { next: cur.filter((_, i) => i !== near) };
  const limit = mode === 'both' && consent ? 2 : 1;
  if (cur.length === 0) return { next: [point] };
  if (limit === 1) {
    // 自分だけ: 別の所をタップしたら、自分を選び直したとみなす
    return { next: [point] };
  }
  if (cur.length >= 2) return { next: cur, message: '2人まで選べます。選び直すときは、印をタップして外してください。' };
  const t0 = cur[0].t;
  if (typeof t0 === 'number' && typeof point.t === 'number' && Math.abs(point.t - t0) > SAME_SCENE_SEC) {
    return { next: cur, message: `相手は、自分をタップしたのと同じ場面（${t0.toFixed(1)}秒）でタップしてください。` };
  }
  return { next: [...cur, point] };
}

/** サーバーに渡す「相手の扱い」。自分だけなら 'position'（相手は位置だけ）。 */
export function opponentModeFor(picked: PickPoint[], mode: PickMode, consent: boolean): '' | 'position' {
  return mode === 'both' && consent && picked.length >= 2 ? '' : 'position';
}

/**
 * 相手（poses[1]）を腰の位置だけにする。サーバーも同じことをするが、
 * サーバーが使えずブラウザで骨格を出したときにも、相手の骨格を残さないために使う。
 */
export function opponentPositionOnly<T>(frames: T[]): T[] {
  for (const fr of (frames || []) as any[]) {
    const ps = fr && fr.poses;
    if (!Array.isArray(ps) || ps.length < 2 || !ps[1]) continue;
    const p = ps[1];
    if (p.position_only) continue;
    ps[1] = { left_hip: p.left_hip, right_hip: p.right_hip, position_only: true };
  }
  return frames;
}

/** 相手が「位置だけ」か（その場合、相手の採点は作らない）。 */
export function isPositionOnly(pose: any): boolean {
  return !!(pose && pose.position_only);
}
