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

    // Update status to processing
    await base44.entities.Analysis.update(analysis_id, { status: 'processing' });

    // Parse skeleton data
    const userFrames = typeof user_skeleton === 'string' ? JSON.parse(user_skeleton) : user_skeleton;
    const refFrames = typeof reference_skeleton === 'string' ? JSON.parse(reference_skeleton) : reference_skeleton;

    if (!userFrames.length || !refFrames.length) {
      await base44.entities.Analysis.update(analysis_id, { 
        status: 'error', 
        error_message: '骨格データが空です。動画を再アップロードしてください。' 
      });
      return Response.json({ error: 'Empty skeleton data' }, { status: 400 });
    }

    // --- NORMALIZATION: normalize by shoulder width ---
    function normalizeFrames(frames) {
      return frames.map(f => {
        const ls = f.left_shoulder;
        const rs = f.right_shoulder;
        if (!ls || !rs) return f;
        const shoulderWidth = Math.sqrt(
          Math.pow(rs.x - ls.x, 2) + Math.pow(rs.y - ls.y, 2)
        );
        if (shoulderWidth < 0.01) return f;
        const centerX = (ls.x + rs.x) / 2;
        const centerY = (ls.y + rs.y) / 2;
        const normalized = {};
        for (const [key, val] of Object.entries(f)) {
          if (val && typeof val === 'object' && 'x' in val && 'y' in val) {
            normalized[key] = {
              x: (val.x - centerX) / shoulderWidth,
              y: (val.y - centerY) / shoulderWidth,
              z: val.z ? val.z / shoulderWidth : 0,
              visibility: val.visibility || 0
            };
          } else {
            normalized[key] = val;
          }
        }
        return normalized;
      });
    }

    const normUser = normalizeFrames(userFrames);
    const normRef = normalizeFrames(refFrames);

    // --- DTW: Dynamic Time Warping ---
    function frameDistance(a, b) {
      let sum = 0;
      let count = 0;
      const keys = ['left_wrist', 'right_wrist', 'left_shoulder', 'right_shoulder',
                     'left_hip', 'right_hip', 'left_knee', 'right_knee',
                     'left_ankle', 'right_ankle', 'nose'];
      for (const k of keys) {
        if (a[k] && b[k]) {
          sum += Math.pow(a[k].x - b[k].x, 2) + Math.pow(a[k].y - b[k].y, 2);
          count++;
        }
      }
      return count > 0 ? Math.sqrt(sum / count) : 1;
    }

    // Simplified DTW with downsampling for performance
    function downsample(arr, targetLen) {
      if (arr.length <= targetLen) return arr;
      const result = [];
      const step = arr.length / targetLen;
      for (let i = 0; i < targetLen; i++) {
        result.push(arr[Math.floor(i * step)]);
      }
      return result;
    }

    const maxFrames = 60;
    const uFrames = downsample(normUser, maxFrames);
    const rFrames = downsample(normRef, maxFrames);

    const n = uFrames.length;
    const m = rFrames.length;

    // DTW cost matrix
    const dtw = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity));
    dtw[0][0] = 0;
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        const cost = frameDistance(uFrames[i - 1], rFrames[j - 1]);
        dtw[i][j] = cost + Math.min(dtw[i - 1][j], dtw[i][j - 1], dtw[i - 1][j - 1]);
      }
    }

    // DTW path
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
      pi = vals[0].i;
      pj = vals[0].j;
    }
    path.reverse();

    // --- PHASE ESTIMATION ---
    // Divide DTW-aligned path into 5 phases
    const phaseLen = Math.floor(path.length / 5);
    const phases = {
      kamae: path.slice(0, phaseLen).map(p => p[0]),
      furikaburi: path.slice(phaseLen, phaseLen * 2).map(p => p[0]),
      pre_impact: path.slice(phaseLen * 2, phaseLen * 3).map(p => p[0]),
      impact: path.slice(phaseLen * 3, phaseLen * 4).map(p => p[0]),
      zanshin: path.slice(phaseLen * 4).map(p => p[0])
    };

    // --- SCORING ---

    // 1. Left hand height during furikaburi
    function calcLeftHandScore() {
      const furiFrames = phases.furikaburi;
      if (!furiFrames.length) return { score: 50, problem: 'データ不足', difference: '' };
      let userMaxHeight = 0;
      let refMaxHeight = 0;
      for (const i of furiFrames) {
        if (uFrames[i] && uFrames[i].left_wrist && uFrames[i].nose) {
          const diff = uFrames[i].nose.y - uFrames[i].left_wrist.y;
          userMaxHeight = Math.max(userMaxHeight, diff);
        }
      }
      for (const pair of path.filter(p => furiFrames.includes(p[0]))) {
        const j = pair[1];
        if (rFrames[j] && rFrames[j].left_wrist && rFrames[j].nose) {
          const diff = rFrames[j].nose.y - rFrames[j].left_wrist.y;
          refMaxHeight = Math.max(refMaxHeight, diff);
        }
      }
      if (refMaxHeight === 0) return { score: 70, problem: '参考データ不足', difference: '' };
      const ratio = userMaxHeight / refMaxHeight;
      const score = Math.min(100, Math.max(0, Math.round(ratio * 100)));
      const diffPct = Math.round((1 - ratio) * 100);
      return {
        score,
        problem: score < 70 ? '振りかぶり時の左手が基準より低い' : '左手の振りかぶりは良好です',
        difference: diffPct > 0 ? `お手本より${diffPct}%低い` : `お手本と同等以上`
      };
    }

    // 2. Right hand pull speed
    function calcRightHandPullScore() {
      const impactFrames = phases.impact;
      if (impactFrames.length < 2) return { score: 50, problem: 'データ不足', difference: '' };
      function calcSpeed(frames, data) {
        let maxSpeed = 0;
        for (let k = 1; k < frames.length; k++) {
          const prev = data[frames[k - 1]];
          const curr = data[frames[k]];
          if (prev && curr && prev.right_wrist && curr.right_wrist) {
            const dx = curr.right_wrist.x - prev.right_wrist.x;
            const dy = curr.right_wrist.y - prev.right_wrist.y;
            const speed = Math.sqrt(dx * dx + dy * dy);
            maxSpeed = Math.max(maxSpeed, speed);
          }
        }
        return maxSpeed;
      }
      const userSpeed = calcSpeed(impactFrames, uFrames);
      const refIndices = path.filter(p => impactFrames.includes(p[0])).map(p => p[1]);
      const refSpeed = calcSpeed(refIndices, rFrames);
      if (refSpeed === 0) return { score: 70, problem: '参考データ不足', difference: '' };
      const ratio = userSpeed / refSpeed;
      const score = Math.min(100, Math.max(0, Math.round(ratio * 100)));
      const diffPct = Math.round((1 - ratio) * 100);
      return {
        score,
        problem: score < 70 ? '右手の引き手速度が不足' : '右手の引き手は良好です',
        difference: diffPct > 0 ? `お手本より${diffPct}%弱い` : `お手本と同等以上`
      };
    }

    // 3. Core stability
    function calcCoreStabilityScore() {
      let userSway = 0;
      let refSway = 0;
      let uCount = 0;
      let rCount = 0;
      for (let i = 1; i < uFrames.length; i++) {
        const prev = uFrames[i - 1];
        const curr = uFrames[i];
        if (prev.left_shoulder && prev.right_shoulder && curr.left_shoulder && curr.right_shoulder &&
            prev.left_hip && prev.right_hip && curr.left_hip && curr.right_hip) {
          const prevCenterX = (prev.left_shoulder.x + prev.right_shoulder.x + prev.left_hip.x + prev.right_hip.x) / 4;
          const currCenterX = (curr.left_shoulder.x + curr.right_shoulder.x + curr.left_hip.x + curr.right_hip.x) / 4;
          userSway += Math.abs(currCenterX - prevCenterX);
          uCount++;
        }
      }
      for (let i = 1; i < rFrames.length; i++) {
        const prev = rFrames[i - 1];
        const curr = rFrames[i];
        if (prev.left_shoulder && prev.right_shoulder && curr.left_shoulder && curr.right_shoulder &&
            prev.left_hip && prev.right_hip && curr.left_hip && curr.right_hip) {
          const prevCenterX = (prev.left_shoulder.x + prev.right_shoulder.x + prev.left_hip.x + prev.right_hip.x) / 4;
          const currCenterX = (curr.left_shoulder.x + curr.right_shoulder.x + curr.left_hip.x + curr.right_hip.x) / 4;
          refSway += Math.abs(currCenterX - prevCenterX);
          rCount++;
        }
      }
      const avgUserSway = uCount > 0 ? userSway / uCount : 0;
      const avgRefSway = rCount > 0 ? refSway / rCount : 0.01;
      const ratio = avgRefSway / Math.max(avgUserSway, 0.001);
      const score = Math.min(100, Math.max(0, Math.round(Math.min(ratio, 1) * 100)));
      return {
        score,
        problem: score >= 70 ? '体幹の左右ブレは少ない' : '体幹の左右ブレが大きい',
        difference: ''
      };
    }

    // 4. Left foot power (angle at knee)
    function calcLeftFootPowerScore() {
      const preImpactFrames = phases.pre_impact;
      if (!preImpactFrames.length) return { score: 50, problem: 'データ不足', difference: '' };
      function calcAngle(hip, knee, ankle) {
        if (!hip || !knee || !ankle) return null;
        const v1 = { x: hip.x - knee.x, y: hip.y - knee.y };
        const v2 = { x: ankle.x - knee.x, y: ankle.y - knee.y };
        const dot = v1.x * v2.x + v1.y * v2.y;
        const mag1 = Math.sqrt(v1.x * v1.x + v1.y * v1.y);
        const mag2 = Math.sqrt(v2.x * v2.x + v2.y * v2.y);
        if (mag1 === 0 || mag2 === 0) return null;
        return Math.acos(Math.min(1, Math.max(-1, dot / (mag1 * mag2)))) * (180 / Math.PI);
      }
      let userAngle = 0;
      let refAngle = 0;
      let uc = 0;
      let rc = 0;
      for (const i of preImpactFrames) {
        if (uFrames[i]) {
          const a = calcAngle(uFrames[i].left_hip, uFrames[i].left_knee, uFrames[i].left_ankle);
          if (a !== null) { userAngle += a; uc++; }
        }
      }
      for (const pair of path.filter(p => preImpactFrames.includes(p[0]))) {
        const j = pair[1];
        if (rFrames[j]) {
          const a = calcAngle(rFrames[j].left_hip, rFrames[j].left_knee, rFrames[j].left_ankle);
          if (a !== null) { refAngle += a; rc++; }
        }
      }
      const avgUser = uc > 0 ? userAngle / uc : 180;
      const avgRef = rc > 0 ? refAngle / rc : 180;
      const diff = Math.abs(avgUser - avgRef);
      const score = Math.min(100, Math.max(0, Math.round(100 - diff * 2)));
      return {
        score,
        problem: score < 70 ? '打突直前の左足の溜めがやや浅い' : '左足の溜めは良好です',
        difference: diff > 5 ? `お手本との角度差: ${Math.round(diff)}度` : 'お手本と近い角度です'
      };
    }

    // 5. Timing score
    function calcTimingScore() {
      const impactFrames = phases.impact;
      if (impactFrames.length < 2) return { score: 50, problem: 'データ不足', difference: '' };
      let wristPeakIdx = 0;
      let maxWristSpeed = 0;
      let footPeakIdx = 0;
      let maxFootSpeed = 0;
      for (let k = 1; k < impactFrames.length; k++) {
        const prev = uFrames[impactFrames[k - 1]];
        const curr = uFrames[impactFrames[k]];
        if (prev && curr) {
          if (prev.right_wrist && curr.right_wrist) {
            const s = Math.sqrt(Math.pow(curr.right_wrist.x - prev.right_wrist.x, 2) + Math.pow(curr.right_wrist.y - prev.right_wrist.y, 2));
            if (s > maxWristSpeed) { maxWristSpeed = s; wristPeakIdx = k; }
          }
          if (prev.left_ankle && curr.left_ankle) {
            const s = Math.sqrt(Math.pow(curr.left_ankle.x - prev.left_ankle.x, 2) + Math.pow(curr.left_ankle.y - prev.left_ankle.y, 2));
            if (s > maxFootSpeed) { maxFootSpeed = s; footPeakIdx = k; }
          }
        }
      }
      const timingDiff = Math.abs(wristPeakIdx - footPeakIdx);
      const score = Math.min(100, Math.max(0, Math.round(100 - timingDiff * 15)));
      return {
        score,
        problem: score < 70 ? '手首速度ピークと踏み込みにズレがある' : '打突タイミングは良好です',
        difference: timingDiff > 0 ? `${timingDiff}フレームのズレ` : '同期しています'
      };
    }

    // 6. Zanshin score
    function calcZanshinScore() {
      const zanshinFrames = phases.zanshin;
      if (zanshinFrames.length < 2) return { score: 50, problem: 'データ不足', difference: '' };
      let stability = 0;
      let count = 0;
      for (let k = 1; k < zanshinFrames.length; k++) {
        const prev = uFrames[zanshinFrames[k - 1]];
        const curr = uFrames[zanshinFrames[k]];
        if (prev && curr && prev.nose && curr.nose && prev.left_hip && curr.left_hip && prev.right_hip && curr.right_hip) {
          const prevCenter = { x: (prev.left_hip.x + prev.right_hip.x) / 2, y: (prev.left_hip.y + prev.right_hip.y) / 2 };
          const currCenter = { x: (curr.left_hip.x + curr.right_hip.x) / 2, y: (curr.left_hip.y + curr.right_hip.y) / 2 };
          stability += Math.sqrt(Math.pow(currCenter.x - prevCenter.x, 2) + Math.pow(currCenter.y - prevCenter.y, 2));
          count++;
        }
      }
      const avgMovement = count > 0 ? stability / count : 0;
      const score = Math.min(100, Math.max(0, Math.round(100 - avgMovement * 500)));
      return {
        score,
        problem: score >= 70 ? '残心の姿勢保持は良好です' : '残心時の重心が不安定です',
        difference: ''
      };
    }

    const leftHand = calcLeftHandScore();
    const rightHandPull = calcRightHandPullScore();
    const coreStability = calcCoreStabilityScore();
    const leftFootPower = calcLeftFootPowerScore();
    const timing = calcTimingScore();
    const zanshin = calcZanshinScore();

    const totalScore = Math.round(
      (leftHand.score + rightHandPull.score + coreStability.score +
       leftFootPower.score + timing.score + zanshin.score) / 6
    );

    const scoreDetails = {
      total_score: totalScore,
      left_hand: leftHand,
      right_hand_pull: rightHandPull,
      core_stability: coreStability,
      left_foot: leftFootPower,
      timing: timing,
      zanshin: zanshin
    };

    // Generate timeseries data for graphs
    const timeseriesData = path.map((pair, idx) => {
      const ui = pair[0];
      const ri = pair[1];
      const uf = uFrames[ui] || {};
      const rf = rFrames[ri] || {};
      return {
        frame: idx,
        user_left_wrist_y: uf.left_wrist ? uf.left_wrist.y : null,
        ref_left_wrist_y: rf.left_wrist ? rf.left_wrist.y : null,
        user_right_wrist_y: uf.right_wrist ? uf.right_wrist.y : null,
        ref_right_wrist_y: rf.right_wrist ? rf.right_wrist.y : null
      };
    });

    // Generate AI Coach Comment via LLM
    let aiComment = '';
    try {
      const commentPrompt = `あなたは剣道の指導者です。以下の分析結果を基に、選手へのアドバイスを日本語で書いてください。

ルール：
- 最初に良い点を1つ言う
- 次に一番直すべき点を1つだけ言う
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
      aiComment = `総合スコアは${totalScore}点です。${
        leftHand.score < rightHandPull.score && leftHand.score < coreStability.score
          ? leftHand.problem + '。' + leftHand.difference
          : rightHandPull.score < coreStability.score
            ? rightHandPull.problem + '。' + rightHandPull.difference
            : coreStability.problem
      }。日々の素振りで改善を目指しましょう。`;
    }

    // Save results
    await base44.entities.Analysis.update(analysis_id, {
      status: 'completed',
      total_score: totalScore,
      left_hand_score: leftHand.score,
      right_hand_pull_score: rightHandPull.score,
      core_stability_score: coreStability.score,
      left_foot_power_score: leftFootPower.score,
      timing_score: timing.score,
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