// 端末内のメディア保存（IndexedDB）。動画ファイルと骨格フレームを置く。
//
// 分析・選手のメタデータは Base44 に移したので、ここでは扱わない（store.ts が窓口）。
// 動画と骨格だけ端末内に残しているのは、サーバーに上げても容量と待ち時間に見合わないため。
// キーは store.mediaKey(analysis) で決まる（移行した分析は旧IDのまま引ける）。
//
// 旧データの読み出しは migrate.ts が直接 localStorage を見る。
import type { Frame } from '@/lib/types';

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
    tx.objectStore(STORE).delete('skel_orig_' + id);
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

// 直した骨格を保存する。直す前の骨格がまだ残っていなければ、同じ書き込みの中で残す（片方だけ書かれることが無いように）
export async function putEditedSkeleton(id: string, original: Frame[], edited: Frame[]): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    const req = st.get('skel_orig_' + id);
    req.onsuccess = () => {
      if (!req.result) st.put(original, 'skel_orig_' + id);
      st.put(edited, 'skel_' + id);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// 骨格を人が直したとき、直す前の骨格を1回だけ残す（「元の骨格に戻す」用）
export async function putOriginalSkeletonOnce(id: string, frames: Frame[]): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    const req = st.get('skel_orig_' + id);
    req.onsuccess = () => { if (!req.result) st.put(frames, 'skel_orig_' + id); };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getOriginalSkeleton(id: string): Promise<Frame[] | null> {
  try {
    const db = await openDb();
    return await new Promise<Frame[] | null>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get('skel_orig_' + id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteOriginalSkeleton(id: string): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete('skel_orig_' + id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
