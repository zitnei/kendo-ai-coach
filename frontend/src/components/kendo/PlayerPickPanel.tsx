import React from 'react';
import type { PickMode } from '@/lib/playerPick';

// 分析する選手の選び方。動画の下に出す。
// 自分だけ（基本）／二人とも（相手の同意を押したときだけ）。
export default function PlayerPickPanel({ mode, consent, picked, onMode, onConsent, onClear, disabled = false }: {
  mode: PickMode;
  consent: boolean;
  picked: number;
  onMode: (m: PickMode) => void;
  onConsent: (v: boolean) => void;
  onClear: () => void;
  disabled?: boolean;
}) {
  const both = mode === 'both';
  const need = both && consent ? 2 : 1;
  const tab = (m: PickMode, text: string) => (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onMode(m)}
      aria-pressed={mode === m}
      className={`min-h-11 flex-1 rounded-lg border px-3 text-sm font-semibold ${mode === m ? 'border-[#1b2d4f] bg-[#1b2d4f] text-white' : 'border-stone-300 bg-white text-stone-700'}`}
    >
      {text}
    </button>
  );
  return (
    <div className="space-y-2 rounded-lg border border-stone-200 bg-white p-3">
      <div className="text-sm font-bold text-[#1b2d4f]">分析する選手</div>
      <div className="flex gap-2">
        {tab('self', '自分だけ（おすすめ）')}
        {tab('both', '二人とも')}
      </div>
      {both && !consent && (
        <div className="space-y-2 rounded-md bg-[#fffaf0] p-2 text-sm text-stone-700">
          <p>相手の選手も分析するには、相手（子どもの場合は保護者）の同意が必要です。</p>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onConsent(true)}
            className="min-h-11 w-full rounded-lg border border-[#b8913a] bg-white px-3 text-sm font-bold text-[#76591f]"
          >
            相手の同意をもらいました
          </button>
        </div>
      )}
      {both && consent && (
        <p className="text-sm text-stone-600">
          相手の同意あり。<button type="button" disabled={disabled} onClick={() => onConsent(false)} className="min-h-11 text-[#76591f] underline">取り消す</button>
        </p>
      )}
      <p className="text-sm leading-relaxed text-stone-600">
        動画を止めて、<b>2人が立って構えている場面</b>で、
        {need === 2 ? <><b>自分 → 相手</b>の順に同じ場面でタップ</> : <><b>自分</b>をタップ</>}
        してください。{need === 1 && '相手は間合い（距離）を測るためだけに使い、相手の骨格や点数は出しません。'}
      </p>
      <p className="text-sm">
        {picked === 0
          ? <span className="font-semibold text-red-600">まだ選んでいません</span>
          : <span className="font-semibold text-brand-700">{picked >= need ? '選びました' : `${picked}人選択中（あと${need - picked}人）`}</span>}
        {picked > 0 && (
          <button type="button" disabled={disabled} onClick={onClear} className="ml-2 min-h-11 text-brand-600 underline">選び直す</button>
        )}
      </p>
    </div>
  );
}
