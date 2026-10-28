import React from 'react';
import { Users, Info } from 'lucide-react';

// 選手①(左)・選手②(右)の別に、動画内で各アクションを何回できたかを数えて並べる。
// 数えられるもの（技種・好機・攻め/打つ/決める・間合）は数値、1カメラの骨格だけでは判定できない
// もの（観る力・中心・時間・心）は「判定困難」と明示する。すべて推定。
const sumTech = (t: any) => (t ? (t.men || 0) + (t.kote || 0) + (t.do || 0) : 0);

type RowDef = { label: string; get?: (m: any) => number | string; hard?: boolean; reference?: boolean };
const GROUPS: { title: string; rows: RowDef[] }[] = [
  {
    title: '技の種類',
    rows: [
      { label: '仕掛け技', get: (m) => sumTech(m.byCategory.shikake), reference: true },
      { label: '応じ技', get: (m) => sumTech(m.byCategory.oji), reference: true },
      { label: '引き技', get: (m) => sumTech(m.byCategory.hiki), reference: true },
    ],
  },
  {
    title: '打突の好機',
    rows: [
      { label: '出頭', hard: true }, { label: '居付いたところ', hard: true }, { label: '受けたところ', hard: true }, { label: '打った後', hard: true }, { label: '下がったところ', hard: true },
    ],
  },
  {
    title: '剣道の力',
    rows: [
      { label: '観る力（観察・洞察）', hard: true },
      { label: '動かす力（攻め）', hard: true }, { label: '打つ力（打突）', hard: true }, { label: '決める力（残心）', hard: true },
    ],
  },
  {
    title: '駆け引きの4ポイント',
    rows: [
      { label: '中心', hard: true },
      { label: '間合（平均距離）', get: (m) => (m.maai == null ? '—' : m.maai), reference: true },
      { label: '時間（タイミング）', hard: true },
      { label: '心・メンタル・戦術', hard: true },
    ],
  },
];

function Cell({ m, row }: { m: any; row: RowDef }) {
  if (row.hard) return <span className="text-[11px] text-stone-500">判定困難（測定中）</span>;
  if (!m) return <span className="text-stone-300">—</span>;
  const v = row.get!(m);
  return <span className="font-bold text-stone-800">{v}{row.reference&&<small className="ml-1 font-normal text-amber-700">参考</small>}</span>;
}

export default function PlayerCountsSection({ playerCounts }: { playerCounts?: any }) {
  if (!playerCounts || !playerCounts.left) return null;
  const { left, right, hasRight } = playerCounts;

  return (
    <section className="bg-white rounded-2xl border border-stone-100 p-4 sm:p-6">
      <div className="flex items-center justify-between gap-2 mb-1">
        <h3 className="font-bold text-stone-900 flex items-center gap-2">
          <Users className="h-4 w-4 text-brand-600" /> 選手別カウント（左右）
        </h3>
        <span className="text-[10px] bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium">動画からの推定</span>
      </div>
      <p className="text-xs text-stone-400 mb-3">
        動画内で各アクションを何回できたかを、選手①(左)・選手②(右)別に数えます。
        {!hasRight && '（相手＝選手②が動画に写っていないため、左のみ）'}
      </p>

      <div className="space-y-4">
        {GROUPS.map((g) => (
          <div key={g.title}>
            <p className="text-xs font-semibold text-brand-700 mb-1">{g.title}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[300px]">
                <thead>
                  <tr className="text-[11px] text-stone-400">
                    <th className="text-left font-normal py-1"></th>
                    <th className="font-normal py-1 w-20 text-center">選手①(左)</th>
                    {hasRight && <th className="font-normal py-1 w-20 text-center">選手②(右)</th>}
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((row) => (
                    <tr key={row.label} className="border-t border-stone-100">
                      <td className="text-left text-stone-600 py-1.5 pr-2">{row.label}</td>
                      <td className="text-center py-1.5"><Cell m={left} row={row} /></td>
                      {hasRight && <td className="text-center py-1.5"><Cell m={right} row={row} /></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>

      <p className="text-[10px] text-stone-400 leading-relaxed border-t border-stone-100 pt-3 mt-4 flex items-start gap-1.5">
        <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        技種・好機・攻め/打つ/決めるは骨格の動きからの推定カウントです。観る力・中心・時間・心は、竹刀・当たり判定・相手の意図が要るため1カメラの骨格だけでは数えられず「判定困難」と表示しています。
      </p>
    </section>
  );
}
