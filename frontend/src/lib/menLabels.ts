// 面の印（/label/men）。人が面をかぶっているかを、頭を押して付ける正解データ。
// 骨格の追跡は「面をかぶっている人＝選手の候補」として人を選ぶが、その見分け（胴の暗さ・顔の肌色）が弱く、
// 審判・観客へ乗り移ったり、本物の選手を外したりしている。この印で見分けるAIを学習し直す。
// 座標は動画の幅・高さを1とした割合。
import type { VideoManifest } from '@/lib/labeling';

/** 押した頭。men=true は面をかぶっている、false はかぶっていない */
export type MenHead = { x: number; y: number; men: boolean };
/** 1コマ分。items にあれば「確かめ終わった」 */
export type MenItem = { t: number; heads: MenHead[] };
export type MenLabels = {
  kind: 'men'; version: 1; schema_version: 1;
  labeler: string; video_name: string; frames_file: string; created_at: string;
  manifest?: VideoManifest;
  targets: number[];
  items: Record<string, MenItem>;
  partial?: boolean;
};

export const MEN_N = 30;
export const menKey = (t: number) => t.toFixed(3);

export function buildMenTargets(duration: number, n = MEN_N): number[] {
  if (!(duration > 0)) return [];
  return Array.from({ length: n }, (_, i) => Number(((duration * (i + 0.5)) / n).toFixed(3)));
}

export function newMenLabels(videoName: string, skelName: string, labeler: string, targets: number[], manifest?: VideoManifest): MenLabels {
  return { kind: 'men', version: 1, schema_version: 1, labeler, video_name: videoName, frames_file: skelName, created_at: new Date().toISOString(), manifest, targets, items: {} };
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function parseMenLabels(text: string): MenLabels {
  const d = JSON.parse(text);
  if (d?.kind !== 'men' || d.version !== 1 || !Array.isArray(d.targets) || !d.items || typeof d.items !== 'object' || Array.isArray(d.items)) {
    throw new Error('面の印のファイルではありません');
  }
  if (d.targets.some((t: unknown) => !finite(t))) throw new Error('印を付けるコマの時刻が正しくありません');
  for (const [k, it] of Object.entries<any>(d.items)) {
    if (!it || !finite(it.t) || menKey(it.t) !== k || !Array.isArray(it.heads)) throw new Error(`${k}秒の印が正しくありません`);
    if (it.heads.some((h: any) => !finite(h?.x) || !finite(h?.y) || h.x < 0 || h.x > 1 || h.y < 0 || h.y > 1 || typeof h.men !== 'boolean')) {
      throw new Error(`${k}秒の頭の印が正しくありません`);
    }
  }
  return { ...d, schema_version: 1 } as MenLabels;
}

export function menReport(d: MenLabels) {
  let men = 0, bare = 0;
  for (const it of Object.values(d.items)) for (const h of it.heads) { if (h.men) men++; else bare++; }
  return { total: d.targets.length, done: d.targets.filter((t) => menKey(t) in d.items).length, men, bare };
}
