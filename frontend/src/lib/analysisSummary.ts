// 心・技・体をそろえて「総合」と決まったコーチコメントを作る係。
//
// ここだけ直せば、総合点やコーチコメントの不具合は直ります
// （骨格分析・心・体の取り込みのファイルは触りません）。
//
// 決まりごと:
//   ・心＝診断の回答、技＝骨格分析、体＝新体力テスト。無い分野は null（未入力）のまま。
//   ・未入力を0点として数えない（実際より低い総合になってしまうため）。
import { combineShinGiTai, overallComment, type ShinGiTai } from './coachAssessment';
import { EIGHTDAN_FALLBACK } from './referenceLinks';
import type { FitnessResult } from './fitnessTest';
import type { Mental12Answer } from './mental12';
import type { FitnessEntry } from './fitnessStore';

export interface SummaryResult {
  shinGiTai: ShinGiTai;
  /** 決まった文章のコーチコメント（AIではない） */
  comment: string;
  /** 分野ごとの点（保存用）。未入力は undefined */
  scores: { shin?: number; gi?: number; tai?: number; total?: number };
}

/**
 * 分析結果（score_details）に心技体のまとめを書き込み、保存に使う点とコメントを返す。
 * @param scoreDetails 骨格分析が作った score_details（この中身を直接書きかえる）
 */
export function attachSummary(scoreDetails: any, args: {
  mental: Mental12Answer | null | undefined;
  /** 心の自己チェック（52問）の点。あれば「心」はこの点を使う */
  shinScore?: number | null;
  fitnessEntry: FitnessEntry | null | undefined;
  fitnessResult: FitnessResult | null;
  giScore?: number | null;
}): SummaryResult {
  const shinGiTai = combineShinGiTai({
    mental12: scoreDetails.mental12,
    mentalMethod: args.shinScore != null ? 'kokoro52' : args.mental?.method,
    shinScore: args.shinScore,
    giScore: args.giScore,
    fitness: args.fitnessResult,
  });
  scoreDetails.shinGiTai = shinGiTai;

  const giCategory = (scoreDetails.categories || []).find((c: any) => c.key === 'gi');
  const comment = overallComment({
    name: scoreDetails.kokoro52?.name || args.mental?.name || args.fitnessEntry?.name,
    age: args.fitnessResult?.age,
    shinGiTai,
    mental12: scoreDetails.mental12,
    fitness: args.fitnessResult,
    giItems: giCategory?.items,
    teaching: scoreDetails.teaching,
    scienceRef: scoreDetails.scienceRef,
    eightDan: EIGHTDAN_FALLBACK,
  });

  const catScore = (k: string) => shinGiTai.categories.find((c) => c.key === k)?.score ?? undefined;
  return {
    shinGiTai,
    comment,
    scores: {
      shin: catScore('shin'),
      gi: catScore('gi'),
      tai: catScore('tai'),
      total: shinGiTai.total ?? undefined,
    },
  };
}
