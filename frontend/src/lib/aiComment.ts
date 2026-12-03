// AIコーチのコメントをサーバーに作ってもらう。
//
// 大事な決まり（指導者に間違ったことを見せないため）:
//   ・点数や平均の計算は、これまでどおりアプリ側で行う。AIには計算させない。
//   ・AIには、計算し終わった「事実」だけを渡す。
//   ・サーバー側で、事実に無い数字や、渡していない話（順位・大会・けがの断定など）が
//     入った文章は捨てられる。ここに届くのは検査を通った文章だけ。
//   ・AIが使えない・失敗した・文章が捨てられた場合は、これまでどおり
//     アプリの決まった文章（coachAssessment.ts）を出す。画面は必ず埋まる。
import { groupMental12, type Mental12Item } from './matchAnalysis';
import { ITEM_DEFS, formatRecord, type FitnessResult } from './fitnessTest';
import { BAND_TEXT, GRADE_LABEL, compareToNational, surveyGradeForAge } from './fitnessAverage';
import type { ShinGiTai } from './coachAssessment';
import { kokoro52Facts, type Kokoro52Answer } from './kokoro52';
import { ageBandOf, isChildBand, toneFor, CHILD_EIGHT_DAN_NOTE } from './ageProfile';
import { furiganaOn } from './furigana';

// AIコメントはVPS（常時起動のサーバー）が作る。APIキーはそこにだけ置く。
const COMMENT_BACKEND: string =
  import.meta.env.VITE_COMMENT_BACKEND || import.meta.env.VITE_POSE_BACKEND || 'https://133-18-141-81.sslip.io';

const TIMEOUT_MS = 30000;
// n8n は4つを順に書く（ふつう6〜10秒。AIの切り替えが起きると長くなる）

export type CommentKey = 'mental' | 'technique' | 'fitness' | 'overall';

export interface AiCommentResult {
  ok: boolean;
  comments: Partial<Record<CommentKey, string>>;
  /** 誰が書いたか。'fixed' は未入力のときの決まった1文（AIは書いていない） */
  by?: Partial<Record<CommentKey, 'ai' | 'fixed'>>;
  /** 使わなかった文章とその理由。画面には出さないが、原因を追うために残す */
  rejected: Partial<Record<CommentKey, string>>;
  error: string | null;
  seconds?: number;
  /** どの道で作ったか（n8n の流れ / サーバーの1回まとめ / この端末に保存したもの） */
  via?: 'n8n' | 'server' | 'cache';
}

const EMPTY: AiCommentResult = { ok: false, comments: {}, rejected: {}, error: null };
const KEYS: CommentKey[] = ['mental', 'technique', 'fitness', 'overall'];

/** null や空の項目を落とす（n8n は書けなかった分野を null で返す） */
function compact<T>(obj: unknown): Partial<Record<CommentKey, T>> {
  const out: Partial<Record<CommentKey, T>> = {};
  if (!obj || typeof obj !== 'object') return out;
  for (const k of KEYS) {
    const v = (obj as Record<string, unknown>)[k];
    if (v != null && v !== '') out[k] = v as T;
  }
  return out;
}

// ---- AIに渡す「事実」を組み立てる ---------------------------------------------

export interface FactsInput {
  name?: string;
  /** 心の自己チェック（52問・6領域）。あれば心の事実はこちらを使う */
  kokoro52?: Kokoro52Answer | null;
  age?: number | null;
  mental12?: Mental12Item[] | null;
  mentalMethod?: 'dipca52' | 'simple12';
  giScore?: number | null;
  giNotes?: string[];
  /** 技の詳しい事実（八段のお手本との比較・古文書・試合分析）。lib/techniqueFacts.ts で作る */
  giDetail?: Record<string, unknown> | null;
  fitness?: FitnessResult | null;
  shinGiTai?: ShinGiTai | null;
}

/** 心（心理的競技能力診断検査）の事実。答えた項目だけを使う */
function mentalFacts(input: FactsInput) {
  const answered = (input.mental12 || []).filter((i) => i.source === 'input' && i.score != null);
  if (!answered.length) return '未入力';
  const factors = groupMental12(answered)
    .filter((f) => f.score != null)
    .map((f) => ({ 因子: f.factor, 点: f.score, 答えた項目数: f.answered }));
  const items = answered.map((i) => ({ 項目: i.label, 点: i.score }));
  const sortedF = [...factors].sort((a, b) => (b.点 as number) - (a.点 as number));
  const sortedI = [...items].sort((a, b) => (b.点 as number) - (a.点 as number));
  return {
    検査: input.mentalMethod === 'dipca52' ? '心理的競技能力診断検査（52問）' : 'メンタルチェック（12問の簡易版）',
    満点: 100,
    因子: factors,
    項目: items,
    いちばん高い因子: sortedF[0],
    いちばん低い因子: sortedF[sortedF.length - 1],
    いちばん高い項目: sortedI[0],
    いちばん低い項目: sortedI[sortedI.length - 1],
  };
}

/** 体（新体力テスト）の事実。全国平均と比べられる年齢なら比較も入れる */
function fitnessFacts(f: FitnessResult | null | undefined) {
  if (!f) return '未入力';
  const grade = surveyGradeForAge(f.age);
  const sexLabel = f.sex === 'male' ? '男子' : '女子';
  const items = f.items.map((i) => {
    const cmp = grade && i.record != null
      ? compareToNational(grade, f.sex, i.key, i.record, ITEM_DEFS[i.key].lowerIsBetter)
      : null;
    return {
      項目: i.label,
      記録: i.record != null ? formatRecord(i.key, i.record) : '未入力',
      得点: i.score,
      // 「平均くらい」の項目には平均の数字を渡さない。渡すとAIが記録と見比べて
      // 「上回る」「速い」と自分で判定してしまい、画面の判定（平均くらい）と食い違うため
      ...(cmp ? (cmp.band === 'around'
        ? { 平均と比べて: BAND_TEXT[cmp.band] }
        : { 全国平均: formatRecord(i.key, cmp.stat.mean), 平均と比べて: BAND_TEXT[cmp.band] }) : {}),
    };
  });
  const totalCmp = grade && f.complete ? compareToNational(grade, f.sex, 'total', f.total) : null;
  return {
    検査: `文部科学省 新体力テスト（${f.bandLabel}）`,
    年齢: f.age,
    性別: sexLabel,
    合計点: f.total,
    満点: f.maxTotal,
    総合評価: f.grade ?? '未確定（未入力の項目があるため）',
    総合評価の意味: 'A〜Eの5段階で、Aがいちばん高い',
    体力年齢: f.fitnessAge ?? null,
    項目: items,
    未入力の項目: f.missing.length ? f.missing : null,
    ...(totalCmp ? {
      全国平均との比較: {
        学年: GRADE_LABEL[grade!],
        全国平均の合計点: totalCmp.stat.mean,
        比べて: BAND_TEXT[totalCmp.band],
        およその上位パーセント: Math.round(totalCmp.topPercent),
        出典: 'スポーツ庁 全国体力・運動能力、運動習慣等調査',
      },
    } : { 全国平均との比較: 'この年齢は調査の対象（小学5年・中学2年）ではないので比較しない' }),
  };
}

export function buildFacts(input: FactsInput) {
  const sgt = input.shinGiTai;
  // 年代に合わせた書き方（lib/ageProfile.ts）。年がわからなければ、これまでどおり
  const band = ageBandOf(input.age ?? input.fitness?.age);
  const tone = toneFor(band, furiganaOn());
  // 子どもには八段との比較の数字を渡さない（かけ離れていて、やる気を下げるため）
  let giDetail: Record<string, any> = input.giDetail || {};
  if (isChildBand(band) && '八段のお手本との比較' in giDetail) {
    giDetail = { ...giDetail, 八段のお手本との比較: CHILD_EIGHT_DAN_NOTE };
  }
  // 打突を1本ずつ比べた結果も、子どもには近さの数字を渡さない（直す所・直し方だけ）
  const mcKey = '八段の先生と打突を1本ずつ比べた結果';
  if (isChildBand(band) && giDetail[mcKey] && typeof giDetail[mcKey] === 'object') {
    const { 先生との近さ: _a, 満点: _b, 区切りごとの近さ: _c, ...rest } = giDetail[mcKey];
    giDetail = { ...giDetail, [mcKey]: { ...rest, 子どもへの書き方: CHILD_EIGHT_DAN_NOTE } };
  }
  return {
    ...(tone ? { 書き方の指示: tone } : {}),
    // 選手の名前は送らない（外部のAIに個人を特定できる情報を渡さないため）
    心: input.kokoro52 ? kokoro52Facts(input.kokoro52) : mentalFacts(input),
    技: input.giScore == null ? '未入力（骨格分析の点数なし）' : {
      骨格分析の点: Math.round(input.giScore),
      満点: 100,
      気づいた点: (input.giNotes || []).slice(0, 6),
      ...giDetail,
    },
    体: fitnessFacts(input.fitness),
    総合: sgt ? {
      点: sgt.total,
      内訳: sgt.categories.map((c) => ({ 分野: c.kanji, 点: c.score, 出どころ: c.basis })),
      未入力の分野: sgt.missing.length ? sgt.missing : null,
    } : null,
  };
}

// ---- サーバーに聞く -----------------------------------------------------------

async function postJson(url: string, facts: unknown, timeoutMs: number): Promise<{ data?: any; error?: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ facts }),
      signal: ctrl.signal,
    });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    return { data: await res.json() };
  } catch (e: unknown) {
    const aborted = e instanceof DOMException && e.name === 'AbortError';
    return { error: aborted ? '時間切れ' : 'つながらない' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * AIコメントを作ってもらう。失敗しても例外を投げない。
 * 有料のAIなので、分析1件につきAIを1回だけ呼ぶ（サーバーの1回まとめ /comment で、心・技・体・総合を一度に書く）。
 * 同じ分析（同じ事実）なら、どの端末から開いてもサーバーが保存した文章を返し、AIは呼ばない。
 * 失敗したら ok=false。画面はアプリの決まった文章を出す（もう一度AIを呼び直すことはしない）。
 * サーバー側で作り話の検査を必ず通る。
 */
export async function fetchAiComments(facts: unknown): Promise<AiCommentResult> {
  if (!COMMENT_BACKEND) return { ...EMPTY, error: 'AIコメントのサーバーが設定されていません' };
  const one = await postJson(`${COMMENT_BACKEND}/comment`, facts, TIMEOUT_MS);
  if (one.error) {
    return { ...EMPTY, error: `AIコメントを取得できませんでした（${one.error}）` };
  }
  return {
    ok: !!one.data?.ok,
    comments: compact<string>(one.data?.comments),
    rejected: compact<string>(one.data?.rejected),
    error: one.data?.error ?? null,
    seconds: one.data?.seconds,
    via: 'server',
  };
}

// ---- 一度作った文章はこの端末に保存して使い回す ---------------------------------
// 同じ結果を開くたびにAIを呼ぶと、回数の上限にすぐ当たるため。
// 事実（点数や記録）が変わったときだけ、作り直す。

const CACHE_KEY = 'kendo_ai_comments';
const CACHE_MAX = 50;

function factsHash(facts: unknown): string {
  const s = JSON.stringify(facts);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}.${s.length}`;
}

type CacheRow = { hash: string; at: number; comments: AiCommentResult['comments']; by?: AiCommentResult['by'] };

function readCache(): Record<string, CacheRow> {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); } catch { return {}; }
}

function writeCache(all: Record<string, CacheRow>) {
  // 増えすぎないよう、古いものから捨てる
  const keys = Object.keys(all).sort((a, b) => all[b].at - all[a].at).slice(0, CACHE_MAX);
  const trimmed: Record<string, CacheRow> = {};
  for (const k of keys) trimmed[k] = all[k];
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(trimmed)); } catch { /* 容量オーバーは無視 */ }
}

/**
 * 分析ごとに1回だけAIに聞く。2回目からは保存した文章を返す（AIは呼ばない）。
 * @param id 分析のID
 */
export async function fetchAiCommentsCached(id: string, facts: unknown): Promise<AiCommentResult> {
  const hash = factsHash(facts);
  const all = readCache();
  const hit = all[id];
  if (hit && hit.hash === hash && Object.keys(hit.comments || {}).length) {
    return { ok: true, comments: hit.comments, by: hit.by, rejected: {}, error: null, via: 'cache' };
  }
  const res = await fetchAiComments(facts);
  // 保存するのは4つそろったときだけ。欠けていれば（上限や検査で落ちた等）、次に開いたときに作り直す
  if (res.ok && KEYS.every((k) => res.comments[k])) {
    all[id] = { hash, at: Date.now(), comments: res.comments, by: res.by };
    writeCache(all);
  }
  return res;
}

/** 画面用: AIの文章があればそれを、なければアプリの決まった文章を返す */
export function pickComment(ai: AiCommentResult | null, key: CommentKey, fallback: string | null) {
  const text = ai?.comments?.[key];
  // 未入力のときの決まった1文は、AIが書いたものではないので「AIが書いています」と出さない
  if (text) return { text, byAi: ai?.by?.[key] !== 'fixed' };
  return { text: fallback, byAi: false };
}
