// 試合ビューア: 動画に①②の骨格を重ね、時間ボタン（何秒に何の技か・審判の規則）で見たい所へ飛ぶ。
// 骨格は「直す」で手で直せる（関節を引っぱる・①②を入れ替える・線を消す）。直した骨格はこの端末に保存し、
// その骨格で打突を数え直す。1コマ直すと前後のコマも一緒に直る（lib/poseEdit.ts の editWithSpread）。
// 点数は、保存したあと「採点・AIコメントを計算し直す」を押したときだけ変える（lib/rescore.ts）。
// 一本・旗はAIが決めない。動画から分かる目安だけを「AIの見立て（参考）」として出す。
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play, Pause, ChevronLeft, ChevronRight, Repeat, Pencil, Undo2, Save, X, ArrowLeftRight, Trash2,
  Volume2, Loader2, Flag, RotateCcw, Info, UserPlus, Wand2,
  SkipForward, Sparkles, CheckCircle2,
} from 'lucide-react';
import { Crosshair, Calculator, Download, Upload } from 'lucide-react';
import type { Analysis, Frame, Pose } from '@/lib/types';
import { analyzeMatch, type MatchAnalysis } from '@/lib/matchAnalysis';
import { soundStrikeFrames, SOUND_STRIKE_RISE_DB } from '@/lib/soundStrikes';
import { soundEventThresholds } from '@/lib/strikeScore';
import { applyMarks, parseMarks, setBy, setMark, setWho as setStrikeWho, addStrike, setAddedPart, setHit, setAddedHit, removeAdded, countMarks, setWaza, setAddedWaza, setFail, setAddedFail, setTsuba, tsubaMark, type StrikeMarks, type MarkedStrike, type UserPart } from '@/lib/strikeMarks';
import { type FailKey, type WazaKey } from '@/lib/wazaKinds';
import { aiPart, aiWaza, buildTrainExport, exportFileName, parsePartModel, parseWazaModel, type PartModel, type WazaModel } from '@/lib/wazaTrain';
import { WazaBadge, WazaPick, FailPick, TsubaPick } from '@/components/kendo/WazaPick';
import ColabKeyButton from '@/components/kendo/ColabKeyButton';
import { updateAnalysis } from '@/lib/store';
import { syncStrikeLabels } from '@/lib/strikeLabelSync';
import { targetZones, PARTS, PART_JP, type Part } from '@/lib/strikePart';
import { buildMatchEvents, summarize, fmtTime, CAT_LABEL, CHANCE_LABEL, type MatchEvent, type Mark } from '@/lib/matchEvents';
import { audioLevels, audioOnsets } from '@/lib/strikeCandidates';
import StrikeMasterPanel from '@/components/kendo/StrikeMasterPanel';
import { readCode, readSummary, readBands, opponentEstimated, isReadable, lostRuns, nextLostRun, READ_JP, READ_COLOR } from '@/lib/readReason';
import { saveEditedSkeleton, getOriginalAnalysisSkeleton, restoreOriginalSkeleton } from '@/lib/store';
import { trackPersonFromTap } from '@/lib/poseExtraction';
import { skeletonFps, frameAtTime } from '@/lib/skeletonTime';
import { fixTracks } from '@/lib/fixTracks';
import { assignTracks, displayPoses } from '@/lib/guardTracks';
import { opponentPositionOnly } from '@/lib/playerPick';
import {
  CAT_RULE, DISCLAIMER, FLAG_RULE, REFEREE_CHECKS, RENZOKU_RULE, TECH_RULE, TSUBA_RULE, YUKO_DATOTSU,
} from '@/lib/refereeRules';
import FineEditPanel, { type FineSel } from '@/components/kendo/FineEditPanel';
import {
  clonePose, drawPoseFine, editRange, nearestPose, placeJoint, poseHeight, scalePose, setJointVisible,
  shiftJoint, shiftPose, standingPose, tweenRange, zoomRect, JOINT_JP,
  editWithSpread, swapSides, undoKey, countChanged, type SidePart,
  applyTracked, keyedPoses, isKeyed, eraseRange,
} from '@/lib/poseEdit';
import { rescoreAnalysis } from '@/lib/rescore';
import { syncPoseFixes } from '@/lib/poseFixSync';

// 骨格の色（SkeletonOverlay と同じ）。一覧の文字は白地で読めるよう濃い色を使う
const POSE_COLORS = ['#39FF14', '#00E5FF'];
const TEXT_COLORS = ['#15803d', '#0e7490'];
const PLAYER = ['①', '②'];
const CONNECTIONS: [string, string][] = [
  ['nose', 'left_shoulder'], ['nose', 'right_shoulder'], ['left_shoulder', 'right_shoulder'],
  ['left_shoulder', 'left_hip'], ['right_shoulder', 'right_hip'], ['left_hip', 'right_hip'],
  ['left_shoulder', 'left_elbow'], ['left_elbow', 'left_wrist'], ['right_shoulder', 'right_elbow'], ['right_elbow', 'right_wrist'],
  ['left_hip', 'left_knee'], ['right_hip', 'right_knee'], ['left_knee', 'left_ankle'], ['right_knee', 'right_ankle'],
];
const JOINTS = ['nose', 'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist',
  'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'];
const MAX_AUDIO_BYTES = 300 * 1024 * 1024;
const MAX_AUDIO_SEC = 600;

type Rect = { x: number; y: number; w: number; h: number };
type Edit =
  | { type: 'move'; i: number; k: number; joint: string; before: { x: number; y: number; visibility: number }; wasEdited: boolean }
  | { type: 'swap'; from: number; to?: number; wasEdited: boolean[] }
  | { type: 'erase'; from: number; to: number; k: number; before: { pose: Pose | null; status: any; edited: boolean; hadStatus: boolean }[]; keyAt?: number; keyWas?: boolean; keysWere?: boolean[] }
  | { type: 'whole'; before: Frame[] };

/** そのコマの①②（古い1人分の形式も poses として読む） */
const posesOf = (f: Frame | undefined): (Pose | null)[] => {
  if (!f) return [null, null];
  if (Array.isArray(f.poses)) return [f.poses[0] ?? null, f.poses[1] ?? null];
  return [(f as any).nose || (f as any).left_hip ? (f as unknown as Pose) : null, null];
};

/** 直す前に、全部のコマを poses の形にそろえて写す（元の骨格は変えない） */
function cloneFrames(frames: Frame[]): Frame[] {
  return frames.map((f) => {
    const [a, b] = posesOf(f);
    const st = Array.isArray(f?.status) ? [...f.status] : undefined;
    return { ...f, poses: [a ? structuredClone(a) : null, b ? structuredClone(b) : null] as any, ...(st ? { status: st } : {}) };
  });
}

function swapFrame(f: Frame) {
  const p = f.poses as any[];
  f.poses = [p?.[1] ?? null, p?.[0] ?? null] as any;
  if (Array.isArray(f.status)) f.status = [f.status[1], f.status[0]] as any;
  (f as any).edited = true;
}

/** est=true は「推定」（前後のコマからつないだ骨格。実際にそのコマで取れた骨格ではない）。点線・うすめに描いて見分けられるようにする */
function drawPose(ctx: CanvasRenderingContext2D, pose: Pose, r: Rect, color: string, big: boolean, est = false) {
  const P = (j: any) => [r.x + j.x * r.w, r.y + j.y * r.h];
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = big ? 3 : 2;
  if (est) { ctx.setLineDash([5, 4]); ctx.globalAlpha = 0.75; }
  for (const [a, b] of CONNECTIONS) {
    const s = pose[a], e = pose[b];
    if (s && e && (s.visibility ?? 1) > 0.3 && (e.visibility ?? 1) > 0.3) {
      const [x1, y1] = P(s), [x2, y2] = P(e);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
  }
  for (const k of JOINTS) {
    const j = pose[k];
    if (!j || (!big && (j.visibility ?? 1) <= 0.3)) continue;
    const [x, y] = P(j);
    ctx.beginPath(); ctx.arc(x, y, big ? 7 : 4, 0, Math.PI * 2); ctx.fill();
    if (big) { ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.strokeStyle = color; ctx.lineWidth = 3; }
  }
  ctx.restore();
}

function drawShinai(ctx: CanvasRenderingContext2D, s: any, r: Rect, color: string) {
  if (!s?.grip || !s?.tip) return;
  const gx = r.x + s.grip.x * r.w, gy = r.y + s.grip.y * r.h, tx = r.x + s.tip.x * r.w, ty = r.y + s.tip.y * r.h;
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.globalAlpha = 0.85;
  ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(tx, ty); ctx.stroke();
  ctx.globalAlpha = 1; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(tx, ty, 5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
}

const ZONE_COLORS: Record<Part, string> = { men: '#ef4444', kote: '#f59e0b', do: '#3b82f6', tsuki: '#a855f7' };

/** 部位の判定のしくみを重ねて描く: 的（面・小手・胴・突き垂れ）、打つ人/相手、竹刀の通った線、推定の接触位置 */
function drawPartDebug(ctx: CanvasRenderingContext2D, frames: Frame[], fi: number, r: Rect, strike: Extract<MatchEvent, { kind: 'strike' }> | null) {
  const f: any = frames[fi];
  const ps = posesOf(f);
  const hipOf = (p: any) => (p?.left_hip && p?.right_hip ? { x: (p.left_hip.x + p.right_hip.x) / 2, y: (p.left_hip.y + p.right_hip.y) / 2 } : null);
  const X = (x: number) => r.x + x * r.w, Y = (y: number) => r.y + y * r.h;
  ctx.save();
  ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
  // 打突の前後でなければ、二人とも的を出す。打突の前後なら相手（打たれる側）だけ
  const defenders = strike ? [1 - strike.player] : [0, 1];
  for (const d of defenders) {
    const zones = targetZones(ps[d] || null, hipOf(ps[1 - d])?.x ?? null);
    if (!zones) continue;
    for (const z of zones) {
      ctx.strokeStyle = ZONE_COLORS[z.part]; ctx.fillStyle = ZONE_COLORS[z.part] + '33'; ctx.lineWidth = 2;
      // 的の半径は画面の幅に対する比（縦横同じ長さになるように幅で測る）
      ctx.beginPath(); ctx.arc(X(z.c.x), Y(z.c.y), Math.max(4, z.r * r.h), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }
  if (strike) {
    // 打つ人・相手の札
    for (const [k, label] of [[strike.player, '打つ人'], [1 - strike.player, '相手']] as const) {
      const p: any = ps[k]; const h = hipOf(p); if (!h) continue;
      const top = Math.min(p.nose?.y ?? h.y, p.left_shoulder?.y ?? h.y);
      const text = `${PLAYER[k]} ${label}`;
      ctx.font = 'bold 13px sans-serif';
      const w = ctx.measureText(text).width + 8, x = X(h.x) - w / 2, y = Y(top) - 40;
      ctx.fillStyle = k === strike.player ? '#dc2626' : '#1d4ed8'; ctx.fillRect(x, y, w, 18);
      ctx.fillStyle = '#fff'; ctx.fillText(text, x + 4, y + 13);
    }
    // 竹刀の先が通った線（前後0.3秒）
    const pts: { x: number; y: number }[] = [];
    for (let i = Math.max(0, strike.frame - 3); i <= Math.min(frames.length - 1, strike.frame + 3); i++) {
      const tip = (frames[i] as any)?.shinai?.[strike.player]?.tip;
      if (tip && typeof tip.x === 'number') pts.push(tip);
    }
    if (pts.length > 1) {
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]); ctx.beginPath();
      pts.forEach((q, i) => (i ? ctx.lineTo(X(q.x), Y(q.y)) : ctx.moveTo(X(q.x), Y(q.y)))); ctx.stroke(); ctx.setLineDash([]);
    }
    const c = strike.part?.contact;
    if (c) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath();
      ctx.moveTo(X(c.x) - 9, Y(c.y) - 9); ctx.lineTo(X(c.x) + 9, Y(c.y) + 9); ctx.moveTo(X(c.x) + 9, Y(c.y) - 9); ctx.lineTo(X(c.x) - 9, Y(c.y) + 9); ctx.stroke();
    }
  }
  ctx.restore();
}

/** 打突1本の、部位の判定の中身（候補ごとの点・根拠・不明の理由） */
function PartDebugPanel({ e }: { e: Extract<MatchEvent, { kind: 'strike' }> }) {
  const j = e.part;
  if (!j) return <p className="rounded bg-stone-50 p-2 text-stone-500">この分析には部位の判定の記録がありません（分析し直すと出ます）。</p>;
  const head = j.status === 'confirmed' ? `確定: ${PART_JP[j.top!]}` : j.status === 'estimated' ? `推定候補: ${PART_JP[j.top!]}（確定ではありません）` : '部位不明';
  return (
    <div className="space-y-1 rounded-lg border border-stone-200 bg-stone-50 p-2" data-testid="part-debug">
      <p className="font-bold text-stone-800">部位の判定: {head}{j.second && j.status !== 'unknown' ? ` ／ 第2候補: ${PART_JP[j.second]}` : ''}</p>
      <p>打つ人 {PLAYER[j.attacker]} → 相手 {PLAYER[j.defender]}　打突 {fmtTime(j.t)}{j.contactT != null ? `　いちばん近づいた時刻 ${fmtTime(j.contactT)}` : ''}</p>
      <div className="grid grid-cols-4 gap-1">
        {PARTS.map((p) => (
          <div key={p} className="rounded bg-white px-1.5 py-1 text-center">
            <div className="font-semibold" style={{ color: ZONE_COLORS[p] }}>{PART_JP[p]}</div>
            <div className="font-mono tabular-nums">{j.scores[p].toFixed(2)}</div>
          </div>
        ))}
      </div>
      <p>竹刀の先が取れたコマ {Math.round(j.shinaiConfidence * 100)}%　相手の的を作れたコマ {Math.round(j.zoneConfidence * 100)}%</p>
      {j.unknownReasonText && <p className="font-semibold text-amber-700">{j.status === 'unknown' ? '不明の理由' : '確定しない理由'}: {j.unknownReasonText}</p>}
      {j.evidence.map((x, i) => <p key={i} className="text-stone-500">・{x}</p>)}
    </div>
  );
}

const MarkIcon = ({ m }: { m: Mark }) => (
  <span className={m === 'ok' ? 'text-emerald-600' : m === 'no' ? 'text-stone-400' : 'text-stone-300'}>{m === 'ok' ? '○' : m === 'no' ? '×' : '？'}</span>
);

export default function MatchViewer({ analysis, videoUrl, skeleton, left, right, fps: fpsProp, onSkeletonChange, onAnalysisChange }: {
  analysis: Analysis; videoUrl: string; skeleton: Frame[] | null;
  left?: MatchAnalysis | null; right?: MatchAnalysis | null; fps?: number;
  onSkeletonChange?: (frames: Frame[]) => void;
  /** 直した骨格で採点し直したとき、新しい分析を返す（AIコメントもこの中身で書き直される） */
  onAnalysisChange?: (a: Analysis) => void;
}) {
  // 骨格の1秒あたりのコマ数。保存した骨格の時刻から求める（動画によって 8〜12コマ/秒 になる）
  const fps = useMemo(() => fpsProp || skeletonFps(skeleton), [fpsProp, skeleton]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rectRef = useRef<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const [ratio, setRatio] = useState(16 / 9);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [loop, setLoop] = useState<{ from: number; to: number; id: string } | null>(null);
  const loopRef = useRef(loop); loopRef.current = loop;
  const [showSkel, setShowSkel] = useState(true);
  // 部位の判定のしくみを画面に重ねて見せる（的・打つ人/相手・推定の接触位置）。ふだんは切
  const [debug, setDebug] = useState(false);
  const [frames, setFrames] = useState<Frame[] | null>(skeleton);
  const [recount, setRecount] = useState<{ left: MatchAnalysis; right: MatchAnalysis } | null>(null);
  const [onsets, setOnsets] = useState<number[] | null>(null);
  const [sound, setSound] = useState<'idle' | 'loading' | 'done' | 'fail' | 'big'>('idle');
  const [who, setWho] = useState<'all' | 0 | 1>('all');
  const [kind, setKind] = useState<'all' | '面' | '小手' | '胴' | 'tsuba'>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [soundOnly, setSoundOnly] = useState(true);
  const [hideDoubt, setHideDoubt] = useState(true);
  // 直す
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Frame[] | null>(null);
  const [history, setHistory] = useState<Edit[]>([]);
  const [hasOriginal, setHasOriginal] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const dragRef = useRef<{ i: number; k: number; joint: string; before: any; wasEdited: boolean } | null>(null);
  const [, force] = useState(0);
  // 細かく直す（拡大・関節を選んで少しずつ動かす・コマの間をつなぐ）
  const [fine, setFine] = useState(false);
  const [fineK, setFineK] = useState<0 | 1>(0);
  const [sel, setSel] = useState<FineSel | null>(null);
  const [whole, setWhole] = useState(false);
  const [stepPx, setStepPx] = useState(1);
  const [ghost, setGhost] = useState(false);
  const [tweenFrom, setTweenFrom] = useState<{ k: 0 | 1; i: number } | null>(null);
  const viewRef = useRef({ z: 1, cx: 0.5, cy: 0.5 });   // 拡大の倍率と、真ん中に見ている所
  const panRef = useRef<{ x: number; y: number } | null>(null);
  const bodyRef = useRef<{ i: number; k: number; last: { x: number; y: number }; entry: Edit; moved: boolean } | null>(null);
  // 1コマ直したら、前後のコマも一緒に直す（秒。0 ならそのコマだけ）
  const [spread, setSpread] = useState(0.5);
  // 直す前の骨格（比べる用）。保存したことがあれば端末に残っている
  const [orig, setOrig] = useState<Frame[] | null>(null);
  const [compare, setCompare] = useState(false);
  const [lrSec, setLrSec] = useState(0);
  const [rescoring, setRescoring] = useState(false);

  useEffect(() => { setFrames(skeleton); }, [skeleton]);
  useEffect(() => { getOriginalAnalysisSkeleton(analysis).then((o) => { setHasOriginal(!!o); setOrig(o); }).catch(() => {}); }, [analysis.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  // 前に直して保存した骨格を開いたときも、その骨格で数え直す（保存してある結果は直す前の骨格のもの）。
  // 骨格が10コマ/秒でない動画も数え直す（以前は10コマ/秒として数えて保存していたため、打突の時刻がずれている）
  useEffect(() => {
    if ((!hasOriginal && Math.abs(fps - 10) < 0.3) || !skeleton?.length) return;
    try { setRecount({ left: analyzeMatch(skeleton, fps, 0), right: analyzeMatch(skeleton, fps, 1) }); } catch { /* 数え直せなければ保存した結果のまま */ }
  }, [hasOriginal, skeleton, fps]);

  const shown = editing ? draft : frames;
  // 何コマ目かは、骨格に入っている動画上の秒（source_time_sec）で探す。1秒10コマとは限らない
  const frameIdx = frameAtTime(shown, time, fps);
  // 骨格が別の選手へ移って見えるコマは、その人の骨格を描かない（表示だけ。直している間は全部見せる）
  // 一瞬だけ相手に乗ったコマ（0.5秒まで）は、前後のその人の骨格をつないで出す（骨格が消えないように）
  const drawn = useMemo(() => (editing || !shown?.length ? null : displayPoses(shown, assignTracks(shown))), [editing, shown]);
  // 技を読めない理由（今のコマ・動画全体・時間の帯）
  // 相手の骨格が無いコマでも、前後の位置からつなげれば「打てる距離か」は見られる（lib/positionEstimate.ts）
  const oppEst = useMemo(() => [opponentEstimated(shown, 0, fps), opponentEstimated(shown, 1, fps)], [shown, fps]);
  const nowIdx = Math.min(frameIdx, (shown?.length ?? 1) - 1);
  const readNow = [0, 1].map((k) => readCode(shown?.[nowIdx], k as 0 | 1, !!shown?.length, !!oppEst[k][nowIdx]));
  const readAll = useMemo(() => [readSummary(frames, 0, fps), readSummary(frames, 1, fps)], [frames, fps]);
  const bands = useMemo(() => readBands(frames, 0, fps), [frames, fps]);
  const [showWhy, setShowWhy] = useState(false);

  // 音を調べたあとは、音の立ち上がりを打突の候補にする（骨格の動きだけの候補は7つに1つしか本当の打突でない。
  // 正解186本で、骨格＋音 正確さ36% → 音＋二人が打てる距離 46%。拾えた割合は同じ約27%）
  const soundCount = useMemo(() => {
    // サーバーが音と骨格で打突を見た分析（strike_sound.py の印つき）は、そちらの方が正しいので使わない
    if (!onsets || !frames?.length || (frames[0] as any)?.snd_model != null) return null;
    try {
      const sf = soundStrikeFrames(frames, fps, onsets);
      const of = (r: 0 | 1) => analyzeMatch(frames, fps, r, null, sf.filter((x) => x.player === r).map((x) => x.frame), true);
      return { left: of(0), right: of(1) };
    } catch { return null; }
  }, [onsets, frames, fps]);
  const useSound = !!soundCount && soundOnly;
  // サーバーが音と骨格で見つけた打突（左右なし）。どちらが打ったかは人が押して決める
  const sndThr = useMemo(() => soundEventThresholds(frames), [frames]);
  const [moreCands, setMoreCands] = useState(false);
  const sndCount = useMemo(() => {
    if (!sndThr || !frames?.length) return null;
    try {
      const o = { soundThr: moreCands ? sndThr.more : sndThr.normal };
      return { left: analyzeMatch(frames, fps, 0, null, null, false, o), right: analyzeMatch(frames, fps, 1, null, null, false, o) };
    } catch { return null; }
  }, [sndThr, moreCands, frames, fps]);
  const allEvents = useMemo(() => buildMatchEvents({
    left: useSound ? soundCount!.left : (moreCands ? sndCount?.left : null) ?? recount?.left ?? sndCount?.left ?? left,
    right: useSound ? soundCount!.right : (moreCands ? sndCount?.right : null) ?? recount?.right ?? sndCount?.right ?? right, frames, fps, onsets,
  }), [useSound, soundCount, sndCount, moreCands, recount, left, right, frames, fps, onsets]);
  // 音を調べたあとは、音もある候補だけを出す（正解データで測ると、骨格だけの候補は7つに1つしか本当の打突でない）
  // 人が押して決めた部位・外した打突・足した打突（分析の記録に残す）
  const sdRef = useRef<string | undefined>(analysis.score_details);
  const [marks, setMarks] = useState<StrikeMarks>(() => { try { return parseMarks(JSON.parse(analysis.score_details || '{}').strikeMarks); } catch { return parseMarks(null); } });
  const [markMsg, setMarkMsg] = useState<string | null>(null);
  // Colab で学んだモデルの答え（読み込んだら分析に残す）。あれば「AIの見立て」をその答えにする
  const [wazaModel, setWazaModel] = useState<WazaModel | null>(() => {
    try { const r = parseWazaModel(JSON.parse(analysis.score_details || '{}').wazaModel); return r.ok ? r.model : null; } catch { return null; }
  });
  const [trainMsg, setTrainMsg] = useState<string | null>(null);
  const saveWazaModel = async (m: WazaModel | null) => {
    setWazaModel(m);
    let sd: any = {}; try { sd = JSON.parse(sdRef.current || '{}'); } catch { /* 壊れていたら答えだけ入れる */ }
    const { wazaModel: _old, ...rest } = sd;
    const text = JSON.stringify(m ? { ...rest, wazaModel: { kind: 'kendo-waza-ai', ...m } } : rest);
    sdRef.current = text;
    await updateAnalysis(analysis, { score_details: text });
  };
  // 部位のモデル（colab_train_part.ipynb）の答え。打突を開くと「AIの見立て: 面」などが出て、押せばその部位に決まる
  const [partModel, setPartModel] = useState<PartModel | null>(() => {
    try { const r = parsePartModel(JSON.parse(analysis.score_details || '{}').partModel); return r.ok ? r.model : null; } catch { return null; }
  });
  const savePartModel = async (m: PartModel | null) => {
    setPartModel(m);
    let sd: any = {}; try { sd = JSON.parse(sdRef.current || '{}'); } catch { /* 壊れていたら答えだけ入れる */ }
    const { partModel: _old, ...rest } = sd;
    const text = JSON.stringify(m ? { ...rest, partModel: { kind: 'kendo-part-ai', ...m } } : rest);
    sdRef.current = text;
    await updateAnalysis(analysis, { score_details: text });
  };
  const saveMarks = async (next: StrikeMarks) => {
    setMarks(next);
    try {
      let sd: any = {}; try { sd = JSON.parse(sdRef.current || '{}'); } catch { /* 壊れていたら印だけ入れる */ }
      const text = JSON.stringify({ ...sd, strikeMarks: next });
      sdRef.current = text;
      await updateAnalysis(analysis, { score_details: text });
      setMarkMsg(null);
      // 正解データとしても集める（竹刀と部位の見分け方を学び直す材料。骨格の数字だけで動画は送らない）
      if (frames) syncStrikeLabels(analysis.id, next, frames, fps);
    } catch { setMarkMsg('印を保存できませんでした。画面には残っていますが、開き直すと消えます。'); }
  };
  const events = useMemo(() => {
    const marked = applyMarks(allEvents, marks, fps);
    // 人が決めた・足した打突は、音のしぼり込みに関係なく残す
    return marked;
  }, [allEvents, marks, fps]);
  const markCount = countMarks(marks);
  const doubtN = events.filter((e) => e.kind === 'strike' && e.doubt && !(e as MarkedStrike).added).length;
  const filtered = events.filter((e) => {
    if (hideDoubt && e.kind === 'strike' && e.doubt && !(e as MarkedStrike).added) return false;
    if (who !== 'all' && (e.kind === 'tsuba' || e.player !== who)) return false;
    if (kind === 'tsuba') return e.kind === 'tsuba';
    if (kind !== 'all') return e.kind === 'strike' && e.tech === kind;
    return true;
  });
  // 左右を人が確かめる分析では、確かめた打突（と人が足した打突）だけを選手ごとに数える
  const needSide = (e: MatchEvent | MarkedStrike): boolean => !!sndThr && e.kind === 'strike' && !(e as MarkedStrike).added && !(e as MarkedStrike).sideSure;
  const unsure = events.filter(needSide) as MarkedStrike[];
  const sum = useMemo(() => summarize(sndThr ? events.filter((e) => !needSide(e)) : events), [events, sndThr]);   // eslint-disable-line react-hooks/exhaustive-deps
  const activeId = useMemo(() => {
    let best: MatchEvent | null = null;
    for (const e of events) {
      const end = e.kind === 'tsuba' ? e.end : e.t + 1;
      if (time >= e.t - 0.5 && time <= end) best = e;
    }
    return best?.id ?? null;
  }, [events, time]);

  // 動画が実際に映っている四角（黒帯を除く）。大きさが変わるたびに計算し直す
  const measure = useCallback(() => {
    const box = boxRef.current, cv = canvasRef.current, v = videoRef.current;
    if (!box || !cv) return;
    const W = box.clientWidth, H = box.clientHeight, dpr = window.devicePixelRatio || 1;
    const vr = v && v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : ratio;
    let w = W, h = W / vr;
    if (h > H) { h = H; w = H * vr; }
    const zr = zoomRect({ x: (W - w) / 2, y: (H - h) / 2, w, h }, W, H, viewRef.current.z, viewRef.current.cx, viewRef.current.cy);
    rectRef.current = zr.rect;
    viewRef.current = { z: viewRef.current.z, cx: zr.cx, cy: zr.cy };
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    cv.style.width = `${W}px`; cv.style.height = `${H}px`;
    force((n) => n + 1);
  }, [ratio]);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, [measure]);

  // 判定のしくみを重ねる打突: 開いている打突、無ければ今の時刻の前後0.35秒にある打突
  const debugStrike = useMemo(() => {
    if (!debug) return null;
    const ss = allEvents.filter((e): e is Extract<MatchEvent, { kind: 'strike' }> => e.kind === 'strike' && Math.abs(e.t - time) <= 0.35);
    return ss.find((e) => e.id === openId) || ss.sort((a, b) => Math.abs(a.t - time) - Math.abs(b.t - time))[0] || null;
  }, [debug, allEvents, time, openId]);

  // 描く
  useEffect(() => {
    const cv = canvasRef.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    // 先に倍率を戻してから全体を消す（倍率をかけたまま cv.width で消すと、
    // ブラウザの表示倍率が100%未満のとき右と下が消えずに線が積み重なる）
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!shown?.length || (!showSkel && !editing && !debug)) return;
    const f = shown[Math.min(frameIdx, shown.length - 1)];
    const r = rectRef.current;
    if (debug && !editing) drawPartDebug(ctx, shown, Math.min(frameIdx, shown.length - 1), r, debugStrike);
    if (!showSkel && !editing) return;
    // 動画の外（黒い帯）には描かない
    ctx.save();
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    // 相手が「位置だけ」（自分だけ選んだとき）なら描かない
    const dp = drawn?.[Math.min(frameIdx, shown.length - 1)];
    // 直していないときは、assignTracks で選んだ骨格（一瞬だけ別の選手へ飛んだコマは消して、前後をつなぐ）を描く。
    // 推定の骨格（サーバーが前後からつないだ interpolated、表示でつないだ estimated）は点線にする
    const isEst = (p: any, k: number) => !editing && (!!p?.estimated || (p === posesOf(f)[k] && (f as any)?.status?.[k] === 'interpolated'));
    // 直す前の骨格を白い点線で重ねる（比べる）
    const cmpBase = compare ? (editing ? orig ?? frames : orig) : null;
    if (cmpBase) posesOf(cmpBase[Math.min(frameIdx, cmpBase.length - 1)]).forEach((p: any) => { if (p && !p.position_only) drawPoseFine(ctx, p, r, '#ffffff', null, true); });
    if (editing && fine) {
      // 細かく直すとき: 動画が見えるよう細い線で描く。選んだ関節に黄色の輪。前のコマをうすく重ねられる
      const fi = Math.min(frameIdx, shown.length - 1);
      if (ghost && fi > 0) { const g: any = posesOf(shown[fi - 1])[fineK]; if (g && !g.position_only) drawPoseFine(ctx, g, r, POSE_COLORS[fineK], null, true); }
      posesOf(f).forEach((p: any, k: number) => { if (p && !p.position_only) drawPoseFine(ctx, p, r, POSE_COLORS[k], k !== fineK ? null : whole ? '*' : sel?.k === k ? sel.joint : null); });
    } else
    (dp ?? posesOf(f)).forEach((p: any, k: number) => { if (p && !p.position_only) drawPose(ctx, p, r, POSE_COLORS[k], editing, isEst(p, k)); });
    if (!editing && Array.isArray((f as any)?.shinai)) (f as any).shinai.forEach((s: any, k: number) => s && (!dp || dp[k % 2] === posesOf(f)[k % 2]) && drawShinai(ctx, s, r, POSE_COLORS[k % 2]));
    if (editing) {
      // 番号を腰の上に出す（どちらが①か分かるように）
      posesOf(f).forEach((p, k) => {
        const h = p?.left_hip && p?.right_hip ? { x: (p.left_hip.x + p.right_hip.x) / 2, y: Math.min(p.left_shoulder?.y ?? p.left_hip.y, p.left_hip.y) } : null;
        if (!h) return;
        ctx.font = 'bold 18px sans-serif'; ctx.fillStyle = POSE_COLORS[k]; ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
        const x = r.x + h.x * r.w, y = r.y + h.y * r.h - 14;
        ctx.strokeText(PLAYER[k], x - 8, y); ctx.fillText(PLAYER[k], x - 8, y);
      });
      if (tapMark) {   // 押した所（人が見つからなかったときに、押した位置がずれていないか確かめる）
        const x = r.x + tapMark.x * r.w, y = r.y + tapMark.y * r.h;
        ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.lineWidth = 3; ctx.strokeStyle = '#ef4444'; ctx.stroke();
        ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fillStyle = '#ef4444'; ctx.fill();
      }
    }
    ctx.restore();
  });

  // 再生位置（再生中はコマごとに更新し、くり返しの範囲を守る）
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let raf = 0;
    const tick = () => {
      const l = loopRef.current;
      if (l && v.currentTime >= l.to) v.currentTime = Math.max(0, l.from);
      setTime(v.currentTime);
      if (!v.paused) raf = requestAnimationFrame(tick);
    };
    const onPlay = () => { setPlaying(true); raf = requestAnimationFrame(tick); };
    const onPause = () => { setPlaying(false); cancelAnimationFrame(raf); setTime(v.currentTime); };
    const onSeek = () => setTime(v.currentTime);
    const onMeta = () => { setDuration(v.duration || 0); if (v.videoWidth && v.videoHeight) setRatio(v.videoWidth / v.videoHeight); measure(); };
    v.addEventListener('play', onPlay); v.addEventListener('pause', onPause); v.addEventListener('seeked', onSeek);
    v.addEventListener('loadedmetadata', onMeta); v.addEventListener('ended', onPause);
    return () => {
      cancelAnimationFrame(raf);
      v.removeEventListener('play', onPlay); v.removeEventListener('pause', onPause); v.removeEventListener('seeked', onSeek);
      v.removeEventListener('loadedmetadata', onMeta); v.removeEventListener('ended', onPause);
    };
  }, [measure]);
  useEffect(() => { if (videoRef.current) videoRef.current.playbackRate = rate; }, [rate]);

  const seek = (t: number) => { const v = videoRef.current; if (v) { v.currentTime = Math.max(0, Math.min(t, (v.duration || t) - 0.01)); setTime(v.currentTime); } };
  const step = (d: number) => { videoRef.current?.pause(); seek(time + d); };
  const toggle = () => { const v = videoRef.current; if (!v || editing) return; if (v.paused) void v.play(); else v.pause(); };
  // 一覧の場面を押したら、その瞬間で止めて見せる（再生は進めない。見たいときは再生ボタンで）
  const jump = (e: MatchEvent) => {
    setOpenId((o) => (o === e.id ? o : e.id));
    setLoop(null);
    videoRef.current?.pause();
    seek(e.t);
  };

  // 部位を押して決める。none は「打っていない」（一覧から外す）
  const pickPart = (e: MarkedStrike, part: UserPart | null) => {
    if (e.added) void saveMarks(part === 'none' ? removeAdded(marks, e.id) : setAddedPart(marks, e.id, part));
    else void saveMarks(setMark(marks, { t: e.t, player: e.autoPlayer ?? e.player }, part));
  };
  // 当たり／外れを押して決める（外れ＝打ったが当たらなかった・受けられた）。もう一度押すと取り消し
  const pickHit = (e: MarkedStrike, hit: boolean | null) => {
    if (e.added) void saveMarks(setAddedHit(marks, e.id, hit));
    else void saveMarks(setHit(marks, { t: e.t, player: e.autoPlayer ?? e.player }, hit, !!e.twin));
  };
  // 技: AI の見立てに「合ってる」を押す（waza=見立て）か、ちがうときに選ぶ。もう一度押すと取り消し
  const pickWaza = (e: MarkedStrike, waza: WazaKey | null) => {
    if (e.added) void saveMarks(setAddedWaza(marks, e.id, waza));
    else void saveMarks(setWaza(marks, { t: e.t, player: e.autoPlayer ?? e.player }, waza, waza ? aiWaza(e, wazaModel).key : null));
  };
  // 外れのとき、何が起きたか
  const pickFail = (e: MarkedStrike, fail: FailKey | null) => {
    if (e.added) void saveMarks(setAddedFail(marks, e.id, fail));
    else void saveMarks(setFail(marks, { t: e.t, player: e.autoPlayer ?? e.player }, fail));
  };
  // 一覧の「消す」ボタン。打突でない候補を一覧から外す（相打ちは、消した選手の分だけ外す）。すぐ元に戻せる
  const [undoDel, setUndoDel] = useState<{ prev: StrikeMarks; label: string } | null>(null);
  const deleteStrike = (e: MarkedStrike) => {
    const key = { t: e.t, player: e.autoPlayer ?? e.player };
    const both = !e.added && marks.marks.some((x) => x.both && x.player === key.player && Math.abs(x.t - key.t) <= 0.25);
    const next = e.added ? removeAdded(marks, e.id) : both ? setStrikeWho(marks, key, (1 - e.player) as 0 | 1) : setMark(marks, key, 'none');
    setUndoDel({ prev: marks, label: `${fmtTime(e.t)} の${e.name}` });
    if (openId === e.id) setOpenId(null);
    if (confirmId === e.id) showConfirm(null);
    void saveMarks(next);
  };
  // 打った選手を入れ替える（音だけでは、どちらが打ったかは分からないため）
  const swapPlayer = (e: MarkedStrike) => {
    if (e.added) return;
    const auto = e.autoPlayer ?? e.player;
    void saveMarks(setBy(marks, { t: e.t, player: auto }, (1 - e.player) as 0 | 1));
    setOpenId(null);
  };
  // ---- どちらが打ったかを順に確かめる ----
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const confirmE = confirmId ? (events.find((e) => e.id === confirmId && e.kind === 'strike') as MarkedStrike | undefined) ?? null : null;
  const showConfirm = (e: MarkedStrike | null) => {
    if (!e) { setConfirmId(null); setLoop(null); videoRef.current?.pause(); return; }
    setConfirmId(e.id); setOpenId(null);
    const from = Math.max(0, e.t - 0.8), to = e.t + 0.6;
    setLoop({ from, to, id: e.id });
    seek(from);
    void videoRef.current?.play()?.catch(() => { /* 自動で再生できないときは、止めたまま見せる */ });
  };
  const nextUnsure = (after: MarkedStrike, skipId?: string) => unsure.find((x) => x.id !== after.id && x.id !== skipId && x.t > after.t) ?? unsure.find((x) => x.id !== after.id && x.id !== skipId) ?? null;
  const answerWho = (who: 0 | 1 | 'both' | 'none' | 'skip') => {
    const e = confirmE;
    if (!e) return;
    const key = { t: e.t, player: e.autoPlayer ?? e.player };
    if (who === 'none') void saveMarks(setMark(marks, key, 'none'));
    else if (who !== 'skip') void saveMarks(setStrikeWho(marks, key, who));
    showConfirm(nextUnsure(e));
  };
  const answerRef = useRef(answerWho); answerRef.current = answerWho;
  useEffect(() => {
    if (!confirmId) return;
    const h = (ev: KeyboardEvent) => {
      if ((ev.target as HTMLElement)?.tagName === 'INPUT' || (ev.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      const k = ev.key;
      const who = k === '1' ? 0 : k === '2' ? 1 : k === '3' ? 'both' : k === '0' ? 'none' : k === 'ArrowRight' ? 'skip' : null;
      if (k === 'Escape') { ev.preventDefault(); setConfirmId(null); setLoop(null); videoRef.current?.pause(); return; }
      if (who == null) return;
      ev.preventDefault(); answerRef.current(who);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [confirmId]);

  // 見逃した打突を、今の時刻に足す
  const addHere = (player: 0 | 1) => {
    videoRef.current?.pause();
    const next = addStrike(marks, time, player, null);
    void saveMarks(next);
    setOpenId(next.added[next.added.length - 1].id);
  };

  const checkSound = async () => {
    if ((videoRef.current?.duration || 0) > MAX_AUDIO_SEC) { setSound('big'); return; }
    setSound('loading');
    const db = await audioLevels(videoUrl, { maxBytes: MAX_AUDIO_BYTES });
    if (!db) { setSound('fail'); return; }
    setOnsets(audioOnsets(db, SOUND_STRIKE_RISE_DB, 0.5));
    setSound('done');
  };

  // ---- 骨格を直す ----
  const startEdit = () => {
    if (!frames?.length) return;
    videoRef.current?.pause();
    setLoop(null);
    setDraft(cloneFrames(frames));
    setHistory([]);
    setMsg(null);
    setEditing(true);
  };
  const cancelEdit = () => { setEditing(false); setDraft(null); setHistory([]); setAttachTo(null); setTapMark(null); setPlaceTo(null); };
  // 見失っている場面（0.5秒以上）。直している間は、直している途中の骨格で数え直す
  const lost = useMemo(() => [lostRuns(shown, 0, fps), lostRuns(shown, 1, fps)], [shown, fps, history.length]);   // eslint-disable-line react-hooks/exhaustive-deps
  // 次の見失いの場面へ飛び、その選手を「押して付ける」状態にする（あとは画面の人を1回押すだけ）
  const goLost = (k: 0 | 1) => {
    const src = editing ? draft : frames;
    if (!src?.length) return;
    const r = nextLostRun(lostRuns(src, k, fps), Math.min(frameIdx, src.length - 1));
    if (!r) return;
    if (!editing) startEdit();
    const mid = Math.round((r.from + r.to) / 2), t = (src[mid] as any)?.source_time_sec;
    videoRef.current?.pause();
    seek(typeof t === 'number' ? t : mid / fps);
    setTapMark(null); setAttachTo(k);
    setMsg({ ok: true, text: `${PLAYER[k]}を見失っている場面です（${((r.to - r.from + 1) / fps).toFixed(1)}秒間）。${PLAYER[k]}の体を押してください。写っていなければ ▶ で進めるか、もう一度「次の見失いへ」を押してください。` });
  };
  const toNorm = (ev: React.PointerEvent) => {
    const b = boxRef.current!.getBoundingClientRect(), r = rectRef.current;
    return { x: (ev.clientX - b.left - r.x) / r.w, y: (ev.clientY - b.top - r.y) / r.h };
  };
  // この人に骨格を付ける: ①②どちらに付けるかを選んでから、止めた画面の人を押す。
  // 押したコマから前後へ、見失うまでブラウザの中でその人の骨格を取り直して付ける（動画はどこにも送らない）
  const [attachTo, setAttachTo] = useState<0 | 1 | null>(null);
  const [attaching, setAttaching] = useState<number | null>(null);   // 進み具合（%）
  const [tapMark, setTapMark] = useState<{ x: number; y: number } | null>(null);   // 押した所（見つからなかったとき確かめる）
  const attachAt = async (p: { x: number; y: number }, k: 0 | 1) => {
    if (!draft) return;
    const tapIdx = Math.min(frameIdx, draft.length - 1);
    const times = draft.map((f, i) => (typeof (f as any).source_time_sec === 'number' ? (f as any).source_time_sec : i / fps));
    setAttaching(0); setMsg(null); setTapMark(p);
    let again = false;   // 人が見つからなかったときは、そのままもう一度押せるようにする
    try {
      const got = await trackPersonFromTap(videoUrl, times, tapIdx, p, { span: times.length, onProgress: setAttaching });
      if (!got.size) { setMsg({ ok: false, text: '押した所に人が見つかりませんでした（赤い丸が押した所です）。体の真ん中（胴のあたり）を押してください。' }); again = true; return; }
      setTapMark(null);
      const idx = [...got.keys()], from = Math.min(...idx), to = Math.max(...idx);
      const before: { pose: Pose | null; status: any; edited: boolean; hadStatus: boolean }[] = [];
      for (let i = from; i <= to; i++) {
        const f = draft[i];
        before.push({ pose: (f.poses as any)[k], status: Array.isArray(f.status) ? f.status[k] : undefined, edited: !!(f as any).edited, hadStatus: Array.isArray(f.status) });
        const got1 = got.get(i);
        if (!got1) continue;                       // 取れなかったコマは今のまま
        const { interpolated, ...pose } = got1;    // 短いすき間を前後からつないだコマは「推定」にする
        (f.poses as any)[k] = pose;
        if (!Array.isArray(f.status)) f.status = ['tracked', 'tracked'] as any;
        (f.status as any)[k] = interpolated ? 'interpolated' : 'tracked';
        (f as any).edited = true;
      }
      setHistory((h) => [...h, { type: 'erase', from, to, k, before }]);
      setMsg({ ok: true, text: `${PLAYER[k]}に骨格を付けました（${((to - from + 1) / fps).toFixed(1)}秒分）。よければ「保存」を押してください。` });
    } catch (e: any) {
      setMsg({ ok: false, text: `骨格を取れませんでした（${e?.message || 'このブラウザでは動きませんでした'}）。` });
    } finally { setAttaching(null); if (!again) setAttachTo(null); force((n) => n + 1); }
  };

  // AIで直す: 今のコマの骨格の人を、AIが前後 aiSec 秒ぶん取り直す（押す場所は、今の骨格の体の真ん中を使う）。
  //  ・fromPose=false … 今のコマもAIが取り直す（だいたいの骨格を作る）
  //  ・fromPose=true  … 今のコマの形（手で直した形）はそのままにして、その形からAIが前後の続きを作る
  // 人が直したコマはどちらでも変えず、AIはそこで形を合わせ直して先へ進む
  const [aiSec, setAiSec] = useState(3);   // 0 は「見失うまで」
  const aiFix = async (k: 0 | 1, fromPose: boolean) => {
    if (!draft || attaching != null) return;
    const i = Math.min(frameIdx, draft.length - 1);
    const here: any = posesOf(draft[i])[k];
    const cur: Pose | null = here && !here.position_only ? here : null;
    // 人が直したコマは取り直さない（その形から続きを作る）
    const useSeed = !!cur && (fromPose || isKeyed(draft[i], k));
    if (fromPose && !cur) { setMsg({ ok: false, text: `このコマには${PLAYER[k]}の骨格がありません。先に「細かく直す」で形を作ってください。` }); return; }
    const maxLook = Math.round(fps);   // 今のコマに無ければ、前後1秒までの骨格の場所を使う
    const a = nearestPose(draft, i, k, -1), b = nearestPose(draft, i, k, 1);
    const nearP = [a, b].filter((x): x is { index: number; pose: Pose } => !!x && Math.abs(x.index - i) <= maxLook).sort((x, y) => Math.abs(x.index - i) - Math.abs(y.index - i))[0];
    const base: any = cur ?? nearP?.pose;
    const mid = (p: any, q: any) => (p && q ? { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } : null);
    const sh = mid(base?.left_shoulder, base?.right_shoulder), hp = mid(base?.left_hip, base?.right_hip);
    const tap = mid(sh, hp) ?? hp ?? sh;
    if (!tap) { setMsg({ ok: false, text: `近くのコマに${PLAYER[k]}の骨格が無いので、AIがどの人か分かりません。下の「この人を${PLAYER[k]}にする」を押してから、その人の体を押してください。` }); return; }
    const times = draft.map((f, n) => (typeof (f as any).source_time_sec === 'number' ? (f as any).source_time_sec : n / fps));
    const span = aiSec ? Math.max(1, Math.round(aiSec * fps)) : times.length;
    setAttachTo(null); setTapMark(null); setAttaching(0); setMsg(null);
    try {
      const got = await trackPersonFromTap(videoUrl, times, i, tap, {
        span, onProgress: setAttaching, keepSides: true,
        seed: useSeed ? cur : null, anchors: keyedPoses(draft, k), carry: Math.round(0.5 * fps),
      });
      if (!got.size) { setMsg({ ok: false, text: `AIが${PLAYER[k]}を見つけられませんでした。このコマを「細かく直す」で手で直してから、「この形からAIが続きを作る」を押してください。` }); return; }
      const e = applyTracked(draft, k, got, useSeed ? i : undefined);
      if (!e) { setMsg({ ok: false, text: useSeed ? 'AIは前後のコマで同じ人を見つけられませんでした。1コマ進めて形を直し、もう一度押してください。' : '直せるコマがありませんでした（人が直したコマは変えません）。' }); return; }
      setHistory((h) => [...h, e]);
      setMsg({ ok: true, text: useSeed
        ? `このコマの形から、AIが${PLAYER[k]}の前後 ${e.count} コマ（${(e.count / fps).toFixed(1)}秒分）を作りました。◀ ▶ で確かめ、合わないコマを手で直して、もう一度押すとそこから作り直します。`
        : `AIが${PLAYER[k]}の骨格を ${e.count} コマ（${(e.count / fps).toFixed(1)}秒分）取り直しました。まだ合わないコマは「細かく直す」で手で直し、「この形からAIが続きを作る」を押してください。だめなら「1つ戻す」。` });
    } catch (err: any) {
      setMsg({ ok: false, text: `AIで直せませんでした（${err?.message || 'このブラウザでは動きませんでした'}）。` });
    } finally { setAttaching(null); force((n) => n + 1); }
  };

  const onDown = (ev: React.PointerEvent) => {
    if (!editing || !draft) return;
    if (attaching != null) return;   // AIが骨格を取っている間は動かさない
    if (placeTo != null) { placeAt(toNorm(ev), placeTo); return; }
    if (attachTo != null) { if (attaching == null) void attachAt(toNorm(ev), attachTo); return; }
    const i = Math.min(frameIdx, draft.length - 1), f = draft[i], r = rectRef.current, p = toNorm(ev);
    let best: { k: number; joint: string; d: number } | null = null;
    // 細かく直すときは、つかめる範囲をせまくし、直している選手の関節を先につかむ（重なった所で相手をつかまない）
    const reach = fine ? 18 : 28;
    posesOf(f).forEach((pose, k) => {
      if (!pose || (fine && (pose as any).position_only)) return;
      for (const j of JOINTS) {
        const q = pose[j];
        if (!q) continue;
        const d = Math.hypot((q.x - p.x) * r.w, (q.y - p.y) * r.h) + (fine && k !== fineK ? reach / 2 : 0);
        if (d < reach && (!best || d < best.d)) best = { k, joint: j, d };
      }
    });
    if (fine && !best) {
      const cur: any = posesOf(f)[fineK];
      if (!whole && sel && sel.k === fineK && cur && !cur.position_only && !cur[sel.joint]) {
        // 無かった関節を、押した所に置く
        const e = editWithSpread(draft, fineK, i, placeJoint(cur, sel.joint, p.x, p.y), 0);
        setHistory((h) => [...h, e]); force((n) => n + 1);
      } else if (viewRef.current.z > 1) {
        panRef.current = { x: ev.clientX, y: ev.clientY };
        (ev.target as Element).setPointerCapture?.(ev.pointerId);
      }
      return;
    }
    if (!best) return;
    const b = best as { k: number; joint: string };
    if (fine) {
      setFineK(b.k as 0 | 1); setSel({ k: b.k as 0 | 1, joint: b.joint });
      if (whole) {
        // 体ぜんぶを引っぱる（離したときに、動いていれば「1つ戻す」に入れる）
        const entry = editRange(draft, b.k, i, i, (pose) => (pose ? { pose: structuredClone(pose), status: Array.isArray(f.status) ? (f.status as any)[b.k] : undefined } : undefined));
        bodyRef.current = { i, k: b.k, last: p, entry, moved: false };
        (ev.target as Element).setPointerCapture?.(ev.pointerId);
        return;
      }
    }
    const q = (f.poses as any)[b.k][b.joint];
    dragRef.current = { i, k: b.k, joint: b.joint, before: { x: q.x, y: q.y, visibility: q.visibility }, wasEdited: !!(f as any).edited };
    (ev.target as Element).setPointerCapture?.(ev.pointerId);
  };
  const onMove = (ev: React.PointerEvent) => {
    if (panRef.current) {   // 拡大した画面を動かす
      const r = rectRef.current, v = viewRef.current;
      viewRef.current = { z: v.z, cx: v.cx - (ev.clientX - panRef.current.x) / r.w, cy: v.cy - (ev.clientY - panRef.current.y) / r.h };
      panRef.current = { x: ev.clientX, y: ev.clientY };
      measure();
      return;
    }
    const body = bodyRef.current;
    if (body && draft) {
      const p = toNorm(ev), fr: any = draft[body.i];
      fr.poses[body.k] = shiftPose(fr.poses[body.k], p.x - body.last.x, p.y - body.last.y);
      body.last = p; body.moved = true;
      force((n) => n + 1);
      return;
    }
    const d = dragRef.current;
    if (!d || !draft) return;
    const p = toNorm(ev);
    const q = (draft[d.i].poses as any)[d.k][d.joint];
    q.x = Math.max(0, Math.min(1, p.x)); q.y = Math.max(0, Math.min(1, p.y)); q.visibility = 1;
    (draft[d.i] as any).edited = true;
    force((n) => n + 1);
  };
  const onUp = () => {
    panRef.current = null;
    const body = bodyRef.current;
    if (body) {
      bodyRef.current = null;
      if (draft && body.entry.type === 'erase') {
        // いったん押す前に戻してから、動かした分を前後のコマにも広げて入れ直す（押しただけなら何も変えない）
        const b0 = body.entry.before[0], fr: any = draft[body.i], next = fr.poses[body.k];
        fr.poses[body.k] = b0.pose;
        if (!b0.hadStatus) delete fr.status; else fr.status[body.k] = b0.status;
        if (!b0.edited) delete fr.edited;
        if (body.moved && next) { const e = editWithSpread(draft, body.k, body.i, next, radius); setHistory((h) => [...h, e]); }
        force((n) => n + 1);
      }
      return;
    }
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    if (!draft) return;
    const fr: any = draft[d.i], q = fr.poses[d.k][d.joint];
    if (q.x === d.before.x && q.y === d.before.y) return;   // 押しただけ
    // 動かした分を、前後のコマにも（離れるほど弱く）広げる
    const next = structuredClone(fr.poses[d.k]);
    Object.assign(q, d.before);
    if (!d.wasEdited) delete fr.edited;
    const e = editWithSpread(draft, d.k, d.i, next, radius);
    setHistory((h) => [...h, e]);
    force((n) => n + 1);
  };
  // ①②の入れ替わり・別人への乗り移りを、前後のコマのつながりで自動で直す（fixTracks.ts）。
  // 正解のある試合6本では①②の向きがかえって悪くなった（すれ違いでも入れ替える）ので、全員には自動でかけず、
  // 見て良ければ保存・悪ければ「1つ戻す」で戻す使い方にする
  const autoFix = () => {
    if (!draft) return;
    const before = cloneFrames(draft);
    const fixed = fixTracks(cloneFrames(draft)) as Frame[];
    // 「自分だけ」の分析なら、②に移った相手の骨格は腰の位置だけに戻す（同意のない相手の骨格は残さない）
    if (before.some((f) => (posesOf(f)[1] as any)?.position_only)) opponentPositionOnly(fixed);
    fixed.forEach((f, i) => { if (JSON.stringify(posesOf(f)) !== JSON.stringify(posesOf(before[i]))) (f as any).edited = true; });
    setDraft(fixed);
    setHistory((h) => [...h, { type: 'whole', before }]);
    setMsg({ ok: true, text: '①②の入れ替わりを自動で直しました。動画を動かして確かめ、よければ「保存」、だめなら「1つ戻す」を押してください。' });
  };
  // sec を渡すと、そのコマから sec 秒分だけ入れ替える（0 ならそのコマだけ）。渡さなければ最後まで
  const swapFrom = (sec?: number) => {
    if (!draft) return;
    const from = Math.min(frameIdx, draft.length - 1);
    const to = sec == null ? draft.length - 1 : Math.min(draft.length - 1, from + Math.max(0, Math.round(sec * fps) - 1));
    const wasEdited = draft.slice(from, to + 1).map((f) => !!(f as any).edited);
    for (let i = from; i <= to; i++) swapFrame(draft[i]);
    setHistory((h) => [...h, { type: 'swap', from, to, wasEdited }]);
    force((n) => n + 1);
  };
  // まちがった骨格を消す。delRange: 0 このコマ／1・3 ここから何秒／'end' ここから最後まで／'all' 動画ぜんぶ
  const [delRange, setDelRange] = useState<0 | 1 | 3 | 'end' | 'all'>(0);
  const erase = (k: number) => {
    if (!draft) return;
    const i = Math.min(frameIdx, draft.length - 1), last = draft.length - 1;
    const from = delRange === 'all' ? 0 : i;
    const to = delRange === 'all' || delRange === 'end' ? last : Math.min(last, i + Math.max(0, Math.round(delRange * fps) - 1));
    if (delRange === 'all' && !window.confirm(`${PLAYER[k]}の骨格を、動画ぜんぶで消します。よろしいですか？（「1つ戻す」で戻せます）`)) return;
    const e = eraseRange(draft, k, from, to);
    if (!e) { setMsg({ ok: false, text: `消す所に${PLAYER[k]}の骨格はありません。` }); return; }
    setHistory((h) => [...h, e]);
    setMsg({ ok: true, text: `${PLAYER[k]}の骨格を ${e.count} コマ（${(e.count / fps).toFixed(1)}秒分）消しました。まちがえたら「1つ戻す」。消した所は「自分で作る」か「この人を${PLAYER[k]}にする」で付け直せます。` });
    force((n) => n + 1);
  };
  // 骨格を自分で作る: ①②を選んでから、止めた画面で選手の腰のあたりを押すと、立った形をそこに置く。
  // そのあと「体ぜんぶ」で重ね、関節を1つずつ合わせる（細かく直す）
  const [placeTo, setPlaceTo] = useState<0 | 1 | null>(null);
  const placeAt = (p: { x: number; y: number }, k: 0 | 1) => {
    if (!draft) return;
    const i = Math.min(frameIdx, draft.length - 1), v = videoRef.current;
    const had: any = posesOf(draft[i])[k];
    const h = poseHeight(had && !had.position_only ? had : null) ?? poseHeight(posesOf(draft[i])[1 - k]) ?? poseHeight(nearestPose(draft, i, k, -1)?.pose) ?? poseHeight(nearestPose(draft, i, k, 1)?.pose) ?? 0.45;
    const e = editWithSpread(draft, k, i, standingPose(Math.max(0, Math.min(1, p.x)), Math.max(0, Math.min(1, p.y)), h, v && v.videoHeight ? v.videoWidth / v.videoHeight : ratio), 0);
    setHistory((hh) => [...hh, e]);
    setPlaceTo(null); setAttachTo(null); setFine(true); setFineK(k); setSel(null); setTweenFrom(null); setWhole(true);
    setMsg({ ok: true, text: `${PLAYER[k]}の立った形を置きました。丸を引っぱって体ぜんぶを選手に重ね、「体を大きく・小さく」で大きさを合わせてから、「関節を1つずつ」で合わせてください。できたら「${PLAYER[k]}: 保存して、ここから追う」を押します。` });
    force((n) => n + 1);
  };
  // 自分で作った（直した）今のコマの形を保存し、そこからその選手だけを、見失うまで前後へ追う。
  // 追い方は別の人へ乗り移らない決まり（lib/poseEdit.ts の pickFollow）。相手の骨格のほうに近い人は選ばない。
  // 長く追えるのは、分析のときにサーバーが取った骨格の上だけ（ブラウザのAIだけでは約1秒まで）。
  // 人が作った・直したコマは変えない。追い終わったら、もう一度保存する
  const trackFromHere = async (k: 0 | 1) => {
    if (!draft || !frames || attaching != null || saving) return;
    const i = Math.min(frameIdx, draft.length - 1);
    const here: any = posesOf(draft[i])[k];
    if (!here || here.position_only) { setMsg({ ok: false, text: `このコマには${PLAYER[k]}の骨格がありません。先に「${PLAYER[k]}を自分で作る」で形を作ってください。` }); return; }
    const added: Edit[] = [];
    if (!isKeyed(draft[i], k)) added.push(editWithSpread(draft, k, i, clonePose(here), 0));   // 今の形を「人が作ったコマ」にする
    const seed = posesOf(draft[i])[k] as Pose;
    const mid = (p: any, q: any) => (p && q ? { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } : null);
    const sh = mid((seed as any).left_shoulder, (seed as any).right_shoulder), hp = mid((seed as any).left_hip, (seed as any).right_hip);
    const tap = mid(sh, hp) ?? hp ?? sh;
    if (!tap) { setMsg({ ok: false, text: '肩か腰の関節がありません。肩と腰を置いてから押してください。' }); return; }
    setPlaceTo(null); setAttachTo(null); setTapMark(null);
    if (added.length) setHistory((h) => [...h, ...added]);
    // 分析のときにサーバーが取った骨格（直す前の①②。前後からつないだ推定は除く）も、追うときの候補にする
    const extra = new Map<number, any[]>();
    (orig ?? frames).forEach((f, n) => {
      const ps = posesOf(f).filter((q: any, j) => q && !q.position_only && (f.status as any)?.[j] !== 'interpolated');
      if (ps.length) extra.set(n, ps.map((q) => clonePose(q as Pose)));
    });
    if (!(await persist(draft))) return;
    const times = draft.map((f, n) => (typeof (f as any).source_time_sec === 'number' ? (f as any).source_time_sec : n / fps));
    const avoid = new Map<number, any>();
    draft.forEach((f, n) => { const o: any = posesOf(f)[1 - k]; if (o) avoid.set(n, o); });
    setAttaching(0);
    try {
      const got = await trackPersonFromTap(videoUrl, times, i, tap, {
        span: times.length, onProgress: setAttaching, keepSides: true, strict: true, avoid, extra,
        seed, anchors: keyedPoses(draft, k), carry: Math.round(0.5 * fps),
      });
      const e = applyTracked(draft, k, got, i);
      if (!e) { setMsg({ ok: false, text: `作った形は保存しました。前後のコマでは${PLAYER[k]}を見つけられませんでした。1コマ進めて形を作り、もう一度押してください。` }); return; }
      setHistory((h) => [...h, e]);
      const idx = [...got.keys()], from = Math.min(...idx), to = Math.max(...idx);
      const saved = await persist(draft);
      const tOf = (n: number) => fmtTime(times[n] ?? n / fps);
      setMsg({ ok: saved, text: `${saved ? '保存しました。' : ''}作った形から${PLAYER[k]}を ${tOf(from)}〜${tOf(to)}（${e.count} コマ）追いました。◀ ▶ で確かめ、ずれたコマはそこで形を直して、もう一度「保存して、ここから追う」を押すと、そこから追い直します（直したコマは変えません）。${to < draft.length - 1 || from > 0 ? `${[from > 0 ? tOf(from) : '', to < draft.length - 1 ? tOf(to) : ''].filter(Boolean).join(' と ')} で見失って止めました（別の人に付けないため）。続きは、止まった先のコマで選手の形を作って、もう一度押してください。` : ''}` });
    } catch (err: any) {
      setMsg({ ok: false, text: `作った形は保存しましたが、追えませんでした（${err?.message || 'このブラウザでは動きませんでした'}）。` });
    } finally { setAttaching(null); force((n) => n + 1); }
  };
  const undo = () => {
    if (!draft || !history.length) return;
    const e = history[history.length - 1];
    const setEdited = (f: Frame, v: boolean) => { if (v) (f as any).edited = true; else delete (f as any).edited; };
    if (e.type === 'move') { Object.assign((draft[e.i].poses as any)[e.k][e.joint], e.before); setEdited(draft[e.i], e.wasEdited); }
    else if (e.type === 'swap') for (let i = e.from; i <= (e.to ?? draft.length - 1); i++) { swapFrame(draft[i]); setEdited(draft[i], e.wasEdited[i - e.from]); }
    else if (e.type === 'whole') setDraft(e.before);
    else {
      e.before.forEach((b, n) => {
        const f = draft[e.from + n];
        (f.poses as any)[e.k] = b.pose;
        if (!b.hadStatus) delete (f as any).status; else (f.status as any)[e.k] = b.status;
        setEdited(f, b.edited);
      });
      undoKey(draft, e);
    }
    setHistory((h) => h.slice(0, -1));
    force((n) => n + 1);
  };
  // 前後へ広げるコマ数
  const radius = Math.max(0, Math.round(spread * fps));
  // 直す前と違うコマの数（①②）
  const changed = useMemo(() => {
    const base = orig ?? (editing ? frames : null), now = editing ? draft : frames;
    return base && now ? [countChanged(base, now, 0), countChanged(base, now, 1)] : null;
  }, [orig, frames, draft, editing, history.length]);   // eslint-disable-line react-hooks/exhaustive-deps
  // ---- 細かく直す ----
  // 「自分だけ」の分析では、相手②は腰の位置だけ（同意のない相手の骨格は作らない）ので、①だけ直せる
  const finePlayers = useMemo<(0 | 1)[]>(() => (frames?.some((f) => (posesOf(f)[1] as any)?.position_only) ? [0] : [0, 1]), [frames]);
  const setZoom = (z: number, c?: { x: number; y: number }) => {
    viewRef.current = { z: Math.max(1, Math.min(6, z)), cx: c?.x ?? viewRef.current.cx, cy: c?.y ?? viewRef.current.cy };
    measure();
  };
  // 直すのをやめた・保存したら、拡大と選んだ関節を戻す
  useEffect(() => {
    if (editing && fine) return;
    setSel(null); setTweenFrom(null); setWhole(false);
    if (!editing) setFine(false);
    if (viewRef.current.z !== 1) { viewRef.current = { z: 1, cx: 0.5, cy: 0.5 }; measure(); }
  }, [editing, fine, measure]);
  const startFine = () => { if (!editing) startEdit(); setFine(true); setFineK(0); setAttachTo(null); };
  /** 今のコマの、直している選手の骨格を書き換える */
  const fineEdit = (fn: (pose: Pose) => Pose | null, k: 0 | 1 = fineK) => {
    if (!draft) return;
    const i = Math.min(frameIdx, draft.length - 1);
    const cur: any = posesOf(draft[i])[k];
    if (!cur || cur.position_only) return;
    const next = fn(cur);
    if (!next) return;
    const e = editWithSpread(draft, k, i, next, radius);
    setHistory((h) => [...h, e]);
    force((n) => n + 1);
  };
  // 左右の取り違えを直す（腕・脚・両方）。lrSec 秒分のコマをまとめて入れ替える（0 ならこのコマだけ）
  const swapLR = (part: SidePart) => {
    if (!draft) return;
    const i = Math.min(frameIdx, draft.length - 1), to = Math.min(draft.length - 1, i + Math.max(0, Math.round(lrSec * fps) - 1));
    const e = editRange(draft, fineK, i, to, (p, _j, st) => (p && !(p as any).position_only ? { pose: swapSides(p, part), status: st ?? 'tracked' } : undefined));
    setHistory((h) => [...h, e]);
    setMsg({ ok: true, text: `${PLAYER[fineK]}の${part === 'arms' ? '腕' : part === 'legs' ? '脚' : '腕と脚'}の左右を入れ替えました（${to - i + 1} コマ）。` });
    force((n) => n + 1);
  };
  // 1回で動かす量は、動画の画素で数える（細かく＝1つ分・大きく＝5つ分）
  const nudge = (dx: number, dy: number, mul = stepPx) => {
    const v = videoRef.current, r = rectRef.current, z = viewRef.current.z;
    const ux = mul / (v?.videoWidth || r.w / z || 1000), uy = mul / (v?.videoHeight || r.h / z || 1000);
    if (whole) fineEdit((p) => shiftPose(p, dx * ux, dy * uy));
    else if (sel && sel.k === fineK) fineEdit((p) => (p[sel.joint] ? shiftJoint(p, sel.joint, dx * ux, dy * uy) : null));
  };
  const centerOn = () => {
    if (!draft) return;
    const p: any = posesOf(draft[Math.min(frameIdx, draft.length - 1)])[fineK];
    const j = (sel && sel.k === fineK && p?.[sel.joint]) || p?.left_hip || p?.nose;
    if (j) setZoom(Math.max(2, viewRef.current.z), { x: j.x, y: j.y });
  };
  const copyFrom = (dir: -1 | 1) => {
    if (!draft) return;
    const i = Math.min(frameIdx, draft.length - 1), got = nearestPose(draft, i, fineK, dir);
    if (!got) { setMsg({ ok: false, text: `${dir < 0 ? '前' : '次'}のコマに${PLAYER[fineK]}の骨格がありません。` }); return; }
    const e = editWithSpread(draft, fineK, i, clonePose(got.pose), 0);
    setHistory((h) => [...h, e]);
    setMsg({ ok: true, text: `${Math.abs(got.index - i)}コマ${dir < 0 ? '前' : '先'}の${PLAYER[fineK]}の形を写しました。丸を動かして合わせてください。` });
    force((n) => n + 1);
  };
  const standHere = () => {
    if (!draft) return;
    const i = Math.min(frameIdx, draft.length - 1), v = videoRef.current, view = viewRef.current;
    const h = poseHeight(posesOf(draft[i])[1 - fineK]) ?? poseHeight(nearestPose(draft, i, fineK, -1)?.pose) ?? 0.45;
    const e = editWithSpread(draft, fineK, i, standingPose(view.cx, view.cy, h, v && v.videoHeight ? v.videoWidth / v.videoHeight : ratio), 0);
    setHistory((hh) => [...hh, e]); setWhole(true);
    setMsg({ ok: true, text: `${PLAYER[fineK]}の立った形を画面の真ん中に置きました。「体ぜんぶ」で選手に重ねてから、関節を1つずつ合わせてください。` });
    force((n) => n + 1);
  };
  const tweenHere = () => {
    if (!draft || !tweenFrom) return;
    const i = Math.min(frameIdx, draft.length - 1);
    const e = tweenFrom.k === fineK ? tweenRange(draft, fineK, tweenFrom.i, i) : null;
    if (!e) { setMsg({ ok: false, text: '始まりと今のコマの間に、つなぐコマがありません（始まりから2コマ以上はなれた、骨格のあるコマで押してください）。' }); return; }
    setHistory((h) => [...h, e]); setTweenFrom(null);
    setMsg({ ok: true, text: `${PLAYER[fineK]}の間の ${e.to - e.from + 1} コマをなめらかにつなぎました。◀ ▶ で確かめてください。` });
    force((n) => n + 1);
  };
  // キーボード: 矢印で動かす（Shift で大きく）、, . で1コマ戻る・進む
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    // Ctrl+Z（Mac は ⌘Z）で1つ戻す
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); if (attaching == null) undo(); return; }
    if (!fine) return;
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
    if (d && (whole || sel)) { e.preventDefault(); nudge(d[0], d[1], e.shiftKey ? 5 : stepPx); }
    else if (e.key === ',') step(-1 / fps);
    else if (e.key === '.') step(1 / fps);
  };
  useEffect(() => {
    if (!editing) return;
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [editing]);

  const recountFrom = (fr: Frame[]) => {
    try { setRecount({ left: analyzeMatch(fr, fps, 0), right: analyzeMatch(fr, fps, 1) }); } catch { setRecount(null); }
  };
  // 骨格をこの端末に保存する（直している途中でも呼べる。画面の骨格は写しを持つので、続きを直しても保存した分は変わらない）
  const persist = async (d: Frame[]): Promise<boolean> => {
    if (!frames) return false;
    setSaving(true);
    try {
      await saveEditedSkeleton(analysis, frames, d);
      const base = orig ?? frames, kept = cloneFrames(d);
      setOrig(base);
      // 直した所（直す前と後の骨格の数字だけ。動画は送らない）を、骨格のAIを学び直す材料として集める
      syncPoseFixes(analysis.id, base, kept, fps);
      setFrames(kept);
      recountFrom(kept);
      setHasOriginal(true);
      onSkeletonChange?.(kept);
      return true;
    } catch (e: any) {
      setMsg({ ok: false, text: `保存できませんでした（${e?.name === 'QuotaExceededError' ? '端末の空き容量が足りません' : 'この端末・このブラウザでは保存できません'}）。直した内容はまだ画面に残っています。` });
      return false;
    } finally { setSaving(false); }
  };
  const save = async (): Promise<boolean> => {
    if (!draft || !frames) return false;
    if (!(await persist(draft))) return false;
    setEditing(false); setDraft(null); setHistory([]);
    setMsg({ ok: true, text: '直した骨格を保存しました。この骨格で打突を数え直しました。点数とAIコメントは「採点・AIコメントを計算し直す」を押すと変わります。' });
    return true;
  };
  // 完成: 今の骨格を保存し、その骨格で技の点・総合点を計算し直して、AIコメントを書き直す（AIを1回使う）
  const finish = async () => {
    if (!draft || !frames || saving || rescoring || attaching != null) return;
    if (!window.confirm('この骨格で完成にします。保存して、この骨格で採点し直し、AIコメントを書き直します（AIを1回使います）。よろしいですか？')) return;
    const done = draft;
    if (history.length && !(await save())) return;
    if (!history.length) { setEditing(false); setDraft(null); }
    await rescore(done, history.length > 0 || hasOriginal);
  };
  const restore = async () => {
    if (!window.confirm('直す前の骨格に戻しますか？ 直した内容は消えます。')) return;
    try {
      const o = await restoreOriginalSkeleton(analysis);
      if (!o) return;
      setFrames(o); setRecount(null); setHasOriginal(false); setOrig(null); setCompare(false); onSkeletonChange?.(o);
      syncPoseFixes(analysis.id, o, o, fps);
      setMsg({ ok: true, text: rescored ? '元の骨格に戻しました。点数は直した骨格のままなので、「採点・AIコメントを計算し直す」を押してください。' : '元の骨格に戻しました。' });
    } catch { setMsg({ ok: false, text: '元に戻せませんでした。' }); }
  };

  // 直した（または戻した）骨格で、技の点・総合・コーチコメントを計算し直す。AIコメントは中身が変わるので書き直される
  const sdNow = useMemo(() => { try { return JSON.parse(sdRef.current || '{}'); } catch { return {}; } }, [analysis, rescoring]);   // eslint-disable-line react-hooks/exhaustive-deps
  const rescored = !!sdNow?.skeletonFix?.rescored;
  // fr を渡したとき（「完成」）は確かめずに、その骨格で計算し直す
  const rescore = async (fr?: Frame[], edited = hasOriginal) => {
    const use = fr ?? frames;
    if (!use?.length) return;
    if (!fr && !window.confirm('今の骨格で、技の点・総合点・コメントを計算し直します。AIコメントも書き直されます（AIを1回使います）。よろしいですか？')) return;
    setRescoring(true);
    try {
      const r = await rescoreAnalysis({ ...analysis, score_details: sdRef.current }, use, edited);
      sdRef.current = r.analysis.score_details;
      onAnalysisChange?.(r.analysis);
      const d = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? '' : `${a} → ${b}点`);
      setMsg({ ok: true, text: `${fr ? '完成にしました。この骨格で' : ''}計算し直しました。技 ${d(r.before.gi, r.after.gi)}・総合 ${d(r.before.total, r.after.total)}。AIコメントはこのあと書き直されます（「AIコーチ（技）」に出ます）。` });
      if (fr) setTimeout(() => document.getElementById('ai-comment-gi')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 600);
    } catch (e: any) {
      setMsg({ ok: false, text: `計算し直せませんでした（${e?.message || '保存できませんでした'}）。点数は前のままです。` });
    } finally { setRescoring(false); }
  };

  const hasSkel = !!frames?.length;
  const curPoses = posesOf(shown?.[Math.min(frameIdx, (shown?.length || 1) - 1)]);

  return (
    <div className="bg-white rounded-2xl border border-stone-100 p-3 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="font-bold text-stone-900">試合ビューア</h3>
        <p className="text-[11px] text-stone-500">
          <span style={{ color: TEXT_COLORS[0] }} className="font-bold">① 緑</span>・<span style={{ color: TEXT_COLORS[1] }} className="font-bold">② 水色</span>（画面の左右とは限りません）
        </p>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        {/* 動画（スマホでは上に固定） */}
        {/* スマホでは contents にして、固定する動画が一覧の上まで効くようにする（固定は親の箱の中でしか効かない） */}
        <div className="contents lg:block lg:col-span-2 min-w-0">
          {/* スマホでは動画と再生ボタンだけを上に固定する（一覧を押しても動画が見える） */}
          <div className="sticky top-[calc(56px+env(safe-area-inset-top))] md:top-14 lg:static z-30 bg-white -mx-3 px-3 sm:mx-0 sm:px-0 pb-1">
          <div className="bg-black rounded-xl overflow-hidden">
            <div ref={boxRef} className="relative w-full max-h-[45vh] lg:max-h-[70vh] mx-auto overflow-hidden" style={{ aspectRatio: `${ratio}` }}>
              <video ref={videoRef} src={videoUrl} className="absolute inset-0 w-full h-full object-contain" playsInline preload="metadata" onClick={toggle}
                style={viewRef.current.z > 1 ? { left: rectRef.current.x, top: rectRef.current.y, width: rectRef.current.w, height: rectRef.current.h, right: 'auto', bottom: 'auto', maxWidth: 'none' } : undefined} />
              <canvas
                ref={canvasRef}
                className={`absolute inset-0 ${editing ? (attachTo != null || placeTo != null ? 'cursor-crosshair touch-none' : 'cursor-grab touch-none') : 'pointer-events-none'}`}
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
              />
              {editing && <span className="pointer-events-none absolute left-2 top-2 rounded bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">{fine ? `細かく直しています${sel && !whole ? `（${PLAYER[sel.k]} ${JOINT_JP[sel.joint]}）` : whole ? `（${PLAYER[fineK]} 体ぜんぶ）` : ''}` : '骨格を直しています'}</span>}
            </div>
            {/* 時間の帯（出来事の印つき） */}
            <div className="bg-stone-900 px-2 pt-2 pb-1.5">
              <div className="relative h-5 cursor-pointer" onClick={(e) => {
                const b = e.currentTarget.getBoundingClientRect();
                if (duration) seek(((e.clientX - b.left) / b.width) * duration);
              }}>
                <div className="absolute inset-x-0 top-2 h-1 rounded-full bg-stone-700" />
                <div className="absolute left-0 top-2 h-1 rounded-full bg-brand-500" style={{ width: `${duration ? (time / duration) * 100 : 0}%` }} />
                {duration > 0 && events.map((e) => e.kind === 'tsuba' ? (
                  <div key={e.id} className="absolute top-1.5 h-2 rounded-sm bg-purple-400/70" style={{ left: `${(e.t / duration) * 100}%`, width: `${Math.max(0.5, ((e.end - e.t) / duration) * 100)}%` }} />
                ) : (
                  <div key={e.id} className="absolute top-0 h-5 w-0.5" style={{ left: `${(e.t / duration) * 100}%`, background: POSE_COLORS[e.player], opacity: activeId === e.id ? 1 : 0.7 }} />
                ))}
              </div>
              {/* ①の技を読めていない区間（色で理由） */}
              {duration > 0 && bands.length > 0 && (
                <div className="relative mt-0.5 h-1.5" data-testid="read-bands" title="①の技を読めていない区間（色は理由）">
                  {bands.map((b, i) => (
                    <div key={i} className="absolute top-0 h-1.5" style={{ left: `${(b.from / duration) * 100}%`, width: `${Math.max(0.3, ((b.to - b.from) / duration) * 100)}%`, background: READ_COLOR[b.code] }} />
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1 pt-1 text-white">
                <button onClick={toggle} disabled={editing} className="grid h-9 w-9 place-items-center rounded hover:bg-stone-800 disabled:opacity-40" aria-label={playing ? '止める' : '再生'}>
                  {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </button>
                <button onClick={() => step(-1 / fps)} className="grid h-9 w-9 place-items-center rounded hover:bg-stone-800" aria-label="1コマ戻る"><ChevronLeft className="h-4 w-4" /></button>
                <button onClick={() => step(1 / fps)} className="grid h-9 w-9 place-items-center rounded hover:bg-stone-800" aria-label="1コマ進む"><ChevronRight className="h-4 w-4" /></button>
                <button onClick={() => setRate((r) => (r === 1 ? 0.5 : r === 0.5 ? 0.25 : 1))} className="h-9 rounded px-2 text-xs hover:bg-stone-800">{rate}倍</button>
                {loop && <button onClick={() => setLoop(null)} className="flex h-9 items-center gap-1 rounded px-2 text-xs text-amber-300 hover:bg-stone-800"><Repeat className="h-3.5 w-3.5" />くり返しを止める</button>}
                <span className="ml-auto text-xs tabular-nums text-stone-300">{fmtTime(time)} / {fmtTime(duration)}</span>
              </div>
            </div>
          </div>
          </div>

          {/* 骨格の表示・直す */}
          <div className="flex flex-wrap items-center gap-1.5 pt-2">
            {hasSkel ? (
              !editing ? (
                <>
                  <label className="flex items-center gap-1 text-xs text-stone-600">
                    <input type="checkbox" checked={showSkel} onChange={(e) => setShowSkel(e.target.checked)} /> 骨格を表示<span className="text-[11px] text-stone-500">（点線＝前後からつないだ推定）</span>
                  </label>
                  <label className="flex items-center gap-1 text-xs text-stone-600" title="面・小手・胴・突きの的、打つ人と相手、候補ごとの点、部位不明の理由を出します">
                    <input type="checkbox" checked={debug} onChange={(e) => setDebug(e.target.checked)} /> 部位の判定を見る
                  </label>
                  <button onClick={startEdit} className="flex h-8 items-center gap-1 rounded-lg border border-stone-200 px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-50">
                    <Pencil className="h-3.5 w-3.5" /> 骨格を直す
                  </button>
                  <button onClick={startFine} data-testid="fine-start" className="flex h-8 items-center gap-1 rounded-lg border border-stone-200 px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-50">
                    <Crosshair className="h-3.5 w-3.5" /> 細かく直す
                  </button>
                  {hasOriginal && (
                    <button onClick={restore} className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-stone-500 hover:bg-stone-50">
                      <RotateCcw className="h-3.5 w-3.5" /> 元の骨格に戻す
                    </button>
                  )}
                  {hasOriginal && <span className="text-[11px] text-amber-700">直した骨格を表示中{changed ? `（直したコマ ①${changed[0]}・②${changed[1]}）` : ''}</span>}
                  {hasOriginal && orig && (
                    <label className="flex items-center gap-1 text-xs text-stone-600" data-testid="compare-orig">
                      <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> 直す前も出す（白い点線）
                    </label>
                  )}
                  {(hasOriginal || rescored) && onAnalysisChange && (
                    <button onClick={() => void rescore()} disabled={rescoring} data-testid="rescore" className="flex h-8 items-center gap-1 rounded-lg border border-brand-300 bg-brand-50 px-2.5 text-xs font-medium text-brand-800 disabled:opacity-50">
                      {rescoring ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Calculator className="h-3.5 w-3.5" />}
                      {hasOriginal ? '直した骨格で、採点・AIコメントを計算し直す' : '元の骨格で、採点・AIコメントを計算し直す'}
                    </button>
                  )}
                  {rescored && sdNow.skeletonFix?.before && (
                    <span className="basis-full text-[11px] text-stone-500" data-testid="rescore-note">
                      今の点は、直した骨格で計算した点です（技 {sdNow.skeletonFix.before.gi ?? '−'} → {sdNow.skeletonFix.after?.gi ?? '−'}点・総合 {sdNow.skeletonFix.before.total ?? '−'} → {sdNow.skeletonFix.after?.total ?? '−'}点）。
                    </span>
                  )}
                </>
              ) : (
                <div className="w-full space-y-1.5 rounded-xl bg-amber-50 border border-amber-200 p-2.5">
                  {/* 自分で作る → 保存して、そこから追う */}
                  <div className="space-y-1.5 rounded-lg border border-emerald-400 bg-white p-2" data-testid="own-pose">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-emerald-800">骨格を自分で作る</span>
                      {finePlayers.map((k) => (
                        <button key={k} disabled={attaching != null} onClick={() => { setAttachTo(null); setPlaceTo(placeTo === k ? null : k); }} data-testid={`own-make-${k}`}
                          className={`flex h-9 items-center gap-1 rounded-lg border px-3 text-xs font-bold disabled:opacity-40 ${placeTo === k ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-emerald-600 bg-white text-emerald-800'}`}>
                          <UserPlus className="h-3.5 w-3.5" />{PLAYER[k]}を自分で作る
                        </button>
                      ))}
                      {finePlayers.map((k) => {
                        const p: any = curPoses[k];
                        return (
                          <button key={k} disabled={attaching != null || saving || !p || p.position_only} onClick={() => void trackFromHere(k)} data-testid={`own-track-${k}`}
                            className="flex h-9 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white disabled:opacity-40">
                            <Save className="h-3.5 w-3.5" />{PLAYER[k]}: 保存して、ここから追う
                          </button>
                        );
                      })}
                    </div>
                    {attaching != null
                      ? <p className="flex items-center gap-1 text-xs font-bold text-emerald-800"><Loader2 className="h-3.5 w-3.5 animate-spin" />骨格を作っています… {attaching}%</p>
                      : placeTo != null
                      ? <p className="text-xs font-bold text-emerald-800">止めた画面で、{PLAYER[placeTo]}の選手の腰のあたりを押してください（立った形をそこに置きます。今このコマにある{PLAYER[placeTo]}の骨格は置きかわります）。</p>
                      : <p className="text-[11px] text-stone-600">①「自分で作る」を押して選手の腰を押す → ② 丸を引っぱって形を合わせる → ③「保存して、ここから追う」。作った形を保存し、その選手だけを前後へ追います。見失ったらそこで止めます（別の人・相手には付けません。作った・直したコマは変えません）。長く追えるのは分析のときに骨格が取れている所で、取れていない所は約1秒ずつです。止まった先でもう一度作って押すと、続きを追います。</p>}
                  </div>
                  {/* まちがった骨格を消す */}
                  <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-red-300 bg-white p-2" data-testid="erase-pose">
                    <span className="text-xs font-bold text-red-700">まちがった骨格を消す</span>
                    {([[0, 'このコマ'], [1, 'ここから1秒'], [3, 'ここから3秒'], ['end', 'ここから最後まで'], ['all', '動画ぜんぶ']] as const).map(([v, l]) => (
                      <button key={v} onClick={() => setDelRange(v)} className={`h-8 rounded-lg border px-2 text-xs ${delRange === v ? 'border-red-600 bg-red-600 font-bold text-white' : 'border-amber-300 bg-white'}`}>{l}</button>
                    ))}
                    {[0, 1].map((k) => (
                      <button key={k} disabled={attaching != null} onClick={() => erase(k)} data-testid={`erase-${k}`}
                        className="flex h-9 items-center gap-1 rounded-lg border border-red-500 bg-white px-3 text-xs font-bold text-red-700 disabled:opacity-40">
                        <Trash2 className="h-3.5 w-3.5" />{PLAYER[k]}を消す
                      </button>
                    ))}
                    <span className="basis-full text-[11px] text-stone-600">消す長さを選んでから「消す」を押します。消した所は骨格なしになります。まちがえたら「1つ戻す」（Ctrl+Z）。</span>
                  </div>
                  {/* AIで直す → 合わなければ手で直す → その形からAIが続きを作る */}
                  <div className="space-y-1.5 rounded-lg border border-brand-300 bg-white p-2" data-testid="ai-fix">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-brand-800">1. AIで直す</span>
                      {finePlayers.map((k) => (
                        <button key={k} disabled={attaching != null} onClick={() => void aiFix(k, false)} data-testid={`ai-fix-${k}`}
                          className="flex h-9 items-center gap-1 rounded-lg bg-brand-600 px-3 text-xs font-bold text-white disabled:opacity-40">
                          <Sparkles className="h-3.5 w-3.5" />{PLAYER[k]}をAIで直す
                        </button>
                      ))}
                      <span className="text-xs text-stone-600">直す長さ</span>
                      {([[1, '前後1秒'], [3, '前後3秒'], [0, '見失うまで']] as const).map(([v, l]) => (
                        <button key={v} disabled={attaching != null} onClick={() => setAiSec(v)} className={`h-8 rounded-lg border px-2 text-xs disabled:opacity-40 ${aiSec === v ? 'border-brand-600 bg-brand-600 font-bold text-white' : 'border-amber-300 bg-white'}`}>{l}</button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-brand-800">2. 合わなければ、このコマを手で直してから</span>
                      {finePlayers.map((k) => {
                        const p: any = curPoses[k];
                        return (
                          <button key={k} disabled={attaching != null || !p || p.position_only} onClick={() => void aiFix(k, true)} data-testid={`ai-continue-${k}`}
                            className="flex h-9 items-center gap-1 rounded-lg border border-brand-600 bg-white px-3 text-xs font-bold text-brand-800 disabled:opacity-40">
                            <Sparkles className="h-3.5 w-3.5" />{PLAYER[k]}: この形からAIが続きを作る
                          </button>
                        );
                      })}
                    </div>
                    {attaching != null && attachTo == null
                      ? <p className="flex items-center gap-1 text-xs font-bold text-brand-800"><Loader2 className="h-3.5 w-3.5 animate-spin" />AIが骨格を作っています… {attaching}%</p>
                      : <p className="text-[11px] text-stone-600">止めたコマで押します。AIが今の骨格の人を取り直します（動画はどこにも送りません）。手で直したコマはAIが変えず、その形に合わせて前後を作ります。合わなければ「1つ戻す」。</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5" data-testid="spread">
                    <span className="text-xs font-bold text-amber-900">前後のコマも一緒に直す</span>
                    {([[0, 'しない'], [0.3, '前後0.3秒'], [0.5, '前後0.5秒'], [1, '前後1秒']] as const).map(([v, l]) => (
                      <button key={v} onClick={() => setSpread(v)} className={`h-8 rounded-lg border px-2 text-xs ${spread === v ? 'border-brand-600 bg-brand-600 font-bold text-white' : 'border-amber-300 bg-white'}`}>{l}</button>
                    ))}
                    <label className="flex items-center gap-1 text-xs text-stone-700">
                      <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> 直す前も出す（白い点線）
                    </label>
                    {changed && <span className="text-[11px] text-stone-600">直したコマ ①{changed[0]}・②{changed[1]}</span>}
                    <span className="basis-full text-[11px] text-stone-600">関節を1コマ動かすと、前後のコマも同じ向きに、離れるほど少なく動きます。別のコマを直すと、その間はなめらかにつながります（直したコマは動かしません）。Ctrl+Z で1つ戻せます。</span>
                  </div>
                  <label className="flex items-center gap-1 text-xs font-bold text-amber-900">
                    <input type="checkbox" checked={fine} onChange={(e) => (e.target.checked ? startFine() : setFine(false))} data-testid="fine-toggle" />
                    細かく直す（拡大して、関節を1つずつ少しずつ動かす・コマの間をつなぐ）
                  </label>
                  {fine && (
                    <FineEditPanel
                      poses={curPoses.map((p: any) => (p?.position_only ? null : p))} players={finePlayers}
                      k={fineK} onPlayer={(k) => { setFineK(k); setSel(null); setTweenFrom(null); }}
                      sel={sel} onSelect={setSel} whole={whole} onWhole={setWhole}
                      step={stepPx} onStep={setStepPx}
                      zoom={viewRef.current.z} onZoom={(z) => setZoom(z)} onCenter={centerOn}
                      onNudge={(dx, dy) => nudge(dx, dy)} onScale={(f) => fineEdit((p) => scalePose(p, f))}
                      onToggleHide={() => sel && fineEdit((p) => { const j: any = p[sel.joint]; return j ? setJointVisible(p, sel.joint, (j.visibility ?? 1) <= 0.3) : null; })}
                      onCopy={copyFrom} onStand={standHere} ghost={ghost} onGhost={setGhost}
                      tweenFrom={tweenFrom ? fmtTime(typeof (draft?.[tweenFrom.i] as any)?.source_time_sec === 'number' ? (draft![tweenFrom.i] as any).source_time_sec : tweenFrom.i / fps) : null}
                      onTweenStart={() => setTweenFrom({ k: fineK, i: Math.min(frameIdx, (draft?.length || 1) - 1) })}
                      onTween={tweenHere} onTweenClear={() => setTweenFrom(null)}
                      lrSec={lrSec} onLrSec={setLrSec} onSwapLR={swapLR}
                    />
                  )}
                  <p className="text-xs text-amber-900">止めた画面で、関節の丸を指（マウス）で引っぱって動かします。1コマずつ ◀ ▶ で動かせます。</p>
                  <div className="flex flex-wrap gap-1.5">
                    <button onClick={autoFix} className="flex h-8 items-center gap-1 rounded-lg bg-white border border-amber-300 px-2 text-xs"><Wand2 className="h-3.5 w-3.5" />①②の入れ替わりを自動で直す（試し）</button>
                    <button onClick={() => swapFrom()} className="flex h-8 items-center gap-1 rounded-lg bg-white border border-amber-300 px-2 text-xs"><ArrowLeftRight className="h-3.5 w-3.5" />ここから最後まで①②を入れ替える（戻る所でもう一度押す）</button>
                    <button onClick={() => swapFrom(0)} className="flex h-8 items-center gap-1 rounded-lg bg-white border border-amber-300 px-2 text-xs"><ArrowLeftRight className="h-3.5 w-3.5" />このコマだけ①②を入れ替える</button>
                    <button onClick={() => swapFrom(1)} className="flex h-8 items-center gap-1 rounded-lg bg-white border border-amber-300 px-2 text-xs">ここから1秒①②を入れ替える</button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5" data-testid="lost-jump">
                    {[0, 1].map((k) => (
                      <button key={k} disabled={attaching != null || !lost[k].length} onClick={() => goLost(k as 0 | 1)}
                        className="flex h-8 items-center gap-1 rounded-lg border border-red-300 bg-white px-2 text-xs disabled:opacity-40">
                        <SkipForward className="h-3.5 w-3.5" />{PLAYER[k]}の次の見失いへ（残り {lost[k].length} か所）
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5" data-testid="attach-pose">
                    {[0, 1].map((k) => (
                      <button key={k} disabled={attaching != null} onClick={() => setAttachTo(attachTo === k ? null : (k as 0 | 1))}
                        className={`flex h-8 items-center gap-1 rounded-lg border px-2 text-xs disabled:opacity-40 ${attachTo === k ? 'border-brand-600 bg-brand-600 text-white' : 'border-amber-300 bg-white'}`}>
                        <UserPlus className="h-3.5 w-3.5" />この人を{PLAYER[k]}にする
                      </button>
                    ))}
                    {attachTo != null && attaching == null && <span className="text-xs font-bold text-brand-700">止めた画面で、{PLAYER[attachTo]}にしたい人の体を押してください（その人を見失うまで、前後の骨格を取り直します）</span>}
                    {attaching != null && <span className="flex items-center gap-1 text-xs text-stone-700"><Loader2 className="h-3.5 w-3.5 animate-spin" />骨格を取っています… {attaching}%</span>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button onClick={undo} disabled={!history.length || attaching != null} className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-stone-700 disabled:opacity-40"><Undo2 className="h-3.5 w-3.5" />1つ戻す</button>
                    <button onClick={cancelEdit} className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-stone-700"><X className="h-3.5 w-3.5" />やめる</button>
                    <button onClick={() => void save()} disabled={saving || rescoring || !history.length || attaching != null} className="ml-auto flex h-8 items-center gap-1 rounded-lg border border-brand-600 bg-white px-3 text-xs font-bold text-brand-700 disabled:opacity-40">
                      {saving && !rescoring ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}保存だけ
                    </button>
                    {onAnalysisChange && (
                      <button onClick={() => void finish()} disabled={saving || rescoring || attaching != null || (!history.length && !hasOriginal)} data-testid="finish"
                        className="flex h-9 items-center gap-1 rounded-lg bg-brand-600 px-4 text-sm font-bold text-white disabled:opacity-40">
                        {rescoring ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}完成（この骨格でAIコメントを出す）
                      </button>
                    )}
                  </div>
                  {onAnalysisChange && <p className="text-right text-[11px] text-stone-500">「完成」を押すと、保存して、この骨格で採点し直し、AIコメントを書き直します。</p>}
                </div>
              )
            ) : <p className="text-xs text-stone-400">この端末には骨格が保存されていません（骨格の表示・直しはできません）。</p>}
          </div>
          {/* 今の時刻で技を読めているか・読めない理由 */}
          {!editing && (
            <div className="mt-1.5 rounded-xl border border-stone-200 bg-stone-50 p-2 text-xs text-stone-700" data-testid="read-why">
              {[0, 1].map((k) => (
                <p key={k} className="flex gap-1.5">
                  <b className="shrink-0" style={{ color: TEXT_COLORS[k] }}>{PLAYER[k]}</b>
                  <span className={isReadable(readNow[k]) ? 'text-emerald-700' : 'text-amber-800'}>
                    {isReadable(readNow[k]) ? '' : '技を読めていない理由: '}{READ_JP[readNow[k]]}
                    {readNow[k] === 'lost' && hasSkel && (
                      <button onClick={() => { startEdit(); setTapMark(null); setAttachTo(k as 0 | 1); }} className="ml-1.5 rounded border border-red-300 bg-white px-1.5 py-0.5 text-[11px] font-bold text-red-700" data-testid="fix-lost-here">
                        押して付け直す
                      </button>
                    )}
                  </span>
                </p>
              ))}
              <button onClick={() => setShowWhy((v) => !v)} className="mt-1 text-[11px] text-brand-700 underline">
                {showWhy ? '動画全体のまとめを閉じる' : '動画全体で、技を読めなかった理由のまとめを見る'}
              </button>
              {showWhy && (
                <div className="mt-1 grid gap-2 sm:grid-cols-2">
                  {[0, 1].map((k) => (
                    <div key={k}>
                      <p className="font-bold" style={{ color: TEXT_COLORS[k] }}>{PLAYER[k]}</p>
                      <ul className="space-y-0.5">
                        {readAll[k].map((r) => (
                          <li key={r.code} className="flex gap-1.5">
                            <span className="mt-1 h-2 w-2 shrink-0 rounded-sm border border-stone-300" style={{ background: READ_COLOR[r.code] === 'transparent' ? '#fff' : READ_COLOR[r.code] }} />
                            <span><b className="tabular-nums">{r.pct}%</b> {READ_JP[r.code]}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  <p className="sm:col-span-2 text-[11px] text-stone-500">時間の帯の下の細い線は、①の技を読めていない区間です（色は上の四角と同じ理由）。</p>
                </div>
              )}
            </div>
          )}
          {msg && <p className={`pt-1 text-xs ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</p>}
          {!editing && sndThr && (
            <div className="mt-1.5 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-stone-700" data-testid="who-confirm">
              {confirmE ? (
                <div className="space-y-2">
                  <p className="text-sm font-bold text-stone-900">{fmtTime(confirmE.t)} の打突 — どちらが打ちましたか？<span className="ml-2 text-xs font-normal text-stone-500">残り {unsure.length}</span></p>
                  <div className="flex flex-wrap gap-1.5">
                    {[0, 1].map((k) => (
                      <button key={k} onClick={() => answerWho(k as 0 | 1)} className="h-11 min-w-[120px] rounded-lg border-2 bg-white px-3 text-sm font-bold" style={{ color: TEXT_COLORS[k], borderColor: TEXT_COLORS[k] }}>{PLAYER[k]}が打った<span className="ml-1 text-[10px] font-normal text-stone-400">（{k + 1}）</span></button>
                    ))}
                    <button onClick={() => answerWho('both')} className="h-11 rounded-lg border-2 border-stone-400 bg-white px-3 text-sm font-bold text-stone-700">2人とも（相打ち）<span className="ml-1 text-[10px] font-normal text-stone-400">（3）</span></button>
                    <button onClick={() => answerWho('none')} className="h-11 rounded-lg border-2 border-stone-300 bg-white px-3 text-sm text-stone-600">打っていない<span className="ml-1 text-[10px] text-stone-400">（0）</span></button>
                    <button onClick={() => answerWho('skip')} className="h-11 rounded-lg px-3 text-sm text-stone-500 underline">あとで<span className="ml-1 text-[10px] text-stone-400">（→）</span></button>
                    <button onClick={() => showConfirm(null)} className="h-11 rounded-lg px-3 text-sm text-stone-500 underline">やめる</button>
                  </div>
                  <p className="text-[11px] text-stone-500">前後をくり返し再生しています。色のついた骨格（{PLAYER[0]}緑・{PLAYER[1]}水色）を見て押してください。キーボードの 1・2・3・0 でも答えられます。</p>
                </div>
              ) : unsure.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-amber-900">どちらが打ったかを、まだ確かめていない打突が {unsure.length} 本あります。</span>
                  <button onClick={() => showConfirm(unsure[0])} className="h-9 rounded-lg bg-amber-600 px-3 text-sm font-bold text-white">順に確かめる</button>
                  <span className="text-stone-500">確かめた打突だけを、選手ごとの本数に数えます（確かめた {markCount.sure}）。</span>
                </div>
              ) : (
                <p className="font-bold text-emerald-800">打突の候補は、すべて確かめ終わりました（確かめた {markCount.sure}・外した {markCount.rejected}）。</p>
              )}
              <label className="mt-1.5 flex items-center gap-1 text-[11px] text-stone-600">
                <input type="checkbox" checked={moreCands} onChange={(e) => setMoreCands(e.target.checked)} />
                見逃しを減らすため、打突かもしれない候補も出す（打っていないものが増えます）
              </label>
            </div>
          )}
          {!editing && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1.5 text-xs text-stone-600" data-testid="add-strike">
              <span>見逃した打突を足す（今の時刻 {fmtTime(time)}）:</span>
              {[0, 1].map((k) => (
                <button key={k} onClick={() => addHere(k as 0 | 1)} className="h-8 rounded-lg border border-stone-300 bg-white px-2.5 font-medium" style={{ color: TEXT_COLORS[k] }}>{PLAYER[k]}が打った</button>
              ))}
              {(markCount.decided > 0 || markCount.rejected > 0 || markCount.added > 0 || markCount.hit + markCount.miss > 0 || markCount.waza > 0 || markCount.tsuba > 0) && (
                <span className="text-stone-500">人が決めた部位 {markCount.decided}・外した {markCount.rejected}・足した {markCount.added}{markCount.hit + markCount.miss > 0 ? `・当たり ${markCount.hit}・外れ ${markCount.miss}` : ''}{markCount.waza > 0 ? `・技を確かめた ${markCount.waza}（AIのまま ${markCount.wazaAiOk}）` : ''}{markCount.tsuba > 0 ? `・つばぜり合いを確かめた ${markCount.tsuba}` : ''}</span>
              )}
            </div>
          )}
          {markMsg && <p className="pt-1 text-xs text-red-600">{markMsg}</p>}
          {(() => {
            const st = events.filter((e) => e.kind === 'strike' && !(e as MarkedStrike).twin) as MarkedStrike[];
            const checked = st.filter((e) => e.waza);
            const aiOk = checked.filter((e) => e.waza === e.wazaAi).length;
            const exportTrain = () => {
              const title = analysis.title || analysis.id;
              const data = buildTrainExport({ title, analysisId: analysis.id, fps, frames: frames ?? null, events, marks, guess: (e) => aiWaza(e, wazaModel) });
              const a = document.createElement('a');
              a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
              a.download = exportFileName(title);
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 1000);
              setTrainMsg(`書き出しました（打突 ${data.strikes.length}本のうち、技を確かめた ${data.strikes.filter((x) => x.waza).length}本）。Google ドライブの kendo_colab/labels に置き、動画は kendo_colab/videos に「${title}」の名前で置いてください。`);
            };
            const importModel = async (f: File | undefined) => {
              if (!f) return;
              try {
                const raw = JSON.parse(await f.text());
                if (raw?.kind === 'kendo-part-ai') {
                  const p = parsePartModel(raw);
                  if (!p.ok) { setTrainMsg(p.error); return; }
                  if (p.model.video && analysis.title && p.model.video !== analysis.title) { setTrainMsg(`この動画の答えではありません（「${p.model.video}」の答えです）`); return; }
                  await savePartModel(p.model);
                  setTrainMsg(`部位の答えを読み込みました（打突 ${p.model.preds.length}本）。打突を開くと「AIの見立て」の部位が出ます。合っていれば押してください。`);
                  return;
                }
                const r = parseWazaModel(raw);
                if (!r.ok) { setTrainMsg(r.error); return; }
                if (r.model.video && analysis.title && r.model.video !== analysis.title) { setTrainMsg(`この動画の答えではありません（「${r.model.video}」の答えです）`); return; }
                await saveWazaModel(r.model);
                setTrainMsg(`読み込みました（打突 ${r.model.preds.length}本の答え）。打突を開くと「学習したAIの見立て」が出ます。合っているか押して確かめてください。`);
              } catch { setTrainMsg('読み込めませんでした（ファイルの形が違うか、保存できませんでした）'); }
            };
            return (
              <div className="mt-2 space-y-1.5 rounded-xl border border-stone-200 bg-white p-2.5 text-xs text-stone-700" data-testid="waza-train">
                <p className="font-semibold text-stone-800">技・部位をAIに覚えさせる（Google Colab）</p>
                <p>技を確かめた打突 <b>{checked.length}</b> / {st.length}本{checked.length ? `・AIの見立てのまま合っていた ${aiOk}本（${Math.round((100 * aiOk) / checked.length)}%）` : ''}</p>
                {partModel && (() => {
                  const sure = st.filter((e) => e.userPart && aiPart(e, partModel));
                  const ok = sure.filter((e) => aiPart(e, partModel)!.part === e.userPart).length;
                  return (
                    <p className="text-emerald-800" data-testid="part-model">
                      部位の学習したAIの答えを使っています（{partModel.model.name}{partModel.model.accuracy != null ? `・学んでいない動画での当たり ${Math.round(partModel.model.accuracy * 100)}%` : ''}{partModel.model.majority != null ? `／いつも同じ答えなら ${Math.round(partModel.model.majority * 100)}%` : ''}）{sure.length ? `。人が決めた部位 ${sure.length}本のうちAIと同じ ${ok}本` : ''}
                      <button onClick={() => { void savePartModel(null); setTrainMsg('部位の答えを外しました。'); }} className="ml-1 underline">部位の答えを外す</button>
                    </p>
                  );
                })()}
                {wazaModel && (
                  <p className="text-emerald-800" data-testid="waza-model">
                    学習したAIの答えを使っています（{wazaModel.model.name}{wazaModel.model.accuracy != null ? `・学んでいない動画での当たり ${Math.round(wazaModel.model.accuracy * 100)}%` : ''}{wazaModel.model.majority != null ? `／いつも同じ答えなら ${Math.round(wazaModel.model.majority * 100)}%` : ''}）
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5">
                  <button onClick={exportTrain} data-testid="waza-export" className="flex h-8 items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 font-medium"><Download className="h-3.5 w-3.5" />学習用に書き出す</button>
                  <label className="flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 font-medium">
                    <Upload className="h-3.5 w-3.5" />Colabの答えを読み込む
                    <input type="file" accept=".json,application/json" className="hidden" data-testid="waza-import" onChange={(ev) => { void importModel(ev.target.files?.[0]); ev.target.value = ''; }} />
                  </label>
                  {wazaModel && <button onClick={() => { void saveWazaModel(null); setTrainMsg('学習したAIの答えを外しました（決まりごとの見立てに戻ります）。'); }} className="h-8 rounded-lg border border-stone-300 bg-white px-2.5 text-stone-600">答えを外す</button>}
                </div>
                {trainMsg && <p className="text-stone-600" data-testid="waza-train-msg">{trainMsg}</p>}
                <ColabKeyButton />
                <p className="text-[11px] text-stone-500">流れ: 打突を開いて技・当たり外れ・どちらが打ったかを確かめる → 書き出す → Colab で学ぶ → 答えを読み込む → また確かめて直す。動画はアプリからは送りません。</p>
              </div>
            );
          })()}
        </div>

        {/* 時間ボタン */}
        <div className="lg:col-span-1 flex min-w-0 flex-col gap-2 lg:max-h-[calc(70vh+120px)]">
          <div className="rounded-xl bg-stone-50 p-2.5 text-xs text-stone-700 space-y-0.5">
            {[0, 1].map((k) => {
              const p = sum.players[k];
              return (
                <p key={k}><b style={{ color: TEXT_COLORS[k] }}>{PLAYER[k]}</b> {sndThr ? '確かめた打突' : '打突の候補'} {p.strikes}（面 {p.men}・小手 {p.kote}・胴 {p.do}・部位不明 {p.unknown}）</p>
              );
            })}
            {sndThr && <p>どちらが打ったか未確認の候補 {unsure.length}</p>}
            <p>近づいて重なった区間 {sum.tsuba}（つばぜり合いの可能性）</p>
            {recount && <p className="text-amber-700">直した骨格で数え直した結果です。</p>}
            <p className="pt-1 text-[11px] leading-snug text-amber-800">
              {sndThr ? 'まだ練習中のAIです。竹刀や踏み込みの音と骨格で打突の候補を出しています。正解データ（6試合・打突186本）で測ると、出した候補の約6割が本当の打突で、見逃しも約半分あります。どちらが打ったかは、打つ瞬間に2人が重なるため自動では五分五分でしか当たりません。動画の下の「順に確かめる」で、どちらが打ったかを押して決めてください。部位も打突を開いて押して決められます。見逃した打突は動画の下のボタンで足せます。' : (<>
              まだ練習中のAIです。正解データ（6試合・打突186本）で測ると、骨格だけで見つけた候補のうち本当の打突は約7つに1つ、音で確かめた候補では約2つに1つでした。見逃しも約7割あります。部位と、どちらが打ったかは、自動では決まりません。打突を開いて押して決めてください。見逃した打突は動画の下のボタンで足せます。
              {onsets ? (soundOnly ? '今は音で確かめた候補だけを出しています。' : '今は骨格で見つけた候補を全部出しています。') : '「打った瞬間の音も調べる」を押すと、音で確かめた候補にしぼれます。'}
              </>)}
            </p>
          </div>
          <div className="flex flex-wrap gap-1">
            {([['all', '全員'], [0, '①'], [1, '②']] as const).map(([v, l]) => (
              <button key={String(v)} onClick={() => setWho(v)} className={`h-8 rounded-full px-3 text-xs ${who === v ? 'bg-stone-800 text-white' : 'bg-stone-100 text-stone-600'}`}>{l}</button>
            ))}
            <span className="w-1" />
            {([['all', '全部'], ['面', '面'], ['小手', '小手'], ['胴', '胴'], ['tsuba', 'つばぜり']] as const).map(([v, l]) => (
              <button key={v} onClick={() => setKind(v)} className={`h-8 rounded-full px-3 text-xs ${kind === v ? 'bg-brand-600 text-white' : 'bg-stone-100 text-stone-600'}`}>{l}</button>
            ))}
          </div>
          <div className={sndThr ? 'hidden' : 'flex items-center gap-2'}>
            {sound === 'idle' && <button onClick={checkSound} className="flex h-8 items-center gap-1 rounded-lg border border-stone-200 px-2 text-xs text-stone-600"><Volume2 className="h-3.5 w-3.5" />打った瞬間の音も調べる</button>}
            {sound === 'loading' && <span className="flex items-center gap-1 text-xs text-stone-500"><Loader2 className="h-3.5 w-3.5 animate-spin" />音を調べています…</span>}
            {sound === 'done' && (
              <label className="flex items-center gap-1 text-xs text-stone-600">
                <input type="checkbox" checked={soundOnly} onChange={(e) => setSoundOnly(e.target.checked)} />
                音で確かめた候補だけ（{allEvents.filter((e) => e.kind === 'strike').length}）
              </label>
            )}
            {sound === 'fail' && <span className="text-xs text-stone-400">この動画では音を調べられませんでした（大きすぎる・音が無いなど）</span>}
            {sound === 'big' && <span className="text-xs text-stone-400">10分より長い動画は、音を調べません</span>}
          </div>
          {doubtN > 0 && (
            <label className="flex items-center gap-1 text-xs text-stone-600" data-testid="hide-doubt">
              <input type="checkbox" checked={hideDoubt} onChange={(e) => setHideDoubt(e.target.checked)} />
              打突でない可能性が高い候補を隠す（{doubtN}・鍔ぜり合いの最中など）
            </label>
          )}
          <p className="flex gap-1 text-[11px] leading-snug text-stone-500"><Info className="mt-0.5 h-3 w-3 shrink-0" />{DISCLAIMER}</p>

          {undoDel && (
            <p className="flex items-center gap-2 rounded-lg bg-stone-100 px-2.5 py-1.5 text-xs text-stone-700" data-testid="undo-delete">
              <span className="min-w-0 flex-1 truncate">{undoDel.label} を消しました</span>
              <button onClick={() => { void saveMarks(undoDel.prev); setUndoDel(null); }} className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 font-bold text-stone-700"><Undo2 className="h-3.5 w-3.5" />元に戻す</button>
            </p>
          )}
          <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto max-h-[50vh] lg:max-h-none pr-0.5">
            {!filtered.length && <li className="py-6 text-center text-xs text-stone-400">{events.length ? 'この条件の出来事はありません' : '打突は見つかりませんでした'}</li>}
            {filtered.map((e) => {
              const active = activeId === e.id, open = openId === e.id;
              return (
                <li key={e.id} className={`rounded-xl border ${active ? 'border-brand-400 bg-brand-50' : 'border-stone-100 bg-white'}`}>
                  <div className="flex items-center">
                  <button onClick={() => jump(e)} className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left">
                    <span className="w-14 shrink-0 font-mono text-xs tabular-nums text-stone-500">{fmtTime(e.t)}</span>
                    {e.kind === 'strike' ? (
                      <>
                        {needSide(e)
                          ? <span className="shrink-0 rounded bg-amber-100 px-1 text-sm font-bold text-amber-800" title="どちらが打ったか、まだ確かめていません">？</span>
                          : <span className="shrink-0 text-sm font-bold" style={{ color: TEXT_COLORS[e.player] }}>{PLAYER[e.player]}</span>}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="min-w-0 truncate text-sm font-bold text-stone-900">{e.name}</span>
                            {(e as MarkedStrike).hit != null && (
                              <span data-testid="hit-badge" className={`shrink-0 rounded px-1.5 text-[11px] font-bold ${(e as MarkedStrike).hit ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-700'}`}>{(e as MarkedStrike).hit ? '当たり' : '外れ'}</span>
                            )}
                            <WazaBadge e={e as MarkedStrike} g={aiWaza(e as MarkedStrike, wazaModel)} />
                          </span>
                          <span className="block truncate text-[11px] text-stone-500">{CAT_LABEL[e.cat]}{e.chance ? `・${CHANCE_LABEL[e.chance] || e.chance}` : ''}{e.checks.stop === 'ok' ? '・打った後に止まった' : ''}</span>
                          {needSide(e) && <span className="block text-[11px] text-amber-800">どちらが打ったか未確認（見当は{PLAYER[e.player]}）</span>}
                          {e.doubt && <span className="block text-[11px] text-red-700">打突でない可能性: {e.doubt}</span>}
                          {!e.tech && (
                            <span className="block text-[11px] text-amber-700">部位が分からない理由: {e.part?.unknownReasonText || READ_JP[readCode(frames?.[e.frame], e.player, !!frames?.length)] || '竹刀の先が取れていない'}</span>
                          )}
                        </span>
                      </>
                    ) : (
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="min-w-0 truncate text-sm font-bold text-purple-800">近づいて重なった（つばぜり合い？）</span>
                          {tsubaMark(marks, e.t) != null && (
                            <span data-testid="tsuba-badge" className={`shrink-0 rounded px-1.5 text-[11px] font-bold ${tsubaMark(marks, e.t) ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-700'}`}>{tsubaMark(marks, e.t) ? 'つばぜり合い' : 'ちがう'}</span>
                          )}
                        </span>
                        <span className="block text-[11px] text-stone-500">{fmtTime(e.t)}〜{fmtTime(e.end)}（{(e.end - e.t).toFixed(1)}秒）</span>
                      </span>
                    )}
                    {loop?.id === e.id && <Repeat className="h-3.5 w-3.5 shrink-0 text-amber-600" />}
                  </button>
                  {e.kind === 'strike' && (
                    <button onClick={() => deleteStrike(e as MarkedStrike)} aria-label={`${fmtTime(e.t)} の${e.name}を消す`} title="この打突を一覧から消す（打っていない）" data-testid="delete-strike"
                      className="mr-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-stone-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                  )}
                  </div>
                  {open && (
                    <div className="space-y-1.5 border-t border-stone-100 px-2.5 py-2 text-[11px] leading-relaxed text-stone-600">
                      {e.kind === 'strike' ? (
                        <>
                          {frames && (
                            <StrikeMasterPanel frames={frames} player={e.player} frame={e.frame} t={e.t} tech={e.tech} />
                          )}
                          {sndThr && !(e as MarkedStrike).added && (
                            <button onClick={() => showConfirm(e as MarkedStrike)} className="h-9 rounded-lg border border-amber-400 bg-amber-50 px-3 text-xs font-bold text-amber-900">
                              {(e as MarkedStrike).sideSure ? 'どちらが打ったかを確かめ直す' : 'どちらが打ったかを確かめる'}
                            </button>
                          )}
                          <div className={(e as MarkedStrike).twin ? 'hidden' : 'space-y-1 rounded-lg border border-brand-200 bg-brand-50/60 p-2'} data-testid="part-pick">
                            <p className="font-semibold text-stone-800">どこを打ちましたか？（見て分かったら押してください）</p>
                            <div className="flex flex-wrap gap-1.5">
                              {PARTS.map((p) => {
                                const on = (e as MarkedStrike).userPart === p;
                                return (
                                  <button key={p} onClick={() => pickPart(e as MarkedStrike, on ? null : p)}
                                    className={`h-9 min-w-[52px] rounded-lg border px-3 text-sm font-bold ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-300 bg-white text-stone-700'}`}>{PART_JP[p]}</button>
                                );
                              })}
                              <button onClick={() => pickPart(e as MarkedStrike, 'none')} className="h-9 rounded-lg border border-stone-300 bg-white px-3 text-xs text-stone-600">打っていない</button>
                              {!(e as MarkedStrike).added && <button onClick={() => swapPlayer(e as MarkedStrike)} className="h-9 rounded-lg border border-stone-300 bg-white px-3 text-xs text-stone-600">打ったのは{PLAYER[1 - e.player]}</button>}
                            </div>
                            {(() => {
                              const ap = aiPart(e as MarkedStrike, partModel);
                              if (!ap || (e as MarkedStrike).userPart) return null;
                              const label = ap.part === 'none' ? '打っていない' : PART_JP[ap.part];
                              return (
                                <p className="flex flex-wrap items-center gap-1.5 text-emerald-900" data-testid="part-ai">
                                  AIの見立て: <b>{label}</b>（{Math.round(ap.prob * 100)}%{ap.prob < 0.6 ? '・自信なし' : ''}）
                                  <button onClick={() => pickPart(e as MarkedStrike, ap.part)} className="h-8 rounded-lg border border-emerald-600 bg-emerald-600 px-2.5 text-xs font-bold text-white">合ってる</button>
                                  <span className="text-stone-500">ちがえば上から選んでください</span>
                                </p>
                              );
                            })()}
                            <p className="text-stone-500">{(e as MarkedStrike).userPart ? '人が決めた部位です（もう一度押すと取り消し）。' : aiPart(e as MarkedStrike, partModel) ? 'まだ決めていません。' : 'まだ決めていません。自動では部位が分かりませんでした。'}{(e as MarkedStrike).added ? ' これは人が足した打突です。' : ''}</p>
                          </div>
                          <div className="space-y-1 rounded-lg border border-brand-200 bg-brand-50/60 p-2" data-testid="hit-pick">
                            <p className="font-semibold text-stone-800">当たりましたか？（見て分かったら押してください）</p>
                            <div className="flex flex-wrap gap-1.5">
                              {([[true, '当たり'], [false, '外れ']] as const).map(([v, label]) => {
                                const on = (e as MarkedStrike).hit === v;
                                return (
                                  <button key={label} onClick={() => pickHit(e as MarkedStrike, on ? null : v)} aria-pressed={on}
                                    className={`h-9 min-w-[64px] rounded-lg border px-3 text-sm font-bold ${on ? (v ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-stone-600 bg-stone-600 text-white') : 'border-stone-300 bg-white text-stone-700'}`}>{label}</button>
                                );
                              })}
                            </div>
                            <FailPick e={e as MarkedStrike} onPick={(f) => pickFail(e as MarkedStrike, f)} />
                            <p className="text-stone-500">外れ＝打ったが、当たらなかった・受けられた打ち。竹刀を振っていなければ「打っていない」（消す）です。{(e as MarkedStrike).hit != null ? '人が決めた印です（もう一度押すと取り消し）。' : ''}一本かどうかは審判が決めます。</p>
                          </div>
                          {!(e as MarkedStrike).twin && <WazaPick key={e.id} e={e as MarkedStrike} g={aiWaza(e as MarkedStrike, wazaModel)} onPick={(w) => pickWaza(e as MarkedStrike, w)} />}
                          {debug && <PartDebugPanel e={e} />}
                          <p className="font-semibold text-stone-700">審判が見ること（○＝動画で目安あり ×＝目安なし ？＝動画では分からない）</p>
                          <ul className="space-y-0.5">
                            {REFEREE_CHECKS.map((c) => (
                              <li key={c.key} className="flex gap-1.5">
                                <MarkIcon m={c.key === 'part' ? e.checks.part : c.key === 'zanshin' ? e.checks.stop : 'unknown'} />
                                <span>{c.label}{c.key === 'part' && e.tech ? `（見立て: ${e.tech}）` : ''}{c.key === 'zanshin' ? '（打った後に止まったか、で見た目安）' : ''}</span>
                              </li>
                            ))}
                            <li className="flex gap-1.5"><MarkIcon m={e.checks.sound} /><span>打った瞬間の大きな音（竹刀の音・発声のどちらかは分かりません）</span></li>
                          </ul>
                          <p className="text-stone-500">一本の条件: {YUKO_DATOTSU}</p>
                          {e.tech && <p>{TECH_RULE[e.tech]}</p>}
                          <p>{CAT_RULE[e.cat]}</p>
                          {e.renzoku && <p>{RENZOKU_RULE}</p>}
                          <p className="flex gap-1"><Flag className="mt-0.5 h-3 w-3 shrink-0 text-red-500" />{FLAG_RULE}</p>
                        </>
                      ) : (<>
                        <TsubaPick ok={tsubaMark(marks, e.t)} onPick={(ok) => void saveMarks(setTsuba(marks, e.t, ok))} />
                        <p>{TSUBA_RULE}</p>
                      </>)}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
