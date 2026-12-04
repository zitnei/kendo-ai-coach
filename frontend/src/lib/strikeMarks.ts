// 人が押して決めた打突の部位（面・小手・胴・突き）と、「打っていない」「ここで打った」の印。
//
// 映像からの自動判定では部位が決まらない（今の動画では画像を見ても約6割）。そこで、
// 見た人が1回押して決められるようにする。押した印は分析の記録（score_details.strikeMarks）に残り、
// 正解データとしても使える。自動の判定とは必ず区別して出す。
import type { MatchEvent, StrikeEvent } from '@/lib/matchEvents';
import type { Tech } from '@/lib/matchAnalysis';
import { PART_JP, type Part } from '@/lib/strikePart';
import { parseScenes, techOf, type SceneNote } from '@/lib/sceneNotes';

export type UserPart = Part | 'none';   // none = 打っていない（誤検出）
export interface StrikeMarks {
  version: 1;
  /** 自動で出た打突への印。鍵は「選手番号-時刻（0.1秒）」。骨格を直して数え直しても、近い時刻なら引き継ぐ */
  marks: { t: number; player: 0 | 1; part: UserPart | null; by?: 0 | 1 }[];   // by = 人が直した「打った選手」
  /** 人が足した打突（自動では見つからなかったもの） */
  added: { id: string; t: number; player: 0 | 1; part: Part | null }[];
  /** 骨格が見えない場面で、人が入れた「何が起きていたか」（src/lib/sceneNotes.ts） */
  scenes?: SceneNote[];
}
export const emptyMarks = (): StrikeMarks => ({ version: 1, marks: [], added: [] });

const NEAR = 0.25;   // この秒数以内の同じ選手の打突は、同じ打突とみなす
const same = (a: { t: number; player: number }, b: { t: number; player: number }) => a.player === b.player && Math.abs(a.t - b.t) <= NEAR;
const TECH: Partial<Record<Part, Tech>> = { men: '面', kote: '小手', do: '胴' };

export function parseMarks(raw: unknown): StrikeMarks {
  const m = raw as any;
  if (!m || !Array.isArray(m.marks) || !Array.isArray(m.added)) return emptyMarks();
  const scenes = parseScenes(m.scenes);
  return { version: 1, marks: m.marks.filter((x: any) => Number.isFinite(x?.t)), added: m.added.filter((x: any) => Number.isFinite(x?.t)),
    ...(scenes.length ? { scenes } : {}) };
}

/** 自動で出た打突に印を付ける（part=null で取り消し） */
export function setMark(m: StrikeMarks, e: { t: number; player: 0 | 1 }, part: UserPart | null): StrikeMarks {
  const old = m.marks.find((x) => same(x, e));
  const marks = m.marks.filter((x) => !same(x, e));
  if (part || old?.by != null) marks.push({ t: e.t, player: e.player, part, ...(old?.by != null ? { by: old.by } : {}) });
  return { ...m, marks };
}
/** 打った選手を直す（音だけでは、どちらが打ったかは分からない）。by=null で自動に戻す */
export function setBy(m: StrikeMarks, e: { t: number; player: 0 | 1 }, by: 0 | 1 | null): StrikeMarks {
  const old = m.marks.find((x) => same(x, e));
  const marks = m.marks.filter((x) => !same(x, e));
  const keepBy = by != null && by !== e.player;
  if (old?.part || keepBy) marks.push({ t: e.t, player: e.player, part: old?.part ?? null, ...(keepBy ? { by: by! } : {}) });
  return { ...m, marks };
}
/** 見逃した打突を足す */
export function addStrike(m: StrikeMarks, t: number, player: 0 | 1, part: Part | null): StrikeMarks {
  const tt = +t.toFixed(1);
  return { ...m, added: [...m.added.filter((x) => !same(x, { t: tt, player })), { id: `u${player}-${Math.round(tt * 10)}`, t: tt, player, part }] };
}
export function setAddedPart(m: StrikeMarks, id: string, part: Part | null): StrikeMarks {
  return { ...m, added: m.added.map((x) => (x.id === id ? { ...x, part } : x)) };
}
export function removeAdded(m: StrikeMarks, id: string): StrikeMarks {
  return { ...m, added: m.added.filter((x) => x.id !== id) };
}

export interface MarkedStrike extends StrikeEvent {
  /** 人が決めた部位（無ければ undefined）。none は一覧から外すが、showRejected のときは残す */
  userPart?: UserPart;
  /** 人が足した打突 */
  added?: boolean;
  /** 自動で付いた選手（人が直す前）。印を引くときの鍵 */
  autoPlayer?: 0 | 1;
  /** 骨格が見えない場面に、人が「打った」と入れたもの（鍵は場面の id） */
  fromScene?: boolean;
}
export type MarkedEvent = MarkedStrike | Exclude<MatchEvent, StrikeEvent>;

/**
 * 自動の出来事に、人の印を重ねる。
 * - 人が部位を決めた打突は、その部位の名前にする（自動の判定より人を優先）
 * - 「打っていない」は外す（showRejected=true なら残す）
 * - 人が足した打突を入れる
 */
export function applyMarks(events: MatchEvent[], m: StrikeMarks, fps = 10, showRejected = false): MarkedEvent[] {
  const out: MarkedEvent[] = [];
  for (const e of events) {
    if (e.kind !== 'strike') { out.push(e); continue; }
    const mk = m.marks.find((x) => same(x, e));
    if (!mk) { out.push(e); continue; }
    if (mk.part === 'none') { if (showRejected) out.push({ ...e, userPart: 'none', name: '打っていない（人が外した）' }); continue; }
    const who = { player: mk.by ?? e.player, autoPlayer: e.player, id: mk.by != null ? `${e.id}-by${mk.by}` : e.id };
    if (!mk.part) { out.push({ ...e, ...who }); continue; }
    const jp = PART_JP[mk.part];
    out.push({ ...e, ...who, userPart: mk.part, tech: TECH[mk.part] ?? null, renzoku: false,
      name: e.cat === 'hiki' ? `引き${jp}` : jp, checks: { ...e.checks, part: 'ok' } });
  }
  for (const a of m.added) {
    const jp = a.part ? PART_JP[a.part] : null;
    out.push({ kind: 'strike', id: a.id, t: a.t, frame: Math.round(a.t * fps), player: a.player, added: true,
      userPart: a.part ?? undefined, tech: a.part ? TECH[a.part] ?? null : null, name: jp ?? '打突（部位は分からない）',
      cat: 'shikake', chance: null, renzoku: false, checks: { part: a.part ? 'ok' : 'unknown', sound: 'unknown', stop: 'unknown' } });
  }
  for (const n of m.scenes ?? []) {
    if (n.state !== 'strike') continue;
    const tk = techOf(n.tech);
    const part = tk?.part ?? null;
    const t = n.t ?? (n.from + n.to) / 2;
    out.push({ kind: 'strike', id: n.id, t, frame: Math.round(t * fps), player: n.player, added: true, fromScene: true,
      userPart: part ?? undefined, tech: part ? TECH[part] ?? null : null, name: tk && tk.key !== 'unknown' ? tk.jp : '打突（技は分からない）',
      cat: tk?.hiki ? 'hiki' : 'shikake', chance: null, renzoku: false, checks: { part: part ? 'ok' : 'unknown', sound: 'unknown', stop: 'unknown' } });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** 人の印の数（画面の説明用） */
export function countMarks(m: StrikeMarks) {
  return { decided: m.marks.filter((x) => x.part && x.part !== 'none').length + m.added.filter((x) => x.part).length,
    rejected: m.marks.filter((x) => x.part === 'none').length, added: m.added.length, scenes: (m.scenes ?? []).length };
}
