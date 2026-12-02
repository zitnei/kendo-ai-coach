// 動画から実際の骨格（姿勢）を抽出する（MediaPipe Pose・最大2人）。バックエンド不要。
import { PoseLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { Frame } from '@/lib/types';

const LANDMARK_MAP = {
  0: 'nose',
  11: 'left_shoulder', 12: 'right_shoulder',
  13: 'left_elbow', 14: 'right_elbow',
  15: 'left_wrist', 16: 'right_wrist',
  23: 'left_hip', 24: 'right_hip',
  25: 'left_knee', 26: 'right_knee',
  27: 'left_ankle', 28: 'right_ankle',
};

const MP_VERSION = '0.10.14';
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
// 最高精度モデル（heavy）。小さく写る選手・防具姿でも検出精度が高い（その分やや重い）
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task';

let landmarkerPromise: Promise<any> | null = null;
export async function getLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks(WASM_URL);
      const common: any = {
        runningMode: 'IMAGE',
        numPoses: 6, // 一旦多人数を検出し、後段で剣道選手だけに絞る
        minPoseDetectionConfidence: 0.4,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      };
      try {
        return await PoseLandmarker.createFromOptions(vision, {
          ...common,
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
        });
      } catch {
        return await PoseLandmarker.createFromOptions(vision, {
          ...common,
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
        });
      }
    })().catch((e) => {
      landmarkerPromise = null; // 失敗時は次回再試行できるようにする
      throw e;
    });
  }
  return landmarkerPromise;
}

function withTimeout(promise, ms, message) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

function mapPose(landmarks) {
  const out = {};
  for (const [idx, name] of Object.entries(LANDMARK_MAP)) {
    const lm = landmarks[idx];
    out[name] = lm
      ? { x: lm.x, y: lm.y, z: lm.z ?? 0, visibility: lm.visibility ?? 0.9 }
      : { x: 0, y: 0, z: 0, visibility: 0 };
  }
  return out;
}

function midpoint(a, b) {
  if (!a || !b) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

// 竹刀を両手で持つ剣道選手かどうかを姿勢から推定する。
// 竹刀は両手で握るため、両手首が肩幅より近い位置にある＝選手とみなす。
// （審判・観客など、手を下ろしている/離している人物を除外する）
function isKendoPlayer(p) {
  const lw = p.left_wrist;
  const rw = p.right_wrist;
  const ls = p.left_shoulder;
  const rs = p.right_shoulder;
  if (!lw || !rw || !ls || !rs) return false;
  if (lw.visibility < 0.3 || rw.visibility < 0.3) return false;
  const wristDist = Math.hypot(lw.x - rw.x, lw.y - rw.y);
  const shoulderDist = Math.hypot(ls.x - rs.x, ls.y - rs.y) || 0.001;
  // 両手首が肩幅の0.9倍より近ければ「竹刀を構えている」とみなす
  return wristDist < shoulderDist * 0.9;
}

// 画面内での大きさ（手前に大きく写るほど大）。遠くの観客より主役の選手を優先するのに使う。
function poseScale(p) {
  const sh = midpoint(p.left_shoulder, p.right_shoulder);
  const hp = midpoint(p.left_hip, p.right_hip);
  if (!sh || !hp) return 0;
  return Math.hypot(sh.x - hp.x, sh.y - hp.y);
}

// 骨格のおおよその中心（追跡に使う）
function poseCenter(p) {
  const sh = midpoint(p.left_shoulder, p.right_shoulder);
  const hp = midpoint(p.left_hip, p.right_hip);
  if (sh && hp) return midpoint(sh, hp);
  return sh || hp || null;
}

// 指定時刻へシーク。seeked が来ない場合もタイムアウトで先へ進める（無限待機を防ぐ）
function seekTo(video, time) {
  return new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 1500);
    video.addEventListener('seeked', done);
    if (Math.abs(video.currentTime - time) < 0.001) {
      // 実際のシークが発生しない（seeked が来ない）ケース
      requestAnimationFrame(done);
    } else {
      try { video.currentTime = time; } catch { done(); }
    }
  });
}

/**
 * 押した人だけを、押したコマから前後に追って骨格を取り直す（「骨格を直す」の「この人に骨格を付ける」）。
 * times[i] は骨格のコマ i の動画上の秒。tapIdx のコマで tap（正規化座標）に一番近い人から始め、
 * 前へ・後ろへそれぞれ span コマまで追う。見失いが続いたらその向きはそこで止める。
 * 戻り値: コマ番号 → 骨格（取れたコマだけ）。押した所に人がいなければ空。
 */
export async function trackPersonFromTap(videoUrl: string, times: number[], tapIdx: number, tap: { x: number; y: number },
  { span = 30, onProgress }: { span?: number; onProgress?: (p: number) => void } = {}): Promise<Map<number, any>> {
  const landmarker: any = await withTimeout(getLandmarker(), 60000, 'AIモデルの読み込みがタイムアウトしました。通信環境をご確認のうえ、再試行してください。');
  const video = document.createElement('video');
  video.src = videoUrl; video.muted = true; video.playsInline = true; video.preload = 'auto';
  await new Promise<void>((resolve, reject) => {
    let done = false; const fin = () => { if (!done) { done = true; resolve(); } };
    video.addEventListener('loadeddata', fin); video.addEventListener('canplay', fin);
    video.addEventListener('error', () => reject(new Error('動画を読み込めませんでした')));
    setTimeout(fin, 8000); video.load();
  });
  const W = video.videoWidth || 640, H = video.videoHeight || 480;
  const det = document.createElement('canvas'); det.width = 384; det.height = 384;
  const dctx = det.getContext('2d')!;
  const side = Math.max(64, Math.min(W, Math.round(H * 0.55)));
  const cands = (pos: { x: number; y: number }) => {
    const sx = Math.max(0, Math.min(Math.round(pos.x * W - side / 2), W - side));
    const sy = Math.max(0, Math.min(Math.round(pos.y * H - side / 2), H - side));
    dctx.clearRect(0, 0, det.width, det.height);
    dctx.drawImage(video, sx, sy, side, side, 0, 0, det.width, det.height);
    return (landmarker.detect(det)?.landmarks || []).map((lms: any) => {
      const p: any = mapPose(lms);
      for (const k of Object.keys(p)) p[k] = { x: (sx + p[k].x * side) / W, y: (sy + p[k].y * side) / H, z: p[k].z, visibility: p[k].visibility };
      return p;
    });
  };
  // 画面全体でも探す（拡大した切り出しだけだと、端の人や大きく写る人を取りこぼす）
  const full = document.createElement('canvas'); full.width = W; full.height = H;
  const fctx = full.getContext('2d')!;
  const candsFull = () => { fctx.drawImage(video, 0, 0, W, H); return (landmarker.detect(full)?.landmarks || []).map(mapPose); };
  const out = new Map<number, any>();
  const total = 1 + 2 * span; let doneN = 0;
  const tick = () => onProgress?.(Math.round((100 * ++doneN) / total));
  // 押したコマ: 押した点に一番近い人（体の中心が押した点から0.12以内）
  await seekTo(video, times[tapIdx] ?? tapIdx / 10);
  const first: any = [...cands(tap), ...candsFull()].map((p: any) => ({ p, c: poseCenter(p) })).filter((x: any) => x.c)
    .sort((a: any, b: any) => Math.hypot(a.c.x - tap.x, a.c.y - tap.y) - Math.hypot(b.c.x - tap.x, b.c.y - tap.y))[0];
  tick();
  if (!first || Math.hypot(first.c.x - tap.x, first.c.y - tap.y) > 0.12) return out;
  out.set(tapIdx, first.p);
  for (const dir of [1, -1]) {
    let pos: { x: number; y: number } = first.c, scale = poseScale(first.p), misses = 0;
    for (let s = 1; s <= span; s++) {
      const i = tapIdx + dir * s;
      if (i < 0 || i >= times.length) break;
      await seekTo(video, times[i]);
      let best: any = null, bestScore = Infinity;
      let list = cands(pos);
      if (!list.length) list = candsFull();
      for (const p of list) {
        const c = poseCenter(p); if (!c) continue;
        const d = Math.hypot(c.x - pos.x, c.y - pos.y); if (d > 0.18) continue;
        const r = (poseScale(p) || 1e-4) / (scale || 1e-4); if (scale && (r < 0.55 || r > 1.8)) continue;
        const sc = d + Math.abs(Math.log(r)) * 0.05;
        if (sc < bestScore) { bestScore = sc; best = p; }
      }
      tick();
      if (best) { out.set(i, best); pos = poseCenter(best) || pos; scale = poseScale(best) || scale; misses = 0; }
      else if (++misses > 5) break;      // 見失いが続いたら、この向きは終わり（違う人に付けない）
    }
  }
  video.removeAttribute('src'); try { video.load(); } catch { /* ignore */ }
  return out;
}

// videoUrl から骨格フレーム配列を返す。各フレームは先頭の人を従来形式で持ち、全員分を poses に格納。
// targets（[{x,y}...] 正規化座標）を渡すと、その位置の選手をタップ指定として追跡する。
export async function extractPoseFrames(videoUrl, { fps = 10, maxSeconds = 30, onProgress, onStage, targets = null }: any = {}) {
  if (onStage) onStage('model');
  const landmarker: any = await withTimeout(
    getLandmarker(),
    60000,
    'AIモデルの読み込みがタイムアウトしました。通信環境をご確認のうえ、再試行してください。',
  );
  if (onStage) onStage('extract');

  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.src = videoUrl;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  // フレームデータが使える状態になるまで待つ（メタデータだけでは描画できないため）
  await new Promise<void>((resolve, reject) => {
    let finished = false;
    const finish = () => { if (!finished) { finished = true; resolve(); } };
    video.addEventListener('loadeddata', finish);
    video.addEventListener('canplay', finish);
    video.addEventListener('error', () => reject(new Error('動画を読み込めませんでした')));
    setTimeout(finish, 8000); // フォールバック
    video.load();
  });

  const rawDur = Math.min(video.duration || 0, maxSeconds);
  const duration = (rawDur && isFinite(rawDur) && rawDur > 0) ? rawDur : maxSeconds;
  const totalFrames = Math.max(1, Math.floor(duration * fps));
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth || 640;
  canvas.height = video.videoHeight || 480;
  const ctx = canvas.getContext('2d')!;
  const frameW = canvas.width;
  const frameH = canvas.height;

  // タップ指定がある場合は各指定点を追跡する。周辺を切り出して拡大検出する。
  const tracks = (targets && targets.length)
    ? targets.map((t) => ({ pos: { x: t.x, y: t.y }, scale: null, lastPose: null, misses: 0 }))
    : null;
  // 切り出し用キャンバス（正方形・拡大して小さい選手も検出）。解像度を上げて精度向上
  const det = document.createElement('canvas');
  det.width = 384;
  det.height = 384;
  const detCtx = det.getContext('2d')!;
  const cropSide = Math.max(64, Math.min(frameW, Math.round(frameH * 0.55)));

  // 追跡点の周辺を切り出して検出し、候補（元フレーム座標に変換した骨格）を全て返す
  function candidatesInCrop(track) {
    let sx = Math.round(track.pos.x * frameW - cropSide / 2);
    let sy = Math.round(track.pos.y * frameH - cropSide / 2);
    sx = Math.max(0, Math.min(sx, frameW - cropSide));
    sy = Math.max(0, Math.min(sy, frameH - cropSide));
    detCtx.clearRect(0, 0, det.width, det.height);
    detCtx.drawImage(video, sx, sy, cropSide, cropSide, 0, 0, det.width, det.height);
    const result = landmarker.detect(det);
    return (result?.landmarks || []).map((lms) => {
      const p = mapPose(lms);
      const mapped = {};
      for (const key of Object.keys(p)) {
        const lm = p[key];
        mapped[key] = {
          x: (sx + lm.x * cropSide) / frameW,
          y: (sy + lm.y * cropSide) / frameH,
          z: lm.z,
          visibility: lm.visibility,
        };
      }
      return mapped;
    });
  }

  // 追跡：前フレームの位置・大きさに近い人物を選ぶ（別人へ乗り移らない）。
  // 見失っても直前の骨格を数フレーム保持し、戻ってきたら付け直す。
  const HOLD_FRAMES = 8; // 見失い時に直前の骨格を保持するフレーム数
  const MAX_MOVE = 0.18; // 1フレームで許容する移動量（正規化）
  function trackOne(track) {
    const cands = candidatesInCrop(track);
    let best = null;
    let bestScore = Infinity;
    for (const p of cands) {
      const c = poseCenter(p);
      if (!c) continue;
      const dist = Math.hypot(c.x - track.pos.x, c.y - track.pos.y);
      if (dist > MAX_MOVE) continue; // 離れすぎ＝別人とみなす
      let score = dist;
      if (track.scale) {
        const s = poseScale(p) || 0.0001;
        const ratio = s / track.scale;
        if (ratio < 0.55 || ratio > 1.8) continue; // 大きさが違いすぎる＝別人（審判等）
        score += Math.abs(Math.log(ratio)) * 0.05; // 大きさが近いほど優先
      }
      if (score < bestScore) { bestScore = score; best = p; }
    }
    if (best) {
      const c = poseCenter(best);
      if (c) track.pos = c;
      const s = poseScale(best);
      if (s) track.scale = s;
      track.lastPose = best;
      track.misses = 0;
      return best;
    }
    // 見つからない：しばらくは直前の骨格を保持（すぐ消さない）
    track.misses += 1;
    if (track.misses <= HOLD_FRAMES && track.lastPose) return track.lastPose;
    return null;
  }

  const frames: Frame[] = [];
  for (let i = 0; i < totalFrames; i++) {
    await seekTo(video, i / fps);
    try {
      let players;
      if (tracks) {
        // タップした選手ごとに周辺を拡大して検出・粘り強く追跡
        players = tracks.map((track) => trackOne(track)).filter(Boolean);
      } else {
        // 指定なし：全体を検出 → 竹刀を構える人に限定し、手前に大きく写る上位2人
        ctx.drawImage(video, 0, 0, frameW, frameH);
        const result = landmarker.detect(canvas);
        const detected = (result?.landmarks || []).map(mapPose);
        players = detected
          .filter(isKendoPlayer)
          .sort((a, b) => poseScale(b) - poseScale(a))
          .slice(0, 2);
      }

      frames.push(players[0] ? { ...players[0], poses: players } : { poses: [] });
    } catch {
      frames.push({ poses: [] });
    }
    if (onProgress) onProgress(Math.round(((i + 1) / totalFrames) * 100));
  }

  video.pause();
  video.removeAttribute('src');
  try { video.load(); } catch { /* ignore */ }
  return frames;
}
