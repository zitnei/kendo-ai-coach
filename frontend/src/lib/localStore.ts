// ローカル保存（Base44バックエンド不要）。分析結果は localStorage、動画は IndexedDB に保存する。
import type { Analysis, Player, Frame } from '@/lib/types';

const ANALYSES_KEY = 'kendo_local_analyses';

export function listLocalAnalyses(): Analysis[] {
  try {
    const arr = JSON.parse(localStorage.getItem(ANALYSES_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function getLocalAnalysis(id: string): Analysis | null {
  return listLocalAnalyses().find((a) => a.id === id) || null;
}

export function saveLocalAnalysis(analysis: Analysis): Analysis {
  const all = listLocalAnalyses();
  const idx = all.findIndex((a) => a.id === analysis.id);
  if (idx >= 0) all[idx] = analysis;
  else all.unshift(analysis);
  localStorage.setItem(ANALYSES_KEY, JSON.stringify(all));
  return analysis;
}

export function deleteLocalAnalysis(id: string): void {
  localStorage.setItem(ANALYSES_KEY, JSON.stringify(listLocalAnalyses().filter((a) => a.id !== id)));
  deleteLocalVideo(id);
}

export function clearLocalAnalyses(): void {
  const all = listLocalAnalyses();
  localStorage.removeItem(ANALYSES_KEY);
  all.forEach((a) => deleteLocalVideo(a.id));
}

export function newLocalId(): string {
  return 'loc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---- 選手プロフィール（localStorage・Base44不要） ----
const PLAYERS_KEY = 'kendo_local_players';

export function listLocalPlayers(): Player[] {
  try {
    const arr = JSON.parse(localStorage.getItem(PLAYERS_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveLocalPlayer(player: Player): Player {
  const all = listLocalPlayers();
  const idx = all.findIndex((p) => p.id === player.id);
  if (idx >= 0) all[idx] = { ...all[idx], ...player };
  else all.unshift(player);
  localStorage.setItem(PLAYERS_KEY, JSON.stringify(all));
  return player;
}

export function deleteLocalPlayer(id: string): void {
  localStorage.setItem(PLAYERS_KEY, JSON.stringify(listLocalPlayers().filter((p) => p.id !== id)));
}

// ---- IndexedDB（動画ファイルの保存） ----
const DB_NAME = 'kendo_local_db';
const STORE = 'videos';

function openDb(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putLocalVideo(id: string, blob: Blob): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(blob, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getLocalVideoUrl(id: string): Promise<string | null> {
  try {
    const db = await openDb();
    return await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess = () => resolve(req.result ? URL.createObjectURL(req.result) : null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteLocalVideo(id: string): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.objectStore(STORE).delete('skel_' + id);
  } catch {
    /* ignore */
  }
}

// 骨格フレーム配列も IndexedDB に保存（localStorage 容量を圧迫しないため）
export async function putLocalSkeleton(id: string, frames: Frame[]): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(frames, 'skel_' + id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getLocalSkeleton(id: string): Promise<Frame[] | null> {
  try {
    const db = await openDb();
    return await new Promise<Frame[] | null>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get('skel_' + id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}
