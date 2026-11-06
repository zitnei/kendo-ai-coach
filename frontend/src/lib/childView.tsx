import React, { createContext, useContext } from 'react';
import { ageBandOf, isChildBand, type AgeBand } from './ageProfile';

// 分析結果を、見る人の年代に合わせて出し分けるための決まり。
//  - kids（小学生・こどもモード）: 大きなカード1枚を中心に、やさしい言葉・ふりがな。細かい結果は「おうちの人・先生むけ」にたたむ
//  - noNumbers（小学生・中学生・こどもモード）: 八段の先生との近さを数字で出さない（◎○△の印にする）
//    数字がかけ離れていて、やる気を下げるため（決まり: lib/ageProfile.ts の CHILD_EIGHT_DAN_NOTE）
export interface ChildView { band: AgeBand; kids: boolean; noNumbers: boolean }

export function childViewOf(opts: { age?: number | string | null; ageCategory?: string | null; kidsMode: boolean }): ChildView {
  const band = ageBandOf(opts.age ?? null);
  // 年が分からず「子供」とだけ分かるときは、小学生として扱う（言いすぎより、やさしすぎの方が安全）
  const elementary = band === 'elementary' || (band === 'general' && opts.ageCategory === 'child');
  const kids = opts.kidsMode || elementary;
  return { band, kids, noNumbers: kids || isChildBand(band) };
}

const Ctx = createContext<ChildView>({ band: 'general', kids: false, noNumbers: false });
export const ChildViewProvider = Ctx.Provider;
export const useChildView = () => useContext(Ctx);

/** 近さ（0〜100）を、数字の代わりの印にする */
export function closeMark(v: number | null | undefined): { mark: string; word: string } {
  if (v == null) return { mark: '－', word: 'わからない' };
  if (v >= 85) return { mark: '◎', word: 'とても ちかい' };
  if (v >= 70) return { mark: '○', word: 'ちかい' };
  return { mark: '△', word: 'もう すこし' };
}
