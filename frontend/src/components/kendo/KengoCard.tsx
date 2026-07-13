import React from 'react';
import { Scroll, ExternalLink, Quote, BookOpen } from 'lucide-react';

// 剣豪1人ぶんのカード（人物・エピソード・心得・古文書・リンク）
export function KengoCard({ kengo }) {
  return (
    <div className="bg-white rounded-2xl border border-stone-100 p-5 sm:p-6 shadow-sm flex flex-col gap-4">
      {/* 見出し */}
      <div>
        <div className="flex items-baseline gap-2 flex-wrap">
          <h3 className="font-display text-xl font-bold text-stone-900">{kengo.name}</h3>
          <span className="text-xs text-stone-400">{kengo.reading}・{kengo.years}</span>
        </div>
        <div className="mt-1 flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold text-brand-700 bg-brand-50 px-2.5 py-0.5 rounded-full">{kengo.epithet}</span>
          {kengo.school && <span className="text-xs text-stone-500">流派：{kengo.school}</span>}
        </div>
      </div>

      {/* エピソード */}
      <p className="text-sm leading-relaxed text-stone-600">{kengo.episode}</p>

      {/* 心得（名言） */}
      {kengo.teachings.length > 0 && (
        <div className="space-y-2">
          {kengo.teachings.map((tc, i) => (
            <div key={i} className="bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] text-[#ece3d0] rounded-xl p-4">
              <div className="flex items-center gap-1.5 mb-1.5">
                <Quote className="h-3.5 w-3.5 text-[#e9c87a]" />
                <span className="text-[10px] tracking-[0.2em] text-[#e9c87a]">心得</span>
                <span className="text-[10px] text-stone-400 ml-1">{tc.source}</span>
              </div>
              <p className="font-display text-base leading-relaxed text-white mb-1">「{tc.text}」</p>
              {tc.modern && <p className="text-xs leading-relaxed text-[#c2cad8]">{tc.modern}</p>}
            </div>
          ))}
        </div>
      )}

      {/* 古文書 */}
      {kengo.documents.length > 0 && (
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-700 mb-1.5">
            <Scroll className="h-3.5 w-3.5 text-brand-500" /> 残っている古文書・兵法書
          </div>
          <div className="flex flex-wrap gap-1.5">
            {kengo.documents.map((doc, i) => (
              <span key={i} className="text-xs text-stone-600 bg-stone-50 border border-stone-100 px-2.5 py-1 rounded-lg">{doc}</span>
            ))}
          </div>
        </div>
      )}

      {/* リンク（外部・出典） */}
      {kengo.links.length > 0 && (
        <div className="mt-auto pt-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-700 mb-1.5">
            <BookOpen className="h-3.5 w-3.5 text-brand-500" /> もっと知る（外部サイト）
          </div>
          <div className="flex flex-col gap-1.5">
            {kengo.links.map((lnk, i) =>
              lnk.kind === 'aozora' ? (
                <a
                  key={i}
                  href={lnk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 self-start rounded-xl bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] pl-2 pr-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:from-[#22385a] hover:to-[#14213a] transition-colors"
                >
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#e9c87a]/15 px-1.5 py-0.5 text-[10px] tracking-[0.15em] text-[#e9c87a]">
                    <Scroll className="h-3 w-3" />古文書
                  </span>
                  <span>{lnk.label}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-60" />
                </a>
              ) : (
                <a
                  key={i}
                  href={lnk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm text-brand-700 hover:text-brand-800 hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  {lnk.label}
                </a>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// 複数の剣豪カードをグリッドで並べる + 出典/ライセンスの注記
export function KengoGrid({ items }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {items.map((k) => (
          <KengoCard key={k.id} kengo={k} />
        ))}
      </div>
      <p className="text-[11px] leading-relaxed text-stone-400">
        ※ 心得（名言）は著者が江戸初期までに没したパブリックドメインの原文、エピソードは史実の要約です。
        外部リンク先の Wikipedia は CC BY-SA 4.0（出典明記で商用利用可）、その他は各公式サイト・Wikisource／青空文庫（パブリックドメイン）です。
      </p>
    </div>
  );
}

export default KengoCard;
