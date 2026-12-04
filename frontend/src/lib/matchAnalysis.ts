// 試合分析: 骨格フレームから「打突（振り）回数・技の種類(推定)・3分類(推定)・打突の好機(推定)」を検出する。
//
// 【正直な限界 — 重要】
// 1カメラのポーズ推定だけでは、面/小手/胴の的中や、仕掛け/応じ/引き、打突の好機（相手の状態が必要）は
// "正確に断定できない"。ここで返す技種・分類・好機は動画からの【推定（参考値）】であり、UIにも「推定」と明記する。
// 比較的確実に出せるのは「打突（振り）の回数・タイミング」。相手（2人目の骨格）が写っていれば推定精度が上がる。
import type { Frame, Pose } from './types';
import { judgePart, PART_JP, type PartJudgement, type PartHint } from './strikePart';
import { STRIKE_MODEL, scoredStrikePeaks, soundStrikePeaks, soundEvents } from './strikeScore';
import { estimatePositions, type PositionTrack } from './positionEstimate';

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
// tech は剣先が取れなかったコマでは null（部位不明）。当てずっぽうで埋めない。
// part は候補ごとの点・根拠・不明の理由（strikePart.ts）。tech は「確定」したときだけ入る。
export interface Strike { t: number; frame: number; tech: Tech | null; cat: Cat3; chance: string | null; part?: PartJudgement; }
export interface TechCount { men: number; kote: number; do: number; unknown: number; }
export interface MatchAnalysis {
  estimated: true;              // すべて推定であることの明示フラグ
  hasOpponent: boolean;         // 相手の骨格が使えたか（好機・応じ技の推定精度に影響）
  durationSec: number;          // 解析対象のおおよその秒数
  strikeCount: number;
  strikes: Strike[];
  bySimple: { men: number; kote: number; do: number; unknown: number; kotemen: number };
  byCategory: { shikake: TechCount; oji: TechCount; hiki: TechCount };
  chances: { debana: number; itsuki: number; uke: number; ato: number; sagari: number; unknown: number };
  zanshinCount: number;         // 決める力＝打突後に静止（残心）できた回数
  zanshinAt: number[];          // 残心が取れた時刻（秒）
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

/**
 * メンタルの12要素。
 *
 * 【重要】この12項目は、映像からは測れない。面をつけていて視線が見えず、
 * 心の状態を示す手がかりが1カメラの映像に写っていない。
 * 12に分けても、根拠のない点数が1つから12に増えるだけになる。
 *
 * そこで、項目ごとに出どころを分ける。
 *   'estimated' … 映像に対応する測定量がある。ただし代理指標であり断定しない
 *   'input'     … 映像からは測れない。本人か指導者に答えていただく
 *
 * 12のうち映像に手がかりがあるのは4つだけ。残る8つは入力が無ければ
 * 「判定不能」として出す。それらしい点数を出す方が害が大きい。
 */
export type Mental12Source = 'estimated' | 'input';

/**
 * 12項目のまとめかたは DIPCA.3（心理的競技能力診断検査・徳永幹雄）に合わせた5因子。
 * フォームの質問のまとまりとは違う（集中力は「精神の安定・集中」、決断力は「自信」に入る）。
 */
export type Mental12Factor =
  '競技意欲' | '精神の安定・集中' | '自信' | '作戦能力' | '協調性';

export const MENTAL12_FACTORS: Mental12Factor[] =
  ['競技意欲', '精神の安定・集中', '自信', '作戦能力', '協調性'];

export interface Mental12Item {
  key: string;
  group: Mental12Factor;
  label: string;
  source: Mental12Source;
  score: number | null;      // null = 判定不能（入力が無い／測れない）
  basis: string;             // その点数が何から出ているか。断定しないための説明
}

export const MENTAL12_DEF: Array<Omit<Mental12Item, 'score' | 'basis'> & { basis: string }> = [
  { key: 'nintai', group: '競技意欲', label: '忍耐力', source: 'input',
    basis: '苦しい状況で続ける力。映像からは測れない' },
  { key: 'toso', group: '競技意欲', label: '闘争心', source: 'input',
    basis: '負けない気持ち。前に出る量は測れるが、気持ちの強さとは別物' },
  { key: 'jitsugen', group: '競技意欲', label: '自己実現意欲', source: 'input',
    basis: '高い目標を持つ意欲。映像からは測れない' },
  { key: 'shori', group: '競技意欲', label: '勝利意欲', source: 'input',
    basis: '勝ちへのこだわり。映像からは測れない' },
  { key: 'control', group: '精神の安定・集中', label: '自己コントロール力', source: 'input',
    basis: '感情を抑える力。映像からは測れない' },
  { key: 'relax', group: '精神の安定・集中', label: 'リラックス力', source: 'input',
    basis: '緊張をほぐす力。映像からは測れない' },
  { key: 'shuchu', group: '精神の安定・集中', label: '集中力', source: 'estimated',
    basis: '試合を通じて構えが崩れなかったか（姿勢の安定度の持続）' },
  { key: 'jishin', group: '自信', label: '自信', source: 'input',
    basis: '自分を信じる力。映像からは測れない' },
  { key: 'ketsudan', group: '自信', label: '決断力', source: 'estimated',
    basis: '迷わず打ち切れたか（打突の鋭さ・気迫の指標）' },
  { key: 'yosoku', group: '作戦能力', label: '予測力', source: 'estimated',
    basis: '相手の打ち始めを捉えられた割合（出頭の割合）' },
  { key: 'handan', group: '作戦能力', label: '判断力', source: 'estimated',
    basis: '打突が好機に当たっていた割合' },
  { key: 'kyocho', group: '協調性', label: '協調性', source: 'input',
    basis: '個人の試合映像には写らない。団体戦でも映像からは測れない' },
];

/**
 * メンタルの12要素を出す。
 *
 * input には、本人か指導者に答えていただいた点数（0〜100）を渡す。
 * 渡されなかった項目は score=null（判定不能）になる。
 * 映像から出す4項目も「推定」であり、断定した評価ではない。
 */
export function computeMental12(
  named: Record<string, number>,
  match: MatchAnalysis,
  input?: Record<string, number>,
): Mental12Item[] {
  const g = (k: string) => (Number.isFinite(named[k]) ? named[k] : null);
  const total = match.chances.debana + match.chances.itsuki + match.chances.uke
    + match.chances.ato + match.chances.sagari;
  // 好機を捉えられた割合。相手が写っていないと出せない
  const chanceRate = match.hasOpponent && match.strikes.length > 0
    ? Math.round(total / match.strikes.length * 100) : null;
  const debanaRate = match.hasOpponent && total > 0
    ? Math.round(match.chances.debana / total * 100) : null;

  const fromVideo: Record<string, number | null> = {
    shuchu: g('集中の持続'),
    ketsudan: g('気迫・決断力'),
    yosoku: debanaRate,
    handan: chanceRate,
  };

  return MENTAL12_DEF.map((d) => {
    const given = input && Number.isFinite(input[d.key]) ? input[d.key] : null;
    if (given != null) {
      return { ...d, source: 'input' as const, score: given, basis: '本人・指導者の入力' };
    }
    if (d.source === 'estimated') {
      const v = fromVideo[d.key];
      return { ...d, score: v == null ? null : Math.round(v),
               basis: v == null ? d.basis + '（この動画では出せなかった）' : d.basis };
    }
    return { ...d, score: null };
  });
}

/** 因子ごとのまとめ。答えのある項目だけで平均する。 */
export interface Mental12FactorScore {
  factor: Mental12Factor;
  score: number | null;      // null = この因子は1つも答えが無い
  answered: number;          // 点が出せた項目数
  total: number;             // その因子の項目数
  items: Mental12Item[];
}

/**
 * 12項目を DIPCA.3 の5因子にまとめる。
 *
 * 答えの無い項目は平均に入れない。入れると「低い」のか「答えていない」のかが
 * 混ざってしまい、指導者が誤って読む。何項目から出した平均かも一緒に返す。
 */
export function groupMental12(items: Mental12Item[]): Mental12FactorScore[] {
  return MENTAL12_FACTORS.map((factor) => {
    const own = items.filter((i) => i.group === factor);
    const got = own.filter((i) => i.score != null).map((i) => i.score as number);
    return {
      factor,
      score: got.length ? Math.round(got.reduce((a, b) => a + b, 0) / got.length) : null,
      answered: got.length,
      total: own.length,
      items: own,
    };
  });
}

/** 12項目の総合。答えのある項目だけの平均（DIPCA.3 でいう総合得点にあたる）。 */
export function totalMental12(items: Mental12Item[]): { score: number | null; answered: number } {
  const got = items.filter((i) => i.score != null).map((i) => i.score as number);
  return {
    score: got.length ? Math.round(got.reduce((a, b) => a + b, 0) / got.length) : null,
    answered: got.length,
  };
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

/**
 * 腰が1コマ（0.1秒）で動いてよい上限。胴体の長さに対する比。
 *
 * 1.5倍は秒速約8mにあたる。剣道の踏み込みでも腰（重心）が秒速5mを超えることは
 * なく、これを超えたコマは追跡が別人に乗り換えたと判断できる。
 *
 * 実測（6本・12667コマ）では、この量の分布が完全に2つに割れていた:
 *   中央 0.06倍（人の動き） / 上位10% 3.33倍以上（乗り換え）
 * 境を 1.0〜2.0 のどこに置いても該当コマ数は 15.6%〜12.9% としか動かないので、
 * この値の選び方は結果を左右しない。
 */
const MAX_HIP_MOVE_BODY = 1.5;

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
  // 追跡が別人に乗り換えたコマ。人体にあり得ない速さで腰が動いたことで分かる。
  // ここを見分けないと、乗り換えの瞬間に拳が飛ぶのを「打突」と数えてしまう
  // （実測: 検出した打突の41〜82%が、このコマと重なっていた）。
  const jumped: boolean[] = [];
  let cW = 0.5, cHx = 0.5, cN = 0.3, cSh = 0.4, cHy = 0.6, cSc = 0.15, seen = false;
  let prevHip: { x: number; y: number } | null = null;
  let prevIdx = -2;
  for (let fi = 0; fi < frames.length; fi++) {
    const fr = frames[fi];
    const p = poseAt(fr, idx);
    let jump = false;
    if (p) {
      seen = true;
      if (vis(p.left_wrist) && vis(p.right_wrist)) cW = (p.left_wrist.y + p.right_wrist.y) / 2;
      else if (vis(p.left_wrist)) cW = p.left_wrist.y;
      else if (vis(p.right_wrist)) cW = p.right_wrist.y;
      const hipMid = mid(p.left_hip, p.right_hip);
      if (hipMid) {
        // 1コマ前も骨格が取れていたときだけ比べる。間が空いていれば
        // 大きく動いて当たり前なので、飛んだとは言えない。
        if (prevHip && prevIdx === fi - 1) {
          const moved = Math.hypot(hipMid.x - prevHip.x, hipMid.y - prevHip.y);
          if (moved / (cSc > 0.01 ? cSc : 0.15) > MAX_HIP_MOVE_BODY) jump = true;
        }
        prevHip = hipMid; prevIdx = fi;
        cHx = hipMid.x; cHy = hipMid.y;
      }
      if (vis(p.nose)) cN = p.nose.y;
      const shMid = mid(p.left_shoulder, p.right_shoulder);
      if (shMid) cSh = shMid.y;
      if (shMid && hipMid) {
        const torso = Math.abs(hipMid.y - shMid.y);
        if (torso > 0.01) cSc = torso;   // 極端に小さい値は誤検出なので前の値を保つ
      }
    }
    wristY.push(cW); hipX.push(cHx); noseY.push(cN); shoulderY.push(cSh); hipY.push(cHy);
    scale.push(cSc); jumped.push(jump);
  }
  return { wristY, hipX, noseY, shoulderY, hipY, scale, jumped, seen };
}

/**
 * 打突判定のしきい値。長さは「胴体の長さ（肩〜腰）」に対する比で持つ。
 * 画面上の絶対値で引くと、選手が小さく写る試合映像で打突を全て取りこぼす。
 *
 * 1つの物にまとめてあるのは、人が付けた正解と突き合わせて総当たりで調整する
 * ため（frontend/scripts/tune_strikes.mjs）。既定値はアプリが使う値そのもので、
 * 調整で確かめた値以外に書き換えないこと。
 */
export const STRIKE_TUNING = {
  velocity: 0.12,     // 1フレームあたりの拳の落下量（胴体長比）
  raise: 0.25,        // 打つ直前の振りかぶり量（胴体長比）
  minSepSec: 0.45,    // 打突と打突の最小間隔（秒）。連打の誤検出を防ぐ
  // 打突が成立しうる相手との距離の上限（胴体長に対する比）。
  // 竹刀は身長のおよそ0.7倍、胴体長（肩〜腰）に対しては約3倍。二人が向かい合って
  // 竹刀が届くのは、互いの体の中心が胴体長の6倍程度までのとき。余裕を見て 7 とする。
  // これより離れていれば、どんな動きも相手への打突ではない。
  rangeBody: 7.0,
  // 相手の状態（好機の判定）も同じく胴体長比で見る。
  oppStill: 0.05,     // これ未満の移動量なら「居ついた（動いていない）」
  oppRetreat: 0.13,   // これを超えて退がったら「下がったところ」
};

/**
 * 打突を数えてはいけない場面か。バックエンド（scene_cuts.py）がコマに付ける印を見る。
 * 切り替え（cut）は前後0.5秒（選手の位置が飛ぶので、その前後の拳の動きは当てにならない）、
 * 暗転（dark）・スロー再生（slow）はそのコマ。印の無い古い分析は今までどおり。
 */
function badSceneNear(frames: Frame[], i: number, fps: number): boolean {
  const f = frames[i] as any;
  if (f?.dark || f?.slow) return true;
  const w = Math.max(1, Math.round(fps * 0.5));
  for (let j = Math.max(0, i - w); j <= Math.min(frames.length - 1, i + w); j++) {
    if ((frames[j] as any)?.cut) return true;
  }
  return false;
}

/** 前後2コマ（±0.2秒）に、追跡の乗り換えがあったか。 */
function jumpedNear(jumped: boolean[], i: number, half = 2): boolean {
  for (let j = Math.max(0, i - half); j <= Math.min(jumped.length - 1, i + half); j++) {
    if (jumped[j]) return true;
  }
  return false;
}

/**
 * その瞬間、相手が打てる距離にいるか。
 *
 * 相手がそのコマで実際に写っている（または、前後に写っていて間をつなげる）ことを必須にする。buildSignals は骨格が
 * 取れないコマで直前の値を持ち越すため、それだけを見ると「相手が画面外なのに
 * すぐ近くにいる」と誤判定する（入場中の腕の動きが打突として残っていた原因）。
 */
function withinStrikingRange(
  frames: Frame[],
  s: ReturnType<typeof buildSignals>,
  opp: ReturnType<typeof buildSignals>,
  i: number,
  playerIdx: number,
  oppPos: PositionTrack | null = null,
): boolean {
  const me = poseAt(frames[i], playerIdx);
  const other = poseAt(frames[i], 1 - playerIdx);
  if (!me) return false;
  const sc = s.scale[i] > 0.01 ? s.scale[i] : 0.15;
  if (!other) {
    // 相手の骨格が無いコマ。前にも後ろにも相手が写っていて、その間をつなげるときだけ、つないだ位置で見る
    // （positionEstimate.ts。正解の枠と比べて、距離の判定は25件すべて一致）。片側だけのときは今までどおり数えない。
    const e = oppPos?.estimated[i] ? oppPos.pos[i] : null;
    if (!e) return false;
    return Math.hypot(e.x - s.hipX[i], e.y - s.hipY[i]) / sc <= STRIKE_TUNING.rangeBody;
  }
  const dx = Math.abs(opp.hipX[i] - s.hipX[i]);
  const dy = Math.abs(opp.hipY[i] - s.hipY[i]);
  return Math.hypot(dx, dy) / sc <= STRIKE_TUNING.rangeBody;
}

// 下向き拳速度のピークを、最小間隔・しきい値つきで打突として検出する。
// 速度も振りかぶり量も胴体長で正規化するので、寄りの映像でも引きの映像でも同じ基準になる。
function detectStrikePeaks(wristY: number[], scale: number[], fps: number): number[] {
  const n = wristY.length;
  if (n < 3) return [];
  const sc = (i: number) => (scale[i] > 0.01 ? scale[i] : 0.15);
  const dv: number[] = [0];
  // 正=拳が下がる（打ち下ろし）。胴体長で割って「体格に対する落下量」にする。
  for (let i = 1; i < n; i++) dv.push((wristY[i] - wristY[i - 1]) / sc(i));
  const minSep = Math.max(3, Math.round(fps * STRIKE_TUNING.minSepSec));   // 打突間の最小間隔（連打の誤検出防止）
  const half = 2;
  const peaks: number[] = [];
  for (let i = half; i < n - half; i++) {
    if (dv[i] < STRIKE_TUNING.velocity) continue;
    let isMax = true;
    for (let j = i - half; j <= i + half; j++) if (dv[j] > dv[i]) { isMax = false; break; }
    if (!isMax) continue;
    // 直前に「振りかぶり（拳が上がった＝yが小さくなった）」があるか
    const preLo = Math.min(...wristY.slice(Math.max(0, i - Math.round(fps * 0.8)), i + 1));
    const raised = (wristY[i] - preLo) / sc(i) > STRIKE_TUNING.raise;
    if (!raised) continue;
    if (peaks.length && i - peaks[peaks.length - 1] < minSep) {
      if (dv[i] > dv[peaks[peaks.length - 1]]) peaks[peaks.length - 1] = i; // 近接時は強い方
      continue;
    }
    peaks.push(i);
  }
  return peaks;
}

/**
 * extraFrames: 骨格の動きとは別の手がかり（音の立ち上がりなど）で見つけた打突のコマ。
 * 渡すと、骨格で見つけた打突に加える（近いものは1つにまとめる）。距離・乗り換えの確認は同じように通す。
 * onlyExtra=true なら、骨格だけで見つけた打突は出さない（音で確かめたものだけにする）。
 */
export function analyzeMatch(frames: Frame[], fps = 10, playerIdx = 0, hints: PartHint[] | null = null,
  extraFrames: number[] | null = null, onlyExtra = false, opts: { soundThr?: number } = {}): MatchAnalysis {
  const s = buildSignals(frames, playerIdx);
  const opp = buildSignals(frames, 1 - playerIdx);
  const hasOpponent = opp.seen;
  const oppPos = estimatePositions(frames, (1 - playerIdx) as 0 | 1, fps || 10);
  const durationSec = frames.length / (fps || 10);

  // 学習した点数（strikeScore.ts）があればそれで選ぶ。距離・乗り換えも点数の中で見ている
  const learned = STRIKE_MODEL.coef.length > 0 && STRIKE_MODEL.threshold <= 1;
  // サーバーが音と骨格で見た打突（strike_sound.py）があれば、それを使う（骨格だけより見つけた数・正しさとも約2倍）
  // 左右なしの打突（snd_ev）があれば、1つの音を1本の打突として、見当の付いた選手の方に入れる。
  // どちらが打ったかは、試合ビューアで人が押して決める（自動では五分五分でしか当たらない）
  const evs = soundEvents(frames, fps, opts.soundThr);
  const soundOf = (idx: number) => (evs ? evs.filter((e) => e.guess === idx).map((e) => e.f) : soundStrikePeaks(frames, idx, fps));
  const sound = soundOf(playerIdx);
  const skPeaks = sound ?? (learned ? scoredStrikePeaks(frames, playerIdx, fps) : detectStrikePeaks(s.wristY, s.scale, fps));
  let peaks = skPeaks;
  if (extraFrames) {
    const sep = Math.max(3, Math.round(fps * STRIKE_TUNING.minSepSec));
    const ex = [...new Set(extraFrames.filter((f) => f >= 0 && f < frames.length))].sort((a, b) => a - b);
    // 音のコマの近く（±0.3秒）に骨格の山があれば、そのコマを使う（振り下ろしの瞬間の方が正確）
    const snapped = ex.map((f) => skPeaks.filter((p) => Math.abs(p - f) <= Math.round(fps * 0.3)).sort((a, b) => Math.abs(a - f) - Math.abs(b - f))[0] ?? f);
    const merged = (onlyExtra ? snapped : [...skPeaks, ...snapped]).sort((a, b) => a - b);
    peaks = merged.filter((f, i) => i === 0 || f - merged[i - 1] >= sep);
  }
  const oppPeaks = !hasOpponent ? [] : soundOf(1 - playerIdx) ?? (learned ? scoredStrikePeaks(frames, 1 - playerIdx, fps) : detectStrikePeaks(opp.wristY, opp.scale, fps));

  // 相手に向かう向き（前進=仕掛け方向）。相手がいればその位置、無ければ画面中央を仮定。
  const facing = (i: number): number => {
    const ox = hasOpponent ? opp.hipX[i] : 0.5;
    return Math.sign(ox - s.hipX[i]) || 1;
  };

  const strikes: Strike[] = [];
  for (const i of peaks) {
    // 相手が打てる距離にいるコマだけを打突とみなす。
    //
    // 剣道では、相手のいない場所に打突は無い。この条件が無かったため、
    // 入場・位置取りで一人で歩いている場面の腕の動きまで打突と数えていた
    // （実測: 目視した6箇所すべてが打突ではなく、相手は画面外か遠方だった。
    //   2分の試合で28〜31本、最短0.5秒間隔という非現実的な数になっていた）。
    // 音で見つけたコマは、骨格のコマとぴったり合うとは限らないので、前後0.2秒まで見る
    const fromExtra = !!extraFrames && !skPeaks.includes(i);
    // 映像の切り替え・暗転・スロー再生（バックエンドが付けた印）の近くは、打突として数えない
    if (badSceneNear(frames, i, fps)) continue;
    if (!(learned && !fromExtra)) {
      const inRange = fromExtra
        ? [0, -1, 1, -2, 2].some((d) => i + d >= 0 && i + d < frames.length && withinStrikingRange(frames, s, opp, i + d, playerIdx, oppPos))
        : withinStrikingRange(frames, s, opp, i, playerIdx, oppPos);
      if (!inRange) continue;

      // 追跡が別人に乗り換えた前後のコマは、拳の動きが本人のものではない。
      // 前後2コマ（±0.2秒）に乗り換えがあれば打突として数えない。
      if (jumpedNear(s.jumped, i)) continue;
    }

    // 部位は、前後0.3秒の竹刀と相手の的から候補ごとに点を付けて決める（strikePart.ts）。
    // 「確定」したときだけ tech に入れる。推定候補・不明は tech=null のまま（数に混ぜない）。
    // 以前あった「拳が腰より低ければ胴」の控えは外した（正解と比べて 1本中0本しか合わなかった）。
    const part = judgePart(frames, fps, playerIdx as 0 | 1, i, { hints });
    const tech: Tech | null = part.status === 'confirmed' && part.top && part.top !== 'tsuki' ? (PART_JP[part.top] as Tech) : null;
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
    // 相手側の追跡が乗り換えていたら、相手の速度は本人のものではないので
    // 好機を決められない。当てずっぽうで「居つき」等と出すより正直な方がよい。
    if (hasOpponent && !jumpedNear(opp.jumped, i)) {
      // 相手の動きも胴体長で正規化する。画面上の絶対値で見ると、小さく写る相手は
      // 常に「動いていない」と判定され、好機がすべて「居つき」に偏ってしまう。
      const oppSc = opp.scale[i] > 0.01 ? opp.scale[i] : 0.15;
      const oppDx = i > 0 ? opp.hipX[i] - opp.hipX[i - 1] : 0;
      const oppVel = Math.abs(oppDx) / oppSc;
      const oppAdvance = (oppDx * -facing(i)) / oppSc;  // 相手が下がる=正
      const oppStartsSoon = oppPeaks.some((op) => op - i >= 0 && op - i <= Math.round(fps * 0.5));
      if (oppJustStruck) chance = 'ato';               // 相手が打った後
      else if (oppStartsSoon) chance = 'debana';       // 相手の出頭（打ち始め）を捉えた
      else if (oppAdvance > STRIKE_TUNING.oppRetreat) chance = 'sagari';  // 相手が下がったところ
      else if (oppVel < STRIKE_TUNING.oppStill) chance = 'itsuki';        // 相手が居ついた（動かない）
      else chance = 'uke';                             // それ以外（受け止め等）※粗い推定
    }
    strikes.push({ t: +(i / (fps || 10)).toFixed(1), frame: i, tech, cat, chance, part });
  }

  // 集計
  const zero: TechCount = { men: 0, kote: 0, do: 0, unknown: 0 };
  const byCategory = { shikake: { ...zero }, oji: { ...zero }, hiki: { ...zero } };
  const bySimple = { men: 0, kote: 0, do: 0, unknown: 0, kotemen: 0 };
  const chances = { debana: 0, itsuki: 0, uke: 0, ato: 0, sagari: 0, unknown: 0 };
  const techKey = (t: Tech | null): keyof TechCount =>
    (t === '面' ? 'men' : t === '小手' ? 'kote' : t === '胴' ? 'do' : 'unknown');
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
  const zanshinAt: number[] = [];   // 残心が取れた打突の時刻（動画のどこかを示すため）
  for (const st of strikes) {
    const a = st.frame + 2;
    const b = Math.min(s.hipX.length - 1, a + zanshinWin);
    let mv = 0;
    for (let j = a + 1; j <= b; j++) mv = Math.max(mv, Math.abs(s.hipX[j] - s.hipX[j - 1]));
    if (b > a && mv < 0.02) { zanshinCount++; zanshinAt.push(+(a / (fps || 10)).toFixed(1)); }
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
  const shikakeCount = byCategory.shikake.men + byCategory.shikake.kote + byCategory.shikake.do + byCategory.shikake.unknown;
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
    zanshinAt,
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
  /**
   * 動画のどこでできたか（秒）。指導者が「その場面」をすぐ再生できるようにする。
   * 好機・技は打突の時刻、決める力は残心が取れた時刻。
   * 中心・間合・心などは動画全体から出す評価なので空にする（特定の瞬間が無い）。
   */
  moments: number[];
}
export interface Checklist {
  items: ChecklistItem[];
  total: number;
  max: number;
  byGroup: Record<ChecklistGroup, { total: number; max: number }>;
}

const PASS = 60; // スコア系のしきい値

/** 技の本数。部位（面/小手/胴）が分からなくても「打った」ことは分かるので数に入れる。 */
const countCat = (c: TechCount) => c.men + c.kote + c.do + c.unknown;

export function computeChecklist(named: Record<string, number>, match: MatchAnalysis): Checklist {
  const elements = computeElements(named, match);
  const abilities = computeAbilities(named);

  // 各項目が「動画のどこでできたか」。指導者がその場面をすぐ再生できるようにする。
  const atChance = (k: string) => match.strikes.filter((x) => x.chance === k).map((x) => x.t);
  const atCat = (k: Cat3) => match.strikes.filter((x) => x.cat === k).map((x) => x.t);
  const allStrikes = match.strikes.map((x) => x.t);

  const items: ChecklistItem[] = [
    // 1. 駆け引きの4ポイント（動画全体から出す評価なので、特定の瞬間は無い）
    { group: 'element', key: 'center', label: '中心', achieved: elements.center.score >= PASS, detail: `${elements.center.score}点`, moments: [] },
    { group: 'element', key: 'distance', label: '間合', achieved: (elements.distance.stabilityScore ?? 0) >= PASS, detail: elements.distance.value != null ? `${elements.distance.zone}・安定度${elements.distance.stabilityScore}` : '相手なしのため参考値', moments: [] },
    { group: 'element', key: 'timing', label: '時間（タイミング）', achieved: elements.timing.score >= PASS, detail: `${elements.timing.score}点`, moments: atChance('debana') },
    { group: 'element', key: 'mental', label: '心・戦略', achieved: elements.mental.score >= PASS, detail: `${elements.mental.score}点`, moments: [] },
    // 2. 剣道の力
    { group: 'power', key: 'miru', label: '観る力', achieved: (abilities.miru ?? 0) >= PASS, detail: `${abilities.miru ?? '-'}点`, moments: [] },
    { group: 'power', key: 'ugokasu', label: '動かす力（攻め）', achieved: abilities.semeru >= PASS, detail: `${abilities.semeru}点`, moments: atCat('shikake') },
    { group: 'power', key: 'utsu', label: '打つ力（打突）', achieved: abilities.utsu >= PASS, detail: `${abilities.utsu}点`, moments: allStrikes },
    { group: 'power', key: 'kimeru', label: '決める力（残心）', achieved: abilities.kimeru >= PASS, detail: `${abilities.kimeru}点`, moments: match.zanshinAt },
    // 3. 打突の好機（試合中に1回でも捉えられていれば1点）
    { group: 'chance', key: 'debana', label: '出頭', achieved: match.chances.debana > 0, detail: `${match.chances.debana}回`, moments: atChance('debana') },
    { group: 'chance', key: 'itsuki', label: '居付いたところ', achieved: match.chances.itsuki > 0, detail: `${match.chances.itsuki}回`, moments: atChance('itsuki') },
    { group: 'chance', key: 'uke', label: '受けたところ', achieved: match.chances.uke > 0, detail: `${match.chances.uke}回`, moments: atChance('uke') },
    { group: 'chance', key: 'ato', label: '打った後', achieved: match.chances.ato > 0, detail: `${match.chances.ato}回`, moments: atChance('ato') },
    { group: 'chance', key: 'sagari', label: '下がったところ', achieved: match.chances.sagari > 0, detail: `${match.chances.sagari}回`, moments: atChance('sagari') },
    // 4. 技の種類（試合中に1回でも出ていれば1点）
    { group: 'technique', key: 'shikake', label: '仕掛け技', achieved: countCat(match.byCategory.shikake) > 0, detail: `${countCat(match.byCategory.shikake)}本`, moments: atCat('shikake') },
    { group: 'technique', key: 'oji', label: '応じ技', achieved: countCat(match.byCategory.oji) > 0, detail: `${countCat(match.byCategory.oji)}本`, moments: atCat('oji') },
    { group: 'technique', key: 'hiki', label: '引き技', achieved: countCat(match.byCategory.hiki) > 0, detail: `${countCat(match.byCategory.hiki)}本`, moments: atCat('hiki') },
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
