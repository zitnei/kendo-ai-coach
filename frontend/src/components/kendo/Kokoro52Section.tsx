// 心の自己チェック（52問・6領域）の結果。
//
// 質問・領域・めやすは剣道AIコーチが独自に作ったもの。市販の心理検査ではない。
// 点は「1問1〜5点」。領域ごとに問数がちがうので、0〜100に直した値も並べて出す。
import { Heart } from 'lucide-react';

interface Area { key: string; name: string; score: number; max: number; pct: number; level: string }
interface Props {
  data: { name?: string; total: number; maxTotal: number; pct: number; areas: Area[];
          high?: { name: string; pct: number } | null; low?: { name: string; pct: number } | null };
}

const BAR = 'h-2 rounded-full';

export default function Kokoro52Section({ data }: Props) {
  const { areas, total, maxTotal, pct, high, low } = data;
  return (
    <div className="bg-white rounded-xl border border-stone-100 p-4">
      <div className="flex items-center gap-2 mb-1">
        <Heart className="h-4 w-4 text-brand-600" />
        <h3 className="text-sm font-bold text-stone-900">心の自己チェック（52問・6領域）</h3>
        <span className="ml-auto text-xs text-stone-500">
          合計 {total} / {maxTotal}（0〜100に直すと <b className="text-stone-800">{pct}</b>）
        </span>
      </div>
      <p className="text-[11px] text-stone-500 mb-3">
        質問・領域・めやすは剣道AIコーチが独自に作ったものです。全国平均や合格の基準はありません。
        前の自分と比べるためにお使いください。
      </p>

      <div className="space-y-2">
        {areas.map((a) => (
          <div key={a.key} className="flex items-center gap-2">
            <div className="w-28 shrink-0 text-xs text-stone-700">{a.name}</div>
            <div className="flex-1 bg-stone-100 rounded-full">
              <div className={`${BAR} bg-brand-500`} style={{ width: `${Math.max(2, a.pct)}%` }} />
            </div>
            <div className="w-32 shrink-0 text-right text-xs text-stone-600 tabular-nums">
              {a.pct}％<span className="text-stone-400">（{a.score}/{a.max}）</span>
            </div>
            <div className="w-24 shrink-0 text-right text-[11px] text-stone-500">{a.level}</div>
          </div>
        ))}
      </div>

      {(high || low) && (
        <p className="mt-3 text-xs text-stone-600">
          {high && <>いちばん高い領域は <b className="text-stone-900">{high.name}</b>（{high.pct}％）。</>}
          {low && <> これから伸ばすところは <b className="text-stone-900">{low.name}</b>（{low.pct}％）。</>}
        </p>
      )}
    </div>
  );
}
