// 宮本武蔵『五輪書』『独行道』などの教えを、分析結果（弱点）に合わせて選ぶ知識ベース。
// LLMを使わず、弱いカテゴリ・項目に対応する教えを1つ選んで指導に添える。
// 出典はパブリックドメイン（武蔵は1645年没）。原文は流布本に基づく。

export const TEACHINGS = [
  {
    id: 'sen-nichi',
    source: '五輪書・地之巻',
    text: '千日の稽古を鍛とし、万日の稽古を練とす',
    modern: '千日の稽古を「鍛（きたえ）」、万日の稽古を「練（ねり）」という。地道な反復こそが本物の力になる。焦らず数を積み重ねよう。',
    cats: ['tai', 'gi'],
    keywords: ['反復', '可動域', '一貫', '瞬発'],
  },
  {
    id: 'kan-ken',
    source: '五輪書・水之巻',
    text: '観見（かんけん）二つの見よう、観の目つよく、見の目よはく',
    modern: '本質を見抜く「観の目」を強く、表面を追う「見の目」を弱く。目先の動きに惑わされず、相手と場の本質を落ち着いて見よ。',
    cats: ['shin'],
    keywords: ['集中', '一貫', '安定'],
  },
  {
    id: 'tsune-no-kokoro',
    source: '五輪書・水之巻',
    text: '常の心を以て兵法の心とし、兵法の心を常の心とせよ',
    modern: '平常心を戦いの心に、戦いの心を平常心に。特別に気負わず、普段どおりの落ち着き（不動心）を保つことが強さになる。',
    cats: ['shin'],
    keywords: ['安定', '集中', '一貫'],
  },
  {
    id: 'kamae-nashi',
    source: '五輪書・水之巻',
    text: '構へ有りて構へ無し',
    modern: '構えはあって、構えはない。形だけにとらわれず、状況に応じて自在に動けてこそ真の構え。まずは正しい形を身につけ、次に自然体を目指そう。',
    cats: ['gi'],
    keywords: ['構え', '姿勢', '均整'],
  },
  {
    id: 'ashi-zukai',
    source: '五輪書・水之巻',
    text: '足づかひの事、つまさきを少しうけて、きびすをつよく踏むべし',
    modern: '足さばきは、つま先をやや浮かせ、踵（かかと）をしっかり踏む。安定した足元が、鋭い打突と崩れない姿勢を生む。',
    cats: ['gi', 'tai'],
    keywords: ['足さばき', '姿勢', '安定'],
  },
  {
    id: 'tachi-no-michi',
    source: '五輪書・水之巻',
    text: '太刀の道をよく知りて、心のままに振る',
    modern: '刀（竹刀）の正しい軌道をよく知り、力任せでなく理にかなった振りを。大きく正確な素振りで、打突フォームを整えよう。',
    cats: ['gi'],
    keywords: ['打突', 'フォーム', '可動域'],
  },
  {
    id: 'hyoshi',
    source: '五輪書・地之巻',
    text: '拍子（ひょうし）を知ること、兵法の肝要なり',
    modern: '拍子＝間（ま）とタイミングを知ることが肝心。打つべき一瞬を捉える鋭さを、緩急のある稽古で磨こう。',
    cats: ['tai'],
    keywords: ['瞬発', '打突'],
  },
  {
    id: 'koukai-sezu',
    source: '独行道',
    text: '我事において後悔をせず',
    modern: '自分のした事に後悔しない。一本ごとに迷いを断ち、切り替えて次へ。ぶれない心が一貫した動きを作る。',
    cats: ['shin'],
    keywords: ['一貫', '安定', '集中'],
  },
  {
    id: 'michi-hanarezu',
    source: '独行道',
    text: '常に兵法の道をはなれず',
    modern: '常に武の道から離れない。日々わずかでも稽古を絶やさぬこと。継続が心・技・体すべての土台になる。',
    cats: ['shin', 'gi'],
    keywords: ['一貫', '集中', '反復'],
  },
  {
    id: 'yagyu-katsunin',
    source: '柳生宗矩『兵法家伝書』',
    text: '殺人刀（せつにんとう）、すなわち活人剣（かつにんけん）なり',
    modern: '人を斬る刀も、乱れを治め人を生かすために用いれば「人を活かす剣」となる。技を何のために使うのか——目的と心が、その一本の価値を決める。',
    cats: ['shin'],
    keywords: ['集中', '一貫', '安定'],
  },
  {
    id: 'yagyu-yamai',
    source: '柳生宗矩『兵法家伝書』',
    text: '病（やまい）を去るを、兵法の肝要とす',
    modern: '「打とう・勝とう」と一つの事に心がとらわれるのが「病」。その執着を去り、心を自由に保つことが上達の要。力みを抜き、構えすぎないこと。',
    cats: ['shin'],
    keywords: ['集中', '安定', '一貫'],
  },
  {
    id: 'bokuden-shirazu',
    source: '塚原卜伝『卜伝百首』',
    text: '武士の いかに心の たけくとも 知らぬ事には 不覚あるべし',
    modern: 'どれほど気持ちが強くても、知らない事・未熟な事では不覚を取る。慢心せず基本を学び続ける者が、最後に確かな勝ちを得る。',
    cats: ['shin', 'gi'],
    keywords: ['一貫', '反復', '集中'],
  },
  {
    id: 'kamiizumi-marobashi',
    source: '上泉信綱『新陰流』',
    text: '転（まろばし）——水の転がるが如く',
    modern: '力や速さに頼らず、水が転がるように相手の動きに応じて自在に変化する。新陰流の極意「転」。固さを捨て、なめらかな体さばきを目指そう。',
    cats: ['gi'],
    keywords: ['構え', '均整', '姿勢', '足さばき'],
  },
  {
    id: 'ittosai-kiriotoshi',
    source: '伊東一刀斎『一刀流』',
    text: '切落し（きりおとし）——一つの太刀に、受けと攻めを兼ぬ',
    modern: '相手の打ちをただ受けるのではなく、同じ一刀で相手の剣を制しながら打つ。守りと攻めを一つにする一刀流の極意。無駄なく最短で打とう。',
    cats: ['gi', 'tai'],
    keywords: ['打突', 'フォーム', '瞬発'],
  },
];

function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

// 分析結果（score_details）から、弱い項目に合った教えを1つ選ぶ。
export function pickTeaching(scoreDetails) {
  const cats = scoreDetails && scoreDetails.categories;
  if (!cats || !cats.length) return TEACHINGS[0];

  // 一番弱いカテゴリと、その中で一番弱い項目
  const weakestCat = [...cats].sort((a, b) => a.score - b.score)[0];
  const items = weakestCat.items || [];
  const weakItem = items.length ? [...items].sort((a, b) => a.score - b.score)[0] : null;

  // 項目キーワード一致を優先、無ければカテゴリ一致、無ければ全体から
  let cand: any[] = [];
  if (weakItem) {
    cand = TEACHINGS.filter((t) => t.keywords.some((k) => weakItem.name.includes(k) || k.includes(weakItem.name)));
  }
  if (!cand.length) cand = TEACHINGS.filter((t) => t.cats.includes(weakestCat.key));
  if (!cand.length) cand = TEACHINGS;

  // 弱点名で決まる（毎回同じ結果・乱数不使用）
  const seed = weakItem ? weakItem.name : weakestCat.key;
  return cand[hashStr(seed) % cand.length];
}
