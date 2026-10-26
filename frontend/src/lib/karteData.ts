// 「心技体の結果」ページ（/karte）に出すものを、1人分そろえる部分。
//
//   心 … 心の自己チェック（52問）の最新の結果と、そのときサーバーで作ったAIコメント
//   技 … この選手の骨格分析（分析の名前が「名前｜…」のもの）。期間内の新しい順
//   体 … 新体力テストの最新の記録と、そのときのAIコメント
//   総合 … 心・技・体の点をそろえたもの（AIの総合コメントはページ側で頼む）
//
// どれも、すでにある結果を並べるだけ。ここで新しく点を作ったり、文章を足したりはしない。
import type { Analysis, Player } from './types';
import { listAnalyses, analysisDate } from './store';
import { fetchIntakePlayers, findIntake, nameKey, type IntakePlayer } from './intakePlayers';
import { highLow, type Kokoro52Answer } from './kokoro52';
import { entryFromGas, evaluateEntry } from './fitnessStore';
import type { FitnessResult } from './fitnessTest';
import { combineShinGiTai, type ShinGiTai } from './coachAssessment';
import { visibleDemoAnalyses } from './demoSeed';

export interface GiItem { name: string; score: number }

export interface TechniqueRow {
  analysis: Analysis;
  date: string;
  giScore: number | null;
  /** 骨格の項目（点の低い順） */
  weakItems: GiItem[];
  /** 「技（フォーム・技術）」に入っている項目 */
  giItems: GiItem[];
  /** 分析のときに出した「総合評価」の文（アプリの決まった文章） */
  overallText: string | null;
}

export interface KarteData {
  playerId?: string;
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

/** 一覧表示用。保存時の名前を score_details、古い title の順で読む。 */
export function analysisPlayerName(a: Analysis): string {
  const sd = parse(a.score_details);
  if (sd?.playerName) return String(sd.playerName);
  const title = String(a.title || '');
  const bar = title.indexOf('｜');
  return bar > 0 ? title.slice(0, bar).trim() : '';
}

export interface KarteAnalysisIndex {
  byPlayerId: Map<string, Analysis[]>;
  legacyByName: Map<string, Analysis[]>;
}

/** 分析を1回だけ走査し、ID付きと旧データ（名前だけ）を分ける。 */
export function indexKarteAnalyses(analyses: Analysis[]): KarteAnalysisIndex {
  const byPlayerId = new Map<string, Analysis[]>();
  const legacyByName = new Map<string, Analysis[]>();
  for (const a of analyses) {
    if (a.status !== 'completed') continue;
    const playerId = String(a.player_id || '');
    if (playerId) {
      const rows = byPlayerId.get(playerId) || [];
      rows.push(a);
      byPlayerId.set(playerId, rows);
      continue;
    }
    const key = nameKey(analysisPlayerName(a));
    if (!key) continue;
    const rows = legacyByName.get(key) || [];
    rows.push(a);
    legacyByName.set(key, rows);
  }
  return { byPlayerId, legacyByName };
}

function toTechniqueRow(a: Analysis): TechniqueRow {
  const sd = parse(a.score_details) || {};
  const itemRows = (categories: any[]): GiItem[] => categories
    .flatMap((c: any) => c.items || [])
    .filter((i: any) => i && typeof i.score === 'number')
    .map((i: any) => ({ name: String(i.name), score: Math.round(i.score) }))
    .sort((x: GiItem, y: GiItem) => x.score - y.score);
  const items = itemRows(sd.categories || []);
  const giCategories = (sd.categories || []).filter((c: any) => c?.key === 'gi' || String(c?.name || '').startsWith('技'));
  // 分析の文章のうち【総合評価】の段だけを使う（ほかの段は分析ページで見られる）
  const m = String(a.ai_comment || '').match(/【総合評価】\n([\s\S]*?)(\n\n【|$)/);
  return {
    analysis: a,
    date: analysisDate(a),
    giScore: typeof a.gi_score === 'number' ? Math.round(a.gi_score) : null,
    weakItems: items,
    giItems: itemRows(giCategories),
    overallText: m ? m[1].trim() : null,
  };
}

function isKokoro(x: any): x is Kokoro52Answer {
  return !!x && Array.isArray(x.areas) && typeof x.pct === 'number';
}

/** 取得済みデータから1人分を作る純粋な処理。一覧とカルテで同じ計算を使う。 */
export function buildKarteData(
  player: Pick<Player, 'id' | 'name'>,
  intakeAll: IntakePlayer[],
  analysesOrIndex: Analysis[] | KarteAnalysisIndex,
): KarteData {
  const index = Array.isArray(analysesOrIndex) ? indexKarteAnalyses(analysesOrIndex) : analysesOrIndex;
  const name = String(player.name || '');
  const ip = findIntake(intakeAll, name);
  const m = ip?.mental?.data;
  const fEntry = ip?.fitness?.data ? entryFromGas(ip.fitness.data) : null;
  const source = [
    ...(player.id ? index.byPlayerId.get(player.id) || [] : []),
    ...(index.legacyByName.get(nameKey(name)) || []),
  ];
  const techniques = source
    .map(toTechniqueRow)
    .sort((x, y) => new Date(y.date).getTime() - new Date(x.date).getTime());
  return {
    playerId: player.id || undefined,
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

export async function loadKarte(name: string, playerId?: string): Promise<KarteData> {
  const [intakeAll, analyses] = await Promise.all([
    fetchIntakePlayers().catch(() => [] as IntakePlayer[]),
    listAnalyses().catch(() => [] as Analysis[]),
  ]);
  // サンプル選手（「（例）」）の分析は、実データがあって一覧に出ないときでも並べる（デモで心技体を全部見せるため）
  const demo = (visibleDemoAnalyses() as unknown as Analysis[]).filter((d) => !analyses.some((a) => a.id === d.id));
  return buildKarteData({ id: playerId || '', name }, intakeAll, indexKarteAnalyses([...analyses, ...demo]));
}

/** カルテを開いた直後に使う「既定期間内の最新の技」。 */
export function defaultLatestTechnique(d: KarteData): TechniqueRow | null {
  const period = defaultPeriod(d);
  return d.techniques.find((t) => inPeriod(t.date, period.from, period.to)) || null;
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
