// 実際の骨格データで採点が正しく出るかを確かめる。
//
// 画面を開かなくても、採点ロジックだけを取り出して動かせる。ログインが要らないので
// Base44 の紐付けが済んでいなくても検証できる。
//
// 使い方:  node scripts/check_scoring.mjs <try_frames.json のパス>

import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const framesPath = process.argv[2]
  || path.resolve(root, '../backend/shinai/try_frames.json');

// TypeScript のまま実行できないので、その場で1ファイルにまとめる。
// '@' の別名解決も vite と同じにそろえる。
const outfile = path.join(os.tmpdir(), 'kendo_scoring_check.mjs');
await build({
  entryPoints: [path.join(root, 'src/lib/skeletonAnalysis.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile,
  alias: { '@': path.join(root, 'src') },
  logLevel: 'error',
});

const { analyzeBothPlayers, analyzeSkeleton } = await import(pathToFileURL(outfile).href);

const frames = JSON.parse(readFileSync(framesPath, 'utf8')).frames;
console.log(`骨格データ: ${frames.length} コマ  (${framesPath})\n`);

const n0 = frames.filter((f) => f.poses && f.poses[0]).length;
const n1 = frames.filter((f) => f.poses && f.poses[1]).length;
console.log(`  選手①の骨格があるコマ ${n0}`);
console.log(`  選手②の骨格があるコマ ${n1}\n`);

const t0 = Date.now();
const { a, b, hasB } = analyzeBothPlayers(frames, { ageCategory: 'child' });
console.log(`採点にかかった時間: ${Date.now() - t0} ミリ秒\n`);

function show(label, r) {
  if (!r) { console.log(`${label}: なし`); return; }
  console.log(`=== ${label} ===`);
  console.log(`  総合 ${r.total_score}   心 ${r.shin_score} / 技 ${r.gi_score} / 体 ${r.tai_score}`);
  for (const c of r.score_details.categories) {
    console.log(`  ${c.name} ${c.score}`);
    for (const i of c.items) console.log(`      ${i.name.padEnd(12, '　')} ${String(i.score).padStart(3)}`);
  }
  const v = r.score_details.visibility;
  if (v) {
    console.log(`  骨格の取得: ${v.tracked}/${v.target} コマ (${v.trackedRate}%)  見えていた分では ${v.visibleRate}%`);
    console.log(`  取れなかった理由: ${JSON.stringify(v.counts)}`);
  }
  const m = r.score_details.matchAnalysis;
  if (m) console.log(`  試合分析: ${JSON.stringify(Object.keys(m))}`);
  console.log('');
}

show('選手①', a);
show('選手②', b);
console.log(`選手②を採点したか: ${hasB}`);

// --- 点検 -------------------------------------------------------------
const problems = [];
const check = (cond, msg) => { if (!cond) problems.push(msg); };

check(a && typeof a.total_score === 'number', '選手①の総合点が数値でない');
check(a.total_score >= 0 && a.total_score <= 100, `選手①の総合点が範囲外: ${a.total_score}`);
check(hasB && b, '選手②が採点されていない（2人写っているのに）');
if (b) {
  check(b.total_score >= 0 && b.total_score <= 100, `選手②の総合点が範囲外: ${b.total_score}`);
  // 2人の点数が完全一致なら、選手②に選手①のデータを使っている疑いがある
  const same = JSON.stringify(a.score_details.categories) === JSON.stringify(b.score_details.categories);
  check(!same, '選手①と選手②の全項目が完全一致（別人として採点できていない）');
  const va = a.score_details.visibility, vb = b.score_details.visibility;
  if (va && vb) check(JSON.stringify(va.counts) !== JSON.stringify(vb.counts),
    '取得率の内訳が2人で同一（playerIdx が効いていない）');
}
const all = a.score_details.categories.flatMap((c) => c.items);
check(all.every((i) => Number.isFinite(i.score)), '点数に数値でない項目がある');
check(new Set(all.map((i) => i.score)).size > 1, '全項目が同じ点数（計算されていない疑い）');

console.log('\n--- 点検結果 ---');
if (problems.length === 0) console.log('  問題は見つかりませんでした');
else problems.forEach((p) => console.log('  ⚠ ' + p));
