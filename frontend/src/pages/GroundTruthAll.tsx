// 正解データまとめ（/ground-truth/all）
// 1. 正解ファイルを全部入れる → 動画ごとに1つのデータにまとめて見る
// 2. まだできていない所を出す → 「ここを直す」でそこだけ印付けの道具で直す（直した分は自動で戻る）
// 3. できたら「アプリに送る」→ VPS に1つのデータとして保存（知らない選手・会場でも当たるかを確かめる元にする）
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, CircleAlert, Download, FileJson, Send, Upload, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { api, ApiError } from '@/lib/api';
import { downloadJson } from '@/lib/labeling';
import { listAssignments } from '@/lib/assigned';
import {
  buildVideos, clearFixResults, datasetPayload, fmt, KIND_TEXT, mainLabel, notesOf, readFixResults, requestFix, todosOf, toLabel, videoNumber, withGapScenes,
  type DsLabel, type DsVideo, type Todo,
} from '@/lib/gtDataset';

const FILES_KEY = 'gt-dataset-files';
const VENUE_KEY = 'gt-dataset-venues';
const load = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
const keep = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

type Stored = { sha256: string; labeler: string; created_date: string; data: any };
type EvalVideo = { sha256: string; original_name: string; venue: string; holdout?: boolean };

export default function GroundTruthAll() {
  const { isAdmin } = useAuth();
  const nav = useNavigate();
  const [server, setServer] = useState<DsLabel[]>([]);
  const [serverState, setServerState] = useState<'loading' | 'ok' | 'failed'>('loading');
  const [files, setFiles] = useState<DsLabel[]>(() => load<DsLabel[]>(FILES_KEY, []));
  const [fixed, setFixed] = useState<DsLabel[]>(() => readFixResults());
  const [venues, setVenues] = useState<Record<string, string>>(() => load(VENUE_KEY, {}));
  const [evalVideos, setEvalVideos] = useState<EvalVideo[]>([]);
  const [assigned, setAssigned] = useState<Set<string>>(new Set());
  const [log, setLog] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState('');
  const [drag, setDrag] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    api<Stored[]>('GET', '/gt/labels')
      .then((rows) => { setServer(rows.map((r) => toLabel(r.data, 'server', undefined, r.created_date)).filter(Boolean) as DsLabel[]); setServerState('ok'); })
      .catch(() => setServerState('failed'));
    api<EvalVideo[]>('GET', '/gt/videos').then(setEvalVideos).catch(() => setEvalVideos([]));
    listAssignments().then((xs) => setAssigned(new Set(xs.map((x) => x.sha256)))).catch(() => undefined);
  }, [isAdmin]);
  // 印付けの道具で直して戻ってきたら、直した分を読み直す
  useEffect(() => {
    const again = () => setFixed(readFixResults());
    window.addEventListener('focus', again); window.addEventListener('storage', again);
    return () => { window.removeEventListener('focus', again); window.removeEventListener('storage', again); };
  }, []);
  useEffect(() => { keep(VENUE_KEY, venues); }, [venues]);

  const serverVenues = useMemo(() => Object.fromEntries(evalVideos.filter((v) => v.venue).map((v) => [v.sha256, v.venue])), [evalVideos]);
  const videos = useMemo(() => {
    const vs = buildVideos([...server, ...files, ...fixed], { ...serverVenues, ...venues });
    // VPS に預けてあるのに、まだ正解が1つも無い動画も出す
    for (const e of evalVideos) {
      if (vs.some((v) => v.sha256 === e.sha256)) continue;
      const num = videoNumber('', e.original_name);
      vs.push({ sha256: e.sha256, num, title: num ? `動画${num}` : e.original_name, video_name: e.original_name, duration: 0, venue: venues[e.sha256] ?? e.venue ?? '', labels: [] });
    }
    return vs.sort((a, b) => (a.num ?? 999) - (b.num ?? 999));
  }, [server, files, fixed, serverVenues, venues, evalVideos]);
  const todoCount = videos.reduce((n, v) => n + todosOf(v).length, 0);
  const doneVideos = videos.filter((v) => !todosOf(v).length).length;

  const addFiles = useCallback(async (list: File[]) => {
    const add: DsLabel[] = []; const lines: string[] = [];
    for (const f of list) {
      if (!/\.json$/i.test(f.name)) { lines.push(`${f.name}: JSONではないので入れませんでした`); continue; }
      try {
        const raw = JSON.parse(await f.text());
        const l = toLabel(raw, 'file', f.name);
        if (l) { add.push(l); lines.push(`${f.name}: ${KIND_TEXT[l.kind]}（${l.labeler}）を入れました`); }
        else if (Array.isArray(raw?.frames)) lines.push(`${f.name}: 骨格のファイルなので入れませんでした（骨格はサーバーが動画から作ります）`);
        else lines.push(`${f.name}: 正解データではないので入れませんでした`);
      } catch { lines.push(`${f.name}: 読めませんでした`); }
    }
    setFiles((old) => {
      const next = [...old, ...add.filter((a) => !old.some((o) => JSON.stringify(o.data) === JSON.stringify(a.data)))];
      if (!keep(FILES_KEY, next)) lines.push('！ このブラウザに覚えておけませんでした（容量）。ページを閉じると入れ直しが必要です');
      return next;
    });
    setLog(lines);
  }, []);

  const fix = (v: DsVideo, t: Todo) => {
    const kind = t.kind as 'positions' | 'strikes';
    const main = mainLabel(v, kind);
    let data = main?.data ?? null; let focus: number | undefined; let times: number[] | undefined;
    const a = t.action;
    if (a.type === 'positions-gap' && data) { data = withGapScenes(data, a.from, a.to); focus = a.from; }
    if (a.type === 'strikes-review') focus = a.from;
    if (a.type === 'strikes-details' && a.times.length) { times = a.times; focus = a.times[0]; }
    requestFix({ kind, sha256: v.sha256, title: v.title, text: t.text, data, focus, times, positions: kind === 'strikes' ? mainLabel(v, 'positions')?.data : undefined });
    nav(`/label/${kind}?${assigned.has(v.sha256) ? `sha=${v.sha256}&` : ''}fix=1`);
  };

  const send = async () => {
    if (todoCount && !window.confirm(`まだできていない所が ${todoCount} か所あります。このまま送りますか？\n（できていない所は、送ったデータに「まだ」と書いて残します）`)) return;
    if (!window.confirm('VPS の正解データを、このまとめの内容に入れ替えます。前の内容は VPS に控えを残します。よろしいですか？')) return;
    setSending(true); setSent('');
    try {
      const r = await api<{ ok: boolean; id: string; videos: number; labels: number; replaced: number }>('POST', '/gt/dataset', datasetPayload(videos));
      clearFixResults(); setFixed([]);
      setFiles([]); keep(FILES_KEY, []);
      const rows = await api<Stored[]>('GET', '/gt/labels');
      setServer(rows.map((x) => toLabel(x.data, 'server', undefined, x.created_date)).filter(Boolean) as DsLabel[]);
      setSent(`送りました（${r.videos}本・正解 ${r.labels}件。控え: ${r.id}）`);
    } catch (e: any) {
      setSent(e instanceof ApiError && (e.status === 404 || e.status === 405)
        ? 'VPS がまだ古いので受け取れませんでした。update_vps.ps1 でサーバーを更新してから、もう一度押してください。それまでは「1つのファイルに書き出す」で控えを残せます。'
        : `送れませんでした: ${e?.message || e}`);
    } finally { setSending(false); }
  };

  if (!isAdmin) return <div className="mx-auto max-w-3xl p-6 text-sm">このページは管理者だけが使えます。</div>;

  return <div className="mx-auto max-w-5xl space-y-6 text-stone-900">
    <div>
      <Link to="/ground-truth" className="text-sm text-muted-foreground hover:underline">← 正解データへ</Link>
      <h1 className="mt-1 text-2xl font-bold">正解データまとめ</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        ① 正解ファイルを全部入れる → ② まだできていない所を「ここを直す」でそこだけ直す → ③ できたら「アプリに送る」。
        送ったデータは VPS に1つにまとめて保存され、知らない選手・知らない会場でもAIが当たるかを確かめ、直すのに使います。
      </p>
    </div>

    <label onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); void addFiles([...e.dataTransfer.files]); }}
      className={`block cursor-pointer rounded-xl border-2 border-dashed p-5 text-center ${drag ? 'border-[#e8553d] bg-[#e8553d]/5' : 'border-stone-300 hover:bg-muted/40'}`}>
      <Upload className="mx-auto h-7 w-7 text-[#e8553d]" />
      <p className="mt-1 font-bold">正解ファイルを全部まとめて選ぶ（ここに落としてもOK）</p>
      <p className="text-xs text-muted-foreground">選手の位置・打突・骨格の判定のJSON。どの動画のものかは中身から自動で分けます。同じ中身は1つにします。</p>
      <input className="sr-only" type="file" multiple accept=".json" onChange={(e) => { const l = [...(e.target.files || [])]; e.target.value = ''; void addFiles(l); }} />
    </label>
    <p className="text-xs text-muted-foreground">
      VPS に入っている正解: {serverState === 'loading' ? '読み込み中…' : serverState === 'ok' ? `${server.length}件 読み込みました` : '読み込めませんでした'}
      ・ファイルから: {files.length}件 ・直した分: {fixed.length}件
      {files.length > 0 && <button className="ml-2 underline" onClick={() => { setFiles([]); keep(FILES_KEY, []); }}>ファイルから入れた分を消す</button>}
    </p>
    {log.length > 0 && <ul className="max-h-40 overflow-auto rounded-lg border bg-muted/30 p-3 text-xs">{log.map((x, i) => <li key={i}>{x}</li>)}</ul>}

    {videos.length > 0 && <div className={`rounded-xl p-4 ${todoCount ? 'bg-amber-50 border border-amber-300' : 'bg-emerald-50 border border-emerald-300'}`}>
      <p className="text-lg font-bold">{videos.length}本の動画・できている {doneVideos}本 ／ まだの所 {todoCount}か所</p>
      <p className="text-sm">{todoCount ? '下の赤い所が、まだできていない所です。「ここを直す」を押すと、そこだけを直せます。' : '全部できています。下の「アプリに送る」を押してください。'}</p>
    </div>}

    <div className="space-y-4">
      {videos.map((v) => <VideoCard key={v.sha256} v={v} onFix={fix} venue={v.venue} onVenue={(x) => setVenues((o) => ({ ...o, [v.sha256]: x }))}
        holdout={evalVideos.find((e) => e.sha256 === v.sha256)?.holdout} />)}
    </div>

    {videos.length > 0 && <div className="sticky bottom-0 space-y-2 rounded-xl border bg-white/95 p-4 shadow">
      <div className="flex flex-wrap gap-2">
        <Button onClick={send} disabled={sending} className="bg-[#e8553d] hover:bg-[#d4472f]"><Send className="mr-1 h-4 w-4" />{sending ? '送っています…' : 'アプリに送る（VPSに保存）'}</Button>
        <Button variant="outline" onClick={() => downloadJson(`正解データまとめ_${new Date().toISOString().slice(0, 10)}.json`, datasetPayload(videos))}><Download className="mr-1 h-4 w-4" />1つのファイルに書き出す（控え）</Button>
      </div>
      {sent && <p className="text-sm font-semibold">{sent}</p>}
    </div>}
  </div>;
}

function VideoCard({ v, onFix, venue, onVenue, holdout }: { v: DsVideo; onFix: (v: DsVideo, t: Todo) => void; venue: string; onVenue: (x: string) => void; holdout?: boolean }) {
  const todos = todosOf(v);
  const notes = notesOf(v);
  const kinds = (['positions', 'strikes', 'tracking'] as const).filter((k) => k !== 'tracking' || v.labels.some((l) => l.kind === 'tracking'));
  return <section className={`rounded-xl border-2 p-4 ${todos.length ? 'border-red-300' : 'border-emerald-300'}`}>
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2 className="text-xl font-bold">{v.title}</h2>
      <span className="text-xs text-muted-foreground">{v.duration > 0 ? `${fmt(v.duration)}・` : ''}{v.video_name}</span>
      {holdout != null && <span className="rounded bg-stone-100 px-2 py-0.5 text-xs">{holdout ? '確かめ用（調整に使わない）' : '調整用'}</span>}
      <label className="ml-auto flex items-center gap-1 text-xs">会場
        <input className="w-40 rounded border px-2 py-1" value={venue} onChange={(e) => onVenue(e.target.value)} placeholder="例: 〇〇高校 体育館" />
      </label>
    </div>
    <div className="mt-3 grid gap-2 sm:grid-cols-3">
      {kinds.map((k) => {
        const main = mainLabel(v, k);
        const bad = todos.some((t) => t.kind === k);
        const people = [...new Set(v.labels.filter((l) => l.kind === k).map((l) => l.labeler))];
        return <div key={k} className={`rounded-lg border p-2 text-sm ${bad ? 'bg-red-50 border-red-200' : main ? 'bg-emerald-50 border-emerald-200' : 'bg-stone-50'}`}>
          <p className="flex items-center gap-1 font-bold">{bad ? <CircleAlert className="h-4 w-4 text-red-600" /> : <CheckCircle2 className="h-4 w-4 text-emerald-600" />}{KIND_TEXT[k]}{bad ? '：まだ' : '：できています'}</p>
          <p className="text-xs text-muted-foreground">{main ? `${k === 'strikes' ? `印 ${main.data.marks?.length || 0}件` : `${Object.keys(main.data.items || {}).length}コマ`}・${people.join('、')}${main.source === 'fixed' ? '（直した分）' : main.source === 'file' ? '（ファイル）' : '（VPS）'}` : 'なし'}</p>
        </div>;
      })}
    </div>
    {todos.length > 0 && <ul className="mt-3 space-y-2">
      {todos.map((t, i) => <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg bg-red-50 p-2 text-sm">
        <span className="font-bold text-red-700">ここができていない</span>
        <span className="rounded bg-white px-1.5 text-xs">{KIND_TEXT[t.kind]}</span>
        <span className="min-w-0 flex-1">{t.text}</span>
        <Button size="sm" onClick={() => onFix(v, t)} className="bg-[#e8553d] hover:bg-[#d4472f]"><Wrench className="mr-1 h-4 w-4" />{/new/.test(t.action.type) ? '付ける' : 'ここを直す'}</Button>
      </li>)}
    </ul>}
    {notes.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-muted-foreground">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
    <details className="mt-2 text-xs text-muted-foreground"><summary className="cursor-pointer">入っている正解（{v.labels.length}件）</summary>
      <ul className="mt-1 space-y-0.5 pl-4">{v.labels.map((l, i) => <li key={i}><FileJson className="mr-1 inline h-3 w-3" />{KIND_TEXT[l.kind]}・{l.labeler}・{l.source === 'fixed' ? '直した分' : l.source === 'file' ? l.file : 'VPS'}{mainLabel(v, l.kind) === l ? '（これを使う）' : ''}</li>)}</ul>
    </details>
  </section>;
}
