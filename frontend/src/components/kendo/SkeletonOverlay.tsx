import React, { useRef, useEffect } from 'react';

const CONNECTIONS = [
  ['nose', 'left_shoulder'], ['nose', 'right_shoulder'],
  ['left_shoulder', 'right_shoulder'],
  ['left_shoulder', 'left_hip'], ['right_shoulder', 'right_hip'],
  ['left_hip', 'right_hip'],
  ['left_shoulder', 'left_elbow'], ['left_elbow', 'left_wrist'],
  ['right_shoulder', 'right_elbow'], ['right_elbow', 'right_wrist'],
  ['left_hip', 'left_knee'], ['right_hip', 'right_knee'],
  ['left_knee', 'left_ankle'], ['right_knee', 'right_ankle'],
];

const JOINT_KEYS = [
  'nose', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist',
  'left_shoulder', 'right_shoulder', 'left_hip', 'right_hip',
  'left_knee', 'right_knee', 'left_ankle', 'right_ankle',
];

// 1人目=緑、2人目=シアン（選手二人の骨格を色分け）
const POSE_COLORS = ['#39FF14', '#00E5FF'];

export default function SkeletonOverlay({ skeletonData, currentFrame }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    if (!skeletonData || !skeletonData.length) return;
    const frame = skeletonData[Math.min(currentFrame, skeletonData.length - 1)];
    if (!frame) return;

    // poses があれば全員、なければ従来形式（1人）として描画。
    // poses[0]=選手① / poses[1]=選手② と位置が固定で、写っていない選手は null。
    // 色は位置で決めるので、片方が欠けても選手ごとの色は変わらない。
    const poses = (frame.poses && frame.poses.length) ? frame.poses : [frame];
    poses.forEach((pose, i) => {
      if (pose) drawPose(ctx, pose, w, h, POSE_COLORS[i % POSE_COLORS.length]);
    });
  }, [skeletonData, currentFrame]);

  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />;
}

function drawPose(ctx, frame, width, height, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.fillStyle = color;

  for (const [a, b] of CONNECTIONS) {
    const s = frame[a];
    const e = frame[b];
    if (s && e && s.visibility > 0.3 && e.visibility > 0.3) {
      ctx.beginPath();
      ctx.moveTo(s.x * width, s.y * height);
      ctx.lineTo(e.x * width, e.y * height);
      ctx.stroke();
    }
  }

  for (const key of JOINT_KEYS) {
    const p = frame[key];
    if (p && p.visibility > 0.3) {
      ctx.beginPath();
      ctx.arc(p.x * width, p.y * height, 4, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}
