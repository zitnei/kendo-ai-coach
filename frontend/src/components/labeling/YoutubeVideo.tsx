// YouTube の動画を、印付けの動画（PoseVideo）と同じ操作で動かす部品。
// チェック（/label/check）で、YouTube で付けた印を見返すときに使う。骨格は重ねない。
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { PoseVideoHandle } from '@/components/labeling/PoseVideo';
import type { Side, Span } from '@/lib/labeling';

let apiPromise: Promise<any> | null = null;
export function loadYouTubeApi(): Promise<any> {
  const w = window as any;
  if (w.YT?.Player) return Promise.resolve(w.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve) => {
      const prev = w.onYouTubeIframeAPIReady;
      w.onYouTubeIframeAPIReady = () => { prev?.(); resolve(w.YT); };
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    });
  }
  return apiPromise;
}

const STEP = 1 / 30;

type Props = {
  youtubeId: string;
  marks?: { t: number; side: Side }[];
  reviewed?: Span[];
  highlight?: number | null;
};

const YoutubeVideo = forwardRef<PoseVideoHandle, Props>(function YoutubeVideo(
  { youtubeId, marks = [], reviewed = [], highlight = null }, ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const yt = useRef<any>(null);
  const stopAt = useRef<number | null>(null);
  const [now, setNow] = useState(0);
  const [dur, setDur] = useState(0);

  useEffect(() => {
    let dead = false;
    loadYouTubeApi().then((YT) => {
      if (dead || !host.current) return;
      yt.current = new YT.Player(host.current, {
        videoId: youtubeId,
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1 },
        events: { onReady: (e: any) => setDur(e.target.getDuration() || 0) },
      });
    });
    return () => { dead = true; try { yt.current?.destroy(); } catch { /* 片づけだけ */ } };
  }, [youtubeId]);

  useEffect(() => {
    const iv = setInterval(() => {
      const p = yt.current;
      if (!p?.getCurrentTime) return;
      const t = p.getCurrentTime() || 0;
      setNow(t);
      if (!dur && p.getDuration) setDur(p.getDuration() || 0);
      if (stopAt.current != null && t >= stopAt.current) { p.pauseVideo(); stopAt.current = null; }
    }, 100);
    return () => clearInterval(iv);
  }, [dur]);

  const time = () => yt.current?.getCurrentTime?.() || 0;
  const seek = (t: number) => yt.current?.seekTo(Math.max(0, t), true);

  useImperativeHandle(ref, () => ({
    time,
    fps: () => 30,
    duration: () => dur,
    playing: () => yt.current?.getPlayerState?.() === 1,
    toggle: () => { const p = yt.current; if (!p) return; stopAt.current = null; p.getPlayerState() === 1 ? p.pauseVideo() : p.playVideo(); },
    pause: () => yt.current?.pauseVideo(),
    jump: (t: number) => seek(t),
    step: (frames: number) => { yt.current?.pauseVideo(); seek(time() + frames * STEP); },
    playRange: (a: number, b: number) => { seek(a); stopAt.current = b; yt.current?.playVideo(); },
    rate: (value: number) => yt.current?.setPlaybackRate?.(value),
    loopAround: (t: number) => { seek(Math.max(0, t - 1)); stopAt.current = t + 0.6; yt.current?.playVideo(); },
    stopLoop: () => { stopAt.current = null; yt.current?.pauseVideo(); },
  }), [dur]);

  const pct = (t: number) => `${dur ? (t / dur) * 100 : 0}%`;
  return (
    <div className="space-y-1">
      <div className="aspect-video bg-black rounded-lg overflow-hidden"><div ref={host} className="w-full h-full" /></div>
      <div className="relative h-6 bg-muted rounded cursor-pointer"
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); if (dur) seek(((e.clientX - r.left) / r.width) * dur); }}>
        {reviewed.map(([a, b], i) => (
          <div key={i} className="absolute top-0 bottom-0 bg-green-500/25" style={{ left: pct(a), width: dur ? `${((b - a) / dur) * 100}%` : 0 }} />
        ))}
        {marks.map((m, i) => (
          <div key={i} className="absolute top-0 bottom-0 w-0.5" style={{ left: pct(m.t), background: m.side === 'L' ? '#d08c00' : '#3a6fe0' }} />
        ))}
        {highlight != null && <div className="absolute -top-1 bottom-0 w-1 bg-red-500" style={{ left: pct(highlight) }} />}
        <div className="absolute -top-1 -bottom-1 w-0.5 bg-red-700" style={{ left: pct(now) }} />
      </div>
    </div>
  );
});

export default YoutubeVideo;
