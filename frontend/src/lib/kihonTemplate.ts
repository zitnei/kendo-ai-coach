// 「木刀による剣道基本技稽古法」（基本1〜9）のお手本と、自分の打突を1本ずつ比べる。
//
// お手本は、横から撮った演武の「技と動き」だけを数字にしたもの（人物の画像・顔・名前は入っていない）。
// 数字は backend/tools/blender/extract_kihon_motion.py で作り、src/data/kihonTemplate.json に置く。
// 同じ動きを顔のない人形に入れた3Dの見本が public/kihon/ にある（backend/tools/blender/ で作る）。
//
// 【使いどころ】木刀・竹刀で基本技を稽古した動画。大きく振りかぶって、すり足で打つ形のお手本なので、
// 試合の打突（小さく速い打ち・踏み込み足）と比べると、振りかぶりと足は大きくずれて出る。それは間違いではない。
import type { Frame } from './types';
import { compareStrike, playerStrikeForms, ISSUE_JP, LEN, type Form, type FormStats, type IssueKey, type StrikeResult } from './masterCompare';
import type { Tech } from './matchAnalysis';

export type KihonPart = 'men' | 'kote' | 'dou' | 'tsuki';
export interface KihonStrike {
  id: string;            // kihon1_men など
  kihon: string;         // kihon1 〜 kihon9（見本の動画の名前でもある）
  name: string;          // 基本1 一本打ちの技（正面・小手・胴・突き）
  part: KihonPart;
  partJp: string;        // 面・小手・胴・突き
  sec: number;           // 見本の動画の中で、打った瞬間の秒
  form: Form;            // 打つ前1.0秒〜後0.8秒の形の流れ（masterCompare の strikeForm と同じ量）
  metrics?: {            // お手本の3Dで測った数字（build_kihon.py が書く）
    tip_peak_mps: number;  // 打つまでの剣先のいちばん速い速さ（m/秒）
    move_sec: number;      // 剣先が動き出してから打つまでの時間（秒）
    maai_m: number;        // 動き出したときの、二人の前足の間（m）
  };
}
export interface KihonTemplate { version: 1; source: string; strikes: KihonStrike[] }

let cache: Promise<KihonTemplate | null> | null = null;
export function loadKihonTemplate(): Promise<KihonTemplate | null> {
  if (!cache) {
    cache = import('@/data/kihonTemplate.json')
      .then((m: any) => (m.default || m) as KihonTemplate)
      .catch(() => null);
  }
  return cache;
}

/** 見本の動画（3Dの人形）の場所 */
export const kihonVideoUrl = (k: Pick<KihonStrike, 'kihon'>) => `/kihon/${k.kihon}.mp4`;

/** お手本は1本だけなので、ばらつきは 0（比べるときは masterCompare の下限の幅が使われる） */
export function kihonStats(k: KihonStrike): FormStats {
  return { mean: k.form, std: k.form.map((row) => row.map((v) => (v == null ? null : 0))), n: 1 };
}

const TECH_OF: Record<KihonPart, Tech | null> = { men: '面', kote: '小手', dou: '胴', tsuki: null };

export interface KihonComparison {
  version: 1;
  reference: { id: string; name: string; partJp: string };
  strikes: StrikeResult[];           // 自分の打突ごとの結果（近い順ではなく、時刻の順）
  overall: number | null;            // お手本との近さ（0〜100）
  best: StrikeResult | null;         // いちばんお手本に近かった1本
  issues: { key: IssueKey; title: string; advice: string; count: number }[];   // 多かった直し所（多い順）
  skippedOtherTech: number;          // 部位が違うと分かったので比べなかった打突の数
}

/** 自分（self）の打突を、選んだ基本技のお手本と1本ずつ比べる。部位がはっきり違う打突は比べない */
export function compareWithKihonStrike(frames: Frame[], self: number, ref: KihonStrike): KihonComparison | null {
  if (!ref.form || ref.form.length !== LEN) return null;
  const mine = playerStrikeForms(frames, self);
  if (!mine.length) return null;
  const st = kihonStats(ref);
  const want = TECH_OF[ref.part];
  const results: StrikeResult[] = [];
  let skipped = 0;
  for (const s of mine) {
    if (want && s.tech && s.tech !== want) { skipped += 1; continue; }
    results.push(compareStrike(s.form, st, s.t, s.tech));
  }
  if (!results.length) return null;
  const count: Partial<Record<IssueKey, number>> = {};
  for (const r of results) for (const i of r.issues) count[i.key] = (count[i.key] || 0) + 1;
  const issues = (Object.keys(count) as IssueKey[])
    .sort((a, b) => count[b]! - count[a]!)
    .map((key) => ({ key, title: ISSUE_JP[key].title, advice: ISSUE_JP[key].advice, count: count[key]! }));
  const best = results.reduce((a, b) => (b.score > a.score ? b : a));
  return {
    version: 1,
    reference: { id: ref.id, name: ref.name, partJp: ref.partJp },
    strikes: results,
    overall: Math.round(results.reduce((a, r) => a + r.score, 0) / results.length),
    best,
    issues,
    skippedOtherTech: skipped,
  };
}

export async function compareWithKihon(frames: Frame[], self: 0 | 1, id: string): Promise<KihonComparison | null> {
  const tpl = await loadKihonTemplate();
  const ref = tpl?.strikes.find((s) => s.id === id);
  return ref ? compareWithKihonStrike(frames, self, ref) : null;
}
