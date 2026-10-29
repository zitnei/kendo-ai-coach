// 印付けの最初の画面: 名前・動画・骨格を選んでもらう。
// ファイルはこのPCの中で開くだけで、どこにも送らない。
import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { loadAssignedVideo } from '@/lib/assigned';
import FolderPicker, { bundleFromFiles, pickFilesNearRoot } from '@/components/labeling/FolderPicker';
import { MaybeAssigned } from '@/components/labeling/AssignedPicker';
import { AlertTriangle, FileVideo, FileJson } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  parseSkeleton, skeletonMatches, stem, loadLabelerName, saveLabelerName, sha256File, measureVideoFps, type Skeleton, type VideoManifest,
} from '@/lib/labeling';
import { useAuth } from '@/lib/AuthContext';

export type LabelSource = {
  labeler: string;
  videoName: string;     // 動画のファイル名（拡張子つき）
  videoUrl: string;      // このPCの中だけで使うURL
  videoFile?: File;
  skelName: string;      // 骨格のファイル名
  skel: Skeleton;
  manifest?: VideoManifest;
};

export default function LabelSetup({
  onReady, needName = true, title, assignedKind,
}: { onReady: (s: LabelSource) => void; needName?: boolean; title: string; assignedKind?: 'positions' | 'strikes' }) {
  const [labeler, setLabeler] = useState(loadLabelerName());
  const [video, setVideo] = useState<File | null>(null);
  const [skelFile, setSkelFile] = useState<File | null>(null);
  const [skel, setSkel] = useState<Skeleton | null>(null);
  const [error, setError] = useState('');
  const [mismatchOk, setMismatchOk] = useState(false);
  const { user } = useAuth();
  // 「やる動画」から開いたとき（?sha=…）は、動画と骨格をサーバーから読み込んで、そのまま始める
  const [params] = useSearchParams();
  const sha = params.get('sha');
  const [serverLoad, setServerLoad] = useState<{ progress: number; done: boolean; noSkel: boolean } | null>(null);
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!sha) return;
    let alive = true;
    setServerLoad({ progress: 0, done: false, noSkel: false });
    loadAssignedVideo(sha, (x) => alive && setServerLoad((v) => (v ? { ...v, progress: x } : v)))
      .then(({ file, skel, skelName }) => {
        if (!alive) return;
        setVideo(file);
        if (skel) setSkelFile(new File([JSON.stringify(skel)], skelName, { type: 'application/json' }));
        setServerLoad({ progress: 1, done: true, noSkel: !skel });
      })
      .catch((e) => { if (alive) { setServerLoad(null); setError(String(e?.message || e)); } });
    return () => { alive = false; };
  }, [sha]);

  useEffect(() => {
    if (!labeler.trim() && user && (user.role === 'admin' || user.role === 'staff')) setLabeler(user.name || user.full_name || '');
  }, [user, labeler]);

  useEffect(() => {
    setSkel(null);
    setMismatchOk(false);
    if (!skelFile) return;
    skelFile.text()
      .then((t) => { setSkel(parseSkeleton(t)); setError(''); })
      .catch((e) => setError(`骨格のファイルを読めませんでした: ${e?.message || e}`));
  }, [skelFile]);

  const mismatch = !!(video && skel && skelFile && !skeletonMatches(skel, video.name, skelFile.name));
  const ready = !!(video && skel && skelFile && (!needName || labeler.trim()) && (!mismatch || mismatchOk));

  useEffect(() => {
    if (sha && serverLoad?.done && ready && !autoStarted.current) { autoStarted.current = true; void start(); }
  });

  const start = async () => {
    if (!ready || !video || !skel || !skelFile) return;
    if (needName) saveLabelerName(labeler.trim());
    setError('動画を確認しています…');
    const probe = document.createElement('video'); probe.preload = 'metadata'; probe.src = URL.createObjectURL(video);
    await new Promise<void>((resolve, reject) => { probe.onloadedmetadata = () => resolve(); probe.onerror = () => reject(Error('動画を読めません')); });
    const avgFps = await measureVideoFps(probe);
    const manifest: VideoManifest = { sha256: await sha256File(video), bytes: video.size, duration: probe.duration,
      width: probe.videoWidth, height: probe.videoHeight, avg_fps: avgFps, fps_source: avgFps == null ? 'unknown' : 'measured', time_base: 'browser_currentTime_sec' };
    URL.revokeObjectURL(probe.src); setError('');
    onReady({
      labeler: labeler.trim(), videoName: video.name, videoUrl: URL.createObjectURL(video),
      videoFile: video, skelName: skelFile.name, skel, manifest,
    });
  };

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <h2 className="text-lg font-bold">{title}</h2>
      {serverLoad && !serverLoad.done && <p className="rounded-lg border bg-muted/40 p-3 text-sm">やる動画を読み込んでいます… {Math.round(serverLoad.progress * 100)}%</p>}
      {serverLoad?.noSkel && <p className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">この動画の骨格は、まだサーバーで作っていません。管理者に「いまのアプリで分析し直す」を押してもらうか、骨格のファイルを下で選んでください。</p>}
      {needName && (
        <label className="block">
          <span className="text-sm font-semibold">あなたの名前（チェックのときに、誰の印か分かるようにするため）</span>
          <input
            className="mt-1 w-full border rounded-md px-3 py-2 bg-background"
            value={labeler} onChange={(e) => setLabeler(e.target.value)} placeholder="例: 佐藤 花子"
          />
        </label>
      )}
      <MaybeAssigned kind={sha ? null : assignedKind}>
      {!sha && <FolderPicker onPick={(b) => { setVideo(b.video); if (b.skelFile) setSkelFile(b.skelFile); }} />}
      <label className="block border rounded-lg p-4 cursor-pointer hover:bg-muted/50">
        <div className="flex items-center gap-2 font-semibold"><FileVideo className="w-5 h-5" />1. 試合の動画（mp4 など）</div>
        <input type="file" accept="video/*,.json" multiple className="mt-2 text-sm" onClick={async (e) => { if (!('showOpenFilePicker' in window)) return; e.preventDefault(); const l = await pickFilesNearRoot(); if (l?.length) { const b = await bundleFromFiles(l); if (b) { setVideo(b.video); if (b.skelFile) setSkelFile(b.skelFile); } } }} onChange={async (e) => { const l = [...(e.target.files || [])]; const b = await bundleFromFiles(l); if (b) { setVideo(b.video); if (b.skelFile) setSkelFile(b.skelFile); } }} />
        <div className="text-xs text-muted-foreground mt-1">Ctrl を押しながら動画と骨格JSONを両方選ぶと、骨格も自動で入ります。</div>
        {video && <div className="text-xs text-muted-foreground mt-1">{video.name}</div>}
      </label>
      <label className="block border rounded-lg p-4 cursor-pointer hover:bg-muted/50">
        <div className="flex items-center gap-2 font-semibold"><FileJson className="w-5 h-5" />2. その動画の骨格データ（動画と同じ名前の .json）</div>
        <input type="file" accept=".json,application/json" className="mt-2 text-sm" onClick={async (e) => { if (!('showOpenFilePicker' in window)) return; e.preventDefault(); const l = await pickFilesNearRoot(); if (l?.length) { const j = l.find((f) => /\.json$/i.test(f.name)); if (j) setSkelFile(j); } }} onChange={(e) => setSkelFile(e.target.files?.[0] ?? null)} />
        {skel && skelFile && (
          <div className="text-xs text-muted-foreground mt-1">
            {skelFile.name}（{skel.frames.length}コマ / {(skel.frames.length / skel.pose_fps).toFixed(0)}秒分）
          </div>
        )}
      </label>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {mismatch && video && skel && (
        <div className="border border-red-400 bg-red-50 dark:bg-red-950/40 rounded-lg p-3 text-sm space-y-2">
          <div className="flex items-center gap-2 font-bold text-red-700 dark:text-red-300">
            <AlertTriangle className="w-4 h-4" />動画と骨格の名前が違います
          </div>
          <p>動画「{stem(video.name)}」／骨格「{stem(skel.video_name || skelFile?.name || '')}」。
            別の動画の骨格に印を付けると、正解データ全体が使えなくなります。ふつうは選び直してください。</p>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={mismatchOk} onChange={(e) => setMismatchOk(e.target.checked)} />
            名前を変えただけで、同じ動画だと分かっている
          </label>
        </div>
      )}
      <Button disabled={!ready} onClick={start} className="w-full">はじめる</Button>
      <p className="text-xs text-muted-foreground">
        動画と骨格は、このPCの中で開くだけです。インターネットには送りません。
      </p>
      </MaybeAssigned>
    </div>
  );
}
