// 骨格が見えない場面（重なり・見失い・審判の陰・画面の外など）で、そこで何が起きていたかを
// 見た人が入力する（試合ビューア）。分析の記録の score_details.strikeMarks.scenes に残る。
//
// 入力は自由で、しなくても分析は動く。入れた内容は自動の判定と区別して出し、
// 「打った」と入れた場面は打突として数える（技の名前つき）。部位が分かるものは正解データとしても集める。
import type { Frame } from '@/lib/types';
import type { Part } from '@/lib/strikePart';
import { readCode, isReadable } from '@/lib/readReason';

export type SceneState = 'strike' | 'tsuba' | 'apart' | 'jogai' | 'stop' | 'other';

/** 見えない場面で何が起きていたか（押す順に並べる） */
export const SCENE_STATES: { key: SceneState; jp: string }[] = [
  { key: 'strike', jp: '打った' },
  { key: 'tsuba', jp: 'つば競り' },
  { key: 'apart', jp: '離れて構え直した' },
  { key: 'jogai', jp: '場外に出た' },
  { key: 'stop', jp: '審判が止めた・中断' },
  { key: 'other', jp: 'その他' },
];
export const SCENE_JP: Record<SceneState, string> = Object.fromEntries(SCENE_STATES.map((s) => [s.key, s.jp])) as Record<SceneState, string>;

/** 「打った」ときの技。part は部位（正解データに使う。分からないものは null） */
export const SCENE_TECHS: { key: string; jp: string; part: Part | null; hiki?: boolean }[] = [
  { key: 'men', jp: '面', part: 'men' },
  { key: 'kote', jp: '小手', part: 'kote' },
  { key: 'do', jp: '胴', part: 'do' },
  { key: 'tsuki', jp: '突き', part: 'tsuki' },
  { key: 'hiki_men', jp: '引き面', part: 'men', hiki: true },
  { key: 'hiki_kote', jp: '引き小手', part: 'kote', hiki: true },
  { key: 'hiki_do', jp: '引き胴', part: 'do', hiki: true },
  { key: 'debana_men', jp: '出ばな面', part: 'men' },
  { key: 'debana_kote', jp: '出ばな小手', part: 'kote' },
  { key: 'kote_men', jp: '小手面（連続）', part: 'men' },
  { key: 'nuki_do', jp: '面抜き胴', part: 'do' },
  { key: 'kaeshi_do', jp: '面返し胴', part: 'do' },
  { key: 'suriage_men', jp: 'すり上げ面', part: 'men' },
  { key: 'harai_men', jp: '払い面', part: 'men' },
  { key: 'unknown', jp: '技は分からない', part: null },
];
const TECH_BY_KEY = new Map(SCENE_TECHS.map((t) => [t.key, t]));
export const techOf = (key: string | null | undefined) => (key ? TECH_BY_KEY.get(key) ?? null : null);

export interface SceneNote {
  id: string;
  /** 見えない場面の始まりと終わり（秒） */
  from: number;
  to: number;
  /** どちらの選手の場面か（その選手が見えなかった） */
  player: 0 | 1;
  state: SceneState;
  /** 「打った」ときの時刻（入力したときの再生位置）。打突の一覧ではこの時刻に出す */
  t?: number;
  /** 「打った」ときの技（SCENE_TECHS の key） */
  tech?: string | null;
  /** その他のときなどの短いメモ（60文字まで） */
  memo?: string;
}

export const MEMO_MAX = 60;
const r1 = (v: number) => Math.round(v * 10) / 10;

/** 保存されていた値を読む。壊れているものは捨てる */
export function parseScenes(raw: unknown): SceneNote[] {
  if (!Array.isArray(raw)) return [];
  const states = new Set(SCENE_STATES.map((s) => s.key));
  return raw.filter((x: any) => x && typeof x.id === 'string' && Number.isFinite(x.from) && Number.isFinite(x.to)
    && (x.player === 0 || x.player === 1) && states.has(x.state))
    .map((x: any) => ({
      id: x.id, from: x.from, to: x.to, player: x.player, state: x.state,
      ...(Number.isFinite(x.t) ? { t: x.t } : {}),
      ...(typeof x.tech === 'string' && TECH_BY_KEY.has(x.tech) ? { tech: x.tech } : {}),
      ...(typeof x.memo === 'string' && x.memo.trim() ? { memo: x.memo.slice(0, MEMO_MAX) } : {}),
    }));
}

/**
 * 今のコマ idx をふくむ、選手 k の「技を読めない」場面（コマの番号 from〜to）。読めているコマなら null。
 * minSec より短い（一瞬の）抜けは場面にしない。
 */
export function hiddenRunAt(frames: Frame[] | null | undefined, k: 0 | 1, idx: number, fps = 10, minSec = 0.3):
  { from: number; to: number } | null {
  if (!frames?.length || idx < 0 || idx >= frames.length) return null;
  const hidden = (i: number) => {
    const c = readCode(frames[i], k);
    return !isReadable(c) && c !== 'position_only' && c !== 'no_opponent' && c !== 'no_data';
  };
  if (!hidden(idx)) return null;
  let a = idx, b = idx;
  while (a > 0 && hidden(a - 1)) a--;
  while (b < frames.length - 1 && hidden(b + 1)) b++;
  if ((b - a + 1) < Math.max(1, Math.round(minSec * (fps || 10)))) return null;
  return { from: a, to: b };
}

/** 場面（秒）に入力がもうあるか。同じ選手で、時間が重なるもの */
export function noteFor(notes: SceneNote[], player: 0 | 1, from: number, to: number): SceneNote | null {
  return notes.find((n) => n.player === player && n.from <= to + 0.05 && n.to >= from - 0.05) ?? null;
}

/** 入力する（同じ場面の古い入力は置きかえる） */
export function setScene(notes: SceneNote[], n: Omit<SceneNote, 'id'> & { id?: string }): SceneNote[] {
  const from = r1(n.from), to = r1(Math.max(n.from, n.to));
  const old = noteFor(notes, n.player, from, to);
  const id = n.id ?? old?.id ?? `h${n.player}-${Math.round(from * 10)}`;
  const memo = n.memo?.trim().slice(0, MEMO_MAX);
  const next: SceneNote = {
    id, from, to, player: n.player, state: n.state,
    ...(n.state === 'strike' ? { t: r1(Math.min(to, Math.max(from, n.t ?? (from + to) / 2))), tech: n.tech ?? 'unknown' } : {}),
    ...(memo ? { memo } : {}),
  };
  return [...notes.filter((x) => x.id !== id && x !== old), next].sort((a, b) => a.from - b.from);
}

export function removeScene(notes: SceneNote[], id: string): SceneNote[] {
  return notes.filter((n) => n.id !== id);
}

/** 画面に出す短い説明（例: 「打った・引き面」） */
export function sceneLabel(n: SceneNote): string {
  const base = SCENE_JP[n.state];
  if (n.state === 'strike') return `${base}・${techOf(n.tech)?.jp ?? '技は分からない'}`;
  return n.memo ? `${base}（${n.memo}）` : base;
}

/** コマ i の動画上の秒（source_time_sec が無ければ i / fps） */
export function frameSec(frames: Frame[] | null | undefined, i: number, fps = 10): number {
  const f = frames?.[i] as any;
  return f && typeof f.source_time_sec === 'number' ? f.source_time_sec : i / (fps || 10);
}
