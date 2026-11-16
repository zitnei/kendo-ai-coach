// 審判・観客の印（/label/people）。骨格が審判や観客に乗り移らないよう、
// 「この人は選手ではない」とAIに教えるための正解データ。
// 動画全体から散らしたコマで、審判と、選手の近くにいる観客を四角で囲む。誰もいなければ囲まずに次へ。
// 座標は動画の幅・高さを1とした割合。
import type { VideoManifest } from '@/lib/labeling';

/** other … 選手以外の人（審判か観客か分けない。画面ではこれだけを使う）。referee/audience は前の版の印 */
export type PeopleRole = 'other' | 'referee' | 'audience';
export type PeopleBox = { role: PeopleRole; box: { x: number; y: number; w: number; h: number } };
/** 1コマ分。items にあれば「確かめ終わった」（boxes が空なら、囲む人はいなかった） */
/** 審判の旗を押した所（動画の幅・高さを1とした割合）。旗を持つ人＝審判とAIに教え、旗そのものを見つけるAIの材料にもする */
export type PeopleFlag = { x: number; y: number };
export type PeopleItem = { t: number; boxes: PeopleBox[]; flags?: PeopleFlag[] };
export type PeopleLabels = {
  kind: 'people'; version: 1; schema_version: 1;
  labeler: string; video_name: string; frames_file: string; created_at: string;
  manifest?: VideoManifest;
  /** 印を付けるコマの時刻（秒） */
  targets: number[];
  items: Record<string, PeopleItem>;
  partial?: boolean;
};

export const PEOPLE_N = 30;                 // 1本の動画で見るコマの数
export const peopleKey = (t: number) => t.toFixed(3);
export const ROLE_TEXT: Record<PeopleRole, string> = { other: '選手以外', referee: '審判', audience: '観客' };

/** 動画全体から、端を避けて等間隔にコマを選ぶ */
export function buildPeopleTargets(duration: number, n = PEOPLE_N): number[] {
  if (!(duration > 0)) return [];
  return Array.from({ length: n }, (_, i) => Number(((duration * (i + 0.5)) / n).toFixed(3)));
}

export function newPeopleLabels(videoName: string, skelName: string, labeler: string, targets: number[], manifest?: VideoManifest): PeopleLabels {
  return { kind: 'people', version: 1, schema_version: 1, labeler, video_name: videoName, frames_file: skelName, created_at: new Date().toISOString(), manifest, targets, items: {} };
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const validPeopleBox = (b: any) => !!b && finite(b.x) && finite(b.y) && finite(b.w) && finite(b.h)
  && b.x >= 0 && b.y >= 0 && b.w > 0 && b.h > 0 && b.x + b.w <= 1.001 && b.y + b.h <= 1.001;

export function parsePeopleLabels(text: string): PeopleLabels {
  const d = JSON.parse(text);
  if (d?.kind !== 'people' || d.version !== 1 || !Array.isArray(d.targets) || !d.items || typeof d.items !== 'object' || Array.isArray(d.items)) {
    throw new Error('審判・観客の印のファイルではありません');
  }
  if (d.targets.some((t: unknown) => !finite(t))) throw new Error('印を付けるコマの時刻が正しくありません');
  for (const [k, it] of Object.entries<any>(d.items)) {
    if (!it || !finite(it.t) || peopleKey(it.t) !== k || !Array.isArray(it.boxes)) throw new Error(`${k}秒の印が正しくありません`);
    if (it.boxes.some((b: any) => !['other', 'referee', 'audience'].includes(b?.role) || !validPeopleBox(b.box))) throw new Error(`${k}秒の枠が正しくありません`);
    if (it.flags != null && (!Array.isArray(it.flags) || it.flags.some((p: any) => !finite(p?.x) || !finite(p?.y) || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1))) {
      throw new Error(`${k}秒の旗が正しくありません`);
    }
  }
  return { ...d, schema_version: 1 } as PeopleLabels;
}

/** 集計: 確かめたコマ・囲んだ人の数 */
export function peopleReport(d: PeopleLabels) {
  const people = Object.values(d.items).reduce((n, it) => n + it.boxes.length, 0);
  const flags = Object.values(d.items).reduce((n, it) => n + (it.flags?.length || 0), 0);
  return { total: d.targets.length, done: d.targets.filter((t) => peopleKey(t) in d.items).length, people, flags };
}
