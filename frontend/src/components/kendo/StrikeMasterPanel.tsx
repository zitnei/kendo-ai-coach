import React, { useEffect, useState } from 'react';
import { Award, Loader2, ScrollText } from 'lucide-react';
import { strikeForm, compareStrike, PHASE_JP, ISSUE_JP, type StrikeResult } from '@/lib/masterCompare';
import { loadMasterTemplate } from '@/lib/masterTemplate';
import { TEACHINGS } from '@/lib/kendoTeachings';
import { SCIENCE_REFS } from '@/lib/kendoScience';
import type { Frame } from '@/lib/types';
import type { Tech } from '@/lib/matchAnalysis';
import { useChildView, closeMark } from '@/lib/childView';

// 試合ビューアーで押した技（打突）1本を、八段の先生の打突・古文書・スライド資料に照らして見せる。
// AIは使わない（有料のため。AIコメントは分析ごとに1回だけ、分析結果の技の欄で書く）。
export default function StrikeMasterPanel({ frames, player, frame, t, tech }: {
  frames: Frame[]; player: 0 | 1; frame: number; t: number; tech: Tech | null;
}) {
  const [res, setRes] = useState<StrikeResult | null | 'none'>(null);
  const { noNumbers } = useChildView();

  useEffect(() => {
    let off = false;
    loadMasterTemplate().then((tpl) => {
      if (off) return;
      const st = tpl && ((tech && tpl.byTech[tech]) || tpl.byTech.all);
      const form = st ? strikeForm(frames, player, frame) : null;
      setRes(st && form ? compareStrike(form, st, t, tech) : 'none');
    });
    return () => { off = true; };
  }, [frames, player, frame, t, tech]);

  if (res === null) return <p className="text-[11px] text-stone-400 flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" />八段の先生と比べています…</p>;
  if (res === 'none') return <p className="text-[11px] text-stone-400">この打突は骨格が足りず、八段の先生と比べられませんでした。</p>;

  const top = res.issues[0];
  // 古文書は必ず1つ添える。ずれがあればそれに合う教え、ずれ始めた区切りだけ分かればその区切りの教え、どちらも無ければ稽古を続ける教え
  const PHASE_TEACHING: Record<string, string> = { kamae: 'kamae-nashi', furikaburi: 'tachi-no-michi', datotsu: 'ittosai-kiriotoshi', zanshin: 'ashi-zukai' };
  const tid = top ? ISSUE_JP[top.key].teaching : res.driftPhase ? PHASE_TEACHING[res.driftPhase] : 'sen-nichi';
  const teaching = TEACHINGS.find((x) => x.id === tid) || null;
  const sc = top ? SCIENCE_REFS.find((r) => r.deckSlug === ISSUE_JP[top.key].science[0] && r.slideNum === ISSUE_JP[top.key].science[1]) : null;

  return (
    <div className="space-y-1.5 rounded-lg bg-brand-50/60 border border-brand-100 p-2">
      <p className="flex items-center gap-1 font-semibold text-brand-800"><Award className="h-3.5 w-3.5" />八段の先生と比べると: {noNumbers ? closeMark(res.score).word : `近さ ${res.score}/100`}</p>
      <p>{res.driftPhase ? `${PHASE_JP[res.driftPhase]}（${res.driftAt! < 0 ? `打つ${Math.abs(res.driftAt!)}秒前` : res.driftAt! > 0 ? `打って${res.driftAt}秒後` : '打つ瞬間'}）からずれ始めました。` : '先生との大きなずれはありません。'}</p>
      {top && <p><b className="text-stone-800">{ISSUE_JP[top.key].title}</b> — {ISSUE_JP[top.key].advice}</p>}
      {teaching && <p className="flex gap-1 text-[#8a6a2a]"><ScrollText className="mt-0.5 h-3 w-3 shrink-0" />「{teaching.text}」（{teaching.source}）</p>}
      {sc && <p className="text-stone-500">図解: {sc.deckTitle}（{sc.slideNum}枚目）「{sc.text}」</p>}
    </div>
  );
}
