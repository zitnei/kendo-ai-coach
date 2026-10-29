// 印付け用の動画プレーヤー。骨格を重ね、下に「見た範囲」と印の帯を出す。
//
// 「見た範囲」は再生・コマ送りで通った所だけを記録し、飛ばした所は入れない
// （label_strikes.py と同じ）。これが無いと「印が無い＝打突が無い」と言えない。
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  drawPose, poseIndex, POSE_COLORS, SIDE_COLORS, STATUS_TEXT, REVIEW_GAP,
  type Skeleton, type Side, type Span, type PositionLabels, type PositionBox,
} from '@/lib/labeling';

export type PoseVideoHandle = {
  time: () => number;
  fps: () => number;
  duration: () => number;
  playing: () => boolean;
  toggle: () => void;
  pause: () => void;
  /** 飛ぶ（見た範囲には入れない） */
  jump: (t: number) => void;
  /** コマ送り（見た範囲は切らない） */
  step: (frames: number) => void;
  /** 指定の区間だけ再生して止める（チェックで場面を見返す用） */
  playRange: (a: number, b: number) => void;
  rate: (value: number) => void;
};

type Props = {
  src: string;
  skel: Skeleton;
  marks?: { t: number; side: Side }[];
  reviewed?: Span[];
  highlight?: number | null;        // 帯の上に目印を出す時刻（チェックで見ている印）
  onSeen?: (span: Span) => void;
  onReady?: (info: { duration: number }) => void;
  showSkeleton?: boolean;
  positions?: PositionLabels | null;
  onPersonClick?: (person: 'p1' | 'p2') => void;
  fitViewport?: boolean;
  overlay?: React.ReactNode;
};

const STD_FPS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60, 120];

const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

const PoseVideo = forwardRef<PoseVideoHandle, Props>(function PoseVideo(
  { src, skel, marks = [], reviewed = [], highlight = null, onSeen, onReady, showSkeleton = true, positions, onPersonClick, fitViewport = false, overlay }, ref,
) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fpsRef = useRef(30);
  const lastTRef = useRef<number | null>(null);
  const stopAtRef = useRef<number | null>(null);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [aspect, setAspect] = useState(16 / 9);
  const [playing, setPlaying] = useState(false);
  const onSeenRef = useRef(onSeen);
  onSeenRef.current = onSeen;

  // 骨格があるのは解析した範囲まで。その先に印を付けても採点に使えない
  // 骨格なし（師範の実演の確認など）のときは、動画の終わりまで使える
  const skelDur = skel.frames.length ? skel.frames.length / skel.pose_fps : Infinity;

  const draw = useCallback(() => {
    const v = videoRef.current, c = canvasRef.current;
    if (!v || !c) return;
    const w = c.clientWidth, h = c.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const fr = skel.frames[poseIndex(skel, v.currentTime)];
    const poses = fr?.poses || [];
    const status = fr?.status || [];
    if (showSkeleton) for (const k of [0, 1]) drawPose(ctx, poses[k], POSE_COLORS[k], (x, y) => [x * w, y * h], `P${k + 1}`, STATUS_TEXT[status[k] ?? ''] ?? '');
    const boxes = boxesAt(positions, v.currentTime);
    (['p1','p2'] as const).forEach((person, i) => { const b=boxes?.[person]; if(!b)return;ctx.strokeStyle=i?'#2563eb':'#166534';ctx.lineWidth=3;ctx.strokeRect(b.x*w,b.y*h,b.w*w,b.h*h);ctx.fillStyle=ctx.strokeStyle;ctx.font='bold 16px sans-serif';ctx.fillText(i?'②':'①',b.x*w+4,b.y*h+18); });
    // いま付いている印を大きく出す
    const near = marks.filter((m) => Math.abs(m.t - v.currentTime) < 0.35);
    ctx.font = 'bold 18px sans-serif';
    near.forEach((m, j) => {
      const text = `印: ${m.side === 'L' ? '左の選手' : '右の選手'}`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#000';
      ctx.strokeText(text, 12, 28 + j * 26);
      ctx.fillStyle = SIDE_COLORS[m.side];
      ctx.fillText(text, 12, 28 + j * 26);
    });
  }, [skel, marks, showSkeleton, positions]);

  // 毎フレーム: 骨格を描き、見た範囲を記録する
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) {
        const now = v.currentTime;
        const limit = Math.min(v.duration || Infinity, skelDur);
        if (!v.paused && now >= limit) v.pause();
        if (!v.paused && stopAtRef.current != null && now >= stopAtRef.current) {
          v.pause();
          stopAtRef.current = null;
        }
        const last = lastTRef.current;
        if (last != null && now - last > 0 && now - last <= REVIEW_GAP) onSeenRef.current?.([last, now]);
        lastTRef.current = now;
        setT((old) => (Math.abs(old - now) > 0.01 ? now : old));
        draw();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [draw, skelDur]);

  // 動画のコマの間隔を測る（ブラウザは fps を教えてくれないため）
  useEffect(() => {
    const v = videoRef.current as (HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
    }) | null;
    if (!v?.requestVideoFrameCallback) return;
    let last: number | null = null;
    const gaps: number[] = [];
    let stopped = false;
    const cb = (_now: number, meta: { mediaTime: number }) => {
      if (stopped) return;
      if (last != null && !v.paused) {
        const g = meta.mediaTime - last;
        if (g > 0.005 && g < 0.1) gaps.push(g);
        if (gaps.length >= 10) {
          const sorted = [...gaps].sort((a, b) => a - b);
          const fps = 1 / sorted[Math.floor(sorted.length / 2)];
          // 測った値は少しぶれるので、よく使われる値に寄せる（コマ送りがずれないように）
          const std = STD_FPS.reduce((a, b) => (Math.abs(b - fps) < Math.abs(a - fps) ? b : a));
          if (Math.abs(std - fps) / std < 0.04) fpsRef.current = std;
          else if (fps > 10 && fps < 130) fpsRef.current = Math.round(fps * 100) / 100;
          if (gaps.length > 60) gaps.splice(0, 30);
        }
      }
      last = meta.mediaTime;
      v.requestVideoFrameCallback!(cb);
    };
    v.requestVideoFrameCallback(cb);
    return () => { stopped = true; };
  }, [src]);

  const duration = () => Math.min(videoRef.current?.duration || 0, skelDur);

  useImperativeHandle(ref, () => ({
    time: () => videoRef.current?.currentTime ?? 0,
    fps: () => fpsRef.current,
    duration,
    playing: () => !!videoRef.current && !videoRef.current.paused,
    toggle: () => {
      const v = videoRef.current;
      if (!v) return;
      stopAtRef.current = null;
      if (v.paused) { if (v.currentTime < duration() - 0.05) v.play(); } else v.pause();
    },
    pause: () => videoRef.current?.pause(),
    jump: (to) => {
      const v = videoRef.current;
      if (!v) return;
      v.pause();
      v.currentTime = Math.max(0, Math.min(to, Math.max(0, duration() - 0.01)));
      lastTRef.current = null;
    },
    step: (n) => {
      const v = videoRef.current;
      if (!v) return;
      v.pause();
      const f = fpsRef.current;
      // コマの真ん中に合わせる（境目だと前後どちらのコマが出るかブラウザで変わる）
      const cur = Math.floor(v.currentTime * f + 1e-3);
      const to = (cur + n + 0.5) / f;
      v.currentTime = Math.max(0, Math.min(to, Math.max(0, duration() - 0.01)));
      if (n < 0) lastTRef.current = v.currentTime + 1;   // 戻るときは見た範囲に足さない（次の前進から続く）
    },
    playRange: (a, b) => {
      const v = videoRef.current;
      if (!v) return;
      v.pause();
      v.currentTime = Math.max(0, a);
      lastTRef.current = null;
      stopAtRef.current = Math.min(b, duration());
      v.play();
    },
    rate: (value) => { if (videoRef.current) videoRef.current.playbackRate = value; },
  }));

  const onBarClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const to = ((e.clientX - r.left) / r.width) * dur;
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    v.currentTime = to;
    lastTRef.current = null;
  };

  const pct = (x: number) => `${Math.max(0, Math.min(100, (x / Math.max(dur, 1e-6)) * 100))}%`;

  return (
    <div className={`space-y-1 ${fitViewport ? 'w-full lg:max-w-[calc(177.78vh-32rem)]' : ''}`}>
      <div className="relative w-full bg-black rounded-md overflow-hidden" style={{ aspectRatio: String(aspect) }}>
        <video
          ref={videoRef} src={src} playsInline muted preload="auto"
          className="absolute inset-0 w-full h-full"
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (v.videoWidth && v.videoHeight) setAspect(v.videoWidth / v.videoHeight);
            const d = Math.min(v.duration || 0, skelDur);
            setDur(d);
            onReady?.({ duration: d });
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
        <canvas ref={canvasRef} className={`absolute inset-0 w-full h-full ${onPersonClick?'cursor-pointer':'pointer-events-none'}`} onClick={e=>{if(!onPersonClick||!positions)return;const r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height,b=boxesAt(positions,videoRef.current?.currentTime||0);for(const person of ['p1','p2'] as const){const q=b?.[person];if(q&&x>=q.x&&x<=q.x+q.w&&y>=q.y&&y<=q.y+q.h){onPersonClick(person);break;}}}} />
        {overlay}
      </div>
      <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
        <span>{fmt(t)} / {fmt(dur)}　{playing ? '再生中' : '停止中'}</span>
        <span>帯をクリックするとその場面へ飛びます（飛ばした所は「見た範囲」に入りません）</span>
      </div>
      <div className="relative h-9 bg-neutral-800 rounded cursor-pointer select-none" onClick={onBarClick}>
        {reviewed.map(([a, b], i) => (
          <div key={i} className="absolute top-1 h-2.5 bg-neutral-400" style={{ left: pct(a), width: `calc(${pct(b)} - ${pct(a)})` }} />
        ))}
        {marks.map((m, i) => (
          <div key={i} className="absolute top-4 bottom-1 w-0.5" style={{ left: pct(m.t), background: SIDE_COLORS[m.side] }} />
        ))}
        {highlight != null && (
          <div className="absolute -top-1 bottom-0 w-1 bg-red-500" style={{ left: pct(highlight) }} />
        )}
        <div className="absolute top-0 bottom-0 w-0.5 bg-orange-400" style={{ left: pct(t) }} />
      </div>
    </div>
  );
});

export default PoseVideo;

export function boxesAt(label: PositionLabels | null | undefined, t: number): {p1?:PositionBox;p2?:PositionBox}|null {
  if(!label)return null; const rows=Object.entries(label.items).map(([k,v])=>({t:Number(k),v})).sort((a,b)=>a.t-b.t);
  const before=[...rows].reverse().find(x=>x.t<=t), after=rows.find(x=>x.t>=t); if(!before||!after||after.t-before.t>3)return null;
  const ratio=after.t===before.t?0:(t-before.t)/(after.t-before.t), out:{p1?:PositionBox;p2?:PositionBox}={};
  for(const person of ['p1','p2'] as const){const a=before.v[person],b=after.v[person];if(a.status!=='visible'||b.status!=='visible'||!a.box||!b.box)continue;out[person]={x:a.box.x+(b.box.x-a.box.x)*ratio,y:a.box.y+(b.box.y-a.box.y)*ratio,w:a.box.w+(b.box.w-a.box.w)*ratio,h:a.box.h+(b.box.h-a.box.h)*ratio};}
  return out;
}
