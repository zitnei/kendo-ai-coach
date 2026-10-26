// 選手のカードを横に並べて、スライドして見る。スマホは指で横にすべらせ、PCは左右の矢印でも動かせる。
import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function PlayerSlider({ children }: { children: React.ReactNode[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  const [pos, setPos] = useState(1);
  const count = children.length;

  const update = () => {
    const el = ref.current;
    if (!el) return;
    setAtStart(el.scrollLeft <= 4);
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 4);
    const first = el.firstElementChild as HTMLElement | null;
    const step = first ? first.offsetWidth + 12 : el.clientWidth;
    setPos(Math.min(count, Math.round(el.scrollLeft / step) + 1));
  };

  useEffect(() => {
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [count]);

  // マウスのホイール（上下）でも左右に動かす。端まで来たら、いつも通りページが上下に動く
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // 横ホイール・拡大はそのまま
      const canLeft = el.scrollLeft > 0;
      const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      if ((e.deltaY < 0 && !canLeft) || (e.deltaY > 0 && !canRight)) return;
      e.preventDefault();
      // カードの切れ目で止まる作りなので、ホイール1回で1枚ずつ動かす（続けて回したときは少し待つ）
      if (locked) return;
      locked = true;
      setTimeout(() => { locked = false; }, 300);
      const first = el.firstElementChild as HTMLElement | null;
      const step = first ? first.offsetWidth + 12 : el.clientWidth;
      el.scrollBy({ left: Math.sign(e.deltaY) * step, behavior: 'smooth' });
    };
    let locked = false;
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // 見えている幅の分だけ動かす（カードの切れ目でぴたっと止まる）
  const move = (dir: 1 | -1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.9, behavior: 'smooth' });
  };

  const arrow = 'absolute top-1/2 -translate-y-1/2 z-10 h-9 w-9 rounded-full bg-white/95 border border-stone-200 shadow flex items-center justify-center text-stone-600 hover:text-brand-600 disabled:opacity-0 disabled:pointer-events-none transition-opacity';

  return (
    <div>
      <div className="relative">
        <button type="button" aria-label="前の選手" className={`${arrow} -left-3`} disabled={atStart} onClick={() => move(-1)}>
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div
          ref={ref}
          onScroll={update}
          className="flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-2 [scrollbar-width:thin]"
        >
          {children.map((c, i) => (
            <div key={i} className="snap-start shrink-0 w-[85%] sm:w-[calc(50%-6px)]">
              {c}
            </div>
          ))}
        </div>
        <button type="button" aria-label="次の選手" className={`${arrow} -right-3`} disabled={atEnd} onClick={() => move(1)}>
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
      {count > 1 && (
        <p className="text-center text-xs text-stone-400 mt-1">{pos} / {count}人　← 横にスライド →</p>
      )}
    </div>
  );
}
