// 審判・観客の印付け（/label/people）。骨格が審判や観客に乗り移らないよう、
// 「この人は選手ではない」とAIに教えるための正解データを作る。
// 動画全体から散らした30コマで、審判と、選手の近くにいる観客をドラッグで囲む。誰もいなければ囲まずに次へ。
// 骨格の線（AIがいま選手だと思っている人）を薄く出すので、線が乗っている審判・観客は特に囲む。
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Upload, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import LabelSetup, { type LabelSource } from '@/components/labeling/LabelSetup';
import { Shell } from '@/pages/LabelStrikes';
import LabelSubmitAction from '@/components/labeling/LabelSubmitAction';
import { drawPose, loadDraft, saveDraft, saveExport, exportName, stem, POSE_COLORS, poseIndex, type Pose } from '@/lib/labeling';
import {
  buildPeopleTargets, newPeopleLabels, parsePeopleLabels, peopleKey, peopleReport, ROLE_TEXT,
  type PeopleBox, type PeopleLabels, type PeopleRole,
} from '@/lib/peopleLabels';

const draftKey = (s: LabelSource) => `people:${s.videoName}:${s.labeler}`;
const ROLE_COLOR: Record<PeopleRole, string> = { referee: '#ea580c', audience: '#64748b' };

export default function LabelPeople() {
  const [src, setSrc] = useState<LabelSource | null>(null);
  const [data, setData] = useState<PeopleLabels | null>(null);
  const [index, setIndex] = useState(0);
  // いまのコマで囲んだ枠（「このコマは終わり」で印に入る）
  const [boxes, setBoxes] = useState<PeopleBox[]>([]);
  const [role, setRole] = useState<PeopleRole>('referee');
  const [message, setMessage] = useState('');
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [rubber, setRubber] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const t = data?.targets[index] ?? 0;
  useEffect(() => { if (src && data) saveDraft(draftKey(src), data); }, [src, data]);

  const start = (s: LabelSource) => {
    setSrc(s);
    const prev = loadDraft<PeopleLabels>(draftKey(s));
    const same = prev?.kind === 'people' && (!prev.manifest?.sha256 || !s.manifest?.sha256 || prev.manifest.sha256 === s.manifest.sha256);
    const d = same && prev ? prev : newPeopleLabels(s.videoName, s.skelName, s.labeler, buildPeopleTargets(s.manifest?.duration || 0), s.manifest);
    setData(d);
    const first = d.targets.findIndex((x) => !(peopleKey(x) in d.items));
    setIndex(first < 0 ? 0 : first);
    if (same && prev && Object.keys(prev.items).length) setMessage(`前回の続きから始めます（${Object.keys(prev.items).length}コマ済み）`);
  };

  // コマが変わったら、そのコマで付けた枠を出し、動画をそのコマへ
  useEffect(() => {
    if (!data) return;
    setBoxes(data.items[peopleKey(t)]?.boxes ?? []);
    setRubber(null); drag.current = null;
    if (videoEl) { setReady(false); videoEl.pause(); setPlaying(false); videoEl.currentTime = t; }
  }, [t, videoEl, data?.targets]);

  const draw = useCallback(() => {
    const v = videoEl, c = canvas.current;
    if (!v || !c || !v.videoWidth || !src) return;
    const w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.drawImage(v, 0, 0, w, h);
    // AIがいま選手だと思っている人（骨格の線）を薄く
    const f = src.skel.frames[poseIndex(src.skel, v.currentTime)];
    ctx.globalAlpha = 0.55;
    (f?.poses || []).slice(0, 2).forEach((p, i) => drawPose(ctx, p as Pose, POSE_COLORS[i] || '#fff', (x, y) => [x * w, y * h]));
    ctx.globalAlpha = 1;
    if (playing) return;
    for (const b of boxes) {
      const col = ROLE_COLOR[b.role];
      ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.strokeRect(b.box.x * w, b.box.y * h, b.box.w * w, b.box.h * h);
      ctx.fillStyle = col; ctx.font = 'bold 15px sans-serif';
      const label = ROLE_TEXT[b.role];
      const tw = ctx.measureText(label).width;
      ctx.fillRect(b.box.x * w, b.box.y * h - 18, tw + 8, 18);
      ctx.fillStyle = '#fff'; ctx.fillText(label, b.box.x * w + 4, b.box.y * h - 4);
    }
    if (rubber) {
      ctx.strokeStyle = ROLE_COLOR[role]; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.strokeRect(rubber.x * w, rubber.y * h, rubber.w * w, rubber.h * h); ctx.setLineDash([]);
    }
  }, [videoEl, src, boxes, rubber, role, playing]);
  useEffect(() => { draw(); }, [draw, ready]);
  useEffect(() => {
    const on = () => draw();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [draw]);

  /** 前後1秒を再生して、誰が審判か動きで確かめる。終わったらコマに戻る */
  const playAround = () => {
    const v = videoEl; if (!v) return;
    v.currentTime = Math.max(0, t - 1); setPlaying(true); void v.play();
    let raf = 0;
    const tick = () => {
      draw();
      if (v.currentTime >= t + 1 || v.paused) { v.pause(); setPlaying(false); v.currentTime = t; return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    void raf;
  };

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
  };
  const rectOf = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (playing) return;
    drag.current = pos(e); e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => { if (drag.current) setRubber(rectOf(drag.current, pos(e))); };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = drag.current; drag.current = null; setRubber(null);
    if (!a) return;
    const box = rectOf(a, pos(e));
    if (box.w < 0.01 || box.h < 0.02) { setMessage('人を頭から足までドラッグして囲んでください'); return; }
    setBoxes((old) => [...old, { role, box }]);
    setMessage(`${ROLE_TEXT[role]}を囲みました。ほかにもいれば続けて囲み、終わったら「このコマは終わり」`);
  };

  const undo = useCallback(() => setBoxes((old) => old.slice(0, -1)), []);
  /** いまのコマを確かめ終わりにして、次のまだのコマへ */
  const finish = useCallback(() => {
    if (!data) return;
    const items = { ...data.items, [peopleKey(t)]: { t, boxes } };
    setData({ ...data, items });
    const next = data.targets.findIndex((x, i) => i > index && !(peopleKey(x) in items));
    const wrap = data.targets.findIndex((x) => !(peopleKey(x) in items));
    if (next >= 0) setIndex(next);
    else if (wrap >= 0) setIndex(wrap);
    else setMessage('全部のコマを確かめました。「アプリに送る」を押してください');
  }, [data, t, boxes, index]);
  const go = useCallback((d: -1 | 1) => { if (data) setIndex((i) => Math.max(0, Math.min(data.targets.length - 1, i + d))); }, [data]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!data || e.target instanceof HTMLInputElement) return;
      if (e.key === '3' || e.key === 'r') { setRole('referee'); e.preventDefault(); }
      else if (e.key === '4' || e.key === 'a') { setRole('audience'); e.preventDefault(); }
      else if (e.key === 'z') { undo(); e.preventDefault(); }
      else if (e.key === 'Enter') { finish(); e.preventDefault(); }
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === ' ') { playAround(); e.preventDefault(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const report = useMemo(() => (data ? peopleReport(data) : null), [data]);
  const loadFile = async (f: File) => {
    try {
      const d = parsePeopleLabels(await f.text());
      if (src?.manifest?.sha256 && d.manifest?.sha256 && d.manifest.sha256.toLowerCase() !== src.manifest.sha256.toLowerCase()) throw new Error(`別の動画（${d.video_name}）の印です`);
      if (!src?.manifest?.sha256 && stem(d.video_name) !== stem(src?.videoName || '')) throw new Error(`別の動画（${d.video_name}）の印です`);
      setData({ ...d, labeler: src!.labeler });
      const first = d.targets.findIndex((x) => !(peopleKey(x) in d.items));
      setIndex(first < 0 ? 0 : first);
      setMessage(`読み込みました（${Object.keys(d.items).length}コマ済み）`);
    } catch (x: any) { setMessage(`読めませんでした: ${x?.message || x}`); }
  };

  if (!src || !data) return <Shell><LabelSetup title="審判・観客の印付け" onReady={start} /></Shell>;
  const done = peopleKey(t) in data.items;
  const btn = 'min-h-10 h-10 px-2 text-sm';
  return <Shell>
    <video ref={setVideoEl} src={src.videoUrl} muted playsInline preload="auto" className="hidden"
      onSeeked={() => { setReady(true); draw(); }} onLoadedData={() => draw()} />
    <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
      <main className="space-y-2 min-w-0">
        <div className="flex flex-wrap justify-between gap-x-3 text-sm">
          <b className="truncate max-w-full">{src.videoName}</b>
          <span>{index + 1}/{data.targets.length}コマ（{t.toFixed(1)}秒）{done && <span className="ml-1 text-emerald-700">済み</span>}</span>
        </div>
        <canvas ref={canvas} className="w-full aspect-video bg-black rounded-md touch-none cursor-crosshair" aria-label="審判・観客を囲む画面"
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; setRubber(null); }} />
        <p className="text-xs text-muted-foreground">色の線は、AIがいま選手だと思っている人です。線が審判や観客に乗っていたら、その人は必ず囲んでください。</p>
        {message && <p role="status" className="text-sm text-amber-700">{message}</p>}
      </main>
      <aside className="border rounded-lg p-3 space-y-3 text-sm lg:sticky lg:top-3">
        <div className="grid grid-cols-2 gap-1.5">
          <Button className={btn} variant={role === 'referee' ? 'default' : 'outline'} onClick={() => setRole('referee')}>3　審判を囲む</Button>
          <Button className={btn} variant={role === 'audience' ? 'default' : 'outline'} onClick={() => setRole('audience')}>4　観客を囲む</Button>
        </div>
        <p className="text-xs text-muted-foreground">選んだ人を、頭から足までドラッグで囲みます。1コマに何人でも囲めます。</p>
        <p className="text-xs">このコマ: 審判 {boxes.filter((b) => b.role === 'referee').length}・観客 {boxes.filter((b) => b.role === 'audience').length}</p>
        <Button className={`w-full ${btn}`} onClick={finish}><kbd className="mr-2">Enter</kbd>このコマは終わり（次へ）</Button>
        <div className="grid grid-cols-2 gap-1.5">
          <Button className={btn} variant="outline" disabled={!boxes.length} onClick={undo}><kbd className="mr-1">z</kbd>1つ取り消す</Button>
          <Button className={btn} variant="outline" disabled={playing} onClick={playAround}><Play className="w-4 h-4 mr-1" />前後を見る</Button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <Button className={btn} variant="outline" disabled={index === 0} onClick={() => go(-1)}>← 前</Button>
          <Button className={btn} variant="outline" disabled={index >= data.targets.length - 1} onClick={() => go(1)}>次 →</Button>
        </div>
        {report && <div className="rounded border bg-muted/40 p-2 text-xs space-y-1">
          <p className="font-semibold">確かめたコマ {report.done}/{report.total}</p>
          <div className="h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-emerald-600" style={{ width: `${Math.round(report.done / Math.max(1, report.total) * 100)}%` }} /></div>
          <p>これまで: 審判 {report.referee}・観客 {report.audience}</p>
        </div>}
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer font-semibold">付け方</summary>
          <div className="mt-1 space-y-1">
            <p>審判は必ず囲みます（選手と同じ黒い袴のことが多く、AIが間違えやすい）。</p>
            <p>観客は、選手のすぐ近く・後ろにいる人や、面をつけて立っている人を囲みます。遠くに座っている観客は囲まなくても大丈夫です。</p>
            <p>半分しか写っていない人も、見えている所を囲みます。誰もいなければ、囲まずに「このコマは終わり」。</p>
            <p>キー: 3 審判 / 4 観客 / z 取り消し / Enter 終わり / space 前後を見る / ←→ コマ</p>
          </div>
        </details>
        <LabelSubmitAction data={data} />
        <Button variant="outline" className="w-full" onClick={() => saveExport(exportName(src.videoName, '審判・観客', src.labeler), data, src.videoName)}>
          <Download className="w-4 h-4 mr-1" />書き出す
        </Button>
        <label className="flex items-center gap-2 text-xs cursor-pointer"><Upload className="w-4 h-4" />書き出した印を読み込んで続ける
          <input type="file" accept=".json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void loadFile(f); }} />
        </label>
      </aside>
    </div>
  </Shell>;
}
