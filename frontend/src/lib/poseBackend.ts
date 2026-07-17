// ローカル骨格バックエンド（RTMPose）への接続。使えない場合はブラウザ処理にフォールバックする。
import { extractPoseFrames } from '@/lib/poseExtraction';
import { getPoseModelParam } from '@/lib/poseModel';

// VITE_POSE_BACKEND を設定するとリモート(クラウド)バックエンドを使う。未設定ならローカル(既定)。
const REMOTE = import.meta.env.VITE_POSE_BACKEND;
const BACKEND = REMOTE || 'http://127.0.0.1:8000';

// ヘルスチェックのタイムアウト。リモートはコールドスタートがあるので長め、ローカルは即応前提で短め
// （ローカル未起動時に素早くブラウザ処理へフォールバックできるように）。
const HEALTH_TIMEOUT_MS = REMOTE ? 8000 : 1500;

let cachedAvailable: boolean | null = null;

export async function backendAvailable() {
  if (cachedAvailable !== null) return cachedAvailable;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT_MS);
    const res = await fetch(`${BACKEND}/health`, { signal: ctrl.signal });
    clearTimeout(t);
    cachedAvailable = res.ok;
  } catch {
    cachedAvailable = false;
  }
  return cachedAvailable;
}

// 動画ファイルをバックエンドに送って骨格フレーム配列を得る
export async function extractPoseFramesRemote(file, { fps = 10, maxSeconds = 30, targets = null, model = null }: any = {}) {
  const form = new FormData();
  form.append('file', file);
  form.append('fps', String(fps));
  form.append('max_seconds', String(maxSeconds));
  form.append('targets', targets && targets.length ? JSON.stringify(targets) : '');
  // 選択中のモデルティア(t/s/m/l/x)。未指定なら保存済みの選択を使う
  form.append('model', model || getPoseModelParam());
  const res = await fetch(`${BACKEND}/extract`, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`骨格サーバーエラー: ${res.status}`);
  const json = await res.json();
  return json.frames || [];
}

// バックエンドが使えればそちら、無ければブラウザ処理で骨格抽出する統合関数
export async function extractPose({ file, url, fps = 10, maxSeconds = 30, targets = null, model = null, onStage, onProgress }: any = {}) {
  if (file && (await backendAvailable())) {
    try {
      if (onStage) onStage('server');
      return await extractPoseFramesRemote(file, { fps, maxSeconds, targets, model });
    } catch (err) {
      console.error('骨格サーバー失敗。ブラウザ処理にフォールバック:', err);
    }
  }
  return extractPoseFrames(url, { fps, maxSeconds, targets, onStage, onProgress });
}
