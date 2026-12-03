// 打突の部位（面・小手・胴・突き）を、候補ごとの点数で判定する。
//
// 考え方（「打った部位」と「有効打突かどうか」は別。ここは部位だけ）:
//   1. 相手の骨格から、コマごとに動く的（面・小手・胴・突き垂れ）を作る
//   2. 打突の前後0.3秒の全コマで、竹刀の物打ち（先から3割）と的の近さ・近づく向きを見る
//   3. 候補ごとに 0〜1 の点を付け、1位と2位の差が十分なら「確定」、足りなければ「推定候補」、
//      手がかりが無ければ「部位不明」とし、その理由を必ず返す
//
// 【実測で分かっている限界 — 2026-11-24】
//   - 骨格だけ（手首の高さ・伸び）では部位は当たらない（知らない動画で44〜59%。いつも面と答えると63%）。
//     だから骨格だけでは候補も出さない。根拠の無い分類はしない。
//   - 竹刀の先は本番では取れていない（検出の正しさが足りず止めてある）。そのため今は
//     ほぼすべてが「部位不明・理由: 竹刀の先が取れていない」になる。これは正しい動作。
//   - サーバーが画像から読んだ部位（hint）が渡されたときは、それを根拠として使う。
import type { Frame, Pose } from './types';

export type Part = 'men' | 'kote' | 'do' | 'tsuki';
export const PARTS: Part[] = ['men', 'kote', 'do', 'tsuki'];
export const PART_JP: Record<Part, string> = { men: '面', kote: '小手', do: '胴', tsuki: '突き' };

export type PartStatus = 'confirmed' | 'estimated' | 'unknown';
export type UnknownReason =
  | 'shinai_off'       // 動画全体で竹刀の情報が無い（サーバーで竹刀を見つける機能が止めてある）
  | 'no_shinai'        // 竹刀の先が1コマも取れていない
  | 'few_shinai'       // 取れたコマが少なすぎる
  | 'no_defender'      // 相手の骨格が無い
  | 'defender_parts'   // 相手の頭・肩・腰が取れていない（的を作れない）
  | 'far'              // 竹刀がどの的からも遠い
  | 'ambiguous'        // 候補の差が小さい
  | 'tracking_jump';   // 追跡が別人に乗り換えた前後

export const REASON_JP: Record<UnknownReason, string> = {
  shinai_off: '竹刀を見つける機能が、いまは止めてある（まだ精度が低く、まちがった竹刀を描かないため）。この動画では竹刀の情報が1コマも無い',
  no_shinai: '竹刀の先が取れていない',
  few_shinai: '竹刀の先が取れたコマが少ない',
  no_defender: '相手の骨格が取れていない',
  defender_parts: '相手の頭・肩・腰が取れず、的を作れない',
  far: '竹刀がどの部位からも遠い',
  ambiguous: '候補の差が小さく決められない',
  tracking_jump: '追跡が別の人に乗り換えた前後',
};

export interface Pt { x: number; y: number }
/** 的。円（中心と半径）で持つ。座標は画面の 0〜1 */
export interface Zone { part: Part; label: string; c: Pt; r: number }
export interface PartJudgement {
  status: PartStatus;
  top: Part | null;               // 最有力（確定 or 推定候補）。不明なら null
  second: Part | null;
  scores: Record<Part, number>;   // 候補ごとの点（0〜1）
  attacker: 0 | 1;
  defender: 0 | 1;
  t: number;                      // 打突の時刻（秒）
  contactT: number | null;        // 竹刀が的にいちばん近づいた時刻
  contact: Pt | null;             // そのときの物打ちの位置（推定の接触位置）
  evidence: string[];             // 判定の根拠（人が読む文）
  shinaiConfidence: number;       // 前後0.3秒で竹刀の先が取れたコマの割合
  zoneConfidence: number;         // 前後0.3秒で相手の的を作れたコマの割合
  unknownReason: UnknownReason | null;
  unknownReasonText: string | null;
  source: 'shinai' | 'image' | 'none';
}

/** サーバーが画像から読んだ部位（あれば使う） */
export interface PartHint { t: number; player: 0 | 1; scores: Partial<Record<Part, number>>; note?: string }

export const PART_TUNING = {
  windowSec: 0.3,      // 打突候補の前後に見る時間
  near: 0.45,          // 的までの距離がこの値（相手の肩〜腰の何倍か）で点が約0.37になる
  confirmTop: 0.6,     // 確定に要る1位の点
  confirmMargin: 0.25, // 確定に要る1位と2位の差
  estimateTop: 0.35,   // 推定候補として出す1位の点
  minTipFrames: 2,     // 竹刀の先が取れたコマがこれ未満なら判定しない
};

const vis = (p: any) => !!p && typeof p.x === 'number' && (p.visibility == null || p.visibility > 0.3);
const mid = (a: any, b: any): Pt | null => (vis(a) && vis(b) ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null);
const poseOf = (f: Frame | undefined, i: number): Pose | null => ((f as any)?.poses?.[i]) || null;

/**
 * 相手の骨格から、そのコマの的を作る。作れなければ null。
 * aspect は 画面の高さ÷幅。x と y を同じ物差しにするために使う（既定 9/16）。
 */
export function targetZones(def: Pose | null, attackerX: number | null): Zone[] | null {
  if (!def) return null;
  const sh = mid(def.left_shoulder, def.right_shoulder), hip = mid(def.left_hip, def.right_hip);
  if (!sh || !hip) return null;
  const T = Math.hypot(sh.x - hip.x, sh.y - hip.y);
  if (T < 0.01) return null;
  // 頭: 鼻が取れていればそこから、無ければ肩の上
  const nose: Pt = vis(def.nose) ? { x: def.nose.x, y: def.nose.y } : { x: sh.x, y: sh.y - 0.45 * T };
  const z: Zone[] = [];
  z.push({ part: 'men', label: '面（上）', c: { x: nose.x, y: nose.y - 0.3 * T }, r: 0.28 * T });
  const hw = Math.abs((def.left_shoulder?.x ?? sh.x) - (def.right_shoulder?.x ?? sh.x)) / 2 || 0.2 * T;
  z.push({ part: 'men', label: '左面', c: { x: nose.x - Math.max(hw * 0.6, 0.15 * T), y: nose.y - 0.15 * T }, r: 0.22 * T });
  z.push({ part: 'men', label: '右面', c: { x: nose.x + Math.max(hw * 0.6, 0.15 * T), y: nose.y - 0.15 * T }, r: 0.22 * T });
  // 小手: 手首から前腕の途中まで
  for (const [w, e, label] of [[def.right_wrist, def.right_elbow, '右小手'], [def.left_wrist, def.left_elbow, '左小手']] as const) {
    if (!vis(w)) continue;
    const c = vis(e) ? { x: w.x * 0.75 + e.x * 0.25, y: w.y * 0.75 + e.y * 0.25 } : { x: w.x, y: w.y };
    z.push({ part: 'kote', label, c, r: 0.2 * T });
  }
  // 胴: 肩と腰の間の下寄り。左右の脇
  const dy = sh.y * 0.35 + hip.y * 0.65, dx = sh.x * 0.35 + hip.x * 0.65;
  const side = Math.max(hw, 0.2 * T);
  z.push({ part: 'do', label: '右胴', c: { x: dx - side, y: dy }, r: 0.3 * T });
  z.push({ part: 'do', label: '左胴', c: { x: dx + side, y: dy }, r: 0.3 * T });
  // 突き垂れ: のど元（鼻と肩の間）。打つ人の側に少し寄せる
  const toward = attackerX == null ? 0 : Math.sign(attackerX - sh.x) * 0.1 * T;
  z.push({ part: 'tsuki', label: '突き垂れ', c: { x: sh.x + toward, y: nose.y * 0.4 + sh.y * 0.6 }, r: 0.14 * T });
  return z;
}

function shinaiOf(f: Frame | undefined, i: number): { tip: Pt; grip: Pt | null } | null {
  const s = (f as any)?.shinai?.[i];
  if (!s?.tip || typeof s.tip.x !== 'number') return null;
  return { tip: s.tip, grip: s.grip && typeof s.grip.x === 'number' ? s.grip : null };
}

const ASPECT = 9 / 16;
/** 点と線分の距離（y を x の物差しに直してから） */
function segDist(p: Pt, a: Pt, b: Pt): { d: number; at: Pt } {
  const ax = a.x, ay = a.y * ASPECT, bx = b.x, by = b.y * ASPECT, px = p.x, py = p.y * ASPECT;
  const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy || 1e-9;
  const u = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / L2));
  const qx = ax + u * vx, qy = ay + u * vy;
  return { d: Math.hypot(px - qx, py - qy), at: { x: qx, y: qy / ASPECT } };
}

const zero = (): Record<Part, number> => ({ men: 0, kote: 0, do: 0, tsuki: 0 });

function unknown(base: Omit<PartJudgement, 'status' | 'top' | 'second' | 'unknownReason' | 'unknownReasonText'>, reason: UnknownReason, extra = ''): PartJudgement {
  return { ...base, status: 'unknown', top: null, second: null, unknownReason: reason, unknownReasonText: REASON_JP[reason] + extra };
}

function decide(base: Omit<PartJudgement, 'status' | 'top' | 'second' | 'unknownReason' | 'unknownReasonText'>): PartJudgement {
  const order = [...PARTS].sort((a, b) => base.scores[b] - base.scores[a]);
  const [a, b] = order; const sa = base.scores[a], sb = base.scores[b];
  if (sa < PART_TUNING.estimateTop) return unknown(base, 'far');
  const second = sb > 0.05 ? b : null;
  if (sa >= PART_TUNING.confirmTop && sa - sb >= PART_TUNING.confirmMargin) {
    return { ...base, status: 'confirmed', top: a, second, unknownReason: null, unknownReasonText: null };
  }
  // 証拠が足りない: 推定候補として出す（確定とは区別する）。理由も残す
  const why: UnknownReason = sa - sb < PART_TUNING.confirmMargin ? 'ambiguous' : 'far';
  return { ...base, status: 'estimated', top: a, second, unknownReason: why, unknownReasonText: REASON_JP[why] };
}

const anyShinai = new WeakMap<Frame[], boolean>();
/** 動画のどこかに竹刀の情報があるか（無ければ、竹刀を見つける処理そのものが動いていない） */
function hasAnyShinai(frames: Frame[]): boolean {
  let v = anyShinai.get(frames);
  if (v === undefined) {
    v = frames.some((fr) => !!shinaiOf(fr, 0) || !!shinaiOf(fr, 1));
    anyShinai.set(frames, v);
  }
  return v;
}

/**
 * 打突1本の部位を判定する。frame は打突候補のコマ。
 * jumped: 追跡が乗り換えた前後なら true（判定しない）。
 */
export function judgePart(
  frames: Frame[], fps: number, attacker: 0 | 1, frame: number,
  opts: { hints?: PartHint[] | null; jumped?: boolean } = {},
): PartJudgement {
  const f = fps || 10, half = Math.max(1, Math.round(f * PART_TUNING.windowSec));
  const defender = (1 - attacker) as 0 | 1;
  const t = +(frame / f).toFixed(2);
  const lo = Math.max(0, frame - half), hi = Math.min(frames.length - 1, frame + half);
  const n = hi - lo + 1;
  let tipN = 0, zoneN = 0, defN = 0;
  const scores = zero();
  const bestD: Record<Part, number> = { men: Infinity, kote: Infinity, do: Infinity, tsuki: Infinity };
  const bestLabel: Partial<Record<Part, string>> = {};
  let contact: Pt | null = null, contactT: number | null = null, contactD = Infinity;
  let prevTip: Pt | null = null;
  for (let i = lo; i <= hi; i++) {
    const def = poseOf(frames[i], defender), me = poseOf(frames[i], attacker);
    if (def) defN++;
    const meHip = me ? mid(me.left_hip, me.right_hip) : null;
    const zones = targetZones(def, meHip ? meHip.x : null);
    if (zones) zoneN++;
    const s = shinaiOf(frames[i], attacker);
    if (!s) { prevTip = null; continue; }
    tipN++;
    if (zones) {
      const sh = mid(def!.left_shoulder, def!.right_shoulder)!, hip = mid(def!.left_hip, def!.right_hip)!;
      const T = Math.hypot(sh.x - hip.x, (sh.y - hip.y) * ASPECT) || 0.05;
      // 物打ち＝先から3割。手元が無ければ先の1点で見る
      const g = s.grip ?? s.tip;
      const a: Pt = { x: s.tip.x * 0.7 + g.x * 0.3, y: s.tip.y * 0.7 + g.y * 0.3 };
      for (const z of zones) {
        const { d, at } = segDist(z.c, a, s.tip);
        // 的の半径の内側は距離0。外は、相手の体の大きさで割る
        let dn = Math.max(0, d - z.r * ASPECT) / T;
        // 近づく向き: 前のコマより的から遠ざかっていれば、当たった後の戻り。少し割り引く
        if (prevTip) {
          const before = Math.hypot(prevTip.x - z.c.x, (prevTip.y - z.c.y) * ASPECT);
          const now = Math.hypot(s.tip.x - z.c.x, (s.tip.y - z.c.y) * ASPECT);
          if (now > before + 0.3 * T) dn += 0.15;
        }
        // 突きは、竹刀がほぼ水平に相手へ向かうときだけ（斜めに振り下ろす打ちと分ける）
        if (z.part === 'tsuki') {
          const slope = Math.abs((s.tip.y - g.y) * ASPECT) / (Math.abs(s.tip.x - g.x) || 1e-6);
          if (!s.grip || slope > 0.35) continue;
        }
        if (dn < bestD[z.part]) { bestD[z.part] = dn; bestLabel[z.part] = z.label; }
        if (dn < contactD) { contactD = dn; contact = at; contactT = +(i / f).toFixed(2); }
      }
    }
    prevTip = s.tip;
  }
  for (const p of PARTS) scores[p] = Number.isFinite(bestD[p]) ? +Math.exp(-((bestD[p] / PART_TUNING.near) ** 2)).toFixed(3) : 0;

  const evidence: string[] = [];
  const base = {
    scores, attacker, defender, t, contactT, contact, evidence,
    shinaiConfidence: +(tipN / n).toFixed(2), zoneConfidence: +(zoneN / n).toFixed(2),
    source: 'none' as PartJudgement['source'],
  };
  evidence.push(`前後${PART_TUNING.windowSec}秒の${n}コマを調べた（竹刀の先 ${tipN}コマ・相手の的 ${zoneN}コマ）`);

  if (opts.jumped) return unknown(base, 'tracking_jump');

  // サーバーが画像から読んだ部位があれば、それを根拠にする
  const hint = (opts.hints || []).filter((h) => h.player === attacker && Math.abs(h.t - t) <= 0.45)
    .sort((x, y) => Math.abs(x.t - t) - Math.abs(y.t - t))[0];
  if (hint) {
    const sc = zero();
    for (const p of PARTS) sc[p] = Math.max(0, Math.min(1, Number(hint.scores[p]) || 0));
    evidence.push(`画像から読んだ部位の点を使った${hint.note ? `（${hint.note}）` : ''}`);
    return decide({ ...base, scores: sc, source: 'image' });
  }

  if (tipN === 0) return unknown(base, hasAnyShinai(frames) ? 'no_shinai' : 'shinai_off');
  if (defN === 0) return unknown(base, 'no_defender');
  if (zoneN === 0) return unknown(base, 'defender_parts');
  if (tipN < PART_TUNING.minTipFrames) return unknown(base, 'few_shinai', `（${tipN}コマ）`);
  for (const p of PARTS) if (bestLabel[p] && scores[p] > 0.05) evidence.push(`${bestLabel[p]}まで 相手の胴体の${bestD[p].toFixed(2)}倍 → ${PART_JP[p]} ${scores[p].toFixed(2)}`);
  return decide({ ...base, source: 'shinai' });
}
