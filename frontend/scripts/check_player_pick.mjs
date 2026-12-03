// 分析する選手の選び方（lib/playerPick.ts）を確かめる。node scripts/check_player_pick.mjs
// 1. 自分（selfRole=1）を選手①に並べ替える  2. 相手は腰の位置だけ残る
// 3. 相手が位置だけなら相手の採点は作らない・自分の打突は同じ数だけ数えられる・相手側を数えても止まらない
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-pick-'));
const entry = path.join(dir, 'entry.ts'), out = path.join(dir, 'bundle.mjs');
await writeFile(entry, `export * from ${JSON.stringify(path.resolve('src/lib/playerPick.ts'))};\nexport { analyzeBothPlayers } from ${JSON.stringify(path.resolve('src/lib/skeletonAnalysis.ts'))};\nexport { analyzeMatch } from ${JSON.stringify(path.resolve('src/lib/matchAnalysis.ts'))};`);
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const m = await import(pathToFileURL(out));

let fails = 0;
const ok = (cond, name) => { if (!cond) { fails++; console.error('NG', name); } else console.log('ok', name); };

ok(m.analyzeBoth('self', true) === false && m.analyzeBoth('both', false) === false && m.analyzeBoth('both', true) === true, '二人ともは同意があるときだけ');

// 骨格の作り物: 左の選手が5秒ごとに面を打つ。右の相手は立っているだけ。
const J = ['nose', 'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist', 'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'];
function pose(cx, wristY) {
  const p = {};
  const yy = { nose: 0.3, left_shoulder: 0.36, right_shoulder: 0.36, left_elbow: 0.42, right_elbow: 0.42, left_wrist: wristY, right_wrist: wristY, left_hip: 0.55, right_hip: 0.55, left_knee: 0.68, right_knee: 0.68, left_ankle: 0.8, right_ankle: 0.8 };
  for (const k of J) p[k] = { x: cx + (k.startsWith('left') ? -0.02 : k.startsWith('right') ? 0.02 : 0), y: yy[k], visibility: 0.9 };
  return p;
}
const frames = [];
for (let i = 0; i < 300; i++) {
  const ph = i % 50;
  const wy = ph >= 20 && ph < 26 ? 0.25 : ph >= 26 && ph < 28 ? 0.25 + (ph - 25) * 0.12 : 0.47;
  frames.push({ poses: [pose(0.42, wy), pose(0.58, 0.47)], status: ['tracked', 'tracked'] });
}
const clone = () => JSON.parse(JSON.stringify(frames));

// 自分は②（右）だったとき
const sw = m.putSelfFirst(clone(), 1);
ok(Math.abs(sw[0].poses[0].left_hip.x - 0.56) < 1e-6 && sw[0].left_hip.x === sw[0].poses[0].left_hip.x && sw.selfRole === 0, '自分（②）を選手①に並べ替える');
ok(Math.abs(m.putSelfFirst(clone(), 0)[0].poses[0].left_hip.x - 0.40) < 1e-6, '自分が①ならそのまま');

const posOnly = m.opponentPositionOnly(clone());
ok(Object.keys(posOnly[0].poses[1]).sort().join() === 'left_hip,position_only,right_hip', '相手は腰の位置だけ残る');
const full = m.analyzeBothPlayers(clone(), {});
const r = m.analyzeBothPlayers(posOnly, {});
ok(full.hasB === true && r.hasB === false, '相手が位置だけなら相手の採点は作らない');
const sFull = m.analyzeMatch(clone(), 10, 0).strikes.length;
const sPos = m.analyzeMatch(posOnly, 10, 0).strikes.length;
console.log('  自分の打突の数: 相手が全身', sFull, '／相手が位置だけ', sPos);
ok(sPos > 0 && sPos === sFull, '相手が位置だけでも、自分の打突は同じ数だけ数えられる');
let threw = false; try { m.analyzeMatch(posOnly, 10, 1); } catch { threw = true; }
ok(!threw, '試合ビューアーが相手側を数え直しても止まらない');

if (fails) { console.error(`${fails} 件 NG`); process.exit(1); }
console.log('すべて ok');
