// 分析結果の「体」: 新体力テストの採点結果。
// 左に項目別の記録と得点、右に総合評価（スマホでは総合評価を先に出す）。
import React from 'react';
import { Activity, ExternalLink } from 'lucide-react';
import { formatRecord, type FitnessResult } from '@/lib/fitnessTest';
import { fitnessComment } from '@/lib/coachAssessment';

const GRADE_COLOR: Record<string, string> = {
  A: 'bg-emerald-600', B: 'bg-lime-600', C: 'bg-amber-500', D: 'bg-orange-600', E: 'bg-red-600',
};

export default function FitnessResultSection(
  { fitness, measuredOn }: { fitness?: FitnessResult | null; measuredOn?: string },
) {
  if (!fitness) {
    return (
      <div className="bg-white rounded-2xl border border-stone-100 p-5">
        <div className="flex items-center gap-3">
          <span className="text-4xl font-bold font-heading text-stone-300 leading-none">体</span>
          <div>
            <h3 className="text-sm font-semibold text-stone-800">体力（新体力テスト）</h3>
            <p className="text-xs text-stone-500">未入力です。アップロード画面の「新体力テスト」に記録を入れると、体の点数と総合評価が出ます。</p>
          </div>
        </div>
      </div>
    );
  }

  const comment = fitnessComment(fitness);

  return (
    <div className="bg-white rounded-2xl border border-stone-100 overflow-hidden">
      <div className="bg-gradient-to-r from-[#9aa06a] to-[#6f7d4a] px-5 py-4 text-white flex items-center gap-4">
        <span className="text-4xl font-bold font-heading leading-none">体</span>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-medium opacity-90">体力（新体力テスト）</h3>
          <p className="text-xs opacity-75">
            文部科学省 新体力テスト実施要項（{fitness.bandLabel}）・{fitness.age}歳・{fitness.sex === 'male' ? '男子' : '女子'}
            {measuredOn ? `・${measuredOn} 測定` : ''}
          </p>
        </div>
        <div className="text-right">
          {fitness.score100 != null
            ? <><span className="text-3xl font-bold">{fitness.score100}</span><span className="text-sm opacity-70 ml-0.5">/100</span></>
            : <span className="text-sm opacity-80">未確定</span>}
        </div>
      </div>

      <div className="p-4 sm:p-5 grid gap-4 md:grid-cols-[1fr_13rem]">
        {/* 右: 総合評価（スマホでは先に出す） */}
        <aside className="md:order-2 rounded-xl border border-stone-200 bg-stone-50 p-4 text-center self-start">
          <p className="text-xs text-stone-500">総合評価</p>
          {fitness.grade ? (
            <span className={`mt-1 inline-flex items-center justify-center h-20 w-20 rounded-full text-white text-5xl font-bold ${GRADE_COLOR[fitness.grade]}`}>
              {fitness.grade}
            </span>
          ) : (
            <span className="mt-1 inline-flex items-center justify-center h-20 w-20 rounded-full border-2 border-dashed border-stone-300 text-stone-400 text-sm">未確定</span>
          )}
          <p className="text-[11px] text-stone-400 mt-1">A〜Eの5段階（Aが最も高い）</p>
          <p className="mt-3 text-sm text-stone-700">
            合計 <b className="text-2xl text-stone-900">{fitness.total}</b>
            <span className="text-xs text-stone-400"> / {fitness.maxTotal}点</span>
          </p>
          {fitness.fitnessAge && <p className="text-xs text-stone-600 mt-1">体力年齢 <b>{fitness.fitnessAge}</b></p>}
          {!fitness.complete && (
            <p className="text-[11px] text-amber-700 mt-2 text-left">
              未入力: {fitness.missing.join('・')}。全項目がそろうと総合評価と体の点数が出ます。
            </p>
          )}
        </aside>

        {/* 左: 項目別 */}
        <div className="md:order-1 min-w-0">
          <div className="overflow-x-auto rounded-lg border border-stone-200">
            <table className="w-full min-w-[340px] border-collapse text-sm">
              <thead>
                <tr className="bg-stone-100 text-xs text-stone-600">
                  <th className="px-3 py-2 text-left">項目</th>
                  <th className="px-3 py-2 text-right">記録</th>
                  <th className="px-3 py-2 text-left w-[40%]">得点（10点満点）</th>
                </tr>
              </thead>
              <tbody>
                {fitness.items.map((i) => (
                  <tr key={i.key} className="border-t border-stone-100">
                    <td className="px-3 py-2 text-stone-800 whitespace-nowrap">{i.label}</td>
                    <td className="px-3 py-2 text-right text-stone-600 whitespace-nowrap">
                      {i.record != null ? formatRecord(i.key, i.record) : <span className="text-stone-300">—</span>}
                    </td>
                    <td className="px-3 py-2">
                      {i.score != null ? (
                        <div className="flex items-center gap-2">
                          <div className="flex-1 bg-stone-200 rounded-full h-2">
                            <div className="h-2 rounded-full bg-[#7d8a52]" style={{ width: `${i.score * 10}%` }} />
                          </div>
                          <b className="text-[#5f6a3c] w-6 text-right">{i.score}</b>
                        </div>
                      ) : <span className="text-xs text-stone-300">未入力</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {comment && (
            <div className="mt-3 rounded-lg bg-[#f3f5ec] border border-[#dfe4cf] p-3">
              <p className="text-xs font-semibold text-[#5f6a3c] mb-1 flex items-center gap-1">
                <Activity className="h-3.5 w-3.5" /> AIコーチ（体力）
              </p>
              <p className="text-sm text-stone-700 leading-relaxed whitespace-pre-wrap">{comment}</p>
            </div>
          )}

          <a href={fitness.sourceUrl} target="_blank" rel="noreferrer"
             className="inline-flex items-center gap-0.5 text-[11px] text-brand-600 hover:underline mt-2">
            出典：文部科学省 新体力テスト実施要項（{fitness.bandLabel}）の項目別得点表・総合評価基準表<ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    </div>
  );
}
