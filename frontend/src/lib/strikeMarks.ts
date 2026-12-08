// 人が押して決めた打突の部位（面・小手・胴・突き）と、「打っていない」「ここで打った」の印。
//
// 映像からの自動判定では部位が決まらない（今の動画では画像を見ても約6割）。そこで、
// 見た人が1回押して決められるようにする。押した印は分析の記録（score_details.strikeMarks）に残り、
// 正解データとしても使える。自動の判定とは必ず区別して出す。
import type { MatchEvent, StrikeEvent } from '@/lib/matchEvents';
import type { Tech } from '@/lib/matchAnalysis';
import { PART_JP, type Part } from '@/lib/strikePart';
import { isFailKey, isWazaKey, type FailKey, type WazaKey } from '@/lib/wazaKinds';

export type UserPart = Part | 'none';   // none = 打っていない（誤検出）
export interface StrikeMarks {
  version: 1;
  /** 自動で出た打突への印。鍵は「選手番号-時刻（0.1秒）」。骨格を直して数え直しても、近い時刻なら引き継ぐ */
  marks: { t: number; player: 0 | 1; part: UserPart | null; by?: 0 | 1; sure?: true; both?: true; hit?: boolean; hit2?: boolean; waza?: WazaKey; wazaAi?: WazaKey; fail?: FailKey }[];
  // by = 人が直した「打った選手」 / sure = どちらが打ったかを人が確かめた / both = 2人とも打った（相打ち）
  // hit = 人が見た当たり（true）／外れ（false＝打ったが当たらなかった・受けられた）。hit2 = 相打ちの、もう一方の選手の分
  // waza = 人が確かめた技（AI の見立てに「合ってる」を押したら、その技）。wazaAi = そのとき AI が出していた技
  // fail = 外れのとき、何が起きたか
  /** 人が足した打突（自動では見つからなかったもの） */
  added: { id: string; t: number; player: 0 | 1; part: Part | null; hit?: boolean; waza?: WazaKey; fail?: FailKey }[];
  /** 「近づいて重なった（つばぜり合い？）」を人が確かめた印。ok=false は、つばぜり合いではなかった */
  tsuba?: { t: number; ok: boolean }[];
}
export const emptyMarks = (): StrikeMarks => ({ version: 1, marks: [], added: [] });

const NEAR = 0.25;   // この秒数以内の同じ選手の打突は、同じ打突とみなす
const same = (a: { t: number; player: number }, b: { t: number; player: number }) => a.player === b.player && Math.abs(a.t - b.t) <= NEAR;
const TECH: Partial<Record<Part, Tech>> = { men: '面', kote: '小手', do: '胴' };

export function parseMarks(raw: unknown): StrikeMarks {
  const m = raw as any;
  if (!m || !Array.isArray(m.marks) || !Array.isArray(m.added)) return emptyMarks();
  const tsuba = Array.isArray(m.tsuba) ? m.tsuba.filter((x: any) => Number.isFinite(x?.t) && typeof x?.ok === 'boolean') : [];
  return { version: 1, marks: m.marks.filter((x: any) => Number.isFinite(x?.t)), added: m.added.filter((x: any) => Number.isFinite(x?.t)), ...(tsuba.length ? { tsuba } : {}) };
}

type Mk = StrikeMarks['marks'][number];
// 当たり／外れと技の印（打った選手を直しても、相打ちにしても残す）
const keepHit = (old: Mk | undefined) => ({
  ...(typeof old?.hit === 'boolean' ? { hit: old.hit } : {}), ...(typeof old?.hit2 === 'boolean' ? { hit2: old.hit2 } : {}),
  ...(isWazaKey(old?.waza) ? { waza: old.waza } : {}), ...(isWazaKey(old?.wazaAi) ? { wazaAi: old.wazaAi } : {}),
  ...(isFailKey(old?.fail) && old?.hit === false ? { fail: old.fail } : {}),
});
const hasHit = (old: Mk | undefined) => typeof old?.hit === 'boolean' || typeof old?.hit2 === 'boolean' || isWazaKey(old?.waza);
const keepWho = (old: StrikeMarks['marks'][number] | undefined) => ({
  ...(old?.by != null ? { by: old.by } : {}), ...(old?.sure ? { sure: true as const } : {}), ...(old?.both ? { both: true as const } : {}),
});
/** 自動で出た打突に印を付ける（part=null で取り消し） */
export function setMark(m: StrikeMarks, e: { t: number; player: 0 | 1 }, part: UserPart | null): StrikeMarks {
  const old = m.marks.find((x) => same(x, e));
  const marks = m.marks.filter((x) => !same(x, e));
  // 「打っていない」にしたら、当たり／外れの印は消す
  if (part === 'none') marks.push({ t: e.t, player: e.player, part, ...keepWho(old) });
  else if (part || old?.by != null || old?.sure || hasHit(old)) marks.push({ t: e.t, player: e.player, part, ...keepWho(old), ...keepHit(old) });
  return { ...m, marks };
}
/** 当たり（true）／外れ（false）を人が決める。hit=null で取り消し。twin=true は相打ちの、もう一方の選手の分 */
export function setHit(m: StrikeMarks, e: { t: number; player: 0 | 1 }, hit: boolean | null, twin = false): StrikeMarks {
  const old = m.marks.find((x) => same(x, e));
  const marks = m.marks.filter((x) => !same(x, e));
  const part = old?.part === 'none' ? null : old?.part ?? null;   // 当たり／外れを決めたら「打っていない」ではない
  const { hit: h1, hit2: h2, ...rest }: Mk = old ?? { t: e.t, player: e.player, part };
  const a = twin ? h1 : hit, b = twin ? hit : h2;
  const { fail, ...rest2 } = rest;
  const next: Mk = { ...rest2, part, ...(typeof a === 'boolean' ? { hit: a } : {}), ...(typeof b === 'boolean' ? { hit2: b } : {}),
    ...(a === false && fail ? { fail } : {}) };
  if (next.part || next.by != null || next.sure || hasHit(next)) marks.push(next);
  return { ...m, marks };
}
/** 打った選手を直す（音だけでは、どちらが打ったかは分からない）。by=null で自動に戻す */
export function setBy(m: StrikeMarks, e: { t: number; player: 0 | 1 }, by: 0 | 1 | null): StrikeMarks {
  const old = m.marks.find((x) => same(x, e));
  const marks = m.marks.filter((x) => !same(x, e));
  const keepBy = by != null && by !== e.player;
  if (old?.part || keepBy || old?.sure || hasHit(old)) {
    marks.push({ t: e.t, player: e.player, part: old?.part ?? null, ...(old?.sure ? { sure: true as const } : {}),
      ...(old?.both ? { both: true as const } : {}), ...(keepBy ? { by: by! } : {}), ...keepHit(old) });
  }
  return { ...m, marks };
}
/**
 * どちらが打ったかを人が確かめる。who = 0（①）/ 1（②）/ 'both'（2人とも＝相打ち）/ null（確かめを取り消す）。
 * e.player は自動で付いた選手（印の鍵）。部位の印はそのまま残す。「打っていない」は setMark(…, 'none')。
 */
export function setWho(m: StrikeMarks, e: { t: number; player: 0 | 1 }, who: 0 | 1 | 'both' | null): StrikeMarks {
  const old = m.marks.find((x) => same(x, e));
  const marks = m.marks.filter((x) => !same(x, e));
  const part = old?.part === 'none' ? null : old?.part ?? null;
  if (who == null) { if (part || hasHit(old)) marks.push({ t: e.t, player: e.player, part, ...keepHit(old) }); return { ...m, marks }; }
  const by = who !== 'both' && who !== e.player ? who : undefined;
  const { hit2, ...kept } = keepHit(old);   // hit2（もう一方の選手の当たり）は相打ちのときだけ残す
  marks.push({ t: e.t, player: e.player, part, sure: true, ...(by != null ? { by } : {}), ...(who === 'both' ? { both: true as const } : {}),
    ...kept, ...(who === 'both' && typeof hit2 === 'boolean' ? { hit2 } : {}) });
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
export function setAddedHit(m: StrikeMarks, id: string, hit: boolean | null): StrikeMarks {
  return { ...m, added: m.added.map((x) => { if (x.id !== id) return x; const { hit: _h, ...r } = x; const { fail, ...r2 } = r; return hit == null ? r2 : hit === false && fail ? { ...r2, hit, fail } : { ...r2, hit }; }) };
}
/**
 * 技を人が決める。waza=null で取り消し。ai = そのとき AI が出していた見立て（合っていたかを後で数えるため）。
 * 「合ってる」を押したら waza=ai。
 */
export function setWaza(m: StrikeMarks, e: { t: number; player: 0 | 1 }, waza: WazaKey | null, ai: WazaKey | null): StrikeMarks {
  const old = m.marks.find((x) => same(x, e));
  const marks = m.marks.filter((x) => !same(x, e));
  const { waza: _w, wazaAi: _a, ...rest }: Mk = old ?? { t: e.t, player: e.player, part: null };
  const next: Mk = { ...rest, part: rest.part === 'none' ? null : rest.part, ...(waza ? { waza, ...(ai ? { wazaAi: ai } : {}) } : {}) };
  if (next.part || next.by != null || next.sure || hasHit(next)) marks.push(next);
  return { ...m, marks };
}
/** 外れのとき、何が起きたかを決める（fail=null で取り消し）。外れの印が無ければ何もしない */
export function setFail(m: StrikeMarks, e: { t: number; player: 0 | 1 }, fail: FailKey | null): StrikeMarks {
  return { ...m, marks: m.marks.map((x) => {
    if (!same(x, e) || x.hit !== false) return x;
    const { fail: _f, ...r } = x; return fail ? { ...r, fail } : r;
  }) };
}
export function setAddedWaza(m: StrikeMarks, id: string, waza: WazaKey | null): StrikeMarks {
  return { ...m, added: m.added.map((x) => { if (x.id !== id) return x; const { waza: _w, ...r } = x; return waza ? { ...r, waza } : r; }) };
}
export function setAddedFail(m: StrikeMarks, id: string, fail: FailKey | null): StrikeMarks {
  return { ...m, added: m.added.map((x) => { if (x.id !== id || x.hit !== false) return x; const { fail: _f, ...r } = x; return fail ? { ...r, fail } : r; }) };
}
/** 「つばぜり合い？」を人が確かめる（ok=null で取り消し）。時刻0.5秒以内は同じ場面 */
export function setTsuba(m: StrikeMarks, t: number, ok: boolean | null): StrikeMarks {
  const rest = (m.tsuba ?? []).filter((x) => Math.abs(x.t - t) > 0.5);
  const tsuba = ok == null ? rest : [...rest, { t: +t.toFixed(2), ok }];
  const { tsuba: _t, ...r } = m;
  return tsuba.length ? { ...r, tsuba } : r;
}
export function tsubaMark(m: StrikeMarks, t: number): boolean | undefined {
  return m.tsuba?.find((x) => Math.abs(x.t - t) <= 0.5)?.ok;
}
export function removeAdded(m: StrikeMarks, id: string): StrikeMarks {
  return { ...m, added: m.added.filter((x) => x.id !== id) };
}

export interface MarkedStrike extends StrikeEvent {
  /** 人が決めた部位（無ければ undefined）。none は一覧から外すが、showRejected のときは残す */
  userPart?: UserPart;
  /** 人が見た当たり（true）／外れ（false）。決めていなければ undefined */
  hit?: boolean;
  /** 人が確かめた技（決めていなければ undefined）と、そのとき AI が出していた見立て */
  waza?: WazaKey; wazaAi?: WazaKey;
  /** 外れのとき、何が起きたか */
  fail?: FailKey;
  /** 人が足した打突 */
  added?: boolean;
  /** 自動で付いた選手（人が直す前）。印を引くときの鍵 */
  autoPlayer?: 0 | 1;
  /** どちらが打ったかを人が確かめた */
  sideSure?: boolean;
  /** 相打ちで、もう一方の選手の分として足した打突（部位は別に決められない） */
  twin?: boolean;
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
    const who = { player: mk.by ?? e.player, autoPlayer: e.player, id: mk.by != null ? `${e.id}-by${mk.by}` : e.id, ...(mk.sure ? { sideSure: true } : {}), ...(typeof mk.hit === 'boolean' ? { hit: mk.hit } : {}),
      ...(isWazaKey(mk.waza) ? { waza: mk.waza, ...(isWazaKey(mk.wazaAi) ? { wazaAi: mk.wazaAi } : {}) } : {}), ...(mk.hit === false && isFailKey(mk.fail) ? { fail: mk.fail } : {}) };
    // 相打ち: もう一方の選手の打突も出す（部位は分からないまま）
    if (mk.both) out.push({ ...e, player: (1 - e.player) as 0 | 1, autoPlayer: e.player, id: `${e.id}-both`, sideSure: true, twin: true, ...(typeof mk.hit2 === 'boolean' ? { hit: mk.hit2 } : {}), tech: null, name: e.cat === 'hiki' ? '引き技（部位は分からない）' : '打突（部位は分からない）', renzoku: false, checks: { ...e.checks, part: 'unknown' } });
    if (!mk.part) { out.push({ ...e, ...who }); continue; }
    const jp = PART_JP[mk.part];
    out.push({ ...e, ...who, userPart: mk.part, tech: TECH[mk.part] ?? null, renzoku: false,
      name: e.cat === 'hiki' ? `引き${jp}` : jp, checks: { ...e.checks, part: 'ok' } });
  }
  for (const a of m.added) {
    const jp = a.part ? PART_JP[a.part] : null;
    out.push({ kind: 'strike', id: a.id, t: a.t, frame: Math.round(a.t * fps), player: a.player, added: true, ...(typeof a.hit === 'boolean' ? { hit: a.hit } : {}),
      ...(isWazaKey(a.waza) ? { waza: a.waza } : {}), ...(a.hit === false && isFailKey(a.fail) ? { fail: a.fail } : {}),
      userPart: a.part ?? undefined, tech: a.part ? TECH[a.part] ?? null : null, name: jp ?? '打突（部位は分からない）',
      cat: 'shikake', chance: null, renzoku: false, checks: { part: a.part ? 'ok' : 'unknown', sound: 'unknown', stop: 'unknown' } });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** 人の印の数（画面の説明用） */
export function countMarks(m: StrikeMarks) {
  return { sure: m.marks.filter((x) => x.sure).length, decided: m.marks.filter((x) => x.part && x.part !== 'none').length + m.added.filter((x) => x.part).length,
    rejected: m.marks.filter((x) => x.part === 'none').length, added: m.added.length,
    hit: m.marks.filter((x) => x.hit === true).length + m.marks.filter((x) => x.both && x.hit2 === true).length + m.added.filter((x) => x.hit === true).length,
    waza: m.marks.filter((x) => isWazaKey(x.waza)).length + m.added.filter((x) => isWazaKey(x.waza)).length,
    wazaAiOk: m.marks.filter((x) => isWazaKey(x.waza) && x.waza === x.wazaAi).length,
    tsuba: (m.tsuba ?? []).length,
    miss: m.marks.filter((x) => x.hit === false).length + m.marks.filter((x) => x.both && x.hit2 === false).length + m.added.filter((x) => x.hit === false).length };
}
