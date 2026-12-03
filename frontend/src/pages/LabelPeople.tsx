// 審判・観客の印付け（/label/people）。骨格が審判や観客に乗り移らないよう、
// 「この人は選手ではない」とAIに教えるための正解データを作る。
// 動画全体から散らした30コマで、選手以外の人（審判・選手の近くの観客）をドラッグで囲む。誰もいなければ囲まずに次へ。
// 審判か観客かは見分けにくく、AIに教えるのは「選手ではない」だけなので、分けずに1つのボタンにしている。
// 骨格の線（AIがいま選手だと思っている人）を薄く出すので、線が乗っている人は特に囲む。
// 審判の旗はクリックで押す（クリック＝旗、ドラッグ＝人を囲む）。旗を持つ人＝審判と教える材料・旗を見つけるAIの材料。
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Upload, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import LabelSetup, { type LabelSource } from '@/components/labeling/LabelSetup';
import { Shell } from '@/pages/LabelStrikes';
import LabelSubmitAction from '@/components/labeling/LabelSubmitAction';
import { drawPose, loadDraft, saveDraft, saveExport, exportName, stem, POSE_COLORS, poseIndex, type Pose } from '@/lib/labeling';
import {
  buildPeopleTargets, newPeopleLabels, parsePeopleLabels, peopleKey, peopleReport, ROLE_TEXT,
  type PeopleBox, type PeopleFlag, type PeopleLabels, type PeopleRole,
} from '@/lib/peopleLabels';

const draftKey = (s: LabelSource) => `people:${s.videoName}:${s.labeler}`;
const ROLE_COLOR: Record<PeopleRole, string> = { other: '#ea580c', referee: '#ea580c', audience: '#64748b' };
const role: PeopleRole = 'other';

export default function LabelPeople() {
  const [src, setSrc] = useState<LabelSource | null>(null);
  const [data, setData] = useState<PeopleLabels | null>(null);
  const [index, setIndex] = useState(0);
  // いまのコマで囲んだ枠（「このコマは終わり」で印に入る）
  const [boxes, setBoxes] = useState<PeopleBox[]>([]);
  // いまのコマで押した旗（クリック＝旗、ドラッグ＝人を囲む）
  const [flags, setFlags] = useState<PeopleFlag[]>([]);
  // 取り消しの順番（最後に付けたものから消す）
  const order = useRef<('box' | 'flag')[]>([]);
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
    const it = data.items[peopleKey(t)];
    setBoxes(it?.boxes ?? []);
    setFlags(it?.flags ?? []);
    order.current = [...(it?.boxes ?? []).map(() => 'box' as const), ...(it?.flags ?? []).map(() => 'flag' as const)];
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
    // 押した旗: 赤い輪と「旗」
    for (const fl of flags) {
      const x = fl.x * w, y = fl.y * h;
      ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 2; ctx.strokeStyle = '#dc2626'; ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#dc2626'; ctx.fillRect(x + 12, y - 20, 22, 18);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 13px sans-serif'; ctx.fillText('旗', x + 16, y - 6);
    }
    if (rubber) {
      ctx.strokeStyle = ROLE_COLOR[role]; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.strokeRect(rubber.x * w, rubber.y * h, rubber.w * w, rubber.h * h); ctx.setLineDash([]);
    }
  }, [videoEl, src, boxes, flags, rubber, playing]);
  useEffect(() => { draw(); }, [draw, ready]);
  useEffect(() => {
    const on = () => draw();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [draw]);

  /** 前後1秒を再生して、誰が選手か動きで確かめる。終わったらコマに戻る */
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
    const b = pos(e);
    const box = rectOf(a, b);
    // ほとんど動かさずに押した＝旗を押した
    if (box.w < 0.012 && box.h < 0.012) {
      dirty.current = true;
      setFlags((old) => [...old, { x: b.x, y: b.y }]);
      order.current.push('flag');
      setMessage('旗を押しました。もう1本の旗や、ほかの審判の旗も押せます');
      return;
    }
    if (box.w < 0.01 || box.h < 0.02) { setMessage('人を頭から足までドラッグして囲んでください'); return; }
    dirty.current = true;
    setBoxes((old) => [...old, { role, box }]);
    order.current.push('box');
    setMessage(`${ROLE_TEXT[role]}を囲みました。ほかにもいれば続けて囲み、終わったら「このコマは終わり」`);
  };

  const undo = useCallback(() => {
    const last = order.current.pop();
    if (last) dirty.current = true;
    if (last === 'flag') setFlags((old) => old.slice(0, -1));
    else if (last === 'box') setBoxes((old) => old.slice(0, -1));
  }, []);
  // 囲み・旗を付けたら（取り消したら）すぐ印に入れる。「このコマは終わり」を押し忘れて送っても消えないように
  const dirty = useRef(false);
  useEffect(() => {
    if (!dirty.current) return;
    dirty.current = false;
    setData((d) => d ? { ...d, items: { ...d.items, [peopleKey(t)]: { t, boxes, ...(flags.length ? { flags } : {}) } } } : d);
  }, [boxes, flags, t]);
  /** いまのコマを確かめ終わりにして、次のまだのコマへ */
  const finish = useCallback(() => {
    if (!data) return;
    const items = { ...data.items, [peopleKey(t)]: { t, boxes, ...(flags.length ? { flags } : {}) } };
    setData({ ...data, items });
    const next = data.targets.findIndex((x, i) => i > index && !(peopleKey(x) in items));
    const wrap = data.targets.findIndex((x) => !(peopleKey(x) in items));
    if (next >= 0) setIndex(next);
    else if (wrap >= 0) setIndex(wrap);
    else setMessage('全部のコマを確かめました。「アプリに送る」を押してください');
  }, [data, t, boxes, flags, index]);
  const go = useCallback((d: -1 | 1) => { if (data) setIndex((i) => Math.max(0, Math.min(data.targets.length - 1, i + d))); }, [data]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!data || e.target instanceof HTMLInputElement) return;
      if (e.key === 'z') { undo(); e.preventDefault(); }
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
        <canvas ref={canvas} className="w-full aspect-video bg-black rounded-md touch-none cursor-crosshair" aria-label="選手以外の人を囲む画面"
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; setRubber(null); }} />
        <p className="text-xs text-muted-foreground">色の線は、AIがいま選手だと思っている人です。線が選手以外の人に乗っていたら、その人は必ず囲んでください。</p>
        {message && <p role="status" className="text-sm text-amber-700">{message}</p>}
      </main>
      <aside className="border rounded-lg p-3 space-y-3 text-sm lg:sticky lg:top-3">
        <p className="font-semibold">選手以外の人を囲む・旗を押す</p>
        <p className="text-xs text-muted-foreground">審判・選手の近くの観客など、選手ではない人を頭から足までドラッグで囲みます。審判か観客かは分けなくて大丈夫です。1コマに何人でも囲めます。</p>
        <p className="text-xs text-muted-foreground"><b className="text-red-700">審判の旗は、旗の上をクリック</b>します（赤・白どちらも。見えている旗は全部）。旗を持っている人は審判だとAIが覚えます。</p>
        <p className="text-xs">このコマ: 囲んだ人 {boxes.length}・旗 {flags.length}</p>
        <Button className={`w-full ${btn}`} onClick={finish}><kbd className="mr-2">Enter</kbd>このコマは終わり（次へ）</Button>
        <div className="grid grid-cols-2 gap-1.5">
          <Button className={btn} variant="outline" disabled={!boxes.length && !flags.length} onClick={undo}><kbd className="mr-1">z</kbd>1つ取り消す</Button>
          <Button className={btn} variant="outline" disabled={playing} onClick={playAround}><Play className="w-4 h-4 mr-1" />前後を見る</Button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <Button className={btn} variant="outline" disabled={index === 0} onClick={() => go(-1)}>← 前</Button>
          <Button className={btn} variant="outline" disabled={index >= data.targets.length - 1} onClick={() => go(1)}>次 →</Button>
        </div>
        {report && <div className="rounded border bg-muted/40 p-2 text-xs space-y-1">
          <p className="font-semibold">確かめたコマ {report.done}/{report.total}</p>
          <div className="h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-emerald-600" style={{ width: `${Math.round(report.done / Math.max(1, report.total) * 100)}%` }} /></div>
          <p>これまで: 囲んだ人 {report.people}・旗 {report.flags}</p>
        </div>}
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer font-semibold">付け方</summary>
          <div className="mt-1 space-y-1">
            <p>審判は必ず囲みます（選手と同じ黒い袴のことが多く、AIが間違えやすい）。</p>
            <p>選手のすぐ近く・後ろにいる人や、面をつけて立っている人も囲みます。遠くに座っている観客は囲まなくても大丈夫です。</p>
            <p>半分しか写っていない人も、見えている所を囲みます。誰もいなければ、囲まずに「このコマは終わり」。</p>
            <p>審判の旗は、旗の布の上をクリック。巻いてある旗・下ろしている旗も、見えていれば押します。</p>
            <p>キー: z 取り消し（囲み・旗の最後の1つ） / Enter 終わり / space 前後を見る / ←→ コマ</p>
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
