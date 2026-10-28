import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import LabelSubmitAction from '@/components/labeling/LabelSubmitAction';
import CompletenessChecklist from '@/components/labeling/CompletenessChecklist';
import { useAuth } from '@/lib/AuthContext';
import { Shell } from '@/pages/LabelStrikes';
import {
  buildWorklist, drawPose, exportName, loadDraft, loadLabelerName, parseSkeleton, poseIndex, saveDraft,
  saveExport, saveLabelerName, sha256File, measureVideoFps, type PositionBox, type PositionLabels, type PositionStatus,
  type Skeleton,
} from '@/lib/labeling';

const STATUS: [PositionStatus, string, string][] = [
  ['visible', '見えている', 'v'], ['hidden', '隠れている', 'h'], ['clinch', '鍔迫り合い', 'c'],
  ['unsure', '分からない', 'u'], ['not_yet_visible', 'まだ登場していない', 'n'], ['offscreen', '画面外', 'o'],
];
const keyOf = (t: number) => t.toFixed(3);
const MAAI = [['toma','遠間'],['issoku','一足一刀'],['chikama','近間'],['tsubazeri','鍔迫り合い'],['unsure','分からない']] as const;
const CENTER = [['p1','①'],['p2','②'],['even','互角'],['unsure','分からない']] as const;

export default function LabelPositions() {
  const { user } = useAuth();
  const [labeler, setLabeler] = useState(loadLabelerName());
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [skel, setSkel] = useState<Skeleton | null>(null);
  const [data, setData] = useState<PositionLabels | null>(null);
  const [times, setTimes] = useState<number[]>([]);
  const [index, setIndex] = useState(0);
  const [who, setWho] = useState<'p1' | 'p2'>('p1');
  const [hashProgress, setHashProgress] = useState(0);
  const [message, setMessage] = useState('');
  const [showSkeleton, setShowSkeleton] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const current = times[index] ?? 0;

  useEffect(() => {
    if (!labeler.trim() && user && (user.role === 'admin' || user.role === 'staff')) setLabeler(user.name || user.full_name || '');
  }, [user, labeler]);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => { if (data && videoFile) saveDraft(`positions:${videoFile.name}:${labeler}`, data); }, [data, videoFile, labeler]);
  useEffect(() => { if (video.current && times.length) video.current.currentTime = current; }, [current, times.length]);

  const draw = useCallback(() => {
    const v = video.current, c = canvas.current;
    if (!v || !c || !v.videoWidth) return;
    const w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.drawImage(v, 0, 0, w, h);
    if (skel && showSkeleton) {
      const f = skel.frames[poseIndex(skel, current)];
      (f?.poses || []).forEach((p, i) => drawPose(ctx, p, i ? '#2563eb' : '#166534', (x, y) => [x * w, y * h], `骨格P${i + 1}`));
    }
    const item = data?.items[keyOf(current)];
    (['p1', 'p2'] as const).forEach((p, i) => {
      const b = item?.[p].box; if (!b) return;
      ctx.strokeStyle = i ? '#2563eb' : '#166534'; ctx.lineWidth = who === p ? 4 : 2;
      ctx.strokeRect(b.x * w, b.y * h, b.w * w, b.h * h);
      ctx.fillStyle = ctx.strokeStyle; ctx.font = 'bold 16px sans-serif'; ctx.fillText(i ? '②' : '①', b.x * w + 4, b.y * h + 18);
    });
  }, [current, data, skel, who, showSkeleton]);
  useEffect(() => { draw(); }, [draw]);

  const start = async () => {
    if (!videoFile || !labeler.trim() || !video.current) return;
    saveLabelerName(labeler.trim()); setHashProgress(.01); setMessage('動画を確認しています…');
    const v = video.current;
    const avgFps = await measureVideoFps(v);
    const sha256 = await sha256File(videoFile, setHashProgress);
    const n = 80;
    const base = Array.from({ length: n }, (_, i) => (v.duration * (i + .5)) / n);
    const extra = skel ? buildWorklist(skel.frames, 100).filter((x) => x[1] === 'flagged').map(([i]) => i / skel.pose_fps) : [];
    const work = [...new Set([...base, ...extra].map((t) => Number(t.toFixed(3))))].sort((a, b) => a - b);
    const fresh: PositionLabels = { version: 1, kind: 'positions', schema_version: 1, video_name: videoFile.name,
      manifest: { sha256, bytes: videoFile.size, duration: v.duration, width: v.videoWidth, height: v.videoHeight,
        avg_fps: avgFps, fps_source: avgFps == null ? 'unknown' : 'measured', time_base: 'browser_currentTime_sec' }, anchors: [], items: {}, worklist: work, labeler: labeler.trim(), tool: 'web' };
    const prev = loadDraft<PositionLabels>(`positions:${videoFile.name}:${labeler.trim()}`);
    setData(prev?.manifest?.sha256 === sha256 ? prev : fresh); setTimes(work); setHashProgress(1); setMessage('');
  };
  const setPerson = (status: PositionStatus, box?: PositionBox) => {
    setData((d) => d ? { ...d, items: { ...d.items, [keyOf(current)]: {
      p1: d.items[keyOf(current)]?.p1 || { status: 'unsure' }, p2: d.items[keyOf(current)]?.p2 || { status: 'unsure' },
      [who]: { status, ...(box ? { box } : {}) },
    } } } : d);
    if (who === 'p1') setWho('p2'); else { setWho('p1'); setIndex((i) => Math.min(times.length - 1, i + 1)); }
  };
  const pointer = (e: React.PointerEvent<HTMLCanvasElement>, end = false) => {
    const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (!drag.current) { drag.current = { x, y }; e.currentTarget.setPointerCapture(e.pointerId); return; }
    if (!end) return;
    const a = drag.current; drag.current = null;
    const box = { x: Math.max(0, Math.min(a.x, x)), y: Math.max(0, Math.min(a.y, y)), w: Math.abs(x - a.x), h: Math.abs(y - a.y) };
    if (box.w > .01 && box.h > .01) setPerson('visible', box);
  };
  const anchor = () => {
    const item = data?.items[keyOf(current)]; if (!data || !item?.p1.box || !item.p2.box) { setMessage('①と②の枠を先に付けてください'); return; }
    setData({ ...data, anchors: [...data.anchors.filter((a) => Math.abs(a.t - current) > .01), { t: current, p1: item.p1.box, p2: item.p2.box }] });
    setMessage('このコマを本人確認の基準にしました');
  };
  const setFrameField = (field: 'maai' | 'center', value: string) => setData(d => d ? ({ ...d, items: { ...d.items, [keyOf(current)]: {
    ...d.items[keyOf(current)], p1: d.items[keyOf(current)]?.p1 || { status: 'unsure' }, p2: d.items[keyOf(current)]?.p2 || { status: 'unsure' }, [field]: value,
  } } } as PositionLabels) : d);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!data || e.target instanceof HTMLInputElement) return;
      const hit = STATUS.find((s) => s[2] === e.key); if (hit) { setPerson(hit[0]); e.preventDefault(); }
      else if (e.key === '1' || e.key === '2') setWho(e.key === '1' ? 'p1' : 'p2');
      else if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
      else if (e.key === 'ArrowRight') setIndex((i) => Math.min(times.length - 1, i + 1));
      else if ('qwert'.includes(e.key)) setFrameField('maai', MAAI['qwert'.indexOf(e.key)][0]);
      else if ('asdf'.includes(e.key)) setFrameField('center', CENTER['asdf'.indexOf(e.key)][0]);
    }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [data, times.length, who, current]);

  const done = useMemo(() => data ? Object.keys(data.items).length : 0, [data]);
  if (!data) return <Shell><div className="max-w-2xl mx-auto space-y-5"><h1 className="text-xl font-bold">選手の位置を付ける</h1>
    <p className="text-sm text-muted-foreground">①②は途中で左右が入れ替わっても同じ人物です。両者が最初にはっきり見えるコマで、左にいる人を①にします。</p>
    <label className="block text-sm font-semibold">名前<input className="mt-1 w-full border rounded-md px-3 py-2" value={labeler} onChange={(e) => setLabeler(e.target.value)} /></label>
    <label className="block border rounded-lg p-4 text-sm">動画<input className="block mt-2" type="file" accept="video/*" onChange={(e) => { const f = e.target.files?.[0] || null; setVideoFile(f); if (f) setUrl(URL.createObjectURL(f)); }} /></label>
    <label className="block border rounded-lg p-4 text-sm">骨格JSON（任意）<input className="block mt-2" type="file" accept=".json" onChange={async (e) => { const f = e.target.files?.[0]; if (f) try { setSkel(parseSkeleton(await f.text())); } catch (x) { setMessage(String(x)); } }} /></label>
    {url && <video ref={video} src={url} className="hidden" preload="metadata" />}
    <Button className="w-full" disabled={!videoFile || !labeler.trim()} onClick={start}>はじめる</Button>
    {hashProgress > 0 && hashProgress < 1 && <p className="text-sm">動画を確認中 {Math.round(hashProgress * 100)}%</p>}{message && <p className="text-sm text-red-600">{message}</p>}</div></Shell>;

  const item = data.items[keyOf(current)];
  return <Shell><div className="grid lg:grid-cols-[1fr_300px] gap-5"><main className="space-y-3">
    <div className="flex justify-between text-sm"><b>{videoFile?.name}</b><span>{index + 1}/{times.length}（{current.toFixed(2)}秒）・完了 {done}</span></div>
    <video ref={video} src={url} className="hidden" onSeeked={draw} />
    <canvas ref={canvas} className="w-full aspect-video bg-black rounded-md touch-none cursor-crosshair" onPointerDown={(e) => pointer(e)} onPointerUp={(e) => pointer(e, true)} aria-label="選手を囲む画面" />
    <div className="grid grid-cols-2 gap-2"><Button variant={who === 'p1' ? 'default' : 'outline'} onClick={() => setWho('p1')}>①を付ける</Button><Button variant={who === 'p2' ? 'default' : 'outline'} onClick={() => setWho('p2')}>②を付ける</Button></div>
    <div className="grid sm:grid-cols-3 gap-2">{STATUS.slice(1).map(([s, text, key]) => <Button key={s} variant="outline" onClick={() => setPerson(s)}>{key}　{text}</Button>)}</div>
    <section className="border-y py-3 space-y-3"><div><p className="mb-2 text-sm font-semibold">間合</p><div className="flex flex-wrap gap-2">{MAAI.map(([v,label],i)=><Button key={v} size="sm" variant={item?.maai===v?'default':'outline'} onClick={()=>setFrameField('maai',v)}>{'qwert'[i]} {label}</Button>)}</div></div><div><p className="mb-2 text-sm font-semibold">中心を取っている方</p><div className="flex flex-wrap gap-2">{CENTER.map(([v,label],i)=><Button key={v} size="sm" variant={item?.center===v?'default':'outline'} onClick={()=>setFrameField('center',v)}>{'asdf'[i]} {label}</Button>)}</div></div></section>
    <div className="flex gap-2"><Button variant="outline" onClick={() => setIndex((i) => Math.max(0, i - 1))}>← 前</Button><Button variant="outline" onClick={() => setIndex((i) => Math.min(times.length - 1, i + 1))}>次 →</Button><Button variant="outline" onClick={anchor}>本人確認の基準にする</Button></div>
    {message && <p className="text-sm text-amber-700">{message}</p>}
  </main><aside className="space-y-3 text-sm"><section className="border rounded-lg p-4 space-y-2"><h2 className="font-bold">付け方</h2><p>選んだ人物の頭から足までをドラッグして囲みます。胴を必ず含めてください。</p><p>①②が分かり直した場面では「本人確認の基準にする」を押します。迷ったら「分からない」です。</p><label className="flex items-center gap-2"><input type="checkbox" checked={showSkeleton} onChange={e=>setShowSkeleton(e.target.checked)}/>骨格の線を表示</label><p>現在: ① {item?.p1.status || '未入力'} / ② {item?.p2.status || '未入力'}</p></section>
    <CompletenessChecklist data={data} onJump={(text)=>{const m=text.match(/(\d+)コマ/);if(m)setIndex(Math.max(0, times.length-Number(m[1])));}} />
    <LabelSubmitAction data={data} />
    <Button variant="outline" className="w-full" onClick={() => saveExport(exportName(data.video_name, '位置', data.labeler), data, data.video_name)}><Download className="w-4 h-4 mr-1" />書き出す</Button>
    <p className="text-xs text-muted-foreground">キー: 1/2 人物、v 見える、h 隠れ、c 鍔迫り合い、u 分からない、n 未登場、o 画面外、←→ 移動</p></aside></div></Shell>;
}
