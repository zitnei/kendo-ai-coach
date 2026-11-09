// 竹刀の先の印（/label/shinai）。竹刀を見つけるAIを、本物の試合の画面で教え直すための正解データ。
// 手元の位置は骨格（手首）で分かるので、人が押すのは竹刀の先だけ。
// 印を付けるコマは「打った瞬間」とその少し前。部位（面・小手・胴）を決めるのに要るのはその瞬間だから。
// 座標は動画の幅・高さを1とした割合。backend/shinai/import_web_labels.py が画素に直して学習に使う。
import type { Pose, Skeleton, VideoManifest } from '@/lib/labeling';

/**
 * players … 印を付ける骨格の線（0/1）。sides … その線が画面の左の選手か右の選手か。
 * 骨格の①②は途中で入れ替わることがあるので、人には「左・右」で聞く。
 * 2本の線が同じ人に乗っているコマは、1本だけにする（同じ竹刀を2回押さないように）。
 */
export type ShinaiTarget = {
  t: number; players: (0 | 1)[]; from: 'strike' | 'spread'; sides?: Partial<Record<0 | 1, 'L' | 'R'>>; same_person?: boolean;
  /** 骨格の線が無い選手（①だけ・②だけのコマのもう一人）。人が手元も押す */
  manual?: (0 | 1)[];
};
export type ShinaiItem = {
  t: number; player: 0 | 1; visible: boolean;
  /** 竹刀の先（動画の幅・高さを1とした割合） */
  tip?: { x: number; y: number };
  /** 手元（手首の真ん中。骨格から） */
  hand?: { x: number; y: number };
  /** 肩〜腰の縦の長さ（動画の高さを1とした割合）。infer_shinai.hand_and_scale と同じ測り方 */
  scale?: number;
  reason?: 'not_visible' | 'crossed' | 'not_player';
  /** 押したときに、その選手が画面の左だったか右だったか（2本の骨格が同じ人に乗っていたコマは無し） */
  side?: 'L' | 'R';
  /** 'person' … 骨格の線が無かったので、手元も人が押した（大きさはもう一人の肩〜腰） */
  hand_by?: 'person';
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

const hipOf = (p: Pose | null | undefined) => (p?.left_hip && p?.right_hip ? { x: (p.left_hip.x + p.right_hip.x) / 2, y: (p.left_hip.y + p.right_hip.y) / 2 } : null);

/**
 * そのコマで印を付けられる線と、左右。手元と大きさが分からない線は外す。
 * 2本の線の腰と手元がどちらもとても近いときは同じ人に乗っているので、1本だけ残す。
 */
export function playersAt(skel: Skeleton, i: number): { players: (0 | 1)[]; sides: Partial<Record<0 | 1, 'L' | 'R'>>; same: boolean } {
  const f = skel.frames[i];
  let players = ([0, 1] as const).filter((k) => {
    const st = f?.status?.[k];
    return (st == null || st === 'tracked') && !!handAndScale(f?.poses?.[k] as Pose | null);
  }) as (0 | 1)[];
  let same = false;
  const sides: Partial<Record<0 | 1, 'L' | 'R'>> = {};
  if (players.length === 2) {
    const [a, b] = [0, 1].map((k) => f!.poses![k] as Pose);
    const ha = hipOf(a), hb = hipOf(b), sa = handAndScale(a)!, sb = handAndScale(b)!;
    const s = Math.max(sa.scale, sb.scale);
    const hipD = ha && hb ? Math.hypot(ha.x - hb.x, ha.y - hb.y) : Infinity;
    const handD = Math.hypot(sa.hand.x - sb.hand.x, sa.hand.y - sb.hand.y);
    if (hipD < 0.35 * s && handD < 0.35 * s) { same = true; players = [0]; }
    else {
      const xa = ha?.x ?? sa.hand.x, xb = hb?.x ?? sb.hand.x;
      sides[0] = xa <= xb ? 'L' : 'R'; sides[1] = xa <= xb ? 'R' : 'L';
      players = sides[0] === 'L' ? [0, 1] : [1, 0];   // 左の選手から聞く
    }
  }
  if (players.length === 1) {
    // 線が1本だけのコマ: 前後1秒でもう一人の線があるコマを探し、その人より左か右かで決める
    const k = players[0];
    const me = hipOf(f?.poses?.[k] as Pose) ?? handAndScale(f?.poses?.[k] as Pose)?.hand ?? null;
    const fps = skel.pose_fps || 10;
    for (let d = 1; me && d <= fps; d++) {
      for (const j of [i - d, i + d]) {
        const other = hipOf(skel.frames[j]?.poses?.[1 - k] as Pose | null);
        const mine = hipOf(skel.frames[j]?.poses?.[k] as Pose | null);
        if (!other || (mine && Math.abs(mine.x - other.x) < 0.02)) continue;   // そのコマも同じ人に2本なら使わない
        sides[k] = me.x <= other.x ? 'L' : 'R';
        return { players, sides, same };
      }
    }
  }
  return { players, sides, same };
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
      const { players, sides, same } = playersAt(skel, i);
      if (!players.length) continue;
      const tg: ShinaiTarget = { t: Number((i / fps).toFixed(3)), players: [...players], sides: { ...sides }, ...(same ? { same_person: true } : {}), from: 'strike' };
      // 線が1本だけ（①だけ・②だけ・同じ人に2本）のコマ: 線の無いもう一人も、人が手元と竹刀の先を押して付ける
      if (players.length === 1) {
        const k = players[0], m = (1 - k) as 0 | 1, sk = sides[k];
        if (sk) tg.sides![m] = sk === 'L' ? 'R' : 'L';
        tg.manual = [m];
        tg.players = sk === 'R' ? [m, k] : [k, m];   // 左の選手から
      }
      out.set(i, tg);
    }
  } else {
    const both: number[] = [];
    for (let i = 0; i < n; i++) if (playersAt(skel, i).players.length === 2) both.push(i);
    const step = Math.max(1, Math.floor(both.length / SPREAD_N));
    for (const i of both.filter((_, k) => k % step === 0).slice(0, SPREAD_N)) {
      const { players, sides } = playersAt(skel, i);
      out.set(i, { t: Number((i / fps).toFixed(3)), players, sides, from: 'spread' });
    }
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
