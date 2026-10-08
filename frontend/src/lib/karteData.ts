// 「心技体の結果」ページ（/karte）に出すものを、1人分そろえる部分。
//
//   心 … 心の自己チェック（52問）の最新の結果と、そのときサーバーで作ったAIコメント
//   技 … この選手の骨格分析（分析の名前が「名前｜…」のもの）。期間内の新しい順
//   体 … 新体力テストの最新の記録と、そのときのAIコメント
//   総合 … 心・技・体の点をそろえたもの（AIの総合コメントはページ側で頼む）
//
// どれも、すでにある結果を並べるだけ。ここで新しく点を作ったり、文章を足したりはしない。
import type { Analysis } from './types';
import { listAnalyses, analysisDate } from './store';
import { fetchIntakePlayers, findIntake, nameKey, type IntakePlayer } from './intakePlayers';
import { highLow, type Kokoro52Answer } from './kokoro52';
import { entryFromGas, evaluateEntry } from './fitnessStore';
import type { FitnessResult } from './fitnessTest';
import { combineShinGiTai, type ShinGiTai } from './coachAssessment';
import { DEMO_ANALYSES } from './demoSeed';

export interface GiItem { name: string; score: number }

export interface TechniqueRow {
  analysis: Analysis;
  date: string;
  giScore: number | null;
  /** 骨格の項目（点の低い順） */
  weakItems: GiItem[];
  /** 分析のときに出した「総合評価」の文（アプリの決まった文章） */
  overallText: string | null;
}

export interface KarteData {
  name: string;
  intake: IntakePlayer | null;
  kokoro: Kokoro52Answer | null;
  kokoroAt: number | null;
  kokoroComment: string | null;
  fitness: FitnessResult | null;
  fitnessAt: number | null;
  fitnessComment: string | null;
  /** 期間で絞る前の、この選手の分析すべて（新しい順） */
  techniques: TechniqueRow[];
}

function parse(v: unknown): any {
  if (!v) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(String(v)); } catch { return null; }
}

/** 分析がこの選手のものか（アップロードで選手を選んだときは名前が付いている） */
export function isPlayersAnalysis(a: Analysis, name: string): boolean {
  const k = nameKey(name);
  if (!k) return false;
  const title = String(a.title || '');
  const bar = title.indexOf('｜');
  if (bar > 0 && nameKey(title.slice(0, bar)) === k) return true;
  const sd = parse(a.score_details);
  return !!sd && (nameKey(sd.playerName) === k);
}

function toTechniqueRow(a: Analysis): TechniqueRow {
  const sd = parse(a.score_details) || {};
  const items: GiItem[] = (sd.categories || [])
    .flatMap((c: any) => c.items || [])
    .filter((i: any) => i && typeof i.score === 'number')
    .map((i: any) => ({ name: String(i.name), score: Math.round(i.score) }))
    .sort((x: GiItem, y: GiItem) => x.score - y.score);
  // 分析の文章のうち【総合評価】の段だけを使う（ほかの段は分析ページで見られる）
  const m = String(a.ai_comment || '').match(/【総合評価】\n([\s\S]*?)(\n\n【|$)/);
  return {
    analysis: a,
    date: analysisDate(a),
    giScore: typeof a.gi_score === 'number' ? Math.round(a.gi_score) : null,
    weakItems: items,
    overallText: m ? m[1].trim() : null,
  };
}

function isKokoro(x: any): x is Kokoro52Answer {
  return !!x && Array.isArray(x.areas) && typeof x.pct === 'number';
}

export async function loadKarte(name: string): Promise<KarteData> {
  const [intakeAll, analyses] = await Promise.all([
    fetchIntakePlayers().catch(() => [] as IntakePlayer[]),
    listAnalyses().catch(() => [] as Analysis[]),
  ]);
  const ip = findIntake(intakeAll, name);
  const m = ip?.mental?.data;
  const fEntry = ip?.fitness?.data ? entryFromGas(ip.fitness.data) : null;
  // サンプル選手（「（例）」）の分析は、実データがあって一覧に出ないときでも並べる（デモで心技体を全部見せるため）
  const demo = (DEMO_ANALYSES as unknown as Analysis[]).filter((d) => !analyses.some((a) => a.id === d.id));
  const techniques = [...analyses, ...demo]
    .filter((a) => a.status === 'completed' && isPlayersAnalysis(a, name))
    .map(toTechniqueRow)
    .sort((x, y) => new Date(y.date).getTime() - new Date(x.date).getTime());
  return {
    name,
    intake: ip,
    kokoro: isKokoro(m) ? m : null,
    kokoroAt: isKokoro(m) ? ip!.mental!.at : null,
    kokoroComment: (isKokoro(m) && ip?.mental?.comments?.mental) || null,
    fitness: evaluateEntry(fEntry),
    fitnessAt: fEntry ? ip!.fitness!.at : null,
    fitnessComment: (fEntry && ip?.fitness?.comments?.fitness) || null,
    techniques,
  };
}

// ---- 期間 -------------------------------------------------------------------

/** 'YYYY-MM' */
export function monthOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  return monthOf(new Date(y, m - 1 + n, 1));
}

/** 既定の期間: いちばん古い記録の月から4か月（例 2026-09〜2026-12） */
export function defaultPeriod(d: KarteData): { from: string; to: string } {
  const times = [
    d.kokoroAt ? d.kokoroAt * 1000 : null,
    d.fitnessAt ? d.fitnessAt * 1000 : null,
    ...d.techniques.map((t) => new Date(t.date).getTime()),
  ].filter((t): t is number => t != null && Number.isFinite(t));
  const from = monthOf(times.length ? new Date(Math.min(...times)) : new Date());
  return { from, to: addMonths(from, 3) };
}

export function inPeriod(t: number | string | null, from: string, to: string): boolean {
  if (t == null) return false;
  const time = typeof t === 'number' ? t : new Date(t).getTime();
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  return time >= new Date(fy, fm - 1, 1).getTime() && time < new Date(ty, tm, 1).getTime();
}

// ---- 総合 -------------------------------------------------------------------

export function karteShinGiTai(d: KarteData, latestTech: TechniqueRow | null): ShinGiTai {
  return combineShinGiTai({
    mentalMethod: 'kokoro52',
    shinScore: d.kokoro?.pct ?? null,
    giScore: latestTech?.giScore ?? null,
    fitness: d.fitness,
  });
}

export function kokoroForSection(k: Kokoro52Answer) {
  const { high, low } = highLow(k);
  return { ...k, high, low };
}
