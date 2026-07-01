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
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';

let landmarkerPromise = null;
async function getLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks(WASM_URL);
      const common = {
        runningMode: 'IMAGE',
        numPoses: 2,
        minPoseDetectionConfidence: 0.5,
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
    })();
  }
  return landmarkerPromise;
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

// videoUrl から骨格フレーム配列を返す。各フレームは先頭の人を従来形式で持ち、全員分を poses に格納。
export async function extractPoseFrames(videoUrl, { fps = 10, maxSeconds = 30, onProgress, onStage } = {}) {
  if (onStage) onStage('model');
  const landmarker = await getLandmarker();
  if (onStage) onStage('extract');

  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.src = videoUrl;
  video.muted = true;
  video.playsInline = true;

  await new Promise((resolve, reject) => {
    video.onloadedmetadata = resolve;
    video.onerror = () => reject(new Error('動画を読み込めませんでした'));
    video.load();
  });

  const duration = Math.min(video.duration || 0, maxSeconds);
  const totalFrames = Math.max(1, Math.floor(duration * fps));
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth || 640;
  canvas.height = video.videoHeight || 480;
  const ctx = canvas.getContext('2d');

  const frames = [];
  for (let i = 0; i < totalFrames; i++) {
    video.currentTime = i / fps;
    await new Promise((resolve) => { video.onseeked = resolve; });
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const result = landmarker.detect(canvas);
    const poses = (result?.landmarks || []).map(mapPose);
    frames.push(poses[0] ? { ...poses[0], poses } : { poses: [] });
    if (onProgress) onProgress(Math.round(((i + 1) / totalFrames) * 100));
  }

  video.pause();
  video.src = '';
  return frames;
}
