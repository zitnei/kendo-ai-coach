// 「フォルダを選ぶ」: フォルダの中から動画と、同じ名前の骨格JSONを自動で選ぶ。
// ブラウザは「動画の隣のファイル」を勝手に読めないので、フォルダごと選んでもらう。
import React, { useRef, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { parseSkeleton, stem, type Skeleton } from '@/lib/labeling';

export type PickedBundle = { video: File; skelFile: File | null; skel: Skeleton | null };

const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(f.name);
const isJson = (f: File) => /\.json$/i.test(f.name);

/** 動画に合う骨格を選ぶ。同じ名前 → 中の video_name が同じ → 「前の骨格」。直した骨格は後回し */
async function bestSkeleton(video: File, jsons: File[]): Promise<{ file: File; skel: Skeleton } | null> {
  const vs = stem(video.name);
  let best: { file: File; skel: Skeleton; score: number } | null = null;
  for (const f of jsons) {
    if (f.size < 200) continue;
    let raw: any; let skel: Skeleton;
    try { const text = await f.text(); raw = JSON.parse(text); if (!Array.isArray(raw?.frames)) continue; skel = parseSkeleton(text); } catch { continue; }
    let score = 0;
    if (stem(f.name) === vs) score += 4;
    if (raw.video_name && stem(raw.video_name) === vs) score += 2;
    if (/前の骨格/.test(f.name)) score += 1;
    if (raw.player_choice === 'human_fixed' || raw.fixed_at) score -= 5; // 骨格を直したファイルは、印付けの元にしない
    if (score > 0 && (!best || score > best.score)) best = { file: f, skel, score };
  }
  return best;
}

/** 選んだファイルの束（動画＋JSON）から、動画と骨格を決める */
export async function bundleFromFiles(files: File[], pickVideo?: File): Promise<PickedBundle | null> {
  const video = pickVideo || files.find(isVideo);
  if (!video) return null;
  const s = await bestSkeleton(video, files.filter(isJson));
  return { video, skelFile: s?.file || null, skel: s?.skel || null };
}

async function filesFromFolder(): Promise<File[] | null> {
  const w = window as any;
  if (!w.showDirectoryPicker) return null;
  const dir = await w.showDirectoryPicker({ id: 'kendo-label', mode: 'read' });
  const out: File[] = [];
  for await (const h of dir.values()) if (h.kind === 'file') out.push(await h.getFile());
  return out;
}

export default function FolderPicker({ onPick }: { onPick: (b: PickedBundle) => void }) {
  const fallback = useRef<HTMLInputElement>(null);
  const [videos, setVideos] = useState<File[] | null>(null);
  const [all, setAll] = useState<File[]>([]);
  const [msg, setMsg] = useState('');

  const use = async (files: File[]) => {
    setMsg('');
    const vids = files.filter(isVideo);
    if (!vids.length) { setMsg('このフォルダに動画がありません。'); return; }
    if (vids.length > 1) { setAll(files); setVideos(vids); return; }
    await choose(files, vids[0]);
  };
  const choose = async (files: File[], v: File) => {
    setMsg('骨格を探しています…');
    const b = await bundleFromFiles(files, v);
    setVideos(null);
    if (!b) return;
    setMsg(b.skelFile ? `動画「${b.video.name}」と骨格「${b.skelFile.name}」を選びました。` : `動画「${b.video.name}」を選びました。同じ名前の骨格は見つかりませんでした。`);
    onPick(b);
  };
  const open = async () => {
    try {
      const files = await filesFromFolder();
      if (files) await use(files); else fallback.current?.click();
    } catch (e: any) { if (e?.name !== 'AbortError') setMsg(String(e?.message || e)); }
  };

  return <div className="rounded-lg border-2 border-[#e8553d] p-4 text-sm space-y-2">
    <button type="button" onClick={open} className="inline-flex items-center gap-2 rounded-lg bg-[#e8553d] px-4 py-2 font-bold text-white hover:bg-[#d4472f]">
      <FolderOpen className="h-5 w-5" />フォルダを選ぶ（動画と骨格を自動で選びます）
    </button>
    <p className="text-xs text-muted-foreground">動画と骨格JSONが入っているフォルダを選んでください。動画と同じ名前の骨格を自動で選びます。</p>
    <input ref={fallback} type="file" className="hidden" {...({ webkitdirectory: '', directory: '' } as any)} multiple
      onChange={(e) => { const l = [...(e.target.files || [])]; e.target.value = ''; void use(l); }} />
    {videos && <div className="space-y-1">
      <p className="font-semibold">動画が{videos.length}本あります。どれをやりますか？</p>
      <div className="flex flex-wrap gap-2">{videos.map((v) => <button key={v.name} type="button" className="rounded border px-2 py-1 hover:bg-muted" onClick={() => void choose(all, v)}>{v.name}</button>)}</div>
    </div>}
    {msg && <p className="text-xs">{msg}</p>}
  </div>;
}
