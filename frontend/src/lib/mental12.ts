// メンタル12要素のチェックリストを、この端末に覚えておく部分。
//
// 12項目は映像からは測れない（面をつけていて視線が見えず、心の状態を示す
// 手がかりが1カメラの映像に写っていない）。本人か指導者に答えていただいた
// 値を「事実」として扱い、映像から測れたことと並べて出す。
//
// 答えは Google フォーム「剣道メンタルセルフチェック」で集める。
// 実物のフォームは選択肢が質問群ごとに違う（数字1〜5・4段階・5段階の3種類）。
// 列の位置ではなく**項目名**で対応づけるので、フォームに質問を足しても壊れない。
import { MENTAL12_DEF } from './matchAnalysis';

export { MENTAL12_DEF };

const KEY = 'kendo_mental12';
const URL_KEY = 'kendo_mental12_form_url';

/** 既定のフォーム。端末ごとに変えたいときは画面から差し替えられる。 */
export const DEFAULT_FORM_URL =
  'https://docs.google.com/forms/d/e/1FAIpQLSdpEX9fYH7LGcWUSO_fuHHza6QLwlm15r7R7iyFXKBX7Q8Rfg/viewform';

export interface Mental12Answer {
  name: string;                       // 選手名（フォームに無ければ「回答1」など）
  values: Record<string, number>;     // key → 0〜100
  note?: string;                      // 自由記述（いま最も課題だと感じていること）
  savedAt: string;
}

/** CSVの見出しから項目を見つけるための言葉。フォームの行ラベルと合わせてある。 */
const MATCH: Array<[string, string]> = [
  ['nintai', '忍耐力'],
  ['toso', '闘争心'],
  ['jitsugen', '自己実現意欲'],
  ['shori', '勝利意欲'],
  ['control', '自己コントロール力'],
  ['relax', 'リラックス力'],
  ['shuchu', '集中力'],
  ['jishin', '自信'],
  ['ketsudan', '決断力'],
  ['yosoku', '予測力'],
  ['handan', '判断力'],
  ['kyocho', '協調性'],
];

/**
 * 答えを 0〜100 に直す。
 *
 * フォームは質問群ごとに選択肢が違う（数字1〜5／4段階／5段階）。
 * どれで答えても同じ尺度に載るよう、言葉ごとに割り当てる。
 */
const ANSWER_SCORE: Record<string, number> = {
  // 自己コントロール（4段階）
  '常にできる': 100, '時々できる': 67, 'あまりできない': 33, '全くできない': 0,
  // 実力発揮（5段階）
  '非常に高い': 100, '高い': 75, '普通': 50, '低い': 25, '非常に低い': 0,
  // 戦略（5段階）
  '非常に得意': 100, '得意': 75, 'どちらとも言えない': 50, '苦手': 25, '非常に苦手': 0,
};

export function toScore(v: string): number | null {
  const t = String(v ?? '').trim();
  if (!t) return null;
  if (t in ANSWER_SCORE) return ANSWER_SCORE[t];
  const x = Number(t);
  if (Number.isFinite(x) && x >= 1 && x <= 5) return Math.round(((x - 1) / 4) * 100);
  return null;
}

export function loadMental12(): Mental12Answer | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Mental12Answer) : null;
  } catch {
    return null;      // 端末の設定で localStorage が使えなくても、分析は続けられる
  }
}

export function saveMental12(a: Mental12Answer): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(a));
  } catch { /* 保存できなくても分析は続けられる */ }
}

export function clearMental12(): void {
  try {
    localStorage.removeItem(KEY);
  } catch { /* 同上 */ }
}

export function loadFormUrl(): string {
  try {
    return localStorage.getItem(URL_KEY) || DEFAULT_FORM_URL;
  } catch {
    return DEFAULT_FORM_URL;
  }
}

export function saveFormUrl(url: string): void {
  try {
    localStorage.setItem(URL_KEY, url);
  } catch { /* 同上 */ }
}

/** 引用符に対応した最小限のCSV読み取り。Googleフォームの書き出しはこれで足りる。 */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v !== ''));
}

/**
 * Googleフォームの書き出しCSVから、12項目の回答を取り出す。
 *
 * 列の位置は数えない。見出しに項目名（忍耐力・闘争心…）が含まれる列を探す。
 * Googleフォームのグリッドは「質問文 [行ラベル]」という見出しになるので、
 * 行ラベルで確実に見つかる。質問を足しても並べ替えても壊れない。
 */
export function parseMental12Csv(text: string): Mental12Answer[] {
  const rows = parseCsv(text.replace(/^﻿/, ''));
  if (rows.length < 2) return [];
  const [header, ...body] = rows;

  const col: Record<string, number> = {};
  for (const [key, word] of MATCH) {
    // 「自信」は「自信がある」等にも当たりうるので、後から見つかった方で上書きしない
    const i = header.findIndex((h) => h.includes(word));
    if (i >= 0 && !(key in col)) col[key] = i;
  }
  if (Object.keys(col).length === 0) return [];

  const nameCol = header.findIndex((h) => h.includes('名前') || h.includes('選手名') || h.includes('氏名'));
  const noteCol = header.findIndex((h) => h.includes('課題'));

  return body.map((r, n) => {
    const values: Record<string, number> = {};
    for (const [key] of MATCH) {
      const i = col[key];
      if (i === undefined) continue;
      const v = toScore(r[i] ?? '');
      if (v !== null) values[key] = v;
    }
    return {
      name: (nameCol >= 0 ? (r[nameCol] || '').trim() : '') || `回答${n + 1}`,
      values,
      note: noteCol >= 0 ? (r[noteCol] || '').trim() || undefined : undefined,
      savedAt: new Date().toISOString(),
    };
  });
}
