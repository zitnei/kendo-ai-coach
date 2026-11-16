// 正解データ作り（印付け）をブラウザだけで行うための共通部分。
//
// 社内スタッフのPCで、何も入れずに印を付けられるようにする。動画と骨格は各自のPCで
// ファイルとして開き、サーバーには一切送らない（試合動画を外へ出さないため）。
// 印は付けるたびにこのブラウザに保存し、終わったらファイルに書き出して送ってもらう。
//
// 書き出す形は職場PCの道具と同じにしてある。そのまま <KENDO_WORK>/strike_labels/ や
// tracking_labels/ に置けば、eval_strikes.mjs / tune_strikes.mjs で測れる。
//   打突 … backend/tools/label_strikes.py
//   骨格 … backend/tools/label_tracking.py
//
// 「チェック」は、同じ動画に付けた複数人の印を突き合わせ、食い違った所だけを人が
// 見て決める。1人の付け間違いがそのまま正解データに混ざるのを防ぐため。

export type Joint = { x: number; y: number; visibility?: number | null };
export type Pose = Record<string, Joint>;
export type SkelFrame = { poses?: (Pose | null)[]; status?: string[] };
export type Skeleton = { frames: SkelFrame[]; video_name?: string; pose_fps: number };

export const POSE_FPS = 10;          // 骨格を取った間隔。label_strikes.py と同じ
export const COVER_GAP = 5;          // 位置の印がこれより長く空いていたら「付いていない区間」（秒）
export const REVIEW_GAP = 0.5;       // これ以内の移動なら「その間も見た」とみなす（秒）
export const WEAK_CONF = 0.40;       // 骨格の確信度がこれ未満なら、信用できない印を出す
export const STRIKE_TOL = 0.4;       // 何秒ずれるまでを「同じ打突」とみなすか（eval_strikes と同じ）

export const LINKS: [string, string][] = [
  ['left_shoulder', 'right_shoulder'], ['left_shoulder', 'left_elbow'],
  ['left_elbow', 'left_wrist'], ['right_shoulder', 'right_elbow'],
  ['right_elbow', 'right_wrist'], ['left_shoulder', 'left_hip'],
  ['right_shoulder', 'right_hip'], ['left_hip', 'right_hip'],
  ['left_hip', 'left_knee'], ['left_knee', 'left_ankle'],
  ['right_hip', 'right_knee'], ['right_knee', 'right_ankle'],
  ['nose', 'left_shoulder'], ['nose', 'right_shoulder'],
];
export const POSE_COLORS = ['#39ff14', '#00e5ff'];   // 追跡の①=緑 / ②=シアン（アプリの表示と同じ）
export const SIDE_COLORS = { L: '#ffc850', R: '#508cff' } as const;   // 左=橙 / 右=青（印の色）
export const STATUS_TEXT: Record<string, string> = {
  tracked: '', interpolated: '（推定）', clinch: '（隠れ）', occluded: '（隠れ）',
  out_of_view: '（画面外）', undetected: '（見つからない）', not_filmed: '（写っていない）', unknown: '',
};

export const stem = (name: string) => name.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');

/** 骨格jsonを読む。analyze_videos.py が書く形（frames / video_name / pose_fps）。 */
export function parseSkeleton(text: string): Skeleton {
  const d = JSON.parse(text);
  if (!d || !Array.isArray(d.frames)) throw new Error('骨格のファイルではありません（frames がありません）');
  return { frames: d.frames, video_name: d.video_name, pose_fps: Number(d.pose_fps) || POSE_FPS };
}

/** 動画と骨格が同じ試合のものか。違う動画の骨格に印を付けると、正解データ全体が壊れる。 */
export function skeletonMatches(skel: Skeleton, videoFile: string, skelFile: string): boolean {
  const v = stem(videoFile);
  if (skel.video_name) return stem(skel.video_name) === v;
  return stem(skelFile) === v;
}

// ---- 見た範囲 ----

export type Span = [number, number];

export function mergeSpans(spans: Span[]): Span[] {
  const out: Span[] = [];
  const sorted = spans
    .map(([a, b]) => [Math.round(a * 100) / 100, Math.round(b * 100) / 100] as Span)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 0.05) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export const spansTotal = (spans: Span[]) => spans.reduce((s, [a, b]) => s + (b - a), 0);
export const inSpans = (spans: Span[], t: number, pad = 0) => spans.some(([a, b]) => t >= a - pad && t <= b + pad);

/** 全員が見た範囲（共通部分）。誰か1人でも見ていない所は、印が無くても「打突が無い」と言えない。 */
export function intersectSpans(lists: Span[][]): Span[] {
  if (!lists.length) return [];
  let cur = mergeSpans(lists[0]);
  for (const other of lists.slice(1).map(mergeSpans)) {
    const next: Span[] = [];
    for (const [a, b] of cur) {
      for (const [c, d] of other) {
        const lo = Math.max(a, c), hi = Math.min(b, d);
        if (hi > lo) next.push([lo, hi]);
      }
    }
    cur = mergeSpans(next);
  }
  return cur;
}

/** 範囲から一部を取り除く（「分からない」と決めた場面を、採点の対象から外す）。 */
export function subtractSpans(spans: Span[], cut: Span[]): Span[] {
  let cur = mergeSpans(spans);
  for (const [c, d] of cut) {
    const next: Span[] = [];
    for (const [a, b] of cur) {
      if (d <= a || c >= b) { next.push([a, b]); continue; }
      if (c > a) next.push([a, c]);
      if (d < b) next.push([d, b]);
    }
    cur = next;
  }
  return mergeSpans(cur);
}

// ---- 骨格の描画 ----

export function poseConf(pose: Pose | null | undefined): number {
  if (!pose) return 0;
  const vs = Object.values(pose)
    .map((p) => (p && typeof p === 'object' ? p.visibility : null))
    .filter((v): v is number => v != null);
  return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : 0;
}

/**
 * 骨格を描く。信用できないものは細く描き、確信度を出す。
 * 嘘の骨格を堂々と描くと、人がどちらの選手か誤認したまま印を付けてしまう。
 * map は正規化座標（0〜1）を画面の座標へ変える。
 */
export function drawPose(
  ctx: CanvasRenderingContext2D, pose: Pose | null | undefined, color: string,
  map: (x: number, y: number) => [number, number], label = '', status = '', scale = 1,
) {
  if (!pose) return;
  const conf = poseConf(pose);
  const weak = conf < WEAK_CONF;
  const pt = (name: string): [number, number] | null => {
    const p = pose[name];
    if (!p || typeof p !== 'object' || p.x == null) return null;
    if (p.visibility != null && p.visibility <= 0.3) return null;
    return map(p.x, p.y);
  };
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = (weak ? 1 : 2.5) * scale;
  ctx.lineCap = 'round';
  for (const [a, b] of LINKS) {
    const pa = pt(a), pb = pt(b);
    if (!pa || !pb) continue;
    ctx.beginPath();
    ctx.moveTo(pa[0], pa[1]);
    ctx.lineTo(pb[0], pb[1]);
    ctx.stroke();
  }
  for (const name of ['left_wrist', 'right_wrist']) {
    const q = pt(name);
    if (!q) continue;
    ctx.beginPath();
    ctx.arc(q[0], q[1], 4 * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  const head = pt('nose') || pt('left_shoulder') || pt('left_hip');
  if (head && label) {
    const text = `${label}${status}${weak ? `  ??${conf.toFixed(2)}` : ''}`;
    ctx.font = `bold ${Math.round(13 * scale)}px sans-serif`;
    ctx.lineWidth = 4 * scale;
    ctx.strokeStyle = '#000';
    const x = head[0] + 10 * scale, y = Math.max(16 * scale, head[1] - 10 * scale);
    ctx.strokeText(text, x, y);
    ctx.fillStyle = weak ? '#ffa500' : color;
    ctx.fillText(text, x, y);
  }
  ctx.restore();
}

/** その時刻の骨格のコマ番号。 */
export const poseIndex = (skel: Skeleton, t: number) =>
  Math.max(0, Math.min(skel.frames.length - 1, Math.round(t * skel.pose_fps)));

// ---- 保存（このブラウザの中） ----

const DRAFT_PREFIX = 'kendo-label:';

export function loadDraft<T>(key: string): T | null {
  try {
    const s = localStorage.getItem(DRAFT_PREFIX + key);
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}

/** 保存できなかったら false（シークレットウィンドウ等）。画面で知らせ、書き出しを促す。 */
export function saveDraft(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadLabelerName(): string {
  try { return localStorage.getItem(DRAFT_PREFIX + 'labeler') || ''; } catch { return ''; }
}
export function saveLabelerName(name: string) {
  try { localStorage.setItem(DRAFT_PREFIX + 'labeler', name); } catch { /* 保存できなくても続ける */ }
}

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- 社内の作業セットの動画（動画1〜6）。書き出しのファイル名案内に使う ----
export const KIT_VIDEOS: Record<string, number> = {
  '03323a58-f721-46d4-b8b8-55a284a76c61': 1,
  '0c95c8fe-54ea-4f6e-944a-bb38d78615ed': 2,
  '6b09e9c3-70d1-467c-a1ff-c2d31c4bb38e': 3,
  '929741f2-fa56-4ab4-bca2-24b587d51103': 4,
  'b27f26e5-1890-44b1-aba4-895401188a08': 5,
  'video_627397128242856170-Vzq01Qw5': 6,
};
export const kitNumber = (videoName: string): number | null => KIT_VIDEOS[stem(videoName)] ?? null;

/** 作業した人が書き出すファイルの名前。セットの動画なら「動画1_骨格の判定__名前.json」 */
export function exportName(videoName: string, kind: string, labeler: string): string {
  const n = kitNumber(videoName);
  const prefix = n ? `動画${n}` : stem(videoName).slice(0, 8);
  const suffix = kind === '位置' || kind === 'positions' ? '' : `_${safeName(kind)}`;
  return `${prefix}_${safeName(labeler)}${suffix}.json`;
}

export type SavedNotice = { name: string; via: 'picker' | 'download'; videoName: string };
export const SAVED_EVENT = 'kendo-label-saved';

/**
 * 書き出す。Chrome / Edge では保存先を選ぶ画面を開く（「送り返すファイル」フォルダを選んでもらう）。
 * 使えないブラウザでは、いつもの「ダウンロード」に保存する。保存したら、どこに入れるかの案内を出す。
 */
export async function saveExport(filename: string, data: unknown, videoName: string): Promise<void> {
  const text = JSON.stringify(data, null, 1);
  const w = window as any;
  if (typeof w.showSaveFilePicker === 'function') {
    try {
      const h = await w.showSaveFilePicker({
        suggestedName: filename, startIn: 'downloads',
        types: [{ description: '印付けのファイル', accept: { 'application/json': ['.json'] } }],
      });
      const wr = await h.createWritable();
      await wr.write(text);
      await wr.close();
      window.dispatchEvent(new CustomEvent<SavedNotice>(SAVED_EVENT, { detail: { name: h.name || filename, via: 'picker', videoName } }));
      return;
    } catch (e: any) {
      if (e?.name === 'AbortError') return;   // 保存先を選ぶ画面を閉じた
      // それ以外（使えない環境など）は、いつものダウンロードにする
    }
  }
  downloadJson(filename, data);
  window.dispatchEvent(new CustomEvent<SavedNotice>(SAVED_EVENT, { detail: { name: filename, via: 'download', videoName } }));
}

/** ファイル名に使えない文字を除く（名前を書き出しのファイル名に入れるため）。 */
export const safeName = (s: string) => s.trim().replace(/[\\/:*?"<>|\s]+/g, '_') || 'noname';

// ---- 動画 manifest / 選手位置 ----

export type VideoManifest = {
  sha256: string; bytes: number; duration: number; width: number; height: number;
  rotated?: boolean; avg_fps: number | null; fps_source: 'measured' | 'unknown'; time_base: 'browser_currentTime_sec';
};
export type PositionStatus = 'visible' | 'hidden' | 'clinch' | 'unsure' | 'not_yet_visible' | 'offscreen';
export type PositionBox = { x: number; y: number; w: number; h: number };
export type AiReview = 'suggested' | 'accepted' | 'edited';
export type PositionPerson = { status: PositionStatus; box?: PositionBox; ai?: AiReview };
export type MaaiLabel = 'toma' | 'issoku' | 'chikama' | 'tsubazeri' | 'unsure';
export type CenterLabel = 'p1' | 'p2' | 'even' | 'unsure';
export type PositionItem = { p1: PositionPerson; p2: PositionPerson; maai?: MaaiLabel; maai_ai?: AiReview; center?: CenterLabel };
export type PositionAnchor = { t: number; p1: PositionBox; p2: PositionBox };
export type PositionLabels = {
  version: 1; kind: 'positions'; schema_version: 1; video_name: string; manifest: VideoManifest;
  anchors: PositionAnchor[]; items: Record<string, PositionItem>; labeler: string; tool: 'web';
  labelers?: string[]; checked_by?: string;
  worklist?: number[];
};
const POSITION_STATUSES = new Set<PositionStatus>(['visible', 'hidden', 'clinch', 'unsure', 'not_yet_visible', 'offscreen']);
const AI_REVIEWS = new Set<AiReview>(['suggested', 'accepted', 'edited']);
const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
function validBox(v: any): v is PositionBox {
  return !!v && finite(v.x) && finite(v.y) && finite(v.w) && finite(v.h)
    && v.x >= 0 && v.y >= 0 && v.w > 0 && v.h > 0 && v.x + v.w <= 1.001 && v.y + v.h <= 1.001;
}
export function validateManifest(v: any): VideoManifest {
  if (!v || !/^[0-9a-f]{64}$/i.test(String(v.sha256 || ''))) throw new Error('manifest.sha256 が正しくありません');
  for (const k of ['bytes', 'duration', 'width', 'height']) if (!finite(v[k]) || v[k] <= 0) throw new Error(`manifest.${k} が正しくありません`);
  if (v.fps_source === 'measured') {
    if (!finite(v.avg_fps) || v.avg_fps <= 0) throw new Error('manifest.avg_fps が正しくありません');
  } else if (v.fps_source !== 'unknown' || v.avg_fps !== null) throw new Error('manifest.fps_source が正しくありません');
  if (v.time_base !== 'browser_currentTime_sec') throw new Error('manifest.time_base が正しくありません');
  return v as VideoManifest;
}
const SHA256_K = new Uint32Array([
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
]);
const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
/** File用の小さな逐次SHA-256。updateごとに入力を保持せず、64 byteの端数だけを残す。 */
export class IncrementalSha256 {
  private h = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  private tail = new Uint8Array(64); private tailLength = 0; private bytes = 0;
  private block(block: Uint8Array, offset = 0) {
    const w = new Uint32Array(64);
    for (let i=0;i<16;i++) { const j=offset+i*4; w[i]=((block[j]<<24)|(block[j+1]<<16)|(block[j+2]<<8)|block[j+3])>>>0; }
    for (let i=16;i<64;i++) { const a=w[i-15],b=w[i-2]; w[i]=(w[i-16]+(rotr(a,7)^rotr(a,18)^(a>>>3))+w[i-7]+(rotr(b,17)^rotr(b,19)^(b>>>10)))>>>0; }
    let [a,b,c,d,e,f,g,h]=this.h;
    for(let i=0;i<64;i++){const t1=(h+(rotr(e,6)^rotr(e,11)^rotr(e,25))+((e&f)^(~e&g))+SHA256_K[i]+w[i])>>>0;const t2=((rotr(a,2)^rotr(a,13)^rotr(a,22))+((a&b)^(a&c)^(b&c)))>>>0;h=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}
    const v=[a,b,c,d,e,f,g,h]; for(let i=0;i<8;i++) this.h[i]=(this.h[i]+v[i])>>>0;
  }
  update(input: Uint8Array) {
    this.bytes += input.length; let at=0;
    if(this.tailLength){const take=Math.min(64-this.tailLength,input.length);this.tail.set(input.subarray(0,take),this.tailLength);this.tailLength+=take;at=take;if(this.tailLength===64){this.block(this.tail);this.tailLength=0;}}
    while(at+64<=input.length){this.block(input,at);at+=64;}
    if(at<input.length){this.tail.set(input.subarray(at),0);this.tailLength=input.length-at;}
    return this;
  }
  digestHex() {
    const bitHi=Math.floor(this.bytes/0x20000000), bitLo=(this.bytes<<3)>>>0;
    const padLength=this.tailLength<56?64:128, end=new Uint8Array(padLength); end.set(this.tail.subarray(0,this.tailLength)); end[this.tailLength]=0x80;
    const p=padLength-8; end[p]=(bitHi>>>24)&255;end[p+1]=(bitHi>>>16)&255;end[p+2]=(bitHi>>>8)&255;end[p+3]=bitHi&255;end[p+4]=(bitLo>>>24)&255;end[p+5]=(bitLo>>>16)&255;end[p+6]=(bitLo>>>8)&255;end[p+7]=bitLo&255;
    for(let i=0;i<end.length;i+=64)this.block(end,i);
    return [...this.h].map(x=>x.toString(16).padStart(8,'0')).join('');
  }
}
export async function sha256File(file: File, onProgress?: (ratio: number) => void): Promise<string> {
  const chunk = 8 * 1024 * 1024, hash = new IncrementalSha256();
  if (!file.size) onProgress?.(1);
  for (let at=0; at<file.size; at+=chunk) {
    const bytes = new Uint8Array(await file.slice(at, Math.min(file.size, at+chunk)).arrayBuffer());
    hash.update(bytes); onProgress?.(Math.min(1,(at+bytes.length)/file.size));
    await new Promise<void>((resolve)=>setTimeout(resolve,0));
  }
  return hash.digestHex();
}

export async function measureVideoFps(video: HTMLVideoElement): Promise<number | null> {
  const v = video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now:number, meta:{mediaTime:number})=>void)=>number; cancelVideoFrameCallback?: (id:number)=>void };
  if (!v.requestVideoFrameCallback) return null;
  const oldMuted=v.muted, oldTime=v.currentTime; v.muted=true; v.currentTime=Math.min(oldTime,Math.max(0,(v.duration||1)-1.2));
  const mediaTimes:number[]=[]; let callbackId=0;
  const collect=(_now:number,meta:{mediaTime:number})=>{mediaTimes.push(meta.mediaTime);callbackId=v.requestVideoFrameCallback!(collect);};
  callbackId=v.requestVideoFrameCallback(collect);
  try { await v.play(); await new Promise<void>(resolve=>setTimeout(resolve,1050)); } catch { v.cancelVideoFrameCallback?.(callbackId); v.muted=oldMuted; return null; }
  v.pause(); v.cancelVideoFrameCallback?.(callbackId); v.muted=oldMuted; v.currentTime=oldTime;
  const deltas=mediaTimes.slice(1).map((t,i)=>t-mediaTimes[i]).filter(d=>d>0.001&&d<0.2);
  if(!deltas.length)return null; deltas.sort((a,b)=>a-b); return Math.round((1/deltas[Math.floor(deltas.length/2)])*1000)/1000;
}
export function parsePositionLabels(text: string, fallbackName = ''): PositionLabels {
  const d = JSON.parse(text);
  if (!d || d.kind !== 'positions' || d.version !== 1 || d.schema_version !== 1) throw new Error('選手位置のファイルではありません');
  validateManifest(d.manifest);
  if (!d.items || Array.isArray(d.items) || typeof d.items !== 'object') throw new Error('items がありません');
  const items: PositionLabels['items'] = {};
  for (const [t, item] of Object.entries<any>(d.items)) {
    if (!finite(Number(t)) || !item) throw new Error('items の時刻が正しくありません');
    for (const who of ['p1', 'p2'] as const) {
      const p = item[who];
      if (!p || !POSITION_STATUSES.has(p.status)) throw new Error(`${t}秒の ${who} の状態が正しくありません`);
      if (p.status === 'visible' && !validBox(p.box)) throw new Error(`${t}秒の ${who} の枠が正しくありません`);
      if (p.box && !validBox(p.box)) throw new Error(`${t}秒の ${who} の枠が正しくありません`);
    }
    items[t] = {
      ...item,
      p1: { ...item.p1, ...(AI_REVIEWS.has(item.p1.ai) ? { ai: item.p1.ai } : { ai: undefined }) },
      p2: { ...item.p2, ...(AI_REVIEWS.has(item.p2.ai) ? { ai: item.p2.ai } : { ai: undefined }) },
      ...(AI_REVIEWS.has(item.maai_ai) ? { maai_ai: item.maai_ai } : { maai_ai: undefined }),
    };
  }
  if (!Array.isArray(d.anchors) || d.anchors.some((a: any) => !finite(a?.t) || !validBox(a.p1) || !validBox(a.p2))) throw new Error('anchors が正しくありません');
  return { ...d, items, labeler: d.labeler || fallbackName || '名前なし' };
}
export function positionsAgree(a: PositionPerson, b: PositionPerson): boolean {
  if (a.status !== b.status) return false;
  if (a.status !== 'visible') return true;
  if (!a.box || !b.box) return false;
  const ac = [a.box.x + a.box.w / 2, a.box.y + a.box.h / 2];
  const bc = [b.box.x + b.box.w / 2, b.box.y + b.box.h / 2];
  return Math.hypot(ac[0] - bc[0], ac[1] - bc[1]) <= 0.15 * Math.min(a.box.h, b.box.h);
}

// ---- 打突の印 ----

export type Side = 'L' | 'R';
// 打突の中身（分かる人だけ付ける。付けていない項目は「答えていない」で、採点に使わない）
export type StrikeTech = 'men' | 'kote' | 'do' | 'tsuki' | 'kotemen' | 'menmen' | 'kotedo' | 'mendo' | 'unsure';
export type StrikePartSide = 'center' | 'right' | 'left' | 'unsure';
export type StrikeWaza = 'tobikomi' | 'debana' | 'harai' | 'renzoku' | 'hiki' | 'katsugi' | 'maki' | 'feint' | 'hari' | 'osae' | 'katate'
  | 'suriage' | 'kaeshi' | 'uchiotoshi' | 'nuki' | 'unsure';
export type StrikeCenter = 'self' | 'opp' | 'even' | 'unsure';
export type StrikeCat = 'shikake' | 'oji' | 'hiki' | 'unsure';
export type StrikeChance = 'debana' | 'itsuki' | 'uke' | 'ato' | 'sagari' | 'none' | 'unsure';
export type StrikeZanshin = 'full' | 'weak' | 'none' | 'unsure';
export type StrikeDetail = {
  tech?: StrikeTech; cat?: StrikeCat; chance?: StrikeChance; zanshin?: StrikeZanshin;
  attacker?: 'p1' | 'p2' | 'unsure'; target?: 'men' | 'kote' | 'do' | 'tsuki' | 'unsure';
  contact?: 'hit' | 'miss' | 'unsure'; ippon?: 'yes' | 'no' | 'unsure';
  timing?: 'before' | 'same' | 'after' | 'unsure'; aiuchi_group?: string;
  defense?: 'dodge' | 'block' | 'counter' | 'hit_taken' | 'unsure';
  part_side?: StrikePartSide; waza?: StrikeWaza; center?: StrikeCenter;
};
export type DetailField = keyof StrikeDetail;
export type StrikeAiSuggest = { side?: Side; tech?: StrikeTech };
/**
 * ai … 時刻・左右をAIの候補から付けたか（accepted＝案のまま / edited＝人が変えた）。
 * detail_ai … 中身をAIがまとめて入れたか（suggested＝まだ人が確かめていない＝未完成）。ai_detail はAIが出した値の控え。
 */
export type StrikeMark = { t: number; frame: number; side: Side; ai?: 'accepted' | 'edited'; ai_suggest?: StrikeAiSuggest;
  detail_ai?: AiReview; ai_detail?: StrikeDetail } & StrikeDetail;
/** つばぜり合いの区間（始まり〜終わり）と、どう終わったか */
export type TsubaEnd = 'hiki' | 'wakare' | 'hansoku' | 'other' | 'unsure';
export type TsubaSpan = { t_start: number; t_end?: number; end?: TsubaEnd };
export const TSUBA_END: [TsubaEnd, string][] = [['hiki', '引き技を打った'], ['wakare', '分かれた'], ['hansoku', '反則（時間空費・押し出しなど）'], ['other', 'その他'], ['unsure', '分からない']];
export type SemeMark = { t_start: number; t_end?: number; by: 'p1' | 'p2'; type: 'kensaki' | 'ashi' | 'feint' | 'kiai' | 'other'; result: 'opp_retreat' | 'opp_attack' | 'no_reaction' | 'self_strike' | 'unsure' };

/** 画面に出す選択肢（アプリの試合分析の項目と同じ名前） */
export const DETAIL_FIELDS: { key: DetailField; title: string; options: [string, string][] }[] = [
  { key: 'attacker', title: '人物', options: [['p1', '①'], ['p2', '②'], ['unsure', '分からない']] },
  { key: 'tech', title: '技', options: [['men', '面'], ['kote', '小手'], ['do', '胴'], ['tsuki', '突き'], ['kotemen', '小手→面'], ['menmen', '面→面'], ['kotedo', '小手→胴'], ['mendo', '面→胴'], ['unsure', '分からない']] },
  { key: 'part_side', title: '部位の左右', options: [['center', '正面'], ['right', '右（右面・右小手・右胴）'], ['left', '左（左面・左小手・逆胴）'], ['unsure', '分からない']] },
  { key: 'waza', title: '技の名前', options: [['tobikomi', '飛び込み（基本）'], ['debana', '出ばな'], ['harai', '払い'], ['renzoku', '連続（二段・三段）'], ['hiki', '引き'], ['katsugi', 'かつぎ'], ['maki', 'まき'], ['feint', 'フェイント'], ['hari', '張り'], ['osae', '押さえ'], ['katate', '片手'], ['suriage', 'すりあげ（応じ）'], ['kaeshi', '返し（応じ）'], ['uchiotoshi', '打ち落とし（応じ）'], ['nuki', '抜き（応じ）'], ['unsure', '分からない']] },
  { key: 'cat', title: '分類', options: [['shikake', '仕掛け技（自分から）'], ['oji', '応じ技（相手に応じて）'], ['hiki', '引き技（鍔迫り合いから）'], ['unsure', '分からない']] },
  { key: 'center', title: '中心（打つ直前）', options: [['self', '打った人が取っていた'], ['opp', '相手が取っていた'], ['even', '互角'], ['unsure', '分からない']] },
  { key: 'chance', title: '好機', options: [['debana', '出頭'], ['itsuki', '居付いたところ'], ['uke', '受けたところ'], ['ato', '打った後'], ['sagari', '下がったところ'], ['none', 'どれでもない'], ['unsure', '分からない']] },
  { key: 'target', title: '狙い', options: [['men', '面'], ['kote', '小手'], ['do', '胴'], ['tsuki', '突き'], ['unsure', '分からない']] },
  { key: 'contact', title: '命中', options: [['hit', '当たった'], ['miss', '外れた'], ['unsure', '分からない']] },
  { key: 'ippon', title: '一本', options: [['yes', '旗あり'], ['no', '旗なし'], ['unsure', '分からない']] },
  { key: 'timing', title: '順序', options: [['before', '相手より先'], ['same', '同時'], ['after', '相手の後'], ['unsure', '分からない']] },
  { key: 'defense', title: '守り', options: [['dodge', 'よけた'], ['block', '受けた'], ['counter', '応じて打った'], ['hit_taken', '打たれた'], ['unsure', '分からない']] },
  { key: 'aiuchi_group', title: '相打ち', options: [['1', '組 1'], ['2', '組 2'], ['3', '組 3']] },
  { key: 'zanshin', title: '残心', options: [['full', '十分'], ['weak', '不十分'], ['none', 'なし'], ['unsure', '分からない']] },
];
export const detailText = (f: DetailField, v: string | undefined) =>
  (v ? (DETAIL_FIELDS.find((x) => x.key === f)?.options.find(([k]) => k === v)?.[1] ?? v) : '');
/** 一覧に出す短い要約（例: 面・仕掛け・出頭・残心あり） */
export function detailSummary(m: StrikeDetail): string {
  return DETAIL_FIELDS.map((f) => {
    const v = m[f.key];
    if (!v) return '';
    const t = detailText(f.key, v).replace(/（.*）/, '');
    return f.key === 'zanshin' ? `残心${t}` : t;
  }).filter(Boolean).join('・');
}
const pickDetail = (m: any): StrikeDetail => {
  const out: StrikeDetail = {};
  for (const f of DETAIL_FIELDS) {
    let v = m?.[f.key];
    if (f.key === 'zanshin') v = v === 'yes' ? 'full' : v === 'no' ? 'none' : v;
    if (typeof v === 'string' && f.options.some(([k]) => k === v)) (out as any)[f.key] = v;
  }
  return out;
};
/** 人が決めた中身だけ（AIが入れてまだ確かめていない値は除く）。チェックの突き合わせに使う */
export const humanDetail = (m: any): StrikeDetail => {
  const out = pickDetail(m);
  if (m?.detail_ai === 'suggested' && m.ai_detail) {
    for (const [k, v] of Object.entries(m.ai_detail)) if ((out as any)[k] === v) delete (out as any)[k];
  }
  return out;
};
/**
 * アプリに送る・まとめる前に、確かめていないAIの中身を外す（途中データで送っても、AIの答えが正解に混ざらない）。
 * AIが出した値は ai_detail に控えとして残す。選手の位置の suggested の枠は、どの採点も数えないのでそのまま。
 */
export function withoutUnconfirmedAi<T>(label: T): T {
  const l: any = label;
  if (l?.kind !== 'strikes' || !Array.isArray(l.marks)) return label;
  return { ...l, marks: l.marks.map((m: any) => {
    if (m?.detail_ai !== 'suggested') return m;
    const out = { ...m };
    for (const [k, v] of Object.entries(m.ai_detail || {})) if (out[k] === v) delete out[k];
    return out;
  }) };
}
export type StrikeLabels = {
  version: 1;
  kind: 'strikes';
  video: string;
  video_name: string;
  video_fps: number;
  frames_file: string;
  pose_fps: number;
  marks: StrikeMark[];
  seme: SemeMark[];
  tsuba?: TsubaSpan[];
  reviewed: Span[];
  attribution: 'side';
  labeler: string;
  tool: 'web';
  manifest?: VideoManifest;
  // チェック済み（正解）のときだけ
  labelers?: string[];
  checked_by?: string;
};

export function newStrikeLabels(videoName: string, skelFile: string, skel: Skeleton, labeler: string, vfps: number): StrikeLabels {
  return {
    version: 1, kind: 'strikes', video: videoName, video_name: videoName, video_fps: vfps,
    frames_file: skelFile, pose_fps: skel.pose_fps, marks: [], seme: [], tsuba: [], reviewed: [], attribution: 'side',
    labeler, tool: 'web',
  };
}

/** 古い形式（player）の印もそのまま読めるようにする。 */
export const markSide = (m: { side?: string; player?: number }): Side =>
  (m.side === 'L' || m.side === 'R' ? m.side : (m.player === 0 ? 'L' : 'R'));

/** 読み込んだ打突の印を整える（PCの道具で付けたものも読める）。 */
export function parseStrikeLabels(text: string, fallbackName = ''): StrikeLabels {
  const d = JSON.parse(text);
  if (!d || !Array.isArray(d.marks)) throw new Error('打突の印のファイルではありません（marks がありません）');
  if (d.manifest) validateManifest(d.manifest);
  return {
    ...d,
    kind: 'strikes',
    video_name: d.video_name || stem(d.video || '') || '',
    pose_fps: Number(d.pose_fps) || POSE_FPS,
    marks: d.marks.map((m) => {
      const detail = pickDetail(m);
      const suggest: StrikeAiSuggest = {};
      if (m.ai_suggest?.side === 'L' || m.ai_suggest?.side === 'R') suggest.side = m.ai_suggest.side;
      if (DETAIL_FIELDS.find((x) => x.key === 'tech')?.options.some(([v]) => v === m.ai_suggest?.tech)) suggest.tech = m.ai_suggest.tech;
      return { t: Number(m.t), frame: Number(m.frame) || 0, side: markSide(m), ...detail,
        ...(['p1', 'p2', 'unsure'].includes(m.attacker) ? { attacker: m.attacker } : {}),
        ...(typeof m.aiuchi_group === 'string' ? { aiuchi_group: m.aiuchi_group } : {}),
        ...(m.ai === 'accepted' || m.ai === 'edited' ? { ai: m.ai } : {}),
        ...(Object.keys(suggest).length ? { ai_suggest: suggest } : {}),
        ...(AI_REVIEWS.has(m.detail_ai) ? { detail_ai: m.detail_ai } : {}),
        ...(m.ai_detail && Object.keys(pickDetail(m.ai_detail)).length ? { ai_detail: pickDetail(m.ai_detail) } : {}),
      } as StrikeMark;
    }),
    seme: Array.isArray(d.seme) ? d.seme : [],
    tsuba: Array.isArray(d.tsuba) ? d.tsuba.filter((x: any) => Number.isFinite(Number(x?.t_start))) : [],
    reviewed: mergeSpans(d.reviewed || []),
    labeler: d.labeler || fallbackName || '名前なし',
  };
}

// ---- 骨格（正しい人物に乗っているか）の判定 ----

// swapped … 2人とも試合の選手に乗っているが、P1とP2が前のコマと逆の人に入れ替わっている（2026-10-16 追加）
export type TrackVerdict = 'both_ok' | 'p1_ng' | 'p2_ng' | 'both_ng' | 'swapped' | 'unsure';
// offscreen … その選手が画面に写っていない（線も出ていない）。採点から外す（2026-10-16 追加）
export type TrackCause = 'referee' | 'far_match' | 'spectator' | 'background' | 'not_shown' | 'offscreen' | null;
export type TrackItem = {
  t: number;
  group: 'uniform' | 'flagged';
  verdict: TrackVerdict;
  cause: { p1?: TrackCause; p2?: TrackCause };
  p1_present: boolean;
  p2_present: boolean;
};
export type TrackLabels = {
  version: 1;
  kind: 'tracking';
  video: string;
  video_name: string;
  frames_file: string;
  pose_fps: number;
  n: number;
  items: Record<string, TrackItem>;
  labeler: string;
  tool: 'web';
  manifest?: VideoManifest;
  labelers?: string[];
  checked_by?: string;
};

export const VERDICT_TEXT: Record<TrackVerdict, string> = {
  both_ok: '両方とも正しい', p1_ng: 'P1（緑）だけ違う', p2_ng: 'P2（シアン）だけ違う',
  both_ng: '両方とも違う', swapped: 'P1とP2が入れ替わっている', unsure: '分からない',
};
export const CAUSES: [Exclude<TrackCause, null>, string][] = [
  ['referee', '審判'], ['far_match', '奥の試合の選手'], ['spectator', '観客・関係者'],
  ['background', '床・背景・物'], ['not_shown', '骨格が出ていない（線が無い）'],
  ['offscreen', 'その選手が画面に写っていない（線も無い）'],
];
export const causeText = (c: TrackCause | undefined) =>
  (c ? (CAUSES.find(([k]) => k === c)?.[1] ?? c) : '分からない');

export function newTrackLabels(videoName: string, skelFile: string, skel: Skeleton, labeler: string, n: number): TrackLabels {
  return {
    version: 1, kind: 'tracking', video: videoName, video_name: videoName, frames_file: skelFile,
    pose_fps: skel.pose_fps, n, items: {}, labeler, tool: 'web',
  };
}

export function parseTrackLabels(text: string, fallbackName = ''): TrackLabels {
  const d = JSON.parse(text);
  if (!d || typeof d.items !== 'object' || Array.isArray(d.items)) {
    throw new Error('骨格の判定のファイルではありません（items がありません）');
  }
  if (d.manifest) validateManifest(d.manifest);
  return {
    ...d,
    kind: 'tracking',
    video_name: d.video_name || stem(d.video || '') || '',
    pose_fps: Number(d.pose_fps) || POSE_FPS,
    labeler: d.labeler || fallbackName || '名前なし',
  };
}

const MAX_HIP_MOVE_BODY = 1.5;   // matchAnalysis.ts / label_tracking.py と同じ値
const FLAGGED_RATIO = 0.25;      // 見ていただくコマのうち「飛んだコマ」に充てる割合

function hipAndScale(pose: Pose | null | undefined): [[number, number] | null, number | null] {
  if (!pose) return [null, null];
  const lh = pose.left_hip, rh = pose.right_hip, ls = pose.left_shoulder, rs = pose.right_shoulder;
  if (!(lh && rh && ls && rs)) return [null, null];
  const hip: [number, number] = [(lh.x + rh.x) / 2, (lh.y + rh.y) / 2];
  const torso = Math.abs(hip[1] - (ls.y + rs.y) / 2);
  return [hip, torso > 0.01 ? torso : null];
}

/** 追跡が乗り換えたと自動判定されるコマ（label_tracking.py の find_jumps と同じ）。 */
function findJumps(frames: SkelFrame[]): Set<number> {
  const out = new Set<number>();
  for (const k of [0, 1]) {
    let prev: [number, number] | null = null, prevI = -2, sc = 0.15;
    frames.forEach((fr, i) => {
      const [hip, torso] = hipAndScale((fr.poses || [])[k]);
      if (!hip) return;
      if (torso) sc = torso;
      if (prev && prevI === i - 1) {
        const moved = Math.hypot(hip[0] - prev[0], hip[1] - prev[1]);
        if (moved / sc > MAX_HIP_MOVE_BODY) out.add(i);
      }
      prev = hip;
      prevI = i;
    });
  }
  return out;
}

/**
 * 見ていただくコマを選ぶ（label_tracking.py の build_worklist と同じ選び方）。
 * 同じ骨格と同じ数なら、誰が開いても同じコマになる。チェックで突き合わせるため。
 */
export function buildWorklist(frames: SkelFrame[], n: number): [number, 'uniform' | 'flagged'][] {
  const usable = frames.map((_, i) => i);
  if (!usable.length) return [];
  const jumps = [...findJumps(frames)].sort((a, b) => a - b);
  const nFlag = Math.min(jumps.length, Math.floor(n * FLAGGED_RATIO));
  const nUni = n - nFlag;
  const spread = (lst: number[], k: number) => {
    if (!lst.length || k <= 0) return [];
    const step = Math.max(1, Math.floor(lst.length / k));
    return lst.filter((_, i) => i % step === 0).slice(0, k);
  };
  const picked: [number, 'uniform' | 'flagged'][] = spread(usable, nUni).map((i) => [i, 'uniform']);
  const have = new Set(picked.map(([i]) => i));
  for (const i of spread(jumps, nFlag)) if (!have.has(i)) picked.push([i, 'flagged']);
  picked.sort((a, b) => a[0] - b[0]);
  return picked;
}

/** missing は完成を止める抜け。notes は無くても使える「あると良いもの」。 */
export type Completeness = { complete: boolean; missing: string[]; notes: string[] };

const formatTime = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** UI とサーバーで同じ規則を使う、表示に依存しない完全性判定。 */
export function checkComplete(label: PositionLabels | StrikeLabels | any): Completeness {
  const missing: string[] = [], notes: string[] = [];
  if (label?.kind === 'positions') {
    const targets = Array.isArray(label.worklist) && label.worklist.length
      ? label.worklist.map((t: number) => Number(t).toFixed(3)) : Object.keys(label.items || {});
    let p1 = 0, p2 = 0, maai = 0, center = 0, aiSuggested = 0;
    for (const key of targets) {
      const item = label.items?.[key] ?? label.items?.[String(Number(key))];
      const valid = (p: any) => !!p?.status && (p.status !== 'visible' || !!p.box);
      if (!valid(item?.p1)) p1++;
      if (!valid(item?.p2)) p2++;
      if (!item?.maai) maai++;
      if (!item?.center) center++;
      if (item?.p1?.ai === 'suggested' || item?.p2?.ai === 'suggested' || item?.maai_ai === 'suggested') aiSuggested++;
    }
    if (p1) missing.push(`${p1}コマで①が未入力`);
    if (p2) missing.push(`${p2}コマで②が未入力`);
    if (aiSuggested) missing.push(`AIの案が未確認 ${aiSuggested}場面`);
    if (!(Array.isArray(label.worklist) && label.worklist.length)) {
      // 古い道具のファイルはコマの一覧が無いので、動画の最初から最後まで付いているかを見る
      const duration = Number(label.manifest?.duration || 0);
      const times = Object.keys(label.items || {}).map(Number).sort((a, b) => a - b);
      if (duration > 0 && times.length) {
        const edges = [0, ...times, duration];
        for (let i = 1; i < edges.length; i++) {
          if (edges[i] - edges[i - 1] > COVER_GAP) missing.push(`付いていない区間 ${formatTime(edges[i - 1])}〜${formatTime(edges[i])}`);
        }
      } else if (!times.length) missing.push('選手の位置が1コマもありません');
    }
    // 間合・中心・本人確認の基準は無くても追跡の正解には使える（あると良いもの）
    if (maai) notes.push(`間合が未入力 ${maai}コマ`);
    if (center) notes.push(`中心が未入力 ${center}コマ`);
    if (!Array.isArray(label.anchors) || !label.anchors.length) notes.push('本人確認の基準が未設定');
  } else if (label?.kind === 'strikes') {
    const duration = Number(label.manifest?.duration || label.duration || 0);
    const spans = mergeSpans(label.reviewed || []).map(([a, b]) => [Math.max(0, a), Math.min(duration, b)] as Span);
    if (duration > 0) {
      let cursor = 0;
      for (const [a, b] of spans) {
        if (a - cursor > REVIEW_GAP) missing.push(`見ていない区間 ${formatTime(cursor)}〜${formatTime(a)}`);
        cursor = Math.max(cursor, b);
      }
      if (duration - cursor > REVIEW_GAP) missing.push(`見ていない区間 ${formatTime(cursor)}〜${formatTime(duration)}`);
    } else if (!spans.length) missing.push('見た区間が未入力');
    const noAttacker = (label.marks || []).filter((m: any) => !['p1', 'p2', 'unsure'].includes(m.attacker) && !(m.side === 'L' || m.side === 'R')).length;
    if (noAttacker) missing.push(`打った選手が未選択 ${noAttacker}件`);
    const aiDetail = (label.marks || []).filter((m: any) => m?.detail_ai === 'suggested').length;
    if (aiDetail) missing.push(`AIが入れた中身が未確認 ${aiDetail}本`);
    if (label.partial) missing.push('途中データの印が付いています');
  } else if (label?.kind === 'shinai') {
    // 竹刀の先: 選んだコマの選手ごとに、押したか「見えない」を選んだか（backend/gt_completeness.py と同じ）
    const targets = Array.isArray(label.targets) ? label.targets : [];
    let left = 0;
    for (const tg of targets) for (const p of (Array.isArray(tg?.players) ? tg.players : [])) {
      if (!label.items?.[`${Number(tg.t).toFixed(3)}_${p}`]) left++;
    }
    if (!targets.length) missing.push('印を付けるコマがありません');
    if (left) missing.push(`竹刀の先が未入力 ${left}件`);
    if (label.partial) missing.push('途中データの印が付いています');
  } else if (label?.kind === 'people') {
    // 審判・観客: 選んだコマを全部確かめたか（囲む人がいなくても「確かめた」になる。backend/gt_completeness.py と同じ）
    const targets = Array.isArray(label.targets) ? label.targets : [];
    const left = targets.filter((t: number) => !label.items?.[Number(t).toFixed(3)]).length;
    if (!targets.length) missing.push('印を付けるコマがありません');
    if (left) missing.push(`審判・観客が未確認 ${left}コマ`);
    if (label.partial) missing.push('途中データの印が付いています');
  } else if (label?.kind === 'men') {
    // 面: 選んだコマを全部確かめたか（backend/gt_completeness.py と同じ）
    const targets = Array.isArray(label.targets) ? label.targets : [];
    const left = targets.filter((t: number) => !label.items?.[Number(t).toFixed(3)]).length;
    if (!targets.length) missing.push('印を付けるコマがありません');
    if (left) missing.push(`面が未確認 ${left}コマ`);
    if (label.partial) missing.push('途中データの印が付いています');
  }
  return { complete: missing.length === 0, missing, notes };
}

// ---- チェック（複数人の印の突き合わせ） ----

export type StrikeCluster = {
  id: string;
  side: Side;
  t: number;                    // 付けた人たちの時刻の中央
  times: (number | null)[];     // 人ごとの時刻（付けていなければ null）
  inCommon: boolean;            // 全員が見た範囲の中か
  agreed: boolean;              // 2人以上が全員付けている
  details: (StrikeDetail | null)[];   // 人ごとの中身（印を付けていなければ null）
};

/**
 * 中身の項目ごとに、付けた人たちの答えがそろっているか。
 * 答えた人が全員同じ答えならその答え。誰も答えていなければ undefined。食い違えば 'conflict'。
 */
export function detailConsensus(c: StrikeCluster, f: DetailField): string | undefined | 'conflict' {
  const vals = c.details.filter((d): d is StrikeDetail => !!d).map((d) => d[f] as string | undefined).filter((v): v is string => !!v);
  if (!vals.length) return undefined;
  return vals.every((v) => v === vals[0]) ? vals[0] : 'conflict';
}
export const hasDetailConflict = (c: StrikeCluster) => DETAIL_FIELDS.some((f) => detailConsensus(c, f.key) === 'conflict');

const medianOf = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

/**
 * 同じ打突への印を、人をまたいで1つにまとめる。
 * 左右ごとに時刻順に並べ、最初の印から STRIKE_TOL 以内で、まだ入っていない人の印を足す。
 * 同じ人の印が近くに2つあれば、2つ目は別の打突として扱う。
 */
export function clusterStrikes(files: StrikeLabels[], tol = STRIKE_TOL): { clusters: StrikeCluster[]; common: Span[] } {
  const common = intersectSpans(files.map((f) => f.reviewed));
  const clusters: StrikeCluster[] = [];
  for (const side of ['L', 'R'] as Side[]) {
    const marks = files.flatMap((f, li) => f.marks.filter((m) => m.side === side).map((m) => ({ t: m.t, li, m })));
    marks.sort((a, b) => a.t - b.t);
    let cur: { start: number; times: (number | null)[]; details: (StrikeDetail | null)[] } | null = null;
    const flush = () => {
      if (!cur) return;
      const ts = cur.times.filter((x): x is number => x != null);
      const t = Math.round(medianOf(ts) * 1000) / 1000;
      clusters.push({
        id: `${side}-${t.toFixed(3)}-${clusters.length}`, side, t, times: cur.times,
        // 止めた瞬間に印を付けると、印が見た範囲の端から少しはみ出す。
        // eval_strikes と同じく ±tol までは見た範囲の中とみなす
        inCommon: inSpans(common, t, tol),
        agreed: files.length >= 2 && ts.length === files.length,
        details: cur.details,
      });
      cur = null;
    };
    for (const m of marks) {
      if (cur && (m.t - cur.start > tol || cur.times[m.li] != null)) flush();
      if (!cur) cur = { start: m.t, times: files.map(() => null), details: files.map(() => null) };
      cur.times[m.li] = m.t;
      cur.details[m.li] = humanDetail(m.m);
    }
    flush();
  }
  clusters.sort((a, b) => a.t - b.t);
  return { clusters, common };
}

export type StrikeDecision = 'yes' | 'no' | 'unsure';

/**
 * 決めた内容から正解の印を作る。
 *   全員一致 … そのまま打突（チェックで「違う」とした場合を除く）
 *   食い違い … チェックした人が決めた通り
 *   分からない … その前後を「見た範囲」から外す。打突とも打突でないとも数えない
 * 全員が見た範囲の外の印は使わない（見ていない人がいるので、正解かどうか決められない）。
 */
export function buildCheckedStrikes(
  files: StrikeLabels[], clusters: StrikeCluster[], common: Span[],
  decisions: Record<string, StrikeDecision>, checker: string, tol = STRIKE_TOL,
  detailDecisions: Record<string, StrikeDetail> = {},
): StrikeLabels {
  const base = files[0];
  const marks: StrikeMark[] = [];
  const cut: Span[] = [];
  for (const c of clusters) {
    if (!c.inCommon) continue;
    const d = decisions[c.id] ?? (c.agreed ? 'yes' : undefined);
    if (d === 'yes') {
      // 中身: チェックした人が決めたもの > 全員の答えがそろったもの。食い違ったままなら「分からない」
      const det: StrikeDetail = {};
      for (const f of DETAIL_FIELDS) {
        const chosen = detailDecisions[c.id]?.[f.key];
        const cons = detailConsensus(c, f.key);
        const v = chosen ?? (cons === 'conflict' ? 'unsure' : cons);
        if (v) (det as any)[f.key] = v;
      }
      marks.push({ t: c.t, frame: Math.round(c.t * (base.video_fps || 30)), side: c.side, ...det });
    }
    else if (d === 'unsure') cut.push([c.t - tol - 0.1, c.t + tol + 0.1]);
  }
  return {
    ...base,
    marks: marks.sort((a, b) => a.t - b.t),
    reviewed: subtractSpans(common, cut),
    labeler: 'checked',
    labelers: files.map((f) => f.labeler),
    checked_by: checker,
    tool: 'web',
  };
}

export type TrackRow = {
  key: string;
  t: number;
  group: 'uniform' | 'flagged';
  answers: (TrackItem | null)[];
  agreed: boolean;
};

const sameAnswer = (a: TrackItem, b: TrackItem) =>
  a.verdict === b.verdict && (a.cause?.p1 ?? null) === (b.cause?.p1 ?? null) && (a.cause?.p2 ?? null) === (b.cause?.p2 ?? null);

/** 骨格の判定を、コマごとに人をまたいで並べる。全員が同じ答え（分からない以外）なら一致。 */
export function rowsForTracking(files: TrackLabels[]): TrackRow[] {
  const keys = new Set(files.flatMap((f) => Object.keys(f.items)));
  const rows: TrackRow[] = [];
  for (const key of keys) {
    const answers = files.map((f) => f.items[key] ?? null);
    const first = answers.find((a): a is TrackItem => !!a)!;
    const all = answers.every((a) => a && sameAnswer(a, first));
    rows.push({
      key, t: first.t, group: first.group, answers,
      agreed: files.length >= 2 && all && first.verdict !== 'unsure',
    });
  }
  rows.sort((a, b) => Number(a.key) - Number(b.key));
  return rows;
}

export function buildCheckedTracking(
  files: TrackLabels[], rows: TrackRow[], decisions: Record<string, TrackItem>, checker: string,
): TrackLabels {
  const items: Record<string, TrackItem> = {};
  for (const r of rows) {
    const d = decisions[r.key] ?? (r.agreed ? r.answers[0]! : undefined);
    if (d) items[r.key] = d;
  }
  return {
    ...files[0],
    items,
    labeler: 'checked',
    labelers: files.map((f) => f.labeler),
    checked_by: checker,
    tool: 'web',
  };
}

/** 骨格の判定の集計（label_tracking.py の report と同じ数え方）。 */
export function trackingReport(items: TrackItem[]) {
  const stat = (group: 'uniform' | 'flagged') => {
    const g = items.filter((x) => x.group === group && x.verdict !== 'unsure');
    if (!g.length) return null;
    const ok = g.filter((x) => x.verdict === 'both_ok').length;
    let tot = 0, wrong = 0, miss = 0, swapped = 0, offscreen = 0;
    for (const x of g) {
      if (x.verdict === 'swapped') swapped++;
      for (const [who, flag] of [['p1', 'p1_ng'], ['p2', 'p2_ng']] as const) {
        // 入れ替わりは、2人とも「別の人に乗っている」ので両方とも違うとして数える
        const bad = x.verdict === flag || x.verdict === 'both_ng' || x.verdict === 'swapped';
        // 選手が写っていないコマは、正しいとも違うとも言えないので採点から外す
        if (bad && x.cause?.[who] === 'offscreen') { offscreen++; continue; }
        if (bad && x.cause?.[who] === 'not_shown') { miss++; continue; }
        if (!x[`${who}_present`]) continue;
        tot++;
        if (bad) wrong++;
      }
    }
    return { n: g.length, ok, tot, wrong, miss, swapped, offscreen };
  };
  return { uniform: stat('uniform'), flagged: stat('flagged'), unsure: items.filter((x) => x.verdict === 'unsure').length };
}
