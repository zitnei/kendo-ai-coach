import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Loader2, CheckCircle, AlertCircle } from 'lucide-react';
import { extractPose } from '@/lib/poseBackend';
import { opponentPositionOnly, orderByTap } from '@/lib/playerPick';

// 経過時間と進捗から残り時間を見積もる。
// 序盤は1コマあたりの時間が安定せず、当てにならない見積もりを出すと不安にさせるので
// 5%を超えてから出す。
function etaText(progress: number, startedAt: number): string {
  if (!startedAt || progress < 5 || progress >= 100) return '';
  const elapsed = (Date.now() - startedAt) / 1000;
  const remain = Math.round((elapsed / progress) * (100 - progress));
  if (remain < 5) return 'まもなく完了';
  if (remain < 60) return `残り約${remain}秒`;
  const m = Math.floor(remain / 60);
  const s = Math.round((remain % 60) / 10) * 10;   // 1分以上は10秒単位に丸める
  return s ? `残り約${m}分${s}秒` : `残り約${m}分`;
}

export default function PoseExtractor({ videoUrl, file, onComplete, buttonLabel = '骨格抽出', targets = null, opponent = '' }: any) {
  const [status, setStatus] = useState('idle'); // idle, model, loading, server, done, error
  const [progress, setProgress] = useState(0);
  const [startedAt, setStartedAt] = useState(0);
  // 1秒ごとに再描画して、進捗が来ない間も残り時間のカウントダウンを進める
  const [, setTick] = useState(0);

  useEffect(() => {
    if (status !== 'server' && status !== 'loading') return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [status]);

  const run = async () => {
    setStatus('model');
    setProgress(0);
    setStartedAt(Date.now());
    try {
      const frames = await extractPose({
        file,
        url: videoUrl,
        targets: targets && targets.length ? targets : null,
        opponent,
        onStage: (stage) => setStatus(stage === 'server' ? 'server' : stage === 'extract' ? 'loading' : 'model'),
        onProgress: setProgress,
      });
      // 自分だけのときは、相手を位置（腰）だけにする
      if (opponent === 'position') opponentPositionOnly(orderByTap(frames, (targets || [])[0]));
      setStatus('done');
      setProgress(100);
      if (onComplete) onComplete(frames);
    } catch (err) {
      console.error('Skeleton extraction error:', err);
      setStatus('error');
    }
  };

  const eta = etaText(progress, startedAt);

  return (
    <div className="flex items-center gap-3">
      {status === 'idle' && (
        <Button onClick={run} size="sm" variant="outline">{buttonLabel}</Button>
      )}
      {status === 'model' && (
        <div className="flex items-center gap-2 text-sm text-brand-600">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>モデル読込中...</span>
        </div>
      )}
      {/* サーバー処理。長い動画（45秒超）はジョブAPIになり進捗が届く。
          短い動画は同期処理で進捗が出ないため、その場合は割合を伏せる。 */}
      {status === 'server' && (
        <div className="flex items-center gap-2 text-sm text-brand-600">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>サーバーで高精度解析中{progress > 0 ? `... ${progress}%` : '...'}</span>
          {progress > 0 && (
            <div className="w-24 bg-stone-200 rounded-full h-1.5">
              <div className="bg-brand-500 h-1.5 rounded-full transition-all" style={{ width: `${progress}%` }} />
            </div>
          )}
          {eta && <span className="text-stone-500">{eta}</span>}
        </div>
      )}
      {status === 'loading' && (
        <div className="flex items-center gap-2 text-sm text-brand-600">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>骨格解析中... {progress}%</span>
          <div className="w-24 bg-stone-200 rounded-full h-1.5">
            <div className="bg-brand-500 h-1.5 rounded-full transition-all" style={{ width: `${progress}%` }} />
          </div>
          {eta && <span className="text-stone-500">{eta}</span>}
        </div>
      )}
      {status === 'done' && (
        <div className="flex items-center gap-1 text-sm text-emerald-600">
          <CheckCircle className="h-4 w-4" />
          <span>完了</span>
        </div>
      )}
      {status === 'error' && (
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 text-sm text-red-500">
            <AlertCircle className="h-4 w-4" />
            <span>エラー</span>
          </div>
          <Button onClick={run} size="sm" variant="outline">再試行</Button>
        </div>
      )}
    </div>
  );
}
