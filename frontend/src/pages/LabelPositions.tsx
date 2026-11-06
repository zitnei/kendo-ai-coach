import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import LabelSubmitAction from '@/components/labeling/LabelSubmitAction';
import CompletenessChecklist from '@/components/labeling/CompletenessChecklist';
import { useAuth } from '@/lib/AuthContext';
import { useSearchParams } from 'react-router-dom';
import { loadAssignedVideo } from '@/lib/assigned';
import FolderPicker, { bundleFromFiles, pickFilesNearRoot, type PickedBundle } from '@/components/labeling/FolderPicker';
import { MaybeAssigned } from '@/components/labeling/AssignedPicker';
import FixBanner from '@/components/labeling/FixBanner';
import { mergeSkeleton } from '@/lib/mergeSkeleton';
import { applyFills, fillTargets, runFill, type Fills } from '@/lib/boxPose';
import { prefillPositions } from '@/lib/positionPrefill';
import { trackingScenes } from '@/lib/gtScore';
import { fixFor, pendingFix, saveFixResult, type FixRequest } from '@/lib/gtDataset';
import { Shell } from '@/pages/LabelStrikes';
import {
  buildWorklist, stem, POSE_COLORS, parsePositionLabels, drawPose, exportName, loadDraft, loadLabelerName, parseSkeleton, poseIndex, saveDraft,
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
type Row = PositionLabels['items'][string];
/** AIの案がまだ確かめられていない場面か */
const hasSuggested = (row: Row | undefined) => row?.p1?.ai === 'suggested' || row?.p2?.ai === 'suggested' || row?.maai_ai === 'suggested';
const personDone = (p: any) => !!p?.status && (p.status !== 'visible' || !!p.box);
/** 人が枠・状態を付けないといけない場面か（AIが入れられなかった所） */
const needsHand = (row: Row | undefined) => !personDone(row?.p1) || !personDone(row?.p2);
/** AIの案を全部「合っている」にする */
const acceptRow = (row: Row): Row => ({
  ...row,
  p1: row.p1?.ai === 'suggested' ? { ...row.p1, ai: 'accepted' } : row.p1,
  p2: row.p2?.ai === 'suggested' ? { ...row.p2, ai: 'accepted' } : row.p2,
  ...(row.maai_ai === 'suggested' ? { maai_ai: 'accepted' as const } : {}),
});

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
  // 骨格の線は、ふだんは出す（消した人はこの端末で覚えておく）
  const [showSkeleton, setShowSkeleton] = useState(() => { try { return localStorage.getItem('label-positions:skeleton') !== 'off'; } catch { return true; } });
  useEffect(() => { try { localStorage.setItem('label-positions:skeleton', showSkeleton ? 'on' : 'off'); } catch { /* 覚えられなくても動く */ } }, [showSkeleton]);
  // 骨格: 元の骨格か、付けた位置で直した骨格（①②の枠に合う線を選び直したもの）か
  const [skelMode, setSkelMode] = useState<'raw' | 'fixed'>(() => { try { return localStorage.getItem('label-positions:skel-mode') === 'raw' ? 'raw' : 'fixed'; } catch { return 'fixed'; } });
  useEffect(() => { try { localStorage.setItem('label-positions:skel-mode', skelMode); } catch { /* なし */ } }, [skelMode]);
  const [merged, setMerged] = useState<{ skel: Skeleton; report: any } | null>(null);
  // 枠の中で探してうめた骨格（この端末に覚えておく）
  const [fills, setFills] = useState<Fills>({});
  const [fillRun, setFillRun] = useState<{ done: number; total: number; found: number } | null>(null);
  const stopFill = useRef(false);
  const finalSkel = useMemo(() => (merged ? applyFills(merged.skel, fills) : null), [merged, fills]);
  const [playing, setPlaying] = useState(false);
  const [displayTime, setDisplayTime] = useState(0);
  const [videoDur, setVideoDur] = useState(0);
  const [skelName, setSkelName] = useState('');
  // 作った正解データ（選手の位置のJSON）を読み込んで直す
  const [editFile, setEditFile] = useState<PositionLabels | null>(null);
  const [editName, setEditName] = useState('');
  const readEdit = async (f: File): Promise<PositionLabels | null> => {
    try { const d = parsePositionLabels(await f.text()); setEditFile(d); setEditName(f.name); return d; }
    catch (x: any) { setMessage(`正解データを読めませんでした: ${x?.message || x}`); return null; }
  };
  const findEdit = async (files: File[]) => {
    for (const f of files.filter((x) => /\.json$/i.test(x.name))) {
      try { const raw = JSON.parse(await f.text()); if (raw?.kind === 'positions') { await readEdit(f); return; } } catch { /* 骨格など */ }
    }
  };
  /** 読み込んだ正解データで画面を始める（場面は、そのデータの場面） */
  const openEdit = (d: PositionLabels) => {
    const list = d.worklist?.length ? d.worklist : Object.keys(d.items).map(Number).sort((a, b) => a - b);
    const ok = (t: number) => { const row = d.items[keyOf(t)]; const v = (x: any) => !!x?.status && (x.status !== 'visible' || !!x.box); return v(row?.p1) && v(row?.p2); };
    const first = list.findIndex((t) => !ok(t));
    setData({ ...d }); setTimes(list); setIndex(Math.max(0, first)); setQuickMode(false); setHashProgress(1);
    setMessage(`正解データ（${d.labeler}・${list.length}場面）を読み込みました。下の帯で場面を選び、直したい枠を描き直してください。止めた所に描くと場面が増えます`);
  };
  const [quickMode, setQuickMode] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const displayTimeRef = useRef(0);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const current = times[index] ?? 0;
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [params] = useSearchParams();
  const sha = params.get('sha');
  const [serverLoad, setServerLoad] = useState<{ progress: number; done: boolean } | null>(null);
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!sha) return;
    let alive = true;
    setServerLoad({ progress: 0, done: false });
    loadAssignedVideo(sha, (x) => alive && setServerLoad({ progress: x, done: false }))
      .then(({ file, skel: s }) => {
        if (!alive) return;
        setVideoFile(file); setUrl(URL.createObjectURL(file)); if (s) setSkel(s);
        setServerLoad({ progress: 1, done: true });
      })
      .catch((e) => { if (alive) { setServerLoad(null); setMessage(String(e?.message || e)); } });
    return () => { alive = false; };
  }, [sha]);

  useEffect(() => {
    if (!labeler.trim() && user && (user.role === 'admin' || user.role === 'staff')) setLabeler(user.name || user.full_name || '');
  }, [user, labeler]);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => { if (data && videoFile) saveDraft(`positions:${videoFile.name}:${labeler}`, data); }, [data, videoFile, labeler]);
  // 「正解データまとめ」から直しに来たとき
  const [fix, setFix] = useState<FixRequest | null>(null);
  const [wantFix] = useState(() => (params.get('fix') ? pendingFix('positions') : null));
  useEffect(() => { if (fix && data) saveFixResult('positions', data); }, [fix, data]);
  const returnToFrame = useCallback(() => {
    const v = video.current;
    if (!v) return;
    v.pause(); v.currentTime = current; displayTimeRef.current = current; setPlaying(false); setDisplayTime(current);
  }, [current]);
  useEffect(() => { if (video.current && times.length) returnToFrame(); }, [current, times.length, returnToFrame]);

  const draw = useCallback(() => {
    const v = video.current, c = canvas.current;
    if (!v || !c || !v.videoWidth) return;
    const w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.drawImage(v, 0, 0, w, h);
    if (skel && showSkeleton) {
      const useFixed = skelMode === 'fixed' && merged;
      const sk = useFixed ? (finalSkel || merged.skel) : skel;
      const f = sk.frames[poseIndex(sk, displayTimeRef.current)];
      (f?.poses || []).forEach((p, i) => drawPose(ctx, p, POSE_COLORS[i] || '#ffffff', (x, y) => [x * w, y * h], useFixed ? `${i ? '②' : '①'}の骨格` : `骨格P${i + 1}`));
    }
    // いま画面に出ている時刻の場面の枠を出す（場面から離れた所では出さない。そこに描くと新しい場面になる）
    const now = displayTimeRef.current;
    const shown = Math.abs(now - current) <= 0.05 ? current : times.find((x) => Math.abs(x - now) <= (playing ? 0.3 : 0.05));
    const item = shown != null ? data?.items[keyOf(shown)] : undefined;
    (['p1', 'p2'] as const).forEach((p, i) => {
      const b = item?.[p].box; if (!b) return;
      ctx.strokeStyle = i ? '#2563eb' : '#166534'; ctx.lineWidth = who === p ? 4 : 2;
      // AIの案（まだ確かめていない枠）は紫の点線
      const aiOnly = item?.[p].ai === 'suggested';
      if (aiOnly) { ctx.strokeStyle = i ? '#a78bfa' : '#c084fc'; ctx.setLineDash([8, 5]); }
      if (playing) { ctx.globalAlpha = .18; ctx.fillStyle = ctx.strokeStyle; ctx.fillRect(b.x * w, b.y * h, b.w * w, b.h * h); ctx.globalAlpha = .65; }
      ctx.strokeRect(b.x * w, b.y * h, b.w * w, b.h * h);
      ctx.setLineDash([]);
      ctx.fillStyle = ctx.strokeStyle; ctx.font = 'bold 16px sans-serif'; ctx.fillText(`${i ? '②' : '①'}${aiOnly ? ' AI' : ''}`, b.x * w + 4, b.y * h + 18);
      ctx.globalAlpha = 1;
    });
  }, [current, data, skel, who, showSkeleton, playing, times, skelMode, merged, finalSkel]);
  useEffect(() => { draw(); }, [draw]);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let lastTextUpdate = 0;
    const render = (now: number) => { const v = video.current; if (v) { displayTimeRef.current = v.currentTime; if (now - lastTextUpdate > 100) { setDisplayTime(v.currentTime); lastTextUpdate = now; } } draw(); raf = requestAnimationFrame(render); };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [playing, draw]);

  const togglePlayback = useCallback(() => {
    const v = video.current; if (!v) return;
    if (v.paused) { void v.play(); setPlaying(true); }
    else { v.pause(); setPlaying(false); displayTimeRef.current = v.currentTime; setDisplayTime(v.currentTime); }
  }, []);
  // 再生の場所をマウスで選ぶ（再生中なら、そこから続けて再生）
  const seekTo = useCallback((t: number) => {
    const v = video.current; if (!v) return;
    // 止めているときに、付けた場面の近く（0.3秒以内）を選んだら、その場面に合わせる（保存した枠が出て、そのまま直せる）
    if (v.paused) {
      const near = times.reduce((best, x, i) => (Math.abs(x - t) <= 0.3 && (best < 0 || Math.abs(x - t) < Math.abs(times[best] - t)) ? i : best), -1);
      if (near >= 0) { if (near !== index) setIndex(near); else returnToFrame(); return; }
    }
    v.currentTime = Math.max(0, Math.min(v.duration || Infinity, t));
    displayTimeRef.current = v.currentTime; setDisplayTime(v.currentTime);
    if (v.paused) draw();
  }, [draw, times, index, returnToFrame]);
  const awayFromFrame = Math.abs(displayTime - current) > 0.05;
  useEffect(() => {
    if (!skel || !data || skelMode !== 'fixed') return;
    const hasBox = Object.values(data.items).some((it) => it?.p1?.box || it?.p2?.box);
    if (!hasBox) { setMerged(null); return; }
    const id = setTimeout(() => { try { setMerged(mergeSkeleton(skel, data)); } catch { setMerged(null); } }, 400);
    return () => clearTimeout(id);
  }, [skel, data, skelMode]);
  // 最後に見ていた場面を覚えておき、開き直したらそこから
  const lastKey = data ? `label-positions:last:${data.manifest.sha256}` : '';
  const resumed = useRef(false);
  useEffect(() => {
    if (!data || !times.length || resumed.current) return;
    resumed.current = true;
    try {
      const t = Number(localStorage.getItem(lastKey));
      if (Number.isFinite(t) && t > 0) { const i = times.findIndex((x) => Math.abs(x - t) < 0.0005); if (i >= 0 && i !== index) { setIndex(i); setMessage(`前回の続き（${t.toFixed(2)}秒の場面）から始めます`); } }
    } catch { /* なし */ }
  }, [data, times, lastKey, index]);
  useEffect(() => { if (lastKey && resumed.current) { try { localStorage.setItem(lastKey, String(current)); } catch { /* なし */ } } }, [lastKey, current]);
  const fillsKey = data ? `label-positions:fills:${data.manifest.sha256}` : '';
  useEffect(() => { if (!fillsKey) return; try { setFills(JSON.parse(localStorage.getItem(fillsKey) || '{}')); } catch { setFills({}); } }, [fillsKey]);
  useEffect(() => { if (!fillsKey) return; try { localStorage.setItem(fillsKey, JSON.stringify(fills)); } catch { /* 多すぎて覚えられないときは、保存したJSONに残る */ } }, [fillsKey, fills]);
  // 付けた枠（見えている人）のうち、その人の骨格が枠に乗っている数。画面外・まだ登場していない人は数えない
  const coverage = useMemo(() => {
    if (!data || !finalSkel) return null;
    const sc = trackingScenes(data, finalSkel).filter((x) => data.items[x.t.toFixed(3)]?.[x.who]?.status === 'visible');
    return { ok: sc.filter((x) => x.cls === 'correct').length, all: sc.length, bad: sc.filter((x) => x.cls !== 'correct') };
  }, [data, finalSkel]);
  const fillGaps = async (betweenToo: boolean) => {
    if (!data || !merged || !url) return;
    const targets = fillTargets(data, merged.skel, betweenToo, fills);
    if (!targets.length) { setMessage('うめる所はありません（枠の中にもう骨格があります）'); return; }
    stopFill.current = false;
    setFillRun({ done: 0, total: targets.length, found: 0 });
    setMessage('枠の中で骨格を探しています（最初はモデルの読み込みに少しかかります）…');
    try {
      const got = await runFill(url, merged.skel, targets, (done, found) => setFillRun({ done, total: targets.length, found }), () => stopFill.current);
      setFills((old) => ({ ...old, ...got }));
      const n = Object.keys(got).length;
      setMessage(`${targets.length}か所を探して、${n}か所で骨格を見つけました${n < targets.length ? '（見つからない所は、選手がほとんど隠れているか、枠が選手からずれています）' : ''}`);
    } catch (x: any) { setMessage(`骨格を探せませんでした: ${x?.message || x}`); }
    setFillRun(null);
  };
  const saveMerged = () => {
    if (!merged || !data) return;
    saveExport(`${stem(data.video_name)}__位置で直した骨格.json`, {
      ...(finalSkel || merged.skel), filled_by_box: Object.keys(fills).length, video: data.video_name, video_name: data.video_name, player_choice: 'ground_truth_merged',
      merged_at: new Date().toISOString(), merge_report: merged.report,
    }, data.video_name);
  };
  const setRate = useCallback((rate: number) => { if (video.current) video.current.playbackRate = rate; }, []);
  const stepFrame = useCallback((direction: -1 | 1) => {
    const v = video.current; if (!v || !v.paused) return;
    const fps = data?.manifest.avg_fps || 30;
    v.currentTime = Math.max(0, Math.min(v.duration || Infinity, v.currentTime + direction / fps));
    displayTimeRef.current = v.currentTime; setDisplayTime(v.currentTime);
  }, [data]);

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
    const fx = params.get('fix') ? fixFor('positions', sha256) : null;
    if (params.get('fix') && !fx) setMessage('！ まとめで選んだ動画と違う動画です。直しではなく、ふつうの印付けとして始めます。');
    if (fx) {
      const base: PositionLabels = fx.data ? { ...fx.data } : fresh;
      const list: number[] = base.worklist?.length ? base.worklist : Object.keys(base.items).map(Number).sort((a, b) => a - b);
      const ok = (t: number) => { const row = base.items[keyOf(t)]; const v = (x: any) => !!x?.status && (x.status !== 'visible' || !!x.box); return v(row?.p1) && v(row?.p2); };
      let first = list.findIndex((t) => !ok(t));
      if (first < 0 && fx.focus != null) first = list.findIndex((t) => t >= fx.focus! - 0.01);
      setFix(fx); setData(base); setTimes(list); setIndex(Math.max(0, first)); setQuickMode(false); setHashProgress(1);
      return;
    }
    if (editFile) {
      if (editFile.manifest?.sha256 === sha256) { openEdit(editFile); return; }
      setMessage('！ 読み込んだ正解データは別の動画のものです。読み込まずに始めます');
    }
    const prev = loadDraft<PositionLabels>(`positions:${videoFile.name}:${labeler.trim()}`);
    const restored = prev?.manifest?.sha256 === sha256 ? prev : fresh;
    const restoredTimes = restored.worklist?.length ? restored.worklist : work;
    const boxesComplete = restoredTimes.length > 0 && restoredTimes.every((t) => {
      const row = restored.items[keyOf(t)]; return Boolean(row?.p1?.box && row?.p2?.box);
    });
    const fieldsMissing = restoredTimes.some((t) => {
      const row = restored.items[keyOf(t)]; return !row?.maai || !row?.center;
    });
    const firstMissing = restoredTimes.findIndex((t) => { const row = restored.items[keyOf(t)]; return !row?.maai || !row?.center; });
    setData(restored); setTimes(restoredTimes); setIndex(boxesComplete && fieldsMissing ? Math.max(0, firstMissing) : 0); setQuickMode(boxesComplete && fieldsMissing); setHashProgress(1); setMessage('');
  };
  // やる動画から開いたときは、動画が読めたらそのまま始める
  useEffect(() => {
    if (!sha || !serverLoad?.done || data || autoStarted.current || !labeler.trim()) return;
    const v = video.current; if (!v) return;
    const go = () => { if (!autoStarted.current) { autoStarted.current = true; void start(); } };
    if (v.readyState >= 1) go(); else { v.addEventListener('loadedmetadata', go, { once: true }); return () => v.removeEventListener('loadedmetadata', go); }
  });
  const frameComplete = (row: PositionLabels['items'][string] | undefined) => Boolean(row?.p1 && row?.p2 && row.maai && row.center);
  const missingFieldIndices = useMemo(() => data ? times.reduce<number[]>((all, t, i) => {
    const row = data.items[keyOf(t)]; if (!row?.maai || !row?.center) all.push(i); return all;
  }, []) : [], [data, times]);
  // AIの案が未確認の場面・人が付けないといけない場面
  const reviewIndices = useMemo(() => data ? times.reduce<number[]>((all, t, i) => { if (hasSuggested(data.items[keyOf(t)])) all.push(i); return all; }, []) : [], [data, times]);
  const handIndices = useMemo(() => data ? times.reduce<number[]>((all, t, i) => { if (needsHand(data.items[keyOf(t)])) all.push(i); return all; }, []) : [], [data, times]);
  // 確かめるモード＝AIの案が未確認の場面だけ回る／手で付けるモード＝空欄の場面だけ回る
  const [navMode, setNavMode] = useState<'all' | 'review' | 'hand'>('all');
  const navList = quickMode ? missingFieldIndices : navMode === 'review' ? reviewIndices : navMode === 'hand' ? handIndices : null;
  const goToNext = useCallback((from: number) => {
    if (navList) {
      const next = navList.find((i) => i > from) ?? navList.find((i) => i < from);
      if (next != null) setIndex(next);
      else if (navMode !== 'all' && !quickMode) { setMessage(navMode === 'review' ? 'AIの案は全部確かめました' : '手で付ける場面は全部終わりました'); setNavMode('all'); }
    } else setIndex((i) => Math.min(times.length - 1, i + 1));
  }, [navList, navMode, quickMode, times.length]);
  const goToPrevious = useCallback((from: number) => {
    if (navList) {
      const previous = [...navList].reverse().find((i) => i < from) ?? [...navList].reverse().find((i) => i > from);
      if (previous != null) setIndex(previous);
    } else setIndex((i) => Math.max(0, i - 1));
  }, [navList]);
  const runPrefill = () => {
    if (!skel || !data) return;
    const { items, report } = prefillPositions(skel, times, data.items);
    setData({ ...data, items });
    const first = times.findIndex((t) => hasSuggested(items[keyOf(t)]));
    if (first >= 0) { setIndex(first); setNavMode('review'); setQuickMode(false); }
    setMessage(`AIが入れました: 確かめるだけ ${report.review}場面／手で付ける ${report.manual}場面。Enter で「合っている」、ずれていたら描き直してください（中心は a/s/d/f で選びます）`);
  };
  /** Enter: このコマのAIの案を全部「合っている」にする。中心がまだなら、中心を選ぶまで次へ行かない */
  const acceptCurrent = () => {
    const row = data?.items[keyOf(current)];
    if (!data || !row || !hasSuggested(row)) return false;
    const next = acceptRow(row);
    setData({ ...data, items: { ...data.items, [keyOf(current)]: next } });
    if (!next.center) setMessage('AIの案を受けました。中心を a ① / s ② / d 互角 / f 分からない で選んでください');
    else scheduleAdvance(next);
    return true;
  };
  const scheduleAdvance = useCallback((row: PositionLabels['items'][string]) => {
    if (hasSuggested(row)) return;   // AIの案が残っている間は次へ行かない（Enter で受けるか、直す）
    const ready = quickMode ? Boolean(row.maai && row.center) : (autoAdvance || navMode !== 'all') && frameComplete(row);
    if (!ready) return;
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    const from = index;
    advanceTimer.current = setTimeout(() => goToNextRef.current(from), 250);
  }, [autoAdvance, navMode, index, quickMode]);
  // 次へは、最新の一覧で決める（受けた直後の場面が一覧から外れたあとで動く）
  const goToNextRef = useRef(goToNext);
  goToNextRef.current = goToNext;
  useEffect(() => () => { if (advanceTimer.current) clearTimeout(advanceTimer.current); }, []);
  const setPerson = (status: PositionStatus, box?: PositionBox) => {
    setData((d) => {
      if (!d) return d;
      const old = d.items[keyOf(current)];
      // AIが入れた人を人が付け直したら「直した」と残す
      const wasAi = !!old?.[who]?.ai;
      const row = { ...old, p1: old?.p1 || { status: 'unsure' as const }, p2: old?.p2 || { status: 'unsure' as const },
        [who]: { status, ...(box ? { box } : {}), ...(wasAi ? { ai: 'edited' as const } : {}) } };
      scheduleAdvance(row); return { ...d, items: { ...d.items, [keyOf(current)]: row } };
    });
    setWho(who === 'p1' ? 'p2' : 'p1');
  };
  const pointer = (e: React.PointerEvent<HTMLCanvasElement>, end = false) => {
    const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (!drag.current) { drag.current = { x, y }; e.currentTarget.setPointerCapture(e.pointerId); return; }
    if (!end) return;
    const a = drag.current; drag.current = null;
    const box = { x: Math.max(0, Math.min(a.x, x)), y: Math.max(0, Math.min(a.y, y)), w: Math.abs(x - a.x), h: Math.abs(y - a.y) };
    if (box.w > .01 && box.h > .01) setPerson('visible', box);
  };
  /** スペースで止めた所を、新しい場面として足す（もう足してあれば、その場面にする） */
  const addSceneHere = () => {
    if (!data) return;
    const t = Number((video.current?.currentTime ?? displayTimeRef.current).toFixed(3));
    const have = times.findIndex((x) => Math.abs(x - t) < 0.0005);
    if (have >= 0) { setIndex(have); return; }
    const next = [...times, t].sort((a, b) => a - b);
    setTimes(next); setIndex(next.indexOf(t));
    setData({ ...data, worklist: next });
    setWho('p1');
    setMessage(`${t.toFixed(2)}秒を新しい場面として足しました。①②を付けてください`);
  };
  const anchor = () => {
    const item = data?.items[keyOf(current)]; if (!data || !item?.p1.box || !item.p2.box) { setMessage('①と②の枠を先に付けてください'); return; }
    setData({ ...data, anchors: [...data.anchors.filter((a) => Math.abs(a.t - current) > .01), { t: current, p1: item.p1.box, p2: item.p2.box }] });
    setMessage('このコマを本人確認の基準にしました');
  };
  const setFrameField = (field: 'maai' | 'center', value: string) => setData(d => {
    if (!d) return d;
    const old = d.items[keyOf(current)];
    const row = { ...old, p1: old?.p1 || { status: 'unsure' as const }, p2: old?.p2 || { status: 'unsure' as const }, [field]: value,
      // AIの間合を人が選び直したら、同じなら「合っている」、ちがえば「直した」
      ...(field === 'maai' && old?.maai_ai ? { maai_ai: old.maai === value ? 'accepted' as const : 'edited' as const } : {}) };
    scheduleAdvance(row); return { ...d, items: { ...d.items, [keyOf(current)]: row } } as PositionLabels;
  });
  const copyPreviousPeople = useCallback(() => {
    if (!data || index === 0) { setMessage('前の作業コマがありません'); return; }
    const previous = data.items[keyOf(times[index - 1])];
    if (!previous?.p1 || !previous?.p2) { setMessage('前のコマに①②の情報がありません'); return; }
    // 人が「前と同じ」を選んだので、AIの印は外す（前のコマが未確認なら、ここも未確認のまま）
    const copy = (p: typeof previous.p1) => { const { ai, ...rest } = p; return ai === 'suggested' ? { ...rest, ai } : rest; };
    setData((d) => d ? { ...d, items: { ...d.items, [keyOf(current)]: { ...d.items[keyOf(current)], p1: copy(previous.p1), p2: copy(previous.p2) } } } : d);
    setMessage('前のコマから①②をコピーしました。必要なら枠を調整してください');
  }, [current, data, index, times]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!data || e.target instanceof HTMLInputElement) return;
      const hit = STATUS.find((s) => s[2] === e.key); if (hit && !quickMode) { setPerson(hit[0]); e.preventDefault(); }
      else if (e.key === 'Enter') { if (acceptCurrent()) e.preventDefault(); }
      else if (e.key === ' ') { togglePlayback(); e.preventDefault(); }
      else if (e.key === '[') { setRate(.25); e.preventDefault(); }
      else if (e.key === ']') { setRate(.5); e.preventDefault(); }
      else if (e.key === '\\') { setRate(1); e.preventDefault(); }
      else if (e.key === ',') { stepFrame(-1); e.preventDefault(); }
      else if (e.key === '.') { stepFrame(1); e.preventDefault(); }
      else if (!quickMode && (e.key === '1' || e.key === '2')) setWho(e.key === '1' ? 'p1' : 'p2');
      else if (e.key === 'ArrowLeft') goToPrevious(index);
      else if (e.key === 'ArrowRight') goToNext(index);
      else if (!quickMode && e.key.toLowerCase() === 'b') { copyPreviousPeople(); e.preventDefault(); }
      else if ('qwert'.includes(e.key)) setFrameField('maai', MAAI['qwert'.indexOf(e.key)][0]);
      else if ('asdf'.includes(e.key)) setFrameField('center', CENTER['asdf'.indexOf(e.key)][0]);
    }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [data, times.length, who, current, index, quickMode, navMode, togglePlayback, setRate, stepFrame, copyPreviousPeople, goToNext, goToPrevious]);

  const done = useMemo(() => data ? Object.keys(data.items).length : 0, [data]);
  const applyBundle = (b: PickedBundle) => { setVideoFile(b.video); setUrl(URL.createObjectURL(b.video)); if (b.skel) { setSkel(b.skel); setSkelName(b.skelFile?.name || ''); } };
  if (!data) return <Shell><div className="max-w-2xl mx-auto space-y-5"><h1 className="text-xl font-bold">選手の位置を付ける</h1><FixBanner fix={wantFix} setup />{serverLoad && !serverLoad.done && <p className="rounded-lg border bg-muted/40 p-3 text-sm">やる動画を読み込んでいます… {Math.round(serverLoad.progress * 100)}%</p>}
    <p className="text-sm text-muted-foreground">①②は途中で左右が入れ替わっても同じ人物です。両者が最初にはっきり見えるコマで、左にいる人を①にします。</p>
    <label className="block text-sm font-semibold">名前<input className="mt-1 w-full border rounded-md px-3 py-2" value={labeler} onChange={(e) => setLabeler(e.target.value)} /></label>
    <MaybeAssigned kind={sha ? null : 'positions'}>
    {!sha && <FolderPicker onPick={applyBundle} />}
    <label className="block border rounded-lg p-4 text-sm">動画<input className="block mt-2" type="file" accept="video/*,.json" multiple onClick={async (e) => { if (!('showOpenFilePicker' in window)) return; e.preventDefault(); const l = await pickFilesNearRoot(); if (l?.length) { const b = await bundleFromFiles(l); if (b) applyBundle(b); await findEdit(l); } }} onChange={async (e) => { const l = [...(e.target.files || [])]; const b = await bundleFromFiles(l); if (b) applyBundle(b); await findEdit(l); }} />{videoFile && <span className="mt-1 block text-xs text-muted-foreground">{videoFile.name}</span>}<span className="mt-1 block text-xs text-muted-foreground">Ctrl を押しながら動画と骨格JSONを両方選ぶと、骨格も自動で入ります。</span></label>
    <label className="block border rounded-lg p-4 text-sm">骨格JSON（任意）{skelName && <span className="ml-2 text-xs text-muted-foreground">{skelName}</span>}<input className="block mt-2" type="file" accept=".json" onClick={async (e) => { if (!('showOpenFilePicker' in window)) return; e.preventDefault(); const l = await pickFilesNearRoot(); if (l?.length) { const f = l.find((x) => /\.json$/i.test(x.name)); if (f) try { setSkel(parseSkeleton(await f.text())); setSkelName(f.name); } catch (x) { setMessage(String(x)); } } }} onChange={async (e) => { const f = e.target.files?.[0]; if (f) try { setSkel(parseSkeleton(await f.text())); setSkelName(f.name); } catch (x) { setMessage(String(x)); } }} /></label>
    <label className="block border rounded-lg p-4 text-sm">作った正解データを直す（任意・選手の位置のJSON）{editName && <span className="ml-2 text-xs text-muted-foreground">{editName}（{editFile?.labeler}・{Object.keys(editFile?.items || {}).length}場面）</span>}
      <input className="block mt-2" type="file" accept=".json" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await readEdit(f); }} />
      <span className="mt-1 block text-xs text-muted-foreground">選ぶと、その正解データの枠が入った状態で始まり、直せます。</span></label>
    {url && <video ref={video} src={url} className="hidden" preload="metadata" />}
    <Button className="w-full" disabled={!videoFile || !labeler.trim()} onClick={start}>はじめる</Button>
    </MaybeAssigned>
    {hashProgress > 0 && hashProgress < 1 && <p className="text-sm">動画を確認中 {Math.round(hashProgress * 100)}%</p>}{message && <p className="text-sm text-red-600">{message}</p>}</div></Shell>;

  const item = data.items[keyOf(current)];
  const compactButton = 'min-h-9 h-9 px-2 text-xs';
  return <Shell><div className="space-y-4"><FixBanner fix={fix} /><div className="grid lg:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start"><main className="space-y-2 min-w-0">
    <div className="flex justify-between text-sm"><b>{videoFile?.name}</b><span>{index + 1}/{times.length}（表示 {displayTime.toFixed(2)}秒／場面 {current.toFixed(2)}秒）・完了 {done}</span></div>
    <video ref={video} src={url} className="hidden" onSeeked={() => { displayTimeRef.current = video.current?.currentTime || 0; setDisplayTime(displayTimeRef.current); draw(); }} onEnded={() => setPlaying(false)} onLoadedMetadata={(e) => setVideoDur(e.currentTarget.duration)} onDurationChange={(e) => setVideoDur(e.currentTarget.duration)} />
    <canvas ref={canvas} className={`w-full aspect-video max-h-[calc(100vh-12rem)] bg-black rounded-md touch-none ${playing ? 'cursor-default' : 'cursor-crosshair'}`} onPointerDown={(e) => { if (playing) return; if (awayFromFrame) addSceneHere(); pointer(e); }} onPointerUp={(e) => { if (!playing) pointer(e, true); }} aria-label="選手を囲む画面" />
    <SeekBar duration={videoDur || video.current?.duration || 0} now={displayTime} scenes={times} current={current} onSeek={seekTo} />
    {awayFromFrame && !playing && <div className="flex flex-wrap items-center gap-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900"><span>止めた所（{displayTime.toFixed(2)}秒）に、そのまま四角を付けられます。付けると新しい場面として足します。</span><Button className={compactButton} variant="outline" onClick={addSceneHere}>ここを場面にする</Button><Button className={compactButton} variant="outline" onClick={returnToFrame}>元の場面（{current.toFixed(2)}秒）に戻る</Button></div>}
    <div className="flex flex-wrap gap-1.5"><Button className={compactButton} onClick={togglePlayback}>space {playing ? '停止' : '再生'}</Button><Button className={compactButton} variant="outline" onClick={returnToFrame}>場面に戻る</Button><Button className={compactButton} variant="outline" onClick={()=>setRate(.25)}>[ 0.25倍</Button><Button className={compactButton} variant="outline" onClick={()=>setRate(.5)}>] 0.5倍</Button><Button className={compactButton} variant="outline" onClick={()=>setRate(1)}>\ 1倍</Button><Button className={compactButton} variant="outline" disabled={playing} onClick={()=>stepFrame(-1)}>, 戻る</Button><Button className={compactButton} variant="outline" disabled={playing} onClick={()=>stepFrame(1)}>. 進む</Button></div>
    {message && <p className="text-sm text-amber-700">{message}</p>}
  </main><aside className="border rounded-lg p-3 space-y-3 text-sm lg:sticky lg:top-3">
    {skel && <section className="space-y-1.5 rounded border border-violet-200 bg-violet-50 p-2 text-xs text-violet-950">
      <Button className={`w-full ${compactButton} bg-violet-600 hover:bg-violet-700`} onClick={runPrefill}>AIで先に全部入れる（①②の枠・間合）</Button>
      <p>AIが自信のある場面だけ入れます。人が付けた所は変えません。AIの枠は紫の点線で、確かめるまで完成になりません。</p>
      <div className="grid grid-cols-2 gap-1.5">
        <Button className={compactButton} variant={navMode === 'review' ? 'default' : 'outline'} disabled={!reviewIndices.length}
          onClick={() => { const on = navMode !== 'review'; setNavMode(on ? 'review' : 'all'); setQuickMode(false); if (on && reviewIndices.length && !reviewIndices.includes(index)) setIndex(reviewIndices[0]); }}>
          確かめる 残り {reviewIndices.length}</Button>
        <Button className={compactButton} variant={navMode === 'hand' ? 'default' : 'outline'} disabled={!handIndices.length}
          onClick={() => { const on = navMode !== 'hand'; setNavMode(on ? 'hand' : 'all'); setQuickMode(false); if (on && handIndices.length && !handIndices.includes(index)) setIndex(handIndices[0]); }}>
          手で付ける 残り {handIndices.length}</Button>
      </div>
      {hasSuggested(item) && <Button className={`w-full ${compactButton}`} onClick={acceptCurrent}><kbd>Enter</kbd>　AIの枠・間合は合っている</Button>}
    </section>}
    <div className="flex items-center justify-between gap-2"><div><b>{quickMode ? '間合・中心だけ' : 'このコマの入力'}</b>{quickMode && <p className="text-xs text-muted-foreground">残り {missingFieldIndices.length} コマ</p>}</div><Button className={compactButton} variant={quickMode ? 'default' : 'outline'} onClick={() => { setQuickMode((v) => !v); const first = missingFieldIndices[0]; if (!quickMode && first != null) setIndex(first); }}>間合・中心だけ付ける</Button></div>
    {!quickMode && <><div className="grid grid-cols-2 gap-1.5"><Button className={compactButton} variant={who === 'p1' ? 'default' : 'outline'} onClick={() => setWho('p1')}>1　①を付ける</Button><Button className={compactButton} variant={who === 'p2' ? 'default' : 'outline'} onClick={() => setWho('p2')}>2　②を付ける</Button></div>
    <div className="grid grid-cols-2 gap-1.5">{STATUS.slice(1).map(([s, text, key]) => <Button className={compactButton} key={s} variant="outline" onClick={() => setPerson(s)}><kbd>{key}</kbd> {text}</Button>)}</div>
    <Button className={`w-full ${compactButton}`} variant="outline" onClick={copyPreviousPeople}><kbd>b</kbd>　前のコマと同じ（①②）</Button></>}
    <section className="border-y py-2 space-y-2"><div><p className="mb-1 text-xs font-semibold">間合</p><div className="grid grid-cols-3 gap-1">{MAAI.map(([v,label],i)=><Button className={compactButton} key={v} variant={item?.maai===v?'default':'outline'} onClick={()=>setFrameField('maai',v)}><kbd>{'qwert'[i]}</kbd> {label}</Button>)}</div></div><div><p className="mb-1 text-xs font-semibold">中心</p><div className="grid grid-cols-4 gap-1">{CENTER.map(([v,label],i)=><Button className={compactButton} key={v} variant={item?.center===v?'default':'outline'} onClick={()=>setFrameField('center',v)}><kbd>{'asdf'[i]}</kbd> {label}</Button>)}</div></div></section>
    <div className="grid grid-cols-2 gap-1.5"><Button className={compactButton} variant="outline" onClick={() => goToPrevious(index)}>← 前</Button><Button className={compactButton} variant="outline" onClick={() => goToNext(index)}>次 →</Button></div>
    {!quickMode && <><Button className={`w-full ${compactButton}`} variant="outline" onClick={anchor}>本人確認の基準にする</Button><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={autoAdvance} onChange={e=>setAutoAdvance(e.target.checked)}/>入力完了で自動的に次へ</label></>}
    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={showSkeleton} onChange={e=>setShowSkeleton(e.target.checked)}/>骨格の線を表示</label>{skel && showSkeleton && <div className="space-y-1 rounded border p-2 text-xs">
      <div className="flex flex-wrap gap-3"><label className="flex items-center gap-1"><input type="radio" checked={skelMode === 'raw'} onChange={() => setSkelMode('raw')} />元の骨格</label><label className="flex items-center gap-1"><input type="radio" checked={skelMode === 'fixed'} onChange={() => setSkelMode('fixed')} />付けた位置で直した骨格</label></div>
      {skelMode === 'fixed' && (merged ? <p className="text-muted-foreground">付けた①②の枠に合う線を選び直して、①（緑）②（水色）の骨格にしています。枠を付けるほど正しくなります。</p> : <p className="text-amber-700">①②の枠を付けると、ここに直した骨格が出ます。</p>)}
      {skelMode === 'fixed' && merged && <div className="space-y-1 rounded bg-muted/40 p-1.5">
        {coverage && <p className={coverage.ok === coverage.all ? 'font-bold text-emerald-700' : 'font-bold text-amber-700'}>付けた枠に骨格が乗っている: {coverage.ok}/{coverage.all}（{coverage.all ? Math.round(coverage.ok / coverage.all * 100) : 0}%）</p>}
        {coverage && coverage.bad.length > 0 && <p className="flex flex-wrap gap-1">まだの枠（押すとその場面へ）: {coverage.bad.slice(0, 12).map((x) => <button key={x.t + x.who} className="underline" onClick={() => { const i = times.findIndex((t) => Math.abs(t - x.t) < 0.0005); if (i >= 0) setIndex(i); }}>{x.t.toFixed(2)}秒{x.who === 'p1' ? '①' : '②'}</button>)}{coverage.bad.length > 12 && '…'}</p>}
        {coverage && coverage.bad.length > 0 && <p className="text-muted-foreground">体がほとんど隠れている人は「h 隠れている」にしてください（数に入りません）。枠がずれていたら描き直して、もう一度うめてください。</p>}
        {fillRun
          ? <><p>枠の中で骨格を探しています… {fillRun.done}/{fillRun.total}（見つけた {fillRun.found}）</p><div className="h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-violet-600" style={{ width: `${Math.round(fillRun.done / Math.max(1, fillRun.total) * 100)}%` }} /></div><Button className={`w-full ${compactButton}`} variant="outline" onClick={() => { stopFill.current = true; }}>やめる（見つけた分は残す）</Button></>
          : <><Button className={`w-full ${compactButton} bg-violet-600 hover:bg-violet-700`} onClick={() => void fillGaps(false)}>骨格が無い枠をうめる（付けた場面だけ・速い）</Button>
            <Button className={`w-full ${compactButton}`} variant="outline" onClick={() => void fillGaps(true)}>間のコマもうめる（数分かかります）</Button></>}
        {Object.keys(fills).length > 0 && <p className="text-muted-foreground">枠の中で見つけた骨格: {Object.keys(fills).length}コマ分 <button className="underline" onClick={() => { if (window.confirm('うめた骨格を消して、元に戻しますか？')) setFills({}); }}>消す</button></p>}
      </div>}
      <Button className={`w-full ${compactButton}`} variant="outline" disabled={!merged || skelMode !== 'fixed'} onClick={saveMerged}><Download className="w-4 h-4 mr-1" />直した骨格を保存（JSON）</Button>
    </div>}{!skel && <label className="block rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">骨格が入っていないので線を出せません。骨格のJSONを選んでください<input className="mt-1 block w-full" type="file" accept=".json" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { setSkel(parseSkeleton(await f.text())); setSkelName(f.name); setShowSkeleton(true); setMessage('骨格を読み込みました'); } catch (x: any) { setMessage(`骨格を読めませんでした: ${x?.message || x}`); } }} /></label>}<p className="text-xs text-muted-foreground">現在: ① {item?.p1.status || '未入力'} / ② {item?.p2.status || '未入力'}</p>
  </aside></div><div className="grid lg:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start"><details className="border rounded-lg p-3 text-sm"><summary className="cursor-pointer font-semibold">付け方とキー操作</summary><div className="mt-2 space-y-1 text-muted-foreground"><p>人物を選び、頭から足までドラッグして囲みます。胴を必ず含めてください。</p><p>間合: q 遠間 / w 一足一刀 / e 近間 / r 鍔迫り合い / t 分からない。中心: a ① / s ② / d 互角 / f 分からない。</p><p>space 再生・停止 / 1・2 人物 / v・h・c・u・n・o 状態 / b 前コマの①② / ←→ 作業場面 / Enter AIの案は合っている</p></div></details><div className="space-y-3 text-sm">
    <CompletenessChecklist data={data} onJump={(text)=>{const m=text.match(/(\d+)コマ/);if(m)setIndex(Math.max(0, times.length-Number(m[1])));}} />
    <label className="block rounded-lg border p-2 text-xs">作った正解データを読み込んで直す
      <input className="mt-1 block w-full" type="file" accept=".json" onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
        const d = await readEdit(f); if (!d) return;
        if (d.manifest?.sha256 !== data.manifest.sha256) { setMessage('！ この正解データは別の動画のものです。読み込みませんでした'); return; }
        if (Object.keys(data.items).length && !window.confirm('いま付けている枠を、読み込んだ正解データで置き換えます。よろしいですか？')) return;
        openEdit(d);
      }} /></label>
    <LabelSubmitAction data={data} />
    <Button variant="outline" className="w-full" onClick={() => saveExport(exportName(data.video_name, '位置', data.labeler), data, data.video_name)}><Download className="w-4 h-4 mr-1" />書き出す</Button>
  </div></div></div></Shell>;
}

/** 押した所・ドラッグした所から再生する帯。縦の線は、四角を付ける場面（太い線がいまの場面） */
function SeekBar({ duration, now, scenes, current, onSeek }: { duration: number; now: number; scenes: number[]; current: number; onSeek: (t: number) => void }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [drag, setDrag] = React.useState(false);
  if (!duration || !Number.isFinite(duration)) return null;
  const at = (clientX: number) => { const r = ref.current!.getBoundingClientRect(); return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * duration; };
  const pct = (t: number) => `${Math.min(100, (t / duration) * 100)}%`;
  return <div ref={ref} role="slider" aria-label="再生の場所" aria-valuemin={0} aria-valuemax={duration} aria-valuenow={now}
    className="relative h-6 cursor-pointer select-none rounded bg-stone-200"
    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag(true); onSeek(at(e.clientX)); }}
    onPointerMove={(e) => { if (drag) onSeek(at(e.clientX)); }}
    onPointerUp={() => setDrag(false)}>
    <div className="absolute inset-y-0 left-0 rounded-l bg-stone-400/60" style={{ width: pct(now) }} />
    {scenes.map((t) => <span key={t} className={`absolute top-0 h-full -translate-x-1/2 ${Math.abs(t - current) < 1e-6 ? 'w-[3px] bg-[#e8553d]' : 'w-px bg-stone-500/50'}`} style={{ left: pct(t) }} />)}
    <span className="absolute -top-1 h-8 w-1 -translate-x-1/2 rounded bg-stone-900" style={{ left: pct(now) }} />
  </div>;
}
