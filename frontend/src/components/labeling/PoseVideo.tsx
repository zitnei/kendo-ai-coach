// 印付け用の動画プレーヤー。骨格を重ね、下に「見た範囲」と印の帯を出す。
//
// 「見た範囲」は再生・コマ送りで通った所だけを記録し、飛ばした所は入れない
// （label_strikes.py と同じ）。これが無いと「印が無い＝打突が無い」と言えない。
import { Minus, Plus, ScanSearch, Maximize, Repeat, Pause, Volume2, VolumeX, Crosshair } from 'lucide-react';
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  drawPose, poseIndex, POSE_COLORS, SIDE_COLORS, STATUS_TEXT, REVIEW_GAP,
  type Skeleton, type Side, type Span, type PositionLabels, type PositionBox,
} from '@/lib/labeling';

export type PoseVideoHandle = {
  /** この時刻の前1秒〜後0.6秒を、2人を大きくして0.25倍でくり返す */
  loopAround: (t: number) => void;
  stopLoop: () => void;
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
  bands?: { a: number; b: number; color: string }[];   // 帯の上に出す区間（つばぜり合いなど）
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
  { src, skel, marks = [], reviewed = [], bands = [], highlight = null, onSeen, onReady, showSkeleton = true, positions, onPersonClick, fitViewport = false, overlay }, ref,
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
  // 拡大: s=倍率、cx/cy=画面の真ん中に来る場所（0〜1）
  const [zoom, setZoom] = useState({ s: 1, cx: 0.5, cy: 0.5 });
  const frameRef = useRef<HTMLDivElement>(null);
  const strikerRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const dragRef = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  // くり返し再生（打った瞬間の前後をゆっくり）
  const loopRef = useRef<{ a: number; b: number } | null>(null);
  const [looping, setLooping] = useState(false);
  // 音: 波形（5ミリ秒ごとの大きさ）
  const [sound, setSound] = useState<'off' | 'loading' | 'on' | 'none'>('off');
  const envRef = useRef<{ rate: number; v: Float32Array } | null>(null);
  const waveRef = useRef<HTMLCanvasElement>(null);
  const clampZoom = (z: { s: number; cx: number; cy: number }) => {
    const s = Math.max(1, Math.min(6, z.s)), half = 0.5 / s;
    return { s, cx: Math.max(half, Math.min(1 - half, z.cx)), cy: Math.max(half, Math.min(1 - half, z.cy)) };
  };
  const zoomBy = (k: number, at?: { x: number; y: number }) => setZoom((z) => {
    const s = Math.max(1, Math.min(6, z.s * k));
    if (!at) return clampZoom({ ...z, s });
    // マウスの下の場所が動かないように
    const px = z.cx + (at.x - 0.5) / z.s, py = z.cy + (at.y - 0.5) / z.s;
    return clampZoom({ s, cx: px - (at.x - 0.5) / s, cy: py - (at.y - 0.5) / s });
  });
  /** その時刻の2人の枠（選手の位置 → 骨格の順で探す） */
  const pairBox = (t: number) => {
    const boxes: { x: number; y: number; w: number; h: number }[] = [];
    if (positions) {
      let best: { d: number; it: any } | null = null;
      for (const [k, it] of Object.entries(positions.items || {})) {
        const d = Math.abs(Number(k) - t);
        if (d <= 2 && (it as any)?.p1?.box && (it as any)?.p2?.box && (!best || d < best.d)) best = { d, it };
      }
      if (best) boxes.push(best.it.p1.box, best.it.p2.box);
    }
    if (!boxes.length) {
      const fr = skel.frames[poseIndex(skel, t)];
      for (const pose of (fr?.poses || []).slice(0, 2)) {
        const js = Object.values(pose || {}).filter((q: any) => q && Number.isFinite(q.x) && (q.visibility == null || q.visibility > 0.3)) as { x: number; y: number }[];
        if (js.length >= 4) { const xs = js.map((q) => q.x), ys = js.map((q) => q.y); boxes.push({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }); }
      }
    }
    if (!boxes.length) return null;
    const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
    const x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  };
  const zoomToPair = (t: number) => {
    const b = pairBox(t);
    if (!b) return;
    const s = Math.max(1, Math.min(4, 0.8 / Math.max(b.h, b.w, 0.05)));
    setZoom(clampZoom({ s, cx: b.x + b.w / 2, cy: b.y + b.h / 2 }));
  };
  /** いまの時刻にいちばん近い印（1.5秒以内）。無ければいまの時刻 */
  const nearMarkTime = () => {
    const now = videoRef.current?.currentTime ?? 0;
    const m = marks.reduce<{ t: number } | null>((best, x) => (Math.abs(x.t - now) <= 1.5 && (!best || Math.abs(x.t - now) < Math.abs(best.t - now)) ? x : best), null);
    return m ? m.t : now;
  };
  const startLoop = () => loopAt(nearMarkTime());
  const loopAt = (c: number) => {
    const v = videoRef.current; if (!v) return;
    const a = Math.max(0, c - 1), b = Math.min(c + 0.6, v.duration || c + 0.6);
    loopRef.current = { a, b }; setLooping(true);
    zoomToPair(c);
    v.currentTime = a; lastTRef.current = null; v.playbackRate = 0.25; void v.play();
  };
  const stopLoop = () => {
    const v = videoRef.current;
    loopRef.current = null; setLooping(false);
    if (v) { v.pause(); v.playbackRate = 1; }
  };
  const showBefore = () => {
    const v = videoRef.current; if (!v) return;
    const c = nearMarkTime();
    loopRef.current = null; setLooping(false);
    v.pause(); v.currentTime = Math.max(0, c - 0.5); lastTRef.current = null;
    zoomToPair(c);
  };
  const toggleSound = async () => {
    const v = videoRef.current; if (!v) return;
    if (sound === 'on' || sound === 'none') { v.muted = true; setSound('off'); return; }
    v.muted = false; setSound('loading');
    try {
      if (!envRef.current) {
        const buf = await (await fetch(src)).arrayBuffer();
        const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
        const ctx = new AC();
        const audio: AudioBuffer = await ctx.decodeAudioData(buf);
        void ctx.close?.();
        const ch = audio.getChannelData(0), step = Math.max(1, Math.round(audio.sampleRate * 0.005));
        const env = new Float32Array(Math.ceil(ch.length / step));
        for (let i = 0; i < env.length; i++) { let m = 0; const end = Math.min(ch.length, (i + 1) * step); for (let j = i * step; j < end; j++) { const a = Math.abs(ch[j]); if (a > m) m = a; } env[i] = m; }
        let peak = 0; for (const x of env) if (x > peak) peak = x;
        if (peak > 0) for (let i = 0; i < env.length; i++) env[i] /= peak;
        envRef.current = { rate: audio.sampleRate / step, v: env };
      }
      setSound('on');
    } catch { setSound('none'); }
  };
  const drawWave = () => {
    const c = waveRef.current, v = videoRef.current, e = envRef.current;
    if (!c || !v || !e) return;
    const w = c.clientWidth, h = c.clientHeight, dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const ctx = c.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const span = 1.5, now = v.currentTime, x = (t: number) => ((t - now + span) / (span * 2)) * w;
    ctx.fillStyle = '#9ca3af';
    for (let px = 0; px < w; px++) {
      const t0 = now - span + (px / w) * span * 2, t1 = t0 + (span * 2) / w;
      let m = 0; for (let i = Math.max(0, Math.floor(t0 * e.rate)); i < Math.min(e.v.length, Math.ceil(t1 * e.rate)); i++) if (e.v[i] > m) m = e.v[i];
      const bh = Math.max(1, m * (h - 4));
      ctx.fillRect(px, (h - bh) / 2, 1, bh);
    }
    for (const m of marks) if (Math.abs(m.t - now) <= span) { ctx.fillStyle = SIDE_COLORS[m.side]; ctx.fillRect(x(m.t) - 1, 0, 2, h); }
    ctx.fillStyle = '#f97316'; ctx.fillRect(w / 2 - 1, 0, 2, h);
  };
  const zoomToStriker = () => {
    const b = strikerRef.current;
    if (!b) { setZoom((z) => clampZoom({ ...z, s: Math.max(z.s, 2) })); return; }
    const s = Math.max(2, Math.min(4, 0.8 / Math.max(b.h, b.w * aspect / 1.78)));
    setZoom(clampZoom({ s, cx: b.x + b.w / 2, cy: b.y + b.h / 2 }));
  };
  useEffect(() => {
    const el = frameRef.current; if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomBy(e.deltaY < 0 ? 1.25 : 0.8, { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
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
    // 打った人を太い枠で囲む（選手位置の枠があればそれ、なければ骨格から。左右はそのときの画面の位置）
    const poseBox = (p: any) => {
      const js = Object.values(p || {}).filter((q: any) => q && Number.isFinite(q.x) && Number.isFinite(q.y) && (q.visibility == null || q.visibility > 0.3)) as { x: number; y: number }[];
      if (js.length < 4) return null;
      const xs = js.map((q) => q.x), ys = js.map((q) => q.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const pad = (y1 - y0) * 0.12;
      return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
    };
    // 左右は「2人のうち左にいる人／右にいる人」。片方しか映っていないコマでは、近いコマで2人の並びを調べて①②に直す
    const personOfSide = (t: number, side: 'L' | 'R'): 'p1' | 'p2' | null => {
      if (!positions) return null;
      // 人が2人とも枠を付けたコマのうち、いちばん近いもの（5秒以内）
      let best: { d: number; p1: { x: number; w: number }; p2: { x: number; w: number } } | null = null;
      for (const [k, it] of Object.entries(positions.items || {})) {
        const d = Math.abs(Number(k) - t);
        if (d > 5 || !it?.p1?.box || !it?.p2?.box) continue;
        if (!best || d < best.d) best = { d, p1: it.p1.box, p2: it.p2.box };
      }
      if (!best) return null;
      const left = best.p1.x + best.p1.w / 2 <= best.p2.x + best.p2.w / 2 ? 'p1' : 'p2';
      return side === 'L' ? left : left === 'p1' ? 'p2' : 'p1';
    };
    strikerRef.current = null;
    near.forEach((m) => {
      const a = (m as any).attacker as string | undefined;
      const person = (a === 'p1' || a === 'p2') ? a : personOfSide(m.t, m.side);
      let box = person ? boxes?.[person] : undefined;
      if (!box && !person) {
        const cands = (boxes?.p1 && boxes?.p2 ? [boxes.p1, boxes.p2] : [poseBox(poses[0]), poseBox(poses[1])]).filter(Boolean) as { x: number; y: number; w: number; h: number }[];
        if (cands.length === 2) {
          cands.sort((p, q) => (p.x + p.w / 2) - (q.x + q.w / 2));
          box = m.side === 'L' ? cands[0] : cands[1];
        }
      }
      if (!box) return;
      strikerRef.current = box;
      const color = SIDE_COLORS[m.side];
      ctx.lineWidth = 6; ctx.strokeStyle = color;
      ctx.strokeRect(box.x * w, box.y * h, box.w * w, box.h * h);
      const tag = `打った人（${m.side === 'L' ? '左' : '右'}${person ? `・${person === 'p1' ? '①' : '②'}` : ''}）`;
      ctx.font = 'bold 20px sans-serif';
      const tx = Math.max(4, Math.min(w - ctx.measureText(tag).width - 4, box.x * w)), ty = Math.min(h - 8, (box.y + box.h) * h + 24);
      ctx.lineWidth = 4; ctx.strokeStyle = '#000'; ctx.strokeText(tag, tx, ty);
      ctx.fillStyle = color; ctx.fillText(tag, tx, ty);
    });
    ctx.font = 'bold 18px sans-serif';
    near.forEach((m, j) => {
      const text = `印: ${m.side === 'L' ? '左の選手（橙の枠）' : '右の選手（青の枠）'}`;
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
        const lp = loopRef.current;
        if (lp && !v.paused && (now >= lp.b || now < lp.a - 0.05)) { v.currentTime = lp.a; lastTRef.current = null; }
        if (!v.paused && stopAtRef.current != null && now >= stopAtRef.current) {
          v.pause();
          stopAtRef.current = null;
        }
        const last = lastTRef.current;
        if (last != null && now - last > 0 && now - last <= REVIEW_GAP) onSeenRef.current?.([last, now]);
        lastTRef.current = now;
        setT((old) => (Math.abs(old - now) > 0.01 ? now : old));
        draw();
        drawWave();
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
    loopAround: (c: number) => loopAt(c),
    stopLoop: () => stopLoop(),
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
      <div ref={frameRef} className={`relative w-full bg-black rounded-md overflow-hidden ${zoom.s > 1 ? 'cursor-grab' : ''}`} style={{ aspectRatio: String(aspect), touchAction: zoom.s > 1 ? 'none' : undefined }}
        onPointerDown={(e) => { if (zoom.s > 1) dragRef.current = { x: e.clientX, y: e.clientY, cx: zoom.cx, cy: zoom.cy, moved: false }; }}
        onPointerMove={(e) => {
          const d = dragRef.current; if (!d || !frameRef.current) return;
          const r = frameRef.current.getBoundingClientRect();
          const dx = (e.clientX - d.x) / r.width, dy = (e.clientY - d.y) / r.height;
          if (Math.abs(dx) + Math.abs(dy) > 0.01) d.moved = true;
          if (d.moved) setZoom((z) => clampZoom({ ...z, cx: d.cx - dx / z.s, cy: d.cy - dy / z.s }));
        }}
        onPointerUp={() => { setTimeout(() => { dragRef.current = null; }, 0); }}
        onPointerLeave={() => { dragRef.current = null; }}
        onDoubleClick={() => setZoom({ s: 1, cx: 0.5, cy: 0.5 })}>
        <div className="absolute inset-0 origin-top-left" style={{ transform: zoom.s > 1 ? `translate(${(0.5 - zoom.cx * zoom.s) * 100}%, ${(0.5 - zoom.cy * zoom.s) * 100}%) scale(${zoom.s})` : undefined }}>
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
        <canvas ref={canvasRef} className={`absolute inset-0 w-full h-full ${onPersonClick?'cursor-pointer':'pointer-events-none'}`} onClick={e=>{if(dragRef.current?.moved||!onPersonClick||!positions)return;const r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height,b=boxesAt(positions,videoRef.current?.currentTime||0);for(const person of ['p1','p2'] as const){const q=b?.[person];if(q&&x>=q.x&&x<=q.x+q.w&&y>=q.y&&y<=q.y+q.h){onPersonClick(person);break;}}}} />
        </div>
        {overlay}
        <div className="absolute right-2 top-2 flex max-w-[96%] flex-wrap items-center justify-end gap-1 rounded-lg bg-black/60 p-1 text-white" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <button type="button" title="小さく" className="rounded p-1 hover:bg-white/20 disabled:opacity-40" disabled={zoom.s <= 1} onClick={() => zoomBy(0.8)}><Minus className="h-4 w-4" /></button>
          <span className="w-10 text-center text-xs tabular-nums">{zoom.s.toFixed(1)}倍</span>
          <button type="button" title="大きく（マウスのホイールでも）" className="rounded p-1 hover:bg-white/20" onClick={() => zoomBy(1.25)}><Plus className="h-4 w-4" /></button>
          <button type="button" title="打った人を大きく" className="flex items-center gap-1 rounded px-1.5 py-1 text-xs hover:bg-white/20" onClick={zoomToStriker}><ScanSearch className="h-4 w-4" />打った人を拡大</button>
          <span className="mx-0.5 h-5 w-px bg-white/30" />
          {looping
            ? <button type="button" title="くり返しを止める" className="flex items-center gap-1 rounded bg-orange-500 px-1.5 py-1 text-xs hover:bg-orange-600" onClick={stopLoop}><Pause className="h-4 w-4" />くり返し中（止める）</button>
            : <button type="button" title="近くの印の前1秒〜後0.6秒を、2人を大きくして0.25倍でくり返す" className="flex items-center gap-1 rounded px-1.5 py-1 text-xs hover:bg-white/20" onClick={startLoop}><Repeat className="h-4 w-4" />くり返し</button>}
          <button type="button" title="打つ0.5秒前で止めて、2人を大きく（中心・剣先を見る）" className="flex items-center gap-1 rounded px-1.5 py-1 text-xs hover:bg-white/20" onClick={showBefore}><Crosshair className="h-4 w-4" />直前で止める</button>
          <button type="button" title="音を出して、波形を見る" className="flex items-center gap-1 rounded px-1.5 py-1 text-xs hover:bg-white/20" onClick={() => void toggleSound()}>{sound === 'on' ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}{sound === 'loading' ? '読込中' : '音'}</button>
          {zoom.s > 1 && <button type="button" title="元の大きさ（ダブルクリックでも）" className="rounded p-1 hover:bg-white/20" onClick={() => setZoom({ s: 1, cx: 0.5, cy: 0.5 })}><Maximize className="h-4 w-4" /></button>}
        </div>
      </div>
      {sound === 'on' && <div>
        <canvas ref={waveRef} className="block h-12 w-full rounded bg-neutral-900" />
        <p className="text-[11px] text-muted-foreground">音（前後1.5秒・橙の線がいま）: とがった所が、竹刀の当たった音や発声です。色の線は印。</p>
      </div>}
      {sound === 'none' && <p className="text-xs text-amber-700">この動画の音を読めませんでした（音が入っていない動画かもしれません）。</p>}
      <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
        <span>{fmt(t)} / {fmt(dur)}　{playing ? '再生中' : '停止中'}</span>
        <span>{zoom.s > 1 ? '拡大中: ドラッグで動かす・ダブルクリックで元に戻す' : '帯をクリックするとその場面へ飛びます（飛ばした所は「見た範囲」に入りません）'}</span>
      </div>
      <div className="relative h-9 bg-neutral-800 rounded cursor-pointer select-none" onClick={onBarClick}>
        {reviewed.map(([a, b], i) => (
          <div key={i} className="absolute top-1 h-2.5 bg-neutral-400" style={{ left: pct(a), width: `calc(${pct(b)} - ${pct(a)})` }} />
        ))}
        {bands.map((x, i) => (
          <div key={`band${i}`} className="absolute bottom-0 h-1.5 opacity-90" style={{ left: pct(x.a), width: `calc(${pct(Math.max(x.b, x.a + 0.3))} - ${pct(x.a)})`, background: x.color }} />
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
