import React from 'react';

function getScoreColor(score) {
  if (score >= 80) return 'text-emerald-600';
  if (score >= 60) return 'text-amber-500';
  return 'text-red-500';
}

function getScoreBg(score) {
  if (score >= 80) return 'bg-emerald-50 border-emerald-200';
  if (score >= 60) return 'bg-amber-50 border-amber-200';
  return 'bg-red-50 border-red-200';
}

function getBarColor(score) {
  if (score >= 80) return 'bg-emerald-500';
  if (score >= 60) return 'bg-amber-500';
  return 'bg-red-500';
}

export default function PhaseCard({ phaseNum, name, score, items, good, improve }) {
  return (
    <div className={`rounded-xl border p-4 ${getScoreBg(score)} transition-all hover:shadow-md`}>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-stone-900 text-white text-xs font-bold">
            {phaseNum}
          </span>
          <span className="text-sm font-medium text-stone-700">{name}</span>
        </div>
        <span className={`text-2xl font-bold ${getScoreColor(score)}`}>{score}</span>
      </div>
      <div className="w-full bg-stone-200 rounded-full h-2 mb-3">
        <div
          className={`h-2 rounded-full transition-all duration-700 ${getBarColor(score)}`}
          style={{ width: `${score}%` }}
        />
      </div>
      {good && (
        <div className="mb-2">
          <p className="text-xs font-semibold text-emerald-700 mb-0.5">良い点</p>
          <p className="text-xs text-stone-600 leading-relaxed">{good}</p>
        </div>
      )}
      {improve && (
        <div>
          <p className="text-xs font-semibold text-amber-700 mb-0.5">改善点</p>
          <p className="text-xs text-stone-600 leading-relaxed">{improve}</p>
        </div>
      )}
      {items && Object.keys(items).length > 0 && (
        <div className="space-y-1.5 mt-2">
          {Object.entries(items).map(([label, val]) => (
            <div key={label} className="flex items-center justify-between text-xs">
              <span className="text-stone-500">{label}</span>
              <div className="flex items-center gap-2">
                <div className="w-16 bg-stone-200 rounded-full h-1.5">
                  <div
                    className={`h-1.5 rounded-full ${getBarColor(val)}`}
                    style={{ width: `${val}%` }}
                  />
                </div>
                <span className={`font-semibold w-7 text-right ${getScoreColor(val)}`}>{val as any}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}