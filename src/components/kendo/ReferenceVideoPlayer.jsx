import React from 'react';
import { Youtube } from 'lucide-react';
import { getYouTubeId } from '@/components/kendo/VideoThumbnail';
import VideoPlayer from '@/components/kendo/VideoPlayer';

export default function ReferenceVideoPlayer({ videoUrl, label }) {
  const ytId = getYouTubeId(videoUrl);

  if (ytId) {
    return (
      <div className="bg-black rounded-xl overflow-hidden">
        <div className="relative">
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${ytId}?rel=0&modestbranding=1`}
            className="w-full aspect-video"
            title={label || 'お手本動画'}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            frameBorder="0"
          />
        </div>
        <div className="bg-stone-900 px-3 py-2 flex items-center gap-2">
          <Youtube className="h-4 w-4 text-red-600" />
          <span className="text-xs text-stone-300 font-medium">{label || 'お手本動画'}</span>
        </div>
      </div>
    );
  }

  return <VideoPlayer videoUrl={videoUrl} label={label} />;
}