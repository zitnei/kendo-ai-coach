import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Loader2, ArrowLeft, MessageSquare, Ruler } from 'lucide-react';
import { Button } from '@/components/ui/button';
import SkeletonVideoPlayer from '@/components/kendo/SkeletonVideoPlayer';
import FaceCloseup from '@/components/kendo/FaceCloseup';
import ShinGiTaiSection from '@/components/kendo/ShinGiTaiSection';
import PracticeMenuSection from '@/components/kendo/PracticeMenuSection';
import { getLocalAnalysis, getLocalVideoUrl, getLocalSkeleton } from '@/lib/localStore';
import type { Analysis, Frame, ScoreDetails } from '@/lib/types';

const CATEGORY_META = {
  gi: { kanji: '技', subtitle: '技術', text: 'text-brand-600', bar: 'bg-brand-500' },
  tai: { kanji: '体', subtitle: 'フィジカル', text: 'text-[#5f6a3c]', bar: 'bg-[#7d8a52]' },
  shin: { kanji: '心', subtitle: 'メンタル', text: 'text-[#8a5430]', bar: 'bg-[#a86a3c]' },
};

export default function AnalysisDetail() {
  const { id } = useParams();
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [skeleton, setSkeleton] = useState<Frame[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let revoked: string | null = null;
    const load = async () => {
      if (!id) { setLoading(false); return; }
      const a = getLocalAnalysis(id);
      setAnalysis(a);
      if (a) {
        const [url, skel] = await Promise.all([getLocalVideoUrl(id), getLocalSkeleton(id)]);
        setVideoUrl(url);
        revoked = url;
        setSkeleton(skel);
      }
      setLoading(false);
    };
    load();
    return () => { if (revoked) URL.revokeObjectURL(revoked); };
  }, [id]);

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-stone-300" />
      </div>
    );
  }

  if (!analysis) {
    return (
      <div className="text-center py-20">
        <p className="text-stone-400">分析結果が見つかりません</p>
        <Link to="/analyses" className="text-brand-600 text-sm mt-2 inline-block">一覧に戻る</Link>
      </div>
    );
  }

  let scoreDetails: ScoreDetails | null = null;
  if (analysis.score_details) {
    try { scoreDetails = JSON.parse(analysis.score_details); } catch { /* malformed */ }
  }
  // 心→技→体の順で表示（過去に技体心で保存された結果も並べ替える）
  const CATEGORY_ORDER = { shin: 0, gi: 1, tai: 2 };
  const categories = (scoreDetails?.categories || [])
    .slice()
    .sort((a, b) => (CATEGORY_ORDER[a.key] ?? 9) - (CATEGORY_ORDER[b.key] ?? 9));

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-3">
        <Link to="/analyses">
          <Button variant="ghost" size="sm" className="gap-1 text-stone-500">
            <ArrowLeft className="h-4 w-4" /> 一覧に戻る
          </Button>
        </Link>
      </div>

      {/* Title + Total Score */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">分析結果</h1>
          <p className="text-sm text-stone-500 mt-0.5">
            {analysis.title || '選手動画'}・{analysis.age_category === 'child' ? '子供' : '大人'}
          </p>
        </div>
        <div className="flex items-center gap-2 bg-gradient-to-r from-brand-600 to-brand-600 text-white rounded-xl px-5 py-3">
          <span className="text-sm font-medium opacity-80">総合スコア</span>
          <span className="text-3xl font-bold">{analysis.total_score}</span>
          <span className="text-sm opacity-60">/100</span>
        </div>
      </div>

      {/* 心技体 Summary */}
      {categories.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {categories.map((cat) => {
            const meta = CATEGORY_META[cat.key] || {};
            return (
              <div key={cat.key} className="bg-white rounded-2xl border border-stone-100 p-4 sm:p-5 text-center">
                <p className="text-4xl sm:text-5xl font-bold font-heading text-stone-900 mb-1">{meta.kanji}</p>
                <p className="text-xs text-stone-400 mb-3">{meta.subtitle}</p>
                <div className="w-full bg-stone-200 rounded-full h-2 mb-2">
                  <div className={`h-2 rounded-full transition-all duration-700 ${meta.bar}`} style={{ width: `${cat.score}%` }} />
                </div>
                <p className={`text-2xl sm:text-3xl font-bold ${meta.text}`}>
                  {cat.score}<span className="text-xs text-stone-400 ml-0.5">/100</span>
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* お手本との比較（基準テンプレがある場合・フェーズ2） */}
      {scoreDetails?.templateComparison && (
        <div className="bg-white rounded-2xl border border-stone-100 p-5 sm:p-6">
          <div className="flex items-center justify-between mb-1">
            <h3 className="font-bold text-stone-900 flex items-center gap-2">
              <Ruler className="h-4 w-4 text-brand-600" /> お手本との比較
            </h3>
            {scoreDetails.templateComparison.overall != null && (
              <span className="text-sm text-stone-500">
                一致度 <b className="text-2xl text-brand-600 align-middle">{scoreDetails.templateComparison.overall}</b>
                <span className="text-xs text-stone-400">/100</span>
              </span>
            )}
          </div>
          {(scoreDetails.templateComparison.source?.technique || scoreDetails.templateComparison.source?.master) && (
            <p className="text-xs text-stone-400 mb-3">
              基準: {scoreDetails.templateComparison.source.technique} {scoreDetails.templateComparison.source.master}
            </p>
          )}
          <div className="grid grid-cols-3 gap-3 mb-3">
            {[['構え', 'kamae'], ['振りかぶり', 'furikaburi'], ['打突', 'uchi']].map(([label, key]) => {
              const v = scoreDetails.templateComparison.poses?.[key];
              return (
                <div key={key} className="text-center">
                  <p className="text-xs text-stone-400 mb-1">{label}</p>
                  <div className="w-full bg-stone-100 rounded-full h-2 mb-1">
                    <div className="h-2 rounded-full bg-brand-500 transition-all duration-700" style={{ width: `${v ?? 0}%` }} />
                  </div>
                  <p className="text-sm font-bold text-stone-800">{v ?? '—'}</p>
                </div>
              );
            })}
          </div>
          {scoreDetails.templateComparison.tips?.length > 0 && (
            <ul className="space-y-1.5 mt-3 pt-3 border-t border-stone-100">
              {scoreDetails.templateComparison.tips.map((tip, i) => (
                <li key={i} className="text-sm text-stone-600 flex gap-2">
                  <span className="text-brand-500 shrink-0">▸</span>{tip}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* 剣豪の教え（弱点に合わせて自動選定） */}
      {scoreDetails?.teaching && (
        <div className="bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] text-[#ece3d0] rounded-2xl p-5 sm:p-6 border border-black/20 shadow-lg">
          <div className="flex items-baseline gap-2 mb-2.5">
            <span className="text-[#e9c87a] text-xs tracking-[0.2em] font-medium">剣豪の教え</span>
            <span className="text-[10px] text-stone-400">{scoreDetails.teaching.source}</span>
          </div>
          <p className="font-heading text-lg sm:text-xl leading-relaxed text-white mb-2.5">
            「{scoreDetails.teaching.text}」
          </p>
          <p className="text-sm leading-relaxed text-[#c2cad8]">{scoreDetails.teaching.modern}</p>
        </div>
      )}

      {/* 選手の顔ドアップ（骨格から自動検出） */}
      {videoUrl && skeleton && skeleton.length > 0 && (
        <FaceCloseup videoUrl={videoUrl} skeletonData={skeleton} />
      )}

      {/* Video with skeleton overlay */}
      {videoUrl ? (
        <SkeletonVideoPlayer
          videoUrl={videoUrl}
          label={skeleton ? '選手動画（骨格表示）' : '選手動画'}
          skeletonData={skeleton} />
      ) : (
        <div className="bg-white rounded-xl border border-stone-100 p-6 text-center text-sm text-stone-400">
          動画はこの端末に保存されていません（別の端末・ブラウザでは表示できません）。
        </div>
      )}

      {/* 心技体 Detailed Sections */}
      {categories.map((cat) => (
        <ShinGiTaiSection
          key={cat.key}
          categoryKey={cat.key}
          categoryName={cat.name}
          score={cat.score}
          items={cat.items} />
      ))}

      {/* Practice Menu */}
      {analysis.practice_menu && <PracticeMenuSection menu={analysis.practice_menu} />}

      {/* AI Comment */}
      {analysis.ai_comment && (
        <div className="bg-gradient-to-br from-brand-50 to-brand-50 rounded-2xl border border-brand-100 p-6">
          <div className="flex items-center gap-2 mb-3">
            <MessageSquare className="h-5 w-5 text-brand-600" />
            <h3 className="font-semibold text-brand-900">AIコーチコメント</h3>
          </div>
          <p className="text-stone-700 leading-relaxed whitespace-pre-wrap">{analysis.ai_comment}</p>
        </div>
      )}
    </div>
  );
}
