// 8段お手本の既定フォールバック（ユーザーが8段お手本を未登録のときに分析結果へ表示）。
// 【重要】URLはすべて YouTube oembed で実在・公開を確認済み（存在しないURLは作らない）。
//   - YkPkC_qcZF4: author_name「全日本剣道連盟」= 公式アップロード（日本剣道形）
//   - r0MCafRSco4: 範士八段の部の実試合（剣道総合サイト LET'S KENDO）
//   - @ZennipponKendoRenmei: 全日本剣道連盟 公式チャンネル（kendo.or.jp の公式SNS一覧に記載）

export type EightDanRef = { title: string; master: string; url: string; grade: string };

// 全日本剣道連盟 公式YouTubeチャンネル（実在確認済み）
export const AJKF_CHANNEL = 'https://www.youtube.com/@ZennipponKendoRenmei';

// 技によらず参照できる、範士のお手本（全日本剣道連盟 公式・検証済み）。
export const EIGHTDAN_FALLBACK: EightDanRef = {
  title: '日本剣道形（範士による）',
  master: '全日本剣道連盟 公式',
  url: 'https://www.youtube.com/watch?v=YkPkC_qcZF4',
  grade: '範士',
};

// 参考: 範士八段の実試合例（信頼できる剣道サイト・検証済み）。
export const EIGHTDAN_MATCH: EightDanRef = {
  title: '範士八段の部（第62回東京剣道祭 2022）',
  master: '佐藤勇信 × 右田重昭',
  url: 'https://www.youtube.com/watch?v=r0MCafRSco4',
  grade: '範士八段',
};
