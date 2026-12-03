import React, { useEffect, useRef, useState } from 'react';
import { UserSquare } from 'lucide-react';
import type { Frame, Pose } from '@/lib/types';
import { skeletonFps } from '@/lib/skeletonTime';

// 骨格データ（鼻・肩幅）から選手の頭部位置を推定し、
// 顔がもっとも見えるフレームを動画から切り出して「顔ドアップ」を表示する。
export default function FaceCloseup({ videoUrl, skeletonData, fps: fpsProp }: { videoUrl: string; skeletonData: Frame[]; fps?: number }) {
  const fps = fpsProp || skeletonFps(skeletonData);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!videoUrl || !skeletonData || !skeletonData.length) { setFailed(true); return; }

    const poseOf = (f: Frame): Pose | null => {
      const anyF = f as any;
      // poses は選手①/②の位置で固定。写っていない選手は null なので、
      // 顔を探すときは写っている方を使う
      if (Array.isArray(anyF?.poses)) return anyF.poses.find((p: Pose | null) => p) || null;
      return anyF && typeof anyF === 'object' ? anyF : null;
    };

    // 鼻の可視度が最も高いフレームを選ぶ（顔が正面に近く鮮明）
    let bestIdx = -1, bestVis = 0;
    skeletonData.forEach((f, i) => {
      const p = poseOf(f);
      const nose: any = p && (p as any).nose;
      const v = nose?.visibility ?? 0;
      if (nose && typeof nose.x === 'number' && v > bestVis) { bestVis = v; bestIdx = i; }
    });
    if (bestIdx < 0) { setFailed(true); return; }

    const p = poseOf(skeletonData[bestIdx]) as any;
    const nose = p.nose;
    const ls = p.left_shoulder, rs = p.right_shoulder;
    const shoulderW = ls && rs ? Math.hypot(ls.x - rs.x, ls.y - rs.y) : 0.16;
    const boxW = Math.max(0.12, Math.min(0.6, shoulderW * 1.25)); // 正規化
    const boxH = boxW * 1.35;
    const cx = nose.x;
    const cy = nose.y - boxH * 0.12; // 額まで入るよう少し上を中心に

    const clampN = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    (video as any).playsInline = true;
    video.preload = 'auto';
    video.src = videoUrl;

    let done = false;
    const draw = () => {
      if (done) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) { setFailed(true); return; }
      const vw = video.videoWidth || 640;
      const vh = video.videoHeight || 480;
      let sw = boxW * vw, sh = boxH * vh;
      let sx = clampN(cx * vw - sw / 2, 0, Math.max(0, vw - sw));
      let sy = clampN(cy * vh - sh / 2, 0, Math.max(0, vh - sh));
      sw = Math.min(sw, vw - sx);
      sh = Math.min(sh, vh - sy);
      try {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        done = true;
        setReady(true);
      } catch {
        setFailed(true);
      }
    };

    const onLoaded = () => { try { video.currentTime = Math.min(((skeletonData[bestIdx] as any)?.source_time_sec ?? bestIdx / fps), (video.duration || 1) - 0.01); } catch { draw(); } };
    const onSeeked = () => draw();
    const onError = () => setFailed(true);
    video.addEventListener('loadeddata', onLoaded);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    const fallback = setTimeout(() => { if (!done) draw(); }, 6000);
    video.load();

    return () => {
      clearTimeout(fallback);
      video.removeEventListener('loadeddata', onLoaded);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      video.removeAttribute('src');
      try { video.load(); } catch { /* ignore */ }
    };
  }, [videoUrl, skeletonData, fps]);

  if (failed) return null;

  return (
    <div className="bg-white rounded-2xl border border-stone-100 p-4 sm:p-5">
      <h3 className="font-bold text-stone-900 flex items-center gap-2 mb-3">
        <UserSquare className="h-4 w-4 text-brand-600" /> 選手の顔（自動検出）
      </h3>
      <div className="flex justify-center">
        <div className="relative">
          <canvas
            ref={canvasRef}
            width={260}
            height={320}
            className="rounded-xl border border-stone-200 bg-stone-100 object-cover"
            style={{ width: 200, height: 246 }} />
          {!ready && (
            <div className="absolute inset-0 flex items-center justify-center text-xs text-stone-400">
              顔を検出中...
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
