// 試合ビューアで人が決めた打突の部位を、正解データとしてサーバーに送る。
//
// 部位の自動判定は、竹刀の先の見分けが9割に届くまで止めてある。人が押して決めた打突を集めて、
// 竹刀と部位の見分け方を学び直す材料にする（管理者は「正解データ」の画面で集まった数を見られる）。
// 送るのは、打突の時刻・部位・打った選手と、その前後（-1.0〜+0.8秒）の2人の骨格の数字だけ。動画は送らない。
import type { Frame } from './types';
import type { StrikeMarks } from './strikeMarks';
import { strikeLabels, type StrikeLabel } from './api';
import { isAuthed } from './authState';

const JOINTS = ['nose', 'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist',
  'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'] as const;
const PRE = 1.0, POST = 0.8;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** 1人の骨格を [x, y, 見えている度合い] ×13 の短い数字の並びにする（無ければ null） */
function packPose(p: any): number[] | null {
  if (!p) return null;
  const out: number[] = [];
  for (const j of JOINTS) {
    const q = p[j];
    if (q && typeof q.x === 'number') out.push(r3(q.x), r3(q.y), Math.round((q.visibility ?? 1) * 100) / 100);
    else out.push(-1, -1, 0);
  }
  return out;
}

/** 打突の前後の骨格。[打った人, 相手] の順に並べ替える */
function snippet(frames: Frame[], fps: number, t: number, striker: 0 | 1): unknown[] | null {
  if (!frames?.length) return null;
  const c = Math.round(t * fps);
  const a = Math.max(0, c - Math.round(PRE * fps)), b = Math.min(frames.length - 1, c + Math.round(POST * fps));
  const out: unknown[] = [];
  for (let i = a; i <= b; i++) {
    const ps = (frames[i] as any)?.poses || [];
    out.push([i - c, packPose(ps[striker]), packPose(ps[1 - striker])]);
  }
  return out;
}

export function labelsFromMarks(marks: StrikeMarks, frames: Frame[], fps: number): StrikeLabel[] {
  const out: StrikeLabel[] = [];
  // 部位を決めていなくても、技を決めた打突は送る（部位は unknown）
  const extra = (m: { hit?: boolean; waza?: string; wazaAi?: string; fail?: string }, rejected: boolean) => rejected ? {} : {
    ...(typeof m.hit === 'boolean' ? { hit: m.hit } : {}), ...(m.waza ? { waza: m.waza, ...(m.wazaAi ? { wazaAi: m.wazaAi } : {}) } : {}),
    ...(m.hit === false && m.fail ? { fail: m.fail } : {}),
  };
  for (const m of marks.marks) {
    if (!m.part && !m.waza) continue;
    const striker = (m.by ?? m.player) as 0 | 1;
    out.push({ t: m.t, part: m.part ?? 'unknown', striker, added: false, ...extra(m, m.part === 'none'), pose: snippet(frames, fps, m.t, striker) });
  }
  for (const m of marks.added) {
    if (!m.part && !m.waza) continue;
    out.push({ t: m.t, part: m.part ?? 'unknown', striker: m.player, added: true, ...extra(m, false), pose: snippet(frames, fps, m.t, m.player) });
  }
  return out;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** 印が変わるたびに呼ぶ。続けて押したときは2秒待ってまとめて送る。ログインしていない・見本の分析は送らない */
export function syncStrikeLabels(analysisId: string, marks: StrikeMarks, frames: Frame[], fps: number): void {
  if (!isAuthed() || !analysisId || analysisId.startsWith('demo')) return;
  const old = timers.get(analysisId);
  if (old) clearTimeout(old);
  timers.set(analysisId, setTimeout(() => {
    timers.delete(analysisId);
    strikeLabels.put(analysisId, fps, labelsFromMarks(marks, frames, fps), marks.tsuba ?? []).catch(() => { /* 送れなくても印は分析に残っている */ });
  }, 2000));
}
