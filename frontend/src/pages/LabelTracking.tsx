// 骨格が「正しい人物」に乗っているかの判定（/label/tracking）。
// backend/tools/label_tracking.py のブラウザ版。80コマで5分ほど。
//
// 手前の試合で向かい合っている2人だけが対象。奥の試合の選手・審判・観客に
// 線が乗っていたら「違う」。
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import LabelSetup, { type LabelSource } from '@/components/labeling/LabelSetup';
import { Shell } from '@/pages/LabelStrikes';
import TrackFrame from '@/components/labeling/TrackFrame';
import LabelSubmitAction from '@/components/labeling/LabelSubmitAction';
import {
  buildWorklist, newTrackLabels, parseTrackLabels, loadDraft, saveDraft, downloadJson, stem, safeName,
  trackingReport, CAUSES, VERDICT_TEXT, type TrackLabels, type TrackVerdict, type TrackCause, type TrackItem, saveExport, exportName
} from '@/lib/labeling';

const N_DEFAULT = 80;
const draftKey = (s: LabelSource) => `tracking:${s.videoName}:${s.labeler}`;
const VERDICT_KEYS: Record<string, TrackVerdict> = { 1: 'both_ok', 2: 'p1_ng', 3: 'p2_ng', 4: 'both_ng', 5: 'swapped', 0: 'unsure' };

type Asking = { verdict: TrackVerdict; who: 'p1' | 'p2'; cause: TrackItem['cause'] };

export default function LabelTracking() {
  const [src, setSrc] = useState<LabelSource | null>(null);
  const [data, setData] = useState<TrackLabels | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [storageOk, setStorageOk] = useState(true);
  const [msg, setMsg] = useState('');
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const order = useRef<string[]>([]);      // 判定した順（1つ前に戻る用）

  const work = useMemo(() => (src && data ? buildWorklist(src.skel.frames, data.n) : []), [src, data?.n]);
  const idx = data ? work.findIndex(([fi]) => !(String(fi) in data.items)) : -1;
  const cur = idx >= 0 ? work[idx] : null;

  const start = (s: LabelSource) => {
    const prev = loadDraft<TrackLabels>(draftKey(s));
    setData(prev && prev.video_name === s.videoName ? { ...prev, manifest: prev.manifest || s.manifest } : { ...newTrackLabels(s.videoName, s.skelName, s.skel, s.labeler, N_DEFAULT), manifest: s.manifest });
    setSrc(s);
  };

  useEffect(() => {
    if (src && data) setStorageOk(saveDraft(draftKey(src), data));
  }, [src, data]);

  const record = useCallback((verdict: TrackVerdict, cause: TrackItem['cause']) => {
    if (!cur || !src) return;
    const [fi, group] = cur;
    const poses = src.skel.frames[fi]?.poses || [];
    const item: TrackItem = {
      t: Math.round((fi / src.skel.pose_fps) * 100) / 100, group, verdict, cause,
      p1_present: !!poses[0], p2_present: !!poses[1],
    };
    order.current.push(String(fi));
    setData((d) => (d ? { ...d, items: { ...d.items, [String(fi)]: item } } : d));
    setAsking(null);
    setMsg('');
  }, [cur, src]);

  const choose = useCallback((verdict: TrackVerdict) => {
    if (verdict === 'p1_ng' || verdict === 'both_ng') setAsking({ verdict, who: 'p1', cause: {} });
    else if (verdict === 'p2_ng') setAsking({ verdict, who: 'p2', cause: {} });
    else record(verdict, {});
  }, [record]);

  const chooseCause = useCallback((c: TrackCause) => {
    if (!asking) return;
    const cause = { ...asking.cause, [asking.who]: c };
    if (asking.who === 'p1' && asking.verdict === 'both_ng') setAsking({ ...asking, who: 'p2', cause });
    else record(asking.verdict, cause);
  }, [asking, record]);

  const back = useCallback(() => {
    if (asking) { setAsking(null); return; }       // 押し間違いを取り消して、このコマを押し直す
    if (!data) return;
    let key = order.current.pop();
    while (key && !(key in data.items)) key = order.current.pop();
    if (!key) {
      // 前回の続きなら、判定済みの中で今より前の最後のコマに戻る
      const done = work.map(([fi]) => String(fi)).filter((k) => k in data.items);
      key = done[done.length - 1];
    }
    if (!key) return;
    const k = key;
    setData((d) => {
      if (!d) return d;
      const items = { ...d.items };
      delete items[k];
      return { ...d, items };
    });
    setMsg('1つ前のコマに戻りました');
  }, [asking, data, work]);

  useEffect(() => {
    if (!src) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'b' || e.key === 'Escape') { back(); e.preventDefault(); return; }
      if (asking) {
        if (e.key === '0') chooseCause(null);
        else {
          const n = Number(e.key);
          if (n >= 1 && n <= CAUSES.length) chooseCause(CAUSES[n - 1][0]);
          else return;
        }
        e.preventDefault();
        return;
      }
      if (cur && e.key in VERDICT_KEYS) { choose(VERDICT_KEYS[e.key]); e.preventDefault(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [src, asking, cur, back, choose, chooseCause]);

  const importFile = async (f: File | undefined) => {
    if (!f || !src) return;
    try {
      const d = parseTrackLabels(await f.text(), src.labeler);
      if (stem(d.video_name) !== stem(src.videoName)) {
        setMsg(`！ この判定は別の動画（${d.video_name}）のものです。読み込みませんでした`);
        return;
      }
      if (Object.keys(data?.items || {}).length && !window.confirm('いまの判定を、読み込んだファイルで置き換えます。よろしいですか？')) return;
      order.current = [];
      setData({ ...d, labeler: src.labeler, frames_file: src.skelName, n: d.n || N_DEFAULT });
      setMsg(`読み込みました（${Object.keys(d.items).length} コマ）`);
    } catch (e) {
      setMsg(`読み込めませんでした: ${e?.message || e}`);
    }
  };

  if (!src || !data) {
    return <Shell><LabelSetup title="骨格が正しい人に乗っているかの判定" onReady={start} /></Shell>;
  }

  const done = Object.keys(data.items).length;
  const rep = trackingReport(Object.values(data.items));

  return (
    <Shell>
      {/* コマを取り出すための動画（画面には出さない） */}
      <video ref={setVideoEl} src={src.videoUrl} muted playsInline preload="auto" className="hidden" />
      <div className="grid lg:grid-cols-[1fr_300px] gap-4">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-x-4 text-sm">
            <b>{src.videoName}</b>
            <span>{Math.min(done + 1, work.length)} / {work.length} コマ目</span>
            {cur && <span>{(cur[0] / src.skel.pose_fps).toFixed(1)}秒</span>}
            {cur?.[1] === 'flagged' && <span className="text-orange-600">自動判定が「乗り換えた」と見たコマ</span>}
            <span className="text-muted-foreground">付けている人: {src.labeler}</span>
          </div>

          {cur ? (
            <div className="relative max-w-[1100px]">
              <TrackFrame video={videoEl} skel={src.skel} frameIndex={cur[0]} />
              {asking && (
                <div className="absolute inset-0 bg-black/70 text-white p-6 space-y-2 rounded-md">
                  <div className="text-lg font-bold text-orange-300">
                    {asking.who === 'p1' ? 'P1（緑）' : 'P2（シアン）'} は何に乗っていますか？
                  </div>
                  {CAUSES.map(([k, text], i) => (
                    <Button key={k} variant="secondary" className="w-full justify-start" onClick={() => chooseCause(k)}>
                      {i + 1}　{text}
                    </Button>
                  ))}
                  <Button variant="secondary" className="w-full justify-start" onClick={() => chooseCause(null)}>0　分からない</Button>
                  <Button variant="ghost" className="w-full justify-start text-orange-300" onClick={back}>b　このコマを押し直す</Button>
                </div>
              )}
            </div>
          ) : (
            <div className="border rounded-lg p-6 space-y-2">
              <div className="text-lg font-bold">全部終わりました。おつかれさまでした。</div>
              <p className="text-sm">「書き出す」を押して、できたファイルをまとめ役に送ってください。</p>
            </div>
          )}

          {cur && !asking && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(['1', '2', '3', '4', '5', '0'] as const).map((k) => (
                <Button key={k} variant={k === '1' ? 'default' : 'outline'} className="h-12" onClick={() => choose(VERDICT_KEYS[k])}>
                  {k}　{VERDICT_TEXT[VERDICT_KEYS[k]]}
                </Button>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={back}>b　1つ前に戻る</Button>
          </div>
          {msg && <p className="text-sm text-orange-600 dark:text-orange-400">{msg}</p>}
          {!storageOk && (
            <p className="text-sm text-red-600">このブラウザに保存できません（シークレットウィンドウ等）。こまめに「書き出す」を押してください。</p>
          )}
        </div>

        <aside className="space-y-3 text-sm">
          <div className="border rounded-lg p-3 space-y-1">
            <div className="font-bold">見るところ</div>
            <ul className="list-disc pl-5 space-y-1">
              <li><b>手前の試合で向かい合って打ち合っている2人</b>の体に、線が沿っているか。</li>
              <li>奥の試合の選手・審判・観客に乗っていたら「違う」です。</li>
              <li>線が出ていないのに選手が写っているときも「違う」→「骨格が出ていない」。</li>
              <li><b>選手が画面に写っていない</b>（片方・両方）ときは、その選手を「違う」にして「その選手が画面に写っていない」を選びます。線が別の人に乗っていたら、乗っている相手（観客など）を選びます。</li>
              <li><b>2人とも試合の選手に乗っているが、P1とP2が前のコマと逆の人に入れ替わっている</b>ときは「5 入れ替わっている」。前のコマは b で戻って見られます。</li>
              <li><b>迷ったら 0（分からない）。</b>間違った判定は、判定が無いことより害になります。</li>
            </ul>
          </div>
          <div className="border rounded-lg p-3 space-y-2">
            <div className="font-bold">保存</div>
            <p className="text-xs text-muted-foreground">押すたびにこのブラウザに保存しています。終わったら書き出して、まとめ役に送ってください。</p>
            <LabelSubmitAction data={data} />
            <Button variant="outline" className="w-full" onClick={() => saveExport(exportName(src.videoName, '骨格の判定', src.labeler), data, src.videoName)}>
              <Download className="w-4 h-4 mr-1" />書き出す（.json）
            </Button>
            <label className="block">
              <span className="text-xs text-muted-foreground">別のPCでやった続きを読み込む</span>
              <span className="mt-1 flex items-center gap-1 text-xs"><Upload className="w-3 h-3" />
                <input type="file" accept=".json" onChange={(e) => importFile(e.target.files?.[0])} />
              </span>
            </label>
          </div>
          {rep.uniform && (
            <div className="border rounded-lg p-3 space-y-1">
              <div className="font-bold">ここまでの集計</div>
              <div>正しい人物に乗っている骨格 {rep.uniform.tot - rep.uniform.wrong} / {rep.uniform.tot}
                （{Math.round(((rep.uniform.tot - rep.uniform.wrong) / Math.max(1, rep.uniform.tot)) * 100)}%）</div>
              {rep.uniform.miss > 0 && <div>取りこぼし（線が出ていない） {rep.uniform.miss} 件</div>}
              {rep.uniform.swapped > 0 && <div>入れ替わり {rep.uniform.swapped} コマ</div>}
              {rep.uniform.offscreen > 0 && <div className="text-muted-foreground">選手が写っていない {rep.uniform.offscreen} 件（採点から外す）</div>}
              {rep.unsure > 0 && <div className="text-muted-foreground">分からない {rep.unsure} コマ</div>}
            </div>
          )}
        </aside>
      </div>
    </Shell>
  );
}
