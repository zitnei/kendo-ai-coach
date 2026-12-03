import React, { useEffect, useState } from 'react';
import { ExternalLink, ScrollText, User, Award, GraduationCap } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import VideoThumbnail from '@/components/kendo/VideoThumbnail';
import SkeletonVideoPlayer from '@/components/kendo/SkeletonVideoPlayer';
import SlideDeckViewer from '@/components/kendo/SlideDeckViewer';
import { findKengoByTeaching } from '@/lib/kengoData';
import TeachingSource from '@/components/kendo/TeachingSource';
import { EIGHTDAN_FALLBACK, AJKF_CHANNEL } from '@/lib/referenceLinks';
import type { Analysis, Teaching, Frame } from '@/lib/types';
import type { ScienceRef } from '@/lib/kendoScience';

const TECH_LABEL: Record<string, string> = { men: '面', kote: '小手', do: '胴', tsuki: '突き' };

// 「8段」相当（8段・八段・範士）を表す段位表記か
const is8dan = (grade?: string) => /8\s*段|八段|範士/.test(grade || '');

// 分析結果の「左＝8段お手本 ／ 中＝古文書（剣豪の教え）／ 右＝自分」を並べた見比べセクション。
export default function AnalysisReferences({ analysis, teaching, scienceRef, videoUrl, skeleton, templateComparison, childMode }: {
  /** 小学生・中学生: 八段との一致度の数字を出さない */
  childMode?: boolean;
  analysis: Analysis;
  teaching?: Teaching | null;
  scienceRef?: ScienceRef | null;
  videoUrl: string | null;
  skeleton: Frame[] | null;
  templateComparison?: any;
}) {
  const compared = templateComparison && templateComparison.overall != null;
  const [ref8, setRef8] = useState<any>(null);
  const [scienceOpen, setScienceOpen] = useState(false);

  // 登録済みお手本（8段・同じ技を優先）を探す。取得失敗時は既定フォールバックを使う。
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list: any[] = await base44.entities.ReferenceVideo.list('-created_date', 500);
        const tech = analysis.technique_type;
        const pick =
          list.find((v) => is8dan(v.grade) && tech && v.technique_type === tech) ||
          list.find((v) => is8dan(v.grade)) ||
          null;
        if (!cancelled) setRef8(pick);
      } catch {
        if (!cancelled) setRef8(null);
      }
    })();
    return () => { cancelled = true; };
  }, [analysis]);

  const kengo = findKengoByTeaching(teaching);
  const techLabel = TECH_LABEL[analysis.technique_type as string] || '';

  // 左カラム: 登録お手本 > 既定フォールバック
  const eight = ref8
    ? {
        url: ref8.source_url || ref8.video_url,
        title: ref8.title || 'お手本',
        master: ref8.master_name || '',
        grade: ref8.grade || '8段',
        registered: true,
      }
    : { ...EIGHTDAN_FALLBACK, registered: false };

  // 剣道サイエンスの解説スライドを、ビューアで開けるよう画像一覧に組み立てる
  const scienceDeck = scienceRef ? {
    title: scienceRef.deckTitle,
    slides: Array.from({ length: scienceRef.slideCount }, (_, i) => `/slides/${scienceRef.deckSlug}/${String(i + 1).padStart(2, '0')}.jpg`),
  } : null;

  // 段位と先生の名前が重なるとき（「剣道新八段」「剣道新八段 中村孝則先生」）は名前だけ
  const eightSub = eight.master && eight.grade && eight.master.includes(eight.grade)
    ? eight.master
    : [eight.grade, eight.master].filter(Boolean).join('・');

  return (
    <section className="bg-white rounded-2xl border border-stone-100 p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 mb-4">
        <h3 className="font-bold text-stone-900">お手本と見比べる{techLabel && <span className="ml-1.5 text-sm font-medium text-stone-500">（{techLabel}）</span>}</h3>
        <p className="text-xs text-stone-400">八段の先生の動き・あなたの動き・剣豪の教え</p>
      </div>

      {/* 上の段: 八段のお手本 と あなたの動き を同じ形の枠で並べる */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <figure className="rounded-xl border border-stone-200 overflow-hidden flex flex-col">
          <div className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-brand-700 bg-brand-50/50 border-b border-stone-100">
            <Award className="h-3.5 w-3.5" /> 八段のお手本
          </div>
          {eight.url ? <VideoThumbnail url={eight.url} title={eight.title} /> : (
            <div className="w-full aspect-video bg-stone-100 flex items-center justify-center text-xs text-stone-400">動画がありません</div>
          )}
          <figcaption className="p-3 flex-1 flex flex-col gap-1">
            <p className="text-sm font-medium text-stone-800 leading-snug">{eightSub || eight.title}</p>
            {eightSub && eight.title && <p className="text-xs text-stone-500 leading-snug">{eight.title}</p>}
            <div className="mt-auto pt-2 flex flex-wrap items-center justify-between gap-2">
              {compared ? (
                childMode ? <span className="text-xs text-stone-600">先生の動きをまねしてみよう</span> : <span className="text-xs text-stone-600">骨格の一致度 <b className="text-base text-brand-700">{templateComparison.overall}</b><span className="text-[10px] text-stone-400">/100</span></span>
              ) : (
                <span className="text-[11px] text-stone-400">骨格の比較はまだありません</span>
              )}
              {eight.url && (
                <a href={eight.url} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline">
                  元の動画 <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            {compared && templateComparison.tips?.length ? (
              <ul className="pt-1 space-y-0.5">
                {templateComparison.tips.slice(0, 2).map((t: string, i: number) => (
                  <li key={i} className="text-[11px] text-stone-600 leading-snug">・{t}</li>
                ))}
              </ul>
            ) : null}
            {!eight.registered && (
              <p className="text-[10px] text-stone-400">
                お手本が未登録のため、<a href={AJKF_CHANNEL} target="_blank" rel="noopener noreferrer" className="hover:underline">全日本剣道連盟</a>の参考動画を表示しています
              </p>
            )}
          </figcaption>
        </figure>

        <figure className="rounded-xl border border-stone-200 overflow-hidden flex flex-col">
          <div className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5f6a3c] bg-[#f4f5ec] border-b border-stone-100">
            <User className="h-3.5 w-3.5" /> あなたの動き
          </div>
          {videoUrl ? (
            <SkeletonVideoPlayer videoUrl={videoUrl} label={skeleton ? '骨格表示' : undefined} skeletonData={skeleton} />
          ) : (
            <div className="w-full aspect-video bg-stone-100 flex items-center justify-center text-center text-xs text-stone-400 p-3">
              動画はこの端末に保存されていません
            </div>
          )}
          <figcaption className="p-3 flex-1 flex flex-col gap-1">
            <p className="text-sm font-medium text-stone-800 leading-snug line-clamp-2">{analysis.title || '選手動画'}</p>
            <p className="mt-auto pt-2 text-xs text-stone-600">総合スコア <b className="text-base text-stone-800">{analysis.total_score}</b><span className="text-[10px] text-stone-400">/100</span></p>
          </figcaption>
        </figure>
      </div>

      {/* 下の段: 教え（古文書・剣道サイエンス）を同じ形のカードで並べる */}
      {(teaching || scienceRef) && (
        <div className={`mt-4 grid grid-cols-1 gap-4 ${teaching && scienceRef ? 'md:grid-cols-2' : ''}`}>
          {teaching && (
            <blockquote className="rounded-xl bg-[#faf6ee] border border-[#ece2cc] border-l-4 border-l-[#b08a3e] p-4 flex flex-col gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#8a6a2a]">
                <ScrollText className="h-3.5 w-3.5" /> 剣豪の教え
                {kengo && <span className="font-normal text-stone-500">— {kengo.name}{kengo.epithet ? `（${kengo.epithet}）` : ''}</span>}
              </div>
              <TeachingSource teaching={teaching} tone="light" compact />
              <p className="font-heading text-base leading-relaxed text-stone-900">「{teaching.text}」</p>
              <p className="text-xs leading-relaxed text-stone-600">{teaching.modern}</p>
              <div className="mt-auto pt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-stone-400">
                <span>出典: {teaching.source}</span>
                {kengo?.links?.map((l: any, i: number) => (
                  <a key={i} href={l.url} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-[#8a6a2a] hover:underline">
                    {l.label} <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                ))}
              </div>
            </blockquote>
          )}
          {scienceRef && (
            <blockquote className="rounded-xl bg-brand-50/50 border border-brand-100 border-l-4 border-l-brand-500 p-4 flex flex-col gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-brand-700">
                <GraduationCap className="h-3.5 w-3.5" /> 剣道サイエンス
              </div>
              <p className="text-sm leading-relaxed text-stone-900">「{scienceRef.text}」</p>
              <p className="text-xs leading-relaxed text-stone-600">{scienceRef.modern}</p>
              <div className="mt-auto pt-1 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] text-stone-400">出典: {scienceRef.deckTitle}（{scienceRef.slideNum}/{scienceRef.slideCount}枚目）</span>
                <button onClick={() => setScienceOpen(true)} className="shrink-0 text-xs font-medium text-brand-700 hover:underline">
                  スライドを見る →
                </button>
              </div>
            </blockquote>
          )}
        </div>
      )}

      {scienceDeck && (
        <SlideDeckViewer
          deck={scienceOpen ? scienceDeck : null}
          initialIndex={(scienceRef?.slideNum || 1) - 1}
          onClose={() => setScienceOpen(false)}
        />
      )}
    </section>
  );
}
