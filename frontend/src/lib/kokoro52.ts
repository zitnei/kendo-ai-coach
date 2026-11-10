// 心の自己チェック（52問・6領域）をこの端末に覚えておく部分。
//
// 質問・領域・めやすは、剣道AIコーチが独自に作ったもの（市販の検査は使っていない）。
// 入力ページは frontend/public/kokoro-check.html（別タブで開き、送ると下のキーに保存される）。
//
// 点の決まり:
//   1問 1〜5点。領域の点は「問数〜問数×5」。
//   百分率 = （領域の点 − 問数）÷（問数×4）× 100 … 全部1で0％、全部5で100％。
//   合計の百分率を、心技体の「心」の点（0〜100）として使う。

import { authorizationHeaders, handleAuthExpired } from './api';
import { MENTAL12_DEF, type Mental12Answer } from './mental12';

const KEY = 'kendo_kokoro52';

/** 入力ページ（アプリと同じ場所に置いてある。この端末にだけ保存される） */
export const KOKORO_CHECK_PAGE = '/kokoro-check.html';

/**
 * 記録に残る52問のページ。GAS と同じページをアプリの場所に置いたもの（frontend/public/kokoro.html）。
 * GAS のURLは Google に2つ以上ログインしていると開けないため、こちらを使う。
 * 送ると剣道AIコーチのサーバーに残り（選手管理に名前で出る）、記録用スプレッドシートにも1行書かれる。
 * 元のGAS: https://script.google.com/macros/s/AKfycbz-J8hifwVtfeJPDq7VFSKZyRuj4sMMhoNCEUCmirynR5mpTZF4sDpksKGHD6c1TWAX/exec
 */
export const KOKORO_GAS_URL = '/kokoro.html';

/** 結果を預かっているサーバー（受検コードで取り出す） */
const INTAKE_BACKEND: string =
  (import.meta as any).env?.VITE_COMMENT_BACKEND
  || (import.meta as any).env?.VITE_POSE_BACKEND
  || 'https://133-18-141-81.sslip.io';

export interface IntakeResult {
  code: string;
  mental: Kokoro52Answer | null;
  /** サーバーで作られたAIコメント（心・技・体・総合）。あれば画面に出せる */
  comments: Record<string, string> | null;
  fitness: unknown | null;
}

/** 受検コードで、GASから送られた結果を取り出す */
export async function fetchByCode(code: string): Promise<IntakeResult> {
  const c = code.trim().toUpperCase();
  if (!/^[0-9A-Z]{4,12}$/.test(c)) throw new Error('受検コードは英数字です。画面に出たとおりに入れてください。');
  const headers = authorizationHeaders();
  if (!headers) throw new Error('ログインしてください。');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(`${INTAKE_BACKEND}/intake/${encodeURIComponent(c)}`, { headers, signal: ctl.signal });
    handleAuthExpired(res);
    if (res.status === 404) throw new Error('その受検コードの結果が見つかりませんでした。コードをお確かめください。');
    if (!res.ok) throw new Error(`サーバーから取り出せませんでした（${res.status}）。`);
    const body = await res.json();
    const m = body?.mental?.data ?? null;
    return {
      code: body?.code || c,
      mental: isAnswer(m) ? m : null,
      comments: body?.mental?.comments ?? null,
      fitness: body?.fitness?.data ?? null,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** 取り込んだ回答を、この端末にも覚えておく（次の分析で使う） */
export function saveKokoro52(a: Kokoro52Answer): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(a));
  } catch { /* 保存できなくても、その場の分析には使える */ }
}

export interface Kokoro52Area {
  key: string;
  name: string;
  score: number;      // 領域の点（問数〜問数×5）
  max: number;        // 満点（問数×5）
  pct: number;        // 0〜100 に直した値
  level: string;      // このシートのめやす
}

export interface Kokoro52Answer {
  method: 'kokoro52';
  name: string;
  total: number;      // 合計（52〜260）
  maxTotal: number;   // 260
  pct: number;        // 0〜100
  areas: Kokoro52Area[];
  answers?: number[]; // 52問の答え（1〜5）
  /** 送る前に答える12項目の自己評価（key → 1〜5）。key はメンタル12要素と同じ */
  self12?: Record<string, number>;
  note?: string;
  at?: string;
}

/**
 * 52問のシートで答えた12項目（1〜5）を、メンタル12要素の答え（0〜100）に直す。
 * 5→100・4→75・3→50・2→25・1→0（Googleフォームの取り込みと同じ）。無ければ null。
 */
export function mental12FromKokoro(a: Kokoro52Answer | null | undefined): Mental12Answer | null {
  const s = a?.self12;
  if (!a || !s || typeof s !== 'object') return null;
  const values: Record<string, number> = {};
  for (const d of MENTAL12_DEF) {
    const v = Number(s[d.key]);
    if (v >= 1 && v <= 5) values[d.key] = Math.round((v - 1) * 25);
  }
  if (!Object.keys(values).length) return null;
  return {
    name: a.name,
    values,
    note: a.note || undefined,
    savedAt: a.at || new Date().toISOString(),
    method: 'simple12',
  };
}

function isAnswer(x: unknown): x is Kokoro52Answer {
  const a = x as Kokoro52Answer;
  return !!a && typeof a === 'object' && Array.isArray(a.areas) && typeof a.pct === 'number';
}

export function loadKokoro52(): Kokoro52Answer | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return isAnswer(v) ? v : null;
  } catch {
    return null;
  }
}

export function clearKokoro52(): void {
  try {
    localStorage.removeItem(KEY);
  } catch { /* 消せなくても画面は動く */ }
}

/** 別タブで答えて保存されたら教える（同じ端末の別タブからの storage イベント） */
export function onKokoro52Saved(fn: (a: Kokoro52Answer) => void): () => void {
  const h = (e: StorageEvent) => {
    if (e.key !== KEY || !e.newValue) return;
    try {
      const v = JSON.parse(e.newValue);
      if (isAnswer(v)) fn(v);
    } catch { /* 壊れた値は無視する */ }
  };
  window.addEventListener('storage', h);
  return () => window.removeEventListener('storage', h);
}

/**
 * 記録シート（kokoro.html / karada.html）を別のタブで送ると、受検コードを知らせてくる。
 * kind は 'mental'（心）か 'fitness'（体）。コードを手で打たずに取り込むために使う。
 */
export function onIntakeCode(kind: 'mental' | 'fitness', fn: (code: string) => void): () => void {
  const h = (e: StorageEvent) => {
    if (e.key !== 'kendo_intake_code' || !e.newValue) return;
    try {
      const v = JSON.parse(e.newValue);
      if (v?.kind === kind && typeof v.code === 'string') fn(v.code);
    } catch { /* 壊れた値は無視する */ }
  };
  window.addEventListener('storage', h);
  return () => window.removeEventListener('storage', h);
}

/** いちばん高い領域・低い領域（百分率で比べる） */
export function highLow(a: Kokoro52Answer): { high: Kokoro52Area | null; low: Kokoro52Area | null } {
  const sorted = [...a.areas].sort((x, y) => y.pct - x.pct);
  return { high: sorted[0] ?? null, low: sorted[sorted.length - 1] ?? null };
}

/** AIに渡す「事実」。名前は入れない（アプリ全体の決まり） */
export function kokoro52Facts(a: Kokoro52Answer) {
  const { high, low } = highLow(a);
  return {
    検査: '剣道AIコーチ 心の自己チェック（52問・6領域）',
    合計点: a.total,
    満点: a.maxTotal,
    合計の百分率: a.pct,
    因子: a.areas.map((x) => ({ 領域: x.name, 点: x.score, 満点: x.max, 百分率: x.pct, めやす: x.level })),
    いちばん高い因子: high ? { 因子: high.name, 点: high.score, 満点: high.max, 百分率: high.pct } : null,
    いちばん低い因子: low ? { 因子: low.name, 点: low.score, 満点: low.max, 百分率: low.pct } : null,
    注意: '全国平均や合格の基準はない。点はこのシートの中だけの目安（1問1〜5点、合計52〜260点、百分率は0〜100）',
  };
}
