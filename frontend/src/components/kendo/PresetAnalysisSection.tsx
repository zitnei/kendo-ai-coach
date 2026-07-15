import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, Loader2, User } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { extractPose } from '@/lib/poseBackend';
import { analyzeSkeleton } from '@/lib/skeletonAnalysis';
import { newLocalId, saveLocalAnalysis, putLocalVideo, putLocalSkeleton } from '@/lib/localStore';
import { PRESETS, type Preset } from '@/lib/presets';

// 固定の3選手（小太郎/三郎/小次郎）を「骨格分析」ボタンで本格骨格分析するセクション。
// 分析パイプラインは動画アップロードと同じ（端末内で MediaPipe 抽出 → 心技体分析 → 保存）。
export default function PresetAnalysisSection({ onDone }: { onDone?: () => void }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState('');

  const run = async (preset: Preset) => {
    if (busyId) return;
    setBusyId(preset.id);
    setStatus('動画を読み込み中...');
    try {
      const res = await fetch(preset.videoUrl);
      if (!res.ok) throw new Error('プリセット動画が見つかりません（本番では配信先URLの設定が必要です）');
      const blob = await res.blob();
      const file = new File([blob], `${preset.name}.mp4`, { type: 'video/mp4' });
      const url = URL.createObjectURL(blob);

      const frames = await extractPose({
        file,
        url,
        onStage: (s: string) => setStatus(s === 'server' ? 'サーバーで解析中...' : s === 'model' ? 'AIモデル読込中...' : '骨格抽出中...'),
        onProgress: (p: number) => setStatus(`骨格抽出中... ${p}%`),
      });
      setStatus('心技体を分析中...');
      const result = analyzeSkeleton(frames, { ageCategory: preset.ageCategory });

      const id = newLocalId();
      try { await putLocalVideo(id, blob); } catch (e) { console.error(e); }
      try { await putLocalSkeleton(id, frames); } catch (e) { console.error(e); }
      saveLocalAnalysis({
        id,
        created_date: new Date().toISOString(),
        status: 'completed',
        title: preset.name,
        age_category: result.age_category,
        total_score: result.total_score,
        gi_score: result.gi_score,
        tai_score: result.tai_score,
        shin_score: result.shin_score,
        score_details: JSON.stringify(result.score_details),
        practice_menu: JSON.stringify(result.practice_menu),
        ai_comment: result.ai_comment,
      });
      URL.revokeObjectURL(url);
      toast({ title: `${preset.name} の本格分析が完了しました` });
      if (onDone) onDone();
      navigate(`/analysis/${id}`);
    } catch (err: any) {
      console.error(err);
      toast({ title: '分析に失敗しました', description: err?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
      setStatus('');
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-stone-100 p-4 sm:p-5">
      <div className="flex items-baseline justify-between mb-1">
        <h2 className="font-semibold text-stone-900">本格分析（サンプル選手）</h2>
        <span className="text-[11px] text-stone-400">八段基準・心技体で解析</span>
      </div>
      <p className="text-xs text-stone-500 mb-3">「骨格分析」を押すと、この端末内で骨格を抽出し本格分析します（初回は数十秒〜数分かかります）。</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {PRESETS.map((preset) => {
          const busy = busyId === preset.id;
          return (
            <div key={preset.id} className="border border-stone-100 rounded-xl p-3 flex flex-col items-center gap-2 bg-stone-50">
              <div className="w-12 h-12 rounded-full bg-brand-100 flex items-center justify-center">
                <User className="h-6 w-6 text-brand-600" />
              </div>
              <p className="text-sm font-bold text-stone-900">{preset.name}</p>
              <button
                onClick={() => run(preset)}
                disabled={!!busyId}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-600 text-white text-sm font-semibold py-2 hover:bg-brand-700 disabled:opacity-40 transition-colors">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                {busy ? '分析中' : '骨格分析'}
              </button>
              {busy && <p className="text-[11px] text-stone-500 text-center leading-tight">{status}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
