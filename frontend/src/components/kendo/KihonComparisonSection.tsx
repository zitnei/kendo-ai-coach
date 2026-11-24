import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Swords, Loader2 } from 'lucide-react';
import { loadKihonTemplate, compareWithKihonStrike, kihonVideoUrl, type KihonComparison, type KihonStrike } from '@/lib/kihonTemplate';
import type { Frame } from '@/lib/types';
import { useChildView, closeMark } from '@/lib/childView';

// 「木刀による剣道基本技稽古法」（基本1〜9）の3Dのお手本を見て、自分の打突と比べる。
// お手本は技と動きの数字だけ（人物は入っていない）。見本の動画は顔のない人形。
// ふだんは閉じておき、開いたときだけお手本を読み込む。
export default function KihonComparisonSection({ skeleton, savedSelf }: {
  skeleton: Frame[] | null;
  savedSelf: 0 | 1 | null | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [strikes, setStrikes] = useState<KihonStrike[] | null>(null);
  const [id, setId] = useState<string>('');
  const [self, setSelf] = useState<0 | 1>(savedSelf === 1 ? 1 : 0);
  const { noNumbers } = useChildView();
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!open || strikes) return;
    let off = false;
    loadKihonTemplate().then((t) => {
      if (off) return;
      setStrikes(t?.strikes || []);
      if (t?.strikes.length) setId(t.strikes[0].id);
    });
    return () => { off = true; };
  }, [open, strikes]);

  const ref = useMemo(() => strikes?.find((s) => s.id === id) || null, [strikes, id]);
  const result: KihonComparison | null = useMemo(
    () => (ref && skeleton ? compareWithKihonStrike(skeleton, self, ref) : null),
    [ref, skeleton, self],
  );

  // 技を選んだら、見本の動画を打つ少し前から流す
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !ref) return;
    const seek = () => { v.currentTime = Math.max(0, ref.sec - 2); };
    if (v.readyState >= 1) seek(); else v.addEventListener('loadedmetadata', seek, { once: true });
    return () => v.removeEventListener('loadedmetadata', seek);
  }, [ref]);

  return (
    <details className="bg-white rounded-2xl border border-stone-200" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer px-4 sm:px-6 py-3 flex items-center gap-1.5 text-base font-bold text-stone-900">
        <Swords className="h-5 w-5 text-brand-600" />基本技のお手本（3D）と比べる
        <span className="text-xs font-normal text-stone-500 ml-1">木刀による剣道基本技稽古法・基本1〜9</span>
      </summary>
      <div className="px-4 sm:px-6 pb-5 space-y-4">
        {!strikes ? (
          <p className="text-sm text-stone-500 flex items-center gap-1.5"><Loader2 className="h-4 w-4 animate-spin" />お手本を読み込んでいます…</p>
        ) : !strikes.length ? (
          <p className="text-sm text-stone-500">お手本を読み込めませんでした。</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs text-stone-500" htmlFor="kihon-pick">比べる技</label>
              <select id="kihon-pick" value={id} onChange={(e) => setId(e.target.value)}
                className="rounded-lg border border-stone-300 px-2 py-1.5 text-sm text-stone-800 max-w-full">
                {strikes.map((s) => <option key={s.id} value={s.id}>{s.name.split('（')[0]} — {s.partJp}</option>)}
              </select>
              {skeleton && (
                <div className="flex items-center gap-1 text-xs ml-auto" role="group" aria-label="自分はどちら">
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

            {ref && (
              <div className="grid gap-3 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start">
                <div>
                  <video ref={videoRef} key={ref.kihon} src={kihonVideoUrl(ref)} controls muted playsInline loop preload="metadata"
                    className="w-full rounded-xl bg-stone-100" />
                  <p className="text-[11px] text-stone-500 mt-1">
                    {ref.name}。左＝横から、右＝ななめ前から。赤のたすき＝掛かり手（打つ人）、白＝元立ち。光る線＝剣先の通り道、光る玉＝当たる所、足もとの円＝重心。
                  </p>
                  {ref.metrics && (
                    <dl className="grid grid-cols-3 gap-2 mt-2 text-center">
                      <div className="rounded-lg bg-stone-50 p-2"><dt className="text-[10px] text-stone-500">剣先のいちばん速い速さ</dt><dd className="text-base font-bold text-stone-800">{ref.metrics.tip_peak_mps}<span className="text-[10px] font-normal"> m/秒</span></dd></div>
                      <div className="rounded-lg bg-stone-50 p-2"><dt className="text-[10px] text-stone-500">動き出してから打つまで</dt><dd className="text-base font-bold text-stone-800">{ref.metrics.move_sec}<span className="text-[10px] font-normal"> 秒</span></dd></div>
                      <div className="rounded-lg bg-stone-50 p-2"><dt className="text-[10px] text-stone-500">動き出したときの間合い</dt><dd className="text-base font-bold text-stone-800">{ref.metrics.maai_m}<span className="text-[10px] font-normal"> m（前足の間）</span></dd></div>
                    </dl>
                  )}
                </div>
                <div className="space-y-2">
                  {!skeleton ? (
                    <p className="text-sm text-stone-500">この端末に骨格が無いので、見本だけ出しています（分析した端末で開くと、自分の打突と比べられます）。</p>
                  ) : !result ? (
                    <p className="text-sm text-stone-500">比べられる{ref.partJp}の打突が見つかりませんでした。</p>
                  ) : (
                    <>
                      <div className="rounded-xl bg-brand-50 p-3 text-center">
                        <p className="text-[11px] text-stone-500">お手本との近さ（{ref.partJp}）</p>
                        {noNumbers
                          ? <p className="text-3xl font-bold text-brand-700">{closeMark(result.overall).mark}<span className="block text-xs font-semibold">{closeMark(result.overall).word}</span></p>
                          : <p className="text-3xl font-bold text-brand-700">{result.overall}<span className="text-xs text-stone-400">/100</span></p>}
                        <p className="text-[10px] text-stone-400">
                          {result.strikes.length}本の打突で
                          {result.best && !noNumbers ? `（いちばん近い1本: ${Math.floor(result.best.t / 60)}:${String(Math.floor(result.best.t % 60)).padStart(2, '0')} の ${result.best.score}）` : ''}
                        </p>
                      </div>
                      {result.issues.length ? (
                        <ul className="space-y-1.5">
                          {result.issues.slice(0, 3).map((x) => (
                            <li key={x.key} className="rounded-lg border border-stone-100 p-2">
                              <p className="text-sm font-semibold text-stone-800">{x.title}<span className="text-[11px] font-normal text-stone-400 ml-1.5">{result.strikes.length}本のうち{x.count}本</span></p>
                              <p className="text-xs text-stone-600 leading-relaxed">{x.advice.replace(/先生/g, 'お手本')}</p>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-stone-700">お手本と大きくずれている所は見つかりませんでした。</p>
                      )}
                      {result.skippedOtherTech > 0 && (
                        <p className="text-[11px] text-stone-400">ほかの部位と分かった打突 {result.skippedOtherTech}本は比べていません。</p>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
            <p className="text-[10px] text-stone-400 leading-relaxed">
              お手本は、横から撮った基本技の演武の「技と動き」だけを数字にしたものです（人物の画像は使っていません。見本は顔のない人形）。
              大きく振りかぶって、すり足で打つ形なので、試合の速い打ちと比べると振りかぶりと足は大きくずれて出ます。基本技の稽古の動画で比べてください。
              横から撮った動画でいちばん正しく比べられます。
            </p>
          </>
        )}
      </div>
    </details>
  );
}
