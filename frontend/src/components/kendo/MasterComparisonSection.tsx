import React, { useEffect, useState } from 'react';
import { Award, ScrollText, Loader2 } from 'lucide-react';
import { compareWithMasters } from '@/lib/masterTemplate';
import { PHASE_JP, ISSUE_JP, type MasterComparison, type Phase } from '@/lib/masterCompare';
import { TEACHINGS } from '@/lib/kendoTeachings';
import { findKengoByTeaching } from '@/lib/kengoData';
import { SCIENCE_REFS } from '@/lib/kendoScience';
import type { Frame } from '@/lib/types';
import { useChildView, closeMark } from '@/lib/childView';
import { useEightDanVideo } from '@/lib/eightDanVideo';
import VideoThumbnail from '@/components/kendo/VideoThumbnail';
import TeachingSource from '@/components/kendo/TeachingSource';

// 分析結果のいちばん上: 自分の打突を、八段の先生の打突と1本ずつ比べた結果と、それに合う古文書の教え。
// 骨格がこの端末にあれば、①②どちらを自分として比べるかをその場で変えられる。
const PHASE_ORDER: Phase[] = ['kamae', 'furikaburi', 'datotsu', 'zanshin'];

/** 保存した比較を使い、自分（①②）を切り替えたら、この端末の骨格で比べ直す */
export function useMasterComparison(saved: MasterComparison | null | undefined, savedSelf: 0 | 1 | null | undefined, skeleton: Frame[] | null) {
  const [self, setSelf] = useState<0 | 1>(savedSelf === 1 ? 1 : 0);
  const [mc, setMc] = useState<MasterComparison | null>(saved || null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // 保存した結果と同じ人なら保存したものを使う。違う人を選んだら、この端末の骨格で比べ直す
    if (saved && self === (savedSelf === 1 ? 1 : 0)) { setMc(saved); return; }
    if (!skeleton) { setMc(saved || null); return; }
    let off = false; setBusy(true);
    compareWithMasters(skeleton, self).then((r) => { if (!off) setMc(r); }).finally(() => { if (!off) setBusy(false); });
    return () => { off = true; };
  }, [self, saved, savedSelf, skeleton]);
  return { self, setSelf, mc, busy };
}

export default function MasterComparisonSection({ saved, savedSelf, skeleton, technique }: {
  saved: MasterComparison | null | undefined;
  savedSelf: 0 | 1 | null | undefined;
  skeleton: Frame[] | null;
  technique?: string | null;
}) {
  const { self, setSelf, mc, busy } = useMasterComparison(saved, savedSelf, skeleton);
  const video = useEightDanVideo(technique);
  // 中学生までは、八段の先生との近さを数字で出さない（◎○△の印）
  const { noNumbers } = useChildView();

  if (!mc && !skeleton) return null;
  // 古文書は必ず1つ添える（大きなずれが無いときは、稽古を積み重ねる教え）
  const teaching = mc ? TEACHINGS.find((t) => t.id === (mc.main ? mc.main.teaching : 'sen-nichi')) || null : null;
  const kengo = teaching ? findKengoByTeaching(teaching as any) : null;
  const slide = mc?.main?.science ? SCIENCE_REFS.find((r) => r.deckSlug === mc.main!.science[0] && r.slideNum === mc.main!.science[1]) : null;

  return (
    <section className="bg-white rounded-2xl border-2 border-brand-200 p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-lg font-bold text-stone-900"><Award className="h-5 w-5 text-brand-600" />八段の先生と比べる</h2>
          <p className="text-xs text-stone-500 mt-0.5">あなたの打突を1本ずつ、八段の先生の打突（骨格の数字）と比べました{mc?.master ? `（お手本: ${mc.master}）` : ''}</p>
        </div>
        {skeleton && (
          <div className="flex items-center gap-1 text-xs" role="group" aria-label="自分はどちら">
            <span className="text-stone-500 mr-1">自分:</span>
            {[0, 1].map((r) => (
              <button key={r} onClick={() => setSelf(r as 0 | 1)}
                className={`rounded-full px-3 py-1 font-semibold border ${self === r ? (r ? 'bg-blue-600 border-blue-600 text-white' : 'bg-red-600 border-red-600 text-white') : 'border-stone-300 text-stone-600'}`}>
                {r ? '② 青' : '① 赤'}
              </button>
            ))}
          </div>
        )}
      </div>

      {busy ? (
        <p className="text-sm text-stone-500 flex items-center gap-1.5"><Loader2 className="h-4 w-4 animate-spin" />比べています…</p>
      ) : !mc ? (
        <p className="text-sm text-stone-500">先生と比べられる打突が見つかりませんでした（打突がはっきり写る動画で、もう一度試してください）。</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="col-span-2 sm:col-span-1 rounded-xl bg-brand-50 p-3 text-center">
              <p className="text-[11px] text-stone-500">先生との近さ</p>
              {noNumbers
                ? <p className="text-3xl font-bold text-brand-700">{closeMark(mc.overall).mark}<span className="block text-xs font-semibold">{closeMark(mc.overall).word}</span></p>
                : <p className="text-3xl font-bold text-brand-700">{mc.overall}<span className="text-xs text-stone-400">/100</span></p>}
              <p className="text-[10px] text-stone-400">{mc.strikes.length}本の打突で</p>
            </div>
            {PHASE_ORDER.map((p) => (
              <div key={p} className="rounded-xl border border-stone-100 p-3">
                <p className="text-[11px] text-stone-500">{PHASE_JP[p]}</p>
                {noNumbers
                  ? <p className="text-xl font-bold text-stone-800">{closeMark(mc.phaseScores[p]).mark} <span className="text-xs font-normal text-stone-500">{closeMark(mc.phaseScores[p]).word}</span></p>
                  : <>
                    <p className="text-xl font-bold text-stone-800">{mc.phaseScores[p] ?? '—'}</p>
                    <div className="h-1.5 rounded-full bg-stone-100 mt-1"><div className="h-1.5 rounded-full bg-brand-500" style={{ width: `${mc.phaseScores[p] ?? 0}%` }} /></div>
                  </>}
              </div>
            ))}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl bg-stone-900 text-white p-4">
              <p className="text-xs text-amber-300 font-semibold">次の稽古で直す所（1つだけ）</p>
              {mc.main ? (
                <>
                  <p className="text-lg font-bold mt-1">{mc.main.title}</p>
                  <p className="text-sm text-stone-200 mt-1 leading-relaxed">{mc.main.advice}</p>
                  <p className="text-[11px] text-stone-400 mt-2">{mc.strikes.length}本のうち{mc.main.count}本で見られました</p>
                </>
              ) : (
                <p className="text-sm mt-1">先生と大きくずれている所は見つかりませんでした。今の形を続けよう。</p>
              )}
              {mc.others.length > 0 && (
                <p className="text-[11px] text-stone-400 mt-2">ほかに: {mc.others.map((o) => `${o.title}（${o.count}本）`).join('、')}</p>
              )}
            </div>
            {teaching && (
              <blockquote className="rounded-xl bg-[#faf6ee] border border-[#ece2cc] border-l-4 border-l-[#b08a3e] p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[#8a6a2a]"><ScrollText className="h-3.5 w-3.5" />{mc?.main ? 'この直し所に合う剣豪の教え' : '剣豪の教え'}{kengo ? ` — ${kengo.name}` : ''}</p>
                <div className="mt-1.5"><TeachingSource teaching={teaching} tone="light" compact /></div>
                <p className="font-heading text-base text-stone-900 mt-1.5 leading-relaxed">「{teaching.text}」</p>
                <p className="text-xs text-stone-600 mt-1 leading-relaxed">{teaching.modern}</p>
                <p className="text-[10px] text-stone-400 mt-1.5">出典: {teaching.source}</p>
              </blockquote>
            )}
            {video.url && (
              <div className="md:col-span-2 grid gap-3 sm:grid-cols-[minmax(0,320px)_1fr] items-start rounded-xl border border-stone-200 p-3">
                <VideoThumbnail url={video.url} title={video.title} />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-brand-700 flex items-center gap-1"><Award className="h-3.5 w-3.5" />八段の先生のお手本動画</p>
                  <p className="text-sm font-medium text-stone-800 mt-1">{video.master || video.title}</p>
                  {video.master && <p className="text-xs text-stone-500">{video.title}</p>}
                  <p className="text-xs text-stone-600 mt-1.5 leading-relaxed">
                    {mc.main ? `「${mc.main.title}」のところを、先生の動きと見比べてみましょう。` : '先生の動きと、自分の打ちを見比べてみましょう。'}
                  </p>
                  {!video.registered && <p className="text-[10px] text-stone-400 mt-1">お手本が未登録のため、全日本剣道連盟の参考動画を出しています</p>}
                </div>
              </div>
            )}
            {slide && (
              <a href={`/slides/${slide.deckSlug}/${String(slide.slideNum).padStart(2, '0')}.jpg`} target="_blank" rel="noopener noreferrer"
                className="md:col-span-2 flex gap-3 rounded-xl border border-brand-100 bg-brand-50/50 p-3 hover:bg-brand-50">
                <img src={`/slides/${slide.deckSlug}/${String(slide.slideNum).padStart(2, '0')}.jpg`} alt={slide.deckTitle} loading="lazy"
                  className="w-32 sm:w-44 shrink-0 rounded-md object-cover aspect-video bg-stone-100" />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-brand-700">図解で確かめる — {slide.deckTitle}（{slide.slideNum}枚目）</span>
                  <span className="block text-sm text-stone-800 mt-1 leading-relaxed">「{slide.text}」</span>
                </span>
              </a>
            )}
          </div>

          <details className="rounded-xl border border-stone-100">
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-stone-700">打突ごとの結果（{mc.strikes.length}本）</summary>
            <ul className="divide-y divide-stone-100">
              {mc.strikes.map((s, i) => (
                <li key={i} className="px-3 py-2 text-xs flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span className="tabular-nums text-stone-500 w-14">{Math.floor(s.t / 60)}:{String(Math.floor(s.t % 60)).padStart(2, '0')}</span>
                  <span className="w-10 text-stone-700">{s.tech || '打突'}</span>
                  <span className="w-14 font-semibold text-stone-800">{noNumbers ? closeMark(s.score).mark : `近さ ${s.score}`}</span>
                  <span className="text-stone-600 flex-1">
                    {[
                      s.driftAt != null && s.driftPhase ? `${PHASE_JP[s.driftPhase]}（${s.driftAt > 0 ? '打って' + s.driftAt + '秒後' : s.driftAt < 0 ? '打つ' + Math.abs(s.driftAt) + '秒前' : '打つ瞬間'}）からずれ始め` : '',
                      s.issues.slice(0, 2).map((x) => ISSUE_JP[x.key].title).join('、'),
                    ].filter(Boolean).join(' ・ ') || '先生に近い'}
                  </span>
                </li>
              ))}
            </ul>
          </details>
          <p className="text-[10px] text-stone-400 leading-relaxed">
            骨格の数字（腕の高さ・肘の角度・体の傾き・腰の高さ・足幅・前に出た量）を、八段の先生の打突の平均と比べています。
            動画そのものを比べたのではありません。カメラの向き（正面・横）で少し変わります。
          </p>
        </>
      )}
    </section>
  );
}
