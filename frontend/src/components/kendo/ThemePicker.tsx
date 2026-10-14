// ヘッダーの「デザイン」ボタン。押すと 元の色・金・黒・加賀五彩 から選べる（lib/theme.ts）。
import React, { useEffect, useRef, useState } from 'react';
import { Palette, Check } from 'lucide-react';
import { THEMES, type Theme } from '@/lib/theme';

export default function ThemePicker({ theme, onChange }: { theme: Theme; onChange: (t: Theme) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const current = THEMES.find((t) => t.key === theme) ?? THEMES[0];

  // 外を押したら閉じる
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="デザインを変える"
        className="theme-btn inline-flex items-center gap-1.5 rounded-full border border-[#c9a24a] bg-white/85 px-2.5 sm:px-3 py-1 text-xs font-semibold text-[#7a5512] shadow-sm hover:bg-white"
      >
        <Palette className="h-3.5 w-3.5" />
        <span className="h-3.5 w-3.5 rounded-full border border-black/15" style={{ backgroundImage: current.swatch }} />
        <span className="hidden sm:inline">デザイン：{current.label}</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-2 w-44 rounded-xl border border-stone-200 bg-white p-1.5 shadow-xl z-[60]">
          {THEMES.map((t) => (
            <button
              key={t.key}
              role="menuitemradio"
              aria-checked={theme === t.key}
              onClick={() => { onChange(t.key); setOpen(false); }}
              className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-left text-stone-700 hover:bg-stone-100 ${theme === t.key ? 'bg-stone-50 font-semibold' : ''}`}
            >
              <span className="h-5 w-8 shrink-0 rounded-md border border-black/10" style={{ backgroundImage: t.swatch }} />
              <span className="flex-1">{t.label}</span>
              {theme === t.key && <Check className="h-4 w-4 text-brand-600" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
