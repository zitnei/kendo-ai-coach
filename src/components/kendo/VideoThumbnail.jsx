import React from 'react';
import { Youtube, ExternalLink } from 'lucide-react';

export function getYouTubeId(url) {
  if (!url) return null;
  const patterns = [
    /youtube\.com\/watch\?v=([\w-]{11})/,
    /youtu\.be\/([\w-]{11})/,
    /youtube\.com\/embed\/([\w-]{11})/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}

export function isYouTubePlaylist(url) {
  return url && url.includes('list=');
}

export default function VideoThumbnail({ url, title }) {
  const videoId = getYouTubeId(url);
  const isPlaylist = isYouTubePlaylist(url);

  if (videoId) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="block relative group w-full aspect-video rounded-lg overflow-hidden bg-gradient-to-br from-gray-800 to-gray-900 flex-shrink-0"
      >
        <img
          src={`https://img.youtube.com/vi/${videoId}/hqdefault.jpg`}
          alt={title}
          className="w-full h-full object-cover group-hover:opacity-80 transition-opacity"
          loading="lazy"
          onError={(e) => { e.target.style.display = 'none'; }}
        />
        <div className="absolute inset-0 flex items-center justify-center group-hover:bg-black/30 transition-colors">
          <div className="w-10 h-10 rounded-full bg-red-600 flex items-center justify-center shadow-lg">
            <Youtube className="h-5 w-5 text-white" />
          </div>
        </div>
        <ExternalLink className="absolute top-1.5 right-1.5 h-3.5 w-3.5 text-white/80" />
      </a>
    );
  }

  if (isPlaylist) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="block relative group w-full aspect-video rounded-lg overflow-hidden bg-gradient-to-br from-red-500 to-red-700 flex-shrink-0"
      >
        <div className="absolute inset-0 flex flex-col items-center justify-center text-white">
          <div className="flex gap-0.5 mb-1">
            <div className="w-8 h-6 bg-white/30 rounded-sm" />
            <div className="w-8 h-6 bg-white/50 rounded-sm" />
            <div className="w-8 h-6 bg-white/30 rounded-sm" />
          </div>
          <Youtube className="h-7 w-7" />
          <span className="text-xs font-medium mt-1">再生リスト</span>
        </div>
        <ExternalLink className="absolute top-1.5 right-1.5 h-3.5 w-3.5 text-white/80" />
      </a>
    );
  }

  return (
    <div className="w-full aspect-video rounded-lg bg-gray-100 flex items-center justify-center flex-shrink-0">
      <Youtube className="h-8 w-8 text-gray-300" />
    </div>
  );
}