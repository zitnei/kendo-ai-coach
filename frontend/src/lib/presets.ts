// 本格分析用のプリセット選手（固定の3本）。
// 分析画面に「太郎・次郎・小太郎」を置き、開始ボタンで端末内の本格骨格分析を実行する。
//
// 【デプロイ時の注意】videoUrl はローカルの frontend/public/presets/*.mp4 を指す。
// これらは大容量のため .gitignore 済み（本番へは配信されない）。本番で使う場合は
// 動画を配信先（Base44ストレージ等）にアップロードし、各 videoUrl をそのURLに差し替える。

export interface Preset {
  id: string;
  name: string;
  videoUrl: string;
  ageCategory: 'adult' | 'child';
}

export const PRESETS: Preset[] = [
  { id: 'preset_taro', name: '太郎', videoUrl: '/presets/taro.mp4', ageCategory: 'adult' },
  { id: 'preset_jiro', name: '次郎', videoUrl: '/presets/jiro.mp4', ageCategory: 'adult' },
  { id: 'preset_kotaro', name: '小太郎', videoUrl: '/presets/kotaro.mp4', ageCategory: 'adult' },
];
