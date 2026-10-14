// 骨格の判定用に、1コマを骨格の周りだけ大きく切り出して見せる（label_tracking.py の crop_box と同じ）。
// 小さく写る選手でも、線が体に沿っているかを見分けられるようにする。
import React, { useEffect, useRef, useState } from 'react';
import { drawPose, POSE_COLORS, STATUS_TEXT, type Pose, type Skeleton } from '@/lib/labeling';

const VIEW = 640;
const MARGIN_BODY = 2.5;      // 骨格の外側にどれだけ余白を取るか（胴体長の何倍）

function cropBox(poses: (Pose | null | undefined)[], W: number, H: number): [number, number, number] {
  const xs: number[] = [], ys: number[] = [], scales: number[] = [];
  for (const p of poses) {
    if (!p) continue;
    for (const name of ['nose', 'left_shoulder', 'right_shoulder', 'left_hip', 'right_hip',
      'left_ankle', 'right_ankle', 'left_wrist', 'right_wrist']) {
      const q = p[name];
      if (q && (q.visibility == null || q.visibility > 0.3)) { xs.push(q.x * W); ys.push(q.y * H); }
    }
    const lh = p.left_hip, rh = p.right_hip, ls = p.left_shoulder, rs = p.right_shoulder;
    if (lh && rh && ls && rs) {
      const torso = Math.abs((lh.y + rh.y) / 2 - (ls.y + rs.y) / 2);
      if (torso > 0.01) scales.push(torso * H);
    }
  }
  if (!xs.length) {
    const side = Math.min(W, H);
    return [(W - side) / 2, 0, side];     // 骨格が無いときは画面の真ん中を見ていただく
  }
  const m = (scales.length ? Math.max(...scales) : H * 0.1) * MARGIN_BODY;
  const x0 = Math.min(...xs) - m, x1 = Math.max(...xs) + m;
  const y0 = Math.min(...ys) - m, y1 = Math.max(...ys) + m;
  const side = Math.max(x1 - x0, y1 - y0, 80);
  return [(x0 + x1) / 2 - side / 2, (y0 + y1) / 2 - side / 2, side];
}

export default function TrackFrame({ video, skel, frameIndex }: {
  video: HTMLVideoElement | null; skel: Skeleton; frameIndex: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!video) return;
    let cancelled = false;
    setLoading(true);
    const t = frameIndex / skel.pose_fps;

    const paint = () => {
      if (cancelled) return;
      const c = canvasRef.current;
      const ctx = c?.getContext('2d');
      if (!c || !ctx) return;
      const W = video.videoWidth, H = video.videoHeight;
      const fr = skel.frames[frameIndex];
      const poses = (fr?.poses || []).slice(0, 2);
      const status = fr?.status || [];
      const [bx, by, side] = cropBox(poses, W, H);
      const k = VIEW / side;
      ctx.fillStyle = '#111';
      ctx.fillRect(0, 0, VIEW, VIEW);
      // 枠が画面の外にはみ出す分は黒のまま（画面の中だけを描く）
      const sx = Math.max(0, bx), sy = Math.max(0, by);
      const sw = Math.min(W, bx + side) - sx, sh = Math.min(H, by + side) - sy;
      if (sw > 0 && sh > 0) ctx.drawImage(video, sx, sy, sw, sh, (sx - bx) * k, (sy - by) * k, sw * k, sh * k);
      for (const i of [0, 1]) {
        drawPose(ctx, poses[i], POSE_COLORS[i], (x, y) => [(x * W - bx) * k, (y * H - by) * k],
          `P${i + 1}`, STATUS_TEXT[status[i] ?? ''] ?? '', 1.2);
      }
      setLoading(false);
    };

    const seek = () => {
      if (cancelled) return;
      if (Math.abs(video.currentTime - t) < 1e-3 && video.readyState >= 2) { paint(); return; }
      video.addEventListener('seeked', paint, { once: true });
      video.currentTime = t + 1e-3;
    };
    if (video.readyState >= 1) seek();
    else video.addEventListener('loadedmetadata', seek, { once: true });
    return () => {
      cancelled = true;
      video.removeEventListener('seeked', paint);
      video.removeEventListener('loadedmetadata', seek);
    };
  }, [video, skel, frameIndex]);

  return (
    <div className="relative">
      <canvas ref={canvasRef} width={VIEW} height={VIEW} className="w-full h-auto rounded-md bg-neutral-900" />
      {loading && <div className="absolute inset-0 flex items-center justify-center text-white text-sm">読み込み中…</div>}
    </div>
  );
}
