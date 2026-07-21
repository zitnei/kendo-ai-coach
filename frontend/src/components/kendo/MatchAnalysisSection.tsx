import React from 'react';
import { Swords, Info } from 'lucide-react';
import type { MatchAnalysis } from '@/lib/matchAnalysis';

const ABILITY = [
  { key: 'miru', label: '観る力', color: 'bg-[#477CB0]' },
  { key: 'semeru', label: '攻める力', color: 'bg-[#B91D23]' },
  { key: 'utsu', label: '打つ力', color: 'bg-[#DABA1F]' },
  { key: 'kimeru', label: '決める力', color: 'bg-[#90317B]' },
  { key: 'mamoru', label: '守る力', color: 'bg-[#6D924F]' },
] as const;

const CHANCE = [
  { key: 'debana', label: '出頭' },
  { key: 'itsuki', label: '居つき' },
  { key: 'uke', label: '受け止め' },
  { key: 'ato', label: '打った後' },
  { key: 'sagari', label: '下がり' },
] as const;

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="bg-stone-50 rounded-xl p-3 text-center">
      <p className="text-2xl font-bold text-stone-900 leading-none">{value}</p>
      <p className="text-xs text-stone-500 mt-1">{label}</p>
      {sub && <p className="text-[10px] text-stone-400">{sub}</p>}
    </div>
  );
}

export default function MatchAnalysisSection({ match }: { match?: MatchAnalysis & { abilities?: any } }) {
  if (!match) return null;
  const ab = match.abilities || {};
  const bc = match.byCategory;

  return (
    <section className="bg-white rounded-2xl border border-stone-100 p-4 sm:p-6 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-stone-900 flex items-center gap-2">
          <Swords className="h-4 w-4 text-brand-600" /> 試合分析
        </h3>
        <span className="text-[10px] bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium">動画からの推定</span>
      </div>

      {/* 打突回数 + 技の種類（簡易） */}
      <div>
        <p className="text-xs font-semibold text-stone-600 mb-2">打突（振り）の回数・技の種類<span className="text-[10px] text-stone-400 font-normal">（{match.durationSec}秒中／推定）</span></p>
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          <Stat label="総打突数" value={match.strikeCount} />
          <Stat label="面" value={match.bySimple.men} />
          <Stat label="小手" value={match.bySimple.kote} />
          <Stat label="胴" value={match.bySimple.do} />
          <Stat label="小手面" value={match.bySimple.kotemen} />
        </div>
      </div>

      {/* 3分類 × 技 */}
      <div>
        <p className="text-xs font-semibold text-stone-600 mb-2">3分類 × 技（推定）</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-center border-collapse min-w-[320px]">
            <thead>
              <tr className="text-xs text-stone-400">
                <th className="text-left font-normal py-1"></th><th className="font-normal">面</th><th className="font-normal">小手</th><th className="font-normal">胴</th>
              </tr>
            </thead>
            <tbody>
              {[
                { key: 'shikake', label: '仕掛け技（自分から）' },
                { key: 'oji', label: '応じ技（相手に応じて）' },
                { key: 'hiki', label: '引き技（鍔迫り合いから）' },
              ].map((r) => {
                const row = (bc as any)[r.key];
                return (
                  <tr key={r.key} className="border-t border-stone-100">
                    <td className="text-left text-xs text-stone-600 py-1.5">{r.label}</td>
                    <td className="font-semibold text-stone-800">{row.men}</td>
                    <td className="font-semibold text-stone-800">{row.kote}</td>
                    <td className="font-semibold text-stone-800">{row.do}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 打突の好機 */}
      <div>
        <p className="text-xs font-semibold text-stone-600 mb-2">打突の好機（5つのチャンス・推定）</p>
        {match.hasOpponent ? (
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {CHANCE.map((c) => <Stat key={c.key} label={c.label} value={(match.chances as any)[c.key]} />)}
            <Stat label="その他" value={match.chances.unknown} />
          </div>
        ) : (
          <p className="text-xs text-stone-400 bg-stone-50 rounded-lg p-3 flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5 shrink-0" /> 相手が動画に写っていないため、好機は判定できません（相手の骨格が必要です）。
          </p>
        )}
      </div>

      {/* 5つの力 */}
      <div>
        <p className="text-xs font-semibold text-stone-600 mb-2">5つの力（スコア）</p>
        <div className="space-y-2">
          {ABILITY.map((a) => {
            const v = Number.isFinite(ab[a.key]) ? ab[a.key] : 0;
            return (
              <div key={a.key} className="flex items-center gap-2">
                <span className="text-xs text-stone-600 w-16 shrink-0">{a.label}</span>
                <div className="flex-1 bg-stone-100 rounded-full h-2.5">
                  <div className={`h-2.5 rounded-full transition-all duration-700 ${a.color}`} style={{ width: `${v}%` }} />
                </div>
                <span className="text-sm font-bold text-stone-800 w-9 text-right">{v}</span>
              </div>
            );
          })}
        </div>
      </div>

      <p className="text-[10px] text-stone-400 leading-relaxed border-t border-stone-100 pt-3">
        ※ 技の種類・3分類・好機は1カメラのポーズ推定からの<b>推定値（参考）</b>です。竹刀・当たり判定・相手の状態は捉えられないため、実際と異なる場合があります。打突回数・5つの力は骨格の動きから算出しています。
      </p>
    </section>
  );
}
