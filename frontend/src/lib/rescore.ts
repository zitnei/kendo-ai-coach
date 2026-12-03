// 人が直した骨格で、技の点・総合点・決まった文のコーチコメントを計算し直す（試合ビューアの「計算し直す」）。
//
// アップロードのとき（pages/VideoUpload.tsx）と同じ順で計算する:
//   骨格の採点 → 八段のお手本との比較 → 技のお手本との比較 → 心・技・体のまとめ。
// 心（診断の回答）と体（新体力テスト）は骨格に関係ないので、保存してある値をそのまま使う。
// AIコメントは、分析の中身（点数）が変わると結果のページが自動で書き直す（lib/aiComment.ts）。
import type { Analysis, Frame } from './types';
import { analyzeBothPlayers } from './skeletonAnalysis';
import { compareWithMasters } from './masterTemplate';
import { compareToTemplate, pickTemplateForTechnique } from './poseTemplate';
import { attachSummary } from './analysisSummary';
import { TEACHINGS } from './kendoTeachings';
import { SCIENCE_REFS } from './kendoScience';
import { updateAnalysis } from './store';

const TECH_LABELS: Record<string, string> = { men: '面', kote: '小手', do: '胴', tsuki: '突き' };
type Scores = { total: number | null; gi: number | null; tai: number | null; shin: number | null };

/** 骨格から計算し直した分析の中身を作る（保存はしない）。試験しやすいように分けてある */
export async function rescoredFields(analysis: Analysis, frames: Frame[], edited: boolean): Promise<{ patch: Partial<Analysis>; before: Scores; after: Scores }> {
  let old: any = {};
  try { old = JSON.parse(analysis.score_details || '{}'); } catch { /* 壊れていたら骨格の分だけ作り直す */ }
  const { a, b, hasB } = analyzeBothPlayers(frames, { ageCategory: analysis.age_category });
  // 骨格から出る項目（技の点・やりとりの分析など）は新しく、心・体・印・名前などは前のまま
  const sd: any = { ...old, ...a.score_details };
  if (hasB && b) {
    sd.playerB = {
      total_score: b.total_score, gi_score: b.gi_score, tai_score: b.tai_score, shin_score: b.shin_score,
      categories: b.score_details.categories, matchAnalysis: b.score_details.matchAnalysis,
    };
  } else delete sd.playerB;

  try {
    const cmp = await compareWithMasters(frames, old.selfRole === 1 ? 1 : 0);
    if (cmp) {
      sd.masterComparison = cmp;
      const tc = cmp.main && TEACHINGS.find((t) => t.id === cmp.main!.teaching);
      if (tc) sd.teaching = tc;
      const sc = cmp.main && SCIENCE_REFS.find((r) => r.deckSlug === cmp.main!.science[0] && r.slideNum === cmp.main!.science[1]);
      if (sc) sd.scienceRef = sc;
    }
  } catch { /* 比べられなければ前の比較のまま */ }
  try {
    const tpl = analysis.technique_type ? pickTemplateForTechnique(TECH_LABELS[analysis.technique_type as string]) : null;
    const cmp = tpl ? compareToTemplate(frames, tpl) : null;
    if (cmp) sd.templateComparison = cmp;
  } catch { /* 同上 */ }

  const before: Scores = {
    total: old.shinGiTai ? old.shinGiTai.total ?? null : analysis.total_score ?? null,
    gi: analysis.gi_score ?? null, tai: analysis.tai_score ?? null, shin: analysis.shin_score ?? null,
  };
  let patch: Partial<Analysis>;
  let after: Scores;
  if (old.shinGiTai) {
    // 心＝診断・技＝骨格・体＝新体力テスト で出す分析（2026-09 以降）
    const { comment, scores } = attachSummary(sd, {
      mental: old.mental12Method ? ({ method: old.mental12Method, name: old.mental12Name } as any) : null,
      shinScore: old.kokoro52?.pct ?? null,
      fitnessEntry: old.fitnessMeta ? ({ name: old.fitnessMeta.name } as any) : null,
      fitnessResult: old.fitness ?? null,
      giScore: a.gi_score,
    });
    after = { total: scores.total ?? null, gi: scores.gi ?? null, tai: scores.tai ?? null, shin: scores.shin ?? null };
    patch = { total_score: scores.total, gi_score: scores.gi, tai_score: scores.tai, shin_score: scores.shin, ai_comment: comment };
  } else {
    // それより前の分析は、骨格だけで心技体を出している
    after = { total: a.total_score ?? null, gi: a.gi_score ?? null, tai: a.tai_score ?? null, shin: a.shin_score ?? null };
    patch = { total_score: a.total_score, gi_score: a.gi_score, tai_score: a.tai_score, shin_score: a.shin_score };
  }
  // 直す前の点は、最初に計算し直したときのものを残す（何度直しても「元の点」と比べられるように）
  if (edited) sd.skeletonFix = { rescored: true, before: old.skeletonFix?.before ?? before, after };
  else delete sd.skeletonFix;
  patch.score_details = JSON.stringify(sd);
  patch.practice_menu = JSON.stringify(a.practice_menu);
  return { patch, before: old.skeletonFix?.before ?? before, after };
}

/** 計算し直して保存し、新しい分析を返す。edited=false は「元の骨格に戻した」あとの計算し直し */
export async function rescoreAnalysis(analysis: Analysis, frames: Frame[], edited: boolean): Promise<{ analysis: Analysis; before: Scores; after: Scores }> {
  const { patch, before, after } = await rescoredFields(analysis, frames, edited);
  await updateAnalysis(analysis, patch);
  return { analysis: { ...analysis, ...patch } as Analysis, before, after };
}
