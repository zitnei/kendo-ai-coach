import React from 'react';
import type { PickMode } from '@/lib/playerPick';

// 分析する選手の選び方。動画の下に出す。
// 自分だけ（基本）／二人とも（相手の同意を押したときだけ）。
// 同意を押すと、分析する2人を選ぶ画面（PlayerTapPickDialog）を開く（onPickOpen）。
export default function PlayerPickPanel({ mode, consent, onMode, onConsent, disabled = false, pickedCount = 0, onPickOpen }: {
  mode: PickMode;
  consent: boolean;
  onMode: (m: PickMode) => void;
  onConsent: (v: boolean) => void;
  disabled?: boolean;
  /** この動画で選んである選手の数 */
  pickedCount?: number;
  /** 分析する2人を選ぶ画面を開く */
  onPickOpen?: () => void;
}) {
  const both = mode === 'both';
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
            onClick={() => { onConsent(true); onPickOpen?.(); }}
            className="min-h-11 w-full rounded-lg border border-[#b8913a] bg-white px-3 text-sm font-bold text-[#76591f]"
          >
            相手の同意をもらいました
          </button>
        </div>
      )}
      {both && consent && (
        <div className="space-y-2">
          <p className="text-sm text-stone-600">
            相手の同意あり。二人とも分析します。<button type="button" disabled={disabled} onClick={() => onConsent(false)} className="min-h-11 text-[#76591f] underline">取り消す</button>
          </p>
          {pickedCount >= 2 ? (
            <p className="text-sm text-stone-700">
              <b>2人を選びました。</b>この2人だけに骨格を出します。
              <button type="button" disabled={disabled} onClick={onPickOpen} className="ml-1 min-h-11 text-[#76591f] underline">選び直す</button>
            </p>
          ) : (
            <button
              type="button"
              disabled={disabled}
              onClick={onPickOpen}
              className="min-h-11 w-full rounded-lg bg-[#1b2d4f] px-3 text-sm font-bold text-white"
            >
              分析する2人を選ぶ
            </button>
          )}
        </div>
      )}
      {!(both && consent) && (
        <p className="text-sm leading-relaxed text-stone-600">
          分析するのは<b>自分だけ</b>です。分析のとちゅうで「あなたはどちらですか？」と聞かれたら、自分を選んでください。
          相手は間合い（距離）を測るためだけに使い、相手の骨格や点数は出さず、残しません。
        </p>
      )}
    </div>
  );
}
