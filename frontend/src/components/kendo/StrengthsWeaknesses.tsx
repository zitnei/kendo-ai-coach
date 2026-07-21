import React from 'react';
import { ThumbsUp, AlertTriangle, Ruler } from 'lucide-react';

// 心技体の各指標スコアと8段お手本との一致度から、「良いところ」と「よくないところ」を
// 両方、数値つきで並べて比較する。8段基準（お手本骨格・古文書の理想レンジ）で採点済みの値を使う。
const CAT_KANJI: Record<string, string> = { shin: '心', gi: '技', tai: '体' };

function Row({ item, good }: { item: any; good: boolean }) {
  const barColor = good ? '#639922' : '#BA7517';
  const textColor = good ? '#3B6D11' : '#854F0B';
  const tagBg = good ? '#eaf3de' : '#faeeda';
  return (
    <div className="flex items-center gap-2 py-1.5">
      <span className="text-[10px] w-5 h-5 rounded-full flex items-center justify-center shrink-0 font-heading"
        style={{ background: tagBg, color: textColor }}>{CAT_KANJI[item.cat] || ''}</span>
      <span className="text-sm text-stone-700 flex-1 truncate">{item.name}</span>
      <div className="w-16 bg-stone-100 rounded-full h-1.5 shrink-0">
        <div className="h-1.5 rounded-full" style={{ width: `${item.score}%`, background: barColor }} />
      </div>
      <span className="text-sm font-bold w-8 text-right shrink-0" style={{ color: textColor }}>{item.score}</span>
    </div>
  );
}

export default function StrengthsWeaknesses({ categories, templateComparison }: {
  categories?: any[];
  templateComparison?: any;
}) {
  if (!categories || !categories.length) return null;
  const items = categories.flatMap((c: any) => (c.items || []).map((i: any) => ({ ...i, cat: c.key })));
  if (!items.length) return null;
  const sorted = [...items].sort((a, b) => b.score - a.score);
  const strong = sorted.slice(0, 3);
  const weak = sorted.slice(-3).reverse(); // 低い順（一番の課題を先頭に）
  const overall = templateComparison?.overall;

  return (
    <section className="bg-white rounded-2xl border border-stone-100 p-4 sm:p-6">
      <div className="flex items-center justify-between gap-2 mb-1">
        <h3 className="font-bold text-stone-900">
          良いところ・よくないところ<span className="text-xs text-stone-400 font-normal ml-1">（8段基準・数値化）</span>
        </h3>
        {overall != null && (
          <span className="text-xs text-stone-500 flex items-center gap-1 shrink-0">
            <Ruler className="h-3.5 w-3.5 text-brand-600" />8段一致度
            <b className="text-brand-600 text-base align-middle">{overall}</b><span className="text-[10px] text-stone-400">/100</span>
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 mt-3">
        <div>
          <p className="text-xs font-semibold text-[#3B6D11] flex items-center gap-1 mb-1">
            <ThumbsUp className="h-3.5 w-3.5" /> 良いところ（8段の理想に近い）
          </p>
          {strong.map((i, idx) => <Row key={idx} item={i} good />)}
        </div>
        <div>
          <p className="text-xs font-semibold text-[#854F0B] flex items-center gap-1 mb-1">
            <AlertTriangle className="h-3.5 w-3.5" /> よくないところ（8段との差が大きい）
          </p>
          {weak.map((i, idx) => <Row key={idx} item={i} good={false} />)}
        </div>
      </div>

      {templateComparison?.tips?.length ? (
        <div className="mt-4 pt-3 border-t border-stone-100">
          <p className="text-xs font-semibold text-stone-600 mb-1">8段お手本との具体的な差</p>
          <ul className="space-y-1">
            {templateComparison.tips.slice(0, 3).map((t: string, i: number) => (
              <li key={i} className="text-sm text-stone-600 flex gap-2"><span className="text-brand-500 shrink-0">▸</span>{t}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
