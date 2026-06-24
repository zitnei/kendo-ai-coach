import React, { useState, useEffect } from 'react';
import { Trash2, CheckCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import VideoThumbnail, { getYouTubeId, isYouTubePlaylist } from '@/components/kendo/VideoThumbnail';

export default function VideoCard({ video, techniqueLabel, onDelete }) {
  const [valid, setValid] = useState(null); // null = checking, false = hidden, true = show

  const url = video.source_url || video.video_url;
  const videoId = getYouTubeId(url);
  const isPlaylist = isYouTubePlaylist(url);

  useEffect(() => {
    if (!videoId || isPlaylist) { setValid(true); return; }
    let cancelled = false;
    fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`)
      .then(res => { if (!cancelled) setValid(res.ok); })
      .catch(() => { if (!cancelled) setValid(true); }); // network error — don't hide
    return () => { cancelled = true; };
  }, [videoId, isPlaylist]);

  if (valid === false) return null;
  if (valid === null) return null; // hide while checking to avoid flicker

  return (
    <div className="bg-white rounded-xl border border-gray-100 overflow-hidden flex flex-col">
      <VideoThumbnail url={url} title={video.title} />
      <div className="p-3 flex-1">
        <div className="flex items-start justify-between gap-1">
          <h3 className="font-medium text-gray-900 text-sm leading-tight">{video.title}</h3>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onDelete(video.id)}
            className="h-6 w-6 text-gray-300 hover:text-red-500 flex-shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
        <div className="flex items-center flex-wrap gap-1.5 mt-1.5">
          <span className="text-xs bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded">
            {techniqueLabel}
          </span>
          {video.grade && (
            <span className="text-xs bg-gray-50 text-gray-600 px-1.5 py-0.5 rounded">
              {video.grade}
            </span>
          )}
          <span className={`text-xs px-1.5 py-0.5 rounded flex items-center gap-0.5
            ${video.status === 'ready' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
            {video.status === 'ready' && <CheckCircle className="h-3 w-3" />}
            {video.status === 'ready' ? '完了' : '未抽出'}
          </span>
        </div>
        {video.description && (
          <p className="text-xs text-gray-400 mt-1 line-clamp-2">{video.description}</p>
        )}
      </div>
    </div>
  );
}