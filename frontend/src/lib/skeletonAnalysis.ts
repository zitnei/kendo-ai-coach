// 骨格データ（フレーム配列）からクライアント側で剣道の動きを分析する（バックエンド不要・オフライン）
import { pickTeaching } from './kendoTeachings';

const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const round = (v) => Math.round(v);
const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
const range = (arr) => (arr.length ? Math.max(...arr) - Math.min(...arr) : 0);

function primary(frame) {
  return frame && frame.poses && frame.poses.length ? frame.poses[0] : frame;
}
function mid(a, b) {
  if (!a || !b) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
const vis = (p) => p && p.visibility > 0.3;

export function analyzeSkeleton(frames, { ageCategory = 'adult' } = {}) {
  const poses = (frames || []).map(primary).filter(Boolean);

  const uprights: number[] = [];
  const hipXs: number[] = [];
  const stanceWidths: number[] = [];
  const wristYs: number[] = [];
  const wristVels: number[] = [];
  const symmetries: number[] = [];
  let jitterSum = 0;
  let jitterCount = 0;
  let prevWristY: number | null = null;
  let prevHipX: number | null = null;

  for (const p of poses) {
    const shMid = mid(p.left_shoulder, p.right_shoulder);
    const hipMid = mid(p.left_hip, p.right_hip);

    if (shMid && hipMid) {
      // 肩と腰の水平ズレが小さいほど姿勢が真っ直ぐ
      uprights.push(clamp(100 - Math.abs(shMid.x - hipMid.x) * 400));
      hipXs.push(hipMid.x);
      if (prevHipX != null) { jitterSum += Math.abs(hipMid.x - prevHipX); jitterCount++; }
      prevHipX = hipMid.x;
    }
    if (vis(p.left_ankle) && vis(p.right_ankle)) {
      stanceWidths.push(Math.abs(p.left_ankle.x - p.right_ankle.x));
    }
    let wy: number | null = null;
    if (vis(p.left_wrist) && vis(p.right_wrist)) wy = (p.left_wrist.y + p.right_wrist.y) / 2;
    else if (vis(p.left_wrist)) wy = p.left_wrist.y;
    else if (vis(p.right_wrist)) wy = p.right_wrist.y;
    if (wy != null) {
      wristYs.push(wy);
      if (prevWristY != null) wristVels.push(Math.abs(wy - prevWristY));
      prevWristY = wy;
    }
    if (vis(p.left_shoulder) && vis(p.right_shoulder)) {
      symmetries.push(clamp(100 - Math.abs(p.left_shoulder.y - p.right_shoulder.y) * 300));
    }
  }

  const upright = poses.length ? avg(uprights) : 50;
  const stance = clamp(avg(stanceWidths) * 250, 20, 100);
  const strikeRange = clamp(range(wristYs) * 250);
  const strikePower = clamp((wristVels.length ? Math.max(...wristVels) : 0) * 1200);
  const stability = clamp(100 - (jitterCount ? (jitterSum / jitterCount) * 800 : 50));
  const symmetry = symmetries.length ? avg(symmetries) : 50;

  const giItems = [
    { name: '構え', score: round(upright) },
    { name: '打突フォーム', score: round((strikeRange + upright) / 2) },
    { name: '足さばき', score: round(stance) },
    { name: '左右の均整', score: round(symmetry) },
  ];
  const taiItems = [
    { name: '瞬発力', score: round(strikePower) },
    { name: '可動域', score: round(strikeRange) },
    { name: '姿勢維持', score: round((upright + stability) / 2) },
  ];
  const shinItems = [
    { name: '安定性', score: round(stability) },
    { name: '一貫性', score: round(stability) },
    { name: '集中の持続', score: round((stability + symmetry) / 2) },
  ];

  const catAvg = (items) => round(avg(items.map((i) => i.score)));
  let gi = catAvg(giItems);
  let tai = catAvg(taiItems);
  let shin = catAvg(shinItems);

  // 子供（小学生以下）は厳しめに評価
  if (ageCategory === 'child') {
    const strict = (s) => Math.min(70, round(s * 0.85));
    [giItems, taiItems, shinItems].forEach((items) => items.forEach((i) => { i.score = strict(i.score); }));
    gi = catAvg(giItems); tai = catAvg(taiItems); shin = catAvg(shinItems);
  }

  const total = round((gi + tai + shin) / 3);

  const withComment = (items) => items.map((i) => ({
    ...i,
    comment: i.score >= 75 ? `良好です（${i.score}点）。この調子で継続しましょう。`
      : i.score >= 50 ? `平均的です（${i.score}点）。さらに改善できます。`
      : `課題があります（${i.score}点）。重点的に練習しましょう。`,
  }));

  const scoreDetails: any = {
    total_score: total,
    categories: [
      { name: '心（メンタル）', key: 'shin', score: shin, items: withComment(shinItems) },
      { name: '技（フォーム・技術）', key: 'gi', score: gi, items: withComment(giItems) },
      { name: '体（フィジカル）', key: 'tai', score: tai, items: withComment(taiItems) },
    ],
  };

  const allItems = scoreDetails.categories.flatMap((c) => c.items);
  allItems.sort((a, b) => a.score - b.score);
  const weak = allItems.slice(0, 3);
  const focusAreas = weak.map((i) => i.name);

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
  const overall = `骨格データから動きを解析した結果、心${shin}点・技${gi}点・体${tai}点でした。`
    + (total >= 75 ? '全体的に安定した動きができています。'
      : total >= 50 ? '基本はできていますが、改善点があります。'
      : '基礎の習得を重点的に行いましょう。');
  // 弱点に合った武蔵の教えを選び、コメントと結果に添える
  const teaching = pickTeaching(scoreDetails);
  scoreDetails.teaching = teaching;
  const aiComment = `【総合評価】\n${overall}\n\n【練習アドバイス】\n${advice}\n\n【剣豪の教え】\n「${teaching.text}」（${teaching.source}）\n${teaching.modern}`;

  return {
    age_category: ageCategory,
    total_score: total,
    gi_score: gi,
    tai_score: tai,
    shin_score: shin,
    score_details: scoreDetails,
    practice_menu: { focus_areas: focusAreas, drills, weekly_schedule: weeklySchedule, advice },
    ai_comment: aiComment,
  };
}
