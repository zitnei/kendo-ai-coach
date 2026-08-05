import React, { useEffect, useState } from 'react';
import { ExternalLink, ScrollText, User, Award, Info, GraduationCap } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import VideoThumbnail from '@/components/kendo/VideoThumbnail';
import SkeletonVideoPlayer from '@/components/kendo/SkeletonVideoPlayer';
import SlideDeckViewer from '@/components/kendo/SlideDeckViewer';
import { findKengoByTeaching } from '@/lib/kengoData';
import { EIGHTDAN_FALLBACK, AJKF_CHANNEL } from '@/lib/referenceLinks';
import type { Analysis, Teaching, Frame } from '@/lib/types';
import type { ScienceRef } from '@/lib/kendoScience';

const TECH_LABEL: Record<string, string> = { men: '面', kote: '小手', do: '胴', tsuki: '突き' };

// 「8段」相当（8段・八段・範士）を表す段位表記か
const is8dan = (grade?: string) => /8\s*段|八段|範士/.test(grade || '');

// 分析結果の「左＝8段お手本 ／ 中＝古文書（剣豪の教え）／ 右＝自分」を並べた見比べセクション。
export default function AnalysisReferences({ analysis, teaching, scienceRef, videoUrl, skeleton, templateComparison }: {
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

  return (
    <section className="bg-white rounded-2xl border border-stone-100 p-4 sm:p-6">
      <h3 className="font-bold text-stone-900 mb-1">お手本・古文書と見比べる</h3>
      <p className="text-xs text-stone-400 mb-3">
        左：8段のお手本 ／ 中：古文書（剣豪の教え）／ 右：あなたの動き{techLabel && `（${techLabel}）`}
      </p>
      <div className="mb-4 text-[11px] text-stone-600 bg-brand-50/60 border border-brand-100 rounded-lg p-2.5 flex items-start gap-1.5">
        <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-brand-600" />
        <span>
          この分析は{compared ? '「8段お手本との骨格比較」と' : ''}「古文書（剣豪の教え）」をもとにしています。
          {!compared && '（8段お手本の動画を登録し基準テンプレを作ると、骨格の比較も出ます）'}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
        {/* 左: 8段お手本 */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-brand-700">
            <Award className="h-3.5 w-3.5" /> 8段のお手本
          </div>
          {eight.url ? <VideoThumbnail url={eight.url} title={eight.title} /> : (
            <div className="w-full aspect-video rounded-lg bg-stone-100 flex items-center justify-center text-xs text-stone-400">動画URLなし</div>
          )}
          <p className="text-sm font-medium text-stone-800 leading-snug">{eight.title}</p>
          <p className="text-xs text-stone-500">{[eight.grade, eight.master].filter(Boolean).join('・')}</p>
          {eight.url && (
            <a href={eight.url} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline">
              参考サイトで見る <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {!eight.registered && (
            <p className="text-[10px] text-stone-400 leading-relaxed">
              ※ 8段のお手本動画が未登録のため、公式の参考動画を表示中。
              <a href={AJKF_CHANNEL} target="_blank" rel="noopener noreferrer" className="text-brand-600 hover:underline">全日本剣道連盟 公式</a>
            </p>
          )}
          {compared ? (
            <div className="mt-1 rounded-lg bg-brand-50/70 border border-brand-100 p-2.5">
              <p className="text-xs font-semibold text-brand-700">
                骨格比較 一致度 <span className="text-lg align-middle">{templateComparison.overall}</span><span className="text-[10px] text-stone-400">/100</span>
              </p>
              {templateComparison.source?.master && (
                <p className="text-[10px] text-stone-500">お手本: {templateComparison.source.master}</p>
              )}
              {templateComparison.tips?.length ? (
                <ul className="mt-1 space-y-0.5">
                  {templateComparison.tips.slice(0, 2).map((t: string, i: number) => (
                    <li key={i} className="text-[11px] text-stone-600 leading-snug">▸ {t}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : (
            <p className="text-[10px] text-stone-400 leading-relaxed">
              骨格比較は未実施。8段お手本の動画を登録し「基準テンプレを作成」すると、あなたの骨格と比較できます。
            </p>
          )}
        </div>

        {/* 中: 古文書・剣豪の教え */}
        <div className="rounded-xl bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] text-[#ece3d0] p-4 space-y-2">
          <div className="flex items-center gap-1.5 text-[#e9c87a] text-xs tracking-wider font-medium">
            <ScrollText className="h-3.5 w-3.5" /> 古文書・剣豪の教え
          </div>
          {teaching ? (
            <>
              {kengo && (
                <p className="text-sm text-white font-medium">
                  {kengo.name}
                  <span className="ml-1.5 text-[10px] text-stone-400">{kengo.epithet}</span>
                </p>
              )}
              <p className="font-heading text-base leading-relaxed text-white">「{teaching.text}」</p>
              <p className="text-[11px] leading-relaxed text-[#c2cad8]">{teaching.modern}</p>
              <div className="pt-1 text-[10px] text-stone-400">
                出典: {teaching.source}
                {kengo?.documents?.length ? `／古文書: ${kengo.documents.join('・')}` : ''}
              </div>
              {kengo?.links?.length ? (
                <div className="pt-1.5 space-y-1 border-t border-white/10">
                  <p className="text-[10px] text-stone-400 pt-1.5">参考（外部リンク）</p>
                  {kengo.links.map((l: any, i: number) => (
                    <a key={i} href={l.url} target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-1 text-[11px] text-[#9db4d8] hover:text-white hover:underline">
                      <ExternalLink className="h-3 w-3 shrink-0" /> {l.label}
                    </a>
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            <p className="text-xs text-stone-400">この分析には教えが紐づいていません。</p>
          )}
        </div>

        {/* 右: あなたの動き（生徒） */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5f6a3c]">
            <User className="h-3.5 w-3.5" /> あなたの動き
          </div>
          {videoUrl ? (
            <SkeletonVideoPlayer videoUrl={videoUrl} label={skeleton ? '骨格表示' : undefined} skeletonData={skeleton} />
          ) : (
            <div className="w-full aspect-video rounded-lg bg-stone-100 flex items-center justify-center text-center text-xs text-stone-400 p-3">
              動画はこの端末に保存されていません
            </div>
          )}
          <p className="text-sm font-medium text-stone-800 leading-snug">{analysis.title || '選手動画'}</p>
          <p className="text-xs text-stone-500">総合スコア {analysis.total_score}/100</p>
        </div>
      </div>

      {scienceRef && (
        <div className="mt-4 rounded-xl bg-brand-50/60 border border-brand-100 p-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-brand-700 mb-2">
            <GraduationCap className="h-3.5 w-3.5" /> 剣道サイエンス（スライド資料）より
          </div>
          <p className="text-sm text-stone-800 leading-relaxed">「{scienceRef.text}」</p>
          <p className="text-xs text-stone-600 mt-1.5 leading-relaxed">{scienceRef.modern}</p>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <p className="text-[10px] text-stone-400">
              出典: {scienceRef.deckTitle}（スライド{scienceRef.slideNum}/{scienceRef.slideCount}）
            </p>
            <button
              onClick={() => setScienceOpen(true)}
              className="shrink-0 text-xs font-medium text-brand-700 hover:underline"
            >
              このスライドを見る →
            </button>
          </div>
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
