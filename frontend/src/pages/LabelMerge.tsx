// ④ 合体して2画面で比べる（/label/merge）。
// 選手の位置・打突・骨格の判定・直した骨格を全部まとめて「正解データで作った骨格」を作り、
// 左に前の骨格（アプリのまま）、右に正解データで作った骨格を並べて、同じ時刻で再生する。
// どちらにも正解の四角（①②）を重ねるので、線がちゃんと選手に乗っているかを見比べられる。
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Shell } from '@/pages/LabelStrikes';
import { Strip } from '@/pages/GroundTruthCheck';
import { boxesAt } from '@/components/labeling/PoseVideo';
import {
  drawPose, parsePositionLabels, parseSkeleton, parseStrikeLabels, parseTrackLabels, poseIndex, saveExport, stem, POSE_COLORS,
  type PositionLabels, type Skeleton, type StrikeLabels, type TrackLabels,
} from '@/lib/labeling';
import { hip, inside, trackingScenes, type TrackingScene } from '@/lib/gtScore';
import { mergeSkeleton, type MergeReport } from '@/lib/mergeSkeleton';

type Src = {
  videoName: string; videoUrl: string; before: Skeleton; after: Skeleton; report: MergeReport;
  positions: PositionLabels; strikes: StrikeLabels | null;
};
const CLS_COLOR = { correct: '#16a34a', wrong_person: '#dc2626', missing: '#a8a29e' } as const;
const WHO = { p1: '①', p2: '②' } as const;
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export default function LabelMerge() {
  const [src, setSrc] = useState<Src | null>(null);
  const [files, setFiles] = useState<{ video?: File; skel?: File; positions?: File; strikes?: File; tracking?: File; fixed?: File }>({});
  const [error, setError] = useState('');

  const start = async () => {
    setError('');
    try {
      const { video, skel, positions, strikes, tracking, fixed } = files;
      if (!video || !skel || !positions) throw new Error('「動画」「前の骨格」「選手の位置」の3つは必ず選んでください。');
      const before = parseSkeleton(await skel.text());
      const pos = parsePositionLabels(await positions.text());
      const fixedSkel = fixed ? parseSkeleton(await fixed.text()) : null;
      const track: TrackLabels | null = tracking ? parseTrackLabels(await tracking.text()) : null;
      const str = strikes ? parseStrikeLabels(await strikes.text()) : null;
      for (const [label, name] of [['前の骨格', before.video_name], ['直した骨格', fixedSkel?.video_name], ['選手の位置', pos.video_name], ['打突', str?.video_name]] as const) {
        if (name && stem(name) !== stem(video.name)) throw new Error(`${label}は「${name}」のものですが、動画は「${video.name}」です。同じ動画のものを選んでください。`);
      }
      const { skel: after, report } = mergeSkeleton(before, pos, track, fixedSkel);
      setSrc({ videoName: video.name, videoUrl: URL.createObjectURL(video), before, after, report, positions: pos, strikes: str });
    } catch (e: any) { setError(String(e?.message || e)); }
  };

  if (src) return <Compare src={src} onBack={() => { URL.revokeObjectURL(src.videoUrl); setSrc(null); }} />;
  const pick = (key: keyof typeof files, label: string, note: string, required = false) => (
    <label className="block rounded-lg border p-3 text-sm">
      <span className="font-semibold">{label}</span>{required ? <span className="ml-1 text-red-700">必須</span> : <span className="ml-1 text-muted-foreground">あれば</span>}
      <span className="block text-xs text-muted-foreground">{note}</span>
      <input className="mt-2 block w-full text-sm" type="file" accept={key === 'video' ? 'video/*' : '.json'} onChange={(e) => setFiles({ ...files, [key]: e.target.files?.[0] })} />
    </label>
  );
  return <Shell>
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-bold">④ 合体して2画面で比べる</h1>
      <p className="text-sm text-muted-foreground">選手の位置・打突・骨格の判定・直した骨格を全部まとめて「正解データで作った骨格」を作ります。左に前の骨格、右に作り直した骨格を並べて同じ時刻で再生するので、線がちゃんと選手に乗っているかを見比べられます。ファイルはこのPCの中で開くだけで、どこにも送りません。</p>
      {pick('video', '動画', '試合の動画（.mp4）', true)}
      {pick('skel', '前の骨格', 'アプリが出した骨格（動画と同じ名前の .json）', true)}
      {pick('positions', '① 選手の位置', '「選手の位置」で書き出したファイル', true)}
      {pick('strikes', '② 打突', '「打突の印付け」で書き出したファイル。打突の印を両方の画面に出します')}
      {pick('tracking', '補助: 骨格の判定', '「入れ替わっている」と答えた所を、位置の四角が無い時間でも直します')}
      {pick('fixed', '骨格を直したファイル', '「骨格を直す」で書き出した骨格。あれば、これを元に作り直します')}
      {error && <p className="text-sm text-red-700">{error}</p>}
      <Button className="w-full bg-[#e8553d] font-bold text-white hover:bg-[#d4472f]" onClick={() => void start()}>合体して2画面で見る</Button>
    </div>
  </Shell>;
}

function Compare({ src, onBack }: { src: Src; onBack: () => void }) {
  const left = useRef<HTMLVideoElement>(null), right = useRef<HTMLVideoElement>(null);
  const leftCanvas = useRef<HTMLCanvasElement>(null), rightCanvas = useRef<HTMLCanvasElement>(null);
  const [now, setNow] = useState(0), [playing, setPlaying] = useState(false), [rate, setRate] = useState(1);
  const fps = src.before.pose_fps || 10;
  const duration = Math.max(src.before.frames.length / fps, 1);
  const scenesBefore = useMemo(() => trackingScenes(src.positions, src.before), [src]);
  const scenesAfter = useMemo(() => trackingScenes(src.positions, src.after), [src]);
  const marks = useMemo(() => (src.strikes?.marks || []).filter((m) => m.side === 'L' || m.side === 'R'), [src]);

  // 左を親にして、右の動画を同じ時刻に合わせる。毎フレーム両方の骨格を描く
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const a = left.current, b = right.current;
      if (a && b) {
        if (Math.abs(b.currentTime - a.currentTime) > 0.12) b.currentTime = a.currentTime;
        if (a.paused !== b.paused) { if (a.paused) b.pause(); else void b.play().catch(() => {}); }
        draw(leftCanvas.current, a.currentTime, src.before, src.positions, marks);
        draw(rightCanvas.current, a.currentTime, src.after, src.positions, marks);
        setNow(a.currentTime);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [src, scenesBefore, scenesAfter, marks]);

  const toggle = () => { const a = left.current; if (!a) return; if (a.paused) void a.play(); else a.pause(); };
  const seek = (t: number) => { const a = left.current, b = right.current; if (!a) return; a.currentTime = Math.max(0, Math.min(duration, t)); if (b) b.currentTime = a.currentTime; };
  const jump = (t: number) => { seek(t - 1); void left.current?.play(); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === ' ') { e.preventDefault(); toggle(); }
      if (e.key === 'ArrowLeft') seek((left.current?.currentTime || 0) - (e.shiftKey ? 0.1 : 2));
      if (e.key === 'ArrowRight') seek((left.current?.currentTime || 0) + (e.shiftKey ? 0.1 : 2));
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [duration]);
  useEffect(() => { for (const v of [left.current, right.current]) if (v) v.playbackRate = rate; }, [rate]);

  const score = (scenes: TrackingScene[], who: 'p1' | 'p2') => {
    const mine = scenes.filter((s) => s.who === who);
    return mine.length ? Math.round((mine.filter((s) => s.cls === 'correct').length / mine.length) * 100) : null;
  };
  const exportMerged = () => saveExport(`${stem(src.videoName)}__正解で作った骨格.json`, {
    ...src.after, video: src.videoName, video_name: src.videoName, player_choice: 'ground_truth_merged',
    merged_at: new Date().toISOString(), merge_report: src.report,
  }, src.videoName);

  const panel = (title: string, note: string, ref: React.RefObject<HTMLVideoElement>, canvas: React.RefObject<HTMLCanvasElement>, scenes: TrackingScene[], muted: boolean, accent: string) =>
    <div className="min-w-0 space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold" style={{ color: accent }}>{title}</h2>
        <p className="text-sm tabular-nums">① <b>{score(scenes, 'p1') ?? '—'}%</b>　② <b>{score(scenes, 'p2') ?? '—'}%</b></p>
      </div>
      <p className="text-xs text-muted-foreground">{note}</p>
      <div className="relative overflow-hidden rounded-lg bg-black" style={{ outline: `3px solid ${accent}` }}>
        <video ref={ref} src={src.videoUrl} muted={muted} playsInline preload="auto" className="block w-full" onClick={toggle}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
        <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" />
      </div>
      <div className="space-y-1 text-xs">
        {(['p1', 'p2'] as const).map((who) => <Strip key={who} label={WHO[who]} duration={duration} now={now} onJump={jump}
          ticks={scenes.filter((s) => s.who === who).map((s) => ({ t: s.t, color: CLS_COLOR[s.cls], title: `${clock(s.t)} ${s.cls === 'correct' ? '乗っている' : s.swapped ? '①②が入れ替わり' : s.cls === 'missing' ? '線が無い' : '別の人'}` }))} />)}
      </div>
    </div>;

  return <Shell wide>
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">④ 合体して2画面で比べる</h1>
          <p className="text-sm text-muted-foreground">{src.videoName}　四角＝正解（人が付けた①緑・②青）、線＝骨格（P1 緑・P2 水色）。線が同じ番号の四角に入っていれば「乗っている」です。</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onBack}>ほかの動画にする</Button>
          <Button onClick={() => void exportMerged()}><Download className="mr-1 h-4 w-4" />作り直した骨格を書き出す</Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {panel('前の骨格分析', 'アプリが出したままの骨格', left, leftCanvas, scenesBefore, false, '#78716c')}
        {panel('正解データで作った骨格分析', `正解の四角に入る線を、${src.report.base === 'fixed' ? '直した骨格・アプリの骨格' : 'アプリの骨格'}から選び直したもの（合う線が無い ${src.report.offBox}か所）`, right, rightCanvas, scenesAfter, true, '#e8553d')}
      </div>

      <div className="sticky bottom-0 z-10 space-y-2 rounded-lg border bg-background/95 p-3 backdrop-blur">
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={toggle}>{playing ? <Pause className="mr-1 h-4 w-4" /> : <Play className="mr-1 h-4 w-4" />}{playing ? '止める' : '再生'}（スペース）</Button>
          <span className="tabular-nums text-sm">{clock(now)} / {clock(duration)}</span>
          <label className="text-sm">速さ <select className="ml-1 rounded border px-1 py-0.5" value={rate} onChange={(e) => setRate(Number(e.target.value))}>{[0.25, 0.5, 1, 1.5, 2].map((r) => <option key={r} value={r}>{r}倍</option>)}</select></label>
          <span className="text-xs text-muted-foreground">← → で2秒、Shift＋← → で1コマ動く</span>
        </div>
        <input type="range" className="w-full" min={0} max={duration} step={0.1} value={now} onChange={(e) => seek(Number(e.target.value))} aria-label="再生位置" />
        {marks.length > 0 && <Strip label="打突" duration={duration} now={now} onJump={jump} ticks={marks.map((m) => ({ t: m.t, color: m.side === 'L' ? '#16a34a' : '#2563eb', title: `${clock(m.t)} ${m.side === 'L' ? '左' : '右'}の選手が打突` }))} />}
        <p className="flex flex-wrap gap-x-4 text-xs text-muted-foreground">
          <span><i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: CLS_COLOR.correct }} />乗っている</span>
          <span><i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: CLS_COLOR.wrong_person }} />別の人・入れ替わり</span>
          <span><i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: CLS_COLOR.missing }} />線が無い</span>
          <span>帯を押すとその場面へ</span>
        </p>
      </div>
    </div>
  </Shell>;
}

function draw(c: HTMLCanvasElement | null, t: number, skel: Skeleton, positions: PositionLabels, marks: { t: number; side?: string }[]) {
  if (!c) return;
  const w = c.clientWidth, h = c.clientHeight, dpr = window.devicePixelRatio || 1;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const ctx = c.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const boxes = boxesAt(positions, t);
  (['p1', 'p2'] as const).forEach((who, i) => {
    const b = boxes?.[who]; if (!b) return;
    ctx.strokeStyle = i ? '#2563eb' : '#166534'; ctx.lineWidth = 3; ctx.setLineDash([8, 5]);
    ctx.strokeRect(b.x * w, b.y * h, b.w * w, b.h * h); ctx.setLineDash([]);
    ctx.fillStyle = ctx.strokeStyle; ctx.font = 'bold 16px sans-serif'; ctx.fillText(WHO[who], b.x * w + 4, b.y * h + 18);
  });
  const fr = skel.frames[poseIndex(skel, t)];
  for (const k of [0, 1]) drawPose(ctx, fr?.poses?.[k], POSE_COLORS[k], (x, y) => [x * w, y * h], `P${k + 1}`);
  // いま映っているコマで、線が同じ番号の四角に入っているかをその場で判定する
  ctx.font = 'bold 15px sans-serif';
  (['p1', 'p2'] as const).forEach((who, k) => {
    const box = boxes?.[who]; if (!box) return;
    const other = boxes?.[who === 'p1' ? 'p2' : 'p1'];
    const me = hip(fr?.poses?.[k]);
    const cls = !me ? 'missing' : inside(me, box) ? 'correct' : 'wrong_person';
    const text = `${WHO[who]} ${cls === 'correct' ? '○ 乗っている' : cls === 'missing' ? '− 線が無い' : other && me && inside(me, other) ? '✕ 入れ替わり' : '✕ 別の人'}`;
    const tw = ctx.measureText(text).width + 14;
    ctx.fillStyle = CLS_COLOR[cls]; ctx.fillRect(w - tw - 8, 8 + k * 26, tw, 22);
    ctx.fillStyle = '#fff'; ctx.fillText(text, w - tw - 1, 24 + k * 26);
  });
  const hit = marks.find((m) => Math.abs(m.t - t) < 0.35);
  if (hit) { ctx.font = 'bold 18px sans-serif'; ctx.lineWidth = 4; ctx.strokeStyle = '#000'; const s = `打突: ${hit.side === 'L' ? '左' : '右'}の選手`; ctx.strokeText(s, 10, 26); ctx.fillStyle = '#facc15'; ctx.fillText(s, 10, 26); }
}
