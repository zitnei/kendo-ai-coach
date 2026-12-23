// 骨格を取り出したあとに1回だけ聞く「この2人で合っていますか？」。
// サーバー（backend/player_reid.py）は、AI が選んだ2人の見た目を覚えて動画の最後まで追う。
// 出発点の2人さえ正しければ、知らない会場の動画でも骨格の9割前後が選手に乗る（手元の実験）。
// 合っていれば［はい］だけ。違うときは正しい2人を押すと、サーバーが追い直す。
// 選び直すときは、秒数のバー・再生と停止で、2人がはっきり写る場面まで動かしてから押せる
// （その場面の「選べる人の枠」はサーバーの /retrack/candidates に聞き、その場面から追い直す）。
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Pause, Play, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { retrackPose, reidCandidatesAt, type ReidInfo } from '@/lib/poseBackend';

const COLORS = ['#dc2626', '#2563eb'];   // ① 赤・② 青
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}.${Math.floor((s * 10) % 10)}`;

export default function PlayerConfirmDialog({ videoUrl, title, reid, onDone }: {
  videoUrl: string;
  title: string;
  reid: ReidInfo;
  /** 新しい骨格（選び直したとき）か null（そのまま）と、自分はどちらか（0=①, 1=②, null=どちらでもない）で閉じる */
  onDone: (frames: any[] | null, self: 0 | 1 | null) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<'confirm' | 'pick' | 'self'>('confirm');
  const [newFrames, setNewFrames] = useState<any[] | null>(null);
  const [chosen, setChosen] = useState<number[]>(reid.chosen);
  const [picks, setPicks] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // いま押せる場面（コマの番号・秒・その場面の人の枠）。最初は AI が選んだ場面
  const [scene, setScene] = useState({ frame: reid.seed_frame, time: reid.seed_time, candidates: reid.candidates });
  const [time, setTime] = useState(reid.seed_time);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loadingScene, setLoadingScene] = useState(false);
  const [oldServer, setOldServer] = useState(false);
  const asked = useRef(0);

  // 枠は、いまの再生位置がその場面のときだけ出す（動かしている間・再生中は出さない）
  const boxesOn = !playing && !loadingScene && Math.abs(time - scene.time) < 0.06;
  const shown = mode === 'pick' ? picks : chosen;
  const draw = useCallback(() => {
    const v = video.current, c = canvas.current;
    if (!v || !c || !v.videoWidth) return;
    const w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.drawImage(v, 0, 0, w, h);
    if (!boxesOn) return;
    for (const cand of scene.candidates) {
      const [x1, y1, x2, y2] = cand.bbox;
      const k = shown.indexOf(cand.idx);
      ctx.lineWidth = k >= 0 ? 3 : 1.5;
      ctx.strokeStyle = k >= 0 ? COLORS[k] : 'rgba(255,255,255,0.8)';
      if (k < 0) ctx.setLineDash([4, 3]);
      ctx.strokeRect(x1 * w, y1 * h, (x2 - x1) * w, (y2 - y1) * h);
      ctx.setLineDash([]);
      if (k >= 0) {
        ctx.fillStyle = COLORS[k]; ctx.fillRect(x1 * w, y1 * h - 20, 24, 20);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 15px sans-serif'; ctx.fillText(k ? '②' : '①', x1 * w + 4, y1 * h - 5);
      }
    }
  }, [scene, shown, boxesOn]);
  useEffect(() => { draw(); }, [draw, ready]);
  useEffect(() => {
    const on = () => draw();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [draw]);
  // 再生中は動画をそのまま描き続ける
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => { const v = video.current; if (v) setTime(v.currentTime); draw(); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, draw]);

  const seekVideo = (t: number) => {
    const v = video.current; if (!v) return;
    const tt = Math.max(0, Math.min(t, (v.duration || t) - 0.05));
    v.currentTime = tt; setTime(tt);
  };

  // 止めた場面の「選べる人の枠」をサーバーに聞く（続けて動かしたときは最後のぶんだけ使う）
  const askScene = useCallback(async (t: number) => {
    if (oldServer) return;
    const my = ++asked.current;
    setLoadingScene(true); setError('');
    try {
      const r = await reidCandidatesAt(reid.token, t);
      if (my !== asked.current) return;
      if (r === 'old') {
        setOldServer(true);
        setError('サーバーの更新がまだなので、別の場面では選べません。AI が選んだ場面で押してください。');
        setScene({ frame: reid.seed_frame, time: reid.seed_time, candidates: reid.candidates });
        seekVideo(reid.seed_time);
      } else {
        setScene(r);
        seekVideo(r.time);   // 枠がずれないように、サーバーのコマの秒にそろえる
        if (!r.candidates.length) setError('この場面では人が見つかりませんでした。別の場面に動かしてください。');
      }
      setPicks([]);
    } catch (e: any) {
      if (my === asked.current) setError(String(e?.message || e));
    } finally {
      if (my === asked.current) setLoadingScene(false);
    }
  }, [oldServer, reid]);   // eslint-disable-line react-hooks/exhaustive-deps

  // バーを動かしたあと、少し止まったらその場面を聞く
  const slideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSlide = (t: number) => {
    video.current?.pause(); setPlaying(false);
    seekVideo(t);
    if (slideTimer.current) clearTimeout(slideTimer.current);
    slideTimer.current = setTimeout(() => { void askScene(t); }, 350);
  };
  const togglePlay = () => {
    const v = video.current; if (!v) return;
    if (playing) { v.pause(); setPlaying(false); void askScene(v.currentTime); }
    else { setError(''); void v.play().then(() => setPlaying(true)).catch(() => setPlaying(false)); }
  };
  const step = (d: number) => onSlide((video.current?.currentTime ?? time) + d);
  const backToSeed = () => {
    video.current?.pause(); setPlaying(false);
    asked.current++; setLoadingScene(false); setError('');
    setScene({ frame: reid.seed_frame, time: reid.seed_time, candidates: reid.candidates });
    seekVideo(reid.seed_time); setPicks([]);
  };

  const onTap = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode !== 'pick' || busy) return;
    if (!boxesOn) { setError(playing ? '止めてから、2人を押してください' : '場面を読みこんでいます。少し待ってから押してください'); return; }
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    // 押した所を含む枠のうち、いちばん小さい人（重なっているときは手前の小さい人を選びやすく）
    const hits = scene.candidates.filter((c) => x >= c.bbox[0] && x <= c.bbox[2] && y >= c.bbox[1] && y <= c.bbox[3])
      .sort((a, b) => (a.bbox[2] - a.bbox[0]) * (a.bbox[3] - a.bbox[1]) - (b.bbox[2] - b.bbox[0]) * (b.bbox[3] - b.bbox[1]));
    if (!hits.length) { setError('人の枠の中を押してください'); return; }
    setError('');
    const idx = hits[0].idx;
    setPicks((old) => old.includes(idx) ? old.filter((i) => i !== idx) : old.length >= 2 ? [old[0], idx] : [...old, idx]);
  };

  const decide = async () => {
    if (picks.length !== 2) return;
    setBusy(true); setError('');
    try {
      // 押した場面（いま止めている場面）から、2人を動画の最初と最後へ追い直す
      const frames = await retrackPose(reid.token, scene.frame, [picks[0], picks[1]]);
      (frames as any).reidConfirmed = true;
      setNewFrames(frames); setChosen([picks[0], picks[1]]); setBusy(false); setMode('self');
    } catch (e: any) {
      setError(String(e?.message || e));
      setBusy(false);
    }
  };

  const pickMode = mode === 'pick';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" aria-label="選手の確認">
      <div className="max-h-full w-full max-w-2xl space-y-3 overflow-y-auto rounded-xl bg-white p-4 shadow-xl">
        <div>
          <h2 className="text-lg font-bold text-stone-900">{mode === 'confirm' ? 'この2人で合っていますか？' : mode === 'self' ? 'あなたはどちらですか？' : '正しい選手を2人押してください'}</h2>
          <p className="text-sm text-stone-600">
            {mode === 'confirm'
              ? reid.tapped
                ? `「${title}」で、あなたが押した2人です（①赤・②青）。この2人を動画の最後まで追います。違うときは「違う（選び直す）」で押し直せます。`
                : `「${title}」で、試合をしている選手として AI が選んだ2人です（①赤・②青）。この2人を動画の最後まで追います。`
              : mode === 'self'
                ? '自分を選ぶと、その人の打突を八段の先生のお手本と1本ずつ比べて、直す所と剣豪の教えを出します。'
                : '2人がはっきり見える場面まで、下のバーか再生で動かして止めてください。止めた場面で、試合をしている2人の枠を順に押します（1人目が①、2人目が②）。もう一度押すと外れます。'}
          </p>
        </div>
        <video ref={video} src={videoUrl} muted playsInline preload="auto" className="hidden"
          onLoadedMetadata={(e) => { setDuration(e.currentTarget.duration || 0); e.currentTarget.currentTime = reid.seed_time; }}
          onSeeked={() => setReady((v) => !v)}
          onEnded={() => { setPlaying(false); void askScene(video.current?.currentTime ?? 0); }} />
        <div className="relative">
          <canvas ref={canvas} onPointerUp={onTap}
            className={`w-full aspect-video rounded-md bg-black ${pickMode ? 'cursor-pointer' : ''}`} aria-label="選手を選ぶ画面" />
          {pickMode && loadingScene && (
            <span className="absolute right-2 top-2 flex items-center gap-1 rounded bg-black/60 px-2 py-1 text-xs text-white"><Loader2 className="h-3.5 w-3.5 animate-spin" />この場面の人を探しています…</span>
          )}
        </div>
        {pickMode && (
          <div className="space-y-2" data-testid="pick-seek">
            <div className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-right text-xs tabular-nums text-stone-600">{fmt(time)}</span>
              <input type="range" min={0} max={Math.max(0.1, duration)} step={0.1} value={Math.min(time, duration || time)}
                onChange={(e) => onSlide(Number(e.target.value))} disabled={busy || oldServer}
                aria-label="場面の秒数" className="min-w-0 flex-1 accent-[#a17d3f]" />
              <span className="w-14 shrink-0 text-xs tabular-nums text-stone-400">{fmt(duration)}</span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <Button variant="outline" size="sm" className="min-h-10" disabled={busy || oldServer} onClick={() => step(-1)}>◀ 1秒</Button>
              <Button variant="outline" size="sm" className="min-h-10" disabled={busy || oldServer} onClick={() => step(-0.1)}>◀ 0.1秒</Button>
              <Button size="sm" className="min-h-10 min-w-24 bg-[#1b2d4f] text-white hover:bg-[#24395f]" disabled={busy || oldServer} onClick={togglePlay}>
                {playing ? <><Pause className="mr-1 h-4 w-4" />止める</> : <><Play className="mr-1 h-4 w-4" />再生</>}
              </Button>
              <Button variant="outline" size="sm" className="min-h-10" disabled={busy || oldServer} onClick={() => step(0.1)}>0.1秒 ▶</Button>
              <Button variant="outline" size="sm" className="min-h-10" disabled={busy || oldServer} onClick={() => step(1)}>1秒 ▶</Button>
              <Button variant="ghost" size="sm" className="min-h-10 text-stone-600" disabled={busy} onClick={backToSeed}><RotateCcw className="mr-1 h-4 w-4" />AIが選んだ場面へ</Button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {mode === 'confirm' ? (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="min-h-12" onClick={() => { setMode('pick'); setPicks([]); }}>違う（選び直す）</Button>
            <Button className="min-h-12 bg-brand-600 hover:bg-brand-700" onClick={() => setMode('self')}>はい、この2人</Button>
          </div>
        ) : mode === 'self' ? (
          <div className="grid grid-cols-3 gap-2">
            <Button className="min-h-12 bg-red-600 hover:bg-red-700 text-white" onClick={() => onDone(newFrames, 0)}>① 赤が自分</Button>
            <Button className="min-h-12 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => onDone(newFrames, 1)}>② 青が自分</Button>
            <Button variant="outline" className="min-h-12" onClick={() => onDone(newFrames, null)}>どちらでもない</Button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="min-h-12" disabled={busy} onClick={() => { backToSeed(); setMode('confirm'); }}>戻る</Button>
            <Button className="min-h-12 bg-brand-600 hover:bg-brand-700" disabled={picks.length !== 2 || busy || !boxesOn} onClick={decide}>
              {busy ? <><Loader2 className="mr-1 h-4 w-4 animate-spin" />追い直しています…</> : `この場面の2人で決定（${picks.length}/2）`}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
