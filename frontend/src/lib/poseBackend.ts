// ローカル骨格バックエンド（RTMPose）への接続。使えない場合はブラウザ処理にフォールバックする。
import { extractPoseFrames } from '@/lib/poseExtraction';
import { getPoseModelParam } from '@/lib/poseModel';

// 骨格サーバーは2か所を順に探す。
//   1. このPCで動かしている骨格サーバー（GPUがあれば速い）
//   2. 常時起動のサーバー（KAGOYA CLOUD VPS・CPU）。VITE_POSE_BACKEND で差し替えられる
// どちらも使えなければ、ブラウザだけで骨格を出す。
const LOCAL_BACKEND = 'http://127.0.0.1:8000';
const REMOTE_BACKEND = import.meta.env.VITE_POSE_BACKEND || 'https://133-18-141-81.sslip.io';
// 常時起動のサーバーで使うモデル（CPU なので固定。画面の選択はこのPCの骨格サーバーにだけ効く）
export const REMOTE_TIER = 'm';

/** いま使っている骨格サーバーが、常時起動のサーバー（VPS）か。 */
export function usingRemoteBackend(): boolean {
  return cachedAvailable === true && BACKEND === REMOTE_BACKEND;
}

// ローカルは即応するはずなので短く（未起動ならすぐ次へ）、リモートは通信のぶん長めに待つ
const LOCAL_TIMEOUT_MS = 1500;
const REMOTE_TIMEOUT_MS = 8000;

let BACKEND = LOCAL_BACKEND;
let cachedAvailable: boolean | null = null;

async function ping(base: string, timeoutMs: number): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`${base}/health`, { signal: ctrl.signal });
    clearTimeout(t);
    return res.ok;
  } catch {
    return false;
  }
}

export async function backendAvailable() {
  if (cachedAvailable !== null) return cachedAvailable;
  if (await ping(LOCAL_BACKEND, LOCAL_TIMEOUT_MS)) {
    BACKEND = LOCAL_BACKEND;
    cachedAvailable = true;
  } else if (REMOTE_BACKEND && await ping(REMOTE_BACKEND, REMOTE_TIMEOUT_MS)) {
    BACKEND = REMOTE_BACKEND;
    cachedAvailable = true;
  } else {
    cachedAvailable = false;
  }
  return cachedAvailable;
}

// 解析する最大秒数の既定。数分の動画も扱える（サーバー実測: 3分/5fps で約80秒）。
export const DEFAULT_MAX_SECONDS = 300;

// これを超える長さはジョブAPI（非同期・進捗つき）を使う。短い動画は同期の方が速い。
const JOB_THRESHOLD_SECONDS = 45;
const JOB_POLL_INTERVAL_MS = 1500;

// 動画の長さを調べる（同期処理とジョブ処理のどちらを使うか決めるため）。
// 取得できなければ 0 を返し、呼び出し側は同期処理にフォールバックする。
function probeDuration(url): Promise<number> {
  return new Promise((resolve) => {
    if (!url) return resolve(0);
    const v = document.createElement('video');
    const done = (sec: number) => { v.removeAttribute('src'); resolve(sec); };
    const timer = setTimeout(() => done(0), 4000);
    v.preload = 'metadata';
    v.onloadedmetadata = () => {
      clearTimeout(timer);
      done(Number.isFinite(v.duration) ? v.duration : 0);
    };
    v.onerror = () => { clearTimeout(timer); done(0); };
    v.src = url;
  });
}

function buildForm(file, { fps, maxSeconds, targets, model }) {
  const form = new FormData();
  form.append('file', file);
  form.append('fps', String(fps));
  form.append('max_seconds', String(maxSeconds));
  form.append('targets', targets && targets.length ? JSON.stringify(targets) : '');
  // 選択中のモデルティア(t/s/m/l/x)。未指定なら保存済みの選択を使う。
  // 常時起動のサーバー（VPS）はCPUしか無く、l/x だと1分の動画に数十分かかるので m に固定する
  // （実測: 10秒の動画で m=約57秒。今までの精度は m で測ってきた）。
  const tier = BACKEND === REMOTE_BACKEND ? REMOTE_TIER : (model || getPoseModelParam());
  form.append('model', tier);
  return form;
}

function toFrames(json) {
  const frames = json.frames || [];
  // サーバーの処理時間上限（Vercel等のCPU環境）に達した場合、そこまでの部分結果が返る。
  // 配列に印だけ付けて呼び出し側（VideoUpload）で利用者に知らせられるようにする。
  if (json.truncated) (frames as any).truncated = true;
  if (json.diagnostics) (frames as any).diagnostics = json.diagnostics;
  // 選手の見た目を覚えて追う仕組みが選んだ2人（「この2人で合っていますか？」で確かめる）
  if (json.reid) (frames as any).reid = json.reid;
  return frames;
}

/** サーバーが選手を選んだときの情報（backend/player_reid.py） */
export type ReidInfo = {
  token: string;
  seed_frame: number;
  seed_time: number;
  /** AI が選んだ2人（①, ②）。candidates の idx */
  chosen: [number, number];
  candidates: { idx: number; bbox: [number, number, number, number] }[];
  /** 動画の上で利用者が押して選んだ2人（AI が選んだのではない） */
  tapped?: boolean;
};

/** 選び直した2人で、骨格を追い直す（サーバーに残っている検出を使うので速い） */
export async function retrackPose(token: string, frame: number, idx: [number, number]) {
  const res = await fetch(`${BACKEND}/retrack`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, frame, idx }),
  });
  if (!res.ok) {
    if (res.status === 404) throw new Error('時間がたって選び直しの情報が消えました。もう一度アップロードしてください');
    // サーバーが返した理由（例: 「選んだ人が小さすぎて…」）をそのまま見せる。読めなければ番号だけ
    let why = '';
    try { why = String((await res.json())?.error || ''); } catch { /* 読めない */ }
    throw new Error(why ? `選び直せませんでした: ${why}。別の場面で2人を押してみてください` : `骨格サーバーエラー: ${res.status}`);
  }
  return toFrames(await res.json());
}

/** 選び直しの画面で、動画の秒 t の「選べる人の枠」を聞く。古いサーバー（この入口が無い）ときは 'old' */
export async function reidCandidatesAt(token: string, t: number):
  Promise<{ frame: number; time: number; candidates: ReidInfo['candidates'] } | 'old'> {
  const res = await fetch(`${BACKEND}/retrack/candidates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, t }),
  });
  let body: any = null;
  try { body = await res.json(); } catch { /* 読めない */ }
  if (res.status === 404 && body?.detail === 'Not Found') return 'old';
  if (!res.ok) throw new Error(String(body?.error || `骨格サーバーエラー: ${res.status}`));
  return body;
}

// 動画ファイルをバックエンドに送って骨格フレーム配列を得る（同期・短い動画向け）
export async function extractPoseFramesRemote(file, { fps = 10, maxSeconds = DEFAULT_MAX_SECONDS, targets = null, model = null }: any = {}) {
  const form = buildForm(file, { fps, maxSeconds, targets, model });
  const res = await fetch(`${BACKEND}/extract`, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`骨格サーバーエラー: ${res.status}`);
  return toFrames(await res.json());
}

// 長い動画向け：ジョブを作って進捗をポーリングし、完了後に結果を取得する。
// 接続を掴んだままにしないので、数分の動画でもタイムアウトせず進捗も出せる。
export async function extractPoseFramesJob(file, { fps = 10, maxSeconds = DEFAULT_MAX_SECONDS, targets = null, model = null, onProgress }: any = {}) {
  const form = buildForm(file, { fps, maxSeconds, targets, model });
  const created = await fetch(`${BACKEND}/jobs`, { method: 'POST', body: form });
  if (!created.ok) throw new Error(`骨格サーバーエラー: ${created.status}`);
  const { jobId } = await created.json();

  // 完了/失敗まで進捗を見に行く
  for (;;) {
    await new Promise((r) => setTimeout(r, JOB_POLL_INTERVAL_MS));
    const res = await fetch(`${BACKEND}/jobs/${jobId}`);
    if (!res.ok) throw new Error(`ジョブ状態の取得に失敗: ${res.status}`);
    const st = await res.json();
    if (onProgress && typeof st.progress === 'number') onProgress(st.progress);
    if (st.status === 'error') throw new Error(st.error || '骨格解析に失敗しました');
    if (st.status === 'done') break;
  }

  const resultRes = await fetch(`${BACKEND}/jobs/${jobId}/result`);
  if (!resultRes.ok) throw new Error(`結果の取得に失敗: ${resultRes.status}`);
  const json = await resultRes.json();
  // 受け取ったらサーバー側のメモリを解放（失敗しても一定時間で自動削除される）
  fetch(`${BACKEND}/jobs/${jobId}`, { method: 'DELETE' }).catch(() => {});
  return toFrames(json);
}

// バックエンドが使えればそちら、無ければブラウザ処理で骨格抽出する統合関数
export async function extractPose({ file, url, fps = 10, maxSeconds = DEFAULT_MAX_SECONDS, targets = null, model = null, onStage, onProgress, durationSec = 0 }: any = {}) {
  if (file && (await backendAvailable())) {
    try {
      if (onStage) onStage('server');
      // 長い動画は非同期ジョブ（進捗が出る）、短い動画は同期（往復が少なく速い）
      const dur = durationSec || (await probeDuration(url));
      const span = Math.min(dur || maxSeconds, maxSeconds);
      const useJob = span > JOB_THRESHOLD_SECONDS;
      return useJob
        ? await extractPoseFramesJob(file, { fps, maxSeconds, targets, model, onProgress })
        : await extractPoseFramesRemote(file, { fps, maxSeconds, targets, model });
    } catch (err) {
      console.error('骨格サーバー失敗。ブラウザ処理にフォールバック:', err);
    }
  }
  return extractPoseFrames(url, { fps, maxSeconds, targets, onStage, onProgress });
}
