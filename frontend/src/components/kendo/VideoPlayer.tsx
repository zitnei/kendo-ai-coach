import React, { useRef, useState, useEffect } from 'react';
import { Play, Pause, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function VideoPlayer({ videoUrl, label, onTimeUpdate, skeletonOverlay, selectable = false, markers = [], onPick }: any) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (playing) {
      videoRef.current.pause();
    } else {
      videoRef.current.play();
    }
    setPlaying(!playing);
  };

  const restart = () => {
    if (!videoRef.current) return;
    videoRef.current.currentTime = 0;
    videoRef.current.play();
    setPlaying(true);
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const handleTime = () => {
      setCurrentTime(video.currentTime);
      if (onTimeUpdate) onTimeUpdate(video.currentTime);
    };
    const handleLoaded = () => setDuration(video.duration);
    const handleEnded = () => setPlaying(false);
    video.addEventListener('timeupdate', handleTime);
    video.addEventListener('loadedmetadata', handleLoaded);
    video.addEventListener('ended', handleEnded);
    return () => {
      video.removeEventListener('timeupdate', handleTime);
      video.removeEventListener('loadedmetadata', handleLoaded);
      video.removeEventListener('ended', handleEnded);
    };
  }, [onTimeUpdate]);

  return (
    <div className="bg-black rounded-xl overflow-hidden">
      <div className="relative">
        <video
          ref={videoRef}
          src={videoUrl}
          className="w-full aspect-video object-contain bg-black"
          playsInline
        />
        {skeletonOverlay}
        {selectable && (
          <div
            className={`absolute inset-0 ${playing ? '' : 'cursor-crosshair'}`}
            onClick={(e) => {
              // 再生中はタップ選択もマーカー表示もしない（選手が動いてズレるため）
              if (!onPick || playing) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const x = (e.clientX - rect.left) / rect.width;
              const y = (e.clientY - rect.top) / rect.height;
              // 止めた場面の時刻も渡す。サーバーはこの場面から前後に選手を追う
              onPick({ x, y, t: videoRef.current ? videoRef.current.currentTime : 0 });
            }}
          >
            {!playing && markers.map((m, i) => (
              <div
                key={i}
                className="absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full border-2 border-white bg-brand-500 text-white text-xs font-bold flex items-center justify-center shadow-lg"
                style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }}
              >
                {i + 1}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="bg-stone-900 px-3 py-2">
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs text-stone-300 font-medium">{label}</span>
          <span className="text-xs text-stone-400">
            {Math.floor(currentTime)}s / {Math.floor(duration)}s
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={togglePlay}
            className="text-white hover:text-brand-400 hover:bg-stone-800 h-7 w-7 p-0"
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={restart}
            className="text-white hover:text-brand-400 hover:bg-stone-800 h-7 w-7 p-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
          <div className="flex-1 bg-stone-700 rounded-full h-1.5 cursor-pointer" onClick={(e) => {
            if (!videoRef.current) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const pct = (e.clientX - rect.left) / rect.width;
            videoRef.current.currentTime = pct * duration;
          }}>
            <div
              className="bg-brand-500 h-1.5 rounded-full transition-all"
              style={{ width: `${duration ? (currentTime / duration) * 100 : 0}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}