// 新体力テストの入力を、この端末に覚えておく部分。
//
// 画面では「測ったままの記録」（右1回目・右2回目・左…、1回目・2回目、分と秒）を入れてもらい、
// 要項の決まり（よい方・平均・切り捨て・切り上げ）で1つの記録にしてから採点する。
// 決まりをアプリ側でそろえるので、入力する人が計算を間違えても点数はずれない。
import {
  bandForAge, bestOfTwo, gripRecord, itemsFor, sprintRecord, timeRecord, evaluateFitness, validHeight,
  type CardioChoice, type FitnessInput, type FitnessResult, type ItemKey, type Sex,
} from './fitnessTest';

const KEY = 'kendo_fitness_test';

/** 画面の入力欄そのまま（文字列）。未入力は '' */
export interface FitnessRaw {
  grip_r1: string; grip_r2: string; grip_l1: string; grip_l2: string;
  situp: string;
  sitreach_1: string; sitreach_2: string;
  sidestep_1: string; sidestep_2: string;
  run_min: string; run_sec: string;
  shuttle: string;
  sprint: string;
  jump_1: string; jump_2: string;
  throw_1: string; throw_2: string;
}

export const EMPTY_RAW: FitnessRaw = {
  grip_r1: '', grip_r2: '', grip_l1: '', grip_l2: '',
  situp: '', sitreach_1: '', sitreach_2: '', sidestep_1: '', sidestep_2: '',
  run_min: '', run_sec: '', shuttle: '', sprint: '', jump_1: '', jump_2: '', throw_1: '', throw_2: '',
};

export interface FitnessEntry {
  name?: string;
  sex: Sex;
  age: number;
  cardio: CardioChoice;
  measuredOn?: string;
  heightCm?: number | null;   // 身長 cm（任意）
  raw: FitnessRaw;
  savedAt: string;
}

/** 測ったままの記録を、要項の決まりで1つの記録にする */
export function rawToRecords(entry: Pick<FitnessEntry, 'age' | 'cardio' | 'raw'>): Partial<Record<ItemKey, number | null>> {
  const band = bandForAge(entry.age);
  if (!band) return {};
  const r = entry.raw;
  const out: Partial<Record<ItemKey, number | null>> = {};
  for (const d of itemsFor(band, entry.cardio)) {
    switch (d.key) {
      case 'grip':      out.grip = gripRecord(r.grip_r1, r.grip_r2, r.grip_l1, r.grip_l2); break;
      case 'situp':     out.situp = bestOfTwo(r.situp, null, true); break;
      case 'sitreach':  out.sitreach = bestOfTwo(r.sitreach_1, r.sitreach_2, true); break;
      case 'sidestep':  out.sidestep = bestOfTwo(r.sidestep_1, r.sidestep_2, true); break;
      case 'endurance': out.endurance = timeRecord(r.run_min, r.run_sec); break;
      case 'walk':      out.walk = timeRecord(r.run_min, r.run_sec); break;
      case 'shuttle':   out.shuttle = bestOfTwo(r.shuttle, null, true); break;
      case 'sprint50':  out.sprint50 = sprintRecord(r.sprint); break;
      case 'jump':      out.jump = bestOfTwo(r.jump_1, r.jump_2, true); break;
      case 'handball':  out.handball = bestOfTwo(r.throw_1, r.throw_2, true); break;
      case 'softball':  out.softball = bestOfTwo(r.throw_1, r.throw_2, true); break;
    }
  }
  return out;
}

export function entryToInput(entry: FitnessEntry): FitnessInput {
  return { sex: entry.sex, age: entry.age, cardio: entry.cardio, measuredOn: entry.measuredOn, heightCm: entry.heightCm ?? null, records: rawToRecords(entry) };
}

export function evaluateEntry(entry: FitnessEntry | null): FitnessResult | null {
  if (!entry || !Number.isFinite(entry.age)) return null;
  return evaluateFitness(entryToInput(entry));
}

export function loadFitness(): FitnessEntry | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const e = JSON.parse(raw) as FitnessEntry;
    return { ...e, raw: { ...EMPTY_RAW, ...(e.raw || {}) } };
  } catch {
    return null;       // 壊れていても、入力し直せば使える
  }
}

export function saveFitness(e: FitnessEntry): void {
  try { localStorage.setItem(KEY, JSON.stringify(e)); } catch { /* 保存できなくても今回の分析には使える */ }
}

export function clearFitness(): void {
  try { localStorage.removeItem(KEY); } catch { /* 同上 */ }
}


// ---- GAS（体の記録シート）との連携 ------------------------------------------

/**
 * 「新体力テスト 記録シート」。GAS と同じページをアプリの場所に置いたもの（frontend/public/karada.html）。
 * GAS のURLは Google に2つ以上ログインしていると開けないため、こちらを使う。
 * 送ると剣道AIコーチのサーバーに残り（選手管理に名前で出る）、記録用スプレッドシートにも1行書かれる。
 * 元のGAS: https://script.google.com/a/macros/be-colorful.school/s/AKfycbyotvCxd3SoRdHtJCN6ANgerm4WKF3VqVrla2_U4NoyW85YH3Ae7DTca1NBDCoGGXTTtA/exec
 */
export const FITNESS_GAS_URL = '/karada.html';

/** GASから届いた1件（記録シートが送る形） */
interface GasFitnessRec {
  name?: string;
  sex?: Sex;
  age?: number;
  cardio?: CardioChoice;
  height?: number | null;     // 身長 cm（記録シートで任意）
  items?: { key: ItemKey; record: number | null }[];
}

/**
 * GASの記録（要項の決まりで1つにした後の値）を、この画面の入力欄の形に戻す。
 * 採点はアプリ側でもう一度行う（点数の表はアプリにしかないので、ずれない）。
 */
export function entryFromGas(rec: unknown): FitnessEntry | null {
  const r = rec as GasFitnessRec;
  if (!r || !Array.isArray(r.items) || r.age == null || !r.sex) return null;
  const raw: FitnessRaw = { ...EMPTY_RAW };
  const s = (v: number) => String(v);
  for (const it of r.items) {
    const v = it.record;
    if (v == null || !Number.isFinite(v)) continue;
    switch (it.key) {
      case 'grip':      raw.grip_r1 = s(v); raw.grip_l1 = s(v); break;     // 左右同じ値 → 平均も同じ
      case 'situp':     raw.situp = s(v); break;
      case 'sitreach':  raw.sitreach_1 = s(v); break;
      case 'sidestep':  raw.sidestep_1 = s(v); break;
      case 'endurance':
      case 'walk':      raw.run_min = s(Math.floor(v / 60)); raw.run_sec = s(v % 60); break;
      case 'shuttle':   raw.shuttle = s(v); break;
      case 'sprint50':  raw.sprint = s(v); break;
      case 'jump':      raw.jump_1 = s(v); break;
      case 'handball':
      case 'softball':  raw.throw_1 = s(v); break;
    }
  }
  return {
    name: r.name || undefined,
    sex: r.sex,
    age: Math.floor(r.age),
    cardio: r.cardio ?? 'shuttle',
    heightCm: validHeight(r.height),
    raw,
    savedAt: new Date().toISOString(),
  };
}
