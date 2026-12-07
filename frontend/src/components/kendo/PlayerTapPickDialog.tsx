import React, { useState } from 'react';
import { X } from 'lucide-react';
import VideoPlayer from '@/components/kendo/VideoPlayer';

type Point = { x: number; y: number };

// 「相手の同意をもらいました」を押したあとに出す、分析する2人を選ぶ画面。
// 動画を止めた状態で2人をタップして決める。ここで選んだ2人だけを追い、ほかの人の骨格は出さない。
export default function PlayerTapPickDialog({ videoUrl, title, initial = [], onDone, onClose }: {
  videoUrl: string;
  title: string;
  initial?: Point[];
  onDone: (points: Point[]) => void;
  onClose: () => void;
}) {
  const [points, setPoints] = useState<Point[]>(initial.slice(0, 2));

  // 印の近くをもう一度押すと外す。2人まで
  const pick = (pt: Point) => {
    setPoints((cur) => {
      const near = cur.findIndex((m) => Math.hypot(m.x - pt.x, m.y - pt.y) < 0.06);
      if (near >= 0) return cur.filter((_, i) => i !== near);
      if (cur.length < 2) return [...cur, pt];
      return cur;
    });
  };

  const ready = points.length === 2;
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center md:items-center">
      <button type="button" className="absolute inset-0 bg-black/50" onClick={onClose} aria-label="選手を選ぶ画面を閉じる" />
      <section role="dialog" aria-modal="true" aria-label="分析する2人を選ぶ"
               className="relative max-h-full w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-[#fbf8f2] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:rounded-2xl">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-[#1b2d4f]">分析する2人を選んでください</h2>
          <button type="button" onClick={onClose} className="grid h-11 w-11 shrink-0 place-items-center" aria-label="閉じる"><X className="h-5 w-5" /></button>
        </div>
        <p className="mb-2 text-sm leading-relaxed text-stone-600">
          動画を止めたまま、分析したい選手を<b>2人</b>タップしてください。
          選んだ2人だけに骨格を出します。ほかの人（審判・まわりの人）には出しません。
        </p>
        <VideoPlayer videoUrl={videoUrl} label={title} selectable markers={points} onPick={pick} />
        <p className="mt-2 text-sm font-semibold text-[#1b2d4f]" aria-live="polite">
          {points.length === 0 ? 'まだ選んでいません' : points.length === 1 ? '1人選びました。もう1人タップしてください' : '2人選びました'}
        </p>
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => setPoints([])} disabled={points.length === 0}
                  className="min-h-11 rounded-lg border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-700 disabled:opacity-50">
            選び直す
          </button>
          <button type="button" onClick={() => onDone(points)} disabled={!ready}
                  className="min-h-11 flex-1 rounded-lg bg-[#1b2d4f] px-4 text-sm font-bold text-white disabled:opacity-50">
            この2人に決める
          </button>
        </div>
      </section>
    </div>
  );
}
