// 骨格が出ていないコマで、その選手が「どのあたりに居るか」を前後のコマからつないで出す。
//
// 使い道は「打てる距離かどうか」だけ。骨格（関節）は作らないので、構えや打ちを読むのには使わない。
// 正解のある試合6本で確かめた（2026-12-02）:
//  - 相手を消して前後からつなぐ模擬: すき間 0.5〜20秒で、距離の判定は 99.2〜99.8% 一致
//  - 実際に相手の骨格が出ていなかったコマ（正解の枠がある25件、すき間 0.2〜11.5秒）: 25件すべて一致
// 片側にしか見えているコマが無いとき（入場の前・退場のあと）は、確かめようがないので出さない。
import type { Frame } from './types';

export type Pt = { x: number; y: number };

/** これより長いすき間はつながない（確かめた実際のすき間は 11.5秒まで） */
export const POSITION_GAP_MAX_SEC = 12;

function poseOf(f: any, k: number): any | null {
  if (!f) return null;
  if (Array.isArray(f.poses)) return f.poses[k] ?? null;
  return k === 0 && (f.nose || f.left_hip) ? f : null;
}

const num = (j: any) => j && typeof j.x === 'number' && typeof j.y === 'number';

/** 腰の真ん中（片方しか無ければその腰） */
export function hipCenter(p: any): Pt | null {
  if (!p) return null;
  const l = num(p.left_hip) ? p.left_hip : null, r = num(p.right_hip) ? p.right_hip : null;
  if (l && r) return { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2 };
  const one = l || r;
  return one ? { x: one.x, y: one.y } : null;
}

export interface PositionTrack {
  /** そのコマの位置。骨格があればその腰、無ければ前後からつないだ位置、分からなければ null */
  pos: (Pt | null)[];
  /** 前後からつないだ位置か（骨格から取った位置は false） */
  estimated: boolean[];
}

/**
 * 選手 k の位置を、全部のコマについて出す。
 * 骨格の無いコマは、前と後ろの両方に骨格のあるコマがあり、間が maxGapSec 以内のときだけつなぐ。
 * 画面の外（out_of_view）・試合が写っていない（not_filmed）コマ、映像の切り替え（cut）をまたぐすき間はつながない。
 */
export function estimatePositions(frames: Frame[] | null | undefined, k: 0 | 1, fps = 10, maxGapSec = POSITION_GAP_MAX_SEC): PositionTrack {
  const n = frames?.length ?? 0;
  const pos: (Pt | null)[] = new Array(n).fill(null);
  const estimated: boolean[] = new Array(n).fill(false);
  if (!frames || !n) return { pos, estimated };
  for (let i = 0; i < n; i++) pos[i] = hipCenter(poseOf(frames[i], k));
  const maxGap = Math.max(1, Math.round(maxGapSec * (fps || 10)));
  const blocked = (i: number) => {
    const st = (frames[i] as any)?.status?.[k];
    return st === 'out_of_view' || st === 'not_filmed';
  };
  let a = -1;
  for (let b = 0; b < n; b++) {
    if (!pos[b] || estimated[b]) continue;
    if (a >= 0 && b - a > 1 && b - a - 1 <= maxGap) {
      let ok = true;
      for (let i = a + 1; i <= b && ok; i++) if ((frames[i] as any)?.cut || (i < b && blocked(i))) ok = false;
      if (ok) {
        const A = pos[a] as Pt, B = pos[b] as Pt;
        for (let i = a + 1; i < b; i++) {
          const t = (i - a) / (b - a);
          pos[i] = { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t };
          estimated[i] = true;
        }
      }
    }
    a = b;
  }
  return { pos, estimated };
}
