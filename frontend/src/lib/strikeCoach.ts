// 試合ビューアの打突1回ごとに、「師匠（お手本）の動画」「骨格の比較」「古文書の教え」をそろえ、
// AIコメントに渡す事実を作る。画面は components/kendo/StrikeMasterCompare.tsx。
//
// 決まり:
//   ・お手本は、同じ技の八段（範士）を優先して選ぶ（無ければ同じ技 → 八段 → どれか）。
//   ・骨格は、その打突の 1.5 秒前〜0.5 秒後の、打った選手の分だけで比べる（相手の骨格は混ぜない）。
//   ・AIには名前を渡さない。数字はアプリが計算したものだけを渡す。
import { buildTemplate, compareToTemplate, listTemplates } from './poseTemplate';
import { TEACHINGS } from './kendoTeachings';
import { CAT_LABEL, CHANCE_LABEL, fmtTime, type StrikeEvent } from './matchEvents';
import type { Tech } from './matchAnalysis';
import type { Frame } from './types';

export const TECH_TYPE: Record<Tech, string> = { 面: 'men', 小手: 'kote', 胴: 'do' };

export interface ReferenceVideoRow {
  id: string;
  title?: string;
  video_url?: string;
  source_url?: string;
  master_name?: string;
  grade?: string;
  technique_type?: string;
  skeleton_data?: string;
}

const is8dan = (grade?: string) => /8\s*段|八段|範士/.test(grade || '');

/** その技のお手本を1本選ぶ。優先: 八段×同じ技 ＞ 同じ技 ＞ 八段 ＞ どれか */
export function pickReference(list: ReferenceVideoRow[], tech: Tech | null): ReferenceVideoRow | null {
  const usable = list.filter((v) => v.video_url || v.source_url);
  if (!usable.length) return null;
  const type = tech ? TECH_TYPE[tech] : null;
  const rank = (v: ReferenceVideoRow) => {
    const same = !!type && v.technique_type === type;
    const eight = is8dan(v.grade);
    return same && eight ? 0 : same ? 1 : eight ? 2 : 3;
  };
  return usable.slice().sort((a, b) => rank(a) - rank(b))[0];
}

/** お手本の「基準の型」。お手本動画の画面で作った型があればそれを、無ければ保存してある骨格から作る */
export function templateForReference(ref: ReferenceVideoRow | null): any | null {
  if (!ref) return null;
  const saved = listTemplates()[ref.id];
  if (saved) return saved;
  if (!ref.skeleton_data) return null;
  try {
    const frames = JSON.parse(ref.skeleton_data);
    return Array.isArray(frames) ? buildTemplate(frames, { master: ref.grade || '' }) : null;
  } catch {
    return null;
  }
}

/** 打突の前後（1.5秒前〜0.5秒後）の、打った選手の骨格だけを取り出す */
export function strikeWindow(frames: Frame[] | null, e: StrikeEvent, fps: number): Frame[] {
  if (!frames?.length) return [];
  const from = Math.max(0, e.frame - Math.round(1.5 * fps));
  const to = Math.min(frames.length - 1, e.frame + Math.round(0.5 * fps));
  const out: Frame[] = [];
  for (let i = from; i <= to; i++) {
    const f = frames[i] as any;
    const pose = Array.isArray(f?.poses) ? f.poses[e.player] : (e.player === 0 ? f : null);
    if (pose) out.push({ poses: [pose] } as any);
  }
  return out;
}

export interface StrikeComparison {
  overall: number | null;
  poses: { kamae: number | null; furikaburi: number | null; uchi: number | null };
  tips: string[];
  diffs: { pose: 'kamae' | 'furikaburi' | 'uchi'; j: string; d: number }[];
}

/** 打突1回をお手本の型と比べる。骨格が足りないときは null */
export function compareStrike(frames: Frame[] | null, e: StrikeEvent, fps: number, template: any): StrikeComparison | null {
  if (!template) return null;
  const win = strikeWindow(frames, e, fps);
  if (win.length < 5) return null;
  const c = compareToTemplate(win, template);
  return c && c.overall != null ? (c as StrikeComparison) : null;
}

/** いちばん違いが大きいところ（構え・足・振りかぶり・打ち）に合う古文書の教えを選ぶ */
export function pickTeachingForStrike(cmp: StrikeComparison | null, seed: string) {
  const top = cmp?.diffs?.[0];
  const keyword = !top ? '打突'
    : top.pose === 'kamae' ? '構え'
    : /Knee/.test(top.j) ? '足さばき'
    : top.pose === 'furikaburi' ? '可動域'
    : '打突';
  const cand = TEACHINGS.filter((t) => t.cats.includes('gi') && t.keywords.includes(keyword));
  const pool = cand.length ? cand : TEACHINGS.filter((t) => t.keywords.includes('打突'));
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return { teaching: pool[Math.abs(h) % pool.length], focus: keyword };
}

const TECH_JP: Record<string, string> = { men: '面', kote: '小手', do: '胴', tsuki: '突き' };
const NOT_IN_SCOPE = '未入力（この打突1回だけを見るコメントのため）';

/** AIコメントに渡す事実。サーバーの作り話の検査は、ここに出てくる数字だけを通す */
export function strikeFacts(
  e: StrikeEvent, cmp: StrikeComparison | null, ref: ReferenceVideoRow | null,
  teaching: { text: string; source: string; modern: string } | null,
) {
  const tech: Record<string, unknown> = {
    見ているもの: '試合動画の打突1回（AIの見立て。まだ練習中のAIなので、技や部位はまちがっていることがある）',
    打突の時刻: fmtTime(e.t),
    技の見立て: e.name,
    技の分類: CAT_LABEL[e.cat],
    好機の見立て: e.chance ? (CHANCE_LABEL[e.chance] || e.chance) : '分からない',
    打った後に止まったか: e.checks.stop === 'ok' ? '止まった（残心の目安あり）' : e.checks.stop === 'no' ? '止まっていない' : '分からない',
    お手本: ref ? { 段位: ref.grade || '不明', 技: TECH_JP[ref.technique_type || ''] || '不明' } : '登録されていない',
    お手本との骨格の比較: cmp
      ? {
          一致度_100点満点: cmp.overall,
          構え: cmp.poses.kamae, 振りかぶり: cmp.poses.furikaburi, 打突: cmp.poses.uchi,
          違いが大きいところ: cmp.tips,
        }
      : 'お手本の骨格が無い、またはこの場面の骨格が足りないので比べていない',
    古文書の教え: teaching ? { 出典: teaching.source, 原文: teaching.text, いまの言葉で: teaching.modern } : 'なし',
    書いてほしいこと: 'この打突1回について、お手本との違いを古文書の教えと結びつけ、次の稽古で意識することを1つだけ書く',
  };
  return { 心: NOT_IN_SCOPE, 技: tech, 体: NOT_IN_SCOPE };
}

/** AIが使えないときに出す、アプリの決まった文章 */
export function fixedStrikeComment(cmp: StrikeComparison | null, teaching: { text: string; modern: string } | null): string {
  const head = cmp?.tips?.[0] ? `お手本と比べると、${cmp.tips[0]}。` : 'この場面はお手本と骨格で比べられませんでした。';
  const tail = teaching ? `古文書には「${teaching.text}」とあります。${teaching.modern}` : '';
  return head + tail;
}
