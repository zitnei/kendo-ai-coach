// 剣豪・古文書データ（新ページ／お手本タブ／ホームのセクションで共通利用）。
//
// 【商用利用の担保】
// - アプリ内に載せる文章は、権利的に安全なものだけ：
//   ・心得（名言）＝著者が江戸初期までに没したパブリックドメインの原文（kendoTeachings.js の実引用を参照）
//   ・エピソード＝史実を要約して自作したもの（事実に著作権は無い）
// - 古文書・関連サイトは「外部リンク」のみ（本文はアプリに転載しない＝リンクは合法）。
// - リンク先は実在を確認済み。Wikipedia は CC BY-SA 4.0（出典明記で商用可）。
//   NDL(国会図書館)の電子版は館内限定/権利確認中の版が多いため、原則リンクに使わない。

import { TEACHINGS } from './kendoTeachings';

// kendoTeachings.js の実在する名言を id で引く（重複記載を避ける）
const t = (id) => {
  const found = TEACHINGS.find((x) => x.id === id);
  return found ? { text: found.text, source: found.source, modern: found.modern } : null;
};

export const KENGO = [
  {
    id: 'musashi',
    name: '宮本武蔵',
    reading: 'みやもと むさし',
    years: '1584?–1645',
    epithet: '二天一流の祖・生涯不敗の剣豪',
    school: '二天一流（円明流）',
    episode:
      '幼少より兵法を修め、生涯六十余度の勝負に一度も敗れなかったと伝わる。巌流島での佐々木小次郎との決闘は特に名高い。晩年は熊本・霊巌洞にこもり、兵法の集大成として『五輪書』を著した。',
    teachings: [t('sen-nichi'), t('kan-ken'), t('koukai-sezu')].filter(Boolean),
    documents: ['五輪書', '兵法三十五箇条', '独行道'],
    links: [
      { label: '五輪書 全文（青空文庫）', url: 'https://www.aozora.gr.jp/cards/001562/files/52395_49779.html', kind: 'aozora' },
      { label: 'Wikipedia（宮本武蔵）', url: 'https://ja.wikipedia.org/wiki/宮本武蔵', kind: 'wiki' },
      { label: 'Wikipedia（五輪書）', url: 'https://ja.wikipedia.org/wiki/五輪書', kind: 'wiki' },
    ],
  },
  {
    id: 'munenori',
    name: '柳生宗矩',
    reading: 'やぎゅう むねのり',
    years: '1571–1646',
    epithet: '徳川将軍家 兵法指南役',
    school: '柳生新陰流',
    episode:
      '父・石舟斎に新陰流を学び、徳川家康に見出されて秀忠・家光の兵法指南役を務めた。剣を治世・人を活かす道に通じるものと説き、1632年に『兵法家伝書』を著す。大和柳生藩主として大名にも列した。',
    teachings: [t('yagyu-katsunin'), t('yagyu-yamai')].filter(Boolean),
    documents: ['兵法家伝書'],
    links: [
      { label: 'Wikipedia（柳生宗矩）', url: 'https://ja.wikipedia.org/wiki/柳生宗矩', kind: 'wiki' },
      { label: 'Wikipedia（兵法家伝書）', url: 'https://ja.wikipedia.org/wiki/兵法家伝書', kind: 'wiki' },
      { label: '兵法家伝書 解題（松岡正剛 千夜千冊）', url: 'https://1000ya.isis.ne.jp/0829.html', kind: 'commentary' },
    ],
  },
  {
    id: 'sekishusai',
    name: '柳生石舟斎宗厳',
    reading: 'やぎゅう せきしゅうさい むねよし',
    years: '1529–1606',
    epithet: '柳生新陰流の祖・宗矩の父',
    school: '柳生新陰流',
    episode:
      '上泉信綱と立ち合い、素手で敗れたことから弟子入りし、三年の修行の末に新陰流の秘伝と「無刀取り」を授けられた。柳生の地に新陰流を根づかせ、子・宗矩へと伝えた。',
    teachings: [],
    documents: ['新陰流兵法目録事'],
    links: [
      { label: 'Wikipedia（柳生宗厳）', url: 'https://ja.wikipedia.org/wiki/柳生宗厳', kind: 'wiki' },
      { label: 'Wikipedia（新陰流）', url: 'https://ja.wikipedia.org/wiki/新陰流', kind: 'wiki' },
      { label: '新陰流の型の変遷（学術論文・J-STAGE）', url: 'https://www.jstage.jst.go.jp/article/santhropology/2015/17/2015_01/_article/-char/ja', kind: 'paper' },
    ],
  },
  {
    id: 'kamiizumi',
    name: '上泉信綱',
    reading: 'かみいずみ のぶつな',
    years: '1508?–1577?',
    epithet: '剣聖・新陰流の開祖',
    school: '新陰流',
    episode:
      '陰流・念流・神道流などを学び、1560年代に新陰流を創始。武田信玄の誘いを断って諸国を巡り、柳生石舟斎ら多くの剣豪を育てた。後世「剣聖」と称される。',
    teachings: [t('kamiizumi-marobashi')].filter(Boolean),
    documents: ['新陰流系の目録・伝書'],
    links: [
      { label: 'Wikipedia（上泉信綱）', url: 'https://ja.wikipedia.org/wiki/上泉信綱', kind: 'wiki' },
      { label: 'Wikipedia（新陰流）', url: 'https://ja.wikipedia.org/wiki/新陰流', kind: 'wiki' },
      { label: '新陰流の型の変遷（学術論文・J-STAGE）', url: 'https://www.jstage.jst.go.jp/article/santhropology/2015/17/2015_01/_article/-char/ja', kind: 'paper' },
    ],
  },
  {
    id: 'bokuden',
    name: '塚原卜伝',
    reading: 'つかはら ぼくでん',
    years: '1489–1571',
    epithet: '戦国の剣聖・鹿島新當流の祖',
    school: '鹿島新當流',
    episode:
      '鹿島の神職の家に生まれ、鹿島・香取の剣を学ぶ。鹿島神宮に千日参籠して奥義を悟り、鹿島新當流を開いた。刀を抜かずに勝つ「無手勝流」の逸話でも知られ、将軍・足利義輝らに剣を授けた。',
    teachings: [t('bokuden-shirazu')].filter(Boolean),
    documents: ['鹿島新當流 起請文・傳法書', '卜伝百首'],
    links: [
      { label: 'Wikipedia（塚原卜伝）', url: 'https://ja.wikipedia.org/wiki/塚原卜伝', kind: 'wiki' },
      { label: 'Wikipedia（鹿島新當流）', url: 'https://ja.wikipedia.org/wiki/鹿島新當流', kind: 'wiki' },
      { label: '茨城県教育委員会（県指定文化財）', url: 'https://kyoiku.pref.ibaraki.jp/bunkazai/ken-366/', kind: 'official' },
    ],
  },
  {
    id: 'ittosai',
    name: '伊東一刀斎',
    reading: 'いとう いっとうさい',
    years: '1550?–没年不詳',
    epithet: '一刀流の祖',
    school: '一刀流',
    episode:
      '鐘捲自斎に鐘捲流を学び、諸国での勝負に敗れなかったと伝わる。「切落し」を極意とする一刀流を開き、その系譜は弟子・小野忠明を通じて徳川将軍家に伝わって、現代剣道の源流の一つとなった。',
    teachings: [t('ittosai-kiriotoshi')].filter(Boolean),
    documents: ['一刀斎先生剣法書', '一刀流伝書'],
    links: [
      { label: 'Wikipedia（伊東一刀斎）', url: 'https://ja.wikipedia.org/wiki/伊東一刀斎', kind: 'wiki' },
      { label: 'Wikipedia（一刀流）', url: 'https://ja.wikipedia.org/wiki/一刀流', kind: 'wiki' },
      { label: '一刀流の型の変遷（学術論文・J-STAGE）', url: 'https://www.jstage.jst.go.jp/article/santhropology/2015/17/2015_01/_article/-char/ja', kind: 'paper' },
    ],
  },
  {
    id: 'takuan',
    name: '沢庵宗彭',
    reading: 'たくあん そうほう',
    years: '1573–1646',
    epithet: '臨済宗の禅僧・剣禅一致を説く',
    school: '（禅・剣の心法）',
    episode:
      '大徳寺の住持を務めた禅僧。紫衣事件で出羽に流されるが後に許され、徳川家光の帰依を受けた。柳生宗矩に「剣禅一致」を説いた『不動智神妙録』『太阿記』を与え、心を一所に留めない「無心」の教えは剣の心法に大きな影響を残した。',
    teachings: [],
    documents: ['不動智神妙録', '太阿記'],
    links: [
      { label: 'Wikipedia（沢庵宗彭）', url: 'https://ja.wikipedia.org/wiki/沢庵宗彭', kind: 'wiki' },
      { label: 'Wikipedia（不動智神妙録）', url: 'https://ja.wikipedia.org/wiki/不動智神妙録', kind: 'wiki' },
      { label: 'Wikisource（作者:沢庵宗彭）', url: 'https://ja.wikisource.org/wiki/作者:沢庵宗彭', kind: 'source' },
    ],
  },
];

// ホームなどで数点だけ抜粋するための「代表的な教え」（剣豪名つき）
export const KENGO_TEACHINGS = KENGO.flatMap((k) =>
  k.teachings.map((tc) => ({ master: k.name, kengoId: k.id, ...tc }))
);

// 出典（古文書）名から剣豪を特定するためのキーワード表（教え本文が一致しない古い分析用の保険）
const SOURCE_TO_KENGO: [string, string][] = [
  ['五輪書', 'musashi'], ['独行道', 'musashi'], ['兵法三十五', 'musashi'],
  ['兵法家伝書', 'munenori'], ['柳生宗矩', 'munenori'],
  ['卜伝', 'bokuden'], ['鹿島新當', 'bokuden'],
  ['新陰流', 'kamiizumi'], ['上泉', 'kamiizumi'],
  ['一刀', 'ittosai'],
  ['不動智', 'takuan'], ['太阿記', 'takuan'],
];

// 分析結果の teaching（{text, source, ...}）から、その教えの出典となる剣豪を特定する。
// 1) 教え本文の完全一致 → 2) 出典名のキーワード一致、の順で解決。見つからなければ null。
export function findKengoByTeaching(teaching: { text?: string; source?: string } | null | undefined) {
  if (!teaching) return null;
  if (teaching.text) {
    const byText = KENGO.find((k) => k.teachings.some((tc) => tc && tc.text === teaching.text));
    if (byText) return byText;
  }
  const src = teaching.source || '';
  const hit = SOURCE_TO_KENGO.find(([kw]) => src.includes(kw));
  if (hit) return KENGO.find((k) => k.id === hit[1]) || null;
  return null;
}

// ---- 教えが「何の古文書か」を分かるようにする -------------------------------------
// 出典の書き方（'五輪書・水之巻'・'柳生宗矩『兵法家伝書』' など）から、書名・巻・読み方・説明を出す。
// 説明は史実を自分たちの言葉でまとめたもの（本文の転載ではない）。
const BOOK_INFO: { key: string; book: string; reading: string; about: string; kind: '書物' | '流派の教え' }[] = [
  { key: '五輪書', book: '五輪書', reading: 'ごりんのしょ', kind: '書物',
    about: '宮本武蔵が晩年（1645年ごろ）に書いた兵法の書。地・水・火・風・空の5つの巻でできている。' },
  { key: '独行道', book: '独行道', reading: 'どっこうどう', kind: '書物',
    about: '宮本武蔵が亡くなる直前（1645年）に書いた、自分をいましめる21か条。' },
  { key: '兵法家伝書', book: '兵法家伝書', reading: 'へいほうかでんしょ', kind: '書物',
    about: '柳生宗矩が1632年に書いた、柳生新陰流の教えの書。' },
  { key: '卜伝百首', book: '卜伝百首', reading: 'ぼくでんひゃくしゅ', kind: '書物',
    about: '塚原卜伝の教えとして伝わる、剣の心得を詠んだ和歌の集まり。' },
  { key: '新陰流', book: '新陰流', reading: 'しんかげりゅう', kind: '流派の教え',
    about: '上泉信綱が始めた剣の流派。その流派の教えとして伝わる言葉。' },
  { key: '一刀流', book: '一刀流', reading: 'いっとうりゅう', kind: '流派の教え',
    about: '伊東一刀斎が始めた剣の流派。その流派の教えとして伝わる言葉。' },
];

export interface TeachingSourceInfo {
  book: string;          // 書名（または流派名）
  reading: string;       // 読み方
  part: string | null;   // 巻（五輪書の「水之巻」など）
  kind: '書物' | '流派の教え';
  about: string;
  author: string | null; // 書いた人（伝わる人）
  years: string | null;
  link: { label: string; url: string } | null;  // 原文または解説へのリンク
}

export function teachingSource(teaching: { text?: string; source?: string } | null | undefined): TeachingSourceInfo | null {
  if (!teaching?.source) return null;
  const src = teaching.source;
  const info = BOOK_INFO.find((b) => src.includes(b.key));
  const kengo = findKengoByTeaching(teaching);
  const part = /・(.+之巻)/.exec(src)?.[1] ?? null;
  const links = (kengo?.links || []) as { label: string; url: string; kind?: string }[];
  const name = info?.book ?? src;
  const link = links.find((l) => l.kind === 'aozora' && l.label.includes(name))
    || links.find((l) => l.label.includes(name))
    // 書名に合うリンクが無ければ、作者のページ（別の本の全文などは出さない）
    || (kengo ? links.find((l) => l.label.includes(kengo.name)) : undefined)
    || null;
  return {
    book: name,
    reading: info?.reading ?? '',
    part,
    kind: info?.kind ?? '書物',
    about: info?.about ?? '',
    author: kengo?.name ?? null,
    years: kengo?.years ?? null,
    link: link ? { label: link.label, url: link.url } : null,
  };
}
