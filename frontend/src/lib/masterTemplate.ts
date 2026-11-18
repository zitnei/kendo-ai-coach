// 八段の先生のお手本の型（骨格の数字だけ。動画は入っていない）を読み込んで、自分の打突と比べる。
// 型は C:\kendo-temp\player_ai\tools\build_master_template（手元）で、八段の先生の動画の骨格から作り、
// src/data/masterTemplate.json に置く。アプリに入っているので、どの端末でも同じお手本で比べられる。
import type { Frame } from './types';
import { compareWithMaster, type MasterComparison, type MasterTemplate } from './masterCompare';

let cache: Promise<MasterTemplate | null> | null = null;
export function loadMasterTemplate(): Promise<MasterTemplate | null> {
  if (!cache) {
    cache = import('@/data/masterTemplate.json')
      .then((m: any) => (m.default || m) as MasterTemplate)
      .catch(() => null);
  }
  return cache;
}

export async function compareWithMasters(frames: Frame[], self: 0 | 1): Promise<MasterComparison | null> {
  const tpl = await loadMasterTemplate();
  if (!tpl || !tpl.byTech?.all) return null;
  return compareWithMaster(frames, self, tpl);
}
