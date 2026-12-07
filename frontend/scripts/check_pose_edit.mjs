// 骨格を細かく直す計算（lib/poseEdit.ts）を確かめる。
//   node scripts/check_pose_edit.mjs
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-poseedit-'));
const out = path.join(dir, 'bundle.mjs');
const entry = path.join(dir, 'entry.ts');
await writeFile(entry, `export * from ${JSON.stringify(path.resolve('src/lib/poseEdit.ts'))};
export { poseFixesFrom, POSE_FIX_UPLOAD } from ${JSON.stringify(path.resolve('src/lib/poseFixSync.ts'))};`);
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const m = await import(pathToFileURL(out));

let fails = 0;
const ok = (cond, name) => { if (!cond) { fails++; console.error('NG', name); } else console.log('ok', name); };
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

const pose = (x, y = 0.5) => ({
  nose: { x, y: y - 0.3, visibility: 0.9 },
  left_shoulder: { x: x + 0.02, y: y - 0.2, visibility: 0.9 }, right_shoulder: { x: x - 0.02, y: y - 0.2, visibility: 0.9 },
  left_hip: { x: x + 0.02, y, visibility: 0.9 }, right_hip: { x: x - 0.02, y, visibility: 0.2 },
});
const fr = (a, b) => ({ poses: [a, b], status: [a ? 'tracked' : 'undetected', b ? 'tracked' : 'undetected'] });

// 関節1つ
const p0 = pose(0.5);
const p1 = m.shiftJoint(p0, 'nose', 0.01, -0.02);
ok(near(p1.nose.x, 0.51) && near(p1.nose.y, 0.18) && p1.nose.visibility === 1, '関節1つを動かす（動かした関節は見えている）');
ok(p0.nose.x === 0.5 && p1.left_hip.x === p0.left_hip.x, '元の骨格とほかの関節は変えない');
ok(m.shiftJoint(p0, 'nose', 5, 5).nose.x === 1 && m.shiftJoint(p0, 'left_knee', 1, 1).left_knee === undefined, '画面の外へ出さない・無い関節は作らない');

// 体ぜんぶ
const p2 = m.shiftPose(p0, 0.1, 0.05);
ok(near(p2.nose.x - p0.nose.x, 0.1) && near(p2.right_hip.y - p0.right_hip.y, 0.05) && p2.right_hip.visibility === 0.2, '体ぜんぶを同じだけ動かす（見え方は変えない）');
const p3 = m.shiftPose(p0, 0.9, 0);
ok(near(p3.left_hip.x, 1) && near(p3.left_hip.x - p3.right_hip.x, 0.04), '端に着いたら止まり、形はつぶれない');
const p4 = m.scalePose(p0, 2);
ok(near(p4.left_hip.x - p4.right_hip.x, 0.08) && near(p4.left_hip.y - p4.nose.y, 0.6), '体を2倍にする');

// 隠す・置く
ok(m.setJointVisible(p0, 'nose', false).nose.visibility === 0 && m.setJointVisible(p0, 'right_hip', true).right_hip.visibility === 1, '関節を隠す・出す');
const p5 = m.placeJoint(p0, 'left_knee', 0.6, 0.7);
ok(p5.left_knee.x === 0.6 && p5.left_knee.visibility === 1 && p0.left_knee === undefined, '無かった関節を置く');

// 近いコマ・つなぐ
const F = [fr(pose(0.2), pose(0.8)), fr(null, pose(0.8)), fr(null, { left_hip: { x: 0.8, y: 0.5 }, right_hip: { x: 0.8, y: 0.5 }, position_only: true }), fr(null, null), fr(pose(0.6), null)];
ok(m.nearestPose(F, 2, 0, -1).index === 0 && m.nearestPose(F, 2, 0, 1).index === 4 && m.nearestPose(F, 0, 0, -1) === null, '前・次の骨格があるコマを探す');
ok(m.nearestPose(F, 3, 1, -1).index === 1, '位置だけの骨格は写す元にしない');
const cp = m.clonePose({ ...pose(0.3), interpolated: true, position_only: true });
ok(cp.interpolated === undefined && cp.position_only === undefined && cp.nose.x === 0.3, '写すとき「推定」「位置だけ」の印は持って行かない');
const tw = m.tweenPoses(pose(0.2), { ...pose(0.6), left_knee: { x: 0.6, y: 0.7, visibility: 1 } }, 0.25);
ok(near(tw.nose.x, 0.3) && tw.right_hip.visibility === 0.2 && tw.left_knee.x === 0.6, '間の骨格（片方にしか無い関節はそのまま使う）');

const e = m.tweenRange(F, 0, 0, 4);
ok(e && e.from === 1 && e.to === 3 && near(F[2].poses[0].nose.x, 0.4) && F[2].status[0] === 'interpolated' && F[2].edited === true, '間のコマをつなぐ（推定の印・直した印）');
ok(F[0].edited === undefined && F[4].status[0] === 'tracked', '両はしのコマは変えない');
ok(e.before.length === 3 && e.before[0].pose === null && e.before[0].status === 'undetected' && e.before[0].edited === false, '1つ戻すための記録');
ok(m.tweenRange(F, 1, 1, 4) === null && m.tweenRange(F, 0, 0, 1) === null, '片方に骨格が無い・となりのコマはつながない');

// 書き換えと記録
const G = [{ poses: [pose(0.2), null] }];
const e2 = m.editRange(G, 0, 0, 0, (p) => ({ pose: m.shiftJoint(p, 'nose', 0.1, 0) }));
ok(near(G[0].poses[0].nose.x, 0.3) && e2.before[0].pose.nose.x === 0.2 && e2.before[0].hadStatus === false && G[0].status[0] === 'tracked' && G[0].edited, '書き換える前の骨格を残す');
const e3 = m.editRange(G, 1, 0, 0, () => undefined);
ok(G[0].poses[1] === null && e3.before.length === 1, '何も返さなければそのまま');

// 1コマ直すと前後も直る
const full = (x) => ({ ...pose(x), left_wrist: { x, y: 0.4, visibility: 0.9 } });
const mk = (n, x = 0.5) => Array.from({ length: n }, () => fr(full(x), full(0.9)));
{
  const S = mk(21);
  const e = m.editWithSpread(S, 0, 10, m.shiftJoint(S[10].poses[0], 'left_wrist', 0.1, 0), 5);
  const wx = (i) => S[i].poses[0].left_wrist.x - 0.5;
  ok(near(wx(10), 0.1) && wx(9) > 0.09 && wx(9) < 0.1 && wx(7) > 0.04 && wx(7) < 0.06 && wx(5) > 0 && wx(5) < 0.01 && wx(4) === 0, '動かした分が前後へ、離れるほど弱く広がる（5コマまで）');
  ok(near(wx(8), wx(12)) && near(wx(6), wx(14)), '前と後ろは同じ広がり方');
  ok(S[8].poses[0].nose.x === 0.5 && S[8].poses[1].left_wrist.x === 0.9, '動かしていない関節・相手は変えない');
  ok(m.isKeyed(S[10], 0) && !m.isKeyed(S[9], 0) && !m.isKeyed(S[10], 1) && S[9].edited && S[9].status[0] === 'tracked', '直したコマにだけ「人が直した」印');
  ok(e.from === 5 && e.to === 15 && e.before.length === 11 && e.keyAt === 10 && e.keyWas === false, '広げた範囲をまとめて1つ戻せる記録');
  // 2つ目のコマを直す: 1つ目の直したコマは動かさず、その間はなめらかにつながる
  m.editWithSpread(S, 0, 14, m.shiftJoint(S[14].poses[0], 'left_wrist', 0, 0.1), 5);
  ok(near(wx(10), 0.1) && S[10].poses[0].left_wrist.y === 0.4, '先に直したコマは動かさない');
  const wy = (i) => S[i].poses[0].left_wrist.y - 0.4;
  ok(near(wy(14), 0.1) && wy(13) > wy(12) && wy(12) > wy(11) && wy(11) > 0 && wy(9) === 0, '直したコマ同士の間はなめらかにつながり、その先へは広げない');
  ok(wy(17) > 0 && wy(19) > 0 && wy(20) === 0, '反対側はふつうに広がる');
  m.undoKey(S, { ...e, keyAt: 10, keyWas: false });
  ok(!m.isKeyed(S[10], 0) && m.isKeyed(S[14], 0), '戻すと印も戻る');
}
{
  const S = mk(16); for (let i = 3; i < 7; i++) S[i].poses[0] = null;   // 3〜6コマ目は骨格なし（4コマ）・13コマ目から別の人に飛んだ
  for (let i = 13; i < 16; i++) S[i] = fr(full(0.9), full(0.9));
  S[5 + 5].poses[0] = S[10].poses[0]; S[11].poses[0] = null;              // 11コマ目は一瞬の抜け
  const e = m.editWithSpread(S, 0, 9, m.shiftPose(S[9].poses[0], 0.05, 0), 5);
  ok(e.from === 7 && S[2].poses[0].nose.x === 0.5 && S[7].poses[0].nose.x > 0.5, '骨格が4コマ以上無い所から先へは広げない');
  ok(e.to === 12 && S[12].poses[0].nose.x > 0.5 && S[11].poses[0] === null && S[13].poses[0].nose.x === 0.9, '一瞬の抜けはとばして広げ、別の人に飛んだコマから先へは広げない');
  S[5] = fr(full(0.5), full(0.9)); S[6] = fr(full(0.5), full(0.9));
  ok(near(S[9].poses[0].nose.x, 0.55) && S[8].poses[0].nose.x > 0.5 && S[8].poses[0].left_hip.x > 0.52, '体ぜんぶを動かしても広がる');
  const S2 = mk(5); const e2 = m.editWithSpread(S2, 0, 2, m.setJointVisible(S2[2].poses[0], 'nose', false), 2);
  ok(e2.from === 2 && e2.to === 2 && m.isKeyed(S2[2], 0), '位置が変わらない直し（隠すなど）はそのコマだけ');
  const S3 = mk(5); S3[2].poses[0] = null; const e3 = m.editWithSpread(S3, 0, 2, full(0.3), 2);
  ok(e3.from === 2 && e3.to === 2 && S3[2].poses[0].nose.x === 0.3 && S3[1].poses[0].nose.x === 0.5, '骨格が無かったコマに置いたときも、そのコマだけ');
  const S4 = mk(5); m.editWithSpread(S4, 0, 2, m.shiftJoint(S4[2].poses[0], 'nose', 0.1, 0), 0);
  ok(S4[1].poses[0].nose.x === 0.5 && near(S4[2].poses[0].nose.x, 0.6), '「しない」なら前後は変えない');
}

// 左右の取り違え
{
  const p = { nose: { x: 0.5, y: 0.2 }, left_wrist: { x: 0.4, y: 0.5 }, right_wrist: { x: 0.6, y: 0.5 }, left_knee: { x: 0.45, y: 0.8 }, right_hip: { x: 0.55, y: 0.6 } };
  const a = m.swapSides(p, 'arms');
  ok(a.left_wrist.x === 0.6 && a.right_wrist.x === 0.4 && a.left_knee.x === 0.45 && a.nose.x === 0.5 && p.left_wrist.x === 0.4, '腕の左右を入れ替える（脚・頭はそのまま）');
  const l = m.swapSides(p, 'legs');
  ok(l.right_knee.x === 0.45 && l.left_knee === undefined && l.left_hip.x === 0.55 && l.right_hip === undefined && l.left_wrist.x === 0.4, '脚の左右（片方しか無い関節も移す）');
  const back = m.swapSides(m.swapSides(p, 'all'), 'all');
  ok(Object.keys(p).every((n) => JSON.stringify(back[n]) === JSON.stringify(p[n])) && Object.keys(back).length === Object.keys(p).length, '2回入れ替えると元に戻る');
}

// 直す前との比較・学び直しの材料
{
  const O = mk(6), E = structuredClone(O);
  m.editWithSpread(E, 0, 2, m.shiftJoint(E[2].poses[0], 'left_wrist', 0.1, 0), 1);
  E[5].poses[1] = null;
  ok(m.countChanged(O, E, 0) === 3 && m.countChanged(O, E, 1) === 1 && m.countChanged(null, E, 0) === 0, '直す前と違うコマの数');
  const fx = m.poseFixesFrom(O, E, 10);
  ok(fx.length === 4 && fx.filter((x) => x.hand).length === 1 && fx.find((x) => x.hand).i === 2, '直したコマだけを取り出す（人が直接直したコマに印）');
  const h = fx.find((x) => x.hand), gone = fx.find((x) => x.k === 1);
  ok(h.before.length === 39 && h.after[15] === 0.6 && h.before[15] === 0.5 && near(h.t, 0.2) && gone.after === null && gone.before.length === 39, '直す前と後の関節の数字（消したコマは null）');
  const P = mk(3), Q = structuredClone(P); P[1].poses[1] = { left_hip: { x: 0.8, y: 0.5 }, position_only: true }; Q[1].poses[1] = null;
  ok(m.poseFixesFrom(P, Q, 10).length === 0, '「位置だけ」の相手は取り出さない');
  ok(m.POSE_FIX_UPLOAD === false, 'サーバーへ送るのは止めてある（プライバシーポリシーを直すまで）');
}

// 立った形
const st = m.standingPose(0.5, 0.5, 0.46, 16 / 9);
ok(Object.keys(st).length === 13 && near(m.poseHeight(st), 0.46, 1e-6) && st.nose.y < st.left_hip.y && st.left_hip.y < st.left_ankle.y, '立った形（13関節・高さどおり・頭が上）');
ok(near((st.left_shoulder.x - st.right_shoulder.x) * (16 / 9), 0.22 * 0.46 / 0.92, 1e-6), '横長の動画でも横につぶれない');
ok(m.poseHeight(null) === null && m.poseHeight({ nose: { x: 0, y: 0 } }) === null, '高さが取れなければ null');

// 拡大
const base = { x: 0, y: 20, w: 800, h: 450 };
ok(m.zoomRect(base, 800, 490, 1, 0.2, 0.2).rect === base, '1倍はそのまま');
const z = m.zoomRect(base, 800, 490, 2, 0.5, 0.5);
ok(z.rect.w === 1600 && z.rect.x === -400 && near(z.cx, 0.5), '2倍で真ん中');
const zc = m.zoomRect(base, 800, 490, 2, 0, 1);
ok(zc.rect.x === 0 && zc.rect.y === 490 - 900 && near(zc.cx, 0.25), '端より外へは動かさない（実際の真ん中を返す）');

// AIで直す
{
  const full = (x, y = 0.5) => ({
    ...pose(x, y), right_hip: { x: x - 0.02, y, visibility: 0.9 },
    left_wrist: { x: x + 0.05, y: y - 0.1, visibility: 0.9 }, right_wrist: { x: x - 0.05, y: y - 0.1, visibility: 0.9 },
  });
  const a = full(0.5), flipped = m.swapSides(full(0.505), 'all');
  ok(m.matchSides(a, flipped).left_wrist.x > 0.5 && m.matchSides(a, full(0.505)).left_wrist.x > 0.5, '左右を前のコマにそろえる（取り違えだけ入れ替える）');
  const side = full(0.5); for (const n of Object.keys(side)) side[n] = { ...side[n], x: 0.5 + (side[n].x - 0.5) * 0.02 };
  ok(m.matchSides(side, m.swapSides(side, 'all')).left_wrist.x === m.swapSides(side, 'all').left_wrist.x && m.matchSides(null, flipped) === flipped, '横向きで左右が重なるとき・前のコマが無いときは変えない');

  // 人が直した形との差を前後へ広げる
  const seed = m.shiftJoint(full(0.5), 'left_wrist', 0.04, 0); seed.right_wrist.visibility = 0;
  const got = new Map([[5, seed], ...[2, 3, 4, 6, 7, 8, 9].map((i) => [i, full(0.5)])]);
  m.carryFix(got, 5, seed, full(0.5), 3, (i) => i === 3);
  const dx = (i) => got.get(i).left_wrist.x - 0.55;
  ok(dx(6) > dx(7) && dx(7) > dx(8) && dx(8) > 0 && near(dx(9), 0) && dx(6) < 0.04, '直した差を、離れるほど弱く足す（radius の先は変えない）');
  ok(dx(4) > 0 && near(dx(3), 0) && near(dx(2), 0), '人が直した別のコマから先へは足さない');
  ok(got.get(6).right_wrist.visibility === 0 && got.get(8).right_wrist.visibility === 0.9 && near(got.get(6).nose.x, 0.5), '隠した関節は近いコマでも隠す・動かしていない関節は変えない');

  // AIが取った骨格を入れる
  const F = [0, 1, 2, 3, 4, 5].map((i) => fr(i === 4 ? null : pose(0.3), pose(0.8)));
  const hand = m.editWithSpread(F, 0, 1, m.shiftJoint(F[1].poses[0], 'nose', 0.01, 0), 0);
  const handPose = F[1].poses[0], seedPose = F[2].poses[0];
  const tr = new Map([[1, full(0.6)], [2, full(0.6)], [3, full(0.6)], [4, { ...full(0.6), interpolated: true }], [9, full(0.6)]]);
  const e = m.applyTracked(F, 0, tr, 2);
  ok(e.count === 2 && F[1].poses[0] === handPose && F[2].poses[0] === seedPose && near(F[3].poses[0].nose.x, 0.6), '人が直したコマと、もとにした形のコマは変えない');
  ok(F[4].status[0] === 'interpolated' && F[4].poses[0].interpolated === undefined && F[3].status[0] === 'tracked' && F[5].poses[0].nose.x === 0.5 - 0.2, 'つないだコマは「推定」・取れなかったコマはそのまま');
  ok(m.isKeyed(F[2], 0) && m.keyedPoses(F, 0).size === 2 && m.keyedPoses(F, 1).size === 0, 'もとにした形のコマは「人が直したコマ」になる');
  e.before.forEach((b, n) => { F[e.from + n].poses[0] = b.pose; }); m.undoKey(F, e);
  ok(!m.isKeyed(F[2], 0) && F[3].poses[0].nose.x !== 0.6 && F[4].poses[0] === null && m.isKeyed(F[1], 0), '1つ戻すと、骨格も印も元に戻る');
  ok(m.applyTracked(F, 0, new Map([[1, full(0.6)]])) === null && hand.keyAt === 1, '入れるコマが無ければ null');
}

// まちがった骨格を消す
{
  const F = [0, 1, 2, 3, 4, 5].map((i) => fr(i === 4 ? null : pose(0.3), pose(0.8)));
  m.editWithSpread(F, 0, 2, m.shiftJoint(F[2].poses[0], 'nose', 0.01, 0), 0);
  const keep = F[2].poses[0];
  const e = m.eraseRange(F, 0, 1, 4);
  ok(e.count === 3 && [1, 2, 3, 4].every((i) => F[i].poses[0] === null && F[i].status[0] === 'undetected') && F[0].poses[0] && F[5].poses[0] && F[2].poses[1], '選んだコマの骨格だけ消す（相手・ほかのコマは残す）');
  ok(!m.isKeyed(F[2], 0) && F[1].edited && !F[0].edited, '消したコマは「人が直したコマ」の印も外す');
  ok(m.applyTracked(F, 0, new Map([[2, pose(0.6)]])).count === 1 && F[2].poses[0].nose.x === 0.6, '消したコマには、あとでAIが骨格を入れられる');
  F[2].poses[0] = null;
  e.before.forEach((b, n) => { F[e.from + n].poses[0] = b.pose; F[e.from + n].status[0] = b.status; }); m.undoKey(F, e);
  ok(F[2].poses[0] === keep && m.isKeyed(F[2], 0) && F[4].poses[0] === null && F[1].poses[0], '1つ戻すと、骨格も印も元に戻る');
  ok(m.eraseRange(F, 0, 4, 4) === null && m.eraseRange(F, 0, 3, 99).count === 2, '消す骨格が無ければ null・最後のコマを越えない');
}

// 自分で作った骨格から、その選手だけを追う
{
  const st = { pos: { x: 0.5, y: 0.5 }, h: 0.4, refH: 0.4, misses: 0 };
  const c = (x, h = 0.4, y = 0.5) => ({ c: { x, y }, h });
  ok(m.pickFollow([c(0.8), c(0.52), c(0.45)], st) === 1, 'いちばん近い人を選ぶ');
  ok(m.pickFollow([c(0.5 + 0.4 * 0.36)], st) === -1 && m.pickFollow([c(0.5 + 0.4 * 0.34)], st) === 0, '体の高さの0.35倍より遠い人は選ばない');
  ok(m.pickFollow([c(0.5 + 0.4 * 0.5)], { ...st, misses: 5 }) === 0 && m.pickFollow([c(0.5 + 0.4 * 0.65)], { ...st, misses: 30 }) === -1, '見失っている間は少し広げるが、0.6倍まで');
  ok(m.pickFollow([c(0.5, 0.6)], st) === -1 && m.pickFollow([c(0.5, 0.27)], st) === -1 && m.pickFollow([c(0.5, 0.5)], st) === 0, '大きさが違いすぎる人は選ばない');
  ok(m.pickFollow([c(0.5, 0.5)], { ...st, h: 0.5, refH: 0.36 }) === -1, '本来の大きさから外れた人は選ばない（少しずつ大きい人へ乗り移らない）');
  ok(m.pickFollow([c(0.56)], st, { x: 0.57, y: 0.5 }) === -1 && m.pickFollow([c(0.52)], st, { x: 0.6, y: 0.5 }) === 0, '相手の骨格のほうに近い人は選ばない');
  ok(m.pickFollow([{ ...c(0.5), s: 0.2 }], { ...st, refS: 0.1 }) === -1 && m.pickFollow([{ ...c(0.5), s: 0.11 }], { ...st, refS: 0.1 }) === 0, '胴の長さが本来から外れた人は選ばない');
  ok(m.pickFollow([{ ...c(0.5), sim: 0.2 }], st) === -1 && m.pickFollow([{ ...c(0.52), sim: 0.5 }, { ...c(0.53), sim: 0.95 }], st) === 1, '服の色がはっきり違う人は選ばない・近い色の人を先に選ぶ');
  const soft = (x) => ({ ...c(x), soft: true });
  ok(m.pickFollow([soft(0.5 + 0.4 * 0.3)], st) === -1 && m.pickFollow([soft(0.5 + 0.4 * 0.2)], st) === 0 && m.pickFollow([c(0.5 + 0.4 * 0.3)], st) === 0, '粗い候補は、すぐ近くだけ選ぶ');
  ok(m.pickFollow([soft(0.51)], { ...st, misses: 3 }) === -1 && m.pickFollow([c(0.51)], { ...st, misses: 3 }) === 0, '粗い候補では、見失った選手を拾い直さない');
  let run = st; for (let n = 0; n < 10; n++) run = m.followStep(run, soft(0.5));
  ok(run.softRun === 10 && m.pickFollow([soft(0.5)], run) === -1 && m.pickFollow([c(0.5)], run) === 0 && m.followStep(run, c(0.5)).softRun === 0, '粗い候補だけで追うのは続けて10コマまで（しっかりした骨格が出たら数え直す）');
  const s1 = m.followStep(st, c(0.52, 0.44)), s2 = m.followStep(st, null);
  ok(near(s1.pos.x, 0.52) && near(s1.h, 0.44) && near(s1.refH, 0.402) && s1.misses === 0 && s2.misses === 1 && s2.pos.x === 0.5, '本来の大きさはゆっくりだけ変える・見失った数を数える');
}

console.log(fails ? `\n${fails} 件 NG` : '\nすべて ok');
process.exit(fails ? 1 : 0);
