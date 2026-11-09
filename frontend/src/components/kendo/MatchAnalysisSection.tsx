import React, { useState } from 'react';
import { Swords, Info, CheckCircle2, Circle } from 'lucide-react';
import type { MatchAnalysis, Checklist, ChecklistGroup } from '@/lib/matchAnalysis';
import { useAuth } from '@/lib/AuthContext';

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

function Stat({ label, value, sub, reference=false }: { label: string; value: React.ReactNode; sub?: string; reference?: boolean }) {
  return (
    <div className="bg-stone-50 rounded-xl p-3 text-center">
      <p className="text-2xl font-bold text-stone-900 leading-none">{value}</p>
      <p className="text-xs text-stone-500 mt-1">{label}</p>
      {reference && <span className="text-[10px] text-amber-700">参考</span>}
      {sub && <p className="text-[10px] text-stone-400">{sub}</p>}
    </div>
  );
}

const ELEMENT = [
  { key: 'center', label: '中心', color: 'bg-[#477CB0]' },
  { key: 'distance', label: '距離', color: 'bg-[#B91D23]' },
  { key: 'timing', label: 'タイミング', color: 'bg-[#DABA1F]' },
  { key: 'mental', label: '心', color: 'bg-[#90317B]' },
] as const;

const GROUP_LABEL: Record<ChecklistGroup, string> = {
  element: '4つの争い',
  power: '崩す4つの力',
  chance: '打突の好機（5つ）',
  technique: '技の3種類',
};

function ChecklistSection({ checklist }: { checklist: Checklist }) {
  const groups: ChecklistGroup[] = ['element', 'power', 'chance', 'technique'];
  return (
    <div className="bg-stone-50 rounded-2xl p-4 space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-bold text-stone-800">できていたことチェック</p>
        <p className="text-lg font-bold text-brand-700">{checklist.total}<span className="text-xs text-stone-500 font-normal"> / {checklist.max}点</span></p>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        {groups.map((g) => {
          const items = checklist.items.filter((i) => i.group === g);
          const bg = checklist.byGroup[g];
          return (
            <div key={g}>
              <p className="text-[11px] font-semibold text-stone-500 mb-1.5">{GROUP_LABEL[g]}（{bg.total}/{bg.max}）</p>
              <ul className="space-y-1">
                {items.map((it) => (
                  <li key={it.key} className="flex items-center gap-1.5 text-xs">
                    {it.achieved
                      ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      : <Circle className="h-3.5 w-3.5 text-stone-300 shrink-0" />}
                    <span className={it.achieved ? 'text-stone-800' : 'text-stone-400'}>{it.label}</span>
                    <span className="text-[10px] text-stone-400 ml-auto">{it.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <p className="text-[10px] text-stone-400 leading-relaxed border-t border-stone-200 pt-2">
        ※ スコア系項目は60点以上、好機・技の分類はその試合中に1回でも検出されれば1点としています（しきい値は目安です）。
      </p>
    </div>
  );
}

export default function MatchAnalysisSection({ match, playerLabel }: { match?: MatchAnalysis & { abilities?: any; elements?: any; checklist?: Checklist }; playerLabel?: string }) {
  const { isAdmin } = useAuth();
  const [showRaw, setShowRaw] = useState(false);
  if (!match) return null;
  const ab = match.abilities || {};
  const bc = match.byCategory;
  const el = match.elements || {};

  return (
    <section className="bg-white rounded-2xl border border-stone-100 p-4 sm:p-6 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-stone-900 flex items-center gap-2">
          <Swords className="h-4 w-4 text-brand-600" /> 試合分析
          {playerLabel && (
            <span className="text-xs font-semibold text-brand-700 bg-brand-50 border border-brand-100 px-2 py-0.5 rounded-full">{playerLabel}</span>
          )}
        </h3>
        <span className="text-[10px] bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium">動画からの推定</span>
      </div>
      {isAdmin && <label className="flex items-center gap-2 text-xs text-stone-600"><input type="checkbox" checked={showRaw} onChange={e=>setShowRaw(e.target.checked)}/>テスト用の数値を表示</label>}

      {match.checklist && <ChecklistSection checklist={match.checklist} />}

      {/* 4つの争い：中心・距離・タイミング・心 */}
      <div>
        <p className="text-xs font-semibold text-stone-600 mb-2">4つの争い（中心・距離・タイミング・心）</p>
        <div className="space-y-2">
          {ELEMENT.map((e) => {
            // 距離は点数の欄が無いので、間合の安定度を出す。相手が写っていないと測れないので「—」（0点と誤解させない）
            const raw = e.key === 'distance' ? el.distance?.stabilityScore : (el as any)[e.key]?.score;
            const v = Number.isFinite(raw) ? raw : null;
            return (
              <div key={e.key} className="flex items-center gap-2">
                <span className="text-xs text-stone-600 w-20 shrink-0">{e.label}</span>
                <div className="flex-1 bg-stone-100 rounded-full h-2.5">
                  <div className={`h-2.5 rounded-full transition-all duration-700 ${e.color}`} style={{ width: `${v ?? 0}%` }} />
                </div>
                <span className="min-w-20 sm:min-w-32 text-right text-xs font-semibold text-stone-700">{e.key==='distance' ? <>{showRaw ? (v ?? '—') : '参考'}</> : <>{showRaw ? (v ?? '—') : '判定困難（測定中）'}</>}</span>
              </div>
            );
          })}
        </div>
        {el.distance?.value != null ? (
          <p className="text-[11px] text-stone-500 mt-2">
            {/* 古い分析には帯や安定度が無いことがある。空のかっこを出さない */}
            間合 <span className="text-amber-700">参考</span>：<span className="font-semibold text-stone-700">{el.distance.zone || `平均距離 ${el.distance.value}`}</span>
            {el.distance.stabilityScore != null && <>（安定度 {el.distance.stabilityScore}）</>}／ タイミング：出頭を捉えた割合 {el.timing?.debanaRate != null ? `${Math.round(el.timing.debanaRate * 100)}%` : '—'}
          </p>
        ) : (
          <p className="text-[11px] text-stone-400 mt-2">相手が写っていないため、距離・タイミングは参考値（気迫・決断力からの代用）です。</p>
        )}
        <p className="text-[10px] text-stone-400 mt-1">※「中心」は剣先の位置までは捉えられないため、構え・姿勢・左右の均整からの代理指標です。</p>
      </div>

      {/* 打突回数 + 技の種類（簡易） */}
      <div>
        <p className="text-xs font-semibold text-stone-600 mb-2">打突（振り）の回数・技の種類<span className="text-[10px] text-stone-400 font-normal">（{match.durationSec}秒中／推定）</span></p>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          <Stat reference label="総打突数" value={match.strikeCount} />
          <Stat reference label="面" value={match.bySimple.men} />
          <Stat reference label="小手" value={match.bySimple.kote} />
          <Stat reference label="胴" value={match.bySimple.do} />
          <Stat reference label="小手面" value={match.bySimple.kotemen} />
          <Stat reference label="残心" value={match.zanshinCount} />
        </div>
      </div>

      {/* 3分類 × 技 */}
      <div>
        <p className="text-xs font-semibold text-stone-600 mb-2">3分類 × 技 <span className="font-normal text-amber-700">参考</span></p>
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
        {showRaw && match.hasOpponent ? (
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {CHANCE.map((c) => <Stat key={c.key} label={c.label} value={(match.chances as any)[c.key]} />)}
            <Stat label="その他" value={match.chances.unknown} />
          </div>
        ) : (
          <p className="text-xs text-stone-400 bg-stone-50 rounded-lg p-3 flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5 shrink-0" /> 判定困難（測定中）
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
                <span className="min-w-20 sm:min-w-32 text-right text-xs font-semibold text-stone-700">{showRaw ? v : '判定困難（測定中）'}</span>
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
