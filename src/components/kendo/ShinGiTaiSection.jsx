import React from 'react';

const CATEGORY_COLORS = {
  gi: {
    headerBg: 'from-blue-500 to-indigo-600',
    bar: 'bg-blue-500',
    text: 'text-blue-600',
  },
  tai: {
    headerBg: 'from-emerald-500 to-teal-600',
    bar: 'bg-emerald-500',
    text: 'text-emerald-600',
  },
  shin: {
    headerBg: 'from-violet-500 to-purple-600',
    bar: 'bg-violet-500',
    text: 'text-violet-600',
  },
};

function getColor(categoryKey) {
  return CATEGORY_COLORS[categoryKey] || {
    headerBg: 'from-gray-500 to-gray-600',
    bar: 'bg-gray-500',
    text: 'text-gray-600',
  };
}

const CATEGORY_LABELS = {
  gi: { kanji: '技', subtitle: 'フォーム・技術' },
  tai: { kanji: '体', subtitle: 'フィジカル' },
  shin: { kanji: '心', subtitle: 'メンタル' },
};

export default function ShinGiTaiSection({ categoryKey, categoryName, score, items }) {
  const label = CATEGORY_LABELS[categoryKey] || { kanji: '—', subtitle: categoryName };
  const color = getColor(categoryKey);

  return (
    <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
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
                <span className="text-sm font-medium text-gray-700">{item.name}</span>
                <span className={`text-sm font-bold ${color.text}`}>{item.score}<span className="text-xs text-gray-400 ml-0.5">/100</span></span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2 mb-1.5">
                <div
                  className={`h-2 rounded-full transition-all duration-700 ${color.bar}`}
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