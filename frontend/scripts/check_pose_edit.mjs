// 骨格を細かく直す計算（lib/poseEdit.ts）を確かめる。
//   node scripts/check_pose_edit.mjs
import { build } from 'esbuild';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-poseedit-'));
const out = path.join(dir, 'bundle.mjs');
await build({ entryPoints: [path.resolve('src/lib/poseEdit.ts')], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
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

console.log(fails ? `\n${fails} 件 NG` : '\nすべて ok');
process.exit(fails ? 1 : 0);
