// 試合ビューアで打突を開いたときに出す「師匠・古文書と比べる」欄。
// 師匠（お手本）の動画・その打突とお手本の骨格の比較・古文書の教えを並べ、
// 「AIコメントを出す」を押したときだけ、この3つを材料にAIが書く（毎回は呼ばない）。
import React, { useEffect, useMemo, useState } from 'react';
import { Award, ExternalLink, Loader2, ScrollText, Sparkles } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import VideoThumbnail from '@/components/kendo/VideoThumbnail';
import TeachingSource from '@/components/kendo/TeachingSource';
import { EIGHTDAN_FALLBACK } from '@/lib/referenceLinks';
import { fetchAiCommentsCached } from '@/lib/aiComment';
import {
  compareStrike, fixedStrikeComment, pickReference, pickTeachingForStrike, strikeFacts, templateForReference,
  type ReferenceVideoRow,
} from '@/lib/strikeCoach';
import type { StrikeEvent } from '@/lib/matchEvents';
import type { Frame } from '@/lib/types';

const POSE_JP = { kamae: '構え', furikaburi: '振りかぶり', uchi: '打突' } as const;
// 古文書を選んだ理由（いちばん違いが大きかったところ）
const REASON: Record<string, string> = {
  構え: '打つ前の構えが、お手本といちばん違ったため',
  足さばき: '足（膝）の使い方が、お手本といちばん違ったため',
  可動域: '振りかぶりが、お手本といちばん違ったため',
  打突: '打った瞬間の形が、お手本といちばん違ったため',
};

// お手本の一覧は画面を開いている間に1回だけ取る（打突を開くたびに取らない）
let refsPromise: Promise<ReferenceVideoRow[]> | null = null;
function loadReferences(): Promise<ReferenceVideoRow[]> {
  if (!refsPromise) {
    refsPromise = base44.entities.ReferenceVideo.list('-created_date', 500)
      .then((l: any[]) => (Array.isArray(l) ? l : []))
      .catch(() => { refsPromise = null; return []; });
  }
  return refsPromise;
}

export default function StrikeMasterCompare({ analysisId, event, frames, fps }: {
  analysisId: string; event: StrikeEvent; frames: Frame[] | null; fps: number;
}) {
  const [refs, setRefs] = useState<ReferenceVideoRow[] | null>(null);
  const [ai, setAi] = useState<{ state: 'idle' | 'loading' | 'done'; text?: string; byAi?: boolean }>({ state: 'idle' });

  useEffect(() => { let alive = true; loadReferences().then((l) => alive && setRefs(l)); return () => { alive = false; }; }, []);
  useEffect(() => { setAi({ state: 'idle' }); }, [event.id]);

  const ref = useMemo(() => (refs ? pickReference(refs, event.tech) : null), [refs, event.tech]);
  const cmp = useMemo(() => compareStrike(frames, event, fps, templateForReference(ref)), [frames, event, fps, ref]);
  const { teaching, focus } = useMemo(() => pickTeachingForStrike(cmp, `${analysisId}:${event.id}`), [cmp, analysisId, event.id]);

  const askAi = async () => {
    setAi({ state: 'loading' });
    const facts = strikeFacts(event, cmp, ref, teaching);
    const res = await fetchAiCommentsCached(`strike:${analysisId}:${event.id}`, facts);
    // 決まった1文（by=fixed）はAIが書いたものではないので使わない
    const text = res.ok && res.by?.technique !== 'fixed' ? res.comments.technique : undefined;
    setAi({ state: 'done', text: text || fixedStrikeComment(cmp, teaching), byAi: !!text });
  };

  const url = ref ? (ref.source_url || ref.video_url || '') : EIGHTDAN_FALLBACK.url;
  const title = ref ? (ref.title || 'お手本') : EIGHTDAN_FALLBACK.title;
  const who = ref ? [ref.grade, ref.master_name].filter(Boolean).join('・') : `${EIGHTDAN_FALLBACK.grade}・${EIGHTDAN_FALLBACK.master}`;

  return (
    <div className="space-y-2 rounded-lg border border-brand-100 bg-brand-50/50 p-2">
      <p className="font-semibold text-stone-700">師匠・古文書と比べる</p>

      {/* 師匠（お手本） */}
      <div className="space-y-1">
        <p className="flex items-center gap-1 font-semibold text-brand-700"><Award className="h-3 w-3" />師匠（お手本）{event.tech ? `・${event.tech}` : ''}</p>
        {refs === null ? <p className="text-stone-400">お手本を探しています…</p> : (
          <>
            {url && <VideoThumbnail url={url} title={title} />}
            <p className="text-stone-700">{title}{who ? `（${who}）` : ''}</p>
            {url && <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-brand-600 hover:underline">動画を開く<ExternalLink className="h-3 w-3" /></a>}
            {!ref && <p className="text-stone-400">お手本動画が登録されていないので、公式の参考動画を出しています。</p>}
          </>
        )}
      </div>

      {/* 骨格の比較 */}
      <div className="rounded-md bg-white p-1.5">
        {cmp ? (
          <>
            <p className="text-stone-700">骨格のお手本との近さ <b className="text-sm text-brand-700">{cmp.overall}</b>/100
              <span className="text-stone-500">（{(Object.keys(POSE_JP) as (keyof typeof POSE_JP)[]).map((k) => `${POSE_JP[k]} ${cmp.poses[k] ?? '—'}`).join('・')}）</span>
            </p>
            {cmp.tips.slice(0, 2).map((t, i) => <p key={i} className="text-stone-600">▸ {t}</p>)}
          </>
        ) : (
          <p className="text-stone-400">
            {ref ? 'この場面は骨格が足りないか、お手本の骨格がまだ無いので、骨格では比べていません。' : 'お手本動画の骨格が無いので、骨格では比べていません。'}
          </p>
        )}
      </div>

      {/* 古文書 */}
      {teaching && (
        <div className="rounded-md bg-[#14233b] p-2 text-[#ece3d0]">
          <p className="mb-1 flex items-center gap-1 text-[10px] tracking-wider text-[#e9c87a]"><ScrollText className="h-3 w-3" />古文書の教え</p>
          <TeachingSource teaching={teaching} reason={cmp ? REASON[focus] : '打突についての教えとして（骨格では比べられなかったため）'} />
          <p className="mt-1.5 font-heading text-sm text-white">「{teaching.text}」</p>
          <p className="text-[#c2cad8]">{teaching.modern}</p>
        </div>
      )}

      {/* AIコメント */}
      {ai.state === 'idle' && (
        <button onClick={askAi} className="flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white">
          <Sparkles className="h-3.5 w-3.5" />この打突のAIコメントを出す
        </button>
      )}
      {ai.state === 'loading' && <p className="flex items-center gap-1 text-stone-500"><Loader2 className="h-3.5 w-3.5 animate-spin" />AIが書いています（10〜30秒）…</p>}
      {ai.state === 'done' && (
        <div className="rounded-md bg-white p-2">
          <p className="mb-0.5 font-semibold text-brand-700">{ai.byAi ? 'AIコーチ（この打突）' : 'コメント（AIが使えなかったので、アプリの決まった文章です）'}</p>
          <p className="text-stone-700">{ai.text}</p>
          {ai.byAi && <p className="mt-1 text-[10px] text-stone-400">AIが書いています。技や部位はAIの見立てなので、まちがっていることがあります。</p>}
        </div>
      )}
    </div>
  );
}
