// AIの打突の候補: 動画の「音」（竹刀の当たる音・発声の立ち上がり）で打った瞬間を探し、
// 骨格の打突の見つけ方で、左右の見当を付ける。
// 試した結果（動画1・3・4）: 音だけで正解の打突の約75%を拾える。骨格だけでは約40%で、余分がとても多い。
// 候補は人が「左／右／打突ではない」と答えて初めて正解になる（AIの案のままでは正解に入れない）。
import type { Skeleton, StrikeDetail, StrikeTech } from '@/lib/labeling';
import { poseIndex } from '@/lib/labeling';
import { analyzeMatchBoth } from '@/lib/matchAnalysis';
import { hip } from '@/lib/gtScore';

/** suggest … AIの案（自信のある候補だけ）。人が Enter で受けるか、ちがうキーで答える */
export type StrikeCandidate = {
  t: number; side?: 'L' | 'R'; why: '音＋骨格' | '音' | '骨格'; answer?: 'L' | 'R' | 'no' | 'unsure';
  suggest?: { side: 'L' | 'R'; tech?: StrikeTech };
};
const TECH: Record<string, StrikeTech> = { 面: 'men', 小手: 'kote', 胴: 'do' };

const ENV_RATE = 100;  // 10ミリ秒ごと

/** 動画の音を 10ミリ秒ごとの大きさ（dB）にする。音が無い・読めないときは null */
export async function audioLevels(src: string, limits?: { maxBytes?: number }): Promise<Float32Array | null> {
  let ctx: any = null;
  try {
    const blob = await (await fetch(src)).blob();
    // スマホでは大きな動画の音を全部ほどくと、メモリが足りずにページが落ちることがある
    if (limits?.maxBytes && blob.size > limits.maxBytes) return null;
    const buf = await blob.arrayBuffer();
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    ctx = new AC();
    const audio: AudioBuffer = await ctx.decodeAudioData(buf);
    const ch = audio.getChannelData(0), step = Math.max(1, Math.round(audio.sampleRate / ENV_RATE));
    const out = new Float32Array(Math.floor(ch.length / step));
    for (let i = 0; i < out.length; i++) {
      let s = 0; for (let j = i * step; j < (i + 1) * step; j++) s += ch[j] * ch[j];
      out[i] = 20 * Math.log10(Math.sqrt(s / step) * 32768 + 1);
    }
    return out;
  } catch { return null; } finally { try { void ctx?.close?.(); } catch { /* 閉じられなくても続ける */ } }
}

/** 音の立ち上がり（直前0.3秒の平均より riseDb 以上大きくなった山）。動画1・3・4 で 9dB がちょうどよかった */
export function audioOnsets(db: Float32Array, riseDb = 9, minGap = 0.5): number[] {
  const out: number[] = [];
  let last = -1e9;
  for (let i = 30; i < db.length - 1; i++) {
    let base = 0; for (let j = i - 30; j < i - 2; j++) base += db[j]; base /= 28;
    if (db[i] - base > riseDb && db[i] >= db[i - 1] && db[i] >= db[i + 1] && i - last > minGap * ENV_RATE) { out.push(i / ENV_RATE); last = i; }
  }
  return out;
}

const hipX = (pose: any): number | null => hip(pose)?.[0] ?? null;

type SkStrike = { t: number; side?: 'L' | 'R'; tech?: StrikeTech; cat?: string; chance?: string | null; zanshin?: boolean };

/** 骨格の打突の見つけ方で出した打突（左右・技・分類・好機・残心つき） */
function skeletonStrikes(skel: Skeleton): SkStrike[] {
  const found = analyzeMatchBoth(skel.frames as any, skel.pose_fps || 10);
  const zan = [found.left.zanshinAt || [], found.right?.zanshinAt || []];
  const all = found.left.strikes.map((x: any) => ({ ...x, player: 0 })).concat((found.right?.strikes || []).map((x: any) => ({ ...x, player: 1 })));
  return all.map((d: any) => {
    const f = skel.frames[d.frame ?? poseIndex(skel, d.t)];
    const a = hipX(f?.poses?.[d.player]), b = hipX(f?.poses?.[1 - d.player]);
    return { t: d.t, side: (a != null && b != null ? (a < b ? 'L' : 'R') : undefined) as 'L' | 'R' | undefined,
      tech: d.tech ? TECH[d.tech] : undefined, cat: d.cat, chance: d.chance,
      // 残心の時刻は、アプリでは「打突の2コマ後」で記録している（matchAnalysis の zanshinAt）
      zanshin: zan[d.player].some((z: number) => Math.abs(z - +(((d.frame ?? 0) + 2) / (skel.pose_fps || 10)).toFixed(1)) < 0.05) };
  });
}

/**
 * 人が付けた打突の印（時刻・左右）に、アプリの骨格分析が出した中身を案として付ける。
 * 骨格で分かるのは 技・狙い・分類・好機・残心・順序 だけ。中心・命中・一本・守り・部位の左右は分からないので出さない。
 * 同じ側の骨格の打突が 0.4 秒以内に無ければ、何も出さない（当てずっぽうで埋めない）。
 */
export function makeDetailSuggester(skel: Skeleton) {
  const sk = skeletonStrikes(skel).filter((d) => d.side);
  return (m: { t: number; side: 'L' | 'R' }): Partial<StrikeDetail> | null => {
    const mine = sk.filter((d) => d.side === m.side && Math.abs(d.t - m.t) <= 0.4).sort((a, b) => Math.abs(a.t - m.t) - Math.abs(b.t - m.t))[0];
    if (!mine) return null;
    const out: Partial<StrikeDetail> = {};
    if (mine.tech) { out.tech = mine.tech; out.target = mine.tech as StrikeDetail['target']; }
    if (mine.cat === 'shikake' || mine.cat === 'oji' || mine.cat === 'hiki') out.cat = mine.cat;
    if (mine.cat === 'hiki') out.waza = 'hiki';
    if (mine.chance && ['debana', 'itsuki', 'uke', 'ato', 'sagari'].includes(mine.chance)) out.chance = mine.chance as StrikeDetail['chance'];
    out.zanshin = mine.zanshin ? 'full' : 'none';
    // 順序: 相手の打突が 0.5 秒以内にあるときだけ（0.15 秒以内は同時）
    const opp = sk.filter((d) => d.side !== m.side && Math.abs(d.t - m.t) <= 0.5).sort((a, b) => Math.abs(a.t - m.t) - Math.abs(b.t - m.t))[0];
    if (opp) { const dt = m.t - opp.t; out.timing = Math.abs(dt) <= 0.15 ? 'same' : dt < 0 ? 'before' : 'after'; }
    return out;
  };
}

/** 候補を作る。すでに印がある所（0.4秒以内）は出さない */
export function buildCandidates(skel: Skeleton, onsets: number[] | null, existing: { t: number }[], until = Infinity): StrikeCandidate[] {
  const sk = skeletonStrikes(skel);
  const near = (t: number) => sk.filter((d) => Math.abs(d.t - t) <= 0.7).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0];
  const base: StrikeCandidate[] = onsets
    ? onsets.map((t) => {
      const d = near(t);
      // 案を出すのは、音の 0.3 秒以内に骨格の打突がちょうど1つで、左右が決まる（両方の腰がある）ときだけ
      const close = sk.filter((x) => Math.abs(x.t - t) <= 0.3);
      const sure = close.length === 1 && close[0].side ? close[0] : null;
      return { t: Number(t.toFixed(2)), side: d?.side, why: d ? '音＋骨格' : '音',
        ...(sure ? { suggest: { side: sure.side!, ...(sure.tech ? { tech: sure.tech } : {}) } } : {}) } as StrikeCandidate;
    })
    : sk.map((d) => ({ t: Number(d.t.toFixed(2)), side: d.side, why: '骨格' } as StrikeCandidate));
  return base.filter((c) => c.t < until && !existing.some((m) => Math.abs(m.t - c.t) <= 0.4));
}
