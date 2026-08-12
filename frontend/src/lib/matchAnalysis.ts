// 試合分析: 骨格フレームから「打突（振り）回数・技の種類(推定)・3分類(推定)・打突の好機(推定)」を検出する。
//
// 【正直な限界 — 重要】
// 1カメラのポーズ推定だけでは、面/小手/胴の的中や、仕掛け/応じ/引き、打突の好機（相手の状態が必要）は
// "正確に断定できない"。ここで返す技種・分類・好機は動画からの【推定（参考値）】であり、UIにも「推定」と明記する。
// 比較的確実に出せるのは「打突（振り）の回数・タイミング」。相手（2人目の骨格）が写っていれば推定精度が上がる。
import type { Frame, Pose } from './types';

const mid = (a: any, b: any) => (a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null);
const vis = (p: any) => !!p && typeof p.x === 'number' && (p.visibility == null || p.visibility > 0.3);

function poseAt(frame: Frame, idx: number): Pose | null {
  const f = frame as any;
  if (f && Array.isArray(f.poses) && f.poses[idx]) return f.poses[idx];
  if (idx === 0 && f && typeof f === 'object' && !Array.isArray(f.poses)) return f as Pose;
  return null;
}

export type Tech = '面' | '小手' | '胴';
export type Cat3 = 'shikake' | 'oji' | 'hiki';
export interface Strike { t: number; frame: number; tech: Tech; cat: Cat3; chance: string | null; }
export interface TechCount { men: number; kote: number; do: number; }
export interface MatchAnalysis {
  estimated: true;              // すべて推定であることの明示フラグ
  hasOpponent: boolean;         // 相手の骨格が使えたか（好機・応じ技の推定精度に影響）
  durationSec: number;          // 解析対象のおおよその秒数
  strikeCount: number;
  strikes: Strike[];
  bySimple: { men: number; kote: number; do: number; kotemen: number };
  byCategory: { shikake: TechCount; oji: TechCount; hiki: TechCount };
  chances: { debana: number; itsuki: number; uke: number; ato: number; sagari: number; unknown: number };
  zanshinCount: number;         // 決める力＝打突後に静止（残心）できた回数
  maai: number | null;          // 間合＝相手との平均水平距離（正規化, 相手がいる時のみ）
  maaiZone: '遠間' | '一足一刀' | '近間' | null;   // 間合の帯（正規化距離からのおおまかな分類）
  maaiStability: number | null; // 間合の安定度（時系列のブレの少なさ, 0-100）
  powers: { miru: number | null; semeru: number; utsu: number; kimeru: number }; // 力のカウント（観るは判定困難=null）
}

// 4つの争い（中心・距離・タイミング・心）。距離は本モジュールの計測値、
// 中心・タイミング・心は既存の心技体スコア／好機カウントを再構成して合成する（新規のポーズ判定は追加しない＝比較的確実）。
export interface Elements {
  center: { score: number };                                                  // 中心：構え・姿勢・左右の均整の合成（正確な中心は剣先が必要。ここは構えの安定度による代理指標）
  distance: { value: number | null; zone: MatchAnalysis['maaiZone']; stabilityScore: number | null };
  timing: { score: number; debanaRate: number | null };                       // タイミング：出頭を捉えられた割合＋打突の鋭さ
  mental: { score: number };                                                  // 心：安定性・残心・集中・気迫の合成（＝心スコアそのもの）
}

export function computeElements(named: Record<string, number>, match: MatchAnalysis): Elements {
  const g = (k: string, d = 50) => (Number.isFinite(named[k]) ? named[k] : d);
  const mean = (...v: number[]) => Math.round(v.reduce((a, b) => a + b, 0) / v.length);

  const center = { score: mean(g('構え'), g('姿勢維持'), g('左右の均整')) };

  const totalChances = match.chances.debana + match.chances.itsuki + match.chances.uke + match.chances.ato + match.chances.sagari;
  const debanaRate = match.hasOpponent && totalChances > 0 ? +(match.chances.debana / totalChances).toFixed(2) : null;
  const timingScore = mean(debanaRate != null ? Math.round(debanaRate * 100) : g('気迫・決断力'), g('気迫・決断力'));
  const timing = { score: timingScore, debanaRate };

  const mental = { score: mean(g('安定性'), g('残心'), g('集中の持続'), g('気迫・決断力')) };

  const distance = { value: match.maai, zone: match.maaiZone, stabilityScore: match.maaiStability };

  return { center, distance, timing, mental };
}

// 拳の高さ信号（小さいほど高い）と、下向き速度のピーク＝打突を検出するための系列を作る。
function buildSignals(frames: Frame[], idx: number) {
  const wristY: number[] = [];
  const hipX: number[] = [];
  const noseY: number[] = [];
  const shoulderY: number[] = [];
  const hipY: number[] = [];
  // 胴体の長さ（肩〜腰）。画面に対する選手の大きさを表す。
  // 試合の引き映像では選手が小さく写り、同じ打突でも画面上の移動量は小さくなる。
  // 画面基準の絶対値でしきい値を引くと打突を取りこぼすため、この値で正規化する。
  const scale: number[] = [];
  let cW = 0.5, cHx = 0.5, cN = 0.3, cSh = 0.4, cHy = 0.6, cSc = 0.15, seen = false;
  for (const fr of frames) {
    const p = poseAt(fr, idx);
    if (p) {
      seen = true;
      if (vis(p.left_wrist) && vis(p.right_wrist)) cW = (p.left_wrist.y + p.right_wrist.y) / 2;
      else if (vis(p.left_wrist)) cW = p.left_wrist.y;
      else if (vis(p.right_wrist)) cW = p.right_wrist.y;
      const hipMid = mid(p.left_hip, p.right_hip);
      if (hipMid) { cHx = hipMid.x; cHy = hipMid.y; }
      if (vis(p.nose)) cN = p.nose.y;
      const shMid = mid(p.left_shoulder, p.right_shoulder);
      if (shMid) cSh = shMid.y;
      if (shMid && hipMid) {
        const torso = Math.abs(hipMid.y - shMid.y);
        if (torso > 0.01) cSc = torso;   // 極端に小さい値は誤検出なので前の値を保つ
      }
    }
    wristY.push(cW); hipX.push(cHx); noseY.push(cN); shoulderY.push(cSh); hipY.push(cHy); scale.push(cSc);
  }
  return { wristY, hipX, noseY, shoulderY, hipY, scale, seen };
}

// 打突判定のしきい値（すべて「胴体の長さ」に対する比）。
// 画面上の絶対値で引くと、選手が小さく写る試合映像で打突を全て取りこぼす。
const STRIKE_VELOCITY_THR = 0.12;   // 1フレームあたりの拳の落下量（胴体長比）
const STRIKE_RAISE_THR = 0.25;      // 打つ直前の振りかぶり量（胴体長比）
// 相手の状態（好機の判定）も同じく胴体長比で見る。
const OPP_STILL_THR = 0.05;         // これ未満の移動量なら「居ついた（動いていない）」
const OPP_RETREAT_THR = 0.13;       // これを超えて退がったら「下がったところ」

// 下向き拳速度のピークを、最小間隔・しきい値つきで打突として検出する。
// 速度も振りかぶり量も胴体長で正規化するので、寄りの映像でも引きの映像でも同じ基準になる。
function detectStrikePeaks(wristY: number[], scale: number[], fps: number): number[] {
  const n = wristY.length;
  if (n < 3) return [];
  const sc = (i: number) => (scale[i] > 0.01 ? scale[i] : 0.15);
  const dv: number[] = [0];
  // 正=拳が下がる（打ち下ろし）。胴体長で割って「体格に対する落下量」にする。
  for (let i = 1; i < n; i++) dv.push((wristY[i] - wristY[i - 1]) / sc(i));
  const minSep = Math.max(3, Math.round(fps * 0.45));   // 打突間の最小間隔（連打の誤検出防止）
  const half = 2;
  const peaks: number[] = [];
  for (let i = half; i < n - half; i++) {
    if (dv[i] < STRIKE_VELOCITY_THR) continue;
    let isMax = true;
    for (let j = i - half; j <= i + half; j++) if (dv[j] > dv[i]) { isMax = false; break; }
    if (!isMax) continue;
    // 直前に「振りかぶり（拳が上がった＝yが小さくなった）」があるか
    const preLo = Math.min(...wristY.slice(Math.max(0, i - Math.round(fps * 0.8)), i + 1));
    const raised = (wristY[i] - preLo) / sc(i) > STRIKE_RAISE_THR;
    if (!raised) continue;
    if (peaks.length && i - peaks[peaks.length - 1] < minSep) {
      if (dv[i] > dv[peaks[peaks.length - 1]]) peaks[peaks.length - 1] = i; // 近接時は強い方
      continue;
    }
    peaks.push(i);
  }
  return peaks;
}

// 打突時の拳の高さ（自分の鼻/肩/腰に対する相対位置）から技を推定する（あくまで推定）。
function estimateTech(wristY: number, noseY: number, shoulderY: number, hipY: number): Tech {
  if (wristY <= (noseY + shoulderY) / 2) return '面';   // 拳が顔〜肩より高い＝上段の打ち＝面
  if (wristY <= (shoulderY + hipY) / 2) return '小手';   // 肩〜腰の中間＝小手
  return '胴';                                           // 腰より低い＝胴
}

export function analyzeMatch(frames: Frame[], fps = 10, playerIdx = 0): MatchAnalysis {
  const s = buildSignals(frames, playerIdx);
  const opp = buildSignals(frames, 1 - playerIdx);
  const hasOpponent = opp.seen;
  const durationSec = frames.length / (fps || 10);

  const peaks = detectStrikePeaks(s.wristY, s.scale, fps);
  const oppPeaks = hasOpponent ? detectStrikePeaks(opp.wristY, opp.scale, fps) : [];

  // 相手に向かう向き（前進=仕掛け方向）。相手がいればその位置、無ければ画面中央を仮定。
  const facing = (i: number): number => {
    const ox = hasOpponent ? opp.hipX[i] : 0.5;
    return Math.sign(ox - s.hipX[i]) || 1;
  };

  const strikes: Strike[] = [];
  for (const i of peaks) {
    const tech = estimateTech(s.wristY[i], s.noseY[i], s.shoulderY[i], s.hipY[i]);
    // 前進/後退（打突直前→直後の重心移動を、相手方向に射影）
    const wPre = Math.round(fps * 0.3);
    const before = s.hipX[Math.max(0, i - wPre)];
    const after = s.hipX[Math.min(s.hipX.length - 1, i + wPre)];
    const advance = (after - before) * facing(i);      // 正=前進, 負=後退
    // 相手が直前に打っていれば「応じ技」の推定
    const oppJustStruck = oppPeaks.some((op) => i - op > 0 && i - op <= Math.round(fps * 0.6));
    let cat: Cat3;
    if (advance < -0.02) cat = 'hiki';                 // 後退しながらの打ち＝引き技
    else if (oppJustStruck) cat = 'oji';               // 相手の打ちの直後＝応じ技
    else cat = 'shikake';                              // それ以外は自分から＝仕掛け技

    // 打突の好機（相手情報が要る。無い場合は unknown 扱い）
    let chance: string | null = null;
    if (hasOpponent) {
      // 相手の動きも胴体長で正規化する。画面上の絶対値で見ると、小さく写る相手は
      // 常に「動いていない」と判定され、好機がすべて「居つき」に偏ってしまう。
      const oppSc = opp.scale[i] > 0.01 ? opp.scale[i] : 0.15;
      const oppDx = i > 0 ? opp.hipX[i] - opp.hipX[i - 1] : 0;
      const oppVel = Math.abs(oppDx) / oppSc;
      const oppAdvance = (oppDx * -facing(i)) / oppSc;  // 相手が下がる=正
      const oppStartsSoon = oppPeaks.some((op) => op - i >= 0 && op - i <= Math.round(fps * 0.5));
      if (oppJustStruck) chance = 'ato';               // 相手が打った後
      else if (oppStartsSoon) chance = 'debana';       // 相手の出頭（打ち始め）を捉えた
      else if (oppAdvance > OPP_RETREAT_THR) chance = 'sagari';  // 相手が下がったところ
      else if (oppVel < OPP_STILL_THR) chance = 'itsuki';        // 相手が居ついた（動かない）
      else chance = 'uke';                             // それ以外（受け止め等）※粗い推定
    }
    strikes.push({ t: +(i / (fps || 10)).toFixed(1), frame: i, tech, cat, chance });
  }

  // 集計
  const zero: TechCount = { men: 0, kote: 0, do: 0 };
  const byCategory = { shikake: { ...zero }, oji: { ...zero }, hiki: { ...zero } };
  const bySimple = { men: 0, kote: 0, do: 0, kotemen: 0 };
  const chances = { debana: 0, itsuki: 0, uke: 0, ato: 0, sagari: 0, unknown: 0 };
  const techKey = (t: Tech): keyof TechCount => (t === '面' ? 'men' : t === '小手' ? 'kote' : 'do');
  strikes.forEach((st, idx) => {
    byCategory[st.cat][techKey(st.tech)]++;
    bySimple[techKey(st.tech)]++;
    // 小手→面（連続技）: 小手の直後(≈1.0秒以内)に面
    if (idx > 0 && st.tech === '面' && strikes[idx - 1].tech === '小手'
      && st.frame - strikes[idx - 1].frame <= Math.round(fps * 1.0)) bySimple.kotemen++;
    if (st.chance && st.chance in chances) (chances as any)[st.chance]++;
    else chances.unknown++;
  });

  // 決める力＝残心: 打突後 ~0.6秒、重心の動きが小さければ残心ありとみなす
  const zanshinWin = Math.round(fps * 0.6);
  let zanshinCount = 0;
  for (const st of strikes) {
    const a = st.frame + 2;
    const b = Math.min(s.hipX.length - 1, a + zanshinWin);
    let mv = 0;
    for (let j = a + 1; j <= b; j++) mv = Math.max(mv, Math.abs(s.hipX[j] - s.hipX[j - 1]));
    if (b > a && mv < 0.02) zanshinCount++;
  }
  // 間合: 相手がいれば水平距離の平均・帯分類・安定度（時系列のブレ）
  let maai: number | null = null;
  let maaiZone: MatchAnalysis['maaiZone'] = null;
  let maaiStability: number | null = null;
  if (hasOpponent && s.hipX.length) {
    const dist = s.hipX.map((x, i) => Math.abs(x - opp.hipX[i]));
    const sum = dist.reduce((a, b) => a + b, 0);
    maai = +(sum / dist.length).toFixed(2);
    maaiZone = maai > 0.35 ? '遠間' : maai > 0.2 ? '一足一刀' : '近間';
    const mAvg = sum / dist.length;
    const variance = dist.reduce((a, b) => a + (b - mAvg) ** 2, 0) / dist.length;
    maaiStability = Math.round(Math.max(0, Math.min(100, 100 - Math.sqrt(variance) * 400)));
  }
  // 力（カウント）: 観る=判定困難(null) / 攻め=仕掛け技数 / 打つ=打突数 / 決める=残心数
  const shikakeCount = byCategory.shikake.men + byCategory.shikake.kote + byCategory.shikake.do;
  const powers = { miru: null as number | null, semeru: shikakeCount, utsu: strikes.length, kimeru: zanshinCount };

  return {
    estimated: true,
    hasOpponent,
    durationSec: +durationSec.toFixed(1),
    strikeCount: strikes.length,
    strikes,
    bySimple,
    byCategory,
    chances,
    zanshinCount,
    maai,
    maaiZone,
    maaiStability,
    powers,
  };
}

// 2人分（左=選手①/右=選手②）を別々に解析する。相手(2人目)が写っていれば右も返す。
export function analyzeMatchBoth(frames: Frame[], fps = 10): { left: MatchAnalysis; right: MatchAnalysis | null; hasRight: boolean } {
  const left = analyzeMatch(frames, fps, 0);
  const hasRight = left.hasOpponent; // 選手①の相手＝選手②が写っている
  const right = hasRight ? analyzeMatch(frames, fps, 1) : null;
  return { left, right, hasRight };
}

// 既存の心技体スコアから「5つの力（観る/攻める/打つ/決める/守る）」を合成する（スコアの再構成＝比較的確実）。
export function computeAbilities(named: Record<string, number>) {
  const g = (k: string, d = 50) => (Number.isFinite(named[k]) ? named[k] : d);
  const mean = (...v: number[]) => Math.round(v.reduce((a, b) => a + b, 0) / v.length);
  return {
    miru: mean(g('集中の持続'), g('安定性'), g('攻め・間合い')),      // 観る力：落ち着いて見る・読む
    semeru: mean(g('攻め・間合い'), g('踏み込みの鋭さ'), g('気迫・決断力')), // 攻める力
    utsu: mean(g('打突フォーム'), g('瞬発力'), g('可動域')),          // 打つ力
    kimeru: mean(g('気迫・決断力'), g('運動連鎖'), g('打突フォーム')), // 決める力
    mamoru: mean(g('体幹の安定'), g('姿勢維持'), g('残心')),          // 守る力
  };
}

// 動画で語られていた4項目群（4つの争い／崩す4つの力／打突の好機5つ／技の3種類）を
// 「できていたか＝1点」のチェックリストに変換し、合計点を出す（満点16点）。
// 判定基準: スコア系は60点以上で1点、カウント系（好機・技の分類）は試合中に1回でも
// 検出されていれば1点。しきい値はすべて目安であり、実測値と表示を併記する。
export type ChecklistGroup = 'element' | 'power' | 'chance' | 'technique';
export interface ChecklistItem {
  group: ChecklistGroup;
  key: string;
  label: string;
  achieved: boolean;
  detail: string; // 判定根拠（スコアや回数）を短く表示するための文字列
}
export interface Checklist {
  items: ChecklistItem[];
  total: number;
  max: number;
  byGroup: Record<ChecklistGroup, { total: number; max: number }>;
}

const PASS = 60; // スコア系のしきい値

export function computeChecklist(named: Record<string, number>, match: MatchAnalysis): Checklist {
  const elements = computeElements(named, match);
  const abilities = computeAbilities(named);

  const items: ChecklistItem[] = [
    // 1. 4つの争い
    { group: 'element', key: 'center', label: '中心', achieved: elements.center.score >= PASS, detail: `${elements.center.score}点` },
    { group: 'element', key: 'distance', label: '距離', achieved: (elements.distance.stabilityScore ?? 0) >= PASS, detail: elements.distance.value != null ? `${elements.distance.zone}・安定度${elements.distance.stabilityScore}` : '相手なしのため参考値' },
    { group: 'element', key: 'timing', label: 'タイミング', achieved: elements.timing.score >= PASS, detail: `${elements.timing.score}点` },
    { group: 'element', key: 'mental', label: 'メンタリー（心）', achieved: elements.mental.score >= PASS, detail: `${elements.mental.score}点` },
    // 2. 相手を崩す4つの力（見る/動かす/打つ/決める）
    { group: 'power', key: 'miru', label: '見る力', achieved: (abilities.miru ?? 0) >= PASS, detail: `${abilities.miru ?? '-'}点` },
    { group: 'power', key: 'ugokasu', label: '動かす力', achieved: abilities.semeru >= PASS, detail: `${abilities.semeru}点` },
    { group: 'power', key: 'utsu', label: '打つ力', achieved: abilities.utsu >= PASS, detail: `${abilities.utsu}点` },
    { group: 'power', key: 'kimeru', label: '決める力', achieved: abilities.kimeru >= PASS, detail: `${abilities.kimeru}点` },
    // 3. 打突の絶好のチャンス5つ（試合中に1回でも捉えられていれば1点）
    { group: 'chance', key: 'debana', label: '出頭（出ようとした瞬間）', achieved: match.chances.debana > 0, detail: `${match.chances.debana}回` },
    { group: 'chance', key: 'itsuki', label: '居つき（迷った瞬間）', achieved: match.chances.itsuki > 0, detail: `${match.chances.itsuki}回` },
    { group: 'chance', key: 'uke', label: '受け（攻めを受けた瞬間）', achieved: match.chances.uke > 0, detail: `${match.chances.uke}回` },
    { group: 'chance', key: 'ato', label: '打った後（二段技）', achieved: match.chances.ato > 0, detail: `${match.chances.ato}回` },
    { group: 'chance', key: 'sagari', label: '下がり（相手が下がった瞬間）', achieved: match.chances.sagari > 0, detail: `${match.chances.sagari}回` },
    // 4. 技の3種類（試合中に1回でも出ていれば1点）
    { group: 'technique', key: 'shikake', label: '仕掛け技', achieved: match.byCategory.shikake.men + match.byCategory.shikake.kote + match.byCategory.shikake.do > 0, detail: `${match.byCategory.shikake.men + match.byCategory.shikake.kote + match.byCategory.shikake.do}本` },
    { group: 'technique', key: 'oji', label: '応じ技', achieved: match.byCategory.oji.men + match.byCategory.oji.kote + match.byCategory.oji.do > 0, detail: `${match.byCategory.oji.men + match.byCategory.oji.kote + match.byCategory.oji.do}本` },
    { group: 'technique', key: 'hiki', label: '引き技', achieved: match.byCategory.hiki.men + match.byCategory.hiki.kote + match.byCategory.hiki.do > 0, detail: `${match.byCategory.hiki.men + match.byCategory.hiki.kote + match.byCategory.hiki.do}本` },
  ];

  const byGroup = {} as Checklist['byGroup'];
  (['element', 'power', 'chance', 'technique'] as ChecklistGroup[]).forEach((gk) => {
    const gItems = items.filter((i) => i.group === gk);
    byGroup[gk] = { total: gItems.filter((i) => i.achieved).length, max: gItems.length };
  });

  return {
    items,
    total: items.filter((i) => i.achieved).length,
    max: items.length,
    byGroup,
  };
}
