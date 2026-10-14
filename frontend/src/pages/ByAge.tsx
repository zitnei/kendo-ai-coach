// イラストでわかる年代別剣道。小学生・中学生・高校生・一般 を上で切り替える。
// イラストは public/illustrations/by-age/ に置き、lib/kendoByAge.ts の images に名前を足すと出る（無ければ「イラスト準備中」）。
import React, { useState } from 'react';
import { PersonStanding, Image as ImageIcon, ExternalLink } from 'lucide-react';
import { AGE_GROUPS, BY_AGE_SOURCES, type AgeGroup } from '@/lib/kendoByAge';
import NinePanelImage from '@/components/kendo/NinePanelImage';
// 絵の全体はライトボックスで開く（拡大・ピンチ・スワイプで前後の絵）
import Lightbox from 'yet-another-react-lightbox';
import Zoom from 'yet-another-react-lightbox/plugins/zoom';
import Counter from 'yet-another-react-lightbox/plugins/counter';
import 'yet-another-react-lightbox/styles.css';
import 'yet-another-react-lightbox/plugins/counter.css';
import { levelFor } from '@/lib/byAgeTips';

function Illustrations({ group }: { group: AgeGroup }) {
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const shown = group.images.filter((f) => !broken[f]);
  const [full, setFull] = useState(-1);
  if (!shown.length) {
    return (
      <div className="w-full aspect-[4/3] rounded-xl border-2 border-dashed border-[#ddd2bf] bg-[#faf6ee] flex flex-col items-center justify-center text-stone-400">
        <ImageIcon className="h-10 w-10 mb-2" />
        <p className="text-sm font-semibold">{group.title}のイラスト準備中</p>
      </div>
    );
  }
  return (
    // 2枚以上あるときは、PCでは横に2つ並べる（スマホは縦のまま）
    <div className={shown.length > 1 ? 'grid gap-3 md:grid-cols-2' : 'space-y-3'}>
      {/* 1〜9のマスを押すと、そのマスを拡大して詳しく説明する → components/kendo/NinePanelImage.tsx */}
      {shown.map((f, i) => (
        <NinePanelImage
          key={f}
          file={f}
          alt={`${group.title}の剣道（イラスト${shown.length > 1 ? ` ${i + 1}` : ''}）`}
          level={levelFor(group.key)}
          eager={i === 0}
          onError={() => setBroken((b) => ({ ...b, [f]: true }))}
          onOpenFull={() => setFull(i)}
        />
      ))}
      <Lightbox
        open={full >= 0}
        index={Math.max(0, full)}
        close={() => setFull(-1)}
        slides={shown.map((f, i) => ({ src: `/illustrations/by-age/${f}`, alt: `${group.title}の剣道（イラスト ${i + 1}）` }))}
        plugins={[Zoom, Counter]}
        zoom={{ maxZoomPixelRatio: 3, scrollToZoom: true }}
        carousel={{ finite: shown.length < 2 }}
        render={shown.length < 2 ? { buttonPrev: () => null, buttonNext: () => null } : undefined}
        labels={{ Previous: '前の絵', Next: '次の絵', Close: '閉じる', 'Zoom in': '拡大', 'Zoom out': '縮小' }}
      />
    </div>
  );
}

export default function ByAge() {
  const [active, setActive] = useState<AgeGroup['key']>('elementary');
  const group = AGE_GROUPS.find((g) => g.key === active) || AGE_GROUPS[0];

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 shrink-0 w-10 h-10 rounded-xl bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] flex items-center justify-center">
          <PersonStanding className="h-5 w-5 text-[#e9c87a]" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-stone-900 mb-1">イラストでわかる年代別剣道</h1>
          <p className="text-stone-500 text-sm">
            年代によって、竹刀の長さ・重さや試合の決まりが変わります。全日本剣道連盟の決まりをもとにまとめました。
          </p>
        </div>
      </div>

      {/* 小学生 / 中学生 / 高校生 / 一般 */}
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        {AGE_GROUPS.map((g) => (
          <button
            key={g.key}
            onClick={() => setActive(g.key)}
            aria-pressed={active === g.key}
            className={`rounded-xl border-2 px-1 py-2.5 sm:py-3 text-center transition-all active:translate-y-px ${
              active === g.key
                ? 'bg-stone-900 border-stone-900 text-white shadow'
                : 'bg-white border-[#ddd2bf] text-stone-700 hover:border-brand-400 hover:text-brand-700'}`}>
            <span className="block text-sm sm:text-base font-bold whitespace-nowrap">{g.title}</span>
            <span className={`block text-[10px] sm:text-xs mt-0.5 ${active === g.key ? 'text-stone-300' : 'text-stone-400'}`}>{g.ages}</span>
          </button>
        ))}
      </div>

      {/* イラストが1枚なら「絵｜決まり」の横並び。2枚以上なら、PCでは絵を横に2つ並べ、決まりはその下 */}
      <section className={group.images.length > 1 ? 'space-y-4' : 'grid gap-4 md:grid-cols-2 md:items-start'}>
        <Illustrations key={group.key} group={group} />

        <div className="bg-white rounded-2xl border border-stone-100 shadow-sm overflow-hidden">
          <div className="px-5 py-3 border-b border-stone-100 bg-[#faf6ee]">
            <h2 className="text-lg font-bold text-stone-900">{group.title}<span className="ml-2 text-xs font-normal text-stone-400">{group.ages}</span></h2>
          </div>
          <dl className="divide-y divide-stone-100">
            {group.rules.map((r) => (
              <div key={r.label} className="px-5 py-3">
                <dt className="text-xs font-semibold text-brand-700">{r.label}</dt>
                <dd className="text-sm font-bold text-stone-900 mt-0.5">{r.value}</dd>
                {r.note && <dd className="text-xs text-stone-500 mt-0.5">{r.note}</dd>}
              </div>
            ))}
          </dl>
        </div>
      </section>

      <div className="text-[11px] text-stone-400 space-y-0.5">
        <p>※ 試合時間は大会ごとに決まります。竹刀の長さの「約○cm」は1尺＝約30.3cmで計算した目安です。</p>
        {BY_AGE_SOURCES.map((s) => (
          <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="flex items-center gap-0.5 text-brand-600 hover:underline">
            出典：{s.label}<ExternalLink className="h-3 w-3" />
          </a>
        ))}
      </div>
    </div>
  );
}
