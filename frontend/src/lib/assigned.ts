// スタッフの「やる動画」（管理者が正解データのページで預けた評価動画）。
// 印付けの画面は、アドレスの ?sha=… を見て、動画と骨格をサーバーから自動で読み込む。
import { api, API_BASE, authorizationHeaders } from '@/lib/api';
import { parseSkeleton, type Skeleton } from '@/lib/labeling';

export type Assignment = {
  sha256: string; name: string; duration: number; has_skeleton: boolean;
  mine: Partial<Record<'positions' | 'strikes', { attempt: number; complete: boolean }>>;
  people_done: Partial<Record<'positions' | 'strikes', number>>;
};

export const listAssignments = () => api<Assignment[]>('GET', '/gt/assignments');

/** 動画（File）と骨格をサーバーから読む。骨格がまだ無いときは skel が null */
export async function loadAssignedVideo(sha: string, onProgress?: (ratio: number) => void): Promise<{ file: File; skel: Skeleton | null; skelName: string; name: string }> {
  const list = await listAssignments();
  const item = list.find((x) => x.sha256 === sha);
  if (!item) throw new Error('この動画は「やる動画」にありません。管理者に確認してください。');
  const res = await fetch(`${API_BASE}/api/gt/videos/${sha}/file`, { headers: authorizationHeaders() || {} });
  if (!res.ok) throw new Error(`動画を読み込めませんでした（${res.status}）`);
  const total = Number(res.headers.get('content-length')) || 0;
  const chunks: Uint8Array[] = [];
  let got = 0;
  const reader = res.body?.getReader();
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); got += value.length;
      if (total) onProgress?.(got / total);
    }
  }
  const blob = reader ? new Blob(chunks as BlobPart[], { type: res.headers.get('content-type') || 'video/mp4' }) : await res.blob();
  const file = new File([blob], item.name, { type: blob.type || 'video/mp4' });
  const stemName = item.name.replace(/\.[^.]+$/, '');
  let skel: Skeleton | null = null;
  if (item.has_skeleton) {
    try {
      const raw = await api<any>('GET', `/gt/videos/${sha}/skeleton?mode=auto`);
      skel = parseSkeleton(JSON.stringify({ ...raw, video_name: item.name }));
    } catch { skel = null; }
  }
  return { file, skel, skelName: `${stemName}.json`, name: item.name };
}
