// 分析結果に「心（メンタル）」を添える係。
//
// ここだけ直せば、心の取り込みの不具合は直ります（骨格分析・体のファイルは触りません）。
//
// 決まりごと:
//   ・映像から推定できるのは 集中力・決断力・予測力・判断力 の4つだけ。
//     残りはフォームの回答があればそれを事実として使い、無ければ判定不能（null）のままにする。
//   ・失敗しても分析そのものは止めない（心が無くても技・体は見られるようにする）。
import { computeMental12 } from './matchAnalysis';
import type { Mental12Answer } from './mental12';

/**
 * 分析結果（score_details）に心の結果を書き込む。
 * @param scoreDetails 骨格分析が作った score_details（この中身を直接書きかえる）
 * @param mental       フォームの回答。null なら回答なしとして扱う
 */
export function attachMental(scoreDetails: any, mental: Mental12Answer | null | undefined): void {
  try {
    const named: Record<string, number> = {};
    (scoreDetails.categories || [])
      .flatMap((c: any) => c.items || [])
      .forEach((it: any) => { named[it.name] = it.score; });

    const ma = scoreDetails.matchAnalysis;
    if (!ma) return;                       // やりとりの分析が無いときは、心は出さない

    scoreDetails.mental12 = computeMental12(named, ma, mental?.values);
    if (!mental) return;

    scoreDetails.mental12Name = mental.name;
    if (mental.note) scoreDetails.mental12Note = mental.note;
    // 52問で答えたか、1項目1問の簡易版か。結果画面の出典の書き方が変わる
    scoreDetails.mental12Method = mental.method || 'simple12';
    if (mental.raw) scoreDetails.mental12Raw = mental.raw;
    if (mental.total != null) scoreDetails.mental12Total = mental.total;
    if (mental.method === 'dipca52' && Array.isArray(mental.answers)) {
      scoreDetails.mental12Answers = mental.answers;
      if (mental.lie != null) scoreDetails.mental12Lie = mental.lie;
    }
  } catch (e) {
    console.error('心の結果を添えるのに失敗:', e);
  }
}
