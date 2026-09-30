// 分析結果に「体（新体力テスト）」を添える係。
//
// ここだけ直せば、体の取り込みの不具合は直ります（骨格分析・心のファイルは触りません）。
//
// 決まりごと:
//   ・体の点数は新体力テストの記録から出す。骨格から体力は測らない。
//   ・記録が無ければ何もしない（体は「未入力」のまま）。
import { evaluateEntry, type FitnessEntry } from './fitnessStore';
import type { FitnessResult } from './fitnessTest';

/**
 * 分析結果（score_details）に体の結果を書き込み、採点結果を返す。
 * @param scoreDetails 骨格分析が作った score_details（この中身を直接書きかえる）
 * @param entry        新体力テストの記録。null なら記録なしとして扱う
 * @returns 採点結果（総合の計算に使う）。記録が無いときは null
 */
export function attachFitness(scoreDetails: any, entry: FitnessEntry | null | undefined): FitnessResult | null {
  const result = evaluateEntry(entry ?? null);
  if (!result) return null;
  scoreDetails.fitness = result;
  scoreDetails.fitnessMeta = { name: entry?.name, measuredOn: entry?.measuredOn };
  return result;
}
