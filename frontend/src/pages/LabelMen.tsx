// 面の印付け（/label/men）。人の頭を押して、面をかぶっているか（面あり／面なし）を付ける。
// 骨格の追跡が「面をかぶっている人」を選手の候補にしているので、その見分けを学習し直す正解データになる。
// 動画全体から散らした30コマ。押したらすぐ印に入る（「このコマは終わり」を押し忘れても消えない）。
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Upload, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import LabelSetup, { type LabelSource } from '@/components/labeling/LabelSetup';
import { Shell } from '@/pages/LabelStrikes';
import LabelSubmitAction from '@/components/labeling/LabelSubmitAction';
import { drawPose, loadDraft, saveDraft, saveExport, exportName, stem, POSE_COLORS, poseIndex, type Pose } from '@/lib/labeling';
import { buildMenTargets, menKey, menReport, newMenLabels, parseMenLabels, type MenHead, type MenLabels } from '@/lib/menLabels';

const draftKey = (s: LabelSource) => `men:${s.videoName}:${s.labeler}`;

export default function LabelMen() {
  const [src, setSrc] = useState<LabelSource | null>(null);
  const [data, setData] = useState<MenLabels | null>(null);
  const [index, setIndex] = useState(0);
  const [heads, setHeads] = useState<MenHead[]>([]);
  // 押したときに付く印: 面あり（m）／面なし（n）
  const [mode, setMode] = useState<boolean>(true);
  const [message, setMessage] = useState('');
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [showSkel, setShowSkel] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const dirty = useRef(false);

  const t = data?.targets[index] ?? 0;
  useEffect(() => { if (src && data) saveDraft(draftKey(src), data); }, [src, data]);

  const start = (s: LabelSource) => {
    setSrc(s);
    const prev = loadDraft<MenLabels>(draftKey(s));
    const same = prev?.kind === 'men' && (!prev.manifest?.sha256 || !s.manifest?.sha256 || prev.manifest.sha256 === s.manifest.sha256);
    const d = same && prev ? prev : newMenLabels(s.videoName, s.skelName, s.labeler, buildMenTargets(s.manifest?.duration || 0), s.manifest);
    setData(d);
    const first = d.targets.findIndex((x) => !(menKey(x) in d.items));
    setIndex(first < 0 ? 0 : first);
    if (same && prev && Object.keys(prev.items).length) setMessage(`前回の続きから始めます（${Object.keys(prev.items).length}コマ済み）`);
  };

  useEffect(() => {
    if (!data) return;
    setHeads(data.items[menKey(t)]?.heads ?? []);
    if (videoEl) { setReady(false); videoEl.pause(); setPlaying(false); videoEl.currentTime = t; }
  }, [t, videoEl, data?.targets]);

  // 押したらすぐ印に入れる
  useEffect(() => {
    if (!dirty.current) return;
    dirty.current = false;
    setData((d) => d ? { ...d, items: { ...d.items, [menKey(t)]: { t, heads } } } : d);
  }, [heads, t]);

  const draw = useCallback(() => {
    const v = videoEl, c = canvas.current;
    if (!v || !c || !v.videoWidth || !src) return;
    const w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.drawImage(v, 0, 0, w, h);
    if (showSkel) {
      const f = src.skel.frames[poseIndex(src.skel, v.currentTime)];
      ctx.globalAlpha = 0.5;
      (f?.poses || []).slice(0, 2).forEach((p, i) => drawPose(ctx, p as Pose, POSE_COLORS[i] || '#fff', (x, y) => [x * w, y * h]));
      ctx.globalAlpha = 1;
    }
    if (playing) return;
    for (const hd of heads) {
      const x = hd.x * w, y = hd.y * h, col = hd.men ? '#16a34a' : '#6b7280';
      ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.stroke();
      const label = hd.men ? '面' : 'なし';
      ctx.font = 'bold 13px sans-serif';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = col; ctx.fillRect(x + 11, y - 20, tw + 8, 18);
      ctx.fillStyle = '#fff'; ctx.fillText(label, x + 15, y - 6);
    }
  }, [videoEl, src, heads, playing, showSkel]);
  useEffect(() => { draw(); }, [draw, ready]);
  useEffect(() => {
    const on = () => draw();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [draw]);

  const playAround = () => {
    const v = videoEl; if (!v) return;
    v.currentTime = Math.max(0, t - 1); setPlaying(true); void v.play();
    const tick = () => {
      draw();
      if (v.currentTime >= t + 1 || v.paused) { v.pause(); setPlaying(false); v.currentTime = t; return; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  const onClick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (playing) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    // 付けた印の近くを押したら、その印を消す（押し間違いの直し）
    const near = heads.findIndex((hd) => Math.hypot((hd.x - x) * r.width, (hd.y - y) * r.height) < 12);
    dirty.current = true;
    if (near >= 0) { setHeads((old) => old.filter((_, i) => i !== near)); setMessage('印を消しました'); return; }
    setHeads((old) => [...old, { x, y, men: mode }]);
    setMessage(mode ? '面ありを付けました' : '面なしを付けました');
  };

  const undo = useCallback(() => { dirty.current = true; setHeads((old) => old.slice(0, -1)); }, []);
  const finish = useCallback(() => {
    if (!data) return;
    const items = { ...data.items, [menKey(t)]: { t, heads } };
    setData({ ...data, items });
    const next = data.targets.findIndex((x, i) => i > index && !(menKey(x) in items));
    const wrap = data.targets.findIndex((x) => !(menKey(x) in items));
    if (next >= 0) setIndex(next);
    else if (wrap >= 0) setIndex(wrap);
    else setMessage('全部のコマを確かめました。「アプリに送る」を押してください');
  }, [data, t, heads, index]);
  const go = useCallback((d: -1 | 1) => { if (data) setIndex((i) => Math.max(0, Math.min(data.targets.length - 1, i + d))); }, [data]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!data || e.target instanceof HTMLInputElement) return;
      if (e.key === 'm') { setMode(true); e.preventDefault(); }
      else if (e.key === 'n') { setMode(false); e.preventDefault(); }
      else if (e.key === 'z') { undo(); e.preventDefault(); }
      else if (e.key === 'Enter') { finish(); e.preventDefault(); }
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === ' ') { playAround(); e.preventDefault(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const report = useMemo(() => (data ? menReport(data) : null), [data]);
  const loadFile = async (f: File) => {
    try {
      const d = parseMenLabels(await f.text());
      if (src?.manifest?.sha256 && d.manifest?.sha256 && d.manifest.sha256.toLowerCase() !== src.manifest.sha256.toLowerCase()) throw new Error(`別の動画（${d.video_name}）の印です`);
      if (!src?.manifest?.sha256 && stem(d.video_name) !== stem(src?.videoName || '')) throw new Error(`別の動画（${d.video_name}）の印です`);
      setData({ ...d, labeler: src!.labeler });
      const first = d.targets.findIndex((x) => !(menKey(x) in d.items));
      setIndex(first < 0 ? 0 : first);
      setMessage(`読み込みました（${Object.keys(d.items).length}コマ済み）`);
    } catch (x: any) { setMessage(`読めませんでした: ${x?.message || x}`); }
  };

  if (!src || !data) return <Shell><LabelSetup title="面の印付け" onReady={start} /></Shell>;
  const done = menKey(t) in data.items;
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
        <canvas ref={canvas} className="w-full aspect-video bg-black rounded-md touch-none cursor-crosshair" aria-label="頭を押す画面" onPointerUp={onClick} />
        {message && <p role="status" className="text-sm text-amber-700">{message}</p>}
      </main>
      <aside className="border rounded-lg p-3 space-y-3 text-sm lg:sticky lg:top-3">
        <p className="font-semibold">頭を押して、面をかぶっているかを付ける</p>
        <div className="grid grid-cols-2 gap-1.5">
          <Button className={btn} variant={mode ? 'default' : 'outline'} onClick={() => setMode(true)}><kbd className="mr-1">m</kbd>面あり</Button>
          <Button className={btn} variant={!mode ? 'default' : 'outline'} onClick={() => setMode(false)}><kbd className="mr-1">n</kbd>面なし</Button>
        </div>
        <p className="text-xs text-muted-foreground">選んだ方で、人の頭を押します。選手・面をつけた観客は「面あり」、審判・面をつけていない観客は「面なし」。付けた印をもう一度押すと消えます。</p>
        <p className="text-xs">このコマ: 面あり {heads.filter((h) => h.men).length}・面なし {heads.filter((h) => !h.men).length}</p>
        <Button className={`w-full ${btn}`} onClick={finish}><kbd className="mr-2">Enter</kbd>このコマは終わり（次へ）</Button>
        <div className="grid grid-cols-2 gap-1.5">
          <Button className={btn} variant="outline" disabled={!heads.length} onClick={undo}><kbd className="mr-1">z</kbd>1つ取り消す</Button>
          <Button className={btn} variant="outline" disabled={playing} onClick={playAround}><Play className="w-4 h-4 mr-1" />前後を見る</Button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <Button className={btn} variant="outline" disabled={index === 0} onClick={() => go(-1)}>← 前</Button>
          <Button className={btn} variant="outline" disabled={index >= data.targets.length - 1} onClick={() => go(1)}>次 →</Button>
        </div>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={showSkel} onChange={(e) => setShowSkel(e.target.checked)} />骨格の線を出す</label>
        {report && <div className="rounded border bg-muted/40 p-2 text-xs space-y-1">
          <p className="font-semibold">確かめたコマ {report.done}/{report.total}</p>
          <div className="h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-emerald-600" style={{ width: `${Math.round(report.done / Math.max(1, report.total) * 100)}%` }} /></div>
          <p>これまで: 面あり {report.men}・面なし {report.bare}</p>
        </div>}
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer font-semibold">付け方</summary>
          <div className="mt-1 space-y-1">
            <p>コートの中と、そのまわりで立っている人を中心に押します。選手2人と審判は必ず押してください。</p>
            <p>遠くに座っている観客は、はっきり分かる人だけで大丈夫です。分からない人は押さなくてかまいません。</p>
            <p>頭の真ん中（面なら面金のあたり）を押します。</p>
            <p>キー: m 面あり / n 面なし / z 取り消し / Enter 終わり / space 前後を見る / ←→ コマ</p>
          </div>
        </details>
        <LabelSubmitAction data={data} />
        <Button variant="outline" className="w-full" onClick={() => saveExport(exportName(src.videoName, '面', src.labeler), data, src.videoName)}>
          <Download className="w-4 h-4 mr-1" />書き出す
        </Button>
        <label className="flex items-center gap-2 text-xs cursor-pointer"><Upload className="w-4 h-4" />書き出した印を読み込んで続ける
          <input type="file" accept=".json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void loadFile(f); }} />
        </label>
      </aside>
    </div>
  </Shell>;
}
