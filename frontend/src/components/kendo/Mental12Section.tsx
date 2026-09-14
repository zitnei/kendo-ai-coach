// 分析結果の「心（メンタル）」の中身。
//
// 12項目のまとめかたは DIPCA.3（心理的競技能力診断検査・徳永幹雄）の5因子に合わせた。
// 出どころは2つあり、混ぜずに分けて見せる。
//   ・本人／指導者の回答（Googleフォーム）… 事実として扱う
//   ・映像からの推定（4項目）           … あくまで推定と明記する
// 答えが無い項目は、それらしい点を作らず「判定不能」と出す。
// 指導者が見るものなので、埋めることより「間違ったものを見せない」ことを優先する。
import React from 'react';
import { HelpCircle, Video, ClipboardCheck, ExternalLink } from 'lucide-react';
import { groupMental12, totalMental12 } from '@/lib/matchAnalysis';
import type { Mental12Item } from '@/lib/matchAnalysis';
import { DIPCA_URL } from '@/lib/mental12';

const BAR = 'bg-[#a86a3c]';
const TEXT = 'text-[#8a5430]';

/** 点が無い項目の見せ方をそろえる */
function Score({ score }: { score: number | null }) {
  if (score == null) {
    return <span className="text-xs text-stone-400">判定不能</span>;
  }
  return (
    <span className={`text-sm font-bold ${TEXT}`}>
      {score}<span className="text-xs text-stone-400 ml-0.5">/100</span>
    </span>
  );
}

export default function Mental12Section(
  { items, name, note, method, raw, total: rawTotal }: {
    items: Mental12Item[]; name?: string; note?: string;
    method?: 'dipca52' | 'simple12'; raw?: Record<string, number>; total?: number;
  },
) {
  if (!items || items.length === 0) return null;

  const factors = groupMental12(items);
  const total = totalMental12(items);
  const missing = items.length - total.answered;

  return (
    <div className="bg-white rounded-2xl border border-stone-100 overflow-hidden">
      <div className="bg-gradient-to-r from-[#c08552] to-[#9c5a33] px-5 py-4">
        <div className="flex items-center justify-between text-white">
          <div className="flex items-center gap-4">
            <span className="text-4xl font-bold font-heading leading-none">心</span>
            <div>
              <h3 className="text-sm font-medium opacity-90">メンタル12項目</h3>
              <p className="text-xs opacity-70">
                DIPCA.3（心理的競技能力診断検査）の5因子{name ? `・回答者 ${name}` : ''}
              </p>
            </div>
          </div>
          <div className="text-right">
            {total.score == null ? (
              <span className="text-sm opacity-80">未回答</span>
            ) : (
              <>
                <span className="text-3xl font-bold">{total.score}</span>
                <span className="text-sm opacity-70 ml-0.5">/100</span>
                <p className="text-[10px] opacity-70">{total.answered}項目の平均</p>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {factors.map((f) => (
          <div key={f.factor}>
            <div className="flex items-baseline justify-between mb-2 pb-1 border-b border-stone-100">
              <span className="text-sm font-semibold text-stone-800">{f.factor}</span>
              {f.score == null ? (
                <span className="text-xs text-stone-400">判定不能</span>
              ) : (
                <span className="text-xs text-stone-500">
                  <span className={`font-bold ${TEXT}`}>{f.score}</span>
                  <span className="ml-1">（{f.answered}/{f.total}項目）</span>
                </span>
              )}
            </div>

            <div className="space-y-3 pl-1">
              {f.items.map((item) => (
                <div key={item.key}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm text-stone-700 flex items-center gap-1.5">
                      {item.label}
                      {item.score != null && (
                        item.source === 'estimated'
                          ? <Video className="h-3 w-3 text-stone-400" aria-label="映像からの推定" />
                          : <ClipboardCheck className="h-3 w-3 text-emerald-600" aria-label="本人・指導者の回答" />
                      )}
                    </span>
                    <Score score={item.score} />
                  </div>
                  <div className="w-full bg-stone-200 rounded-full h-2 mb-1">
                    {item.score != null && (
                      <div
                        className={`h-2 rounded-full transition-all duration-700 ${BAR}`}
                        style={{ width: `${item.score}%` }} />
                    )}
                  </div>
                  <p className="text-xs text-stone-500 leading-relaxed">
                    {item.basis}
                    {item.source === 'input' && raw && raw[item.key] != null && (
                      <>（4問の合計 {raw[item.key]}/20点）</>
                    )}
                  </p>
                </div>
              ))}
            </div>
          </div>
        ))}

        {note && (
          <div className="rounded-lg bg-stone-50 border border-stone-200 p-3">
            <p className="text-xs font-medium text-stone-600 mb-1">
              いま最も課題だと感じていること（本人の言葉）
            </p>
            <p className="text-sm text-stone-800 leading-relaxed">{note}</p>
          </div>
        )}

        <div className="flex gap-2 text-xs text-stone-500 leading-relaxed border-t border-stone-100 pt-3">
          <HelpCircle className="h-4 w-4 shrink-0 mt-0.5 text-stone-400" />
          <div>
            <ClipboardCheck className="inline h-3 w-3 text-emerald-600 mb-0.5" /> は本人・指導者の回答、
            <Video className="inline h-3 w-3 text-stone-400 mb-0.5 ml-1" /> は映像からの推定です。
            {missing > 0 && (
              <> 答えの無い{missing}項目は<b>判定不能</b>と出しています。
              アップロード画面の「メンタルチェックリスト」から回答を取り込むと埋まります。</>
            )}
            <p className="mt-1.5">
              {method === 'dipca52' ? (
                <>出典：DIPCA.3（心理的競技能力診断検査）の52問（12尺度×4問）で回答
                {rawTotal != null && <>・素点合計 {rawTotal}/240点</>}。
                点数は各尺度の素点（4〜20点）を0〜100に直したもので、手引書の基準表による判定ではありません。</>
              ) : (
                <>出典：DIPCA.3（心理的競技能力診断検査）の12項目を参考にした簡易版です。
                本来は1項目4問・全52問のところ、1項目1問にしています。</>
              )}
              <a href={DIPCA_URL} target="_blank" rel="noreferrer"
                 className="inline-flex items-center gap-0.5 text-brand-600 hover:underline ml-1">
                DIPCA.3について<ExternalLink className="h-3 w-3" />
              </a>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
