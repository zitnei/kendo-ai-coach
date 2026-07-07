// ローカル保存（Base44バックエンド不要）。分析結果は localStorage、動画は IndexedDB に保存する。

const ANALYSES_KEY = 'kendo_local_analyses';

export function listLocalAnalyses() {
  try {
    const arr = JSON.parse(localStorage.getItem(ANALYSES_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function getLocalAnalysis(id) {
  return listLocalAnalyses().find((a) => a.id === id) || null;
}

export function saveLocalAnalysis(analysis) {
  const all = listLocalAnalyses();
  const idx = all.findIndex((a) => a.id === analysis.id);
  if (idx >= 0) all[idx] = analysis;
  else all.unshift(analysis);
  localStorage.setItem(ANALYSES_KEY, JSON.stringify(all));
  return analysis;
}

export function deleteLocalAnalysis(id) {
  localStorage.setItem(ANALYSES_KEY, JSON.stringify(listLocalAnalyses().filter((a) => a.id !== id)));
  deleteLocalVideo(id);
}

export function clearLocalAnalyses() {
  const all = listLocalAnalyses();
  localStorage.removeItem(ANALYSES_KEY);
  all.forEach((a) => deleteLocalVideo(a.id));
}

export function newLocalId() {
  return 'loc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---- 選手プロフィール（localStorage・Base44不要） ----
const PLAYERS_KEY = 'kendo_local_players';

export function listLocalPlayers() {
  try {
    const arr = JSON.parse(localStorage.getItem(PLAYERS_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveLocalPlayer(player) {
  const all = listLocalPlayers();
  const idx = all.findIndex((p) => p.id === player.id);
  if (idx >= 0) all[idx] = { ...all[idx], ...player };
  else all.unshift(player);
  localStorage.setItem(PLAYERS_KEY, JSON.stringify(all));
  return player;
}

export function deleteLocalPlayer(id) {
  localStorage.setItem(PLAYERS_KEY, JSON.stringify(listLocalPlayers().filter((p) => p.id !== id)));
}

// ---- IndexedDB（動画ファイルの保存） ----
const DB_NAME = 'kendo_local_db';
const STORE = 'videos';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putLocalVideo(id, blob) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(blob, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getLocalVideoUrl(id) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess = () => resolve(req.result ? URL.createObjectURL(req.result) : null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteLocalVideo(id) {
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
export async function putLocalSkeleton(id, frames) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(frames, 'skel_' + id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getLocalSkeleton(id) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get('skel_' + id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}
