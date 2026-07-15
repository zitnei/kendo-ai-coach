// 本格分析用のプリセット選手（固定の3本）。
// 分析画面に「小太郎・三郎・小次郎」を置き、骨格分析ボタンで端末内の本格骨格分析を実行する。
//
// 【動画の配信】videoUrl は Cloudinary（cloud: olkm154e）にホスティングした本番URLを指す。
// 骨格分析セクションは videoUrl を fetch → blob 化して端末内で解析するため、
// 配信元は CORS 許可が必要（Cloudinary の res.cloudinary.com は許可済み）。
// 差し替える場合は Cloudinary に動画をアップロードし、その配信URLをここに設定する。
// （ローカル確認用の frontend/public/presets/*.mp4 は .gitignore 済み・本番未配信）

export interface Preset {
  id: string;
  name: string;
  videoUrl: string;
  ageCategory: 'adult' | 'child';
}

export const PRESETS: Preset[] = [
  { id: 'preset_kotaro', name: '小太郎', videoUrl: 'https://res.cloudinary.com/olkm154e/video/upload/v1784086345/kotaro_oqro7d.mp4', ageCategory: 'adult' },
  { id: 'preset_saburo', name: '三郎', videoUrl: 'https://res.cloudinary.com/olkm154e/video/upload/v1784086465/saburo_zu7nja.mp4', ageCategory: 'adult' },
  { id: 'preset_kojiro', name: '小次郎', videoUrl: 'https://res.cloudinary.com/olkm154e/video/upload/v1784086353/kojiro_j8ntws.mp4', ageCategory: 'adult' },
];
