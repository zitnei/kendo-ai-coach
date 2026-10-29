// 答え合わせ: アプリの骨格分析（P1/P2）と、スタッフが付けた正解（①②の四角・打突の印）を
// 同じ動画の上に重ねて見せる。どのくらい合っているかの数字と、まちがえた場面へすぐ飛べる帯を出す。
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { api, API_BASE, authorizationHeaders } from '@/lib/api';
import { parsePositionLabels, parseSkeleton, parseStrikeLabels, type PositionLabels, type Skeleton, type StrikeLabels } from '@/lib/labeling';
import { matchStrikes, trackingScenes, type DetectedStrike, type TrackingScene } from '@/lib/gtScore';
import { analyzeMatchBoth } from '@/lib/matchAnalysis';
import PoseVideo, { type PoseVideoHandle } from '@/components/labeling/PoseVideo';
import { Button } from '@/components/ui/button';

type EvalVideo = { sha256: string; original_name: string; job?: { status: string; progress: number } | null; runs: Record<string, unknown> };
type Stored = { sha256: string; kind: string; complete: boolean; created_date: string; data: any };
type Loaded = { name: string; src: string; skel: Skeleton; positions: PositionLabels | null; strikes: StrikeLabels | null };

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '—');
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const CLS_TEXT = { correct: '合っている', wrong_person: '別の人を追っている', missing: '見失っている' } as const;
const CLS_COLOR = { correct: '#16a34a', wrong_person: '#dc2626', missing: '#a8a29e' } as const;
const WHO = { p1: '①', p2: '②' } as const;

/** アプリと同じ打突の見つけ方（analyzeMatchBoth）で、骨格から打突を出す */
function detectStrikes(skel: Skeleton): DetectedStrike[] {
  const found = analyzeMatchBoth(skel.frames as any, skel.pose_fps || 10);
  return found.left.strikes.map((x: any) => ({ ...x, player: 0 }))
    .concat((found.right?.strikes || []).map((x: any) => ({ ...x, player: 1 })));
}

export default function GroundTruthCheck() {
  const { isAdmin } = useAuth();
  const [videos, setVideos] = useState<EvalVideo[]>([]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [needsRun, setNeedsRun] = useState<string | null>(null);
  const [local, setLocal] = useState<{ video?: File; skel?: File; labels: File[] }>({ labels: [] });
  const [now, setNow] = useState(0);
  const [filter, setFilter] = useState<'all' | 'track' | 'missed' | 'extra'>('all');
  const player = useRef<PoseVideoHandle>(null);

  useEffect(() => { if (isAdmin) api<EvalVideo[]>('GET', '/gt/videos').then(setVideos).catch(() => setVideos([])); }, [isAdmin]);
  useEffect(() => () => { if (loaded?.src.startsWith('blob:')) URL.revokeObjectURL(loaded.src); }, [loaded]);
  useEffect(() => { const id = window.setInterval(() => setNow(player.current?.time() ?? 0), 200); return () => clearInterval(id); }, []);

  // サーバー: 評価用に預けた動画・いちばん新しい評価の骨格・その動画の完成した正解
  const openServer = async (v: EvalVideo) => {
    setBusy(true); setMessage(''); setNeedsRun(null);
    try {
      const skel = await api<Skeleton>('GET', `/gt/videos/${v.sha256}/skeleton?mode=auto`).catch((e: any) => {
        if (String(e?.message || e).includes('骨格')) { setNeedsRun(v.sha256); throw new Error('この動画は、まだ答え合わせ用の骨格がありません。「いまのアプリで分析し直す」を押してください。'); }
        throw e;
      });
      const rows = (await api<Stored[]>('GET', '/gt/labels')).filter((r) => r.sha256 === v.sha256 && r.complete)
        .sort((a, b) => b.created_date.localeCompare(a.created_date));
      const positions = rows.find((r) => r.kind === 'positions')?.data ?? null;
      const strikes = rows.find((r) => r.kind === 'strikes')?.data ?? null;
      if (!positions && !strikes) throw new Error('この動画には、完成した正解データがまだありません。');
      setMessage('動画を読み込んでいます…');
      const res = await fetch(`${API_BASE}/api/gt/videos/${v.sha256}/file`, { headers: authorizationHeaders() || {} });
      if (!res.ok) throw new Error(`動画を読み込めませんでした（${res.status}）`);
      const src = URL.createObjectURL(await res.blob());
      setLoaded({ name: v.original_name, src, skel: { ...skel, pose_fps: Number(skel.pose_fps) || 10 }, positions, strikes });
      setMessage('');
    } catch (e: any) { setMessage(String(e?.message || e)); } finally { setBusy(false); }
  };

  const rerun = async (sha: string) => {
    await api('POST', `/gt/videos/${sha}/evaluate`);
    setNeedsRun(null);
    setMessage('分析を始めました。正解データのページで進み具合が見られます（数分〜十数分）。終わったら、もう一度開いてください。');
  };

  // この端末: 動画・骨格（JSON）・正解（JSON 1〜2個）を選ぶ
  const openLocal = async () => {
    setMessage('');
    try {
      if (!local.video || !local.skel || !local.labels.length) throw new Error('動画・骨格・正解の3つを選んでください。');
      const skel = parseSkeleton(await local.skel.text());
      let positions: PositionLabels | null = null, strikes: StrikeLabels | null = null;
      for (const f of local.labels) {
        const text = await f.text(), kind = JSON.parse(text).kind;
        if (kind === 'positions') positions = parsePositionLabels(text);
        else if (kind === 'strikes') strikes = parseStrikeLabels(text);
      }
      if (!positions && !strikes) throw new Error('正解のファイル（選手の位置か打突）を選んでください。');
      setLoaded({ name: local.video.name, src: URL.createObjectURL(local.video), skel, positions, strikes });
    } catch (e: any) { setMessage(String(e?.message || e)); }
  };

  const scenes = useMemo<TrackingScene[]>(() => loaded?.positions ? trackingScenes(loaded.positions, loaded.skel) : [], [loaded]);
  const strikeMatch = useMemo(() => loaded?.strikes ? matchStrikes(loaded.strikes, detectStrikes(loaded.skel), loaded.skel) : null, [loaded]);
  const duration = loaded ? Math.max(loaded.skel.frames.length / (loaded.skel.pose_fps || 10), 1) : 1;
  const count = (who: 'p1' | 'p2', cls?: string) => scenes.filter((s) => s.who === who && (!cls || s.cls === cls)).length;

  // まちがえた場面（時刻順）
  const problems = useMemo(() => {
    const out: { t: number; text: string; color: string; kind: 'track' | 'missed' | 'extra' }[] = [];
    for (const s of scenes) if (s.cls !== 'correct') out.push({ t: s.t, text: s.swapped ? `${WHO[s.who]}が相手と入れ替わっている` : `${WHO[s.who]}を${CLS_TEXT[s.cls]}`, color: CLS_COLOR[s.cls], kind: 'track' });
    for (const g of strikeMatch?.missed || []) out.push({ t: g.t, text: `打突を見のがした（${g.side === 'L' ? '左' : '右'}の選手）`, color: '#dc2626', kind: 'missed' });
    for (const d of strikeMatch?.extra || []) out.push({ t: d.t, text: '打突ではない所を打突とした', color: '#ea580c', kind: 'extra' });
    return out.sort((a, b) => a.t - b.t);
  }, [scenes, strikeMatch]);

  const jump = (t: number) => player.current?.playRange(Math.max(0, t - 1), t + 1.5);
  const current = scenes.filter((s) => Math.abs(s.t - now) < 0.6);

  return <div className="mx-auto max-w-6xl space-y-8 text-stone-900">
    <header className="border-b border-stone-200 pb-5">
      <Link to="/ground-truth" className="text-sm text-stone-500 underline">← 正解データ</Link>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">答え合わせ</h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-stone-600">アプリの骨格分析と、スタッフが付けた正解を同じ動画に重ねて見ます。<b>四角</b>が正解（人が付けた ①②）、<b>線</b>がアプリの骨格（P1・P2）です。P1 が①の四角、P2 が②の四角の中にいれば「合っている」です。</p>
    </header>

    {!loaded && <div className="grid gap-8 md:grid-cols-2">
      {isAdmin && <section className="space-y-3">
        <h2 className="text-lg font-semibold">預けた評価動画から選ぶ</h2>
        <p className="text-sm text-stone-600">いまのアプリで分析した結果と、完成した正解を比べます。</p>
        {videos.length === 0 ? <p className="border-y border-stone-200 py-4 text-sm text-stone-500">評価動画がまだありません。正解データのページの「評価動画を追加」から入れてください。</p>
          : <ul className="divide-y divide-stone-200 border-y border-stone-200">{videos.map((v) => <li key={v.sha256} className="flex items-center justify-between gap-3 py-3 text-sm">
            <span className="min-w-0 truncate">{v.original_name}{v.job && (v.job.status === 'queued' || v.job.status === 'running') && <span className="ml-2 text-xs text-amber-700">分析中 {v.job.progress}%</span>}</span>
            <span className="flex shrink-0 gap-2">
              {needsRun === v.sha256 && <Button size="sm" variant="outline" onClick={() => void rerun(v.sha256)}>いまのアプリで分析し直す</Button>}
              <Button size="sm" disabled={busy} onClick={() => void openServer(v)}>開く</Button>
            </span>
          </li>)}</ul>}
      </section>}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">この端末のファイルで見る</h2>
        <p className="text-sm text-stone-600">動画はこのPCの中で開くだけで、どこにも送りません。</p>
        <label className="block text-sm">動画<input className="mt-1 block w-full text-sm" type="file" accept="video/*" onChange={(e) => setLocal({ ...local, video: e.target.files?.[0] })} /></label>
        <label className="block text-sm">アプリの骨格（JSON）<input className="mt-1 block w-full text-sm" type="file" accept=".json" onChange={(e) => setLocal({ ...local, skel: e.target.files?.[0] })} /></label>
        <label className="block text-sm">正解（選手の位置・打突のJSON。両方選べます）<input className="mt-1 block w-full text-sm" type="file" accept=".json" multiple onChange={(e) => setLocal({ ...local, labels: [...(e.target.files || [])] })} /></label>
        <Button onClick={() => void openLocal()}>答え合わせを始める</Button>
      </section>
    </div>}

    {message && <p role="status" className="border-l-4 border-amber-500 bg-amber-50 px-3 py-2 text-sm text-amber-900">{message}</p>}

    {loaded && <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="min-w-0 truncate text-lg font-semibold">{loaded.name}</h2>
        <Button variant="outline" size="sm" onClick={() => { setLoaded(null); setMessage(''); }}>ほかの動画にする</Button>
      </div>

      <section className="grid gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 sm:grid-cols-2 lg:grid-cols-4">
        {(['p1', 'p2'] as const).map((who) => <div key={who} className="bg-white p-4">
          <p className="text-xs text-stone-500">{WHO[who]}の選手を正しく追えた</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums">{loaded.positions ? pct(count(who, 'correct'), count(who)) : '—'}</p>
          {loaded.positions && <p className="mt-1 text-xs text-stone-600">{count(who)}コマ中 合う {count(who, 'correct')}・入れ替わり {scenes.filter((s) => s.who === who && s.swapped).length}・ほかの人 {count(who, 'wrong_person') - scenes.filter((s) => s.who === who && s.swapped).length}・見失い {count(who, 'missing')}</p>}
        </div>)}
        <div className="bg-white p-4">
          <p className="text-xs text-stone-500">本当の打突を見つけた</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums">{strikeMatch ? pct(strikeMatch.pairs.length, strikeMatch.truth.length) : '—'}</p>
          {strikeMatch && <p className="mt-1 text-xs text-stone-600">正解 {strikeMatch.truth.length}本のうち {strikeMatch.pairs.length}本</p>}
        </div>
        <div className="bg-white p-4">
          <p className="text-xs text-stone-500">アプリの「打突」が本当だった</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums">{strikeMatch ? pct(strikeMatch.pairs.length, strikeMatch.det.length) : '—'}</p>
          {strikeMatch && <p className="mt-1 text-xs text-stone-600">アプリが出した {strikeMatch.det.length}本のうち {strikeMatch.pairs.length}本</p>}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-3">
          <PoseVideo ref={player} src={loaded.src} skel={loaded.skel} positions={loaded.positions}
            marks={(loaded.strikes?.marks || []).map((m) => ({ t: m.t, side: m.side as any })).filter((m) => m.side === 'L' || m.side === 'R')}
            overlay={current.length > 0 ? <div className="pointer-events-none absolute right-2 top-2 space-y-1">{current.map((s) => <div key={s.who} className="rounded px-2 py-1 text-sm font-bold text-white" style={{ background: CLS_COLOR[s.cls] }}>{WHO[s.who]} {s.cls === 'correct' ? '○' : '✕'} {s.swapped ? '相手と入れ替わっている' : CLS_TEXT[s.cls]}</div>)}</div> : null} />

          <div className="space-y-1 text-xs" aria-label="場面ごとの結果">
            {(['p1', 'p2'] as const).filter(() => loaded.positions).map((who) => <Strip key={who} label={WHO[who]} duration={duration} now={now} onJump={jump}
              ticks={scenes.filter((s) => s.who === who).map((s) => ({ t: s.t, color: CLS_COLOR[s.cls], title: `${clock(s.t)} ${CLS_TEXT[s.cls]}` }))} />)}
            {strikeMatch && <Strip label="打突" duration={duration} now={now} onJump={jump} ticks={[
              ...strikeMatch.pairs.map((p) => ({ t: p.g.t, color: '#16a34a', title: `${clock(p.g.t)} 見つけた` })),
              ...strikeMatch.missed.map((g) => ({ t: g.t, color: '#dc2626', title: `${clock(g.t)} 見のがし` })),
              ...strikeMatch.extra.map((d) => ({ t: d.t, color: '#ea580c', title: `${clock(d.t)} 打突ではない所` })),
            ]} />}
            <p className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-stone-600">
              <span><i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: CLS_COLOR.correct }} />合っている・見つけた</span>
              <span><i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: CLS_COLOR.wrong_person }} />別の人・見のがし</span>
              <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-orange-600" />打突ではない所</span>
              <span><i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: CLS_COLOR.missing }} />見失い</span>
              <span>帯を押すとその場面へ</span>
            </p>
          </div>
        </div>

        <aside className="space-y-2">
          <h3 className="font-semibold">まちがえた場面（{problems.length}）</h3>
          <div className="flex flex-wrap gap-1 text-xs">{([['all', 'すべて'], ['track', '選手の追跡'], ['missed', '打突の見のがし'], ['extra', '打突ではない所']] as const).map(([k, label]) =>
            <button key={k} className={`rounded-full border px-2 py-1 ${filter === k ? 'border-slate-900 bg-slate-900 text-white' : 'border-stone-300'}`} onClick={() => setFilter(k)}>
              {label} {k === 'all' ? problems.length : problems.filter((p) => p.kind === k).length}</button>)}</div>
          {problems.length === 0 ? <p className="text-sm text-emerald-700">まちがいはありませんでした。</p>
            : <ul className="max-h-[60vh] space-y-1 overflow-y-auto pr-1 text-sm">{problems.filter((p) => filter === 'all' || p.kind === filter).map((p, i) => <li key={i}>
              <button className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-stone-100" onClick={() => jump(p.t)}>
                <span className="w-10 shrink-0 tabular-nums text-stone-500">{clock(p.t)}</span>
                <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: p.color }} />
                <span>{p.text}</span>
              </button>
            </li>)}</ul>}
        </aside>
      </div>
    </>}
  </div>;
}

export function Strip({ label, ticks, duration, now, onJump }: { label: string; ticks: { t: number; color: string; title: string }[]; duration: number; now: number; onJump: (t: number) => void }) {
  return <div className="flex items-center gap-2">
    <span className="w-8 shrink-0 text-right font-semibold">{label}</span>
    <div className="relative h-5 flex-1 cursor-pointer rounded bg-stone-100" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onJump(((e.clientX - r.left) / r.width) * duration); }}>
      {ticks.map((k, i) => <span key={i} title={k.title} className="absolute top-0 h-full w-[3px] -translate-x-1/2 rounded-sm" style={{ left: `${Math.min(100, (k.t / duration) * 100)}%`, background: k.color }}
        onClick={(e) => { e.stopPropagation(); onJump(k.t); }} />)}
      <span className="pointer-events-none absolute top-[-2px] h-[calc(100%+4px)] w-[2px] bg-stone-900" style={{ left: `${Math.min(100, (now / duration) * 100)}%` }} />
    </div>
  </div>;
}
