// 裏で動いている骨格分析の帯（どのページでも画面の下に出す）。
// 分析中は進み具合、選手の確認が要るときは確認の画面、終わったら「結果を見る」を出す。
import React from 'react';
import { Link } from 'react-router-dom';
import { Loader2, CheckCircle2, AlertTriangle, X } from 'lucide-react';
import { useAnalysisJob, clearJobResult } from '@/lib/analysisJob';
import PlayerConfirmDialog from '@/components/kendo/PlayerConfirmDialog';

export default function BackgroundJobBar() {
  const job = useAnalysisJob();
  const show = job.running || !!job.doneId || !!job.error;
  return (
    <>
      {job.confirm && (
        <PlayerConfirmDialog videoUrl={job.confirm.url} title={job.confirm.title} reid={job.confirm.reid} onDone={job.confirm.resolve} />
      )}
      {show && (
        <div className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md md:bottom-4 md:left-auto md:right-4 md:mx-0"
             role="status" data-testid="background-job">
          <div className="flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm shadow-lg">
            {job.running ? (
              <>
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand-600" />
                <span className="min-w-0 flex-1 truncate">
                  {job.confirm ? '選手の確認を待っています' : (job.status || '骨格を分析しています…')}
                  <span className="block text-[11px] text-stone-500">ほかのページを見ていても、裏で分析を続けます（タブは閉じないでください）</span>
                </span>
              </>
            ) : job.error ? (
              <>
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                <span className="min-w-0 flex-1 truncate">分析に失敗しました: {job.error}</span>
                <button onClick={clearJobResult} aria-label="閉じる" className="grid h-8 w-8 place-items-center rounded hover:bg-stone-100"><X className="h-4 w-4" /></button>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="min-w-0 flex-1 truncate">{job.doneCount}件の骨格分析が終わりました</span>
                <Link to={`/analysis/${job.doneId}`} onClick={clearJobResult} className="shrink-0 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-bold text-white">結果を見る</Link>
                <button onClick={clearJobResult} aria-label="閉じる" className="grid h-8 w-8 place-items-center rounded hover:bg-stone-100"><X className="h-4 w-4" /></button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
