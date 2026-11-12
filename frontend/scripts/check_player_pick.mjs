// 選手の選び方（lib/playerPick.ts）と、相手が「位置だけ」のときの分析を確かめる。node scripts/check_player_pick.mjs
// 1. 自分だけ: 1人まで・別の所で選び直し  2. 二人とも: 同意が無ければ1人・同じ場面でだけ2人目
// 3. 相手は腰だけ残る  4. 相手が位置だけなら相手の採点は作らない・自分の打突は相手の位置で数えられる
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

const A = { x: 0.3, y: 0.5, t: 4.0 }, B = { x: 0.7, y: 0.5, t: 4.1 }, C = { x: 0.7, y: 0.5, t: 9.0 };
ok(m.applyPick([], A, 'self', false).next.length === 1, '自分だけ: 1人選べる');
ok(m.applyPick([A], B, 'self', false).next[0] === B, '自分だけ: 別の所をタップすると選び直し');
ok(m.applyPick([A], B, 'both', false).next.length === 1, '二人とも: 同意が無ければ1人だけ');
ok(m.applyPick([A], B, 'both', true).next.length === 2, '二人とも+同意: 同じ場面なら2人目を選べる');
const far = m.applyPick([A], C, 'both', true);
ok(far.next.length === 1 && !!far.message, '二人とも: 違う場面の2人目は止めて知らせる');
ok(m.applyPick([A], { x: 0.31, y: 0.5, t: 4 }, 'self', false).next.length === 0, '印の近くをタップすると外れる');
ok(m.opponentModeFor([A], 'self', false) === 'position', '自分だけ → 相手は位置だけ');
ok(m.opponentModeFor([A, B], 'both', true) === '', '二人とも+同意+2人 → 相手も分析');
ok(m.opponentModeFor([A], 'both', true) === 'position', '二人ともでも1人しか選んでいなければ位置だけ');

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
  const ph = i % 50; // 5秒周期: 振りかぶり → 打ち下ろし
  const wy = ph >= 20 && ph < 26 ? 0.25 : ph >= 26 && ph < 28 ? 0.25 + (ph - 25) * 0.12 : 0.47;
  frames.push({ poses: [pose(0.42, wy), pose(0.58, 0.47)], status: ['tracked', 'tracked'] });
}
const full = m.analyzeBothPlayers(JSON.parse(JSON.stringify(frames)), {});
const posOnly = m.opponentPositionOnly(JSON.parse(JSON.stringify(frames)));
ok(Object.keys(posOnly[0].poses[1]).sort().join() === 'left_hip,position_only,right_hip', '相手は腰の位置だけ残る');
const r = m.analyzeBothPlayers(posOnly, {});
ok(full.hasB === true && r.hasB === false, '相手が位置だけなら相手の採点は作らない');
const sFull = m.analyzeMatch(JSON.parse(JSON.stringify(frames)), 10, 0).strikes.length;
const sPos = m.analyzeMatch(posOnly, 10, 0).strikes.length;
console.log('  自分の打突の数: 相手が全身', sFull, '／相手が位置だけ', sPos);
ok(sPos > 0 && sPos === sFull, '相手が位置だけでも、自分の打突は同じ数だけ数えられる');

// 5. 古いサーバー（自動で2人）のとき、タップした人を poses[0] に並べ替える
const sw = JSON.parse(JSON.stringify(frames)).map((f, i) => ({ ...f, source_time_sec: i / 10 }));
m.orderByTap(sw, { x: 0.58, y: 0.5, t: 10 });
ok(Math.abs(sw[0].poses[0].left_hip.x - 0.56) < 1e-6 && sw[0].left_hip.x === sw[0].poses[0].left_hip.x, '右の人をタップしたら、右の人が poses[0] になる');
const keep = JSON.parse(JSON.stringify(frames));
m.orderByTap(keep, { x: 0.42, y: 0.5, t: 10 });
ok(Math.abs(keep[0].poses[0].left_hip.x - 0.40) < 1e-6, '左の人をタップしたら、そのまま');

if (fails) { console.error(`${fails} 件 NG`); process.exit(1); }
console.log('すべて ok');
