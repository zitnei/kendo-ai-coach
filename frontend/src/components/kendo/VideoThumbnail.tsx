import React, { useState } from 'react';
import { Youtube, ExternalLink, ListVideo, Presentation } from 'lucide-react';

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
  if (!url) return false;
  // A URL with a video ID + list param is a video in a playlist context, not a pure playlist
  if (getYouTubeId(url)) return false;
  return url.includes('list=');
}

// pptx等のスライド資料か。動画ではないので再生せず、開く/ダウンロードのリンクにする。
// 保存URLの拡張子で判定する（エンティティに項目を増やさないため）。
export function isSlideFile(url) {
  return !!url && /\.pptx?(\?|#|$)/i.test(url);
}

export async function checkYouTubeVideo(url) {
  const videoId = getYouTubeId(url);
  if (!videoId) return isYouTubePlaylist(url); // playlists assumed valid
  try {
    const res = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`);
    return res.ok;
  } catch {
    return true; // network error — don't hide on transient failures
  }
}

export function getYouTubePlaylistId(url) {
  if (!url) return null;
  const m = url.match(/[?&]list=([\w-]+)/);
  return m ? m[1] : null;
}

export default function VideoThumbnail({ url, title }) {
  const [hidden, setHidden] = useState(false);
  const [playlistThumb, setPlaylistThumb] = useState(null);
  const videoId = getYouTubeId(url);
  const isPlaylist = isYouTubePlaylist(url);

  React.useEffect(() => {
    if (!isPlaylist || videoId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data.thumbnail_url) setPlaylistThumb(data.thumbnail_url);
      } catch { /* keep fallback */ }
    })();
    return () => { cancelled = true; };
  }, [url, isPlaylist, videoId]);

  if (hidden) return null;

  if (videoId) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="block relative group w-full aspect-video rounded-lg overflow-hidden bg-gradient-to-br from-stone-800 to-stone-900 flex-shrink-0"
      >
        <img
          src={`https://img.youtube.com/vi/${videoId}/hqdefault.jpg`}
          alt={title}
          className="w-full h-full object-cover group-hover:opacity-80 transition-opacity"
          loading="lazy"
          onError={() => setHidden(true)}
        />
        <div className="absolute inset-0 flex items-center justify-center group-hover:bg-black/30 transition-colors pointer-events-none">
          <div className="w-10 h-10 rounded-full bg-red-600 flex items-center justify-center shadow-lg">
            <Youtube className="h-5 w-5 text-white" />
          </div>
        </div>
        <ExternalLink className="absolute top-1.5 right-1.5 h-3.5 w-3.5 text-white/80 pointer-events-none" />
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
        {playlistThumb ? (
          <>
            <img
              src={playlistThumb}
              alt={title}
              className="w-full h-full object-cover group-hover:opacity-80 transition-opacity"
              loading="lazy"
              onError={() => setPlaylistThumb(null)}
            />
            <div className="absolute inset-0 flex items-center justify-center group-hover:bg-black/30 transition-colors pointer-events-none">
              <div className="w-10 h-10 rounded-full bg-red-600/90 flex items-center justify-center shadow-lg">
                <ListVideo className="h-5 w-5 text-white" />
              </div>
            </div>
          </>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-white">
            <div className="flex gap-0.5 mb-1">
              <div className="w-8 h-6 bg-white/30 rounded-sm" />
              <div className="w-8 h-6 bg-white/50 rounded-sm" />
              <div className="w-8 h-6 bg-white/30 rounded-sm" />
            </div>
            <Youtube className="h-7 w-7" />
            <span className="text-xs font-medium mt-1">再生リスト</span>
          </div>
        )}
        <ExternalLink className="absolute top-1.5 right-1.5 h-3.5 w-3.5 text-white/80" />
      </a>
    );
  }

  if (isSlideFile(url)) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="block relative group w-full aspect-video rounded-lg overflow-hidden bg-gradient-to-br from-orange-500 to-amber-600 flex-shrink-0"
      >
        <div className="absolute inset-0 flex flex-col items-center justify-center text-white group-hover:bg-black/10 transition-colors">
          <Presentation className="h-8 w-8 mb-1" />
          <span className="text-xs font-medium">スライド資料（PPTX）</span>
          <span className="text-[10px] text-white/80 mt-0.5">クリックで開く</span>
        </div>
        <ExternalLink className="absolute top-1.5 right-1.5 h-3.5 w-3.5 text-white/80" />
      </a>
    );
  }

  return (
    <div className="w-full aspect-video rounded-lg bg-stone-100 flex items-center justify-center flex-shrink-0">
      <Youtube className="h-8 w-8 text-stone-300" />
    </div>
  );
}