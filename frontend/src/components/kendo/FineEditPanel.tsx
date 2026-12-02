// 試合ビューアの「細かく直す」の操作パネル。計算は lib/poseEdit.ts、状態は MatchViewer が持つ。
import React from 'react';
import { ArrowUp, ArrowDown, ArrowLeft, ArrowRight, ZoomIn, ZoomOut, Maximize, Crosshair, Copy, Eye, EyeOff, Spline, UserPlus, ArrowLeftRight } from 'lucide-react';
import type { Pose } from '@/lib/types';
import { EDIT_JOINTS, JOINT_JP } from '@/lib/poseEdit';

const PLAYER = ['①', '②'];
const TEXT_COLORS = ['#15803d', '#0e7490'];
const base = 'flex h-8 items-center gap-1 rounded-lg border px-2 text-xs disabled:opacity-40';
const btn = base + ' border-amber-300 bg-white';
const onBtn = base + ' border-brand-600 bg-brand-600 font-bold text-white';
const pick = (active: boolean) => (active ? onBtn : btn);

export type FineSel = { k: 0 | 1; joint: string };

export default function FineEditPanel(p: {
  poses: (Pose | null)[];            // 今のコマの①②
  players: (0 | 1)[];                // 直せる選手（「自分だけ」の分析では①だけ）
  k: 0 | 1; onPlayer: (k: 0 | 1) => void;
  sel: FineSel | null; onSelect: (s: FineSel | null) => void;
  whole: boolean; onWhole: (v: boolean) => void;
  step: number; onStep: (n: number) => void;
  zoom: number; onZoom: (z: number) => void; onCenter: () => void;
  onNudge: (dx: number, dy: number) => void;
  onScale: (f: number) => void;
  onToggleHide: () => void;
  onCopy: (dir: -1 | 1) => void;
  onStand: () => void;
  ghost: boolean; onGhost: (v: boolean) => void;
  tweenFrom: string | null; onTweenStart: () => void; onTween: () => void; onTweenClear: () => void;
  lrSec: number; onLrSec: (n: number) => void; onSwapLR: (part: 'arms' | 'legs' | 'all') => void;
}) {
  const pose = p.poses[p.k];
  const joint: any = p.sel && p.sel.k === p.k ? pose?.[p.sel.joint] : null;
  const missing = !!p.sel && p.sel.k === p.k && !!pose && !joint;
  const canMove = !!pose && (p.whole || !!joint);
  const hidden = !!joint && (joint.visibility ?? 1) <= 0.3;
  return (
    <div className="space-y-1.5 rounded-lg border border-amber-300 bg-white/70 p-2" data-testid="fine-edit">
      {/* 拡大 */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-bold text-stone-700">拡大</span>
        <button className={btn} disabled={p.zoom <= 1} onClick={() => p.onZoom(p.zoom - 1)} aria-label="小さくする"><ZoomOut className="h-3.5 w-3.5" /></button>
        <span className="w-8 text-center text-xs tabular-nums" data-testid="fine-zoom">{p.zoom}倍</span>
        <button className={btn} disabled={p.zoom >= 6} onClick={() => p.onZoom(p.zoom + 1)} aria-label="大きくする"><ZoomIn className="h-3.5 w-3.5" /></button>
        <button className={btn} disabled={p.zoom <= 1} onClick={() => p.onZoom(1)}><Maximize className="h-3.5 w-3.5" />全体</button>
        <button className={btn} disabled={!pose} onClick={p.onCenter}><Crosshair className="h-3.5 w-3.5" />{PLAYER[p.k]}を真ん中に</button>
        {p.zoom > 1 && <span className="text-[11px] text-stone-500">何もない所を引っぱると、画面が動きます</span>}
      </div>

      {/* 直す選手・関節 */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-bold text-stone-700">直す選手</span>
        {p.players.map((k) => (
          <button key={k} className={`${pick(p.k === k)} font-bold`} style={p.k === k ? undefined : { color: TEXT_COLORS[k] }} onClick={() => p.onPlayer(k)}>{PLAYER[k]}</button>
        ))}
        <span className="w-1" />
        <button className={pick(!p.whole)} onClick={() => p.onWhole(false)}>関節を1つずつ</button>
        <button className={pick(p.whole)} onClick={() => p.onWhole(true)}>体ぜんぶ</button>
      </div>
      {!p.whole && (
        <div className="flex flex-wrap gap-1" data-testid="fine-joints">
          {EDIT_JOINTS.map((n) => {
            const j: any = pose?.[n], active = p.sel?.k === p.k && p.sel.joint === n;
            return (
              <button key={n} disabled={!pose} onClick={() => p.onSelect(active ? null : { k: p.k, joint: n })}
                className={`h-7 rounded-md border px-1.5 text-[11px] disabled:opacity-40 ${active ? 'border-yellow-500 bg-yellow-300 font-bold text-stone-900' : !j ? 'border-dashed border-stone-400 bg-white text-stone-400' : (j.visibility ?? 1) <= 0.3 ? 'border-stone-300 bg-stone-100 text-stone-500' : 'border-stone-300 bg-white text-stone-800'}`}>
                {JOINT_JP[n]}
              </button>
            );
          })}
          <span className="self-center text-[11px] text-stone-500">左右は選手本人から見た向き・点線は無い関節</span>
        </div>
      )}

      {/* 動かす */}
      {pose ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold text-stone-700">少しずつ動かす</span>
          {([[ArrowLeft, -1, 0, '左へ'], [ArrowUp, 0, -1, '上へ'], [ArrowDown, 0, 1, '下へ'], [ArrowRight, 1, 0, '右へ']] as const).map(([Icon, dx, dy, label]) => (
            <button key={label} className={`${btn} w-9 justify-center`} disabled={!canMove} onClick={() => p.onNudge(dx, dy)} aria-label={label}><Icon className="h-4 w-4" /></button>
          ))}
          {[1, 5].map((n) => (
            <button key={n} className={pick(p.step === n)} onClick={() => p.onStep(n)}>{n === 1 ? '細かく' : '大きく'}</button>
          ))}
          {p.whole ? (
            <>
              <button className={btn} onClick={() => p.onScale(1.03)}>体を大きく</button>
              <button className={btn} onClick={() => p.onScale(1 / 1.03)}>体を小さく</button>
            </>
          ) : joint ? (
            <button className={btn} onClick={p.onToggleHide}>{hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}{hidden ? 'この関節を出す' : 'この関節を隠す（見えていない）'}</button>
          ) : null}
          <span className="basis-full text-[11px] text-stone-500">
            {missing ? `${JOINT_JP[p.sel!.joint]}はまだありません。動画の上の、置きたい所を押してください。`
              : p.whole ? '体のどこかの丸を引っぱると、体ぜんぶが動きます。キーボードの矢印でも動きます。'
              : joint ? `${PLAYER[p.k]}の${JOINT_JP[p.sel!.joint]}を選んでいます。丸を引っぱるか、矢印で動かします（キーボードの矢印も使えます。Shift で大きく）。`
              : '動画の上の丸か、上の名前を押して、直す関節を選んでください。'}
          </span>
        </div>
      ) : (
        <p className="text-xs text-amber-900">このコマには{PLAYER[p.k]}の骨格がありません。下の「前のコマの形を写す」か「立った形を置く」で骨格を出してから直します。</p>
      )}

      {/* 左右の取り違え */}
      <div className="flex flex-wrap items-center gap-1.5" data-testid="fine-lr">
        <span className="text-xs font-bold text-stone-700">左右の取り違えを直す</span>
        <button className={btn} disabled={!pose} onClick={() => p.onSwapLR('arms')}><ArrowLeftRight className="h-3.5 w-3.5" />腕の左右</button>
        <button className={btn} disabled={!pose} onClick={() => p.onSwapLR('legs')}><ArrowLeftRight className="h-3.5 w-3.5" />脚の左右</button>
        <button className={btn} disabled={!pose} onClick={() => p.onSwapLR('all')}><ArrowLeftRight className="h-3.5 w-3.5" />腕と脚</button>
        {([[0, 'このコマだけ'], [1, 'ここから1秒'], [3, 'ここから3秒']] as const).map(([v, l]) => (
          <button key={v} className={pick(p.lrSec === v)} onClick={() => p.onLrSec(v)}>{l}</button>
        ))}
      </div>

      {/* コマをまたぐ */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button className={btn} onClick={() => p.onCopy(-1)}><Copy className="h-3.5 w-3.5" />前のコマの形を写す</button>
        <button className={btn} onClick={() => p.onCopy(1)}><Copy className="h-3.5 w-3.5" />次のコマの形を写す</button>
        {!pose && <button className={btn} onClick={p.onStand}><UserPlus className="h-3.5 w-3.5" />立った形を置く</button>}
        <label className="flex items-center gap-1 text-xs text-stone-600"><input type="checkbox" checked={p.ghost} onChange={(e) => p.onGhost(e.target.checked)} />前のコマをうすく出す</label>
      </div>
      <div className="flex flex-wrap items-center gap-1.5" data-testid="fine-tween">
        <span className="text-xs font-bold text-stone-700">間をつなぐ</span>
        {p.tweenFrom == null ? (
          <button className={btn} disabled={!pose} onClick={p.onTweenStart}><Spline className="h-3.5 w-3.5" />このコマを始まりにする</button>
        ) : (
          <>
            <span className="text-xs text-stone-700">始まり {p.tweenFrom}</span>
            <button className={onBtn} disabled={!pose} onClick={p.onTween}><Spline className="h-3.5 w-3.5" />始まりからここまでを、なめらかにつなぐ</button>
            <button className={btn} onClick={p.onTweenClear}>やめる</button>
          </>
        )}
        <span className="basis-full text-[11px] text-stone-500">直したコマを2つ作り、その間のコマをまとめて直します（始まりのコマ → ◀ ▶ で進む → 終わりのコマを直す → つなぐ）。</span>
      </div>
    </div>
  );
}
