// 動画から実際の骨格（姿勢）を抽出する（MediaPipe Pose・最大2人）。バックエンド不要。
import { PoseLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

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
// 高精度モデル（混雑した映像でも小さく写る選手を検出しやすい）
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';

let landmarkerPromise = null;
async function getLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks(WASM_URL);
      const common = {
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
  return new Promise((resolve) => {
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

// videoUrl から骨格フレーム配列を返す。各フレームは先頭の人を従来形式で持ち、全員分を poses に格納。
// targets（[{x,y}...] 正規化座標）を渡すと、その位置の選手をタップ指定として追跡する。
export async function extractPoseFrames(videoUrl, { fps = 10, maxSeconds = 30, onProgress, onStage, targets = null } = {}) {
  if (onStage) onStage('model');
  const landmarker = await withTimeout(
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
  await new Promise((resolve, reject) => {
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
  const ctx = canvas.getContext('2d');

  // タップ指定がある場合は各指定点を追跡する
  const tracks = (targets && targets.length)
    ? targets.map((t) => ({ pos: { x: t.x, y: t.y } }))
    : null;

  const frames = [];
  for (let i = 0; i < totalFrames; i++) {
    await seekTo(video, i / fps);
    try {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const result = landmarker.detect(canvas);
      const detected = (result?.landmarks || []).map(mapPose);

      let players;
      if (tracks) {
        // タップした選手を、前フレームの位置に最も近い骨格で追跡
        const centers = detected.map(poseCenter);
        const used = new Set();
        players = tracks.map((track) => {
          let best = -1;
          let bestD = Infinity;
          centers.forEach((c, idx) => {
            if (used.has(idx) || !c) return;
            const d = Math.hypot(c.x - track.pos.x, c.y - track.pos.y);
            if (d < bestD) { bestD = d; best = idx; }
          });
          if (best >= 0 && bestD < 0.3) {
            used.add(best);
            track.pos = centers[best];
            return detected[best];
          }
          return null;
        }).filter(Boolean);
      } else {
        // 指定なし：竹刀を構える人に限定し、手前に大きく写る上位2人を選ぶ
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
