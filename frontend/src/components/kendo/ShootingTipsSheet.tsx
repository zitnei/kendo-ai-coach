import React from 'react';
import { X } from 'lucide-react';

export default function ShootingTipsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  const tips = [
    '全身（頭から足まで）が入るように',
    '2人とも画面に入る距離で',
    'カメラは固定（三脚など）、横向き撮影がおすすめ',
    '明るい場所で',
    '審判・観客が前を横切らない位置',
    '1本は1〜3分程度',
  ];
  return (
    <div className="fixed inset-0 z-[80] md:hidden">
      <button type="button" className="absolute inset-0 bg-black/40" onClick={onClose} aria-label="撮影のポイントを閉じる" />
      <section role="dialog" aria-modal="true" aria-label="撮影のポイント" className="absolute inset-x-0 bottom-0 rounded-t-2xl bg-[#fbf8f2] px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-xl font-bold text-[#1b2d4f]">撮影のポイント</h2>
          <button type="button" onClick={onClose} className="grid h-11 w-11 place-items-center rounded-lg text-stone-600" aria-label="閉じる"><X className="h-5 w-5" /></button>
        </div>
        <ul className="space-y-3 text-sm leading-relaxed text-stone-700">
          {tips.map((tip, index) => <li key={tip} className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#efe3c9] text-xs font-bold text-[#74561d]">{index + 1}</span><span>{tip}</span></li>)}
        </ul>
      </section>
    </div>
  );
}
