import React from 'react';

const CATEGORY_COLORS = {
  gi: {
    headerBg: 'from-brand-500 to-brand-600',
    bar: 'bg-brand-500',
    text: 'text-brand-600',
  },
  tai: {
    headerBg: 'from-[#9aa06a] to-[#6f7d4a]',
    bar: 'bg-[#7d8a52]',
    text: 'text-[#5f6a3c]',
  },
  shin: {
    headerBg: 'from-[#c08552] to-[#9c5a33]',
    bar: 'bg-[#a86a3c]',
    text: 'text-[#8a5430]',
  },
};

function getColor(categoryKey) {
  return CATEGORY_COLORS[categoryKey] || {
    headerBg: 'from-stone-500 to-stone-600',
    bar: 'bg-stone-500',
    text: 'text-stone-600',
  };
}

const CATEGORY_LABELS = {
  gi: { kanji: '技', subtitle: 'フォーム・技術' },
  tai: { kanji: '体', subtitle: 'フィジカル' },
  shin: { kanji: '心', subtitle: 'メンタル' },
};

/** 0〜100点の短い見方。心・技・体の内訳で共通に使う。 */
export function scoreEvaluation(score: number): string {
  const value = Math.max(0, Math.min(100, Math.round(score)));
  if (value >= 80) return `とても良いです（${value}点）。この調子を保ちましょう。`;
  if (value >= 60) return `平均的です（${value}点）。さらに改善できます。`;
  if (value >= 40) return `もう少しです（${value}点）。意識して取り組みましょう。`;
  return `これから伸ばせます（${value}点）。少しずつ取り組みましょう。`;
}

export default function ShinGiTaiSection({ categoryKey, categoryName, score, items }) {
  const label = CATEGORY_LABELS[categoryKey] || { kanji: '—', subtitle: categoryName };
  const color = getColor(categoryKey);

  return (
    <div className="bg-white rounded-2xl border border-stone-100 overflow-hidden">
      <div className={`bg-gradient-to-r ${color.headerBg} px-5 py-4`}>
        <div className="flex items-center justify-between text-white">
          <div className="flex items-center gap-4">
            <span className="text-4xl font-bold font-heading leading-none">{label.kanji}</span>
            <div>
              <h3 className="text-sm font-medium opacity-90">{label.subtitle}</h3>
              <p className="text-xs opacity-70">{categoryName}</p>
            </div>
          </div>
          <div className="text-right">
            <span className="text-3xl font-bold">{score}</span>
            <span className="text-sm opacity-70 ml-0.5">/100</span>
          </div>
        </div>
      </div>
      <div className="p-5 space-y-4">
        {items && items.length > 0 ? (
          items.map((item, idx) => (
            <div key={idx}>
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-medium text-stone-700">{item.name}</span>
                <span className={`text-sm font-bold ${color.text}`}>{item.score}<span className="text-xs text-stone-400 ml-0.5">/100</span></span>
              </div>
              <div className="w-full bg-stone-200 rounded-full h-2 mb-1.5">
                <div
                  className={`h-2 rounded-full transition-all duration-700 ${color.bar}`}
                  style={{ width: `${item.score}%` }}
                />
              </div>
              {item.comment && (
                <p className="text-xs text-stone-500 leading-relaxed">{item.comment}</p>
              )}
            </div>
          ))
        ) : (
          <p className="text-sm text-stone-400">データがありません</p>
        )}
      </div>
    </div>
  );
}
