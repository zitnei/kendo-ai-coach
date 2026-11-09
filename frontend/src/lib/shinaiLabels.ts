// 竹刀の先の印（/label/shinai）。竹刀を見つけるAIを、本物の試合の画面で教え直すための正解データ。
// 手元の位置は骨格（手首）で分かるので、人が押すのは竹刀の先だけ。
// 印を付けるコマは「打った瞬間」とその少し前。部位（面・小手・胴）を決めるのに要るのはその瞬間だから。
// 座標は動画の幅・高さを1とした割合。backend/shinai/import_web_labels.py が画素に直して学習に使う。
import type { Pose, Skeleton, VideoManifest } from '@/lib/labeling';

export type ShinaiTarget = { t: number; players: (0 | 1)[]; from: 'strike' | 'spread' };
export type ShinaiItem = {
  t: number; player: 0 | 1; visible: boolean;
  /** 竹刀の先（動画の幅・高さを1とした割合） */
  tip?: { x: number; y: number };
  /** 手元（手首の真ん中。骨格から） */
  hand?: { x: number; y: number };
  /** 肩〜腰の縦の長さ（動画の高さを1とした割合）。infer_shinai.hand_and_scale と同じ測り方 */
  scale?: number;
  reason?: 'not_visible' | 'crossed' | 'not_player';
};
export type ShinaiLabels = {
  kind: 'shinai'; version: 1;
  labeler: string; video_name: string; frames_file: string; created_at: string;
  manifest?: VideoManifest;
  targets: ShinaiTarget[];
  items: Record<string, ShinaiItem>;
};

export const shinaiKey = (t: number, player: number) => `${t.toFixed(3)}_${player}`;
export const STRIKE_OFFSETS = [-0.1, 0];     // 打った瞬間と、その0.1秒前
export const SPREAD_N = 60;                  // 打突の印が無いときに、動画全体から選ぶコマの数

/** 手元と大きさ（infer_shinai.hand_and_scale と同じ。見えにくい手首は使わない） */
export function handAndScale(pose: Pose | null | undefined): { hand: { x: number; y: number }; scale: number } | null {
  if (!pose) return null;
  const pts = (['left_wrist', 'right_wrist'] as const).map((k) => pose[k]).filter((p) => p && (p.visibility ?? 1) > 0.25);
  const ls = pose.left_shoulder, rs = pose.right_shoulder, lh = pose.left_hip, rh = pose.right_hip;
  if (!pts.length || !ls || !rs || !lh || !rh) return null;
  const scale = Math.abs((lh.y + rh.y) / 2 - (ls.y + rs.y) / 2);
  if (scale < 0.01) return null;
  return { hand: { x: pts.reduce((s, p) => s + p!.x, 0) / pts.length, y: pts.reduce((s, p) => s + p!.y, 0) / pts.length }, scale };
}

/** そのコマで印を付けられる選手（骨格が取れていて、手元と大きさが分かる） */
function playersAt(skel: Skeleton, i: number): (0 | 1)[] {
  const f = skel.frames[i];
  return ([0, 1] as const).filter((k) => {
    const st = f?.status?.[k];
    return (st == null || st === 'tracked') && !!handAndScale(f?.poses?.[k] as Pose | null);
  });
}

/**
 * 印を付けるコマを選ぶ。打突の印があれば、各打突の「打った瞬間」と「0.1秒前」。
 * 無ければ、2人とも取れているコマを動画全体から散らして選ぶ。
 */
export function buildShinaiTargets(skel: Skeleton, strikeTimes: number[] | null): ShinaiTarget[] {
  const fps = skel.pose_fps || 10, n = skel.frames.length;
  const out = new Map<number, ShinaiTarget>();
  if (strikeTimes?.length) {
    for (const st of strikeTimes) for (const d of STRIKE_OFFSETS) {
      const i = Math.round((st + d) * fps);
      if (i < 0 || i >= n || out.has(i)) continue;
      const players = playersAt(skel, i);
      if (players.length) out.set(i, { t: Number((i / fps).toFixed(3)), players, from: 'strike' });
    }
  } else {
    const both: number[] = [];
    for (let i = 0; i < n; i++) if (playersAt(skel, i).length === 2) both.push(i);
    const step = Math.max(1, Math.floor(both.length / SPREAD_N));
    for (const i of both.filter((_, k) => k % step === 0).slice(0, SPREAD_N)) out.set(i, { t: Number((i / fps).toFixed(3)), players: [0, 1], from: 'spread' });
  }
  return [...out.values()].sort((a, b) => a.t - b.t);
}

export function newShinaiLabels(videoName: string, skelName: string, labeler: string, targets: ShinaiTarget[], manifest?: VideoManifest): ShinaiLabels {
  return { kind: 'shinai', version: 1, labeler, video_name: videoName, frames_file: skelName, created_at: new Date().toISOString(), manifest, targets, items: {} };
}

/** まだ印の無い (コマ, 選手) を順に */
export function shinaiQueue(d: ShinaiLabels): { t: number; player: 0 | 1 }[] {
  return d.targets.flatMap((tg) => tg.players.map((p) => ({ t: tg.t, player: p }))).filter((q) => !(shinaiKey(q.t, q.player) in d.items));
}

export function parseShinaiLabels(text: string): ShinaiLabels {
  const d = JSON.parse(text);
  if (d?.kind !== 'shinai' || !Array.isArray(d.targets) || typeof d.items !== 'object') throw new Error('竹刀の先の印のファイルではありません');
  return d as ShinaiLabels;
}

/** 集計: 押した数・見えない・手元から竹刀の先までの長さ（肩〜腰の何倍か。2〜3倍くらいがふつう） */
export function shinaiReport(d: ShinaiLabels) {
  const its = Object.values(d.items);
  const vis = its.filter((x) => x.visible && x.tip && x.hand && x.scale);
  const ratio = (x: ShinaiItem) => {
    const H = d.manifest?.height || 1, W = d.manifest?.width || 1;
    return Math.hypot((x.tip!.x - x.hand!.x) * W, (x.tip!.y - x.hand!.y) * H) / (x.scale! * H);
  };
  const odd = vis.filter((x) => { const r = ratio(x); return r < 1 || r > 5; }).length;
  return { total: d.targets.reduce((s, t) => s + t.players.length, 0), done: its.length, visible: vis.length, hidden: its.length - vis.length, odd };
}
