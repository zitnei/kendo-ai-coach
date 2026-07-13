import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Loader2, CheckCircle, AlertCircle } from 'lucide-react';
import { extractPose } from '@/lib/poseBackend';

export default function PoseExtractor({ videoUrl, file, onComplete, buttonLabel = '骨格抽出', targets = null }: any) {
  const [status, setStatus] = useState('idle'); // idle, model, loading, server, done, error
  const [progress, setProgress] = useState(0);

  const run = async () => {
    setStatus('model');
    setProgress(0);
    try {
      const frames = await extractPose({
        file,
        url: videoUrl,
        targets: targets && targets.length ? targets : null,
        onStage: (stage) => setStatus(stage === 'server' ? 'server' : stage === 'extract' ? 'loading' : 'model'),
        onProgress: setProgress,
      });
      setStatus('done');
      setProgress(100);
      if (onComplete) onComplete(frames);
    } catch (err) {
      console.error('Skeleton extraction error:', err);
      setStatus('error');
    }
  };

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
      {status === 'server' && (
        <div className="flex items-center gap-2 text-sm text-brand-600">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>サーバーで高精度解析中...</span>
        </div>
      )}
      {status === 'loading' && (
        <div className="flex items-center gap-2 text-sm text-brand-600">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>骨格解析中... {progress}%</span>
          <div className="w-24 bg-stone-200 rounded-full h-1.5">
            <div className="bg-brand-500 h-1.5 rounded-full transition-all" style={{ width: `${progress}%` }} />
          </div>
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
