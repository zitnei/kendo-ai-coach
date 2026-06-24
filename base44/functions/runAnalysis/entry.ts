import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const { analysis_id, user_skeleton, reference_skeleton } = await req.json();
    if (!analysis_id || !user_skeleton || !reference_skeleton) {
      return Response.json({ error: 'Missing required fields' }, { status: 400 });
    }

    await base44.entities.Analysis.update(analysis_id, { status: 'processing' });

    const userFrames = typeof user_skeleton === 'string' ? JSON.parse(user_skeleton) : user_skeleton;
    const refFrames = typeof reference_skeleton === 'string' ? JSON.parse(reference_skeleton) : reference_skeleton;

    if (!userFrames.length || !refFrames.length) {
      await base44.entities.Analysis.update(analysis_id, {
        status: 'error',
        error_message: '骨格データが空です。動画を再アップロードしてください。'
      });
      return Response.json({ error: 'Empty skeleton data' }, { status: 400 });
    }

    // --- Utilities ---
    function normalizeFrames(frames) {
      return frames.map(f => {
        const ls = f.left_shoulder, rs = f.right_shoulder;
        if (!ls || !rs) return f;
        const shoulderWidth = Math.sqrt(Math.pow(rs.x - ls.x, 2) + Math.pow(rs.y - ls.y, 2));
        if (shoulderWidth < 0.01) return f;
        const cx = (ls.x + rs.x) / 2, cy = (ls.y + rs.y) / 2;
        const out = {};
        for (const [k, v] of Object.entries(f)) {
          if (v && typeof v === 'object' && 'x' in v && 'y' in v) {
            out[k] = { x: (v.x - cx) / shoulderWidth, y: (v.y - cy) / shoulderWidth, z: v.z ? v.z / shoulderWidth : 0, visibility: v.visibility || 0 };
          } else { out[k] = v; }
        }
        return out;
      });
    }

    function angleAt(a, b, c) {
      if (!a || !b || !c) return null;
      const v1 = { x: a.x - b.x, y: a.y - b.y };
      const v2 = { x: c.x - b.x, y: c.y - b.y };
      const dot = v1.x * v2.x + v1.y * v2.y;
      const m1 = Math.sqrt(v1.x * v1.x + v1.y * v1.y);
      const m2 = Math.sqrt(v2.x * v2.x + v2.y * v2.y);
      if (m1 === 0 || m2 === 0) return null;
      return Math.acos(Math.min(1, Math.max(-1, dot / (m1 * m2)))) * (180 / Math.PI);
    }

    function dist(a, b) {
      if (!a || !b) return 0;
      return Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2));
    }

    function clampScore(v) { return Math.min(100, Math.max(0, Math.round(v))); }

    function compareRatio(userVal, refVal) {
      if (refVal === 0) return 70;
      const ratio = userVal / refVal;
      return clampScore(Math.min(ratio, 2 - ratio) * 100);
    }

    function compareDiff(userVal, refVal, scale) {
      const diff = Math.abs(userVal - refVal);
      return clampScore(100 - diff * (scale || 10));
    }

    const normUser = normalizeFrames(userFrames);
    const normRef = normalizeFrames(refFrames);

    // --- DTW ---
    function frameDistance(a, b) {
      let sum = 0, count = 0;
      const keys = ['left_wrist', 'right_wrist', 'left_shoulder', 'right_shoulder', 'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle', 'nose'];
      for (const k of keys) {
        if (a[k] && b[k]) { sum += Math.pow(a[k].x - b[k].x, 2) + Math.pow(a[k].y - b[k].y, 2); count++; }
      }
      return count > 0 ? Math.sqrt(sum / count) : 1;
    }

    function downsample(arr, target) {
      if (arr.length <= target) return arr;
      const out = [];
      const step = arr.length / target;
      for (let i = 0; i < target; i++) out.push(arr[Math.floor(i * step)]);
      return out;
    }

    const maxFrames = 70;
    const uF = downsample(normUser, maxFrames);
    const rF = downsample(normRef, maxFrames);
    const n = uF.length, m = rF.length;

    const dtw = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity));
    dtw[0][0] = 0;
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        dtw[i][j] = frameDistance(uF[i - 1], rF[j - 1]) + Math.min(dtw[i - 1][j], dtw[i][j - 1], dtw[i - 1][j - 1]);
      }
    }

    const path = [];
    let pi = n, pj = m;
    while (pi > 0 && pj > 0) {
      path.push([pi - 1, pj - 1]);
      const vals = [
        { i: pi - 1, j: pj - 1, v: dtw[pi - 1][pj - 1] },
        { i: pi - 1, j: pj, v: dtw[pi - 1][pj] },
        { i: pi, j: pj - 1, v: dtw[pi][pj - 1] }
      ];
      vals.sort((a, b) => a.v - b.v);
      pi = vals[0].i; pj = vals[0].j;
    }
    path.reverse();

    // --- 7 PHASES ---
    const phaseCount = 7;
    const phaseLen = Math.floor(path.length / phaseCount);
    const phases = {};
    const phaseNames = ['kamae', 'ashi_gamae', 'seme', 'datotsu_prep', 'fumikomi', 'datotsu', 'zanshin'];
    for (let p = 0; p < phaseCount; p++) {
      const start = p * phaseLen;
      const end = p === phaseCount - 1 ? path.length : (p + 1) * phaseLen;
      phases[phaseNames[p]] = path.slice(start, end).map(pair => ({ u: pair[0], r: pair[1] }));
    }

    // Helper: get aligned frames for a phase
    function phaseFrames(phaseKey) {
      return phases[phaseKey] || [];
    }

    // ① 構え (Kamae)
    function scoreKamae() {
      const frames = phaseFrames('kamae');
      if (!frames.length) return { score: 50, items: {} };
      let uFistY = 0, rFistY = 0, uTipH = 0, rTipH = 0, uChin = 0, rChin = 0, uCOG = 0, rCOG = 0, uSpine = 0, rSpine = 0, uShTension = 0, rShTension = 0;
      let c = 0;
      for (const f of frames) {
        const u = uF[f.u], r = rF[f.r];
        if (!u || !r) continue;
        if (u.left_wrist && r.left_wrist) { uFistY += u.left_wrist.y; rFistY += r.left_wrist.y; }
        if (u.right_wrist && u.left_wrist) { uTipH += (u.right_wrist.y + u.left_wrist.y) / 2; }
        if (r.right_wrist && r.left_wrist) { rTipH += (r.right_wrist.y + r.left_wrist.y) / 2; }
        if (u.nose && r.nose) { uChin += u.nose.y; rChin += r.nose.y; }
        if (u.left_hip && u.right_hip && u.left_ankle && u.right_ankle) {
          const hipC = (u.left_hip.x + u.right_hip.x) / 2;
          const ankC = (u.left_ankle.x + u.right_ankle.x) / 2;
          uCOG += Math.abs(hipC - ankC);
        }
        if (r.left_hip && r.right_hip && r.left_ankle && r.right_ankle) {
          const hipC = (r.left_hip.x + r.right_hip.x) / 2;
          const ankC = (r.left_ankle.x + r.right_ankle.x) / 2;
          rCOG += Math.abs(hipC - ankC);
        }
        if (u.left_shoulder && u.left_hip) uSpine += Math.abs(u.left_shoulder.x - u.left_hip.x);
        if (r.left_shoulder && r.left_hip) rSpine += Math.abs(r.left_shoulder.x - r.left_hip.x);
        if (u.left_shoulder && u.right_shoulder) uShTension += dist(u.left_shoulder, u.right_shoulder);
        if (r.left_shoulder && r.right_shoulder) rShTension += dist(r.left_shoulder, r.right_shoulder);
        c++;
      }
      if (c === 0) return { score: 50, items: {} };
      const items = {
        '左拳の位置': compareDiff(uFistY / c, rFistY / c, 200),
        '剣先の高さ': compareDiff(uTipH / c, rTipH / c, 200),
        '肩の力み': compareDiff(uShTension / c, rShTension / c, 50),
        '背筋': compareDiff(uSpine / c, rSpine / c, 50),
        '顎の位置': compareDiff(uChin / c, rChin / c, 200),
        '重心': compareDiff(uCOG / c, rCOG / c, 50)
      };
      const score = clampScore(Object.values(items).reduce((a, b) => a + b, 0) / Object.keys(items).length);
      return { score, items };
    }

    // ② 足構え (Ashi-gamae)
    function scoreAshiGamae() {
      const frames = phaseFrames('ashi_gamae');
      if (!frames.length) return { score: 50, items: {} };
      let uFootDist = 0, rFootDist = 0, uRtAngle = 0, rRtAngle = 0, uKneeAng = 0, rKneeAng = 0, uWeight = 0, rWeight = 0;
      let c = 0;
      for (const f of frames) {
        const u = uF[f.u], r = rF[f.r];
        if (!u || !r) continue;
        if (u.left_ankle && u.right_ankle) uFootDist += dist(u.left_ankle, u.right_ankle);
        if (r.left_ankle && r.right_ankle) rFootDist += dist(r.left_ankle, r.right_ankle);
        if (u.right_ankle && u.right_hip) uRtAngle += Math.abs(u.right_ankle.x - u.right_hip.x);
        if (r.right_ankle && r.right_hip) rRtAngle += Math.abs(r.right_ankle.x - r.right_hip.x);
        const uKA = angleAt(u.left_hip, u.left_knee, u.left_ankle);
        const rKA = angleAt(r.left_hip, r.left_knee, r.left_ankle);
        if (uKA !== null) uKneeAng += uKA;
        if (rKA !== null) rKneeAng += rKA;
        if (u.left_hip && u.right_hip && u.left_ankle && u.right_ankle) {
          const hipC = (u.left_hip.x + u.right_hip.x) / 2;
          const ankC = (u.left_ankle.x + u.right_ankle.x) / 2;
          uWeight += Math.abs(hipC - ankC);
        }
        if (r.left_hip && r.right_hip && r.left_ankle && r.right_ankle) {
          const hipC = (r.left_hip.x + r.right_hip.x) / 2;
          const ankC = (r.left_ankle.x + r.right_ankle.x) / 2;
          rWeight += Math.abs(hipC - ankC);
        }
        c++;
      }
      if (c === 0) return { score: 50, items: {} };
      const items = {
        '左足とかかとの距離': compareDiff(uFootDist / c, rFootDist / c, 30),
        '右足の向き': compareDiff(uRtAngle / c, rRtAngle / c, 50),
        '左膝の曲がり': compareDiff(uKneeAng / c, rKneeAng / c, 2),
        '重心配分': compareDiff(uWeight / c, rWeight / c, 50)
      };
      const score = clampScore(Object.values(items).reduce((a, b) => a + b, 0) / Object.keys(items).length);
      return { score, items };
    }

    // ③ 攻め (Seme)
    function scoreSeme() {
      const frames = phaseFrames('seme');
      if (frames.length < 2) return { score: 50, items: {} };
      let uTipMove = 0, rTipMove = 0, uFootMove = 0, rFootMove = 0, uCenter = 0, rCenter = 0, uMaai = 0, rMaai = 0;
      for (let i = 1; i < frames.length; i++) {
        const u0 = uF[frames[i - 1].u], u1 = uF[frames[i].u];
        const r0 = rF[frames[i - 1].r], r1 = rF[frames[i].r];
        if (u0 && u1 && u0.left_wrist && u1.left_wrist) uTipMove += dist(u0.left_wrist, u1.left_wrist);
        if (r0 && r1 && r0.left_wrist && r1.left_wrist) rTipMove += dist(r0.left_wrist, r1.left_wrist);
        if (u0 && u1 && u0.right_ankle && u1.right_ankle) uFootMove += dist(u0.right_ankle, u1.right_ankle);
        if (r0 && r1 && r0.right_ankle && r1.right_ankle) rFootMove += dist(r0.right_ankle, r1.right_ankle);
        if (u0 && u1 && u0.left_shoulder && u1.left_shoulder) uCenter += Math.abs(u0.left_shoulder.x - u1.left_shoulder.x);
        if (r0 && r1 && r0.left_shoulder && r1.left_shoulder) rCenter += Math.abs(r0.left_shoulder.x - r1.left_shoulder.x);
        if (u0 && r0 && u0.left_wrist && r0.left_wrist) uMaai += dist(u0.left_wrist, r0.left_wrist);
        if (r0 && r0.left_wrist) rMaai += 0.1;
      }
      const items = {
        '剣先の攻め': compareRatio(uTipMove, rTipMove),
        '足の攻め': compareRatio(uFootMove, rFootMove),
        '中心の取り方': compareDiff(uCenter, rCenter, 50),
        '間合い': compareRatio(uMaai, Math.max(rMaai, 0.1))
      };
      const score = clampScore(Object.values(items).reduce((a, b) => a + b, 0) / Object.keys(items).length);
      return { score, items };
    }

    // ④ 打突準備 (Datotsu prep)
    function scoreDatotsuPrep() {
      const frames = phaseFrames('datotsu_prep');
      if (frames.length < 2) return { score: 50, items: {} };
      let uLift = 0, rLift = 0, uTraj = 0, rTraj = 0, uShOpen = 0, rShOpen = 0, uKneeChange = 0, rKneeChange = 0;
      for (let i = 1; i < frames.length; i++) {
        const u0 = uF[frames[i - 1].u], u1 = uF[frames[i].u];
        const r0 = rF[frames[i - 1].r], r1 = rF[frames[i].r];
        if (u0 && u1 && u0.left_wrist && u1.left_wrist) uLift += (u0.left_wrist.y - u1.left_wrist.y);
        if (r0 && r1 && r0.left_wrist && r1.left_wrist) rLift += (r0.left_wrist.y - r1.left_wrist.y);
        if (u0 && u1 && u0.right_wrist && u1.right_wrist) uTraj += dist(u0.right_wrist, u1.right_wrist);
        if (r0 && r1 && r0.right_wrist && r1.right_wrist) rTraj += dist(r0.right_wrist, r1.right_wrist);
        if (u0 && u1 && u0.left_shoulder && u0.right_shoulder && u1.left_shoulder && u1.right_shoulder) {
          uShOpen += Math.abs(dist(u0.left_shoulder, u0.right_shoulder) - dist(u1.left_shoulder, u1.right_shoulder));
        }
        if (r0 && r1 && r0.left_shoulder && r0.right_shoulder && r1.left_shoulder && r1.right_shoulder) {
          rShOpen += Math.abs(dist(r0.left_shoulder, r0.right_shoulder) - dist(r1.left_shoulder, r1.right_shoulder));
        }
        const uK0 = angleAt(u0?.left_hip, u0?.left_knee, u0?.left_ankle);
        const uK1 = angleAt(u1?.left_hip, u1?.left_knee, u1?.left_ankle);
        if (uK0 !== null && uK1 !== null) uKneeChange += Math.abs(uK0 - uK1);
        const rK0 = angleAt(r0?.left_hip, r0?.left_knee, r0?.left_ankle);
        const rK1 = angleAt(r1?.left_hip, r1?.left_knee, r1?.left_ankle);
        if (rK0 !== null && rK1 !== null) rKneeChange += Math.abs(rK0 - rK1);
      }
      const items = {
        '左拳の上がり方': compareRatio(uLift, rLift),
        '竹刀の軌道': compareRatio(uTraj, rTraj),
        '肩の開き': compareDiff(uShOpen, rShOpen, 50),
        '左足のため': compareDiff(uKneeChange, rKneeChange, 3)
      };
      const score = clampScore(Object.values(items).reduce((a, b) => a + b, 0) / Object.keys(items).length);
      return { score, items };
    }

    // ⑤ 踏み込み (Fumikomi)
    function scoreFumikomi() {
      const frames = phaseFrames('fumikomi');
      if (frames.length < 2) return { score: 50, items: {} };
      let uRtLand = 0, rRtLand = 0, uLtPush = 0, rLtPush = 0, uPelvis = 0, rPelvis = 0, uFwdSpeed = 0, rFwdSpeed = 0;
      for (let i = 1; i < frames.length; i++) {
        const u0 = uF[frames[i - 1].u], u1 = uF[frames[i].u];
        const r0 = rF[frames[i - 1].r], r1 = rF[frames[i].r];
        if (u0 && u1 && u0.right_ankle && u1.right_ankle) uRtLand += dist(u0.right_ankle, u1.right_ankle);
        if (r0 && r1 && r0.right_ankle && r1.right_ankle) rRtLand += dist(r0.right_ankle, r1.right_ankle);
        if (u0 && u1 && u0.left_ankle && u1.left_ankle) uLtPush += dist(u0.left_ankle, u1.left_ankle);
        if (r0 && r1 && r0.left_ankle && r1.left_ankle) rLtPush += dist(r0.left_ankle, r1.left_ankle);
        if (u0 && u1 && u0.left_hip && u0.right_hip && u1.left_hip && u1.right_hip) {
          const u0p = (u0.left_hip.x + u0.right_hip.x) / 2;
          const u1p = (u1.left_hip.x + u1.right_hip.x) / 2;
          uPelvis += Math.abs(u1p - u0p);
        }
        if (r0 && r1 && r0.left_hip && r0.right_hip && r1.left_hip && r1.right_hip) {
          const r0p = (r0.left_hip.x + r0.right_hip.x) / 2;
          const r1p = (r1.left_hip.x + r1.right_hip.x) / 2;
          rPelvis += Math.abs(r1p - r0p);
        }
        if (u0 && u1 && u0.nose && u1.nose) uFwdSpeed += Math.abs(u1.nose.x - u0.nose.x);
        if (r0 && r1 && r0.nose && r1.nose) rFwdSpeed += Math.abs(r1.nose.x - r0.nose.x);
      }
      const items = {
        '右足着地': compareRatio(uRtLand, rRtLand),
        '左足の押し': compareRatio(uLtPush, rLtPush),
        '骨盤移動': compareRatio(uPelvis, rPelvis),
        '重心前進速度': compareRatio(uFwdSpeed, rFwdSpeed)
      };
      const score = clampScore(Object.values(items).reduce((a, b) => a + b, 0) / Object.keys(items).length);
      return { score, items };
    }

    // ⑥ 打突 (Datotsu)
    function scoreDatotsu() {
      const frames = phaseFrames('datotsu');
      if (!frames.length) return { score: 50, items: {} };
      let uWristX = 0, rWristX = 0, uLExt = 0, rLExt = 0, uRtDom = 0, rRtDom = 0, uShRise = 0, rShRise = 0;
      let c = 0;
      for (const f of frames) {
        const u = uF[f.u], r = rF[f.r];
        if (!u || !r) continue;
        if (u.left_wrist && r.left_wrist) { uWristX += u.left_wrist.x; rWristX += r.left_wrist.x; }
        if (u.left_wrist && u.left_shoulder) uLExt += dist(u.left_wrist, u.left_shoulder);
        if (r.left_wrist && r.left_shoulder) rLExt += dist(r.left_wrist, r.left_shoulder);
        if (u.left_wrist && u.right_wrist) uRtDom += dist(u.left_wrist, u.right_wrist);
        if (r.left_wrist && r.right_wrist) rRtDom += dist(r.left_wrist, r.right_wrist);
        if (u.left_shoulder && u.right_shoulder && u.nose) uShRise += Math.abs(((u.left_shoulder.y + u.right_shoulder.y) / 2) - u.nose.y);
        if (r.left_shoulder && r.right_shoulder && r.nose) rShRise += Math.abs(((r.left_shoulder.y + r.right_shoulder.y) / 2) - r.nose.y);
        c++;
      }
      if (c === 0) return { score: 50, items: {} };
      const items = {
        '面金中央に当たるか': compareDiff(uWristX / c, rWristX / c, 50),
        '左拳が伸びるか': compareRatio(uLExt / c, rLExt / c),
        '右手が強すぎないか': compareDiff(uRtDom / c, rRtDom / c, 30),
        '肩が上がらないか': compareDiff(uShRise / c, rShRise / c, 100)
      };
      const score = clampScore(Object.values(items).reduce((a, b) => a + b, 0) / Object.keys(items).length);
      return { score, items };
    }

    // ⑦ 打突後 (Zanshin)
    function scoreZanshin() {
      const frames = phaseFrames('zanshin');
      if (frames.length < 2) return { score: 50, items: {} };
      let uSway = 0, rSway = 0, uPassSpeed = 0, rPassSpeed = 0, uPosture = 0, rPosture = 0;
      for (let i = 1; i < frames.length; i++) {
        const u0 = uF[frames[i - 1].u], u1 = uF[frames[i].u];
        const r0 = rF[frames[i - 1].r], r1 = rF[frames[i].r];
        if (u0 && u1 && u0.left_hip && u0.right_hip && u1.left_hip && u1.right_hip) {
          const u0c = { x: (u0.left_hip.x + u0.right_hip.x) / 2, y: (u0.left_hip.y + u0.right_hip.y) / 2 };
          const u1c = { x: (u1.left_hip.x + u1.right_hip.x) / 2, y: (u1.left_hip.y + u1.right_hip.y) / 2 };
          uSway += dist(u0c, u1c);
        }
        if (r0 && r1 && r0.left_hip && r0.right_hip && r1.left_hip && r1.right_hip) {
          const r0c = { x: (r0.left_hip.x + r0.right_hip.x) / 2, y: (r0.left_hip.y + r0.right_hip.y) / 2 };
          const r1c = { x: (r1.left_hip.x + r1.right_hip.x) / 2, y: (r1.left_hip.y + r1.right_hip.y) / 2 };
          rSway += dist(r0c, r1c);
        }
        if (u0 && u1 && u0.nose && u1.nose) uPassSpeed += Math.abs(u1.nose.x - u0.nose.x);
        if (r0 && r1 && r0.nose && r1.nose) rPassSpeed += Math.abs(r1.nose.x - r0.nose.x);
        if (u0 && u1 && u0.left_shoulder && u0.left_hip && u1.left_shoulder && u1.left_hip) {
          uPosture += Math.abs(Math.abs(u0.left_shoulder.x - u0.left_hip.x) - Math.abs(u1.left_shoulder.x - u1.left_hip.x));
        }
        if (r0 && r1 && r0.left_shoulder && r0.left_hip && r1.left_shoulder && r1.left_hip) {
          rPosture += Math.abs(Math.abs(r0.left_shoulder.x - r0.left_hip.x) - Math.abs(r1.left_shoulder.x - r1.left_hip.x));
        }
      }
      const items = {
        '残心': compareRatio(rSway, uSway),
        '通過速度': compareRatio(uPassSpeed, rPassSpeed),
        '体勢維持': compareDiff(uPosture, rPosture, 50)
      };
      const score = clampScore(Object.values(items).reduce((a, b) => a + b, 0) / Object.keys(items).length);
      return { score, items };
    }

    // --- Calculate all ---
    const kamae = scoreKamae();
    const ashiGamae = scoreAshiGamae();
    const seme = scoreSeme();
    const datotsuPrep = scoreDatotsuPrep();
    const fumikomi = scoreFumikomi();
    const datotsu = scoreDatotsu();
    const zanshin = scoreZanshin();

    const totalScore = Math.round(
      (kamae.score + ashiGamae.score + seme.score + datotsuPrep.score + fumikomi.score + datotsu.score + zanshin.score) / 7
    );

    const scoreDetails = {
      total_score: totalScore,
      phases: [
        { name: '構え', key: 'kamae', score: kamae.score, items: kamae.items },
        { name: '足構え', key: 'ashi_gamae', score: ashiGamae.score, items: ashiGamae.items },
        { name: '攻め', key: 'seme', score: seme.score, items: seme.items },
        { name: '打突準備', key: 'datotsu_prep', score: datotsuPrep.score, items: datotsuPrep.items },
        { name: '踏み込み', key: 'fumikomi', score: fumikomi.score, items: fumikomi.items },
        { name: '打突', key: 'datotsu', score: datotsu.score, items: datotsu.items },
        { name: '打突後', key: 'zanshin', score: zanshin.score, items: zanshin.items },
      ]
    };

    // Timeseries: track left wrist Y and hip center X for comparison
    const timeseriesData = path.map((pair, idx) => {
      const uf = uF[pair[0]] || {};
      const rf = rF[pair[1]] || {};
      const uHipC = uf.left_hip && uf.right_hip ? (uf.left_hip.x + uf.right_hip.x) / 2 : null;
      const rHipC = rf.left_hip && rf.right_hip ? (rf.left_hip.x + rf.right_hip.x) / 2 : null;
      return {
        frame: idx,
        user_left_wrist_y: uf.left_wrist ? uf.left_wrist.y : null,
        ref_left_wrist_y: rf.left_wrist ? rf.left_wrist.y : null,
        user_hip_x: uHipC,
        ref_hip_x: rHipC
      };
    });

    // AI Coach Comment
    let aiComment = '';
    try {
      const lowestPhase = scoreDetails.phases.slice().sort((a, b) => a.score - b.score)[0];
      const highestPhase = scoreDetails.phases.slice().sort((a, b) => b.score - a.score)[0];
      const commentPrompt = `あなたは剣道の指導者です。以下の7フェーズ分析結果を基に、選手へのアドバイスを日本語で書いてください。

ルール：
- 最初に良い点を1つ言う（${highestPhase.name}：${highestPhase.score}点）
- 次に一番直すべき点を1つだけ言う（${lowestPhase.name}：${lowestPhase.score}点）
- 数値を使って説明する
- 練習方法を具体的に1つ出す
- 不安を煽らず、上達できる前向きな言い方にする
- 200文字以内で簡潔に

分析結果:
${JSON.stringify(scoreDetails, null, 2)}`;

      const llmResult = await base44.integrations.Core.InvokeLLM({
        prompt: commentPrompt
      });
      aiComment = typeof llmResult === 'string' ? llmResult : (llmResult.response || llmResult.text || JSON.stringify(llmResult));
    } catch (llmError) {
      const phases = scoreDetails.phases;
      const lowest = phases.slice().sort((a, b) => a.score - b.score)[0];
      aiComment = `総合スコアは${totalScore}点です。${lowest.name}（${lowest.score}点）の改善が効果的です。日々の素振りで確認しましょう。`;
    }

    // Save
    await base44.entities.Analysis.update(analysis_id, {
      status: 'completed',
      total_score: totalScore,
      kamae_score: kamae.score,
      ashi_gamae_score: ashiGamae.score,
      seme_score: seme.score,
      datotsu_prep_score: datotsuPrep.score,
      fumikomi_score: fumikomi.score,
      datotsu_score: datotsu.score,
      zanshin_score: zanshin.score,
      score_details: JSON.stringify(scoreDetails),
      timeseries_data: JSON.stringify(timeseriesData),
      ai_comment: aiComment,
      phase_data: JSON.stringify(phases)
    });

    return Response.json({
      success: true,
      analysis_id,
      scores: scoreDetails,
      ai_comment: aiComment
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});