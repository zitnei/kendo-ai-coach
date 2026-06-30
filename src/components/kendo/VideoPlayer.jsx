import React, { useRef, useState, useEffect } from 'react';
import { Play, Pause, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function VideoPlayer({ videoUrl, label, onTimeUpdate, skeletonOverlay }) {
  const videoRef = useRef(null);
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