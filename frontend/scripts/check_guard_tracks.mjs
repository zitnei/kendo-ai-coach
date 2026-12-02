// guardTracks（骨格が別の選手へ移って見えるのを隠す）の確かめ。 node scripts/check_guard_tracks.mjs
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-guard-'));
const entry = path.join(dir, 'e.ts'), out = path.join(dir, 'b.mjs');
await writeFile(entry, `export { guardTracks, displayPoses } from ${JSON.stringify(path.resolve('src/lib/guardTracks.ts'))};`);
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const { guardTracks, displayPoses } = await import(pathToFileURL(out));
const pose = (x) => ({ left_hip: { x, y: .6 }, right_hip: { x, y: .6 } });
const mk = (xs) => xs.map(([a, b], i) => ({ source_time_sec: i / 12, poses: [a == null ? null : pose(a), b == null ? null : pose(b)], status: ['tracked', 'tracked'] }));
const fail = (m) => { console.error('NG:', m); process.exit(1); };

// 1) ①が見つからず、相手の骨格が①として出る → そのコマの①は隠す
let f = mk([[.2, .7], [.2, .7], [.2, .7], [.7, .7], [.7, .7], [.2, .7], [.2, .7]]);
let h = guardTracks(f);
if (!h[3][0] || !h[4][0]) fail('相手に乗った①が隠れていない');
if (h[0][0] || h[5][0] || h.some((x) => x[1])) fail('正しいコマまで隠している');

// 2) 1コマで①②がまるごと入れ替わる → 両方隠す（入れ替えて描かない）
f = mk([[.2, .7], [.2, .7], [.7, .2], [.7, .2], [.2, .7]]);
h = guardTracks(f);
if (!h[2][0] || !h[2][1] || !h[3][0] || !h[3][1]) fail('入れ替わりが隠れていない');
if (h[4][0] || h[4][1]) fail('戻ったあとも隠している');

// 3) すれ違いで本当に左右が入れ替わる（少しずつ動く） → 隠さない
const xs = []; for (let i = 0; i <= 20; i++) xs.push([.25 + .025 * i, .75 - .025 * i]);
h = guardTracks(mk(xs));
if (h.some((x) => x[0] || x[1])) fail('すれ違いを隠している');

// 4) カメラが切り替わって①が別の所に出て、その後も続く → 少しして受け入れ直す
f = mk([...Array(6).fill([.2, .8]), ...Array(20).fill([.45, .8])]);
h = guardTracks(f);
if (!h[6][0]) fail('飛んだ直後は隠すはず');
if (h[25][0]) fail('続いている所を受け入れ直していない');
// 5) 一瞬（3コマ）だけ相手に乗った①は、前後の①をつないで出す（消さない）
f = mk([[.2, .7], [.21, .7], [.7, .7], [.7, .7], [.7, .7], [.24, .7], [.25, .7]]);
let d = displayPoses(f, guardTracks(f));
for (const i of [2, 3, 4]) { const x = d[i][0]?.left_hip?.x; if (!(x > .2 && x < .25)) fail('短い抜けがつながっていない ' + i + ' ' + x); }
// 6) 長い抜け（1秒以上）は出さない
f = mk([[.2, .7], ...Array(14).fill([.7, .7]), [.2, .7]]);
d = displayPoses(f, guardTracks(f));
if (d[5][0]) fail('長い抜けまでつないでいる');
console.log('OK guardTracks');
