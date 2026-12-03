// 骨格データ（フレーム配列）からクライアント側で剣道の動きを本格分析する（バックエンド不要・オフライン）。
//
// 【設計】野球・ゴルフのスイング解析（関節角度・運動連鎖=キネティックチェーン・タイミング）の
// 手法を剣道に応用し、心技体で評価する。各指標は「剣道八段（範士）が理想とする形」の
// 基準値との近さで採点する（下記 IDEAL_* が古文書・高段者の教えに基づく理想レンジ）。
import { pickTeaching } from './kendoTeachings';
import { pickScienceRef } from './kendoScience';
import { analyzeMatch, analyzeMatchBoth, computeAbilities } from './matchAnalysis';
import { pickTemplateForTechnique } from './poseTemplate';
import type { Frame, Pose } from './types';
import { skeletonFps } from './skeletonTime';

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const round = (v: number) => Math.round(v);
const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
const range = (arr: number[]) => (arr.length ? Math.max(...arr) - Math.min(...arr) : 0);
const std = (arr: number[]) => {
  if (arr.length < 2) return 0;
  const m = avg(arr);
  return Math.sqrt(avg(arr.map((v) => (v - m) * (v - m))));
};
// 値が有限でなければ既定値に落とす
const orDef = (n: number, d = 50) => (Number.isFinite(n) ? n : d);
// 理想値 ideal からの距離を 0-100 に。tol だけ離れると 0 点。
const scoreNear = (value: number, ideal: number, tol: number) => clamp(100 - (Math.abs(value - ideal) / tol) * 100);
const argmax = (arr: number[]) => {
  let bi = 0, bv = -Infinity;
  for (let i = 0; i < arr.length; i++) if (arr[i] > bv) { bv = arr[i]; bi = i; }
  return arr.length ? bi : -1;
};

function primary(frame: Frame, playerIdx = 0): Pose | null {
  const f = frame as any;
  // poses[0]=選手① / poses[1]=選手② と位置が固定で、写っていないフレームは null が入る
  if (f && Array.isArray(f.poses) && f.poses.length) return f.poses[playerIdx] || null;
  // 旧形式（poses が無く、1人分の骨格がそのまま入っている）は選手①としてだけ扱う
  return playerIdx === 0 && f && typeof f === 'object' ? (f as Pose) : null;
}

/**
 * 骨格が「何フレーム取れて、取れなかった分は何が理由か」を集計する。
 *
 * 欠測を黙って空白にすると、解析の失敗なのか、そもそも映っていないのかが分からない。
 * 剣道では鍔迫り合いのように「重なって見えない」場面こそ大事なので、理由を残して示す。
 * 理由はバックエンドが各フレームに付ける（旧データには無いので、その場合は null を返す）。
 */
function summarizeVisibility(frames: Frame[], playerIdx = 0) {
  const total = frames?.length || 0;
  if (!total) return null;
  const counts: Record<string, number> = {};
  let hasStatus = false;
  for (const f of frames) {
    const st = (f as any)?.status;
    if (Array.isArray(st) && st.length > playerIdx) {
      hasStatus = true;
      const k = st[playerIdx] || 'unknown';
      counts[k] = (counts[k] || 0) + 1;
    }
  }
  if (!hasStatus) return null;
  const tracked = counts.tracked || 0;
  // カメラに写っていないフレーム（相手と重なる・他の人に隠れる・画面外）は、
  // どんな解析でも取得できない。これを分母から外した割合が、解析そのものの精度になる。
  // interpolated は「重なって検出できないが、前後の実位置から推定して表示している」分。
  // 骨格は出ているので画面上は途切れないが、実測ではないので取得できた数には入れない。
  const hidden = (counts.clinch || 0) + (counts.occluded || 0) + (counts.out_of_view || 0)
    + (counts.interpolated || 0);
  // 選手が画角に入っていない区間（カメラを下ろした後など）は、試合が写っていないので
  // 解析の成否とは無関係。分母から完全に外す。
  const notFilmed = counts.not_filmed || 0;
  const target = Math.max(0, total - notFilmed);     // 試合が写っていた区間
  const visible = Math.max(0, target - hidden);      // そのうち選手が見えていた区間
  return {
    total,
    tracked,
    hidden,
    notFilmed,
    target,
    visible,
    /** 試合が写っていた区間に対する割合（隠れている分も分母に含む） */
    trackedRate: target > 0 ? Math.round((tracked / target) * 100) : 0,
    /** 映っていた区間だけに対する割合＝解析そのものの精度 */
    visibleRate: visible > 0 ? Math.round((tracked / visible) * 1000) / 10 : null,
    counts,
  };
}
function mid(a: any, b: any) {
  if (!a || !b) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
const vis = (p: any) => !!p && typeof p.x === 'number' && (p.visibility == null || p.visibility > 0.3);

// 3点 a-b-c の b における角度（度, 0〜180）
function angleAt(a: any, b: any, c: any): number | null {
  if (!vis(a) || !vis(b) || !vis(c)) return null;
  const v1x = a.x - b.x, v1y = a.y - b.y;
  const v2x = c.x - b.x, v2y = c.y - b.y;
  const m1 = Math.hypot(v1x, v1y), m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-6 || m2 < 1e-6) return null;
  let cos = (v1x * v2x + v1y * v2y) / (m1 * m2);
  cos = Math.max(-1, Math.min(1, cos));
  return (Math.acos(cos) * 180) / Math.PI;
}

// 配列 arr（null許容）の index±half 窓での最大値
function windowMax(arr: (number | null)[], center: number, half: number): number | null {
  let m = -Infinity;
  for (let i = Math.max(0, center - half); i <= Math.min(arr.length - 1, center + half); i++) {
    const v = arr[i];
    if (v != null && v > m) m = v;
  }
  return Number.isFinite(m) ? m : null;
}
const notNull = (arr: (number | null)[]) => arr.filter((v): v is number => v != null);

// --- 剣道八段が理想とする基準値（古文書・高段者の教えに基づく参照レンジ）---
const IDEAL = {
  torsoLeanDeg: 6,       // わずかな前傾（気位を保ち崩れない）
  torsoLeanTol: 16,
  elbowStrikeDeg: 165,   // 打突時の左腕の伸展（伸びのある打ち）
  elbowStrikeTol: 42,
  kneeKamaeDeg: 168,     // 構えの膝：張って居着かない、わずかな余裕
  kneeKamaeTol: 30,
  kineticLead: 1,        // 踏み込み→打突の運動連鎖（下半身がわずかに先行）
};

// 登録済みの基準テンプレ（8段お手本の骨格）から、採点に使う理想角度を取り出す。
// 取れない値は null を返し、呼び出し側で汎用の八段レンジにフォールバックする。
function templateIdeals(tpl: any): { torsoLeanDeg: number | null; elbowStrikeDeg: number | null; kneeKamaeDeg: number | null } {
  const kp = tpl && tpl.keyPoses;
  if (!kp) return { torsoLeanDeg: null, elbowStrikeDeg: null, kneeKamaeDeg: null };
  const mean2 = (a: any, b: any) => (a != null && b != null ? (a + b) / 2 : (a ?? b ?? null));
  const kneeKamae = mean2(kp.kamae?.angles?.rightKnee, kp.kamae?.angles?.leftKnee);
  const elbowVals = [kp.uchi?.angles?.rightElbow, kp.uchi?.angles?.leftElbow].filter((v) => v != null);
  const elbowStrike = elbowVals.length ? Math.max(...elbowVals) : null;                 // 打突時の腕の伸び
  const lean = kp.uchi?.torsoLean ?? kp.kamae?.torsoLean;
  return {
    torsoLeanDeg: lean != null ? Math.abs(lean) : null,
    elbowStrikeDeg: elbowStrike,
    kneeKamaeDeg: kneeKamae,
  };
}

export function analyzeSkeleton(frames: Frame[], { ageCategory = 'adult', template = null, techniqueLabel = '', playerIdx = 0 }: { ageCategory?: string; template?: any; techniqueLabel?: string; playerIdx?: number } = {}) {
  const poses = (frames || []).map((f) => primary(f, playerIdx)).filter(Boolean) as Pose[];
  const n = poses.length;

  // 採点の基準: 登録済みの基準テンプレ（8段優先）があれば、その実測角度を理想値に使う。
  // 明示 template が渡されればそれを、無ければ pickTemplateForTechnique で今のテンプレを選ぶ。
  const tpl = template || (() => { try { return pickTemplateForTechnique(techniqueLabel); } catch { return null; } })();
  const tid = templateIdeals(tpl);
  const ID = {
    torsoLeanDeg: tid.torsoLeanDeg ?? IDEAL.torsoLeanDeg,
    torsoLeanTol: IDEAL.torsoLeanTol,
    elbowStrikeDeg: tid.elbowStrikeDeg ?? IDEAL.elbowStrikeDeg,
    elbowStrikeTol: IDEAL.elbowStrikeTol,
    kneeKamaeDeg: tid.kneeKamaeDeg ?? IDEAL.kneeKamaeDeg,
    kneeKamaeTol: IDEAL.kneeKamaeTol,
    kineticLead: IDEAL.kineticLead,
  };
  const usedTemplate = !!(tpl && (tid.torsoLeanDeg != null || tid.elbowStrikeDeg != null || tid.kneeKamaeDeg != null));

  // --- 連続信号（カリーフォワードで欠損を補完） ---
  const upright: number[] = [];   // 姿勢のまっすぐさ（肩-腰の水平ズレ）
  const leanDeg: number[] = [];   // 体幹の前傾角
  const hipX: number[] = [];      // 重心X
  const stance: number[] = [];    // 足幅
  const wristY: number[] = [];    // 拳の高さ（小さいほど高い）
  const ankleX: number[] = [];    // 前足X（踏み込み）
  const shoulderLv: number[] = []; // 左右の肩の水平度（均整）
  const rElbow: (number | null)[] = [];
  const lElbow: (number | null)[] = [];
  const kneeAng: (number | null)[] = [];

  let cWristY = 0.5, cHipX = 0.5, cAnkleX = 0.5, cStance = 0.1;

  for (const p of poses) {
    const shMid = mid(p.left_shoulder, p.right_shoulder);
    const hipMid = mid(p.left_hip, p.right_hip);

    if (shMid && hipMid) {
      upright.push(clamp(100 - Math.abs(shMid.x - hipMid.x) * 400));
      // 前傾角：胴（腰中心→肩中心）の鉛直からの傾き
      leanDeg.push(Math.abs((Math.atan2(shMid.x - hipMid.x, hipMid.y - shMid.y) * 180) / Math.PI));
      cHipX = hipMid.x;
    } else {
      upright.push(50);
      leanDeg.push(ID.torsoLeanDeg);
    }
    hipX.push(cHipX);

    if (vis(p.left_ankle) && vis(p.right_ankle)) cStance = Math.abs(p.left_ankle.x - p.right_ankle.x);
    stance.push(cStance);
    // 前足（より前=Xが打突方向側）。右足を前提に右足首Xを追う。無ければ左。
    if (vis(p.right_ankle)) cAnkleX = p.right_ankle.x;
    else if (vis(p.left_ankle)) cAnkleX = p.left_ankle.x;
    ankleX.push(cAnkleX);

    if (vis(p.left_wrist) && vis(p.right_wrist)) cWristY = (p.left_wrist.y + p.right_wrist.y) / 2;
    else if (vis(p.left_wrist)) cWristY = p.left_wrist.y;
    else if (vis(p.right_wrist)) cWristY = p.right_wrist.y;
    wristY.push(cWristY);

    shoulderLv.push(
      vis(p.left_shoulder) && vis(p.right_shoulder)
        ? clamp(100 - Math.abs(p.left_shoulder.y - p.right_shoulder.y) * 300)
        : 50,
    );

    rElbow.push(angleAt(p.right_shoulder, p.right_elbow, p.right_wrist));
    lElbow.push(angleAt(p.left_shoulder, p.left_elbow, p.left_wrist));
    const kR = angleAt(p.right_hip, p.right_knee, p.right_ankle);
    const kL = angleAt(p.left_hip, p.left_knee, p.left_ankle);
    kneeAng.push(kR != null && kL != null ? (kR + kL) / 2 : (kR ?? kL));
  }

  // --- 速度（フレーム間差分）---
  const wristVel: number[] = [0];
  const ankleVel: number[] = [0];
  const hipVel: number[] = [0];
  for (let i = 1; i < n; i++) {
    wristVel.push(Math.abs(wristY[i] - wristY[i - 1]));
    ankleVel.push(Math.abs(ankleX[i] - ankleX[i - 1]));
    hipVel.push(Math.abs(hipX[i] - hipX[i - 1]));
  }

  // --- 局面検出（振りかぶり→打突→残心）---
  const strikeIdx = n > 1 ? argmax(wristVel) : 0;      // 拳が最速＝打突
  const fumikomiIdx = n > 1 ? argmax(ankleVel) : 0;    // 前足が最速＝踏み込み
  const kamaeLen = Math.max(1, Math.floor(n / 3));     // 前半1/3を構えとみなす

  // --- 技（フォーム・技術）---
  const kamaeStability = clamp(100 - std(hipX.slice(0, kamaeLen)) * 900);           // 構えの不動
  const kneeKamae = (() => {
    const k = notNull(kneeAng.slice(0, kamaeLen));
    return k.length ? scoreNear(avg(k), ID.kneeKamaeDeg, ID.kneeKamaeTol) : 50;
  })();
  const leanScore = scoreNear(avg(leanDeg), ID.torsoLeanDeg, ID.torsoLeanTol);
  const postureUpright = orDef(avg(upright));
  const kamae = round((kamaeStability + kneeKamae + leanScore + postureUpright) / 4);

  const elbowExt = (() => {
    const r = windowMax(rElbow, strikeIdx, 2);
    const l = windowMax(lElbow, strikeIdx, 2);
    const vals = [r, l].filter((v): v is number => v != null);
    return vals.length ? Math.max(...vals) : null;
  })();
  const strikeForm = elbowExt != null
    ? round((scoreNear(elbowExt, ID.elbowStrikeDeg, ID.elbowStrikeTol) + clamp(range(wristY) * 250)) / 2)
    : round(clamp(range(wristY) * 250));

  const rom = round(clamp(range(wristY) * 250));                                    // 振りの大きさ（可動域）
  const ashi = round(clamp(avg(stance) * 250, 20, 100));                            // 足構え・足幅
  const symmetry = (() => {
    const shSym = orDef(avg(shoulderLv));
    const rE = notNull(rElbow), lE = notNull(lElbow);
    const elbowBal = rE.length && lE.length ? clamp(100 - Math.abs(avg(rE) - avg(lE)) * 1.5) : shSym;
    return round((shSym + elbowBal) / 2);
  })();
  // 攻め・間合い：構えから打突にかけての重心の前進（詰め）
  const seme = round(clamp(Math.abs(avg(hipX.slice(strikeIdx)) - avg(hipX.slice(0, kamaeLen))) * 600 + 40, 20, 100));
  // 運動連鎖：踏み込み（下半身）→打突（上半身）の順序とタイミング
  const kineticLead = strikeIdx - fumikomiIdx;
  const kinetic = round(n > 3 ? scoreNear(kineticLead, ID.kineticLead, 6) : 50);

  // --- 体（フィジカル）---
  const powerWrist = clamp((n > 1 ? Math.max(...wristVel) : 0) * 1100);
  const powerAnkle = clamp((n > 1 ? Math.max(...ankleVel) : 0) * 1400);
  const power = round((powerWrist + powerAnkle) / 2);
  const fumikomiSharp = round(powerAnkle);
  const trunkStable = round(clamp(100 - avg(hipVel) * 800));                        // 体幹の安定（重心ブレの少なさ）
  const postureHold = round(clamp(100 - std(upright) * 3));                         // 姿勢維持（崩れの少なさ）

  // --- 心（メンタル・気）---
  const stability = trunkStable;
  const zanshin = (() => {
    const tail = hipX.slice(strikeIdx);
    return round(tail.length > 1 ? clamp(100 - std(tail) * 900) : 60);              // 打突後の不動＝残心
  })();
  const focus = round(clamp(100 - std(upright) * 3));                               // 集中の持続（終始崩れない）
  // 気迫・決断力：打突が平均に対しどれだけ鋭い一撃か（迷いの無さ）
  const decisiveness = round(n > 2 ? clamp(((Math.max(...wristVel)) / (avg(wristVel) + 1e-6)) * 12, 20, 100) : 50);

  const giItems = [
    { name: '構え', score: kamae },
    { name: '打突フォーム', score: strikeForm },
    { name: '足さばき', score: ashi },
    { name: '左右の均整', score: symmetry },
    { name: '攻め・間合い', score: seme },
    { name: '運動連鎖', score: kinetic },
  ];
  const taiItems = [
    { name: '瞬発力', score: power },
    { name: '踏み込みの鋭さ', score: fumikomiSharp },
    { name: '可動域', score: rom },
    { name: '体幹の安定', score: trunkStable },
    { name: '姿勢維持', score: postureHold },
  ];
  const shinItems = [
    { name: '安定性', score: stability },
    { name: '残心', score: zanshin },
    { name: '集中の持続', score: focus },
    { name: '気迫・決断力', score: decisiveness },
  ];

  const catAvg = (items: { score: number }[]) => round(avg(items.map((i) => i.score)));
  let gi = catAvg(giItems);
  let tai = catAvg(taiItems);
  let shin = catAvg(shinItems);

  // 子供（小学生以下）は基本重視で厳しめに評価する。
  //
  // 以前は Math.min(70, s * 0.85) と上限70を設けていたが、これには2つの弊害があった:
  //   ・上位項目がすべて70に張り付き、良い動きと非常に良い動きを区別できない（実測で7項目が70）
  //   ・「八段の理想に近い」の講評が78点以上なので、子供には一生出ない
  //   ・中心・タイミング等（心技体スコアの合成）が基準60を割り、駆け引き4項目が全滅する
  // 上限は外し、0.85倍の厳しさだけ残す。満点の動きなら85点まで届き、講評も出る。
  if (ageCategory === 'child') {
    const strict = (s: number) => round(s * 0.85);
    [giItems, taiItems, shinItems].forEach((items) => items.forEach((i) => { i.score = strict(i.score); }));
    gi = catAvg(giItems); tai = catAvg(taiItems); shin = catAvg(shinItems);
  }

  const total = round((gi + tai + shin) / 3);

  const withComment = (items: { name: string; score: number }[]) => items.map((i) => ({
    ...i,
    comment: i.score >= 78 ? `八段の理想に近い動きです（${i.score}点）。この形を維持しましょう。`
      : i.score >= 60 ? `良好です（${i.score}点）。さらに理想へ近づけられます。`
      : i.score >= 45 ? `平均的です（${i.score}点）。基準との差を意識して改善しましょう。`
      : `課題があります（${i.score}点）。重点的に稽古しましょう。`,
  }));

  const scoreDetails: any = {
    total_score: total,
    method: usedTemplate
      ? `登録した基準テンプレ（${tpl?.master || 'お手本'}）の実測角度を基準に採点（心技体）`
      : '八段の理想レンジを基準に採点（心技体）',
    scoringBasis: usedTemplate
      ? { template: true, master: tpl?.master || '', technique: tpl?.technique || '' }
      : { template: false },
    categories: [
      { name: '心（メンタル）', key: 'shin', score: shin, items: withComment(shinItems) },
      { name: '技（フォーム・技術）', key: 'gi', score: gi, items: withComment(giItems) },
      { name: '体（フィジカル）', key: 'tai', score: tai, items: withComment(taiItems) },
    ],
  };

  // --- 試合分析（打突の回数・技種の推定・3分類・好機・5つの力）を添える ---
  // 注: 技種/分類/好機は動画からの推定。5つの力は既存スコアの再構成。
  const namedScores: Record<string, number> = {};
  [...giItems, ...taiItems, ...shinItems].forEach((i) => { namedScores[i.name] = i.score; });
  try {
    const fpsS = skeletonFps(frames);   // 骨格の1秒あたりのコマ数（いつも10とは限らない）
    scoreDetails.matchAnalysis = { ...analyzeMatch(frames, fpsS, playerIdx), abilities: computeAbilities(namedScores) };
    scoreDetails.playerCounts = analyzeMatchBoth(frames, fpsS); // 左（選手①）/右（選手②）別のカウント
    // 骨格をどれだけ取得できたか（取れなかった分は重なり・遮蔽などの理由つき）
    scoreDetails.visibility = summarizeVisibility(frames, playerIdx);
  } catch (e) { console.error('試合分析に失敗:', e); }

  const allItems = scoreDetails.categories.flatMap((c: any) => c.items);
  allItems.sort((a: any, b: any) => a.score - b.score);
  const weak = allItems.slice(0, 3);
  const focusAreas = weak.map((i: any) => i.name);

  const DRILL_BANK: Record<string, { name: string; description: string; category: string }> = {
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
  const priorities = ['high', 'medium', 'low'];
  const drills = weak.map((i: any, idx: number) => ({
    ...(DRILL_BANK[i.name] || { name: `${i.name}の強化`, description: `${i.name}を重点的に稽古する。`, category: '技' }),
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
  const advice = `${ageLabel}の選手として総合スコアは${total}点です。八段の理想形を基準に解析した結果、特に「${focusAreas.join('」「')}」に伸びしろがあります。`
    + '下半身始動の運動連鎖（踏み込み→打突）と、打突時の左拳の伸び・打突後の残心を意識して稽古しましょう。';
  const overall = `骨格の関節角度・運動連鎖・八段基準との近さから解析した結果、心${shin}点・技${gi}点・体${tai}点でした。`
    + (total >= 78 ? '八段の理想に近い、完成度の高い動きです。'
      : total >= 60 ? '基本が良くできています。理想形との差を詰めればさらに伸びます。'
        : total >= 45 ? '基礎はできていますが、基準との差が見られます。'
          : '基礎の習得を重点的に行いましょう。');
  // 弱点に合った剣豪の教え（古文書）を選び、コメントと結果に添える
  const teaching = pickTeaching(scoreDetails);
  scoreDetails.teaching = teaching;
  // 弱点・試合分析の傾向に合った「剣道サイエンス」スライド資料の解説も選び、該当スライドへのリンクを添える
  const science = pickScienceRef(scoreDetails);
  scoreDetails.scienceRef = science;
  const aiComment = `【総合評価】\n${overall}\n\n【練習アドバイス】\n${advice}\n\n【剣豪の教え（古文書）】\n「${teaching.text}」（${teaching.source}）\n${teaching.modern}\n\n【剣道サイエンスより】\n「${science.text}」（${science.deckTitle} スライド${science.slideNum}/${science.slideCount}）\n${science.modern}`;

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

/** 選手②を採点するのに最低限必要なフレーム数。これ未満なら相手が写っていないとみなす。 */
const MIN_FRAMES_B = 8;

/**
 * 選手①（左）と選手②（右）をそれぞれ採点する。
 *
 * 保存の主体は選手①。選手②は「相手が写っていれば添える」扱いで、
 * 骨格がほとんど取れていない場合は無理に採点しない（数フレームだけで出した
 * 点数は当てにならず、指導者に誤った印象を与える）。
 */
export function analyzeBothPlayers(
  frames: Frame[],
  opts: { ageCategory?: string; template?: any; techniqueLabel?: string } = {},
) {
  const a = analyzeSkeleton(frames, { ...opts, playerIdx: 0 });
  // 自分だけ選んだとき、相手は間合いを測る位置（腰）だけなので、相手の採点は作らない
  const framesB = (frames || []).filter((f) => { const p = primary(f, 1) as any; return p && !p.position_only; });
  if (framesB.length < MIN_FRAMES_B) {
    return { a, b: null, hasB: false };
  }
  const b = analyzeSkeleton(frames, { ...opts, playerIdx: 1 });
  return { a, b, hasB: true };
}
