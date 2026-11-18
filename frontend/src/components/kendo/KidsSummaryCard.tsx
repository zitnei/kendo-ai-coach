import React from 'react';
import { Loader2, Star, Target, ScrollText } from 'lucide-react';
import { useMasterComparison } from '@/components/kendo/MasterComparisonSection';
import { type IssueKey, type MasterComparison, type Phase } from '@/lib/masterCompare';
import { TEACHINGS } from '@/lib/kendoTeachings';
import { findKengoByTeaching } from '@/lib/kengoData';
import { SCIENCE_REFS } from '@/lib/kendoScience';
import { closeMark } from '@/lib/childView';
import { Furi } from '@/lib/furigana';
import { useEightDanVideo } from '@/lib/eightDanVideo';
import VideoThumbnail from '@/components/kendo/VideoThumbnail';
import type { Frame } from '@/lib/types';

// 小学生向け（こどもモード）の分析結果のいちばん上: 大きなカード1枚。
// 「よかったところ」1つ・「つぎに がんばること」1つ・先生のまねをする図・剣豪のことば・AIコーチのことば。
// 八段の先生との数字は出さない（◎○△の印だけ）。細かい結果はページの下の「おうちの人・先生むけ」にたたむ。
const KID_PHASE: Record<Phase, string> = { kamae: 'かまえ', furikaburi: 'ふりかぶり', datotsu: 'うつ しゅんかん', zanshin: 'うった あと（ざんしん）' };
const KID_GOAL: Record<IssueKey, string> = {
  small_furikaburi: 'しないを おでこより 上まで 大きく ふりかぶろう',
  big_furikaburi: 'ふりかぶりを すこし 小さくして、はやく うとう',
  bent_arms: 'うつ ときに うでを ピンと のばそう',
  lean_forward: 'からだが まえに たおれないように、こしから まえに 出よう',
  lean_back: 'からだが うしろに のこらないように、こしを まえに おくろう',
  hip_drop: 'こしの 高さを かえないで うとう',
  slow_hikitsuke: 'うったら すぐ ひだりあしを ひきつけよう',
  short_fumikomi: 'あと はんぽ、こしから まえに ふみこもう',
  kamae_lean: 'かまえの とき、せすじを まっすぐに しよう',
};
const PHASE_ORDER: Phase[] = ['kamae', 'furikaburi', 'datotsu', 'zanshin'];

export default function KidsSummaryCard({ saved, savedSelf, skeleton, aiText, technique }: {
  saved: MasterComparison | null | undefined;
  savedSelf: 0 | 1 | null | undefined;
  skeleton: Frame[] | null;
  aiText?: string | null;
  technique?: string | null;
}) {
  const { self, setSelf, mc, busy } = useMasterComparison(saved, savedSelf, skeleton);
  const video = useEightDanVideo(technique);
  const best = mc ? [...PHASE_ORDER].filter((p) => mc.phaseScores[p] != null).sort((a, b) => (mc.phaseScores[b] ?? 0) - (mc.phaseScores[a] ?? 0))[0] : null;
  const teaching = TEACHINGS.find((t) => t.id === (mc?.main ? mc.main.teaching : 'sen-nichi')) || null;
  const kengo = teaching ? findKengoByTeaching(teaching as any) : null;
  const slide = mc?.main?.science ? SCIENCE_REFS.find((r) => r.deckSlug === mc.main!.science[0] && r.slideNum === mc.main!.science[1]) : null;
  const slideUrl = slide ? `/slides/${slide.deckSlug}/${String(slide.slideNum).padStart(2, '0')}.jpg` : null;

  return (
    <section className="rounded-3xl border-4 border-amber-200 bg-white p-4 sm:p-6 space-y-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold text-stone-900">きょうの ふりかえり</h2>
        {skeleton && (
          <div className="flex items-center gap-1 text-sm" role="group" aria-label="じぶんは どっち">
            <span className="text-stone-500 mr-1">じぶん:</span>
            {[0, 1].map((r) => (
              <button key={r} onClick={() => setSelf(r as 0 | 1)}
                className={`rounded-full px-3 py-1 font-bold border-2 ${self === r ? (r ? 'bg-blue-600 border-blue-600 text-white' : 'bg-red-600 border-red-600 text-white') : 'border-stone-300 text-stone-600'}`}>
                {r ? '② あお' : '① あか'}
              </button>
            ))}
          </div>
        )}
      </div>

      {busy ? (
        <p className="text-base text-stone-500 flex items-center gap-1.5"><Loader2 className="h-5 w-5 animate-spin" />しらべています…</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl bg-amber-50 p-4">
              <p className="flex items-center gap-1.5 text-sm font-bold text-amber-700"><Star className="h-5 w-5 fill-amber-400 text-amber-500" />よかった ところ</p>
              <p className="mt-1 text-lg font-bold text-stone-900 leading-relaxed">
                {best ? `${KID_PHASE[best]}が はちだんの せんせいに ちかいよ！` : 'さいごまで しっかり うてたね！'}
              </p>
            </div>
            <div className="rounded-2xl bg-sky-50 p-4">
              <p className="flex items-center gap-1.5 text-sm font-bold text-sky-700"><Target className="h-5 w-5" />つぎに がんばること（ひとつだけ）</p>
              <p className="mt-1 text-lg font-bold text-stone-900 leading-relaxed">
                {mc?.main ? KID_GOAL[mc.main.key] : 'いまの かたちで、たくさん けいこ しよう'}
              </p>
            </div>
          </div>

          {mc && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center" aria-label="せんせいに ちかい ところ">
              {PHASE_ORDER.map((p) => {
                const m = closeMark(mc.phaseScores[p]);
                return (
                  <div key={p} className="rounded-xl border border-stone-100 py-2">
                    <p className="text-2xl font-bold text-amber-600">{m.mark}</p>
                    <p className="text-[11px] text-stone-600 leading-tight">{KID_PHASE[p]}</p>
                  </div>
                );
              })}
            </div>
          )}

          {slideUrl && (
            <a href={slideUrl} target="_blank" rel="noopener noreferrer" className="block rounded-2xl border border-sky-100 bg-sky-50/50 p-3">
              <p className="text-sm font-bold text-sky-800 mb-2">せんせいの まねを してみよう（え を おすと 大きく なるよ）</p>
              <img src={slideUrl} alt={slide!.deckTitle} loading="lazy" className="w-full rounded-xl aspect-video object-cover bg-stone-100" />
            </a>
          )}

          {video.url && (
            <div className="rounded-2xl border border-amber-100 bg-amber-50/40 p-3">
              <p className="text-sm font-bold text-amber-800 mb-2">はちだんの せんせいの どうがを みてみよう</p>
              <VideoThumbnail url={video.url} title={video.title} />
              <p className="text-xs text-stone-600 mt-1.5">{video.master || video.title}</p>
            </div>
          )}

          {teaching && (
            <blockquote className="rounded-2xl bg-[#faf6ee] border-l-4 border-l-[#b08a3e] p-4">
              <p className="flex items-center gap-1.5 text-sm font-bold text-[#8a6a2a]"><ScrollText className="h-4 w-4" />むかしの めいじん{kengo ? `（${kengo.name}）` : ''}の ことば</p>
              <p className="mt-1 text-base font-bold text-stone-900"><Furi>{`「${teaching.text}」`}</Furi></p>
              <p className="mt-1 text-sm text-stone-700 leading-relaxed"><Furi>{teaching.modern}</Furi></p>
            </blockquote>
          )}

          {aiText && (
            <div className="rounded-2xl bg-brand-50/60 p-4">
              <p className="text-sm font-bold text-brand-700 mb-1">AIコーチから</p>
              <p className="text-base text-stone-800 leading-relaxed whitespace-pre-wrap"><Furi>{aiText}</Furi></p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
