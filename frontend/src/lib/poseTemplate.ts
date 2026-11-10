// 上手い人の骨格データを「基準テンプレート」に変換する（フェーズ1）
// 骨格フレーム配列から、体の大きさ・位置に依存しない「関節角度」と
// キーポーズ（構え / 振りかぶり / 打突）を抽出してテンプレ化する。
// 角度は体格に依存しないため、大人のお手本と小学生の比較にも使える。

const TEMPLATE_KEY = 'kendo_pose_templates_v1';

function primary(frame) {
  return frame && frame.poses && frame.poses.length ? frame.poses[0] : frame;
}
function vis(p) {
  return p && typeof p.x === 'number' && (p.visibility == null || p.visibility > 0.3);
}
function mid(a, b) {
  if (!vis(a) || !vis(b)) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

// 3点 a-b-c の、b における角度（度, 0〜180）
function angleAt(a, b, c) {
  if (!vis(a) || !vis(b) || !vis(c)) return null;
  const v1x = a.x - b.x, v1y = a.y - b.y;
  const v2x = c.x - b.x, v2y = c.y - b.y;
  const m1 = Math.hypot(v1x, v1y), m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-6 || m2 < 1e-6) return null;
  let cos = (v1x * v2x + v1y * v2y) / (m1 * m2);
  cos = Math.max(-1, Math.min(1, cos));
  return (Math.acos(cos) * 180) / Math.PI;
}
// 胴（肩中心↔腰中心）の垂直からの傾き（度, +は右傾き）
function torsoLean(p) {
  const sh = mid(p.left_shoulder, p.right_shoulder);
  const hip = mid(p.left_hip, p.right_hip);
  if (!sh || !hip) return null;
  return (Math.atan2(sh.x - hip.x, -(sh.y - hip.y)) * 180) / Math.PI;
}
// 胴の長さ（正規化の基準）
function torsoLen(p) {
  const sh = mid(p.left_shoulder, p.right_shoulder);
  const hip = mid(p.left_hip, p.right_hip);
  if (!sh || !hip) return null;
  const d = Math.hypot(sh.x - hip.x, sh.y - hip.y);
  return d > 1e-4 ? d : null;
}
function jointAngles(p) {
  return {
    rightElbow: angleAt(p.right_shoulder, p.right_elbow, p.right_wrist),
    leftElbow: angleAt(p.left_shoulder, p.left_elbow, p.left_wrist),
    rightShoulder: angleAt(p.right_hip, p.right_shoulder, p.right_elbow),
    leftShoulder: angleAt(p.left_hip, p.left_shoulder, p.left_elbow),
    rightKnee: angleAt(p.right_hip, p.right_knee, p.right_ankle),
    leftKnee: angleAt(p.left_hip, p.left_knee, p.left_ankle),
  };
}
function wristPoint(p) {
  if (vis(p.left_wrist) && vis(p.right_wrist)) return mid(p.left_wrist, p.right_wrist);
  if (vis(p.left_wrist)) return p.left_wrist;
  if (vis(p.right_wrist)) return p.right_wrist;
  return null;
}
function poseFeatures(p) {
  const tl = torsoLen(p);
  const sh = mid(p.left_shoulder, p.right_shoulder);
  const hip = mid(p.left_hip, p.right_hip);
  const wr = wristPoint(p);
  let wristAbove: number | null = null, wristReach: number | null = null;
  if (wr && sh && hip && tl) {
    wristAbove = (sh.y - wr.y) / tl; // + で肩より上（振りかぶり）
    wristReach = (wr.x - hip.x) / tl; // 体の中心からの横方向の伸び
  }
  return { angles: jointAngles(p), torsoLean: torsoLean(p), wristAbove, wristReach, torsoLen: tl };
}

// 構え / 振りかぶり / 打突 のキーポーズを検出
function detectKeyPoses(feats) {
  const n = feats.length;
  const wa = feats.map((f) => (f.wristAbove == null ? -Infinity : f.wristAbove));
  let furiIdx = 0, furiMax = -Infinity;
  for (let i = 0; i < n; i++) if (wa[i] > furiMax) { furiMax = wa[i]; furiIdx = i; }
  let kamaeIdx = 0, kamaeMin = Infinity;
  for (let i = 0; i <= furiIdx; i++) if (wa[i] < kamaeMin) { kamaeMin = wa[i]; kamaeIdx = i; }
  const elbowExt = (f) => {
    const vals = [f.angles.rightElbow, f.angles.leftElbow].filter((v) => v != null);
    return vals.length ? avg(vals) : -Infinity;
  };
  let uchiIdx = furiIdx, uchiMax = -Infinity;
  for (let i = furiIdx; i < n; i++) { const e = elbowExt(feats[i]); if (e > uchiMax) { uchiMax = e; uchiIdx = i; } }
  return { kamaeIdx, furiIdx, uchiIdx };
}

const r0 = (v) => (v == null ? null : Math.round(v));
const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100);
function roundAngles(a) { const o = {}; for (const k in a) o[k] = r0(a[k]); return o; }

// 骨格フレーム → 基準テンプレート
export function buildTemplate(frames, { technique = '', master = '', ageCategory = '' } = {}) {
  const poses = (frames || []).map(primary).filter(Boolean);
  if (poses.length < 3) return null;
  const feats = poses.map(poseFeatures);
  if (feats.filter((f) => f.torsoLen != null).length < 3) return null; // 胴が取れない動画は無効
  const { kamaeIdx, furiIdx, uchiIdx } = detectKeyPoses(feats);
  const pick = (i) => {
    const f = feats[i];
    return {
      angles: roundAngles(f.angles),
      torsoLean: r0(f.torsoLean),
      wristAbove: r2(f.wristAbove),
      wristReach: r2(f.wristReach),
    };
  };
  const travel = Math.abs((feats[furiIdx].wristAbove || 0) - (feats[kamaeIdx].wristAbove || 0));
  return {
    version: 1,
    technique, master, ageCategory,
    frameCount: poses.length,
    keyPoses: { kamae: pick(kamaeIdx), furikaburi: pick(furiIdx), uchi: pick(uchiIdx) },
    rangeOfMotion: { wristTravel: r2(travel) },
    keyIndices: { kamaeIdx, furiIdx, uchiIdx },
  };
}

// テンプレの要約（画面表示用）
export function describeTemplate(t) {
  if (!t) return [];
  const d = (v) => (v == null ? '—' : `${Math.round(v)}°`);
  const kp = t.keyPoses;
  const head = [t.technique && `技: ${t.technique}`, t.master].filter(Boolean).join(' ・ ');
  return [
    ...(head ? [head] : []),
    `右肘: 構え ${d(kp.kamae.angles.rightElbow)} → 振りかぶり ${d(kp.furikaburi.angles.rightElbow)} → 打突 ${d(kp.uchi.angles.rightElbow)}`,
    `左肘: 構え ${d(kp.kamae.angles.leftElbow)} → 振りかぶり ${d(kp.furikaburi.angles.leftElbow)} → 打突 ${d(kp.uchi.angles.leftElbow)}`,
    `体の傾き: 構え ${d(kp.kamae.torsoLean)} / 打突 ${d(kp.uchi.torsoLean)}`,
    `振りの大きさ: ${t.rangeOfMotion.wristTravel}（胴の長さ基準）`,
  ];
}

const JOINT_JP = {
  rightElbow: '右肘', leftElbow: '左肘',
  rightShoulder: '右肩', leftShoulder: '左肩',
  rightKnee: '右膝', leftKnee: '左膝',
};
const POSE_JP = { kamae: '構え', furikaburi: '振りかぶり', uchi: '打突' };
const ANGLE_KEYS = ['rightElbow', 'leftElbow', 'rightShoulder', 'leftShoulder', 'rightKnee', 'leftKnee'];

// 生徒の骨格をお手本テンプレと比較し、一致度・キーポーズ別スコア・改善ヒントを返す（フェーズ2）
export function compareToTemplate(frames, t) {
  const st = buildTemplate(frames, {});
  if (!st || !t) return null;

  const angleScore = (a, b) => (a == null || b == null ? null : Math.max(0, Math.round(100 - Math.abs(a - b) * 1.5)));
  const cmpPose = (sp, tp) => {
    const scores = ANGLE_KEYS.map((k) => angleScore(sp.angles[k], tp.angles[k])).filter((v) => v != null);
    return scores.length ? Math.round(avg(scores)) : null;
  };
  const poses = {
    kamae: cmpPose(st.keyPoses.kamae, t.keyPoses.kamae),
    furikaburi: cmpPose(st.keyPoses.furikaburi, t.keyPoses.furikaburi),
    uchi: cmpPose(st.keyPoses.uchi, t.keyPoses.uchi),
  };
  const vals = Object.values(poses).filter((v) => v != null);
  const overall = vals.length ? Math.round(avg(vals)) : null;

  // お手本との角度差が大きい所を改善ヒストにする
  const diffs: any[] = [];
  for (const pose of ['kamae', 'furikaburi', 'uchi']) {
    const sp = st.keyPoses[pose].angles, tp = t.keyPoses[pose].angles;
    for (const j of ANGLE_KEYS) {
      if (sp[j] == null || tp[j] == null) continue;
      const d = sp[j] - tp[j];
      if (Math.abs(d) >= 12) diffs.push({ pose, j, d, s: sp[j], tv: tp[j] });
    }
  }
  diffs.sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  const tips = diffs.slice(0, 3).map(({ pose, j, d, s, tv }) =>
    `${POSE_JP[pose]}の${JOINT_JP[j]}が${d < 0 ? 'お手本より曲がっています（もっと伸ばそう）' : 'お手本より伸びています（少し曲げよう）'}` +
    `（あなた ${Math.round(s)}° / お手本 ${Math.round(tv)}°）`
  );

  // diffs: 違いが大きい順の上位3つ（pose=構え/振りかぶり/打突, j=関節, d=あなた−お手本 の角度）
  return {
    overall, poses, tips, diffs: diffs.slice(0, 3),
    source: { technique: t.technique || '', master: t.master || '' },
  };
}

// テンプレが8段（八段・範士）お手本由来か（buildTemplate の master に grade を入れている）
export function isEightDanTemplate(t: any): boolean {
  return /8\s*段|八段|範士/.test((t && t.master) || '');
}

// 保存済みテンプレから、比較の基準にするお手本を選ぶ。
// 優先順位: 8段×技一致 ＞ 8段 ＞ 技一致 ＞ 最新（＝できるだけ「8段のお手本」を基準にする）。
export function pickTemplateForTechnique(techniqueLabel) {
  const all: any[] = Object.values(listTemplates());
  if (!all.length) return null;
  const byNew = (a: any, b: any) => (b.savedAt || '').localeCompare(a.savedAt || '');
  const techMatch = (t: any) => !!(techniqueLabel && t.technique &&
    (t.technique === techniqueLabel || t.technique.includes(techniqueLabel) || techniqueLabel.includes(t.technique)));
  const rank = (t: any) => (isEightDanTemplate(t) && techMatch(t) ? 0 : isEightDanTemplate(t) ? 1 : techMatch(t) ? 2 : 3);
  return all.slice().sort((a, b) => rank(a) - rank(b) || byNew(a, b))[0];
}

// ---- 保存（localStorage） ----
export function listTemplates() {
  try { return JSON.parse(localStorage.getItem(TEMPLATE_KEY) || 'null') || {}; } catch { return {}; }
}
export function saveTemplate(id, template) {
  const all = listTemplates();
  all[id] = { ...template, id, savedAt: new Date().toISOString() };
  localStorage.setItem(TEMPLATE_KEY, JSON.stringify(all));
  return all[id];
}
export function loadTemplate(id) { return listTemplates()[id] || null; }
export function deleteTemplate(id) {
  const all = listTemplates();
  delete all[id];
  localStorage.setItem(TEMPLATE_KEY, JSON.stringify(all));
}
