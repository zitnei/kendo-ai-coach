import React from 'react';
import { Eye, Info } from 'lucide-react';

// 骨格が取れなかった理由の表示名と色。
// 「解析の失敗」と「そもそも映っていない」を区別して伝えるのが目的。
const REASONS: { key: string; label: string; note: string; color: string }[] = [
  { key: 'tracked', label: '骨格を取得', note: '分析に使えたフレーム', color: 'bg-emerald-500' },
  { key: 'clinch', label: '相手と重なって見えない', note: '鍔迫り合いなど、相手と密着して隠れている', color: 'bg-amber-500' },
  { key: 'occluded', label: '他の人に隠れて見えない', note: '審判などが手前を横切っている', color: 'bg-orange-500' },
  { key: 'out_of_view', label: '画面の外', note: 'カメラの写る範囲から出ている', color: 'bg-stone-400' },
  { key: 'undetected', label: '検出できず', note: '映っているはずだが見つけられなかった', color: 'bg-red-400' },
  { key: 'unknown', label: '判定できず', note: '試合開始前など、比較する材料が無い', color: 'bg-stone-300' },
];

export default function VisibilitySection({ visibility, playerLabel }: { visibility?: any; playerLabel?: string }) {
  if (!visibility || !visibility.total) return null;
  const { total, trackedRate, counts } = visibility;
  const rows = REASONS
    .map((r) => ({ ...r, n: counts?.[r.key] || 0 }))
    .filter((r) => r.n > 0);
  if (!rows.length) return null;

  // 「見えていないので分析できない」分（＝解析の失敗ではない）
  const hidden = (counts?.clinch || 0) + (counts?.occluded || 0) + (counts?.out_of_view || 0);

  return (
    <section className="bg-white rounded-2xl border border-stone-100 p-4 sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-stone-900 flex items-center gap-2">
          <Eye className="h-4 w-4 text-brand-600" /> 骨格を取得できた割合
          {playerLabel && (
            <span className="text-xs font-semibold text-brand-700 bg-brand-50 border border-brand-100 px-2 py-0.5 rounded-full">{playerLabel}</span>
          )}
        </h3>
        <span className="text-lg font-bold text-brand-700">{trackedRate}<span className="text-xs text-stone-500 font-normal">%</span></span>
      </div>

      {/* 内訳を1本の帯で表す */}
      <div className="flex h-3 rounded-full overflow-hidden bg-stone-100">
        {rows.map((r) => (
          <div key={r.key} className={r.color} style={{ width: `${(r.n / total) * 100}%` }} title={`${r.label} ${r.n}フレーム`} />
        ))}
      </div>

      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.key} className="flex items-start gap-2 text-xs">
            <span className={`mt-1 h-2.5 w-2.5 rounded-full shrink-0 ${r.color}`} />
            <span className="text-stone-800 font-medium">{r.label}</span>
            <span className="text-stone-400">{r.note}</span>
            <span className="ml-auto text-stone-600 font-semibold shrink-0">
              {Math.round((r.n / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>

      {hidden > 0 && (
        <p className="text-[11px] text-stone-500 bg-stone-50 rounded-lg p-3 flex items-start gap-1.5 leading-relaxed">
          <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          このうち{Math.round((hidden / total) * 100)}%は、選手が相手や審判に隠れてカメラに写っていない区間です。
          映っていない部分は解析できないため、分析結果は「見えていた区間」に基づいています。
          1組だけを近くから撮ると、この割合を大きく減らせます。
        </p>
      )}
    </section>
  );
}
