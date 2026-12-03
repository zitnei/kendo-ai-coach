// 八段の先生の打突と、自分の打突を1本ずつ比べる。
//
// 1本の打突（打った瞬間＝0）の前1.0秒〜後0.8秒を、10コマ/秒で19点の「形の流れ」にする。
// 形の流れは体の大きさに依存しない量だけ（胴の長さで割る・角度）にしてあるので、子どもと大人も比べられる。
// お手本（先生の型）は、先生の打突をたくさん集めた平均とばらつき。自分の打突がばらつきの外に出た所を「ずれ」とする。
//
// 【限界】カメラの向き（正面・横）で2Dの形は変わる。足幅・前後の動きはとくに向きの影響が大きい。
// そのため、カメラの向きで変わりにくい量（腕の高さ・肘の角度・体の傾き）を重く見る。
import type { Frame, Pose } from './types';
import { analyzeMatch, type Tech } from './matchAnalysis';

export const FPS = 10;
export const PRE = 10, POST = 8;                       // 打つ前1.0秒・後0.8秒
export const LEN = PRE + POST + 1;
export const FORM_KEYS = ['wristUp', 'elbow', 'lean', 'hipH', 'stance', 'advance'] as const;
export type FormKey = typeof FORM_KEYS[number];
export type Form = (number | null)[][];                // [19][6]

// 区切り（打った瞬間からのコマ）
export const PHASES = {
  kamae: [-PRE, -6], furikaburi: [-5, -1], datotsu: [0, 1], zanshin: [3, POST],
} as const;
export type Phase = keyof typeof PHASES;
export const PHASE_JP: Record<Phase, string> = { kamae: '構え', furikaburi: '振りかぶり', datotsu: '打つ瞬間', zanshin: '打った後（残心）' };

// ばらつきの下限（先生の打突が少なくても、細かすぎる差を「ずれ」にしない）
const FLOOR: Record<FormKey, number> = { wristUp: 0.15, elbow: 8, lean: 4, hipH: 0.1, stance: 0.12, advance: 0.12 };
// 重み（カメラの向きで変わりにくいものを重く）
const WEIGHT: Record<FormKey, number> = { wristUp: 1, elbow: 1, lean: 1, hipH: 0.7, stance: 0.5, advance: 0.5 };

const vis = (p: any) => !!p && typeof p.x === 'number' && (p.visibility == null || p.visibility > 0.3);
const mid = (a: any, b: any) => (vis(a) && vis(b) ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : vis(a) ? a : vis(b) ? b : null);
function angleAt(a: any, b: any, c: any): number | null {
  if (!vis(a) || !vis(b) || !vis(c)) return null;
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const m1 = Math.hypot(v1x, v1y), m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-6 || m2 < 1e-6) return null;
  return Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)))) * 180 / Math.PI;
}
function poseAt(f: Frame | undefined, r: number): Pose | null {
  const p = (f as any)?.poses?.[r];
  return p || null;
}
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);

/** 1本の打突の形の流れ。facing は相手の方向（+1 右, -1 左） */
export function strikeForm(frames: Frame[], r: number, at: number): Form | null {
  const hipXs: (number | null)[] = [];
  const rows: (number | null)[][] = [];
  let facing = 0;
  const opp = poseAt(frames[at], 1 - r), me = poseAt(frames[at], r);
  const myHip = me ? mid(me.left_hip, me.right_hip) : null;
  const oppHip = opp ? mid(opp.left_hip, opp.right_hip) : null;
  if (myHip && oppHip) facing = Math.sign(oppHip.x - myHip.x);
  for (let k = -PRE; k <= POST; k++) {
    const p = poseAt(frames[at + k], r);
    const sh = p && mid(p.left_shoulder, p.right_shoulder), hip = p && mid(p.left_hip, p.right_hip);
    const sc = sh && hip ? Math.hypot(sh.x - hip.x, sh.y - hip.y) : 0;
    if (!p || !sh || !hip || sc < 1e-3) { rows.push(FORM_KEYS.map(() => null)); hipXs.push(null); continue; }
    const wr = mid(p.left_wrist, p.right_wrist);
    const el = [angleAt(p.left_shoulder, p.left_elbow, p.left_wrist), angleAt(p.right_shoulder, p.right_elbow, p.right_wrist)].filter((v): v is number => v != null);
    const la = p.left_ankle, ra = p.right_ankle;
    const ank = mid(la, ra);
    rows.push([
      wr ? (sh.y - wr.y) / sc : null,
      el.length ? mean(el) : null,
      Math.atan2(sh.x - hip.x, hip.y - sh.y) * 180 / Math.PI,   // 右に傾くと＋（あとで相手の方向にそろえる）
      ank ? (ank.y - hip.y) / sc : null,
      vis(la) && vis(ra) ? Math.abs(la.x - ra.x) / sc : null,
      null,
    ]);
    hipXs.push(hip.x / sc);
  }
  // 相手がいなければ、打突で前に出た向きを相手の方向とみなす
  if (!facing) {
    const a = hipXs[0], b = hipXs[PRE + 2];
    facing = a != null && b != null ? Math.sign(b - a) || 1 : 1;
  }
  const x0 = hipXs.find((v) => v != null);
  rows.forEach((row, i) => {
    if (row[2] != null) row[2] = (row[2] as number) * facing;          // ＋＝相手の方へ前傾
    row[5] = hipXs[i] != null && x0 != null ? ((hipXs[i] as number) - x0) * facing : null;   // 前に出た量
  });
  const seen = rows.filter((row) => row[0] != null && row[2] != null).length;
  return seen >= LEN * 0.6 ? rows : null;
}

export interface FormStats { mean: (number | null)[][]; std: (number | null)[][]; n: number }
export interface MasterTemplate {
  version: 1;
  masters: { name: string; grade: string; strikes: number; source: string }[];
  byTech: Partial<Record<Tech | 'all', FormStats>>;
}

/** 打突の形の流れをたくさん集めて、平均とばらつきにする（お手本の型づくり） */
export function formStats(forms: Form[]): FormStats | null {
  if (!forms.length) return null;
  const m: (number | null)[][] = [], s: (number | null)[][] = [];
  for (let i = 0; i < LEN; i++) {
    m.push([]); s.push([]);
    FORM_KEYS.forEach((_, k) => {
      const v = forms.map((f) => f[i][k]).filter((x): x is number => x != null);
      if (v.length < Math.max(2, forms.length * 0.4)) { m[i].push(null); s[i].push(null); return; }
      const mu = mean(v);
      m[i].push(+mu.toFixed(3));
      s[i].push(+Math.sqrt(mean(v.map((x) => (x - mu) ** 2))).toFixed(3));
    });
  }
  return { mean: m, std: s, n: forms.length };
}

/** 動画の中の、その選手の打突すべての形の流れ（技つき） */
export function playerStrikeForms(frames: Frame[], r: number): { t: number; tech: Tech | null; form: Form }[] {
  const ma = analyzeMatch(frames, FPS, r);
  const out: { t: number; tech: Tech | null; form: Form }[] = [];
  for (const s of ma.strikes) {
    const f = strikeForm(frames, r, s.frame);
    if (f) out.push({ t: s.t, tech: s.tech, form: f });
  }
  return out;
}

// ---- 比べる ----

export type IssueKey =
  | 'small_furikaburi' | 'big_furikaburi' | 'bent_arms' | 'lean_forward' | 'lean_back'
  | 'hip_drop' | 'slow_hikitsuke' | 'short_fumikomi' | 'kamae_lean';
// teaching: 合う古文書の教え（lib/kendoTeachings.ts の id）、science: 合うスライド資料（lib/kendoScience.ts の deckSlug と枚目）
export const ISSUE_JP: Record<IssueKey, { title: string; advice: string; teaching: string; science: [string, number] }> = {
  small_furikaburi: { title: '振りかぶりが小さい', advice: '剣先を大きく上げてから打とう。先生は手元が額より高く上がっています。', teaching: 'tachi-no-michi', science: ['datotsu-no-koki', 9] },
  big_furikaburi: { title: '振りかぶりが大きすぎる', advice: '大きく振り上げすぎて打ちが遅れています。先生のように最短で打とう。', teaching: 'ittosai-kiriotoshi', science: ['kamei-hachidan', 10] },
  bent_arms: { title: '打つ瞬間に腕が伸びていない', advice: '打つ瞬間に両腕をしっかり伸ばそう。先生は肘がほぼまっすぐです。', teaching: 'ittosai-kiriotoshi', science: ['datotsu-no-koki', 9] },
  lean_forward: { title: '打つときに前のめりになる', advice: '上半身から突っ込まず、腰から前に出よう。背すじはまっすぐ。', teaching: 'kamae-nashi', science: ['kamei-hachidan', 7] },
  lean_back: { title: '打つときにのけぞる', advice: '体が後ろに残っています。腰を前に送って、体ごと打ち込もう。', teaching: 'kamiizumi-marobashi', science: ['kamei-hachidan', 7] },
  hip_drop: { title: '打つときに腰が落ちる', advice: '膝が曲がって腰が沈んでいます。腰の高さを保ったまま打とう。', teaching: 'ashi-zukai', science: ['datotsu-no-koki', 9] },
  slow_hikitsuke: { title: '打った後の左足の引きつけが遅い', advice: '踏み込んだらすぐ左足を引きつけよう。先生はすぐに足幅が戻ります。', teaching: 'ashi-zukai', science: ['kamei-hachidan', 8] },
  short_fumikomi: { title: '踏み込みが小さい', advice: 'もう半歩、腰から前へ。先生は打つ瞬間に大きく前に出ています。', teaching: 'hyoshi', science: ['kaku-hachidan', 5] },
  kamae_lean: { title: '構えで体が傾いている', advice: '構えのときに背すじをまっすぐに。左右に傾かないように。', teaching: 'kamae-nashi', science: ['kamei-hachidan', 3] },
};

export interface StrikeResult {
  t: number; tech: Tech | null; score: number;
  driftAt: number | null;            // ずれ始めた時刻（打った瞬間からの秒、マイナス＝打つ前）
  driftPhase: Phase | null;
  issues: { key: IssueKey; z: number; phase: Phase; you: number; master: number }[];
}
export interface MasterComparison {
  version: 1;
  master: string;                    // 比べた先生（複数なら「、」でつなぐ）
  techUsed: string;                  // 比べた技（面・小手・胴・すべて）
  strikes: StrikeResult[];
  overall: number | null;            // 先生との近さ（0〜100）
  main: { key: IssueKey; title: string; advice: string; teaching: string; science: [string, number]; count: number } | null;
  others: { key: IssueKey; title: string; count: number }[];
  phaseScores: Record<Phase, number | null>;
}

function zAt(u: Form, st: FormStats, i: number, k: number): number | null {
  const uv = u[i][k], m = st.mean[i][k], s = st.std[i][k];
  if (uv == null || m == null || s == null) return null;
  return (uv - m) / Math.max(s, FLOOR[FORM_KEYS[k]]);
}
function phaseMean(u: Form, st: FormStats, ph: Phase, k: number, which: 'z' | 'you' | 'master'): number | null {
  const [a, b] = PHASES[ph];
  const v: number[] = [];
  for (let o = a; o <= b; o++) {
    const i = o + PRE;
    const x = which === 'z' ? zAt(u, st, i, k) : which === 'you' ? u[i][k] : st.mean[i][k];
    if (x != null) v.push(x);
  }
  return v.length ? mean(v) : null;
}

const K = (key: FormKey) => FORM_KEYS.indexOf(key);

export function compareStrike(u: Form, st: FormStats, t: number, tech: Tech | null): StrikeResult {
  // 1コマごとの、先生からの離れ具合（重みつき平均の |z|）
  const dev: (number | null)[] = [];
  for (let i = 0; i < LEN; i++) {
    let s = 0, w = 0;
    FORM_KEYS.forEach((key, k) => { const z = zAt(u, st, i, k); if (z != null) { s += WEIGHT[key] * Math.min(3, Math.abs(z)); w += WEIGHT[key]; } });
    dev.push(w ? s / w : null);
  }
  const valid = dev.filter((d): d is number => d != null);
  const score = valid.length ? Math.max(0, Math.round(100 - mean(valid) * 30)) : 0;
  let driftAt: number | null = null, driftPhase: Phase | null = null;
  for (let i = 0; i < LEN - 1; i++) {
    if ((dev[i] ?? 0) > 1.4 && (dev[i + 1] ?? 0) > 1.4) {
      const o = i - PRE; driftAt = +(o / FPS).toFixed(1);
      driftPhase = (Object.keys(PHASES) as Phase[]).find((p) => o >= PHASES[p][0] - (p === 'zanshin' ? 1 : 0) && o <= PHASES[p][1]) || null;
      break;
    }
  }
  const issues: StrikeResult['issues'] = [];
  const add = (key: IssueKey, k: number, ph: Phase, z: number | null, cond: boolean) => {
    if (z == null || !cond) return;
    issues.push({ key, z: +z.toFixed(2), phase: ph, you: +(phaseMean(u, st, ph, k, 'you') ?? 0).toFixed(2), master: +(phaseMean(u, st, ph, k, 'master') ?? 0).toFixed(2) });
  };
  const zw = phaseMean(u, st, 'furikaburi', K('wristUp'), 'z');
  add('small_furikaburi', K('wristUp'), 'furikaburi', zw, (zw ?? 0) < -1.2);
  add('big_furikaburi', K('wristUp'), 'furikaburi', zw, (zw ?? 0) > 1.5);
  const ze = phaseMean(u, st, 'datotsu', K('elbow'), 'z');
  add('bent_arms', K('elbow'), 'datotsu', ze, (ze ?? 0) < -1.2);
  const zl = phaseMean(u, st, 'datotsu', K('lean'), 'z');
  add('lean_forward', K('lean'), 'datotsu', zl, (zl ?? 0) > 1.5);
  add('lean_back', K('lean'), 'datotsu', zl, (zl ?? 0) < -1.5);
  const zh = phaseMean(u, st, 'datotsu', K('hipH'), 'z');
  add('hip_drop', K('hipH'), 'datotsu', zh, (zh ?? 0) < -1.5);
  const zs = phaseMean(u, st, 'zanshin', K('stance'), 'z');
  add('slow_hikitsuke', K('stance'), 'zanshin', zs, (zs ?? 0) > 1.5);
  const za = phaseMean(u, st, 'datotsu', K('advance'), 'z');
  add('short_fumikomi', K('advance'), 'datotsu', za, (za ?? 0) < -1.5);
  const zk = phaseMean(u, st, 'kamae', K('lean'), 'z');
  add('kamae_lean', K('lean'), 'kamae', zk, Math.abs(zk ?? 0) > 2);
  issues.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
  return { t, tech, score, driftAt, driftPhase, issues };
}

/** 自分（r）の打突を、先生の型と1本ずつ比べてまとめる */
export function compareWithMaster(frames: Frame[], r: number, tpl: MasterTemplate): MasterComparison | null {
  const mine = playerStrikeForms(frames, r);
  if (!mine.length) return null;
  const results: StrikeResult[] = [];
  const used = new Set<string>();
  for (const s of mine) {
    const st = (s.tech && tpl.byTech[s.tech]) || tpl.byTech.all;
    if (!st) continue;
    used.add(s.tech && tpl.byTech[s.tech] ? s.tech : 'すべての技');
    results.push(compareStrike(s.form, st, s.t, s.tech));
  }
  if (!results.length) return null;
  const count: Partial<Record<IssueKey, { n: number; z: number }>> = {};
  for (const r_ of results) for (const i of r_.issues) {
    const c = count[i.key] || (count[i.key] = { n: 0, z: 0 }); c.n += 1; c.z += Math.abs(i.z);
  }
  const ranked = (Object.keys(count) as IssueKey[]).sort((a, b) => count[b]!.n - count[a]!.n || count[b]!.z - count[a]!.z);
  const phaseScores = {} as Record<Phase, number | null>;
  for (const ph of Object.keys(PHASES) as Phase[]) {
    const v: number[] = [];
    // その区切りでの近さ（各打突の、区切り内の |z| の平均から）
    for (const s of mine) {
      const st = (s.tech && tpl.byTech[s.tech]) || tpl.byTech.all; if (!st) continue;
      const zs: number[] = [];
      FORM_KEYS.forEach((key, k) => { const z = phaseMean(s.form, st, ph, k, 'z'); if (z != null) zs.push(WEIGHT[key] * Math.min(3, Math.abs(z))); });
      if (zs.length) v.push(Math.max(0, 100 - mean(zs) * 30));
    }
    phaseScores[ph] = v.length ? Math.round(mean(v)) : null;
  }
  // 1〜2本だけのずれ（たまたま）では、主な直し所にしない（言いすぎない）。打突の1割以上・2本以上で見られたものだけ
  const top = ranked[0];
  const main = top && count[top]!.n >= Math.max(2, Math.ceil(results.length * 0.1))
    ? { key: top, ...ISSUE_JP[top], count: count[top]!.n } : null;
  return {
    version: 1,
    master: tpl.masters.map((m) => m.name).join('、'),
    techUsed: [...used].join('・'),
    strikes: results,
    overall: Math.round(mean(results.map((x) => x.score))),
    main,
    others: ranked.slice(main ? 1 : 0, 4).map((k) => ({ key: k, title: ISSUE_JP[k].title, count: count[k]!.n })),
    phaseScores,
  };
}

/** お手本の型を作る（先生の動画の骨格から。r が null なら打突の多い方を先生とみなす） */
export function buildMasterTemplate(videos: { frames: Frame[]; name: string; grade: string; source: string; r?: number | null }[]): MasterTemplate {
  const all: { tech: Tech | null; form: Form }[] = [];
  const masters: MasterTemplate['masters'] = [];
  for (const v of videos) {
    let forms = v.r != null ? playerStrikeForms(v.frames, v.r) : null;
    if (!forms) {
      const a = playerStrikeForms(v.frames, 0), b = playerStrikeForms(v.frames, 1);
      forms = a.length >= b.length ? a : b;
    }
    if (!forms.length) continue;
    masters.push({ name: v.name, grade: v.grade, strikes: forms.length, source: v.source });
    all.push(...forms);
  }
  const byTech: MasterTemplate['byTech'] = {};
  const allSt = formStats(all.map((x) => x.form)); if (allSt) byTech.all = allSt;
  for (const t of ['面', '小手', '胴'] as Tech[]) {
    const fs = all.filter((x) => x.tech === t).map((x) => x.form);
    if (fs.length >= 5) { const st = formStats(fs); if (st) byTech[t] = st; }
  }
  return { version: 1, masters, byTech };
}
