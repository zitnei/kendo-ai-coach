// 師範の実演の正解表を確かめる（/label/teacher）。ログイン不要。骨格は要らない。
// 音声から作った正解表の案（lib/teacherDemo.ts）を区間ごとに再生し、
// 「案のとおりか」を決めながら、打った瞬間・打った人（左右）・技・分類・好機・残心を付ける。
// 書き出す形は打突の印付けと同じ（チェック・精度の測定にそのまま使える）。
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Upload, CheckCircle2, Circle, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Shell } from '@/pages/LabelStrikes';
import PoseVideo, { type PoseVideoHandle } from '@/components/labeling/PoseVideo';
import StrikeDetailPanel from '@/components/labeling/StrikeDetailPanel';
import {
  newStrikeLabels, parseStrikeLabels, loadDraft, saveDraft, downloadJson, mergeSpans, stem, safeName,
  detailSummary, loadLabelerName, saveLabelerName, POSE_FPS,
  type StrikeLabels, type StrikeMark, type Side, type DetailField, saveExport, exportName
} from '@/lib/labeling';
import { DEMO_WINDOWS, TEACHER_VIDEO, VERDICT_LABEL, fmtTime, type DemoWindow, type WindowVerdict } from '@/lib/teacherDemo';
import { TEACHER_TRANSCRIPT } from '@/lib/teacherTranscript';

const EMPTY_SKEL = { frames: [], pose_fps: POSE_FPS };
type Src = { videoName: string; videoUrl: string; labeler: string };
type Saved = StrikeLabels & { windows?: Record<string, WindowVerdict>; kind_detail?: 'teacher_demo' };
const draftKey = (s: Src) => `teacher:${s.videoName}:${s.labeler}`;
const detailText = (d: object) => detailSummary(d as StrikeMark) || '（中身の指定なし）';

export default function LabelTeacher() {
  const [src, setSrc] = useState<Src | null>(null);
  const [labeler, setLabeler] = useState(loadLabelerName());
  const [file, setFile] = useState<File | null>(null);

  const start = () => {
    if (!file || !labeler.trim()) return;
    saveLabelerName(labeler.trim());
    setSrc({ videoName: file.name, videoUrl: URL.createObjectURL(file), labeler: labeler.trim() });
  };

  if (src) return <TeacherChecker src={src} />;

  const wrongVideo = file && stem(file.name) !== TEACHER_VIDEO;
  return (
    <Shell>
      <div className="max-w-xl space-y-4">
        <h1 className="text-xl font-bold">師範の実演の正解表を確かめる</h1>
        <p className="text-sm text-muted-foreground">
          師範の実演動画を、正解表の案の区間ごとに再生します。案が合っているかを決め、
          打った瞬間に印を付けて、打った人・技・分類・好機・残心を確かめてください。骨格のファイルは要りません。
        </p>
        <label className="block">
          <span className="text-sm font-semibold">あなたの名前</span>
          <input className="mt-1 w-full border rounded-md px-3 py-2 bg-background" value={labeler}
            onChange={(e) => setLabeler(e.target.value)} placeholder="例: 佐藤 花子" />
        </label>
        <label className="block border rounded-lg p-4">
          <span className="text-sm font-semibold">師範の実演動画（{TEACHER_VIDEO}.mp4）</span>
          <input type="file" accept="video/*" className="mt-2 block text-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {wrongVideo && <span className="text-xs text-orange-600">名前が違います。正解表はこの動画用です（{TEACHER_VIDEO}.mp4）</span>}
        </label>
        <Button className="w-full" disabled={!file || !labeler.trim()} onClick={start}>はじめる</Button>
      </div>
    </Shell>
  );
}

function TeacherChecker({ src }: { src: Src }) {
  const [data, setData] = useState<Saved>(() => {
    const prev = loadDraft<Saved>(draftKey(src));
    if (prev && prev.video_name === src.videoName) return prev;
    return { ...newStrikeLabels(src.videoName, '', EMPTY_SKEL, src.labeler, 30), windows: {}, kind_detail: 'teacher_demo' };
  });
  const [selWin, setSelWin] = useState<DemoWindow>(DEMO_WINDOWS[0]);
  const [sel, setSel] = useState<StrikeMark | null>(null);
  const [msg, setMsg] = useState('');
  const [storageOk, setStorageOk] = useState(true);
  const player = useRef<PoseVideoHandle>(null);
  const added = useRef<StrikeMark[]>([]);
  const [now, setNow] = useState(0);
  const [allText, setAllText] = useState(false);
  const curLine = useRef<HTMLLIElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  useEffect(() => { setStorageOk(saveDraft(draftKey(src), data)); }, [src, data]);

  // 話している内容を再生に合わせて出すため、いまの時刻を読む
  useEffect(() => {
    const iv = setInterval(() => { const t = player.current?.time(); if (t != null) setNow(t); }, 250);
    return () => clearInterval(iv);
  }, []);
  const lineIdx = TEACHER_TRANSCRIPT.findIndex(([a, b]) => now >= a && now < b + 0.5);
  const lastIdx = lineIdx >= 0 ? lineIdx : TEACHER_TRANSCRIPT.reduce((k, [a], i) => (a <= now ? i : k), -1);
  // 一覧の中だけを動かす（ページ全体は動かさない）
  useEffect(() => {
    const ul = listRef.current, li = curLine.current;
    if (ul && li) ul.scrollTop = li.offsetTop - ul.offsetTop - ul.clientHeight / 3;
  }, [lastIdx]);
  // 一覧に出す行: 全文か、いまの区間の前後
  const lines = TEACHER_TRANSCRIPT.map((l, i) => ({ l, i }))
    .filter(({ l: [a, b] }) => allText || (b >= selWin.start - 8 && a <= selWin.end + 3));

  const windows = data.windows || {};
  const inWin = (m: StrikeMark, win: DemoWindow) => m.t >= win.start - 1 && m.t <= win.end + 1;
  const winMarks = data.marks.filter((m) => inWin(m, selWin));

  const show = (win: DemoWindow) => {
    setSelWin(win);
    setSel(null);
    player.current?.playRange(win.start - 1, win.end + 1);
  };

  // 見た区間は「見た範囲」に入れる（正解として使う範囲）
  const setVerdict = (v: WindowVerdict) => {
    setData((d) => ({
      ...d,
      windows: { ...(d.windows || {}), [selWin.id]: v },
      reviewed: v === 'unsure' ? d.reviewed : mergeSpans([...d.reviewed, [selWin.start - 1, selWin.end + 1]]),
    }));
    const i = DEMO_WINDOWS.findIndex((x) => x.id === selWin.id);
    const next = DEMO_WINDOWS.slice(i + 1).find((x) => !windows[x.id]);
    if (next) show(next);
  };

  const mark = useCallback((side: Side) => {
    const p = player.current;
    if (!p) return;
    p.pause();
    const t = Math.round(p.time() * 1000) / 1000;
    // 案の答えを最初から入れておく（違えば下で直す）
    const m: StrikeMark = { t, frame: Math.round(t * p.fps()), side, ...selWin.expect };
    added.current.push(m);
    setSel(m);
    setData((d) => ({ ...d, video_fps: p.fps(), marks: [...d.marks, m].sort((a, b) => a.t - b.t) }));
    setMsg(`${side === 'L' ? '左' : '右'}の人の打突に印を付けました（${fmtTime(t)}）。案の答えを入れてあります。違えば下で直してください`);
  }, [selWin]);

  const removeMark = (m: StrikeMark) => {
    setData((d) => ({ ...d, marks: d.marks.filter((x) => x !== m) }));
    setSel((x) => (x === m ? null : x));
  };
  const undo = useCallback(() => {
    while (added.current.length && !data.marks.includes(added.current[added.current.length - 1])) added.current.pop();
    const m = added.current.pop();
    if (m) { removeMark(m); setMsg(`取り消しました（${fmtTime(m.t)}）`); }
  }, [data]);

  const setDetail = (field: DetailField, value: string) => {
    if (!sel) return;
    const nm = { ...sel, [field]: sel[field] === value ? undefined : value } as StrikeMark;
    if (!nm[field]) delete nm[field];
    setData((d) => ({ ...d, marks: d.marks.map((x) => (x === sel ? nm : x)) }));
    added.current = added.current.map((x) => (x === sel ? nm : x));
    setSel(nm);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const p = player.current;
      if (!p) return;
      const k = e.key;
      if (k === ' ') p.toggle();
      else if (k === '1') mark('L');
      else if (k === '2') mark('R');
      else if (k === ',') p.step(-1);
      else if (k === '.') p.step(1);
      else if (k === 'j') p.jump(p.time() - 1);
      else if (k === 'l') p.jump(p.time() + 1);
      else if (k === 'r') p.playRange(selWin.start - 1, selWin.end + 1);
      else if (k === 'u') undo();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mark, undo, selWin]);

  const exportFile = () =>
    saveExport(exportName(src.videoName, '師範の実演', src.labeler), { ...data, reviewed: mergeSpans(data.reviewed) }, src.videoName);

  const importFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const raw = JSON.parse(await f.text());
      const d = parseStrikeLabels(JSON.stringify(raw), src.labeler);
      if (stem(d.video_name) !== stem(src.videoName)) { setMsg(`！ 別の動画（${d.video_name}）のファイルです`); return; }
      if (data.marks.length && !window.confirm('いまの印を、読み込んだファイルで置き換えます。よろしいですか？')) return;
      added.current = [];
      setSel(null);
      setData({ ...d, labeler: src.labeler, windows: raw.windows || {}, kind_detail: 'teacher_demo' });
      setMsg(`読み込みました（印 ${d.marks.length} 件）`);
    } catch (e: any) { setMsg(`読み込めませんでした: ${e?.message || e}`); }
  };

  const doneN = DEMO_WINDOWS.filter((x) => windows[x.id]).length;
  const groups = [...new Set(DEMO_WINDOWS.map((x) => x.group))];

  return (
    <Shell>
      <div className="grid lg:grid-cols-[1fr_340px] gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap gap-x-4 text-sm">
            <b>{src.videoName}</b>
            <span>確かめた区間 {doneN} / {DEMO_WINDOWS.length}</span>
            <span>印 {data.marks.length} 件</span>
            <span className="text-muted-foreground">確かめている人: {src.labeler}</span>
          </div>
          <PoseVideo ref={player} src={src.videoUrl} skel={EMPTY_SKEL} marks={data.marks} reviewed={data.reviewed}
            highlight={selWin.start} />
          {/* 師範が話している内容（音声から自動で文字にしたもの） */}
          <div className="min-h-[3.25rem] rounded-lg bg-stone-900 text-white px-3 py-2 text-base leading-snug">
            <span className="text-xs text-stone-400 mr-2 tabular-nums">{fmtTime(now)}</span>
            {lastIdx >= 0 ? TEACHER_TRANSCRIPT[lastIdx][2] : '（話していない）'}
          </div>
          {msg && <p className="text-sm text-orange-600 dark:text-orange-400">{msg}</p>}
          {!storageOk && <p className="text-sm text-red-600">このブラウザに保存できません。こまめに「書き出す」を押してください。</p>}

          {/* いま確かめている区間 */}
          <div className="border rounded-lg p-3 space-y-2">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <span className="font-bold">{selWin.id}　{selWin.title}</span>
              <span className="text-sm tabular-nums">{fmtTime(selWin.start)}〜{fmtTime(selWin.end)}</span>
              {windows[selWin.id] && <span className="text-xs text-green-700">→ {VERDICT_LABEL[windows[selWin.id]]}</span>}
            </div>
            <div className="text-sm">師範の言葉: {selWin.said}</div>
            <div className="text-sm">案の答え: <b>{detailText(selWin.expect)}</b></div>
            <div className="grid grid-cols-2 gap-2">
              <Button className="h-12" style={{ background: '#d08c00' }} onClick={() => mark('L')}>1　左の人が打った</Button>
              <Button className="h-12" style={{ background: '#3a6fe0' }} onClick={() => mark('R')}>2　右の人が打った</Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => player.current?.playRange(selWin.start - 1, selWin.end + 1)}>r　この区間をもう一度</Button>
              <Button variant="outline" size="sm" onClick={() => player.current?.step(-1)}>, 1コマ戻る</Button>
              <Button size="sm" onClick={() => player.current?.toggle()}>space 再生／停止</Button>
              <Button variant="outline" size="sm" onClick={() => player.current?.step(1)}>. 1コマ進む</Button>
              <Button variant="outline" size="sm" onClick={undo}>u 取り消す</Button>
            </div>
            {winMarks.length > 0 && (
              <ul className="text-sm divide-y border rounded">
                {winMarks.map((m, i) => (
                  <li key={i} className={`flex items-center gap-2 px-2 py-1 ${sel === m ? 'bg-muted' : ''}`}>
                    <button className="tabular-nums hover:underline" onClick={() => { player.current?.jump(m.t); setSel(m); }}>{fmtTime(m.t)}</button>
                    <span style={{ color: m.side === 'L' ? '#d08c00' : '#3a6fe0' }}>{m.side === 'L' ? '左' : '右'}</span>
                    <span className="flex-1 text-xs text-muted-foreground">{detailText(m)}</span>
                    <button className="text-xs text-red-600" onClick={() => removeMark(m)}>消す</button>
                  </li>
                ))}
              </ul>
            )}
            <div className="border-t pt-2">
              <div className="text-sm font-semibold mb-1">この区間の答え</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(Object.keys(VERDICT_LABEL) as WindowVerdict[]).map((v) => (
                  <Button key={v} size="sm" variant={windows[selWin.id] === v ? 'default' : 'outline'} onClick={() => setVerdict(v)}>
                    {VERDICT_LABEL[v]}
                  </Button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground mt-1">押すと次の区間へ進みます。「分からない」の区間は正解に使いません。</p>
            </div>
          </div>
          <StrikeDetailPanel sel={sel} timeText={fmtTime} onSet={setDetail} />
        </div>

        <aside className="space-y-3 text-sm">
          <div className="border rounded-lg p-3 space-y-1">
            <div className="font-bold">進め方</div>
            <ol className="list-decimal pl-5 space-y-1">
              <li>右の一覧から区間を押すと、その場面を再生します。</li>
              <li>実演の打突が出たら止め、<b>, .</b> で打った瞬間に合わせて <b>1</b>（左の人）か <b>2</b>（右の人）。</li>
              <li>印には<b>案の答えが最初から入っています</b>。違う所だけ下の欄で直します（部位など）。</li>
              <li>最後に「この区間の答え」を押します。</li>
            </ol>
            <p className="text-xs text-muted-foreground">迷ったら付けない・「分からない」。間違った正解は、正解が無いより害になります。</p>
          </div>
          <div className="border rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold">話している内容</span>
              <button className="text-xs underline text-muted-foreground" onClick={() => setAllText(!allText)}>
                {allText ? 'この区間のまわりだけ' : '全文を出す'}
              </button>
            </div>
            <ul ref={listRef} className="relative max-h-64 overflow-auto text-sm space-y-0.5">
              {lines.map(({ l: [a, , text], i }) => (
                <li key={i} ref={i === lastIdx ? curLine : undefined}>
                  <button onClick={() => player.current?.jump(a)}
                    className={`w-full text-left px-1 rounded ${i === lastIdx ? 'bg-amber-100 dark:bg-amber-900/40' : 'hover:bg-muted'}`}>
                    <span className="tabular-nums text-xs text-muted-foreground mr-1.5">{fmtTime(a)}</span>{text}
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">音声から自動で文字にしたもので、聞き違いがあります（例: 面 →「目」）。行を押すとその時刻へ飛びます。</p>
          </div>
          <div className="border rounded-lg p-3 space-y-2">
            <div className="font-bold">保存</div>
            <Button className="w-full" onClick={exportFile}><Download className="w-4 h-4 mr-1" />書き出す（.json）</Button>
            <label className="block">
              <span className="text-xs text-muted-foreground">別のPCで付けた続きを読み込む</span>
              <span className="mt-1 flex items-center gap-1 text-xs"><Upload className="w-3 h-3" />
                <input type="file" accept=".json" onChange={(e) => importFile(e.target.files?.[0])} />
              </span>
            </label>
          </div>
          <div className="border rounded-lg p-3">
            <div className="font-bold mb-1">正解表の区間</div>
            {groups.map((g) => (
              <div key={g} className="mb-2">
                <div className="text-xs font-semibold text-muted-foreground">{g}</div>
                <ul>
                  {DEMO_WINDOWS.filter((x) => x.group === g).map((x) => {
                    const v = windows[x.id];
                    const n = data.marks.filter((m) => inWin(m, x)).length;
                    return (
                      <li key={x.id}>
                        <button onClick={() => show(x)}
                          className={`w-full flex items-center gap-1.5 px-1 py-0.5 text-left rounded ${selWin.id === x.id ? 'bg-muted' : ''}`}>
                          {v === 'as_draft' || v === 'fixed' ? <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
                            : v ? <AlertTriangle className="w-3.5 h-3.5 text-orange-500" /> : <Circle className="w-3.5 h-3.5 text-stone-300" />}
                          <span className="tabular-nums text-xs w-12">{fmtTime(x.start)}</span>
                          <span className="flex-1">{x.title}</span>
                          {n > 0 && <span className="text-xs text-muted-foreground">印{n}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </Shell>
  );
}
