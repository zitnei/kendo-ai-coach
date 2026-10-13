// 強豪校（大学・高校）と名監督の剣道動画（YouTube）。お手本動画ページの「強豪校・監督」に出す。
//
// 2026-10-13 追加。すべて YouTube oEmbed で「公開中・アプリ内で再生できる」ことを確かめたもの。
// 入れていないもの:
//   ・DVD・雑誌付録・用品の宣伝が目的の動画
//   ・テレビ番組などを第三者がそのまま上げ直したと思われる動画
//   ・投稿者がアプリ内再生（埋め込み）を止めている動画（例: BUSHIZO TV の筑波大学の稽古シリーズ）
// 足すときは、同じく oEmbed で確かめてから入れる。タイトルは中身が分かる短い言い方にしている。

export type SchoolKind = '大学' | '高校' | '監督';
/** 動画の種類（カードの札に出す） */
export type ClipType = '稽古' | '試合' | '紹介' | '話' | 'ニュース';

export interface SchoolGroup {
  kind: SchoolKind;
  name: string;
  /** [YouTubeのID, タイトル, 種類, 投稿者] */
  videos: [string, string, ClipType, string][];
}

const LK = "剣道総合サイト LET'S KENDO";
const BZ = 'BUSHIZO TV';
const KJI = 'Kendo Jidai International';
const AJKF = '全日本剣道連盟';
const KM = '剣道まっしぐら!';
const KN = '剣道日本チャンネル';

export const SCHOOL_GROUPS: SchoolGroup[] = [
  // ---------------- 大学 ----------------
  { kind: '大学', name: '筑波大学', videos: [
    ['DTvj0iGOp_c', '筑波大学剣道部 紹介動画', '紹介', '筑波大学スポーツ【公式】'],
    ['OxUEGE5m0G4', '筑波大学剣道部による模範稽古（令和4年度 全日本少年少女武道錬成大会）', '稽古', AJKF],
    ['5_mnHMj71_U', '超一流選手の基本稽古', '稽古', KM],
    ['MyD2tPu-EmY', '第75回関東学生優勝大会 準々決勝 筑波大×日本体育大', '試合', LK],
    ['bx96JjiLlO0', '第68回関東学生優勝大会（2019）決勝 筑波大×中央大', '試合', LK],
  ] },
  { kind: '大学', name: '国士舘大学', videos: [
    ['epb0uI1Unys', '国士舘大学剣道部 Promotion Video', '紹介', '国士舘スポーツチャンネル'],
    ['uZ1e9yZvq84', '剣道部の寒稽古', '稽古', '国士舘スポーツチャンネル'],
    ['x4gJt9mBQLw', 'これが国士舘大学の稽古だ ①切り返し', '稽古', KJI],
    ['MNOFCdjMXSc', 'これが国士舘大学の稽古だ ②追い込み', '稽古', KJI],
    ['ZzZHf4zG7BU', 'これが国士舘大学の稽古だ ③打ち込み稽古・地稽古', '稽古', KJI],
    ['ASPL63dEpuQ', '基礎基本の徹底！だから国士舘は強くなる', '稽古', KM],
    ['gnAXdJKW1eI', '国士舘大学 3選手の技（剣道日本 2026年4月号連動）', '稽古', KN],
    ['VhAtUpMX4P4', '学生剣道優勝大会2025 決勝 筑波大×国士舘大 ダイジェスト', '試合', '毎日新聞SPORTSチャンネル【公式】'],
    ['_2mbfX9SXp8', '第75回関東学生優勝大会 準々決勝 國士舘×東洋大', '試合', LK],
  ] },
  { kind: '大学', name: '中央大学', videos: [
    ['zEm10K0wZfo', '中央大学 小川燦選手の得意技〈上段からの諸手小手〉', '稽古', BZ],
    ['1SmvqjmFJ5I', '中央大学主将の技（剣道日本 特典映像）', '稽古', KN],
    ['xU3oYDXv_Kw', '決勝 中央大×明治大（先鋒 福岡×大駒）', '試合', LK],
    ['VVR90ICTFmM', '準決勝 筑波大×中央大', '試合', LK],
    ['kb1UDt8SA2w', '決勝戦 中央大×明治大（先鋒 小幡×吉田）', '試合', LK],
    ['hLr2hvYw-lI', '決勝戦 筑波大×中央大（未公開アングル版）', '試合', LK],
  ] },
  { kind: '大学', name: '大阪体育大学', videos: [
    ['4InaOQpsyK4', '剣道部男子 紹介MOVIE', '紹介', 'OUHSPR＝大阪体育大学公式チャンネル'],
    ['hDelyRo0ssw', '剣道部女子 紹介MOVIE', '紹介', 'OUHSPR＝大阪体育大学公式チャンネル'],
    ['a1kCyy5_QLM', '大阪体育大学剣道部の紹介', '紹介', KJI],
    ['cWziRjvtT6o', '切り返し・打ち込み', '稽古', KJI],
    ['NW8PMoQmCE8', '稽古風景', '稽古', KJI],
    ['2QX2etRTee4', '寒稽古', '稽古', '大阪体育大学剣道部OBOG会'],
    ['QtWvbPYirho', '第64回全日本学生優勝大会（H28）決勝 中央大×大阪体育大', '試合', LK],
    ['mq9WLsK_zD0', '学生剣道オープン大会2024 女子準決勝 近畿大A×大阪体育大A', '試合', '毎日新聞SPORTSチャンネル【公式】'],
  ] },
  { kind: '大学', name: '法政大学', videos: [
    ['uDznLuEUuQo', '法政大の得意技講座 #2 矢野将利', '稽古', BZ],
    ['I1N5tad3oLA', '法政大の得意技講座 #3 三宅涼介', '稽古', BZ],
    ['mwkeDK17W0A', '法政大の得意技講座 #10 中村謙伸', '稽古', BZ],
    ['1o9CF3I-i7U', '決勝戦 筑波大×法政大（先鋒 森×徳永）', '試合', LK],
    ['jA_EbW8T1Gk', '決勝戦 法政大×筑波大（先鋒 藤江×川上）', '試合', LK],
    ['dTe2jR0QLJQ', '準々決勝 慶応義塾×法政大', '試合', LK],
    ['x-Y7mlUEVGI', '第1回東京六大学剣道大会【法政大学編】', '紹介', LK],
  ] },

  // ---------------- 高校 ----------------
  { kind: '高校', name: '九州学院高校', videos: [
    ['yqhBdOWkTIc', 'インターハイ（H28）男子団体決勝 史上初の4連覇', '試合', LK],
    ['RpOA1dAUao4', '決勝・男子 長崎南山×九州学院', '試合', LK],
    ['9S5s9KnxrHE', '男子準決勝 九州学院×福大大濠', '試合', LK],
    ['K2WApbBJxfc', '準決勝 男子団体 龍谷×九州学院', '試合', LK],
    ['dOvmTgLGVjQ', '「自分で乗り越えなきゃ通用しない」鍛錬の軌跡', 'ニュース', 'RKK NEWS DIG'],
    ['lmnHGKzeEFI', '25大会ぶりに県大会優勝を逃す 名門の再起', 'ニュース', 'RKK NEWS DIG'],
    ['Pr8s8bjpp6A', '九州学院時代の1日を再現（OB 梶谷彪雅）', '紹介', '梶谷彪雅-剣道KENDO-'],
  ] },
  { kind: '高校', name: '中村学園高校', videos: [
    ['h8QCaf1lqDk', 'インターハイ6連覇！強さのヒミツを徹底調査', '稽古', '高校生のじかん'],
    ['G7lcNBFd-Fw', '日本一の練習（中村学園女子高校 剣道部）', '稽古', '高校生のじかん'],
    ['8tycDJ8-ubk', 'インターハイに密着', '紹介', '高校生のじかん'],
    ['4_02xag_8aM', 'インターハイへの道【目指すは日本一】', '紹介', '高校生のじかん'],
    ['wSod7OwEK6Q', '中村学園女子高の稽古（前半）', '稽古', KN],
    ['XjWypVwcWQM', '中村学園女子高の稽古（後編）', '稽古', KN],
    ['Fv7ZD9h4lVg', 'インターハイ4連覇の常勝校 稽古風景 #1', '稽古', BZ],
    ['sE-EG4-5eJ8', '高校剣道界の絶対女王 インターハイ連覇へ密着', 'ニュース', 'RKB毎日放送NEWS'],
    ['7Um4fYbqJgc', '合言葉は「姉妹の絆」', 'ニュース', 'RKB毎日放送NEWS'],
    ['FXvsn5Aza5M', '魁星旗2025 女子決勝 3連覇', '試合', '秋田魁新報'],
  ] },
  { kind: '高校', name: '守谷高校', videos: [
    ['4XXRJ6KalNE', '守谷高校 春夏連覇記念 特集（2023）', '試合', LK],
    ['_kBUTB00S7k', '決勝戦 女子団体 守谷×東海大浦安', '試合', LK],
    ['do_ZVr0BzDU', '決勝・女子 守谷×東奥義塾', '試合', LK],
    ['4BiJ4uoYkTg', '関東大会 女子個人決勝 吉村×伊東（守谷同士）', '試合', LK],
    ['wJDRwJoObPA', '守谷高校の稽古【面打ち】', '稽古', BZ],
    ['0am5V9mn6t8', '守谷高校の稽古【引き技】', '稽古', BZ],
    ['mnSpc0P5DCc', '守谷高校の稽古【部内戦】', '稽古', BZ],
    ['ul-RNjIcQgE', '打突の機会は「2・3・4」で体得せよ', '稽古', KM],
    ['aqmg9Zb9l7g', '最強の選手＋最高の指導者＝高校二冠', '紹介', KM],
    ['ni5utXbgfKg', '名門・守谷高校剣道部 寮生活に潜入', '紹介', BZ],
  ] },
  { kind: '高校', name: '島原高校', videos: [
    ['BpkhW8kl2XQ', '島原高校の稽古 前編', '稽古', KN],
    ['vEhx0BDAl6Y', '切り返し', '稽古', KJI],
    ['Jo1P0dREQIE', 'タイヤ打ち', '稽古', KJI],
    ['I1XMVOWSQUY', '稽古 パート1', '稽古', KJI],
    ['x-fhRRVmQSc', '準々決勝・男子団体 島原×敬徳', '試合', LK],
    ['QIaiVOg12m0', '準々決勝・男子 島原×福岡第一', '試合', LK],
    ['48Uhw_9EOKI', '目指すは全国大会でのアベック優勝', 'ニュース', 'KTNテレビ長崎'],
    ['hcpHJGxnJuA', '悲願の日本一へ 全国選抜準優勝の悔しさを糧に', 'ニュース', 'NCC長崎文化放送'],
  ] },
  { kind: '高校', name: '高千穂高校', videos: [
    ['egkw-tg_Twk', '名門高千穂高校剣道部の練習 vol.2', '稽古', KJI],
    ['pTtgqaPszfg', '長身の上段の構え対策（見事な返し技）林拓郎', '稽古', 'G-武道'],
    ['9PmRUYZUw44', '男子団体決勝 高千穂×島原（代表戦で頂点へ）', '試合', LK],
    ['dSL_fkajYyU', '準決勝・女子団体 高千穂×明豊', '試合', LK],
    ['UKBGrO0OPwg', '予選リーグ・男子 高千穂×翔凛', '試合', LK],
    ['k6xpf_V94E4', '第40回九州高校選抜 予選リーグ 興南×高千穂', '試合', 'G-武道'],
    ['0TwKFZt4HTE', '玉竜旗 10人抜き達成 山口光貴', 'ニュース', '西スポWEB OTTO!'],
    ['eg8pA6hiKnY', '全国でも珍しい クラスマッチの剣道大会', 'ニュース', '教育ネットひむかチャンネル'],
  ] },
  { kind: '高校', name: '水戸葵陵高校', videos: [
    ['cQp6jexYd8Q', '限界かかり稽古「己に克って、人に勝つ」', '稽古', BZ],
    ['EBHm2DtFmx4', '君島先生のトレーニング解説', '稽古', BZ],
    ['3UFM-lstLQg', '剣道の体の作り方 vol.2', '稽古', KJI],
    ['OawuZRnINZQ', '合宿 切り返し', '稽古', KJI],
    ['It-tk5-LkaM', '男子団体 水戸葵陵×九州学院', '試合', LK],
    ['sCDEYzbGqyc', '男子決勝 水戸葵陵×土浦日大', '試合', LK],
    ['6cgyfhEo5ks', '決勝戦・男子団体 郁文館×水戸葵陵', '試合', LK],
    ['UfiDNnkgQag', '全国選抜高校剣道大会 水戸葵陵が連覇', 'ニュース', '茨城新聞動画ニュース'],
  ] },
  { kind: '高校', name: '東奥義塾高校', videos: [
    ['mqGjZoz6QCc', '正しく強く美しく 女子剣道部（面を着けての稽古）', '稽古', LK],
    ['9laM3vkqMEI', '空を切り裂く素振り音！【素振り編】', '稽古', LK],
    ['jDZVIc42frw', '強豪校の部内戦', '稽古', LK],
    ['Q_i9-7PT3-U', '心を打つ剣道 スペシャルインタビュー', '話', LK],
    ['8Yck9t2Yz6Q', '決勝・女子 東奥義塾×共愛学園', '試合', LK],
    ['_ZGlp_K3s-w', '決勝・女子 東奥義塾×五泉', '試合', LK],
    ['PeTyJyqt2q8', '全国選抜 女子準決勝 東奥義塾×守谷', '試合', LK],
    ['-IQNscIAWDM', '玉竜旗 10人抜き達成 橋本華', 'ニュース', '西スポWEB OTTO!'],
  ] },

  // ---------------- 監督 ----------------
  { kind: '監督', name: '九州学院 米田監督', videos: [
    ['WIbV7YUhjOw', '監督は合格率1%以下の「剣道八段」の卒業生', 'ニュース', 'RKK NEWS DIG'],
    ['w1VaJ3YZjXg', '第24回全日本選抜八段優勝大会 準決勝 米田敏郎×平尾泰', '試合', AJKF],
    ['FCzk7rxXEg8', '第24回全日本選抜八段優勝大会 一回戦 倉成健治×米田敏郎', '試合', AJKF],
    ['iwWqZ-dHzMw', '第69回全日本東西対抗 岩佐英範×米田敏郎', '試合', AJKF],
    ['W-DmIIl5FqU', '第67回全日本東西対抗 安良岡修×米田敏郎', '試合', AJKF],
    ['qEGY0UV1G-k', '第118回全日本剣道演武大会 増田健一×米田敏郎', '試合', AJKF],
    ['n_LBZbev5Wo', '第119回全日本剣道演武大会 三崎恭裕×米田敏郎', '試合', AJKF],
  ] },
  { kind: '監督', name: '中村学園 岩城監督', videos: [
    ['RYBxIH0R5dE', 'インターハイ4連覇の常勝校 岩城先生インタビュー', '話', BZ],
    ['LFPLgYX5b6E', '中村学園 岩城監督×東福岡 權藤監督 対談', '話', BZ],
  ] },
  { kind: '監督', name: '守谷高校 塚本監督', videos: [
    ['egJY_cCcxAQ', '高校剣道界のカリスマ指導者 塚本監督インタビュー', '話', BZ],
    ['NMbYPKl3e0E', '名将・塚本総監督が語る、日本一への道のり', '話', KM],
    ['GxIJEFCqmMc', '塚本総監督……！試合がしたいです……！', '稽古', KM],
    ['QZZIRrDB7DY', '高校女子剣道「心を打つ」守谷高校剣道部監督 塚本浩一', '話', 'スポーツチャンネル｜いばキラTV'],
    ['QIIBdZxJNac', 'もりや市民大学「高校女子剣道 心を打つ」（講座）', '話', 'もりや市民大学'],
  ] },
];

export const SCHOOL_KINDS: SchoolKind[] = ['大学', '高校', '監督'];

/** お手本動画ページのカードに渡す形 */
export function schoolVideoItems(g: SchoolGroup) {
  return g.videos.map(([id, title, type, channel]) => ({
    id: `school-${id}`,
    _static: true,
    title,
    master_name: g.name,
    grade: g.kind,
    clipType: type,
    description: `投稿: ${channel}`,
    video_url: `https://www.youtube.com/watch?v=${id}`,
    source_url: `https://www.youtube.com/watch?v=${id}`,
    category: 'training',
    status: 'uploaded',
  }));
}

export const SCHOOL_VIDEO_COUNT = SCHOOL_GROUPS.reduce((s, g) => s + g.videos.length, 0);
