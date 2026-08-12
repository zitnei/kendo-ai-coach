import React from 'react';
import { Eye, Info } from 'lucide-react';

// 骨格が取れなかった理由の表示名と色。
// 「解析の失敗」と「そもそも映っていない」を区別して伝えるのが目的。
const REASONS: { key: string; label: string; note: string; color: string }[] = [
  { key: 'tracked', label: '骨格を取得', note: '分析に使えたフレーム', color: 'bg-emerald-500' },
  { key: 'interpolated', label: '重なり中（位置を推定）', note: '鍔迫り合いの間は前後の位置から推定して表示', color: 'bg-amber-300' },
  { key: 'clinch', label: '相手と重なって見えない', note: '鍔迫り合いなど、相手と密着して隠れている', color: 'bg-amber-500' },
  { key: 'occluded', label: '他の人に隠れて見えない', note: '審判などが手前を横切っている', color: 'bg-orange-500' },
  { key: 'out_of_view', label: '画面の外', note: 'カメラの写る範囲から出ている', color: 'bg-stone-400' },
  { key: 'undetected', label: '検出できず', note: '映っているはずだが見つけられなかった', color: 'bg-red-400' },
  { key: 'unknown', label: '判定できず', note: '試合開始前など、比較する材料が無い', color: 'bg-stone-300' },
  { key: 'not_filmed', label: '対象外（写っていない）', note: 'カメラを下ろした後など、選手が画角に入っていない', color: 'bg-stone-200' },
];

export default function VisibilitySection({ visibility, playerLabel }: { visibility?: any; playerLabel?: string }) {
  if (!visibility || !visibility.total) return null;
  const { total, trackedRate, visibleRate, counts } = visibility;
  const rows = REASONS
    .map((r) => ({ ...r, n: counts?.[r.key] || 0 }))
    .filter((r) => r.n > 0);
  if (!rows.length) return null;

  // 「見えていないので分析できない」分（＝解析の失敗ではない）
  const hidden = (counts?.clinch || 0) + (counts?.occluded || 0) + (counts?.out_of_view || 0);
  // 見えていたフレームだけで見た精度。隠れている分を分母から外した、解析そのものの成績。
  const mainRate = visibleRate != null ? visibleRate : trackedRate;

  return (
    <section className="bg-white rounded-2xl border border-stone-100 p-4 sm:p-6 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-bold text-stone-900 flex items-center gap-2">
          <Eye className="h-4 w-4 text-brand-600" /> 骨格の取得精度
          {playerLabel && (
            <span className="text-xs font-semibold text-brand-700 bg-brand-50 border border-brand-100 px-2 py-0.5 rounded-full">{playerLabel}</span>
          )}
        </h3>
        <div className="text-right shrink-0">
          <p className="text-2xl font-bold text-brand-700 leading-none">
            {mainRate}<span className="text-xs text-stone-500 font-normal">%</span>
          </p>
          <p className="text-[10px] text-stone-400 mt-0.5">映っていた区間のうち</p>
          {visibleRate != null && (
            <p className="text-[10px] text-stone-400">動画全体では {trackedRate}%</p>
          )}
        </div>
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
          動画全体の{Math.round((hidden / total) * 100)}%は、選手が相手や審判に隠れてカメラに写っていない区間です。
          写っていないものは解析できないため、上の精度はこの分を除いた「見えていた区間」で計算しています
          （分析結果自体も見えていた区間に基づきます）。
          1組だけを近くから撮ると、隠れる区間を大きく減らせます。
        </p>
      )}
    </section>
  );
}
