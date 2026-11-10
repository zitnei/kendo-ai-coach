// GAS（心の52問・体の記録シート）で答えた人を、選手管理に自動で出す部分。
//
// ・サーバーの /intake-players が、名前ごとに「いちばん新しい心・体の結果」を返す
// ・選手管理を開くと、まだ登録されていない名前を選手として自動登録する
// ・選手の「アップロード」を押すと、その人の心・体をこの端末に入れてから動画アップロードを開く
//   （ほかの人の結果が混ざらないよう、その人に無いものは消しておく）
//
// 受検コードは使わない。一覧はログインした人に見える選手の分だけを受け取る。
import type { Player } from './types';
import { authorizationHeaders, handleAuthExpired } from './api';
import { savePlayer, listPlayers } from './store';
import { isDemoId } from './demoSeed';
import { saveKokoro52, clearKokoro52, mental12FromKokoro, type Kokoro52Answer } from './kokoro52';
import { entryFromGas, saveFitness, clearFitness } from './fitnessStore';
import { clearMental12, saveMental12 } from './mental12';

const BACKEND: string =
  (import.meta as any).env?.VITE_COMMENT_BACKEND
  || (import.meta as any).env?.VITE_POSE_BACKEND
  || 'https://133-18-141-81.sslip.io';

/** 選手管理で消した名前（自動登録で生き返らせないため） */
const HIDDEN_KEY = 'kendo_intake_hidden';
/** いま動画アップロードで使っている選手の名前 */
const CURRENT_KEY = 'kendo_upload_player';

export interface IntakePart {
  code?: string;
  data: any;
  comments?: Record<string, string> | null;
  at: number;
}

export interface IntakePlayer {
  name: string;
  mental: IntakePart | null;
  fitness: IntakePart | null;
  updated: number;
}

/** 名前のゆれ（全角・半角、空白）をそろえる。サーバーの _name_key と同じ決まり */
export function nameKey(name: unknown): string {
  return String(name ?? '').normalize('NFKC').replace(/\s+/g, '');
}

export async function fetchIntakePlayers(): Promise<IntakePlayer[]> {
  const headers = authorizationHeaders();
  if (!headers) throw new Error('ログインしてください。');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(`${BACKEND}/intake-players`, { headers, signal: ctl.signal });
    handleAuthExpired(res);
    if (!res.ok) throw new Error(`サーバーから取り出せませんでした（${res.status}）`);
    const body = await res.json();
    return Array.isArray(body?.players) ? body.players : [];
  } finally {
    clearTimeout(timer);
  }
}

function loadHidden(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** 選手管理で消したとき呼ぶ。同じ名前は自動登録しない */
export function hideIntakeName(name: unknown): void {
  const k = nameKey(name);
  if (!k) return;
  try {
    const list = loadHidden();
    if (!list.includes(k)) localStorage.setItem(HIDDEN_KEY, JSON.stringify([...list, k]));
  } catch { /* 覚えられなくても、消すこと自体はできる */ }
}

/** 手で登録し直したときは、また自動で出してよい */
export function unhideIntakeName(name: unknown): void {
  const k = nameKey(name);
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(loadHidden().filter((x) => x !== k)));
  } catch { /* 同上 */ }
}

/** 選手管理で消したために、自動登録しないようにしている人（心・体の結果がある人だけ） */
export function hiddenIntakePeople(intake: IntakePlayer[]): IntakePlayer[] {
  const hidden = new Set(loadHidden());
  return intake.filter((ip) => hidden.has(nameKey(ip.name)));
}

/**
 * まだ選手管理に無い名前を、選手として登録する。登録した人数を返す。
 * 年齢・性別は体の記録にあれば入れる（心の52問には無い）。
 */
export async function registerMissingPlayers(players: Player[], intake: IntakePlayer[]): Promise<number> {
  // サンプル選手（「（例）」）が一覧に出ているときは、同じ名前をもう1人作らない
  const have = new Set(players.map((p) => nameKey(p.name)));
  const hidden = new Set(loadHidden());
  let added = 0;
  for (const ip of intake) {
    const k = nameKey(ip.name);
    if (!k || have.has(k) || hidden.has(k)) continue;
    const f = ip.fitness?.data;
    const row: Partial<Player> = { name: String(ip.name).trim() };
    if (f && Number.isFinite(Number(f.age)) && Number(f.age) > 0) row.age = Number(f.age);
    if (f && (f.sex === 'male' || f.sex === 'female')) row.gender = f.sex;
    await savePlayer(row);
    have.add(k);
    added++;
  }
  return added;
}

/** 選手名から、サーバーにあるその人の結果を探す */
export function findIntake(intake: IntakePlayer[], name: unknown): IntakePlayer | null {
  const k = nameKey(name);
  return intake.find((x) => nameKey(x.name) === k) ?? null;
}

function isKokoro(x: any): x is Kokoro52Answer {
  return !!x && Array.isArray(x.areas) && typeof x.pct === 'number';
}

/**
 * 動画アップロードの前に、その選手の心・体をこの端末に入れる。
 * その人に無いものは消す（前に使った別の人の結果で分析しないため）。
 */
export function prepareUploadFor(name: string, ip: IntakePlayer | null, playerId?: string): { mental: boolean; fitness: boolean } {
  clearMental12();
  const m = ip?.mental?.data;
  if (isKokoro(m)) saveKokoro52(m); else clearKokoro52();
  // 52問のシートで12項目にも答えていれば、メンタル12要素として使う
  const m12 = isKokoro(m) ? mental12FromKokoro(m) : null;
  if (m12) saveMental12(m12);
  const f = ip?.fitness?.data ? entryFromGas(ip.fitness.data) : null;
  if (f) saveFitness(f); else clearFitness();
  try { sessionStorage.setItem(CURRENT_KEY, JSON.stringify({ id: playerId || undefined, name })); } catch { /* 名前の表示が出ないだけ */ }
  return { mental: isKokoro(m), fitness: !!f };
}

export interface UploadPlayer { id?: string; name: string }

/** 動画アップロードで使っている選手。以前の「名前だけ」の保存形式も読める。 */
export function currentUploadPlayer(): UploadPlayer | null {
  try {
    const raw = sessionStorage.getItem(CURRENT_KEY);
    if (!raw) return null;
    try {
      const value = JSON.parse(raw);
      if (value && typeof value.name === 'string') {
        return { id: typeof value.id === 'string' ? value.id : undefined, name: value.name };
      }
    } catch { /* 古い保存形式は下で名前として読む */ }
    return { name: raw };
  } catch { return null; }
}

export function clearUploadPlayer(): void {
  try { sessionStorage.removeItem(CURRENT_KEY); } catch { /* 同上 */ }
}

/**
 * 選手の選択を外す。その人の心・体もこの端末から消す
 * （外したあとの分析に、その人の結果が混ざらないため）。
 */
export function unselectUploadPlayer(): void {
  clearUploadPlayer();
  clearMental12();
  clearKokoro52();
  clearFitness();
}

/** 記録シート（kokoro.html / karada.html）に名前・年齢・性別を先に入れておくための控え */
const PREFILL_KEY = 'kendo_intake_prefill';

/**
 * 動画アップロードの最初の手順。選手を決めて、まだ選手管理に無ければ自動で登録する。
 * サーバーにその人の心・体の結果があれば、この端末に入れる（無ければ前の人の結果を消す）。
 */
export async function startUploadFor(
  name: string, age?: number, sex?: 'male' | 'female',
  /** 同じ選手のまま進めるとき true。この端末に入っている心・体はそのまま使う */
  keepLocal = false,
): Promise<{ registered: boolean; playerId?: string; mental: boolean; fitness: boolean }> {
  const clean = name.trim();
  // 選手管理に無ければ登録する（同じ名前の人がいれば、空いている年齢・性別だけ足す）
  const players = await listPlayers();
  const k = nameKey(clean);
  const found = players.find((p) => nameKey(p.name) === k && !isDemoId(p.id));
  let registered = false;
  let playerId = found?.id;
  if (!found) {
    const row: Partial<Player> = { name: clean };
    if (age) row.age = age;
    if (sex) row.gender = sex;
    playerId = (await savePlayer(row))?.id;
    unhideIntakeName(clean);
    registered = true;
  } else if ((age && !found.age) || (sex && !found.gender)) {
    await savePlayer({ id: found.id, ...(age && !found.age ? { age } : {}), ...(sex && !found.gender ? { gender: sex } : {}) });
  }

  // その人の結果をサーバーから探す（つながらなくても先へ進める）
  let got = { mental: false, fitness: false };
  if (keepLocal) {
    try { sessionStorage.setItem(CURRENT_KEY, JSON.stringify({ id: playerId || undefined, name: clean })); } catch { /* 名前の表示が出ないだけ */ }
  } else {
    let ip: IntakePlayer | null = null;
    try { ip = findIntake(await fetchIntakePlayers(), clean); } catch { /* 結果なしとして進む */ }
    got = prepareUploadFor(clean, ip, playerId);
  }

  try { localStorage.setItem(PREFILL_KEY, JSON.stringify({ name: clean, age: age ?? null, sex: sex ?? null })); } catch { /* 手で入れてもらう */ }
  return { registered, playerId, ...got };
}

/** 最初の手順で入れた年齢・性別（体のカードに先に入れておくため） */
export function loadUploadPrefill(): { name: string; age: number | null; sex: 'male' | 'female' | null } | null {
  try {
    const v = JSON.parse(localStorage.getItem(PREFILL_KEY) || 'null');
    return v && typeof v.name === 'string' ? v : null;
  } catch { return null; }
}
