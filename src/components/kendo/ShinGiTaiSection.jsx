import React from 'react';

function getScoreColor(score) {
  if (score >= 80) return 'text-emerald-600';
  if (score >= 60) return 'text-amber-500';
  return 'text-red-500';
}

function getBarColor(score) {
  if (score >= 80) return 'bg-emerald-500';
  if (score >= 60) return 'bg-amber-500';
  return 'bg-red-500';
}

function getHeaderBg(score) {
  if (score >= 80) return 'from-emerald-500 to-teal-600';
  if (score >= 60) return 'from-amber-500 to-orange-600';
  return 'from-rose-500 to-red-600';
}

const CATEGORY_LABELS = {
  gi: { kanji: '技', subtitle: 'フォーム・技術' },
  tai: { kanji: '体', subtitle: 'フィジカル' },
  shin: { kanji: '心', subtitle: 'メンタル' },
};

export default function ShinGiTaiSection({ categoryKey, categoryName, score, items }) {
  const label = CATEGORY_LABELS[categoryKey] || { kanji: '—', subtitle: categoryName };

  return (
    <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
      <div className={`bg-gradient-to-r ${getHeaderBg(score)} px-5 py-4`}>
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
                <span className="text-sm font-medium text-gray-700">{item.name}</span>
                <span className={`text-sm font-bold ${getScoreColor(item.score)}`}>{item.score}<span className="text-xs text-gray-400 ml-0.5">/100</span></span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2 mb-1.5">
                <div
                  className={`h-2 rounded-full transition-all duration-700 ${getBarColor(item.score)}`}
                  style={{ width: `${item.score}%` }}
                />
              </div>
              {item.comment && (
                <p className="text-xs text-gray-500 leading-relaxed">{item.comment}</p>
              )}
            </div>
          ))
        ) : (
          <p className="text-sm text-gray-400">データがありません</p>
        )}
      </div>
    </div>
  );
}