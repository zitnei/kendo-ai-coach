// 「フォルダを選ぶ」: フォルダの中から動画と、同じ名前の骨格JSONを自動で選ぶ。
// ブラウザは「動画の隣のファイル」を勝手に読めないので、フォルダごと選んでもらう。
// 「動画と骨格」のように 動画1・動画2… のフォルダが入った親フォルダを選ぶと、この端末に覚えておき、
// 次からは 動画1〜 のボタンを押すだけで始められる（ファイルを選ぶ窓も、そのフォルダから開く）。
import React, { useEffect, useRef, useState } from 'react';
import { FolderOpen, PlayCircle } from 'lucide-react';
import { parseSkeleton, stem, type Skeleton } from '@/lib/labeling';

export type PickedBundle = { video: File; skelFile: File | null; skel: Skeleton | null };

const isVideo = (f: { name: string; type?: string }) => (f.type || '').startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(f.name);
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

// ---- 覚えておくフォルダ（IndexedDB。この端末のこのブラウザだけ） ----
const DB = 'kendo-label-folder';
function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  return new Promise((resolve) => {
    try {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore('kv');
      open.onerror = () => resolve(undefined);
      open.onsuccess = () => {
        try {
          const req = fn(open.result.transaction('kv', mode).objectStore('kv'));
          req.onsuccess = () => resolve(req.result as T); req.onerror = () => resolve(undefined);
        } catch { resolve(undefined); }
      };
    } catch { resolve(undefined); }
  });
}
const loadRoot = () => idb<any>('readonly', (s) => s.get('root'));
const saveRoot = (h: any) => idb('readwrite', (s) => s.put(h, 'root'));
const forgetRoot = () => idb('readwrite', (s) => s.delete('root'));

const supported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

async function filesIn(dir: any): Promise<File[]> {
  const out: File[] = [];
  for await (const h of dir.values()) if (h.kind === 'file') out.push(await h.getFile());
  return out;
}
/** 動画が入っているサブフォルダ（動画1・動画2…）の一覧 */
async function videoFolders(dir: any): Promise<{ name: string; handle: any }[]> {
  const out: { name: string; handle: any }[] = [];
  for await (const h of dir.values()) {
    if (h.kind !== 'directory') continue;
    for await (const c of h.values()) if (c.kind === 'file' && isVideo(c)) { out.push({ name: h.name, handle: h }); break; }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
}
async function readable(h: any, ask: boolean) {
  if (!h?.queryPermission) return false;
  if ((await h.queryPermission({ mode: 'read' })) === 'granted') return true;
  return ask && (await h.requestPermission({ mode: 'read' })) === 'granted';
}

/** ファイルを選ぶ窓を、覚えたフォルダ（なければデスクトップ）から開く。使えないブラウザは null */
export async function pickFilesNearRoot(): Promise<File[] | null> {
  const w = window as any;
  if (!w.showOpenFilePicker) return null;
  const root = await loadRoot();
  try {
    const hs = await w.showOpenFilePicker({ multiple: true, id: 'kendo-label-files', startIn: root || 'desktop' });
    return Promise.all(hs.map((h: any) => h.getFile()));
  } catch (e: any) { if (e?.name === 'AbortError') return []; throw e; }
}

export default function FolderPicker({ onPick }: { onPick: (b: PickedBundle) => void }) {
  const fallback = useRef<HTMLInputElement>(null);
  const [root, setRoot] = useState<any>(null);
  const [rootOk, setRootOk] = useState(false);
  const [folders, setFolders] = useState<{ name: string; handle: any }[]>([]);
  const [videos, setVideos] = useState<File[] | null>(null);
  const [all, setAll] = useState<File[]>([]);
  const [msg, setMsg] = useState('');

  const showRoot = async (h: any, ask: boolean) => {
    setRoot(h);
    if (!(await readable(h, ask))) { setRootOk(false); return; }
    setRootOk(true); setFolders(await videoFolders(h));
  };
  useEffect(() => { if (supported()) void loadRoot().then((h) => h && showRoot(h, false)); }, []);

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
      if (!supported()) { fallback.current?.click(); return; }
      const dir = await (window as any).showDirectoryPicker({ id: 'kendo-label', mode: 'read', startIn: root || 'desktop' });
      const subs = await videoFolders(dir);
      if (subs.length) { await saveRoot(dir); setRoot(dir); setRootOk(true); setFolders(subs); setMsg('このフォルダを覚えました。次からは下のボタンを押すだけです。'); return; }
      await use(await filesIn(dir));
    } catch (e: any) { if (e?.name !== 'AbortError') setMsg(String(e?.message || e)); }
  };
  const openSub = async (h: any) => {
    try { await use(await filesIn(h)); } catch (e: any) { setMsg(String(e?.message || e)); }
  };

  return <div className="rounded-lg border-2 border-[#e8553d] p-4 text-sm space-y-3">
    {root && <div className="space-y-2">
      <p className="font-semibold">「{root.name}」の動画</p>
      {!rootOk && <button type="button" onClick={() => void showRoot(root, true)} className="inline-flex items-center gap-2 rounded-lg bg-[#e8553d] px-4 py-2 font-bold text-white hover:bg-[#d4472f]">
        <FolderOpen className="h-5 w-5" />「{root.name}」を開く</button>}
      {rootOk && <div className="grid gap-2 sm:grid-cols-3">{folders.map((f) => <button key={f.name} type="button" onClick={() => void openSub(f.handle)}
        className="flex items-center gap-2 rounded-lg border bg-background p-2 font-bold hover:border-[#e8553d] hover:bg-[#e8553d]/5"><PlayCircle className="h-5 w-5 text-[#e8553d]" />{f.name}</button>)}</div>}
    </div>}
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={open} className={root ? 'inline-flex items-center gap-1 rounded border px-3 py-1.5 text-xs hover:bg-muted' : 'inline-flex items-center gap-2 rounded-lg bg-[#e8553d] px-4 py-2 font-bold text-white hover:bg-[#d4472f]'}>
        <FolderOpen className={root ? 'h-4 w-4' : 'h-5 w-5'} />{root ? '別のフォルダを選ぶ' : 'フォルダを選ぶ（動画と骨格を自動で選びます）'}
      </button>
      {root && <button type="button" className="text-xs text-muted-foreground underline" onClick={() => { void forgetRoot(); setRoot(null); setFolders([]); }}>覚えたフォルダを忘れる</button>}
    </div>
    {!root && <p className="text-xs text-muted-foreground">「動画と骨格」のように、動画1・動画2…のフォルダが入ったフォルダを選ぶと覚えておき、次からは動画のボタンを押すだけになります。動画が入ったフォルダを直接選んでもかまいません。</p>}
    <input ref={fallback} type="file" className="hidden" {...({ webkitdirectory: '', directory: '' } as any)} multiple
      onChange={(e) => { const l = [...(e.target.files || [])].filter((f) => !(f as any).webkitRelativePath || (f as any).webkitRelativePath.split('/').length === 2); e.target.value = ''; void use(l); }} />
    {videos && <div className="space-y-1">
      <p className="font-semibold">動画が{videos.length}本あります。どれをやりますか？</p>
      <div className="flex flex-wrap gap-2">{videos.map((v) => <button key={v.name} type="button" className="rounded border px-2 py-1 hover:bg-muted" onClick={() => void choose(all, v)}>{v.name}</button>)}</div>
    </div>}
    {msg && <p className="text-xs">{msg}</p>}
  </div>;
}
