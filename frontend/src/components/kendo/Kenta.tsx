// チュートリアルの案内役「けんたくん」（防具をつけた剣道の子ども）。SVG で描いた絵
import React from 'react';

export default function Kenta({ className = 'w-24 h-24' }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" className={className} role="img" aria-label="案内役のけんたくん">
      {/* 竹刀 */}
      <line x1="86" y1="96" x2="112" y2="18" stroke="#c89b4a" strokeWidth="5" strokeLinecap="round" />
      <line x1="83" y1="88" x2="91" y2="91" stroke="#7a4a1c" strokeWidth="6" strokeLinecap="round" />
      {/* 胴・袴 */}
      <path d="M30 78 Q60 66 90 78 L94 112 Q60 120 26 112 Z" fill="#1f2f4f" />
      <path d="M34 76 Q60 64 86 76 L84 96 Q60 104 36 96 Z" fill="#7a3b1e" />
      <path d="M40 80 Q60 72 80 80" stroke="#d9a75a" strokeWidth="2.5" fill="none" />
      {/* 小手 */}
      <circle cx="86" cy="90" r="9" fill="#1f2f4f" />
      <circle cx="34" cy="92" r="9" fill="#1f2f4f" />
      {/* 面（頭） */}
      <circle cx="60" cy="44" r="34" fill="#22345a" />
      <ellipse cx="60" cy="48" rx="24" ry="25" fill="#f6d2b0" />
      {/* 目と口 */}
      <circle cx="51" cy="47" r="3.6" fill="#1a1c20" />
      <circle cx="69" cy="47" r="3.6" fill="#1a1c20" />
      <circle cx="52.2" cy="45.8" r="1.2" fill="#fff" />
      <circle cx="70.2" cy="45.8" r="1.2" fill="#fff" />
      <path d="M53 58 Q60 64 67 58" stroke="#a24d2b" strokeWidth="2.6" fill="none" strokeLinecap="round" />
      <circle cx="45" cy="55" r="3.5" fill="#f3a7a0" opacity=".7" />
      <circle cx="75" cy="55" r="3.5" fill="#f3a7a0" opacity=".7" />
      {/* 面金（たての線と横の線） */}
      <g stroke="#cfd6e3" strokeWidth="1.6" opacity=".9">
        <line x1="60" y1="23" x2="60" y2="73" />
        {[30, 37, 44, 51, 58, 65].map((y) => <line key={y} x1={60 - Math.sqrt(Math.max(0, 600 - (y - 48) ** 2))} y1={y} x2={60 + Math.sqrt(Math.max(0, 600 - (y - 48) ** 2))} y2={y} />)}
      </g>
      {/* 面ひも */}
      <path d="M93 40 Q104 46 100 60" stroke="#c0392b" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M27 40 Q16 46 20 60" stroke="#c0392b" strokeWidth="3" fill="none" strokeLinecap="round" />
    </svg>
  );
}
