// 新体力テストの記録を「日本の平均」と比べるための数値。
//
// 出典: スポーツ庁 令和7年度 全国体力・運動能力、運動習慣等調査
//   https://www.mext.go.jp/sports/b_menu/toukei/kodomo/zencyo/1411922_00014.html
//   「小学校 実技・体格」「中学校 実技・体格」のExcelの各シート「全国集計」の行から、
//   平均値・標準偏差・標本数をそのまま写した（このファイルは自動生成）。
//
// 【注意】この調査は小学5年生と中学2年生だけが対象。
// ほかの学年・年齢の全国平均はこの調査には無いので、比べられない（画面でもそう伝える）。
import type { ItemKey, Sex } from './fitnessTest';

export type SurveyGrade = 'sho5' | 'chu2';

export interface Stat { n: number; mean: number; sd: number }

export const SURVEY_YEAR = '令和7年度';
export const SURVEY_NAME = '全国体力・運動能力、運動習慣等調査';
export const SURVEY_URL = 'https://www.mext.go.jp/sports/b_menu/toukei/kodomo/zencyo/1411922_00014.html';

export const GRADE_LABEL: Record<SurveyGrade, string> = { sho5: '小学5年生', chu2: '中学2年生' };
/** 調査の対象学年に当たる年齢（4月1日時点） */
export const GRADE_AGES: Record<SurveyGrade, number[]> = { sho5: [10, 11], chu2: [13, 14] };

/** 種目ごとの全国平均。total は体力合計点（得点の合計） */
export const NATIONAL: Record<SurveyGrade, Partial<Record<ItemKey | 'total', Record<Sex, Stat>>>> = {
  sho5: {
    grip: { male: { n: 442735, mean: 15.97, sd: 3.91 }, female: { n: 431894, mean: 15.61, sd: 3.87 } },   // 握力
    situp: { male: { n: 451617, mean: 19.45, sd: 6.2 }, female: { n: 439211, mean: 18.36, sd: 5.65 } },   // 上体起こし
    sitreach: { male: { n: 449856, mean: 33.88, sd: 8.96 }, female: { n: 438357, mean: 38.17, sd: 9.2 } },   // 長座体前屈
    sidestep: { male: { n: 449794, mean: 40.9, sd: 8.51 }, female: { n: 437618, mean: 38.71, sd: 7.59 } },   // 反復横とび
    shuttle: { male: { n: 446393, mean: 47.95, sd: 21.28 }, female: { n: 433945, mean: 36.87, sd: 16.04 } },   // 20mシャトルラン
    sprint50: { male: { n: 442168, mean: 9.46, sd: 1.11 }, female: { n: 430273, mean: 9.77, sd: 0.99 } },   // 50m走
    jump: { male: { n: 444324, mean: 150.96, sd: 25.06 }, female: { n: 432640, mean: 142.39, sd: 24.22 } },   // 立ち幅とび
    softball: { male: { n: 442015, mean: 21.06, sd: 8.35 }, female: { n: 431113, mean: 13.1, sd: 4.75 } },   // ソフトボール投げ
    total: { male: { n: 390879, mean: 53.03, sd: 9.66 }, female: { n: 385463, mean: 53.98, sd: 9.1 } },   // 体力合計点
  },
  chu2: {
    grip: { male: { n: 422972, mean: 28.91, sd: 7.36 }, female: { n: 408780, mean: 23.12, sd: 4.77 } },   // 握力
    situp: { male: { n: 426588, mean: 25.99, sd: 6.29 }, female: { n: 411074, mean: 21.62, sd: 6.11 } },   // 上体起こし
    sitreach: { male: { n: 425609, mean: 44.98, sd: 11.4 }, female: { n: 411174, mean: 46.97, sd: 11.0 } },   // 長座体前屈
    sidestep: { male: { n: 422537, mean: 51.63, sd: 9.32 }, female: { n: 408238, mean: 45.77, sd: 7.82 } },   // 反復横とび
    endurance: { male: { n: 140648, mean: 410.24, sd: 72.75 }, female: { n: 132471, mean: 310.35, sd: 52.03 } },   // 持久走
    shuttle: { male: { n: 316063, mean: 78.59, sd: 25.48 }, female: { n: 303477, mean: 50.44, sd: 19.6 } },   // 20mシャトルラン
    sprint50: { male: { n: 416337, mean: 8.0, sd: 0.94 }, female: { n: 399616, mean: 8.97, sd: 0.91 } },   // 50m走
    jump: { male: { n: 418657, mean: 197.5, sd: 32.45 }, female: { n: 404069, mean: 166.39, sd: 28.38 } },   // 立ち幅とび
    handball: { male: { n: 400512, mean: 20.66, sd: 6.32 }, female: { n: 391668, mean: 12.36, sd: 4.31 } },   // ハンドボール投げ
    total: { male: { n: 351544, mean: 42.06, sd: 10.95 }, female: { n: 346748, mean: 47.46, sd: 11.85 } },   // 体力合計点
  },
};

/** 年齢から、比べられる調査の学年を選ぶ（10〜11歳=小5相当、13〜14歳=中2相当）。無ければ null */
export function surveyGradeForAge(age: number | null | undefined): SurveyGrade | null {
  if (age == null || !Number.isFinite(age)) return null;
  const a = Math.floor(age);
  if (GRADE_AGES.sho5.includes(a)) return 'sho5';
  if (GRADE_AGES.chu2.includes(a)) return 'chu2';
  return null;
}

/** 正規分布の累積（誤差関数の近似）。上位何%かの目安を出すのに使う */
function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

export interface Comparison {
  stat: Stat;
  /** 平均との差（記録の単位のまま。タイムは「速いほどプラス」に直してある） */
  diff: number;
  /** 平均から標準偏差いくつ分か（上が良い方向でプラス） */
  z: number;
  /** 上位何%くらいか（正規分布とみなした目安） */
  topPercent: number;
  /** 「平均より上」「平均くらい」「平均より下」 */
  band: 'above' | 'around' | 'below';
}

/**
 * 記録を全国平均と比べる。
 * タイム（50m走・持久走）は小さいほど良いので、向きをそろえてから比べる。
 */
export function compareToNational(
  grade: SurveyGrade, sex: Sex, key: ItemKey | 'total', record: number | null | undefined,
  lowerIsBetter = false,
): Comparison | null {
  const stat = NATIONAL[grade]?.[key]?.[sex];
  if (!stat || record == null || !Number.isFinite(record) || stat.sd <= 0) return null;
  const raw = record - stat.mean;
  const diff = lowerIsBetter ? -raw : raw;
  const z = diff / stat.sd;
  const topPercent = Math.max(0.1, Math.min(99.9, (1 - normalCdf(z)) * 100));
  return { stat, diff, z, topPercent, band: z >= 0.5 ? 'above' : z <= -0.5 ? 'below' : 'around' };
}

export const BAND_TEXT: Record<Comparison['band'], string> = {
  above: '平均より上', around: '平均くらい', below: '平均より下',
};
