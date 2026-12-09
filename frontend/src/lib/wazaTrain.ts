// 技を Google Colab で覚えさせるための、書き出しと読み込み。
//
// 書き出し（アプリ → Colab）: 試合ビューアで人が確かめた技・当たり外れ・外れの理由・どちらが打ったか・
//   つばぜり合いを、1本の動画につき1つのファイル（<動画の名前>_技.json）にする。動画そのものは入れない
//   （動画は利用者が自分で Google ドライブに置く）。選手2人を囲む枠も入れておき、Colab はそこを切り抜いて学ぶ。
// 読み込み（Colab → アプリ）: Colab が学んだモデルで出した答え（<動画の名前>_AI.json）を分析に保存し、
//   「AIの見立て」をその答えにする。人は今までどおり「合ってる／ちがう」を押して直す。
import type { Frame } from '@/lib/types';
import type { MarkedEvent, MarkedStrike, StrikeMarks } from '@/lib/strikeMarks';
import { guessWaza, isWazaKey, WAZA, type WazaGuess, type WazaKey } from '@/lib/wazaKinds';
import { PARTS, type Part } from '@/lib/strikePart';

const BEFORE = 0.8, AFTER = 0.27;   // Colab が切り出す範囲（打突の何秒前〜何秒後）と同じ
const VIS = 0.3;

export interface TrainStrike {
  t: number;
  /** 打った選手（0=① 1=②）。sideSure=true なら人が確かめた */
  striker: 0 | 1; sideSure: boolean;
  /** 人が確かめた技（まだなら null）と、そのとき出ていた AI の見立て */
  waza: WazaKey | null; wazaAi: WazaKey;
  hit: boolean | null; fail: string | null;
  part: string | null; added: boolean;
  /** 選手2人を囲む枠（画面に対する割合 0〜1）。骨格が無ければ null（Colab は画面の中央を使う） */
  box: [number, number, number, number] | null;
  /** 打った選手が画面の右にいた（Colab は左右を反転して「打った人はいつも左」にそろえる） */
  strikerRight: boolean | null;
}
export interface TrainExport {
  kind: 'kendo-waza-train'; version: 1;
  /** 動画の名前（アップロードしたファイル名から拡張子を除いたもの）。Colab はこれでドライブの動画を探す */
  video: string; analysisId: string; fps: number; exportedAt: string;
  strikes: TrainStrike[];
  tsuba: { t: number; end: number; ok: boolean | null }[];
  /** 人が「打っていない」と外した候補。部位のモデルが「打突ではない」を覚える見本にする */
  rejected?: { t: number; striker: 0 | 1; box: [number, number, number, number] | null; strikerRight: boolean | null }[];
}

type Kp = { x: number; y: number; visibility?: number };
const pts = (pose: unknown): Kp[] => Object.values((pose as Record<string, Kp>) || {})
  .filter((k): k is Kp => !!k && typeof k === 'object' && Number.isFinite((k as Kp).x) && ((k as Kp).visibility ?? 1) >= VIS);

/** t0〜t1 秒の骨格から、2人をまとめて囲む枠。はぐれた点に引っぱられないよう 2〜98% で取る */
export function playersBox(frames: Frame[], fps: number, t0: number, t1: number): [number, number, number, number] | null {
  const xs: number[] = [], ys: number[] = [];
  for (let i = Math.max(0, Math.floor(t0 * fps)); i <= Math.min(frames.length - 1, Math.ceil(t1 * fps)); i++) {
    for (const p of ((frames[i] as any)?.poses || []) as unknown[]) for (const k of pts(p)) { xs.push(k.x); ys.push(k.y); }
  }
  if (xs.length < 10) return null;
  const q = (a: number[], r: number) => { const s = [...a].sort((u, v) => u - v); return s[Math.min(s.length - 1, Math.max(0, Math.round(r * (s.length - 1))))]; };
  const r3 = (v: number) => +v.toFixed(3);
  return [r3(q(xs, 0.02)), r3(q(ys, 0.02)), r3(q(xs, 0.98)), r3(q(ys, 0.98))];
}

/** 打った選手が、もう一方より右にいるか（腰か肩の真ん中で比べる）。分からなければ null */
export function strikerOnRight(frames: Frame[], fps: number, t: number, striker: 0 | 1): boolean | null {
  const f = frames[Math.min(frames.length - 1, Math.max(0, Math.round(t * fps)))] as any;
  const cx = (p: unknown) => { const k = pts(p); return k.length ? k.reduce((s, v) => s + v.x, 0) / k.length : null; };
  const a = cx(f?.poses?.[striker]), b = cx(f?.poses?.[1 - striker]);
  return a == null || b == null ? null : a > b;
}

export function buildTrainExport(o: {
  title: string; analysisId: string; fps: number; frames: Frame[] | null;
  events: MarkedEvent[]; marks: StrikeMarks; guess: (e: MarkedStrike) => WazaGuess; now?: Date;
}): TrainExport {
  const fr = o.frames || [];
  const strikes: TrainStrike[] = [];
  for (const ev of o.events) {
    if (ev.kind !== 'strike') continue;
    const e = ev as MarkedStrike;
    if (e.twin || e.userPart === 'none') continue;
    strikes.push({
      t: +e.t.toFixed(2), striker: e.player, sideSure: !!(e.sideSure || e.added),
      waza: e.waza ?? null, wazaAi: e.wazaAi ?? o.guess(e).key,
      hit: typeof e.hit === 'boolean' ? e.hit : null, fail: e.fail ?? null,
      part: e.userPart ?? null, added: !!e.added,
      box: fr.length ? playersBox(fr, o.fps, e.t - BEFORE, e.t + AFTER) : null,
      strikerRight: fr.length ? strikerOnRight(fr, o.fps, e.t, e.player) : null,
    });
  }
  const tsuba = o.events.filter((e) => e.kind === 'tsuba').map((e) => {
    const s = e as { t: number; end: number };
    const ok = o.marks.tsuba?.find((x) => Math.abs(x.t - s.t) <= 0.5)?.ok;
    return { t: +s.t.toFixed(2), end: +s.end.toFixed(2), ok: typeof ok === 'boolean' ? ok : null };
  });
  const rejected = (o.marks.marks || []).filter((m) => m.part === 'none').map((m) => {
    const striker = (m.by ?? m.player) as 0 | 1;
    return { t: +m.t.toFixed(2), striker,
      box: fr.length ? playersBox(fr, o.fps, m.t - BEFORE, m.t + AFTER) : null,
      strikerRight: fr.length ? strikerOnRight(fr, o.fps, m.t, striker) : null };
  });
  return { kind: 'kendo-waza-train', version: 1, video: o.title, analysisId: o.analysisId, fps: o.fps,
    exportedAt: (o.now ?? new Date()).toISOString(), strikes, tsuba, rejected };
}

/** 書き出すファイルの名前（Windows で使えない文字は _ に） */
export const exportFileName = (title: string) => `${(title || 'video').replace(/[\\/:*?"<>|]/g, '_')}_技.json`;

// ---- Colab の答え ----
export interface WazaModelPred { t: number; striker: 0 | 1; waza: WazaKey; prob: number }
export interface WazaModel {
  /** どのモデルの答えか（学習した日時など）と、学んでいない動画での当たり */
  model: { name: string; accuracy: number | null; majority: number | null };
  video: string; preds: WazaModelPred[];
}

/** Colab の答えのファイルを読む。形が違えば null（理由は error に） */
export function parseWazaModel(raw: unknown): { ok: true; model: WazaModel } | { ok: false; error: string } {
  const r = raw as any;
  if (!r || r.kind !== 'kendo-waza-ai' || !Array.isArray(r.preds)) return { ok: false, error: 'Colab の答えのファイル（〜_AI.json）ではありません' };
  const preds: WazaModelPred[] = r.preds
    .filter((p: any) => Number.isFinite(p?.t) && (p?.striker === 0 || p?.striker === 1) && isWazaKey(p?.waza) && Number.isFinite(p?.prob))
    .map((p: any) => ({ t: +p.t, striker: p.striker, waza: p.waza, prob: Math.max(0, Math.min(1, +p.prob)) }));
  if (!preds.length) return { ok: false, error: '答えが1つも入っていません' };
  const num = (v: any) => (Number.isFinite(v) ? +v : null);
  return { ok: true, model: { model: { name: String(r.model?.name || 'Colab で学んだモデル'), accuracy: num(r.model?.accuracy), majority: num(r.model?.majority) },
    video: String(r.video || ''), preds } };
}

/**
 * AI の見立て。Colab の答えに同じ打突（0.25秒以内・同じ選手）があればそれを、無ければ決まりごとの見立てを使う。
 * 選手は「打った選手」で比べる（人が打った選手を直したら、その選手の答えを使う）。
 */
export function aiWaza(e: MarkedStrike, model: WazaModel | null | undefined): WazaGuess {
  const p = model?.preds.filter((x) => x.striker === e.player && Math.abs(x.t - e.t) <= 0.25)
    .sort((a, b) => Math.abs(a.t - e.t) - Math.abs(b.t - e.t))[0];
  if (!p) return guessWaza(e);
  const pct = Math.round(p.prob * 100);
  return { key: p.waza, sure: p.prob >= 0.6 ? 'mid' : 'low', why: `学習したAIの答え（この技らしさ ${pct}%）`, src: 'model', prob: p.prob };
}

export const WAZA_KEYS = WAZA.map((w) => w.key);

// ---- 部位の Colab の答え（colab_train_part.ipynb）----
// 打突ごとに「面・小手・胴・突き・打突ではない」のどれかと、その確からしさ。新しい動画でも、人が確かめる前に答えが出る。
export type PartAnswer = Part | 'none';
const PART_ANSWERS: PartAnswer[] = [...PARTS, 'none'];
export interface PartModelPred { t: number; striker: 0 | 1; part: PartAnswer; prob: number }
export interface PartModel {
  model: { name: string; accuracy: number | null; majority: number | null };
  video: string; preds: PartModelPred[];
}

export function parsePartModel(raw: unknown): { ok: true; model: PartModel } | { ok: false; error: string } {
  const r = raw as any;
  if (!r || r.kind !== 'kendo-part-ai' || !Array.isArray(r.preds)) return { ok: false, error: '部位の答えのファイル（〜_部位AI.json）ではありません' };
  const preds: PartModelPred[] = r.preds
    .filter((p: any) => Number.isFinite(p?.t) && (p?.striker === 0 || p?.striker === 1) && PART_ANSWERS.includes(p?.part) && Number.isFinite(p?.prob))
    .map((p: any) => ({ t: +p.t, striker: p.striker, part: p.part, prob: Math.max(0, Math.min(1, +p.prob)) }));
  if (!preds.length) return { ok: false, error: '答えが1つも入っていません' };
  const num = (v: any) => (Number.isFinite(v) ? +v : null);
  return { ok: true, model: { model: { name: String(r.model?.name || 'Colab で学んだ部位のモデル'), accuracy: num(r.model?.accuracy), majority: num(r.model?.majority) },
    video: String(r.video || ''), preds } };
}

/** この打突への、部位のモデルの答え（0.25秒以内・同じ選手）。無ければ null */
export function aiPart(e: { t: number; player: 0 | 1 }, model: PartModel | null | undefined): PartModelPred | null {
  return model?.preds.filter((x) => x.striker === e.player && Math.abs(x.t - e.t) <= 0.25)
    .sort((a, b) => Math.abs(a.t - e.t) - Math.abs(b.t - e.t))[0] ?? null;
}
