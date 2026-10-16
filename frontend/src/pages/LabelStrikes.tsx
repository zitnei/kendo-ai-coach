// 打突の印付け（/label/strikes）。backend/tools/label_strikes.py のブラウザ版。
//
// 印は「画面の左の選手／右の選手」で付けていただく。追跡の番号（P1/P2）は
// 12〜25%のコマで別人に飛ぶため、番号で付けると正解データ自体が壊れる。
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import LabelSetup, { type LabelSource } from '@/components/labeling/LabelSetup';
import PoseVideo, { type PoseVideoHandle } from '@/components/labeling/PoseVideo';
import {
  newStrikeLabels, parseStrikeLabels, loadDraft, saveDraft, downloadJson, mergeSpans, spansTotal,
  stem, safeName, DETAIL_FIELDS, detailSummary, type StrikeLabels, type StrikeMark, type Side, type Span, type DetailField,
} from '@/lib/labeling';

const draftKey = (s: LabelSource) => `strikes:${s.videoName}:${s.labeler}`;

export default function LabelStrikes() {
  const [src, setSrc] = useState<LabelSource | null>(null);
  const [data, setData] = useState<StrikeLabels | null>(null);
  const [msg, setMsg] = useState('');
  const [storageOk, setStorageOk] = useState(true);
  const [dur, setDur] = useState(0);
  const player = useRef<PoseVideoHandle>(null);
  const seenBuf = useRef<Span[]>([]);
  const added = useRef<StrikeMark[]>([]);     // このセッションで付けた順（取り消し用）
  const [sel, setSel] = useState<StrikeMark | null>(null);   // 中身（技・分類・好機・残心）を付ける印

  const start = (s: LabelSource) => {
    const prev = loadDraft<StrikeLabels>(draftKey(s));
    setData(prev && prev.video_name === s.videoName ? prev : newStrikeLabels(s.videoName, s.skelName, s.skel, s.labeler, 30));
    if (prev) setMsg(`前回の続きです（印 ${prev.marks.length} 件）`);
    setSrc(s);
  };

  // 変わるたびにこのブラウザへ保存する。途中で閉じても手作業は消えない
  useEffect(() => {
    if (src && data) setStorageOk(saveDraft(draftKey(src), data));
  }, [src, data]);

  // 見た範囲は毎フレーム届くので、まとめて反映する
  useEffect(() => {
    const id = setInterval(() => {
      if (!seenBuf.current.length) return;
      const spans = seenBuf.current;
      seenBuf.current = [];
      setData((d) => (d ? { ...d, reviewed: mergeSpans([...d.reviewed, ...spans]) } : d));
    }, 700);
    return () => clearInterval(id);
  }, []);

  const mark = useCallback((side: Side) => {
    const p = player.current;
    if (!p || !data) return;
    p.pause();
    const t = Math.round(p.time() * 1000) / 1000;
    const m: StrikeMark = { t, frame: Math.round(t * p.fps()), side };
    added.current.push(m);
    setSel(m);
    setData((d) => (d ? { ...d, video_fps: p.fps(), marks: [...d.marks, m].sort((a, b) => a.t - b.t) } : d));
    setMsg(`${side === 'L' ? '左' : '右'}の選手の打突に印を付けました（${t.toFixed(2)}秒）。間違えたら u で取り消せます`);
  }, [data]);

  const removeMark = (m: StrikeMark) => {
    setData((d) => (d ? { ...d, marks: d.marks.filter((x) => x !== m) } : d));
    setSel((x) => (x === m ? null : x));
  };

  // 選んだ印の中身を1つ変える。同じものをもう一度押すと「答えていない」に戻す
  const setDetail = (field: DetailField, value: string) => {
    if (!sel) return;
    const nm: StrikeMark = { ...sel, [field]: sel[field] === value ? undefined : value } as StrikeMark;
    if (!nm[field]) delete nm[field];
    setData((d) => (d ? { ...d, marks: d.marks.map((x) => (x === sel ? nm : x)) } : d));
    added.current = added.current.map((x) => (x === sel ? nm : x));
    setSel(nm);
  };

  const undo = useCallback(() => {
    if (!data) return;
    // 「時刻順で最後」ではなく「付けた順で最後」を取り消す。
    // 前に戻って付け足すことがあるので、この2つは一致しない
    while (added.current.length && !data.marks.includes(added.current[added.current.length - 1])) {
      added.current.pop();
    }
    const m = added.current.pop();
    if (!m) { setMsg('このたび付けた印はもうありません'); return; }
    removeMark(m);
    setMsg(`取り消しました（${m.side === 'L' ? '左' : '右'} ${m.t.toFixed(2)}秒）`);
  }, [data]);

  const removeNear = useCallback(() => {
    if (!data?.marks.length) return;
    const t = player.current?.time() ?? 0;
    const m = data.marks.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    if (Math.abs(m.t - t) >= 1) { setMsg('この近くに印はありません'); return; }
    removeMark(m);
    setMsg(`消しました（${m.side === 'L' ? '左' : '右'} ${m.t.toFixed(2)}秒）`);
  }, [data]);

  useEffect(() => {
    if (!src) return;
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
      else if (k === 'J') p.jump(p.time() - 5);
      else if (k === 'L') p.jump(p.time() + 5);
      else if (k === 'u') undo();
      else if (k === 'x') removeNear();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [src, mark, undo, removeNear]);

  const importFile = async (f: File | undefined) => {
    if (!f || !src) return;
    try {
      const d = parseStrikeLabels(await f.text(), src.labeler);
      if (stem(d.video_name) !== stem(src.videoName)) {
        setMsg(`！ この印は別の動画（${d.video_name}）のものです。読み込みませんでした`);
        return;
      }
      if (data?.marks.length && !window.confirm('いまの印を、読み込んだファイルの印で置き換えます。よろしいですか？')) return;
      added.current = [];
      setSel(null);
      setData({ ...d, labeler: src.labeler, frames_file: src.skelName });
      setMsg(`読み込みました（印 ${d.marks.length} 件）`);
    } catch (e) {
      setMsg(`読み込めませんでした: ${e?.message || e}`);
    }
  };

  const exportFile = () => {
    if (!src || !data) return;
    downloadJson(`${stem(src.videoName)}__${safeName(src.labeler)}.json`, { ...data, reviewed: mergeSpans(data.reviewed) });
  };

  if (!src || !data) {
    return (
      <Shell>
        <LabelSetup title="打突の印付け" onReady={start} />
      </Shell>
    );
  }

  const nL = data.marks.filter((m) => m.side === 'L').length;
  const nR = data.marks.length - nL;
  const seen = spansTotal(data.reviewed);
  const p = () => player.current;

  return (
    <Shell>
      <div className="grid lg:grid-cols-[1fr_300px] gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap gap-x-4 text-sm">
            <b>{src.videoName}</b>
            <span>左 <b style={{ color: '#d08c00' }}>{nL}</b> 本 / 右 <b style={{ color: '#3a6fe0' }}>{nR}</b> 本</span>
            <span>見た範囲 {seen.toFixed(0)}秒（{dur ? Math.round((seen / dur) * 100) : 0}%）</span>
            <span className="text-muted-foreground">付けている人: {src.labeler}</span>
          </div>
          <PoseVideo
            ref={player} src={src.videoUrl} skel={src.skel} marks={data.marks} reviewed={data.reviewed}
            onSeen={(s) => seenBuf.current.push(s)} onReady={({ duration }) => setDur(duration)}
          />
          {msg && <p className="text-sm text-orange-600 dark:text-orange-400">{msg}</p>}
          {!storageOk && (
            <p className="text-sm text-red-600">このブラウザに保存できません（シークレットウィンドウ等）。こまめに「書き出す」を押してください。</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button className="h-14 text-base" style={{ background: '#d08c00' }} onClick={() => mark('L')}>
              1　左の選手が打突した
            </Button>
            <Button className="h-14 text-base" style={{ background: '#3a6fe0' }} onClick={() => mark('R')}>
              2　右の選手が打突した
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => p()?.jump(p()!.time() - 5)}>J ‹‹ 5秒</Button>
            <Button variant="outline" onClick={() => p()?.jump(p()!.time() - 1)}>j ‹ 1秒</Button>
            <Button variant="outline" onClick={() => p()?.step(-1)}>, 1コマ戻る</Button>
            <Button onClick={() => p()?.toggle()}>space 再生／停止</Button>
            <Button variant="outline" onClick={() => p()?.step(1)}>. 1コマ進む</Button>
            <Button variant="outline" onClick={() => p()?.jump(p()!.time() + 1)}>l 1秒 ›</Button>
            <Button variant="outline" onClick={() => p()?.jump(p()!.time() + 5)}>L 5秒 ››</Button>
            <Button variant="outline" onClick={undo}>u 取り消す</Button>
            <Button variant="outline" onClick={removeNear}>x 近くの印を消す</Button>
          </div>

          {/* 打突の中身。分かる人だけ・分かる所だけ。迷ったら空のままか「分からない」 */}
          <div className="border rounded-lg p-3 space-y-2">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <span className="font-bold">打突の中身（分かる所だけ）</span>
              {sel ? (
                <span className="text-sm">
                  <span className="tabular-nums">{sel.t.toFixed(2)}秒</span>
                  <span className="ml-1" style={{ color: sel.side === 'L' ? '#d08c00' : '#3a6fe0' }}>{sel.side === 'L' ? '左' : '右'}の選手</span>
                </span>
              ) : (
                <span className="text-sm text-muted-foreground">印を付けるか、右の一覧で印を選ぶと、ここで中身を付けられます</span>
              )}
            </div>
            {sel && DETAIL_FIELDS.map((f) => (
              <div key={f.key} className="flex flex-wrap items-center gap-1.5">
                <span className="w-12 text-sm font-semibold">{f.title}</span>
                {f.options.map(([k, text]) => (
                  <Button key={k} size="sm" variant={sel[f.key] === k ? 'default' : 'outline'}
                    className={`h-8 ${k === 'unsure' ? 'text-muted-foreground' : ''}`} onClick={() => setDetail(f.key, k)}>
                    {text}
                  </Button>
                ))}
              </div>
            ))}
            {sel && (
              <p className="text-xs text-muted-foreground">
                選んだものをもう一度押すと取り消せます。<b>迷ったら選ばない</b>（空のままは「答えていない」として扱い、採点に使いません）。
              </p>
            )}
          </div>
        </div>

        <aside className="space-y-3 text-sm">
          <div className="border rounded-lg p-3 space-y-1">
            <div className="font-bold">付け方</div>
            <ul className="list-disc pl-5 space-y-1">
              <li>押すのは<b>画面の左右</b>です。骨格の色（緑・シアン）は気にしないでください。</li>
              <li>止めてから <b>, .</b> で打った瞬間のコマに合わせて押すと正確です。</li>
              <li><b>迷ったら付けない。</b>間違った印は、印が無いことより害になります。</li>
              <li>P1・P2 の線が観客や審判に乗っている場面は、印を付けずに通り過ぎてください。</li>
              <li>飛ばした所は「見た範囲」に入りません。最後まで再生かコマ送りで見てください。</li>
            </ul>
          </div>
          <div className="border rounded-lg p-3 space-y-2">
            <div className="font-bold">保存</div>
            <p className="text-xs text-muted-foreground">付けるたびにこのブラウザに保存しています。終わったら書き出して、まとめ役に送ってください。</p>
            <Button className="w-full" onClick={exportFile}><Download className="w-4 h-4 mr-1" />書き出す（.json）</Button>
            <label className="block">
              <span className="text-xs text-muted-foreground">別のPCで付けた続きを読み込む</span>
              <span className="mt-1 flex items-center gap-1 text-xs"><Upload className="w-3 h-3" />
                <input type="file" accept=".json" onChange={(e) => importFile(e.target.files?.[0])} />
              </span>
            </label>
          </div>
          <div className="border rounded-lg p-3">
            <div className="font-bold mb-1">付けた印（{data.marks.length}）</div>
            <ul className="max-h-72 overflow-auto divide-y">
              {data.marks.map((m, i) => (
                <li key={`${m.t}-${m.side}-${i}`} className={`py-1 px-1 ${sel === m ? 'bg-muted rounded' : ''}`}>
                  <div className="flex items-center justify-between">
                    <button className="tabular-nums underline-offset-2 hover:underline" onClick={() => { p()?.jump(m.t); setSel(m); }}>
                      {m.t.toFixed(2)}秒
                    </button>
                    <span style={{ color: m.side === 'L' ? '#d08c00' : '#3a6fe0' }}>{m.side === 'L' ? '左' : '右'}</span>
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

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-6xl mx-auto px-4 py-4 space-y-4">
        <Link to="/label" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
          <ArrowLeft className="w-4 h-4" />印付けのトップへ
        </Link>
        {children}
      </div>
    </div>
  );
}
