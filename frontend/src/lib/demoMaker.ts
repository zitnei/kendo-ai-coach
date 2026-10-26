// 選手管理の「サンプル」から、心・技・体がそろったデモ選手を1人作る部分。
//
//   心 … 52問の答えを作って採点（点の決まりは心の自己チェックのページと同じ）
//   体 … 年齢・性別に合った記録を作り、アプリの採点表で採点
//   技 … サンプルの骨格分析を1件（名前つき）
//   AI … 3つの事実をまとめて1回だけ頼み、心・技・体・総合のコメントをもらう
//   保存 … 心・体はサーバーに「DEMO…」のコードで置く（30日で消えない）。選手と分析はいつもの保存先
//
// 名前の最後に「（例）」を付ける。選手管理では、これをサンプルとして分けて出す。
import type { Player } from './types';
import { savePlayer, createAnalysis } from './store';
import { buildDemo } from './demoSeed';
import { evaluateFitness, bandForAge, formatRecord, type FitnessResult, type ItemKey, type Sex, type CardioChoice } from './fitnessTest';
import { combineShinGiTai } from './coachAssessment';
import { buildFacts, fetchAiComments } from './aiComment';
import type { Kokoro52Answer } from './kokoro52';
import { authorizationHeaders, handleAuthExpired } from './api';

const BACKEND: string =
  (import.meta as any).env?.VITE_COMMENT_BACKEND
  || (import.meta as any).env?.VITE_POSE_BACKEND
  || 'https://133-18-141-81.sslip.io';

export const SAMPLE_MARK = '（例）';

/** サンプル（デモ）の選手か。名前の最後が「（例）」 */
export function isSampleName(name: unknown): boolean {
  return String(name ?? '').normalize('NFKC').trim().endsWith('(例)');
}

export type DemoBand = 'elementary' | 'junior' | 'high' | 'adult';
export const DEMO_BANDS: { key: DemoBand; label: string; age: number }[] = [
  { key: 'elementary', label: '小学生', age: 10 },
  { key: 'junior', label: '中学生', age: 14 },
  { key: 'high', label: '高校生', age: 17 },
  { key: 'adult', label: '一般', age: 25 },
];

// ---- 乱数（毎回ちがうデモにする） ----
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

// ---- 心: 心の自己チェック（52問・6領域）。領域と問数はページ（mind52/template.html）と同じ ----
const AREAS = [
  { key: 'nebari', name: 'ねばり強さ', count: 9 },
  { key: 'semeru', name: '攻める気持ち', count: 9 },
  { key: 'ochitsuki', name: '落ち着き', count: 10 },
  { key: 'kimeru', name: '自信と決断', count: 9 },
  { key: 'yomi', name: '読みと工夫', count: 9 },
  { key: 'nakama', name: '仲間と礼', count: 6 },
];
const levelOf = (p: number) => (p >= 75 ? 'よくできている' : p >= 50 ? 'ふつう' : 'これから伸ばすところ');
const pctOf = (score: number, n: number) => Math.round(((score - n) / (n * 4)) * 100);

function makeKokoro(name: string): Kokoro52Answer {
  const answers: number[] = [];
  const areas = AREAS.map((a) => {
    // 領域ごとに得意・不得意の差をつける（答えは1〜5）
    const center = rand(2.6, 4.4);
    let score = 0;
    for (let i = 0; i < a.count; i++) {
      const v = Math.max(1, Math.min(5, Math.round(center + rand(-1.2, 1.2))));
      answers.push(v);
      score += v;
    }
    const pct = pctOf(score, a.count);
    return { key: a.key, name: a.name, score, max: a.count * 5, pct, level: levelOf(pct) };
  });
  const total = areas.reduce((s, a) => s + a.score, 0);
  return {
    method: 'kokoro52', name, total, maxTotal: 260, pct: pctOf(total, 52), areas, answers,
    note: '', at: new Date().toISOString(),
  };
}

// ---- 体: 新体力テスト。全国のおおよその平均あたりに、ばらつきをつけた記録 ----
type Base = Partial<Record<ItemKey, number>>;
const BASE: Record<'child' | 'youth' | 'adult', Record<Sex, Base>> = {
  child: {
    male: { grip: 16, situp: 19, sitreach: 33, sidestep: 41, shuttle: 50, sprint50: 9.5, jump: 152, softball: 21 },
    female: { grip: 16, situp: 18, sitreach: 38, sidestep: 40, shuttle: 40, sprint50: 9.7, jump: 145, softball: 14 },
  },
  youth: {
    male: { grip: 32, situp: 27, sitreach: 45, sidestep: 53, endurance: 395, sprint50: 7.9, jump: 205, handball: 22 },
    female: { grip: 25, situp: 22, sitreach: 47, sidestep: 47, endurance: 290, sprint50: 8.9, jump: 168, handball: 13 },
  },
  adult: {
    male: { grip: 46, situp: 27, sitreach: 43, sidestep: 52, walk: 680, shuttle: 70, jump: 225 },
    female: { grip: 28, situp: 19, sitreach: 46, sidestep: 44, walk: 560, shuttle: 40, jump: 168 },
  },
};
const LOWER_BETTER: ItemKey[] = ['endurance', 'walk', 'sprint50'];

function makeFitness(name: string, age: number, sex: Sex): { result: FitnessResult; rec: any } | null {
  const band = bandForAge(age);
  if (!band) return null;
  // 12〜19歳は持久走、ほかはシャトルラン（急歩の記録は作らない）
  const cardio = (band === 'youth' ? 'endurance' : 'shuttle') as CardioChoice;
  const level = rand(0.88, 1.12);              // その人の全体の調子
  const records: Partial<Record<ItemKey, number>> = {};
  for (const [k, v] of Object.entries(BASE[band][sex]) as [ItemKey, number][]) {
    if ((k === 'shuttle' && cardio !== 'shuttle') || (k === 'walk' && cardio !== 'walk')) continue;
    const f = level * rand(0.9, 1.1);
    const x = LOWER_BETTER.includes(k) ? v / f : v * f;
    records[k] = k === 'sprint50' ? Math.ceil(x * 10) / 10 : Math.round(x);
  }
  const result = evaluateFitness({ sex, age, cardio, records });
  if (!result) return null;
  // GAS の記録シートが送るのと同じ形（選手管理・結果ページはこの形を読む）
  const rec = {
    method: 'shintairyoku', name, sex, age, band, cardio,
    total: result.total, maxTotal: result.maxTotal, grade: result.grade,
    fitnessAge: result.fitnessAge, score100: result.score100,
    items: result.items.map((i) => ({
      key: i.key, label: i.label, record: i.record,
      recordText: i.record != null ? formatRecord(i.key, i.record) : '', score: i.score,
    })),
    note: '',
  };
  return { result, rec };
}

// ---- 技: サンプルの骨格分析 ----
function makeTechnique(name: string, age: number) {
  const base = rand(55, 82);
  const r = (n: number) => Array.from({ length: n }, () => Math.round(Math.max(40, Math.min(95, base + rand(-9, 9)))));
  const d = buildDemo({
    id: 'tmp', date: new Date().toISOString(),
    title: `${name}｜サンプルの稽古`, ageCategory: age <= 12 ? 'child' : 'adult',
    technique: pick(['men', 'kote', 'do']), gi: r(6), tai: r(5), shin: r(4), player: name,
  });
  const { id: _id, demo: _demo, created_date: _c, ...rest } = d as any;
  return { ...rest, performed_date: new Date().toISOString() };
}

async function saveIntake(code: string, kind: 'mental' | 'fitness', data: unknown, comments: Record<string, string>) {
  const auth = authorizationHeaders();
  if (!auth) throw new Error('ログインしてください。');
  const res = await fetch(`${BACKEND}/intake`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...auth },
    body: JSON.stringify({ kind, code, data, comments }),
  });
  handleAuthExpired(res);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body?.ok) throw new Error(body?.error || `サーバーに保存できませんでした（${res.status}）`);
}

export interface DemoOptions { name?: string; band: DemoBand; sex: Sex }

/** デモ選手を1人作る。作った名前を返す。onStep で進み具合を知らせる */
export async function makeDemoPlayer(opt: DemoOptions, existing: Player[], onStep?: (s: string) => void): Promise<string> {
  const band = DEMO_BANDS.find((b) => b.key === opt.band) ?? DEMO_BANDS[1];
  let name = (opt.name || '').trim();
  if (!name) {
    const n = existing.filter((p) => String(p.name || '').startsWith(`サンプル ${band.label}`)).length + 1;
    name = `サンプル ${band.label}${n}`;
  }
  if (!isSampleName(name)) name += SAMPLE_MARK;

  onStep?.('心・技・体の結果を作っています');
  const kokoro = makeKokoro(name);
  const fit = makeFitness(name, band.age, opt.sex);
  const tech = makeTechnique(name, band.age);
  if (!fit) throw new Error('体力テストの記録を作れませんでした');

  onStep?.('AIコーチがコメントを書いています（20〜60秒）');
  const items = JSON.parse(tech.score_details).categories.flatMap((c: any) => c.items)
    .sort((a: any, b: any) => a.score - b.score);
  const sgt = combineShinGiTai({ mentalMethod: 'kokoro52', shinScore: kokoro.pct, giScore: tech.gi_score, fitness: fit.result });
  const ai = await fetchAiComments(buildFacts({
    kokoro52: kokoro,
    giScore: tech.gi_score,
    giNotes: [
      ...items.slice(0, 3).map((i: any) => `低い項目: ${i.name} ${i.score}点`),
      ...items.slice(-3).reverse().map((i: any) => `高い項目: ${i.name} ${i.score}点`),
    ],
    fitness: fit.result,
    shinGiTai: sgt,
  }));

  onStep?.('保存しています');
  const code = 'DEMO' + Date.now().toString(36).toUpperCase();
  await saveIntake(code, 'mental', kokoro, ai.comments.mental ? { mental: ai.comments.mental } : {});
  await saveIntake(code, 'fitness', fit.rec, ai.comments.fitness ? { fitness: ai.comments.fitness } : {});
  await createAnalysis(tech);
  await savePlayer({ name, age: band.age, gender: opt.sex, notes: 'デモで作ったサンプル選手です。' });
  return name;
}
