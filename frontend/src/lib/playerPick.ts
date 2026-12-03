// 分析する選手の選び方（アップロード画面）。
//
// - 自分だけ（基本）: 自分の骨格だけを分析・保存する。相手は「打てる距離か（間合い）」を
//   測るための腰の位置だけを残し、相手の骨格・採点は作らない。相手の同意がいらない。
// - 二人とも: 「相手の同意をもらいました」を押したときだけ、相手も分析・保存する。
//
// 自分がどちらかは、確認の「あなたはどちらですか？」（selfRole）で決める。
// 答えが無いときは選手①を自分とみなす。

export type PickMode = 'self' | 'both';

/** 相手も分析してよいか（二人とも＋同意あり）。 */
export function analyzeBoth(mode: PickMode, consent: boolean): boolean {
  return mode === 'both' && consent;
}

/** 自分（selfRole）を poses[0] に並べ替える。並べ替えたら selfRole は 0 になる。 */
export function putSelfFirst<T>(frames: T[], selfRole: 0 | 1 | null | undefined): T[] {
  if (selfRole !== 1 || !Array.isArray(frames)) return frames;
  for (const fr of frames as any[]) {
    const ps = fr?.poses;
    if (!Array.isArray(ps) || ps.length < 2) continue;
    fr.poses = [ps[1], ps[0], ...ps.slice(2)];
    if (Array.isArray(fr.status) && fr.status.length >= 2) fr.status = [fr.status[1], fr.status[0], ...fr.status.slice(2)];
    if (Array.isArray(fr.shinai) && fr.shinai.length >= 2) fr.shinai = [fr.shinai[1], fr.shinai[0], ...fr.shinai.slice(2)];
    const first = fr.poses[0];
    if (first) Object.assign(fr, first);
  }
  (frames as any).selfRole = 0;
  return frames;
}

/**
 * 相手（poses[1]）を腰の位置だけにする。間合い（打てる距離か）を測るのに使う分だけ残し、
 * 同意のない相手の骨格は端末にもアカウントにも残さない。
 */
export function opponentPositionOnly<T>(frames: T[]): T[] {
  for (const fr of (frames || []) as any[]) {
    const ps = fr && fr.poses;
    if (Array.isArray(ps) && ps.length >= 2 && ps[1] && !ps[1].position_only) {
      const p = ps[1];
      ps[1] = { left_hip: p.left_hip, right_hip: p.right_hip, position_only: true };
    }
    if (fr && Array.isArray(fr.shinai) && fr.shinai.length >= 2) fr.shinai[1] = null;
  }
  if (frames) (frames as any).opponentPositionOnly = true;
  return frames;
}

/** 相手が「位置だけ」か（その場合、相手の採点は作らない・描かない）。 */
export function isPositionOnly(pose: any): boolean {
  return !!(pose && pose.position_only);
}
