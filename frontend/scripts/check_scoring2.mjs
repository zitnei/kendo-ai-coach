// 採点が「動画の長さ」でどう変わるかを調べる。
//
// 残心・運動連鎖が0点になる原因を切り分ける。この2つは
//   残心      = 打突後に重心が動かないこと
//   運動連鎖  = 踏み込みと打突の時間差
// で、どちらも「打突が1回」の前提で作られている。2分の試合動画には
// 打突が何十回もあるので、前提が崩れている可能性がある。

import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const outfile = path.join(os.tmpdir(), 'kendo_scoring_check2.mjs');
await build({
  entryPoints: [path.join(root, 'src/lib/skeletonAnalysis.ts')],
  bundle: true, format: 'esm', platform: 'node', outfile,
  alias: { '@': path.join(root, 'src') }, logLevel: 'error',
});
const { analyzeSkeleton } = await import(pathToFileURL(outfile).href);

const frames = JSON.parse(readFileSync(
  path.resolve(root, '../backend/shinai/try_frames.json'), 'utf8')).frames;

// 骨格が続けて取れている区間を探す（切り出しても意味のある範囲にする）
function pick(len) {
  let best = null, run = 0, start = 0;
  for (let i = 0; i < frames.length; i++) {
    const ok = frames[i].poses && frames[i].poses[0];
    if (ok) { if (run === 0) start = i; run++; if (run >= len) { best = [start, start + len]; break; } }
    else run = 0;
  }
  return best;
}

const item = (r, name) => {
  for (const c of r.score_details.categories) {
    const i = c.items.find((x) => x.name === name);
    if (i) return i.score;
  }
  return null;
};

console.log('動画の長さを変えて採点した結果\n');
console.log('  コマ数 | 年齢    | 総合 | 残心 | 運動連鎖 | 足さばき | 構え | 打突');
console.log('  ' + '-'.repeat(70));

for (const len of [20, 40, 80, 200, frames.length]) {
  const seg = len >= frames.length ? frames : (() => {
    const w = pick(len);
    return w ? frames.slice(w[0], w[1]) : null;
  })();
  if (!seg) { console.log(`  ${String(len).padStart(6)} | 連続した区間が見つからない`); continue; }
  for (const age of ['child', 'adult']) {
    const r = analyzeSkeleton(seg, { ageCategory: age });
    console.log(`  ${String(seg.length).padStart(6)} | ${age.padEnd(7)} | ${String(r.total_score).padStart(4)} | ${String(item(r, '残心')).padStart(4)} | ${String(item(r, '運動連鎖')).padStart(8)} | ${String(item(r, '足さばき')).padStart(8)} | ${String(item(r, '構え')).padStart(4)} | ${String(item(r, '打突フォーム')).padStart(4)}`);
  }
}

// 「子供」設定の上限を確かめる
console.log('\n子供設定の影響（同じ動画・同じ骨格で年齢だけ変える）');
const full = frames;
const c = analyzeSkeleton(full, { ageCategory: 'child' });
const a = analyzeSkeleton(full, { ageCategory: 'adult' });
const items = (r) => r.score_details.categories.flatMap((x) => x.items);
console.log('  項目名           大人  子供');
for (let i = 0; i < items(a).length; i++) {
  const ia = items(a)[i], ic = items(c)[i];
  const mark = ic.score === 70 && ia.score > 82 ? '  ← 上限70で頭打ち' : '';
  console.log(`  ${ia.name.padEnd(14, '　')} ${String(ia.score).padStart(4)} ${String(ic.score).padStart(5)}${mark}`);
}
console.log(`\n  総合  大人 ${a.total_score} / 子供 ${c.total_score}`);
const top = items(c).filter((i) => i.score >= 78).length;
console.log(`  子供で「八段の理想に近い」(78点以上)と言われる項目数: ${top}`);
