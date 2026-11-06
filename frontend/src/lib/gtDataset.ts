// 正解データまとめ: 全部の正解ファイルを動画ごとに1つのデータにまとめ、
// まだできていない所を出し、そこだけを印付けの道具で直して、最後にまとめてVPSへ送る。
import { checkComplete, COVER_GAP, kitNumber, stem, withoutUnconfirmedAi } from '@/lib/labeling';

export type LabelKind = 'positions' | 'strikes' | 'tracking';
export type DsLabel = {
  kind: LabelKind; data: any; labeler: string;
  source: 'server' | 'file' | 'fixed'; file?: string; created?: string;
};
export type DsVideo = { sha256: string; title: string; num: number | null; video_name: string; duration: number; venue: string; labels: DsLabel[] };
export type TodoAction =
  | { type: 'positions-new' }
  | { type: 'positions-gap'; from: number; to: number }
  | { type: 'positions-frames' }
  | { type: 'strikes-new' }
  | { type: 'strikes-review'; from: number }
  | { type: 'strikes-details'; times: number[] };
export type Todo = { kind: LabelKind; text: string; action: TodoAction };

export const KIND_TEXT: Record<LabelKind, string> = { positions: '選手の位置', strikes: '打突', tracking: '骨格の判定' };
const DETAIL_KEYS: [string, string][] = [['tech', '技'], ['cat', '分類'], ['chance', '好機'], ['zanshin', '残心']];

export const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const parseClock = (s: string) => { const [m, x] = s.split(':').map(Number); return m * 60 + x; };
const sizeOf = (l: DsLabel) => l.kind === 'strikes' ? (l.data.marks?.length || 0) : Object.keys(l.data.items || {}).length;

/** ファイル名・動画名から「動画3」の番号を読む */
export function videoNumber(fileName: string, videoName: string): number | null {
  const m = fileName.match(/動画\s*(\d+)/) || videoName.match(/動画\s*(\d+)/);
  return m ? Number(m[1]) : kitNumber(videoName);
}

/** 読み込んだJSONが正解データなら DsLabel に。骨格などは null */
export function toLabel(raw: any, source: DsLabel['source'], file?: string, created?: string): DsLabel | null {
  if (!raw || !['positions', 'strikes', 'tracking'].includes(raw.kind)) return null;
  if (!/^[0-9a-f]{64}$/i.test(String(raw.manifest?.sha256 || ''))) return null;
  return { kind: raw.kind, data: raw, labeler: String(raw.labeler || '名前なし'), source, file, created };
}

/** 同じ中身は1つに。同じ人・同じ種類は、いちばん良いもの（完成→大きい→新しい→直したもの）だけ残す */
export function buildVideos(labels: DsLabel[], venues: Record<string, string> = {}, names: Record<string, string> = {}): DsVideo[] {
  const rank = (l: DsLabel) => [l.source === 'fixed' ? 1 : 0, checkComplete(l.data).complete ? 1 : 0, sizeOf(l), Date.parse(l.created || '') || 0];
  const better = (a: DsLabel, b: DsLabel) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
  const bySha = new Map<string, DsVideo>();
  const seen = new Set<string>();
  for (const l of labels) {
    const key = JSON.stringify(l.data);
    if (seen.has(key)) continue; seen.add(key);
    const sha = l.data.manifest.sha256.toLowerCase();
    let v = bySha.get(sha);
    if (!v) {
      const vn = String(l.data.video_name || '');
      const num = videoNumber(l.file || '', vn);
      v = { sha256: sha, num, title: names[sha] || (num ? `動画${num}` : stem(vn).slice(0, 12)), video_name: vn,
        duration: Number(l.data.manifest.duration || 0), venue: venues[sha] || '', labels: [] };
      bySha.set(sha, v);
    } else if (v.num == null) {
      const num = videoNumber(l.file || '', v.video_name);
      if (num) { v.num = num; v.title = names[sha] || `動画${num}`; }
    }
    const same = v.labels.findIndex((x) => x.kind === l.kind && x.labeler === l.labeler);
    if (same < 0) v.labels.push(l);
    else if (better(l, v.labels[same])) v.labels[same] = l;
  }
  return [...bySha.values()].sort((a, b) => (a.num ?? 999) - (b.num ?? 999) || a.title.localeCompare(b.title));
}

/** その種類でいちばん良い1つ（直すときはこれを直す） */
export function mainLabel(v: DsVideo, kind: LabelKind): DsLabel | null {
  const xs = v.labels.filter((l) => l.kind === kind);
  if (!xs.length) return null;
  return xs.reduce((a, b) => {
    const ca = checkComplete(a.data).complete, cb = checkComplete(b.data).complete;
    if (ca !== cb) return ca ? a : b;
    if (a.source === 'fixed' || b.source === 'fixed') return a.source === 'fixed' ? a : b;
    return sizeOf(a) >= sizeOf(b) ? a : b;
  });
}

/** まだできていない所 */
export function todosOf(v: DsVideo): Todo[] {
  const out: Todo[] = [];
  const pos = mainLabel(v, 'positions');
  if (!pos) out.push({ kind: 'positions', text: '選手の位置がまだありません', action: { type: 'positions-new' } });
  else {
    for (const m of checkComplete(pos.data).missing) {
      const gap = m.match(/(\d+:\d+)〜(\d+:\d+)/);
      if (gap) out.push({ kind: 'positions', text: `${m}（${gap[1]}〜${gap[2]} だけ付ける）`, action: { type: 'positions-gap', from: parseClock(gap[1]), to: parseClock(gap[2]) } });
      else if (/1コマもありません/.test(m)) out.push({ kind: 'positions', text: m, action: { type: 'positions-new' } });
      else out.push({ kind: 'positions', text: m, action: { type: 'positions-frames' } });
    }
  }
  const st = mainLabel(v, 'strikes');
  if (!st) out.push({ kind: 'strikes', text: '打突の印がまだありません', action: { type: 'strikes-new' } });
  else {
    for (const m of checkComplete(st.data).missing) {
      const gap = m.match(/(\d+:\d+)〜/);
      out.push({ kind: 'strikes', text: m, action: gap ? { type: 'strikes-review', from: parseClock(gap[1]) } : { type: 'strikes-details', times: [] } });
    }
    const blank = (st.data.marks || []).filter((mk: any) => DETAIL_KEYS.some(([k]) => mk[k] == null || mk[k] === ''));
    if (blank.length) {
      const what = DETAIL_KEYS.map(([k, t]) => [t, blank.filter((mk: any) => mk[k] == null || mk[k] === '').length] as const).filter(([, n]) => n).map(([t, n]) => `${t}${n}件`).join('・');
      out.push({ kind: 'strikes', text: `中身が空の印 ${blank.length}件（${what}。${blank.map((mk: any) => `${fmt(mk.t)}（${mk.side === 'L' ? '左' : mk.side === 'R' ? '右' : '?'}の選手）`).join('、')}）`, action: { type: 'strikes-details', times: blank.map((mk: any) => mk.t) } });
    }
  }
  return out;
}

/** あると良いが、無くても使えるもの */
export function notesOf(v: DsVideo): string[] {
  const out: string[] = [];
  for (const kind of ['positions', 'strikes'] as const) {
    const n = new Set(v.labels.filter((l) => l.kind === kind).map((l) => l.labeler)).size;
    if (n === 1) out.push(`${KIND_TEXT[kind]}は1人分だけ（2人目が付けると③チェックで確かめられます）`);
  }
  const pos = mainLabel(v, 'positions');
  if (pos) { const notes = checkComplete(pos.data).notes.filter((x) => /間合|中心/.test(x)); if (notes.length) out.push(`（任意）${notes.join('・')}`); }
  return out;
}

// ---- 直す: まとめ → 印付けの道具 → まとめ（このブラウザの中で受け渡す） ----
export type FixRequest = { kind: 'positions' | 'strikes'; sha256: string; title: string; text: string; data: any | null; focus?: number; times?: number[]; positions?: any };
const FIX_KEY = 'gt-fix-request';
const RESULT_KEY = (kind: string, sha: string) => `gt-fix-result:${kind}:${sha.toLowerCase()}`;

/** 抜けた区間に、ほかと同じくらいの間隔で場面を足す */
export function withGapScenes(data: any, from: number, to: number): any {
  const duration = Number(data.manifest?.duration || 0);
  const old = (Array.isArray(data.worklist) && data.worklist.length ? data.worklist : Object.keys(data.items || {})).map(Number);
  const step = duration > 0 ? Math.min(COVER_GAP / 2, duration / 80) : 1.3;
  const add: number[] = [];
  for (let t = from + step / 2; t < to; t += step) if (!old.some((o) => Math.abs(o - t) < step / 2)) add.push(Number(t.toFixed(3)));
  return { ...data, worklist: [...new Set([...old, ...add])].sort((a, b) => a - b) };
}

export function requestFix(req: FixRequest) {
  try { localStorage.setItem(FIX_KEY, JSON.stringify(req)); } catch { /* 入らなければ、道具はふつうに始まる */ }
}
/** 道具側: いま開いた動画（sha）に合う直しの依頼があれば返す */
export function fixFor(kind: 'positions' | 'strikes', sha: string | undefined): FixRequest | null {
  if (!sha) return null;
  try {
    const r = JSON.parse(localStorage.getItem(FIX_KEY) || 'null') as FixRequest | null;
    return r && r.kind === kind && r.sha256.toLowerCase() === sha.toLowerCase() ? r : null;
  } catch { return null; }
}
export function pendingFix(kind: 'positions' | 'strikes'): FixRequest | null {
  try { const r = JSON.parse(localStorage.getItem(FIX_KEY) || 'null'); return r?.kind === kind ? r : null; } catch { return null; }
}
/** 道具側: 直した結果を、まとめに戻す */
export function saveFixResult(kind: 'positions' | 'strikes', data: any) {
  const sha = data?.manifest?.sha256; if (!sha) return;
  try { localStorage.setItem(RESULT_KEY(kind, sha), JSON.stringify({ at: new Date().toISOString(), data })); } catch { /* 容量が無いときは、書き出しで戻す */ }
}
/** まとめ側: 直した結果を全部読む */
export function readFixResults(): DsLabel[] {
  const out: DsLabel[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      if (!k.startsWith('gt-fix-result:')) continue;
      const v = JSON.parse(localStorage.getItem(k) || 'null');
      const l = v && toLabel(v.data, 'fixed', undefined, v.at);
      if (l) out.push(l);
    }
  } catch { /* 読めなければ無し */ }
  return out;
}
export function clearFixResults() {
  try {
    const ks: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) || ''; if (k.startsWith('gt-fix-result:') || k === FIX_KEY) ks.push(k); }
    ks.forEach((k) => localStorage.removeItem(k));
  } catch { /* なし */ }
}

/** VPSへ送る1つのデータ */
export function datasetPayload(videos: DsVideo[]) {
  return {
    kind: 'gt_dataset', version: 1, created_at: new Date().toISOString(),
    purpose: '知らない選手・知らない会場でも当たるかを確かめ、調整するための正解データ',
    videos: videos.map((v) => ({
      sha256: v.sha256, title: v.title, video_name: v.video_name, duration: v.duration, venue: v.venue.trim(),
      todos: todosOf(v).map((t) => `${KIND_TEXT[t.kind]}: ${t.text}`),
      labels: v.labels.map((l) => ({ kind: l.kind, labeler: l.labeler, main: mainLabel(v, l.kind) === l, data: withoutUnconfirmedAi(l.data) })),
    })),
  };
}
