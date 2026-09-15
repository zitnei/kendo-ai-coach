// 新体力テストの入力を、この端末に覚えておく部分。
//
// 画面では「測ったままの記録」（右1回目・右2回目・左…、1回目・2回目、分と秒）を入れてもらい、
// 要項の決まり（よい方・平均・切り捨て・切り上げ）で1つの記録にしてから採点する。
// 決まりをアプリ側でそろえるので、入力する人が計算を間違えても点数はずれない。
import {
  bandForAge, bestOfTwo, gripRecord, itemsFor, sprintRecord, timeRecord, evaluateFitness,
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
  return { sex: entry.sex, age: entry.age, cardio: entry.cardio, measuredOn: entry.measuredOn, records: rawToRecords(entry) };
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
