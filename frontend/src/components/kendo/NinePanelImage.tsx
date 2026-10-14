// 「9つのこと」のイラスト。1〜9のマスを押すと、Lightbox2 でそのマスを拡大し、下に詳しい説明を出す。
// ・拡大の絵は scripts/make_byage_panels.py で切り出したもの（public/illustrations/by-age/panels/）
// ・マスの位置と説明は lib/byAgeTips.ts
// ・同じイラストの1〜9は、Lightbox2 の左右の矢印で行き来できる
import React from 'react';
import { Maximize2 } from 'lucide-react';
import lightbox from '@/lib/lightbox2';
import { panelRect, TIPS, type Tip, type TipLevel } from '@/lib/byAgeTips';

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

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Lightbox2 の絵の下に出す説明（HTML）。中身はこのアプリの固定の文だけ */
function tipHtml(n: number, tip: Tip): string {
  return `<div class="kd-tip">`
    + `<p class="kd-tip-title"><span class="kd-tip-no">${n}</span>${esc(tip.title)}</p>`
    + `<ul>${tip.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`
    + `<p class="kd-tip-practice"><b>稽古でやってみよう</b>${esc(tip.practice)}</p>`
    + `</div>`;
}

// マスを開くときは、下の説明も画面に収まるよう、絵の高さを画面の半分ほどにする。
// 絵の全体を開くときは、画面いっぱいまで使う（Lightbox2 の設定は開く直前に切り替える）
const forPanel = () => lightbox.option({ maxHeight: Math.max(220, Math.round(window.innerHeight * 0.5)) });
const forWhole = () => lightbox.option({ maxHeight: 100000 });

export default function NinePanelImage({ file, alt, level, eager, onError, album, title }: Props) {
  const src = `/illustrations/by-age/${file}`;
  const has = !!panelRect(file, 1);
  const stem = file.replace(/\.webp$/, '');

  return (
    <div>
      <div className="relative">
        <img
          src={src}
          alt={alt}
          className="w-full rounded-xl border border-stone-100 bg-white object-contain"
          loading={eager ? 'eager' : 'lazy'}
          onError={onError}
        />
        {/* 9つのマスの上に、押せる透明のリンクを重ねる（Lightbox2 で開く） */}
        {has && Array.from({ length: 9 }, (_, i) => i + 1).map((n) => {
          const [l, t, w, h] = panelRect(file, n)!;
          const tip = TIPS[level][n - 1];
          return (
            <a
              key={n}
              href={`/illustrations/by-age/panels/${stem}-${n}.webp`}
              data-lightbox={`panels-${stem}`}
              data-title={tipHtml(n, tip)}
              onClick={forPanel}
              title={`${n}. ${tip.title}（押すと拡大して説明）`}
              aria-label={`${n}番を拡大して説明を見る`}
              className="absolute rounded-lg outline-none transition-all hover:bg-white/10 hover:ring-4 hover:ring-[#c9a24a]/80 focus-visible:ring-4 focus-visible:ring-[#c9a24a]"
              style={{ left: `${l * 100}%`, top: `${t * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}
            />
          );
        })}
      </div>
      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-stone-400">
        {has && <span>1〜9のマスを押すと、拡大して詳しく説明します</span>}
        {/* 絵の全体も Lightbox2 で開く（lib/lightbox2.ts） */}
        <a href={src} data-lightbox={album} data-title={esc(title)} onClick={forWhole} className="ml-auto flex items-center gap-0.5 hover:text-brand-600">
          絵を大きく表示 <Maximize2 className="h-3 w-3" />
        </a>
      </div>
    </div>
  );
}
