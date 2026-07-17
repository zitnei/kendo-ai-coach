// 骨格分析モデルの選択（5段階ティア）。
// 精度/速度/VRAMの階層をアプリで選び、ローカル骨格バックエンド(YOLOv8-pose)に渡す。
// ティアキー t/s/m/l/x は backend/main.py の TIER_FILES と対応。

export type PoseTier = {
  key: 't' | 's' | 'm' | 'l' | 'x';
  file: string;      // バックエンドが読むファイル名（またはティアキーそのまま送ってもよい）
  label: string;     // 表示名
  accuracy: number;  // 精度の星（1..5）
  accuracyPlus?: boolean; // ★★★★★+ 表現
  speed: number;     // 速度の星（1..5）
  vram: string;      // 目安VRAM
  note: string;      // 用途メモ
};

// 軽量 ←→ 高精度。RTMPose t/s/m/l/x の階層に合わせ、YOLOv8-pose の n/s/m/l/x を割り当て。
export const POSE_TIERS: PoseTier[] = [
  { key: 't', file: 'yolov8n-pose.pt', label: '超軽量', accuracy: 3, speed: 5, vram: '約2GB', note: '軽量PC向け' },
  { key: 's', file: 'yolov8s-pose.pt', label: '軽量', accuracy: 4, speed: 5, vram: '約3GB', note: 'ノートPC向け' },
  { key: 'm', file: 'yolov8m-pose.pt', label: 'バランス', accuracy: 4, speed: 4, vram: '約4GB', note: 'バランス型（既定）' },
  { key: 'l', file: 'yolov8l-pose.pt', label: '高精度', accuracy: 5, speed: 4, vram: '約6GB', note: '一番人気' },
  { key: 'x', file: 'yolov8x-pose.pt', label: '最高精度', accuracy: 5, accuracyPlus: true, speed: 3, vram: '約8GB以上', note: '精度最優先' },
];

export const DEFAULT_TIER: PoseTier['key'] = 'm';
const STORAGE_KEY = 'kendo.poseModelTier';

export function getPoseTierKey(): PoseTier['key'] {
  try {
    const v = localStorage.getItem(STORAGE_KEY) as PoseTier['key'] | null;
    if (v && POSE_TIERS.some((t) => t.key === v)) return v;
  } catch { /* localStorage 不可の環境は既定を使う */ }
  return DEFAULT_TIER;
}

export function setPoseTierKey(key: PoseTier['key']): void {
  try { localStorage.setItem(STORAGE_KEY, key); } catch { /* 保存不可でも無視 */ }
}

export function getPoseTier(key: PoseTier['key'] = getPoseTierKey()): PoseTier {
  return POSE_TIERS.find((t) => t.key === key) || POSE_TIERS.find((t) => t.key === DEFAULT_TIER)!;
}

// バックエンドへ送るモデル指定。ティアキーを送れば backend 側で実ファイルに解決される。
export function getPoseModelParam(): string {
  return getPoseTierKey();
}

// 星表示のヘルパ（例: ★★★★☆）
export function stars(n: number, plus = false): string {
  return '★'.repeat(Math.max(0, Math.min(5, n))) + '☆'.repeat(Math.max(0, 5 - n)) + (plus ? '+' : '');
}
