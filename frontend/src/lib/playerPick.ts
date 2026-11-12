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

function poseBox(pose: any): [number, number, number, number] | null {
  if (!pose || pose.position_only) return null;
  const pts = Object.values(pose).filter((j: any) => j && typeof j.x === 'number' && (j.visibility == null || j.visibility >= 0.3)) as any[];
  if (pts.length < 4) return null;
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function tapHits(pose: any, tap: PickPoint): boolean {
  const b = poseBox(pose);
  if (!b) return false;
  const mx = (b[2] - b[0]) * 0.25 + 0.01, my = (b[3] - b[1]) * 0.15 + 0.01;
  return tap.x >= b[0] - mx && tap.x <= b[2] + mx && tap.y >= b[1] - my && tap.y <= b[3] + my;
}

/**
 * poses[0] がタップした人になるように並べ替える（サーバーが古く、自動で2人を出したとき用）。
 * タップした時刻の前後0.5秒で、タップした点が poses[1] の外枠にだけ入るコマが多ければ入れ替える。
 */
export function orderByTap<T>(frames: T[], tap: PickPoint | undefined, fps = 10): T[] {
  if (!tap || !Array.isArray(frames) || !frames.length) return frames;
  const t = typeof tap.t === 'number' ? tap.t : 0;
  let keep = 0, swap = 0;
  frames.forEach((fr: any, i) => {
    const ft = typeof fr?.source_time_sec === 'number' ? fr.source_time_sec : i / fps;
    if (Math.abs(ft - t) > 0.5) return;
    const ps = fr?.poses;
    if (!Array.isArray(ps) || ps.length < 2) return;
    const h0 = tapHits(ps[0], tap), h1 = tapHits(ps[1], tap);
    if (h0 && !h1) keep++;
    if (h1 && !h0) swap++;
  });
  if (swap <= keep) return frames;
  for (const fr of frames as any[]) {
    const ps = fr?.poses;
    if (!Array.isArray(ps) || ps.length < 2) continue;
    fr.poses = [ps[1], ps[0], ...ps.slice(2)];
    if (Array.isArray(fr.status) && fr.status.length >= 2) fr.status = [fr.status[1], fr.status[0], ...fr.status.slice(2)];
    const first = fr.poses[0];
    if (first) Object.assign(fr, first);
  }
  return frames;
}
