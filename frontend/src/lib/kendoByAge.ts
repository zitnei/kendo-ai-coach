// イラストでわかる年代別剣道（左メニュー）の中身。小学生・中学生・高校生・一般 の4つに分ける。
//
// 【重要】数字はすべて出典を確認済み（2026-09-18）。推測の数字は載せない。
//   ・竹刀の長さ・重さ … 全日本剣道連盟「竹刀の基準」（中学生以上）。小学生は全剣連の規定がなく、目安として載せる
//   ・段位の受審資格 … 全日本剣道連盟「剣道 称号・段級位審査規則」第17条（令和7年6月1日施行の改定を含む）
//   ・試合時間 … 大会ごとに決まる。全剣連の試合は5分が基本。年代別は一般的な目安として載せる
// 1尺＝約30.3cm で換算（約○cm は目安）。
//
// イラストは public/illustrations/by-age/ に置き、下の images に名前を足すと表示される（無ければ「準備中」）。
// 【重要】子どもが見る画面なので、入れる前に絵の中の文字（誤字・意味の逆転）を必ず確認する。

export interface AgeRule {
  label: string;
  value: string;
  note?: string;
}

export interface AgeGroup {
  key: 'elementary' | 'junior-high' | 'high-school' | 'adult';
  title: string;
  ages: string;
  rules: AgeRule[];
  /** public/illustrations/by-age/ の中のファイル名。上から順に並ぶ */
  images: string[];
}

export const AGE_GROUPS: AgeGroup[] = [
  {
    key: 'elementary',
    // 1枚目: 試合で実践すべき9つのこと（やさしい言葉・ふりがな付き）。2026-09-30 の版に戻した。
    //        ルビの誤り6か所（間合い×2・遠・相手・勢い・気）はこちらで直してある。
    images: ['elementary-1.webp', 'elementary-2.webp'],
    title: '小学生',
    ages: '6〜12歳',
    rules: [
      { label: '竹刀（低学年）', value: '3尺2寸〜3尺4寸（約97〜103cm）', note: '全剣連の規定はなく目安。体に合わせて選ぶ' },
      { label: '竹刀（高学年）', value: '3尺6寸まで（約109cm）', note: '全剣連の規定はなく目安' },
      { label: '試合時間', value: '低学年2分・高学年3分ほど', note: '大会によって違う' },
      { label: '突き', value: '使わない', note: '小学生・中学生の試合では突きを使わない' },
    ],
  },
  {
    key: 'junior-high',
    // 試合で実践すべき9つのこと（中学生版・ふりがななし）。2026-09-25 受領。
    // 文字化けをこちらで直した版（見出しの「体」抜け／遠・距離・奮い・動揺・やるべき・部位・気勢・姿勢・不利、
    // ⑧の黒板は人物に隠れて読めない崩れ字だったので消して白板にした）
    // 2枚目: 番号1〜9の版。本文の崩れた漢字をこちらで書き直し、見出しを「実践したい9つのこと」に直し、
    //        ⑧のホワイトボードの読めない字を消した。⑨は「点差」→「本数に差」に直した。
    //        ふりがなは、中学生にむずかしい言葉（間合い・瞬間・有効打突・気剣体 など）だけに付けた。
    images: ['junior-high-1.webp', 'junior-high-2.webp'],
    title: '中学生',
    ages: '12〜15歳',
    rules: [
      { label: '竹刀', value: '3尺7寸以下（約112cm）', note: '重さ 男子440g以上・女子400g以上（全剣連の基準）' },
      { label: '試合時間', value: '3分ほど', note: '大会によって違う' },
      { label: '突き', value: '使わない' },
      { label: '段位', value: '満13歳から初段を受けられる', note: '一級を持っていることが条件' },
    ],
  },
  {
    key: 'high-school',
    // 1枚目: 試合の勝利への道（高校生向け）。2026-10-01 受領。本文と見出しの崩れた漢字をこちらで
    //        書き直し、見出しの「剣道剣道」の重複を消し、⑧のチェック表の読めない字を正しい4項目にした。
    //        ふりがなは、むずかしい語（洞察力・渾身・執念・不屈 など）だけに付けた。
    //        2枚目も同じく、本文と黒板の字をこちらで書き直した。
    images: ['high-school-1.webp', 'high-school-2.webp'],
    title: '高校生',
    ages: '15〜18歳',
    rules: [
      { label: '竹刀', value: '3尺8寸以下（約115cm）', note: '重さ 男子480g以上・女子420g以上（全剣連の基準）' },
      { label: '試合時間', value: '4分ほど', note: '大会によって違う' },
      { label: '突き', value: '試合で使える' },
    ],
  },
  {
    key: 'adult',
    images: [],
    title: '一般',
    ages: '大学生・社会人〜',
    rules: [
      { label: '竹刀', value: '3尺9寸以下（約118cm）', note: '重さ 男性510g以上・女性440g以上（全剣連の基準）' },
      { label: '試合時間', value: '5分が基本', note: '全剣連の試合の基本。大会によって違う' },
      { label: '段位（二〜七段）', value: '前の段から1〜6年ずつ修業して受ける', note: '二段1年・三段2年・四段3年・五段4年・六段5年・七段6年' },
      { label: '八段', value: '満46歳以上で受けられる', note: '七段を取ってから10年以上の修業が条件' },
      { label: '遅く始めた人', value: '二段35歳・三段40歳・四段45歳・五段50歳に達すれば', note: '地方の剣道連盟の会長が認めた場合、修業年数によらず受けられる' },
      { label: '65歳以上', value: '六段2年・七段3年・八段5年で受けられる', note: '令和7年6月1日から。地方の剣道連盟の会長の許可が必要' },
    ],
  },
];

export const BY_AGE_SOURCES = [
  { label: '全日本剣道連盟「剣道 称号・段級位審査規則」改定（令和7年6月1日施行）', url: 'https://www.kendo.or.jp/wp/wp-content/uploads/2025/04/AJKF-Shogo-and-Dan-Examination-Regulations-comparison-table.pdf' },
  { label: '全日本剣道連盟「称号と段級位のルール」', url: 'https://old2.kendo.or.jp/kendo/ranking_titles/' },
  { label: '全日本剣道連盟「剣道の試合・審判のルール」', url: 'https://old2.kendo.or.jp/kendo/compentitions_refrees/' },
];
