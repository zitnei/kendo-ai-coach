// 架空選手のサンプルデータ（デモ）。分析一覧・分析詳細に「例」を出し、初めての利用者が
// 使い方をつかめるようにする。
//
// これらは「保存されない読み取り時オーバーレイ」で、実データが0件のときだけ store.ts が
// 被せて返す。サーバー（Base44）には一切書き込まない。書き込むとユーザーごとに偽の選手2人と
// 分析5件が永久に残り、管理者ページの利用状況集計を汚染するため。
//
// デモ行は定数なので削除・改名を保存できない。その差分だけを端末内に持つ（サーバーには出さない）。

import { pickTeaching } from './kendoTeachings';

const OVERRIDES_KEY = 'kendo_demo_overrides';

const round = (v) => Math.round(v);
const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

// skeletonAnalysis.js と同じ評価コメント規則
function withComment(items) {
  return items.map((i) => ({
    ...i,
    comment:
      i.score >= 75 ? `良好です（${i.score}点）。この調子で継続しましょう。`
      : i.score >= 50 ? `平均的です（${i.score}点）。さらに改善できます。`
      : `課題があります（${i.score}点）。重点的に練習しましょう。`,
  }));
}

// skeletonAnalysis.js と同じ練習ドリルの知識ベース
const DRILL_BANK = {
  '構え': { name: '正眼の構え保持', description: '鏡の前で正しい構えを2分間保持し、姿勢を確認する。', category: '技' },
  '打突フォーム': { name: '正面打ちの素振り', description: '大きく振りかぶり、まっすぐ振り下ろす素振りを反復する。', category: '技' },
  '足さばき': { name: '送り足ドリル', description: '前後の送り足を一定リズムで繰り返し、重心移動を安定させる。', category: '技' },
  '左右の均整': { name: '左右均等素振り', description: '左右の手の力配分を意識し、均等に振る。', category: '技' },
  '瞬発力': { name: '踏み込み素振り', description: '踏み込みと同時に鋭く打突するトレーニング。', category: '体' },
  '可動域': { name: '肩・体幹ストレッチ', description: '振りかぶりを大きくするための柔軟運動。', category: '体' },
  '姿勢維持': { name: '体幹トレーニング', description: 'プランク等で姿勢を保つ筋力を養う。', category: '体' },
  '安定性': { name: 'ゆっくり素振り', description: '動作を一定速度でゆっくり行い、ブレを減らす。', category: '心' },
  '一貫性': { name: '連続打突', description: '同じフォームを崩さず連続で打突する反復練習。', category: '心' },
  '集中の持続': { name: '黙想・呼吸法', description: '練習前後に黙想し、集中を保つ習慣をつける。', category: '心' },
};

// カテゴリ別の項目スコアから、本物の分析結果と同じ形の分析オブジェクトを組み立てる。
export function buildDemo({ id, date, title, ageCategory, technique, gi, tai, shin, player = '' }) {
  const giItems = [
    { name: '構え', score: gi[0] },
    { name: '打突フォーム', score: gi[1] },
    { name: '足さばき', score: gi[2] },
    { name: '左右の均整', score: gi[3] },
  ];
  const taiItems = [
    { name: '瞬発力', score: tai[0] },
    { name: '可動域', score: tai[1] },
    { name: '姿勢維持', score: tai[2] },
  ];
  const shinItems = [
    { name: '安定性', score: shin[0] },
    { name: '一貫性', score: shin[1] },
    { name: '集中の持続', score: shin[2] },
  ];
  const giScore = round(avg(giItems.map((i) => i.score)));
  const taiScore = round(avg(taiItems.map((i) => i.score)));
  const shinScore = round(avg(shinItems.map((i) => i.score)));
  const total = round((giScore + taiScore + shinScore) / 3);

  const scoreDetails: any = {
    total_score: total,
    categories: [
      { name: '心（メンタル）', key: 'shin', score: shinScore, items: withComment(shinItems) },
      { name: '技（フォーム・技術）', key: 'gi', score: giScore, items: withComment(giItems) },
      { name: '体（フィジカル）', key: 'tai', score: taiScore, items: withComment(taiItems) },
    ],
  };
  // どの選手の分析か（「心技体の結果」ページで、この選手の技として並べるため）
  if (player) scoreDetails.playerName = player;
  // 弱点に合わせて剣豪の教えを自動選定（本編と同じロジック）
  scoreDetails.teaching = pickTeaching(scoreDetails);

  const weak = scoreDetails.categories
    .flatMap((c) => c.items)
    .sort((a, b) => a.score - b.score)
    .slice(0, 3);
  const focusAreas = weak.map((i) => i.name);
  const priorities = ['high', 'medium', 'low'];
  const drills = weak.map((i, idx) => ({
    ...(DRILL_BANK[i.name] || { name: `${i.name}の強化`, description: `${i.name}を重点的に練習する。`, category: '技' }),
    priority: priorities[idx] || 'low',
    sets: '3セット',
    frequency: idx === 0 ? 'daily' : '3x_week',
  }));
  const weekDays = ['月', '火', '水', '木', '金', '土', '日'];
  const weeklySchedule = weekDays.map((d, i) => ({
    day: `${d}曜`,
    activity: i === 6 ? '休養・軽い素振り' : (drills[i % drills.length]?.name || '基本素振り'),
  }));

  const ageLabel = ageCategory === 'child' ? '子供（小学生以下）' : '大人';
  const advice = `${ageLabel}の選手として総合スコアは${total}点です。特に「${focusAreas.join('」「')}」が課題です。基本動作を丁寧に反復し、フォームの安定を最優先にしましょう。`;
  const t = scoreDetails.teaching;
  const overall = `骨格データから動きを解析した結果、心${shinScore}点・技${giScore}点・体${taiScore}点でした。`
    + (total >= 75 ? '全体的に安定した動きができています。'
      : total >= 50 ? '基本はできていますが、改善点があります。'
      : '基礎の習得を重点的に行いましょう。');
  const aiComment = `【総合評価】\n${overall}\n\n【練習アドバイス】\n${advice}\n\n【剣豪の教え】\n「${t.text}」（${t.source}）\n${t.modern}`;

  return {
    id,
    demo: true, // サンプルデータの目印
    created_date: date,
    status: 'completed',
    title,
    technique_type: technique,
    age_category: ageCategory,
    total_score: total,
    gi_score: giScore,
    tai_score: taiScore,
    shin_score: shinScore,
    score_details: JSON.stringify(scoreDetails),
    practice_menu: JSON.stringify({ focus_areas: focusAreas, drills, weekly_schedule: weeklySchedule, advice }),
    ai_comment: aiComment,
  };
}

// 架空選手プロフィール
export const DEMO_PLAYERS = [
  {
    id: 'demo_player_yamada',
    demo: true,
    created_date: '2026-05-20T09:00:00.000Z',
    name: '山田 太郎（例）',
    kendo_grade: '三段',
    height_cm: 170,
    weight_kg: 65,
    bmi: 22.5,
    age: 18,
    gender: 'male',
    experience_years: 10,
    dominant_hand: 'right',
    strengths: '面打ちが得意、踏み込みが速い',
    weaknesses: '左足の引き付けが遅い',
    notes: 'これは使い方を示すサンプル選手です。不要なら削除できます。',
  },
  {
    id: 'demo_player_sato',
    demo: true,
    created_date: '2026-05-20T09:05:00.000Z',
    name: '佐藤 花子（例）',
    kendo_grade: '一級',
    height_cm: 140,
    weight_kg: 34,
    bmi: 17.3,
    age: 11,
    gender: 'female',
    experience_years: 3,
    dominant_hand: 'right',
    strengths: '姿勢がよい、集中力がある',
    weaknesses: '打突の力強さが課題',
    notes: 'これは使い方を示すサンプル選手（子供）です。不要なら削除できます。',
  },
];

// 架空選手の分析結果（古い順。成長の推移が右肩上がりに見えるようスコアを設定）
export const DEMO_ANALYSES = [
  buildDemo({
    id: 'demo_an_sato_1', date: '2026-05-25T10:00:00.000Z',
    title: '【例】佐藤花子・面の稽古', ageCategory: 'child', technique: 'men', player: '佐藤 花子（例）',
    gi: [60, 58, 56, 62], tai: [58, 60, 56], shin: [55, 55, 58],
  }),
  buildDemo({
    id: 'demo_an_yamada_1', date: '2026-06-02T10:00:00.000Z',
    title: '【例】山田太郎・面の打ち込み①', ageCategory: 'adult', technique: 'men', player: '山田 太郎（例）',
    gi: [70, 68, 66, 72], tai: [70, 68, 72], shin: [66, 66, 70],
  }),
  buildDemo({
    id: 'demo_an_yamada_2', date: '2026-06-12T10:00:00.000Z',
    title: '【例】山田太郎・面の打ち込み②', ageCategory: 'adult', technique: 'men', player: '山田 太郎（例）',
    gi: [74, 72, 70, 76], tai: [74, 72, 76], shin: [70, 70, 72],
  }),
  buildDemo({
    id: 'demo_an_yamada_3', date: '2026-06-22T10:00:00.000Z',
    title: '【例】山田太郎・小手の稽古', ageCategory: 'adult', technique: 'kote', player: '山田 太郎（例）',
    gi: [78, 76, 74, 80], tai: [78, 76, 80], shin: [72, 72, 74],
  }),
  buildDemo({
    id: 'demo_an_yamada_4', date: '2026-06-30T10:00:00.000Z',
    title: '【例】山田太郎・面の打ち込み③', ageCategory: 'adult', technique: 'men', player: '山田 太郎（例）',
    gi: [82, 80, 78, 84], tai: [80, 78, 82], shin: [72, 70, 74],
  }),
];

/** デモ行かどうか。ID は 'demo_' 始まりで実データ（サーバー採番）と衝突しない */
export function isDemoId(id: string): boolean {
  return typeof id === 'string' && id.startsWith('demo_');
}

type DemoOverride = { deleted?: boolean; title?: string };

function readOverrides(): Record<string, DemoOverride> {
  try {
    const o = JSON.parse(localStorage.getItem(OVERRIDES_KEY) || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}

function writeOverrides(o: Record<string, DemoOverride>): void {
  try {
    localStorage.setItem(OVERRIDES_KEY, JSON.stringify(o));
  } catch (e) {
    console.error('デモの変更を保存できませんでした:', e);
  }
}

function patch(id: string, change: DemoOverride): void {
  const all = readOverrides();
  all[id] = { ...all[id], ...change };
  writeOverrides(all);
}

/** 削除済みを除き、改名を反映したデモ分析を返す */
export function visibleDemoAnalyses() {
  const o = readOverrides();
  return DEMO_ANALYSES.filter((a) => !o[a.id]?.deleted).map((a) =>
    o[a.id]?.title ? { ...a, title: o[a.id].title } : a,
  );
}

export function visibleDemoPlayers() {
  const o = readOverrides();
  return DEMO_PLAYERS.filter((p) => !o[p.id]?.deleted);
}

export function deleteDemo(id: string): void {
  patch(id, { deleted: true });
}

export function renameDemo(id: string, title: string): void {
  patch(id, { title });
}

/** 分析一覧の「すべて削除」。デモを全部隠す */
export function dismissAllDemo(): void {
  const all = readOverrides();
  for (const a of DEMO_ANALYSES) all[a.id] = { ...all[a.id], deleted: true };
  writeOverrides(all);
}
