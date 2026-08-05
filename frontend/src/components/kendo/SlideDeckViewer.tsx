import React, { useEffect, useState } from 'react';
import { X, ChevronLeft, ChevronRight } from 'lucide-react';

// スライド資料（画像埋め込み）の全画面ビューア。矢印キー/クリックで送り、Escで閉じる。
export default function SlideDeckViewer({ deck, initialIndex = 0, onClose }) {
  const [index, setIndex] = useState(initialIndex);
  const slides = deck?.slides || [];

  useEffect(() => { setIndex(initialIndex); }, [deck, initialIndex]);

  useEffect(() => {
    if (!deck) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(i + 1, slides.length - 1));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deck, slides.length, onClose]);

  if (!deck) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/90 flex flex-col items-center justify-center p-4"
      onClick={onClose}
    >
      <div className="absolute top-4 left-4 right-4 flex items-center justify-between text-white">
        <p className="text-sm font-medium truncate pr-4">{deck.title}</p>
        <button onClick={onClose} className="p-2 rounded-full hover:bg-white/10 flex-shrink-0">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="relative w-full max-w-4xl" onClick={(e) => e.stopPropagation()}>
        <img
          src={slides[index]}
          alt={`${deck.title} ${index + 1}/${slides.length}`}
          className="w-full h-auto rounded-lg shadow-2xl select-none"
        />
        {index > 0 && (
          <button
            onClick={() => setIndex((i) => i - 1)}
            className="absolute left-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}
        {index < slides.length - 1 && (
          <button
            onClick={() => setIndex((i) => i + 1)}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>

      <p className="mt-3 text-white/70 text-xs">{index + 1} / {slides.length}</p>
    </div>
  );
}
