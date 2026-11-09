// 分析・選手データの保存先。メタデータ（スコア等）は Base44、動画と骨格フレームは
// この端末の IndexedDB という組み合わせを、このモジュールが隠す。
//
// 動画・骨格をサーバーに上げないのは、容量と待ち時間の割に得るものが無いため。
// 分析詳細は動画が無くても成立するように既に作られている（AnalysisDetail の !videoUrl 分岐）。
//
// 呼び出し側は localStore と同じ感覚で使えるが、すべて async になる。

import { base44 } from '@/api/base44Client';
import { isAuthed } from '@/lib/authState';
import {
  listGuestAnalyses, getGuestAnalysis, createGuestAnalysis, updateGuestAnalysis,
  deleteGuestAnalysis, clearGuestAnalyses,
  listGuestPlayers, saveGuestPlayer, deleteGuestPlayer,
} from '@/lib/guestStore';
import {
  putLocalVideo,
  putLocalSkeleton,
  getLocalVideoUrl,
  getLocalSkeleton,
  deleteLocalVideo,
  putEditedSkeleton,
  getOriginalSkeleton,
  deleteOriginalSkeleton,
} from '@/lib/localStore';
import {
  visibleDemoAnalyses,
  visibleDemoPlayers,
  isDemoId,
  deleteDemo,
  renameDemo,
  dismissAllDemo,
} from '@/lib/demoSeed';
import type { Analysis, Player, Frame } from '@/lib/types';

// list() の既定 limit は 50。明示しないと51件目以降が黙って消える。
const LIST_LIMIT = 500;

/**
 * 動画・骨格を IndexedDB から引くためのキー。
 * 移行した分析は blob が旧IDのまま残っているので local_id を優先する。
 */
export function mediaKey(a: Analysis): string {
  return a.local_id || a.id;
}

/**
 * 並び替えに使う日時。移行した分析は created_date がサーバー採番の「今日」になるため、
 * アプリ側で持つ performed_date を優先しないと成長グラフが縦線に潰れる。
 */
export function analysisDate(a: Analysis): string {
  return a.performed_date || a.created_date;
}

function byDateDesc(a: Analysis, b: Analysis): number {
  return new Date(analysisDate(b)).getTime() - new Date(analysisDate(a)).getTime();
}

// ---- 分析 ----

export async function listAnalyses(): Promise<Analysis[]> {
  if (!isAuthed()) {
    const local = listGuestAnalyses();
    return local.length ? [...local].sort(byDateDesc) : visibleDemoAnalyses();
  }
  const rows = (await base44.entities.Analysis.list('-created_date', LIST_LIMIT)) as Analysis[];
  // 実データが無い利用者にだけ「例」を見せる（サーバーには書かない）
  if (rows.length === 0) return visibleDemoAnalyses();
  return [...rows].sort(byDateDesc);
}

export async function getAnalysis(id: string): Promise<Analysis | null> {
  if (isDemoId(id)) return visibleDemoAnalyses().find((a) => a.id === id) || null;
  if (!isAuthed()) return getGuestAnalysis(id);
  try {
    return await base44.entities.Analysis.get(id);
  } catch (err) {
    // 他人の分析・削除済みは 404/403。画面側は「見つかりません」を出すので throw しない
    console.error(err);
    return null;
  }
}

export async function createAnalysis(data: Partial<Analysis>): Promise<Analysis> {
  if (!isAuthed()) return createGuestAnalysis(data);
  return await base44.entities.Analysis.create(data);
}

export async function updateAnalysis(a: Analysis, patch: Partial<Analysis>): Promise<void> {
  if (isDemoId(a.id)) {
    if (patch.title) renameDemo(a.id, patch.title);
    return;
  }
  if (!isAuthed()) {
    updateGuestAnalysis(a.id, patch);
    return;
  }
  await base44.entities.Analysis.update(a.id, patch);
}

export async function deleteAnalysis(a: Analysis): Promise<void> {
  if (isDemoId(a.id)) {
    deleteDemo(a.id);
    return;
  }
  if (!isAuthed()) {
    deleteGuestAnalysis(a.id);
    await deleteLocalVideo(mediaKey(a));
    return;
  }
  await base44.entities.Analysis.delete(a.id);
  await deleteLocalVideo(mediaKey(a));
}

/** 分析一覧の「すべて削除」 */
export async function clearAnalyses(): Promise<void> {
  dismissAllDemo();
  if (!isAuthed()) {
    for (const a of listGuestAnalyses()) await deleteLocalVideo(mediaKey(a));
    clearGuestAnalyses();
    return;
  }
  // 1回の list() では LIST_LIMIT 件しか返らないので、空になるまで繰り返す。
  // 消した分だけ次のページが繰り上がるため skip は使わない。
  for (;;) {
    const rows = (await base44.entities.Analysis.list('-created_date', LIST_LIMIT)) as Analysis[];
    if (rows.length === 0) break;
    for (const a of rows) {
      await base44.entities.Analysis.delete(a.id);
      await deleteLocalVideo(mediaKey(a));
    }
  }
}

// ---- 選手 ----

export async function listPlayers(): Promise<Player[]> {
  if (!isAuthed()) {
    const local = listGuestPlayers();
    return local.length ? local : visibleDemoPlayers();
  }
  const rows = (await base44.entities.Player.list('-created_date', LIST_LIMIT)) as Player[];
  if (rows.length === 0) return visibleDemoPlayers();
  return rows;
}

export async function savePlayer(player: Partial<Player> & { id?: string }): Promise<Player> {
  if (!isAuthed()) return saveGuestPlayer(player);
  const { id, ...payload } = player;
  // デモ選手は編集すると実データとして作られる（サーバーに偽データを残さないため上書きしない）
  if (id && !isDemoId(id)) return await base44.entities.Player.update(id, payload);
  return await base44.entities.Player.create(payload);
}

export async function deletePlayer(id: string): Promise<void> {
  if (isDemoId(id)) {
    deleteDemo(id);
    return;
  }
  if (!isAuthed()) {
    deleteGuestPlayer(id);
    return;
  }
  await base44.entities.Player.delete(id);
}

// ---- メディア（この端末内） ----

export async function putAnalysisMedia(id: string, blob: Blob, frames: Frame[]): Promise<void> {
  try {
    await putLocalVideo(id, blob);
  } catch (e) {
    console.error(e);
  }
  try {
    await putLocalSkeleton(id, frames);
  } catch (e) {
    console.error(e);
  }
}

/** 別の端末で作られた分析ではメディアが無い。null を返し、画面側が案内を出す */
export async function getAnalysisVideoUrl(a: Analysis): Promise<string | null> {
  return await getLocalVideoUrl(mediaKey(a));
}

export async function getAnalysisSkeleton(a: Analysis): Promise<Frame[] | null> {
  return await getLocalSkeleton(mediaKey(a));
}

/**
 * 人が直した骨格を、この端末に保存する。初めて直したときは元の骨格も残す。
 * 失敗（容量・プライベートモード）は投げるので、画面で知らせること。
 */
export async function saveEditedSkeleton(a: Analysis, original: Frame[], edited: Frame[]): Promise<void> {
  await putEditedSkeleton(mediaKey(a), original, edited);
}

/** 直す前の骨格（直したことが無ければ null） */
export async function getOriginalAnalysisSkeleton(a: Analysis): Promise<Frame[] | null> {
  return await getOriginalSkeleton(mediaKey(a));
}

/** 元の骨格に戻す。戻した骨格を返す */
export async function restoreOriginalSkeleton(a: Analysis): Promise<Frame[] | null> {
  const key = mediaKey(a);
  const orig = await getOriginalSkeleton(key);
  if (!orig) return null;
  await putLocalSkeleton(key, orig);
  await deleteOriginalSkeleton(key);
  return orig;
}
