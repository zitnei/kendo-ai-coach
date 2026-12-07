// 動画から実際の骨格（姿勢）を抽出する（MediaPipe Pose・最大2人）。バックエンド不要。
import { PoseLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { Frame } from '@/lib/types';
import { matchSides, pickFollow, followStep, FOLLOW_LOST_MAX, type FollowState, carryFix, colorSim, colorHist } from '@/lib/poseEdit';

const LANDMARK_MAP = {
  0: 'nose',
  11: 'left_shoulder', 12: 'right_shoulder',
  13: 'left_elbow', 14: 'right_elbow',
  15: 'left_wrist', 16: 'right_wrist',
  23: 'left_hip', 24: 'right_hip',
  25: 'left_knee', 26: 'right_knee',
  27: 'left_ankle', 28: 'right_ankle',
};

const MP_VERSION = '0.10.14';
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
// 最高精度モデル（heavy）。小さく写る選手・防具姿でも検出精度が高い（その分やや重い）
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task';

let landmarkerPromise: Promise<any> | null = null;
export async function getLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks(WASM_URL);
      const common: any = {
        runningMode: 'IMAGE',
        numPoses: 6, // 一旦多人数を検出し、後段で剣道選手だけに絞る
        minPoseDetectionConfidence: 0.4,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      };
      try {
        return await PoseLandmarker.createFromOptions(vision, {
          ...common,
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
        });
      } catch {
        return await PoseLandmarker.createFromOptions(vision, {
          ...common,
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
        });
      }
    })().catch((e) => {
      landmarkerPromise = null; // 失敗時は次回再試行できるようにする
      throw e;
    });
  }
  return landmarkerPromise;
}

function withTimeout(promise, ms, message) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

function mapPose(landmarks) {
  const out = {};
  for (const [idx, name] of Object.entries(LANDMARK_MAP)) {
    const lm = landmarks[idx];
    out[name] = lm
      ? { x: lm.x, y: lm.y, z: lm.z ?? 0, visibility: lm.visibility ?? 0.9 }
      : { x: 0, y: 0, z: 0, visibility: 0 };
  }
  return out;
}

function midpoint(a, b) {
  if (!a || !b) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

// 竹刀を両手で持つ剣道選手かどうかを姿勢から推定する。
// 竹刀は両手で握るため、両手首が肩幅より近い位置にある＝選手とみなす。
// （審判・観客など、手を下ろしている/離している人物を除外する）
function isKendoPlayer(p) {
  const lw = p.left_wrist;
  const rw = p.right_wrist;
  const ls = p.left_shoulder;
  const rs = p.right_shoulder;
  if (!lw || !rw || !ls || !rs) return false;
  if (lw.visibility < 0.3 || rw.visibility < 0.3) return false;
  const wristDist = Math.hypot(lw.x - rw.x, lw.y - rw.y);
  const shoulderDist = Math.hypot(ls.x - rs.x, ls.y - rs.y) || 0.001;
  // 両手首が肩幅の0.9倍より近ければ「竹刀を構えている」とみなす
  return wristDist < shoulderDist * 0.9;
}

// 画面内での大きさ（手前に大きく写るほど大）。遠くの観客より主役の選手を優先するのに使う。
function poseScale(p) {
  const sh = midpoint(p.left_shoulder, p.right_shoulder);
  const hp = midpoint(p.left_hip, p.right_hip);
  if (!sh || !hp) return 0;
  return Math.hypot(sh.x - hp.x, sh.y - hp.y);
}

// 骨格のおおよその中心（追跡に使う）
function poseCenter(p) {
  const sh = midpoint(p.left_shoulder, p.right_shoulder);
  const hp = midpoint(p.left_hip, p.right_hip);
  if (sh && hp) return midpoint(sh, hp);
  return sh || hp || null;
}

// 指定時刻へシーク。seeked が来ない場合もタイムアウトで先へ進める（無限待機を防ぐ）
function seekTo(video, time) {
  return new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 1500);
    video.addEventListener('seeked', done);
    if (Math.abs(video.currentTime - time) < 0.001) {
      // 実際のシークが発生しない（seeked が来ない）ケース
      requestAnimationFrame(done);
    } else {
      try { video.currentTime = time; } catch { done(); }
    }
  });
}

/** 見えている関節を囲む四角を、上下左右に2割広げたもの（押した点が人に当たったかを見るため） */
function bodyBox(p: any): { x0: number; y0: number; x1: number; y1: number } | null {
  const pts = Object.values(p).filter((q: any) => q && q.visibility > 0.3) as any[];
  if (pts.length < 4) return null;
  const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const mx = (x1 - x0) * 0.2 + 0.01, my = (y1 - y0) * 0.2 + 0.01;
  x0 -= mx; x1 += mx; y0 -= my; y1 += my;
  return { x0, y0, x1, y1 };
}

/**
 * 人の体としてあり得る骨格か。切り抜きを小さくすると、腕や胴の一部だけに「小さな全身」を
 * 当てはめた骨格が出ることがある（頭から足首まで全部が腕の高さに固まる）。それを落とす。
 * 肩・腰が見えていて、腰が肩より下、見えている膝・足首は腰より下にあるものだけ通す。
 */
export function isPlausibleBody(p: any): boolean {
  const ok = (q: any) => q && q.visibility > 0.3;
  if (!ok(p.left_shoulder) || !ok(p.right_shoulder) || !ok(p.left_hip) || !ok(p.right_hip)) return false;
  const sh = midpoint(p.left_shoulder, p.right_shoulder)!, hp = midpoint(p.left_hip, p.right_hip)!;
  const torso = hp.y - sh.y;
  if (torso < 0.02) return false;                                  // 腰が肩と同じ高さか上
  const lows = ['left_knee', 'right_knee', 'left_ankle', 'right_ankle'].map((k) => p[k]).filter(ok);
  if (lows.length && lows.some((q: any) => q.y < hp.y + torso * 0.2)) return false;   // 膝・足首が腰より上
  const ankles = ['left_ankle', 'right_ankle'].map((k) => p[k]).filter(ok);
  if (ankles.length && Math.max(...ankles.map((q: any) => q.y)) - hp.y < torso * 0.6) return false;   // 脚が短すぎる
  return true;
}

/** 取れなかった短いすき間（maxGap コマまで）を、前後の骨格から直線でつないで埋める。埋めたコマは interpolated を立てる */
export function fillShortGaps(got: Map<number, any>, maxGap = 6): Map<number, any> {
  const idx = [...got.keys()].sort((a, b) => a - b);
  for (let n = 0; n + 1 < idx.length; n++) {
    const a = idx[n], b = idx[n + 1], gap = b - a - 1;
    if (gap < 1 || gap > maxGap) continue;
    const pa = got.get(a), pb = got.get(b);
    for (let i = a + 1; i < b; i++) {
      const t = (i - a) / (b - a), p: any = { interpolated: true };
      for (const k of Object.values(LANDMARK_MAP)) {
        const qa = pa[k], qb = pb[k];
        if (!qa || !qb) continue;
        p[k] = { x: qa.x + (qb.x - qa.x) * t, y: qa.y + (qb.y - qa.y) * t, z: 0, visibility: Math.min(qa.visibility ?? 1, qb.visibility ?? 1) };
      }
      got.set(i, p);
    }
  }
  return got;
}

/**
 * 押した人だけを、押したコマから前後に追って骨格を取り直す（「骨格を直す」の「この人に骨格を付ける」）。
 * times[i] は骨格のコマ i の動画上の秒。tapIdx のコマで tap（正規化座標）に一番近い人から始め、
 * 前へ・後ろへそれぞれ span コマまで追う。見失いが続いたらその向きはそこで止める。
 * 戻り値: コマ番号 → 骨格（取れたコマだけ）。押した所に人がいなければ空。
 *
 * 「AIで直す」用:
 *  ・seed … 人が直した tapIdx のコマの形。このコマはAIで取り直さず、この形の人を前後へ追う。
 *           同じコマでAIが取った形との差を、前後 carry コマへ弱めながら足す（人が直した形になめらかにつながる）
 *  ・anchors … 人が直したほかのコマ（コマ番号 → 骨格）。そこではAIで取らず、その形に合わせ直して先へ追う
 *  ・keepSides … 左右を前のコマにそろえる（AIが左右を取り違えたコマを入れ替える）
 *  ・strict … 自分で作った骨格から追うとき。体の高さに対する距離・本来の大きさで選び（lib/poseEdit.ts の pickFollow）、
 *             別の人へ乗り移らないようにする。1.5秒見つからなければ、その向きはそこで止める
 *  ・avoid … 相手の選手の骨格（コマ番号 → 骨格）。strict のとき、相手のほうに近い人は選ばない
 *  ・extra … 分析のときにサーバーが取った骨格（コマ番号 → その場の骨格たち）。strict のとき、ブラウザのAIが取った人と
 *            一緒に候補にする。長く追えるのはこちらの骨格の上だけで、ブラウザのAIが取った人だけでは約1秒までしか追わない
 *            （遠くの小さい選手はブラウザのAIが取りこぼし、後ろに立つ別の人を拾うため）
 *  strict のときは、胴から太ももの服の色も覚えて、色がはっきり違う人は選ばない
 */
export async function trackPersonFromTap(videoUrl: string, times: number[], tapIdx: number, tap: { x: number; y: number },
  { span = 30, onProgress, seed = null, anchors, keepSides = false, carry = 0, strict = false, avoid, extra }: {
    span?: number; onProgress?: (p: number) => void;
    seed?: any | null; anchors?: Map<number, any>; keepSides?: boolean; carry?: number;
    strict?: boolean; avoid?: Map<number, any>; extra?: Map<number, any[]>;
  } = {}): Promise<Map<number, any>> {
  const landmarker: any = await withTimeout(getLandmarker(), 60000, 'AIモデルの読み込みがタイムアウトしました。通信環境をご確認のうえ、再試行してください。');
  const video = document.createElement('video');
  video.src = videoUrl; video.muted = true; video.playsInline = true; video.preload = 'auto';
  await new Promise<void>((resolve, reject) => {
    let done = false; const fin = () => { if (!done) { done = true; resolve(); } };
    video.addEventListener('loadeddata', fin); video.addEventListener('canplay', fin);
    video.addEventListener('error', () => reject(new Error('動画を読み込めませんでした')));
    setTimeout(fin, 8000); video.load();
  });
  const W = video.videoWidth || 640, H = video.videoHeight || 480;
  const det = document.createElement('canvas'); det.width = 384; det.height = 384;
  const dctx = det.getContext('2d')!;
  const maxSide = Math.min(W, H);
  // 切り抜く大きさ（画素）。手前に大きく写る人は、体が入りきる大きさで切り抜く
  const sideFor = (bodyH: number) => Math.max(64, Math.min(maxSide, Math.round(Math.max(0.45 * H, bodyH * H * 1.6))));
  const cands = (pos: { x: number; y: number }, side = sideFor(0)) => {
    const sx = Math.max(0, Math.min(Math.round(pos.x * W - side / 2), W - side));
    const sy = Math.max(0, Math.min(Math.round(pos.y * H - side / 2), H - side));
    dctx.clearRect(0, 0, det.width, det.height);
    dctx.drawImage(video, sx, sy, side, side, 0, 0, det.width, det.height);
    return (landmarker.detect(det)?.landmarks || []).map((lms: any) => {
      const p: any = mapPose(lms);
      for (const k of Object.keys(p)) p[k] = { x: (sx + p[k].x * side) / W, y: (sy + p[k].y * side) / H, z: p[k].z, visibility: p[k].visibility };
      return p;
    });
  };
  // 画面全体でも探す（拡大した切り出しだけだと、端の人や大きく写る人を取りこぼす）
  const full = document.createElement('canvas'); full.width = W; full.height = H;
  const fctx = full.getContext('2d', { willReadFrequently: strict })!;
  // 服の色（胴から太もも。肩の真ん中の少し下から、胴の長さの1.45倍ぶん・幅は胴の長さの半分）。先に今のコマを full に描いておくこと
  const appOf = (p: any): number[] | null => {
    const sh = midpoint(p.left_shoulder, p.right_shoulder), hp = midpoint(p.left_hip, p.right_hip);
    if (!sh || !hp) return null;
    const t = Math.hypot((sh.x - hp.x) * W, (sh.y - hp.y) * H);
    const w = Math.max(2, Math.round(t * 0.5)), h = Math.max(2, Math.round(t * 1.45));
    const x0 = Math.max(0, Math.min(W - w, Math.round(((sh.x + hp.x) / 2) * W - w / 2))), y0 = Math.max(0, Math.min(H - h, Math.round(sh.y * H + t * 0.15)));
    if (w > W || h > H) return null;
    try { return colorHist(fctx.getImageData(x0, y0, w, h).data); } catch { return null; }
  };
  const candsFull = () => { fctx.drawImage(video, 0, 0, W, H); return (landmarker.detect(full)?.landmarks || []).map(mapPose); };
  const out = new Map<number, any>();
  const total = Math.min(times.length, 1 + 2 * span); let doneN = 0;
  const tick = () => onProgress?.(Math.min(100, Math.round((100 * ++doneN) / total)));
  // 押したコマ: 押した点のまわりを小・中・大の3つの大きさで切り抜き、画面全体とあわせて人を探す。
  // 押した点が体の枠（見えている関節を囲む四角を2割広げたもの）に入っている人を選ぶ。
  // 入っている人がいなければ、体の中心が押した点から0.15以内の一番近い人
  await seekTo(video, times[tapIdx] ?? tapIdx / 10);
  const all = [...cands(tap, sideFor(0)), ...cands(tap, Math.round(maxSide * 0.75)), ...cands(tap, maxSide), ...candsFull()];
  const scored = all.filter(isPlausibleBody).map((p: any) => ({ p, c: poseCenter(p), b: bodyBox(p) })).filter((x: any) => x.c && x.b);
  const dist = (x: any) => Math.hypot(x.c.x - tap.x, x.c.y - tap.y);
  // 押した点を含む人のうち、体が大きく（頭から足まで）取れているものを優先する。
  // 小さい切り抜きでは、脚が途中までしか入らない縮んだ骨格が押した点のすぐ近くに出やすいため
  const hOf = (x: any) => x.b.y1 - x.b.y0;
  const inside = scored.filter((x: any) => tap.x >= x.b.x0 && tap.x <= x.b.x1 && tap.y >= x.b.y0 && tap.y <= x.b.y1)
    .sort((a: any, b: any) => (hOf(b) - dist(b) * 0.5) - (hOf(a) - dist(a) * 0.5));
  let first: any = inside[0] || scored.filter((x: any) => dist(x) <= 0.15).sort((a: any, b: any) => dist(a) - dist(b))[0];
  // 人が直した形から始めるとき: その形をそのまま使う。同じコマでAIが取った形（いちばん近い人）は、差を広げるために覚えておく
  let seedDet: any = null;
  if (seed) {
    const sc = poseCenter(seed), sb = bodyBox(seed);
    if (!sc || !sb) { video.removeAttribute('src'); return out; }
    const far = (x: any) => Math.hypot(x.c.x - sc.x, x.c.y - sc.y);
    const near = scored.filter((x: any) => far(x) <= 0.12).sort((a: any, b: any) => far(a) - far(b))[0];
    seedDet = near ? matchSides(seed, near.p) : null;
    first = { p: seed, c: sc, b: sb };
  }
  tick();
  if (!first) return out;
  let app0: number[] | null = null;
  if (strict) { fctx.drawImage(video, 0, 0, W, H); app0 = appOf(first.p); }
  out.set(tapIdx, first.p);
  for (const dir of [1, -1]) {
    let pos: { x: number; y: number } = first.c, scale = poseScale(first.p), misses = 0;
    let bodyH = first.b.y1 - first.b.y0;
    let prev: any = first.p;
    let st: FollowState = { pos: first.c, h: bodyH, refH: bodyH, misses: 0, refS: poseScale(first.p) || undefined };
    let app = app0;
    for (let s = 1; s <= span; s++) {
      const i = tapIdx + dir * s;
      if (i < 0 || i >= times.length) break;
      const anchor = anchors?.get(i);
      if (anchor) {   // 人が直したコマ: AIで取らず、その形に合わせ直して先へ
        const ac = poseCenter(anchor), ab = bodyBox(anchor);
        out.set(i, anchor); prev = anchor; misses = 0;
        if (ac) pos = ac;
        scale = poseScale(anchor) || scale;
        if (ab) bodyH = ab.y1 - ab.y0;
        if (ac && ab) st = { pos: ac, h: bodyH, refH: bodyH, misses: 0, refS: poseScale(anchor) || st.refS };
        tick();
        continue;
      }
      await seekTo(video, times[i]);
      if (strict) {
        const av = avoid?.get(i), avoidC = av ? poseCenter(av) : null;
        fctx.drawImage(video, 0, 0, W, H);
        const toCands = (ps: any[], soft: boolean) => ps.filter(isPlausibleBody).map((p: any) => ({ p, c: poseCenter(p), b: bodyBox(p) }))
          .filter((x: any) => x.c && x.b).map((x: any) => {
            const a = appOf(x.p);
            return { p: x.p, c: x.c, h: x.b.y1 - x.b.y0, s: poseScale(x.p) || undefined, app: a, sim: colorSim(app, a), soft };
          });
        // サーバーが取った骨格を先に。ブラウザのAIが取った人は「粗い候補」（すぐ近くだけ・続けて約1秒まで）として足す
        let list = [...toCands(extra?.get(i) || [], false), ...toCands(cands(st.pos, sideFor(st.h)), true)];
        let n = pickFollow(list, st, avoidC);
        if (n < 0) { list = toCands(candsFull(), true); n = pickFollow(list, st, avoidC); }   // 切り抜きで取れなければ画面全体でも探す
        tick();
        if (n >= 0) {
          const best = keepSides ? matchSides(prev, list[n].p) : list[n].p;
          prev = best; out.set(i, best);
          st = followStep(st, list[n]);
          // 服の色は少しずつだけ覚え直す（急に別の人へ引っ張られないように）
          const a = list[n].app;
          if (a) app = app && app.length === a.length ? app.map((x, j) => 0.8 * x + 0.2 * a[j]) : a;
        } else {
          st = followStep(st, null);
          if (st.misses > FOLLOW_LOST_MAX) break;
        }
        continue;
      }
      let best: any = null, bestScore = Infinity;
      let list = cands(pos, sideFor(bodyH)).filter(isPlausibleBody);
      if (!list.length) list = candsFull().filter(isPlausibleBody);
      for (const p of list) {
        const c = poseCenter(p); if (!c) continue;
        const d = Math.hypot(c.x - pos.x, c.y - pos.y); if (d > 0.18) continue;
        const r = (poseScale(p) || 1e-4) / (scale || 1e-4); if (scale && (r < 0.55 || r > 1.8)) continue;
        // 頭から足までの高さも前のコマとそろえる（全身と、脚が途中までの骨格が交互に出て、骨格が上下に跳ねるのを防ぐ）
        const pb = bodyBox(p); const hr = pb ? (pb.y1 - pb.y0) / (bodyH || 1e-4) : 1;
        if (hr < 0.7 || hr > 1.45) continue;
        const sc = d + Math.abs(Math.log(r)) * 0.05 + Math.abs(Math.log(hr)) * 0.3;
        if (sc < bestScore) { bestScore = sc; best = p; }
      }
      tick();
      if (best) {
        if (keepSides) best = matchSides(prev, best);
        prev = best;
        out.set(i, best); pos = poseCenter(best) || pos; scale = poseScale(best) || scale; misses = 0;
        const bb = bodyBox(best); if (bb) bodyH = bb.y1 - bb.y0;
      }
      else if (++misses > 5) break;      // 見失いが続いたら、この向きは終わり（違う人に付けない）
    }
  }
  video.removeAttribute('src'); try { video.load(); } catch { /* ignore */ }
  if (seed && seedDet && carry > 0) carryFix(out, tapIdx, seed, seedDet, carry, (i) => !!anchors?.has(i));
  return fillShortGaps(out);
}

// videoUrl から骨格フレーム配列を返す。各フレームは先頭の人を従来形式で持ち、全員分を poses に格納。
// targets（[{x,y}...] 正規化座標）を渡すと、その位置の選手をタップ指定として追跡する。
export async function extractPoseFrames(videoUrl, { fps = 10, maxSeconds = 30, onProgress, onStage, targets = null }: any = {}) {
  if (onStage) onStage('model');
  const landmarker: any = await withTimeout(
    getLandmarker(),
    60000,
    'AIモデルの読み込みがタイムアウトしました。通信環境をご確認のうえ、再試行してください。',
  );
  if (onStage) onStage('extract');

  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.src = videoUrl;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  // フレームデータが使える状態になるまで待つ（メタデータだけでは描画できないため）
  await new Promise<void>((resolve, reject) => {
    let finished = false;
    const finish = () => { if (!finished) { finished = true; resolve(); } };
    video.addEventListener('loadeddata', finish);
    video.addEventListener('canplay', finish);
    video.addEventListener('error', () => reject(new Error('動画を読み込めませんでした')));
    setTimeout(finish, 8000); // フォールバック
    video.load();
  });

  const rawDur = Math.min(video.duration || 0, maxSeconds);
  const duration = (rawDur && isFinite(rawDur) && rawDur > 0) ? rawDur : maxSeconds;
  const totalFrames = Math.max(1, Math.floor(duration * fps));
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth || 640;
  canvas.height = video.videoHeight || 480;
  const ctx = canvas.getContext('2d')!;
  const frameW = canvas.width;
  const frameH = canvas.height;

  // タップ指定がある場合は各指定点を追跡する。周辺を切り出して拡大検出する。
  const tracks = (targets && targets.length)
    ? targets.map((t) => ({ pos: { x: t.x, y: t.y }, scale: null, lastPose: null, misses: 0 }))
    : null;
  // 切り出し用キャンバス（正方形・拡大して小さい選手も検出）。解像度を上げて精度向上
  const det = document.createElement('canvas');
  det.width = 384;
  det.height = 384;
  const detCtx = det.getContext('2d')!;
  const cropSide = Math.max(64, Math.min(frameW, Math.round(frameH * 0.55)));

  // 追跡点の周辺を切り出して検出し、候補（元フレーム座標に変換した骨格）を全て返す
  function candidatesInCrop(track) {
    let sx = Math.round(track.pos.x * frameW - cropSide / 2);
    let sy = Math.round(track.pos.y * frameH - cropSide / 2);
    sx = Math.max(0, Math.min(sx, frameW - cropSide));
    sy = Math.max(0, Math.min(sy, frameH - cropSide));
    detCtx.clearRect(0, 0, det.width, det.height);
    detCtx.drawImage(video, sx, sy, cropSide, cropSide, 0, 0, det.width, det.height);
    const result = landmarker.detect(det);
    return (result?.landmarks || []).map((lms) => {
      const p = mapPose(lms);
      const mapped = {};
      for (const key of Object.keys(p)) {
        const lm = p[key];
        mapped[key] = {
          x: (sx + lm.x * cropSide) / frameW,
          y: (sy + lm.y * cropSide) / frameH,
          z: lm.z,
          visibility: lm.visibility,
        };
      }
      return mapped;
    });
  }

  // 追跡：前フレームの位置・大きさに近い人物を選ぶ（別人へ乗り移らない）。
  // 見失っても直前の骨格を数フレーム保持し、戻ってきたら付け直す。
  const HOLD_FRAMES = 8; // 見失い時に直前の骨格を保持するフレーム数
  const MAX_MOVE = 0.18; // 1フレームで許容する移動量（正規化）
  function trackOne(track) {
    const cands = candidatesInCrop(track);
    let best = null;
    let bestScore = Infinity;
    for (const p of cands) {
      const c = poseCenter(p);
      if (!c) continue;
      const dist = Math.hypot(c.x - track.pos.x, c.y - track.pos.y);
      if (dist > MAX_MOVE) continue; // 離れすぎ＝別人とみなす
      let score = dist;
      if (track.scale) {
        const s = poseScale(p) || 0.0001;
        const ratio = s / track.scale;
        if (ratio < 0.55 || ratio > 1.8) continue; // 大きさが違いすぎる＝別人（審判等）
        score += Math.abs(Math.log(ratio)) * 0.05; // 大きさが近いほど優先
      }
      if (score < bestScore) { bestScore = score; best = p; }
    }
    if (best) {
      const c = poseCenter(best);
      if (c) track.pos = c;
      const s = poseScale(best);
      if (s) track.scale = s;
      track.lastPose = best;
      track.misses = 0;
      return best;
    }
    // 見つからない：しばらくは直前の骨格を保持（すぐ消さない）
    track.misses += 1;
    if (track.misses <= HOLD_FRAMES && track.lastPose) return track.lastPose;
    return null;
  }

  const frames: Frame[] = [];
  for (let i = 0; i < totalFrames; i++) {
    await seekTo(video, i / fps);
    try {
      let players;
      if (tracks) {
        // タップした選手ごとに周辺を拡大して検出・粘り強く追跡
        players = tracks.map((track) => trackOne(track)).filter(Boolean);
      } else {
        // 指定なし：全体を検出 → 竹刀を構える人に限定し、手前に大きく写る上位2人
        ctx.drawImage(video, 0, 0, frameW, frameH);
        const result = landmarker.detect(canvas);
        const detected = (result?.landmarks || []).map(mapPose);
        players = detected
          .filter(isKendoPlayer)
          .sort((a, b) => poseScale(b) - poseScale(a))
          .slice(0, 2);
      }

      frames.push(players[0] ? { ...players[0], poses: players } : { poses: [] });
    } catch {
      frames.push({ poses: [] });
    }
    if (onProgress) onProgress(Math.round(((i + 1) / totalFrames) * 100));
  }

  video.pause();
  video.removeAttribute('src');
  try { video.load(); } catch { /* ignore */ }
  return frames;
}
