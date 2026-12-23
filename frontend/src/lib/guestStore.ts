// ログインせずに使うときの保存先（この端末の localStorage）。
//
// ログインを必須にすると、道場で「まず使ってみる」ができなくなる。
// 未ログインでも一通り使えるようにし、ログインしたらサーバーへ移す
// （移行は migrate.ts が行う）。
//
// キーは旧版と同じ 'kendo_local_analyses' / 'kendo_local_players'。
// migrate.ts がこのキーを見るので、ログイン後にそのまま引き継がれる。
import type { Analysis, Player } from '@/lib/types';

const ANALYSES_KEY = 'kendo_local_analyses';
const PLAYERS_KEY = 'kendo_local_players';

function read<T>(key: string): T[] {
  try {
    const arr = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(arr) ? (arr as T[]) : [];
  } catch {
    return [];      // 壊れていても空として扱い、アプリは動かし続ける
  }
}

function write<T>(key: string, rows: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(rows));
  } catch (e) {
    // 容量超過など。保存できなかったことは呼び出し側に伝える
    console.error(e);
    throw e;
  }
}

export function newGuestId(): string {
  return 'loc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---- 分析 ----

export function listGuestAnalyses(): Analysis[] {
  return read<Analysis>(ANALYSES_KEY);
}

export function getGuestAnalysis(id: string): Analysis | null {
  return listGuestAnalyses().find((a) => a.id === id) || null;
}

export function createGuestAnalysis(data: Partial<Analysis>): Analysis {
  const now = new Date().toISOString();
  const a = { ...data, id: newGuestId(), created_date: now } as Analysis;
  write(ANALYSES_KEY, [a, ...listGuestAnalyses()]);
  return a;
}

export function updateGuestAnalysis(id: string, patch: Partial<Analysis>): void {
  const all = listGuestAnalyses();
  const i = all.findIndex((a) => a.id === id);
  if (i < 0) return;
  all[i] = { ...all[i], ...patch };
  write(ANALYSES_KEY, all);
}

export function deleteGuestAnalysis(id: string): void {
  write(ANALYSES_KEY, listGuestAnalyses().filter((a) => a.id !== id));
}

export function clearGuestAnalyses(): void {
  write(ANALYSES_KEY, []);
}

// ---- 選手 ----

export function listGuestPlayers(): Player[] {
  return read<Player>(PLAYERS_KEY);
}

export function saveGuestPlayer(player: Partial<Player> & { id?: string }): Player {
  const all = listGuestPlayers();
  if (player.id) {
    const i = all.findIndex((p) => p.id === player.id);
    if (i >= 0) {
      all[i] = { ...all[i], ...player } as Player;
      write(PLAYERS_KEY, all);
      return all[i];
    }
  }
  const p = { ...player, id: player.id || newGuestId() } as Player;
  write(PLAYERS_KEY, [p, ...all]);
  return p;
}

export function deleteGuestPlayer(id: string): void {
  write(PLAYERS_KEY, listGuestPlayers().filter((p) => p.id !== id));
}

export function clearGuestPlayers(): void {
  write(PLAYERS_KEY, []);
}
