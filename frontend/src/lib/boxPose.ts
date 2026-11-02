// 人が付けた枠の中だけで骨格を探す（MediaPipe Pose をブラウザで動かす）。
// アプリの骨格に、その選手の線が無いコマ・別の人に乗っているコマを、枠の中の人の骨格でうめる。
import { getLandmarker } from '@/lib/poseExtraction';
import { poseIndex, type Pose, type PositionBox, type PositionLabels, type Skeleton } from '@/lib/labeling';
import { hip, inside } from '@/lib/gtScore';
import { boxesAt } from '@/components/labeling/PoseVideo';

const NAMES: Record<number, string> = {
  0: 'nose', 11: 'left_shoulder', 12: 'right_shoulder', 13: 'left_elbow', 14: 'right_elbow', 15: 'left_wrist', 16: 'right_wrist',
  23: 'left_hip', 24: 'right_hip', 25: 'left_knee', 26: 'right_knee', 27: 'left_ankle', 28: 'right_ankle',
};

/** 埋めた骨格: 「コマ番号:①なら0 ②なら1」→ 骨格 */
export type Fills = Record<string, Pose>;
export const fillKey = (frame: number, k: number) => `${frame}:${k}`;

function seek(v: HTMLVideoElement, t: number) {
  return new Promise<void>((resolve) => {
    if (Math.abs(v.currentTime - t) < 0.001) { requestAnimationFrame(() => resolve()); return; }
    const done = () => { v.removeEventListener('seeked', done); clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, 2000);
    v.addEventListener('seeked', done);
    v.currentTime = t;
  });
}

/** いまのコマの、枠の中の人の骨格（画面全体の座標）。見つからなければ null */
async function detectInBox(landmarker: any, v: HTMLVideoElement, canvas: HTMLCanvasElement, box: PositionBox, wide = false, mask = false): Promise<Pose | null> {
  const W = v.videoWidth, H = v.videoHeight;
  if (!W || !H) return null;
  // 枠を少し広げて切り出す（竹刀・足が枠からはみ出していても体ごと入るように）
  let x0: number, y0: number, x1: number, y1: number;
  if (!wide) {
    const px = box.w * 0.35, py = box.h * 0.12;
    x0 = Math.max(0, box.x - px); y0 = Math.max(0, box.y - py); x1 = Math.min(1, box.x + box.w + px); y1 = Math.min(1, box.y + box.h + py);
  } else {
    // 2回目: 枠の真ん中を中心に、正方形で大きめに切り出す（細長いと見つけにくいため）
    const side = Math.max(box.h * H * 1.5, box.w * W * 1.5);
    const cx = (box.x + box.w / 2) * W, cy = (box.y + box.h / 2) * H;
    x0 = Math.max(0, (cx - side / 2) / W); x1 = Math.min(1, (cx + side / 2) / W);
    y0 = Math.max(0, (cy - side / 2) / H); y1 = Math.min(1, (cy + side / 2) / H);
  }
  const sw = (x1 - x0) * W, sh = (y1 - y0) * H;
  const scale = Math.min(4, 512 / Math.max(sw, sh));
  canvas.width = Math.max(32, Math.round(sw * scale)); canvas.height = Math.max(32, Math.round(sh * scale));
  const ctx = canvas.getContext('2d'); if (!ctx) return null;
  ctx.drawImage(v, x0 * W, y0 * H, sw, sh, 0, 0, canvas.width, canvas.height);
  if (mask) {
    // 枠の外（少しだけ余白を残す）を灰色でぬって、後ろの観客を消す
    const kx = canvas.width / (x1 - x0), ky = canvas.height / (y1 - y0);
    const mx = box.w * 0.12, my = box.h * 0.05;
    const bx0 = (box.x - mx - x0) * kx, by0 = (box.y - my - y0) * ky, bx1 = (box.x + box.w + mx - x0) * kx, by1 = (box.y + box.h + my - y0) * ky;
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, canvas.width, Math.max(0, by0)); ctx.fillRect(0, by1, canvas.width, canvas.height - by1);
    ctx.fillRect(0, 0, Math.max(0, bx0), canvas.height); ctx.fillRect(bx1, 0, canvas.width - bx1, canvas.height);
  }
  const res = landmarker.detect(canvas);
  let best: { pose: Pose; score: number } | null = null;
  for (const lms of res?.landmarks || []) {
    const pose: Pose = {};
    for (const [i, name] of Object.entries(NAMES)) {
      const lm = lms[Number(i)];
      if (lm) pose[name] = { x: x0 + lm.x * (x1 - x0), y: y0 + lm.y * (y1 - y0), visibility: lm.visibility ?? 0.9 };
    }
    const h = hip(pose);
    // 枠の中の人だけ: 腰が枠の中（はみ出しなし）、肩も枠の中、体の高さが枠の4割以上（後ろの観客を拾わない）
    if (!h || h[0] < box.x || h[0] > box.x + box.w || h[1] < box.y || h[1] > box.y + box.h) continue;
    const sh = [pose.left_shoulder, pose.right_shoulder].filter((j) => j && (j.visibility ?? 1) > 0.3);
    if (sh.some((j) => j.x < box.x - box.w * 0.15 || j.x > box.x + box.w * 1.15 || j.y < box.y - box.h * 0.1 || j.y > box.y + box.h)) continue;
    const ys = Object.values(pose).filter((j) => (j.visibility ?? 1) > 0.3).map((j) => j.y);
    const size = ys.length ? Math.max(...ys) - Math.min(...ys) : 0;
    if (size < box.h * 0.4) continue;
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    const score = size - Math.hypot(h[0] - cx, h[1] - cy);   // 大きく・枠の真ん中に近い人
    if (!best || score > best.score) best = { pose, score };
  }
  return best?.pose ?? null;
}

/** どのコマ・どちらの人を探すか: 付けた枠のコマ（線が無い・枠の外）＋ その間で線が無いコマ（枠を前後から補う） */
export function fillTargets(positions: PositionLabels, merged: Skeleton, betweenToo: boolean, done: Fills): { frame: number; k: number; box: PositionBox }[] {
  const fps = merged.pose_fps || 10, out: { frame: number; k: number; box: PositionBox }[] = [];
  const seen = new Set<string>();
  const ok = (frame: number, k: number, box: PositionBox) => {
    const h = hip(merged.frames[frame]?.poses?.[k] as any);
    return !!h && inside(h, box);
  };
  for (const [ts, item] of Object.entries(positions.items)) {
    const frame = poseIndex(merged, Number(ts));
    (['p1', 'p2'] as const).forEach((who, k) => {
      const box = item?.[who]?.status === 'visible' ? item[who].box : undefined;
      const key = fillKey(frame, k);
      const prev = done[key] ? hip(done[key] as any) : null;
      if (!box || seen.has(key) || (prev && inside(prev, box)) || (!done[key] && ok(frame, k, box))) return;
      seen.add(key); out.push({ frame, k, box });
    });
  }
  if (betweenToo) {
    for (let frame = 0; frame < merged.frames.length; frame++) {
      const b = boxesAt(positions, frame / fps);
      (['p1', 'p2'] as const).forEach((who, k) => {
        const box = b?.[who];
        const key = fillKey(frame, k);
        if (!box || seen.has(key) || done[key] || merged.frames[frame]?.poses?.[k]) return;
        seen.add(key); out.push({ frame, k, box });
      });
    }
  }
  return out.sort((a, b) => a.frame - b.frame);
}

/** 枠の中で骨格を探して、見つかった分を返す。stop() が true になったら途中でやめる */
export async function runFill(videoUrl: string, merged: Skeleton, targets: { frame: number; k: number; box: PositionBox }[],
  onProgress: (done: number, found: number) => void, stop: () => boolean): Promise<Fills> {
  const landmarker = await getLandmarker();
  const v = document.createElement('video');
  v.src = videoUrl; v.muted = true; v.preload = 'auto'; (v as any).playsInline = true;
  await new Promise<void>((resolve, reject) => { v.onloadeddata = () => resolve(); v.onerror = () => reject(new Error('動画を読めません')); });
  const canvas = document.createElement('canvas');
  const fps = merged.pose_fps || 10, out: Fills = {};
  let found = 0;
  for (let i = 0; i < targets.length; i++) {
    if (stop()) break;
    const t = targets[i];
    if (i === 0 || targets[i - 1].frame !== t.frame) await seek(v, (t.frame + 0.5) / fps);
    // 見つからなければ、まわりを広く切り出してもう一度（体が枠からはみ出している・小さく写っているとき）
    const pose = (await detectInBox(landmarker, v, canvas, t.box)) || (await detectInBox(landmarker, v, canvas, t.box, true))
      || (await detectInBox(landmarker, v, canvas, t.box, false, true)) || (await detectInBox(landmarker, v, canvas, t.box, true, true));
    if (pose) { out[fillKey(t.frame, t.k)] = pose; found++; }
    if (i % 5 === 0) { onProgress(i + 1, found); await new Promise((r) => setTimeout(r, 0)); }
  }
  onProgress(targets.length, found);
  v.removeAttribute('src'); v.load();
  return out;
}

/** 直した骨格に、うめた骨格を入れる */
export function applyFills(skel: Skeleton, fills: Fills): Skeleton {
  const keys = Object.keys(fills);
  if (!keys.length) return skel;
  const frames = skel.frames.slice();
  for (const key of keys) {
    const [f, k] = key.split(':').map(Number);
    const fr = frames[f]; if (!fr) continue;
    const poses = [...(fr.poses || [null, null])]; const status = [...(fr.status || ['undetected', 'undetected'])];
    poses[k] = fills[key]; status[k] = 'box_detected';
    frames[f] = { ...fr, poses, status };
  }
  return { ...skel, frames };
}
