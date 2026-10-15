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

// skeletonAnalysis.ts と同じ評価コメント規則
function withComment(items) {
  return items.map((i) => ({
    ...i,
    comment:
      i.score >= 78 ? `八段の理想に近い動きです（${i.score}点）。この形を維持しましょう。`
      : i.score >= 60 ? `良好です（${i.score}点）。さらに理想へ近づけられます。`
      : i.score >= 45 ? `平均的です（${i.score}点）。基準との差を意識して改善しましょう。`
      : `課題があります（${i.score}点）。重点的に稽古しましょう。`,
  }));
}

// skeletonAnalysis.ts と同じ練習ドリルの知識ベース
const DRILL_BANK = {
  '構え': { name: '正眼の構え保持', description: '鏡の前で正しい構えを2分間保持し、膝の張り・重心・剣先の高さを確認する。', category: '技' },
  '打突フォーム': { name: '正面打ちの素振り', description: '大きく振りかぶり、左拳を伸ばしてまっすぐ振り下ろす素振りを反復する。', category: '技' },
  '足さばき': { name: '送り足ドリル', description: '前後の送り足を一定リズムで繰り返し、足幅と重心移動を安定させる。', category: '技' },
  '左右の均整': { name: '左右均等素振り', description: '左右の手の力配分を意識し、肩の高さを揃えて均等に振る。', category: '技' },
  '攻め・間合い': { name: '攻め足の稽古', description: '一足一刀の間合いから、崩れずに中心を攻めて詰める動きを反復する。', category: '技' },
  '運動連鎖': { name: '踏み込み→打突の連動', description: '踏み込みの着地とほぼ同時に打突が決まるよう、下半身始動を意識して連動させる。', category: '技' },
  '瞬発力': { name: '踏み込み素振り', description: '踏み込みと同時に鋭く打突するトレーニング。', category: '体' },
  '踏み込みの鋭さ': { name: '踏み込み足強化', description: '右足の鋭い踏み込みと左足の引きつけを反復し、鋭さを養う。', category: '体' },
  '可動域': { name: '肩・体幹ストレッチ', description: '振りかぶりを大きくするための肩と体幹の柔軟運動。', category: '体' },
  '体幹の安定': { name: '体幹トレーニング', description: 'プランク等で打突中も崩れない体幹を養う。', category: '体' },
  '姿勢維持': { name: '正しい姿勢の反復', description: 'ゆっくり素振りで終始まっすぐな姿勢を保つ習慣をつける。', category: '体' },
  '安定性': { name: 'ゆっくり素振り', description: '動作を一定速度でゆっくり行い、重心のブレを減らす。', category: '心' },
  '残心': { name: '残心の稽古', description: '打突後もすぐ崩れず、構えを保って気を残す動きを反復する。', category: '心' },
  '集中の持続': { name: '黙想・呼吸法', description: '稽古前後に黙想し、終始集中を切らさない習慣をつける。', category: '心' },
  '気迫・決断力': { name: '掛かり稽古', description: '迷わず一気に打ち切る掛かり稽古で、気迫と決断力を養う。', category: '心' },
};

// ---- 試合分析のサンプル（本物は骨格の動きから matchAnalysis.ts の analyzeMatch で数える） ----
// 同じデモはいつ開いても同じ数字になるよう、id と題名から決まる乱数を使う
function seeded(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TECH = { men: '面', kote: '小手', do: '胴' };
const CHANCES = ['debana', 'itsuki', 'uke', 'ato', 'sagari'];

/** 1人分の試合分析（MatchAnalysis と同じ形）。level は 0〜1 の上手さ、main は得意な技 */
function demoMatch(rnd, durationSec, level, main) {
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  const n = 5 + Math.floor(rnd() * 8); // 打突 5〜12回
  const times = Array.from({ length: n }, () => Math.round(rnd() * (durationSec - 4) * 10) / 10 + 2).sort((x, y) => x - y);
  const strikes = times.map((t) => {
    const r = rnd();
    const tech = r < 0.45 ? TECH[main] : r < 0.65 ? '面' : r < 0.82 ? '小手' : r < 0.92 ? '胴' : null;
    const c = rnd();
    const cat = c < 0.6 ? 'shikake' : c < 0.8 ? 'oji' : 'hiki';
    const chance = rnd() < 0.15 + level * 0.5 ? pick(CHANCES) : null;
    return { t, frame: Math.round(t * 10), tech, cat, chance };
  });
  const count = (f) => strikes.filter(f).length;
  const techCount = (cat) => ({
    men: count((s) => s.cat === cat && s.tech === '面'),
    kote: count((s) => s.cat === cat && s.tech === '小手'),
    do: count((s) => s.cat === cat && s.tech === '胴'),
    unknown: count((s) => s.cat === cat && !s.tech),
  });
  const chances = { debana: 0, itsuki: 0, uke: 0, ato: 0, sagari: 0, unknown: 0 };
  strikes.forEach((s) => { chances[s.chance || 'unknown'] += 1; });
  const zanshinAt = strikes.filter(() => rnd() < 0.35 + level * 0.5).map((s) => Math.round((s.t + 0.6) * 10) / 10);
  const maai = Math.round((0.2 + rnd() * 0.16) * 100) / 100;
  return {
    estimated: true,
    hasOpponent: true,
    durationSec,
    strikeCount: n,
    strikes,
    bySimple: {
      men: count((s) => s.tech === '面'), kote: count((s) => s.tech === '小手'), do: count((s) => s.tech === '胴'),
      unknown: count((s) => !s.tech), kotemen: Math.floor(rnd() * 2),
    },
    byCategory: { shikake: techCount('shikake'), oji: techCount('oji'), hiki: techCount('hiki') },
    chances,
    zanshinCount: zanshinAt.length,
    zanshinAt,
    maai,
    maaiZone: maai > 0.35 ? '遠間' : maai > 0.2 ? '一足一刀' : '近間',
    maaiStability: Math.round(55 + level * 30 + rnd() * 10),
    powers: { miru: null, semeru: count((s) => s.cat === 'shikake'), utsu: n, kimeru: zanshinAt.length },
  };
}

// matchAnalysis.ts の computeAbilities と同じ式（5つの力は心技体の項目の点から合成する）
function demoAbilities(named) {
  const g = (k) => (Number.isFinite(named[k]) ? named[k] : 50);
  const mean = (...v) => Math.round(v.reduce((a, b) => a + b, 0) / v.length);
  return {
    miru: mean(g('集中の持続'), g('安定性'), g('攻め・間合い')),
    semeru: mean(g('攻め・間合い'), g('踏み込みの鋭さ'), g('気迫・決断力')),
    utsu: mean(g('打突フォーム'), g('瞬発力'), g('可動域')),
    kimeru: mean(g('気迫・決断力'), g('運動連鎖'), g('打突フォーム')),
    mamoru: mean(g('体幹の安定'), g('姿勢維持'), g('残心')),
  };
}

// カテゴリ別の項目スコアから、本物の分析結果と同じ形の分析オブジェクトを組み立てる。
// 項目は本物の骨格分析と同じ（技6・体5・心4）。足りない分は、渡された点のまわりで作る。
export function buildDemo({ id, date, title, ageCategory, technique, gi, tai, shin, player = '' }) {
  const rnd = seeded(`${id}|${title}|${date}`);
  const clamp = (v) => Math.max(15, Math.min(98, Math.round(v)));
  const fill = (xs, n) => {
    const base = avg(xs);
    return Array.from({ length: n }, (_, i) => (xs[i] != null ? xs[i] : clamp(base + (rnd() - 0.5) * 18)));
  };
  const g = fill(gi, 6);
  const ta = fill(tai, 5);
  const s = fill(shin.slice(0, 3), 4);
  const giItems = ['構え', '打突フォーム', '足さばき', '左右の均整', '攻め・間合い', '運動連鎖'].map((name, i) => ({ name, score: g[i] }));
  const taiItems = ['瞬発力', '踏み込みの鋭さ', '可動域', '体幹の安定', '姿勢維持'].map((name, i) => ({ name, score: ta[i] }));
  const shinItems = ['安定性', '残心', '集中の持続', '気迫・決断力'].map((name, i) => ({ name, score: s[i] }));
  const giScore = round(avg(giItems.map((i) => i.score)));
  const taiScore = round(avg(taiItems.map((i) => i.score)));
  const shinScore = round(avg(shinItems.map((i) => i.score)));
  const total = round((giScore + taiScore + shinScore) / 3);

  const scoreDetails: any = {
    total_score: total,
    method: '八段の理想レンジを基準に採点（心技体）',
    scoringBasis: { template: false },
    categories: [
      { name: '心（メンタル）', key: 'shin', score: shinScore, items: withComment(shinItems) },
      { name: '技（フォーム・技術）', key: 'gi', score: giScore, items: withComment(giItems) },
      { name: '体（フィジカル）', key: 'tai', score: taiScore, items: withComment(taiItems) },
    ],
  };
  // 試合分析・選手別カウント（本物と同じ形。選手①＝この選手、選手②＝相手）
  const named = {};
  [...giItems, ...taiItems, ...shinItems].forEach((i) => { named[i.name] = i.score; });
  const durationSec = Math.round((90 + rnd() * 90) * 10) / 10;
  const level = Math.max(0, Math.min(1, (total - 40) / 50));
  const left = demoMatch(rnd, durationSec, level, technique || 'men');
  const right = demoMatch(rnd, durationSec, 0.3 + rnd() * 0.5, technique === 'men' ? 'kote' : 'men');
  scoreDetails.matchAnalysis = { ...left, abilities: demoAbilities(named) };
  scoreDetails.playerCounts = { left, right, hasRight: true };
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
