// 心・技・体の点数をそろえ、AIコーチのコメントを組み立てる。
//
// 点数の出どころ（混ぜない）:
//   心 … 心理的競技能力診断検査（DIPCA.3）の回答。映像からの推定は点数に入れない
//   技 … 骨格分析
//   体 … 新体力テスト（文部科学省の得点表）
// どれかが無ければ、その点数は null（未入力）にし、残りだけで総合を出す。
// それらしい数字で埋めると、指導者に誤った評価を見せることになるため。
//
// コメントは点数と、アプリに入っている資料（古文書・八段のスライド・メンタルトレーニングの
// プログラム）だけから決まった形で作る。点数に無いことは書かない。
import { groupMental12, type Mental12Item, type Mental12FactorScore } from './matchAnalysis';
import { ITEM_DEFS, type FitnessResult, type ItemKey } from './fitnessTest';
import { BAND_TEXT, GRADE_LABEL, compareToNational, surveyGradeForAge } from './fitnessAverage';

export type CategoryKey = 'shin' | 'gi' | 'tai';

export interface CategoryScore {
  key: CategoryKey;
  kanji: string;
  label: string;
  score: number | null;
  basis: string;
}

export interface ShinGiTai {
  categories: CategoryScore[];
  total: number | null;
  /** 総合に入った分野の数（3未満なら、画面で「◯◯は未入力」と出す） */
  counted: number;
  missing: string[];
}

const round = (x: number) => Math.round(x);

/** 心の点数: 本人・指導者が答えた項目だけの平均。推定だけのときは出さない */
export function shinScoreFromMental(items: Mental12Item[] | null | undefined): number | null {
  const answered = (items || []).filter((i) => i.source === 'input' && i.score != null);
  if (!answered.length) return null;
  return round(answered.reduce((s, i) => s + (i.score as number), 0) / answered.length);
}

export function combineShinGiTai(args: {
  mental12?: Mental12Item[] | null;
  mentalMethod?: 'dipca52' | 'simple12' | 'kokoro52';
  /** 心の点を直接渡す（心の自己チェック52問の百分率）。あればこちらを使う */
  shinScore?: number | null;
  giScore?: number | null;
  fitness?: FitnessResult | null;
}): ShinGiTai {
  const shin = args.shinScore != null && Number.isFinite(args.shinScore)
    ? round(args.shinScore)
    : shinScoreFromMental(args.mental12);
  const gi = args.giScore != null && Number.isFinite(args.giScore) ? round(args.giScore) : null;
  const tai = args.fitness?.complete ? args.fitness.score100 : null;

  const categories: CategoryScore[] = [
    { key: 'shin', kanji: '心', label: 'メンタル', score: shin,
      basis: shin == null ? '心の自己チェックが未回答'
        : args.mentalMethod === 'kokoro52' ? '心の自己チェック（52問・6領域）'
        : args.mentalMethod === 'dipca52' ? '心理的競技能力診断検査（52問）' : 'メンタルチェック（12問の簡易版）' },
    { key: 'gi', kanji: '技', label: '技術', score: gi,
      basis: gi == null ? '骨格分析ができなかった' : '骨格分析（動画）' },
    { key: 'tai', kanji: '体', label: '体力', score: tai,
      basis: tai == null
        ? (args.fitness ? '新体力テストに未入力の項目がある' : '新体力テストが未入力')
        : `新体力テスト（${args.fitness!.total}/${args.fitness!.maxTotal}点・総合評価${args.fitness!.grade}）` },
  ];
  const have = categories.filter((c) => c.score != null);
  return {
    categories,
    total: have.length ? round(have.reduce((s, c) => s + (c.score as number), 0) / have.length) : null,
    counted: have.length,
    missing: categories.filter((c) => c.score == null).map((c) => c.kanji),
  };
}

// ---- 心のコメント --------------------------------------------------------------

/** 資料「メンタルトレーニングプログラム ー最低知っておきたいプログラムー」から、因子に合うもの */
const MENTAL_PROGRAM: Record<string, { name: string; text: string }[]> = {
  '競技意欲': [
    { name: '目標の設定', text: '適切な目標の設定は、不安を軽くし、自信・集中・満足感につながります。' },
  ],
  '精神の安定・集中': [
    { name: 'リラクセーション', text: 'メンタルトレーニングの最も重要なテクニックです。' },
    { name: '呼吸法', text: '身体の動きと呼吸の関係を理解し確かめます。' },
    { name: '集中力（コンセントレーション）トレーニング', text: '力を出し切るための理想的な集中力を身につけます。' },
  ],
  '自信': [
    { name: 'ポジティブシンキング', text: '稽古や試合のストレスを自分に有利に導き、意欲や自信を高めます。' },
    { name: 'セルフトーク', text: '自己暗示の一つで、気持ちの切り換えにも有効です。' },
  ],
  '作戦能力': [
    { name: 'イメージトレーニング', text: '身体の稽古に近い効果があり、技の上達や試合での動きに役立ちます。' },
  ],
  '協調性': [
    { name: 'ルーティンの作成', text: '自分本来のペースを保ち、取り戻すためのテクニックです。' },
  ],
};

export function mentalComment(items: Mental12Item[] | null | undefined, name?: string): string | null {
  const answered = (items || []).filter((i) => i.source === 'input' && i.score != null);
  if (!answered.length) return null;
  const factors = groupMental12(answered).filter((f) => f.score != null) as (Mental12FactorScore & { score: number })[];
  if (!factors.length) return null;
  const sorted = [...factors].sort((a, b) => b.score - a.score);
  const top = sorted[0], low = sorted[sorted.length - 1];
  const lowItems = low.items.filter((i) => i.score != null).sort((a, b) => (a.score as number) - (b.score as number));
  const who = name ? `${name}さんは、` : '';
  const lines = [
    `${who}5つの因子のうち「${top.factor}」がいちばん高く（${top.score}点）、「${low.factor}」がいちばん低い結果でした（${low.score}点）。`,
  ];
  if (lowItems[0]) lines.push(`特に「${lowItems[0].label}」（${lowItems[0].score}点）が伸ばしどころです。`);
  const prog = MENTAL_PROGRAM[low.factor];
  if (prog && top.factor !== low.factor) {
    lines.push(`取り組むとよいメンタルトレーニング: ${prog.map((p) => `「${p.name}」（${p.text}）`).join('、')}`);
  }
  return lines.join('\n');
}

// ---- 体のコメント --------------------------------------------------------------

/** 体力テストの項目と剣道の動きの関わり（目安） */
const KENDO_LINK: Record<ItemKey, string> = {
  grip: '竹刀の握りと、打った瞬間の手の内の締め',
  situp: '打突で上体がぶれない体幹',
  sitreach: '振りかぶりや踏み込みの動きの大きさと、けがの予防',
  sidestep: '足さばきの素早さ',
  endurance: '稽古や試合の後半まで動きを保つ持久力',
  walk: '稽古の後半まで動きを保つ持久力',
  shuttle: '稽古や試合の後半まで動きを保つ持久力',
  sprint50: '一気に間合いを詰める瞬発力',
  jump: '踏み込みの鋭さにつながる跳躍力',
  handball: '全身を連動させて力を伝える力',
  softball: '全身を連動させて力を伝える力',
};

export function fitnessComment(f: FitnessResult | null | undefined): string | null {
  if (!f) return null;
  const scored = f.items.filter((i) => i.score != null) as (typeof f.items[number] & { score: number })[];
  if (!scored.length) return null;
  const lines: string[] = [];

  // 全国平均との比較（小5・中2の調査に当たる年齢のときだけ）
  const grade = surveyGradeForAge(f.age);
  if (grade) {
    const totalCmp = f.complete ? compareToNational(grade, f.sex, 'total', f.total) : null;
    if (totalCmp) {
      lines.push(`体力合計点は${f.total}点で、${GRADE_LABEL[grade]}${f.sex === 'male' ? '男子' : '女子'}の全国平均`
        + `${totalCmp.stat.mean}点と比べて${BAND_TEXT[totalCmp.band]}です`
        + `（同じ学年の中でおよそ上位${Math.round(totalCmp.topPercent)}%の位置）。`);
    }
    const cmps = scored
      .map((i) => ({ item: i, c: compareToNational(grade, f.sex, i.key, i.record, ITEM_DEFS[i.key].lowerIsBetter) }))
      .filter((x): x is { item: typeof scored[number]; c: NonNullable<ReturnType<typeof compareToNational>> } => !!x.c);
    const over = cmps.filter((x) => x.c.band === 'above').sort((a, b) => b.c.z - a.c.z).slice(0, 2);
    const under = cmps.filter((x) => x.c.band === 'below').sort((a, b) => a.c.z - b.c.z).slice(0, 2);
    if (over.length) lines.push(`全国平均より上: ${over.map((x) => `${x.item.label}（平均${x.c.stat.mean}）`).join('、')}。`);
    if (under.length) lines.push(`全国平均より下: ${under.map((x) => `${x.item.label}（平均${x.c.stat.mean}）`).join('、')}。`);
  }
  if (f.complete) {
    lines.push(`新体力テストは合計${f.total}点（${f.maxTotal}点満点）で、${f.age}歳の総合評価は「${f.grade}」です（A〜Eの5段階・Aが最も高い）。`
      + (f.fitnessAge ? `体力年齢は${f.fitnessAge}です。` : ''));
  } else {
    lines.push(`新体力テストは${f.items.length}項目中${scored.length}項目を採点しました（未入力: ${f.missing.join('・')}）。総合評価は全項目がそろうと出ます。`);
  }
  const strong = scored.filter((i) => i.score >= 8).sort((a, b) => b.score - a.score).slice(0, 2);
  const weak = scored.filter((i) => i.score <= 5).sort((a, b) => a.score - b.score).slice(0, 2);
  if (strong.length) {
    lines.push(`強み: ${strong.map((i) => `${i.label}（${i.score}点）＝${KENDO_LINK[i.key]}`).join('、')}。`);
  }
  if (weak.length) {
    lines.push(`伸ばしどころ: ${weak.map((i) => `${i.label}（${i.score}点）＝${KENDO_LINK[i.key]}`).join('、')}。`);
  }
  if (!strong.length && !weak.length && scored.length >= 2) {
    const lo = Math.min(...scored.map((i) => i.score)), hi = Math.max(...scored.map((i) => i.score));
    const lowest = scored.filter((i) => i.score === lo).map((i) => i.label);
    lines.push(`どの項目も${lo === hi ? `${lo}点` : `${lo}〜${hi}点`}で、得意・不得意の差が小さい結果です。`
      + (lo < hi ? `次は${lowest.join('・')}（${lo}点）から上げていきましょう。` : ''));
  }
  lines.push('※ 剣道の動きとの関わりは目安です。');
  return lines.join('\n');
}

// ---- 総合のコメント ------------------------------------------------------------

export interface OverallContext {
  name?: string;
  age?: number;
  shinGiTai: ShinGiTai;
  mental12?: Mental12Item[] | null;
  fitness?: FitnessResult | null;
  /** 骨格の技の項目（点数の低い順に使う） */
  giItems?: { name: string; score: number }[];
  teaching?: { text?: string; source?: string; modern?: string } | null;
  scienceRef?: { text?: string; deckTitle?: string; slideNum?: number; slideCount?: number; modern?: string } | null;
  eightDan?: { title?: string; master?: string; grade?: string } | null;
}

export function overallComment(ctx: OverallContext): string {
  const { shinGiTai: sgt } = ctx;
  const who = [ctx.name ? `${ctx.name}さん` : null, ctx.age ? `${ctx.age}歳` : null].filter(Boolean).join('・');
  const parts: string[] = [];

  const scoreText = sgt.categories.map((c) => `${c.kanji}${c.score != null ? `${c.score}点` : '（未入力）'}`).join('・');
  parts.push('【総合評価】\n'
    + (who ? `${who}の結果です。` : '')
    + (sgt.total != null
      ? `${scoreText}で、総合は${sgt.total}点です` + (sgt.counted < 3 ? `（${sgt.missing.join('・')}は未入力のため、残りの${sgt.counted}つで出しています）。` : '。')
      : `${scoreText}。点数を出せる分野がまだありません。`));

  const have = sgt.categories.filter((c) => c.score != null) as (CategoryScore & { score: number })[];
  if (have.length >= 2) {
    const sorted = [...have].sort((a, b) => b.score - a.score);
    const top = sorted[0], low = sorted[sorted.length - 1];
    if (top.score !== low.score) {
      let focus = `いちばん伸ばしたいのは「${low.kanji}（${low.label}）」（${low.score}点）、強みは「${top.kanji}（${top.label}）」（${top.score}点）です。`;
      if (low.key === 'tai' && ctx.fitness) {
        const w = ctx.fitness.items.filter((i) => i.score != null).sort((a, b) => (a.score as number) - (b.score as number))[0];
        if (w) focus += `体力では${w.label}（${w.score}点）から取り組みましょう。`;
      } else if (low.key === 'gi' && ctx.giItems?.length) {
        const w = [...ctx.giItems].sort((a, b) => a.score - b.score)[0];
        focus += `技では「${w.name}」（${w.score}点）から取り組みましょう。`;
      } else if (low.key === 'shin' && ctx.mental12) {
        const fs = groupMental12(ctx.mental12.filter((i) => i.source === 'input')).filter((f) => f.score != null);
        const w = fs.sort((a, b) => (a.score as number) - (b.score as number))[0];
        if (w) focus += `心では「${w.factor}」（${w.score}点）から取り組みましょう。`;
      }
      parts.push('【重点】\n' + focus);
    }
  }

  if (ctx.teaching?.text) {
    parts.push(`【剣豪の教え（古文書）】\n「${ctx.teaching.text}」${ctx.teaching.source ? `（${ctx.teaching.source}）` : ''}`
      + (ctx.teaching.modern ? `\n${ctx.teaching.modern}` : ''));
  }
  if (ctx.scienceRef?.text) {
    parts.push(`【八段の資料より】\n「${ctx.scienceRef.text}」`
      + (ctx.scienceRef.deckTitle ? `（${ctx.scienceRef.deckTitle} スライド${ctx.scienceRef.slideNum}/${ctx.scienceRef.slideCount}）` : '')
      + (ctx.scienceRef.modern ? `\n${ctx.scienceRef.modern}` : ''));
  }
  if (ctx.eightDan?.title) {
    parts.push(`【八段の動画】\n${ctx.eightDan.master ? `${ctx.eightDan.master}` : ''}「${ctx.eightDan.title}」と、ご自身の動画を見比べてみましょう。`);
  }
  return parts.join('\n\n');
}
