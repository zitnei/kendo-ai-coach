import React, { useRef, useEffect } from 'react';

const CONNECTIONS = [
  ['nose', 'left_shoulder'], ['nose', 'right_shoulder'],
  ['left_shoulder', 'right_shoulder'],
  ['left_shoulder', 'left_hip'], ['right_shoulder', 'right_hip'],
  ['left_hip', 'right_hip'],
  ['left_shoulder', 'left_wrist'], ['right_shoulder', 'right_wrist'],
  ['left_hip', 'left_knee'], ['right_hip', 'right_knee'],
  ['left_knee', 'left_ankle'], ['right_knee', 'right_ankle'],
];

export default function SkeletonOverlay({ skeletonData, currentFrame, width = 320, height = 240, color = '#00FF00' }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !skeletonData || !skeletonData.length) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);

    const frame = skeletonData[Math.min(currentFrame, skeletonData.length - 1)];
    if (!frame) return;

    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.fillStyle = color;

    for (const [startKey, endKey] of CONNECTIONS) {
      const start = frame[startKey];
      const end = frame[endKey];
      if (start && end && start.visibility > 0.3 && end.visibility > 0.3) {
        ctx.beginPath();
        ctx.moveTo(start.x * width, start.y * height);
        ctx.lineTo(end.x * width, end.y * height);
        ctx.stroke();
      }
    }

    const keys = ['nose', 'left_wrist', 'right_wrist', 'left_shoulder', 'right_shoulder',
                  'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'];
    for (const key of keys) {
      const point = frame[key];
      if (point && point.visibility > 0.3) {
        ctx.beginPath();
        ctx.arc(point.x * width, point.y * height, 4, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  }, [skeletonData, currentFrame, width, height, color]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className="absolute inset-0 pointer-events-none"
      style={{ width, height }}
    />
  );
}