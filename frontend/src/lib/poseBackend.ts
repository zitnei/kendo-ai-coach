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
// 使うサーバーが対応している機能（/health の features）。古いサーバーは空
let serverFeatures: string[] = [];

async function ping(base: string, timeoutMs: number): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`${base}/health`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return false;
    try {
      const j = await res.json();
      serverFeatures = Array.isArray(j?.features) ? j.features : [];
    } catch { serverFeatures = []; }
    return true;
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

function buildForm(file, { fps, maxSeconds, targets, model, opponent = '' }: any) {
  const form = new FormData();
  form.append('file', file);
  form.append('fps', String(fps));
  form.append('max_seconds', String(maxSeconds));
  form.append('targets', targets && targets.length ? JSON.stringify(targets) : '');
  // 'position' = 自分だけ選んだ。相手は間合いを測る位置（腰）だけ返してもらう
  form.append('opponent', opponent || '');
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
  return frames;
}

// 動画ファイルをバックエンドに送って骨格フレーム配列を得る（同期・短い動画向け）
export async function extractPoseFramesRemote(file, { fps = 10, maxSeconds = DEFAULT_MAX_SECONDS, targets = null, model = null, opponent = '' }: any = {}) {
  const form = buildForm(file, { fps, maxSeconds, targets, model, opponent });
  const res = await fetch(`${BACKEND}/extract`, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`骨格サーバーエラー: ${res.status}`);
  return toFrames(await res.json());
}

// 長い動画向け：ジョブを作って進捗をポーリングし、完了後に結果を取得する。
// 接続を掴んだままにしないので、数分の動画でもタイムアウトせず進捗も出せる。
export async function extractPoseFramesJob(file, { fps = 10, maxSeconds = DEFAULT_MAX_SECONDS, targets = null, model = null, opponent = '', onProgress }: any = {}) {
  const form = buildForm(file, { fps, maxSeconds, targets, model, opponent });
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
export async function extractPose({ file, url, fps = 10, maxSeconds = DEFAULT_MAX_SECONDS, targets = null, model = null, opponent = '', onStage, onProgress, durationSec = 0 }: any = {}) {
  if (file && (await backendAvailable())) {
    // 自分だけ（相手は位置だけ）に対応していない古いサーバーでは、1人だけ渡すと相手が
    // 出ず間合いが測れない（打突が数えられない）。その場合は今までどおり自動で2人を出し、
    // 相手は呼び出し側で位置だけにする。
    if (opponent === 'position' && !serverFeatures.includes('opponent_position')) {
      targets = null;
      opponent = '';
    }
    try {
      if (onStage) onStage('server');
      // 長い動画は非同期ジョブ（進捗が出る）、短い動画は同期（往復が少なく速い）
      const dur = durationSec || (await probeDuration(url));
      const span = Math.min(dur || maxSeconds, maxSeconds);
      const useJob = span > JOB_THRESHOLD_SECONDS;
      return useJob
        ? await extractPoseFramesJob(file, { fps, maxSeconds, targets, model, opponent, onProgress })
        : await extractPoseFramesRemote(file, { fps, maxSeconds, targets, model, opponent });
    } catch (err) {
      console.error('骨格サーバー失敗。ブラウザ処理にフォールバック:', err);
    }
  }
  // ブラウザ処理は「相手は位置だけ」を知らないので、自分だけのときは自動で2人を出す
  // （相手は呼び出し側で位置だけにする）
  return extractPoseFrames(url, { fps, maxSeconds, targets: opponent === 'position' ? null : targets, onStage, onProgress });
}
