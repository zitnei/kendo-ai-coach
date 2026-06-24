import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { Loader2, ArrowLeft, MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import VideoPlayer from '@/components/kendo/VideoPlayer';
import ScoreCard from '@/components/kendo/ScoreCard';
import RadarChart from '@/components/kendo/RadarChart';
import TimeseriesChart from '@/components/kendo/TimeseriesChart';

export default function AnalysisDetail() {
  const { id } = useParams();
  const [analysis, setAnalysis] = useState(null);
  const [userVideo, setUserVideo] = useState(null);
  const [refVideo, setRefVideo] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const a = await base44.entities.Analysis.get(id);
        setAnalysis(a);
        const [uv, rv] = await Promise.all([
          base44.entities.UserVideo.get(a.user_video_id),
          base44.entities.ReferenceVideo.get(a.reference_video_id),
        ]);
        setUserVideo(uv);
        setRefVideo(rv);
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
        <Loader2 className="h-6 w-6 animate-spin text-gray-300" />
      </div>
    );
  }

  if (!analysis) {
    return (
      <div className="text-center py-20">
        <p className="text-gray-400">分析結果が見つかりません</p>
        <Link to="/analyses" className="text-blue-600 text-sm mt-2 inline-block">一覧に戻る</Link>
      </div>
    );
  }

  const scoreDetails = analysis.score_details ? JSON.parse(analysis.score_details) : null;
  const timeseriesData = analysis.timeseries_data ? JSON.parse(analysis.timeseries_data) : null;

  const scoreItems = [
    { key: 'left_hand_score', label: '左手位置', icon: '✋', desc: scoreDetails?.left_hand?.problem },
    { key: 'right_hand_pull_score', label: '右手引き手速度', icon: '🤚', desc: scoreDetails?.right_hand_pull?.problem },
    { key: 'core_stability_score', label: '体幹安定', icon: '🏋️', desc: scoreDetails?.core_stability?.problem },
    { key: 'left_foot_power_score', label: '左足溜め', icon: '🦶', desc: scoreDetails?.left_foot?.problem },
    { key: 'timing_score', label: '打突タイミング', icon: '⏱️', desc: scoreDetails?.timing?.problem },
    { key: 'zanshin_score', label: '残心', icon: '🧘', desc: scoreDetails?.zanshin?.problem },
  ];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Link to="/analyses">
          <Button variant="ghost" size="sm" className="gap-1 text-gray-500">
            <ArrowLeft className="h-4 w-4" /> 一覧に戻る
          </Button>
        </Link>
      </div>

      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">分析結果</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {userVideo?.title || '選手動画'} vs {refVideo?.title || 'お手本'}
          </p>
        </div>
        <div className="flex items-center gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-xl px-5 py-3">
          <span className="text-sm font-medium opacity-80">総合スコア</span>
          <span className="text-3xl font-bold">{analysis.total_score}</span>
          <span className="text-sm opacity-60">/100</span>
        </div>
      </div>

      {/* Videos side by side */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {refVideo?.video_url && (
          <VideoPlayer videoUrl={refVideo.video_url} label="お手本動画" />
        )}
        {userVideo?.video_url && (
          <VideoPlayer videoUrl={userVideo.video_url} label="選手動画" />
        )}
      </div>

      {/* Radar Chart + Score Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1 bg-white rounded-2xl border border-gray-100 p-5">
          <h3 className="font-semibold text-gray-900 mb-3">レーダーチャート</h3>
          <RadarChart scores={analysis} />
        </div>
        <div className="lg:col-span-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {scoreItems.map(item => (
              <ScoreCard
                key={item.key}
                label={item.label}
                score={analysis[item.key] || 0}
                icon={item.icon}
                description={item.desc}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Timeseries Chart */}
      {timeseriesData && timeseriesData.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 p-5">
          <h3 className="font-semibold text-gray-900 mb-4">時系列比較グラフ</h3>
          <TimeseriesChart data={timeseriesData} title="左手首の高さ比較（正規化後）" />
        </div>
      )}

      {/* AI Comment */}
      {analysis.ai_comment && (
        <div className="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-2xl border border-blue-100 p-6">
          <div className="flex items-center gap-2 mb-3">
            <MessageSquare className="h-5 w-5 text-blue-600" />
            <h3 className="font-semibold text-blue-900">AIコーチコメント</h3>
          </div>
          <p className="text-gray-700 leading-relaxed whitespace-pre-wrap">{analysis.ai_comment}</p>
        </div>
      )}

      {/* Score Details */}
      {scoreDetails && (
        <div className="bg-white rounded-2xl border border-gray-100 p-6">
          <h3 className="font-semibold text-gray-900 mb-4">詳細データ</h3>
          <div className="space-y-3">
            {Object.entries(scoreDetails).filter(([k]) => k !== 'total_score').map(([key, val]) => {
              if (!val || typeof val !== 'object') return null;
              return (
                <div key={key} className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0">
                  <div>
                    <span className="text-sm font-medium text-gray-700">{key.replace(/_/g, ' ')}</span>
                    {val.difference && (
                      <span className="text-xs text-gray-400 ml-2">{val.difference}</span>
                    )}
                  </div>
                  <span className={`text-sm font-semibold ${val.score >= 70 ? 'text-emerald-600' : 'text-amber-600'}`}>
                    {val.score}点
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}