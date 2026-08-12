// 旧バージョンの保存先（この端末の localStorage）に残っている分析・選手を、
// ログイン後に一度だけ Base44 へ移す。
//
// 動画と骨格は IndexedDB に置いたままにし、touch もしない。新しい行に local_id として
// 旧IDを書いておけば store.mediaKey() がそこから blob を引ける。IndexedDB の貼り替えは
// 全動画の読み書き（数GB）になり、途中で失敗すると blob が孤児化するので採らない。

import { base44 } from '@/api/base44Client';
import { isDemoId } from '@/lib/demoSeed';
import type { Analysis, Player } from '@/lib/types';

const MIGRATED_FLAG = 'kendo_migrated_v1';
const LEGACY_ANALYSES_KEY = 'kendo_local_analyses';
const LEGACY_PLAYERS_KEY = 'kendo_local_players';

function readLegacy<T>(key: string): T[] {
  try {
    const arr = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

/**
 * 移行は端末ごとに1回。フラグも端末内にあるため、データのある端末とは別の端末で
 * 先にログインした場合はそちらが空のままになる（元の端末で開けば移行される）。
 */
export async function runMigration(): Promise<void> {
  try {
    if (typeof localStorage === 'undefined') return;
    if (localStorage.getItem(MIGRATED_FLAG)) return;

    const analyses = readLegacy<Analysis>(LEGACY_ANALYSES_KEY).filter((a) => !isDemoId(a.id));
    const players = readLegacy<Player>(LEGACY_PLAYERS_KEY).filter((p) => !isDemoId(p.id));

    if (analyses.length === 0 && players.length === 0) {
      localStorage.setItem(MIGRATED_FLAG, '1');
      return;
    }

    for (const p of players) {
      const { id, created_date, ...payload } = p;
      await base44.entities.Player.create(payload);
    }

    for (const a of analyses) {
      const { id, created_date, ...payload } = a;
      await base44.entities.Analysis.create({
        ...payload,
        local_id: id, // 端末内の動画・骨格を引くためのキー
        performed_date: created_date, // created_date はサーバー採番になるため元の日時を残す
      });
    }

    localStorage.setItem(MIGRATED_FLAG, '1');
    // localStorage は消さない。移行が想定どおりでなかったときの唯一の控えになる
  } catch (e) {
    // 失敗してもフラグは立てない（次回ログインで再挑戦する）
    console.error('旧データの移行に失敗:', e);
  }
}
