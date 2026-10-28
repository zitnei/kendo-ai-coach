// scripts/.gt-scorer-entry.ts
import { readFileSync } from "node:fs";

// src/lib/matchAnalysis.ts
var mid = (a, b) => a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
var vis = (p) => !!p && typeof p.x === "number" && (p.visibility == null || p.visibility > 0.3);
function poseAt(frame, idx) {
  const f = frame;
  if (f && Array.isArray(f.poses) && f.poses[idx]) return f.poses[idx];
  if (idx === 0 && f && typeof f === "object" && !Array.isArray(f.poses)) return f;
  return null;
}
function shinaiTipAt(frame, idx) {
  const s = frame?.shinai;
  if (!Array.isArray(s) || !s[idx]) return null;
  const tip = s[idx].tip;
  return tip && typeof tip.x === "number" ? tip : null;
}
var MAX_HIP_MOVE_BODY = 1.5;
function buildSignals(frames2, idx) {
  const wristY = [];
  const hipX = [];
  const noseY = [];
  const shoulderY = [];
  const hipY = [];
  const scale = [];
  const jumped = [];
  let cW = 0.5, cHx = 0.5, cN = 0.3, cSh = 0.4, cHy = 0.6, cSc = 0.15, seen = false;
  let prevHip = null;
  let prevIdx = -2;
  for (let fi = 0; fi < frames2.length; fi++) {
    const fr = frames2[fi];
    const p = poseAt(fr, idx);
    let jump = false;
    if (p) {
      seen = true;
      if (vis(p.left_wrist) && vis(p.right_wrist)) cW = (p.left_wrist.y + p.right_wrist.y) / 2;
      else if (vis(p.left_wrist)) cW = p.left_wrist.y;
      else if (vis(p.right_wrist)) cW = p.right_wrist.y;
      const hipMid = mid(p.left_hip, p.right_hip);
      if (hipMid) {
        if (prevHip && prevIdx === fi - 1) {
          const moved = Math.hypot(hipMid.x - prevHip.x, hipMid.y - prevHip.y);
          if (moved / (cSc > 0.01 ? cSc : 0.15) > MAX_HIP_MOVE_BODY) jump = true;
        }
        prevHip = hipMid;
        prevIdx = fi;
        cHx = hipMid.x;
        cHy = hipMid.y;
      }
      if (vis(p.nose)) cN = p.nose.y;
      const shMid = mid(p.left_shoulder, p.right_shoulder);
      if (shMid) cSh = shMid.y;
      if (shMid && hipMid) {
        const torso = Math.abs(hipMid.y - shMid.y);
        if (torso > 0.01) cSc = torso;
      }
    }
    wristY.push(cW);
    hipX.push(cHx);
    noseY.push(cN);
    shoulderY.push(cSh);
    hipY.push(cHy);
    scale.push(cSc);
    jumped.push(jump);
  }
  return { wristY, hipX, noseY, shoulderY, hipY, scale, jumped, seen };
}
var STRIKE_TUNING = {
  velocity: 0.12,
  // 1フレームあたりの拳の落下量（胴体長比）
  raise: 0.25,
  // 打つ直前の振りかぶり量（胴体長比）
  minSepSec: 0.45,
  // 打突と打突の最小間隔（秒）。連打の誤検出を防ぐ
  // 打突が成立しうる相手との距離の上限（胴体長に対する比）。
  // 竹刀は身長のおよそ0.7倍、胴体長（肩〜腰）に対しては約3倍。二人が向かい合って
  // 竹刀が届くのは、互いの体の中心が胴体長の6倍程度までのとき。余裕を見て 7 とする。
  // これより離れていれば、どんな動きも相手への打突ではない。
  rangeBody: 7,
  // 相手の状態（好機の判定）も同じく胴体長比で見る。
  oppStill: 0.05,
  // これ未満の移動量なら「居ついた（動いていない）」
  oppRetreat: 0.13
  // これを超えて退がったら「下がったところ」
};
function jumpedNear(jumped, i, half = 2) {
  for (let j = Math.max(0, i - half); j <= Math.min(jumped.length - 1, i + half); j++) {
    if (jumped[j]) return true;
  }
  return false;
}
function withinStrikingRange(frames2, s, opp, i, playerIdx) {
  const me = poseAt(frames2[i], playerIdx);
  const other = poseAt(frames2[i], 1 - playerIdx);
  if (!me || !other) return false;
  const sc = s.scale[i] > 0.01 ? s.scale[i] : 0.15;
  const dx = Math.abs(opp.hipX[i] - s.hipX[i]);
  const dy = Math.abs(opp.hipY[i] - s.hipY[i]);
  return Math.hypot(dx, dy) / sc <= STRIKE_TUNING.rangeBody;
}
function detectStrikePeaks(wristY, scale, fps2) {
  const n = wristY.length;
  if (n < 3) return [];
  const sc = (i) => scale[i] > 0.01 ? scale[i] : 0.15;
  const dv = [0];
  for (let i = 1; i < n; i++) dv.push((wristY[i] - wristY[i - 1]) / sc(i));
  const minSep = Math.max(3, Math.round(fps2 * STRIKE_TUNING.minSepSec));
  const half = 2;
  const peaks = [];
  for (let i = half; i < n - half; i++) {
    if (dv[i] < STRIKE_TUNING.velocity) continue;
    let isMax = true;
    for (let j = i - half; j <= i + half; j++) if (dv[j] > dv[i]) {
      isMax = false;
      break;
    }
    if (!isMax) continue;
    const preLo = Math.min(...wristY.slice(Math.max(0, i - Math.round(fps2 * 0.8)), i + 1));
    const raised = (wristY[i] - preLo) / sc(i) > STRIKE_TUNING.raise;
    if (!raised) continue;
    if (peaks.length && i - peaks[peaks.length - 1] < minSep) {
      if (dv[i] > dv[peaks[peaks.length - 1]]) peaks[peaks.length - 1] = i;
      continue;
    }
    peaks.push(i);
  }
  return peaks;
}
function estimateTechByTip(tip, oppPose) {
  if (!oppPose) return null;
  const head = vis(oppPose.nose) ? oppPose.nose.y : null;
  const shMid = mid(oppPose.left_shoulder, oppPose.right_shoulder);
  const hipMid = mid(oppPose.left_hip, oppPose.right_hip);
  if (head == null || !shMid || !hipMid) return null;
  const men = head;
  const kote = (shMid.y + hipMid.y) / 2;
  const dou = hipMid.y;
  const torso = Math.abs(hipMid.y - shMid.y) || 0.1;
  const cands = [["\u9762", men], ["\u5C0F\u624B", kote], ["\u80F4", dou]];
  let best = null;
  let bestD = Infinity;
  for (const [name, y] of cands) {
    const d = Math.abs(tip.y - y);
    if (d < bestD) {
      bestD = d;
      best = name;
    }
  }
  if (bestD > torso) return null;
  return best;
}
function estimateTechFallback(wristY, shoulderY, hipY) {
  if (wristY > hipY + (hipY - shoulderY) * 0.3) return "\u80F4";
  return null;
}
function analyzeMatch(frames2, fps2 = 10, playerIdx = 0) {
  const s = buildSignals(frames2, playerIdx);
  const opp = buildSignals(frames2, 1 - playerIdx);
  const hasOpponent = opp.seen;
  const durationSec = frames2.length / (fps2 || 10);
  const peaks = detectStrikePeaks(s.wristY, s.scale, fps2);
  const oppPeaks = hasOpponent ? detectStrikePeaks(opp.wristY, opp.scale, fps2) : [];
  const facing = (i) => {
    const ox = hasOpponent ? opp.hipX[i] : 0.5;
    return Math.sign(ox - s.hipX[i]) || 1;
  };
  const strikes = [];
  for (const i of peaks) {
    if (!withinStrikingRange(frames2, s, opp, i, playerIdx)) continue;
    if (jumpedNear(s.jumped, i)) continue;
    const myTip = shinaiTipAt(frames2[i], playerIdx);
    const oppPose = poseAt(frames2[i], 1 - playerIdx);
    const tech = (myTip ? estimateTechByTip(myTip, oppPose) : null) ?? estimateTechFallback(s.wristY[i], s.shoulderY[i], s.hipY[i]);
    const wPre = Math.round(fps2 * 0.3);
    const before = s.hipX[Math.max(0, i - wPre)];
    const after = s.hipX[Math.min(s.hipX.length - 1, i + wPre)];
    const advance = (after - before) * facing(i);
    const oppJustStruck = oppPeaks.some((op) => i - op > 0 && i - op <= Math.round(fps2 * 0.6));
    let cat;
    if (advance < -0.02) cat = "hiki";
    else if (oppJustStruck) cat = "oji";
    else cat = "shikake";
    let chance = null;
    if (hasOpponent && !jumpedNear(opp.jumped, i)) {
      const oppSc = opp.scale[i] > 0.01 ? opp.scale[i] : 0.15;
      const oppDx = i > 0 ? opp.hipX[i] - opp.hipX[i - 1] : 0;
      const oppVel = Math.abs(oppDx) / oppSc;
      const oppAdvance = oppDx * -facing(i) / oppSc;
      const oppStartsSoon = oppPeaks.some((op) => op - i >= 0 && op - i <= Math.round(fps2 * 0.5));
      if (oppJustStruck) chance = "ato";
      else if (oppStartsSoon) chance = "debana";
      else if (oppAdvance > STRIKE_TUNING.oppRetreat) chance = "sagari";
      else if (oppVel < STRIKE_TUNING.oppStill) chance = "itsuki";
      else chance = "uke";
    }
    strikes.push({ t: +(i / (fps2 || 10)).toFixed(1), frame: i, tech, cat, chance });
  }
  const zero = { men: 0, kote: 0, do: 0, unknown: 0 };
  const byCategory = { shikake: { ...zero }, oji: { ...zero }, hiki: { ...zero } };
  const bySimple = { men: 0, kote: 0, do: 0, unknown: 0, kotemen: 0 };
  const chances = { debana: 0, itsuki: 0, uke: 0, ato: 0, sagari: 0, unknown: 0 };
  const techKey = (t) => t === "\u9762" ? "men" : t === "\u5C0F\u624B" ? "kote" : t === "\u80F4" ? "do" : "unknown";
  strikes.forEach((st, idx) => {
    byCategory[st.cat][techKey(st.tech)]++;
    bySimple[techKey(st.tech)]++;
    if (idx > 0 && st.tech === "\u9762" && strikes[idx - 1].tech === "\u5C0F\u624B" && st.frame - strikes[idx - 1].frame <= Math.round(fps2 * 1)) bySimple.kotemen++;
    if (st.chance && st.chance in chances) chances[st.chance]++;
    else chances.unknown++;
  });
  const zanshinWin = Math.round(fps2 * 0.6);
  let zanshinCount = 0;
  const zanshinAt = [];
  for (const st of strikes) {
    const a = st.frame + 2;
    const b = Math.min(s.hipX.length - 1, a + zanshinWin);
    let mv = 0;
    for (let j = a + 1; j <= b; j++) mv = Math.max(mv, Math.abs(s.hipX[j] - s.hipX[j - 1]));
    if (b > a && mv < 0.02) {
      zanshinCount++;
      zanshinAt.push(+(a / (fps2 || 10)).toFixed(1));
    }
  }
  let maai = null;
  let maaiZone = null;
  let maaiStability = null;
  if (hasOpponent && s.hipX.length) {
    const dist = s.hipX.map((x, i) => Math.abs(x - opp.hipX[i]));
    const sum = dist.reduce((a, b) => a + b, 0);
    maai = +(sum / dist.length).toFixed(2);
    maaiZone = maai > 0.35 ? "\u9060\u9593" : maai > 0.2 ? "\u4E00\u8DB3\u4E00\u5200" : "\u8FD1\u9593";
    const mAvg = sum / dist.length;
    const variance = dist.reduce((a, b) => a + (b - mAvg) ** 2, 0) / dist.length;
    maaiStability = Math.round(Math.max(0, Math.min(100, 100 - Math.sqrt(variance) * 400)));
  }
  const shikakeCount = byCategory.shikake.men + byCategory.shikake.kote + byCategory.shikake.do + byCategory.shikake.unknown;
  const powers = { miru: null, semeru: shikakeCount, utsu: strikes.length, kimeru: zanshinCount };
  return {
    estimated: true,
    hasOpponent,
    durationSec: +durationSec.toFixed(1),
    strikeCount: strikes.length,
    strikes,
    bySimple,
    byCategory,
    chances,
    zanshinCount,
    zanshinAt,
    maai,
    maaiZone,
    maaiStability,
    powers
  };
}
function analyzeMatchBoth(frames2, fps2 = 10) {
  const left = analyzeMatch(frames2, fps2, 0);
  const hasRight = left.hasOpponent;
  const right = hasRight ? analyzeMatch(frames2, fps2, 1) : null;
  return { left, right, hasRight };
}

// src/lib/labeling.ts
var STRIKE_TOL = 0.4;
var inSpans = (spans, t, pad = 0) => spans.some(([a, b]) => t >= a - pad && t <= b + pad);
var poseIndex = (skel, t) => Math.max(0, Math.min(skel.frames.length - 1, Math.round(t * skel.pose_fps)));
var SHA256_K = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);

// src/lib/gtScore.ts
var hip = (p) => {
  const a = p?.left_hip, b = p?.right_hip;
  if (a && b) return [(a.x + b.x) / 2, (a.y + b.y) / 2];
  return a ? [a.x, a.y] : b ? [b.x, b.y] : null;
};
function matchStrikes(labels2, detected2, skeleton, tol = STRIKE_TOL) {
  const sideAt = (d) => {
    if (d.side) return d.side;
    if (d.player == null) return void 0;
    const f = skeleton.frames[d.frame ?? poseIndex(skeleton, d.t)], a = hip(f?.poses?.[d.player]), b = hip(f?.poses?.[1 - d.player]);
    return a && b ? a[0] < b[0] ? "L" : "R" : void 0;
  };
  const truth = labels2.marks.filter((m) => inSpans(labels2.reviewed, m.t, 0.01));
  const det = detected2.filter((d) => inSpans(labels2.reviewed, d.t)).map((d) => ({ ...d, side: sideAt(d) }));
  const candidates = truth.flatMap((g) => det.map((d) => ({ g, d, dt: Math.abs(g.t - d.t) }))).filter((x) => x.dt <= tol && (!x.d.side || x.d.side === x.g.side)).sort((a, b) => a.dt - b.dt);
  const gs = /* @__PURE__ */ new Set(), ds = /* @__PURE__ */ new Set(), pairs = [];
  for (const x of candidates) if (!gs.has(x.g) && !ds.has(x.d)) {
    gs.add(x.g);
    ds.add(x.d);
    pairs.push({ g: x.g, d: x.d });
  }
  return { truth, det, pairs, missed: truth.filter((g) => !gs.has(g)), extra: det.filter((d) => !ds.has(d)) };
}
function scoreStrikes(labels2, detected2, skeleton, tol = STRIKE_TOL) {
  const { truth, det, pairs } = matchStrikes(labels2, detected2, skeleton, tol);
  const hits = pairs.length;
  const precision = det.length ? hits / det.length : truth.length ? 0 : 1, recall = truth.length ? hits / truth.length : 1;
  return {
    truth: truth.length,
    detected: det.length,
    hits,
    missed: truth.length - hits,
    extra: det.length - hits,
    precision,
    recall,
    f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0
  };
}

// scripts/.gt-scorer-entry.ts
var frames = JSON.parse(readFileSync(process.argv[2], "utf8"));
var labels = JSON.parse(readFileSync(process.argv[3], "utf8"));
var tuning = process.argv[4] ? JSON.parse(readFileSync(process.argv[4], "utf8")) : {};
Object.assign(STRIKE_TUNING, tuning);
var fps = Number(frames.pose_fps) || 10;
var found = analyzeMatchBoth(frames.frames, fps);
var detected = found.left.strikes.map((x) => ({ ...x, player: 0 })).concat((found.right?.strikes || []).map((x) => ({ ...x, player: 1 })));
process.stdout.write(JSON.stringify(scoreStrikes(labels, detected, frames)));
