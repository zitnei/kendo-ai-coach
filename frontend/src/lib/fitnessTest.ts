// 新体力テスト（文部科学省）の採点。
//
// 出典（数字はすべて PDF の表をそのまま写した。自分で作った基準は1つも無い）:
//   6〜11歳  https://www.mext.go.jp/a_menu/sports/stamina/05030101/001.pdf   p.11
//   12〜19歳 https://www.mext.go.jp/a_menu/sports/stamina/05030101/002.pdf   p.12
//   20〜64歳 https://www.mext.go.jp/component/a_menu/sports/detail/__icsFiles/afieldfile/2010/07/30/1295079_03.pdf  p.10
//
// 手順も要項どおり:
//   1. 記録を要項の決まり（切り捨て・切り上げ・2回のよい方など）で1つの値にする
//   2. 項目別得点表で 1〜10 点にする
//   3. 得点を合計し、年齢ごとの総合評価基準表で A〜E を出す
// 全項目がそろわないと総合評価は出さない（足りない合計で判定すると、実際より低い評価になるため）。

export type Sex = 'male' | 'female';
export type FitnessBand = 'child' | 'youth' | 'adult';   // 6〜11歳 / 12〜19歳 / 20〜64歳
export type Grade = 'A' | 'B' | 'C' | 'D' | 'E';
export type ItemKey =
  | 'grip' | 'situp' | 'sitreach' | 'sidestep'
  | 'endurance' | 'walk' | 'shuttle'
  | 'sprint50' | 'jump' | 'handball' | 'softball';
/** 持久力の項目の選び方。12〜19歳は持久走かシャトルラン、20〜64歳は急歩かシャトルラン。 */
export type CardioChoice = 'endurance' | 'walk' | 'shuttle';

export interface ItemDef {
  key: ItemKey;
  label: string;
  unit: string;
  /** true = 小さいほど良い（タイム） */
  lowerIsBetter: boolean;
  /** 記録の決まり（画面の説明に出す） */
  rule: string;
}

export const ITEM_DEFS: Record<ItemKey, ItemDef> = {
  grip:      { key: 'grip',      label: '握力',           unit: 'kg', lowerIsBetter: false, rule: '左右2回ずつ。左右それぞれよい方を平均し、kg未満は四捨五入' },
  situp:     { key: 'situp',     label: '上体起こし',     unit: '回', lowerIsBetter: false, rule: '30秒間の回数。1回' },
  sitreach:  { key: 'sitreach',  label: '長座体前屈',     unit: 'cm', lowerIsBetter: false, rule: '2回のよい方。cm未満は切り捨て' },
  sidestep:  { key: 'sidestep',  label: '反復横とび',     unit: '点', lowerIsBetter: false, rule: '20秒間。2回のよい方' },
  endurance: { key: 'endurance', label: '持久走',         unit: '秒', lowerIsBetter: true,  rule: '男子1500m・女子1000m。秒未満は切り上げ。1回' },
  walk:      { key: 'walk',      label: '急歩',           unit: '秒', lowerIsBetter: true,  rule: '男子1500m・女子1000m。秒未満は切り上げ。1回' },
  shuttle:   { key: 'shuttle',   label: '20mシャトルラン', unit: '回', lowerIsBetter: false, rule: '折り返しの総回数' },
  sprint50:  { key: 'sprint50',  label: '50m走',          unit: '秒', lowerIsBetter: true,  rule: '1/10秒未満は切り上げ。1回' },
  jump:      { key: 'jump',      label: '立ち幅とび',     unit: 'cm', lowerIsBetter: false, rule: '2回のよい方。cm未満は切り捨て' },
  handball:  { key: 'handball',  label: 'ハンドボール投げ', unit: 'm', lowerIsBetter: false, rule: '2回のよい方。m未満は切り捨て' },
  softball:  { key: 'softball',  label: 'ソフトボール投げ', unit: 'm', lowerIsBetter: false, rule: '2回のよい方。m未満は切り捨て' },
};

/**
 * 得点 10, 9, 8, 7, 6, 5, 4, 3, 2 になるための境目（9個）。どれにも届かなければ 1 点。
 *   大きいほど良い項目: その値「以上」でその点
 *   小さいほど良い項目: その値「以下」でその点（タイムは秒）
 */
type Thresholds = [number, number, number, number, number, number, number, number, number];
type Table = Partial<Record<ItemKey, Thresholds>>;

/** m'ss" を秒に */
const t = (m: number, s: number) => m * 60 + s;

export const SCORE_TABLES: Record<FitnessBand, Record<Sex, Table>> = {
  // ---- 6〜11歳（001.pdf p.11）----
  child: {
    male: {
      grip:     [26, 23, 20, 17, 14, 11, 9, 7, 5],
      situp:    [26, 23, 20, 18, 15, 12, 9, 6, 3],
      sitreach: [49, 43, 38, 34, 30, 27, 23, 19, 15],
      sidestep: [50, 46, 42, 38, 34, 30, 26, 22, 18],
      shuttle:  [80, 69, 57, 45, 33, 23, 15, 10, 8],
      sprint50: [8.0, 8.4, 8.8, 9.3, 9.9, 10.6, 11.4, 12.2, 13.0],
      jump:     [192, 180, 168, 156, 143, 130, 117, 105, 93],
      softball: [40, 35, 30, 24, 18, 13, 10, 7, 5],
    },
    female: {
      grip:     [25, 22, 19, 16, 13, 11, 9, 7, 4],
      situp:    [23, 20, 18, 16, 14, 12, 9, 6, 3],
      sitreach: [52, 46, 41, 37, 33, 29, 25, 21, 18],
      sidestep: [47, 43, 40, 36, 32, 28, 25, 21, 17],
      shuttle:  [64, 54, 44, 35, 26, 19, 14, 10, 8],
      sprint50: [8.3, 8.7, 9.1, 9.6, 10.2, 10.9, 11.6, 12.4, 13.2],
      jump:     [181, 170, 160, 147, 134, 121, 109, 98, 85],
      softball: [25, 21, 17, 14, 11, 8, 6, 5, 4],
    },
  },
  // ---- 12〜19歳（002.pdf p.12）----
  youth: {
    male: {
      grip:      [56, 51, 47, 43, 38, 33, 28, 23, 18],
      situp:     [35, 33, 30, 27, 25, 22, 19, 16, 13],
      sitreach:  [64, 58, 53, 49, 44, 39, 33, 28, 21],
      sidestep:  [63, 60, 56, 53, 49, 45, 41, 37, 30],
      endurance: [t(4, 59), t(5, 16), t(5, 33), t(5, 55), t(6, 22), t(6, 50), t(7, 30), t(8, 19), t(9, 20)],
      shuttle:   [125, 113, 102, 90, 76, 63, 51, 37, 26],
      sprint50:  [6.6, 6.8, 7.0, 7.2, 7.5, 7.9, 8.4, 9.0, 9.7],
      jump:      [265, 254, 242, 230, 218, 203, 188, 170, 150],
      handball:  [37, 34, 31, 28, 25, 22, 19, 16, 13],
    },
    female: {
      grip:      [36, 33, 30, 28, 25, 23, 20, 17, 14],
      situp:     [29, 26, 23, 20, 18, 15, 13, 11, 8],
      sitreach:  [63, 58, 54, 50, 45, 40, 35, 30, 23],
      sidestep:  [53, 50, 48, 45, 42, 39, 36, 32, 27],
      endurance: [t(3, 49), t(4, 2), t(4, 19), t(4, 37), t(4, 56), t(5, 18), t(5, 42), t(6, 14), t(6, 57)],
      shuttle:   [88, 76, 64, 54, 44, 35, 27, 21, 15],
      sprint50:  [7.7, 8.0, 8.3, 8.6, 8.9, 9.3, 9.8, 10.3, 11.2],
      jump:      [210, 200, 190, 179, 168, 157, 145, 132, 118],
      handball:  [23, 20, 18, 16, 14, 12, 11, 10, 8],
    },
  },
  // ---- 20〜64歳（1295079_03.pdf p.10）----
  adult: {
    male: {
      grip:     [62, 58, 54, 50, 47, 44, 41, 37, 32],
      situp:    [33, 30, 27, 24, 21, 18, 15, 12, 9],
      sitreach: [61, 56, 51, 47, 43, 38, 33, 27, 21],
      sidestep: [60, 57, 53, 49, 45, 41, 36, 31, 24],
      walk:     [t(8, 47), t(9, 41), t(10, 33), t(11, 23), t(12, 11), t(12, 56), t(13, 40), t(14, 29), t(15, 27)],
      shuttle:  [95, 81, 67, 54, 43, 32, 24, 18, 12],
      jump:     [260, 248, 236, 223, 210, 195, 180, 162, 143],
    },
    female: {
      grip:     [39, 36, 34, 31, 29, 26, 24, 21, 19],
      situp:    [25, 23, 20, 18, 15, 12, 9, 5, 1],
      sitreach: [60, 56, 52, 48, 44, 40, 36, 31, 25],
      sidestep: [52, 49, 46, 43, 40, 36, 32, 27, 20],
      walk:     [t(7, 14), t(7, 40), t(8, 6), t(8, 32), t(8, 59), t(9, 27), t(9, 59), t(10, 33), t(11, 37)],
      shuttle:  [62, 50, 41, 32, 25, 19, 14, 10, 8],
      jump:     [202, 191, 180, 170, 158, 143, 128, 113, 98],
    },
  },
};

/**
 * 総合評価基準表。A・B・C・D になる合計点の下限（これ未満は E）。
 * 6〜19歳は1歳ごと、20〜64歳は5歳ごと。
 */
type GradeMins = [a: number, b: number, c: number, d: number];

export const GRADE_TABLES: Record<FitnessBand, { from: number; to: number; mins: GradeMins }[]> = {
  child: [
    { from: 6, to: 6, mins: [39, 33, 27, 22] },
    { from: 7, to: 7, mins: [47, 41, 34, 27] },
    { from: 8, to: 8, mins: [53, 46, 39, 32] },
    { from: 9, to: 9, mins: [59, 52, 45, 38] },
    { from: 10, to: 10, mins: [65, 58, 50, 42] },
    { from: 11, to: 11, mins: [71, 63, 55, 46] },
  ],
  youth: [
    { from: 12, to: 12, mins: [51, 41, 32, 22] },
    { from: 13, to: 13, mins: [57, 47, 37, 27] },
    { from: 14, to: 14, mins: [60, 51, 41, 31] },
    { from: 15, to: 15, mins: [61, 52, 41, 31] },
    { from: 16, to: 16, mins: [63, 53, 42, 31] },
    { from: 17, to: 17, mins: [65, 54, 43, 31] },
    { from: 18, to: 18, mins: [65, 54, 43, 31] },
    { from: 19, to: 19, mins: [65, 54, 43, 31] },
  ],
  adult: [
    { from: 20, to: 24, mins: [50, 44, 37, 30] },
    { from: 25, to: 29, mins: [49, 43, 36, 29] },
    { from: 30, to: 34, mins: [49, 42, 35, 28] },
    { from: 35, to: 39, mins: [48, 41, 35, 28] },
    { from: 40, to: 44, mins: [46, 39, 33, 26] },
    { from: 45, to: 49, mins: [43, 37, 30, 23] },
    { from: 50, to: 54, mins: [40, 33, 27, 21] },
    { from: 55, to: 59, mins: [37, 30, 24, 18] },
    { from: 60, to: 64, mins: [33, 26, 20, 15] },
  ],
};

/** 体力年齢判定基準表（20〜64歳の要項のみ）。合計点の下限の大きい順。 */
export const FITNESS_AGE_TABLE: { min: number; label: string }[] = [
  { min: 46, label: '20歳〜24歳' },
  { min: 43, label: '25歳〜29歳' },
  { min: 40, label: '30歳〜34歳' },
  { min: 38, label: '35歳〜39歳' },
  { min: 36, label: '40歳〜44歳' },
  { min: 33, label: '45歳〜49歳' },
  { min: 30, label: '50歳〜54歳' },
  { min: 27, label: '55歳〜59歳' },
  { min: 25, label: '60歳〜64歳' },
  { min: 22, label: '65歳〜69歳' },
  { min: 20, label: '70歳〜74歳' },
  { min: -Infinity, label: '75歳〜79歳' },
];

export const BAND_LABEL: Record<FitnessBand, string> = {
  child: '6〜11歳',
  youth: '12〜19歳',
  adult: '20〜64歳',
};

export const SOURCE_URL: Record<FitnessBand, string> = {
  child: 'https://www.mext.go.jp/a_menu/sports/stamina/05030101/001.pdf',
  youth: 'https://www.mext.go.jp/a_menu/sports/stamina/05030101/002.pdf',
  adult: 'https://www.mext.go.jp/component/a_menu/sports/detail/__icsFiles/afieldfile/2010/07/30/1295079_03.pdf',
};

// ---------------------------------------------------------------------------

/** 年齢から、どの要項を使うか。対象外（5歳以下・65歳以上・不明）は null。 */
export function bandForAge(age: number | null | undefined): FitnessBand | null {
  if (age == null || !Number.isFinite(age)) return null;
  const a = Math.floor(age);
  if (a >= 6 && a <= 11) return 'child';
  if (a >= 12 && a <= 19) return 'youth';
  if (a >= 20 && a <= 64) return 'adult';
  return null;
}

/** 持久力の項目の選択肢と既定 */
export function cardioChoices(band: FitnessBand): CardioChoice[] {
  if (band === 'child') return ['shuttle'];
  if (band === 'youth') return ['endurance', 'shuttle'];
  return ['walk', 'shuttle'];
}

/** その年齢区分で採点する項目（表の並び順）。持久力は選んだ1つだけ入る。 */
export function itemsFor(band: FitnessBand, cardio: CardioChoice): ItemDef[] {
  const pick = cardioChoices(band).includes(cardio) ? cardio : cardioChoices(band)[0];
  const keys: ItemKey[] =
    band === 'child' ? ['grip', 'situp', 'sitreach', 'sidestep', 'shuttle', 'sprint50', 'jump', 'softball']
    : band === 'youth' ? ['grip', 'situp', 'sitreach', 'sidestep', pick, 'sprint50', 'jump', 'handball']
    : ['grip', 'situp', 'sitreach', 'sidestep', pick, 'jump'];
  return keys.map((k) => ITEM_DEFS[k]);
}

/** 1つの記録を 1〜10 点にする。表に無い項目・不正な値は null。 */
export function scoreItem(band: FitnessBand, sex: Sex, key: ItemKey, record: number | null | undefined): number | null {
  if (record == null || !Number.isFinite(record) || record < 0) return null;
  const th = SCORE_TABLES[band][sex][key];
  if (!th) return null;
  const lower = ITEM_DEFS[key].lowerIsBetter;
  for (let i = 0; i < th.length; i++) {
    // 小数の比較で 8.3 が 8.299999 になって点を取りこぼさないよう、わずかに余裕を持たせる
    if (lower ? record <= th[i] + 1e-9 : record >= th[i] - 1e-9) return 10 - i;
  }
  return 1;
}

/** 合計点から総合評価（A〜E）。対象外の年齢は null。 */
export function gradeFor(band: FitnessBand, age: number, total: number): Grade | null {
  const row = GRADE_TABLES[band].find((r) => age >= r.from && age <= r.to);
  if (!row) return null;
  const [a, b, c, d] = row.mins;
  return total >= a ? 'A' : total >= b ? 'B' : total >= c ? 'C' : total >= d ? 'D' : 'E';
}

/** 合計点から体力年齢（20〜64歳の要項にだけある）。 */
export function fitnessAgeFor(band: FitnessBand, total: number): string | null {
  if (band !== 'adult') return null;
  return FITNESS_AGE_TABLE.find((r) => total >= r.min)?.label ?? null;
}

// ---- 記録を1つの値にする（要項の「記録」の決まり）----------------------------

const num = (v: unknown): number | null => {
  if (v === '' || v == null) return null;
  const x = typeof v === 'number' ? v : Number(String(v).trim());
  return Number.isFinite(x) && x >= 0 ? x : null;
};

/** 握力: 左右それぞれ、kg未満を切り捨てた2回のよい方 → 左右の平均を四捨五入 */
export function gripRecord(r1: unknown, r2: unknown, l1: unknown, l2: unknown): number | null {
  const best = (a: unknown, b: unknown) => {
    const xs = [num(a), num(b)].filter((x): x is number => x != null).map(Math.floor);
    return xs.length ? Math.max(...xs) : null;
  };
  const r = best(r1, r2), l = best(l1, l2);
  if (r == null || l == null) return null;
  return Math.round((r + l) / 2);
}

/** 2回のよい方（大きい方）。floor=true なら単位未満を切り捨ててから比べる */
export function bestOfTwo(a: unknown, b: unknown, floor = false): number | null {
  const xs = [num(a), num(b)].filter((x): x is number => x != null).map((x) => (floor ? Math.floor(x) : x));
  return xs.length ? Math.max(...xs) : null;
}

/** 50m走: 1/10秒未満は切り上げ */
export function sprintRecord(sec: unknown): number | null {
  const x = num(sec);
  return x == null ? null : Math.ceil(x * 10 - 1e-9) / 10;
}

/** 持久走・急歩: 分と秒 → 秒（秒未満は切り上げ） */
export function timeRecord(min: unknown, sec: unknown): number | null {
  const m = num(min), s = num(sec);
  if (m == null && s == null) return null;
  return Math.ceil((m ?? 0) * 60 + (s ?? 0) - 1e-9);
}

/** 秒を m'ss" の表記に */
export function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec - m * 60);
  return `${m}'${String(s).padStart(2, '0')}"`;
}

/** 記録を表示用の文字にする */
export function formatRecord(key: ItemKey, record: number): string {
  if (key === 'endurance' || key === 'walk') return formatTime(record);
  if (key === 'sprint50') return `${record.toFixed(1)}秒`;
  return `${record}${ITEM_DEFS[key].unit}`;
}

// ---- まとめて採点 ------------------------------------------------------------

export interface FitnessInput {
  sex: Sex;
  age: number;
  cardio: CardioChoice;
  /** 要項の決まりで1つにした記録（gripRecord などを通した値） */
  records: Partial<Record<ItemKey, number | null>>;
  measuredOn?: string;       // 測定日（任意）
  heightCm?: number | null;  // 身長 cm（任意。採点には使わない）
}

export interface FitnessItemResult {
  key: ItemKey;
  label: string;
  unit: string;
  record: number | null;
  score: number | null;
}

export interface FitnessResult {
  band: FitnessBand;
  bandLabel: string;
  sex: Sex;
  age: number;
  items: FitnessItemResult[];
  /** 入力された項目だけの合計 */
  total: number;
  maxTotal: number;
  /** 全項目がそろっているか。そろっていないと総合評価・体力年齢・体の点数は出さない */
  complete: boolean;
  missing: string[];
  grade: Grade | null;
  fitnessAge: string | null;
  /** 体の点数（0〜100）。合計 ÷ 満点。全項目がそろったときだけ */
  score100: number | null;
  /** 身長 cm（任意。採点には使わず、表示だけ） */
  heightCm: number | null;
  sourceUrl: string;
}

/** 身長として使える値か（80〜220 cm）。それ以外は無いものとする。小数第1位まで */
export function validHeight(v: unknown): number | null {
  const n = typeof v === 'string' ? (v.trim() === '' ? NaN : Number(v)) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n >= 80 && n <= 220 ? Math.round(n * 10) / 10 : null;
}

export function evaluateFitness(input: FitnessInput): FitnessResult | null {
  const band = bandForAge(input.age);
  if (!band) return null;
  const defs = itemsFor(band, input.cardio);
  const items = defs.map((d) => {
    const record = input.records[d.key] ?? null;
    return { key: d.key, label: d.label, unit: d.unit, record, score: scoreItem(band, input.sex, d.key, record) };
  });
  const total = items.reduce((s, i) => s + (i.score ?? 0), 0);
  const missing = items.filter((i) => i.score == null).map((i) => i.label);
  const complete = missing.length === 0;
  const maxTotal = defs.length * 10;
  const age = Math.floor(input.age);
  return {
    band,
    bandLabel: BAND_LABEL[band],
    sex: input.sex,
    age,
    items,
    total,
    maxTotal,
    complete,
    missing,
    grade: complete ? gradeFor(band, age, total) : null,
    fitnessAge: complete ? fitnessAgeFor(band, total) : null,
    score100: complete ? Math.round((total / maxTotal) * 100) : null,
    heightCm: validHeight(input.heightCm),
    sourceUrl: SOURCE_URL[band],
  };
}
