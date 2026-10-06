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
const SHEET_KEY = 'kendo_mental12_sheet_url';

/** 12項目の出どころ。指導者に見せるものなので、どこから来た枠組みかを画面に出す。 */
export const DIPCA_URL = 'https://www.saccess55.co.jp/kobetu/detail/dipca.html';

/** 既定のフォーム。端末ごとに変えたいときは画面から差し替えられる。 */
export const DEFAULT_FORM_URL =
  'https://docs.google.com/forms/d/e/1FAIpQLSf4Mn3czTPXNWyiTRHpNb5Vw8v3ic9zfbNnIE_nwQ9LMEpG1Q/viewform';

/**
 * 回答スプレッドシート（共有ドライブ「9DX利用者用 / 剣道AIコーチ」の中）。
 *
 * 共有ドライブの非公開ファイルは、ブラウザから直接は読めない（CORSで弾かれる）。
 * 既定ではこのリンクを開いていただき、CSVを落として取り込む。
 *
 * スプレッドシートを「ウェブに公開」すると
 *   https://docs.google.com/spreadsheets/d/e/<公開ID>/pub?output=csv
 * が取得できるようになる。その形式のURLを設定すれば、アプリが直接読む。
 * ただし公開するとURLを知る人は誰でも回答を見られる（選手名・自己評価が入る）。
 */
export const DEFAULT_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1xXYWkEb3BZlGOyIyVkYnWOVXaoNwiWPLaV8Au49VbmM/edit'
  + '?gid=1307422802#gid=1307422802';

export function loadSheetUrl(): string {
  try {
    return localStorage.getItem(SHEET_KEY) || DEFAULT_SHEET_URL;
  } catch {
    return DEFAULT_SHEET_URL;
  }
}

export function saveSheetUrl(url: string): void {
  try {
    localStorage.setItem(SHEET_KEY, url);
  } catch { /* 保存できなくても手動の取り込みは使える */ }
}

/** そのURLをアプリから直接読めるか（「ウェブに公開」されたCSVだけが読める）。 */
export function isFetchableCsv(url: string): boolean {
  return /docs\.google\.com\/spreadsheets\/d\//.test(url);
}

/**
 * スプレッドシートのURLから、CSVで取れるURLを作る。
 *
 * 1つのファイルに回答タブが複数あることがある（フォームを作り直すと増える）。
 * どのタブかは URL の gid で決まるので、それも引き継ぐ。
 * gid が無ければ先頭のタブになる。
 */
export function toCsvUrl(url: string): string {
  if (/output=csv|format=csv/.test(url)) return url;
  const m = url.match(/\/spreadsheets\/d\/(?:e\/)?([^/?#]+)/);
  if (!m) return url;
  const g = url.match(/[?&#]gid=(\d+)/);
  return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv`
    + (g ? `&gid=${g[1]}` : '');
}

/**
 * 公開CSVを取ってきて回答に直す。
 * 読めなければ理由を投げる（画面側が手順を案内する）。
 */
export async function fetchMental12FromSheet(url: string): Promise<Mental12Answer[]> {
  if (!isFetchableCsv(url)) {
    throw new Error('スプレッドシートのURLではありません。回答スプレッドシートのURLを設定してください。');
  }
  let res: Response;
  try {
    res = await fetch(toCsvUrl(url));
  } catch {
    // 非公開のままだとブラウザが弾く（CORS）。何をすればよいかを伝える
    throw new Error('共有設定が「リンクを知っている全員」になっているか確認してください。'
      + '非公開のままだとブラウザから読めません。');
  }
  if (!res.ok) throw new Error(`回答を取得できませんでした（${res.status}）`);
  return parseMental12Csv(await res.text());
}

export interface Mental12Answer {
  name: string;                       // 選手名（フォームに無ければ「回答1」など）
  values: Record<string, number>;     // key → 0〜100
  note?: string;                      // 自由記述（いま最も課題だと感じていること）
  savedAt: string;
  /** どの答え方か。dipca52 = 52問の検査ページ／simple12 = 1項目1問（フォーム・その場で答える） */
  method?: 'dipca52' | 'simple12';
  raw?: Record<string, number>;       // dipca52 のとき、各尺度の素点（4〜20）
  total?: number;                     // dipca52 のとき、12尺度の素点合計（48〜240）
  answers?: number[];                 // dipca52 のとき、52問の回答（1〜5）。採点表・図1・図2に使う
  lie?: number;                       // dipca52 のとき、Lie Scale の素点（4〜20）
}

/**
 * 【引退】市販の検査（DIPCA.3）の52問ページ。著作権の心配があるため 2026-10-06 に取り下げた。
 * いまは独自の「心の自己チェック（52問・6領域）」＝ public/kokoro-check.html を使う（lib/kokoro52.ts）。
 */
export const MENTAL_CHECK_PAGE = '/kokoro-check.html';

/**
 * 別のタブで回答が保存されたら知らせる。
 *
 * 検査ページは別タブで開く（同じタブで開くと、追加した動画が消えるため）。
 * そのページが localStorage に書いた瞬間、こちらのタブに storage イベントが届く。
 */
export function onMental12Saved(cb: (a: Mental12Answer) => void): () => void {
  const handler = (e: StorageEvent) => {
    if (e.key !== KEY || !e.newValue) return;
    try {
      cb(JSON.parse(e.newValue) as Mental12Answer);
    } catch { /* 壊れた値は無視する */ }
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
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

/** 見出しの [ ] の中身。Googleフォームのグリッドは「質問 [行ラベル]」になる。 */
function bracketLabel(header: string): string {
  const m = header.match(/\[([^\]]+)\]\s*$/);
  return m ? m[1].trim() : '';
}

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

  // ふつうの並び: 見出しに項目名が入り、答えが程度（「高い」「4」など）
  const byItem: Record<string, number> = {};
  for (const [key, word] of MATCH) {
    const i = header.findIndex((h) => h.includes(word));
    if (i >= 0 && !(key in byItem)) byItem[key] = i;
  }

  // 逆さの並び: 見出しが程度（[常にできる] [3] など）で、答えが項目名。
  // フォームのグリッドを縦横逆に作るとこうなる。実物がこの形だったので両対応にする。
  const levelCols: Array<[number, number]> = [];   // [列, その程度の点]
  for (let i = 0; i < header.length; i++) {
    const lab = bracketLabel(header[i]);
    if (!lab) continue;
    const sc = toScore(lab);
    if (sc !== null) levelCols.push([i, sc]);
  }

  const nameCol = header.findIndex((h) => h.includes('名前') || h.includes('選手名') || h.includes('氏名'));
  const noteCol = header.findIndex((h) => h.includes('課題'));
  const teamCol = header.findIndex((h) => h.includes('協調性') || h.includes('チームワーク'));

  return body.map((r, n) => {
    const values: Record<string, number> = {};

    for (const [key] of MATCH) {
      const i = byItem[key];
      if (i === undefined) continue;
      const v = toScore(r[i] ?? '');
      if (v !== null) values[key] = v;
    }

    // 逆さの並びを拾う。同じ項目が複数の程度に入っていたら平均を取る
    // （フォームの作りによっては、1つの項目を2か所に置けてしまうため）。
    const seen: Record<string, number[]> = {};
    for (const [i, sc] of levelCols) {
      const cell = (r[i] || '').trim();
      if (!cell) continue;
      for (const [key, word] of MATCH) {
        if (cell.includes(word)) {
          (seen[key] = seen[key] || []).push(sc);
          break;
        }
      }
    }
    for (const [key, arr] of Object.entries(seen)) {
      if (!(key in values)) values[key] = Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
    }

    // 協調性が線形目盛（左右にだけ言葉がある）のとき、言葉が入ることがある
    if (!('kyocho' in values) && teamCol >= 0) {
      const cell = (r[teamCol] || '').trim();
      const v = toScore(cell);
      if (v !== null) values.kyocho = v;
      else if (cell.includes('低い')) values.kyocho = 0;
      else if (cell.includes('協力')) values.kyocho = 100;
    }

    return {
      name: (nameCol >= 0 ? (r[nameCol] || '').trim() : '') || `回答${n + 1}`,
      values,
      note: noteCol >= 0 ? (r[noteCol] || '').trim() || undefined : undefined,
      savedAt: new Date().toISOString(),
    };
  });
}
