// 骨格を直す（/label/fix）。ログイン不要。
// AIが見つけた「全員」の骨格（候補）を薄く出し、人が「この人がP1」「この人がP2」とタップすると、
// その人を前後に追いかけ直して、選手①②の骨格を作り直す（lib/retrack.ts）。
// 線が審判や観客に乗り移った所でタップし直せば、そこから先が直る。
// 書き出した骨格（.json）は、印付け（/label/strikes など）でそのまま使える。
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Upload, Trash2, CheckCircle2, SkipForward, SkipBack } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Shell } from '@/pages/LabelStrikes';
import { drawPose, poseIndex, stem, downloadJson, saveExport, loadDraft, saveDraft, POSE_COLORS } from '@/lib/labeling';
import { parseCandidates, retrack, nearestCandidate, reviewStops, REVIEW_TEXT, type Anchor, type Candidates, type ReviewStop } from '@/lib/retrack';

type Src = { videoName: string; videoUrl: string; cand: Candidates };
const draftKey = (s: Src) => `fix:${stem(s.videoName)}`;
const okKey = (s: Src) => `fix-ok:${stem(s.videoName)}`;
const fillKey = (s: Src) => `fix-fill:${stem(s.videoName)}`;
// 抜き取り確認の間隔（秒）。0＝しない、-1＝毎コマ
const SPOT_OPTIONS: [number, string][] = [[0, 'しない'], [5, '5秒ごと'], [3, '3秒ごと'], [1, '1秒ごと'], [-1, '毎コマ（全部見る）']];
const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const ROLE = ['P1（緑）', 'P2（水色）'];

export default function LabelFix() {
  const [src, setSrc] = useState<Src | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [candFile, setCandFile] = useState<File | null>(null);
  const [error, setError] = useState('');

  const start = async () => {
    if (!video || !candFile) return;
    setError('');
    try {
      const cand = parseCandidates(await candFile.text());
      if (stem(cand.video_name) !== stem(video.name)) {
        setError(`候補は「${cand.video_name}」のものですが、動画は「${video.name}」です。同じ動画のものを選んでください。`);
        return;
      }
      setSrc({ videoName: video.name, videoUrl: URL.createObjectURL(video), cand });
    } catch (e: any) { setError(String(e?.message || e)); }
  };

  if (src) return <Fixer src={src} />;
  return (
    <Shell>
      <div className="max-w-xl space-y-4">
        <h1 className="text-xl font-bold">骨格を直す（選手を指し直す）</h1>
        <p className="text-sm text-muted-foreground">
          AIが見つけた全員の骨格を薄く出します。試合をしている2人を「P1」「P2」とタップすると、その人を前後に追いかけ直します。
          線が審判や観客に乗り移った所では、正しい選手をタップし直してください。
        </p>
        <label className="block border rounded-lg p-4">
          <span className="text-sm font-semibold">1. 試合の動画</span>
          <input type="file" accept="video/*" className="mt-2 block text-sm" onChange={(e) => setVideo(e.target.files?.[0] ?? null)} />
        </label>
        <label className="block border rounded-lg p-4">
          <span className="text-sm font-semibold">2. その動画の候補（動画名.json・candidates）</span>
          <input type="file" accept=".json" className="mt-2 block text-sm" onChange={(e) => setCandFile(e.target.files?.[0] ?? null)} />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <Button className="w-full" disabled={!video || !candFile} onClick={start}>はじめる</Button>
      </div>
    </Shell>
  );
}

function Fixer({ src }: { src: Src }) {
  const [anchors, setAnchors] = useState<Anchor[]>(() => loadDraft<Anchor[]>(draftKey(src)) || []);
  const [picked, setPicked] = useState<number | null>(null);   // タップで選んだ候補（いまのコマ）
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [msg, setMsg] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { cand } = src;
  const fps = cand.pose_fps;

  // 「このままで正しい」と確かめたコマ
  const [oks, setOks] = useState<number[]>(() => loadDraft<number[]>(okKey(src)) || []);
  const [spotSec, setSpotSec] = useState<number>(() => loadDraft<number>('fix-spot') ?? 3);
  useEffect(() => { saveDraft('fix-spot', spotSec); }, [spotSec]);
  useEffect(() => { saveDraft(draftKey(src), anchors); }, [src, anchors]);
  useEffect(() => { saveDraft(okKey(src), oks); }, [src, oks]);
  // 「前後からつなぐ」と決めたコマ（AIが骨格を見つけられなかった所を、推定で出す）
  const [fills, setFills] = useState<number[]>(() => loadDraft<number[]>(fillKey(src)) || []);
  useEffect(() => { saveDraft(fillKey(src), fills); }, [src, fills]);
  const result = useMemo(() => retrack(cand, anchors, fills), [cand, anchors, fills]);
  const skel = result.skel;
  const frame = poseIndex(skel, t);

  // 要確認のコマ（重なっている所と、2人ともそろってまわりに紛らわしい人がいない所は飛ばす）。
  // 中で「OK」を押したか、指し直したら済み
  const spotEvery = spotSec < 0 ? 1 : Math.round(spotSec * fps);
  const stops = useMemo(() => reviewStops(cand, result, spotEvery), [cand, result, spotEvery]);
  const isDone = (s: ReviewStop) =>
    oks.some((f) => f >= s.start && f <= s.end) || anchors.some((a) => a.frame >= s.start && a.frame <= s.end);
  const pending = stops.filter((s) => !isDone(s));
  const curStop = stops.find((s) => frame >= s.start && frame <= s.end) || null;
  const autoPassed = skel.frames.length - stops.reduce((n, s) => n + s.end - s.start + 1, 0);

  // 毎フレーム描く: 候補（薄い灰色）→ 選んだ人（白）→ P1・P2
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = videoRef.current, c = canvasRef.current;
      if (v && c) {
        const now = v.currentTime;
        setT((o) => (Math.abs(o - now) > 0.01 ? now : o));
        const w = c.clientWidth, h = c.clientHeight, dpr = window.devicePixelRatio || 1;
        if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
        const ctx = c.getContext('2d')!;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const fi = poseIndex(skel, now);
        const map = (x: number, y: number): [number, number] => [x * w, y * h];
        (cand.frames[fi] || []).forEach((p, i) => drawPose(ctx, p.pose, i === picked ? '#ffffff' : 'rgba(200,200,200,0.55)', map, '', '', i === picked ? 1.2 : 0.6));
        const fr = skel.frames[fi];
        for (const k of [0, 1]) drawPose(ctx, fr?.poses?.[k], POSE_COLORS[k], map, `P${k + 1}`, fr?.status?.[k] === 'interpolated' ? '（推定）' : '');
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [skel, cand, picked]);

  const pause = () => videoRef.current?.pause();
  const jump = (s: number) => { const v = videoRef.current; if (v) { v.currentTime = Math.max(0, s); setPicked(null); } };
  const step = (d: number) => { pause(); jump((videoRef.current?.currentTime || 0) + d / fps); };
  // 次（前）の、まだ見ていない要確認へ
  const goReview = (dir: 1 | -1, from = poseIndex(skel, videoRef.current?.currentTime || 0), done: number[] = oks) => {
    pause();
    const left = stops.filter((s) => !(done.some((f) => f >= s.start && f <= s.end) || anchors.some((a) => a.frame >= s.start && a.frame <= s.end)));
    const s = dir > 0 ? left.find((x) => x.start > from) : [...left].reverse().find((x) => x.start < from);
    if (s) { jump(s.start / fps); setMsg(''); }
    else setMsg(left.length ? (dir > 0 ? 'ここから先に要確認はありません。前に残っています' : 'ここより前に要確認はありません') : '要確認は全部終わりました。書き出してください');
  };
  // いまのコマは正しい → 済みにして次へ
  const confirmOk = (frames?: number[]) => {
    const f = poseIndex(skel, videoRef.current?.currentTime || 0);
    const add = frames || [f];
    const next = [...new Set([...oks, ...add])];
    setOks(next);
    goReview(1, Math.max(f, ...add), next);
  };
  // この場面の残りのコマも、まとめて「正しい」（例: 選手が画面の外にいる間）
  const confirmGroup = () => {
    const f = poseIndex(skel, videoRef.current?.currentTime || 0);
    const g = stops.find((s) => s.group && f >= s.group[0] && f <= s.group[1])?.group;
    if (!g) { confirmOk(); return; }
    confirmOk(Array.from({ length: g[1] - f + 1 }, (_, i) => f + i));
  };
  // AIが骨格を見つけられなかったコマを、前後の骨格から推定でつなぐ → 済みにして次へ
  const fillHere = () => {
    const f = poseIndex(skel, videoRef.current?.currentTime || 0);
    setFills((fs) => (fs.includes(f) ? fs : [...fs, f]));
    confirmOk();
  };

  // いまのコマは、表示の更新を待たずに動画の時刻から直接出す（画面が隠れていても正しく取れるように）
  const curFrame = () => poseIndex(skel, videoRef.current?.currentTime || 0);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    pause();
    const frame = curFrame();
    const r = e.currentTarget.getBoundingClientRect();
    const i = nearestCandidate(cand, frame, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    setPicked(i);
    setMsg(i == null ? 'その場所に人が見つかりません（灰色の線がある人を押してください）' : '選びました。「1 P1にする」か「2 P2にする」を押してください');
  };

  const assign = (role: 0 | 1) => {
    if (picked == null) { setMsg('先に、動画の中の人を押して選んでください'); return; }
    const frame = curFrame();
    setAnchors((as) => [...as.filter((a) => !(a.frame === frame && (a.role === role || a.idx === picked))), { frame, role, idx: picked }]);
    setMsg(`${fmt(frame / fps)} の人を ${ROLE[role]} にしました。前後を追いかけ直しました`);
    setPicked(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      // ボタンにフォーカスがあると Enter・space でそのボタンも押される。2回進まないよう、ここでは何もしない
      if (e.target instanceof HTMLButtonElement && (e.key === 'Enter' || e.key === ' ')) return;
      const v = videoRef.current;
      if (!v) return;
      if (e.key === ' ') { v.paused ? v.play() : v.pause(); }
      else if (e.key === '1') assign(0);
      else if (e.key === '2') assign(1);
      else if (e.key === ',') step(-1);
      else if (e.key === '.') step(1);
      else if (e.key === 'j') jump(v.currentTime - 1);
      else if (e.key === 'l') jump(v.currentTime + 1);
      else if (e.key === 'J') jump(v.currentTime - 5);
      else if (e.key === 'L') jump(v.currentTime + 5);
      else if (e.key === 'Enter' && e.shiftKey) confirmGroup();
      else if (e.key === 'Enter') confirmOk();
      else if (e.key === 'f') fillHere();
      else if (e.key === 'n') goReview(1);
      else if (e.key === 'b') goReview(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const n = skel.frames.length;
  const cover = [0, 1].map((k) => skel.frames.filter((f) => f.poses?.[k]).length);
  const both = skel.frames.filter((f) => f.poses?.[0] && f.poses?.[1]).length;
  const exportSkel = () => {
    // 正解として覚えさせるので、見ていない所が残っていたら確かめる（間違いを覚えさせないため）
    if (pending.length && !window.confirm(`要確認がまだ ${pending.length} か所残っています。\nこのまま書き出すと、確かめていない所も「正解」として覚えさせることになります。書き出しますか？`)) return;
    return exportSkelNow();
  };
  const exportSkelNow = () => saveExport(`${stem(src.videoName)}.json`, {
    ...skel, video: src.videoName, video_name: src.videoName, player_choice: 'human_fixed',
    anchors, fills, checked: oks, fixed_at: new Date().toISOString(),
  }, src.videoName);
  const exportAnchors = () => downloadJson(`${stem(src.videoName)}__指し直し.json`, { kind: 'fix_anchors', video_name: src.videoName, anchors, fills, checked: oks });
  const importAnchors = async (f?: File) => {
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!Array.isArray(d.anchors)) throw new Error('指し直しのファイルではありません');
      setAnchors(d.anchors);
      if (Array.isArray(d.fills)) setFills(d.fills);
      if (Array.isArray(d.checked)) setOks(d.checked);
      setMsg(`読み込みました（指し直し ${d.anchors.length} か所）`);
    } catch (e: any) { setMsg(`読み込めませんでした: ${e?.message || e}`); }
  };

  // 帯: 緑＝P1あり、水色＝P2あり、白い縦線＝指し直した所、赤＝見失った所
  const bar = (k: 0 | 1) => {
    const segs: [number, number][] = [];
    skel.frames.forEach((f, i) => {
      if (!f.poses?.[k]) return;
      if (segs.length && segs[segs.length - 1][1] === i - 1) segs[segs.length - 1][1] = i; else segs.push([i, i]);
    });
    return segs;
  };

  return (
    <Shell>
      <div className="grid lg:grid-cols-[1fr_320px] gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap gap-x-4 text-sm">
            <b>{src.videoName}</b>
            <span>2人とも出ている {Math.round((both / Math.max(1, n)) * 100)}%</span>
            <span style={{ color: '#2a9d0a' }}>P1 {Math.round((cover[0] / Math.max(1, n)) * 100)}%</span>
            <span style={{ color: '#0aa5c0' }}>P2 {Math.round((cover[1] / Math.max(1, n)) * 100)}%</span>
            <span>指し直し {anchors.length} か所</span>
          </div>
          <div className="relative bg-black rounded-lg overflow-hidden">
            <video ref={videoRef} src={src.videoUrl} className="w-full block" muted playsInline
              onLoadedMetadata={(e) => setDur(e.currentTarget.duration)} />
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full cursor-crosshair" onClick={onClick} />
          </div>
          <div className="space-y-0.5 cursor-pointer" onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            jump(((e.clientX - r.left) / r.width) * (n / fps));
          }}>
            {([0, 1] as const).map((k) => (
              <div key={k} className="relative h-3 bg-muted rounded">
                {bar(k).map(([a, b], i) => (
                  <div key={i} className="absolute top-0 bottom-0" style={{ left: `${(a / n) * 100}%`, width: `${((b - a + 1) / n) * 100}%`, background: POSE_COLORS[k], opacity: 0.7 }} />
                ))}
                {anchors.filter((a) => a.role === k).map((a, i) => (
                  <div key={i} className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-black dark:bg-white" style={{ left: `${(a.frame / n) * 100}%` }} />
                ))}
                {k === 0 && pending.map((s, i) => (
                  <div key={`r${i}`} className="absolute -top-0.5 -bottom-0.5 bg-amber-500" style={{ left: `${(s.start / n) * 100}%`, width: `max(2px, ${((s.end - s.start + 1) / n) * 100}%)` }} />
                ))}
                {result.lost[k].map((f, i) => (
                  <div key={i} className="absolute -top-0.5 -bottom-0.5 w-1 bg-red-600" style={{ left: `${(f / n) * 100}%` }} />
                ))}
                <div className="absolute -top-1 -bottom-1 w-0.5 bg-red-500" style={{ left: `${(frame / n) * 100}%` }} />
              </div>
            ))}
          </div>
          <div className="text-xs text-muted-foreground tabular-nums">{fmt(t)} / {fmt(dur)}　上の帯＝P1・下の帯＝P2（色がある所に骨格あり。黒い線＝指し直した所、赤＝見失った所）</div>
          {curStop && (
            <div className={`rounded-lg border px-3 py-2 text-sm ${isDone(curStop) ? 'border-green-400 bg-green-50 dark:bg-green-950/40' : 'border-amber-400 bg-amber-50 dark:bg-amber-950/40'}`}>
              <b>{isDone(curStop) ? '確認済み' : '要確認'}</b>：{REVIEW_TEXT[curStop.reason]}
              {curStop.end > curStop.start && <span className="text-muted-foreground">（{fmt(curStop.start / fps)}〜{fmt(curStop.end / fps)}）</span>}
              {curStop.group && <span className="block text-xs text-muted-foreground">1コマずつ確かめる場面（{curStop.start - curStop.group[0] + 1} / {curStop.group[1] - curStop.group[0] + 1} コマ目）。2人が正しく戻るまで続きます</span>}
            </div>
          )}
          {msg && <p className="text-sm text-orange-600 dark:text-orange-400">{msg}</p>}
          <div className="grid grid-cols-2 gap-2">
            <Button className="h-12" style={{ background: '#2a9d0a' }} onClick={() => assign(0)} disabled={picked == null}>1　この人を P1 にする</Button>
            <Button className="h-12" style={{ background: '#0aa5c0' }} onClick={() => assign(1)} disabled={picked == null}>2　この人を P2 にする</Button>
          </div>
          <div className="grid grid-cols-[auto_1fr_auto] gap-2">
            <Button variant="outline" className="h-11" onClick={() => goReview(-1)}><SkipBack className="w-4 h-4 mr-1" />b 前の要確認</Button>
            <Button className="h-11 bg-amber-600 hover:bg-amber-700" onClick={() => confirmOk()}><CheckCircle2 className="w-4 h-4 mr-1" />Enter　このままで正しい → 次の要確認へ</Button>
            <Button variant="outline" className="h-11" onClick={() => goReview(1)}>n 次の要確認<SkipForward className="w-4 h-4 ml-1" /></Button>
          </div>
          {curStop?.group && (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" className="h-10" onClick={fillHere}>f　前後からつなぐ（見つからない選手を推定で出す）</Button>
              <Button variant="outline" className="h-10" onClick={confirmGroup}>Shift+Enter　この場面の残りもまとめてOK</Button>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => jump((videoRef.current?.currentTime || 0) - 5)}>J ‹‹ 5秒</Button>
            <Button variant="outline" onClick={() => jump((videoRef.current?.currentTime || 0) - 1)}>j ‹ 1秒</Button>
            <Button variant="outline" onClick={() => step(-1)}>, 1コマ戻る</Button>
            <Button onClick={() => { const v = videoRef.current; if (v) v.paused ? v.play() : v.pause(); }}>space 再生／停止</Button>
            <Button variant="outline" onClick={() => step(1)}>. 1コマ進む</Button>
            <Button variant="outline" onClick={() => jump((videoRef.current?.currentTime || 0) + 1)}>l 1秒 ›</Button>
            <Button variant="outline" onClick={() => jump((videoRef.current?.currentTime || 0) + 5)}>L 5秒 ››</Button>
          </div>
        </div>

        <aside className="space-y-3 text-sm">
          <div className="border-2 border-amber-400 rounded-lg p-3 space-y-1">
            <div className="font-bold">要確認だけ見る（おすすめ）</div>
            <p className="text-xs">
              2人ともそろっていて、急な動きも紛らわしい人もいないコマ（{Math.round((autoPassed / Math.max(1, n)) * 100)}%）と、重なっているコマは飛ばします。
              止まった所だけ見てください。
            </p>
            <div className="text-lg font-bold tabular-nums">残り {pending.length} / {stops.length} か所</div>
            <label className="flex items-center gap-2 text-xs">
              <span>抜き取り確認</span>
              <select className="border rounded px-1 py-0.5 bg-background" value={spotSec} onChange={(e) => setSpotSec(Number(e.target.value))}>
                {SPOT_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <p className="text-xs text-muted-foreground">自動で飛ばした所でも、この間隔で1回は止まります。多めにするほど見落としが減ります。</p>
            <ol className="list-decimal pl-5 space-y-0.5 text-xs">
              <li>まず 2人がはっきり見えるコマで P1・P2 を選ぶ。</li>
              <li><b>n</b> で最初の要確認へ。</li>
              <li>合っていれば <b>Enter</b>。違えば正しい人を押して <b>1</b>／<b>2</b> を押してから <b>n</b>。</li>
              <li>骨格が消えた・飛んだ・重なりが終わった所は <b>1コマずつ</b>止まります。選手がいるのに線が無ければ <b>f</b>（前後からつなぐ）か、その人を押して 1／2。</li>
            </ol>
            <p className="text-xs text-muted-foreground">上の帯のオレンジ＝まだ見ていない要確認。</p>
          </div>
          <div className="border rounded-lg p-3 space-y-1">
            <div className="font-bold">直し方</div>
            <ol className="list-decimal pl-5 space-y-1">
              <li>2人がはっきり見えるコマで止め、試合をしている選手を押して <b>1</b>（P1）、もう1人を押して <b>2</b>（P2）。</li>
              <li>再生して、緑・水色の線が<b>別の人に移った所</b>や、帯が<b>赤く切れた所</b>で止める。</li>
              <li>正しい選手を押して、1 か 2 を押し直す。そこから先が追いかけ直されます。</li>
              <li>2人が重なっているコマは、線を出しません（正しい動き）。</li>
            </ol>
          </div>
          <div className="border rounded-lg p-3 space-y-1">
            <div className="font-bold">見失った所（ここで指し直す）</div>
            {[0, 1].every((k) => !result.lost[k].length) ? <p className="text-xs text-muted-foreground">ありません</p> : (
              <ul className="max-h-40 overflow-auto">
                {[0, 1].flatMap((k) => result.lost[k].map((f) => ({ k, f }))).sort((a, b) => a.f - b.f).map(({ k, f }, i) => (
                  <li key={i}><button className="hover:underline tabular-nums" onClick={() => jump(f / fps)}>{fmt(f / fps)}　{ROLE[k]}</button></li>
                ))}
              </ul>
            )}
          </div>
          <div className="border rounded-lg p-3">
            <div className="font-bold mb-1">指し直した所（{anchors.length}）</div>
            <ul className="max-h-48 overflow-auto divide-y">
              {[...anchors].sort((a, b) => a.frame - b.frame).map((a, i) => (
                <li key={i} className="flex items-center justify-between py-0.5">
                  <button className="tabular-nums hover:underline" onClick={() => jump(a.frame / fps)}>{fmt(a.frame / fps)}</button>
                  <span style={{ color: POSE_COLORS[a.role] }}>{ROLE[a.role]}</span>
                  <button className="text-red-600" onClick={() => setAnchors((as) => as.filter((x) => x !== a))}><Trash2 className="w-3.5 h-3.5" /></button>
                </li>
              ))}
            </ul>
          </div>
          <div className="border rounded-lg p-3 space-y-2">
            <div className="font-bold">保存</div>
            <Button className="w-full" onClick={exportSkel}><Download className="w-4 h-4 mr-1" />直した骨格を書き出す（.json）</Button>
            <p className="text-xs text-muted-foreground">書き出した骨格は、打突の印付けなどの「骨格データ」としてそのまま使えます。</p>
            <Button variant="outline" className="w-full" onClick={exportAnchors}>指し直しだけを書き出す</Button>
            <label className="block">
              <span className="text-xs text-muted-foreground">指し直しを読み込む（別のPCの続き）</span>
              <span className="mt-1 flex items-center gap-1 text-xs"><Upload className="w-3 h-3" />
                <input type="file" accept=".json" onChange={(e) => importAnchors(e.target.files?.[0])} />
              </span>
            </label>
          </div>
        </aside>
      </div>
    </Shell>
  );
}
