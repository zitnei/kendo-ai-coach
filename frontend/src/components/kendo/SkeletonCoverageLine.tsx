import React from 'react';
import type { Frame } from '@/lib/types';

/**
 * 骨格を出せたコマの割合（動画全体が分母）。選手ごと。
 * 知っている動画かどうかに関係なく、同じ計算で出す。
 * 「見つけられなかった区間」を分母から外すと、追えなかった動画ほど数字が良く見えるので外さない。
 */
export function skeletonCoverage(frames?: Frame[] | null) {
  const total = frames?.length || 0;
  if (!total) return null;
  const shown = [0, 0];
  const measured = [0, 0];
  let players = 1;
  for (const f of frames as any[]) {
    const poses = Array.isArray(f?.poses) ? f.poses : null;
    const status = Array.isArray(f?.status) ? f.status : null;
    if (poses && poses.length > 1) players = 2;
    for (let i = 0; i < 2; i++) {
      // 古い形式（poses が無く、関節が frame 直下）は選手①として数える
      const p = poses ? poses[i] : (i === 0 && f?.nose ? f : null);
      if (!p) continue;
      shown[i] += 1;
      if (!status || status[i] !== 'interpolated') measured[i] += 1;
    }
  }
  const pct = (n: number) => Math.round((n / total) * 100);
  return {
    total,
    players: shown[1] > 0 ? 2 : players,
    shownRate: shown.map(pct),
    measuredRate: measured.map(pct),
  };
}

/** アップロード画面で、抽出した骨格がどれだけ出ているかを1行で見せる。 */
export default function SkeletonCoverageLine({ frames }: { frames?: Frame[] | null }) {
  const c = skeletonCoverage(frames);
  if (!c) return null;
  const items = Array.from({ length: c.players }, (_, i) => i);
  return (
    <p className="text-sm md:text-xs text-stone-600 px-1 leading-relaxed">
      骨格が出ているコマ（動画全体）:{' '}
      {items.map((i) => (
        <span key={i} className={`font-semibold mr-2 ${c.shownRate[i] < 50 ? 'text-red-600' : 'text-brand-700'}`}>
          {c.players === 2 ? (i === 0 ? '①' : '②') : ''}{c.shownRate[i]}%
          {c.measuredRate[i] !== c.shownRate[i] && (
            <span className="font-normal text-stone-400">（実測{c.measuredRate[i]}%）</span>
          )}
        </span>
      ))}
      {items.some((i) => c.shownRate[i] < 50) && (
        <span className="block text-stone-400">
          半分以上のコマで骨格が出ていません（重なった場面・見つけられなかった場面は、誤った骨格を出さないよう消しています）。
        </span>
      )}
    </p>
  );
}
