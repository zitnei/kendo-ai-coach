// 師範のフレームワーク（4つの争い／4つの力／好機5つ／技3種）の
// 「できていたら1点」判定が、実際の試合映像で正しく出るかを確かめる。

import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const outfile = path.join(os.tmpdir(), 'kendo_checklist_check.mjs');

// 採点と試合分析の両方を1つにまとめて読み込む
const entry = path.join(os.tmpdir(), 'kendo_checklist_entry.ts');
const { writeFileSync } = await import('node:fs');
writeFileSync(entry, `
export { analyzeSkeleton, analyzeBothPlayers } from '@/lib/skeletonAnalysis';
export { analyzeMatch, computeChecklist, computeElements, computeAbilities } from '@/lib/matchAnalysis';
`);
await build({
  entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile,
  alias: { '@': path.join(root, 'src') }, logLevel: 'error',
});
const M = await import(pathToFileURL(outfile).href);

const frames = JSON.parse(readFileSync(
  path.resolve(root, '../backend/shinai/try_frames_shinai.json'), 'utf8')).frames;

for (const playerIdx of [0, 1]) {
  const r = M.analyzeSkeleton(frames, { ageCategory: 'child', playerIdx });
  const named = {};
  r.score_details.categories.flatMap((c) => c.items).forEach((i) => { named[i.name] = i.score; });
  const match = M.analyzeMatch(frames, 10, playerIdx);
  const cl = M.computeChecklist(named, match);

  console.log(`\n================ 選手${playerIdx + 1} ================`);
  console.log(`合計 ${cl.total} / ${cl.max} 点\n`);
  const names = { element: '駆け引きの4ポイント', power: '剣道の力', chance: '打突の好機', technique: '技の種類' };
  let g = null;
  for (const i of cl.items) {
    if (i.group !== g) { g = i.group; console.log(`  【${names[g]}】 ${cl.byGroup[g].total}/${cl.byGroup[g].max}`); }
    const at = i.moments.length
      ? `  ${i.moments.length}箇所: ${i.moments.slice(0, 6).map((t) => t + '秒').join(' / ')}${i.moments.length > 6 ? ' …' : ''}`
      : '';
    console.log(`    ${i.achieved ? '○' : '×'} ${i.label.padEnd(18, '　')} ${i.detail.padEnd(8)}${at}`);
  }
  console.log(`\n  検出した打突 ${match.strikeCount}本 / 相手の骨格あり ${match.hasOpponent} / 推定 ${match.estimated}`);
  console.log(`  好機の内訳 ${JSON.stringify(match.chances)}`);
  console.log(`  技の内訳   仕掛け${JSON.stringify(match.byCategory.shikake)} 応じ${JSON.stringify(match.byCategory.oji)} 引き${JSON.stringify(match.byCategory.hiki)}`);
  console.log(`  間合 ${match.maai == null ? '—' : match.maai.toFixed(3)} (${match.maaiZone}) 安定度 ${match.maaiStability}`);
}
