// 「9つのこと」のイラスト。1〜9のマスを押すと、そのマスだけを大きくして、詳しい説明を出す。
// マスの位置と説明は lib/byAgeTips.ts。
import React, { useEffect, useState } from 'react';
import { X, ChevronLeft, ChevronRight, CheckCircle2, Dumbbell, Maximize2 } from 'lucide-react';
import { panelRect, TIPS, type TipLevel } from '@/lib/byAgeTips';

interface Props {
  file: string;
  alt: string;
  level: TipLevel;
  eager?: boolean;
  onError?: () => void;
  /** Lightbox2 のまとまりの名前（同じ名前の絵は左右の矢印で行き来できる）と、下に出す説明 */
  album: string;
  title: string;
}

export default function NinePanelImage({ file, alt, level, eager, onError, album, title }: Props) {
  const src = `/illustrations/by-age/${file}`;
  const [open, setOpen] = useState<number | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const has = !!panelRect(file, 1);

  // Esc で閉じる・←→ で前後のマス
  useEffect(() => {
    if (open == null) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null);
      if (e.key === 'ArrowRight') setOpen((n) => (n == null ? n : (n % 9) + 1));
      if (e.key === 'ArrowLeft') setOpen((n) => (n == null ? n : ((n + 7) % 9) + 1));
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open]);

  return (
    <div>
      <div className="relative">
        <img
          src={src}
          alt={alt}
          className="w-full rounded-xl border border-stone-100 bg-white object-contain"
          loading={eager ? 'eager' : 'lazy'}
          onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          onError={onError}
        />
        {/* 9つのマスの上に、押せる透明のボタンを重ねる */}
        {has && Array.from({ length: 9 }, (_, i) => i + 1).map((n) => {
          const [l, t, w, h] = panelRect(file, n)!;
          return (
            <button
              key={n}
              onClick={() => setOpen(n)}
              title={`${n}. ${TIPS[level][n - 1].title}（押すと拡大して説明）`}
              aria-label={`${n}番を拡大して説明を見る`}
              className="absolute rounded-lg outline-none transition-all hover:bg-white/10 hover:ring-4 hover:ring-[#c9a24a]/80 focus-visible:ring-4 focus-visible:ring-[#c9a24a]"
              style={{ left: `${l * 100}%`, top: `${t * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}
            />
          );
        })}
      </div>
      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-stone-400">
        {has && <span>1〜9のマスを押すと、拡大して詳しく説明します</span>}
        {/* Lightbox2 で開く（lib/lightbox2.ts） */}
        <a href={src} data-lightbox={album} data-title={title} className="ml-auto flex items-center gap-0.5 hover:text-brand-600">
          絵を大きく表示 <Maximize2 className="h-3 w-3" />
        </a>
      </div>

      {open != null && (
        <PanelDialog
          src={src} file={file} n={open} level={level} size={size}
          onClose={() => setOpen(null)}
          onMove={(d) => setOpen((n) => (n == null ? n : ((n - 1 + d + 9) % 9) + 1))}
        />
      )}
    </div>
  );
}

function PanelDialog({ src, file, n, level, size, onClose, onMove }: {
  src: string; file: string; n: number; level: TipLevel; size: { w: number; h: number } | null;
  onClose: () => void; onMove: (d: number) => void;
}) {
  const [l, t, w, h] = panelRect(file, n)!;
  const tip = TIPS[level][n - 1];
  const ratio = size ? (w * size.w) / (h * size.h) : w / h;
  return (
    <div className="anim-fade fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-3 sm:p-6" onClick={onClose} role="dialog" aria-modal="true">
      <div className="anim-funyu relative w-full max-w-3xl max-h-full overflow-y-auto rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <button onClick={onClose} aria-label="閉じる"
          className="absolute right-2 top-2 z-10 rounded-full bg-white/90 p-1.5 text-stone-500 shadow hover:text-stone-800">
          <X className="h-5 w-5" />
        </button>

        <div className="grid md:grid-cols-2">
          {/* そのマスだけを拡大（絵の一部を切り出して表示） */}
          <div className="bg-stone-50 p-3 flex items-center justify-center">
            <div
              key={n}
              className="anim-funyu-small w-full rounded-xl border border-stone-200 bg-white"
              style={{
                aspectRatio: String(ratio),
                backgroundImage: `url(${src})`,
                backgroundSize: `${100 / w}% ${100 / h}%`,
                backgroundPosition: `${(l / (1 - w)) * 100}% ${(t / (1 - h)) * 100}%`,
                backgroundRepeat: 'no-repeat',
              }}
              role="img"
              aria-label={`${n}. ${tip.title}`}
            />
          </div>

          {/* 詳しい説明 */}
          <div className="p-5">
            <p className="flex items-center gap-2">
              <span className="h-8 w-8 shrink-0 rounded-lg bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] text-[#e9c87a] flex items-center justify-center font-bold">{n}</span>
              <span className="font-display text-lg font-bold text-stone-900 leading-snug">{tip.title}</span>
            </p>
            <ul className="mt-4 space-y-2">
              {tip.points.map((p) => (
                <li key={p} className="flex gap-2 text-sm text-stone-700 leading-relaxed">
                  <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-brand-600" />{p}
                </li>
              ))}
            </ul>
            <div className="mt-4 rounded-xl bg-[#faf6ee] border border-[#eadfc6] p-3">
              <p className="flex items-center gap-1.5 text-xs font-bold text-[#8a6418] mb-1">
                <Dumbbell className="h-4 w-4" /> 稽古でやってみよう
              </p>
              <p className="text-sm text-stone-700 leading-relaxed">{tip.practice}</p>
            </div>
          </div>
        </div>

        {/* 前後のマスへ */}
        <div className="flex items-center justify-between border-t border-stone-100 px-3 py-2">
          <button onClick={() => onMove(-1)} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-stone-600 hover:bg-stone-100">
            <ChevronLeft className="h-4 w-4" /> {n === 1 ? 9 : n - 1}へ
          </button>
          <span className="text-xs text-stone-400">{n} / 9</span>
          <button onClick={() => onMove(1)} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-stone-600 hover:bg-stone-100">
            {n === 9 ? 1 : n + 1}へ <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
