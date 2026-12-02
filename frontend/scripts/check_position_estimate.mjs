// 相手の骨格が無いコマの位置の推定（lib/positionEstimate.ts）と、技を読めない理由（lib/readReason.ts）を確かめる。
//   node scripts/check_position_estimate.mjs            … 決まりの試験
//   node scripts/check_position_estimate.mjs <骨格フォルダ> … そのフォルダの骨格で、理由ごとの割合も出す
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync, readdirSync } from 'node:fs';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-pos-'));
const entry = path.join(dir, 'entry.ts'), out = path.join(dir, 'bundle.mjs');
await writeFile(entry, `export * from ${JSON.stringify(path.resolve('src/lib/positionEstimate.ts'))};
export * from ${JSON.stringify(path.resolve('src/lib/readReason.ts'))};
export { analyzeMatch } from ${JSON.stringify(path.resolve('src/lib/matchAnalysis.ts'))};`);
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const m = await import(pathToFileURL(out));

let fails = 0;
const ok = (cond, name) => { if (!cond) { fails++; console.error('NG', name); } else console.log('ok', name); };
const near = (a, b) => Math.abs(a - b) < 1e-9;

const pose = (x, y = 0.5) => ({
  nose: { x, y: y - 0.3, visibility: 0.9 },
  left_shoulder: { x: x - 0.02, y: y - 0.2, visibility: 0.9 }, right_shoulder: { x: x + 0.02, y: y - 0.2, visibility: 0.9 },
  left_wrist: { x: x - 0.02, y: y - 0.05, visibility: 0.9 }, right_wrist: { x: x + 0.02, y: y - 0.05, visibility: 0.9 },
  left_hip: { x: x - 0.02, y, visibility: 0.9 }, right_hip: { x: x + 0.02, y, visibility: 0.9 },
});
const fr = (a, b, st) => ({ poses: [a, b], status: st ?? [a ? 'tracked' : 'undetected', b ? 'tracked' : 'undetected'] });

// ①はずっと写る。②は 0〜9 写る → 10〜19 無い → 20〜29 写る（0.6 → 0.8 へ動いている）
const F = [];
for (let i = 0; i < 30; i++) F.push(fr(pose(0.3), i < 10 ? pose(0.6) : i >= 20 ? pose(0.8) : null));
let e = m.estimatePositions(F, 1, 10);
ok(e.estimated.slice(10, 20).every(Boolean) && !e.estimated[9] && !e.estimated[20], '間のコマだけ推定になる');
ok(near(e.pos[9].x, 0.6) && near(e.pos[20].x, 0.8), '骨格のあるコマはその腰の位置');
ok(near(e.pos[10].x, 0.6 + 0.2 * (1 / 11)) && near(e.pos[19].x, 0.6 + 0.2 * (10 / 11)), '前後をまっすぐつなぐ');
ok(m.readCode(F[15], 0, true, e.estimated[15]) === 'ok_opp_estimated', '相手をつなげるコマは「読める」');
ok(m.readCode(F[15], 0, true, false) === 'no_opponent', 'つなげないと「相手の位置が分からない」');
ok(m.readCode(F[15], 1, true) === 'lost', '骨格の無い本人は「見失い」のまま（骨格は作らない）');
ok(m.isReadable('ok_opp_estimated') && m.isReadable('ok') && !m.isReadable('no_opponent') && !m.isReadable('lost'), '読めているかの判定');

// 片側だけ（最初から居ない・最後まで戻らない）はつながない
const head = []; for (let i = 0; i < 20; i++) head.push(fr(pose(0.3), i >= 10 ? pose(0.6) : null));
ok(m.estimatePositions(head, 1, 10).estimated.every((v) => !v), '前に写っていなければつながない');
const tail = []; for (let i = 0; i < 20; i++) tail.push(fr(pose(0.3), i < 10 ? pose(0.6) : null));
ok(m.estimatePositions(tail, 1, 10).estimated.every((v) => !v), '後ろに写っていなければつながない');
ok(m.readSummary(tail, 0).some((r) => r.code === 'no_opponent' && r.n === 10), 'そのときは今までどおり「相手の位置が分からない」');

// 長すぎるすき間（12秒より長い）はつながない。ちょうど12秒はつなぐ
const long = (gap) => { const a = [fr(pose(0.3), pose(0.6))]; for (let i = 0; i < gap; i++) a.push(fr(pose(0.3), null)); a.push(fr(pose(0.3), pose(0.6))); return a; };
ok(m.estimatePositions(long(120), 1, 10).estimated.filter(Boolean).length === 120, '12秒のすき間はつなぐ');
ok(m.estimatePositions(long(121), 1, 10).estimated.every((v) => !v), '12秒より長いすき間はつながない');
ok(m.estimatePositions(long(121), 1, 30).estimated.filter(Boolean).length === 121, 'コマ数ではなく秒で見る（30コマ/秒なら121コマは約4秒）');

// 画面の外・写っていない・映像の切り替えをまたぐすき間はつながない
const withSt = (st) => F.map((f, i) => (i === 14 ? { ...f, status: ['tracked', st] } : f));
ok(m.estimatePositions(withSt('out_of_view'), 1, 10).estimated.every((v) => !v), '画面の外に出たすき間はつながない');
ok(m.estimatePositions(withSt('not_filmed'), 1, 10).estimated.every((v) => !v), '写っていない区間はつながない');
ok(m.estimatePositions(F.map((f, i) => (i === 14 ? { ...f, cut: true } : f)), 1, 10).estimated.every((v) => !v), '映像の切り替えをまたがない');
ok(m.estimatePositions(F.map((f, i) => (i === 20 ? { ...f, cut: true } : f)), 1, 10).estimated.every((v) => !v), '戻ったコマが切り替えでもつながない');
ok(m.estimatePositions(withSt('occluded'), 1, 10).estimated.slice(10, 20).every(Boolean), '審判の陰はつなぐ');

// 位置だけの相手（同意なし）・古い形（poses なし）
const po = F.map((f) => ({ ...f, poses: [f.poses[0], f.poses[1] ? { left_hip: f.poses[1].left_hip, right_hip: f.poses[1].right_hip, position_only: true } : null] }));
ok(m.estimatePositions(po, 1, 10).estimated.slice(10, 20).every(Boolean), '位置だけの相手もつなぐ');
ok(m.estimatePositions([pose(0.3), pose(0.3)], 1, 10).estimated.every((v) => !v) && m.estimatePositions(null, 0).pos.length === 0, '古い形・空でも落ちない');
ok(m.readBands(F, 0, 10).length === 0 && m.readBands(tail, 0, 10).length === 1, '時間の帯: つなげる所は塗らない・つなげない所は塗る');

// 打てる距離: 相手の骨格が無いコマでも、つないだ位置で数えられる（音で見つけた打突）
const far = F.map((f, i) => fr(pose(0.1), i < 10 ? pose(0.6, 0.5) : i >= 20 ? pose(0.95, 0.5) : null));   // 遠い（胴の長さ0.2に対して2.5倍以上… 7倍 = 1.4 なので届く）
ok(m.analyzeMatch(F, 10, 0, null, [15], true).strikes.length === 1, '相手をつなげるコマの音の打突は数える');
ok(m.analyzeMatch(tail, 10, 0, null, [15], true).strikes.length === 0, '相手が戻らないコマの音の打突は数えない（今までどおり）');
ok(m.analyzeMatch(far, 10, 0, null, [15], true).strikes.length === 1, '近ければ数える');
const veryFar = F.map((f, i) => { const s = (x) => { const p = pose(x); p.left_shoulder.y = p.right_shoulder.y = 0.47; return p; }; return fr(s(0.1), i < 10 ? s(0.6) : i >= 20 ? s(0.8) : null); });
ok(m.analyzeMatch(veryFar, 10, 0, null, [15], true).strikes.length === 0, 'つないだ位置が遠ければ数えない（胴の長さの7倍より遠い）');

// 見失いの場面（人が押して付け直すときに順に飛ぶ）
const L = [];
for (let i = 0; i < 60; i++) {
  const gone = (i >= 10 && i < 13) || (i >= 20 && i < 30) || i >= 55;      // 0.3秒・1秒・最後の0.5秒
  const clinch = i >= 40 && i < 45;
  L.push(clinch ? fr(null, null, ['clinch', 'clinch']) : fr(gone ? null : pose(0.3), pose(0.7)));
}
const runs = m.lostRuns(L, 0, 10);
ok(JSON.stringify(runs) === JSON.stringify([{ from: 20, to: 29 }, { from: 55, to: 59 }]), '見失いは0.5秒以上だけ・重なりは入れない');
ok(m.lostRuns(L, 1, 10).length === 0 && m.lostRuns(null, 0).length === 0, '見失っていない選手は0か所');
ok(m.nextLostRun(runs, 0).from === 20 && m.nextLostRun(runs, 25).from === 55 && m.nextLostRun(runs, 57).from === 20, '次の場面へ（中に居れば次、最後なら最初へ）');
ok(m.nextLostRun([], 3) === null, '無ければ null');

const src = process.argv[2];
if (src) {
  const tot = [new Map(), new Map()]; let n = 0;
  for (const fn of readdirSync(src).filter((f) => f.endsWith('.json'))) {
    const d = JSON.parse(readFileSync(path.join(src, fn), 'utf8')); const frames = d.frames; const fps = d.fps || 10;
    for (const k of [0, 1]) {
      frames.forEach((f) => { const c = m.readCode(f, k); tot[0].set(c, (tot[0].get(c) ?? 0) + 1); });
      for (const r of m.readSummary(frames, k, fps)) tot[1].set(r.code, (tot[1].get(r.code) ?? 0) + r.n);
      n += frames.length;
    }
  }
  const line = (mp) => [...mp.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => `${c} ${(100 * v / n).toFixed(1)}%`).join(', ');
  console.log('\n前:', line(tot[0])); console.log('後:', line(tot[1]));
}
console.log(fails ? `\n${fails} 件 NG` : '\n全部 ok');
process.exit(fails ? 1 : 0);
