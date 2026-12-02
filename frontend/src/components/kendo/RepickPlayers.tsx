// 分析結果のページで、試合の2人を選び直す。
//
// アップロードのときに「自分だけ」を選んだ・違う人を選んだ、というときのため。
// この端末に保存してある動画で骨格を取り直し（アップロードのときと同じサーバーの処理）、
// 「この2人で合っていますか？」で確かめてから、骨格を置き換える。前の骨格は「元の骨格に戻す」で戻せる。
// 総合スコア・AIコメントは作り直さない（骨格を直したときと同じ）。
import React, { useState } from 'react';
import { Loader2, Users } from 'lucide-react';
import type { Analysis, Frame } from '@/lib/types';
import { extractPose } from '@/lib/poseBackend';
import { saveEditedSkeleton, updateAnalysis } from '@/lib/store';
import { analyzeBoth, opponentPositionOnly, putSelfFirst, type PickMode } from '@/lib/playerPick';
import PlayerPickPanel from '@/components/kendo/PlayerPickPanel';
import PlayerConfirmDialog from '@/components/kendo/PlayerConfirmDialog';

export default function RepickPlayers({ analysis, videoUrl, skeleton, onDone }: {
  analysis: Analysis; videoUrl: string; skeleton: Frame[] | null; onDone: (frames: Frame[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<PickMode>('self');
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ frames: any; resolve: (f: any[] | null, s: 0 | 1 | null) => void } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const busy = status != null;

  const run = async () => {
    setMsg(null); setStatus('動画を読み込んでいます…');
    try {
      const blob = await (await fetch(videoUrl)).blob();
      const file = new File([blob], `${analysis.title || 'video'}.mp4`, { type: blob.type || 'video/mp4' });
      let where = '';
      let frames: any = await extractPose({
        file, url: videoUrl,
        onStage: (s: string) => { where = s === 'server' ? 'サーバーで' : 'ブラウザで'; setStatus(`${where}骨格を取り直しています…`); },
        onProgress: (p: number) => setStatus(`${where}骨格を取り直しています… ${p}%`),
      });
      // AI が選んだ2人を確かめる（違えば、その画面で選び直せる）
      let self: 0 | 1 | null = null;
      if (frames?.reid?.candidates?.length) {
        setStatus('選手の確認を待っています…');
        const [picked, s] = await new Promise<[any[] | null, 0 | 1 | null]>((resolve) =>
          setConfirm({ frames, resolve: (f, s2) => { setConfirm(null); resolve([f, s2]); } }));
        if (picked) frames = Object.assign(picked, { reid: frames.reid });
        self = s;
      }
      // 自分（「あなたはどちら？」で選んだ人）を選手①にそろえる。自分だけのときは相手を腰の位置だけにする
      if (self === 1) putSelfFirst(frames, 1);
      if (!analyzeBoth(mode, consent)) opponentPositionOnly(frames);
      delete frames.reid;
      setStatus('保存しています…');
      await saveEditedSkeleton(analysis, skeleton || [], frames);
      if (self != null) {
        try {
          const sd = JSON.parse(analysis.score_details || '{}');
          await updateAnalysis(analysis, { score_details: JSON.stringify({ ...sd, selfRole: 0 }) });
        } catch { /* 自分の印が保存できなくても、骨格は置き換わっている */ }
      }
      onDone(frames);
      setOpen(false);
      setMsg({ ok: true, text: `選び直した${analyzeBoth(mode, consent) ? '2人' : '自分'}の骨格にしました。試合ビューアの「元の骨格に戻す」で前に戻せます（総合スコアは変わりません）。` });
    } catch (e: any) {
      setMsg({ ok: false, text: `選び直せませんでした（${e?.message || 'わからない理由'}）。` });
    } finally { setStatus(null); }
  };

  return (
    <div className="rounded-2xl border border-stone-100 bg-white p-3 sm:p-4" data-testid="repick-players">
      {!open ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-stone-600">骨格が違う人に付いている・「自分だけ」にしてしまったときは、2人を選び直せます。</p>
          <button onClick={() => setOpen(true)} className="flex h-9 items-center gap-1.5 rounded-lg border border-brand-300 px-3 text-sm font-medium text-brand-700 hover:bg-brand-50">
            <Users className="h-4 w-4" />選手を選び直す
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="font-semibold text-stone-800">選手を選び直す</p>
          <p className="text-sm text-stone-600">この端末に保存してある動画から、骨格をもう一度取ります（動画の長さによって数分かかります）。終わると「この2人で合っていますか？」が出るので、違えば選び直してください。</p>
          <PlayerPickPanel mode={mode} consent={consent} onMode={setMode} onConsent={setConsent} disabled={busy} />
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={run} disabled={busy} className="flex h-10 items-center gap-1.5 rounded-lg bg-brand-600 px-4 text-sm font-bold text-white disabled:opacity-50">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}{busy ? status : '骨格を取り直して選ぶ'}
            </button>
            {!busy && <button onClick={() => setOpen(false)} className="h-10 px-3 text-sm text-stone-600">やめる</button>}
          </div>
        </div>
      )}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}>{msg.text}</p>}
      {confirm && (
        <PlayerConfirmDialog videoUrl={videoUrl} title={analysis.title || ''} reid={confirm.frames.reid} onDone={confirm.resolve} />
      )}
    </div>
  );
}
