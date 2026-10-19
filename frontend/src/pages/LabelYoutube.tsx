// YouTube の動画で打突の印付け（/label/youtube）。ログイン不要。
// 動画ファイルも骨格も要らない。YouTube のアドレスだけで、打った秒数・左右・技・分類・好機・残心を付ける。
// 書き出す形は打突の印付け（/label/strikes）と同じ（video_name は yt_<動画ID>）。
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Upload, Copy, ExternalLink, Youtube } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Shell } from '@/pages/LabelStrikes';
import StrikeDetailPanel from '@/components/labeling/StrikeDetailPanel';
import { loadYouTubeApi } from '@/components/labeling/YoutubeVideo';
import {
  newStrikeLabels, parseStrikeLabels, loadDraft, saveDraft, downloadJson, mergeSpans, spansTotal,
  safeName, detailSummary, loadLabelerName, saveLabelerName, POSE_FPS,
  type StrikeLabels, type StrikeMark, type Side, type Span, type DetailField, saveExport, exportName
} from '@/lib/labeling';

const STEP = 1 / 30;   // 1コマ（YouTube はほぼ 30コマ/秒）

export function youtubeId(url: string): string | null {
  const s = url.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}

/** 1:23.40 のような書き方（YouTube の秒数に合わせる） */
export const ytTime = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
};
const ytLink = (id: string, t: number) => `https://www.youtube.com/watch?v=${id}&t=${Math.floor(t)}s`;

type Src = { id: string; url: string; labeler: string };
const draftKey = (s: Src) => `yt-strikes:${s.id}:${s.labeler}`;

export default function LabelYoutube() {
  const [src, setSrc] = useState<Src | null>(null);
  const [url, setUrl] = useState('');
  const [labeler, setLabeler] = useState(loadLabelerName());
  const id = youtubeId(url);

  const start = () => {
    if (!id || !labeler.trim()) return;
    saveLabelerName(labeler.trim());
    setSrc({ id, url: url.trim(), labeler: labeler.trim() });
  };

  if (src) return <YoutubeLabeler src={src} />;

  return (
    <Shell>
      <div className="max-w-xl space-y-4">
        <h1 className="text-xl font-bold flex items-center gap-2"><Youtube className="w-6 h-6 text-red-600" />YouTube の動画で打突の印付け</h1>
        <p className="text-sm text-muted-foreground">
          動画ファイルを受け取らなくても、YouTube のアドレスだけで印を付けられます。
          打った瞬間の<b>秒数（YouTube の時間）</b>と、左右・技・分類・好機・残心を記録します。
        </p>
        <label className="block">
          <span className="text-sm font-semibold">あなたの名前（チェックのときに、誰の印か分かるようにするため）</span>
          <input className="mt-1 w-full border rounded-md px-3 py-2 bg-background" value={labeler}
            onChange={(e) => setLabeler(e.target.value)} placeholder="例: 佐藤 花子" />
        </label>
        <label className="block">
          <span className="text-sm font-semibold">YouTube のアドレス</span>
          <input className="mt-1 w-full border rounded-md px-3 py-2 bg-background" value={url}
            onChange={(e) => setUrl(e.target.value)} placeholder="例: https://www.youtube.com/watch?v=xxxxxxxxxxx" />
          {url && !id && <span className="text-xs text-red-600">YouTube の動画のアドレスではないようです</span>}
        </label>
        <Button className="w-full" disabled={!id || !labeler.trim()} onClick={start}>はじめる</Button>
      </div>
    </Shell>
  );
}

function YoutubeLabeler({ src }: { src: Src }) {
  const [data, setData] = useState<StrikeLabels>(() => {
    const prev = loadDraft<StrikeLabels>(draftKey(src));
    if (prev) return prev;
    const d = newStrikeLabels(`yt_${src.id}`, '', { frames: [], pose_fps: POSE_FPS }, src.labeler, 30);
    return { ...d, video: src.url, frames_file: '', source: 'youtube', youtube_id: src.id } as StrikeLabels;
  });
  const [msg, setMsg] = useState(data.marks.length ? `前回の続きです（印 ${data.marks.length} 件）` : '');
  const [storageOk, setStorageOk] = useState(true);
  const [now, setNow] = useState(0);
  const [dur, setDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState<StrikeMark | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const yt = useRef<any>(null);
  const added = useRef<StrikeMark[]>([]);
  const last = useRef<number | null>(null);

  useEffect(() => { setStorageOk(saveDraft(draftKey(src), data)); }, [src, data]);

  // 再生部品を作る
  useEffect(() => {
    let dead = false;
    loadYouTubeApi().then((YT) => {
      if (dead || !host.current) return;
      yt.current = new YT.Player(host.current, {
        videoId: src.id,
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1 },
        events: {
          onReady: (e: any) => setDur(e.target.getDuration() || 0),
          onStateChange: (e: any) => setPlaying(e.data === 1),
        },
      });
    });
    return () => { dead = true; try { yt.current?.destroy(); } catch { /* 片づけだけ */ } };
  }, [src.id]);

  // いまの時刻を読み、再生中に通った所を「見た範囲」に足す（飛ばした所は入れない）
  useEffect(() => {
    const iv = setInterval(() => {
      const p = yt.current;
      if (!p?.getCurrentTime) return;
      const t = p.getCurrentTime() || 0;
      setNow(t);
      if (!dur && p.getDuration) setDur(p.getDuration() || 0);
      const isPlaying = p.getPlayerState?.() === 1;
      if (isPlaying && last.current != null && t > last.current && t - last.current < 1.5) {
        const span: Span = [last.current, t];
        setData((d) => ({ ...d, reviewed: mergeSpans([...d.reviewed, span]) }));
      }
      last.current = isPlaying ? t : null;
    }, 250);
    return () => clearInterval(iv);
  }, [dur]);

  const time = () => yt.current?.getCurrentTime?.() || 0;
  const seek = (t: number) => { yt.current?.seekTo(Math.max(0, t), true); last.current = null; setNow(Math.max(0, t)); };
  const toggle = () => { const p = yt.current; if (!p) return; p.getPlayerState() === 1 ? p.pauseVideo() : p.playVideo(); };
  const step = (dir: number) => { yt.current?.pauseVideo(); seek(time() + dir * STEP); };

  const mark = useCallback((side: Side) => {
    const p = yt.current;
    if (!p) return;
    p.pauseVideo();
    const t = Math.round(time() * 1000) / 1000;
    const m: StrikeMark = { t, frame: Math.round(t * 30), side };
    added.current.push(m);
    setSel(m);
    setData((d) => ({ ...d, marks: [...d.marks, m].sort((a, b) => a.t - b.t) }));
    setMsg(`${side === 'L' ? '左' : '右'}の選手の打突に印を付けました（${ytTime(t)}）。下で技・分類・好機・残心を選べます`);
  }, []);

  const removeMark = (m: StrikeMark) => {
    setData((d) => ({ ...d, marks: d.marks.filter((x) => x !== m) }));
    setSel((x) => (x === m ? null : x));
  };
  const undo = useCallback(() => {
    while (added.current.length && !data.marks.includes(added.current[added.current.length - 1])) added.current.pop();
    const m = added.current.pop();
    if (!m) { setMsg('このたび付けた印はもうありません'); return; }
    removeMark(m);
    setMsg(`取り消しました（${m.side === 'L' ? '左' : '右'} ${ytTime(m.t)}）`);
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
      const k = e.key;
      if (k === ' ') toggle();
      else if (k === '1') mark('L');
      else if (k === '2') mark('R');
      else if (k === ',') step(-1);
      else if (k === '.') step(1);
      else if (k === 'j') seek(time() - 1);
      else if (k === 'l') seek(time() + 1);
      else if (k === 'J') seek(time() - 5);
      else if (k === 'L') seek(time() + 5);
      else if (k === 'u') undo();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const exportFile = () =>
    saveExport(`yt_${src.id}__${safeName(src.labeler)}.json`, { ...data, reviewed: mergeSpans(data.reviewed) }, `yt_${src.id}`);

  // 人が読める一覧（そのまま貼り付けられる）
  const textList = () => data.marks.map((m) =>
    `${ytTime(m.t)}  ${m.side === 'L' ? '左' : '右'}  ${detailSummary(m) || '（中身なし）'}  ${ytLink(src.id, m.t)}`).join('\n');
  const copyText = async () => {
    try { await navigator.clipboard.writeText(`${src.url}\n付けた人: ${src.labeler}\n${textList()}`); setMsg('一覧をコピーしました'); }
    catch { setMsg('コピーできませんでした'); }
  };

  const importFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const d = parseStrikeLabels(await f.text(), src.labeler);
      if (d.video_name !== `yt_${src.id}`) { setMsg(`！ この印は別の動画（${d.video_name}）のものです。読み込みませんでした`); return; }
      if (data.marks.length && !window.confirm('いまの印を、読み込んだファイルの印で置き換えます。よろしいですか？')) return;
      added.current = [];
      setSel(null);
      setData({ ...d, labeler: src.labeler });
      setMsg(`読み込みました（印 ${d.marks.length} 件）`);
    } catch (e: any) {
      setMsg(`読み込めませんでした: ${e?.message || e}`);
    }
  };

  const nL = data.marks.filter((m) => m.side === 'L').length;
  const seen = spansTotal(data.reviewed);

  return (
    <Shell>
      <div className="grid lg:grid-cols-[1fr_320px] gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap gap-x-4 text-sm">
            <a className="font-bold inline-flex items-center gap-1 hover:underline" href={src.url} target="_blank" rel="noreferrer">
              <Youtube className="w-4 h-4 text-red-600" />{src.id}
            </a>
            <span>左 <b style={{ color: '#d08c00' }}>{nL}</b> 本 / 右 <b style={{ color: '#3a6fe0' }}>{data.marks.length - nL}</b> 本</span>
            <span>見た範囲 {seen.toFixed(0)}秒（{dur ? Math.round((seen / dur) * 100) : 0}%）</span>
            <span className="text-muted-foreground">付けている人: {src.labeler}</span>
          </div>
          <div className="aspect-video bg-black rounded-lg overflow-hidden">
            <div ref={host} className="w-full h-full" />
          </div>
          {/* 印の位置と見た範囲。押すとその場面へ */}
          <div className="relative h-6 bg-muted rounded cursor-pointer"
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); if (dur) seek(((e.clientX - r.left) / r.width) * dur); }}>
            {dur > 0 && data.reviewed.map(([a, b], i) => (
              <div key={i} className="absolute top-0 bottom-0 bg-green-500/25" style={{ left: `${(a / dur) * 100}%`, width: `${((b - a) / dur) * 100}%` }} />
            ))}
            {dur > 0 && data.marks.map((m, i) => (
              <div key={i} className="absolute top-0 bottom-0 w-0.5" style={{ left: `${(m.t / dur) * 100}%`, background: m.side === 'L' ? '#d08c00' : '#3a6fe0' }} />
            ))}
            {dur > 0 && <div className="absolute -top-1 -bottom-1 w-0.5 bg-red-600" style={{ left: `${(now / dur) * 100}%` }} />}
          </div>
          <div className="text-xs text-muted-foreground tabular-nums">
            {ytTime(now)} / {ytTime(dur)}　{playing ? '再生中' : '停止中'}（緑＝見た範囲。飛ばした所は入りません）
          </div>
          {msg && <p className="text-sm text-orange-600 dark:text-orange-400">{msg}</p>}
          {!storageOk && <p className="text-sm text-red-600">このブラウザに保存できません（シークレットウィンドウ等）。こまめに「書き出す」を押してください。</p>}
          <div className="grid grid-cols-2 gap-2">
            <Button className="h-14 text-base" style={{ background: '#d08c00' }} onClick={() => mark('L')}>1　左の選手が打突した</Button>
            <Button className="h-14 text-base" style={{ background: '#3a6fe0' }} onClick={() => mark('R')}>2　右の選手が打突した</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => seek(time() - 5)}>J ‹‹ 5秒</Button>
            <Button variant="outline" onClick={() => seek(time() - 1)}>j ‹ 1秒</Button>
            <Button variant="outline" onClick={() => step(-1)}>, 1コマ戻る</Button>
            <Button onClick={toggle}>space 再生／停止</Button>
            <Button variant="outline" onClick={() => step(1)}>. 1コマ進む</Button>
            <Button variant="outline" onClick={() => seek(time() + 1)}>l 1秒 ›</Button>
            <Button variant="outline" onClick={() => seek(time() + 5)}>L 5秒 ››</Button>
            <Button variant="outline" onClick={undo}>u 取り消す</Button>
          </div>
          <StrikeDetailPanel sel={sel} timeText={ytTime} onSet={setDetail} />
          <p className="text-xs text-muted-foreground">
            キーが効かないときは、動画の外（白い所）を一度クリックしてください（動画の中を押すと、キーが YouTube 側に取られます）。
          </p>
        </div>

        <aside className="space-y-3 text-sm">
          <div className="border rounded-lg p-3 space-y-1">
            <div className="font-bold">付け方</div>
            <ul className="list-disc pl-5 space-y-1">
              <li>押すのは<b>画面の左右</b>です。</li>
              <li>止めてから <b>, .</b> で打った瞬間に合わせて押すと正確です。</li>
              <li>有効打突かどうかは関係ありません。<b>打ちにいった振り</b>は全部付けます。</li>
              <li><b>迷ったら付けない。</b>中身も、分かる所だけ選びます。</li>
              <li>最後まで再生して見てください。飛ばした所は「見た範囲」に入りません。</li>
            </ul>
          </div>
          <div className="border rounded-lg p-3 space-y-2">
            <div className="font-bold">保存</div>
            <p className="text-xs text-muted-foreground">付けるたびにこのブラウザに保存しています。終わったら書き出して、まとめ役に送ってください。</p>
            <Button className="w-full" onClick={exportFile}><Download className="w-4 h-4 mr-1" />書き出す（.json）</Button>
            <Button variant="outline" className="w-full" onClick={copyText}><Copy className="w-4 h-4 mr-1" />一覧を文字でコピー（秒数つき）</Button>
            <label className="block">
              <span className="text-xs text-muted-foreground">別のPCで付けた続きを読み込む</span>
              <span className="mt-1 flex items-center gap-1 text-xs"><Upload className="w-3 h-3" />
                <input type="file" accept=".json" onChange={(e) => importFile(e.target.files?.[0])} />
              </span>
            </label>
          </div>
          <div className="border rounded-lg p-3">
            <div className="font-bold mb-1">付けた印（{data.marks.length}）</div>
            <ul className="max-h-80 overflow-auto divide-y">
              {data.marks.map((m, i) => (
                <li key={`${m.t}-${m.side}-${i}`} className={`py-1 px-1 ${sel === m ? 'bg-muted rounded' : ''}`}>
                  <div className="flex items-center justify-between gap-2">
                    <button className="tabular-nums underline-offset-2 hover:underline" onClick={() => { seek(m.t); setSel(m); }}>{ytTime(m.t)}</button>
                    <span style={{ color: m.side === 'L' ? '#d08c00' : '#3a6fe0' }}>{m.side === 'L' ? '左' : '右'}</span>
                    <a href={ytLink(src.id, m.t)} target="_blank" rel="noreferrer" title="YouTube でこの秒数から開く" className="text-muted-foreground hover:text-foreground">
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button className="text-xs text-red-600" onClick={() => removeMark(m)}>消す</button>
                  </div>
                  {detailSummary(m) && <div className="text-xs text-muted-foreground">{detailSummary(m)}</div>}
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </Shell>
  );
}
