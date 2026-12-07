// guardTracks / assignTracks / displayPoses（骨格が別の選手へ移って見えるのを防ぐ表示）の確かめ。
//   node scripts/check_guard_tracks.mjs
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-guard-'));
const entry = path.join(dir, 'e.ts'), out = path.join(dir, 'b.mjs');
await writeFile(entry, `export { guardTracks, assignTracks, displayPoses } from ${JSON.stringify(path.resolve('src/lib/guardTracks.ts'))};`);
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const { guardTracks, assignTracks, displayPoses } = await import(pathToFileURL(out));
const pose = (x, posOnly = false) => (posOnly ? { left_hip: { x, y: .6 }, right_hip: { x, y: .6 }, position_only: true }
  : { left_hip: { x, y: .6 }, right_hip: { x, y: .6 }, left_shoulder: { x, y: .4 }, right_shoulder: { x, y: .4 } });
// xs: [[①のx, ②のx, ①の状態, ②の状態]...]
const mk = (xs, posOnly = false) => xs.map(([a, b, sa = 'tracked', sb = 'tracked'], i) => ({
  source_time_sec: i / 12, poses: [a == null ? null : pose(a), b == null ? null : pose(b, posOnly)], status: [sa, sb] }));
const fail = (m) => { console.error('NG:', m); process.exit(1); };
const xOf = (p) => p?.left_hip?.x;

// 1) ①が見つからず、相手の骨格が①として出る（②も相手の所） → ①は描かない
let f = mk([[.2, .7], [.2, .7], [.2, .7], [.7, .7], [.7, .7], [.2, .7], [.2, .7]]);
let h = guardTracks(f);
if (!h[3][0] || !h[4][0]) fail('相手に乗った①が隠れていない');
if (h[0][0] || h[5][0] || h.some((x) => x[1])) fail('正しいコマまで隠している');

// 2) 二人とも取った分析で、1コマで①②がまるごと入れ替わる → swap: true のときは入れ替えて正しい人に描く
f = mk([[.2, .7], [.2, .7], [.7, .2], [.7, .2], [.2, .7]]);
let a = assignTracks(f, { swap: true });
if (a[2][0] !== 1 || a[2][1] !== 0 || a[3][0] !== 1 || a[3][1] !== 0) fail('二人とも取った分析で入れ替えていない ' + JSON.stringify(a));
if (a[4][0] !== 0 || a[4][1] !== 1) fail('戻ったあとも入れ替えている');

// 2b) ふだん（swap なし）は入れ替えない。一瞬の入れ替わりは隠す
a = assignTracks(f);
if (a.some((x) => x[0] === 1 || x[1] === 0)) fail('ふだんは入れ替えないはず ' + JSON.stringify(a));
if (a[2][0] != null || a[2][1] != null) fail('一瞬の入れ替わりを隠していない');
// 2c) 選手が本当に左右を入れ替わった（間に重なり＝データなし）→ 隠し続けず、サーバーの骨格をそのまま描く
f = mk([...Array(5).fill([.3, .6]), ...Array(4).fill([null, null, 'clinch', 'clinch']), ...Array(30).fill([.6, .3])]);
a = assignTracks(f);
if (a[12][0] !== 0 || a[12][1] !== 1 || a[38][0] !== 0 || a[38][1] !== 1) fail('左右が入れ替わったあと、骨格を隠したまま ' + JSON.stringify(a.slice(9, 14)));
if (a.some((x) => x[0] === 1 || x[1] === 0)) fail('左右が入れ替わったあと、①②を入れ替えて描いている');
// 2d) ①のデータが相手（②）と同じ人に乗ったまま続く → ずっと描かない
f = mk([...Array(4).fill([.2, .7]), ...Array(20).fill([.7, .7])]);
a = assignTracks(f);
if (a.slice(4).some((x) => x[0] != null)) fail('相手と同じ人に乗った①を描いている');
if (a.some((x) => x[1] !== 1)) fail('②まで隠している');

// 3) 「自分だけ」の分析（②が腰の位置だけ）では入れ替えない（相手の骨格を①②として出さない）
f = mk([[.2, .7], [.2, .7], [.7, .2], [.7, .2], [.2, .7]], true);
a = assignTracks(f, { swap: true });
if (a[2][1] === 0 || a[3][1] === 0) fail('自分だけの分析で①の骨格を②として出している');
if (a[2][0] === 0 || a[3][0] === 0) fail('自分だけの分析で、相手に乗った①を出している');

// 4) すれ違いで本当に左右が入れ替わる（少しずつ動く） → 入れ替えず、隠さない
const xs = []; for (let i = 0; i <= 20; i++) xs.push([.25 + .025 * i, .75 - .025 * i]);
a = assignTracks(mk(xs));
if (a.some((x) => x[0] !== 0 || x[1] !== 1)) fail('すれ違いを入れ替え／隠している');

// 5) カメラが切り替わって①が別の所に出て、その後も続く → 少しして受け入れ直す
f = mk([...Array(6).fill([.2, .8]), ...Array(20).fill([.45, .8])]);
h = guardTracks(f);
if (!h[6][0]) fail('飛んだ直後は隠すはず');
if (h[25][0]) fail('続いている所を受け入れ直していない');

// 6) 補間の②が、誰もいない所へ少しずつ流れていく → 基準から離れたら描かない
const drift = [[.2, .7], [.2, .7], [.2, .7]];
for (let i = 1; i <= 20; i++) drift.push([.2, .7 - .02 * i, 'tracked', 'interpolated']);
a = assignTracks(mk(drift));
if (a[4][1] !== 1) fail('基準の近くの補間まで消している');
if (a[20][1] != null) fail('流れていった補間の②を描いている');

// 7) 一瞬（3コマ）だけ相手に乗った①は、前後の①をつないで出す（消さない）
f = mk([[.2, .7], [.21, .7], [.7, .7], [.7, .7], [.7, .7], [.24, .7], [.25, .7]]);
let d = displayPoses(f, assignTracks(f));
for (const i of [2, 3, 4]) { const x = xOf(d[i][0]); if (!(x > .2 && x < .25)) fail('短い抜けがつながっていない ' + i + ' ' + x); }
// 8) 長い抜け（1秒以上）は出さない
f = mk([[.2, .7], ...Array(14).fill([.7, .7]), [.2, .7]]);
d = displayPoses(f, assignTracks(f));
if (d[5][0]) fail('長い抜けまでつないでいる');
console.log('OK guardTracks');
