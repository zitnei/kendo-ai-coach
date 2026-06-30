import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { Loader2, ArrowLeft, MessageSquare, ExternalLink, User, Award } from 'lucide-react';
import { Button } from '@/components/ui/button';
import VideoPlayer from '@/components/kendo/VideoPlayer';
import SkeletonVideoPlayer from '@/components/kendo/SkeletonVideoPlayer';
import ReferenceVideoPlayer from '@/components/kendo/ReferenceVideoPlayer';
import ShinGiTaiSection from '@/components/kendo/ShinGiTaiSection';
import PlayerProfileSection from '@/components/kendo/PlayerProfileSection';
import PracticeMenuSection from '@/components/kendo/PracticeMenuSection';

const CATEGORY_META = {
  gi: { kanji: '技', subtitle: '技術', text: 'text-brand-600', bar: 'bg-brand-500' },
  tai: { kanji: '体', subtitle: 'フィジカル', text: 'text-emerald-600', bar: 'bg-emerald-500' },
  shin: { kanji: '心', subtitle: 'メンタル', text: 'text-violet-600', bar: 'bg-violet-500' },
};

export default function AnalysisDetail() {
  const { id } = useParams();
  const [analysis, setAnalysis] = useState(null);
  const [userVideo, setUserVideo] = useState(null);
  const [refVideo, setRefVideo] = useState(null);
  const [player, setPlayer] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const a = await base44.entities.Analysis.get(id);
        setAnalysis(a);
        const uv = await base44.entities.UserVideo.get(a.user_video_id);
        setUserVideo(uv);
        if (a.reference_video_id) {
          try {
            const rv = await base44.entities.ReferenceVideo.get(a.reference_video_id);
            setRefVideo(rv);
          } catch { /* reference video may not exist */ }
        }
        if (a.player_id || uv?.player_id) {
          try {
            const p = await base44.entities.Player.get(a.player_id || uv.player_id);
            setPlayer(p);
          } catch { /* player may not exist */ }
        }
      } catch (err) {
        console.error(err);
      }
      setLoading(false);
    };
    load();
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

  let scoreDetails = null;
  if (analysis.score_details) {
    try { scoreDetails = JSON.parse(analysis.score_details); } catch { /* malformed */ }
  }
  const categories = scoreDetails?.categories || [];

  let userSkeleton = null;
  if (userVideo?.skeleton_data) {
    try { userSkeleton = JSON.parse(userVideo.skeleton_data); } catch { /* malformed */ }
  }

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
            {userVideo?.title || '選手動画'} vs {refVideo?.title || 'お手本'}
          </p>
        </div>
        <div className="flex items-center gap-2 bg-gradient-to-r from-brand-600 to-brand-600 text-white rounded-xl px-5 py-3">
          <span className="text-sm font-medium opacity-80">総合スコア</span>
          <span className="text-3xl font-bold">{analysis.total_score}</span>
          <span className="text-sm opacity-60">/100</span>
        </div>
      </div>

      {/* Player Profile */}
      {player && <PlayerProfileSection player={player} />}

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
                  <div
                    className={`h-2 rounded-full transition-all duration-700 ${meta.bar}`}
                    style={{ width: `${cat.score}%` }}
                  />
                </div>
                <p className={`text-2xl sm:text-3xl font-bold ${meta.text}`}>
                  {cat.score}<span className="text-xs text-stone-400 ml-0.5">/100</span>
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Video Players */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-3">
          {(refVideo?.source_url || refVideo?.video_url) && (
            <ReferenceVideoPlayer videoUrl={refVideo.source_url || refVideo.video_url} label="お手本動画" />
          )}
          {refVideo && (refVideo.master_name || refVideo.grade || refVideo.source_url) && (
            <div className="bg-white rounded-xl border border-stone-100 p-4 space-y-2">
              <h4 className="text-sm font-semibold text-stone-900">お手本動画情報</h4>
              {refVideo.master_name && (
                <div className="flex items-center gap-2 text-sm text-stone-600">
                  <User className="h-4 w-4 text-stone-400" />
                  <span>先生: {refVideo.master_name}</span>
                </div>
              )}
              {refVideo.grade && (
                <div className="flex items-center gap-2 text-sm text-stone-600">
                  <Award className="h-4 w-4 text-stone-400" />
                  <span>段位: {refVideo.grade}</span>
                </div>
              )}
              {refVideo.source_url && (
                <a
                  href={refVideo.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-sm text-brand-600 hover:underline"
                >
                  <ExternalLink className="h-4 w-4" />
                  <span>参照元URL</span>
                </a>
              )}
            </div>
          )}
        </div>
        {userVideo?.video_url && (
          <SkeletonVideoPlayer
            videoUrl={userVideo.video_url}
            label={userSkeleton ? '選手動画（骨格表示）' : '選手動画'}
            skeletonData={userSkeleton}
          />
        )}
      </div>

      {/* 心技体 Detailed Sections */}
      {categories.map((cat) => (
        <ShinGiTaiSection
          key={cat.key}
          categoryKey={cat.key}
          categoryName={cat.name}
          score={cat.score}
          items={cat.items}
        />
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