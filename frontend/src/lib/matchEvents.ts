// 試合の出来事（時間ボタン）を作る。画面から切り離した純関数（scripts/check_match_events.mjs で確かめる）。
// 選手は poses[0]=①・poses[1]=② の番号で呼ぶ（画面の左右とは限らない）。
import type { Frame, Pose } from '@/lib/types';
import type { Cat3, MatchAnalysis, Tech } from '@/lib/matchAnalysis';
import { hip } from '@/lib/gtScore';
import type { PartJudgement } from '@/lib/strikePart';

export type Mark = 'ok' | 'no' | 'unknown';
export interface StrikeEvent {
  kind: 'strike'; id: string; t: number; frame: number; player: 0 | 1;
  tech: Tech | null; name: string; cat: Cat3; chance: string | null;
  /** 小手のあと1秒以内の面（連続技）の、面の方 */
  renzoku: boolean;
  /** 動画から分かる目安。part=部位が分かった / sound=打った瞬間に大きな音 / stop=打った後に止まった（残心の目安） */
  checks: { part: Mark; sound: Mark; stop: Mark };
  /** 部位の候補ごとの点・根拠・不明の理由（古い分析には無い） */
  part?: PartJudgement;
  /** 打突ではない可能性が高い理由（例: 鍔ぜり合いの最中で、引いて打っていない） */
  doubt?: string | null;
}
export interface TsubaEvent { kind: 'tsuba'; id: string; t: number; end: number }
export type MatchEvent = StrikeEvent | TsubaEvent;

export const CAT_LABEL: Record<Cat3, string> = { shikake: '仕掛け技', oji: '応じ技', hiki: '引き技' };
export const CHANCE_LABEL: Record<string, string> = { debana: '出頭', itsuki: '居つき', uke: '受け止め', ato: '打った後', sagari: '下がり' };

const SOUND_WINDOW = 0.3;   // 打突の前後0.3秒に音の立ち上がりがあれば「音あり」
const TSUBA_MIN_SEC = 1;    // 1秒以上近づいて重なっていたら、つばぜり合いの可能性
const TSUBA_GAP = 3;        // 3コマ（0.3秒）以内の切れ目はつなぐ

function strikeName(tech: Tech | null, cat: Cat3, renzoku: boolean): string {
  if (renzoku) return '小手面（連続技）';
  if (!tech) return cat === 'hiki' ? '引き技（部位は分からない）' : '打突（部位は分からない）';
  return cat === 'hiki' ? `引き${tech}` : tech;
}

function strikesOf(m: MatchAnalysis | null | undefined, player: 0 | 1, fps: number, onsets: number[] | null): StrikeEvent[] {
  if (!m?.strikes?.length) return [];
  const zan = Array.isArray(m.zanshinAt) ? m.zanshinAt : null;
  const list = [...m.strikes].sort((a, b) => a.t - b.t);
  return list.map((s, i) => {
    // 残心の時刻は「打突の2コマ後」で記録している（matchAnalysis.ts）
    const zt = Number(((s.frame + 2) / fps).toFixed(1));
    const prev = list.slice(0, i).reverse().find((p) => s.t - p.t <= 1.0);
    const renzoku = s.tech === '面' && !!prev && prev.tech === '小手' && s.t - prev.t <= 1.0;
    return {
      kind: 'strike', id: `s${player}-${s.frame}`, t: s.t, frame: s.frame, player,
      tech: s.tech, name: strikeName(s.tech, s.cat, renzoku), cat: s.cat, chance: s.chance ?? null, renzoku,
      part: s.part,
      checks: {
        part: s.tech ? 'ok' : 'unknown',
        sound: onsets == null ? 'unknown' : onsets.some((o) => Math.abs(o - s.t) <= SOUND_WINDOW) ? 'ok' : 'no',
        stop: zan == null ? 'unknown' : zan.some((z) => Math.abs(z - zt) < 0.051) ? 'ok' : 'no',
      },
    };
  });
}

const mid = (p: Pose | null | undefined, a: string, b: string): [number, number] | null => {
  const x = p?.[a], y = p?.[b];
  return x && y ? [(x.x + y.x) / 2, (x.y + y.y) / 2] : null;
};
const torso = (p: Pose | null | undefined) => {
  const s = mid(p, 'left_shoulder', 'right_shoulder'), h = hip(p);
  return s && h ? Math.hypot(s[0] - h[0], s[1] - h[1]) : null;
};

/** 近づいて重なった区間（つばぜり合いの可能性）。両選手が「重なり」状態、または腰がとても近い */
export function tsubaSpans(frames: Frame[], fps: number): { t: number; end: number }[] {
  const close = frames.map((f) => {
    const st = f?.status;
    if (st?.[0] === 'clinch' && st?.[1] === 'clinch') return true;
    const a = f?.poses?.[0], b = f?.poses?.[1];
    const ha = hip(a), hb = hip(b), ta = torso(a), tb = torso(b);
    // 相手が「位置だけ（腰だけ）」のときは、自分の胴の長さで測る
    const t = ta && tb ? (ta + tb) / 2 : ta || tb;
    if (!ha || !hb || !t) return false;
    return Math.hypot(ha[0] - hb[0], ha[1] - hb[1]) < 0.7 * t;
  });
  const out: { t: number; end: number }[] = [];
  let start = -1, last = -1;
  for (let i = 0; i <= close.length; i++) {
    if (i < close.length && close[i]) {
      if (start < 0) start = i;
      last = i;
    } else if (start >= 0 && (i === close.length || i - last > TSUBA_GAP)) {
      if (last - start + 1 >= TSUBA_MIN_SEC * fps) out.push({ t: start / fps, end: (last + 1) / fps });
      start = -1;
    }
  }
  return out;
}

export function buildMatchEvents(input: {
  left?: MatchAnalysis | null; right?: MatchAnalysis | null; frames?: Frame[] | null; fps?: number; onsets?: number[] | null;
}): MatchEvent[] {
  const fps = input.fps || 10, onsets = input.onsets ?? null;
  const spans = input.frames ? tsubaSpans(input.frames, fps) : [];
  const strikes = [...strikesOf(input.left, 0, fps, onsets), ...strikesOf(input.right, 1, fps, onsets)];
  // 鍔ぜり合いの最中（始まりと終わりの0.3秒を除く）で、引いて打っていない候補は、打突でない可能性が高い。
  // 本番の試合で目で確かめた19候補のうち、鍔ぜり合いの3つはどれも打っていなかった（引き面は打っていた）。
  for (const st of strikes) {
    if (st.cat !== 'hiki' && spans.some((sp) => st.t > sp.t + 0.3 && st.t < sp.end - 0.3)) st.doubt = '鍔ぜり合いの最中で、引いて打っていない';
  }
  const ev: MatchEvent[] = [
    ...strikes,
    ...spans.map((s, i) => ({ kind: 'tsuba' as const, id: `t${i}`, ...s })),
  ];
  return ev.sort((a, b) => a.t - b.t || (a.kind === 'strike' && b.kind === 'strike' ? a.player - b.player : 0));
}

/** 選手ごとの合計（一覧の上に出す） */
export function summarize(events: MatchEvent[]) {
  const s = [0, 1].map(() => ({ strikes: 0, men: 0, kote: 0, do: 0, unknown: 0, stop: 0 }));
  let tsuba = 0;
  for (const e of events) {
    if (e.kind === 'tsuba') { tsuba++; continue; }
    const x = s[e.player];
    x.strikes++;
    if (e.tech === '面') x.men++; else if (e.tech === '小手') x.kote++; else if (e.tech === '胴') x.do++; else x.unknown++;
    if (e.checks.stop === 'ok') x.stop++;
  }
  return { players: s, tsuba };
}

export const fmtTime = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
