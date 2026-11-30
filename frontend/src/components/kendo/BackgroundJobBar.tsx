// 裏で動いている骨格分析のお知らせ（どのページでも右下、「AIに質問」の上に出す）。
// 分析中は進み具合、選手の確認が要るときは確認の画面、終わったら「結果を見る」を出す。
// 動画アップロードの画面では、左のボタンに同じ進み具合が出ているので、分析中のお知らせは出さない。
import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Loader2, CheckCircle2, AlertTriangle, X } from 'lucide-react';
import { useAnalysisJob, clearJobResult } from '@/lib/analysisJob';
import PlayerConfirmDialog from '@/components/kendo/PlayerConfirmDialog';

/** 「… 4%」のような進み具合の数字を取り出す */
function percentOf(status: string): number | null {
  const m = /(\d{1,3})\s*%/.exec(status || '');
  return m ? Math.min(100, Number(m[1])) : null;
}

export default function BackgroundJobBar() {
  const job = useAnalysisJob();
  const onUpload = useLocation().pathname.startsWith('/upload');
  const show = (job.running && !onUpload) || !!job.doneId || !!job.error;
  const pct = job.running && !job.confirm ? percentOf(job.status) : null;
  return (
    <>
      {job.confirm && (
        <PlayerConfirmDialog videoUrl={job.confirm.url} title={job.confirm.title} reid={job.confirm.reid} onDone={job.confirm.resolve} />
      )}
      {show && (
        // 「AIに質問」のボタン（右下）と重ならないよう、その上に積む
        <div className="fixed right-3 bottom-[calc(8rem+env(safe-area-inset-bottom))] z-[55] w-[calc(100vw-1.5rem)] max-w-[360px] print:hidden md:right-4 md:bottom-[5.5rem]"
             role="status" data-testid="background-job">
          <div className="rounded-xl border-2 border-brand-500 bg-white px-3 py-2.5 text-sm shadow-xl">
            <div className="flex items-start gap-2">
              {job.running ? (
                <>
                  <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-brand-600" />
                  <span className="min-w-0 flex-1 whitespace-normal break-words font-medium text-stone-800">
                    {job.confirm ? '選手の確認を待っています' : (job.status || '骨格を分析しています…')}
                    <span className="mt-0.5 block text-[11px] font-normal text-stone-500">タブを閉じなければ、ほかのページでも続きます</span>
                  </span>
                </>
              ) : job.error ? (
                <>
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span className="min-w-0 flex-1 whitespace-normal break-words">分析に失敗しました: {job.error}</span>
                  <button onClick={clearJobResult} aria-label="閉じる" className="grid h-8 w-8 shrink-0 place-items-center rounded hover:bg-stone-100"><X className="h-4 w-4" /></button>
                </>
              ) : (
                <>
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                  <span className="min-w-0 flex-1 whitespace-normal font-medium text-stone-800">{job.doneCount}件の骨格分析が終わりました</span>
                  <Link to={`/analysis/${job.doneId}`} onClick={clearJobResult} className="shrink-0 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-bold text-white">結果を見る</Link>
                  <button onClick={clearJobResult} aria-label="閉じる" className="grid h-8 w-8 shrink-0 place-items-center rounded hover:bg-stone-100"><X className="h-4 w-4" /></button>
                </>
              )}
            </div>
            {pct != null && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-100" aria-hidden>
                <div className="h-full rounded-full bg-brand-500 transition-[width] duration-500" style={{ width: `${pct}%` }} />
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
