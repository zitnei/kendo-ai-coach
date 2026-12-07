// 骨格を取り出したあとに1回だけ聞く「この2人で合っていますか？」。
// サーバー（backend/player_reid.py）は、AI が選んだ2人の見た目を覚えて動画の最後まで追う。
// 出発点の2人さえ正しければ、知らない会場の動画でも骨格の9割前後が選手に乗る（手元の実験）。
// 合っていれば［はい］だけ。違うときは正しい2人を押すと、サーバーが追い直す。
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { retrackPose, type ReidInfo } from '@/lib/poseBackend';

const COLORS = ['#dc2626', '#2563eb'];   // ① 赤・② 青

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

  const shown = mode === 'pick' ? picks : chosen;
  const draw = useCallback(() => {
    const v = video.current, c = canvas.current;
    if (!v || !c || !v.videoWidth) return;
    const w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.drawImage(v, 0, 0, w, h);
    for (const cand of reid.candidates) {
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
  }, [reid, shown]);
  useEffect(() => { draw(); }, [draw, ready]);
  useEffect(() => {
    const on = () => draw();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [draw]);

  const onTap = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode !== 'pick' || busy) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    // 押した所を含む枠のうち、いちばん小さい人（重なっているときは手前の小さい人を選びやすく）
    const hits = reid.candidates.filter((c) => x >= c.bbox[0] && x <= c.bbox[2] && y >= c.bbox[1] && y <= c.bbox[3])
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
      const frames = await retrackPose(reid.token, reid.seed_frame, [picks[0], picks[1]]);
      (frames as any).reidConfirmed = true;
      setNewFrames(frames); setChosen([picks[0], picks[1]]); setBusy(false); setMode('self');
    } catch (e: any) {
      setError(String(e?.message || e));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" aria-label="選手の確認">
      <div className="w-full max-w-2xl rounded-xl bg-white p-4 shadow-xl space-y-3">
        <div>
          <h2 className="text-lg font-bold text-stone-900">{mode === 'confirm' ? 'この2人で合っていますか？' : mode === 'self' ? 'あなたはどちらですか？' : '正しい選手を2人押してください'}</h2>
          <p className="text-sm text-stone-600">
            {mode === 'confirm'
              ? reid.tapped
                ? `「${title}」で、あなたが押した2人です（①赤・②青）。この2人を動画の最後まで追います。違うときは「違う（選び直す）」で押し直せます。`
                : `「${title}」で、試合をしている選手として AI が選んだ2人です（①赤・②青）。この2人を動画の最後まで追います。`
              : mode === 'self'
                ? '自分を選ぶと、その人の打突を八段の先生のお手本と1本ずつ比べて、直す所と剣豪の教えを出します。'
                : '試合をしている2人の枠を順に押します（1人目が①、2人目が②）。もう一度押すと外れます。'}
          </p>
        </div>
        <video ref={video} src={videoUrl} muted playsInline preload="auto" className="hidden"
          onLoadedMetadata={(e) => { e.currentTarget.currentTime = reid.seed_time; }}
          onSeeked={() => setReady((v) => !v)} />
        <canvas ref={canvas} onPointerUp={onTap}
          className={`w-full aspect-video rounded-md bg-black ${mode === 'pick' ? 'cursor-pointer' : ''}`} aria-label="選手を選ぶ画面" />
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
            <Button variant="outline" className="min-h-12" disabled={busy} onClick={() => { setMode('confirm'); setPicks([]); setError(''); }}>戻る</Button>
            <Button className="min-h-12 bg-brand-600 hover:bg-brand-700" disabled={picks.length !== 2 || busy} onClick={decide}>
              {busy ? <><Loader2 className="mr-1 h-4 w-4 animate-spin" />追い直しています…</> : `この2人で決定（${picks.length}/2）`}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
