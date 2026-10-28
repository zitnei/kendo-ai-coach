// 骨格の判定用に、1コマを見せる。ふだんは画面全体（試合場全体）を出し、
// 小さく写る選手を見分けたいときだけ「拡大」で骨格の周りを切り出す（label_tracking.py の crop_box と同じ）。
import React, { useEffect, useRef, useState } from 'react';
import { drawPose, POSE_COLORS, STATUS_TEXT, type Pose, type Skeleton } from '@/lib/labeling';

const VIEW = 640;             // 拡大のときの一辺
const FULL_W = 1280;          // 全体のときの横幅（縦は動画の比率で決める）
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
  // 拡大するか（前の選び方を覚えておく）
  const [zoom, setZoom] = useState(() => { try { return localStorage.getItem('kendo_track_zoom') === '1'; } catch { return false; } });
  const toggleZoom = () => setZoom((z) => { const n = !z; try { localStorage.setItem('kendo_track_zoom', n ? '1' : '0'); } catch { /* 覚えられなくてもよい */ } return n; });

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
      let bx = 0, by = 0, k = 1;
      if (zoom) {
        const [x, y, side] = cropBox(poses, W, H);
        bx = x; by = y; k = VIEW / side;
        c.width = VIEW; c.height = VIEW;
      } else {
        // 画面全体（試合場全体）をそのまま出す
        k = FULL_W / Math.max(1, W);
        c.width = FULL_W; c.height = Math.max(1, Math.round(H * k));
      }
      ctx.fillStyle = '#111';
      ctx.fillRect(0, 0, c.width, c.height);
      if (zoom) {
        // 枠が画面の外にはみ出す分は黒のまま（画面の中だけを描く）
        const side = VIEW / k;
        const sx = Math.max(0, bx), sy = Math.max(0, by);
        const sw = Math.min(W, bx + side) - sx, sh = Math.min(H, by + side) - sy;
        if (sw > 0 && sh > 0) ctx.drawImage(video, sx, sy, sw, sh, (sx - bx) * k, (sy - by) * k, sw * k, sh * k);
      } else {
        ctx.drawImage(video, 0, 0, W, H, 0, 0, c.width, c.height);
      }
      for (const i of [0, 1]) {
        drawPose(ctx, poses[i], POSE_COLORS[i], (x, y) => [(x * W - bx) * k, (y * H - by) * k],
          `P${i + 1}`, STATUS_TEXT[status[i] ?? ''] ?? '', zoom ? 1.2 : 1.6);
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
  }, [video, skel, frameIndex, zoom]);

  return (
    <div className="space-y-1">
      <div className="relative">
        <canvas ref={canvasRef} width={FULL_W} height={720} className="w-full h-auto rounded-md bg-neutral-900" />
        {loading && <div className="absolute inset-0 flex items-center justify-center text-white text-sm">読み込み中…</div>}
      </div>
      <button type="button" onClick={toggleZoom}
        className="text-xs rounded border border-stone-300 bg-white px-2 py-1 text-stone-700 hover:bg-stone-50">
        {zoom ? '全体を見る（試合場全体）' : '骨格の周りを拡大する'}
      </button>
    </div>
  );
}
