// お手本動画ページの「強豪校・監督」。大学・高校・監督の3段に分けて、学校（監督）ごとに動画を並べる。
// 動画の一覧は lib/schoolVideos.ts。
import React, { useMemo, useState } from 'react';
import VideoCard from '@/components/kendo/VideoCard';
import { SCHOOL_GROUPS, SCHOOL_KINDS, schoolVideoItems, type ClipType } from '@/lib/schoolVideos';

const TYPES: ('すべて' | ClipType)[] = ['すべて', '稽古', '試合', '紹介', '話', 'ニュース'];

export default function SchoolVideos() {
  const [active, setActive] = useState(SCHOOL_GROUPS[0].name);
  const [type, setType] = useState<'すべて' | ClipType>('すべて');
  const group = SCHOOL_GROUPS.find((g) => g.name === active) ?? SCHOOL_GROUPS[0];
  const items = useMemo(() => schoolVideoItems(group), [group]);
  const shown = type === 'すべて' ? items : items.filter((v) => v.clipType === type);
  const typesHere = TYPES.filter((t) => t === 'すべて' || items.some((v) => v.clipType === t));

  const pick = (name: string) => { setActive(name); setType('すべて'); };

  return (
    <div className="space-y-4">
      <p className="text-sm text-stone-500">
        強豪の大学・高校と、名監督の剣道動画です（YouTube）。稽古の組み立てや試合の運び方の参考にしてください。
      </p>

      {/* 大学 / 高校 / 監督 の3段 */}
      <div className="space-y-3">
        {SCHOOL_KINDS.map((kind) => (
          <div key={kind}>
            <p className="text-xs font-semibold text-stone-500 mb-1.5">{kind}</p>
            <div className="flex flex-wrap gap-2">
              {SCHOOL_GROUPS.filter((g) => g.kind === kind).map((g) => (
                <button key={g.name} onClick={() => pick(g.name)}
                  className={`px-4 py-2 text-sm font-semibold border shadow-sm transition-all rounded-lg active:translate-y-px ${
                    active === g.name
                      ? 'bg-brand-600 border-brand-700 text-white'
                      : 'bg-white/80 border-[#ddd2bf] text-stone-700 hover:bg-white hover:border-brand-400 hover:text-brand-700 hover:shadow'}`}>
                  {g.name}
                  <span className={`ml-1.5 text-xs ${active === g.name ? 'text-brand-100' : 'text-stone-400'}`}>({g.videos.length})</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* 稽古 / 試合 / 紹介 / 話 / ニュース で絞る */}
      {typesHere.length > 2 && (
        <div className="flex flex-wrap gap-2">
          {typesHere.map((t) => {
            const n = t === 'すべて' ? items.length : items.filter((v) => v.clipType === t).length;
            return (
              <button key={t} onClick={() => setType(t)}
                className={`px-3 py-1.5 text-xs font-semibold border shadow-sm transition-all rounded-md active:translate-y-px ${
                  type === t
                    ? 'bg-brand-600 border-brand-700 text-white'
                    : 'bg-white/80 border-[#ddd2bf] text-stone-700 hover:bg-white hover:border-brand-400 hover:text-brand-700'}`}>
                {t}<span className={`ml-1 ${type === t ? 'text-brand-100' : 'text-stone-400'}`}>({n})</span>
              </button>
            );
          })}
        </div>
      )}

      <section>
        <h2 className="text-base font-bold text-stone-800 mb-2">{group.name}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {shown.map((video) => (
            <VideoCard key={video.id} video={video} techniqueLabel={video.clipType}
              onDelete={undefined} onMakeTemplate={undefined} templateBusy={false}
              templateLines={undefined} onOpenSlides={() => {}} />
          ))}
        </div>
        <p className="text-[11px] text-stone-400 mt-3">
          動画は各投稿者が YouTube で公開しているものを、そのまま再生しています。
        </p>
      </section>
    </div>
  );
}
