import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Loader2, CheckCircle, AlertCircle } from 'lucide-react';
import { PoseLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

// MediaPipe BlazePose の33ランドマークから、表示に使う関節へのマッピング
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

// PoseLandmarker は重いので一度だけ生成して使い回す
let landmarkerPromise = null;
async function getLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks(WASM_URL);
      const baseOptions = { modelAssetPath: MODEL_URL };
      const common = {
        runningMode: 'IMAGE',
        numPoses: 2, // 最大2人（選手二人）まで検出
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      };
      try {
        return await PoseLandmarker.createFromOptions(vision, {
          ...common,
          baseOptions: { ...baseOptions, delegate: 'GPU' },
        });
      } catch {
        // GPU が使えない環境では CPU にフォールバック
        return await PoseLandmarker.createFromOptions(vision, {
          ...common,
          baseOptions: { ...baseOptions, delegate: 'CPU' },
        });
      }
    })();
  }
  return landmarkerPromise;
}

// MediaPipe の1人分のランドマーク配列を、名前付き関節（正規化座標）に変換
function mapPose(landmarks) {
  const out = {};
  for (const [idx, name] of Object.entries(LANDMARK_MAP)) {
    const lm = landmarks[idx];
    if (lm) {
      out[name] = {
        x: lm.x,
        y: lm.y,
        z: lm.z ?? 0,
        visibility: lm.visibility ?? 0.9,
      };
    } else {
      out[name] = { x: 0, y: 0, z: 0, visibility: 0 };
    }
  }
  return out;
}

export default function PoseExtractor({ videoUrl, onComplete, buttonLabel = '骨格抽出' }) {
  const [status, setStatus] = useState('idle'); // idle, model, loading, done, error
  const [progress, setProgress] = useState(0);

  const extractSkeleton = async () => {
    setStatus('model');
    setProgress(0);

    try {
      const landmarker = await getLandmarker();

      setStatus('loading');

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

      const duration = Math.min(video.duration || 0, 30); // 最大30秒
      const fps = 10; // 10fpsでサンプリング
      const totalFrames = Math.max(1, Math.floor(duration * fps));
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');

      const frames = [];

      for (let i = 0; i < totalFrames; i++) {
        const time = i / fps;
        video.currentTime = time;
        await new Promise((resolve) => { video.onseeked = resolve; });

        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        // 実際の姿勢推定（最大2人）
        const result = landmarker.detect(canvas);
        const poses = (result?.landmarks || []).map(mapPose);

        // 先頭の人を従来形式（トップレベル）で保持し、全員分は poses に格納
        const frame = poses[0] ? { ...poses[0], poses } : { poses: [] };
        frames.push(frame);

        setProgress(Math.round(((i + 1) / totalFrames) * 100));
      }

      video.pause();
      video.src = '';

      setStatus('done');
      setProgress(100);
      if (onComplete) onComplete(frames);
    } catch (err) {
      console.error('Skeleton extraction error:', err);
      setStatus('error');
    }
  };

  return (
    <div className="flex items-center gap-3">
      {status === 'idle' && (
        <Button onClick={extractSkeleton} size="sm" variant="outline">
          {buttonLabel}
        </Button>
      )}
      {status === 'model' && (
        <div className="flex items-center gap-2 text-sm text-brand-600">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>モデル読込中...</span>
        </div>
      )}
      {status === 'loading' && (
        <div className="flex items-center gap-2 text-sm text-brand-600">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>骨格解析中... {progress}%</span>
          <div className="w-24 bg-stone-200 rounded-full h-1.5">
            <div className="bg-brand-500 h-1.5 rounded-full transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}
      {status === 'done' && (
        <div className="flex items-center gap-1 text-sm text-emerald-600">
          <CheckCircle className="h-4 w-4" />
          <span>完了</span>
        </div>
      )}
      {status === 'error' && (
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 text-sm text-red-500">
            <AlertCircle className="h-4 w-4" />
            <span>エラー</span>
          </div>
          <Button onClick={extractSkeleton} size="sm" variant="outline">再試行</Button>
        </div>
      )}
    </div>
  );
}
