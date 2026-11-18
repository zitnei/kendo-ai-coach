import React, { useMemo } from 'react';
import { TrendingUp, TrendingDown, Minus, HelpCircle } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { masterGrowth, type Verdict } from '@/lib/masterGrowth';

// 1年分の分析から「八段の先生との近さ」の推移と、伸びたかの判定を出す（lib/masterGrowth.ts）。
const V: Record<Verdict, { label: string; cls: string; Icon: any }> = {
  up: { label: '伸びた', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', Icon: TrendingUp },
  down: { label: '下がった', cls: 'bg-red-50 text-red-800 border-red-200', Icon: TrendingDown },
  flat: { label: 'はっきりした差はまだ無い', cls: 'bg-stone-50 text-stone-700 border-stone-200', Icon: Minus },
  unknown: { label: 'まだ判断できない', cls: 'bg-stone-50 text-stone-500 border-stone-200', Icon: HelpCircle },
};

export default function MasterGrowthSection({ analyses }: { analyses: any[] }) {
  const g = useMemo(() => masterGrowth(analyses), [analyses]);
  const v = V[g.verdict];
  return (
    <section className="rounded-2xl border border-brand-200 bg-white p-4 sm:p-5 space-y-3">
      <div>
        <h3 className="font-bold text-stone-900">八段の先生との近さ — 1年の成長</h3>
        <p className="text-xs text-stone-500">この1年の分析（{g.points.length}回）で、打突を八段の先生と比べた結果の移り変わり</p>
      </div>
      <div className={`flex items-start gap-2 rounded-xl border p-3 ${v.cls}`}>
        <v.Icon className="h-5 w-5 shrink-0 mt-0.5" />
        <div>
          <p className="font-bold">{v.label}</p>
          <p className="text-sm leading-relaxed">{g.reason}</p>
          {g.before && g.after && (
            <p className="text-[11px] mt-1 opacity-80">最初の時期 {g.before.from}〜{g.before.to}: {g.before.mean}点（{g.before.n}本） → 最近 {g.after.from}〜{g.after.to}: {g.after.mean}点（{g.after.n}本）</p>
          )}
        </div>
      </div>
      {g.points.length >= 2 && (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={g.points} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis domain={[50, 100]} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line type="monotone" dataKey="overall" name="全体" stroke="#9a6b1f" strokeWidth={2.5} dot />
              <Line type="monotone" dataKey="furikaburi" name="振りかぶり" stroke="#7d8a52" dot={false} />
              <Line type="monotone" dataKey="datotsu" name="打つ瞬間" stroke="#b91d23" dot={false} />
              <Line type="monotone" dataKey="zanshin" name="残心" stroke="#2563eb" dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      {g.issues.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-stone-600 mb-1">直す所が出た割合（打突のうち）</p>
          <ul className="space-y-1">
            {g.issues.slice(0, 5).map((x) => (
              <li key={x.key} className="flex flex-wrap items-center gap-x-2 text-sm">
                <span className="text-stone-800">{x.title}</span>
                <span className="tabular-nums text-stone-500">{x.before}% → {x.after}%</span>
                <span className={`text-[11px] rounded-full px-2 border ${V[x.verdict === 'up' ? 'up' : x.verdict].cls}`}>
                  {x.verdict === 'up' ? '直ってきた' : x.verdict === 'down' ? '増えた' : x.verdict === 'flat' ? '変わらない' : '判断できない'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-[10px] text-stone-400 leading-relaxed">
        たまたまの上下で「伸びた」と言わないよう、打突1本ずつのばらつきを見て、差がはっきりしているときだけ判定します。
        撮る向き・距離をそろえるほど正確になります。
      </p>
    </section>
  );
}
