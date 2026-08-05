// 「お手本動画/スライド資料」の剣道サイエンス6デッキ（打突の好機・攻め・剣道ゲーム・亀井八段・角八段・中原八段）
// から実際に書かれている文言を抜粋した知識ベース。kendoTeachings.ts と同じ「弱点に合わせて1つ選ぶ」方式で、
// 骨格分析の結果（score_details）に応じて関連する解説を選び、該当スライドへのリンクも添える。
// LLMは使わず、キーワード一致のみで選ぶ（オフラインで確実に動く）。

export interface ScienceRef {
  id: string;
  deckSlug: string;
  deckTitle: string;
  slideCount: number;
  slideNum: number;
  text: string;
  modern: string;
  cats: string[];
  keywords: string[];
}

export const SCIENCE_REFS: ScienceRef[] = [
  // ---- 打突の好機（datotsu-no-koki, 全10枚）----
  {
    id: 'dnk-kurai',
    deckSlug: 'datotsu-no-koki', deckTitle: '昇段審査に合格する「攻め方」', slideCount: 10, slideNum: 4,
    text: '不動の構え：お互いの竹刀が届かない安全な距離で、確固たる構えを構築する。',
    modern: '攻めの第一段階は「安全圏から位（くらい）を示す」こと。まずは触刃の外側で崩れない構えを保つところから始めよう。',
    cats: ['gi', 'shin'], keywords: ['構え', '姿勢維持', '安定性'],
  },
  {
    id: 'dnk-kiatari',
    deckSlug: 'datotsu-no-koki', deckTitle: '昇段審査に合格する「攻め方」', slideCount: 10, slideNum: 5,
    text: '打突が届くか届かないかのギリギリの境界線で、「ふっ」と鋭く気を入れる（気当たり）。この「踏み込まずに圧をかける空白の時間」が「溜め」となる。',
    modern: 'いきなり間合いに飛び込む前に、境界線上で気当たりをかけて相手の反応を観察する「溜め」の時間を作ろう。',
    cats: ['tai', 'shin'], keywords: ['攻め・間合い', '気迫・決断力'],
  },
  {
    id: 'dnk-sen',
    deckSlug: 'datotsu-no-koki', deckTitle: '昇段審査に合格する「攻め方」', slideCount: 10, slideNum: 6,
    text: '絶対的法則：先を取る。打突の好機は「自分から先に入る」ことでしか生まれない。相手に先に間合いに入られた時点で主導権は奪われている。',
    modern: '迷って相手の出方を待つのではなく、自分から先に間合いを詰める意識を持とう。それが打突の好機を自ら創る唯一の方法。',
    cats: ['shin'], keywords: ['気迫・決断力', '攻め・間合い'],
  },
  {
    id: 'dnk-koshi',
    deckSlug: 'datotsu-no-koki', deckTitle: '昇段審査に合格する「攻め方」', slideCount: 10, slideNum: 9,
    text: '腕力や手打ちは無効。下腹部（丹田）に極限まで力を込め、体重と重心の移動を伴う「腰の力」で打ち切る。',
    modern: '打突は手先だけで決めるのではなく、腰（丹田）から生まれる力を使おう。運動連鎖の土台がここにある。',
    cats: ['tai', 'gi'], keywords: ['運動連鎖', '打突フォーム', '瞬発力'],
  },
  {
    id: 'dnk-cycle',
    deckSlug: 'datotsu-no-koki', deckTitle: '昇段審査に合格する「攻め方」', slideCount: 10, slideNum: 10,
    text: '打突の好機は「待って見つける」ものではない。不動の位取りから始まり、緻密な理合によって相手を操作し、「自ら創り出す」ものである。',
    modern: '位取り→溜め→先・崩し→打突、という一連の流れを意識して、好機を待つのではなく作り出す稽古をしよう。',
    cats: ['shin', 'gi'], keywords: ['集中の持続', '攻め・間合い'],
  },

  // ---- 攻め（seme, 全13枚）----
  {
    id: 'seme-jouge',
    deckSlug: 'seme', deckTitle: '静と動の設計図：「上下の攻め」の極意', slideCount: 13, slideNum: 2,
    text: '剣道におけるすべての攻防は、基本的に「上（面）」と「下（小手）」への意識から始まる。',
    modern: '攻めをまず「上下どちらを見せているか」で捉え直そう。面と小手、意識の配分を自覚することが攻めの第一歩。',
    cats: ['gi'], keywords: ['攻め・間合い', '構え'],
  },
  {
    id: 'seme-issoku',
    deckSlug: 'seme', deckTitle: '静と動の設計図：「上下の攻め」の極意', slideCount: 13, slideNum: 9,
    text: '一足一刀の間合（一歩踏み込めば届く距離）から、さらに自ら入り込んで打とうとしてはならない。相手が動く瞬間を捉える「待ちの攻め」が要求される。',
    modern: '無理に間合いを詰めて打ちに行くのではなく、一足一刀の距離を保ち、相手の「起こり」を待って捉える意識を持とう。',
    cats: ['gi', 'tai'], keywords: ['攻め・間合い'],
  },
  {
    id: 'seme-okori',
    deckSlug: 'seme', deckTitle: '静と動の設計図：「上下の攻め」の極意', slideCount: 13, slideNum: 10,
    text: '相手が面にこようが、小手にこようが関係ない。「打とうとする瞬間」の隙の絶対法則により、上を攻めて起こりを打てば、必ず自分の面が先に決まる。',
    modern: '相手の技の種類を予測するより、「起こりの瞬間」そのものを捉える練習をしよう。それが最も確実な迎撃になる。',
    cats: ['tai'], keywords: ['瞬発力', '踏み込みの鋭さ'],
  },
  {
    id: 'seme-zanshin',
    deckSlug: 'seme', deckTitle: '静と動の設計図：「上下の攻め」の極意', slideCount: 13, slideNum: 7,
    text: '一本取った後に安心して引く、下がりながら打つのは誤り。面を攻めて「行くぞ」と見せかけながら、小手や小手・面で制圧する下攻めが有効。',
    modern: '打った後に気を抜いて下がるのではなく、攻めの姿勢を保ったまま次の展開に備えよう。残心とは動きを止めることではなく、気を切らさないこと。',
    cats: ['shin'], keywords: ['残心'],
  },
  {
    id: 'seme-temporal',
    deckSlug: 'seme', deckTitle: '静と動の設計図：「上下の攻め」の極意', slideCount: 13, slideNum: 6,
    text: '1回戦〜ベスト8は得意の「面」を徹底して隠して勝ち上がり、準決勝・決勝で温存していた最高の技を解放する。試合展開を通じた戦術の持続的管理。',
    modern: '1本の稽古・1試合だけでなく、稽古全体・試合全体を通じて集中と戦術を持続させる意識を持とう。',
    cats: ['shin'], keywords: ['集中の持続'],
  },

  // ---- 剣道ゲーム（kendo-game, 全13枚）----
  {
    id: 'kg-equation',
    deckSlug: 'kendo-game', deckTitle: '剣道はゲームである：「攻め」を完全解剖する', slideCount: 13, slideNum: 4,
    text: '【A】自分がアクションを起こす（攻め）→【B】相手が特定の状態になる（反応）→【C】だから、○○が打てる（打突）。初心者は【A】を飛ばして突然【C】を打つから当たらない。',
    modern: '「攻め」を精神論ではなく、自分のアクション→相手の反応→打突、という論理の連なりとして捉え直そう。',
    cats: ['gi'], keywords: ['攻め・間合い'],
  },
  {
    id: 'kg-arsenal',
    deckSlug: 'kendo-game', deckTitle: '剣道はゲームである：「攻め」を完全解剖する', slideCount: 13, slideNum: 6,
    text: '「攻め（A）」の引き出し：物理的な距離の操作（1歩入る・1歩下がる・小さく2回入る）、視覚的な隙の提示、誤った情報の送信、何もしないという圧力。',
    modern: '攻めの手段は前に出るだけではない。下がる・止まる・フェイントを見せるなど、複数の引き出しを持つ稽古をしよう。',
    cats: ['gi', 'tai'], keywords: ['攻め・間合い', '足さばき'],
  },
  {
    id: 'kg-agile',
    deckSlug: 'kendo-game', deckTitle: '剣道はゲームである：「攻め」を完全解剖する', slideCount: 13, slideNum: 8,
    text: '狙い通りにならなくてもOK。相手の癖を「情報集め」できた時点で、その攻めは大成功である。',
    modern: '思い通りに決まらなかった攻めを失敗と捉えず、相手の情報を得られたと前向きに捉え直す習慣をつけよう。',
    cats: ['shin'], keywords: ['気迫・決断力', '集中の持続'],
  },
  {
    id: 'kg-composure',
    deckSlug: 'kendo-game', deckTitle: '剣道はゲームである：「攻め」を完全解剖する', slideCount: 13, slideNum: 10,
    text: '「緊張」と「安心」の落差を2段階、3段階と重ねることで、相手の理性を破壊し、とっさに手元を上げてしまう「無意識の反射」を引き出す。',
    modern: '一度の攻めで崩れなくても、複数段階の攻めを重ねることで相手の集中・冷静さを崩す発想を持とう。',
    cats: ['shin'], keywords: ['集中の持続'],
  },
  {
    id: 'kg-test',
    deckSlug: 'kendo-game', deckTitle: '剣道はゲームである：「攻め」を完全解剖する', slideCount: 13, slideNum: 12,
    text: '稽古の後、自分にこう問いかける：「なぜ、今その技を打ったのか？」「自分が○○したことで、相手が○○という状態になったから」と根拠を持って説明できれば、攻めは完璧に機能している。',
    modern: '毎回の稽古後に「なぜその技が決まったか」を言語化してみよう。根拠のある決断力が育つ。',
    cats: ['shin'], keywords: ['気迫・決断力'],
  },

  // ---- 亀井八段の攻めと足（kamei-hachidan, 全10枚）----
  {
    id: 'kamei-matrix',
    deckSlug: 'kamei-hachidan', deckTitle: '攻めの設計図：亀井徹先生に学ぶ「構え」の解剖学', slideCount: 10, slideNum: 3,
    text: '構えの診断マトリクス：目線は相手の目から絶対に外さない／剣先を下げ、手元を前に出して圧をかける／肩から肘は脱力、手の内は緩めない／左足は継がずに一足一刀で打つ。',
    modern: '構えを「目線・剣先と手元・肩と腕・左足」の4つの観点でチェックする習慣をつけよう。',
    cats: ['gi'], keywords: ['構え'],
  },
  {
    id: 'kamei-shisen',
    deckSlug: 'kamei-hachidan', deckTitle: '攻めの設計図：亀井徹先生に学ぶ「構え」の解剖学', slideCount: 10, slideNum: 4,
    text: '相手の目を絶対に見離さない。視線が外れると身体構造が連動して浮き上がり、剣先からの圧力が死ぬ（目線のブレ→手元の浮き→攻めの消失）。',
    modern: '攻めが弱いと感じたら、まず視線が相手から逸れていないかを確認しよう。目線のブレが攻めの消失につながる。',
    cats: ['shin', 'gi'], keywords: ['集中の持続', '攻め・間合い'],
  },
  {
    id: 'kamei-tsugiashi',
    deckSlug: 'kamei-hachidan', deckTitle: '攻めの設計図：亀井徹先生に学ぶ「構え」の解剖学', slideCount: 10, slideNum: 8,
    text: '現代剣道最大の乱れ：左足の「継ぎ」。打突の際、出ている右足より先に、土台であるはずの左足を動かして帳尻を合わせる。これが全ての攻めを無効化する。',
    modern: '打つときに左足を右足に「継いで」いないか確認しよう。左足を土台として固定したまま打つのが理想。',
    cats: ['gi'], keywords: ['足さばき'],
  },
  {
    id: 'kamei-shitentai',
    deckSlug: 'kamei-hachidan', deckTitle: '攻めの設計図：亀井徹先生に学ぶ「構え」の解剖学', slideCount: 10, slideNum: 7,
    text: '肩甲骨の間の「胸椎」と「尾てい骨」、この2点を常に意識し結びつけることで、前後左右に動いても体幹と姿勢が一切崩れない強靭な軸が生まれる。',
    modern: '体幹の安定は、胸椎と尾てい骨という2つの支点を意識してつなぐことから生まれる。',
    cats: ['tai'], keywords: ['体幹の安定', '姿勢維持'],
  },
  {
    id: 'kamei-hattoubi',
    deckSlug: 'kamei-hachidan', deckTitle: '攻めの設計図：亀井徹先生に学ぶ「構え」の解剖学', slideCount: 10, slideNum: 10,
    text: '目線のロック、腕の脱力、強靭な体幹、そして不動の左足。これらすべての部位が連動した時、構えは予備動作ゼロで発射される、圧縮されたエネルギーの集合体となる。',
    modern: '構えの完成形は「いつでも飛べる体勢」。脱力と軸の安定が両立した構えを目指そう。',
    cats: ['tai', 'gi'], keywords: ['瞬発力', '踏み込みの鋭さ'],
  },

  // ---- 角八段（kaku-hachidan, 全10枚）----
  {
    id: 'kaku-jiki',
    deckSlug: 'kaku-hachidan', deckTitle: '昇段審査 虎の巻：「攻め」の正体', slideCount: 10, slideNum: 5,
    text: '局面01「まだまだ」の虚を突く：相手が「まだ間合いが遠い」「打ってくるには時期尚早だ」と思い込んでいる瞬間に、一気に間を詰める。',
    modern: '相手が油断・未準備の瞬間を見逃さず、一気に間合いを詰める練習をしよう。',
    cats: ['tai'], keywords: ['踏み込みの鋭さ', '瞬発力'],
  },
  {
    id: 'kaku-kizuburusu',
    deckSlug: 'kaku-hachidan', deckTitle: '昇段審査 虎の巻：「攻め」の正体', slideCount: 10, slideNum: 6,
    text: '局面02「行くぞ」という気を潰す：「よし、打ってやろう」と気力が最高潮に達した瞬間、その技を出そうとする「下地」の根元にグッと圧力をかけ、押さえ込む。',
    modern: '相手の気力が高まった瞬間を狙って押さえる、という攻めの選択肢を持とう。決断力とタイミングの両方が問われる。',
    cats: ['shin'], keywords: ['気迫・決断力'],
  },
  {
    id: 'kaku-butsuri',
    deckSlug: 'kaku-hachidan', deckTitle: '昇段審査 虎の巻：「攻め」の正体', slideCount: 10, slideNum: 9,
    text: '［物理的侵入］×［意図］＝攻め。距離を詰める（内間への侵入）と、打つ意図や圧力（気・色）を相手に感知させることの両方が揃って初めて攻めが成立する。',
    modern: '攻めが効いているか自信がないときは、「距離」と「気配（意図の伝わり方）」の両方が揃っているか振り返ろう。',
    cats: ['gi', 'shin'], keywords: ['攻め・間合い'],
  },
  {
    id: 'kaku-kokoro',
    deckSlug: 'kaku-hachidan', deckTitle: '昇段審査 虎の巻：「攻め」の正体', slideCount: 10, slideNum: 10,
    text: '次の稽古では、自分がどう打ったかではなく、「いつ相手の心が動いたか」に注目してください。',
    modern: '打突の結果だけでなく、相手の心理が動いた瞬間を観察する習慣をつけよう。集中の質が上がる。',
    cats: ['shin'], keywords: ['集中の持続', '残心'],
  },

  // ---- 中原八段（nakahara-hachidan, 全10枚）----
  {
    id: 'naka-chikaramanai',
    deckSlug: 'nakahara-hachidan', deckTitle: '中原泉八段の剣道：究極の「力まない」一撃', slideCount: 10, slideNum: 2,
    text: '打たれる恐怖から先に剣を出すことは、自身の体勢を崩す最大の要因となる。真の「先を取る」とは、力まず、相手が動かざるを得ない瞬間まで「我慢」することである。',
    modern: '恐怖から早く剣を出すのではなく、力まずに我慢して相手を動かす攻めを意識しよう。',
    cats: ['shin', 'gi'], keywords: ['攻め・間合い', '気迫・決断力'],
  },
  {
    id: 'naka-nigiri',
    deckSlug: 'nakahara-hachidan', deckTitle: '中原泉八段の剣道：究極の「力まない」一撃', slideCount: 10, slideNum: 4,
    text: '中心を取ろうとする際、右手主導だと左手の位置が変わり左足・左腰まで崩れる。左手主導なら左手の位置を崩さず、身体が前に出ても絶対に崩れない面打ちが可能になる。',
    modern: '中心を取るときは右手ではなく左手主導を意識しよう。フォームと左右の均整が安定する。',
    cats: ['gi'], keywords: ['打突フォーム', '左右の均整'],
  },
  {
    id: 'naka-undousaren',
    deckSlug: 'nakahara-hachidan', deckTitle: '中原泉八段の剣道：究極の「力まない」一撃', slideCount: 10, slideNum: 5,
    text: '足：身体が前に出始める、この時剣はまだ上がらない→腰：体重が移動する、剣はまだ我慢している→手：身体が出た最後に手が放たれる、体勢が一切崩れない。',
    modern: '打突は「足→腰→手」の順で力を伝えよう。手が先に出ると力が乗らず、体勢も崩れやすい。',
    cats: ['gi', 'tai'], keywords: ['運動連鎖'],
  },
  {
    id: 'naka-tai',
    deckSlug: 'nakahara-hachidan', deckTitle: '中原泉八段の剣道：究極の「力まない」一撃', slideCount: 10, slideNum: 8,
    text: '擦り上げや返し技において、剣を手前に「引く」行為は自らを追い詰める。防御とは、常に前へ出る攻撃的動作であるべきだ。左手の位置を崩さず、すべて前でさばく。',
    modern: '守りの場面でも竹刀を手前に引かず、前でさばく意識を持とう。体幹の軸が保ちやすくなる。',
    cats: ['tai'], keywords: ['体幹の安定', '姿勢維持', '安定性'],
  },
  {
    id: 'naka-sasoi',
    deckSlug: 'nakahara-hachidan', deckTitle: '中原泉八段の剣道：究極の「力まない」一撃', slideCount: 10, slideNum: 7,
    text: '左手で中心を取りつつ「さあ打て」と心の中で誘う。相手は「自分が攻め勝っている」と勘違いし力んで打ちにくる。その瞬間、相手の体勢と中心はすでに崩れている。',
    modern: '無理に打ちに行くのではなく、相手に「打ちたい」と思わせて誘い込む余裕を持とう。決断力は焦りではなく余裕から生まれる。',
    cats: ['shin'], keywords: ['気迫・決断力', '集中の持続'],
  },
];

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

// 分析結果（score_details）から、弱い項目・試合分析の傾向に合った剣道サイエンスの解説を1つ選ぶ。
// kendoTeachings.ts の pickTeaching と同じ考え方（LLM不使用・弱点キーワード一致・毎回同じ結果）。
export function pickScienceRef(scoreDetails: any): ScienceRef {
  const cats = scoreDetails && scoreDetails.categories;
  if (!cats || !cats.length) return SCIENCE_REFS[0];

  const weakestCat = [...cats].sort((a: any, b: any) => a.score - b.score)[0];
  const items = weakestCat.items || [];
  const weakItem = items.length ? [...items].sort((a: any, b: any) => a.score - b.score)[0] : null;

  // 試合分析（打突の好機・技の分類）から、実測でゼロ検出の項目があれば優先的にキーワード追加
  const match = scoreDetails.matchAnalysis;
  const bonusKeywords: string[] = [];
  if (match) {
    if (match.chances && match.chances.debana === 0) bonusKeywords.push('踏み込みの鋭さ', '瞬発力');
    if (match.zanshinCount === 0) bonusKeywords.push('残心');
    if (match.byCategory) {
      const shikakeCount = match.byCategory.shikake?.men + match.byCategory.shikake?.kote + match.byCategory.shikake?.do;
      if (!shikakeCount) bonusKeywords.push('気迫・決断力');
    }
  }

  let cand: ScienceRef[] = [];
  if (weakItem) {
    cand = SCIENCE_REFS.filter((r) => r.keywords.some((k) => weakItem.name.includes(k) || k.includes(weakItem.name)));
  }
  if (bonusKeywords.length) {
    const bonusCand = SCIENCE_REFS.filter((r) => r.keywords.some((k) => bonusKeywords.includes(k)));
    cand = cand.length ? cand.filter((r) => bonusCand.includes(r)) || cand : bonusCand;
    if (!cand.length) cand = bonusCand;
  }
  if (!cand.length) cand = SCIENCE_REFS.filter((r) => r.cats.includes(weakestCat.key));
  if (!cand.length) cand = SCIENCE_REFS;

  const seed = weakItem ? weakItem.name : weakestCat.key;
  return cand[hashStr(seed) % cand.length];
}
