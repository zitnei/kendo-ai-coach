// 1年分の分析から、八段の先生との近さが伸びたかを判断する。
//
// 「正確に」のため、たまたまの上下で「伸びた」と言わない:
//  - 打突1本ずつの近さを使う（分析1件の平均だけより数が多く、ばらつきが分かる）
//  - 最初の時期と最近の時期を比べ、差がばらつき（標準誤差）の2倍より大きいときだけ「伸びた」「下がった」と言う
//  - 打突が少ない（各時期20本未満）・分析が2件未満のときは判定しない
//  - 直す所（ずれ）は、出た割合が最初と最近で下がったかを、同じく2倍の目安で判定する
// カメラの向き・距離が毎回ちがうと数字も少し変わる。撮り方をそろえるほど正確になる。
import type { MasterComparison, IssueKey } from './masterCompare';
import { ISSUE_JP } from './masterCompare';

export interface GrowthPoint { date: string; overall: number; strikes: number; kamae: number | null; furikaburi: number | null; datotsu: number | null; zanshin: number | null }
export type Verdict = 'up' | 'down' | 'flat' | 'unknown';
export interface IssueTrend { key: IssueKey; title: string; before: number; after: number; verdict: Verdict }
export interface Growth {
  points: GrowthPoint[];
  verdict: Verdict;
  before: { mean: number; n: number; from: string; to: string } | null;
  after: { mean: number; n: number; from: string; to: string } | null;
  diff: number | null;
  issues: IssueTrend[];
  reason: string;
}

const DAY = 86400000;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const variance = (a: number[]) => { const m = mean(a); return a.length > 1 ? a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1) : 0; };

function parse(sd: unknown): any { if (!sd) return null; if (typeof sd === 'object') return sd; try { return JSON.parse(String(sd)); } catch { return null; } }

export function masterGrowth(analyses: any[], now = Date.now()): Growth {
  const rows = analyses
    .map((a) => ({ a, mc: parse(a.score_details)?.masterComparison as MasterComparison | undefined, t: new Date(a.performed_date || a.created_date || 0).getTime() }))
    .filter((r) => r.mc && r.mc.strikes?.length && Number.isFinite(r.t) && now - r.t <= 366 * DAY)
    .sort((x, y) => x.t - y.t);
  const points: GrowthPoint[] = rows.map(({ mc, t }) => ({
    date: new Date(t).toISOString().slice(0, 10), overall: mc!.overall ?? 0, strikes: mc!.strikes.length,
    kamae: mc!.phaseScores?.kamae ?? null, furikaburi: mc!.phaseScores?.furikaburi ?? null,
    datotsu: mc!.phaseScores?.datotsu ?? null, zanshin: mc!.phaseScores?.zanshin ?? null,
  }));
  const empty = { points, before: null, after: null, diff: null, issues: [] as IssueTrend[] };
  if (rows.length < 2) return { ...empty, verdict: 'unknown', reason: '八段の先生と比べた分析が2回以上たまると、伸びたかを判断します。' };

  // 最初の時期・最近の時期（分析の数で3つに分け、最初と最後。2〜3件なら最初の1件と最後の1件）
  const k = Math.max(1, Math.floor(rows.length / 3));
  const early = rows.slice(0, k), late = rows.slice(-k);
  const es = early.flatMap((r) => r.mc!.strikes.map((s) => s.score));
  const ls = late.flatMap((r) => r.mc!.strikes.map((s) => s.score));
  const span = (rs: typeof rows) => ({ from: new Date(rs[0].t).toISOString().slice(0, 10), to: new Date(rs[rs.length - 1].t).toISOString().slice(0, 10) });
  const before = { mean: Math.round(mean(es) * 10) / 10, n: es.length, ...span(early) };
  const after = { mean: Math.round(mean(ls) * 10) / 10, n: ls.length, ...span(late) };
  const diff = Math.round((mean(ls) - mean(es)) * 10) / 10;

  // 直す所: 出た割合（打突のうち何割で見られたか）の変化
  const rate = (rs: typeof rows, key: IssueKey) => {
    const all = rs.flatMap((r) => r.mc!.strikes);
    return all.length ? all.filter((s) => s.issues.some((i) => i.key === key)).length / all.length : 0;
  };
  const keys = new Set<IssueKey>();
  rows.forEach((r) => r.mc!.strikes.forEach((s) => s.issues.forEach((i) => keys.add(i.key))));
  const issues: IssueTrend[] = [...keys].map((key) => {
    const b = rate(early, key), a = rate(late, key);
    const p = (b * es.length + a * ls.length) / Math.max(1, es.length + ls.length);
    const se = Math.sqrt(Math.max(1e-9, p * (1 - p) * (1 / Math.max(1, es.length) + 1 / Math.max(1, ls.length))));
    const enough = es.length >= 20 && ls.length >= 20;
    const verdict: Verdict = !enough ? 'unknown' : a - b < -2 * se ? 'up' : a - b > 2 * se ? 'down' : 'flat';   // 割合が下がった＝よくなった
    return { key, title: ISSUE_JP[key].title, before: Math.round(b * 100), after: Math.round(a * 100), verdict };
  }).filter((x) => x.before >= 10 || x.after >= 10).sort((x, y) => Math.max(y.before, y.after) - Math.max(x.before, x.after));

  if (es.length < 20 || ls.length < 20) {
    return { points, before, after, diff, issues, verdict: 'unknown', reason: `打突の数が少ないため（最初 ${es.length}本・最近 ${ls.length}本。それぞれ20本以上で判断します）、まだ判断しません。` };
  }
  const se = Math.sqrt(variance(es) / es.length + variance(ls) / ls.length);
  const verdict: Verdict = diff > 2 * se ? 'up' : diff < -2 * se ? 'down' : 'flat';
  const reason = verdict === 'up'
    ? `最初の時期より、八段の先生との近さが ${diff} 点上がりました。打突の数（${es.length}本と${ls.length}本）から見て、たまたまではない差です。`
    : verdict === 'down'
      ? `最初の時期より ${Math.abs(diff)} 点下がりました。撮り方（向き・距離）が変わっていないかも確かめてください。`
      : `差は ${diff} 点で、打突ごとのばらつきの範囲です。はっきり伸びた・下がったとはまだ言えません。`;
  return { points, before, after, diff, issues, verdict, reason };
}
