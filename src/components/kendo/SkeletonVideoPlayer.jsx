import React, { useState } from 'react';
import VideoPlayer from '@/components/kendo/VideoPlayer';
import SkeletonOverlay from '@/components/kendo/SkeletonOverlay';

// アップロード動画を再生しつつ、再生位置に合わせて骨格を重ねて表示する
export default function SkeletonVideoPlayer({ videoUrl, label, skeletonData, fps = 10 }) {
  const [time, setTime] = useState(0);
  const hasSkeleton = Array.isArray(skeletonData) && skeletonData.length > 0;
  const frame = Math.round(time * fps);

  return (
    <VideoPlayer
      videoUrl={videoUrl}
      label={label}
      onTimeUpdate={setTime}
      skeletonOverlay={hasSkeleton ? <SkeletonOverlay skeletonData={skeletonData} currentFrame={frame} /> : null}
    />
  );
}
