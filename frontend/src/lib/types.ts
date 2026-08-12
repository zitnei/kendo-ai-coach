// アプリ共通のドメイン型。動的な関節アクセスや将来の項目追加に備え、
// 主要フィールドを明示しつつ index signature で拡張を許容する（実務的 strict）。

/** 1関節の正規化座標（0-1）と可視度 */
export interface Joint {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

/** 1人分の骨格（関節名 → Joint） */
export type Pose = Record<string, Joint>;

/**
 * 骨格が出せなかったフレームの理由。
 * 空欄のまま見せると「解析に失敗した」のか「そもそも映っていない」のか区別できないため、
 * 理由を添えて伝える（剣道では鍔迫り合いで重なる場面こそ重要なので、その旨を明示する）。
 */
export type PoseStatus =
  | 'tracked'       // 骨格あり
  | 'clinch'        // 相手と重なって見えない（鍔迫り合い等）
  | 'occluded'      // 審判など他の人に隠れて見えない
  | 'out_of_view'   // 画面の外へ出た
  | 'undetected'    // 映っているはずだが検出できなかった
  | 'unknown'       // 判定材料が無い（試合開始前など）
  | 'not_filmed'    // 試合が撮られていない区間（評価の分母から外す）
  | 'interpolated'; // 重なりで検出できず、前後の実位置から推定して表示している

/** 1フレーム。先頭選手の関節を直接持ち、全選手を poses に格納する */
export interface Frame {
  poses?: Pose[];
  /** 選手①/選手② それぞれの状態。骨格が無いときの理由が分かる */
  status?: PoseStatus[];
  [joint: string]: Joint | Pose[] | PoseStatus[] | undefined;
}

export type AgeCategory = 'adult' | 'child';

/** 心技体スコアの1項目 */
export interface ScoreItem {
  name: string;
  score: number;
  comment?: string;
  [k: string]: any;
}

/** 心技体スコアの1カテゴリー */
export interface ScoreCategory {
  name: string;
  key: string;
  score: number;
  items: ScoreItem[];
  [k: string]: any;
}

/** 剣豪の教え */
export interface Teaching {
  text: string;
  source: string;
  modern: string;
  master?: string;
  kengoId?: string;
  [k: string]: any;
}

/** 心技体の詳細スコア（JSON化して保存される中身） */
export interface ScoreDetails {
  total_score: number;
  categories?: ScoreCategory[];
  teaching?: Teaching;
  templateComparison?: any;
  [k: string]: any;
}

/** 練習ドリル */
export interface Drill {
  name: string;
  description: string;
  category: string;
  priority?: string;
  sets?: string;
  frequency?: string;
  [k: string]: any;
}

/** 練習メニュー */
export interface PracticeMenu {
  focus_areas: string[];
  drills: Drill[];
  weekly_schedule: { day: string; activity: string }[];
  advice: string;
  [k: string]: any;
}

/** 分析結果。メタデータは Base44、動画と骨格は端末内（store.ts 参照） */
export interface Analysis {
  id: string;
  created_date: string;
  /** 分析を実施した日時。created_date はサーバー採番なので、並べ替え・グラフはこちらを優先する */
  performed_date?: string;
  /** 移行した分析だけが持つ旧ID。端末内の動画・骨格を引くキーになる */
  local_id?: string;
  status: string;
  title?: string;
  technique_type?: string;
  age_category?: AgeCategory | string;
  total_score?: number;
  gi_score?: number;
  tai_score?: number;
  shin_score?: number;
  score_details?: string; // JSON文字列
  practice_menu?: string; // JSON文字列
  ai_comment?: string;
  [k: string]: any;
}

/** 選手プロフィール */
export interface Player {
  id: string;
  name?: string;
  age?: number | string;
  gender?: string;
  height_cm?: number | string;
  weight_kg?: number | string;
  bmi?: number;
  kendo_grade?: string;
  experience_years?: number | string;
  dominant_hand?: string;
  strengths?: string;
  weaknesses?: string;
  injury_history?: string;
  [k: string]: any;
}
